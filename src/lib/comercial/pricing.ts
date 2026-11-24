import type { PaymentInstallmentTerm } from "@/lib/comercial/types";

export interface RawCommercialLineInput {
  catalogItemId?: string | null;
  itemType: "produto" | "servico";
  descriptionSnapshot: string;
  unitSnapshot: string;
  qty: string | number;
  suggestedUnitPrice?: string | number | null;
  unitPrice: string | number;
  itemDiscount?: string | number | null;
}

export interface ComputedCommercialLine {
  sortOrder: number;
  catalogItemId: string | null;
  itemType: "produto" | "servico";
  descriptionSnapshot: string;
  unitSnapshot: string;
  qtyMilli: number;
  qtyDecimal: string;
  suggestedUnitPriceCents: number | null;
  suggestedUnitPriceDecimal: string | null;
  unitPriceCents: number;
  unitPriceDecimal: string;
  itemDiscountCents: number;
  itemDiscountDecimal: string;
  lineGrossCents: number;
  lineTotalCents: number;
  lineTotalDecimal: string;
  hasManualPriceOverride: boolean;
}

export interface ComputedDocumentTotals {
  lines: ComputedCommercialLine[];
  subtotalCents: number;
  subtotalDecimal: string;
  itemDiscountTotalCents: number;
  itemDiscountTotalDecimal: string;
  netAfterItemDiscountCents: number;
  overallDiscountCents: number;
  overallDiscountDecimal: string;
  totalCents: number;
  totalDecimal: string;
}

function normalizeNumericToken(
  input: string | number,
  maxDecimals: number,
): string | null {
  if (typeof input === "number") {
    if (!Number.isFinite(input)) return null;
    return input.toFixed(maxDecimals);
  }
  const trimmed = input.replace(/[R$\s]/g, "").trim();
  if (!trimmed) return null;

  let normalized = trimmed;
  if (trimmed.includes(",")) {
    normalized = trimmed.replace(/\./g, "").replace(",", ".");
  }

  const pattern = new RegExp(`^-?\\d+(\\.\\d{1,${maxDecimals}})?$`);
  if (!pattern.test(normalized)) {
    return null;
  }
  return normalized;
}

function parseScaledInt(
  input: string | number,
  scaleDecimals: number,
): number | null {
  const token = normalizeNumericToken(input, scaleDecimals);
  if (token === null) return null;

  const negative = token.startsWith("-");
  const unsigned = negative ? token.slice(1) : token;
  const [intPart, decPart = ""] = unsigned.split(".");
  const paddedDec = decPart.padEnd(scaleDecimals, "0");
  const combined = Number(`${intPart}${paddedDec}`);
  if (!Number.isSafeInteger(combined)) return null;
  return negative ? -combined : combined;
}

/**
 * Converte quantidade (até 3 casas decimais) em milésimos inteiros.
 */
export function parseQuantityMilli(input: string | number): number | null {
  return parseScaledInt(input, 3);
}

/**
 * Converte valor monetário (até 2 casas decimais) em centavos inteiros.
 */
export function parseMoneyCents(input: string | number): number | null {
  return parseScaledInt(input, 2);
}

export function centsToDecimalString(cents: number): string {
  const rounded = Math.round(cents);
  const negative = rounded < 0;
  const abs = Math.abs(rounded);
  const intPart = Math.floor(abs / 100);
  const decPart = String(abs % 100).padStart(2, "0");
  return `${negative ? "-" : ""}${intPart}.${decPart}`;
}

export function milliToDecimalString(milli: number): string {
  const rounded = Math.round(milli);
  const negative = rounded < 0;
  const abs = Math.abs(rounded);
  const intPart = Math.floor(abs / 1000);
  const decPart = String(abs % 1000).padStart(3, "0");
  return `${negative ? "-" : ""}${intPart}.${decPart}`;
}

/**
 * Multiplica quantidade (em milésimos) x preço unitário (em centavos),
 * arredondando half-up para centavos idênticos ao ROUND(numeric, 2) do PostgreSQL.
 */
export function computeGrossLineCents(
  qtyMilli: number,
  unitPriceCents: number,
): number {
  const q = BigInt(qtyMilli);
  const p = BigInt(unitPriceCents);
  const product = q * p;
  if (product < 0n) return 0;
  const rounded = (product + 500n) / 1000n;
  return Number(rounded);
}

/**
 * Calcula totais comerciais com regra explícita anti-duplicação de desconto:
 * 1) lineGross_i = ROUND(qty_i * unitPrice_i, 2)
 * 2) lineTotal_i = lineGross_i - itemDiscount_i
 * 3) subtotal = SUM(lineGross_i)  [bruto antes dos descontos]
 * 4) itemDiscountTotal = SUM(itemDiscount_i)
 * 5) netAfterItemDiscount = subtotal - itemDiscountTotal == SUM(lineTotal_i)
 * 6) total = netAfterItemDiscount - overallDiscount
 *    (desconto por item nunca é descontado duas vezes)
 */
export function computeCommercialDocumentTotals(
  rawLines: RawCommercialLineInput[],
  rawOverallDiscount: string | number = 0,
):
  | { ok: true; data: ComputedDocumentTotals }
  | { ok: false; error: string; fieldErrors: Record<string, string> } {
  const fieldErrors: Record<string, string> = {};

  if (!Array.isArray(rawLines) || rawLines.length === 0) {
    return {
      ok: false,
      error: "Adicione pelo menos um produto ou serviço ao documento.",
      fieldErrors: { items: "Informe pelo menos um item válido." },
    };
  }

  const lines: ComputedCommercialLine[] = [];
  let subtotalCents = 0;
  let itemDiscountTotalCents = 0;

  for (let i = 0; i < rawLines.length; i += 1) {
    const line = rawLines[i];
    const prefix = `items.${i}`;
    const desc = (line.descriptionSnapshot ?? "").trim();
    const unit = (line.unitSnapshot ?? "").trim();

    if (line.itemType !== "produto" && line.itemType !== "servico") {
      fieldErrors[`${prefix}.itemType`] = "Tipo do item inválido.";
    }
    if (!desc) {
      fieldErrors[`${prefix}.description`] = "Descrição do item é obrigatória.";
    }
    if (!unit) {
      fieldErrors[`${prefix}.unit`] = "Unidade é obrigatória.";
    }

    const qtyMilli = parseQuantityMilli(line.qty);
    if (qtyMilli === null || qtyMilli <= 0) {
      fieldErrors[`${prefix}.qty`] = "Quantidade deve ser maior que zero.";
    }

    const unitPriceCents = parseMoneyCents(line.unitPrice);
    if (unitPriceCents === null || unitPriceCents < 0) {
      fieldErrors[`${prefix}.unitPrice`] =
        "Preço unitário não pode ser negativo.";
    }

    const rawDisc =
      line.itemDiscount === undefined ||
      line.itemDiscount === null ||
      line.itemDiscount === ""
        ? 0
        : line.itemDiscount;
    const itemDiscountCents = parseMoneyCents(rawDisc);
    if (itemDiscountCents === null || itemDiscountCents < 0) {
      fieldErrors[`${prefix}.itemDiscount`] =
        "Desconto do item não pode ser negativo.";
    }

    let suggestedUnitPriceCents: number | null = null;
    if (
      line.suggestedUnitPrice !== undefined &&
      line.suggestedUnitPrice !== null &&
      line.suggestedUnitPrice !== ""
    ) {
      const parsedSuggested = parseMoneyCents(line.suggestedUnitPrice);
      if (parsedSuggested !== null && parsedSuggested >= 0) {
        suggestedUnitPriceCents = parsedSuggested;
      }
    }

    if (
      qtyMilli !== null &&
      qtyMilli > 0 &&
      unitPriceCents !== null &&
      unitPriceCents >= 0 &&
      itemDiscountCents !== null &&
      itemDiscountCents >= 0
    ) {
      const lineGrossCents = computeGrossLineCents(qtyMilli, unitPriceCents);
      if (itemDiscountCents > lineGrossCents) {
        fieldErrors[`${prefix}.itemDiscount`] =
          "Desconto do item não pode superar o valor bruto da linha.";
      } else {
        const lineTotalCents = lineGrossCents - itemDiscountCents;
        subtotalCents += lineGrossCents;
        itemDiscountTotalCents += itemDiscountCents;

        lines.push({
          sortOrder: i,
          catalogItemId: line.catalogItemId?.trim() || null,
          itemType: line.itemType,
          descriptionSnapshot: desc,
          unitSnapshot: unit,
          qtyMilli,
          qtyDecimal: milliToDecimalString(qtyMilli),
          suggestedUnitPriceCents,
          suggestedUnitPriceDecimal:
            suggestedUnitPriceCents !== null
              ? centsToDecimalString(suggestedUnitPriceCents)
              : null,
          unitPriceCents,
          unitPriceDecimal: centsToDecimalString(unitPriceCents),
          itemDiscountCents,
          itemDiscountDecimal: centsToDecimalString(itemDiscountCents),
          lineGrossCents,
          lineTotalCents,
          lineTotalDecimal: centsToDecimalString(lineTotalCents),
          hasManualPriceOverride:
            suggestedUnitPriceCents !== null &&
            unitPriceCents !== suggestedUnitPriceCents,
        });
      }
    }
  }

  const overallDiscountCents = parseMoneyCents(rawOverallDiscount ?? 0);
  if (overallDiscountCents === null || overallDiscountCents < 0) {
    fieldErrors.overallDiscount =
      "Desconto geral inválido (deve ser zero ou positivo).";
  }

  const netAfterItemDiscountCents = subtotalCents - itemDiscountTotalCents;
  if (
    overallDiscountCents !== null &&
    overallDiscountCents > netAfterItemDiscountCents
  ) {
    fieldErrors.overallDiscount =
      "O desconto geral não pode exceder o valor líquido após os descontos por item.";
  }

  if (Object.keys(fieldErrors).length > 0) {
    return {
      ok: false,
      error: Object.values(fieldErrors)[0] ?? "Revise os itens e descontos.",
      fieldErrors,
    };
  }

  const safeOverall = overallDiscountCents ?? 0;
  const totalCents = netAfterItemDiscountCents - safeOverall;

  return {
    ok: true,
    data: {
      lines,
      subtotalCents,
      subtotalDecimal: centsToDecimalString(subtotalCents),
      itemDiscountTotalCents,
      itemDiscountTotalDecimal: centsToDecimalString(itemDiscountTotalCents),
      netAfterItemDiscountCents,
      overallDiscountCents: safeOverall,
      overallDiscountDecimal: centsToDecimalString(safeOverall),
      totalCents,
      totalDecimal: centsToDecimalString(totalCents),
    },
  };
}

function addDaysIso(baseIso: string, daysToAdd: number): string {
  const [y, m, d] = baseIso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + daysToAdd));
  return dt.toISOString().slice(0, 10);
}

/**
 * Gera cronograma previsto de entrada + parcelas com ajuste de centavos na última parcela
 * (sem gerar lançamento financeiro na SPEC-06; salvo em payment_terms para a SPEC-11).
 */
export function computePaymentInstallmentPreview(params: {
  totalCents: number;
  downPaymentCents: number;
  downPaymentDate: string | null;
  installmentsCount: number;
  firstDueDate: string;
  intervalDays: number;
}): PaymentInstallmentTerm[] {
  const schedule: PaymentInstallmentTerm[] = [];
  const total = Math.max(0, Math.round(params.totalCents));
  const down = Math.min(total, Math.max(0, Math.round(params.downPaymentCents)));
  const remaining = total - down;

  if (down > 0 && params.downPaymentDate) {
    schedule.push({
      number: 0,
      dueDate: params.downPaymentDate,
      amount: Number(centsToDecimalString(down)),
      kind: "entrada",
    });
  }

  if (remaining === 0) {
    return schedule;
  }

  const count = Math.max(1, Math.min(36, Math.floor(params.installmentsCount)));
  const baseCents = Math.floor(remaining / count);
  const remainderCents = remaining - baseCents * count;

  for (let idx = 0; idx < count; idx += 1) {
    const cents = baseCents + (idx === count - 1 ? remainderCents : 0);
    schedule.push({
      number: idx + 1,
      dueDate: addDaysIso(params.firstDueDate, idx * params.intervalDays),
      amount: Number(centsToDecimalString(cents)),
      kind: "parcela",
    });
  }

  return schedule;
}

