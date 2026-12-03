export type OnlineCashflowEntryType = "receita" | "despesa";

export type OnlineCashflowSource = "manual" | "whatsapp";

export type OnlineCashflowPaymentMethod =
  | "pix"
  | "dinheiro"
  | "deposito"
  | "cartao_credito"
  | "cartao_debito"
  | "cheque"
  | "outros";

export const ONLINE_PAYMENT_METHOD_VALUES: readonly OnlineCashflowPaymentMethod[] =
  [
    "pix",
    "dinheiro",
    "deposito",
    "cartao_credito",
    "cartao_debito",
    "cheque",
    "outros",
  ] as const;

export const ONLINE_ENTRY_TYPE_LABELS: Record<OnlineCashflowEntryType, string> =
  {
    receita: "Receita",
    despesa: "Despesa",
  };

export const ONLINE_SOURCE_LABELS: Record<OnlineCashflowSource, string> = {
  manual: "Manual",
  whatsapp: "WhatsApp",
};

export const ONLINE_PAYMENT_METHOD_LABELS: Record<
  OnlineCashflowPaymentMethod,
  string
> = {
  pix: "Pix",
  dinheiro: "Dinheiro",
  deposito: "Depósito",
  cartao_credito: "Cartão de crédito",
  cartao_debito: "Cartão de débito",
  cheque: "Cheque",
  outros: "Outros",
};

export interface OnlineCashflowCategoryView {
  id: string;
  organizationId: string;
  name: string;
  entryType: OnlineCashflowEntryType;
  isSystemDefault: boolean;
  isActive: boolean;
  entriesCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface OnlineCashflowEntryView {
  id: string;
  organizationId: string;
  ownerUserId: string;
  ownerUserName: string | null;
  entryType: OnlineCashflowEntryType;
  categoryId: string;
  categoryName: string;
  categoryIsActive: boolean;
  reference: string;
  recordedAt: string;
  recordedDateKey: string;
  recordedDateTimeLocal: string;
  amount: number;
  paymentMethod: OnlineCashflowPaymentMethod;
  source: OnlineCashflowSource;
  createdBy: string | null;
  createdByName: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface OnlineCashflowSummaryView {
  monthKey: string;
  monthLabel: string;
  totalReceitas: number;
  totalDespesas: number;
  saldoLiquido: number;
  receitasCount: number;
  despesasCount: number;
  totalCount: number;
}

export interface OnlineCashflowCategoryBreakdownItem {
  categoryId: string;
  categoryName: string;
  entryType: OnlineCashflowEntryType;
  totalAmount: number;
  count: number;
  sharePct: number;
}

export interface OnlineCashflowMemberOption {
  userId: string;
  name: string;
}

export interface OnlineCashflowChartBucket {
  key: string;
  label: string;
  rangeLabel: string;
  inflow: number;
  outflow: number;
  periodNet: number;
  isCurrent: boolean;
}

export interface OnlineCashflowKpiComparisons {
  hasComparison: boolean;
  previousMonthLabel: string | null;
  receitasDeltaPct: number | null;
  despesasDeltaPct: number | null;
  saldoDeltaPct: number | null;
  receitasAvgTicket: number;
  despesasAvgTicket: number;
  receitasSparkline: number[];
  despesasSparkline: number[];
  saldoSparkline: number[];
}

export interface OnlineCashflowListFilter {
  month?: string;
  entryType?: OnlineCashflowEntryType | "all";
  categoryId?: string;
  paymentMethod?: OnlineCashflowPaymentMethod | "all";
  source?: OnlineCashflowSource | "all";
  ownerUserId?: string;
  search?: string;
}

export interface OnlineCashflowDashboardData {
  monthKey: string;
  monthLabel: string;
  isAdmin: boolean;
  summary: OnlineCashflowSummaryView;
  comparisons: OnlineCashflowKpiComparisons;
  chartSeries: OnlineCashflowChartBucket[];
  categoryBreakdown: OnlineCashflowCategoryBreakdownItem[];
  entries: OnlineCashflowEntryView[];
  categories: OnlineCashflowCategoryView[];
  members: OnlineCashflowMemberOption[];
  counts: {
    all: number;
    receita: number;
    despesa: number;
    manual: number;
    whatsapp: number;
  };
}

