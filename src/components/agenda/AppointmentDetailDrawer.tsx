"use client";

import { useState } from "react";
import Link from "next/link";
import { formatDateTimeBr } from "@/lib/format/br";
import {
  APPOINTMENT_KIND_LABELS,
  APPOINTMENT_STATUS_LABELS,
  AUTHORIZATION_SCOPE_LABELS,
  HISTORY_EVENT_LABELS,
  OUTBOX_STATUS_LABELS,
  type AppointmentDetailView,
  type AppointmentStatus,
  type OutboxStatus,
} from "@/lib/agenda/types";
import type { OutboxEnqueueResult } from "@/lib/agenda/notifications";
import { StatusPill } from "@/components/ds/StatusStates";

interface AppointmentDetailDrawerProps {
  appointment: AppointmentDetailView | null;
  loading: boolean;
  onClose: () => void;
  onRequestEdit: (appointment: AppointmentDetailView) => void;
  onStatusUpdated: (result: {
    appointment: AppointmentDetailView;
    outboxResult: OutboxEnqueueResult;
  }) => void;
}

function getStatusTone(status: AppointmentStatus) {
  switch (status) {
    case "completed":
      return "good" as const;
    case "cancelled":
      return "bad" as const;
    default:
      return "info" as const;
  }
}

function getOutboxTone(status: OutboxStatus) {
  switch (status) {
    case "sent":
      return "good" as const;
    case "failed":
    case "skipped_no_phone":
      return "warn" as const;
    case "cancelled":
      return "bad" as const;
    default:
      return "neutral" as const;
  }
}

export function AppointmentDetailDrawer({
  appointment,
  loading,
  onClose,
  onRequestEdit,
  onStatusUpdated,
}: AppointmentDetailDrawerProps) {
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);

  if (!appointment && !loading) return null;

  async function applyStatusChange(
    nextStatus: AppointmentStatus,
    reason?: string,
  ) {
    if (!appointment) return;
    setUpdatingStatus(true);
    setActionError(null);
    try {
      const response = await fetch(
        `/api/agenda/appointments/${appointment.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "set_status",
            status: nextStatus,
            cancelReason: reason ?? null,
          }),
        },
      );
      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        appointment?: AppointmentDetailView;
        outboxResult?: OutboxEnqueueResult;
        error?: { message?: string };
      };
      if (!response.ok || !data.ok || !data.appointment) {
        setActionError(
          data.error?.message ?? "Não foi possível atualizar a situação.",
        );
        return;
      }
      setConfirmCancel(false);
      setCancelReason("");
      onStatusUpdated({
        appointment: data.appointment,
        outboxResult: data.outboxResult ?? {
          queuedCount: 0,
          skippedNoPhoneCount: 0,
          dedupedCount: 0,
        },
      });
    } catch {
      setActionError("Erro de conexão ao atualizar situação.");
    } finally {
      setUpdatingStatus(false);
    }
  }

  return (
    <>
      <div className="scrim" onClick={onClose} aria-hidden="true" />
      <aside
        className="drawer"
        role="dialog"
        aria-modal="true"
        aria-label="Detalhes do compromisso"
      >
        {loading || !appointment ? (
          <div className="drawer__body">
            <div className="drawer__head" style={{ padding: 0, borderBottom: 0 }}>
              <h2>Carregando compromisso...</h2>
              <button
                type="button"
                className="ibtn ibtn--sm"
                onClick={onClose}
                aria-label="Fechar"
              >
                ✕
              </button>
            </div>
            <p className="muted">Buscando equipe, avisos e histórico.</p>
          </div>
        ) : (
          <>
            <div className="drawer__head">
              <div style={{ minWidth: 0, flex: 1 }}>
                <div
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    gap: 6,
                    marginBottom: 8,
                  }}
                >
                  <StatusPill tone={getStatusTone(appointment.status)}>
                    {APPOINTMENT_STATUS_LABELS[appointment.status]}
                  </StatusPill>
                  <StatusPill tone="neutral" plain>
                    {APPOINTMENT_KIND_LABELS[appointment.kind]}
                  </StatusPill>
                </div>
                <h2>{appointment.title}</h2>
                <p
                  className="muted"
                  style={{ fontSize: "var(--fs-xs)", marginTop: 4 }}
                >
                  Criado por <b>{appointment.creatorName}</b> em{" "}
                  {formatDateTimeBr(appointment.createdAt)}
                </p>
              </div>
              <button
                type="button"
                className="ibtn ibtn--sm"
                onClick={onClose}
                aria-label="Fechar detalhes"
              >
                ✕
              </button>
            </div>

            <div className="drawer__body">
              {actionError ? (
                <div
                  className="pill pill--bad"
                  style={{ height: "auto", padding: "8px 12px" }}
                >
                  {actionError}
                </div>
              ) : null}

              <div className="card" style={{ padding: 14, background: "var(--card-2)" }}>
                <div
                  style={{
                    display: "grid",
                    gap: 10,
                    fontSize: "var(--fs-sm)",
                  }}
                >
                  <div>
                    <span className="muted">Data e horário (Brasília): </span>
                    <b>
                      {formatDateTimeBr(appointment.startsAt)}
                      {appointment.endsAt
                        ? ` até ${formatDateTimeBr(appointment.endsAt, { timeStyle: "short" })}`
                        : ""}
                    </b>
                  </div>

                  <div>
                    <span className="muted">Cliente vinculado: </span>
                    {appointment.clientId && appointment.clientName ? (
                      <Link
                        href={`/clientes/${appointment.clientId}`}
                        className="linkbtn"
                      >
                        {appointment.clientName}
                      </Link>
                    ) : (
                      <span>Não vinculado</span>
                    )}
                    {appointment.clientContactName ? (
                      <span className="muted">
                        {" "}
                        · Contato: {appointment.clientContactName}
                      </span>
                    ) : null}
                  </div>

                  <div>
                    <span className="muted">Endereço / Local: </span>
                    <span>{appointment.address ?? "Não informado"}</span>
                  </div>

                  <div>
                    <span className="muted">Descrição: </span>
                    <span style={{ whiteSpace: "pre-line" }}>
                      {appointment.description ?? "Sem descrição detalhada."}
                    </span>
                  </div>

                  {appointment.status === "cancelled" &&
                  appointment.cancelReason ? (
                    <div>
                      <span className="bad">Motivo do cancelamento: </span>
                      <span>{appointment.cancelReason}</span>
                    </div>
                  ) : null}
                </div>
              </div>

              <div>
                <div className="fsection" style={{ marginBottom: 10 }}>
                  <span className="fsection__title">
                    Equipe atribuída ({appointment.assignees.length})
                  </span>
                </div>
                {appointment.assignees.length === 0 ? (
                  <p className="muted" style={{ fontSize: "var(--fs-sm)" }}>
                    Nenhum colaborador atribuído além do criador.
                  </p>
                ) : (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                    {appointment.assignees.map((assignee) => (
                      <div
                        key={assignee.userId}
                        className="pill pill--plain"
                        style={{ height: 30, gap: 8 }}
                      >
                        <span>{assignee.name}</span>
                        {!assignee.hasPhone ? (
                          <span className="bad" style={{ fontSize: 11 }}>
                            Sem telefone
                          </span>
                        ) : null}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <div className="fsection" style={{ marginBottom: 10 }}>
                  <span className="fsection__title">
                    Comunicação WhatsApp informativa (
                    {appointment.outbox.length})
                  </span>
                </div>
                {appointment.outbox.length === 0 ? (
                  <p className="muted" style={{ fontSize: "var(--fs-sm)" }}>
                    Nenhum disparo registrado na fila `notification_outbox` até o
                    momento.
                  </p>
                ) : (
                  <div className="timeline">
                    {appointment.outbox.map((item) => (
                      <div key={item.id} className="timeline__item" style={{ padding: 12 }}>
                        <div className="timeline__body">
                          <div className="timeline__head">
                            <strong>
                              {item.recipientName}{" "}
                              {item.phoneMasked ? (
                                <span className="muted" style={{ fontWeight: 500 }}>
                                  ({item.phoneMasked})
                                </span>
                              ) : null}
                            </strong>
                            <StatusPill tone={getOutboxTone(item.status)}>
                              {OUTBOX_STATUS_LABELS[item.status]}
                            </StatusPill>
                          </div>
                          {item.lastError ? (
                            <small className="bad">{item.lastError}</small>
                          ) : null}
                          <pre
                            style={{
                              margin: 0,
                              fontFamily: "inherit",
                              fontSize: "var(--fs-xs)",
                              color: "var(--muted)",
                              whiteSpace: "pre-wrap",
                              lineHeight: 1.45,
                            }}
                          >
                            {item.messageText}
                          </pre>
                          <div className="timeline__meta">
                            <span>
                              Registrado em {formatDateTimeBr(item.createdAt)}
                            </span>
                            <span>
                              Aviso informativo — sem interpretação de
                              confirmação
                            </span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <div className="fsection" style={{ marginBottom: 10 }}>
                  <span className="fsection__title">
                    Histórico de edições e autorização ({appointment.history.length})
                  </span>
                </div>
                {appointment.history.length === 0 ? (
                  <p className="muted" style={{ fontSize: "var(--fs-sm)" }}>
                    Sem eventos registrados.
                  </p>
                ) : (
                  <div className="timeline">
                    {appointment.history.map((entry) => (
                      <div key={entry.id} className="timeline__item" style={{ padding: 12 }}>
                        <div className="timeline__body">
                          <div className="timeline__head">
                            <div className="timeline__tags">
                              <StatusPill tone="neutral" plain>
                                {HISTORY_EVENT_LABELS[entry.eventType]}
                              </StatusPill>
                              <span
                                className="muted"
                                style={{ fontSize: "var(--fs-xs)" }}
                              >
                                {AUTHORIZATION_SCOPE_LABELS[entry.authorizationScope]}
                              </span>
                            </div>
                            <span
                              className="muted"
                              style={{ fontSize: "var(--fs-xs)" }}
                            >
                              {formatDateTimeBr(entry.createdAt)}
                            </span>
                          </div>
                          <p style={{ fontSize: "var(--fs-sm)", margin: 0 }}>
                            {entry.summary}
                          </p>
                          <div className="timeline__meta">
                            <span>Responsável: {entry.actorName}</span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {confirmCancel ? (
                <div
                  className="card"
                  style={{
                    padding: 14,
                    background: "var(--card-2)",
                    boxShadow: "inset 0 0 0 1px var(--bad)",
                  }}
                >
                  <label className="field">
                    <span>Motivo do cancelamento (opcional)</span>
                    <input
                      className="input"
                      value={cancelReason}
                      onChange={(e) => setCancelReason(e.target.value)}
                      placeholder="Ex.: Cliente reagendou visita para a próxima semana"
                    />
                  </label>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "flex-end",
                      gap: 8,
                      marginTop: 10,
                    }}
                  >
                    <button
                      type="button"
                      className="btn btn--sm"
                      onClick={() => setConfirmCancel(false)}
                      disabled={updatingStatus}
                    >
                      Voltar
                    </button>
                    <button
                      type="button"
                      className="btn btn--sm btn--danger"
                      onClick={() => applyStatusChange("cancelled", cancelReason)}
                      disabled={updatingStatus}
                    >
                      {updatingStatus ? "Cancelando..." : "Confirmar cancelamento"}
                    </button>
                  </div>
                </div>
              ) : null}
            </div>

            <div className="drawer__foot">
              {appointment.canManageTeamAndCancel &&
              appointment.status === "cancelled" ? (
                <button
                  type="button"
                  className="btn"
                  disabled={updatingStatus}
                  onClick={() => applyStatusChange("scheduled")}
                >
                  Reabrir compromisso
                </button>
              ) : null}

              {appointment.canManageTeamAndCancel &&
              appointment.status !== "cancelled" &&
              !confirmCancel ? (
                <button
                  type="button"
                  className="btn btn--danger"
                  disabled={updatingStatus}
                  onClick={() => setConfirmCancel(true)}
                >
                  Cancelar compromisso
                </button>
              ) : null}

              {appointment.canEdit && appointment.status === "scheduled" ? (
                <button
                  type="button"
                  className="btn"
                  disabled={updatingStatus}
                  onClick={() => applyStatusChange("completed")}
                >
                  {updatingStatus ? "Atualizando..." : "Marcar concluído"}
                </button>
              ) : null}

              {appointment.canEdit && appointment.status !== "cancelled" ? (
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={() => onRequestEdit(appointment)}
                >
                  Editar
                </button>
              ) : null}
            </div>
          </>
        )}
      </aside>
    </>
  );
}

