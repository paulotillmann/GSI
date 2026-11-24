import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { authorizeInternalOrAdminRequest } from "../_shared/whatsapp-agent.ts";

const SAO_PAULO_TZ = "America/Sao_Paulo";
const SAO_PAULO_OFFSET = "-03:00";

function getSaoPauloDateKey(date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: SAO_PAULO_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function getSaoPauloTimeHHMM(date = new Date()): string {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: SAO_PAULO_TZ,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

function normalizePhoneBr(raw: string | null): string | null {
  const digits = (raw ?? "").replace(/\D+/g, "");
  if (/^55[1-9]{2}\d{8,9}$/.test(digits)) return `+${digits}`;
  if (/^[1-9]{2}\d{8,9}$/.test(digits)) return `+55${digits}`;
  return null;
}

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
    extraSecrets: [Deno.env.get("DAILY_REMINDERS_CRON_SECRET") ?? ""],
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

  const dateKey = getSaoPauloDateKey();
  const nowHHMM = getSaoPauloTimeHHMM();
  const startIso = new Date(`${dateKey}T00:00:00${SAO_PAULO_OFFSET}`).toISOString();
  const endIso = new Date(`${dateKey}T23:59:59.999${SAO_PAULO_OFFSET}`).toISOString();

  // Busca membros ativos com acesso ao módulo lembretes
  const { data: profiles } = await admin
    .from("profiles")
    .select("user_id, organization_id, name, phone, role, status")
    .eq("status", "active");

  let queued = 0;
  let deduped = 0;
  let skipped = 0;

  for (const profile of profiles ?? []) {
    if (profile.role !== "administrador") {
      const { data: perm } = await admin
        .from("module_permissions")
        .select("can_view")
        .eq("user_id", profile.user_id)
        .eq("module_key", "lembretes")
        .maybeSingle();
      if (!perm?.can_view) continue;
    }

    const { data: pref } = await admin
      .from("notification_preferences")
      .select("daily_summary_enabled, daily_summary_time, whatsapp_notifications_enabled")
      .eq("user_id", profile.user_id)
      .maybeSingle();

    const enabled = pref ? pref.daily_summary_enabled : true;
    const summaryTime = pref?.daily_summary_time ?? "07:00";
    const whatsappPref = pref ? pref.whatsapp_notifications_enabled : true;
    if (!enabled || nowHHMM < summaryTime) {
      skipped += 1;
      continue;
    }

    const [{ data: appts }, { data: crm }, { data: quotes }, { data: rems }, { data: evo }] =
      await Promise.all([
        admin
          .from("appointments")
          .select("id, title, starts_at")
          .eq("organization_id", profile.organization_id)
          .eq("creator_id", profile.user_id)
          .eq("status", "scheduled")
          .gte("starts_at", startIso)
          .lte("starts_at", endIso),
        admin
          .from("client_interactions")
          .select("id, description")
          .eq("organization_id", profile.organization_id)
          .eq("actor_id", profile.user_id)
          .not("next_contact_at", "is", null)
          .lte("next_contact_at", endIso),
        admin
          .from("quotes")
          .select("id, sequential_number")
          .eq("organization_id", profile.organization_id)
          .eq("created_by", profile.user_id)
          .eq("status", "enviado"),
        admin
          .from("reminders")
          .select("id, title")
          .eq("organization_id", profile.organization_id)
          .eq("owner_user_id", profile.user_id)
          .eq("status", "pending")
          .in("source_type", ["manual", "agent_whatsapp"])
          .lte("due_at", endIso),
        admin
          .from("evolution_settings")
          .select("is_active")
          .eq("organization_id", profile.organization_id)
          .maybeSingle(),
      ]);

    const normalizedPhone = normalizePhoneBr(profile.phone);
    const outboxStatus = !whatsappPref
      ? "cancelled"
      : !normalizedPhone
        ? "skipped_no_phone"
        : "pending";
    const lastError = !whatsappPref
      ? "Notificações WhatsApp desativadas pelo usuário."
      : !normalizedPhone
        ? "Usuário sem WhatsApp cadastrado."
        : evo?.is_active
          ? null
          : "Aguardando conector Evolution API (SPEC-08).";

    const messageText = [
      `*Resumo diário GSI — ${dateKey.split("-").reverse().join("/")}*`,
      `Agenda hoje: ${(appts ?? []).length}`,
      `Próximos contatos CRM: ${(crm ?? []).length}`,
      `Orçamentos enviados: ${(quotes ?? []).length}`,
      `Lembretes pessoais: ${(rems ?? []).length}`,
    ].join("\n");

    const dedupeKey = `daily_summary:${profile.user_id}:${dateKey}`;
    const { data: inserted } = await admin
      .from("notification_outbox")
      .insert({
        organization_id: profile.organization_id,
        channel: "whatsapp",
        event_type: "daily_summary_0700",
        entity_type: "daily_summary",
        entity_id: profile.user_id,
        recipient_user_id: profile.user_id,
        recipient_phone: normalizedPhone,
        recipient_name: profile.name,
        dedupe_key: dedupeKey,
        payload_hash: dedupeKey,
        message_text: messageText,
        metadata: { dateKey, scheduledTime: summaryTime, timezone: SAO_PAULO_TZ },
        status: outboxStatus,
        last_error: lastError,
        scheduled_for: new Date(`${dateKey}T${summaryTime}:00${SAO_PAULO_OFFSET}`).toISOString(),
      })
      .select("id")
      .maybeSingle();

    if (inserted?.id) queued += 1;
    else deduped += 1;
  }

  return new Response(
    JSON.stringify({ ok: true, dateKey, queued, deduped, skipped }),
    { status: 200, headers: { "Content-Type": "application/json" } },
  );
});
