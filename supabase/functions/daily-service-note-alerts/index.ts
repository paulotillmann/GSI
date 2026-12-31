import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import {
  normalizeWhatsappPhone,
  sanitizeTechnicalError,
  sendEvolutionText,
  timingSafeEqualAscii,
  type EvolutionApiVersion,
} from "../_shared/whatsapp-agent.ts";
import {
  buildDailyServiceNoteAlertMessage,
  buildServiceNoteAlertDedupeKey,
  filterPendingServiceNotes,
  getSaoPaulo0900ScheduledIso,
  getSaoPauloDateKey,
  isValidIsoDateKey,
  SERVICE_NOTE_ALERT_ENTITY_TYPE,
  SERVICE_NOTE_ALERT_EVENT_TYPES,
  SERVICE_NOTE_ALERT_TIMEZONE,
  sha256HexString,
  type DailyAlertServiceNoteItem,
} from "../_shared/service-note-daily-alerts.ts";

const MAX_ATTEMPTS = 3;

interface DispatchStats {
  processed: number;
  sent: number;
  failed: number;
  skippedNotConfigured: number;
}

interface AuthResult {
  authorized: boolean;
  actorId: string | null;
  scopedOrgId: string | null;
  isCron: boolean;
}

async function authorizeServiceNoteAlertsCaller(params: {
  req: Request;
  supabaseUrl: string;
  serviceRoleKey: string;
  admin: ReturnType<typeof createClient>;
}): Promise<AuthResult> {
  const bearer = (params.req.headers.get("authorization") ?? "")
    .replace(/^Bearer\s+/i, "")
    .trim();
  const xInternal = (params.req.headers.get("x-internal-secret") ?? "").trim();
  const apikey = (params.req.headers.get("apikey") ?? "").trim();

  const expectedSecrets = [
    params.serviceRoleKey,
    Deno.env.get("INTERNAL_EDGE_SECRET") ?? "",
    Deno.env.get("DAILY_SERVICE_NOTE_ALERTS_CRON_SECRET") ?? "",
    Deno.env.get("DAILY_TASK_ALERTS_CRON_SECRET") ?? "",
    Deno.env.get("DAILY_REMINDERS_CRON_SECRET") ?? "",
  ]
    .map((s) => s.trim())
    .filter(Boolean);

  for (const token of [bearer, xInternal, apikey].filter(Boolean)) {
    for (const secret of expectedSecrets) {
      if (timingSafeEqualAscii(token, secret)) {
        return {
          authorized: true,
          actorId: null,
          scopedOrgId: null,
          isCron: true,
        };
      }
    }
  }

  if (!bearer || bearer.split(".").length !== 3) {
    return {
      authorized: false,
      actorId: null,
      scopedOrgId: null,
      isCron: false,
    };
  }

  // Usuário autenticado ativo: administrador OU permissão de edição no módulo 'anotacoes_servicos'
  try {
    const { data: userData } = await params.admin.auth.getUser(bearer);
    const uid = userData?.user?.id ?? null;
    if (uid) {
      const { data: prof } = await params.admin
        .from("profiles")
        .select("organization_id, role, status")
        .eq("user_id", uid)
        .eq("status", "active")
        .maybeSingle();

      if (prof?.status === "active") {
        if (prof.role === "administrador") {
          return {
            authorized: true,
            actorId: uid,
            scopedOrgId: prof.organization_id,
            isCron: false,
          };
        }

        const { data: perm } = await params.admin
          .from("module_permissions")
          .select("can_edit")
          .eq("user_id", uid)
          .eq("organization_id", prof.organization_id)
          .eq("module_key", "anotacoes_servicos")
          .maybeSingle();

        if (perm?.can_edit) {
          return {
            authorized: true,
            actorId: uid,
            scopedOrgId: prof.organization_id,
            isCron: false,
          };
        }
      }

      return {
        authorized: false,
        actorId: null,
        scopedOrgId: null,
        isCron: false,
      };
    }
  } catch {
    // prossegue para verificação service_role JWT
  }

  // Fallback seguro: JWT service_role verificado no Auth Admin
  try {
    const checkRes = await fetch(
      `${params.supabaseUrl.replace(/\/+$/, "")}/auth/v1/admin/users?per_page=1`,
      {
        method: "GET",
        headers: {
          apikey: bearer,
          Authorization: `Bearer ${bearer}`,
        },
        signal: AbortSignal.timeout(5000),
      },
    );
    if (checkRes.ok) {
      return {
        authorized: true,
        actorId: null,
        scopedOrgId: null,
        isCron: true,
      };
    }
  } catch {
    // falha fechada
  }

  return {
    authorized: false,
    actorId: null,
    scopedOrgId: null,
    isCron: false,
  };
}

async function dispatchServiceNoteAlertOutboxRows(params: {
  admin: ReturnType<typeof createClient>;
  organizationId?: string;
}): Promise<DispatchStats> {
  const nowIso = new Date().toISOString();
  const staleLockIso = new Date(Date.now() - 5 * 60 * 1000).toISOString();

  let query = params.admin
    .from("notification_outbox")
    .select(
      "id, organization_id, recipient_phone, message_text, attempts, status, scheduled_for, next_retry_at, locked_at",
    )
    .eq("channel", "whatsapp")
    .eq("entity_type", SERVICE_NOTE_ALERT_ENTITY_TYPE)
    .in("status", ["pending", "failed"])
    .lt("attempts", MAX_ATTEMPTS)
    .lte("scheduled_for", nowIso)
    .or(`next_retry_at.is.null,next_retry_at.lte.${nowIso}`)
    .or(`locked_at.is.null,locked_at.lt.${staleLockIso}`)
    .order("scheduled_for", { ascending: true })
    .order("created_at", { ascending: true })
    .limit(50);

  if (params.organizationId) {
    query = query.eq("organization_id", params.organizationId);
  }

  const { data: candidates, error: fetchError } = await query;
  if (fetchError) {
    throw new Error(sanitizeTechnicalError(fetchError.message));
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
      await params.admin
        .from("notification_outbox")
        .update({
          status: "skipped_no_phone",
          last_error: "Destinatário sem telefone WhatsApp válido.",
          locked_at: null,
        })
        .eq("id", row.id);
      continue;
    }

    const { data: claimed } = await params.admin
      .from("notification_outbox")
      .update({ locked_at: nowIso })
      .eq("id", row.id)
      .in("status", ["pending", "failed"])
      .or(`locked_at.is.null,locked_at.lt.${staleLockIso}`)
      .select("id")
      .maybeSingle();

    if (!claimed) continue;

    if (!evoCache.has(row.organization_id)) {
      const { data: evo } = await params.admin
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
      await params.admin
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
      await params.admin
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

      await params.admin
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

  return {
    processed: (candidates ?? []).length,
    sent,
    failed,
    skippedNotConfigured,
  };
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

  const auth = await authorizeServiceNoteAlertsCaller({
    req,
    supabaseUrl,
    serviceRoleKey,
    admin,
  });

  if (!auth.authorized) {
    return new Response(
      JSON.stringify({ ok: false, error: "Não autorizado." }),
      { status: 401, headers: { "Content-Type": "application/json" } },
    );
  }

  const body = (await req.json().catch(() => ({}))) as {
    mode?: "daily" | "retry_only";
    organizationId?: string;
    dateKey?: string;
    trigger?: string;
  };

  const mode = body.mode === "retry_only" ? "retry_only" : "daily";
  const trigger: "pg_cron" | "manual" = !auth.isCron
    ? "manual"
    : body.trigger === "manual"
      ? "manual"
      : "pg_cron";
  const dateKey =
    typeof body.dateKey === "string" && isValidIsoDateKey(body.dateKey.trim())
      ? body.dateKey.trim()
      : getSaoPauloDateKey();

  const effectiveOrgId = !auth.isCron
    ? auth.scopedOrgId ?? undefined
    : typeof body.organizationId === "string" && body.organizationId.trim()
      ? body.organizationId.trim()
      : undefined;

  try {
    if (mode === "retry_only") {
      const stats = await dispatchServiceNoteAlertOutboxRows({
        admin,
        organizationId: effectiveOrgId,
      });

      if (effectiveOrgId && stats.processed > 0) {
        await admin.from("audit_events").insert({
          organization_id: effectiveOrgId,
          actor_id: auth.actorId,
          action: "service_note_alerts.retry_executed",
          entity_type: "notification_outbox",
          entity_id: effectiveOrgId,
          metadata_sanitized: {
            mode,
            date_key: dateKey,
            trigger,
            ...stats,
          },
        });
      }

      return new Response(
        JSON.stringify({
          ok: true,
          mode,
          trigger,
          dateKey,
          pendingItemsCount: 0,
          totalRecipients: 0,
          queued: 0,
          deduped: 0,
          skippedEmpty: 0,
          ...stats,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }

    let orgsQuery = admin.from("organizations").select("id, name");
    if (effectiveOrgId) {
      orgsQuery = orgsQuery.eq("id", effectiveOrgId);
    }
    const { data: orgs, error: orgErr } = await orgsQuery;
    if (orgErr) {
      throw new Error(sanitizeTechnicalError(orgErr.message));
    }

    let pendingItemsCount = 0;
    let totalRecipients = 0;
    let queued = 0;
    let deduped = 0;
    let skippedEmpty = 0;
    const totalDispatch: DispatchStats = {
      processed: 0,
      sent: 0,
      failed: 0,
      skippedNotConfigured: 0,
    };

    const batchNonce = crypto.randomUUID();

    for (const org of orgs ?? []) {
      const { data: noteRows, error: noteErr } = await admin
        .from("service_notes")
        .select("id, description, is_completed, created_at")
        .eq("organization_id", org.id)
        .eq("is_completed", false)
        .order("created_at", { ascending: false });

      if (noteErr) {
        throw new Error(sanitizeTechnicalError(noteErr.message));
      }

      const items: DailyAlertServiceNoteItem[] = (noteRows ?? []).map((n) => ({
        id: n.id,
        description: n.description,
        isCompleted: Boolean(n.is_completed),
      }));

      const pendingItems = filterPendingServiceNotes(items);
      const messageText = buildDailyServiceNoteAlertMessage({
        items: pendingItems,
        dateKey,
      });

      if (!messageText) {
        skippedEmpty += 1;
        continue;
      }

      pendingItemsCount += pendingItems.length;

      const [{ data: authRows }, { data: profiles }, { data: evo }] =
        await Promise.all([
          admin
            .from("whatsapp_agent_authorizations")
            .select(
              "id, user_id, phone_e164, label, is_active, receives_service_note_alerts",
            )
            .eq("organization_id", org.id)
            .eq("is_active", true)
            .eq("receives_service_note_alerts", true),
          admin
            .from("profiles")
            .select("user_id, name, role, status")
            .eq("organization_id", org.id)
            .eq("status", "active"),
          admin
            .from("evolution_settings")
            .select("is_active, base_url, instance_name, api_key")
            .eq("organization_id", org.id)
            .maybeSingle(),
        ]);

      const activeProfileById = new Map(
        (profiles ?? []).map((p) => [p.user_id as string, p]),
      );
      const candidateUserIds = Array.from(
        new Set((authRows ?? []).map((a) => a.user_id as string)),
      );

      if (candidateUserIds.length === 0) continue;

      const [{ data: perms }, { data: prefs }] = await Promise.all([
        admin
          .from("module_permissions")
          .select("user_id, can_view")
          .eq("organization_id", org.id)
          .eq("module_key", "anotacoes_servicos")
          .in("user_id", candidateUserIds),
        admin
          .from("notification_preferences")
          .select("user_id, whatsapp_notifications_enabled")
          .eq("organization_id", org.id)
          .in("user_id", candidateUserIds),
      ]);

      const canViewSet = new Set(
        (perms ?? []).filter((p) => p.can_view).map((p) => p.user_id as string),
      );
      const whatsappDisabledSet = new Set(
        (prefs ?? [])
          .filter((p) => p.whatsapp_notifications_enabled === false)
          .map((p) => p.user_id as string),
      );

      const eligibleByUser = new Map<
        string,
        { userId: string; name: string; phoneE164: string }
      >();

      for (const authRow of authRows ?? []) {
        const prof = activeProfileById.get(authRow.user_id);
        if (!prof) continue;
        const hasView =
          prof.role === "administrador" || canViewSet.has(prof.user_id);
        if (!hasView) continue;
        if (whatsappDisabledSet.has(prof.user_id)) continue;

        const phoneE164 = normalizeWhatsappPhone(authRow.phone_e164);
        if (!phoneE164) continue;

        if (!eligibleByUser.has(prof.user_id)) {
          eligibleByUser.set(prof.user_id, {
            userId: prof.user_id,
            name: prof.name,
            phoneE164,
          });
        }
      }

      if (eligibleByUser.size === 0) continue;

      const evoConfigured = Boolean(
        evo?.is_active && evo?.base_url && evo?.instance_name && evo?.api_key,
      );
      const scheduledIso = getSaoPaulo0900ScheduledIso(dateKey);
      const effectiveScheduledFor =
        new Date(scheduledIso).getTime() > Date.now() && trigger !== "manual"
          ? scheduledIso
          : new Date().toISOString();
      const payloadHash = await sha256HexString(messageText);

      let orgQueued = 0;
      let orgDeduped = 0;

      for (const recipient of eligibleByUser.values()) {
        totalRecipients += 1;

        const dedupeKey = buildServiceNoteAlertDedupeKey({
          userId: recipient.userId,
          dateKey,
          trigger,
          nonce: batchNonce,
        });

        const { data: insertedRows, error: insertErr } = await admin
          .from("notification_outbox")
          .upsert(
            {
              organization_id: org.id,
              channel: "whatsapp",
              event_type:
                trigger === "manual"
                  ? SERVICE_NOTE_ALERT_EVENT_TYPES.manual
                  : SERVICE_NOTE_ALERT_EVENT_TYPES.daily,
              entity_type: SERVICE_NOTE_ALERT_ENTITY_TYPE,
              entity_id: recipient.userId,
              recipient_user_id: recipient.userId,
              recipient_phone: recipient.phoneE164,
              recipient_name: recipient.name,
              dedupe_key: dedupeKey,
              payload_hash: payloadHash,
              message_text: messageText,
              metadata: {
                dateKey,
                trigger,
                pendingItemsCount: pendingItems.length,
                timezone: SERVICE_NOTE_ALERT_TIMEZONE,
              },
              status: "pending",
              last_error: evoConfigured
                ? null
                : "Evolution API inativa ou sem credenciais configuradas.",
              scheduled_for: effectiveScheduledFor,
              created_by: auth.actorId,
            },
            { onConflict: "organization_id,dedupe_key", ignoreDuplicates: true },
          )
          .select("id");

        if (insertErr) {
          throw new Error(sanitizeTechnicalError(insertErr.message));
        }

        if ((insertedRows ?? []).length > 0) {
          queued += 1;
          orgQueued += 1;
        } else {
          deduped += 1;
          orgDeduped += 1;
        }
      }

      const dispatchStats = await dispatchServiceNoteAlertOutboxRows({
        admin,
        organizationId: org.id,
      });

      totalDispatch.processed += dispatchStats.processed;
      totalDispatch.sent += dispatchStats.sent;
      totalDispatch.failed += dispatchStats.failed;
      totalDispatch.skippedNotConfigured += dispatchStats.skippedNotConfigured;

      await admin.from("audit_events").insert({
        organization_id: org.id,
        actor_id: auth.actorId,
        action:
          trigger === "manual"
            ? "service_note_alerts.manual_dispatched"
            : "service_note_alerts.cron_executed",
        entity_type: "notification_outbox",
        entity_id: org.id,
        metadata_sanitized: {
          mode,
          trigger,
          date_key: dateKey,
          pending_items_count: pendingItems.length,
          recipients_count: eligibleByUser.size,
          queued: orgQueued,
          deduped: orgDeduped,
          ...dispatchStats,
        },
      });
    }

    return new Response(
      JSON.stringify({
        ok: true,
        mode,
        trigger,
        dateKey,
        pendingItemsCount,
        totalRecipients,
        queued,
        deduped,
        skippedEmpty,
        ...totalDispatch,
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ ok: false, error: sanitizeTechnicalError(err) }),
      { status: 500, headers: { "Content-Type": "application/json" } },
    );
  }
});
