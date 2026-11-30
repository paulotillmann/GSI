"use client";

import { useEffect, useState, type FormEvent } from "react";
import {
  APPOINTMENT_KIND_LABELS,
  type AppointmentDetailView,
  type AppointmentView,
} from "@/lib/agenda/types";
import {
  computeRescheduledRange,
  formatDateKeyFullBr,
  getSaoPauloDateKey,
  getSaoPauloTimeKey,
  isValidTimeKey,
} from "@/lib/agenda/timezone";
import type { OutboxEnqueueResult } from "@/lib/agenda/notifications";

interface RescheduleAppointmentModalProps {
  pending: {
    appointment: AppointmentView;
    sourceDayKey: string;
    targetDayKey: string;
  } | null;
  onClose: () => void;
  onRescheduled: (result: {
    appointment: AppointmentDetailView;
    outboxResult: OutboxEnqueueResult;
  }) => void;
}

function formatDurationLabel(minutes: number): string {
  if (minutes < 60) {
    return `${minutes} min`;
  }
  const hours = Math.floor(minutes / 60);
  const rem = minutes % 60;
  return rem === 0 ? `${hours}h` : `${hours}h ${rem}min`;
}

function formatShortBrDate(dateKey: string): string {
  const parts = dateKey.split("-");
  if (parts.length !== 3) return dateKey;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function RescheduleAppointmentModal(
  props: RescheduleAppointmentModalProps,
) {
  if (!props.pending) return null;

  const dialogKey = `${props.pending.appointment.id}-${props.pending.targetDayKey}`;
  return (
    <RescheduleAppointmentDialogContent
      key={dialogKey}
      appointment={props.pending.appointment}
      sourceDayKey={props.pending.sourceDayKey}
      targetDayKey={props.pending.targetDayKey}
      onClose={props.onClose}
      onRescheduled={props.onRescheduled}
    />
  );
}

function RescheduleAppointmentDialogContent({
  appointment,
  sourceDayKey,
  targetDayKey,
  onClose,
  onRescheduled,
}: {
  appointment: AppointmentView;
  sourceDayKey: string;
  targetDayKey: string;
  onClose: () => void;
  onRescheduled: (result: {
    appointment: AppointmentDetailView;
    outboxResult: OutboxEnqueueResult;
  }) => void;
}) {
  const originalStartTime = getSaoPauloTimeKey(appointment.startsAt) || "09:00";
  const [newStartTime, setNewStartTime] = useState(originalStartTime);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !submitting) {
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose, submitting]);

  const previewRange = computeRescheduledRange({
    targetDateKey: targetDayKey,
    newStartTime,
    originalStartsAtIso: appointment.startsAt,
    originalEndsAtIso: appointment.endsAt,
  });

  const endDateKey = previewRange
    ? getSaoPauloDateKey(previewRange.endsAtIso)
    : targetDayKey;
  const endTimeLabel = previewRange
    ? getSaoPauloTimeKey(previewRange.endsAtIso)
    : null;

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setErrorMsg(null);

    const trimmedTime = newStartTime.trim();
    if (!isValidTimeKey(trimmedTime)) {
      setErrorMsg("Informe um horário válido no formato HH:mm.");
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch(
        `/api/agenda/appointments/${appointment.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "reschedule",
            targetDateKey: targetDayKey,
            newStartTime: trimmedTime,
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
        setErrorMsg(
          data.error?.message ?? "Não foi possível reagendar o compromisso.",
        );
        return;
      }

      onRescheduled({
        appointment: data.appointment,
        outboxResult: data.outboxResult ?? {
          queuedCount: 0,
          skippedNoPhoneCount: 0,
          dedupedCount: 0,
        },
      });
    } catch {
      setErrorMsg("Erro de conexão ao reagendar compromisso.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <div
        className="scrim"
        onClick={() => {
          if (!submitting) onClose();
        }}
        aria-hidden="true"
      />
      <div
        className="modal-wrap"
        role="dialog"
        aria-modal="true"
        aria-labelledby="agenda-reschedule-title"
      >
        <div className="modal">
          <div className="modal__head">
            <div style={{ flex: 1 }}>
              <h2 id="agenda-reschedule-title">Reagendar compromisso</h2>
              <p>
                Defina o novo horário para{" "}
                <b>{formatDateKeyFullBr(targetDayKey)}</b>.
              </p>
            </div>
            <button
              type="button"
              className="ibtn ibtn--sm"
              onClick={onClose}
              disabled={submitting}
              aria-label="Fechar"
            >
              ✕
            </button>
          </div>

          <form onSubmit={handleSubmit} noValidate>
            <div className="modal__body">
              {errorMsg ? (
                <div
                  className="pill pill--bad"
                  role="alert"
                  style={{ height: "auto", padding: "8px 12px" }}
                >
                  {errorMsg}
                </div>
              ) : null}

              <div className="card card--well" style={{ padding: "12px 14px" }}>
                <div
                  style={{
                    fontWeight: 700,
                    fontSize: "var(--fs-md)",
                    color: "var(--ink)",
                  }}
                >
                  {appointment.title}
                </div>
                <div
                  className="muted"
                  style={{ fontSize: "var(--fs-xs)", marginTop: 4 }}
                >
                  {appointment.clientName ??
                    APPOINTMENT_KIND_LABELS[appointment.kind]}
                </div>
                <div
                  className="muted"
                  style={{
                    fontSize: "var(--fs-xs)",
                    marginTop: 8,
                    display: "flex",
                    flexWrap: "wrap",
                    gap: 6,
                    alignItems: "center",
                  }}
                >
                  <span>
                    De <b>{formatShortBrDate(sourceDayKey)}</b> às{" "}
                    <b>{originalStartTime}</b>
                  </span>
                  <span aria-hidden="true">→</span>
                  <span>
                    Para <b>{formatShortBrDate(targetDayKey)}</b>
                  </span>
                </div>
              </div>

              <label className="field">
                <span>Novo horário *</span>
                <input
                  className={`input ${errorMsg ? "is-bad" : ""}`}
                  type="time"
                  value={newStartTime}
                  autoFocus
                  disabled={submitting}
                  onChange={(e) => {
                    setNewStartTime(e.target.value);
                    if (errorMsg) setErrorMsg(null);
                  }}
                />
                {previewRange && endTimeLabel ? (
                  <small className="muted">
                    Término previsto:{" "}
                    <b>
                      {endDateKey !== targetDayKey
                        ? `${formatShortBrDate(endDateKey)} às ${endTimeLabel}`
                        : endTimeLabel}
                    </b>{" "}
                    (
                    {previewRange.preservedOriginalDuration
                      ? `duração preservada de ${formatDurationLabel(previewRange.durationMinutes)}`
                      : "padrão de +1h"}
                    )
                  </small>
                ) : null}
              </label>
            </div>

            <div className="modal__foot">
              <button
                type="button"
                className="btn btn--ghost"
                onClick={onClose}
                disabled={submitting}
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="btn btn--primary"
                disabled={submitting}
              >
                {submitting ? "Salvando..." : "Confirmar horário"}
              </button>
            </div>
          </form>
        </div>
      </div>
    </>
  );
}
