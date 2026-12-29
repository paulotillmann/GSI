import type { TaskFilter, TaskItemView } from "./types";

export const TASK_DESCRIPTION_MAX_LENGTH = 2000;

export class TaskValidationError extends Error {
  readonly code = "VALIDATION_ERROR";
  readonly fieldErrors: Record<string, string>;

  constructor(message: string, fieldErrors: Record<string, string> = {}) {
    super(message);
    this.name = "TaskValidationError";
    this.fieldErrors = fieldErrors;
  }
}

export interface CreateTaskInput {
  description: string;
  isCompleted: boolean;
  isSent: boolean;
}

export interface UpdateTaskInput {
  description?: string;
  isCompleted?: boolean;
  isSent?: boolean;
}

export function validateTaskFilter(raw: unknown): TaskFilter {
  if (raw === "completed") return "completed";
  if (raw === "sent") return "sent";
  return "all";
}

export function validateCreateTaskInput(raw: unknown): CreateTaskInput {
  const body = (raw && typeof raw === "object" ? raw : {}) as Record<
    string,
    unknown
  >;
  const description = String(body.description ?? "").trim();

  if (!description) {
    throw new TaskValidationError("Informe a descrição da tarefa.", {
      description: "Informe a descrição da tarefa.",
    });
  }
  if (description.length > TASK_DESCRIPTION_MAX_LENGTH) {
    const msg = `A tarefa deve ter no máximo ${TASK_DESCRIPTION_MAX_LENGTH} caracteres.`;
    throw new TaskValidationError(msg, { description: msg });
  }

  return {
    description,
    isCompleted: Boolean(body.isCompleted),
    isSent: Boolean(body.isSent),
  };
}

export function validateUpdateTaskInput(raw: unknown): UpdateTaskInput {
  const body = (raw && typeof raw === "object" ? raw : {}) as Record<
    string,
    unknown
  >;
  const patch: UpdateTaskInput = {};

  if (body.description !== undefined) {
    const description = String(body.description ?? "").trim();
    if (!description) {
      throw new TaskValidationError("Informe a descrição da tarefa.", {
        description: "Informe a descrição da tarefa.",
      });
    }
    if (description.length > TASK_DESCRIPTION_MAX_LENGTH) {
      const msg = `A tarefa deve ter no máximo ${TASK_DESCRIPTION_MAX_LENGTH} caracteres.`;
      throw new TaskValidationError(msg, { description: msg });
    }
    patch.description = description;
  }

  if (body.isCompleted !== undefined) {
    if (typeof body.isCompleted !== "boolean") {
      throw new TaskValidationError("Valor inválido para tarefa concluída.", {
        isCompleted: "Informe um valor booleano.",
      });
    }
    patch.isCompleted = body.isCompleted;
  }

  if (body.isSent !== undefined) {
    if (typeof body.isSent !== "boolean") {
      throw new TaskValidationError("Valor inválido para tarefa enviada.", {
        isSent: "Informe um valor booleano.",
      });
    }
    patch.isSent = body.isSent;
  }

  if (
    patch.description === undefined &&
    patch.isCompleted === undefined &&
    patch.isSent === undefined
  ) {
    throw new TaskValidationError("Informe ao menos um campo para atualizar.");
  }

  return patch;
}

/**
 * Uma tarefa é formatada com tachado apenas quando concluída E enviada.
 */
export function isTaskStrikethrough(
  task: Pick<TaskItemView, "isCompleted" | "isSent">,
): boolean {
  return task.isCompleted && task.isSent;
}

/**
 * Filtros: Todas, Concluídas, Enviadas.
 * Uma tarefa com ambos os checks aparece em Concluídas e em Enviadas.
 */
export function matchesTaskFilter(
  task: Pick<TaskItemView, "isCompleted" | "isSent">,
  filter: TaskFilter,
): boolean {
  if (filter === "completed") return task.isCompleted;
  if (filter === "sent") return task.isSent;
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
