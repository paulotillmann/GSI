import { formatCurrencyBrl, normalizePhoneBrE164 } from "@/lib/format/br";
import { COMMERCIAL_COMPANY_PROFILE } from "@/lib/comercial/company-profile";
import type {
  WorkDiaryEntryTypeFilter,
  WorkDiaryStatusFilter,
} from "@/lib/diario-trabalho/types";
import {
  formatDateBrFromIso,
  formatMinutesToHoursLabel,
  formatSignedMinutesToHoursLabel,
  WorkDiaryValidationError,
} from "@/lib/diario-trabalho/validators";

export const WORK_DIARY_STATUS_LABELS: Record<WorkDiaryStatusFilter, string> = {
  all: "Todos",
  in_progress: "Em andamento",
  completed: "Concluídos",
};

export const WORK_DIARY_ENTRY_TYPE_FILTER_LABELS: Record<
  WorkDiaryEntryTypeFilter,
  string
> = {
  all: "Todos",
  work: "Trabalho",
  absence: "Ausência",
};

export interface WorkDiaryReportFilters {
  fromDate: string;
  toDate: string;
  professionalId?: string;
  professionalName?: string | null;
  workId?: string;
  workName?: string | null;
  status: WorkDiaryStatusFilter;
  entryType?: WorkDiaryEntryTypeFilter;
  search?: string;
  includeValues?: boolean;
}

export function formatReportPeriodLabel(fromDate: string, toDate: string): string {
  const fromBr = formatDateBrFromIso(fromDate);
  const toBr = formatDateBrFromIso(toDate);
  return fromDate === toDate ? fromBr : `${fromBr} a ${toBr}`;
}

export function buildWorkDiaryReportFileName(
  fromDate: string,
  toDate: string,
): string {
  const safeFrom = fromDate.slice(0, 10);
  const safeTo = toDate.slice(0, 10);
  return safeFrom === safeTo
    ? `diario-trabalho-${safeFrom}.pdf`
    : `diario-trabalho-${safeFrom}-a-${safeTo}.pdf`;
}

export function buildWorkDiaryReportQueryString(
  filters: WorkDiaryReportFilters,
  options?: { download?: boolean },
): string {
  const sp = new URLSearchParams();
  sp.set("fromDate", filters.fromDate);
  sp.set("toDate", filters.toDate);
  if (filters.professionalId && filters.professionalId !== "all") {
    sp.set("professionalId", filters.professionalId);
  }
  if (filters.workId && filters.workId !== "all") {
    sp.set("workId", filters.workId);
  }
  if (filters.status && filters.status !== "all") {
    sp.set("status", filters.status);
  }
  if (filters.entryType && filters.entryType !== "all") {
    sp.set("entryType", filters.entryType);
  }
  if (filters.search?.trim()) {
    sp.set("search", filters.search.trim());
  }
  if (filters.includeValues) {
    sp.set("includeValues", "1");
  }
  if (options?.download) {
    sp.set("download", "1");
  }
  return sp.toString();
}

export function buildDefaultWorkDiaryWhatsappCaption(params: {
  fromDate: string;
  toDate: string;
  professionalName?: string | null;
  workName?: string | null;
  totalEntries: number;
  totalNetMinutes: number;
  totalAbsenceMinutes?: number;
  includeValues?: boolean;
  totalValue?: number;
  totalAbsenceValue?: number;
}): string {
  const period = formatReportPeriodLabel(params.fromDate, params.toDate);
  const profLine = params.professionalName
    ? `\nProfissional: ${params.professionalName}`
    : "";
  const workLine = params.workName ? `\nObra: ${params.workName}` : "";
  const countLabel =
    params.totalEntries === 1 ? "1 registro" : `${params.totalEntries} registros`;
  const absenceMinutes = params.totalAbsenceMinutes ?? 0;
  const absenceValue = params.totalAbsenceValue ?? 0;
  const netMinutes = params.totalNetMinutes - absenceMinutes;
  const netValue =
    typeof params.totalValue === "number"
      ? params.totalValue - absenceValue
      : undefined;
  const hoursSummary =
    absenceMinutes > 0
      ? `Trabalhado: ${formatMinutesToHoursLabel(params.totalNetMinutes)} · Ausências: -${formatMinutesToHoursLabel(absenceMinutes)} · Líquido: ${formatSignedMinutesToHoursLabel(netMinutes)}`
      : `Total trabalhado: ${formatMinutesToHoursLabel(params.totalNetMinutes)}`;
  const valuePart =
    params.includeValues && typeof netValue === "number"
      ? ` · Total: ${formatCurrencyBrl(netValue)}`
      : "";

  return (
    `Olá! Segue em anexo o relatório do Diário de Trabalho (${period}).${profLine}${workLine}\n` +
    `Resumo: ${countLabel} · ${hoursSummary}${valuePart}.\n` +
    `${COMMERCIAL_COMPANY_PROFILE.name}`
  );
}

export function buildDefaultWorkDiaryEmailDraft(params: {
  fromDate: string;
  toDate: string;
  professionalName?: string | null;
  workName?: string | null;
  totalEntries: number;
  totalNetMinutes: number;
  totalAbsenceMinutes?: number;
  includeValues?: boolean;
  totalValue?: number;
  totalAbsenceValue?: number;
}): { subject: string; body: string } {
  const period = formatReportPeriodLabel(params.fromDate, params.toDate);
  const subjectScope = [params.professionalName, params.workName]
    .filter((v): v is string => Boolean(v && v.trim()))
    .join(" · ");
  const subject = subjectScope
    ? `Relatório Diário de Trabalho — ${subjectScope} (${period})`
    : `Relatório Diário de Trabalho (${period})`;

  const profLine = params.professionalName
    ? `Profissional: ${params.professionalName}\n`
    : "";
  const workLine = params.workName ? `Obra: ${params.workName}\n` : "";
  const absenceMinutes = params.totalAbsenceMinutes ?? 0;
  const absenceValue = params.totalAbsenceValue ?? 0;
  const netMinutes = params.totalNetMinutes - absenceMinutes;
  const netValue =
    typeof params.totalValue === "number"
      ? params.totalValue - absenceValue
      : undefined;
  const hoursBlock =
    absenceMinutes > 0
      ? `Horas trabalhadas: ${formatMinutesToHoursLabel(params.totalNetMinutes)}\n` +
        `Ausências (-): -${formatMinutesToHoursLabel(absenceMinutes)}\n` +
        `Total líquido: ${formatSignedMinutesToHoursLabel(netMinutes)}\n`
      : `Total de horas trabalhadas: ${formatMinutesToHoursLabel(params.totalNetMinutes)}\n`;
  const valueLine =
    params.includeValues && typeof netValue === "number"
      ? absenceValue > 0
        ? `Valor total líquido: ${formatCurrencyBrl(netValue)}\n`
        : `Valor total: ${formatCurrencyBrl(netValue)}\n`
      : "";
  const countLabel =
    params.totalEntries === 1 ? "1 registro" : `${params.totalEntries} registros`;

  const body =
    `Olá,\n\n` +
    `Segue em anexo o relatório do Diário de Trabalho referente ao período ${period}.\n\n` +
    `${profLine}` +
    `${workLine}` +
    `Registros: ${countLabel}\n` +
    `${hoursBlock}` +
    `${valueLine}\n` +
    `Atenciosamente,\n` +
    `${COMMERCIAL_COMPANY_PROFILE.name}\n` +
    `Telefone: ${COMMERCIAL_COMPANY_PROFILE.phone}`;

  return { subject, body };
}

export function isValidEmailAddress(email: string): boolean {
  const trimmed = email.trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed);
}

export function buildWorkDiaryMailtoHref(params: {
  to: string;
  subject: string;
  body: string;
}): string {
  const to = encodeURIComponent(params.to.trim());
  const subject = encodeURIComponent(params.subject.trim());
  const body = encodeURIComponent(params.body.trim());
  return `mailto:${to}?subject=${subject}&body=${body}`;
}

export interface ValidatedSendWorkDiaryWhatsappInput {
  recipientPhoneE164: string;
  caption: string;
}

export function validateSendWorkDiaryWhatsappInput(
  input: unknown,
): ValidatedSendWorkDiaryWhatsappInput {
  if (!input || typeof input !== "object") {
    throw new WorkDiaryValidationError("Corpo da requisição inválido.");
  }

  const body = input as Record<string, unknown>;
  const fieldErrors: Record<string, string> = {};

  const phoneRaw = typeof body.phone === "string" ? body.phone.trim() : "";
  const recipientPhoneE164 = normalizePhoneBrE164(phoneRaw);
  if (!recipientPhoneE164) {
    fieldErrors.phone =
      "Informe um número de WhatsApp brasileiro válido com DDD.";
  }

  const caption =
    typeof body.caption === "string" ? body.caption.trim().slice(0, 1000) : "";

  if (Object.keys(fieldErrors).length > 0) {
    throw new WorkDiaryValidationError(
      Object.values(fieldErrors)[0] ?? "Revise os dados de envio.",
      fieldErrors,
    );
  }

  return {
    recipientPhoneE164: recipientPhoneE164!,
    caption,
  };
}

