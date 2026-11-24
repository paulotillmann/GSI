import {
  formatMonthLabelPtBr,
  getCurrentSaoPauloDateKey,
  getMonthBoundsSaoPaulo,
  getSaoPauloDateKeyFromIso,
} from "@/lib/financeiro/validators";
import type {
  CashMovementView,
  CategoryBreakdownItem,
  MonthlyCashflowBucket,
  MonthlySummaryView,
} from "@/lib/financeiro/types";

function toCents(amount: number | string): number {
  const num = typeof amount === "string" ? Number(amount) : amount;
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100);
}

function fromCents(cents: number): number {
  return Number((cents / 100).toFixed(2));
}

/**
 * Calcula total de receitas, total de despesas e saldo líquido do mês selecionado.
 * REGRA OBRIGATÓRIA DA SPEC-10:
 * - Somente lançamentos com status === "realizado" influenciam os totais e o saldo.
 * - Lançamentos cancelados ou estornados são ignorados nos totais (mantidos apenas em contadores de rastreabilidade).
 */
export function calculateMonthlySummary(
  monthKey: string,
  movements: readonly Pick<
    CashMovementView,
    "movementType" | "amount" | "status"
  >[],
): MonthlySummaryView {
  let receitasCents = 0;
  let despesasCents = 0;
  let receitasCount = 0;
  let despesasCount = 0;
  let cancelledOrReversedCount = 0;

  for (const mov of movements) {
    if (mov.status !== "realizado") {
      cancelledOrReversedCount += 1;
      continue;
    }

    const cents = toCents(mov.amount);
    if (mov.movementType === "receita") {
      receitasCents += cents;
      receitasCount += 1;
    } else if (mov.movementType === "despesa") {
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
    realizadosCount: receitasCount + despesasCount,
    cancelledOrReversedCount,
  };
}

/**
 * Agrupa exclusivamente os lançamentos REALIZADOS do mês selecionado em blocos semanais
 * (01–07, 08–14, 15–21, 22–28 e 29–fim) para o gráfico divergente de entradas/saídas.
 * A linha `netAccumulated` representa exclusivamente a evolução do saldo líquido DENTRO
 * do mês selecionado (sem saldo bancário acumulado anterior).
 */
export function buildMonthlyCashflowSeries(
  monthKey: string,
  movements: readonly Pick<
    CashMovementView,
    "movementType" | "amount" | "status" | "effectiveAt" | "effectiveDateKey"
  >[],
  todayDateKey: string = getCurrentSaoPauloDateKey(),
): MonthlyCashflowBucket[] {
  if (monthKey === "all") {
    const currentYear = todayDateKey.slice(0, 4);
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

    for (const mov of movements) {
      if (mov.status !== "realizado") continue;

      const dateKey =
        mov.effectiveDateKey || getSaoPauloDateKeyFromIso(mov.effectiveAt);
      const movMonth = dateKey.slice(5, 7);
      const idx = Number(movMonth) - 1;
      if (idx >= 0 && idx < 12) {
        const cents = toCents(mov.amount);
        if (mov.movementType === "receita") {
          buckets[idx].inflowCents += cents;
        } else if (mov.movementType === "despesa") {
          buckets[idx].outflowCents += cents;
        }
      }
    }

    const currentMonthNum = todayDateKey.slice(5, 7);
    let runningNetCents = 0;

    return buckets.map((b) => {
      const periodNetCents = b.inflowCents - b.outflowCents;
      runningNetCents += periodNetCents;
      return {
        key: b.key,
        label: b.label,
        rangeLabel: b.label,
        startDay: 1,
        endDay: 31,
        inflow: fromCents(b.inflowCents),
        outflow: fromCents(b.outflowCents),
        periodNet: fromCents(periodNetCents),
        netAccumulated: fromCents(runningNetCents),
        isCurrent: b.month === currentMonthNum,
      };
    });
  }

  const { daysInMonth } = getMonthBoundsSaoPaulo(monthKey);

  const ranges: Array<{ key: string; label: string; startDay: number; endDay: number }> =
    [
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

  for (const mov of movements) {
    if (mov.status !== "realizado") continue;

    const dateKey =
      mov.effectiveDateKey || getSaoPauloDateKeyFromIso(mov.effectiveAt);
    if (!dateKey.startsWith(`${monthKey}-`)) continue;

    const day = Number(dateKey.slice(8, 10));
    if (!Number.isFinite(day) || day < 1) continue;

    const bucketIdx = Math.min(
      buckets.length - 1,
      Math.floor((day - 1) / 7),
    );
    const cents = toCents(mov.amount);
    if (mov.movementType === "receita") {
      buckets[bucketIdx].inflowCents += cents;
    } else if (mov.movementType === "despesa") {
      buckets[bucketIdx].outflowCents += cents;
    }
  }

  const isTodayInMonth = todayDateKey.startsWith(`${monthKey}-`);
  const todayDay = isTodayInMonth ? Number(todayDateKey.slice(8, 10)) : -1;

  let runningNetCents = 0;

  return buckets.map((b) => {
    const periodNetCents = b.inflowCents - b.outflowCents;
    runningNetCents += periodNetCents;
    return {
      key: b.key,
      label: b.label,
      rangeLabel: `Dias ${b.label}`,
      inflow: fromCents(b.inflowCents),
      outflow: fromCents(b.outflowCents),
      periodNet: fromCents(periodNetCents),
      netAccumulated: fromCents(runningNetCents),
      isCurrent: isTodayInMonth && todayDay >= b.startDay && todayDay <= b.endDay,
    };
  });
}

/**
 * Agrupa o realizado do mês por categoria (receitas e despesas), ordenado do maior para o menor.
 */
export function buildCategoryBreakdown(
  movements: readonly Pick<
    CashMovementView,
    "categoryId" | "categoryName" | "movementType" | "amount" | "status"
  >[],
): CategoryBreakdownItem[] {
  const byCategory = new Map<
    string,
    {
      categoryId: string;
      categoryName: string;
      movementType: "receita" | "despesa";
      cents: number;
      count: number;
    }
  >();

  let totalReceitaCents = 0;
  let totalDespesaCents = 0;

  for (const mov of movements) {
    if (mov.status !== "realizado") continue;
    const cents = toCents(mov.amount);
    if (mov.movementType === "receita") {
      totalReceitaCents += cents;
    } else {
      totalDespesaCents += cents;
    }

    const current = byCategory.get(mov.categoryId);
    if (current) {
      current.cents += cents;
      current.count += 1;
    } else {
      byCategory.set(mov.categoryId, {
        categoryId: mov.categoryId,
        categoryName: mov.categoryName,
        movementType: mov.movementType,
        cents,
        count: 1,
      });
    }
  }

  return Array.from(byCategory.values())
    .map((entry) => {
      const denom =
        entry.movementType === "receita"
          ? totalReceitaCents
          : totalDespesaCents;
      const sharePct = denom > 0 ? Math.round((entry.cents / denom) * 100) : 0;
      return {
        categoryId: entry.categoryId,
        categoryName: entry.categoryName,
        movementType: entry.movementType,
        totalAmount: fromCents(entry.cents),
        count: entry.count,
        sharePct,
      };
    })
    .sort((a, b) => b.totalAmount - a.totalAmount);
}

