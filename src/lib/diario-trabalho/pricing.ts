import type {
  WorkDiaryEntryType,
  WorkDiaryEntryView,
  WorkDiaryOvertimeMode,
  WorkDiaryProfessionalView,
} from "@/lib/diario-trabalho/types";

export interface EntryPricingBreakdown {
  regularMinutes: number;
  overtimeMinutes: number;
  holidayOvertimeMinutes: number;
  regularValue: number | null;
  overtimeValue: number | null;
  holidayOvertimeValue: number | null;
  totalValue: number | null;
}

export function roundMoneyBrl(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function parseNullableNumeric(
  value: number | string | null | undefined,
): number | null {
  if (value === null || value === undefined || value === "") return null;
  const num = typeof value === "number" ? value : Number(value);
  return Number.isFinite(num) ? num : null;
}

export function formatPercentBr(value: number): string {
  const hasDecimals = Math.abs(value - Math.round(value)) > 0.001;
  return `${new Intl.NumberFormat("pt-BR", {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(value)}%`;
}

export function formatDecimalInputPtBr(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "";
  }
  return value.toFixed(2).replace(".", ",");
}

/**
 * Retorna o dia da semana para uma data ISO YYYY-MM-DD em UTC:
 * 0 = domingo, 1 = segunda, ..., 6 = sábado.
 */
export function getIsoDateDayOfWeek(isoDate: string): number {
  const [y, m, d] = isoDate.slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return 1;
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function computeEffectiveHourlyRate(
  hourlyRate: number,
  percent: number | null,
): number {
  const pct = percent !== null && Number.isFinite(percent) ? percent : 0;
  return roundMoneyBrl(hourlyRate * (1 + pct / 100));
}

export function computeMoneyFromMinutes(params: {
  regularMinutes: number;
  overtimeMinutes: number;
  holidayOvertimeMinutes: number;
  hourlyRate: number | null;
  overtimePercent: number | null;
  holidayOvertimePercent: number | null;
}): {
  regularValue: number | null;
  overtimeValue: number | null;
  holidayOvertimeValue: number | null;
  totalValue: number | null;
} {
  const {
    regularMinutes,
    overtimeMinutes,
    holidayOvertimeMinutes,
    hourlyRate,
    overtimePercent,
    holidayOvertimePercent,
  } = params;

  if (hourlyRate === null || !Number.isFinite(hourlyRate)) {
    return {
      regularValue: null,
      overtimeValue: null,
      holidayOvertimeValue: null,
      totalValue: null,
    };
  }

  const effectiveOvertimePct =
    overtimePercent !== null && Number.isFinite(overtimePercent)
      ? overtimePercent
      : 0;
  const effectiveHolidayPct =
    holidayOvertimePercent !== null && Number.isFinite(holidayOvertimePercent)
      ? holidayOvertimePercent
      : effectiveOvertimePct;

  const regularValue = roundMoneyBrl((regularMinutes / 60) * hourlyRate);
  const overtimeValue = roundMoneyBrl(
    (overtimeMinutes / 60) * hourlyRate * (1 + effectiveOvertimePct / 100),
  );
  const holidayOvertimeValue = roundMoneyBrl(
    (holidayOvertimeMinutes / 60) *
      hourlyRate *
      (1 + effectiveHolidayPct / 100),
  );
  const totalValue = roundMoneyBrl(
    regularValue + overtimeValue + holidayOvertimeValue,
  );

  return {
    regularValue,
    overtimeValue,
    holidayOvertimeValue,
    totalValue,
  };
}

/**
 * Classifica um único registro isolado (útil para prévia no formulário antes de salvar).
 */
export function computeSingleEntryPricingPreview(params: {
  workDate: string;
  netMinutes: number | null;
  entryType?: WorkDiaryEntryType;
  overtimeMode: WorkDiaryOvertimeMode;
  workdayNetMinutes: number | null;
  hourlyRate: number | null;
  overtimePercent: number | null;
  holidayOvertimePercent: number | null;
}): EntryPricingBreakdown {
  const { netMinutes, workDate, overtimeMode, workdayNetMinutes } = params;
  const entryType = params.entryType ?? "work";
  if (netMinutes === null || netMinutes <= 0) {
    return {
      regularMinutes: 0,
      overtimeMinutes: 0,
      holidayOvertimeMinutes: 0,
      regularValue: null,
      overtimeValue: null,
      holidayOvertimeValue: null,
      totalValue: null,
    };
  }

  if (entryType === "absence") {
    const money = computeMoneyFromMinutes({
      regularMinutes: netMinutes,
      overtimeMinutes: 0,
      holidayOvertimeMinutes: 0,
      hourlyRate: params.hourlyRate,
      overtimePercent: 0,
      holidayOvertimePercent: 0,
    });
    return {
      regularMinutes: 0,
      overtimeMinutes: 0,
      holidayOvertimeMinutes: 0,
      ...money,
    };
  }

  const dow = getIsoDateDayOfWeek(workDate);
  let regularMinutes = 0;
  let overtimeMinutes = 0;
  let holidayOvertimeMinutes = 0;

  if (overtimeMode === "holiday" || dow === 0) {
    holidayOvertimeMinutes = netMinutes;
  } else if (overtimeMode === "overtime" || dow === 6) {
    overtimeMinutes = netMinutes;
  } else if (workdayNetMinutes !== null && workdayNetMinutes > 0) {
    regularMinutes = Math.min(netMinutes, workdayNetMinutes);
    overtimeMinutes = Math.max(0, netMinutes - regularMinutes);
  } else {
    regularMinutes = netMinutes;
  }

  const money = computeMoneyFromMinutes({
    regularMinutes,
    overtimeMinutes,
    holidayOvertimeMinutes,
    hourlyRate: params.hourlyRate,
    overtimePercent: params.overtimePercent,
    holidayOvertimePercent: params.holidayOvertimePercent,
  });

  return {
    regularMinutes,
    overtimeMinutes,
    holidayOvertimeMinutes,
    ...money,
  };
}

/**
 * Aplica a regra completa de hora normal / extra normal / extra domingo-feriado
 * considerando TODOS os registros concluídos do profissional no mesmo dia
 * (mesmo quando a visualização atual está filtrada por obra ou busca).
 *
 * Regras:
 * - Domingo ou overtimeMode = 'holiday': 100% hora extra domingo/feriado
 * - Sábado ou overtimeMode = 'overtime': 100% hora extra normal
 * - Segunda a sexta (overtimeMode = 'auto'): soma os minutos dos registros 'auto'
 *   do profissional naquele dia em ordem cronológica; o que exceder workdayNetMinutes
 *   vira hora extra normal.
 */
export function applyDailyOvertimeAndPricing(
  targetEntries: WorkDiaryEntryView[],
  allDayContextEntries: WorkDiaryEntryView[],
  profMap: Map<string, WorkDiaryProfessionalView>,
): WorkDiaryEntryView[] {
  const contextById = new Map<string, WorkDiaryEntryView>();
  for (const entry of allDayContextEntries) {
    contextById.set(entry.id, entry);
  }
  for (const entry of targetEntries) {
    if (!contextById.has(entry.id)) {
      contextById.set(entry.id, entry);
    }
  }

  const dayGroups = new Map<string, WorkDiaryEntryView[]>();
  for (const entry of contextById.values()) {
    const key = `${entry.professionalId}::${entry.workDate}`;
    const list = dayGroups.get(key);
    if (list) {
      list.push(entry);
    } else {
      dayGroups.set(key, [entry]);
    }
  }

  const computedById = new Map<string, EntryPricingBreakdown>();

  for (const group of dayGroups.values()) {
    group.sort((a, b) => {
      const startCmp = a.startTime.localeCompare(b.startTime);
      if (startCmp !== 0) return startCmp;
      const createdCmp = a.createdAt.localeCompare(b.createdAt);
      if (createdCmp !== 0) return createdCmp;
      return a.id.localeCompare(b.id);
    });

    const first = group[0];
    const prof = profMap.get(first.professionalId);
    const workdayNetMinutes = prof?.workdayNetMinutes ?? null;
    const dow = getIsoDateDayOfWeek(first.workDate);

    let accumulatedAutoMinutes = 0;

    for (const entry of group) {
      if (
        entry.status === "in_progress" ||
        entry.netMinutes === null ||
        entry.netMinutes <= 0
      ) {
        computedById.set(entry.id, {
          regularMinutes: 0,
          overtimeMinutes: 0,
          holidayOvertimeMinutes: 0,
          regularValue: null,
          overtimeValue: null,
          holidayOvertimeValue: null,
          totalValue: null,
        });
        continue;
      }

      // Registros de ausência não acumulam para hora extra nem aplicam adicional;
      // o valor monetário é calculado sempre sobre a hora normal do profissional.
      if (entry.entryType === "absence") {
        const money = computeMoneyFromMinutes({
          regularMinutes: entry.netMinutes,
          overtimeMinutes: 0,
          holidayOvertimeMinutes: 0,
          hourlyRate: entry.hourlyRateSnapshot,
          overtimePercent: 0,
          holidayOvertimePercent: 0,
        });
        computedById.set(entry.id, {
          regularMinutes: 0,
          overtimeMinutes: 0,
          holidayOvertimeMinutes: 0,
          ...money,
        });
        continue;
      }

      let regularMinutes = 0;
      let overtimeMinutes = 0;
      let holidayOvertimeMinutes = 0;

      if (entry.overtimeMode === "holiday" || dow === 0) {
        holidayOvertimeMinutes = entry.netMinutes;
      } else if (entry.overtimeMode === "overtime" || dow === 6) {
        overtimeMinutes = entry.netMinutes;
      } else if (workdayNetMinutes !== null && workdayNetMinutes > 0) {
        const remainingRegular = Math.max(
          0,
          workdayNetMinutes - accumulatedAutoMinutes,
        );
        regularMinutes = Math.min(entry.netMinutes, remainingRegular);
        overtimeMinutes = Math.max(0, entry.netMinutes - regularMinutes);
        accumulatedAutoMinutes += entry.netMinutes;
      } else {
        regularMinutes = entry.netMinutes;
      }

      const money = computeMoneyFromMinutes({
        regularMinutes,
        overtimeMinutes,
        holidayOvertimeMinutes,
        hourlyRate: entry.hourlyRateSnapshot,
        overtimePercent: entry.overtimePercentSnapshot,
        holidayOvertimePercent: entry.holidayOvertimePercentSnapshot,
      });

      computedById.set(entry.id, {
        regularMinutes,
        overtimeMinutes,
        holidayOvertimeMinutes,
        ...money,
      });
    }
  }

  return targetEntries.map((entry) => {
    const calc = computedById.get(entry.id);
    if (!calc) return entry;
    return {
      ...entry,
      regularMinutes: calc.regularMinutes,
      overtimeMinutes: calc.overtimeMinutes,
      holidayOvertimeMinutes: calc.holidayOvertimeMinutes,
      regularValue: calc.regularValue,
      overtimeValue: calc.overtimeValue,
      holidayOvertimeValue: calc.holidayOvertimeValue,
      totalValue: calc.totalValue,
    };
  });
}
