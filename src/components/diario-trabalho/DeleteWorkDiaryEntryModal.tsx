"use client";

import { useState } from "react";
import type { WorkDiaryEntryView } from "@/lib/diario-trabalho/types";
import { formatDateBrFromIso } from "@/lib/diario-trabalho/validators";

interface DeleteWorkDiaryEntryModalProps {
  open: boolean;
  entry: WorkDiaryEntryView | null;
  onClose: () => void;
  onDeleted: () => void;
}

export function DeleteWorkDiaryEntryModal({
  open,
  entry,
  onClose,
  onDeleted,
}: DeleteWorkDiaryEntryModalProps) {
  const [deleting, setDeleting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  if (!open || !entry) return null;

  async function handleConfirm() {
    if (!entry) return;
    setErrorMessage(null);
    setDeleting(true);
    try {
      const response = await fetch(`/api/diario-trabalho/entries/${entry.id}`, {
        method: "DELETE",
      });
      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: { message?: string };
      };
      if (!response.ok || !data.ok) {
        setErrorMessage(
          data.error?.message ?? "Não foi possível excluir o registro.",
        );
        return;
      }
      onDeleted();
    } catch {
      setErrorMessage("Falha de conexão ao excluir o registro.");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <>
      <div
        className="scrim"
        style={{ zIndex: 70 }}
        onClick={deleting ? undefined : onClose}
        aria-hidden="true"
      />
      <div
        className="modal-wrap"
        style={{ zIndex: 71 }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-work-diary-title"
      >
        <div className="modal">
          <div className="modal__head">
            <div>
              <h2 id="delete-work-diary-title">Excluir registro do diário</h2>
              <p>Esta ação remove permanentemente o apontamento selecionado.</p>
            </div>
            <button
              type="button"
              className="ibtn ibtn--sm"
              onClick={onClose}
              disabled={deleting}
              aria-label="Fechar confirmação"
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

            <div
              className="card"
              style={{
                padding: 14,
                background: "var(--card-2)",
                boxShadow: "inset 0 0 0 1px var(--line)",
              }}
            >
              <div style={{ fontWeight: 700, marginBottom: 4 }}>
                {entry.professionalName}
                {entry.entryType === "absence" ? " (Ausência)" : ""}
              </div>
              <div className="muted" style={{ fontSize: "var(--fs-xs)", marginBottom: 6 }}>
                {formatDateBrFromIso(entry.workDate)} · {entry.startTime}
                {entry.endTime ? ` às ${entry.endTime}` : " (Em andamento)"}
                {entry.workName ? ` · Obra: ${entry.workName}` : ""}
              </div>
              {entry.description.trim() ? (
                <div
                  style={{
                    fontSize: "var(--fs-sm)",
                    whiteSpace: "pre-wrap",
                    wordBreak: "break-word",
                  }}
                >
                  {entry.description}
                </div>
              ) : (
                <div className="muted" style={{ fontSize: "var(--fs-sm)" }}>
                  Sem descritivo informado.
                </div>
              )}
            </div>
          </div>

          <div className="modal__foot">
            <button
              type="button"
              className="btn"
              onClick={onClose}
              disabled={deleting}
            >
              Cancelar
            </button>
            <button
              type="button"
              className="btn btn--danger"
              onClick={handleConfirm}
              disabled={deleting}
            >
              {deleting ? "Excluindo..." : "Excluir registro"}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}

