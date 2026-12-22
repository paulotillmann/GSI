import {
  APP_TIMEZONE,
  isValidCpf,
  normalizePhoneBrE164,
  onlyDigits,
  parseDecimalBrl,
} from "@/lib/format/br";
import { isValidUuid } from "@/lib/crm/types";
import type {
  WorkDiaryEntryType,
  WorkDiaryEntryTypeFilter,
  WorkDiaryOvertimeMode,
  WorkDiaryStatusFilter,
} from "@/lib/diario-trabalho/types";

export const WORK_DIARY_DESCRIPTION_MAX_LENGTH = 2000;
export const WORK_DIARY_WORK_NAME_MAX_LENGTH = 150;
export const WORK_DIARY_WORK_ADDRESS_MAX_LENGTH = 300;

export class WorkDiaryValidationError extends Error {
  readonly code = "VALIDATION_ERROR";
  readonly fieldErrors: Record<string, string>;

  constructor(message: string, fieldErrors: Record<string, string> = {}) {
    super(message);
    this.name = "WorkDiaryValidationError";
    this.fieldErrors = fieldErrors;
  }
}

export interface ValidatedProfessionalPayload {
  name: string;
  whatsappE164: string;
  cpf: string | null;
  workdayStartTime: string | null;
  workdayEndTime: string | null;
  workdayBreakMinutes: number | null;
  hourlyRate: string | null;
  overtimePercent: string | null;
  holidayOvertimePercent: string | null;
  isActive: boolean;
}

export interface ValidatedWorkPayload {
  name: string;
  startDate: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  googlePlaceId: string | null;
  isActive: boolean;
}

export interface ValidatedWorkDiaryEntryPayload {
  professionalId: string;
  workId: string | null;
  workDate: string;
  startTime: string;
  endTime: string | null;
  entryType: WorkDiaryEntryType;
  isFullDayAbsence: boolean;
  overtimeMode: WorkDiaryOvertimeMode;
  description: string;
}

export interface ComputedEntryDuration {
  grossMinutes: number | null;
  breakMinutesApplied: number;
  netMinutes: number | null;
  isFullWorkdayMatch: boolean;
}

export function isValidIsoDate(value: string): boolean {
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
 * Normaliza horário "HH:MM" ou "HH:MM:SS" para "HH:MM". Retorna null se inválido.
 */
export function normalizeTimeHHMM(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const match = /^(\d{2}):(\d{2})(?::\d{2})?$/.exec(trimmed);
  if (!match) return null;
  const hh = Number(match[1]);
  const mm = Number(match[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return `${match[1]}:${match[2]}`;
}

export function timeToMinutes(hhmm: string): number {
  const normalized = normalizeTimeHHMM(hhmm);
  if (!normalized) return 0;
  const [h, m] = normalized.split(":").map(Number);
  return h * 60 + m;
}

export function formatMinutesToHoursLabel(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes));
  const hours = Math.floor(safe / 60);
  const mins = safe % 60;
  return `${hours}h${String(mins).padStart(2, "0")}`;
}

export function formatSignedMinutesToHoursLabel(minutes: number): string {
  const rounded = Math.round(minutes);
  if (rounded < 0) {
    return `-${formatMinutesToHoursLabel(Math.abs(rounded))}`;
  }
  return formatMinutesToHoursLabel(rounded);
}

export function buildAbsenceDescription(params: {
  isFullDayAbsence: boolean;
  startTime: string;
  endTime: string;
}): string {
  if (params.isFullDayAbsence) {
    return "Ausência de trabalho — dia todo.";
  }
  return `Ausência de trabalho das ${params.startTime} às ${params.endTime}.`;
}

export function formatDateBrFromIso(isoDate: string): string {
  const [y, m, d] = isoDate.slice(0, 10).split("-");
  if (!y || !m || !d) return isoDate;
  return `${d}/${m}/${y}`;
}

function getSaoPauloDateParts(now = new Date()): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
} {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: APP_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(now);

  const getNum = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value ?? "0");
  const rawHour = getNum("hour");

  return {
    year: getNum("year"),
    month: getNum("month"),
    day: getNum("day"),
    hour: rawHour === 24 ? 0 : rawHour,
    minute: getNum("minute"),
  };
}

function formatUtcIsoDate(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function getTodayDateIsoSaoPaulo(now = new Date()): string {
  const p = getSaoPauloDateParts(now);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

export function getCurrentTimeHHMMSaoPaulo(now = new Date()): string {
  const p = getSaoPauloDateParts(now);
  return `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`;
}

/**
 * Calcula intervalo de datas para atalhos rápidos no fuso operacional (America/Sao_Paulo).
 * - today: dia atual
 * - week: segunda a domingo da semana atual
 * - month: primeiro ao último dia do mês atual
 */
export function getPeriodRangeForPreset(
  preset: "today" | "week" | "month",
  now = new Date(),
): { fromDate: string; toDate: string } {
  const p = getSaoPauloDateParts(now);
  const todayUtc = new Date(Date.UTC(p.year, p.month - 1, p.day));

  if (preset === "today") {
    const iso = formatUtcIsoDate(todayUtc);
    return { fromDate: iso, toDate: iso };
  }

  if (preset === "week") {
    const dayOfWeek = todayUtc.getUTCDay(); // 0 = domingo, 1 = segunda ...
    const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
    const monday = new Date(todayUtc);
    monday.setUTCDate(todayUtc.getUTCDate() + diffToMonday);
    const sunday = new Date(monday);
    sunday.setUTCDate(monday.getUTCDate() + 6);
    return {
      fromDate: formatUtcIsoDate(monday),
      toDate: formatUtcIsoDate(sunday),
    };
  }

  const firstDay = new Date(Date.UTC(p.year, p.month - 1, 1));
  const lastDay = new Date(Date.UTC(p.year, p.month, 0));
  return {
    fromDate: formatUtcIsoDate(firstDay),
    toDate: formatUtcIsoDate(lastDay),
  };
}

export function computeWorkdayNetMinutes(
  startHHMM: string | null | undefined,
  endHHMM: string | null | undefined,
  breakMinutes: number | null | undefined,
): number | null {
  const start = normalizeTimeHHMM(startHHMM);
  const end = normalizeTimeHHMM(endHHMM);
  if (!start || !end) return null;
  const gross = timeToMinutes(end) - timeToMinutes(start);
  if (gross <= 0) return null;
  const brk =
    typeof breakMinutes === "number" && Number.isFinite(breakMinutes) && breakMinutes > 0
      ? Math.floor(breakMinutes)
      : 0;
  return Math.max(0, gross - brk);
}

/**
 * Calcula duração líquida do apontamento.
 * Desconta automaticamente o intervalo/almoço do profissional quando o registro
 * cobre integralmente a jornada padrão configurada no cadastro
 * (início <= início padrão e fim >= fim padrão).
 */
export function computeEntryDuration(
  entry: { startTime: string; endTime: string | null },
  professional: {
    workdayStartTime: string | null;
    workdayEndTime: string | null;
    workdayBreakMinutes: number | null;
  },
): ComputedEntryDuration {
  const start = normalizeTimeHHMM(entry.startTime);
  const end = normalizeTimeHHMM(entry.endTime);

  if (!start || !end) {
    return {
      grossMinutes: null,
      breakMinutesApplied: 0,
      netMinutes: null,
      isFullWorkdayMatch: false,
    };
  }

  const grossMinutes = timeToMinutes(end) - timeToMinutes(start);
  if (grossMinutes <= 0) {
    return {
      grossMinutes: 0,
      breakMinutesApplied: 0,
      netMinutes: 0,
      isFullWorkdayMatch: false,
    };
  }

  const profStart = normalizeTimeHHMM(professional.workdayStartTime);
  const profEnd = normalizeTimeHHMM(professional.workdayEndTime);
  const isFullWorkdayMatch = Boolean(
    profStart &&
      profEnd &&
      timeToMinutes(start) <= timeToMinutes(profStart) &&
      timeToMinutes(end) >= timeToMinutes(profEnd),
  );

  const rawBreak =
    isFullWorkdayMatch &&
    typeof professional.workdayBreakMinutes === "number" &&
    professional.workdayBreakMinutes > 0
      ? Math.floor(professional.workdayBreakMinutes)
      : 0;

  const breakMinutesApplied = Math.min(rawBreak, grossMinutes);
  const netMinutes = Math.max(0, grossMinutes - breakMinutesApplied);

  return {
    grossMinutes,
    breakMinutesApplied,
    netMinutes,
    isFullWorkdayMatch,
  };
}

export function validateProfessionalPayload(
  input: unknown,
): ValidatedProfessionalPayload {
  if (!input || typeof input !== "object") {
    throw new WorkDiaryValidationError("Corpo da requisição inválido.");
  }

  const body = input as Record<string, unknown>;
  const fieldErrors: Record<string, string> = {};

  const name =
    typeof body.name === "string" ? body.name.replace(/\s+/g, " ").trim() : "";
  if (name.length < 2 || name.length > 120) {
    fieldErrors.name = "Informe o nome do profissional (entre 2 e 120 caracteres).";
  }

  const whatsappRaw =
    typeof body.whatsapp === "string"
      ? body.whatsapp
      : typeof body.whatsappE164 === "string"
        ? body.whatsappE164
        : "";
  const whatsappE164 = normalizePhoneBrE164(whatsappRaw);
  if (!whatsappE164) {
    fieldErrors.whatsapp =
      "Informe um número de WhatsApp brasileiro válido com DDD.";
  }

  const cpfRaw = typeof body.cpf === "string" ? body.cpf.trim() : "";
  let cpf: string | null = null;
  if (cpfRaw.length > 0) {
    const digits = onlyDigits(cpfRaw);
    if (!isValidCpf(digits)) {
      fieldErrors.cpf = "CPF inválido. Informe os 11 dígitos corretamente.";
    } else {
      cpf = digits;
    }
  }

  const rawStart =
    typeof body.workdayStartTime === "string" ? body.workdayStartTime.trim() : "";
  const rawEnd =
    typeof body.workdayEndTime === "string" ? body.workdayEndTime.trim() : "";

  const hasStart = rawStart.length > 0;
  const hasEnd = rawEnd.length > 0;

  let workdayStartTime: string | null = null;
  let workdayEndTime: string | null = null;

  if (hasStart || hasEnd) {
    if (!hasStart) {
      fieldErrors.workdayStartTime =
        "Informe também a hora de início da jornada padrão.";
    } else {
      workdayStartTime = normalizeTimeHHMM(rawStart);
      if (!workdayStartTime) {
        fieldErrors.workdayStartTime = "Hora de início inválida (use HH:MM).";
      }
    }

    if (!hasEnd) {
      fieldErrors.workdayEndTime =
        "Informe também a hora de fim da jornada padrão.";
    } else {
      workdayEndTime = normalizeTimeHHMM(rawEnd);
      if (!workdayEndTime) {
        fieldErrors.workdayEndTime = "Hora de fim inválida (use HH:MM).";
      }
    }

    if (
      workdayStartTime &&
      workdayEndTime &&
      timeToMinutes(workdayEndTime) <= timeToMinutes(workdayStartTime)
    ) {
      fieldErrors.workdayEndTime =
        "A hora de fim da jornada deve ser maior que a hora de início.";
    }
  }

  let workdayBreakMinutes: number | null = null;
  const rawBreak = body.workdayBreakMinutes;
  const hasBreak =
    rawBreak !== undefined &&
    rawBreak !== null &&
    String(rawBreak).trim() !== "";

  if (hasBreak) {
    const parsed = Number(String(rawBreak).trim());
    if (!Number.isInteger(parsed) || parsed < 0 || parsed > 720) {
      fieldErrors.workdayBreakMinutes =
        "Informe o intervalo em minutos inteiros (entre 0 e 720).";
    } else if (parsed === 0 && !workdayStartTime && !workdayEndTime) {
      workdayBreakMinutes = null;
    } else if (!workdayStartTime || !workdayEndTime) {
      fieldErrors.workdayBreakMinutes =
        "Defina a hora de início e fim da jornada antes de informar o intervalo.";
    } else {
      const span =
        timeToMinutes(workdayEndTime) - timeToMinutes(workdayStartTime);
      if (span > 0 && parsed >= span) {
        fieldErrors.workdayBreakMinutes =
          "O intervalo deve ser menor que a duração total da jornada.";
      } else {
        workdayBreakMinutes = parsed;
      }
    }
  }

  let hourlyRate: string | null = null;
  const rawHourlyRate = body.hourlyRate;
  const hasHourlyRate =
    rawHourlyRate !== undefined &&
    rawHourlyRate !== null &&
    String(rawHourlyRate).trim() !== "";
  if (hasHourlyRate) {
    const parsed = parseDecimalBrl(String(rawHourlyRate));
    if (!parsed || Number(parsed) < 0 || Number(parsed) > 999999.99) {
      fieldErrors.hourlyRate =
        "Informe um valor da hora válido (ex.: 45,00).";
    } else {
      hourlyRate = parsed;
    }
  }

  let overtimePercent: string | null = null;
  const rawOvertimePct = body.overtimePercent;
  const hasOvertimePct =
    rawOvertimePct !== undefined &&
    rawOvertimePct !== null &&
    String(rawOvertimePct).trim() !== "";
  if (hasOvertimePct) {
    const cleaned = String(rawOvertimePct).replace(/%/g, "").trim();
    const parsed = parseDecimalBrl(cleaned);
    if (!parsed || Number(parsed) < 0 || Number(parsed) > 500) {
      fieldErrors.overtimePercent =
        "Informe um percentual de hora extra válido (entre 0% e 500%).";
    } else {
      overtimePercent = parsed;
    }
  }

  let holidayOvertimePercent: string | null = null;
  const rawHolidayPct = body.holidayOvertimePercent;
  const hasHolidayPct =
    rawHolidayPct !== undefined &&
    rawHolidayPct !== null &&
    String(rawHolidayPct).trim() !== "";
  if (hasHolidayPct) {
    const cleaned = String(rawHolidayPct).replace(/%/g, "").trim();
    const parsed = parseDecimalBrl(cleaned);
    if (!parsed || Number(parsed) < 0 || Number(parsed) > 500) {
      fieldErrors.holidayOvertimePercent =
        "Informe um percentual de hora extra domingo/feriado válido (entre 0% e 500%).";
    } else {
      holidayOvertimePercent = parsed;
    }
  }

  const isActive = body.isActive === undefined ? true : Boolean(body.isActive);

  if (Object.keys(fieldErrors).length > 0) {
    throw new WorkDiaryValidationError(
      Object.values(fieldErrors)[0] ?? "Revise os dados do profissional.",
      fieldErrors,
    );
  }

  return {
    name,
    whatsappE164: whatsappE164!,
    cpf,
    workdayStartTime,
    workdayEndTime,
    workdayBreakMinutes,
    hourlyRate,
    overtimePercent,
    holidayOvertimePercent,
    isActive,
  };
}

export function validateWorkPayload(input: unknown): ValidatedWorkPayload {
  if (!input || typeof input !== "object") {
    throw new WorkDiaryValidationError("Corpo da requisição inválido.");
  }

  const body = input as Record<string, unknown>;
  const fieldErrors: Record<string, string> = {};

  const name =
    typeof body.name === "string" ? body.name.replace(/\s+/g, " ").trim() : "";
  if (name.length < 2 || name.length > WORK_DIARY_WORK_NAME_MAX_LENGTH) {
    fieldErrors.name = `Informe o nome da obra (entre 2 e ${WORK_DIARY_WORK_NAME_MAX_LENGTH} caracteres).`;
  }

  const rawStartDate =
    typeof body.startDate === "string" ? body.startDate.trim() : "";
  let startDate: string | null = null;
  if (rawStartDate.length > 0) {
    if (!isValidIsoDate(rawStartDate)) {
      fieldErrors.startDate = "Informe uma data de início válida.";
    } else {
      startDate = rawStartDate;
    }
  }

  const rawAddress =
    typeof body.address === "string"
      ? body.address.replace(/\s+/g, " ").trim()
      : "";
  let address: string | null = null;
  if (rawAddress.length > 0) {
    if (
      rawAddress.length < 2 ||
      rawAddress.length > WORK_DIARY_WORK_ADDRESS_MAX_LENGTH
    ) {
      fieldErrors.address = `O endereço deve ter entre 2 e ${WORK_DIARY_WORK_ADDRESS_MAX_LENGTH} caracteres.`;
    } else {
      address = rawAddress;
    }
  }

  const hasRawLat =
    body.latitude !== undefined &&
    body.latitude !== null &&
    String(body.latitude).trim() !== "";
  const hasRawLng =
    body.longitude !== undefined &&
    body.longitude !== null &&
    String(body.longitude).trim() !== "";

  let latitude: number | null = null;
  let longitude: number | null = null;

  if (hasRawLat || hasRawLng) {
    if (!hasRawLat || !hasRawLng) {
      fieldErrors.address =
        "Latitude e longitude devem ser informadas em conjunto.";
    } else {
      const parsedLat = Number(body.latitude);
      const parsedLng = Number(body.longitude);
      if (
        !Number.isFinite(parsedLat) ||
        parsedLat < -90 ||
        parsedLat > 90 ||
        !Number.isFinite(parsedLng) ||
        parsedLng < -180 ||
        parsedLng > 180
      ) {
        fieldErrors.address =
          "Coordenadas de latitude/longitude inválidas para o endereço.";
      } else {
        latitude = Number(parsedLat.toFixed(7));
        longitude = Number(parsedLng.toFixed(7));
      }
    }
  }

  const rawPlaceId =
    typeof body.googlePlaceId === "string" ? body.googlePlaceId.trim() : "";
  let googlePlaceId: string | null = null;
  if (rawPlaceId.length > 0) {
    if (rawPlaceId.length < 2 || rawPlaceId.length > 255) {
      fieldErrors.address = "Identificador do Google Maps inválido.";
    } else {
      googlePlaceId = rawPlaceId;
    }
  }

  // Se o endereço foi removido, não manter coordenadas ou placeId órfãos.
  if (!address && !fieldErrors.address) {
    latitude = null;
    longitude = null;
    googlePlaceId = null;
  }

  const isActive = body.isActive === undefined ? true : Boolean(body.isActive);

  if (Object.keys(fieldErrors).length > 0) {
    throw new WorkDiaryValidationError(
      Object.values(fieldErrors)[0] ?? "Revise os dados da obra.",
      fieldErrors,
    );
  }

  return {
    name,
    startDate,
    address,
    latitude,
    longitude,
    googlePlaceId,
    isActive,
  };
}

export function validateWorkDiaryEntryPayload(
  input: unknown,
): ValidatedWorkDiaryEntryPayload {
  if (!input || typeof input !== "object") {
    throw new WorkDiaryValidationError("Corpo da requisição inválido.");
  }

  const body = input as Record<string, unknown>;
  const fieldErrors: Record<string, string> = {};

  const professionalId =
    typeof body.professionalId === "string" ? body.professionalId.trim() : "";
  if (!isValidUuid(professionalId)) {
    fieldErrors.professionalId = "Selecione um profissional válido.";
  }

  const rawWorkId = typeof body.workId === "string" ? body.workId.trim() : "";
  let workId: string | null = null;
  if (rawWorkId.length > 0) {
    if (!isValidUuid(rawWorkId)) {
      fieldErrors.workId = "Selecione uma obra válida.";
    } else {
      workId = rawWorkId;
    }
  }

  const workDate =
    typeof body.workDate === "string" ? body.workDate.trim() : "";
  if (!isValidIsoDate(workDate)) {
    fieldErrors.workDate = "Informe uma data válida para o trabalho.";
  }

  const rawStart =
    typeof body.startTime === "string" ? body.startTime.trim() : "";
  const startTime = normalizeTimeHHMM(rawStart);
  if (!startTime) {
    fieldErrors.startTime = "Informe uma hora de início válida (HH:MM).";
  }

  const rawEntryType =
    typeof body.entryType === "string" ? body.entryType.trim() : "work";
  let entryType: WorkDiaryEntryType = "work";
  if (rawEntryType === "work" || rawEntryType === "absence") {
    entryType = rawEntryType;
  } else {
    fieldErrors.entryType = "Tipo de registro inválido.";
  }

  const isFullDayAbsence =
    entryType === "absence" && Boolean(body.isFullDayAbsence);

  const rawEnd = typeof body.endTime === "string" ? body.endTime.trim() : "";
  let endTime: string | null = null;
  if (rawEnd.length > 0) {
    const normalizedEnd = normalizeTimeHHMM(rawEnd);
    if (!normalizedEnd) {
      fieldErrors.endTime = "Informe uma hora de fim válida (HH:MM).";
    } else if (
      startTime &&
      timeToMinutes(normalizedEnd) <= timeToMinutes(startTime)
    ) {
      fieldErrors.endTime =
        "A hora de fim deve ser maior que a hora de início no mesmo dia.";
    } else {
      endTime = normalizedEnd;
    }
  } else if (entryType === "absence") {
    fieldErrors.endTime =
      "Informe a hora de fim para registrar uma ausência de trabalho.";
  }

  const rawOvertimeMode =
    typeof body.overtimeMode === "string"
      ? body.overtimeMode.trim()
      : "auto";
  let overtimeMode: WorkDiaryOvertimeMode = "auto";
  if (entryType === "absence") {
    overtimeMode = "auto";
  } else if (
    rawOvertimeMode === "auto" ||
    rawOvertimeMode === "overtime" ||
    rawOvertimeMode === "holiday"
  ) {
    overtimeMode = rawOvertimeMode;
  } else {
    fieldErrors.overtimeMode = "Regime de hora extra inválido.";
  }

  let description =
    typeof body.description === "string" ? body.description.trim() : "";
  if (
    entryType === "absence" &&
    description.length === 0 &&
    startTime &&
    endTime
  ) {
    description = buildAbsenceDescription({
      isFullDayAbsence,
      startTime,
      endTime,
    });
  }
  if (description.length > WORK_DIARY_DESCRIPTION_MAX_LENGTH) {
    fieldErrors.description = `O descritivo deve ter no máximo ${WORK_DIARY_DESCRIPTION_MAX_LENGTH.toLocaleString("pt-BR")} caracteres.`;
  }

  if (Object.keys(fieldErrors).length > 0) {
    throw new WorkDiaryValidationError(
      Object.values(fieldErrors)[0] ?? "Revise os dados do registro.",
      fieldErrors,
    );
  }

  return {
    professionalId,
    workId,
    workDate,
    startTime: startTime!,
    endTime,
    entryType,
    isFullDayAbsence,
    overtimeMode,
    description,
  };
}

export function normalizeWorkDiaryFilterParams(raw: {
  fromDate?: string | null;
  toDate?: string | null;
  professionalId?: string | null;
  workId?: string | null;
  status?: string | null;
  entryType?: string | null;
  search?: string | null;
}): {
  fromDate: string;
  toDate: string;
  professionalId?: string;
  workId?: string;
  status: WorkDiaryStatusFilter;
  entryType: WorkDiaryEntryTypeFilter;
  search?: string;
} {
  const defaultToday = getPeriodRangeForPreset("today");
  const fromCandidate = raw.fromDate?.trim() ?? "";
  const toCandidate = raw.toDate?.trim() ?? "";

  let fromDate = isValidIsoDate(fromCandidate)
    ? fromCandidate
    : defaultToday.fromDate;
  let toDate = isValidIsoDate(toCandidate) ? toCandidate : defaultToday.toDate;

  if (fromDate > toDate) {
    const tmp = fromDate;
    fromDate = toDate;
    toDate = tmp;
  }

  const profRaw = raw.professionalId?.trim() ?? "";
  const professionalId =
    profRaw && profRaw !== "all" && isValidUuid(profRaw) ? profRaw : undefined;

  const workRaw = raw.workId?.trim() ?? "";
  const workId =
    workRaw && workRaw !== "all" && isValidUuid(workRaw) ? workRaw : undefined;

  const statusRaw = raw.status?.trim() ?? "all";
  const status: WorkDiaryStatusFilter =
    statusRaw === "in_progress" || statusRaw === "completed"
      ? statusRaw
      : "all";

  const entryTypeRaw = raw.entryType?.trim() ?? "all";
  const entryType: WorkDiaryEntryTypeFilter =
    entryTypeRaw === "work" || entryTypeRaw === "absence"
      ? entryTypeRaw
      : "all";

  const search = raw.search?.trim() || undefined;

  return {
    fromDate,
    toDate,
    professionalId,
    workId,
    status,
    entryType,
    search,
  };
}

