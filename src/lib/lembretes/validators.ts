import { AppError } from "@/lib/errors/app-error";
import { parseSaoPauloDateTimeToIso } from "@/lib/agenda/timezone";
import { isValidUuid } from "@/lib/crm/types";
import type { ReminderStatus } from "@/lib/lembretes/types";

export class LembreteValidationError extends AppError {
  readonly fieldErrors: Record<string, string>;

  constructor(message: string, fieldErrors: Record<string, string> = {}) {
    super("VALIDATION_ERROR", message);
    this.name = "LembreteValidationError";
    this.fieldErrors = fieldErrors;
  }
}

export interface ValidatedReminderInput {
  title: string;
  description: string | null;
  dueAtIso: string;
  clientId: string | null;
}

export interface ValidatedPreferencesInput {
  dailySummaryEnabled: boolean;
  dailySummaryTime: string;
  quoteRemindersEnabled: boolean;
  whatsappNotificationsEnabled: boolean;
  reminderLeadMinutes: number;
}

export const DEFAULT_REMINDER_LEAD_MINUTES = 30;
export const MAX_REMINDER_LEAD_MINUTES = 1440;

export function validateReminderInput(raw: unknown): ValidatedReminderInput {
  if (!raw || typeof raw !== "object") {
    throw new LembreteValidationError("Corpo da requisição inválido.");
  }

  const body = raw as Record<string, unknown>;
  const fieldErrors: Record<string, string> = {};

  const title = typeof body.title === "string" ? body.title.trim() : "";
  if (title.length < 2) {
    fieldErrors.title = "Informe um título para o lembrete (mínimo 2 caracteres).";
  } else if (title.length > 180) {
    fieldErrors.title = "Título muito longo (máximo 180 caracteres).";
  }

  const rawDueAt = typeof body.dueAt === "string" ? body.dueAt.trim() : "";
  const dueAtIso = rawDueAt ? parseSaoPauloDateTimeToIso(rawDueAt) : null;
  if (!dueAtIso) {
    fieldErrors.dueAt =
      "Informe uma data e horário válidos para o lembrete.";
  }

  let clientId: string | null = null;
  if (typeof body.clientId === "string" && body.clientId.trim() !== "") {
    if (!isValidUuid(body.clientId.trim())) {
      fieldErrors.clientId = "Cliente selecionado inválido.";
    } else {
      clientId = body.clientId.trim();
    }
  }

  const rawDesc =
    typeof body.description === "string" ? body.description.trim() : "";
  const description = rawDesc ? rawDesc.slice(0, 2000) : null;

  if (Object.keys(fieldErrors).length > 0 || !dueAtIso) {
    throw new LembreteValidationError(
      Object.values(fieldErrors)[0] ?? "Revise os campos do lembrete.",
      fieldErrors,
    );
  }

  return {
    title,
    description,
    dueAtIso,
    clientId,
  };
}

export function validateReminderStatus(status: unknown): ReminderStatus {
  if (status !== "pending" && status !== "done" && status !== "cancelled") {
    throw new LembreteValidationError("Status do lembrete inválido.", {
      status: "Status inválido.",
    });
  }
  return status;
}

export function validatePreferencesInput(
  raw: unknown,
): ValidatedPreferencesInput {
  if (!raw || typeof raw !== "object") {
    throw new LembreteValidationError("Corpo da requisição inválido.");
  }

  const body = raw as Record<string, unknown>;
  const fieldErrors: Record<string, string> = {};

  const rawTime =
    typeof body.dailySummaryTime === "string"
      ? body.dailySummaryTime.trim()
      : "07:00";
  if (!/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(rawTime)) {
    fieldErrors.dailySummaryTime =
      "Informe o horário do resumo diário no formato HH:mm (ex.: 07:00).";
  }

  const rawLead =
    body.reminderLeadMinutes === undefined || body.reminderLeadMinutes === null
      ? DEFAULT_REMINDER_LEAD_MINUTES
      : Number(body.reminderLeadMinutes);
  if (
    !Number.isInteger(rawLead) ||
    rawLead < 0 ||
    rawLead > MAX_REMINDER_LEAD_MINUTES
  ) {
    fieldErrors.reminderLeadMinutes =
      "Informe a antecedência do aviso em minutos, entre 0 e 1440 (24 horas).";
  }

  if (Object.keys(fieldErrors).length > 0) {
    throw new LembreteValidationError(
      Object.values(fieldErrors)[0] ?? "Preferências inválidas.",
      fieldErrors,
    );
  }

  return {
    dailySummaryEnabled:
      body.dailySummaryEnabled === undefined
        ? true
        : Boolean(body.dailySummaryEnabled),
    dailySummaryTime: rawTime,
    quoteRemindersEnabled: Boolean(body.quoteRemindersEnabled),
    whatsappNotificationsEnabled:
      body.whatsappNotificationsEnabled === undefined
        ? true
        : Boolean(body.whatsappNotificationsEnabled),
    reminderLeadMinutes: rawLead,
  };
}

/**
 * Contrato determinístico reutilizado pela SPEC-08 (Agente WhatsApp):
 * valida campos essenciais sem inventar data/hora ausente.
 */
export function validateAgentReminderDraft(draft: {
  title?: string | null;
  dueAt?: string | null;
  description?: string | null;
  clientId?: string | null;
}):
  | { ok: true; data: ValidatedReminderInput }
  | { ok: false; missingFields: ("title" | "dueAt")[]; promptQuestion: string } {
  const missingFields: ("title" | "dueAt")[] = [];
  const title = draft.title?.trim() ?? "";
  const dueAtIso = draft.dueAt
    ? parseSaoPauloDateTimeToIso(draft.dueAt)
    : null;

  if (title.length < 2) missingFields.push("title");
  if (!dueAtIso) missingFields.push("dueAt");

  if (missingFields.length > 0 || !dueAtIso) {
    const promptQuestion =
      missingFields.length === 2
        ? "Qual assunto devo lembrar e para qual data e horário?"
        : missingFields[0] === "title"
          ? "Qual é o título ou assunto deste lembrete?"
          : "Para qual data e horário devo agendar este lembrete?";
    return { ok: false, missingFields, promptQuestion };
  }

  return {
    ok: true,
    data: {
      title,
      description: draft.description?.trim() || null,
      dueAtIso,
      clientId: draft.clientId?.trim() || null,
    },
  };
}
