import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import type { ServerSessionContext } from "@/lib/auth/server-context";
import { hasModulePermission } from "@/lib/auth/guards";
import { AppError } from "@/lib/errors/app-error";
import { formatDateTimeBr } from "@/lib/format/br";
import {
  getSaoPauloDateKey,
  parseSaoPauloDateTimeToIso,
} from "@/lib/agenda/timezone";
import { formatQuoteCode } from "@/lib/comercial/types";
import { buildDailySummaryForUser } from "@/lib/lembretes/summary";
import type {
  LembretesDashboardData,
  ListRemindersFilter,
  NotificationPreferencesView,
  ReminderOrigin,
  ReminderOutboxItemView,
  ReminderSourceType,
  ReminderStatus,
  ReminderView,
  RemindersSummaryCounts,
} from "@/lib/lembretes/types";
import {
  DEFAULT_REMINDER_LEAD_MINUTES,
  type ValidatedPreferencesInput,
  type ValidatedReminderInput,
} from "@/lib/lembretes/validators";

type ReminderRow = Database["public"]["Tables"]["reminders"]["Row"];

function mapReminderError(error: { code?: string; message?: string }): AppError {
  if (error.code === "42501") return new AppError("FORBIDDEN");
  if (error.code === "23503") {
    return new AppError("NOT_FOUND", "Cliente ou registro vinculado não encontrado.");
  }
  if (error.code === "P0002") {
    return new AppError("NOT_FOUND", "Lembrete não encontrado.");
  }
  return new AppError(
    "INTERNAL_ERROR",
    "Não foi possível processar a solicitação de lembrete.",
  );
}

async function fetchClientMap(
  supabase: SupabaseClient<Database>,
  clientIds: (string | null)[],
): Promise<Map<string, string>> {
  const uniqueIds = Array.from(
    new Set(clientIds.filter((id): id is string => Boolean(id))),
  );
  const map = new Map<string, string>();
  if (uniqueIds.length === 0) return map;

  const { data } = await supabase.rpc("get_lembretes_client_labels", {
    p_client_ids: uniqueIds,
  });
  for (const row of data ?? []) {
    map.set(row.id, row.display_name);
  }
  return map;
}

function mapReminderRow(
  row: ReminderRow,
  clientMap: Map<string, string>,
  todayKey: string,
  nowMs: number,
): ReminderView {
  const dueDateKey = getSaoPauloDateKey(row.due_at);
  const dueMs = new Date(row.due_at).getTime();
  return {
    id: row.id,
    organizationId: row.organization_id,
    ownerUserId: row.owner_user_id,
    clientId: row.client_id,
    clientName: row.client_id
      ? (clientMap.get(row.client_id) ?? null)
      : (row.client_label ?? null),
    sourceType: row.source_type as ReminderSourceType,
    sourceId: row.source_id,
    title: row.title,
    description: row.description,
    dueAt: row.due_at,
    dueDateKey,
    isOverdue: row.status === "pending" && Number.isFinite(dueMs) && dueMs < nowMs,
    isDueToday: row.status === "pending" && dueDateKey === todayKey,
    status: row.status as ReminderStatus,
    origin: row.origin as ReminderOrigin,
    completedAt: row.completed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function getOrCreatePreferences(
  supabase: SupabaseClient<Database>,
  ctx: ServerSessionContext,
): Promise<NotificationPreferencesView> {
  const { data } = await supabase
    .from("notification_preferences")
    .select("*")
    .eq("user_id", ctx.userId)
    .maybeSingle();

  if (data) {
    return {
      userId: data.user_id,
      organizationId: data.organization_id,
      dailySummaryEnabled: data.daily_summary_enabled,
      dailySummaryTime: data.daily_summary_time,
      timezone: data.timezone,
      quoteRemindersEnabled: data.quote_reminders_enabled,
      whatsappNotificationsEnabled: data.whatsapp_notifications_enabled,
      reminderLeadMinutes: data.reminder_lead_minutes,
      updatedAt: data.updated_at,
    };
  }

  return {
    userId: ctx.userId,
    organizationId: ctx.organizationId,
    dailySummaryEnabled: true,
    dailySummaryTime: "07:00",
    timezone: "America/Sao_Paulo",
    quoteRemindersEnabled: false,
    whatsappNotificationsEnabled: true,
    reminderLeadMinutes: DEFAULT_REMINDER_LEAD_MINUTES,
    updatedAt: null,
  };
}

export async function updatePreferences(
  supabase: SupabaseClient<Database>,
  ctx: ServerSessionContext,
  input: ValidatedPreferencesInput,
): Promise<NotificationPreferencesView> {
  const { data, error } = await supabase
    .from("notification_preferences")
    .upsert(
      {
        user_id: ctx.userId,
        organization_id: ctx.organizationId,
        daily_summary_enabled: input.dailySummaryEnabled,
        daily_summary_time: input.dailySummaryTime,
        timezone: "America/Sao_Paulo",
        quote_reminders_enabled: input.quoteRemindersEnabled,
        whatsapp_notifications_enabled: input.whatsappNotificationsEnabled,
        reminder_lead_minutes: input.reminderLeadMinutes,
      },
      { onConflict: "user_id" },
    )
    .select("*")
    .single();

  if (error || !data) {
    throw mapReminderError(error ?? {});
  }

  return {
    userId: data.user_id,
    organizationId: data.organization_id,
    dailySummaryEnabled: data.daily_summary_enabled,
    dailySummaryTime: data.daily_summary_time,
    timezone: data.timezone,
    quoteRemindersEnabled: data.quote_reminders_enabled,
    whatsappNotificationsEnabled: data.whatsapp_notifications_enabled,
    reminderLeadMinutes: data.reminder_lead_minutes,
    updatedAt: data.updated_at,
  };
}

/**
 * Sincroniza lembretes automáticos do próprio usuário com base nas origens obrigatórias
 * (Agenda + Próximos contatos do CRM) e opcional configurável (Orçamentos enviados).
 */
export async function syncAutomaticRemindersForUser(
  supabase: SupabaseClient<Database>,
  ctx: ServerSessionContext,
  quoteRemindersEnabled: boolean,
): Promise<void> {
  const tasks: Promise<void>[] = [];

  // 1. Agenda obrigatória do usuário
  if (hasModulePermission(ctx, "agenda", "view")) {
    tasks.push(
      (async () => {
        const [assignedRes, createdRes] = await Promise.all([
          supabase
            .from("appointment_assignees")
            .select("appointment_id")
            .eq("organization_id", ctx.organizationId)
            .eq("user_id", ctx.userId),
          supabase
            .from("appointments")
            .select("id")
            .eq("organization_id", ctx.organizationId)
            .eq("creator_id", ctx.userId),
        ]);

        const ids = Array.from(
          new Set([
            ...(assignedRes.data ?? []).map((r) => r.appointment_id),
            ...(createdRes.data ?? []).map((r) => r.id),
          ]),
        );

        if (ids.length === 0) return;

        const { data: appts } = await supabase
          .from("appointments")
          .select("id, title, starts_at, status, client_id, address")
          .eq("organization_id", ctx.organizationId)
          .in("id", ids)
          .limit(50);

        await Promise.all(
          (appts ?? []).map((appt) =>
            supabase.rpc("sync_system_reminders_for_source", {
              p_source_type: "appointment",
              p_source_id: appt.id,
              p_owner_user_ids: [ctx.userId],
              p_client_id: appt.client_id,
              p_title: `Agenda: ${appt.title}`,
              p_description: appt.address
                ? `Local: ${appt.address}`
                : "Compromisso agendado.",
              p_due_at: appt.starts_at,
              p_active: appt.status === "scheduled",
            }),
          ),
        );
      })(),
    );
  }

  // 2. Próximos contatos CRM obrigatórios
  if (hasModulePermission(ctx, "crm", "view")) {
    tasks.push(
      (async () => {
        const { data: interactions } = await supabase
          .from("client_interactions")
          .select("id, client_id, next_contact_at, description")
          .eq("organization_id", ctx.organizationId)
          .eq("actor_id", ctx.userId)
          .not("next_contact_at", "is", null)
          .order("next_contact_at", { ascending: false })
          .limit(40);

        const rows = (interactions ?? []).filter((r) =>
          Boolean(r.next_contact_at),
        );
        if (rows.length === 0) return;

        const clientMap = await fetchClientMap(
          supabase,
          rows.map((r) => r.client_id),
        );

        await Promise.all(
          rows.map((row) =>
            supabase.rpc("sync_system_reminders_for_source", {
              p_source_type: "crm_next_contact",
              p_source_id: row.id,
              p_owner_user_ids: [ctx.userId],
              p_client_id: row.client_id,
              p_title: `Retornar contato: ${clientMap.get(row.client_id) ?? "Cliente"}`,
              p_description: row.description.slice(0, 300),
              p_due_at: row.next_contact_at!,
              p_active: true,
            }),
          ),
        );
      })(),
    );
  }

  // 3. Orçamentos enviados (opcional configurável via notification_preferences)
  if (hasModulePermission(ctx, "orcamentos", "view")) {
    tasks.push(
      (async () => {
        const { data: quotes } = await supabase
          .from("quotes")
          .select("id, sequential_number, client_id, valid_until, status")
          .eq("organization_id", ctx.organizationId)
          .eq("created_by", ctx.userId)
          .order("updated_at", { ascending: false })
          .limit(40);

        const rows = quotes ?? [];
        if (rows.length === 0) return;

        const clientMap = await fetchClientMap(
          supabase,
          rows.map((q) => q.client_id),
        );

        await Promise.all(
          rows.map((q) => {
            const active = quoteRemindersEnabled && q.status === "enviado";
            const dueIso =
              parseSaoPauloDateTimeToIso(`${q.valid_until}T09:00`) ??
              new Date().toISOString();
            const clientName = clientMap.get(q.client_id) ?? "Cliente";
            return supabase.rpc("sync_system_reminders_for_source", {
              p_source_type: "quote",
              p_source_id: q.id,
              p_owner_user_ids: [ctx.userId],
              p_client_id: q.client_id,
              p_title: `Acompanhar orçamento ${formatQuoteCode(q.sequential_number)} (${clientName})`,
              p_description: `Proposta enviada com validade até ${q.valid_until.split("-").reverse().join("/")}.`,
              p_due_at: dueIso,
              p_active: active,
            });
          }),
        );
      })(),
    );
  }

  await Promise.all(tasks);
}

export async function listMyReminders(
  supabase: SupabaseClient<Database>,
  ctx: ServerSessionContext,
  filter: ListRemindersFilter = {},
): Promise<{ reminders: ReminderView[]; counts: RemindersSummaryCounts }> {
  const { data, error } = await supabase
    .from("reminders")
    .select("*")
    .eq("organization_id", ctx.organizationId)
    .eq("owner_user_id", ctx.userId)
    .order("due_at", { ascending: true });

  if (error) {
    throw mapReminderError(error);
  }

  const rows = data ?? [];
  const clientMap = await fetchClientMap(
    supabase,
    rows.map((r) => r.client_id),
  );
  const todayKey = getSaoPauloDateKey();
  const nowMs = Date.now();
  const mappedAll = rows.map((r) =>
    mapReminderRow(r, clientMap, todayKey, nowMs),
  );

  const counts: RemindersSummaryCounts = {
    pending: mappedAll.filter((r) => r.status === "pending").length,
    overdue: mappedAll.filter((r) => r.isOverdue).length,
    today: mappedAll.filter((r) => r.isDueToday).length,
    done: mappedAll.filter((r) => r.status === "done").length,
    cancelled: mappedAll.filter((r) => r.status === "cancelled").length,
  };

  const term = (filter.search ?? "").trim().toLowerCase();
  const filtered = mappedAll.filter((r) => {
    if (filter.status && filter.status !== "all" && r.status !== filter.status) {
      return false;
    }
    if (
      filter.sourceType &&
      filter.sourceType !== "all" &&
      r.sourceType !== filter.sourceType
    ) {
      return false;
    }
    if (!term) return true;
    return (
      r.title.toLowerCase().includes(term) ||
      (r.description?.toLowerCase().includes(term) ?? false) ||
      (r.clientName?.toLowerCase().includes(term) ?? false)
    );
  });

  return { reminders: filtered, counts };
}

export async function getReminderById(
  supabase: SupabaseClient<Database>,
  ctx: ServerSessionContext,
  reminderId: string,
): Promise<ReminderView | null> {
  const { data, error } = await supabase
    .from("reminders")
    .select("*")
    .eq("organization_id", ctx.organizationId)
    .eq("owner_user_id", ctx.userId)
    .eq("id", reminderId)
    .maybeSingle();

  if (error) throw mapReminderError(error);
  if (!data) return null;

  const clientMap = await fetchClientMap(supabase, [data.client_id]);
  return mapReminderRow(
    data,
    clientMap,
    getSaoPauloDateKey(),
    Date.now(),
  );
}

export async function createManualReminder(
  supabase: SupabaseClient<Database>,
  ctx: ServerSessionContext,
  input: ValidatedReminderInput,
  origin: ReminderOrigin = "web",
  whatsappNotify = true,
): Promise<ReminderView> {
  const { data, error } = await supabase
    .from("reminders")
    .insert({
      organization_id: ctx.organizationId,
      owner_user_id: ctx.userId,
      client_id: input.clientId,
      source_type: origin === "whatsapp_agent" ? "agent_whatsapp" : "manual",
      source_id: null,
      title: input.title,
      description: input.description,
      due_at: input.dueAtIso,
      status: "pending",
      origin,
      whatsapp_notify: whatsappNotify,
      created_by: ctx.userId,
      updated_by: ctx.userId,
    })
    .select("*")
    .single();

  if (error || !data) {
    throw mapReminderError(error ?? {});
  }

  const clientMap = await fetchClientMap(supabase, [data.client_id]);
  return mapReminderRow(
    data,
    clientMap,
    getSaoPauloDateKey(),
    Date.now(),
  );
}

export async function updateManualReminder(
  supabase: SupabaseClient<Database>,
  ctx: ServerSessionContext,
  reminderId: string,
  input: ValidatedReminderInput,
): Promise<ReminderView> {
  const { data, error } = await supabase
    .from("reminders")
    .update({
      client_id: input.clientId,
      title: input.title,
      description: input.description,
      due_at: input.dueAtIso,
      updated_by: ctx.userId,
    })
    .eq("organization_id", ctx.organizationId)
    .eq("owner_user_id", ctx.userId)
    .eq("id", reminderId)
    .select("*")
    .maybeSingle();

  if (error) throw mapReminderError(error);
  if (!data) throw new AppError("NOT_FOUND", "Lembrete não encontrado.");

  const clientMap = await fetchClientMap(supabase, [data.client_id]);
  return mapReminderRow(
    data,
    clientMap,
    getSaoPauloDateKey(),
    Date.now(),
  );
}

export async function setReminderStatus(
  supabase: SupabaseClient<Database>,
  ctx: ServerSessionContext,
  reminderId: string,
  status: ReminderStatus,
): Promise<ReminderView> {
  const { data, error } = await supabase
    .from("reminders")
    .update({
      status,
      completed_at: status === "done" ? new Date().toISOString() : null,
      updated_by: ctx.userId,
    })
    .eq("organization_id", ctx.organizationId)
    .eq("owner_user_id", ctx.userId)
    .eq("id", reminderId)
    .select("*")
    .maybeSingle();

  if (error) throw mapReminderError(error);
  if (!data) throw new AppError("NOT_FOUND", "Lembrete não encontrado.");

  const clientMap = await fetchClientMap(supabase, [data.client_id]);
  return mapReminderRow(
    data,
    clientMap,
    getSaoPauloDateKey(),
    Date.now(),
  );
}

export async function deleteManualReminder(
  supabase: SupabaseClient<Database>,
  ctx: ServerSessionContext,
  reminderId: string,
): Promise<void> {
  const { error, count } = await supabase
    .from("reminders")
    .delete({ count: "exact" })
    .eq("organization_id", ctx.organizationId)
    .eq("owner_user_id", ctx.userId)
    .eq("id", reminderId);

  if (error) throw mapReminderError(error);
  if (!count) throw new AppError("NOT_FOUND", "Lembrete não encontrado.");
}

export async function listMyOutboxItems(
  supabase: SupabaseClient<Database>,
  ctx: ServerSessionContext,
): Promise<ReminderOutboxItemView[]> {
  const { data } = await supabase
    .from("notification_outbox")
    .select("*")
    .eq("organization_id", ctx.organizationId)
    .eq("recipient_user_id", ctx.userId)
    .in("entity_type", ["reminder", "daily_summary"])
    .order("created_at", { ascending: false })
    .limit(20);

  return (data ?? []).map((row) => ({
    id: row.id,
    entityType: row.entity_type,
    entityId: row.entity_id,
    eventType: row.event_type,
    recipientPhone: row.recipient_phone,
    status: row.status as ReminderOutboxItemView["status"],
    lastError: row.last_error,
    messageText: row.message_text,
    scheduledFor: row.scheduled_for,
    sentAt: row.sent_at,
    createdAt: row.created_at,
  }));
}

export async function enqueueReminderNotification(
  supabase: SupabaseClient<Database>,
  reminder: ReminderView,
): Promise<{ queued: boolean; deduped: boolean; status: string }> {
  const whenLabel = formatDateTimeBr(reminder.dueAt);
  const message = `🔔 Lembrete GSI: *${reminder.title}*\nHorário: ${whenLabel}${reminder.clientName ? `\nCliente: ${reminder.clientName}` : ""}${reminder.description ? `\nObs.: ${reminder.description}` : ""}`;
  const payloadHash = createHash("sha256").update(message).digest("hex");
  const dedupeKey = `reminder:${reminder.id}:${reminder.dueAt}`;

  const { data, error } = await supabase.rpc("enqueue_lembrete_outbox", {
    p_entity_type: "reminder",
    p_entity_id: reminder.id,
    p_event_type: "reminder_due",
    p_dedupe_key: dedupeKey,
    p_payload_hash: payloadHash,
    p_message_text: message,
    p_scheduled_for: reminder.dueAt,
    p_metadata: { source_type: reminder.sourceType },
  });

  if (error || !data || typeof data !== "object" || Array.isArray(data)) {
    throw mapReminderError(error ?? {});
  }
  const res = data as { queued?: boolean; deduped?: boolean; status?: string };
  return {
    queued: Boolean(res.queued),
    deduped: Boolean(res.deduped),
    status: res.status ?? "pending",
  };
}

export async function enqueueDailySummaryForUser(
  supabase: SupabaseClient<Database>,
  ctx: ServerSessionContext,
  dateKey?: string,
): Promise<{
  queued: boolean;
  deduped: boolean;
  status: string;
  summary: Awaited<ReturnType<typeof buildDailySummaryForUser>>;
}> {
  const prefs = await getOrCreatePreferences(supabase, ctx);
  const summary = await buildDailySummaryForUser(supabase, ctx, {
    dateKey,
    scheduledTime: prefs.dailySummaryTime,
  });

  const scheduledIso =
    parseSaoPauloDateTimeToIso(
      `${summary.dateKey}T${prefs.dailySummaryTime}`,
    ) ?? new Date().toISOString();

  const { data, error } = await supabase.rpc("enqueue_lembrete_outbox", {
    p_entity_type: "daily_summary",
    p_entity_id: ctx.userId,
    p_event_type: "daily_summary_0700",
    p_dedupe_key: summary.dedupeKey,
    p_payload_hash: summary.payloadHash,
    p_message_text: summary.formattedMessage,
    p_scheduled_for: scheduledIso,
    p_metadata: {
      dateKey: summary.dateKey,
      scheduledTime: prefs.dailySummaryTime,
      timezone: prefs.timezone,
    },
  });

  if (error || !data || typeof data !== "object" || Array.isArray(data)) {
    throw mapReminderError(error ?? {});
  }
  const res = data as { queued?: boolean; deduped?: boolean; status?: string };
  return {
    queued: Boolean(res.queued),
    deduped: Boolean(res.deduped),
    status: res.status ?? "pending",
    summary,
  };
}

export async function loadLembretesDashboardData(
  supabase: SupabaseClient<Database>,
  ctx: ServerSessionContext,
  filter: ListRemindersFilter = {},
): Promise<LembretesDashboardData> {
  const [preferences, outboxItems, evoRes] = await Promise.all([
    getOrCreatePreferences(supabase, ctx),
    listMyOutboxItems(supabase, ctx),
    ctx.role === "administrador"
      ? supabase
          .from("evolution_settings")
          .select("is_active")
          .eq("organization_id", ctx.organizationId)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  await syncAutomaticRemindersForUser(
    supabase,
    ctx,
    preferences.quoteRemindersEnabled,
  );

  const [{ reminders, counts }, summaryPreview] = await Promise.all([
    listMyReminders(supabase, ctx, filter),
    buildDailySummaryForUser(supabase, ctx, {
      scheduledTime: preferences.dailySummaryTime,
    }),
  ]);

  return {
    reminders,
    counts,
    preferences,
    summaryPreview,
    outboxItems,
    evolutionActive: Boolean(evoRes.data?.is_active),
    hasOwnerPhone: Boolean(ctx.phone),
  };
}
