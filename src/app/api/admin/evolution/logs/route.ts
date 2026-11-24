import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getServerSessionContext } from "@/lib/auth/server-context";
import { AppError, toSafeErrorResponse } from "@/lib/errors/app-error";
import { maskWhatsappPhone } from "@/lib/whatsapp-agent/phone";
import type {
  OutboxQueueSummaryItem,
  WebhookTechnicalLogView,
} from "@/lib/whatsapp-agent/types";

export async function GET() {
  try {
    const ctx = await getServerSessionContext();
    if (!ctx) {
      throw new AppError("UNAUTHENTICATED");
    }
    if (ctx.status !== "active" || ctx.role !== "administrador") {
      throw new AppError(
        "FORBIDDEN",
        "Acesso restrito a administradores ativos.",
      );
    }

    const supabase = await createSupabaseServerClient();
    const [{ data: logs, error: logsErr }, { data: outbox, error: outboxErr }, { data: profiles }] =
      await Promise.all([
        supabase
          .from("whatsapp_webhook_events")
          .select(
            "id, external_event_id, event_type, instance_name, sender_phone_masked, authorized_user_id, message_kind, status, sanitized_error, related_entity_type, related_entity_id, attempts, received_at, processed_at, expires_at",
          )
          .eq("organization_id", ctx.organizationId)
          .order("received_at", { ascending: false })
          .limit(30),
        supabase
          .from("notification_outbox")
          .select(
            "id, event_type, entity_type, recipient_name, recipient_phone, status, attempts, last_error, scheduled_for, next_retry_at, sent_at",
          )
          .eq("organization_id", ctx.organizationId)
          .eq("channel", "whatsapp")
          .order("created_at", { ascending: false })
          .limit(30),
        supabase
          .from("profiles")
          .select("user_id, name")
          .eq("organization_id", ctx.organizationId),
      ]);

    if (logsErr || outboxErr) {
      throw new AppError(
        "INTERNAL_ERROR",
        "Não foi possível carregar os logs técnicos e a fila WhatsApp.",
      );
    }

    const nameById = new Map((profiles ?? []).map((p) => [p.user_id, p.name]));

    const webhookLogs: WebhookTechnicalLogView[] = (logs ?? []).map((row) => ({
      id: row.id,
      externalEventId: row.external_event_id,
      eventType: row.event_type,
      instanceName: row.instance_name,
      senderPhoneMasked: row.sender_phone_masked || "—",
      authorizedUserName: row.authorized_user_id
        ? nameById.get(row.authorized_user_id) ?? null
        : null,
      messageKind: row.message_kind,
      status: row.status,
      sanitizedError: row.sanitized_error,
      relatedEntityType: row.related_entity_type,
      relatedEntityId: row.related_entity_id,
      attempts: row.attempts,
      receivedAt: row.received_at,
      processedAt: row.processed_at,
      expiresAt: row.expires_at,
    }));

    const outboxItems: OutboxQueueSummaryItem[] = (outbox ?? []).map((row) => ({
      id: row.id,
      eventType: row.event_type,
      entityType: row.entity_type,
      recipientName: row.recipient_name,
      recipientPhoneMasked: row.recipient_phone
        ? maskWhatsappPhone(row.recipient_phone)
        : null,
      status: row.status,
      attempts: row.attempts,
      lastError: row.last_error,
      scheduledFor: row.scheduled_for,
      nextRetryAt: row.next_retry_at,
      sentAt: row.sent_at,
    }));

    return NextResponse.json({
      webhookLogs,
      outboxItems,
    });
  } catch (err) {
    const safe = toSafeErrorResponse(err);
    return NextResponse.json(safe.body, { status: safe.status });
  }
}

