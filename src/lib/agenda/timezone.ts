import { APP_TIMEZONE } from "@/lib/format/br";
import type { CalendarViewMode } from "@/lib/agenda/types";

const SAO_PAULO_OFFSET = "-03:00";

const datePartsFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: APP_TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const timePartsFormatter = new Intl.DateTimeFormat("pt-BR", {
  timeZone: APP_TIMEZONE,
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

const monthLabelFormatter = new Intl.DateTimeFormat("pt-BR", {
  timeZone: APP_TIMEZONE,
  month: "long",
  year: "numeric",
});

const shortDayFormatter = new Intl.DateTimeFormat("pt-BR", {
  timeZone: APP_TIMEZONE,
  weekday: "short",
  day: "2-digit",
  month: "2-digit",
});

const fullDayFormatter = new Intl.DateTimeFormat("pt-BR", {
  timeZone: APP_TIMEZONE,
  weekday: "long",
  day: "2-digit",
  month: "long",
  year: "numeric",
});

export function isValidDateKey(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

/**
 * Retorna a chave de data "YYYY-MM-DD" exatamente no fuso America/Sao_Paulo.
 */
export function getSaoPauloDateKey(value: Date | string = new Date()): string {
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) {
    return getSaoPauloDateKey(new Date());
  }
  const parts = datePartsFormatter.formatToParts(date);
  const year = parts.find((p) => p.type === "year")?.value ?? "2026";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
}

/**
 * Retorna horário "HH:mm" em America/Sao_Paulo.
 */
export function getSaoPauloTimeKey(value: Date | string): string {
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  return timePartsFormatter.format(date);
}

/**
 * Soma/subtrai dias de uma chave "YYYY-MM-DD" sem drift de fuso horário local.
 */
export function addDaysToDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d + deltaDays, 12, 0, 0));
  const yy = String(utc.getUTCFullYear()).padStart(4, "0");
  const mm = String(utc.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(utc.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

/**
 * Dia da semana (0=Dom..6=Sáb) para uma chave "YYYY-MM-DD".
 */
export function getWeekdayOfDateKey(dateKey: string): number {
  const [y, m, d] = dateKey.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12, 0, 0)).getUTCDay();
}

/**
 * Converte data/hora vinda de `<input type="datetime-local">` ("YYYY-MM-DDTHH:mm")
 * ou ISO com offset explícito para ISO UTC canônico, assumindo America/Sao_Paulo (-03:00)
 * quando não houver timezone explícito no texto.
 */
export function parseSaoPauloDateTimeToIso(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const hasExplicitZone =
    /([Zz]|[+-]\d{2}:?\d{2})$/.test(trimmed) && trimmed.includes("T");

  let normalized = trimmed;
  if (!hasExplicitZone) {
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)) {
      normalized = `${trimmed}:00${SAO_PAULO_OFFSET}`;
    } else if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(trimmed)) {
      normalized = `${trimmed}${SAO_PAULO_OFFSET}`;
    } else if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      normalized = `${trimmed}T08:00:00${SAO_PAULO_OFFSET}`;
    }
  }

  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return parsed.toISOString();
}

/**
 * Converte ISO UTC para "YYYY-MM-DDTHH:mm" em America/Sao_Paulo para edição em formulário.
 */
export function toSaoPauloDateTimeLocalInput(iso: string | null | undefined): string {
  if (!iso) return "";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "";
  return `${getSaoPauloDateKey(parsed)}T${getSaoPauloTimeKey(parsed)}`;
}

/**
 * Soma horas a um valor de `<input type="datetime-local">` ("YYYY-MM-DDTHH:mm")
 * preservando o calendário civil sem drift de fuso horário local.
 */
export function addHoursToDateTimeLocal(
  dateTimeLocal: string,
  hours = 1,
): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(
    dateTimeLocal.trim(),
  );
  if (!match) return "";

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);

  const base = new Date(Date.UTC(year, month - 1, day, hour, minute, 0, 0));
  if (
    Number.isNaN(base.getTime()) ||
    base.getUTCFullYear() !== year ||
    base.getUTCMonth() !== month - 1 ||
    base.getUTCDate() !== day ||
    base.getUTCHours() !== hour ||
    base.getUTCMinutes() !== minute
  ) {
    return "";
  }

  const shifted = new Date(base.getTime() + hours * 60 * 60 * 1000);
  const yy = String(shifted.getUTCFullYear()).padStart(4, "0");
  const mm = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(shifted.getUTCDate()).padStart(2, "0");
  const hh = String(shifted.getUTCHours()).padStart(2, "0");
  const min = String(shifted.getUTCMinutes()).padStart(2, "0");
  return `${yy}-${mm}-${dd}T${hh}:${min}`;
}

export function isValidTimeKey(value: string): boolean {
  if (!/^\d{2}:\d{2}$/.test(value)) return false;
  const [hh, mm] = value.split(":").map(Number);
  return hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59;
}

export interface RescheduledRangeResult {
  startsAtIso: string;
  endsAtIso: string;
  startsAtLocal: string;
  endsAtLocal: string;
  durationMinutes: number;
  preservedOriginalDuration: boolean;
}

/**
 * Calcula o novo intervalo de início e término ao mover um compromisso para `targetDateKey`
 * com `newStartTime` ("HH:mm") em America/Sao_Paulo.
 * Preserva a duração original quando válida; caso contrário aplica 1 hora padrão.
 */
export function computeRescheduledRange(params: {
  targetDateKey: string;
  newStartTime: string;
  originalStartsAtIso: string;
  originalEndsAtIso: string | null | undefined;
}): RescheduledRangeResult | null {
  const dateKey = params.targetDateKey.trim();
  const timeKey = params.newStartTime.trim();
  if (!isValidDateKey(dateKey) || !isValidTimeKey(timeKey)) {
    return null;
  }

  const startsAtLocal = `${dateKey}T${timeKey}`;
  const startsAtIso = parseSaoPauloDateTimeToIso(startsAtLocal);
  if (!startsAtIso) {
    return null;
  }

  const origStartMs = new Date(params.originalStartsAtIso).getTime();
  const origEndMs = params.originalEndsAtIso
    ? new Date(params.originalEndsAtIso).getTime()
    : Number.NaN;

  const hasValidOriginalDuration =
    !Number.isNaN(origStartMs) &&
    !Number.isNaN(origEndMs) &&
    origEndMs > origStartMs;

  const durationMs = hasValidOriginalDuration
    ? origEndMs - origStartMs
    : 60 * 60 * 1000;

  const endsAtDate = new Date(new Date(startsAtIso).getTime() + durationMs);
  const endsAtIso = endsAtDate.toISOString();
  const endsAtLocal = toSaoPauloDateTimeLocalInput(endsAtIso);

  return {
    startsAtIso,
    endsAtIso,
    startsAtLocal,
    endsAtLocal,
    durationMinutes: Math.round(durationMs / 60_000),
    preservedOriginalDuration: hasValidOriginalDuration,
  };
}

/**
 * Formata uma chave "YYYY-MM-DD" em rótulo completo pt-BR (ex.: "segunda-feira, 30 de novembro de 2026").
 */
export function formatDateKeyFullBr(dateKey: string): string {
  if (!isValidDateKey(dateKey)) return dateKey;
  const date = new Date(`${dateKey}T12:00:00${SAO_PAULO_OFFSET}`);
  return fullDayFormatter.format(date);
}

/**
 * Constrói início/fim em ISO UTC de uma chave "YYYY-MM-DD" no fuso America/Sao_Paulo.
 */
export function getSaoPauloDayBounds(dateKey: string): {
  startIso: string;
  endIso: string;
} {
  const start = new Date(`${dateKey}T00:00:00${SAO_PAULO_OFFSET}`);
  const nextDayKey = addDaysToDateKey(dateKey, 1);
  const nextStart = new Date(`${nextDayKey}T00:00:00${SAO_PAULO_OFFSET}`);
  return {
    startIso: start.toISOString(),
    endIso: new Date(nextStart.getTime() - 1).toISOString(),
  };
}

export interface CalendarPeriodDescriptor {
  view: CalendarViewMode;
  anchorDateKey: string;
  rangeStartIso: string;
  rangeEndIso: string;
  dayKeys: string[];
  monthLeadingBlanks?: number;
  titleLabel: string;
}

function capitalizeFirst(value: string): string {
  if (!value) return value;
  return value.charAt(0).toUpperCase() + value.slice(1);
}

/**
 * Calcula intervalo exato e grade de dias em America/Sao_Paulo para Dia, Semana (Seg–Dom) ou Mês.
 */
export function buildCalendarPeriod(
  view: CalendarViewMode,
  rawAnchorDateKey?: string,
): CalendarPeriodDescriptor {
  const anchorDateKey =
    rawAnchorDateKey && isValidDateKey(rawAnchorDateKey)
      ? rawAnchorDateKey
      : getSaoPauloDateKey();

  if (view === "day") {
    const bounds = getSaoPauloDayBounds(anchorDateKey);
    const labelDate = new Date(`${anchorDateKey}T12:00:00${SAO_PAULO_OFFSET}`);
    return {
      view,
      anchorDateKey,
      rangeStartIso: bounds.startIso,
      rangeEndIso: bounds.endIso,
      dayKeys: [anchorDateKey],
      titleLabel: capitalizeFirst(fullDayFormatter.format(labelDate)),
    };
  }

  if (view === "week") {
    // Semana iniciando na segunda-feira (segunda=0 .. domingo=6)
    const dow = getWeekdayOfDateKey(anchorDateKey);
    const mondayOffset = dow === 0 ? -6 : 1 - dow;
    const mondayKey = addDaysToDateKey(anchorDateKey, mondayOffset);
    const sundayKey = addDaysToDateKey(mondayKey, 6);
    const dayKeys = Array.from({ length: 7 }, (_, idx) =>
      addDaysToDateKey(mondayKey, idx),
    );
    const startBounds = getSaoPauloDayBounds(mondayKey);
    const endBounds = getSaoPauloDayBounds(sundayKey);
    const startLabel = shortDayFormatter.format(
      new Date(`${mondayKey}T12:00:00${SAO_PAULO_OFFSET}`),
    );
    const endLabel = shortDayFormatter.format(
      new Date(`${sundayKey}T12:00:00${SAO_PAULO_OFFSET}`),
    );

    return {
      view,
      anchorDateKey,
      rangeStartIso: startBounds.startIso,
      rangeEndIso: endBounds.endIso,
      dayKeys,
      titleLabel: `${startLabel} – ${endLabel}`,
    };
  }

  // Visão mensal (grade Seg–Dom completa ou todos os dias do mês)
  const [year, month] = anchorDateKey.split("-").map(Number);
  const firstOfMonth = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-01`;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const lastOfMonth = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(daysInMonth).padStart(2, "0")}`;

  const firstDow = getWeekdayOfDateKey(firstOfMonth);
  const leadingBlanks = firstDow === 0 ? 6 : firstDow - 1;
  const gridStartKey = addDaysToDateKey(firstOfMonth, -leadingBlanks);
  const totalCells = Math.ceil((leadingBlanks + daysInMonth) / 7) * 7;
  const dayKeys = Array.from({ length: totalCells }, (_, idx) =>
    addDaysToDateKey(gridStartKey, idx),
  );

  const startBounds = getSaoPauloDayBounds(firstOfMonth);
  const endBounds = getSaoPauloDayBounds(lastOfMonth);

  return {
    view: "month",
    anchorDateKey,
    rangeStartIso: startBounds.startIso,
    rangeEndIso: endBounds.endIso,
    dayKeys,
    monthLeadingBlanks: leadingBlanks,
    titleLabel: capitalizeFirst(
      monthLabelFormatter.format(
        new Date(`${firstOfMonth}T12:00:00${SAO_PAULO_OFFSET}`),
      ),
    ),
  };
}

export function stepAnchorDateKey(
  view: CalendarViewMode,
  anchorDateKey: string,
  direction: -1 | 1,
): string {
  if (view === "day") {
    return addDaysToDateKey(anchorDateKey, direction);
  }
  if (view === "week") {
    return addDaysToDateKey(anchorDateKey, direction * 7);
  }
  const [year, month] = anchorDateKey.split("-").map(Number);
  const target = new Date(Date.UTC(year, month - 1 + direction, 1, 12, 0, 0));
  const yy = String(target.getUTCFullYear()).padStart(4, "0");
  const mm = String(target.getUTCMonth() + 1).padStart(2, "0");
  return `${yy}-${mm}-01`;
}

export function formatShortDayHeader(dateKey: string): {
  weekday: string;
  dayNumber: string;
  monthShort: string;
} {
  const dt = new Date(`${dateKey}T12:00:00${SAO_PAULO_OFFSET}`);
  const weekday = new Intl.DateTimeFormat("pt-BR", {
    timeZone: APP_TIMEZONE,
    weekday: "short",
  })
    .format(dt)
    .replace(".", "");
  const dayNumber = dateKey.slice(8, 10);
  const monthShort = new Intl.DateTimeFormat("pt-BR", {
    timeZone: APP_TIMEZONE,
    month: "short",
  })
    .format(dt)
    .replace(".", "");
  return { weekday, dayNumber, monthShort };
}

