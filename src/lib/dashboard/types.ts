export const DASHBOARD_LIVE_NOTICE = "Dados em tempo real" as const;

export type CommercialPeriodKey = "6m" | "6s";

export interface DashboardKpiItem {
  id:
    | "clientes"
    | "orcamentos_abertos"
    | "pedidos_execucao"
    | "contas_pagar"
    | "contas_receber";
  label: string;
  value: number;
  valueType: "count" | "currency";
  unitLabel?: string;
  deltaLabel: string;
  deltaPositive: boolean;
  comparisonText: string;
  sparkline?: number[];
  requiresFinancePermission?: boolean;
  href: string;
}

export interface CommercialBarPoint {
  label: string;
  currentValue: number;
  previousValue: number;
  quotesCount: number;
  isCurrent?: boolean;
}

export interface QuoteStatusSlice {
  key: "rascunho" | "enviado" | "aprovado" | "recusado_cancelado";
  label: string;
  count: number;
  amount: number;
  tone: "neutral" | "info" | "accent" | "good" | "bad";
}

export interface CashflowPoint {
  label: string;
  inflow: number;
  outflow: number;
  netAccumulated: number;
  isCurrent?: boolean;
}

export interface AppointmentDashboardItem {
  id: string;
  title: string;
  clientName: string;
  technicianName: string;
  timeWindow: string;
  dateLabel: string;
  statusLabel: string;
  tone: "accent" | "info" | "good";
}

export interface ReminderDashboardItem {
  id: string;
  title: string;
  context: string;
  dueLabel: string;
  priorityTone: "accent" | "warn" | "bad";
  sourceLabel: string;
}

export interface TaskDashboardItem {
  id: string;
  description: string;
  statusLabel: string;
  badgeLabel: string;
  priorityTone: "accent" | "warn" | "bad";
  pillTone: "neutral" | "info" | "accent" | "good" | "warn";
}

export interface ServiceNoteDashboardItem {
  id: string;
  description: string;
  statusLabel: string;
  badgeLabel: string;
  priorityTone: "accent" | "warn" | "bad";
  pillTone: "neutral" | "info" | "accent" | "good" | "warn";
}

export interface TopbarNotificationItem {
  id: string;
  title: string;
  subtitle: string;
  timeLabel: string;
  tone: "accent" | "warn" | "info" | "bad";
  href?: string;
}

export interface DashboardSnapshot {
  isDemo: boolean;
  notice: string;
  canViewCrm: boolean;
  canViewQuotes: boolean;
  canViewAgenda: boolean;
  canViewReminders: boolean;
  canViewTasks: boolean;
  canViewServiceNotes: boolean;
  canViewFinance: boolean;
  kpis: DashboardKpiItem[];
  commercialSeries: Record<CommercialPeriodKey, CommercialBarPoint[]> | null;
  quoteStatus: {
    approvalRatePct: number;
    totalCount: number;
    totalApprovedAmount: number;
    breakdown: QuoteStatusSlice[];
  } | null;
  cashflow: {
    periodLabel: string;
    totalInflow: number;
    totalOutflow: number;
    netBalance: number;
    series: CashflowPoint[];
  } | null;
  appointments: AppointmentDashboardItem[];
  reminders: ReminderDashboardItem[];
  tasks: TaskDashboardItem[];
  serviceNotes: ServiceNoteDashboardItem[];
  notifications: TopbarNotificationItem[];
}

