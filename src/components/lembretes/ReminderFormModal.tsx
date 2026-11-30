"use client";

import { useState } from "react";
import type { ClientSummaryOption } from "@/lib/crm/types";
import {
  getSaoPauloDateKey,
  toSaoPauloDateTimeLocalInput,
} from "@/lib/agenda/timezone";
import type { ReminderView } from "@/lib/lembretes/types";

interface ReminderFormModalProps {
  open: boolean;
  mode: "create" | "edit";
  reminder?: ReminderView | null;
  defaultDateKey?: string;
  clients: ClientSummaryOption[];
  onClose: () => void;
  onSaved: (reminder: ReminderView, mode: "create" | "edit") => void;
}

function defaultDueAtLocalInput(dateKey?: string): string {
  const base = dateKey || getSaoPauloDateKey();
  return `${base}T09:00`;
}

export function ReminderFormModal({
  open,
  mode,
  reminder,
  defaultDateKey,
  clients,
  onClose,
  onSaved,
}: ReminderFormModalProps) {
  const [title, setTitle] = useState(() =>
    mode === "edit" && reminder ? reminder.title : "",
  );
  const [dueAt, setDueAt] = useState(() =>
    mode === "edit" && reminder
      ? toSaoPauloDateTimeLocalInput(reminder.dueAt)
      : defaultDueAtLocalInput(defaultDateKey),
  );
  const [clientId, setClientId] = useState(() =>
    mode === "edit" && reminder ? (reminder.clientId ?? "") : "",
  );
  const [description, setDescription] = useState(() =>
    mode === "edit" && reminder ? (reminder.description ?? "") : "",
  );
  const [scheduleWhatsapp, setScheduleWhatsapp] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  if (!open) return null;

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setErrorMessage(null);
    setFieldErrors({});
    setSubmitting(true);

    try {
      const url =
        mode === "edit" && reminder
          ? `/api/lembretes/reminders/${reminder.id}`
          : "/api/lembretes/reminders";
      const method = mode === "edit" ? "PATCH" : "POST";

      const response = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          dueAt,
          clientId: clientId || null,
          description: description.trim() || null,
          scheduleWhatsapp,
        }),
      });

      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        reminder?: ReminderView;
        error?: { message?: string; fieldErrors?: Record<string, string> };
      };

      if (!response.ok || !data.ok || !data.reminder) {
        setErrorMessage(
          data.error?.message ?? "Não foi possível salvar o lembrete.",
        );
        if (data.error?.fieldErrors) setFieldErrors(data.error.fieldErrors);
        return;
      }

      onSaved(data.reminder, mode);
    } catch {
      setErrorMessage("Falha de conexão ao salvar o lembrete.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <div className="scrim" onClick={onClose} aria-hidden="true" />
      <div
        className="modal-wrap"
        role="dialog"
        aria-modal="true"
        aria-labelledby="reminder-modal-title"
      >
        <div className="modal">
          <form onSubmit={handleSubmit} noValidate>
            <div className="modal__head">
              <div style={{ flex: 1 }}>
                <h2 id="reminder-modal-title">
                  {mode === "edit" ? "Editar Lembrete" : "Novo Lembrete"}
                </h2>
                <p>
                  Lembrete pessoal no fuso horário de Brasília (America/Sao_Paulo).
                </p>
              </div>
              <button
                type="button"
                className="ibtn ibtn--sm"
                onClick={onClose}
                aria-label="Fechar"
              >
                ✕
              </button>
            </div>

            <div className="modal__body">
              {errorMessage ? (
                <div className="banner banner--bad" role="alert">
                  {errorMessage}
                </div>
              ) : null}

              <label className="field">
                <span>Título do lembrete *</span>
                <input
                  type="text"
                  className={`input ${fieldErrors.title ? "is-bad" : ""}`}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Ex.: Retornar ligação para orçamento de quadro..."
                  required
                />
                {fieldErrors.title ? (
                  <small className="bad">{fieldErrors.title}</small>
                ) : null}
              </label>

              <div className="formgrid">
                <label className="field">
                  <span>Data e horário *</span>
                  <input
                    type="datetime-local"
                    className={`input ${fieldErrors.dueAt ? "is-bad" : ""}`}
                    value={dueAt}
                    onChange={(e) => setDueAt(e.target.value)}
                    required
                  />
                  {fieldErrors.dueAt ? (
                    <small className="bad">{fieldErrors.dueAt}</small>
                  ) : null}
                </label>

                <label className="field">
                  <span>Cliente vinculado (opcional)</span>
                  <select
                    className="select"
                    value={clientId}
                    onChange={(e) => setClientId(e.target.value)}
                  >
                    <option value="">Sem cliente vinculado</option>
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.display_name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="field">
                <span>Observações (opcional)</span>
                <textarea
                  className="textarea"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Detalhes importantes para lembrar no horário agendado..."
                />
              </label>

              {mode === "create" ? (
                <label
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 12,
                    padding: "10px 12px",
                    borderRadius: "var(--r-md)",
                    background: "var(--card-2)",
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 600, fontSize: "var(--fs-sm)" }}>
                      Avisar no WhatsApp antes do horário
                    </div>
                    <div style={{ fontSize: "var(--fs-xs)", color: "var(--muted)" }}>
                      Usa a antecedência definida em Preferências (padrão 30 min).
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={scheduleWhatsapp}
                    className="switch"
                    onClick={() => setScheduleWhatsapp((prev) => !prev)}
                  />
                </label>
              ) : null}
            </div>

            <div className="modal__foot">
              <button
                type="button"
                className="btn"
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
                {submitting
                  ? "Salvando..."
                  : mode === "edit"
                    ? "Salvar alterações"
                    : "Criar lembrete"}
              </button>
            </div>
          </form>
        </div>
      </div>
    </>
  );
}
