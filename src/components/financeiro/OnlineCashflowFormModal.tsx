"use client";

import { useState, type FormEvent } from "react";
import {
  ONLINE_PAYMENT_METHOD_LABELS,
  ONLINE_PAYMENT_METHOD_VALUES,
  type OnlineCashflowCategoryView,
  type OnlineCashflowEntryType,
  type OnlineCashflowEntryView,
  type OnlineCashflowPaymentMethod,
} from "@/lib/financeiro/online-types";
import { getCurrentSaoPauloDateTimeLocal } from "@/lib/financeiro/online-validators";

interface OnlineCashflowFormModalProps {
  open: boolean;
  entry: OnlineCashflowEntryView | null;
  categories: OnlineCashflowCategoryView[];
  onClose: () => void;
  onSaved: (message: string, targetMonthKey?: string) => void;
}

function formatInitialAmount(amount: number): string {
  return amount.toFixed(2).replace(".", ",");
}

export function OnlineCashflowFormModal({
  open,
  entry,
  categories,
  onClose,
  onSaved,
}: OnlineCashflowFormModalProps) {
  const isEditing = Boolean(entry);
  const initialType: OnlineCashflowEntryType = entry?.entryType ?? "despesa";

  const [entryType, setEntryType] =
    useState<OnlineCashflowEntryType>(initialType);
  const [categoryId, setCategoryId] = useState<string>(() => {
    if (entry) return entry.categoryId;
    const firstActive = categories.find(
      (c) => c.entryType === initialType && c.isActive,
    );
    return firstActive?.id ?? "";
  });
  const [reference, setReference] = useState(entry?.reference ?? "");
  const [amountInput, setAmountInput] = useState(
    entry ? formatInitialAmount(entry.amount) : "",
  );
  const [recordedAtLocal, setRecordedAtLocal] = useState(
    entry?.recordedDateTimeLocal ?? getCurrentSaoPauloDateTimeLocal(),
  );
  const [paymentMethod, setPaymentMethod] =
    useState<OnlineCashflowPaymentMethod>(entry?.paymentMethod ?? "pix");

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (!open) return null;

  const compatibleCategories = categories.filter(
    (c) =>
      c.entryType === entryType &&
      (c.isActive || (entry && c.id === entry.categoryId)),
  );

  function handleChangeType(nextType: OnlineCashflowEntryType) {
    setEntryType(nextType);
    setFieldErrors((prev) => ({ ...prev, entryType: "", categoryId: "" }));
    const matching = categories.filter(
      (c) =>
        c.entryType === nextType &&
        (c.isActive || (entry && c.id === entry.categoryId)),
    );
    if (!matching.some((c) => c.id === categoryId)) {
      setCategoryId(matching[0]?.id ?? "");
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    setFieldErrors({});
    setSubmitting(true);

    try {
      const endpoint = entry
        ? `/api/financeiro/online/entries/${entry.id}`
        : "/api/financeiro/online/entries";

      const res = await fetch(endpoint, {
        method: entry ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          entryType,
          categoryId,
          reference: reference.trim(),
          amount: amountInput.trim(),
          recordedAt: recordedAtLocal,
          paymentMethod,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        entry?: OnlineCashflowEntryView;
        error?: { message?: string; fieldErrors?: Record<string, string> };
      };

      if (!res.ok || !data.ok || !data.entry) {
        if (data.error?.fieldErrors) {
          setFieldErrors(data.error.fieldErrors);
        }
        setFormError(
          data.error?.message ?? "Não foi possível salvar o registro.",
        );
        return;
      }

      const targetMonthKey = data.entry.recordedDateKey.slice(0, 7);
      onSaved(
        isEditing
          ? "Registro do Fluxo de Caixa Online atualizado."
          : "Registro criado no Fluxo de Caixa Online.",
        targetMonthKey,
      );
    } catch {
      setFormError("Erro de conexão ao salvar o registro.");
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
        aria-labelledby="online-entry-modal-title"
      >
        <div className="modal modal--wide">
          <form onSubmit={handleSubmit} noValidate>
            <div className="modal__head">
              <div style={{ flex: 1 }}>
                <h2 id="online-entry-modal-title">
                  {isEditing
                    ? "Editar registro do Fluxo Online"
                    : "Novo registro no Fluxo Online"}
                </h2>
                <p>
                  Lançamento independente do fluxo oficial, sem vínculo com
                  Contas a Pagar ou Contas a Receber.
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
                <div
                  className="pill pill--bad"
                  style={{ height: "auto", padding: "8px 12px" }}
                >
                  {formError}
                </div>
              ) : null}

              <div className="field">
                <span>Tipo do registro *</span>
                <div className="seg" role="group" aria-label="Tipo do registro">
                  <button
                    type="button"
                    className="seg__btn seg__btn--good"
                    aria-pressed={entryType === "receita"}
                    onClick={() => handleChangeType("receita")}
                  >
                    Receita
                  </button>
                  <button
                    type="button"
                    className="seg__btn seg__btn--bad"
                    aria-pressed={entryType === "despesa"}
                    onClick={() => handleChangeType("despesa")}
                  >
                    Despesa
                  </button>
                </div>
                {fieldErrors.entryType ? (
                  <small className="bad">{fieldErrors.entryType}</small>
                ) : null}
              </div>

              <div className="formgrid">
                <label className="field span2">
                  <span>Referência *</span>
                  <input
                    className={`input ${fieldErrors.reference ? "is-bad" : ""}`}
                    value={reference}
                    onChange={(e) => {
                      setReference(e.target.value);
                      setFieldErrors((prev) => ({ ...prev, reference: "" }));
                    }}
                    placeholder={
                      entryType === "receita"
                        ? "Ex.: Pix serviço extra, Reembolso viagem..."
                        : "Ex.: Supermercado, Almoço restaurante, Consulta médica..."
                    }
                    required
                  />
                  {fieldErrors.reference ? (
                    <small className="bad">{fieldErrors.reference}</small>
                  ) : null}
                </label>

                <label className="field">
                  <span>Valor (R$) *</span>
                  <input
                    className={`input ${fieldErrors.amount ? "is-bad" : ""}`}
                    inputMode="decimal"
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
                  ) : null}
                </label>

                <label className="field">
                  <span>Data e hora do registro *</span>
                  <input
                    type="datetime-local"
                    className={`input ${fieldErrors.recordedAt ? "is-bad" : ""}`}
                    value={recordedAtLocal}
                    onChange={(e) => {
                      setRecordedAtLocal(e.target.value);
                      setFieldErrors((prev) => ({ ...prev, recordedAt: "" }));
                    }}
                    required
                  />
                  {fieldErrors.recordedAt ? (
                    <small className="bad">{fieldErrors.recordedAt}</small>
                  ) : null}
                </label>

                <label className="field">
                  <span>Categoria *</span>
                  <select
                    className={`select ${fieldErrors.categoryId ? "is-bad" : ""}`}
                    value={categoryId}
                    onChange={(e) => {
                      setCategoryId(e.target.value);
                      setFieldErrors((prev) => ({ ...prev, categoryId: "" }));
                    }}
                    required
                  >
                    <option value="">Selecione uma categoria...</option>
                    {compatibleCategories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.name}
                        {!cat.isActive ? " (inativa)" : ""}
                      </option>
                    ))}
                  </select>
                  {fieldErrors.categoryId ? (
                    <small className="bad">{fieldErrors.categoryId}</small>
                  ) : null}
                </label>

                <label className="field">
                  <span>Forma de pagamento *</span>
                  <select
                    className={`select ${fieldErrors.paymentMethod ? "is-bad" : ""}`}
                    value={paymentMethod}
                    onChange={(e) => {
                      setPaymentMethod(
                        e.target.value as OnlineCashflowPaymentMethod,
                      );
                      setFieldErrors((prev) => ({
                        ...prev,
                        paymentMethod: "",
                      }));
                    }}
                    required
                  >
                    {ONLINE_PAYMENT_METHOD_VALUES.map((method) => (
                      <option key={method} value={method}>
                        {ONLINE_PAYMENT_METHOD_LABELS[method]}
                      </option>
                    ))}
                  </select>
                  {fieldErrors.paymentMethod ? (
                    <small className="bad">{fieldErrors.paymentMethod}</small>
                  ) : null}
                </label>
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
                type="submit"
                className="btn btn--primary"
                disabled={submitting}
              >
                {submitting
                  ? "Salvando..."
                  : isEditing
                    ? "Salvar alterações"
                    : "Registrar lançamento"}
              </button>
            </div>
          </form>
        </div>
      </div>
    </>
  );
}

