export type AppointmentKind =
  | "visita"
  | "instalacao"
  | "manutencao"
  | "reuniao"
  | "outro";

export type AppointmentStatus = "scheduled" | "completed" | "cancelled";

export type CalendarViewMode = "day" | "week" | "month";

export type AgendaScopeFilter = "mine" | "team";

export type OutboxStatus =
  | "pending"
  | "sent"
  | "failed"
  | "skipped_no_phone"
  | "cancelled";

export type AppointmentAuthorizationScope =
  | "admin_team"
  | "creator"
  | "assignee"
  | "system";

export type AppointmentHistoryEventType =
  | "created"
  | "updated"
  | "assignees_changed"
  | "cancelled"
  | "reopened"
  | "completed"
  | "notification_queued";

export const APPOINTMENT_KIND_LABELS: Record<AppointmentKind, string> = {
  visita: "Visita técnica",
  instalacao: "Instalação",
  manutencao: "Manutenção",
  reuniao: "Reunião comercial",
  outro: "Outro",
};

export const APPOINTMENT_STATUS_LABELS: Record<AppointmentStatus, string> = {
  scheduled: "Agendado",
  completed: "Concluído",
  cancelled: "Cancelado",
};

export const OUTBOX_STATUS_LABELS: Record<OutboxStatus, string> = {
  pending: "Na fila (SPEC-08)",
  sent: "Enviado",
  failed: "Falha técnica",
  skipped_no_phone: "Sem telefone",
  cancelled: "Cancelado",
};

export const AUTHORIZATION_SCOPE_LABELS: Record<
  AppointmentAuthorizationScope,
  string
> = {
  admin_team: "Administração da equipe",
  creator: "Criador do compromisso",
  assignee: "Colaborador atribuído",
  system: "Sistema",
};

export const HISTORY_EVENT_LABELS: Record<
  AppointmentHistoryEventType,
  string
> = {
  created: "Criado",
  updated: "Atualizado",
  assignees_changed: "Equipe alterada",
  cancelled: "Cancelado",
  reopened: "Reaberto",
  completed: "Concluído",
  notification_queued: "Aviso registrado",
};

export interface AgendaMemberOption {
  userId: string;
  name: string;
  role: "administrador" | "usuario";
  status: "pending" | "active" | "disabled";
  hasPhone: boolean;
}

export interface AgendaClientOption {
  id: string;
  kind: "pf" | "pj";
  displayName: string;
  legalName: string | null;
  contactName: string;
  addressSummary: string | null;
  city: string | null;
  state: string | null;
}

export interface AppointmentAssigneeView {
  userId: string;
  name: string;
  role: string;
  status: string;
  hasPhone: boolean;
}

export interface AppointmentOutboxSummary {
  total: number;
  pending: number;
  sent: number;
  failed: number;
  skippedNoPhone: number;
}

export interface AppointmentOutboxItemView {
  id: string;
  eventType: string;
  recipientUserId: string | null;
  recipientName: string;
  phoneMasked: string | null;
  status: OutboxStatus;
  lastError: string | null;
  messageText: string;
  createdAt: string;
  sentAt: string | null;
}

export interface AppointmentHistoryView {
  id: string;
  actorId: string | null;
  actorName: string;
  eventType: AppointmentHistoryEventType;
  authorizationScope: AppointmentAuthorizationScope;
  summary: string;
  changes: Record<string, unknown>;
  createdAt: string;
}

export interface AppointmentView {
  id: string;
  organizationId: string;
  clientId: string | null;
  clientName: string | null;
  clientContactName: string | null;
  title: string;
  kind: AppointmentKind;
  startsAt: string;
  endsAt: string | null;
  address: string | null;
  description: string | null;
  creatorId: string | null;
  creatorName: string;
  status: AppointmentStatus;
  cancelledAt: string | null;
  cancelReason: string | null;
  createdAt: string;
  updatedAt: string;
  assignees: AppointmentAssigneeView[];
  outboxSummary: AppointmentOutboxSummary;
  canEdit: boolean;
  canManageTeamAndCancel: boolean;
  canDelete: boolean;
}

export interface AppointmentDetailView extends AppointmentView {
  history: AppointmentHistoryView[];
  outbox: AppointmentOutboxItemView[];
}

export interface AgendaListResponse {
  items: AppointmentView[];
  members: AgendaMemberOption[];
  rangeStart: string;
  rangeEnd: string;
  summary: {
    total: number;
    scheduled: number;
    completed: number;
    cancelled: number;
    pendingNotices: number;
    noPhoneNotices: number;
  };
}

