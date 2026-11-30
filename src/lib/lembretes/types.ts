export type ReminderSourceType =
  | "manual"
  | "appointment"
  | "crm_next_contact"
  | "quote"
  | "agent_whatsapp";

export type ReminderStatus = "pending" | "done" | "cancelled";
export type ReminderOrigin = "web" | "system" | "whatsapp_agent";

export const REMINDER_SOURCE_LABELS: Record<ReminderSourceType, string> = {
  manual: "Manual",
  appointment: "Agenda (Obrigatório)",
  crm_next_contact: "Próximo Contato CRM",
  quote: "Orçamento Enviado",
  agent_whatsapp: "Agente WhatsApp",
};

export const REMINDER_STATUS_LABELS: Record<ReminderStatus, string> = {
  pending: "Pendente",
  done: "Concluído",
  cancelled: "Cancelado",
};

export const REMINDER_ORIGIN_LABELS: Record<ReminderOrigin, string> = {
  web: "Web",
  system: "Automático",
  whatsapp_agent: "Agente WhatsApp",
};

export interface ReminderView {
  id: string;
  organizationId: string;
  ownerUserId: string;
  clientId: string | null;
  clientName: string | null;
  sourceType: ReminderSourceType;
  sourceId: string | null;
  title: string;
  description: string | null;
  dueAt: string;
  dueDateKey: string;
  isOverdue: boolean;
  isDueToday: boolean;
  status: ReminderStatus;
  origin: ReminderOrigin;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface NotificationPreferencesView {
  userId: string;
  organizationId: string;
  dailySummaryEnabled: boolean;
  dailySummaryTime: string;
  timezone: string;
  quoteRemindersEnabled: boolean;
  whatsappNotificationsEnabled: boolean;
  /** Antecedência do aviso no WhatsApp para lembretes e compromissos (minutos). */
  reminderLeadMinutes: number;
  updatedAt: string | null;
}

export interface DailySummaryAppointmentItem {
  id: string;
  title: string;
  startsAt: string;
  timeLabel: string;
  clientName: string | null;
}

export interface DailySummaryCrmContactItem {
  interactionId: string;
  clientId: string;
  clientName: string;
  nextContactAt: string;
  summary: string;
  isOverdue: boolean;
}

export interface DailySummaryQuoteItem {
  quoteId: string;
  documentCode: string;
  clientName: string;
  validUntil: string;
  total: number;
  isExpired: boolean;
}

export interface DailySummaryPersonalReminderItem {
  id: string;
  title: string;
  dueAt: string;
  sourceType: ReminderSourceType;
  clientName: string | null;
  isOverdue: boolean;
}

export interface DailySummaryPreview {
  dateKey: string;
  scheduledTime: string;
  timezone: string;
  ownerUserId: string;
  ownerName: string;
  appointments: DailySummaryAppointmentItem[];
  crmNextContacts: DailySummaryCrmContactItem[];
  pendingQuotes: DailySummaryQuoteItem[];
  personalReminders: DailySummaryPersonalReminderItem[];
  formattedMessage: string;
  payloadHash: string;
  dedupeKey: string;
}

export interface ReminderOutboxItemView {
  id: string;
  entityType: string;
  entityId: string;
  eventType: string;
  recipientPhone: string | null;
  status: "pending" | "sent" | "failed" | "skipped_no_phone" | "cancelled";
  lastError: string | null;
  messageText: string;
  scheduledFor: string;
  sentAt: string | null;
  createdAt: string;
}

export interface RemindersSummaryCounts {
  pending: number;
  overdue: number;
  today: number;
  done: number;
  cancelled: number;
}

export interface ListRemindersFilter {
  status?: ReminderStatus | "all";
  sourceType?: ReminderSourceType | "all";
  search?: string;
}

export interface LembretesDashboardData {
  reminders: ReminderView[];
  counts: RemindersSummaryCounts;
  preferences: NotificationPreferencesView;
  summaryPreview: DailySummaryPreview;
  outboxItems: ReminderOutboxItemView[];
  evolutionActive: boolean;
  hasOwnerPhone: boolean;
}
