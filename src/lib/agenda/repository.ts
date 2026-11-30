import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/types/database";
import type { ServerSessionContext } from "@/lib/auth/server-context";
import { hasModulePermission } from "@/lib/auth/guards";
import { AppError } from "@/lib/errors/app-error";
import type { ValidatedAppointmentInput } from "@/lib/agenda/validators";
import { computeRescheduledRange } from "@/lib/agenda/timezone";
import { filterAgendaClientsByPrefix } from "@/lib/agenda/client-search";
import {
  computeAppointmentPayloadHash,
  planAppointmentOutboxNotifications,
  queuedSpec04OutboxAdapter,
  type OutboxEnqueueResult,
  type WhatsAppOutboxAdapter,
} from "@/lib/agenda/notifications";
import type {
  AgendaClientOption,
  AgendaListResponse,
  AgendaMemberOption,
  AgendaScopeFilter,
  AppointmentAssigneeView,
  AppointmentAuthorizationScope,
  AppointmentDetailView,
  AppointmentHistoryEventType,
  AppointmentHistoryView,
  AppointmentKind,
  AppointmentOutboxItemView,
  AppointmentOutboxSummary,
  AppointmentStatus,
  AppointmentView,
} from "@/lib/agenda/types";

type AppointmentRow = Database["public"]["Tables"]["appointments"]["Row"];

interface HydrateContextMaps {
  membersMap: Map<string, AgendaMemberOption>;
  clientsMap: Map<
    string,
    { displayName: string; contactName: string | null }
  >;
}

function maskPhoneLastDigits(phone: string | null): string | null {
  if (!phone) return null;
  const trimmed = phone.trim();
  if (trimmed.length <= 4) return "••••";
  return `••••${trimmed.slice(-4)}`;
}

function emptyOutboxSummary(): AppointmentOutboxSummary {
  return {
    total: 0,
    pending: 0,
    sent: 0,
    failed: 0,
    skippedNoPhone: 0,
  };
}

export async function listAgendaMembers(
  supabase: SupabaseClient<Database>,
  userIds?: string[],
): Promise<AgendaMemberOption[]> {
  const { data, error } = await supabase.rpc("get_agenda_members", {
    p_user_ids: userIds && userIds.length > 0 ? userIds : null,
  });

  if (error) {
    if (error.code === "42501") {
      throw new AppError("FORBIDDEN");
    }
    throw new AppError("INTERNAL_ERROR", "Falha ao carregar colaboradores da agenda.");
  }

  return (data ?? []).map((row) => ({
    userId: row.user_id,
    name: row.name,
    role: row.role === "administrador" ? "administrador" : "usuario",
    status:
      row.status === "active"
        ? "active"
        : row.status === "disabled"
          ? "disabled"
          : "pending",
    hasPhone: Boolean(row.has_phone),
  }));
}

export async function listAgendaClientOptions(
  supabase: SupabaseClient<Database>,
  search?: string,
  limit = 60,
): Promise<AgendaClientOption[]> {
  const cleanSearch = search?.trim() ?? "";
  const { data, error } = await supabase.rpc("get_agenda_client_options", {
    p_search: cleanSearch || null,
    p_limit: cleanSearch ? 100 : limit,
  });

  if (error) {
    if (error.code === "42501") {
      throw new AppError("FORBIDDEN");
    }
    throw new AppError("INTERNAL_ERROR", "Falha ao listar clientes para a agenda.");
  }

  const mapped: AgendaClientOption[] = (data ?? []).map((row) => ({
    id: row.id,
    kind: row.kind === "pj" ? "pj" : "pf",
    displayName: row.display_name,
    legalName: row.legal_name,
    contactName: row.contact_name,
    addressSummary: row.address_summary,
    city: row.city,
    state: row.state,
  }));

  if (!cleanSearch) {
    return mapped.slice(0, limit);
  }

  return filterAgendaClientsByPrefix(mapped, cleanSearch).slice(0, limit);
}

async function resolveHydrationMaps(
  supabase: SupabaseClient<Database>,
  appointments: AppointmentRow[],
  extraUserIds: string[],
): Promise<HydrateContextMaps> {
  const userIdSet = new Set<string>(extraUserIds);
  const clientIdSet = new Set<string>();

  for (const appt of appointments) {
    if (appt.creator_id) userIdSet.add(appt.creator_id);
    if (appt.client_id) clientIdSet.add(appt.client_id);
  }

  const [members, clientLabelsRes] = await Promise.all([
    userIdSet.size > 0
      ? listAgendaMembers(supabase, Array.from(userIdSet))
      : Promise.resolve([]),
    clientIdSet.size > 0
      ? supabase.rpc("get_agenda_client_labels", {
          p_client_ids: Array.from(clientIdSet),
        })
      : Promise.resolve({ data: [], error: null }),
  ]);

  const membersMap = new Map<string, AgendaMemberOption>();
  for (const m of members) {
    membersMap.set(m.userId, m);
  }

  const clientsMap = new Map<
    string,
    { displayName: string; contactName: string | null }
  >();
  for (const c of clientLabelsRes.data ?? []) {
    clientsMap.set(c.id, {
      displayName: c.display_name,
      contactName: c.contact_name,
    });
  }

  return { membersMap, clientsMap };
}

function buildAppointmentView(params: {
  row: AppointmentRow;
  ctx: ServerSessionContext;
  assigneeUserIds: string[];
  maps: HydrateContextMaps;
  outboxSummary: AppointmentOutboxSummary;
}): AppointmentView {
  const { row, ctx, assigneeUserIds, maps, outboxSummary } = params;
  const isAdmin = ctx.role === "administrador";
  const isCreator = row.creator_id === ctx.userId;
  const isAssignee = assigneeUserIds.includes(ctx.userId);
  const canModuleEdit = hasModulePermission(ctx, "agenda", "edit");
  const canModuleDelete = hasModulePermission(ctx, "agenda", "delete");

  const assignees: AppointmentAssigneeView[] = assigneeUserIds.map((uid) => {
    const member = maps.membersMap.get(uid);
    return {
      userId: uid,
      name: member?.name ?? "Colaborador",
      role: member?.role ?? "usuario",
      status: member?.status ?? "active",
      hasPhone: member?.hasPhone ?? false,
    };
  });

  const clientInfo = row.client_id ? maps.clientsMap.get(row.client_id) : null;
  const creatorMember = row.creator_id
    ? maps.membersMap.get(row.creator_id)
    : null;

  return {
    id: row.id,
    organizationId: row.organization_id,
    clientId: row.client_id,
    // Cliente livre (não cadastrado) registrado pelo agente WhatsApp fica em client_label
    clientName: clientInfo?.displayName ?? row.client_label ?? null,
    clientContactName: clientInfo?.contactName ?? null,
    title: row.title,
    kind: row.kind,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    address: row.address,
    description: row.description,
    creatorId: row.creator_id,
    creatorName: creatorMember?.name ?? "Sistema",
    status: row.status,
    cancelledAt: row.cancelled_at,
    cancelReason: row.cancel_reason,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    assignees,
    outboxSummary,
    canEdit: canModuleEdit && (isAdmin || isCreator || isAssignee),
    canManageTeamAndCancel: canModuleEdit && (isAdmin || isCreator),
    canDelete: canModuleDelete && (isAdmin || isCreator),
  };
}

export async function listAppointments(
  supabase: SupabaseClient<Database>,
  ctx: ServerSessionContext,
  filter: {
    rangeStart: string;
    rangeEnd: string;
    scope?: AgendaScopeFilter;
    memberId?: string | null;
    status?: AppointmentStatus | "all";
  },
): Promise<AgendaListResponse> {
  const isAdmin = ctx.role === "administrador";
  const effectiveScope: AgendaScopeFilter =
    isAdmin && filter.scope === "team" ? "team" : "mine";

  const [members, apptRes] = await Promise.all([
    listAgendaMembers(supabase),
    (() => {
      let query = supabase
        .from("appointments")
        .select("*")
        .eq("organization_id", ctx.organizationId)
        .gte("starts_at", filter.rangeStart)
        .lte("starts_at", filter.rangeEnd);

      if (filter.status && filter.status !== "all") {
        query = query.eq("status", filter.status);
      }

      return query.order("starts_at", { ascending: true });
    })(),
  ]);

  if (apptRes.error) {
    if (apptRes.error.code === "42501") {
      throw new AppError("FORBIDDEN");
    }
    throw new AppError("INTERNAL_ERROR", "Falha ao consultar compromissos da agenda.");
  }

  const rows = apptRes.data ?? [];
  if (rows.length === 0) {
    return {
      items: [],
      members,
      rangeStart: filter.rangeStart,
      rangeEnd: filter.rangeEnd,
      summary: {
        total: 0,
        scheduled: 0,
        completed: 0,
        cancelled: 0,
        pendingNotices: 0,
        noPhoneNotices: 0,
      },
    };
  }

  const apptIds = rows.map((r) => r.id);
  const [{ data: assigneesRows, error: assignErr }, { data: outboxRows }] =
    await Promise.all([
      supabase
        .from("appointment_assignees")
        .select("appointment_id, user_id")
        .eq("organization_id", ctx.organizationId)
        .in("appointment_id", apptIds),
      supabase
        .from("notification_outbox")
        .select("entity_id, status")
        .eq("organization_id", ctx.organizationId)
        .eq("entity_type", "appointment")
        .in("entity_id", apptIds),
    ]);

  if (assignErr) {
    throw new AppError("INTERNAL_ERROR", "Falha ao carregar atribuições da agenda.");
  }

  const assigneesByAppt = new Map<string, string[]>();
  const extraUserIds: string[] = [];
  for (const row of assigneesRows ?? []) {
    const list = assigneesByAppt.get(row.appointment_id) ?? [];
    list.push(row.user_id);
    assigneesByAppt.set(row.appointment_id, list);
    extraUserIds.push(row.user_id);
  }

  const outboxByAppt = new Map<string, AppointmentOutboxSummary>();
  for (const row of outboxRows ?? []) {
    const summary = outboxByAppt.get(row.entity_id) ?? emptyOutboxSummary();
    summary.total += 1;
    if (row.status === "pending") summary.pending += 1;
    else if (row.status === "sent") summary.sent += 1;
    else if (row.status === "failed") summary.failed += 1;
    else if (row.status === "skipped_no_phone") summary.skippedNoPhone += 1;
    outboxByAppt.set(row.entity_id, summary);
  }

  const maps = await resolveHydrationMaps(supabase, rows, extraUserIds);
  for (const m of members) {
    maps.membersMap.set(m.userId, m);
  }

  let views = rows.map((row) =>
    buildAppointmentView({
      row,
      ctx,
      assigneeUserIds: assigneesByAppt.get(row.id) ?? [],
      maps,
      outboxSummary: outboxByAppt.get(row.id) ?? emptyOutboxSummary(),
    }),
  );

  // Filtro explícito de escopo na visualização admin ("Minha agenda" vs "Equipe")
  if (effectiveScope === "mine") {
    views = views.filter(
      (item) =>
        item.creatorId === ctx.userId ||
        item.assignees.some((a) => a.userId === ctx.userId),
    );
  } else if (isAdmin && filter.memberId) {
    views = views.filter((item) =>
      item.assignees.some((a) => a.userId === filter.memberId),
    );
  }

  const summary = {
    total: views.length,
    scheduled: views.filter((v) => v.status === "scheduled").length,
    completed: views.filter((v) => v.status === "completed").length,
    cancelled: views.filter((v) => v.status === "cancelled").length,
    pendingNotices: views.reduce((acc, v) => acc + v.outboxSummary.pending, 0),
    noPhoneNotices: views.reduce(
      (acc, v) => acc + v.outboxSummary.skippedNoPhone,
      0,
    ),
  };

  return {
    items: views,
    members,
    rangeStart: filter.rangeStart,
    rangeEnd: filter.rangeEnd,
    summary,
  };
}

export async function getAppointmentDetail(
  supabase: SupabaseClient<Database>,
  ctx: ServerSessionContext,
  appointmentId: string,
): Promise<AppointmentDetailView | null> {
  const { data: row, error } = await supabase
    .from("appointments")
    .select("*")
    .eq("organization_id", ctx.organizationId)
    .eq("id", appointmentId)
    .maybeSingle();

  if (error) {
    if (error.code === "42501") {
      throw new AppError("FORBIDDEN");
    }
    throw new AppError("INTERNAL_ERROR", "Falha ao carregar compromisso.");
  }

  if (!row) {
    return null;
  }

  const [assigneesRes, historyRes, outboxRes] = await Promise.all([
    supabase
      .from("appointment_assignees")
      .select("user_id")
      .eq("organization_id", ctx.organizationId)
      .eq("appointment_id", row.id),
    supabase
      .from("appointment_history")
      .select("*")
      .eq("organization_id", ctx.organizationId)
      .eq("appointment_id", row.id)
      .order("created_at", { ascending: false }),
    supabase
      .from("notification_outbox")
      .select(
        "id, event_type, recipient_user_id, recipient_name, recipient_phone, status, last_error, message_text, created_at, sent_at",
      )
      .eq("organization_id", ctx.organizationId)
      .eq("entity_type", "appointment")
      .eq("entity_id", row.id)
      .order("created_at", { ascending: false }),
  ]);

  const assigneeUserIds = (assigneesRes.data ?? []).map((a) => a.user_id);
  const historyRows = historyRes.data ?? [];
  const outboxRows = outboxRes.data ?? [];

  const extraIds = [
    ...assigneeUserIds,
    ...historyRows
      .map((h) => h.actor_id)
      .filter((id): id is string => Boolean(id)),
  ];

  const maps = await resolveHydrationMaps(supabase, [row], extraIds);

  const outboxSummary = emptyOutboxSummary();
  const outbox: AppointmentOutboxItemView[] = outboxRows.map((o) => {
    outboxSummary.total += 1;
    if (o.status === "pending") outboxSummary.pending += 1;
    else if (o.status === "sent") outboxSummary.sent += 1;
    else if (o.status === "failed") outboxSummary.failed += 1;
    else if (o.status === "skipped_no_phone") outboxSummary.skippedNoPhone += 1;

    return {
      id: o.id,
      eventType: o.event_type,
      recipientUserId: o.recipient_user_id,
      recipientName: o.recipient_name,
      phoneMasked: maskPhoneLastDigits(o.recipient_phone),
      status: o.status,
      lastError: o.last_error,
      messageText: o.message_text,
      createdAt: o.created_at,
      sentAt: o.sent_at,
    };
  });

  const history: AppointmentHistoryView[] = historyRows.map((h) => ({
    id: h.id,
    actorId: h.actor_id,
    actorName:
      (h.actor_id ? maps.membersMap.get(h.actor_id)?.name : null) ?? "Sistema",
    eventType: h.event_type,
    authorizationScope: h.authorization_scope,
    summary: h.summary,
    changes:
      h.changes && typeof h.changes === "object" && !Array.isArray(h.changes)
        ? (h.changes as Record<string, unknown>)
        : {},
    createdAt: h.created_at,
  }));

  const base = buildAppointmentView({
    row,
    ctx,
    assigneeUserIds,
    maps,
    outboxSummary,
  });

  return {
    ...base,
    history,
    outbox,
  };
}

export async function listAppointmentsForClientTab(
  supabase: SupabaseClient<Database>,
  ctx: ServerSessionContext,
  clientId: string,
): Promise<{
  hasAgendaPermission: boolean;
  items: AppointmentView[];
}> {
  if (!hasModulePermission(ctx, "agenda", "view")) {
    return { hasAgendaPermission: false, items: [] };
  }

  const { data: rows, error } = await supabase
    .from("appointments")
    .select("*")
    .eq("organization_id", ctx.organizationId)
    .eq("client_id", clientId)
    .order("starts_at", { ascending: false })
    .limit(25);

  if (error) {
    if (error.code === "42501") {
      return { hasAgendaPermission: false, items: [] };
    }
    throw new AppError(
      "INTERNAL_ERROR",
      "Falha ao carregar compromissos vinculados ao cliente.",
    );
  }

  const appts = rows ?? [];
  if (appts.length === 0) {
    return { hasAgendaPermission: true, items: [] };
  }

  const apptIds = appts.map((a) => a.id);
  const [{ data: assigneesRows }, { data: outboxRows }] = await Promise.all([
    supabase
      .from("appointment_assignees")
      .select("appointment_id, user_id")
      .eq("organization_id", ctx.organizationId)
      .in("appointment_id", apptIds),
    supabase
      .from("notification_outbox")
      .select("entity_id, status")
      .eq("organization_id", ctx.organizationId)
      .eq("entity_type", "appointment")
      .in("entity_id", apptIds),
  ]);

  const assigneesByAppt = new Map<string, string[]>();
  const extraUserIds: string[] = [];
  for (const row of assigneesRows ?? []) {
    const list = assigneesByAppt.get(row.appointment_id) ?? [];
    list.push(row.user_id);
    assigneesByAppt.set(row.appointment_id, list);
    extraUserIds.push(row.user_id);
  }

  const outboxByAppt = new Map<string, AppointmentOutboxSummary>();
  for (const row of outboxRows ?? []) {
    const summary = outboxByAppt.get(row.entity_id) ?? emptyOutboxSummary();
    summary.total += 1;
    if (row.status === "pending") summary.pending += 1;
    else if (row.status === "sent") summary.sent += 1;
    else if (row.status === "failed") summary.failed += 1;
    else if (row.status === "skipped_no_phone") summary.skippedNoPhone += 1;
    outboxByAppt.set(row.entity_id, summary);
  }

  const maps = await resolveHydrationMaps(supabase, appts, extraUserIds);
  const items = appts.map((row) =>
    buildAppointmentView({
      row,
      ctx,
      assigneeUserIds: assigneesByAppt.get(row.id) ?? [],
      maps,
      outboxSummary: outboxByAppt.get(row.id) ?? emptyOutboxSummary(),
    }),
  );

  return { hasAgendaPermission: true, items };
}

async function resolveClientNameAndCheckExists(
  supabase: SupabaseClient<Database>,
  clientId: string | null,
): Promise<string | null> {
  if (!clientId) return null;
  const { data, error } = await supabase.rpc("get_agenda_client_labels", {
    p_client_ids: [clientId],
  });
  if (error || !data || data.length === 0) {
    throw new AppError(
      "VALIDATION_ERROR",
      "O cliente vinculado não foi encontrado na sua organização.",
    );
  }
  return data[0].display_name;
}

export async function createAppointment(
  supabase: SupabaseClient<Database>,
  ctx: ServerSessionContext,
  input: ValidatedAppointmentInput,
  adapter: WhatsAppOutboxAdapter = queuedSpec04OutboxAdapter,
): Promise<{
  appointment: AppointmentDetailView;
  outboxResult: OutboxEnqueueResult;
}> {
  const clientName = await resolveClientNameAndCheckExists(
    supabase,
    input.clientId,
  );

  const members = await listAgendaMembers(supabase);
  const memberMap = new Map<string, AgendaMemberOption>();
  for (const m of members) {
    memberMap.set(m.userId, m);
  }

  for (const uid of input.assigneeIds) {
    if (!memberMap.has(uid)) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Um dos colaboradores selecionados não está disponível nesta organização.",
      );
    }
  }

  const { data: inserted, error: insertError } = await supabase
    .from("appointments")
    .insert({
      organization_id: ctx.organizationId,
      client_id: input.clientId,
      title: input.title,
      kind: input.kind,
      starts_at: input.startsAt,
      ends_at: input.endsAt,
      address: input.address,
      description: input.description,
      creator_id: ctx.userId,
      updated_by: ctx.userId,
      status: "scheduled",
    })
    .select("*")
    .single();

  if (insertError || !inserted) {
    if (insertError?.code === "42501") {
      throw new AppError("FORBIDDEN");
    }
    throw new AppError("INTERNAL_ERROR", "Falha ao criar compromisso na agenda.");
  }

  if (input.assigneeIds.length > 0) {
    const { error: assignErr } = await supabase
      .from("appointment_assignees")
      .insert(
        input.assigneeIds.map((uid) => ({
          appointment_id: inserted.id,
          user_id: uid,
          organization_id: ctx.organizationId,
          assigned_by: ctx.userId,
        })),
      );

    if (assignErr) {
      throw new AppError(
        "INTERNAL_ERROR",
        "Compromisso criado, mas falhou ao atribuir colaboradores.",
      );
    }
  }

  const authScope: AppointmentAuthorizationScope =
    ctx.role === "administrador" ? "admin_team" : "creator";

  const memberNamesById = new Map<string, string>();
  for (const m of members) {
    memberNamesById.set(m.userId, m.name);
  }

  const { entries } = planAppointmentOutboxNotifications({
    eventMode: "create",
    previousAssigneeIds: [],
    nextAssigneeIds: input.assigneeIds,
    previousPayloadHash: null,
    nextSource: {
      appointmentId: inserted.id,
      title: inserted.title,
      kind: inserted.kind,
      clientId: inserted.client_id,
      clientName,
      startsAt: inserted.starts_at,
      endsAt: inserted.ends_at,
      address: inserted.address,
      description: inserted.description,
      status: inserted.status,
    },
    memberNamesById,
  });

  // Eventos sem telefone NÃO falham o agendamento: enqueue registra skipped_no_phone em notification_outbox
  const outboxResult = await adapter.enqueueBatch(supabase, inserted.id, entries);

  await supabase.from("appointment_history").insert({
    organization_id: ctx.organizationId,
    appointment_id: inserted.id,
    actor_id: ctx.userId,
    event_type: "created",
    authorization_scope: authScope,
    summary:
      input.assigneeIds.length > 0
        ? `Compromisso criado e atribuído a ${input.assigneeIds.length} colaborador(es).`
        : "Compromisso criado na agenda.",
    changes: {
      title: inserted.title,
      kind: inserted.kind,
      clientName,
      startsAt: inserted.starts_at,
      assigneesCount: input.assigneeIds.length,
      outbox: outboxResult as unknown as Json,
    },
  });

  const detail = await getAppointmentDetail(supabase, ctx, inserted.id);
  if (!detail) {
    throw new AppError("INTERNAL_ERROR", "Falha ao recarregar compromisso criado.");
  }

  // SPEC-07: Compromisso na Agenda gera lembrete obrigatório para criador e técnicos atribuídos
  try {
    const ownerIds = Array.from(new Set([ctx.userId, ...input.assigneeIds]));
    await supabase.rpc("sync_system_reminders_for_source", {
      p_source_type: "appointment",
      p_source_id: inserted.id,
      p_owner_user_ids: ownerIds,
      p_client_id: inserted.client_id,
      p_title: `Agenda: ${inserted.title}`,
      p_description: inserted.address
        ? `Local: ${inserted.address}`
        : "Compromisso agendado.",
      p_due_at: inserted.starts_at,
      p_active: inserted.status === "scheduled",
    });
  } catch {
    // Não interrompe salvamento do compromisso se o sync falhar em ambiente parcial
  }

  return { appointment: detail, outboxResult };
}

export async function updateAppointment(
  supabase: SupabaseClient<Database>,
  ctx: ServerSessionContext,
  appointmentId: string,
  input: ValidatedAppointmentInput,
  adapter: WhatsAppOutboxAdapter = queuedSpec04OutboxAdapter,
): Promise<{
  appointment: AppointmentDetailView;
  outboxResult: OutboxEnqueueResult;
  changed: boolean;
}> {
  const existing = await getAppointmentDetail(supabase, ctx, appointmentId);
  if (!existing) {
    throw new AppError("NOT_FOUND", "Compromisso não encontrado ou sem acesso.");
  }

  const isAdmin = ctx.role === "administrador";
  const isCreator = existing.creatorId === ctx.userId;
  const isAssignee = existing.assignees.some((a) => a.userId === ctx.userId);

  if (!isAdmin && !isCreator && !isAssignee) {
    throw new AppError("FORBIDDEN");
  }

  const authScope: AppointmentAuthorizationScope = isAdmin
    ? "admin_team"
    : isCreator
      ? "creator"
      : "assignee";

  const prevAssigneeIds = existing.assignees.map((a) => a.userId).sort();
  const nextAssigneeIds = Array.from(new Set(input.assigneeIds)).sort();
  const assigneesChanged =
    prevAssigneeIds.length !== nextAssigneeIds.length ||
    prevAssigneeIds.some((id, idx) => id !== nextAssigneeIds[idx]);

  const statusChangedToCancelled =
    existing.status !== "cancelled" && input.status === "cancelled";
  const statusChangedToReopened =
    existing.status === "cancelled" && input.status !== "cancelled";

  // Colaborador apenas atribuído (não criador/admin) não pode reatribuir equipe nem cancelar/reabrir compromisso alheio
  if (!isAdmin && !isCreator) {
    if (assigneesChanged) {
      throw new AppError(
        "FORBIDDEN",
        "Apenas o criador do compromisso ou um administrador pode alterar colaboradores atribuídos.",
      );
    }
    if (statusChangedToCancelled || statusChangedToReopened) {
      throw new AppError(
        "FORBIDDEN",
        "Apenas o criador do compromisso ou um administrador pode cancelar ou reabrir este compromisso.",
      );
    }
  }

  const nextClientName =
    input.clientId === existing.clientId
      ? existing.clientName
      : await resolveClientNameAndCheckExists(supabase, input.clientId);

  const members = await listAgendaMembers(supabase);
  const memberMap = new Map<string, AgendaMemberOption>();
  const memberNamesById = new Map<string, string>();
  for (const m of members) {
    memberMap.set(m.userId, m);
    memberNamesById.set(m.userId, m.name);
  }

  for (const uid of nextAssigneeIds) {
    if (!memberMap.has(uid)) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Um dos colaboradores selecionados não está disponível nesta organização.",
      );
    }
  }

  const previousPayloadHash = computeAppointmentPayloadHash({
    appointmentId: existing.id,
    title: existing.title,
    kind: existing.kind,
    clientId: existing.clientId,
    clientName: existing.clientName,
    startsAt: existing.startsAt,
    endsAt: existing.endsAt,
    address: existing.address,
    description: existing.description,
    status: existing.status,
    cancelReason: existing.cancelReason,
  });

  const diff: Record<string, { from: unknown; to: unknown }> = {};
  const track = (field: string, fromVal: unknown, toVal: unknown) => {
    const normFrom = fromVal ?? null;
    const normTo = toVal ?? null;
    if (normFrom !== normTo) {
      diff[field] = { from: normFrom, to: normTo };
    }
  };

  track("title", existing.title, input.title);
  track("kind", existing.kind, input.kind);
  track("clientId", existing.clientId, input.clientId);
  track(
    "startsAt",
    new Date(existing.startsAt).toISOString(),
    new Date(input.startsAt).toISOString(),
  );
  track(
    "endsAt",
    existing.endsAt ? new Date(existing.endsAt).toISOString() : null,
    input.endsAt ? new Date(input.endsAt).toISOString() : null,
  );
  track("address", existing.address, input.address);
  track("description", existing.description, input.description);
  track("status", existing.status, input.status);
  if (input.status === "cancelled") {
    track("cancelReason", existing.cancelReason, input.cancelReason);
  }
  if (assigneesChanged) {
    diff.assignees = {
      from: existing.assignees.map((a) => a.name),
      to: nextAssigneeIds.map((id) => memberNamesById.get(id) ?? id),
    };
  }

  if (Object.keys(diff).length === 0) {
    return {
      appointment: existing,
      outboxResult: { queuedCount: 0, skippedNoPhoneCount: 0, dedupedCount: 0 },
      changed: false,
    };
  }

  const nextCancelledAt =
    input.status === "cancelled"
      ? existing.cancelledAt ?? new Date().toISOString()
      : null;

  const { error: updateErr } = await supabase
    .from("appointments")
    .update({
      title: input.title,
      kind: input.kind,
      client_id: input.clientId,
      starts_at: input.startsAt,
      ends_at: input.endsAt,
      address: input.address,
      description: input.description,
      status: input.status,
      cancelled_at: nextCancelledAt,
      cancel_reason: input.status === "cancelled" ? input.cancelReason : null,
      updated_by: ctx.userId,
    })
    .eq("organization_id", ctx.organizationId)
    .eq("id", appointmentId);

  if (updateErr) {
    if (updateErr.code === "42501") {
      throw new AppError("FORBIDDEN");
    }
    throw new AppError("INTERNAL_ERROR", "Falha ao salvar alterações do compromisso.");
  }

  if (assigneesChanged && (isAdmin || isCreator)) {
    const prevSet = new Set(prevAssigneeIds);
    const nextSet = new Set(nextAssigneeIds);
    const toAdd = nextAssigneeIds.filter((id) => !prevSet.has(id));
    const toRemove = prevAssigneeIds.filter((id) => !nextSet.has(id));

    if (toRemove.length > 0) {
      const { error: delErr } = await supabase
        .from("appointment_assignees")
        .delete()
        .eq("organization_id", ctx.organizationId)
        .eq("appointment_id", appointmentId)
        .in("user_id", toRemove);

      if (delErr) {
        throw new AppError("INTERNAL_ERROR", "Falha ao remover colaboradores atribuídos.");
      }
    }

    if (toAdd.length > 0) {
      const { error: addErr } = await supabase
        .from("appointment_assignees")
        .insert(
          toAdd.map((uid) => ({
            appointment_id: appointmentId,
            user_id: uid,
            organization_id: ctx.organizationId,
            assigned_by: ctx.userId,
          })),
        );

      if (addErr) {
        throw new AppError("INTERNAL_ERROR", "Falha ao adicionar novos colaboradores.");
      }
    }
  }

  let outboxResult: OutboxEnqueueResult = {
    queuedCount: 0,
    skippedNoPhoneCount: 0,
    dedupedCount: 0,
  };

  if (isAdmin || isCreator) {
    const { entries } = planAppointmentOutboxNotifications({
      eventMode: "update",
      previousAssigneeIds: prevAssigneeIds,
      nextAssigneeIds,
      previousPayloadHash,
      nextSource: {
        appointmentId,
        title: input.title,
        kind: input.kind,
        clientId: input.clientId,
        clientName: nextClientName,
        startsAt: input.startsAt,
        endsAt: input.endsAt,
        address: input.address,
        description: input.description,
        status: input.status,
        cancelReason: input.cancelReason,
      },
      memberNamesById,
    });

    if (entries.length > 0) {
      outboxResult = await adapter.enqueueBatch(supabase, appointmentId, entries);
    }
  }

  let historyEvent: AppointmentHistoryEventType = "updated";
  let summary = "Compromisso atualizado.";

  if (statusChangedToCancelled) {
    historyEvent = "cancelled";
    summary = input.cancelReason
      ? `Compromisso cancelado: ${input.cancelReason}`
      : "Compromisso cancelado.";
  } else if (statusChangedToReopened) {
    historyEvent = "reopened";
    summary = "Compromisso reaberto.";
  } else if (existing.status !== "completed" && input.status === "completed") {
    historyEvent = "completed";
    summary = "Compromisso marcado como concluído.";
  } else if (assigneesChanged && Object.keys(diff).length === 1) {
    historyEvent = "assignees_changed";
    summary = "Colaboradores atribuídos atualizados.";
  }

  await supabase.from("appointment_history").insert({
    organization_id: ctx.organizationId,
    appointment_id: appointmentId,
    actor_id: ctx.userId,
    event_type: historyEvent,
    authorization_scope: authScope,
    summary,
    changes: {
      diff,
      outbox: outboxResult as unknown as Json,
    } as Json,
  });

  const detail = await getAppointmentDetail(supabase, ctx, appointmentId);
  if (!detail) {
    throw new AppError("INTERNAL_ERROR", "Falha ao recarregar compromisso atualizado.");
  }

  // SPEC-07: Sincroniza lembrete obrigatório ao atualizar/concluir/cancelar compromisso
  try {
    const ownerIds = Array.from(
      new Set(
        [existing.creatorId, ...input.assigneeIds].filter(
          (id): id is string => Boolean(id),
        ),
      ),
    );
    await supabase.rpc("sync_system_reminders_for_source", {
      p_source_type: "appointment",
      p_source_id: appointmentId,
      p_owner_user_ids: ownerIds,
      p_client_id: input.clientId,
      p_title: `Agenda: ${input.title}`,
      p_description: input.address
        ? `Local: ${input.address}`
        : "Compromisso agendado.",
      p_due_at: input.startsAt,
      p_active: input.status === "scheduled",
    });
  } catch {
    // Silencioso em mocks parciais
  }

  return { appointment: detail, outboxResult, changed: true };
}

export async function updateAppointmentStatusOnly(
  supabase: SupabaseClient<Database>,
  ctx: ServerSessionContext,
  appointmentId: string,
  nextStatus: AppointmentStatus,
  cancelReason?: string | null,
): Promise<{
  appointment: AppointmentDetailView;
  outboxResult: OutboxEnqueueResult;
  changed: boolean;
}> {
  const existing = await getAppointmentDetail(supabase, ctx, appointmentId);
  if (!existing) {
    throw new AppError("NOT_FOUND", "Compromisso não encontrado ou sem acesso.");
  }

  return updateAppointment(supabase, ctx, appointmentId, {
    title: existing.title,
    kind: existing.kind,
    clientId: existing.clientId,
    startsAt: existing.startsAt,
    endsAt: existing.endsAt,
    address: existing.address,
    description: existing.description,
    assigneeIds: existing.assignees.map((a) => a.userId),
    status: nextStatus,
    cancelReason: cancelReason ?? existing.cancelReason,
  });
}

export async function rescheduleAppointment(
  supabase: SupabaseClient<Database>,
  ctx: ServerSessionContext,
  appointmentId: string,
  params: {
    targetDateKey: string;
    newStartTime: string;
  },
  adapter: WhatsAppOutboxAdapter = queuedSpec04OutboxAdapter,
): Promise<{
  appointment: AppointmentDetailView;
  outboxResult: OutboxEnqueueResult;
  changed: boolean;
}> {
  const existing = await getAppointmentDetail(supabase, ctx, appointmentId);
  if (!existing) {
    throw new AppError("NOT_FOUND", "Compromisso não encontrado ou sem acesso.");
  }

  if (existing.status !== "scheduled") {
    throw new AppError(
      "VALIDATION_ERROR",
      "Apenas compromissos agendados podem ser movidos de dia.",
    );
  }

  const range = computeRescheduledRange({
    targetDateKey: params.targetDateKey,
    newStartTime: params.newStartTime,
    originalStartsAtIso: existing.startsAt,
    originalEndsAtIso: existing.endsAt,
  });

  if (!range) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Informe uma data de destino e um horário válido (HH:mm).",
    );
  }

  return updateAppointment(
    supabase,
    ctx,
    appointmentId,
    {
      title: existing.title,
      kind: existing.kind,
      clientId: existing.clientId,
      startsAt: range.startsAtIso,
      endsAt: range.endsAtIso,
      address: existing.address,
      description: existing.description,
      assigneeIds: existing.assignees.map((a) => a.userId),
      status: existing.status,
      cancelReason: existing.cancelReason,
    },
    adapter,
  );
}

export function buildValidatedDefaults(kind?: AppointmentKind, status?: AppointmentStatus) {
  return {
    kind: kind ?? "visita",
    status: status ?? "scheduled",
  };
}

