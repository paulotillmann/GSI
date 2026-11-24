import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import {
  authorizeInternalOrAdminRequest,
  sanitizeTechnicalError,
  sendEvolutionText,
  type EvolutionApiVersion,
} from "../_shared/whatsapp-agent.ts";

const MAX_ATTEMPTS = 3;

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") {
    return new Response(
      JSON.stringify({ ok: false, error: "Método não permitido." }),
      { status: 405, headers: { "Content-Type": "application/json" } },
    );
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!supabaseUrl || !serviceRoleKey) {
    return new Response(
      JSON.stringify({ ok: false, error: "Ambiente Supabase incompleto." }),
      { status: 500, headers: { "Content-Type": "application/json" } },
    );
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  });

  const authorized = await authorizeInternalOrAdminRequest({
    req,
    supabaseUrl,
    serviceRoleKey,
    extraSecrets: [Deno.env.get("SEND_WHATSAPP_CRON_SECRET") ?? ""],
    adminClient: admin as unknown as Parameters<
      typeof authorizeInternalOrAdminRequest
    >[0]["adminClient"],
  });

  if (!authorized) {
    return new Response(
      JSON.stringify({ ok: false, error: "Não autorizado." }),
      { status: 401, headers: { "Content-Type": "application/json" } },
    );
  }

  const nowIso = new Date().toISOString();
  const staleLockIso = new Date(Date.now() - 5 * 60 * 1000).toISOString();

  const { data: candidates, error: fetchError } = await admin
    .from("notification_outbox")
    .select(
      "id, organization_id, recipient_phone, message_text, attempts, status, scheduled_for, next_retry_at, locked_at",
    )
    .eq("channel", "whatsapp")
    .in("status", ["pending", "failed"])
    .lt("attempts", MAX_ATTEMPTS)
    .lte("scheduled_for", nowIso)
    .or(`next_retry_at.is.null,next_retry_at.lte.${nowIso}`)
    .or(`locked_at.is.null,locked_at.lt.${staleLockIso}`)
    .order("scheduled_for", { ascending: true })
    .limit(25);

  if (fetchError) {
    return new Response(
      JSON.stringify({ ok: false, error: sanitizeTechnicalError(fetchError.message) }),
      { status: 500, headers: { "Content-Type": "application/json" } },
    );
  }

  let sent = 0;
  let failed = 0;
  let skippedNotConfigured = 0;

  const evoCache = new Map<
    string,
    {
      base_url: string;
      instance_name: string;
      api_key: string;
      api_version: EvolutionApiVersion;
      is_active: boolean;
    } | null
  >();

  for (const row of candidates ?? []) {
    if (!row.recipient_phone) {
      await admin
        .from("notification_outbox")
        .update({
          status: "skipped_no_phone",
          last_error: "Destinatário sem telefone WhatsApp válido.",
          locked_at: null,
        })
        .eq("id", row.id);
      continue;
    }

    const { data: claimed } = await admin
      .from("notification_outbox")
      .update({ locked_at: nowIso })
      .eq("id", row.id)
      .in("status", ["pending", "failed"])
      .select("id")
      .maybeSingle();

    if (!claimed) continue;

    if (!evoCache.has(row.organization_id)) {
      const { data: evo } = await admin
        .from("evolution_settings")
        .select("base_url, instance_name, api_key, api_version, is_active")
        .eq("organization_id", row.organization_id)
        .maybeSingle();
      evoCache.set(
        row.organization_id,
        evo
          ? {
              ...evo,
              api_version: evo.api_version === "v1" ? "v1" : "v2",
            }
          : null,
      );
    }

    const evo = evoCache.get(row.organization_id);
    if (!evo || !evo.is_active || !evo.base_url || !evo.instance_name || !evo.api_key) {
      await admin
        .from("notification_outbox")
        .update({
          status: "pending",
          last_error: "Evolution API inativa ou sem credenciais configuradas.",
          locked_at: null,
        })
        .eq("id", row.id);
      skippedNotConfigured += 1;
      continue;
    }

    const result = await sendEvolutionText({
      baseUrl: evo.base_url,
      instanceName: evo.instance_name,
      apiKey: evo.api_key,
      apiVersion: evo.api_version,
      isActive: evo.is_active,
      recipientPhoneE164: row.recipient_phone,
      text: row.message_text,
    });

    if (result.ok) {
      await admin
        .from("notification_outbox")
        .update({
          status: "sent",
          attempts: row.attempts + 1,
          external_message_id: result.externalMessageId,
          sent_at: new Date().toISOString(),
          last_error: null,
          next_retry_at: null,
          locked_at: null,
        })
        .eq("id", row.id);
      sent += 1;
    } else {
      const nextAttempts = row.attempts + 1;
      const canRetry = result.retryable && nextAttempts < MAX_ATTEMPTS;
      const delaySeconds = Math.pow(2, nextAttempts) * 60;
      const nextRetryIso = canRetry
        ? new Date(Date.now() + delaySeconds * 1000).toISOString()
        : null;

      await admin
        .from("notification_outbox")
        .update({
          status: "failed",
          attempts: nextAttempts,
          last_error: sanitizeTechnicalError(result.error),
          next_retry_at: nextRetryIso,
          locked_at: null,
        })
        .eq("id", row.id);
      failed += 1;
    }
  }

  return new Response(
    JSON.stringify({
      ok: true,
      processed: (candidates ?? []).length,
      sent,
      failed,
      skippedNotConfigured,
    }),
    { status: 200, headers: { "Content-Type": "application/json" } },
  );
});

