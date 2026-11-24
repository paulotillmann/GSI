"use client";

import { useState, type FormEvent } from "react";
import { formatCurrencyBrl } from "@/lib/format/br";
import {
  MOVEMENT_TYPE_LABELS,
  type CashMovementView,
} from "@/lib/financeiro/types";

interface CancelMovementModalProps {
  movement: CashMovementView | null;
  onClose: () => void;
  onCompleted: (actionLabel: string) => void;
}

export function CancelMovementModal({
  movement,
  onClose,
  onCompleted,
}: CancelMovementModalProps) {
  const [action, setAction] = useState<"cancel" | "reverse">("cancel");
  const [cancelReason, setCancelReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (!movement) return null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!movement) return;
    setError(null);

    const trimmed = cancelReason.trim();
    if (trimmed.length < 3) {
      setError("Informe o motivo para rastreabilidade (mínimo 3 caracteres).");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`/api/financeiro/movements/${movement.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          cancelReason: trimmed,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: { message?: string; fieldErrors?: Record<string, string> };
      };
      if (!res.ok || !data.ok) {
        setError(
          data.error?.fieldErrors?.cancelReason ??
            data.error?.message ??
            "Não foi possível concluir a operação.",
        );
        return;
      }

      setCancelReason("");
      onCompleted(action === "reverse" ? "estornado" : "cancelado");
    } catch {
      setError("Erro de conexão ao registrar cancelamento/estorno.");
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
        aria-labelledby="cancel-movement-title"
      >
        <div className="modal">
          <form onSubmit={handleSubmit} noValidate>
            <div className="modal__head">
              <div style={{ flex: 1 }}>
                <h2 id="cancel-movement-title">Cancelar ou estornar lançamento</h2>
                <p>
                  Este registro não será excluído invisivelmente. Ele permanecerá
                  no histórico auditável e deixará de compor o saldo realizado do
                  mês.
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
              <div className="card card--well" style={{ padding: "12px 14px" }}>
                <dl className="dl">
                  <div>
                    <dt>Descrição</dt>
                    <dd>{movement.description}</dd>
                  </div>
                  <div>
                    <dt>Tipo / Categoria</dt>
                    <dd>
                      {MOVEMENT_TYPE_LABELS[movement.movementType]} ·{" "}
                      {movement.categoryName}
                    </dd>
                  </div>
                  <div>
                    <dt>Valor realizado</dt>
                    <dd>{formatCurrencyBrl(movement.amount)}</dd>
                  </div>
                </dl>
              </div>

              <div className="field">
                <span>Natureza do registro</span>
                <div className="seg" role="group" aria-label="Tipo de baixa">
                  <button
                    type="button"
                    className="seg__btn"
                    aria-pressed={action === "cancel"}
                    onClick={() => setAction("cancel")}
                  >
                    Cancelamento
                  </button>
                  <button
                    type="button"
                    className="seg__btn"
                    aria-pressed={action === "reverse"}
                    onClick={() => setAction("reverse")}
                  >
                    Estorno
                  </button>
                </div>
              </div>

              <label className="field">
                <span>Motivo obrigatório *</span>
                <textarea
                  className={`textarea ${error ? "is-bad" : ""}`}
                  value={cancelReason}
                  onChange={(e) => {
                    setCancelReason(e.target.value);
                    setError(null);
                  }}
                  placeholder="Ex.: Lançamento duplicado por engano / Pix estornado pelo pagador..."
                  rows={3}
                  required
                />
                {error ? <small className="bad">{error}</small> : null}
              </label>
            </div>

            <div className="modal__foot">
              <button
                type="button"
                className="btn"
                onClick={onClose}
                disabled={submitting}
              >
                Voltar
              </button>
              <button
                type="submit"
                className="btn btn--primary"
                disabled={submitting}
              >
                {submitting
                  ? "Registrando..."
                  : action === "reverse"
                    ? "Confirmar estorno"
                    : "Confirmar cancelamento"}
              </button>
            </div>
          </form>
        </div>
      </div>
    </>
  );
}

