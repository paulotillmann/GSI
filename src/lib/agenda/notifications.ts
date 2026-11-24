import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/types/database";
import { APP_TIMEZONE } from "@/lib/format/br";
import {
  APPOINTMENT_KIND_LABELS,
  type AppointmentKind,
  type AppointmentStatus,
} from "@/lib/agenda/types";

export type AppointmentNotificationEventType =
  | "appointment_assigned"
  | "appointment_updated"
  | "appointment_cancelled";

export interface InformativePayloadSource {
  appointmentId: string;
  title: string;
  kind: AppointmentKind;
  clientId: string | null;
  clientName: string | null;
  startsAt: string;
  endsAt: string | null;
  address: string | null;
  description: string | null;
  status: AppointmentStatus;
  cancelReason?: string | null;
}

export interface PlannedOutboxEntry {
  recipient_user_id: string;
  event_type: AppointmentNotificationEventType;
  dedupe_key: string;
  payload_hash: string;
  message_text: string;
  metadata: Record<string, unknown>;
}

export interface OutboxEnqueueResult {
  queuedCount: number;
  skippedNoPhoneCount: number;
  dedupedCount: number;
}

/**
 * Interface isolada de disparo para conexão posterior na SPEC-08 (Evolution API).
 * Na SPEC-04 o adaptador padrão apenas persiste na tabela notification_outbox sem simular envio real.
 */
export interface WhatsAppOutboxAdapter {
  enqueueBatch(
    supabase: SupabaseClient<Database>,
    appointmentId: string,
    entries: PlannedOutboxEntry[],
  ): Promise<OutboxEnqueueResult>;
}

const dateFormatter = new Intl.DateTimeFormat("pt-BR", {
  timeZone: APP_TIMEZONE,
  weekday: "short",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

const timeFormatter = new Intl.DateTimeFormat("pt-BR", {
  timeZone: APP_TIMEZONE,
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function formatIsoToBrDate(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dateFormatter.format(dt);
}

function formatIsoToBrTime(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  return timeFormatter.format(dt);
}

/**
 * Hash determinístico apenas dos campos informativos relevantes para o técnico.
 * Permite evitar avisos duplicados quando uma edição não altera dados visíveis da visita.
 */
export function computeAppointmentPayloadHash(
  source: InformativePayloadSource,
): string {
  const canonical = {
    title: source.title.trim(),
    kind: source.kind,
    clientId: source.clientId ?? null,
    clientName: source.clientName?.trim() ?? null,
    startsAt: new Date(source.startsAt).toISOString(),
    endsAt: source.endsAt ? new Date(source.endsAt).toISOString() : null,
    address: source.address?.trim() ?? null,
    description: source.description?.trim() ?? null,
    status: source.status,
    cancelReason:
      source.status === "cancelled" ? source.cancelReason?.trim() ?? null : null,
  };
  return createHash("sha256")
    .update(JSON.stringify(canonical))
    .digest("hex")
    .slice(0, 24);
}

/**
 * Monta mensagem WhatsApp estritamente INFORMATIVA para técnico/colaborador.
 * Regra SPEC-04: técnico não confirma por mensagem; aviso explícito de não confirmação.
 */
export function buildInformativeAppointmentMessage(params: {
  eventType: AppointmentNotificationEventType;
  recipientName: string;
  source: InformativePayloadSource;
}): string {
  const { eventType, recipientName, source } = params;
  const headerByEvent: Record<AppointmentNotificationEventType, string> = {
    appointment_assigned: "Agenda GSI — Novo compromisso atribuído",
    appointment_updated: "Agenda GSI — Atualização de compromisso",
    appointment_cancelled: "Agenda GSI — Compromisso cancelado",
  };

  const kindLabel = APPOINTMENT_KIND_LABELS[source.kind] ?? "Compromisso";
  const dateLabel = formatIsoToBrDate(source.startsAt);
  const startTime = formatIsoToBrTime(source.startsAt);
  const endTime = source.endsAt ? formatIsoToBrTime(source.endsAt) : "";
  const timeWindow = endTime ? `${startTime} às ${endTime}` : startTime;

  const lines: string[] = [
    `*${headerByEvent[eventType]}*`,
    `Olá, ${recipientName}.`,
    `• Atividade: ${source.title} (${kindLabel})`,
    `• Cliente: ${source.clientName?.trim() || "Não vinculado"}`,
    `• Data: ${dateLabel}`,
    `• Horário: ${timeWindow} (horário de Brasília)`,
    `• Endereço/Local: ${source.address?.trim() || "Não informado"}`,
    `• Descrição: ${source.description?.trim() || "Sem observações adicionais"}`,
  ];

  if (eventType === "appointment_cancelled" && source.cancelReason?.trim()) {
    lines.push(`• Motivo do cancelamento: ${source.cancelReason.trim()}`);
  }

  lines.push(
    "Aviso informativo da agenda. Não é necessário responder para confirmar.",
  );

  return lines.join("\n");
}

/**
 * Planeja registros de outbox garantindo:
 * 1) Novos atribuídos recebem `appointment_assigned`;
 * 2) Cancelamento notifica atribuídos com `appointment_cancelled`;
 * 3) Edições só notificam atribuídos já existentes se `payloadHash` realmente mudou.
 */
export function planAppointmentOutboxNotifications(params: {
  eventMode: "create" | "update";
  previousAssigneeIds: string[];
  nextAssigneeIds: string[];
  previousPayloadHash: string | null;
  nextSource: InformativePayloadSource;
  memberNamesById: Map<string, string>;
}): { nextPayloadHash: string; entries: PlannedOutboxEntry[] } {
  const {
    eventMode,
    previousAssigneeIds,
    nextAssigneeIds,
    previousPayloadHash,
    nextSource,
    memberNamesById,
  } = params;

  const nextPayloadHash = computeAppointmentPayloadHash(nextSource);
  const entries: PlannedOutboxEntry[] = [];
  const prevSet = new Set(previousAssigneeIds);
  const uniqueNext = Array.from(new Set(nextAssigneeIds));

  if (nextSource.status === "cancelled") {
    if (eventMode === "update" && previousPayloadHash !== nextPayloadHash) {
      for (const userId of uniqueNext) {
        const recipientName = memberNamesById.get(userId) ?? "Colaborador";
        entries.push({
          recipient_user_id: userId,
          event_type: "appointment_cancelled",
          dedupe_key: `appt:${nextSource.appointmentId}:u:${userId}:cancel:${nextPayloadHash}`,
          payload_hash: nextPayloadHash,
          message_text: buildInformativeAppointmentMessage({
            eventType: "appointment_cancelled",
            recipientName,
            source: nextSource,
          }),
          metadata: {
            kind: nextSource.kind,
            client_id: nextSource.clientId,
            informative_only: true,
          },
        });
      }
    }
    return { nextPayloadHash, entries };
  }

  // Status scheduled (ou completed sem cancelamento):
  if (nextSource.status === "completed") {
    return { nextPayloadHash, entries };
  }

  for (const userId of uniqueNext) {
    const recipientName = memberNamesById.get(userId) ?? "Colaborador";
    const isNewAssignee = eventMode === "create" || !prevSet.has(userId);

    if (isNewAssignee) {
      entries.push({
        recipient_user_id: userId,
        event_type: "appointment_assigned",
        dedupe_key: `appt:${nextSource.appointmentId}:u:${userId}:assign:${nextPayloadHash}`,
        payload_hash: nextPayloadHash,
        message_text: buildInformativeAppointmentMessage({
          eventType: "appointment_assigned",
          recipientName,
          source: nextSource,
        }),
        metadata: {
          kind: nextSource.kind,
          client_id: nextSource.clientId,
          informative_only: true,
        },
      });
      continue;
    }

    if (previousPayloadHash !== nextPayloadHash) {
      entries.push({
        recipient_user_id: userId,
        event_type: "appointment_updated",
        dedupe_key: `appt:${nextSource.appointmentId}:u:${userId}:upd:${nextPayloadHash}`,
        payload_hash: nextPayloadHash,
        message_text: buildInformativeAppointmentMessage({
          eventType: "appointment_updated",
          recipientName,
          source: nextSource,
        }),
        metadata: {
          kind: nextSource.kind,
          client_id: nextSource.clientId,
          informative_only: true,
        },
      });
    }
  }

  return { nextPayloadHash, entries };
}

export const queuedSpec04OutboxAdapter: WhatsAppOutboxAdapter = {
  async enqueueBatch(supabase, appointmentId, entries) {
    if (entries.length === 0) {
      return { queuedCount: 0, skippedNoPhoneCount: 0, dedupedCount: 0 };
    }

    const { data, error } = await supabase.rpc(
      "enqueue_appointment_outbox_batch",
      {
        p_appointment_id: appointmentId,
        p_entries: entries as unknown as Json,
      },
    );

    if (error || !data || typeof data !== "object" || Array.isArray(data)) {
      throw new Error(
        error?.message ?? "Falha ao registrar avisos na fila notification_outbox.",
      );
    }

    const raw = data as Record<string, unknown>;
    return {
      queuedCount: Number(raw.queuedCount ?? 0),
      skippedNoPhoneCount: Number(raw.skippedNoPhoneCount ?? 0),
      dedupedCount: Number(raw.dedupedCount ?? 0),
    };
  },
};

