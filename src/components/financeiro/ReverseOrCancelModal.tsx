"use client";

import { useState, type FormEvent } from "react";
import { formatCurrencyBrl } from "@/lib/format/br";
import type {
  FinancialAccountView,
  SettlementView,
} from "@/lib/financeiro/types";

interface ReverseOrCancelModalProps {
  mode: "reverse_settlement" | "cancel_account" | null;
  account: FinancialAccountView | null;
  settlement: SettlementView | null;
  onClose: () => void;
  onCompleted: (message: string) => void;
}

export function ReverseOrCancelModal({
  mode,
  account,
  settlement,
  onClose,
  onCompleted,
}: ReverseOrCancelModalProps) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (!mode || !account) return null;
  if (mode === "reverse_settlement" && !settlement) return null;

  const isReverse = mode === "reverse_settlement";
  const hasSettledToReverse = !isReverse && account.settledAmount > 0;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!account) return;
    setError(null);

    const trimmed = reason.trim();
    if (trimmed.length < 3) {
      setError("Informe o motivo para rastreabilidade (mínimo 3 caracteres).");
      return;
    }

    setSubmitting(true);
    try {
      const endpoint = isReverse
        ? `/api/financeiro/settlements/${settlement!.id}/reverse`
        : account.direction === "payable"
          ? `/api/financeiro/payables/${account.id}`
          : `/api/financeiro/receivables/${account.id}`;

      const res = await fetch(endpoint, {
        method: isReverse ? "POST" : "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: trimmed }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: { message?: string; fieldErrors?: Record<string, string> };
      };

      if (!res.ok || !data.ok) {
        setError(
          data.error?.fieldErrors?.reason ??
            data.error?.message ??
            "Não foi possível concluir a operação.",
        );
        return;
      }

      setReason("");
      onCompleted(
        isReverse
          ? "Baixa estornada com histórico preservado e saldo recomposto."
          : hasSettledToReverse
            ? "Conta cancelada e baixas estornadas do Fluxo de Caixa com rastreabilidade."
            : "Conta cancelada com rastreabilidade registrada.",
      );
    } catch {
      setError("Erro de conexão ao registrar operação.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <div
        className="scrim"
        style={{ zIndex: 72 }}
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        className="modal-wrap"
        style={{ zIndex: 73 }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="reverse-cancel-modal-title"
      >
        <div className="modal">
          <form onSubmit={handleSubmit} noValidate>
            <div className="modal__head">
              <div style={{ flex: 1 }}>
                <h2 id="reverse-cancel-modal-title">
                  {isReverse
                    ? "Estornar baixa financeira"
                    : "Cancelar conta financeira"}
                </h2>
                <p>
                  {isReverse
                    ? "O estorno mantém a baixa no histórico, marca o movimento correspondente no Fluxo de Caixa como estornado e recompõe o saldo pendente da parcela."
                    : hasSettledToReverse
                      ? "Esta conta quitada, suas parcelas e todas as baixas serão canceladas/estornadas, removendo os lançamentos correspondentes do Fluxo de Caixa realizado (mantendo o histórico auditado)."
                      : "A conta e suas parcelas em aberto serão marcadas como canceladas mantendo todo o histórico auditado."}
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
                    <dt>
                      {account.direction === "payable" ? "Fornecedor" : "Cliente"}
                    </dt>
                    <dd>{account.counterpartyName}</dd>
                  </div>
                  <div>
                    <dt>Descrição</dt>
                    <dd>{account.description}</dd>
                  </div>
                  <div>
                    <dt>
                      {isReverse ? "Valor da baixa a estornar" : "Valor total"}
                    </dt>
                    <dd>
                      {formatCurrencyBrl(
                        isReverse ? settlement!.amount : account.totalAmount,
                      )}
                    </dd>
                  </div>
                  {hasSettledToReverse ? (
                    <div>
                      <dt>Baixas no Fluxo de Caixa</dt>
                      <dd style={{ color: "var(--bad)", fontWeight: 600 }}>
                        {formatCurrencyBrl(account.settledAmount)} será(ão) estornado(s) do caixa
                      </dd>
                    </div>
                  ) : null}
                </dl>
              </div>

              <label className="field">
                <span>Motivo obrigatório *</span>
                <textarea
                  className={`textarea ${error ? "is-bad" : ""}`}
                  rows={3}
                  value={reason}
                  onChange={(e) => {
                    setReason(e.target.value);
                    setError(null);
                  }}
                  placeholder={
                    isReverse
                      ? "Ex.: Lançamento em parcela errada / Devolução de Pix..."
                      : "Ex.: Despesa cancelada pelo fornecedor / Cobrança duplicada..."
                  }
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
                  ? "Confirmando..."
                  : isReverse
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

