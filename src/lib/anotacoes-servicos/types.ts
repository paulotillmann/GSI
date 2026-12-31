export type ServiceNoteFilter = "all" | "completed";

/**
 * Representação da anotação de serviço na interface.
 * Datas e horários não são exibidos na tela de Anotações de Serviços.
 */
export interface ServiceNoteItemView {
  id: string;
  description: string;
  isCompleted: boolean;
}

export interface ServiceNotesCounts {
  all: number;
  completed: number;
  pendingAlert: number;
}

export interface ServiceNotesDashboardData {
  items: ServiceNoteItemView[];
  counts: ServiceNotesCounts;
  eligibleRecipientsCount: number | null;
}

export interface ServiceNoteDispatchResult {
  dateKey: string;
  pendingItemsCount: number;
  totalRecipients: number;
  queued: number;
  deduped: number;
  processed: number;
  sent: number;
  failed: number;
  skippedNotConfigured: number;
  skippedEmpty: number;
}
