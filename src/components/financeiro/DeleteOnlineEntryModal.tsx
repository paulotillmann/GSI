"use client";

import { useState } from "react";
import { formatCurrencyBrl } from "@/lib/format/br";
import {
  ONLINE_ENTRY_TYPE_LABELS,
  ONLINE_PAYMENT_METHOD_LABELS,
  ONLINE_SOURCE_LABELS,
  type OnlineCashflowEntryView,
} from "@/lib/financeiro/online-types";
import { formatOnlineDateTimeBr } from "@/lib/financeiro/online-validators";

interface DeleteOnlineEntryModalProps {
  entry: OnlineCashflowEntryView | null;
  onClose: () => void;
  onDeleted: (message: string) => void;
}

export function DeleteOnlineEntryModal({
  entry,
  onClose,
  onDeleted,
}: DeleteOnlineEntryModalProps) {
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  if (!entry) return null;

  async function handleConfirmDelete() {
    if (!entry) return;
    setErrorMessage(null);
    setSubmitting(true);
    try {
      const res = await fetch(`/api/financeiro/online/entries/${entry.id}`, {
        method: "DELETE",
      });
      const payload = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: { message?: string };
      };
      if (!res.ok || !payload.ok) {
        setErrorMessage(
          payload.error?.message ?? "Não foi possível excluir o registro.",
        );
        return;
      }
      onDeleted("Registro removido do Fluxo de Caixa Online.");
    } catch {
      setErrorMessage("Erro de conexão ao excluir o registro.");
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
        aria-labelledby="delete-online-entry-title"
      >
        <div className="modal">
          <div className="modal__head">
            <div style={{ flex: 1 }}>
              <h2 id="delete-online-entry-title">Excluir registro</h2>
              <p>
                Esta ação remove permanentemente o lançamento do Fluxo de Caixa
                Online e registra o evento em auditoria.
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
              <div
                className="pill pill--bad"
                style={{ height: "auto", padding: "8px 12px" }}
              >
                {errorMessage}
              </div>
            ) : null}

            <div className="card" style={{ padding: 14 }}>
              <div className="cell__text">
                <b>{entry.reference}</b>
                <small>
                  {formatOnlineDateTimeBr(entry.recordedAt)} ·{" "}
                  {ONLINE_ENTRY_TYPE_LABELS[entry.entryType]} ·{" "}
                  {entry.categoryName} ·{" "}
                  {ONLINE_PAYMENT_METHOD_LABELS[entry.paymentMethod]} · Origem:{" "}
                  {ONLINE_SOURCE_LABELS[entry.source]}
                </small>
                <strong
                  style={{
                    marginTop: 6,
                    color:
                      entry.entryType === "receita"
                        ? "var(--good)"
                        : "var(--bad)",
                  }}
                >
                  {entry.entryType === "receita" ? "+ " : "− "}
                  {formatCurrencyBrl(entry.amount)}
                </strong>
              </div>
            </div>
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
              type="button"
              className="btn btn--danger"
              onClick={handleConfirmDelete}
              disabled={submitting}
            >
              {submitting ? "Excluindo..." : "Confirmar exclusão"}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}

