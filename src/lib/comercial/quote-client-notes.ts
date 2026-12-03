import type { ClientNoteView } from "@/lib/notas/types";

export const QUOTE_NOTES_MAX_LENGTH = 4000;

export interface ResolvedClientNoteContent {
  text: string;
  origin: "summary" | "transcription";
}

function normalizeSearchText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/**
 * Resolve o texto da nota do cliente a ser inserido nas observações do orçamento:
 * prioriza sempre o Resumo da IA; quando vazio, faz fallback para a Transcrição integral.
 */
export function resolveClientNoteContent(
  note: Pick<ClientNoteView, "summaryText" | "transcriptionText">,
): ResolvedClientNoteContent {
  const summary = note.summaryText.trim();
  if (summary.length > 0) {
    return { text: summary, origin: "summary" };
  }
  return {
    text: note.transcriptionText.trim(),
    origin: "transcription",
  };
}

/**
 * Acrescenta o conteúdo da nota ao final das observações existentes,
 * separado por uma linha em branco quando já houver texto preenchido.
 */
export function appendNoteContentToQuoteNotes(
  currentNotes: string,
  noteContent: string,
): string {
  const content = noteContent.trim();
  if (!content) {
    return currentNotes;
  }
  const existing = currentNotes.trimEnd();
  if (!existing.trim()) {
    return content;
  }
  return `${existing}\n\n${content}`;
}

/**
 * Gera uma prévia curta de uma linha do conteúdo efetivo da nota (Resumo ou Transcrição).
 */
export function buildClientNotePreview(
  note: Pick<ClientNoteView, "summaryText" | "transcriptionText">,
  maxLength = 120,
): string {
  const { text } = resolveClientNoteContent(note);
  const singleLine = text.replace(/\s+/g, " ").trim();
  if (!singleLine) return "";
  if (singleLine.length <= maxLength) return singleLine;
  return `${singleLine.slice(0, Math.max(1, maxLength - 3)).trimEnd()}...`;
}

/**
 * Filtra notas salvas do cliente por título, conteúdo ou autor sem depender de acentos.
 */
export function filterClientNotesForPicker(
  notes: ClientNoteView[],
  query: string,
): ClientNoteView[] {
  const normalizedQuery = normalizeSearchText(query);
  if (!normalizedQuery) return notes;

  return notes.filter((note) => {
    const { text } = resolveClientNoteContent(note);
    const haystack = normalizeSearchText(
      `${note.title} ${text} ${note.authorName}`,
    );
    return haystack.includes(normalizedQuery);
  });
}

