import { hasModulePermission, type AuthContext } from "@/lib/auth/guards";
import { APP_TIMEZONE, formatCurrencyBrl } from "@/lib/format/br";
import {
  buildMonthlyCashflowSeries,
  calculateMonthlySummary,
} from "@/lib/financeiro/aggregation";
import {
  formatMonthLabelPtBr,
  getCurrentSaoPauloDateKey,
  getCurrentSaoPauloMonthKey,
  getSaoPauloDateKeyFromIso,
} from "@/lib/financeiro/validators";
import {
  DASHBOARD_LIVE_NOTICE,
  type AppointmentDashboardItem,
  type CommercialBarPoint,
  type CommercialPeriodKey,
  type DashboardKpiItem,
  type DashboardSnapshot,
  type QuoteStatusSlice,
  type ReminderDashboardItem,
  type ServiceNoteDashboardItem,
  type TaskDashboardItem,
  type TopbarNotificationItem,
} from "@/lib/dashboard/types";

export interface DashboardClientRow {
  id: string;
  is_active: boolean;
  created_at: string;
}

export interface DashboardQuoteRow {
  id: string;
  status: string;
  total: number | string;
  created_at: string;
}

export interface DashboardOrderRow {
  id: string;
  status: string;
  total: number | string;
  created_at: string;
}

export interface DashboardInstallmentRow {
  id: string;
  direction: "payable" | "receivable";
  amount: number | string;
  settled_amount: number | string;
  due_date: string;
  status: string;
}

export interface DashboardCashMovementRow {
  id: string;
  movement_type: "receita" | "despesa";
  amount: number | string;
  status: "realizado" | "cancelado" | "estornado";
  effective_at: string;
}

export interface DashboardAppointmentRow {
  id: string;
  title: string;
  kind: string;
  status: string;
  starts_at: string;
  ends_at: string | null;
  clientName: string | null;
  technicianNames: string[];
}

export interface DashboardReminderRow {
  id: string;
  title: string;
  description: string | null;
  due_at: string;
  status: string;
  origin: string;
  source_type: string;
  clientName?: string | null;
}

export interface DashboardTaskRow {
  id: string;
  description: string;
  is_completed: boolean;
  is_sent: boolean;
}

export interface DashboardServiceNoteRow {
  id: string;
  description: string;
  is_completed: boolean;
}

export interface RealDashboardRawData {
  clients: DashboardClientRow[];
  quotes: DashboardQuoteRow[];
  orders: DashboardOrderRow[];
  installments: DashboardInstallmentRow[];
  cashMovements: DashboardCashMovementRow[];
  appointments: DashboardAppointmentRow[];
  reminders: DashboardReminderRow[];
  tasks?: DashboardTaskRow[];
  serviceNotes?: DashboardServiceNoteRow[];
}

const MONTH_SHORT_PT = [
  "Jan",
  "Fev",
  "Mar",
  "Abr",
  "Mai",
  "Jun",
  "Jul",
  "Ago",
  "Set",
  "Out",
  "Nov",
  "Dez",
] as const;

function toNumber(value: number | string | null | undefined): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (typeof value === "string") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function toCents(value: number | string | null | undefined): number {
  return Math.round(toNumber(value) * 100);
}

function fromCents(cents: number): number {
  return Number((cents / 100).toFixed(2));
}

function addDaysToDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  const utc = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + deltaDays));
  const yy = utc.getUTCFullYear();
  const mm = String(utc.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(utc.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

function shiftMonthKey(monthKey: string, deltaMonths: number): string {
  const [y, m] = monthKey.split("-").map(Number);
  const utc = new Date(Date.UTC(y, (m || 1) - 1 + deltaMonths, 1));
  const yy = utc.getUTCFullYear();
  const mm = String(utc.getUTCMonth() + 1).padStart(2, "0");
  return `${yy}-${mm}`;
}

function formatTimeSp(iso: string): string {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: APP_TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(iso));
}

function formatShortDateLabel(dateKey: string, todayKey: string): string {
  if (dateKey === todayKey) return "Hoje";
  if (dateKey === addDaysToDateKey(todayKey, 1)) return "Amanhã";
  if (dateKey === addDaysToDateKey(todayKey, -1)) return "Ontem";
  const parts = dateKey.split("-");
  if (parts.length !== 3) return dateKey;
  return `${parts[2]}/${parts[1]}`;
}

function formatReminderSourceLabel(origin: string, sourceType: string): string {
  if (origin === "whatsapp_agent" || sourceType === "agent_whatsapp") {
    return "WhatsApp";
  }
  if (sourceType === "appointment") return "Agenda";
  if (sourceType === "client_interaction") return "CRM";
  if (sourceType === "quote") return "Orçamento";
  return "Web";
}

function buildCommercialSeries(
  quotes: readonly DashboardQuoteRow[],
  todayDateKey: string,
  currentMonthKey: string,
): Record<CommercialPeriodKey, CommercialBarPoint[]> {
  // 6 meses: últimos 6 meses (current) vs 6 meses imediatamente anteriores (previous)
  const monthBuckets: CommercialBarPoint[] = [];
  for (let offset = -5; offset <= 0; offset += 1) {
    const curMonth = shiftMonthKey(currentMonthKey, offset);
    const prevMonth = shiftMonthKey(currentMonthKey, offset - 6);
    const monthIndex = Number(curMonth.slice(5, 7)) - 1;
    const label = MONTH_SHORT_PT[monthIndex] ?? curMonth.slice(5, 7);

    let currentCents = 0;
    let previousCents = 0;
    let quotesCount = 0;

    for (const quote of quotes) {
      if (quote.status === "cancelado") continue;
      const qMonth = getSaoPauloDateKeyFromIso(quote.created_at).slice(0, 7);
      const cents = toCents(quote.total);
      if (qMonth === curMonth) {
        currentCents += cents;
        quotesCount += 1;
      } else if (qMonth === prevMonth) {
        previousCents += cents;
      }
    }

    monthBuckets.push({
      label,
      currentValue: fromCents(currentCents),
      previousValue: fromCents(previousCents),
      quotesCount,
      isCurrent: offset === 0,
    });
  }

  // 6 semanas: blocos de 7 dias terminando em todayDateKey vs 6 semanas anteriores
  const weekBuckets: CommercialBarPoint[] = [];
  for (let w = 5; w >= 0; w -= 1) {
    const curEnd = addDaysToDateKey(todayDateKey, -(w * 7));
    const curStart = addDaysToDateKey(curEnd, -6);
    const prevEnd = addDaysToDateKey(curEnd, -42);
    const prevStart = addDaysToDateKey(curStart, -42);
    const label = w === 0 ? "Atual" : `S-${w}`;

    let currentCents = 0;
    let previousCents = 0;
    let quotesCount = 0;

    for (const quote of quotes) {
      if (quote.status === "cancelado") continue;
      const qDay = getSaoPauloDateKeyFromIso(quote.created_at);
      const cents = toCents(quote.total);
      if (qDay >= curStart && qDay <= curEnd) {
        currentCents += cents;
        quotesCount += 1;
      } else if (qDay >= prevStart && qDay <= prevEnd) {
        previousCents += cents;
      }
    }

    weekBuckets.push({
      label,
      currentValue: fromCents(currentCents),
      previousValue: fromCents(previousCents),
      quotesCount,
      isCurrent: w === 0,
    });
  }

  return {
    "6m": monthBuckets,
    "6s": weekBuckets,
  };
}

function buildQuoteStatusSummary(quotes: readonly DashboardQuoteRow[]) {
  const counts = {
    aprovado: { count: 0, cents: 0 },
    enviado: { count: 0, cents: 0 },
    rascunho: { count: 0, cents: 0 },
    recusado_cancelado: { count: 0, cents: 0 },
  };

  for (const quote of quotes) {
    const cents = toCents(quote.total);
    if (quote.status === "aprovado") {
      counts.aprovado.count += 1;
      counts.aprovado.cents += cents;
    } else if (quote.status === "enviado") {
      counts.enviado.count += 1;
      counts.enviado.cents += cents;
    } else if (quote.status === "rascunho") {
      counts.rascunho.count += 1;
      counts.rascunho.cents += cents;
    } else {
      counts.recusado_cancelado.count += 1;
      counts.recusado_cancelado.cents += cents;
    }
  }

  const totalCount = quotes.length;
  const approvalRatePct =
    totalCount > 0 ? Math.round((counts.aprovado.count / totalCount) * 100) : 0;

  const breakdown: QuoteStatusSlice[] = [
    {
      key: "aprovado",
      label: "Aprovados",
      count: counts.aprovado.count,
      amount: fromCents(counts.aprovado.cents),
      tone: "good",
    },
    {
      key: "enviado",
      label: "Enviados (aguardando)",
      count: counts.enviado.count,
      amount: fromCents(counts.enviado.cents),
      tone: "accent",
    },
    {
      key: "rascunho",
      label: "Em rascunho",
      count: counts.rascunho.count,
      amount: fromCents(counts.rascunho.cents),
      tone: "info",
    },
    {
      key: "recusado_cancelado",
      label: "Recusados / Cancelados",
      count: counts.recusado_cancelado.count,
      amount: fromCents(counts.recusado_cancelado.cents),
      tone: "bad",
    },
  ];

  return {
    approvalRatePct,
    totalCount,
    totalApprovedAmount: fromCents(counts.aprovado.cents),
    breakdown,
  };
}

export function buildTopbarNotifications(params: {
  ctx: AuthContext;
  appointments: readonly DashboardAppointmentRow[];
  reminders: readonly DashboardReminderRow[];
  installments: readonly DashboardInstallmentRow[];
  now?: Date;
}): TopbarNotificationItem[] {
  const { ctx, appointments, reminders, installments } = params;
  const now = params.now ?? new Date();
  const todayDateKey = getCurrentSaoPauloDateKey(now);
  const canViewAgenda = hasModulePermission(ctx, "agenda", "view");
  const canViewReminders = hasModulePermission(ctx, "lembretes", "view");
  const canViewFinance = hasModulePermission(ctx, "financeiro", "view");

  const items: TopbarNotificationItem[] = [];

  if (canViewFinance) {
    let payableDueCents = 0;
    let payableDueCount = 0;
    let receivableDueCents = 0;
    let receivableDueCount = 0;

    for (const inst of installments) {
      if (inst.status !== "aberto" && inst.status !== "parcial") continue;
      if (inst.due_date > todayDateKey) continue;
      const pendingCents = Math.max(0, toCents(inst.amount) - toCents(inst.settled_amount));
      if (pendingCents <= 0) continue;
      if (inst.direction === "payable") {
        payableDueCents += pendingCents;
        payableDueCount += 1;
      } else {
        receivableDueCents += pendingCents;
        receivableDueCount += 1;
      }
    }

    if (payableDueCount > 0) {
      items.push({
        id: "fin-payables-due",
        title: `${payableDueCount} conta${payableDueCount > 1 ? "s" : ""} a pagar vencendo ou atrasada${payableDueCount > 1 ? "s" : ""}`,
        subtitle: `Saldo pendente de ${formatCurrencyBrl(fromCents(payableDueCents))}`,
        timeLabel: "Financeiro",
        tone: "bad",
        href: "/financeiro",
      });
    }

    if (receivableDueCount > 0) {
      items.push({
        id: "fin-receivables-due",
        title: `${receivableDueCount} conta${receivableDueCount > 1 ? "s" : ""} a receber até hoje`,
        subtitle: `Saldo pendente de ${formatCurrencyBrl(fromCents(receivableDueCents))}`,
        timeLabel: "Financeiro",
        tone: "warn",
        href: "/financeiro",
      });
    }
  }

  if (canViewReminders) {
    const dueReminders = reminders
      .filter((rem) => {
        if (rem.status !== "pending") return false;
        const dueDateKey = getSaoPauloDateKeyFromIso(rem.due_at);
        return dueDateKey <= todayDateKey;
      })
      .slice(0, 3);

    for (const rem of dueReminders) {
      const dueDateKey = getSaoPauloDateKeyFromIso(rem.due_at);
      const isOverdue = new Date(rem.due_at).getTime() < now.getTime();
      items.push({
        id: `rem-${rem.id}`,
        title: rem.title,
        subtitle: rem.clientName
          ? `${rem.clientName} · ${formatShortDateLabel(dueDateKey, todayDateKey)} ${formatTimeSp(rem.due_at)}`
          : `${formatShortDateLabel(dueDateKey, todayDateKey)} · ${formatTimeSp(rem.due_at)}`,
        timeLabel: isOverdue ? "Atrasado" : "Hoje",
        tone: isOverdue ? "bad" : "accent",
        href: "/lembretes",
      });
    }
  }

  if (canViewAgenda) {
    const todayAppts = appointments
      .filter(
        (appt) =>
          appt.status === "scheduled" &&
          getSaoPauloDateKeyFromIso(appt.starts_at) === todayDateKey,
      )
      .slice(0, 2);

    for (const appt of todayAppts) {
      items.push({
        id: `appt-${appt.id}`,
        title: appt.title,
        subtitle: `${appt.clientName ?? "Compromisso interno"} · ${formatTimeSp(appt.starts_at)}`,
        timeLabel: "Agenda",
        tone: "info",
        href: "/agenda",
      });
    }
  }

  return items.slice(0, 6);
}

/**
 * Projeta o snapshot executivo real do Dashboard exclusivamente a partir de
 * registros reais do banco de dados, respeitando as permissões por módulo.
 * NUNCA injeta fixtures demonstrativas como dados reais.
 */
export function buildRealDashboardSnapshot(
  ctx: AuthContext,
  raw: RealDashboardRawData,
  now: Date = new Date(),
): DashboardSnapshot {
  const todayDateKey = getCurrentSaoPauloDateKey(now);
  const currentMonthKey = getCurrentSaoPauloMonthKey(now);
  const next7DaysKey = addDaysToDateKey(todayDateKey, 7);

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

  const kpis: DashboardKpiItem[] = [];

  if (canViewCrm) {
    const activeClients = raw.clients.filter((c) => c.is_active);
    const createdThisMonth = activeClients.filter(
      (c) => getSaoPauloDateKeyFromIso(c.created_at).slice(0, 7) === currentMonthKey,
    ).length;

    kpis.push({
      id: "clientes",
      label: "Clientes",
      value: activeClients.length,
      valueType: "count",
      unitLabel: activeClients.length === 1 ? "ativo" : "ativos",
      deltaLabel: createdThisMonth > 0 ? `+${createdThisMonth} mês` : "Estável",
      deltaPositive: true,
      comparisonText:
        createdThisMonth > 0
          ? `${createdThisMonth} novo${createdThisMonth > 1 ? "s" : ""} neste mês`
          : "Base ativa cadastrada no CRM",
      href: "/clientes",
    });
  }

  if (canViewQuotes) {
    const openQuotes = raw.quotes.filter(
      (q) => q.status === "rascunho" || q.status === "enviado",
    );
    const openQuotesCents = openQuotes.reduce(
      (acc, q) => acc + toCents(q.total),
      0,
    );
    const sentCount = openQuotes.filter((q) => q.status === "enviado").length;

    kpis.push({
      id: "orcamentos_abertos",
      label: "Orçamentos abertos",
      value: openQuotes.length,
      valueType: "count",
      unitLabel: openQuotes.length === 1 ? "proposta" : "propostas",
      deltaLabel: `${sentCount} enviado${sentCount === 1 ? "" : "s"}`,
      deltaPositive: true,
      comparisonText: `${formatCurrencyBrl(fromCents(openQuotesCents))} em negociação`,
      href: "/orcamentos-pedidos",
    });

    const activeOrders = raw.orders.filter(
      (o) => o.status === "confirmado" || o.status === "em_execucao",
    );
    const activeOrdersCents = activeOrders.reduce(
      (acc, o) => acc + toCents(o.total),
      0,
    );
    const inExecutionCount = activeOrders.filter(
      (o) => o.status === "em_execucao",
    ).length;

    kpis.push({
      id: "pedidos_execucao",
      label: "Pedidos em andamento",
      value: activeOrders.length,
      valueType: "count",
      unitLabel: activeOrders.length === 1 ? "pedido" : "pedidos",
      deltaLabel:
        inExecutionCount > 0 ? `${inExecutionCount} em obra` : "Confirmados",
      deltaPositive: true,
      comparisonText: `${formatCurrencyBrl(fromCents(activeOrdersCents))} em carteira ativa`,
      href: "/orcamentos-pedidos",
    });
  }

  if (canViewFinance) {
    let payablePendingCents = 0;
    let payableOverdueCount = 0;
    let payableNext7Count = 0;

    let receivablePendingCents = 0;
    let receivableOverdueCount = 0;
    let receivableDueTodayCents = 0;

    for (const inst of raw.installments) {
      if (inst.status !== "aberto" && inst.status !== "parcial") continue;
      const pendingCents = Math.max(
        0,
        toCents(inst.amount) - toCents(inst.settled_amount),
      );
      if (pendingCents <= 0) continue;

      if (inst.direction === "payable") {
        payablePendingCents += pendingCents;
        if (inst.due_date < todayDateKey) {
          payableOverdueCount += 1;
        } else if (inst.due_date <= next7DaysKey) {
          payableNext7Count += 1;
        }
      } else {
        receivablePendingCents += pendingCents;
        if (inst.due_date < todayDateKey) {
          receivableOverdueCount += 1;
        } else if (inst.due_date === todayDateKey) {
          receivableDueTodayCents += pendingCents;
        }
      }
    }

    kpis.push({
      id: "contas_pagar",
      label: "Contas a pagar",
      value: fromCents(payablePendingCents),
      valueType: "currency",
      deltaLabel:
        payableOverdueCount > 0
          ? `${payableOverdueCount} atrasada${payableOverdueCount > 1 ? "s" : ""}`
          : "Em dia",
      deltaPositive: payableOverdueCount === 0,
      comparisonText:
        payableNext7Count > 0
          ? `${payableNext7Count} parcela${payableNext7Count > 1 ? "s" : ""} nos próximos 7 dias`
          : "Saldo em aberto após baixas parciais",
      requiresFinancePermission: true,
      href: "/financeiro",
    });

    kpis.push({
      id: "contas_receber",
      label: "Contas a receber",
      value: fromCents(receivablePendingCents),
      valueType: "currency",
      deltaLabel:
        receivableOverdueCount > 0
          ? `${receivableOverdueCount} atrasada${receivableOverdueCount > 1 ? "s" : ""}`
          : "Em dia",
      deltaPositive: receivableOverdueCount === 0,
      comparisonText:
        receivableDueTodayCents > 0
          ? `${formatCurrencyBrl(fromCents(receivableDueTodayCents))} vence hoje`
          : "Saldo em aberto após baixas parciais",
      requiresFinancePermission: true,
      href: "/financeiro",
    });
  }

  const commercialSeries = canViewQuotes
    ? buildCommercialSeries(raw.quotes, todayDateKey, currentMonthKey)
    : null;

  const quoteStatus = canViewQuotes
    ? buildQuoteStatusSummary(raw.quotes)
    : null;

  let cashflow: DashboardSnapshot["cashflow"] = null;
  if (canViewFinance) {
    const normalizedMovements = raw.cashMovements.map((m) => ({
      movementType: m.movement_type,
      amount: toNumber(m.amount),
      status: m.status,
      effectiveAt: m.effective_at,
      effectiveDateKey: getSaoPauloDateKeyFromIso(m.effective_at),
    }));

    const monthSummary = calculateMonthlySummary(
      currentMonthKey,
      normalizedMovements,
    );
    const buckets = buildMonthlyCashflowSeries(
      currentMonthKey,
      normalizedMovements,
      todayDateKey,
    );

    cashflow = {
      periodLabel: `Caixa realizado · ${formatMonthLabelPtBr(currentMonthKey)}`,
      totalInflow: monthSummary.totalReceitas,
      totalOutflow: monthSummary.totalDespesas,
      netBalance: monthSummary.saldoLiquido,
      series: buckets.map((b) => ({
        label: b.label,
        inflow: b.inflow,
        outflow: b.outflow,
        netAccumulated: b.netAccumulated,
        isCurrent: b.isCurrent,
      })),
    };
  }

  const appointments: AppointmentDashboardItem[] = canViewAgenda
    ? raw.appointments
        .filter((a) => a.status === "scheduled")
        .slice(0, 6)
        .map((a) => {
          const dateKey = getSaoPauloDateKeyFromIso(a.starts_at);
          const dateLabel = formatShortDateLabel(dateKey, todayDateKey);
          const timeWindow = a.ends_at
            ? `${formatTimeSp(a.starts_at)} – ${formatTimeSp(a.ends_at)}`
            : formatTimeSp(a.starts_at);
          return {
            id: a.id,
            title: a.title,
            clientName: a.clientName ?? "Sem cliente vinculado",
            technicianName:
              a.technicianNames.length > 0
                ? a.technicianNames.join(", ")
                : "Sem técnico atribuído",
            timeWindow,
            dateLabel,
            statusLabel: "Agendado",
            tone: dateKey === todayDateKey ? "accent" : "good",
          };
        })
    : [];

  const reminders: ReminderDashboardItem[] = canViewReminders
    ? raw.reminders
        .filter((r) => r.status === "pending")
        .slice(0, 6)
        .map((r) => {
          const dueDateKey = getSaoPauloDateKeyFromIso(r.due_at);
          const dueMs = new Date(r.due_at).getTime();
          const isOverdue = dueMs < now.getTime();
          const isToday = dueDateKey === todayDateKey;
          const datePart = formatShortDateLabel(dueDateKey, todayDateKey);
          const timePart = formatTimeSp(r.due_at);

          return {
            id: r.id,
            title: r.title,
            context:
              r.clientName ||
              (r.description?.trim() ? r.description.trim() : "Lembrete operacional"),
            dueLabel: isOverdue
              ? `Atrasado · ${datePart} ${timePart}`
              : `${datePart} · ${timePart}`,
            priorityTone: isOverdue ? "bad" : isToday ? "accent" : "warn",
            sourceLabel: formatReminderSourceLabel(r.origin, r.source_type),
          };
        })
    : [];

  const tasks: TaskDashboardItem[] = canViewTasks
    ? (raw.tasks ?? [])
        .filter((t) => !t.is_completed || !t.is_sent)
        .slice(0, 6)
        .map((t) => {
          if (!t.is_completed && !t.is_sent) {
            return {
              id: t.id,
              description: t.description,
              statusLabel: "Não concluída · Não enviada",
              badgeLabel: "Pendente",
              priorityTone: "warn",
              pillTone: "warn",
            };
          }
          if (t.is_completed && !t.is_sent) {
            return {
              id: t.id,
              description: t.description,
              statusLabel: "Concluída · Não enviada",
              badgeLabel: "Concluída",
              priorityTone: "accent",
              pillTone: "info",
            };
          }
          return {
            id: t.id,
            description: t.description,
            statusLabel: "Não concluída · Enviada",
            badgeLabel: "Enviada",
            priorityTone: "accent",
            pillTone: "accent",
          };
        })
    : [];

  const serviceNotes: ServiceNoteDashboardItem[] = canViewServiceNotes
    ? (raw.serviceNotes ?? [])
        .filter((item) => !item.is_completed)
        .slice(0, 6)
        .map((item) => ({
          id: item.id,
          description: item.description,
          statusLabel: "Serviço não concluído",
          badgeLabel: "Pendente",
          priorityTone: "warn",
          pillTone: "warn",
        }))
    : [];

  const notifications = buildTopbarNotifications({
    ctx,
    appointments: raw.appointments,
    reminders: raw.reminders,
    installments: raw.installments,
    now,
  });

  return {
    isDemo: false,
    notice: DASHBOARD_LIVE_NOTICE,
    canViewCrm,
    canViewQuotes,
    canViewAgenda,
    canViewReminders,
    canViewTasks,
    canViewServiceNotes,
    canViewFinance,
    kpis,
    commercialSeries,
    quoteStatus,
    cashflow,
    appointments,
    reminders,
    tasks,
    serviceNotes,
    notifications,
  };
}
