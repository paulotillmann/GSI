import { AppError } from "@/lib/errors/app-error";
import { isValidUuid } from "@/lib/crm/types";
import type { ClientNoteSource } from "./types";

export const NOTE_TITLE_MAX_LENGTH = 160;

export interface ValidatedCreateNoteInput {
  clientId: string;
  title: string;
  transcriptionText: string;
  summaryText: string;
  source: ClientNoteSource;
}

export interface ValidatedUpdateNoteInput {
  clientId?: string;
  title?: string;
  transcriptionText?: string;
  summaryText?: string;
}

/**
 * Gera um título padrão a partir do início de um texto (ex.: notas vindas do WhatsApp).
 */
export function buildNoteTitlePrefix(
  text: string,
  maxLength = 80,
  fallback = "Nota do cliente",
): string {
  const normalized = String(text ?? "")
    .replace(/\s+/g, " ")
    .trim();
  if (!normalized) return fallback;
  if (normalized.length <= maxLength) return normalized;
  return `${normalized.slice(0, Math.max(1, maxLength - 3)).trimEnd()}...`;
}

export function validateCreateNoteInput(
  raw: unknown,
): ValidatedCreateNoteInput {
  const input = (raw && typeof raw === "object" ? raw : {}) as Record<
    string,
    unknown
  >;

  const clientId = String(input.clientId ?? "").trim();
  if (!isValidUuid(clientId)) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Selecione um cliente válido antes de salvar a nota.",
    );
  }

  const title = String(input.title ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, NOTE_TITLE_MAX_LENGTH);
  if (!title) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Informe o título da nota antes de salvar.",
    );
  }

  const transcriptionText = String(input.transcriptionText ?? "")
    .trim()
    .slice(0, 20000);
  if (!transcriptionText) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Informe ou transcreva o texto integral da nota antes de salvar.",
    );
  }

  const summaryText = String(input.summaryText ?? "")
    .trim()
    .slice(0, 4000);

  const rawSource = String(input.source ?? "web").trim();
  const source: ClientNoteSource = rawSource === "whatsapp" ? "whatsapp" : "web";

  return {
    clientId,
    title,
    transcriptionText,
    summaryText,
    source,
  };
}

export function validateUpdateNoteInput(
  raw: unknown,
): ValidatedUpdateNoteInput {
  const input = (raw && typeof raw === "object" ? raw : {}) as Record<
    string,
    unknown
  >;

  const out: ValidatedUpdateNoteInput = {};

  if (input.clientId !== undefined) {
    const clientId = String(input.clientId ?? "").trim();
    if (!isValidUuid(clientId)) {
      throw new AppError("VALIDATION_ERROR", "Cliente selecionado inválido.");
    }
    out.clientId = clientId;
  }

  if (input.title !== undefined) {
    const title = String(input.title ?? "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, NOTE_TITLE_MAX_LENGTH);
    if (!title) {
      throw new AppError(
        "VALIDATION_ERROR",
        "O título da nota não pode ficar vazio.",
      );
    }
    out.title = title;
  }

  if (input.transcriptionText !== undefined) {
    const transcriptionText = String(input.transcriptionText ?? "")
      .trim()
      .slice(0, 20000);
    if (!transcriptionText) {
      throw new AppError(
        "VALIDATION_ERROR",
        "O texto integral da nota não pode ficar vazio.",
      );
    }
    out.transcriptionText = transcriptionText;
  }

  if (input.summaryText !== undefined) {
    out.summaryText = String(input.summaryText ?? "")
      .trim()
      .slice(0, 4000);
  }

  if (Object.keys(out).length === 0) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Informe ao menos um campo para atualizar a nota.",
    );
  }

  return out;
}

