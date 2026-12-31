export type EvolutionApiVersion = "v1" | "v2";

export type WebhookMessageKind = "text" | "audio" | "unsupported" | "ignored";

export type WebhookEventStatus =
  | "received"
  | "ignored_unauthorized"
  | "ignored_event"
  | "rate_limited"
  | "needs_clarification"
  | "processed"
  | "failed";

export type AgentCommandAction =
  | "create_reminder"
  | "create_note"
  | "list_today_summary"
  | "clarify"
  | "unsupported";

export interface ParsedAgentCommand {
  action: AgentCommandAction;
  title: string | null;
  description: string | null;
  dueDate: string | null; // YYYY-MM-DD (America/Sao_Paulo)
  dueTime: string | null; // HH:mm (America/Sao_Paulo)
  clientQuery: string | null;
  noteText: string | null;
  noteSummary: string | null;
  missingFields: string[];
  clarificationQuestion: string | null;
}

export interface WhatsappAuthorizationView {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  phoneE164: string;
  phoneMasked: string;
  label: string;
  isActive: boolean;
  receivesFinancialAlerts: boolean;
  receivesTaskAlerts: boolean;
  receivesServiceNoteAlerts: boolean;
  userStatus: string;
  hasFinanceiroView: boolean;
  hasTarefasView: boolean;
  hasAnotacoesServicosView: boolean;
  verifiedAt: string | null;
  updatedAt: string;
}

export interface WebhookTechnicalLogView {
  id: string;
  externalEventId: string;
  eventType: string;
  instanceName: string;
  senderPhoneMasked: string;
  authorizedUserName: string | null;
  messageKind: WebhookMessageKind;
  status: WebhookEventStatus;
  sanitizedError: string | null;
  relatedEntityType: string | null;
  relatedEntityId: string | null;
  attempts: number;
  receivedAt: string;
  processedAt: string | null;
  expiresAt: string;
}

export interface OutboxQueueSummaryItem {
  id: string;
  eventType: string;
  entityType: string;
  recipientName: string;
  recipientPhoneMasked: string | null;
  status: "pending" | "sent" | "failed" | "skipped_no_phone" | "cancelled";
  attempts: number;
  lastError: string | null;
  scheduledFor: string;
  nextRetryAt: string | null;
  sentAt: string | null;
}

