import { AppError } from "@/lib/errors/app-error";
import { APP_TIMEZONE, parseDecimalBrl } from "@/lib/format/br";
import { isValidUuid } from "@/lib/crm/types";
import {
  ALLOWED_RECEIPT_MIME_TYPES,
  MAX_RECEIPT_FILE_SIZE_BYTES,
  type AccountEffectiveStatus,
  type AccountStoredStatus,
  type AllowedReceiptContentType,
  type FinancialMovementType,
  type FinancialPaymentMethod,
  type InstallmentKind,
} from "@/lib/financeiro/types";

const SAO_PAULO_OFFSET = "-03:00";

const monthPartsFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: APP_TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const monthLabelFormatter = new Intl.DateTimeFormat("pt-BR", {
  timeZone: APP_TIMEZONE,
  month: "long",
  year: "numeric",
});

export class FinanceiroValidationError extends AppError {
  readonly fieldErrors: Record<string, string>;

  constructor(
    fieldErrors: Record<string, string>,
    message = "Verifique os campos financeiros informados.",
  ) {
    super("VALIDATION_ERROR", message);
    this.name = "FinanceiroValidationError";
    this.fieldErrors = fieldErrors;
  }
}

export function isValidMonthKey(value: unknown): value is string {
  if (typeof value !== "string") return false;
  if (!/^\d{4}-\d{2}$/.test(value)) return false;
  const [year, month] = value.split("-").map(Number);
  return year >= 2000 && year <= 2100 && month >= 1 && month <= 12;
}

export function getCurrentSaoPauloMonthKey(now: Date = new Date()): string {
  const parts = monthPartsFormatter.formatToParts(now);
  const year = parts.find((p) => p.type === "year")?.value ?? "2026";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  return `${year}-${month}`;
}

export function getSaoPauloDateKeyFromIso(value: Date | string): string {
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) {
    return getCurrentSaoPauloDateKey();
  }
  const parts = monthPartsFormatter.formatToParts(date);
  const year = parts.find((p) => p.type === "year")?.value ?? "2026";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
}

export function getCurrentSaoPauloDateKey(now: Date = new Date()): string {
  return getSaoPauloDateKeyFromIso(now);
}

export function stepMonthKey(monthKey: string, deltaMonths: -1 | 1): string {
  const safe = isValidMonthKey(monthKey)
    ? monthKey
    : getCurrentSaoPauloMonthKey();
  const [year, month] = safe.split("-").map(Number);
  const dt = new Date(Date.UTC(year, month - 1 + deltaMonths, 1, 12, 0, 0));
  const yy = String(dt.getUTCFullYear()).padStart(4, "0");
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  return `${yy}-${mm}`;
}

export function formatMonthLabelPtBr(monthKey: string): string {
  const safe = isValidMonthKey(monthKey)
    ? monthKey
    : getCurrentSaoPauloMonthKey();
  const dt = new Date(`${safe}-15T12:00:00${SAO_PAULO_OFFSET}`);
  const formatted = monthLabelFormatter.format(dt);
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

/**
 * Retorna os limites exatos do mês selecionado em America/Sao_Paulo (-03:00):
 * [startIso, nextMonthStartIso) — intervalo semiaberto para evitar sobreposição.
 */
export function getMonthBoundsSaoPaulo(monthKey: string): {
  monthKey: string;
  monthLabel: string;
  daysInMonth: number;
  startIso: string;
  nextMonthStartIso: string;
} {
  const safe = isValidMonthKey(monthKey)
    ? monthKey
    : getCurrentSaoPauloMonthKey();
  const [year, month] = safe.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const nextMonthKey = stepMonthKey(safe, 1);

  const startDate = new Date(`${safe}-01T00:00:00${SAO_PAULO_OFFSET}`);
  const nextStartDate = new Date(
    `${nextMonthKey}-01T00:00:00${SAO_PAULO_OFFSET}`,
  );

  return {
    monthKey: safe,
    monthLabel: formatMonthLabelPtBr(safe),
    daysInMonth,
    startIso: startDate.toISOString(),
    nextMonthStartIso: nextStartDate.toISOString(),
  };
}

/**
 * Converte data ("YYYY-MM-DD") ou datetime-local ("YYYY-MM-DDTHH:mm") ou ISO
 * para ISO UTC respeitando o fuso operacional America/Sao_Paulo (-03:00).
 * Datas puras recebem 12:00:00-03:00 para permanecerem estáveis no dia civil brasileiro.
 */
export function parseEffectiveAtSaoPaulo(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const [y, m, d] = trimmed.split("-").map(Number);
    const check = new Date(Date.UTC(y, m - 1, d));
    if (
      check.getUTCFullYear() !== y ||
      check.getUTCMonth() !== m - 1 ||
      check.getUTCDate() !== d
    ) {
      return null;
    }
    return new Date(`${trimmed}T12:00:00${SAO_PAULO_OFFSET}`).toISOString();
  }

  const hasExplicitZone =
    /([Zz]|[+-]\d{2}:?\d{2})$/.test(trimmed) && trimmed.includes("T");

  let normalized = trimmed;
  if (!hasExplicitZone) {
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)) {
      normalized = `${trimmed}:00${SAO_PAULO_OFFSET}`;
    } else if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(trimmed)) {
      normalized = `${trimmed}${SAO_PAULO_OFFSET}`;
    } else {
      return null;
    }
  }

  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return parsed.toISOString();
}

export interface ValidatedFinancialCategoryInput {
  name: string;
  movement_type: FinancialMovementType;
  is_active: boolean;
}

export function validateFinancialCategoryInput(
  raw: unknown,
): ValidatedFinancialCategoryInput {
  if (!raw || typeof raw !== "object") {
    throw new FinanceiroValidationError({
      name: "Dados inválidos para categoria financeira.",
    });
  }

  const body = raw as Record<string, unknown>;
  const fieldErrors: Record<string, string> = {};

  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (name.length < 2) {
    fieldErrors.name = "Informe o nome da categoria (mínimo 2 caracteres).";
  } else if (name.length > 80) {
    fieldErrors.name = "O nome da categoria pode ter no máximo 80 caracteres.";
  }

  const movementType = body.movementType ?? body.movement_type;
  if (movementType !== "receita" && movementType !== "despesa") {
    fieldErrors.movementType = "Selecione o tipo da categoria (Receita ou Despesa).";
  }

  if (Object.keys(fieldErrors).length > 0) {
    throw new FinanceiroValidationError(fieldErrors);
  }

  return {
    name,
    movement_type: movementType as FinancialMovementType,
    is_active: body.isActive === undefined ? true : Boolean(body.isActive),
  };
}

export interface ValidatedCashMovementInput {
  movement_type: FinancialMovementType;
  category_id: string;
  effective_at: string;
  description: string;
  amount: string;
  method: FinancialPaymentMethod;
}

export function validateCashMovementInput(
  raw: unknown,
): ValidatedCashMovementInput {
  if (!raw || typeof raw !== "object") {
    throw new FinanceiroValidationError({
      description: "Dados inválidos para lançamento financeiro.",
    });
  }

  const body = raw as Record<string, unknown>;
  const fieldErrors: Record<string, string> = {};

  const movementType = body.movementType ?? body.movement_type;
  if (movementType !== "receita" && movementType !== "despesa") {
    fieldErrors.movementType = "Selecione se o lançamento é Receita ou Despesa.";
  }

  const categoryIdRaw = body.categoryId ?? body.category_id;
  const categoryId =
    typeof categoryIdRaw === "string" ? categoryIdRaw.trim() : "";
  if (!categoryId || !isValidUuid(categoryId)) {
    fieldErrors.categoryId = "Selecione uma categoria financeira válida.";
  }

  const description =
    typeof body.description === "string" ? body.description.trim() : "";
  if (description.length < 2) {
    fieldErrors.description = "Informe a descrição (mínimo 2 caracteres).";
  } else if (description.length > 240) {
    fieldErrors.description = "A descrição pode ter no máximo 240 caracteres.";
  }

  const rawAmount = body.amount;
  const amountStr =
    typeof rawAmount === "number"
      ? Number.isFinite(rawAmount)
        ? rawAmount.toFixed(2)
        : ""
      : typeof rawAmount === "string"
        ? rawAmount
        : "";
  const parsedAmount = parseDecimalBrl(amountStr);
  if (!parsedAmount) {
    fieldErrors.amount = "Informe um valor monetário válido (ex.: 1.250,00).";
  } else if (Number(parsedAmount) <= 0) {
    fieldErrors.amount = "O valor do lançamento deve ser maior que zero.";
  } else if (Number(parsedAmount) > 999999999999.99) {
    fieldErrors.amount = "Valor acima do limite permitido.";
  }

  const effectiveAtRaw = body.effectiveAt ?? body.effective_at;
  const effectiveAtIso = parseEffectiveAtSaoPaulo(effectiveAtRaw);
  if (!effectiveAtIso) {
    fieldErrors.effectiveAt = "Informe uma data de efetivação válida.";
  }

  const method = body.method;
  if (
    method !== "pix" &&
    method !== "dinheiro" &&
    method !== "cartao" &&
    method !== "outros"
  ) {
    fieldErrors.method =
      "Selecione um método de pagamento válido (Pix, Dinheiro, Cartão ou Outros).";
  }

  if (Object.keys(fieldErrors).length > 0) {
    throw new FinanceiroValidationError(fieldErrors);
  }

  return {
    movement_type: movementType as FinancialMovementType,
    category_id: categoryId,
    effective_at: effectiveAtIso!,
    description,
    amount: parsedAmount!,
    method: method as FinancialPaymentMethod,
  };
}

export interface ValidatedCancelMovementInput {
  status: "cancelado" | "estornado";
  cancelReason: string;
}

export function validateCancelMovementInput(
  raw: unknown,
): ValidatedCancelMovementInput {
  if (!raw || typeof raw !== "object") {
    throw new FinanceiroValidationError({
      cancelReason: "Informe o motivo do cancelamento ou estorno.",
    });
  }

  const body = raw as Record<string, unknown>;
  const fieldErrors: Record<string, string> = {};

  const action = body.action ?? body.status;
  const status =
    action === "reverse" || action === "estornado"
      ? "estornado"
      : action === "cancel" || action === "cancelado"
        ? "cancelado"
        : null;

  if (!status) {
    fieldErrors.action = "Tipo inválido: informe Cancelamento ou Estorno.";
  }

  const reasonRaw = body.cancelReason ?? body.cancel_reason ?? body.reason;
  const cancelReason =
    typeof reasonRaw === "string" ? reasonRaw.trim() : "";
  if (cancelReason.length < 3) {
    fieldErrors.cancelReason =
      "Informe o motivo para rastreabilidade (mínimo 3 caracteres).";
  } else if (cancelReason.length > 300) {
    fieldErrors.cancelReason = "O motivo pode ter no máximo 300 caracteres.";
  }

  if (Object.keys(fieldErrors).length > 0) {
    throw new FinanceiroValidationError(fieldErrors);
  }

  return {
    status: status!,
    cancelReason,
  };
}

export function sanitizeAttachmentFileName(originalName: string): string {
  const base = originalName
    .split(/[\\/]/)
    .pop()
    ?.normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 80);

  return base && base.length > 0 ? base : "comprovante";
}

export function validateAttachmentFileMetadata(file: {
  name: string;
  type: string;
  size: number;
}): {
  fileName: string;
  safeStorageFileName: string;
  contentType: AllowedReceiptContentType;
  fileSizeBytes: number;
} {
  const fieldErrors: Record<string, string> = {};

  const fileName = (file.name || "").trim();
  if (!fileName) {
    fieldErrors.file = "Selecione um arquivo de comprovante válido.";
  }

  const normalizedType = (file.type || "").toLowerCase().trim();
  const isAllowedMime = (ALLOWED_RECEIPT_MIME_TYPES as readonly string[]).includes(
    normalizedType,
  );
  if (!isAllowedMime) {
    fieldErrors.file =
      "Formato não suportado. Envie PDF, JPG, PNG ou WEBP.";
  }

  if (!Number.isFinite(file.size) || file.size <= 0) {
    fieldErrors.file = "O arquivo selecionado está vazio.";
  } else if (file.size > MAX_RECEIPT_FILE_SIZE_BYTES) {
    fieldErrors.file = "O comprovante excede o limite máximo de 10 MB.";
  }

  if (Object.keys(fieldErrors).length > 0) {
    throw new FinanceiroValidationError(
      fieldErrors,
      fieldErrors.file ?? "Comprovante inválido.",
    );
  }

  return {
    fileName: fileName.slice(0, 140),
    safeStorageFileName: sanitizeAttachmentFileName(fileName),
    contentType: normalizedType as AllowedReceiptContentType,
    fileSizeBytes: file.size,
  };
}

// ============================================================================
// SPEC-11 — Validadores e helpers de Contas a Pagar/Receber, Parcelas e Baixas
// ============================================================================

function toCentsSafe(value: number | string): number {
  const num = typeof value === "string" ? Number(value) : value;
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100);
}

function centsToDecimal(cents: number): string {
  return (Math.round(cents) / 100).toFixed(2);
}

export function isValidIsoDateOnly(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return false;
  const [y, m, d] = trimmed.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function parseMoneyInputToCents(raw: unknown): number | null {
  if (typeof raw === "number") {
    if (!Number.isFinite(raw)) return null;
    return Math.round(raw * 100);
  }
  if (typeof raw === "string") {
    const parsed = parseDecimalBrl(raw);
    if (!parsed) return null;
    return Math.round(Number(parsed) * 100);
  }
  return null;
}

export function computeEffectiveInstallmentStatus(params: {
  storedStatus: AccountStoredStatus;
  amount: number | string;
  settledAmount: number | string;
  dueDate: string;
  todayDateKey?: string;
}): {
  effectiveStatus: AccountEffectiveStatus;
  isOverdue: boolean;
  isDueToday: boolean;
  remainingAmount: number;
} {
  const todayKey = params.todayDateKey ?? getCurrentSaoPauloDateKey();
  const amountCents = toCentsSafe(params.amount);
  const settledCents = toCentsSafe(params.settledAmount);
  const remainingCents = Math.max(0, amountCents - settledCents);
  const remainingAmount = Number(centsToDecimal(remainingCents));

  if (params.storedStatus === "cancelado") {
    return {
      effectiveStatus: "cancelado",
      isOverdue: false,
      isDueToday: false,
      remainingAmount: 0,
    };
  }

  if (params.storedStatus === "quitado" || remainingCents === 0) {
    return {
      effectiveStatus: "quitado",
      isOverdue: false,
      isDueToday: false,
      remainingAmount: 0,
    };
  }

  const isOverdue = params.dueDate < todayKey;
  const isDueToday = params.dueDate === todayKey;

  if (isOverdue) {
    return {
      effectiveStatus: "atrasado",
      isOverdue: true,
      isDueToday: false,
      remainingAmount,
    };
  }

  if (settledCents > 0 || params.storedStatus === "parcial") {
    return {
      effectiveStatus: "parcial",
      isOverdue: false,
      isDueToday,
      remainingAmount,
    };
  }

  return {
    effectiveStatus: "aberto",
    isOverdue: false,
    isDueToday,
    remainingAmount,
  };
}

export function computeEffectiveAccountStatus(params: {
  storedStatus: AccountStoredStatus;
  installments: ReadonlyArray<{
    effectiveStatus: AccountEffectiveStatus;
    isOverdue: boolean;
  }>;
}): AccountEffectiveStatus {
  if (params.storedStatus === "cancelado") return "cancelado";
  if (params.storedStatus === "quitado") return "quitado";
  if (params.installments.some((inst) => inst.isOverdue)) return "atrasado";
  if (params.storedStatus === "parcial") return "parcial";
  return "aberto";
}

export interface ValidatedInstallmentItemInput {
  installment_no: number;
  kind: InstallmentKind;
  amount: string;
  due_date: string;
}

export function generateInstallmentScheduleItems(params: {
  totalCents: number;
  installmentsCount: number;
  firstDueDate: string;
  intervalDays: number;
  downPaymentCents?: number;
  downPaymentDate?: string | null;
}): ValidatedInstallmentItemInput[] {
  const total = Math.max(0, Math.round(params.totalCents));
  const down = Math.min(
    total,
    Math.max(0, Math.round(params.downPaymentCents ?? 0)),
  );
  const remaining = total - down;
  const items: ValidatedInstallmentItemInput[] = [];

  if (down > 0 && params.downPaymentDate) {
    items.push({
      installment_no: 0,
      kind: "entrada",
      amount: centsToDecimal(down),
      due_date: params.downPaymentDate,
    });
  }

  if (remaining > 0) {
    const count = Math.max(1, Math.min(60, Math.floor(params.installmentsCount)));
    const baseCents = Math.floor(remaining / count);
    const remainderCents = remaining - baseCents * count;
    const [y, m, d] = params.firstDueDate.split("-").map(Number);

    for (let i = 0; i < count; i += 1) {
      const cents = baseCents + (i === count - 1 ? remainderCents : 0);
      const dueDt = new Date(Date.UTC(y, m - 1, d + i * params.intervalDays));
      items.push({
        installment_no: i + 1,
        kind: "parcela",
        amount: centsToDecimal(cents),
        due_date: dueDt.toISOString().slice(0, 10),
      });
    }
  }

  return items;
}

function validateInstallmentsArray(
  rawInstallments: unknown,
  fieldErrors: Record<string, string>,
): ValidatedInstallmentItemInput[] {
  if (!Array.isArray(rawInstallments) || rawInstallments.length === 0) {
    fieldErrors.installments = "Informe pelo menos uma parcela válida.";
    return [];
  }
  if (rawInstallments.length > 60) {
    fieldErrors.installments = "O limite máximo é de 60 parcelas por conta.";
    return [];
  }

  const seenNos = new Set<number>();
  const validated: ValidatedInstallmentItemInput[] = [];

  for (let i = 0; i < rawInstallments.length; i += 1) {
    const row = (rawInstallments[i] ?? {}) as Record<string, unknown>;
    const rawNo = row.installmentNo ?? row.installment_no;
    const kind: InstallmentKind = row.kind === "entrada" ? "entrada" : "parcela";
    const installmentNo =
      typeof rawNo === "number" && Number.isInteger(rawNo) && rawNo >= 0
        ? rawNo
        : kind === "entrada"
          ? 0
          : i + 1;

    if (seenNos.has(installmentNo)) {
      fieldErrors[`installments.${i}.installmentNo`] =
        "Número de parcela duplicado.";
      continue;
    }
    seenNos.add(installmentNo);

    const amountCents = parseMoneyInputToCents(row.amount);
    if (amountCents === null || amountCents <= 0) {
      fieldErrors[`installments.${i}.amount`] =
        "Valor da parcela deve ser maior que zero.";
      continue;
    }

    const dueDateRaw = row.dueDate ?? row.due_date;
    if (!isValidIsoDateOnly(dueDateRaw)) {
      fieldErrors[`installments.${i}.dueDate`] =
        "Informe uma data de vencimento válida.";
      continue;
    }

    validated.push({
      installment_no: installmentNo,
      kind,
      amount: centsToDecimal(amountCents),
      due_date: dueDateRaw.trim(),
    });
  }

  return validated;
}

export interface ValidatedPayableCreateInput {
  supplierName: string;
  categoryId: string;
  description: string;
  issueDate: string;
  notes: string | null;
  installments: ValidatedInstallmentItemInput[];
}

export function validatePayableCreateInput(
  raw: unknown,
): ValidatedPayableCreateInput {
  if (!raw || typeof raw !== "object") {
    throw new FinanceiroValidationError({
      description: "Dados inválidos para conta a pagar.",
    });
  }

  const body = raw as Record<string, unknown>;
  const fieldErrors: Record<string, string> = {};

  const supplierRaw = body.supplierName ?? body.supplier_name;
  const supplierName =
    typeof supplierRaw === "string" ? supplierRaw.trim() : "";
  if (supplierName.length < 2) {
    fieldErrors.supplierName = "Informe o fornecedor (mínimo 2 caracteres).";
  } else if (supplierName.length > 160) {
    fieldErrors.supplierName = "Nome do fornecedor excede 160 caracteres.";
  }

  const categoryRaw = body.categoryId ?? body.category_id;
  const categoryId = typeof categoryRaw === "string" ? categoryRaw.trim() : "";
  if (!categoryId || !isValidUuid(categoryId)) {
    fieldErrors.categoryId = "Selecione uma categoria de despesa válida.";
  }

  const description =
    typeof body.description === "string" ? body.description.trim() : "";
  if (description.length < 2) {
    fieldErrors.description = "Informe a descrição (mínimo 2 caracteres).";
  } else if (description.length > 240) {
    fieldErrors.description = "A descrição excede 240 caracteres.";
  }

  const issueDateRaw = body.issueDate ?? body.issue_date;
  const issueDate =
    typeof issueDateRaw === "string" && issueDateRaw.trim()
      ? issueDateRaw.trim()
      : getCurrentSaoPauloDateKey();
  if (!isValidIsoDateOnly(issueDate)) {
    fieldErrors.issueDate = "Informe uma data de emissão válida.";
  }

  const notes =
    typeof body.notes === "string" && body.notes.trim().length > 0
      ? body.notes.trim().slice(0, 1000)
      : null;

  const installments = validateInstallmentsArray(body.installments, fieldErrors);

  if (Object.keys(fieldErrors).length > 0) {
    throw new FinanceiroValidationError(
      fieldErrors,
      Object.values(fieldErrors)[0] ?? "Revise os dados da conta a pagar.",
    );
  }

  return {
    supplierName,
    categoryId,
    description,
    issueDate,
    notes,
    installments,
  };
}

export interface ValidatedReceivableCreateInput {
  clientId: string;
  categoryId: string;
  description: string;
  issueDate: string;
  notes: string | null;
  installments: ValidatedInstallmentItemInput[];
  paymentTerms: Record<string, unknown>;
}

export function validateReceivableCreateInput(
  raw: unknown,
): ValidatedReceivableCreateInput {
  if (!raw || typeof raw !== "object") {
    throw new FinanceiroValidationError({
      description: "Dados inválidos para conta a receber.",
    });
  }

  const body = raw as Record<string, unknown>;
  const fieldErrors: Record<string, string> = {};

  const clientRaw = body.clientId ?? body.client_id;
  const clientId = typeof clientRaw === "string" ? clientRaw.trim() : "";
  if (!clientId || !isValidUuid(clientId)) {
    fieldErrors.clientId = "Selecione um cliente do CRM válido.";
  }

  const categoryRaw = body.categoryId ?? body.category_id;
  const categoryId = typeof categoryRaw === "string" ? categoryRaw.trim() : "";
  if (!categoryId || !isValidUuid(categoryId)) {
    fieldErrors.categoryId = "Selecione uma categoria de receita válida.";
  }

  const description =
    typeof body.description === "string" ? body.description.trim() : "";
  if (description.length < 2) {
    fieldErrors.description = "Informe a descrição (mínimo 2 caracteres).";
  } else if (description.length > 240) {
    fieldErrors.description = "A descrição excede 240 caracteres.";
  }

  const issueDateRaw = body.issueDate ?? body.issue_date;
  const issueDate =
    typeof issueDateRaw === "string" && issueDateRaw.trim()
      ? issueDateRaw.trim()
      : getCurrentSaoPauloDateKey();
  if (!isValidIsoDateOnly(issueDate)) {
    fieldErrors.issueDate = "Informe uma data de emissão válida.";
  }

  const notes =
    typeof body.notes === "string" && body.notes.trim().length > 0
      ? body.notes.trim().slice(0, 1000)
      : null;

  const installments = validateInstallmentsArray(body.installments, fieldErrors);

  if (Object.keys(fieldErrors).length > 0) {
    throw new FinanceiroValidationError(
      fieldErrors,
      Object.values(fieldErrors)[0] ?? "Revise os dados da conta a receber.",
    );
  }

  const paymentTerms =
    body.paymentTerms &&
    typeof body.paymentTerms === "object" &&
    !Array.isArray(body.paymentTerms)
      ? (body.paymentTerms as Record<string, unknown>)
      : {};

  return {
    clientId,
    categoryId,
    description,
    issueDate,
    notes,
    installments,
    paymentTerms,
  };
}

export interface ValidatedSettleInstallmentInput {
  amount: string;
  settledAt: string;
  method: FinancialPaymentMethod;
  notes: string | null;
  idempotencyKey: string | null;
}

export function validateSettleInstallmentInput(
  raw: unknown,
): ValidatedSettleInstallmentInput {
  if (!raw || typeof raw !== "object") {
    throw new FinanceiroValidationError({
      amount: "Dados inválidos para registrar a baixa.",
    });
  }

  const body = raw as Record<string, unknown>;
  const fieldErrors: Record<string, string> = {};

  const cents = parseMoneyInputToCents(body.amount);
  if (cents === null || cents <= 0) {
    fieldErrors.amount = "Informe um valor de baixa maior que zero.";
  } else if (cents > 99999999999999) {
    fieldErrors.amount = "Valor acima do limite permitido.";
  }

  const settledAtRaw = body.settledAt ?? body.settled_at;
  const settledAtIso = parseEffectiveAtSaoPaulo(settledAtRaw);
  if (!settledAtIso) {
    fieldErrors.settledAt = "Informe uma data de baixa válida.";
  }

  const method = body.method;
  if (
    method !== "pix" &&
    method !== "dinheiro" &&
    method !== "cartao" &&
    method !== "outros"
  ) {
    fieldErrors.method =
      "Selecione um método válido (Pix, Dinheiro, Cartão ou Outros).";
  }

  const notes =
    typeof body.notes === "string" && body.notes.trim().length > 0
      ? body.notes.trim().slice(0, 500)
      : null;

  const idemRaw = body.idempotencyKey ?? body.idempotency_key;
  const idempotencyKey =
    typeof idemRaw === "string" && idemRaw.trim().length > 0
      ? idemRaw.trim().slice(0, 120)
      : null;

  if (Object.keys(fieldErrors).length > 0) {
    throw new FinanceiroValidationError(
      fieldErrors,
      Object.values(fieldErrors)[0] ?? "Revise os dados da baixa.",
    );
  }

  return {
    amount: centsToDecimal(cents!),
    settledAt: settledAtIso!,
    method: method as FinancialPaymentMethod,
    notes,
    idempotencyKey,
  };
}

export function validateReasonInput(raw: unknown, fieldKey = "reason"): string {
  if (!raw || typeof raw !== "object") {
    throw new FinanceiroValidationError({
      [fieldKey]: "Informe o motivo (mínimo 3 caracteres).",
    });
  }
  const body = raw as Record<string, unknown>;
  const reasonRaw = body.reason ?? body.cancelReason ?? body.cancel_reason;
  const reason = typeof reasonRaw === "string" ? reasonRaw.trim() : "";
  if (reason.length < 3) {
    throw new FinanceiroValidationError({
      [fieldKey]: "Informe o motivo para rastreabilidade (mínimo 3 caracteres).",
    });
  }
  if (reason.length > 300) {
    throw new FinanceiroValidationError({
      [fieldKey]: "O motivo pode ter no máximo 300 caracteres.",
    });
  }
  return reason;
}

export function getFinancialAccountEditability(account: {
  storedStatus: AccountStoredStatus;
  settledAmount: number;
  installments: ReadonlyArray<{ settlements: ReadonlyArray<unknown> }>;
}): { editable: boolean; reason: string | null } {
  if (account.storedStatus === "cancelado") {
    return {
      editable: false,
      reason: "Edição bloqueada: conta cancelada.",
    };
  }

  const hasAnySettlement =
    account.settledAmount > 0 ||
    account.installments.some((inst) => inst.settlements.length > 0);

  if (hasAnySettlement) {
    return {
      editable: false,
      reason: "Edição bloqueada: este registro já possui baixa registrada.",
    };
  }

  if (account.storedStatus !== "aberto") {
    return {
      editable: false,
      reason: "Edição permitida apenas para contas em aberto sem baixa.",
    };
  }

  return { editable: true, reason: null };
}

export function getFinancialAccountCancellability(account: {
  storedStatus: AccountStoredStatus;
}): { cancellable: boolean; reason: string | null } {
  if (account.storedStatus === "cancelado") {
    return {
      cancellable: false,
      reason: "Esta conta já foi cancelada.",
    };
  }

  if (account.storedStatus === "parcial") {
    return {
      cancellable: false,
      reason:
        "Contas com pagamento parcial não podem ser canceladas diretamente. Estorne as baixas parciais ou quite a conta antes.",
    };
  }

  return { cancellable: true, reason: null };
}


