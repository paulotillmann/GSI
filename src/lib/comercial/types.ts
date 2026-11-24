import { APP_TIMEZONE } from "@/lib/format/br";

export type QuoteStatus =
  | "rascunho"
  | "enviado"
  | "aprovado"
  | "recusado"
  | "cancelado";

export type OrderStatus =
  | "confirmado"
  | "em_execucao"
  | "concluido"
  | "cancelado";

export type CommercialEntityKind = "quote" | "order";
export type CommercialItemType = "produto" | "servico";

export type KanbanColumnId =
  | "quote:rascunho"
  | "quote:enviado"
  | "quote:aprovado"
  | "order:confirmado"
  | "order:em_execucao"
  | "order:concluido"
  | "closed";

export type PaymentMethodOption =
  | "pix"
  | "boleto"
  | "cartao"
  | "transferencia"
  | "dinheiro"
  | "combinar";

export const QUOTE_STATUS_LABELS: Record<QuoteStatus, string> = {
  rascunho: "Rascunho",
  enviado: "Enviado",
  aprovado: "Aprovado",
  recusado: "Recusado",
  cancelado: "Cancelado",
};

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  confirmado: "Pedido Confirmado",
  em_execucao: "Em Execução",
  concluido: "Concluído",
  cancelado: "Cancelado",
};

export const PAYMENT_METHOD_LABELS: Record<PaymentMethodOption, string> = {
  pix: "PIX",
  boleto: "Boleto bancário",
  cartao: "Cartão",
  transferencia: "Transferência / TED",
  dinheiro: "Dinheiro",
  combinar: "A combinar",
};

export const COMMERCIAL_ITEM_TYPE_LABELS: Record<CommercialItemType, string> = {
  produto: "Produto",
  servico: "Serviço",
};

export const HISTORY_EVENT_LABELS: Record<string, string> = {
  quote_created: "Orçamento criado",
  quote_updated: "Orçamento atualizado",
  quote_status_changed: "Status do orçamento alterado",
  manual_price_override: "Preço manual diferente do catálogo",
  quote_converted_to_order: "Orçamento convertido manualmente em pedido",
  order_created: "Pedido confirmado",
  order_status_changed: "Status do pedido alterado",
};

export interface KanbanColumnDefinition {
  id: KanbanColumnId;
  title: string;
  subtitle: string;
  entityKind: "quote" | "order" | "mixed_closed";
  targetStatus?: QuoteStatus | OrderStatus;
}

export const COMMERCIAL_KANBAN_COLUMNS: readonly KanbanColumnDefinition[] = [
  {
    id: "quote:rascunho",
    title: "Rascunho",
    subtitle: "Propostas em elaboração",
    entityKind: "quote",
    targetStatus: "rascunho",
  },
  {
    id: "quote:enviado",
    title: "Enviado",
    subtitle: "Aguardando retorno",
    entityKind: "quote",
    targetStatus: "enviado",
  },
  {
    id: "quote:aprovado",
    title: "Aprovado",
    subtitle: "Pronto p/ converter",
    entityKind: "quote",
    targetStatus: "aprovado",
  },
  {
    id: "order:confirmado",
    title: "Pedido Confirmado",
    subtitle: "Convertidos manualmente",
    entityKind: "order",
    targetStatus: "confirmado",
  },
  {
    id: "order:em_execucao",
    title: "Em Execução",
    subtitle: "Serviço / entrega ativa",
    entityKind: "order",
    targetStatus: "em_execucao",
  },
  {
    id: "order:concluido",
    title: "Concluído",
    subtitle: "Pedidos finalizados",
    entityKind: "order",
    targetStatus: "concluido",
  },
  {
    id: "closed",
    title: "Recusado / Cancelado",
    subtitle: "Ciclo encerrado",
    entityKind: "mixed_closed",
  },
] as const;

export function formatQuoteCode(sequentialNumber: number): string {
  return `ORC-${String(sequentialNumber).padStart(4, "0")}`;
}

export function formatOrderCode(sequentialNumber: number): string {
  return `PED-${String(sequentialNumber).padStart(4, "0")}`;
}

export function getTodayDateIsoBr(referenceDate: Date = new Date()): string {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: APP_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return formatter.format(referenceDate);
}

export function getDefaultValidUntilIso(
  daysAhead = 7,
  referenceDate: Date = new Date(),
): string {
  const todayIso = getTodayDateIsoBr(referenceDate);
  const [y, m, d] = todayIso.split("-").map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d + daysAhead));
  return utc.toISOString().slice(0, 10);
}

export interface CommercialClientSummary {
  id: string;
  displayName: string;
  legalName: string | null;
  contactName: string;
  whatsapp: string | null;
  businessPhone: string | null;
  email: string | null;
  document: string | null;
  kind: "pf" | "pj";
  addressLine: string | null;
}

export interface CommercialLineView {
  id: string;
  sortOrder: number;
  catalogItemId: string | null;
  itemType: CommercialItemType;
  descriptionSnapshot: string;
  unitSnapshot: string;
  qty: number;
  suggestedUnitPrice: number | null;
  unitPrice: number;
  itemDiscount: number;
  lineTotal: number;
  hasManualPriceOverride: boolean;
}

export interface CommercialHistoryEventView {
  id: string;
  entityType: CommercialEntityKind;
  quoteId: string | null;
  orderId: string | null;
  eventType: string;
  fromStatus: string | null;
  toStatus: string | null;
  note: string | null;
  metadata: Record<string, unknown>;
  actorId: string | null;
  actorName: string | null;
  createdAt: string;
}

export interface PaymentInstallmentTerm {
  number: number;
  dueDate: string;
  amount: number;
  kind: "entrada" | "parcela";
}

export interface OrderPaymentTerms {
  method: PaymentMethodOption;
  downPayment: number;
  downPaymentDate: string | null;
  installmentsCount: number;
  firstDueDate: string;
  intervalDays: number;
  notes: string | null;
  schedule: PaymentInstallmentTerm[];
}

export interface CommercialBoardCard {
  boardKey: string;
  entityKind: CommercialEntityKind;
  entityId: string;
  columnId: KanbanColumnId;
  sequentialNumber: number;
  documentCode: string;
  sourceQuoteId: string | null;
  sourceQuoteSequentialNumber: number | null;
  sourceQuoteCode: string | null;
  clientId: string;
  clientName: string;
  status: QuoteStatus | OrderStatus;
  statusLabel: string;
  validUntil: string | null;
  isExpired: boolean;
  referenceDate: string;
  subtotal: number;
  itemDiscountTotal: number;
  overallDiscount: number;
  total: number;
  itemsCount: number;
  productItemsCount: number;
  serviceItemsCount: number;
  convertedOrderId: string | null;
  convertedOrderCode: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface QuoteDetailView {
  id: string;
  organizationId: string;
  sequentialNumber: number;
  documentCode: string;
  clientId: string;
  client: CommercialClientSummary;
  status: QuoteStatus;
  validUntil: string;
  isExpired: boolean;
  notes: string | null;
  subtotal: number;
  itemDiscountTotal: number;
  overallDiscount: number;
  total: number;
  items: CommercialLineView[];
  linkedOrder: {
    id: string;
    sequentialNumber: number;
    documentCode: string;
    status: OrderStatus;
    total: number;
    confirmedAt: string;
  } | null;
  history: CommercialHistoryEventView[];
  createdAt: string;
  updatedAt: string;
}

export interface OrderDetailView {
  id: string;
  organizationId: string;
  sequentialNumber: number;
  documentCode: string;
  sourceQuoteId: string;
  sourceQuoteSequentialNumber: number;
  sourceQuoteCode: string;
  clientId: string;
  client: CommercialClientSummary;
  status: OrderStatus;
  confirmedAt: string;
  notes: string | null;
  subtotal: number;
  itemDiscountTotal: number;
  overallDiscount: number;
  total: number;
  paymentTerms: OrderPaymentTerms | null;
  items: CommercialLineView[];
  preservedQuote: {
    id: string;
    documentCode: string;
    validUntil: string;
    notes: string | null;
    subtotal: number;
    itemDiscountTotal: number;
    overallDiscount: number;
    total: number;
    createdAt: string;
    items: CommercialLineView[];
  };
  history: CommercialHistoryEventView[];
  createdAt: string;
  updatedAt: string;
}

export interface CommercialBoardCounts {
  totalActiveCycle: number;
  quotesOpen: number;
  quotesApproved: number;
  ordersActive: number;
  ordersConcluded: number;
  closed: number;
  pipelineValue: number;
}

export interface CommercialBoardFilter {
  search?: string;
  typeFilter?: "all" | "quote" | "order";
  statusFilter?: string;
}

export interface CommercialTableRow {
  rowKey: string;
  entityKind: CommercialEntityKind;
  entityId: string;
  documentCode: string;
  sequentialNumber: number;
  clientId: string;
  clientName: string;
  status: QuoteStatus | OrderStatus;
  statusLabel: string;
  referenceDate: string;
  validUntil: string | null;
  isExpired: boolean;
  sourceQuoteId: string | null;
  sourceQuoteCode: string | null;
  convertedOrderId: string | null;
  convertedOrderCode: string | null;
  subtotal: number;
  itemDiscountTotal: number;
  overallDiscount: number;
  total: number;
  itemsCount: number;
  productItemsCount: number;
  serviceItemsCount: number;
  createdAt: string;
}

export interface CommercialBoardResult {
  cards: CommercialBoardCard[];
  tableRows: CommercialTableRow[];
  allQuotesCount: number;
  allOrdersCount: number;
  counts: CommercialBoardCounts;
}

export interface ClientCommercialTabRecord {
  entityKind: CommercialEntityKind;
  entityId: string;
  documentCode: string;
  status: string;
  statusLabel: string;
  referenceDate: string;
  validUntil: string | null;
  sourceQuoteCode: string | null;
  convertedOrderCode: string | null;
  total: number;
  createdAt: string;
}
