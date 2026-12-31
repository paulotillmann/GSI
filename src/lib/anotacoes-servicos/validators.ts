import type { ServiceNoteFilter, ServiceNoteItemView } from "./types";

export const SERVICE_NOTE_DESCRIPTION_MAX_LENGTH = 2000;

export class ServiceNoteValidationError extends Error {
  readonly code = "VALIDATION_ERROR";
  readonly fieldErrors: Record<string, string>;

  constructor(message: string, fieldErrors: Record<string, string> = {}) {
    super(message);
    this.name = "ServiceNoteValidationError";
    this.fieldErrors = fieldErrors;
  }
}

export interface CreateServiceNoteInput {
  description: string;
  isCompleted: boolean;
}

export interface UpdateServiceNoteInput {
  description?: string;
  isCompleted?: boolean;
}

export function validateServiceNoteFilter(raw: unknown): ServiceNoteFilter {
  if (raw === "completed") return "completed";
  return "all";
}

export function validateCreateServiceNoteInput(
  raw: unknown,
): CreateServiceNoteInput {
  const body = (raw && typeof raw === "object" ? raw : {}) as Record<
    string,
    unknown
  >;
  const description = String(body.description ?? "").trim();

  if (!description) {
    throw new ServiceNoteValidationError("Informe a descrição do serviço.", {
      description: "Informe a descrição do serviço.",
    });
  }
  if (description.length > SERVICE_NOTE_DESCRIPTION_MAX_LENGTH) {
    const msg = `O descritivo deve ter no máximo ${SERVICE_NOTE_DESCRIPTION_MAX_LENGTH} caracteres.`;
    throw new ServiceNoteValidationError(msg, { description: msg });
  }

  return {
    description,
    isCompleted: Boolean(body.isCompleted),
  };
}

export function validateUpdateServiceNoteInput(
  raw: unknown,
): UpdateServiceNoteInput {
  const body = (raw && typeof raw === "object" ? raw : {}) as Record<
    string,
    unknown
  >;
  const patch: UpdateServiceNoteInput = {};

  if (body.description !== undefined) {
    const description = String(body.description ?? "").trim();
    if (!description) {
      throw new ServiceNoteValidationError("Informe a descrição do serviço.", {
        description: "Informe a descrição do serviço.",
      });
    }
    if (description.length > SERVICE_NOTE_DESCRIPTION_MAX_LENGTH) {
      const msg = `O descritivo deve ter no máximo ${SERVICE_NOTE_DESCRIPTION_MAX_LENGTH} caracteres.`;
      throw new ServiceNoteValidationError(msg, { description: msg });
    }
    patch.description = description;
  }

  if (body.isCompleted !== undefined) {
    if (typeof body.isCompleted !== "boolean") {
      throw new ServiceNoteValidationError(
        "Valor inválido para serviço concluído.",
        { isCompleted: "Informe um valor booleano." },
      );
    }
    patch.isCompleted = body.isCompleted;
  }

  if (patch.description === undefined && patch.isCompleted === undefined) {
    throw new ServiceNoteValidationError(
      "Informe ao menos um campo para atualizar.",
    );
  }

  return patch;
}

/**
 * Uma anotação de serviço é formatada com tachado imediatamente quando concluída.
 */
export function isServiceNoteStrikethrough(
  item: Pick<ServiceNoteItemView, "isCompleted">,
): boolean {
  return item.isCompleted;
}

/**
 * Filtros: Todas e Concluídas.
 */
export function matchesServiceNoteFilter(
  item: Pick<ServiceNoteItemView, "isCompleted">,
  filter: ServiceNoteFilter,
): boolean {
  if (filter === "completed") return item.isCompleted;
  return true;
}

/**
 * Acrescenta o texto transcrito ao conteúdo atual do campo sem perder o que já foi digitado.
 */
export function appendTranscribedText(
  currentText: string,
  transcribedText: string,
): string {
  const cleanTranscribed = transcribedText.trim();
  if (!cleanTranscribed) return currentText;
  if (!currentText.trim()) return cleanTranscribed;
  return `${currentText.trimEnd()}\n${cleanTranscribed}`;
}
