/**
 * Fixtures centralizadas e explicitamente sinalizadas como Dados Demonstrativos (SPEC-02).
 * NUNCA inserir no banco produtivo Supabase nem misturar com consultas reais.
 */

export const DASHBOARD_DEMO_NOTICE = "Dados demonstrativos" as const;

export type CommercialPeriodKey = "6m" | "6s";

export interface DashboardKpiFixture {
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

export interface AppointmentDemoItem {
  id: string;
  title: string;
  clientName: string;
  technicianName: string;
  timeWindow: string;
  dateLabel: string;
  statusLabel: string;
  tone: "accent" | "info" | "good";
}

export interface ReminderDemoItem {
  id: string;
  title: string;
  context: string;
  dueLabel: string;
  priorityTone: "accent" | "warn" | "bad";
  sourceLabel: string;
}

export interface NotificationDemoItem {
  id: string;
  title: string;
  subtitle: string;
  timeLabel: string;
  tone: "accent" | "warn" | "info";
}

export interface DashboardDemoDataset {
  isDemo: true;
  notice: typeof DASHBOARD_DEMO_NOTICE;
  kpis: DashboardKpiFixture[];
  commercialSeries: Record<CommercialPeriodKey, CommercialBarPoint[]>;
  quoteStatus: {
    approvalRatePct: number;
    totalCount: number;
    totalApprovedAmount: number;
    breakdown: QuoteStatusSlice[];
  };
  cashflow: {
    periodLabel: string;
    totalInflow: number;
    totalOutflow: number;
    netBalance: number;
    series: CashflowPoint[];
  };
  appointments: AppointmentDemoItem[];
  reminders: ReminderDemoItem[];
  notifications: NotificationDemoItem[];
}

export const DASHBOARD_DEMO_DATASET: DashboardDemoDataset = {
  isDemo: true,
  notice: DASHBOARD_DEMO_NOTICE,
  kpis: [
    {
      id: "clientes",
      label: "Clientes",
      value: 48,
      valueType: "count",
      unitLabel: "ativos",
      deltaLabel: "↑ 9%",
      deltaPositive: true,
      comparisonText: "4 novos neste mês",
      sparkline: [32, 35, 36, 39, 41, 44, 48],
      href: "/clientes",
    },
    {
      id: "orcamentos_abertos",
      label: "Orçamentos abertos",
      value: 12,
      valueType: "count",
      unitLabel: "propostas",
      deltaLabel: "↑ 20%",
      deltaPositive: true,
      comparisonText: "R$ 84.600,00 em negociação",
      sparkline: [6, 8, 7, 10, 9, 11, 12],
      href: "/orcamentos-pedidos",
    },
    {
      id: "pedidos_execucao",
      label: "Pedidos em execução",
      value: 7,
      valueType: "count",
      unitLabel: "obras",
      deltaLabel: "Em prazo",
      deltaPositive: true,
      comparisonText: "3 vistorias nesta semana",
      href: "/orcamentos-pedidos",
    },
    {
      id: "contas_pagar",
      label: "Contas a pagar",
      value: 11420.5,
      valueType: "currency",
      deltaLabel: "↓ 8%",
      deltaPositive: true,
      comparisonText: "4 títulos para os próximos 7 dias",
      requiresFinancePermission: true,
      href: "/financeiro",
    },
    {
      id: "contas_receber",
      label: "Contas a receber",
      value: 29850.0,
      valueType: "currency",
      deltaLabel: "↑ 14%",
      deltaPositive: true,
      comparisonText: "R$ 4.200,00 com vencimento hoje",
      sparkline: [14200, 18900, 17400, 22100, 24500, 26300, 29850],
      requiresFinancePermission: true,
      href: "/financeiro",
    },
  ],
  commercialSeries: {
    "6m": [
      { label: "Jun", currentValue: 41200, previousValue: 35800, quotesCount: 14 },
      { label: "Jul", currentValue: 48600, previousValue: 39200, quotesCount: 16 },
      { label: "Ago", currentValue: 44900, previousValue: 42100, quotesCount: 15 },
      { label: "Set", currentValue: 56300, previousValue: 46500, quotesCount: 19 },
      { label: "Out", currentValue: 61800, previousValue: 51400, quotesCount: 22 },
      {
        label: "Nov",
        currentValue: 68400,
        previousValue: 54900,
        quotesCount: 24,
        isCurrent: true,
      },
    ],
    "6s": [
      { label: "S-5", currentValue: 11800, previousValue: 9400, quotesCount: 4 },
      { label: "S-4", currentValue: 14200, previousValue: 12100, quotesCount: 5 },
      { label: "S-3", currentValue: 12600, previousValue: 11900, quotesCount: 4 },
      { label: "S-2", currentValue: 16900, previousValue: 13800, quotesCount: 6 },
      { label: "S-1", currentValue: 18400, previousValue: 15200, quotesCount: 7 },
      {
        label: "Atual",
        currentValue: 21500,
        previousValue: 16100,
        quotesCount: 8,
        isCurrent: true,
      },
    ],
  },
  quoteStatus: {
    approvalRatePct: 48,
    totalCount: 25,
    totalApprovedAmount: 68400,
    breakdown: [
      {
        key: "aprovado",
        label: "Aprovados",
        count: 12,
        amount: 68400,
        tone: "good",
      },
      {
        key: "enviado",
        label: "Enviados (aguardando)",
        count: 8,
        amount: 54200,
        tone: "accent",
      },
      {
        key: "rascunho",
        label: "Em rascunho",
        count: 3,
        amount: 30400,
        tone: "info",
      },
      {
        key: "recusado_cancelado",
        label: "Recusados / Cancelados",
        count: 2,
        amount: 9100,
        tone: "bad",
      },
    ],
  },
  cashflow: {
    periodLabel: "Últimos 8 dias úteis realizados",
    totalInflow: 38450,
    totalOutflow: 16890,
    netBalance: 21560,
    series: [
      { label: "04/11", inflow: 4200, outflow: 1850, netAccumulated: 2350 },
      { label: "05/11", inflow: 6800, outflow: 2100, netAccumulated: 7050 },
      { label: "06/11", inflow: 2950, outflow: 3400, netAccumulated: 6600 },
      { label: "07/11", inflow: 5400, outflow: 1620, netAccumulated: 10380 },
      { label: "10/11", inflow: 4800, outflow: 2450, netAccumulated: 12730 },
      { label: "11/11", inflow: 3900, outflow: 1780, netAccumulated: 14850 },
      { label: "12/11", inflow: 6100, outflow: 2290, netAccumulated: 18660 },
      {
        label: "Hoje",
        inflow: 4300,
        outflow: 1400,
        netAccumulated: 21560,
        isCurrent: true,
      },
    ],
  },
  appointments: [
    {
      id: "app-demo-1",
      title: "Vistoria técnica QGBT",
      clientName: "Metalúrgica Planalto Ltda.",
      technicianName: "Carlos Mendes",
      timeWindow: "09:00 – 10:30",
      dateLabel: "Hoje",
      statusLabel: "Confirmado",
      tone: "accent",
    },
    {
      id: "app-demo-2",
      title: "Manutenção preventiva subestação",
      clientName: "Condomínio Residencial Ipê",
      technicianName: "Rafael Souza",
      timeWindow: "13:30 – 16:00",
      dateLabel: "Hoje",
      statusLabel: "Em rota",
      tone: "info",
    },
    {
      id: "app-demo-3",
      title: "Medição de aterramento e SPDA",
      clientName: "Supermercado Bom Preço",
      technicianName: "Carlos Mendes",
      timeWindow: "08:30 – 11:00",
      dateLabel: "Amanhã",
      statusLabel: "Agendado",
      tone: "good",
    },
    {
      id: "app-demo-4",
      title: "Entrega técnica laudo NR-10",
      clientName: "Agroindústria Vale Verde",
      technicianName: "Equipe Engenharia",
      timeWindow: "15:00 – 16:30",
      dateLabel: "Amanhã",
      statusLabel: "Agendado",
      tone: "good",
    },
  ],
  reminders: [
    {
      id: "rem-demo-1",
      title: "Enviar revisão do orçamento #ORC-0142",
      context: "Metalúrgica Planalto · validade 7 dias",
      dueLabel: "Hoje · 17:00",
      priorityTone: "accent",
      sourceLabel: "Web",
    },
    {
      id: "rem-demo-2",
      title: "Confirmar compra de disjuntores DIN 63A",
      context: "Obra Condomínio Ipê",
      dueLabel: "Amanhã · 09:00",
      priorityTone: "warn",
      sourceLabel: "Agenda",
    },
    {
      id: "rem-demo-3",
      title: "Cobrar retorno de aprovação — Rede Paulista",
      context: "Orçamento #ORC-0138 vencendo em 48h",
      dueLabel: "Em 2 dias",
      priorityTone: "bad",
      sourceLabel: "CRM",
    },
  ],
  notifications: [
    {
      id: "notif-demo-1",
      title: "Vistoria QGBT programada para hoje",
      subtitle: "Metalúrgica Planalto Ltda. · 09:00",
      timeLabel: "Dados demonstrativos",
      tone: "accent",
    },
    {
      id: "notif-demo-2",
      title: "Orçamento #ORC-0138 próximo do vencimento",
      subtitle: "Prazo de 7 dias se encerra em breve",
      timeLabel: "Dados demonstrativos",
      tone: "warn",
    },
    {
      id: "notif-demo-3",
      title: "Lembrete diário configurado para 07:00",
      subtitle: "Resumo operacional será ativado na SPEC-07",
      timeLabel: "Dados demonstrativos",
      tone: "info",
    },
  ],
};

