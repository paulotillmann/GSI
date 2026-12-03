import { APP_TIMEZONE, parseDecimalBrl } from "@/lib/format/br";
import { isValidUuid } from "@/lib/crm/types";
import {
  FinanceiroValidationError,
  formatMonthLabelPtBr,
  getCurrentSaoPauloDateKey,
  getMonthBoundsSaoPaulo,
  getSaoPauloDateKeyFromIso,
  parseEffectiveAtSaoPaulo,
} from "@/lib/financeiro/validators";
import {
  ONLINE_PAYMENT_METHOD_VALUES,
  type OnlineCashflowCategoryBreakdownItem,
  type OnlineCashflowChartBucket,
  type OnlineCashflowEntryType,
  type OnlineCashflowEntryView,
  type OnlineCashflowPaymentMethod,
  type OnlineCashflowSummaryView,
} from "@/lib/financeiro/online-types";

const dateTimePartsFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: APP_TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function toCents(amount: number | string): number {
  const num = typeof amount === "string" ? Number(amount) : amount;
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100);
}

function fromCents(cents: number): number {
  return Number((cents / 100).toFixed(2));
}

export function getSaoPauloDateTimeLocalFromIso(value: Date | string): string {
  const date = typeof value === "string" ? new Date(value) : value;
  const safeDate = Number.isNaN(date.getTime()) ? new Date() : date;
  const parts = dateTimePartsFormatter.formatToParts(safeDate);
  const year = parts.find((p) => p.type === "year")?.value ?? "2026";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  const hour = parts.find((p) => p.type === "hour")?.value ?? "00";
  const minute = parts.find((p) => p.type === "minute")?.value ?? "00";
  return `${year}-${month}-${day}T${hour}:${minute}`;
}

export function getCurrentSaoPauloDateTimeLocal(now: Date = new Date()): string {
  return getSaoPauloDateTimeLocalFromIso(now);
}

export function formatOnlineDateTimeBr(iso: string): string {
  const local = getSaoPauloDateTimeLocalFromIso(iso);
  const [datePart, timePart] = local.split("T");
  if (!datePart || !timePart) return iso;
  const [y, m, d] = datePart.split("-");
  return `${d}/${m}/${y} ${timePart}`;
}

export interface ValidatedOnlineCategoryInput {
  name: string;
  entry_type: OnlineCashflowEntryType;
  is_active: boolean;
}

export function validateOnlineCategoryInput(
  raw: unknown,
): ValidatedOnlineCategoryInput {
  if (!raw || typeof raw !== "object") {
    throw new FinanceiroValidationError({
      name: "Dados inválidos para categoria do Fluxo de Caixa Online.",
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

  const entryType = body.entryType ?? body.entry_type;
  if (entryType !== "receita" && entryType !== "despesa") {
    fieldErrors.entryType =
      "Selecione o tipo da categoria (Receita ou Despesa).";
  }

  if (Object.keys(fieldErrors).length > 0) {
    throw new FinanceiroValidationError(fieldErrors);
  }

  return {
    name,
    entry_type: entryType as OnlineCashflowEntryType,
    is_active: body.isActive === undefined ? true : Boolean(body.isActive),
  };
}

export function isValidOnlinePaymentMethod(
  value: unknown,
): value is OnlineCashflowPaymentMethod {
  return (
    typeof value === "string" &&
    (ONLINE_PAYMENT_METHOD_VALUES as readonly string[]).includes(value)
  );
}

export interface ValidatedOnlineEntryInput {
  entry_type: OnlineCashflowEntryType;
  category_id: string;
  reference: string;
  recorded_at: string;
  amount: string;
  payment_method: OnlineCashflowPaymentMethod;
}

export function validateOnlineEntryInput(
  raw: unknown,
  options?: { defaultRecordedAtNow?: boolean },
): ValidatedOnlineEntryInput {
  if (!raw || typeof raw !== "object") {
    throw new FinanceiroValidationError({
      reference: "Dados inválidos para lançamento no Fluxo de Caixa Online.",
    });
  }

  const body = raw as Record<string, unknown>;
  const fieldErrors: Record<string, string> = {};

  const entryType = body.entryType ?? body.entry_type;
  if (entryType !== "receita" && entryType !== "despesa") {
    fieldErrors.entryType = "Selecione se o registro é Receita ou Despesa.";
  }

  const categoryIdRaw = body.categoryId ?? body.category_id;
  const categoryId =
    typeof categoryIdRaw === "string" ? categoryIdRaw.trim() : "";
  if (!categoryId || !isValidUuid(categoryId)) {
    fieldErrors.categoryId = "Selecione uma categoria válida.";
  }

  const reference =
    typeof body.reference === "string" ? body.reference.trim() : "";
  if (reference.length < 2) {
    fieldErrors.reference = "Informe a referência (mínimo 2 caracteres).";
  } else if (reference.length > 240) {
    fieldErrors.reference = "A referência pode ter no máximo 240 caracteres.";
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
    fieldErrors.amount = "Informe um valor monetário válido (ex.: 45,90).";
  } else if (Number(parsedAmount) <= 0) {
    fieldErrors.amount = "O valor do registro deve ser maior que zero.";
  } else if (Number(parsedAmount) > 999999999999.99) {
    fieldErrors.amount = "Valor acima do limite permitido.";
  }

  const recordedAtRaw = body.recordedAt ?? body.recorded_at;
  let recordedAtIso: string | null = null;
  if (
    (recordedAtRaw === undefined ||
      recordedAtRaw === null ||
      (typeof recordedAtRaw === "string" && recordedAtRaw.trim() === "")) &&
    options?.defaultRecordedAtNow
  ) {
    recordedAtIso = new Date().toISOString();
  } else {
    recordedAtIso = parseEffectiveAtSaoPaulo(recordedAtRaw);
  }

  if (!recordedAtIso) {
    fieldErrors.recordedAt = "Informe uma data e hora válidas.";
  }

  const paymentMethodRaw = body.paymentMethod ?? body.payment_method;
  if (!isValidOnlinePaymentMethod(paymentMethodRaw)) {
    fieldErrors.paymentMethod =
      "Selecione uma forma de pagamento válida (Pix, Dinheiro, Depósito, Cartão de crédito, Cartão de débito, Cheque ou Outros).";
  }

  if (Object.keys(fieldErrors).length > 0) {
    throw new FinanceiroValidationError(
      fieldErrors,
      Object.values(fieldErrors)[0] ??
        "Verifique os campos do lançamento no Fluxo de Caixa Online.",
    );
  }

  return {
    entry_type: entryType as OnlineCashflowEntryType,
    category_id: categoryId,
    reference,
    recorded_at: recordedAtIso!,
    amount: parsedAmount!,
    payment_method: paymentMethodRaw as OnlineCashflowPaymentMethod,
  };
}

export function calculateOnlineSummary(
  monthKey: string,
  entries: readonly Pick<OnlineCashflowEntryView, "entryType" | "amount">[],
): OnlineCashflowSummaryView {
  let receitasCents = 0;
  let despesasCents = 0;
  let receitasCount = 0;
  let despesasCount = 0;

  for (const entry of entries) {
    const cents = toCents(entry.amount);
    if (entry.entryType === "receita") {
      receitasCents += cents;
      receitasCount += 1;
    } else if (entry.entryType === "despesa") {
      despesasCents += cents;
      despesasCount += 1;
    }
  }

  return {
    monthKey,
    monthLabel:
      monthKey === "all"
        ? "Todos os períodos"
        : formatMonthLabelPtBr(monthKey),
    totalReceitas: fromCents(receitasCents),
    totalDespesas: fromCents(despesasCents),
    saldoLiquido: fromCents(receitasCents - despesasCents),
    receitasCount,
    despesasCount,
    totalCount: receitasCount + despesasCount,
  };
}

export function buildOnlineCategoryBreakdown(
  entries: readonly Pick<
    OnlineCashflowEntryView,
    "categoryId" | "categoryName" | "entryType" | "amount"
  >[],
): OnlineCashflowCategoryBreakdownItem[] {
  const byCategory = new Map<
    string,
    {
      categoryId: string;
      categoryName: string;
      entryType: OnlineCashflowEntryType;
      cents: number;
      count: number;
    }
  >();

  let totalReceitaCents = 0;
  let totalDespesaCents = 0;

  for (const entry of entries) {
    const cents = toCents(entry.amount);
    if (entry.entryType === "receita") {
      totalReceitaCents += cents;
    } else {
      totalDespesaCents += cents;
    }

    const current = byCategory.get(entry.categoryId);
    if (current) {
      current.cents += cents;
      current.count += 1;
    } else {
      byCategory.set(entry.categoryId, {
        categoryId: entry.categoryId,
        categoryName: entry.categoryName,
        entryType: entry.entryType,
        cents,
        count: 1,
      });
    }
  }

  return Array.from(byCategory.values())
    .map((item) => {
      const denom =
        item.entryType === "receita" ? totalReceitaCents : totalDespesaCents;
      const sharePct = denom > 0 ? Math.round((item.cents / denom) * 100) : 0;
      return {
        categoryId: item.categoryId,
        categoryName: item.categoryName,
        entryType: item.entryType,
        totalAmount: fromCents(item.cents),
        count: item.count,
        sharePct,
      };
    })
    .sort((a, b) => b.totalAmount - a.totalAmount);
}

/**
 * Agrupa receitas e despesas do Fluxo de Caixa Online por semanas do mês selecionado
 * (01–07, 08–14, 15–21, 22–28 e 29–fim) ou por meses (Jan..Dez) em "Todos os períodos".
 */
export function buildOnlineCashflowSeries(
  monthKey: string,
  entries: readonly Pick<
    OnlineCashflowEntryView,
    "entryType" | "amount" | "recordedAt" | "recordedDateKey"
  >[],
  todayDateKey: string = getCurrentSaoPauloDateKey(),
): OnlineCashflowChartBucket[] {
  if (monthKey === "all") {
    const months = [
      { key: "m01", label: "Jan", month: "01" },
      { key: "m02", label: "Fev", month: "02" },
      { key: "m03", label: "Mar", month: "03" },
      { key: "m04", label: "Abr", month: "04" },
      { key: "m05", label: "Mai", month: "05" },
      { key: "m06", label: "Jun", month: "06" },
      { key: "m07", label: "Jul", month: "07" },
      { key: "m08", label: "Ago", month: "08" },
      { key: "m09", label: "Set", month: "09" },
      { key: "m10", label: "Out", month: "10" },
      { key: "m11", label: "Nov", month: "11" },
      { key: "m12", label: "Dez", month: "12" },
    ];

    const buckets = months.map((m) => ({
      ...m,
      inflowCents: 0,
      outflowCents: 0,
    }));

    for (const entry of entries) {
      const dateKey =
        entry.recordedDateKey || getSaoPauloDateKeyFromIso(entry.recordedAt);
      const monthNum = dateKey.slice(5, 7);
      const idx = Number(monthNum) - 1;
      if (idx >= 0 && idx < 12) {
        const cents = toCents(entry.amount);
        if (entry.entryType === "receita") {
          buckets[idx].inflowCents += cents;
        } else {
          buckets[idx].outflowCents += cents;
        }
      }
    }

    const currentMonthNum = todayDateKey.slice(5, 7);
    return buckets.map((b) => ({
      key: b.key,
      label: b.label,
      rangeLabel: b.label,
      inflow: fromCents(b.inflowCents),
      outflow: fromCents(b.outflowCents),
      periodNet: fromCents(b.inflowCents - b.outflowCents),
      isCurrent: b.month === currentMonthNum,
    }));
  }

  const { daysInMonth } = getMonthBoundsSaoPaulo(monthKey);
  const ranges: Array<{
    key: string;
    label: string;
    startDay: number;
    endDay: number;
  }> = [
    { key: "w1", label: "01–07", startDay: 1, endDay: 7 },
    { key: "w2", label: "08–14", startDay: 8, endDay: 14 },
    { key: "w3", label: "15–21", startDay: 15, endDay: 21 },
    { key: "w4", label: "22–28", startDay: 22, endDay: Math.min(28, daysInMonth) },
  ];

  if (daysInMonth > 28) {
    ranges.push({
      key: "w5",
      label: `29–${String(daysInMonth).padStart(2, "0")}`,
      startDay: 29,
      endDay: daysInMonth,
    });
  }

  const buckets = ranges.map((range) => ({
    ...range,
    inflowCents: 0,
    outflowCents: 0,
  }));

  for (const entry of entries) {
    const dateKey =
      entry.recordedDateKey || getSaoPauloDateKeyFromIso(entry.recordedAt);
    if (!dateKey.startsWith(`${monthKey}-`)) continue;

    const day = Number(dateKey.slice(8, 10));
    if (!Number.isFinite(day) || day < 1) continue;

    const bucketIdx = Math.min(
      buckets.length - 1,
      Math.floor((day - 1) / 7),
    );
    const cents = toCents(entry.amount);
    if (entry.entryType === "receita") {
      buckets[bucketIdx].inflowCents += cents;
    } else {
      buckets[bucketIdx].outflowCents += cents;
    }
  }

  const isTodayInMonth = todayDateKey.startsWith(`${monthKey}-`);
  const todayDay = isTodayInMonth ? Number(todayDateKey.slice(8, 10)) : -1;

  return buckets.map((b) => ({
    key: b.key,
    label: b.label,
    rangeLabel: `Dias ${b.label}`,
    inflow: fromCents(b.inflowCents),
    outflow: fromCents(b.outflowCents),
    periodNet: fromCents(b.inflowCents - b.outflowCents),
    isCurrent:
      isTodayInMonth && todayDay >= b.startDay && todayDay <= b.endDay,
  }));
}

export function computePercentageDelta(
  current: number,
  previous: number,
): number | null {
  if (previous === 0 && current === 0) return 0;
  if (previous === 0) return null;
  const pct = ((current - previous) / Math.abs(previous)) * 100;
  return Number(pct.toFixed(1));
}

