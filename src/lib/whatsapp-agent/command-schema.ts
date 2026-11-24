import type { AgentCommandAction, ParsedAgentCommand } from "./types";

const SAO_PAULO_OFFSET = "-03:00";

export const AGENT_COMMAND_JSON_SCHEMA = {
  name: "gsi_whatsapp_agent_command",
  strict: true,
  schema: {
    type: "object",
    additionalProperties: false,
    properties: {
      action: {
        type: "string",
        enum: [
          "create_reminder",
          "create_note",
          "list_today_summary",
          "clarify",
          "unsupported",
        ],
      },
      title: { type: ["string", "null"] },
      description: { type: ["string", "null"] },
      dueDate: { type: ["string", "null"] },
      dueTime: { type: ["string", "null"] },
      clientQuery: { type: ["string", "null"] },
      noteText: { type: ["string", "null"] },
      noteSummary: { type: ["string", "null"] },
      missingFields: {
        type: "array",
        items: { type: "string" },
      },
      clarificationQuestion: { type: ["string", "null"] },
    },
    required: [
      "action",
      "title",
      "description",
      "dueDate",
      "dueTime",
      "clientQuery",
      "noteText",
      "noteSummary",
      "missingFields",
      "clarificationQuestion",
    ],
  },
} as const;

export function isValidIsoDateYmd(value: string | null | undefined): boolean {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function isValidTimeHHmm(value: string | null | undefined): boolean {
  if (!value || !/^\d{2}:\d{2}$/.test(value)) return false;
  const [h, m] = value.split(":").map(Number);
  return h >= 0 && h <= 23 && m >= 0 && m <= 59;
}

export function toSaoPauloDueAtIso(dueDate: string, dueTime: string): string {
  return new Date(`${dueDate}T${dueTime}:00${SAO_PAULO_OFFSET}`).toISOString();
}

export interface ValidatedCommandResult {
  command: ParsedAgentCommand;
  dueAtIso: string | null;
}

/**
 * Valida deterministicamente a saída da IA antes de qualquer gravação.
 * Nunca inventa data ou horário: se faltar algum campo obrigatório, força action = "clarify".
 */
export function validateAndNormalizeAgentCommand(
  raw: unknown,
): ValidatedCommandResult {
  const input = (raw && typeof raw === "object" ? raw : {}) as Record<
    string,
    unknown
  >;

  const rawAction = String(input.action ?? "unsupported").trim();
  const action: AgentCommandAction =
    rawAction === "create_reminder" ||
    rawAction === "create_note" ||
    rawAction === "list_today_summary" ||
    rawAction === "clarify"
      ? rawAction
      : "unsupported";

  const title =
    typeof input.title === "string" ? input.title.trim().slice(0, 140) || null : null;
  const description =
    typeof input.description === "string"
      ? input.description.trim().slice(0, 500) || null
      : null;
  const dueDate =
    typeof input.dueDate === "string" ? input.dueDate.trim() || null : null;
  const dueTime =
    typeof input.dueTime === "string" ? input.dueTime.trim() || null : null;
  const clientQuery =
    typeof input.clientQuery === "string"
      ? input.clientQuery.trim().slice(0, 100) || null
      : null;
  const noteText =
    typeof input.noteText === "string"
      ? input.noteText.trim().slice(0, 15000) || null
      : null;
  const noteSummary =
    typeof input.noteSummary === "string"
      ? input.noteSummary.trim().slice(0, 2000) || null
      : null;
  const clarificationQuestion =
    typeof input.clarificationQuestion === "string"
      ? input.clarificationQuestion.trim().slice(0, 280) || null
      : null;

  if (action === "list_today_summary") {
    return {
      command: {
        action: "list_today_summary",
        title: null,
        description: null,
        dueDate: null,
        dueTime: null,
        clientQuery: null,
        noteText: null,
        noteSummary: null,
        missingFields: [],
        clarificationQuestion: null,
      },
      dueAtIso: null,
    };
  }

  if (action === "unsupported") {
    return {
      command: {
        action: "unsupported",
        title: null,
        description: null,
        dueDate: null,
        dueTime: null,
        clientQuery: null,
        noteText: null,
        noteSummary: null,
        missingFields: [],
        clarificationQuestion:
          "Consigo registrar lembretes pessoais (com data e horário), notas vinculadas a um cliente ou consultar seu resumo do dia.",
      },
      dueAtIso: null,
    };
  }

  if (action === "create_note") {
    const noteMissing: string[] = [];
    if (!clientQuery || clientQuery.length < 2) noteMissing.push("clientQuery");
    if (!noteText || noteText.length < 5) noteMissing.push("noteText");

    if (noteMissing.length > 0) {
      const q = noteMissing.includes("clientQuery")
        ? "Para qual cliente devo vincular esta nota?"
        : "Qual conteúdo deseja registrar na nota do cliente?";
      return {
        command: {
          action: "clarify",
          title: null,
          description: null,
          dueDate: null,
          dueTime: null,
          clientQuery,
          noteText,
          noteSummary,
          missingFields: noteMissing,
          clarificationQuestion: clarificationQuestion || q,
        },
        dueAtIso: null,
      };
    }

    return {
      command: {
        action: "create_note",
        title: null,
        description: null,
        dueDate: null,
        dueTime: null,
        clientQuery,
        noteText,
        noteSummary,
        missingFields: [],
        clarificationQuestion: null,
      },
      dueAtIso: null,
    };
  }

  // Validação determinística para create_reminder ou clarify
  const missingFields: string[] = [];
  if (!title || title.length < 3) missingFields.push("title");
  if (!isValidIsoDateYmd(dueDate)) missingFields.push("dueDate");
  if (!isValidTimeHHmm(dueTime)) missingFields.push("dueTime");

  if (action === "clarify" || missingFields.length > 0) {
    const defaultQuestion = (() => {
      if (missingFields.includes("title")) {
        return "Qual é o assunto do lembrete que deseja registrar?";
      }
      if (missingFields.includes("dueDate") && missingFields.includes("dueTime")) {
        return `Para qual data e horário devo agendar o lembrete "${title}"?`;
      }
      if (missingFields.includes("dueDate")) {
        return `Para qual data devo agendar o lembrete "${title}"?`;
      }
      return `Para qual horário devo agendar o lembrete "${title}"?`;
    })();

    return {
      command: {
        action: "clarify",
        title,
        description,
        dueDate: isValidIsoDateYmd(dueDate) ? dueDate : null,
        dueTime: isValidTimeHHmm(dueTime) ? dueTime : null,
        clientQuery,
        noteText,
        noteSummary,
        missingFields,
        clarificationQuestion: clarificationQuestion || defaultQuestion,
      },
      dueAtIso: null,
    };
  }

  return {
    command: {
      action: "create_reminder",
      title,
      description,
      dueDate,
      dueTime,
      clientQuery,
      noteText: null,
      noteSummary: null,
      missingFields: [],
      clarificationQuestion: null,
    },
    dueAtIso: toSaoPauloDueAtIso(dueDate!, dueTime!),
  };
}

