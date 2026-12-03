import { isValidUuid } from "@/lib/crm/types";
import { QUOTE_NOTES_MAX_LENGTH } from "@/lib/comercial/quote-client-notes";
import {
  computeCommercialDocumentTotals,
  computePaymentInstallmentPreview,
  parseMoneyCents,
  type ComputedDocumentTotals,
  type RawCommercialLineInput,
} from "@/lib/comercial/pricing";
import {
  getDefaultValidUntilIso,
  getTodayDateIsoBr,
  type OrderPaymentTerms,
  type OrderStatus,
  type PaymentMethodOption,
  type QuoteStatus,
} from "@/lib/comercial/types";

export class CommercialValidationError extends Error {
  readonly code = "VALIDATION_ERROR";
  readonly fieldErrors: Record<string, string>;

  constructor(message: string, fieldErrors: Record<string, string> = {}) {
    super(message);
    this.name = "CommercialValidationError";
    this.fieldErrors = fieldErrors;
  }
}

export interface ValidatedQuotePayload {
  clientId: string;
  validUntil: string;
  notes: string | null;
  computed: ComputedDocumentTotals;
}

export interface ValidatedConvertOrderPayload {
  notes: string | null;
  computed: ComputedDocumentTotals;
  paymentTerms: OrderPaymentTerms;
}

const VALID_QUOTE_STATUSES: readonly QuoteStatus[] = [
  "rascunho",
  "enviado",
  "aprovado",
  "recusado",
  "cancelado",
];

const VALID_ORDER_STATUSES: readonly OrderStatus[] = [
  "confirmado",
  "em_execucao",
  "concluido",
  "cancelado",
];

const VALID_PAYMENT_METHODS: readonly PaymentMethodOption[] = [
  "pix",
  "boleto",
  "cartao",
  "transferencia",
  "dinheiro",
  "combinar",
];

function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

function normalizeRawLines(rawItems: unknown): RawCommercialLineInput[] {
  if (!Array.isArray(rawItems)) return [];
  return rawItems.map((entry) => {
    const row = (entry ?? {}) as Record<string, unknown>;
    return {
      catalogItemId:
        typeof row.catalogItemId === "string" ? row.catalogItemId : null,
      itemType:
        row.itemType === "produto" || row.itemType === "servico"
          ? row.itemType
          : "produto",
      descriptionSnapshot:
        typeof row.descriptionSnapshot === "string"
          ? row.descriptionSnapshot
          : "",
      unitSnapshot:
        typeof row.unitSnapshot === "string" ? row.unitSnapshot : "un",
      qty:
        typeof row.qty === "number" || typeof row.qty === "string"
          ? row.qty
          : "",
      suggestedUnitPrice:
        typeof row.suggestedUnitPrice === "number" ||
        typeof row.suggestedUnitPrice === "string"
          ? row.suggestedUnitPrice
          : null,
      unitPrice:
        typeof row.unitPrice === "number" || typeof row.unitPrice === "string"
          ? row.unitPrice
          : "",
      itemDiscount:
        typeof row.itemDiscount === "number" ||
        typeof row.itemDiscount === "string"
          ? row.itemDiscount
          : 0,
    };
  });
}

export function validateQuotePayload(input: unknown): ValidatedQuotePayload {
  if (!input || typeof input !== "object") {
    throw new CommercialValidationError("Corpo da requisição inválido.");
  }

  const body = input as Record<string, unknown>;
  const fieldErrors: Record<string, string> = {};

  const clientId = typeof body.clientId === "string" ? body.clientId.trim() : "";
  if (!isValidUuid(clientId)) {
    fieldErrors.clientId = "Selecione um cliente válido.";
  }

  const validUntilRaw =
    typeof body.validUntil === "string" ? body.validUntil.trim() : "";
  const validUntil = validUntilRaw || getDefaultValidUntilIso(7);
  if (!isValidIsoDate(validUntil)) {
    fieldErrors.validUntil = "Informe uma data de validade válida.";
  }

  const rawNotes = typeof body.notes === "string" ? body.notes.trim() : "";
  if (rawNotes.length > QUOTE_NOTES_MAX_LENGTH) {
    fieldErrors.notes = `As observações da proposta devem ter no máximo ${QUOTE_NOTES_MAX_LENGTH.toLocaleString("pt-BR")} caracteres.`;
  }
  const notes =
    rawNotes.length > 0 ? rawNotes.slice(0, QUOTE_NOTES_MAX_LENGTH) : null;

  const overallRaw =
    typeof body.overallDiscount === "number" ||
    typeof body.overallDiscount === "string"
      ? body.overallDiscount
      : 0;

  const linesResult = computeCommercialDocumentTotals(
    normalizeRawLines(body.items),
    overallRaw,
  );

  if (!linesResult.ok) {
    Object.assign(fieldErrors, linesResult.fieldErrors);
  }

  if (Object.keys(fieldErrors).length > 0 || !linesResult.ok) {
    throw new CommercialValidationError(
      Object.values(fieldErrors)[0] ?? "Dados do orçamento inválidos.",
      fieldErrors,
    );
  }

  return {
    clientId,
    validUntil,
    notes,
    computed: linesResult.data,
  };
}

export function validateConvertOrderPayload(
  input: unknown,
): ValidatedConvertOrderPayload {
  if (!input || typeof input !== "object") {
    throw new CommercialValidationError("Corpo da requisição inválido.");
  }

  const body = input as Record<string, unknown>;
  const fieldErrors: Record<string, string> = {};

  const rawNotes = typeof body.notes === "string" ? body.notes.trim() : "";
  if (rawNotes.length > QUOTE_NOTES_MAX_LENGTH) {
    fieldErrors.notes = `As observações do pedido devem ter no máximo ${QUOTE_NOTES_MAX_LENGTH.toLocaleString("pt-BR")} caracteres.`;
  }
  const notes =
    rawNotes.length > 0 ? rawNotes.slice(0, QUOTE_NOTES_MAX_LENGTH) : null;

  const overallRaw =
    typeof body.overallDiscount === "number" ||
    typeof body.overallDiscount === "string"
      ? body.overallDiscount
      : 0;

  const linesResult = computeCommercialDocumentTotals(
    normalizeRawLines(body.items),
    overallRaw,
  );
  if (!linesResult.ok) {
    Object.assign(fieldErrors, linesResult.fieldErrors);
  }

  const rawTerms =
    body.paymentTerms && typeof body.paymentTerms === "object"
      ? (body.paymentTerms as Record<string, unknown>)
      : {};

  const methodRaw =
    typeof rawTerms.method === "string" ? rawTerms.method.trim() : "pix";
  const method = VALID_PAYMENT_METHODS.includes(
    methodRaw as PaymentMethodOption,
  )
    ? (methodRaw as PaymentMethodOption)
    : "pix";

  const downRaw =
    typeof rawTerms.downPayment === "number" ||
    typeof rawTerms.downPayment === "string"
      ? rawTerms.downPayment
      : 0;
  const downCents = parseMoneyCents(downRaw);
  if (downCents === null || downCents < 0) {
    fieldErrors["paymentTerms.downPayment"] =
      "Valor de entrada inválido (não pode ser negativo).";
  }

  const totalCents = linesResult.ok ? linesResult.data.totalCents : 0;
  if (linesResult.ok && downCents !== null && downCents > totalCents) {
    fieldErrors["paymentTerms.downPayment"] =
      "A entrada não pode ser maior que o valor total do pedido.";
  }

  const todayIso = getTodayDateIsoBr();
  const downDateRaw =
    typeof rawTerms.downPaymentDate === "string"
      ? rawTerms.downPaymentDate.trim()
      : "";
  const downPaymentDate =
    downCents && downCents > 0 ? downDateRaw || todayIso : null;
  if (downPaymentDate && !isValidIsoDate(downPaymentDate)) {
    fieldErrors["paymentTerms.downPaymentDate"] =
      "Data da entrada inválida.";
  }

  const installmentsRaw = Number(rawTerms.installmentsCount ?? 1);
  const installmentsCount = Number.isFinite(installmentsRaw)
    ? Math.floor(installmentsRaw)
    : 1;
  if (installmentsCount < 1 || installmentsCount > 36) {
    fieldErrors["paymentTerms.installmentsCount"] =
      "Informe entre 1 e 36 parcelas.";
  }

  const firstDueRaw =
    typeof rawTerms.firstDueDate === "string"
      ? rawTerms.firstDueDate.trim()
      : "";
  const firstDueDate = firstDueRaw || getDefaultValidUntilIso(30);
  if (!isValidIsoDate(firstDueDate)) {
    fieldErrors["paymentTerms.firstDueDate"] =
      "Informe uma data válida para o primeiro vencimento.";
  }

  const intervalRaw = Number(rawTerms.intervalDays ?? 30);
  const intervalDays = Number.isFinite(intervalRaw)
    ? Math.floor(intervalRaw)
    : 30;
  if (intervalDays < 1 || intervalDays > 365) {
    fieldErrors["paymentTerms.intervalDays"] =
      "Intervalo entre parcelas deve ficar entre 1 e 365 dias.";
  }

  const termsNotes =
    typeof rawTerms.notes === "string" && rawTerms.notes.trim().length > 0
      ? rawTerms.notes.trim().slice(0, 1000)
      : null;

  if (Object.keys(fieldErrors).length > 0 || !linesResult.ok) {
    throw new CommercialValidationError(
      Object.values(fieldErrors)[0] ??
        "Revise os dados e condições de pagamento do pedido.",
      fieldErrors,
    );
  }

  const safeDownCents = downCents ?? 0;
  const schedule = computePaymentInstallmentPreview({
    totalCents: linesResult.data.totalCents,
    downPaymentCents: safeDownCents,
    downPaymentDate,
    installmentsCount,
    firstDueDate,
    intervalDays,
  });

  return {
    notes,
    computed: linesResult.data,
    paymentTerms: {
      method,
      downPayment: Number((safeDownCents / 100).toFixed(2)),
      downPaymentDate,
      installmentsCount,
      firstDueDate,
      intervalDays,
      notes: termsNotes,
      schedule,
    },
  };
}

export function validateQuoteStatusInput(status: unknown): QuoteStatus {
  if (
    typeof status !== "string" ||
    !VALID_QUOTE_STATUSES.includes(status as QuoteStatus)
  ) {
    throw new CommercialValidationError("Status de orçamento inválido.", {
      status: "Informe um status de orçamento válido.",
    });
  }
  return status as QuoteStatus;
}

export function validateOrderStatusInput(status: unknown): OrderStatus {
  if (
    typeof status !== "string" ||
    !VALID_ORDER_STATUSES.includes(status as OrderStatus)
  ) {
    throw new CommercialValidationError("Status de pedido inválido.", {
      status: "Informe um status de pedido válido.",
    });
  }
  return status as OrderStatus;
}

