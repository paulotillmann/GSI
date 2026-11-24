export type FinancialMovementType = "receita" | "despesa";

export type FinancialPaymentMethod = "pix" | "dinheiro" | "cartao" | "outros";

export type FinancialMovementStatus = "realizado" | "cancelado" | "estornado";

export type FinancialMovementSourceType = "manual" | "settlement";

export type AllowedReceiptContentType =
  | "application/pdf"
  | "image/jpeg"
  | "image/png"
  | "image/webp";

export const FINANCIAL_RECEIPTS_BUCKET = "financial-receipts";
export const MAX_RECEIPT_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

export const ALLOWED_RECEIPT_MIME_TYPES: readonly AllowedReceiptContentType[] = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export const MOVEMENT_TYPE_LABELS: Record<FinancialMovementType, string> = {
  receita: "Receita",
  despesa: "Despesa",
};

export const PAYMENT_METHOD_LABELS: Record<FinancialPaymentMethod, string> = {
  pix: "Pix",
  dinheiro: "Dinheiro",
  cartao: "Cartão",
  outros: "Outros",
};

export const MOVEMENT_STATUS_LABELS: Record<FinancialMovementStatus, string> = {
  realizado: "Realizado",
  cancelado: "Cancelado",
  estornado: "Estornado",
};

export const MOVEMENT_SOURCE_LABELS: Record<FinancialMovementSourceType, string> =
  {
    manual: "Manual",
    settlement: "Baixa",
  };

export interface FinancialCategoryView {
  id: string;
  organizationId: string;
  name: string;
  movementType: FinancialMovementType;
  isSystemDefault: boolean;
  isActive: boolean;
  movementsCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface MovementAttachmentView {
  id: string;
  movementId: string;
  fileName: string;
  contentType: AllowedReceiptContentType;
  fileSizeBytes: number;
  createdAt: string;
}

export interface CashMovementView {
  id: string;
  organizationId: string;
  movementType: FinancialMovementType;
  categoryId: string;
  categoryName: string;
  categoryIsActive: boolean;
  effectiveAt: string;
  effectiveDateKey: string;
  description: string;
  amount: number;
  method: FinancialPaymentMethod;
  sourceType: FinancialMovementSourceType;
  sourceId: string | null;
  status: FinancialMovementStatus;
  cancelledAt: string | null;
  cancelledBy: string | null;
  cancelledByName: string | null;
  cancelReason: string | null;
  createdBy: string | null;
  createdByName: string | null;
  attachments: MovementAttachmentView[];
  createdAt: string;
  updatedAt: string;
}

export interface MonthlySummaryView {
  monthKey: string;
  monthLabel: string;
  totalReceitas: number;
  totalDespesas: number;
  saldoLiquido: number;
  receitasCount: number;
  despesasCount: number;
  realizadosCount: number;
  cancelledOrReversedCount: number;
}

export interface MonthlyCashflowBucket {
  key: string;
  label: string;
  rangeLabel: string;
  inflow: number;
  outflow: number;
  periodNet: number;
  netAccumulated: number;
  isCurrent: boolean;
}

export interface CategoryBreakdownItem {
  categoryId: string;
  categoryName: string;
  movementType: FinancialMovementType;
  totalAmount: number;
  count: number;
  sharePct: number;
}

export type FinanceiroStatusFilter = "realizado" | "all" | "cancelled";

export interface FinanceiroListFilter {
  month?: string;
  movementType?: FinancialMovementType | "all";
  categoryId?: string;
  method?: FinancialPaymentMethod | "all";
  status?: FinanceiroStatusFilter;
  search?: string;
}

export interface FinanceiroDashboardData {
  monthKey: string;
  monthLabel: string;
  summary: MonthlySummaryView;
  cashflowSeries: MonthlyCashflowBucket[];
  categoryBreakdown: CategoryBreakdownItem[];
  movements: CashMovementView[];
  categories: FinancialCategoryView[];
  counts: {
    all: number;
    realizado: number;
    cancelled: number;
    receita: number;
    despesa: number;
  };
}

// ============================================================================
// SPEC-11 — Contas a Pagar e Receber, Parcelas e Baixas
// ============================================================================

export type FinanceiroTabKey = "fluxo" | "pagar" | "receber" | "alertas";
export type AccountDirection = "payable" | "receivable";
export type AccountStoredStatus = "aberto" | "parcial" | "quitado" | "cancelado";
export type AccountEffectiveStatus =
  | "aberto"
  | "atrasado"
  | "parcial"
  | "quitado"
  | "cancelado";
export type InstallmentKind = "entrada" | "parcela";

export const ACCOUNT_STATUS_LABELS: Record<AccountEffectiveStatus, string> = {
  aberto: "Em aberto",
  atrasado: "Atrasado",
  parcial: "Parcial",
  quitado: "Quitado",
  cancelado: "Cancelado",
};

export interface SettlementView {
  id: string;
  installmentId: string;
  settledAt: string;
  settledDateKey: string;
  amount: number;
  method: FinancialPaymentMethod;
  notes: string | null;
  createdBy: string | null;
  createdByName: string | null;
  reversedAt: string | null;
  reversedBy: string | null;
  reversedByName: string | null;
  reverseReason: string | null;
  createdAt: string;
}

export interface FinancialInstallmentView {
  id: string;
  direction: AccountDirection;
  payableId: string | null;
  receivableId: string | null;
  installmentNo: number;
  kind: InstallmentKind;
  label: string;
  amount: number;
  settledAmount: number;
  remainingAmount: number;
  dueDate: string;
  storedStatus: AccountStoredStatus;
  effectiveStatus: AccountEffectiveStatus;
  isOverdue: boolean;
  isDueToday: boolean;
  settlements: SettlementView[];
}

export interface PayableAttachmentView {
  id: string;
  payableId: string;
  fileName: string;
  contentType: AllowedReceiptContentType;
  fileSizeBytes: number;
  createdAt: string;
}

export interface FinancialAccountView {
  id: string;
  organizationId: string;
  direction: AccountDirection;
  counterpartyName: string;
  clientId: string | null;
  clientDocument: string | null;
  sourceOrderId: string | null;
  sourceOrderCode: string | null;
  categoryId: string;
  categoryName: string;
  description: string;
  issueDate: string;
  totalAmount: number;
  settledAmount: number;
  remainingAmount: number;
  nextDueDate: string | null;
  storedStatus: AccountStoredStatus;
  effectiveStatus: AccountEffectiveStatus;
  hasOverdue: boolean;
  hasDueToday: boolean;
  overdueAmount: number;
  installmentsCount: number;
  settledInstallmentsCount: number;
  notes: string | null;
  cancelledAt: string | null;
  cancelledByName: string | null;
  cancelReason: string | null;
  createdByName: string | null;
  installments: FinancialInstallmentView[];
  attachments: PayableAttachmentView[];
  createdAt: string;
  updatedAt: string;
}

export interface AccountsSummaryView {
  pendingTotal: number;
  overdueTotal: number;
  dueTodayTotal: number;
  settledThisMonthTotal: number;
  openAccountsCount: number;
  overdueInstallmentsCount: number;
  dueTodayInstallmentsCount: number;
  partialAccountsCount: number;
}

export type AccountsStatusFilter =
  | "pending"
  | "aberto"
  | "atrasado"
  | "parcial"
  | "quitado"
  | "cancelado"
  | "all";

export type ReceivableOriginFilter = "all" | "order" | "manual";

export interface AccountsListFilter {
  status?: AccountsStatusFilter;
  categoryId?: string;
  origin?: ReceivableOriginFilter;
  search?: string;
  month?: string;
}

export interface FinanceiroActiveClientOption {
  id: string;
  displayName: string;
  legalName: string | null;
  document: string | null;
  kind: "pf" | "pj";
}

export interface AccountsTabData {
  direction: AccountDirection;
  todayDateKey: string;
  monthKey?: string;
  summary: AccountsSummaryView;
  accounts: FinancialAccountView[];
  categories: FinancialCategoryView[];
  clients: FinanceiroActiveClientOption[];
  counts: {
    all: number;
    pending: number;
    aberto: number;
    atrasado: number;
    parcial: number;
    quitado: number;
    cancelado: number;
  };
}

export interface FinanceiroBadgeCounts {
  payablesPending: number;
  payablesOverdue: number;
  receivablesPending: number;
  receivablesOverdue: number;
}

// ============================================================================
// SPEC-12 — Alertas Financeiros Diários das 07:00 America/Sao_Paulo (WhatsApp)
// ============================================================================

export type FinancialAlertOutboxStatus =
  | "pending"
  | "sent"
  | "failed"
  | "skipped_no_phone"
  | "cancelled";

export interface FinancialAlertPreviewItem {
  installmentId: string;
  accountId: string;
  direction: AccountDirection;
  counterpartyName: string;
  description: string;
  sourceOrderCode: string | null;
  installmentNo: number;
  totalInstallments: number;
  kind: InstallmentKind;
  installmentLabel: string;
  dueDate: string;
  daysOverdue: number;
  amount: number;
  settledAmount: number;
  remainingAmount: number;
  isPartial: boolean;
}

export interface FinancialAlertDirectionPreview {
  direction: AccountDirection;
  dateKey: string;
  dueTodayCount: number;
  overdueCount: number;
  dueTodayTotal: number;
  overdueTotal: number;
  grandTotal: number;
  dueToday: FinancialAlertPreviewItem[];
  overdue: FinancialAlertPreviewItem[];
  messageText: string;
}

export interface FinancialAlertRecipientView {
  authorizationId: string;
  userId: string;
  userName: string;
  userRole: string;
  userStatus: string;
  label: string;
  phoneMasked: string;
  authIsActive: boolean;
  receivesFinancialAlerts: boolean;
  hasFinanceiroView: boolean;
  whatsappNotificationsEnabled: boolean;
  isEligible: boolean;
}

export interface FinancialAlertOutboxLogView {
  id: string;
  eventType: string;
  direction: AccountDirection | null;
  recipientUserId: string | null;
  recipientName: string;
  recipientPhoneMasked: string | null;
  status: FinancialAlertOutboxStatus;
  attempts: number;
  maxAttempts: number;
  lastError: string | null;
  externalMessageId: string | null;
  scheduledFor: string;
  nextRetryAt: string | null;
  sentAt: string | null;
  createdAt: string;
  dateKey: string | null;
}

export interface FinancialAlertAuditLogView {
  id: string;
  action: string;
  createdAt: string;
  dateKey: string | null;
  mode: string | null;
  recipientsCount: number;
  queuedPayables: number;
  queuedReceivables: number;
  deduped: number;
  sent: number;
  failed: number;
  skippedNotConfigured: number;
}

export interface FinancialAlertsTabData {
  dateKey: string;
  timezone: string;
  scheduledTimeLabel: string;
  evolutionActive: boolean;
  canDispatchManual: boolean;
  payablesPreview: FinancialAlertDirectionPreview;
  receivablesPreview: FinancialAlertDirectionPreview;
  recipients: FinancialAlertRecipientView[];
  eligibleRecipientsCount: number;
  outboxLogs: FinancialAlertOutboxLogView[];
  auditLogs: FinancialAlertAuditLogView[];
}


