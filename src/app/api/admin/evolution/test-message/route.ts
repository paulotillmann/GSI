import { createHash, randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getPublicSupabaseEnv } from "@/lib/supabase/env";
import { getServerSessionContext } from "@/lib/auth/server-context";
import { AppError, toSafeErrorResponse } from "@/lib/errors/app-error";
import {
  validateEvolutionTestMessageInput,
  type EvolutionTestMessageRecipientResult,
  type EvolutionTestMessageSummary,
} from "@/lib/integrations/evolution";
import { sendEvolutionTextMessage } from "@/lib/whatsapp-agent/evolution-client";
import { maskWhatsappPhone } from "@/lib/whatsapp-agent/phone";
import type { EvolutionApiVersion } from "@/lib/whatsapp-agent/types";

async function requireAdminSession() {
  const ctx = await getServerSessionContext();
  if (!ctx) {
    throw new AppError("UNAUTHENTICATED");
  }
  if (ctx.status !== "active" || ctx.role !== "administrador") {
    throw new AppError(
      "FORBIDDEN",
      "Acesso restrito a administradores ativos.",
    );
  }
  return ctx;
}

function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export async function POST(request: NextRequest) {
  try {
    const ctx = await requireAdminSession();
    const env = getPublicSupabaseEnv();
    if (!env.configured) {
      throw new AppError(
        "NOT_CONFIGURED",
        "Supabase não configurado neste ambiente.",
      );
    }

    const body = (await request.json().catch(() => ({}))) as {
      message?: unknown;
    };
    const message = validateEvolutionTestMessageInput(body.message);

    const supabase = await createSupabaseServerClient();
    const { data: settings, error: settingsErr } = await supabase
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

    if (!settings) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Salve primeiro as configurações da Evolution API.",
      );
    }

    if (!settings.is_active) {
      throw new AppError(
        "VALIDATION_ERROR",
        'Ative e salve o toggle "Ativar integração Evolution API" antes de enviar mensagens de teste.',
      );
    }

    const baseUrl = settings.base_url?.trim() ?? "";
    const instanceName = settings.instance_name?.trim() ?? "";
    const apiKey = settings.api_key?.trim() ?? "";
    const apiVersion: EvolutionApiVersion =
      settings.api_version === "v1" ? "v1" : "v2";

    if (!baseUrl || !instanceName || !apiKey) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Preencha e salve URL base, instância e API Key da Evolution antes de disparar o teste.",
      );
    }

    const [{ data: authRows, error: authErr }, { data: activeProfiles, error: profErr }] =
      await Promise.all([
        supabase
          .from("whatsapp_agent_authorizations")
          .select("id, user_id, phone_e164, label, is_active")
          .eq("organization_id", ctx.organizationId)
          .eq("is_active", true)
          .order("created_at", { ascending: true }),
        supabase
          .from("profiles")
          .select("user_id, name, status")
          .eq("organization_id", ctx.organizationId)
          .eq("status", "active"),
      ]);

    if (authErr || profErr) {
      throw new AppError(
        "INTERNAL_ERROR",
        "Não foi possível carregar os números autorizados para o disparo de teste.",
      );
    }

    const activeProfileByUserId = new Map(
      (activeProfiles ?? []).map((p) => [p.user_id, p]),
    );

    const eligibleRecipients = (authRows ?? [])
      .map((auth) => {
        const profile = activeProfileByUserId.get(auth.user_id);
        if (!profile) return null;
        return {
          authorizationId: auth.id,
          userId: auth.user_id,
          userName: profile.name,
          label: auth.label?.trim() || profile.name,
          phoneE164: auth.phone_e164,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);

    if (eligibleRecipients.length === 0) {
      throw new AppError(
        "VALIDATION_ERROR",
        'Nenhum número autorizado ativo encontrado na aba "Números Autorizados".',
      );
    }

    const batchId = randomUUID();
    const testedAt = new Date().toISOString();
    const results: EvolutionTestMessageRecipientResult[] = [];
    const outboxRows: Array<{
      organization_id: string;
      channel: "whatsapp";
      event_type: "evolution_test_message";
      entity_type: "evolution_test_message";
      entity_id: string;
      recipient_user_id: string;
      recipient_phone: string;
      recipient_name: string;
      dedupe_key: string;
      payload_hash: string;
      message_text: string;
      metadata: {
        source: string;
        batch_id: string;
        instance_name: string;
        api_version: EvolutionApiVersion;
        http_status: number | null;
      };
      status: "sent" | "failed";
      attempts: number;
      last_error: string | null;
      external_message_id: string | null;
      scheduled_for: string;
      sent_at: string | null;
      created_by: string;
    }> = [];

    for (const recipient of eligibleRecipients) {
      const sendResult = await sendEvolutionTextMessage({
        baseUrl,
        instanceName,
        apiKey,
        apiVersion,
        isActive: true,
        recipientPhoneE164: recipient.phoneE164,
        text: message,
      });

      const sentAt = sendResult.ok ? new Date().toISOString() : null;
      const phoneMasked = maskWhatsappPhone(recipient.phoneE164);

      results.push({
        authorizationId: recipient.authorizationId,
        userId: recipient.userId,
        userName: recipient.userName,
        label: recipient.label,
        phoneMasked,
        ok: sendResult.ok,
        externalMessageId: sendResult.externalMessageId,
        error: sendResult.error,
        httpStatus: sendResult.httpStatus,
      });

      outboxRows.push({
        organization_id: ctx.organizationId,
        channel: "whatsapp",
        event_type: "evolution_test_message",
        entity_type: "evolution_test_message",
        entity_id: recipient.authorizationId,
        recipient_user_id: recipient.userId,
        recipient_phone: recipient.phoneE164,
        recipient_name: recipient.label,
        dedupe_key: `evolution-test:${batchId}:${recipient.authorizationId}`,
        payload_hash: sha256Hex(
          `${batchId}:${recipient.authorizationId}:${message}`,
        ),
        message_text: message,
        metadata: {
          source: "settings_test_message",
          batch_id: batchId,
          instance_name: instanceName,
          api_version: apiVersion,
          http_status: sendResult.httpStatus,
        },
        status: sendResult.ok ? "sent" : "failed",
        // Falhas manuais ficam com attempts=3 para o cron send-whatsapp não reenviar automaticamente.
        attempts: sendResult.ok ? 1 : 3,
        last_error: sendResult.ok
          ? null
          : sendResult.error ?? "Falha ao enviar mensagem de teste.",
        external_message_id: sendResult.externalMessageId,
        scheduled_for: testedAt,
        sent_at: sentAt,
        created_by: ctx.userId,
      });
    }

    const sent = results.filter((r) => r.ok).length;
    const failed = results.length - sent;

    const [{ error: outboxInsertErr }, { error: auditInsertErr }] =
      await Promise.all([
        supabase.from("notification_outbox").insert(outboxRows),
        supabase.from("audit_events").insert({
          organization_id: ctx.organizationId,
          actor_id: ctx.userId,
          action: "evolution.test_message_sent",
          entity_type: "evolution_settings",
          entity_id: ctx.organizationId,
          metadata_sanitized: {
            batch_id: batchId,
            instance_name: instanceName,
            api_version: apiVersion,
            total: results.length,
            sent,
            failed,
            recipients: results.map((r) => ({
              authorization_id: r.authorizationId,
              phone_masked: r.phoneMasked,
              ok: r.ok,
              http_status: r.httpStatus,
            })),
          },
        }),
      ]);

    if (outboxInsertErr) {
      console.error(
        "[evolution/test-message] Falha ao gravar histórico em notification_outbox:",
        outboxInsertErr.message,
      );
    }
    if (auditInsertErr) {
      console.error(
        "[evolution/test-message] Falha ao gravar audit_events:",
        auditInsertErr.message,
      );
    }

    const summary: EvolutionTestMessageSummary = {
      instanceName,
      total: results.length,
      sent,
      failed,
      testedAt,
      results,
    };

    return NextResponse.json({
      ok: failed === 0,
      summary,
    });
  } catch (err) {
    const safe = toSafeErrorResponse(err);
    return NextResponse.json(safe.body, { status: safe.status });
  }
}
