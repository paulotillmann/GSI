import { hasModulePermission, type AuthContext } from "@/lib/auth/guards";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  getCurrentSaoPauloDateKey,
  getCurrentSaoPauloMonthKey,
  getMonthBoundsSaoPaulo,
} from "@/lib/financeiro/validators";
import {
  buildRealDashboardSnapshot,
  buildTopbarNotifications,
  type DashboardAppointmentRow,
  type DashboardCashMovementRow,
  type DashboardClientRow,
  type DashboardInstallmentRow,
  type DashboardOrderRow,
  type DashboardQuoteRow,
  type DashboardReminderRow,
  type DashboardServiceNoteRow,
  type DashboardTaskRow,
} from "@/lib/dashboard/projection";
import type {
  DashboardSnapshot,
  TopbarNotificationItem,
} from "@/lib/dashboard/types";
import {
  DASHBOARD_DEMO_DATASET,
  DASHBOARD_DEMO_NOTICE,
} from "@/mocks/dashboard.fixtures";

export type { DashboardSnapshot, TopbarNotificationItem };

export interface DashboardDataProvider {
  getSnapshot(ctx: AuthContext): Promise<DashboardSnapshot>;
}

async function fetchUpcomingAppointments(
  supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>,
  organizationId: string,
  todayStartIso: string,
  limit = 6,
): Promise<DashboardAppointmentRow[]> {
  const { data: appts, error } = await supabase
    .from("appointments")
    .select("id, client_id, title, kind, status, starts_at, ends_at")
    .eq("organization_id", organizationId)
    .eq("status", "scheduled")
    .gte("starts_at", todayStartIso)
    .order("starts_at", { ascending: true })
    .limit(limit);

  if (error || !appts || appts.length === 0) {
    return [];
  }

  const apptIds = appts.map((a) => a.id);
  const clientIds = Array.from(
    new Set(
      appts
        .map((a) => a.client_id)
        .filter((id): id is string => Boolean(id)),
    ),
  );

  const [{ data: assignees }, clientLabelsRes] = await Promise.all([
    supabase
      .from("appointment_assignees")
      .select("appointment_id, user_id")
      .eq("organization_id", organizationId)
      .in("appointment_id", apptIds),
    clientIds.length > 0
      ? supabase.rpc("get_agenda_client_labels", {
          p_client_ids: clientIds,
        })
      : Promise.resolve({ data: [] as Array<{ id: string; display_name: string }> }),
  ]);

  const assigneeUserIds = Array.from(
    new Set((assignees ?? []).map((a) => a.user_id)),
  );
  const membersRes =
    assigneeUserIds.length > 0
      ? await supabase.rpc("get_agenda_members", {
          p_user_ids: assigneeUserIds,
        })
      : { data: [] as Array<{ user_id: string; name: string }> };

  const clientNameById = new Map(
    (clientLabelsRes.data ?? []).map((c) => [c.id, c.display_name]),
  );
  const memberNameById = new Map(
    (membersRes.data ?? []).map((m) => [m.user_id, m.name]),
  );
  const assigneesByAppt = new Map<string, string[]>();
  for (const row of assignees ?? []) {
    const list = assigneesByAppt.get(row.appointment_id) ?? [];
    const name = memberNameById.get(row.user_id);
    if (name) list.push(name);
    assigneesByAppt.set(row.appointment_id, list);
  }

  return appts.map((row) => ({
    id: row.id,
    title: row.title,
    kind: row.kind,
    status: row.status,
    starts_at: row.starts_at,
    ends_at: row.ends_at,
    clientName: row.client_id ? (clientNameById.get(row.client_id) ?? null) : null,
    technicianNames: assigneesByAppt.get(row.id) ?? [],
  }));
}

async function fetchPendingReminders(
  supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>,
  organizationId: string,
  limit = 6,
): Promise<DashboardReminderRow[]> {
  const { data: rows, error } = await supabase
    .from("reminders")
    .select("id, client_id, title, description, due_at, status, origin, source_type")
    .eq("organization_id", organizationId)
    .eq("status", "pending")
    .order("due_at", { ascending: true })
    .limit(limit);

  if (error || !rows || rows.length === 0) {
    return [];
  }

  const clientIds = Array.from(
    new Set(
      rows.map((r) => r.client_id).filter((id): id is string => Boolean(id)),
    ),
  );
  const clientLabelsRes =
    clientIds.length > 0
      ? await supabase.rpc("get_lembretes_client_labels", {
          p_client_ids: clientIds,
        })
      : { data: [] as Array<{ id: string; display_name: string }> };

  const clientNameById = new Map(
    (clientLabelsRes.data ?? []).map((c) => [c.id, c.display_name]),
  );

  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    description: row.description,
    due_at: row.due_at,
    status: row.status,
    origin: row.origin,
    source_type: row.source_type,
    clientName: row.client_id ? (clientNameById.get(row.client_id) ?? null) : null,
  }));
}

async function fetchPendingTasks(
  supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>,
  organizationId: string,
  limit = 6,
): Promise<DashboardTaskRow[]> {
  const { data: rows, error } = await supabase
    .from("tasks")
    .select("id, description, is_completed, is_sent")
    .eq("organization_id", organizationId)
    .or("is_completed.eq.false,is_sent.eq.false")
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error || !rows || rows.length === 0) {
    return [];
  }

  return rows.map((row) => ({
    id: row.id,
    description: row.description,
    is_completed: row.is_completed,
    is_sent: row.is_sent,
  }));
}

async function fetchPendingServiceNotes(
  supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>,
  organizationId: string,
  limit = 6,
): Promise<DashboardServiceNoteRow[]> {
  const { data: rows, error } = await supabase
    .from("service_notes")
    .select("id, description, is_completed")
    .eq("organization_id", organizationId)
    .eq("is_completed", false)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error || !rows || rows.length === 0) {
    return [];
  }

  return rows.map((row) => ({
    id: row.id,
    description: row.description,
    is_completed: row.is_completed,
  }));
}

/**
 * Implementação produtiva real do Dashboard (SPEC-15).
 * Consulta exclusivamente tabelas reais via Supabase SSR sob RLS e respeita
 * estritamente as permissões de módulo do usuário. Nunca retorna fixtures.
 */
export class SupabaseDashboardService implements DashboardDataProvider {
  async getSnapshot(ctx: AuthContext): Promise<DashboardSnapshot> {
    const supabase = await createSupabaseServerClient();
    const now = new Date();
    const todayDateKey = getCurrentSaoPauloDateKey(now);
    const todayStartIso = new Date(`${todayDateKey}T00:00:00-03:00`).toISOString();
    const currentMonthKey = getCurrentSaoPauloMonthKey(now);
    const { startIso: monthStartIso, nextMonthStartIso } =
      getMonthBoundsSaoPaulo(currentMonthKey);

    const canViewCrm = hasModulePermission(ctx, "crm", "view");
    const canViewQuotes = hasModulePermission(ctx, "orcamentos", "view");
    const canViewAgenda = hasModulePermission(ctx, "agenda", "view");
    const canViewReminders = hasModulePermission(ctx, "lembretes", "view");
    const canViewTasks = hasModulePermission(ctx, "tarefas", "view");
    const canViewServiceNotes = hasModulePermission(
      ctx,
      "anotacoes_servicos",
      "view",
    );
    const canViewFinance = hasModulePermission(ctx, "financeiro", "view");

    const [
      clientsRes,
      quotesRes,
      ordersRes,
      installmentsRes,
      cashMovementsRes,
      appointments,
      reminders,
      tasks,
      serviceNotes,
    ] = await Promise.all([
      canViewCrm
        ? supabase
            .from("clients")
            .select("id, is_active, created_at")
            .eq("organization_id", ctx.organizationId)
            .eq("is_active", true)
        : Promise.resolve({ data: [] as DashboardClientRow[] }),
      canViewQuotes
        ? supabase
            .from("quotes")
            .select("id, status, total, created_at")
            .eq("organization_id", ctx.organizationId)
        : Promise.resolve({ data: [] as DashboardQuoteRow[] }),
      canViewQuotes
        ? supabase
            .from("orders")
            .select("id, status, total, created_at")
            .eq("organization_id", ctx.organizationId)
        : Promise.resolve({ data: [] as DashboardOrderRow[] }),
      canViewFinance
        ? supabase
            .from("financial_installments")
            .select("id, direction, amount, settled_amount, due_date, status")
            .eq("organization_id", ctx.organizationId)
            .in("status", ["aberto", "parcial"])
        : Promise.resolve({ data: [] as DashboardInstallmentRow[] }),
      canViewFinance
        ? supabase
            .from("cash_movements")
            .select("id, movement_type, amount, status, effective_at")
            .eq("organization_id", ctx.organizationId)
            .eq("status", "realizado")
            .gte("effective_at", monthStartIso)
            .lt("effective_at", nextMonthStartIso)
        : Promise.resolve({ data: [] as DashboardCashMovementRow[] }),
      canViewAgenda
        ? fetchUpcomingAppointments(supabase, ctx.organizationId, todayStartIso, 6)
        : Promise.resolve([] as DashboardAppointmentRow[]),
      canViewReminders
        ? fetchPendingReminders(supabase, ctx.organizationId, 6)
        : Promise.resolve([] as DashboardReminderRow[]),
      canViewTasks
        ? fetchPendingTasks(supabase, ctx.organizationId, 6)
        : Promise.resolve([] as DashboardTaskRow[]),
      canViewServiceNotes
        ? fetchPendingServiceNotes(supabase, ctx.organizationId, 6)
        : Promise.resolve([] as DashboardServiceNoteRow[]),
    ]);

    return buildRealDashboardSnapshot(
      ctx,
      {
        clients: (clientsRes.data ?? []) as DashboardClientRow[],
        quotes: (quotesRes.data ?? []) as DashboardQuoteRow[],
        orders: (ordersRes.data ?? []) as DashboardOrderRow[],
        installments: (installmentsRes.data ?? []) as DashboardInstallmentRow[],
        cashMovements: (cashMovementsRes.data ?? []) as DashboardCashMovementRow[],
        appointments,
        reminders,
        tasks,
        serviceNotes,
      },
      now,
    );
  }
}

/**
 * Carrega notificações reais e acionáveis para a central da topbar,
 * respeitando RLS e permissões por módulo (zero fixtures).
 */
export async function getRealTopbarNotifications(
  ctx: AuthContext,
): Promise<TopbarNotificationItem[]> {
  try {
    const supabase = await createSupabaseServerClient();
    const now = new Date();
    const todayDateKey = getCurrentSaoPauloDateKey(now);
    const todayStartIso = new Date(`${todayDateKey}T00:00:00-03:00`).toISOString();

    const canViewAgenda = hasModulePermission(ctx, "agenda", "view");
    const canViewReminders = hasModulePermission(ctx, "lembretes", "view");
    const canViewFinance = hasModulePermission(ctx, "financeiro", "view");

    const [appointments, reminders, installmentsRes] = await Promise.all([
      canViewAgenda
        ? fetchUpcomingAppointments(supabase, ctx.organizationId, todayStartIso, 4)
        : Promise.resolve([] as DashboardAppointmentRow[]),
      canViewReminders
        ? fetchPendingReminders(supabase, ctx.organizationId, 5)
        : Promise.resolve([] as DashboardReminderRow[]),
      canViewFinance
        ? supabase
            .from("financial_installments")
            .select("id, direction, amount, settled_amount, due_date, status")
            .eq("organization_id", ctx.organizationId)
            .in("status", ["aberto", "parcial"])
            .lte("due_date", todayDateKey)
        : Promise.resolve({ data: [] as DashboardInstallmentRow[] }),
    ]);

    return buildTopbarNotifications({
      ctx,
      appointments,
      reminders,
      installments: (installmentsRes.data ?? []) as DashboardInstallmentRow[],
      now,
    });
  } catch {
    return [];
  }
}

/**
 * Implementação demonstrativa preservada exclusivamente para testes unitários
 * de contrato da SPEC-02. Nunca utilizada em produção.
 */
export class MockDashboardService implements DashboardDataProvider {
  async getSnapshot(ctx: AuthContext): Promise<DashboardSnapshot> {
    const canViewFinance = hasModulePermission(ctx, "financeiro", "view");

    const kpis = DASHBOARD_DEMO_DATASET.kpis.filter(
      (kpi) => !kpi.requiresFinancePermission || canViewFinance,
    );

    return {
      isDemo: DASHBOARD_DEMO_DATASET.isDemo,
      notice: DASHBOARD_DEMO_NOTICE,
      canViewCrm: true,
      canViewQuotes: true,
      canViewAgenda: true,
      canViewReminders: true,
      canViewTasks: false,
      canViewServiceNotes: false,
      canViewFinance,
      kpis,
      commercialSeries: DASHBOARD_DEMO_DATASET.commercialSeries,
      quoteStatus: DASHBOARD_DEMO_DATASET.quoteStatus,
      cashflow: canViewFinance ? DASHBOARD_DEMO_DATASET.cashflow : null,
      appointments: DASHBOARD_DEMO_DATASET.appointments,
      reminders: DASHBOARD_DEMO_DATASET.reminders,
      tasks: [],
      serviceNotes: [],
      notifications: DASHBOARD_DEMO_DATASET.notifications,
    };
  }
}

export const dashboardService: DashboardDataProvider =
  new SupabaseDashboardService();
