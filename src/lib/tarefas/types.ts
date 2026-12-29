export type TaskFilter = "all" | "completed" | "sent";

/**
 * Representação da tarefa na interface.
 * Datas e horários não são exibidos na tela de Bloco de Tarefas.
 */
export interface TaskItemView {
  id: string;
  description: string;
  isCompleted: boolean;
  isSent: boolean;
}

export interface TasksCounts {
  all: number;
  completed: number;
  sent: number;
  pendingAlert: number;
}

export interface TasksDashboardData {
  items: TaskItemView[];
  counts: TasksCounts;
  eligibleRecipientsCount: number | null;
}

export interface TaskDispatchResult {
  dateKey: string;
  pendingTasksCount: number;
  totalRecipients: number;
  queued: number;
  deduped: number;
  processed: number;
  sent: number;
  failed: number;
  skippedNotConfigured: number;
  skippedEmpty: number;
}
