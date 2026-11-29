import { createHash, randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getPublicSupabaseEnv } from "@/lib/supabase/env";
import { AppError } from "@/lib/errors/app-error";
import { isValidUuid } from "@/lib/crm/types";
import {
  requireComercialSession,
  toComercialErrorResponse,
} from "@/lib/comercial/http";
import {
  getQuoteDetail,
  transitionQuoteStatus,
} from "@/lib/comercial/repository";
import { generateQuotePdfBuffer } from "@/lib/comercial/pdf";
import { validateSendQuoteWhatsappInput } from "@/lib/comercial/whatsapp-quote";
import { sendEvolutionDocumentMessage } from "@/lib/whatsapp-agent/evolution-client";
import { maskWhatsappPhone } from "@/lib/whatsapp-agent/phone";
import type { EvolutionApiVersion } from "@/lib/whatsapp-agent/types";
import type { Database } from "@/types/database";

async function invokeEdgeSendQuoteWhatsapp(
  url: string,
  publishableKey: string,
  accessToken: string,
  payload: Record<string, unknown>,
): Promise<{ status: number; data: Record<string, unknown> } | null> {
  try {
    const response = await fetch(`${url}/functions/v1/send-quote-whatsapp`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
        apikey: publishableKey,
      },
      body: JSON.stringify(payload),
      cache: "no-store",
    });

    if (response.status === 404) {
      return null;
    }

    const data = (await response.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    return { status: response.status, data };
  } catch {
    return null;
  }
}

function getServerAdminClient() {
  const env = getPublicSupabaseEnv();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!env.configured || !serviceRoleKey) {
    return null;
  }
  return createClient<Database>(env.url, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
  });
}

function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireComercialSession("edit");
    const env = getPublicSupabaseEnv();
    if (!env.configured) {
      throw new AppError("NOT_CONFIGURED");
    }

    const { id } = await context.params;
    if (!isValidUuid(id)) {
      throw new AppError("NOT_FOUND", "Orçamento não encontrado.");
    }

    const body = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    if (!body || typeof body !== "object") {
      throw new AppError("VALIDATION_ERROR", "Corpo da requisição inválido.");
    }

    const validated = validateSendQuoteWhatsappInput(body);
    const supabase = await createSupabaseServerClient();
    const quote = await getQuoteDetail(supabase, ctx.organizationId, id);

    if (!quote) {
      throw new AppError("NOT_FOUND", "Orçamento não encontrado.");
    }
    if (quote.linkedOrder) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Este orçamento já foi convertido em pedido.",
      );
    }
    if (quote.status !== "rascunho" && quote.status !== "enviado") {
      throw new AppError(
        "VALIDATION_ERROR",
        "Somente orçamentos em Rascunho ou Enviado podem ser enviados ao cliente.",
      );
    }

    const pdfBuffer = generateQuotePdfBuffer({
      quote,
      organizationName: ctx.organizationName,
    });
    const fileName = `orcamento-${quote.documentCode}.pdf`;
    const mediaBase64 = pdfBuffer.toString("base64");

    const {
      data: { session },
    } = await supabase.auth.getSession();

    let deliveryResult: {
      externalMessageId: string | null;
      phoneMasked: string;
      phoneSavedToClient: boolean;
    } | null = null;

    if (session?.access_token) {
      const edgeRes = await invokeEdgeSendQuoteWhatsapp(
        env.url,
        env.publishableKey,
        session.access_token,
        {
          quoteId: quote.id,
          documentCode: quote.documentCode,
          clientName: quote.client.displayName,
          recipientPhoneE164: validated.recipientPhoneE164,
          caption: validated.caption,
          fileName,
          mediaBase64,
          savePhoneToClient: validated.savePhoneToClient,
        },
      );

      if (edgeRes) {
        if (edgeRes.status < 200 || edgeRes.status >= 300 || !edgeRes.data.ok) {
          const msg =
            typeof edgeRes.data.error === "string"
              ? edgeRes.data.error
              : "Não foi possível enviar o orçamento em PDF via WhatsApp.";
          throw new AppError(
            edgeRes.status === 400
              ? "VALIDATION_ERROR"
              : edgeRes.status === 403
                ? "FORBIDDEN"
                : "EXTERNAL_INTEGRATION_ERROR",
            msg,
            { httpStatus: edgeRes.status >= 400 ? edgeRes.status : 502 },
          );
        }

        deliveryResult = {
          externalMessageId:
            typeof edgeRes.data.externalMessageId === "string"
              ? edgeRes.data.externalMessageId
              : null,
          phoneMasked:
            typeof edgeRes.data.phoneMasked === "string"
              ? edgeRes.data.phoneMasked
              : maskWhatsappPhone(validated.recipientPhoneE164),
          phoneSavedToClient: Boolean(edgeRes.data.phoneSavedToClient),
        };
      }
    }

    if (!deliveryResult) {
      // Fallback seguro quando a Edge Function ainda não está publicada e há service_role no servidor
      const adminClient = getServerAdminClient();
      if (!adminClient) {
        throw new AppError(
          "NOT_CONFIGURED",
          "Edge Function send-quote-whatsapp indisponível e SUPABASE_SERVICE_ROLE_KEY ausente no servidor.",
        );
      }

      const { data: settings, error: settingsErr } = await adminClient
        .from("evolution_settings")
        .select("base_url, instance_name, api_key, api_version, is_active")
        .eq("organization_id", ctx.organizationId)
        .maybeSingle();

      if (settingsErr) {
        throw new AppError(
          "INTERNAL_ERROR",
          "Não foi possível carregar as configurações da Evolution API.",
        );
      }

      const baseUrl = settings?.base_url?.trim() ?? "";
      const instanceName = settings?.instance_name?.trim() ?? "";
      const apiKey = settings?.api_key?.trim() ?? "";
      const apiVersion: EvolutionApiVersion =
        settings?.api_version === "v1" ? "v1" : "v2";

      if (!settings || !settings.is_active || !baseUrl || !instanceName || !apiKey) {
        throw new AppError(
          "VALIDATION_ERROR",
          "Integração WhatsApp (Evolution API) está inativa ou não configurada em Configurações.",
        );
      }

      const sendResult = await sendEvolutionDocumentMessage({
        baseUrl,
        instanceName,
        apiKey,
        apiVersion,
        isActive: true,
        recipientPhoneE164: validated.recipientPhoneE164,
        mediaBase64,
        fileName,
        mimeType: "application/pdf",
        caption: validated.caption,
      });

      const nowIso = new Date().toISOString();
      const attemptId = randomUUID();
      const phoneMasked = maskWhatsappPhone(validated.recipientPhoneE164);

      await adminClient.from("notification_outbox").insert({
        organization_id: ctx.organizationId,
        channel: "whatsapp",
        event_type: "quote_pdf_whatsapp",
        entity_type: "quote",
        entity_id: quote.id,
        recipient_user_id: null,
        recipient_phone: validated.recipientPhoneE164,
        recipient_name: quote.client.displayName,
        dedupe_key: `quote-pdf:${quote.id}:${attemptId}`,
        payload_hash: sha256Hex(
          `${quote.id}:${validated.recipientPhoneE164}:${fileName}:${validated.caption}`,
        ),
        message_text:
          validated.caption || `Orçamento ${quote.documentCode} (${fileName})`,
        metadata: {
          source: "commercial_send_quote_pdf",
          document_code: quote.documentCode,
          file_name: fileName,
          instance_name: instanceName,
          api_version: apiVersion,
          http_status: sendResult.httpStatus,
        },
        status: sendResult.ok ? "sent" : "failed",
        attempts: sendResult.ok ? 1 : 3,
        last_error: sendResult.ok ? null : sendResult.error,
        external_message_id: sendResult.externalMessageId,
        scheduled_for: nowIso,
        sent_at: sendResult.ok ? nowIso : null,
        created_by: ctx.userId,
      });

      await adminClient.from("audit_events").insert({
        organization_id: ctx.organizationId,
        actor_id: ctx.userId,
        action: sendResult.ok
          ? "comercial.quote_sent_whatsapp"
          : "comercial.quote_send_whatsapp_failed",
        entity_type: "quote",
        entity_id: quote.id,
        metadata_sanitized: {
          document_code: quote.documentCode,
          file_name: fileName,
          phone_masked: phoneMasked,
          http_status: sendResult.httpStatus,
          external_message_id: sendResult.externalMessageId,
        },
      });

      if (!sendResult.ok) {
        throw new AppError(
          "EXTERNAL_INTEGRATION_ERROR",
          sendResult.error ??
            "Não foi possível enviar o orçamento em PDF via WhatsApp.",
        );
      }

      let phoneSavedToClient = false;
      if (validated.savePhoneToClient && quote.clientId) {
        const { error: clientErr } = await adminClient
          .from("clients")
          .update({ whatsapp: validated.recipientPhoneE164 })
          .eq("organization_id", ctx.organizationId)
          .eq("id", quote.clientId);
        if (!clientErr) {
          phoneSavedToClient = true;
        }
      }

      await adminClient.from("commercial_status_history").insert({
        organization_id: ctx.organizationId,
        entity_type: "quote",
        quote_id: quote.id,
        order_id: null,
        event_type: "quote_sent_whatsapp",
        from_status: quote.status,
        to_status: quote.status === "rascunho" ? "enviado" : quote.status,
        note: `PDF (${fileName}) enviado via WhatsApp para ${phoneMasked}.`,
        metadata: {
          phone_masked: phoneMasked,
          file_name: fileName,
          external_message_id: sendResult.externalMessageId,
          phone_saved_to_client: phoneSavedToClient,
        },
        actor_id: ctx.userId,
      });

      deliveryResult = {
        externalMessageId: sendResult.externalMessageId,
        phoneMasked,
        phoneSavedToClient,
      };
    }

    // Somente após o WhatsApp confirmar o envio, rascunho transita automaticamente para enviado.
    let transitionedToSent = false;
    if (quote.status === "rascunho") {
      await transitionQuoteStatus(
        supabase,
        quote.id,
        "enviado",
        `Enviado ao cliente em PDF via WhatsApp (${deliveryResult.phoneMasked}).`,
      );
      transitionedToSent = true;
    }

    const updatedQuote = await getQuoteDetail(supabase, ctx.organizationId, id);

    return NextResponse.json({
      ok: true,
      quote: updatedQuote,
      delivery: {
        ...deliveryResult,
        transitionedToSent,
      },
    });
  } catch (error) {
    return toComercialErrorResponse(error);
  }
}

