"use client";

import { useMemo, useState, type FormEvent } from "react";
import { formatCurrencyBrl } from "@/lib/format/br";
import {
  PAYMENT_METHOD_LABELS,
  type FinancialAccountView,
  type FinancialInstallmentView,
  type FinancialPaymentMethod,
} from "@/lib/financeiro/types";
import {
  getCurrentSaoPauloDateKey,
  parseMoneyInputToCents,
} from "@/lib/financeiro/validators";

interface SettleInstallmentModalProps {
  account: FinancialAccountView | null;
  installment: FinancialInstallmentView | null;
  onClose: () => void;
  onSettled: (message: string) => void;
}

function formatMoneyInput(val: number): string {
  return val.toFixed(2).replace(".", ",");
}

function formatDateBr(dateKey: string): string {
  const parts = dateKey.slice(0, 10).split("-");
  if (parts.length !== 3) return dateKey;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function SettleInstallmentModal({
  account,
  installment,
  onClose,
  onSettled,
}: SettleInstallmentModalProps) {
  const [amountInput, setAmountInput] = useState(() =>
    installment ? formatMoneyInput(installment.remainingAmount) : "",
  );
  const [settledDate, setSettledDate] = useState(() =>
    getCurrentSaoPauloDateKey(),
  );
  const [method, setMethod] = useState<FinancialPaymentMethod>("pix");
  const [notes, setNotes] = useState("");
  const [idempotencyKey] = useState(() =>
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? `settle-${crypto.randomUUID()}`
      : `settle-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
  );
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const parsedCents = useMemo(
    () => parseMoneyInputToCents(amountInput) ?? 0,
    [amountInput],
  );
  const remainingCents = installment
    ? Math.round(installment.remainingAmount * 100)
    : 0;
  const isPartial = parsedCents > 0 && parsedCents < remainingCents;
  const exceedsBalance = parsedCents > remainingCents;
  const projectedRemaining = Math.max(0, (remainingCents - parsedCents) / 100);

  if (!account || !installment) return null;

  const isPayable = account.direction === "payable";

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!installment || !account) return;
    setFormError(null);
    setFieldErrors({});

    if (parsedCents <= 0) {
      setFieldErrors({ amount: "Informe um valor maior que zero." });
      return;
    }
    if (exceedsBalance) {
      setFieldErrors({
        amount: "O valor informado supera o saldo pendente da parcela.",
      });
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(
        `/api/financeiro/installments/${installment.id}/settle`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            amount: amountInput.trim(),
            settledAt: settledDate,
            method,
            notes: notes.trim() || null,
            idempotencyKey,
          }),
        },
      );

      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        installmentStatus?: string;
        error?: { message?: string; fieldErrors?: Record<string, string> };
      };

      if (!res.ok || !data.ok) {
        if (data.error?.fieldErrors) {
          setFieldErrors(data.error.fieldErrors);
        }
        setFormError(
          data.error?.message ?? "Não foi possível registrar a baixa.",
        );
        return;
      }

      onSettled(
        data.installmentStatus === "quitado"
          ? `${installment.label} quitada e lançada no fluxo de caixa realizado.`
          : `Baixa parcial registrada (${formatCurrencyBrl(parsedCents / 100)}) e lançada no fluxo de caixa.`,
      );
    } catch {
      setFormError("Erro de conexão ao registrar baixa.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <div
        className="scrim"
        style={{ zIndex: 70 }}
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        className="modal-wrap"
        style={{ zIndex: 71 }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="settle-modal-title"
      >
        <div className="modal">
          <form onSubmit={handleSubmit} noValidate>
            <div className="modal__head">
              <div style={{ flex: 1 }}>
                <h2 id="settle-modal-title">
                  {isPayable ? "Registrar pagamento" : "Registrar recebimento"}
                </h2>
                <p>
                  A baixa efetiva gera automaticamente um lançamento realizado no
                  Fluxo de Caixa com a data e o valor efetivamente{" "}
                  {isPayable ? "pago" : "recebido"}.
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
              {formError ? (
                <div className="banner banner--bad" role="alert">
                  {formError}
                </div>
              ) : null}

              <div className="card card--well" style={{ padding: "12px 14px" }}>
                <dl className="dl">
                  <div>
                    <dt>{isPayable ? "Fornecedor" : "Cliente"}</dt>
                    <dd>{account.counterpartyName}</dd>
                  </div>
                  <div>
                    <dt>Conta / Parcela</dt>
                    <dd>
                      {account.description} · {installment.label} (venc.{" "}
                      {formatDateBr(installment.dueDate)})
                    </dd>
                  </div>
                  <div>
                    <dt>Valor da parcela</dt>
                    <dd>{formatCurrencyBrl(installment.amount)}</dd>
                  </div>
                  <div>
                    <dt>Saldo pendente</dt>
                    <dd style={{ color: "var(--hl)" }}>
                      {formatCurrencyBrl(installment.remainingAmount)}
                    </dd>
                  </div>
                </dl>
              </div>

              <div className="field">
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 8,
                  }}
                >
                  <span>
                    Valor da baixa (R$) *{" "}
                    <small className="muted">(permite baixa parcial)</small>
                  </span>
                  <div style={{ display: "inline-flex", gap: 6 }}>
                    <button
                      type="button"
                      className="linkbtn"
                      onClick={() =>
                        setAmountInput(
                          formatMoneyInput(installment.remainingAmount / 2),
                        )
                      }
                    >
                      50%
                    </button>
                    <button
                      type="button"
                      className="linkbtn"
                      onClick={() =>
                        setAmountInput(
                          formatMoneyInput(installment.remainingAmount),
                        )
                      }
                    >
                      Quitar saldo
                    </button>
                  </div>
                </div>
                <input
                  type="text"
                  inputMode="decimal"
                  className={`input ${fieldErrors.amount || exceedsBalance ? "is-bad" : ""}`}
                  value={amountInput}
                  onChange={(e) => {
                    setAmountInput(e.target.value);
                    setFieldErrors((prev) => ({ ...prev, amount: "" }));
                  }}
                  placeholder="0,00"
                  required
                />
                {fieldErrors.amount ? (
                  <small className="bad">{fieldErrors.amount}</small>
                ) : exceedsBalance ? (
                  <small className="bad">
                    O valor excede o saldo pendente (
                    {formatCurrencyBrl(installment.remainingAmount)}).
                  </small>
                ) : isPartial ? (
                  <small style={{ color: "var(--warn)", fontWeight: 600 }}>
                    Baixa parcial: restará{" "}
                    {formatCurrencyBrl(projectedRemaining)} em aberto nesta
                    parcela.
                  </small>
                ) : parsedCents === remainingCents && remainingCents > 0 ? (
                  <small style={{ color: "var(--good)", fontWeight: 600 }}>
                    Quitação total desta parcela.
                  </small>
                ) : null}
              </div>

              <div className="formgrid">
                <label className="field">
                  <span>Data efetiva da baixa *</span>
                  <input
                    type="date"
                    className={`input ${fieldErrors.settledAt ? "is-bad" : ""}`}
                    value={settledDate}
                    onChange={(e) => {
                      setSettledDate(e.target.value);
                      setFieldErrors((prev) => ({ ...prev, settledAt: "" }));
                    }}
                    required
                  />
                  {fieldErrors.settledAt ? (
                    <small className="bad">{fieldErrors.settledAt}</small>
                  ) : null}
                </label>

                <label className="field">
                  <span>Método *</span>
                  <select
                    className="select"
                    value={method}
                    onChange={(e) =>
                      setMethod(e.target.value as FinancialPaymentMethod)
                    }
                    required
                  >
                    {(
                      Object.keys(
                        PAYMENT_METHOD_LABELS,
                      ) as FinancialPaymentMethod[]
                    ).map((m) => (
                      <option key={m} value={m}>
                        {PAYMENT_METHOD_LABELS[m]}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="field">
                <span>Observações da baixa (opcional)</span>
                <input
                  type="text"
                  className="input"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Ex.: Comprovante Pix enviado pelo cliente..."
                />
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
                disabled={submitting || parsedCents <= 0 || exceedsBalance}
              >
                {submitting
                  ? "Registrando..."
                  : isPartial
                    ? "Confirmar baixa parcial"
                    : "Confirmar quitação"}
              </button>
            </div>
          </form>
        </div>
      </div>
    </>
  );
}

