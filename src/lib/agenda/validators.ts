import { AppError } from "@/lib/errors/app-error";
import { isValidUuid } from "@/lib/crm/types";
import { parseSaoPauloDateTimeToIso } from "@/lib/agenda/timezone";
import type { AppointmentKind, AppointmentStatus } from "@/lib/agenda/types";

export interface AppointmentFormInput {
  title?: unknown;
  kind?: unknown;
  clientId?: unknown;
  startsAt?: unknown;
  endsAt?: unknown;
  address?: unknown;
  description?: unknown;
  assigneeIds?: unknown;
  status?: unknown;
  cancelReason?: unknown;
}

export interface ValidatedAppointmentInput {
  title: string;
  kind: AppointmentKind;
  clientId: string | null;
  startsAt: string;
  endsAt: string | null;
  address: string | null;
  description: string | null;
  assigneeIds: string[];
  status: AppointmentStatus;
  cancelReason: string | null;
}

export class AgendaValidationError extends AppError {
  readonly fieldErrors: Record<string, string>;

  constructor(fieldErrors: Record<string, string>, message?: string) {
    const firstMsg =
      message ??
      Object.values(fieldErrors)[0] ??
      "Revise os campos do compromisso.";
    super("VALIDATION_ERROR", firstMsg);
    this.fieldErrors = fieldErrors;
  }
}

const VALID_KINDS: readonly AppointmentKind[] = [
  "visita",
  "instalacao",
  "manutencao",
  "reuniao",
  "outro",
];

const VALID_STATUSES: readonly AppointmentStatus[] = [
  "scheduled",
  "completed",
  "cancelled",
];

function cleanOptionalText(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLength);
}

export function validateAppointmentInput(
  input: AppointmentFormInput,
  options?: { isCreate?: boolean },
): ValidatedAppointmentInput {
  const errors: Record<string, string> = {};

  const title = typeof input.title === "string" ? input.title.trim() : "";
  if (title.length < 2) {
    errors.title = "Informe o título do compromisso (mínimo 2 caracteres).";
  } else if (title.length > 160) {
    errors.title = "Título muito longo (máximo 160 caracteres).";
  }

  const rawKind = typeof input.kind === "string" ? input.kind.trim() : "visita";
  const kind: AppointmentKind = VALID_KINDS.includes(rawKind as AppointmentKind)
    ? (rawKind as AppointmentKind)
    : "visita";
  if (
    typeof input.kind === "string" &&
    input.kind.trim() !== "" &&
    !VALID_KINDS.includes(input.kind.trim() as AppointmentKind)
  ) {
    errors.kind = "Tipo de compromisso inválido.";
  }

  let clientId: string | null = null;
  if (typeof input.clientId === "string" && input.clientId.trim() !== "") {
    const candidate = input.clientId.trim();
    if (!isValidUuid(candidate)) {
      errors.clientId = "Cliente selecionado inválido.";
    } else {
      clientId = candidate;
    }
  }

  const rawStartsAt =
    typeof input.startsAt === "string" ? input.startsAt.trim() : "";
  const startsAt = parseSaoPauloDateTimeToIso(rawStartsAt);
  if (!startsAt) {
    errors.startsAt = "Informe data e horário de início válidos.";
  }

  let endsAt: string | null = null;
  const rawEndsAt = typeof input.endsAt === "string" ? input.endsAt.trim() : "";
  if (rawEndsAt) {
    const parsedEnd = parseSaoPauloDateTimeToIso(rawEndsAt);
    if (!parsedEnd) {
      errors.endsAt = "Data e horário de término inválidos.";
    } else {
      endsAt = parsedEnd;
    }
  }

  if (startsAt && endsAt && new Date(endsAt).getTime() < new Date(startsAt).getTime()) {
    errors.endsAt = "O horário de término não pode ser anterior ao início.";
  }

  const address = cleanOptionalText(input.address, 300);
  const description = cleanOptionalText(input.description, 2000);

  const assigneeIds: string[] = [];
  if (Array.isArray(input.assigneeIds)) {
    const seen = new Set<string>();
    for (const rawId of input.assigneeIds) {
      if (typeof rawId !== "string") continue;
      const trimmed = rawId.trim();
      if (!trimmed) continue;
      if (!isValidUuid(trimmed)) {
        errors.assigneeIds = "Identificador de colaborador atribuído inválido.";
        break;
      }
      if (!seen.has(trimmed)) {
        seen.add(trimmed);
        assigneeIds.push(trimmed);
      }
    }
  } else if (input.assigneeIds !== undefined && input.assigneeIds !== null) {
    errors.assigneeIds = "Lista de colaboradores atribuídos inválida.";
  }

  const rawStatus =
    typeof input.status === "string" ? input.status.trim() : "scheduled";
  const status: AppointmentStatus = options?.isCreate
    ? "scheduled"
    : VALID_STATUSES.includes(rawStatus as AppointmentStatus)
      ? (rawStatus as AppointmentStatus)
      : "scheduled";

  if (
    !options?.isCreate &&
    typeof input.status === "string" &&
    input.status.trim() !== "" &&
    !VALID_STATUSES.includes(input.status.trim() as AppointmentStatus)
  ) {
    errors.status = "Status do compromisso inválido.";
  }

  const cancelReason =
    status === "cancelled" ? cleanOptionalText(input.cancelReason, 400) : null;

  if (Object.keys(errors).length > 0 || !startsAt) {
    throw new AgendaValidationError(errors);
  }

  return {
    title,
    kind,
    clientId,
    startsAt,
    endsAt,
    address,
    description,
    assigneeIds,
    status,
    cancelReason,
  };
}

