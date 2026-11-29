import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function maskPhone(phoneE164: string): string {
  const digits = phoneE164.replace(/\D+/g, "");
  if (digits.length <= 4) return "****";
  return `${digits.slice(0, 4)}****${digits.slice(-4)}`;
}

function stripBase64DataUriPrefix(raw: string): string {
  const trimmed = raw.trim();
  const idx = trimmed.indexOf("base64,");
  if (trimmed.startsWith("data:") && idx !== -1) {
    return trimmed.slice(idx + "base64,".length).trim();
  }
  return trimmed;
}

async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return jsonResponse({ ok: false, error: "Método não permitido." }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  if (!supabaseUrl || !serviceRoleKey || !anonKey) {
    return jsonResponse(
      { ok: false, error: "Ambiente da Edge Function incompleto." },
      503,
    );
  }

  const authHeader = req.headers.get("Authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) {
    return jsonResponse({ ok: false, error: "Não autenticado." }, 401);
  }

  const callerClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const {
    data: { user: caller },
    error: callerErr,
  } = await callerClient.auth.getUser();

  if (callerErr || !caller) {
    return jsonResponse(
      { ok: false, error: "Sessão inválida ou expirada." },
      401,
    );
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
  });

  const { data: callerProfile } = await adminClient
    .from("profiles")
    .select("user_id, organization_id, role, status")
    .eq("user_id", caller.id)
    .single();

  if (!callerProfile || callerProfile.status !== "active") {
    return jsonResponse(
      { ok: false, error: "Acesso restrito a usuários ativos." },
      403,
    );
  }

  if (callerProfile.role !== "administrador") {
    const { data: perm } = await adminClient
      .from("module_permissions")
      .select("can_view, can_edit")
      .eq("user_id", caller.id)
      .eq("organization_id", callerProfile.organization_id)
      .eq("module_key", "orcamentos")
      .maybeSingle();

    if (!perm?.can_view || !perm?.can_edit) {
      return jsonResponse(
        {
          ok: false,
          error:
            "Você não tem permissão para enviar orçamentos neste módulo.",
        },
        403,
      );
    }
  }

  const orgId = callerProfile.organization_id as string;

  try {
    const body = (await req.json()) as Record<string, unknown>;
    const quoteId = String(body?.quoteId ?? "").trim();
    const documentCode = String(body?.documentCode ?? "").trim();
    const clientName = String(body?.clientName ?? "").trim() || "Cliente";
    const recipientPhoneE164 = String(body?.recipientPhoneE164 ?? "").trim();
    const caption = String(body?.caption ?? "").trim();
    const fileName =
      String(body?.fileName ?? "").trim() || `orcamento-${documentCode || "documento"}.pdf`;
    const mediaBase64 = stripBase64DataUriPrefix(
      String(body?.mediaBase64 ?? ""),
    );
    const savePhoneToClient = Boolean(body?.savePhoneToClient);

    if (!quoteId || !recipientPhoneE164 || !mediaBase64) {
      return jsonResponse(
        { ok: false, error: "Dados obrigatórios ausentes para envio do PDF." },
        400,
      );
    }

    const { data: quoteRow } = await adminClient
      .from("quotes")
      .select("id, client_id, status, sequential_number")
      .eq("organization_id", orgId)
      .eq("id", quoteId)
      .maybeSingle();

    if (!quoteRow) {
      return jsonResponse(
        { ok: false, error: "Orçamento não encontrado." },
        404,
      );
    }

    if (quoteRow.status !== "rascunho" && quoteRow.status !== "enviado") {
      return jsonResponse(
        {
          ok: false,
          error:
            "Somente orçamentos em Rascunho ou Enviado podem ser enviados ao cliente.",
        },
        400,
      );
    }

    const { data: settings, error: settingsErr } = await adminClient
      .from("evolution_settings")
      .select("base_url, instance_name, api_key, api_version, is_active")
      .eq("organization_id", orgId)
      .maybeSingle();

    if (settingsErr) {
      return jsonResponse(
        {
          ok: false,
          error: "Não foi possível carregar as configurações da Evolution API.",
        },
        500,
      );
    }

    const baseUrl = settings?.base_url?.trim().replace(/\/+$/, "") ?? "";
    const instanceName = settings?.instance_name?.trim() ?? "";
    const apiKey = settings?.api_key?.trim() ?? "";
    const apiVersion = settings?.api_version === "v1" ? "v1" : "v2";

    if (!settings || !settings.is_active || !baseUrl || !instanceName || !apiKey) {
      return jsonResponse(
        {
          ok: false,
          error:
            "Integração WhatsApp (Evolution API) está inativa ou não configurada em Configurações.",
        },
        400,
      );
    }

    const cleanNumber = recipientPhoneE164.replace(/\D+/g, "");
    const sendUrl = `${baseUrl}/message/sendMedia/${encodeURIComponent(instanceName)}`;
    const evoBody =
      apiVersion === "v1"
        ? {
            number: cleanNumber,
            mediaMessage: {
              mediatype: "document",
              mimetype: "application/pdf",
              caption,
              media: mediaBase64,
              fileName,
            },
          }
        : {
            number: cleanNumber,
            mediatype: "document",
            mimetype: "application/pdf",
            caption,
            media: mediaBase64,
            fileName,
          };

    let evoOk = false;
    let evoHttpStatus: number | null = null;
    let externalMessageId: string | null = null;
    let evoErrorMsg: string | null = null;

    try {
      const response = await fetch(sendUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: apiKey,
        },
        body: JSON.stringify(evoBody),
        signal: AbortSignal.timeout(25000),
      });

      evoHttpStatus = response.status;
      const payload = (await response.json().catch(() => ({}))) as {
        key?: { id?: string };
        messageId?: string;
        id?: string;
      };

      if (response.ok) {
        evoOk = true;
        const extId = payload.key?.id ?? payload.messageId ?? payload.id ?? null;
        externalMessageId = extId ? String(extId) : null;
      } else {
        evoErrorMsg = `Evolution API retornou HTTP ${response.status} ao enviar o PDF. Verifique se a instância está conectada e se o número possui WhatsApp.`;
      }
    } catch (err) {
      const isTimeout =
        err instanceof Error &&
        (err.name === "TimeoutError" || err.name === "AbortError");
      evoErrorMsg = isTimeout
        ? "Tempo esgotado ao enviar o PDF via Evolution API. Tente novamente."
        : "Falha de comunicação com a Evolution API ao enviar o PDF.";
    }

    const nowIso = new Date().toISOString();
    const attemptId = crypto.randomUUID();
    const phoneMasked = maskPhone(recipientPhoneE164);

    await adminClient.from("notification_outbox").insert({
      organization_id: orgId,
      channel: "whatsapp",
      event_type: "quote_pdf_whatsapp",
      entity_type: "quote",
      entity_id: quoteId,
      recipient_user_id: null,
      recipient_phone: recipientPhoneE164,
      recipient_name: clientName,
      dedupe_key: `quote-pdf:${quoteId}:${attemptId}`,
      payload_hash: await sha256Hex(
        `${quoteId}:${recipientPhoneE164}:${fileName}:${caption}`,
      ),
      message_text: caption || `Orçamento ${documentCode} (${fileName})`,
      metadata: {
        source: "commercial_send_quote_pdf",
        document_code: documentCode,
        file_name: fileName,
        instance_name: instanceName,
        api_version: apiVersion,
        http_status: evoHttpStatus,
      },
      status: evoOk ? "sent" : "failed",
      // Envios manuais usam attempts=3 em caso de falha para o cron não reenviar automaticamente.
      attempts: evoOk ? 1 : 3,
      last_error: evoOk ? null : evoErrorMsg,
      external_message_id: externalMessageId,
      scheduled_for: nowIso,
      sent_at: evoOk ? nowIso : null,
      created_by: caller.id,
    });

    await adminClient.from("audit_events").insert({
      organization_id: orgId,
      actor_id: caller.id,
      action: evoOk
        ? "comercial.quote_sent_whatsapp"
        : "comercial.quote_send_whatsapp_failed",
      entity_type: "quote",
      entity_id: quoteId,
      metadata_sanitized: {
        document_code: documentCode,
        file_name: fileName,
        phone_masked: phoneMasked,
        http_status: evoHttpStatus,
        external_message_id: externalMessageId,
      },
    });

    if (!evoOk) {
      return jsonResponse(
        {
          ok: false,
          error:
            evoErrorMsg ??
            "Não foi possível enviar o orçamento em PDF via WhatsApp.",
        },
        502,
      );
    }

    let phoneSavedToClient = false;
    if (savePhoneToClient && quoteRow.client_id) {
      const { error: clientUpdateErr } = await adminClient
        .from("clients")
        .update({ whatsapp: recipientPhoneE164 })
        .eq("organization_id", orgId)
        .eq("id", quoteRow.client_id);
      if (!clientUpdateErr) {
        phoneSavedToClient = true;
      }
    }

    await adminClient.from("commercial_status_history").insert({
      organization_id: orgId,
      entity_type: "quote",
      quote_id: quoteId,
      order_id: null,
      event_type: "quote_sent_whatsapp",
      from_status: quoteRow.status,
      to_status: quoteRow.status === "rascunho" ? "enviado" : quoteRow.status,
      note: `PDF (${fileName}) enviado via WhatsApp para ${phoneMasked}.`,
      metadata: {
        phone_masked: phoneMasked,
        file_name: fileName,
        external_message_id: externalMessageId,
        phone_saved_to_client: phoneSavedToClient,
      },
      actor_id: caller.id,
    });

    return jsonResponse({
      ok: true,
      externalMessageId,
      sentAt: nowIso,
      phoneMasked,
      phoneSavedToClient,
    });
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : "Erro inesperado ao enviar orçamento via WhatsApp.";
    return jsonResponse({ ok: false, error: message }, 400);
  }
});

