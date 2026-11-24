"use client";

import { useState, type FormEvent } from "react";
import {
  ALLOWED_RECEIPT_MIME_TYPES,
  MAX_RECEIPT_FILE_SIZE_BYTES,
  PAYMENT_METHOD_LABELS,
  type CashMovementView,
  type FinancialCategoryView,
  type FinancialMovementType,
  type FinancialPaymentMethod,
  type MovementAttachmentView,
} from "@/lib/financeiro/types";
import { getCurrentSaoPauloDateKey } from "@/lib/financeiro/validators";

interface CashMovementFormModalProps {
  open: boolean;
  movement: CashMovementView | null;
  categories: FinancialCategoryView[];
  defaultMonthKey: string;
  canEditAttachments: boolean;
  onClose: () => void;
  onSaved: (message: string, targetMonthKey?: string) => void;
  onOpenAttachment: (movementId: string, attachmentId: string) => void;
}

function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  if (bytes >= 1024) {
    return `${Math.round(bytes / 1024)} KB`;
  }
  return `${bytes} B`;
}

function formatInitialAmount(amount: number): string {
  return amount.toFixed(2).replace(".", ",");
}

function getDefaultDateForMonth(monthKey: string): string {
  const todayKey = getCurrentSaoPauloDateKey();
  if (todayKey.startsWith(`${monthKey}-`)) {
    return todayKey;
  }
  return `${monthKey}-01`;
}

export function CashMovementFormModal({
  open,
  movement,
  categories,
  defaultMonthKey,
  canEditAttachments,
  onClose,
  onSaved,
  onOpenAttachment,
}: CashMovementFormModalProps) {
  const isEditing = Boolean(movement);
  const initialType: FinancialMovementType = movement?.movementType ?? "despesa";

  const [movementType, setMovementType] =
    useState<FinancialMovementType>(initialType);
  const [categoryId, setCategoryId] = useState<string>(() => {
    if (movement) return movement.categoryId;
    const firstActive = categories.find(
      (c) => c.movementType === initialType && c.isActive,
    );
    return firstActive?.id ?? "";
  });
  const [description, setDescription] = useState(movement?.description ?? "");
  const [amountInput, setAmountInput] = useState(
    movement ? formatInitialAmount(movement.amount) : "",
  );
  const [effectiveDate, setEffectiveDate] = useState(
    movement?.effectiveDateKey ?? getDefaultDateForMonth(defaultMonthKey),
  );
  const [method, setMethod] = useState<FinancialPaymentMethod>(
    movement?.method ?? "pix",
  );

  const [attachments, setAttachments] = useState<MovementAttachmentView[]>(
    movement?.attachments ?? [],
  );
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [removingAttachmentId, setRemovingAttachmentId] = useState<
    string | null
  >(null);

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (!open) return null;

  const isReadOnlyMovement =
    Boolean(movement) &&
    (movement?.status !== "realizado" || movement?.sourceType === "settlement");

  const compatibleCategories = categories.filter(
    (c) =>
      c.movementType === movementType &&
      (c.isActive || (movement && c.id === movement.categoryId)),
  );

  function handleChangeType(nextType: FinancialMovementType) {
    setMovementType(nextType);
    setFieldErrors((prev) => ({ ...prev, movementType: "", categoryId: "" }));
    const matching = categories.filter(
      (c) =>
        c.movementType === nextType &&
        (c.isActive || (movement && c.id === movement.categoryId)),
    );
    if (!matching.some((c) => c.id === categoryId)) {
      setCategoryId(matching[0]?.id ?? "");
    }
  }

  function handleSelectFile(file: File | null) {
    setFileError(null);
    if (!file) {
      setPendingFile(null);
      return;
    }
    if (!(ALLOWED_RECEIPT_MIME_TYPES as readonly string[]).includes(file.type)) {
      setFileError("Formato não suportado. Envie PDF, JPG, PNG ou WEBP.");
      setPendingFile(null);
      return;
    }
    if (file.size > MAX_RECEIPT_FILE_SIZE_BYTES) {
      setFileError("O arquivo excede o limite de 10 MB.");
      setPendingFile(null);
      return;
    }
    setPendingFile(file);
  }

  async function uploadFileForMovement(
    movementId: string,
    file: File,
  ): Promise<MovementAttachmentView> {
    const formData = new FormData();
    formData.append("file", file);
    const res = await fetch(
      `/api/financeiro/movements/${movementId}/attachments`,
      {
        method: "POST",
        body: formData,
      },
    );
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      attachment?: MovementAttachmentView;
      error?: { message?: string };
    };
    if (!res.ok || !data.ok || !data.attachment) {
      throw new Error(
        data.error?.message ?? "Não foi possível enviar o comprovante.",
      );
    }
    return data.attachment;
  }

  async function handleRemoveAttachment(attachmentId: string) {
    if (!movement) return;
    setFileError(null);
    setRemovingAttachmentId(attachmentId);
    try {
      const res = await fetch(
        `/api/financeiro/movements/${movement.id}/attachments/${attachmentId}`,
        { method: "DELETE" },
      );
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: { message?: string };
      };
      if (!res.ok || !data.ok) {
        setFileError(
          data.error?.message ?? "Não foi possível remover o comprovante.",
        );
        return;
      }
      setAttachments((prev) => prev.filter((item) => item.id !== attachmentId));
    } catch {
      setFileError("Erro de conexão ao remover comprovante.");
    } finally {
      setRemovingAttachmentId(null);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (isReadOnlyMovement) return;
    setFormError(null);
    setFieldErrors({});
    setFileError(null);

    setSubmitting(true);
    try {
      const endpoint = movement
        ? `/api/financeiro/movements/${movement.id}`
        : "/api/financeiro/movements";
      const res = await fetch(endpoint, {
        method: movement ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          movementType,
          categoryId,
          description: description.trim(),
          amount: amountInput.trim(),
          effectiveAt: effectiveDate,
          method,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        movement?: CashMovementView;
        error?: { message?: string; fieldErrors?: Record<string, string> };
      };

      if (!res.ok || !data.ok || !data.movement) {
        if (data.error?.fieldErrors) {
          setFieldErrors(data.error.fieldErrors);
        }
        setFormError(
          data.error?.message ?? "Não foi possível salvar o lançamento.",
        );
        return;
      }

      const savedMovement = data.movement;
      const targetMonthKey = savedMovement.effectiveDateKey.slice(0, 7);

      if (pendingFile) {
        try {
          await uploadFileForMovement(savedMovement.id, pendingFile);
        } catch (uploadErr) {
          const uploadMessage =
            uploadErr instanceof Error
              ? uploadErr.message
              : "Falha ao anexar comprovante.";
          onSaved(
            `Lançamento salvo, mas o comprovante não foi anexado: ${uploadMessage}`,
            targetMonthKey,
          );
          return;
        }
      }

      onSaved(
        isEditing
          ? "Lançamento financeiro atualizado."
          : "Lançamento realizado registrado com sucesso.",
        targetMonthKey,
      );
    } catch {
      setFormError("Erro de conexão ao salvar o lançamento financeiro.");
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
        aria-labelledby="cash-movement-modal-title"
      >
        <div className="modal modal--wide">
          <form onSubmit={handleSubmit} noValidate>
            <div className="modal__head">
              <div style={{ flex: 1 }}>
                <h2 id="cash-movement-modal-title">
                  {isEditing
                    ? "Editar lançamento realizado"
                    : "Novo lançamento realizado"}
                </h2>
                <p>
                  Registre apenas movimentações efetivamente realizadas. Este
                  lançamento entra diretamente no fluxo do mês da data de
                  efetivação.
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

              {isReadOnlyMovement ? (
                <div
                  className="pill pill--warn"
                  style={{ height: "auto", padding: "8px 12px" }}
                >
                  {movement?.status !== "realizado"
                    ? "Lançamentos cancelados ou estornados são imutáveis para preservar rastreabilidade."
                    : "Lançamentos originados por baixa não podem ser editados manualmente."}
                </div>
              ) : null}

              <div className="field">
                <span>Tipo de movimentação *</span>
                <div
                  className="seg"
                  role="group"
                  aria-label="Tipo de movimentação"
                >
                  <button
                    type="button"
                    className="seg__btn seg__btn--good"
                    aria-pressed={movementType === "receita"}
                    disabled={isReadOnlyMovement}
                    onClick={() => handleChangeType("receita")}
                  >
                    Entrada (Receita)
                  </button>
                  <button
                    type="button"
                    className="seg__btn seg__btn--bad"
                    aria-pressed={movementType === "despesa"}
                    disabled={isReadOnlyMovement}
                    onClick={() => handleChangeType("despesa")}
                  >
                    Saída (Despesa)
                  </button>
                </div>
                {fieldErrors.movementType ? (
                  <small className="bad">{fieldErrors.movementType}</small>
                ) : null}
              </div>

              <div className="formgrid">
                <label className="field span2">
                  <span>Descrição *</span>
                  <input
                    className={`input ${fieldErrors.description ? "is-bad" : ""}`}
                    value={description}
                    disabled={isReadOnlyMovement}
                    onChange={(e) => {
                      setDescription(e.target.value);
                      setFieldErrors((prev) => ({ ...prev, description: "" }));
                    }}
                    placeholder={
                      movementType === "receita"
                        ? "Ex.: Manutenção preventiva QGBT — Cliente Indústria Alfa"
                        : "Ex.: Compra de cabos flexíveis e disjuntores DIN"
                    }
                    required
                  />
                  {fieldErrors.description ? (
                    <small className="bad">{fieldErrors.description}</small>
                  ) : null}
                </label>

                <label className="field">
                  <span>Valor (R$) *</span>
                  <input
                    className={`input ${fieldErrors.amount ? "is-bad" : ""}`}
                    inputMode="decimal"
                    value={amountInput}
                    disabled={isReadOnlyMovement}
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
                  <span>Data da efetivação *</span>
                  <input
                    type="date"
                    className={`input ${fieldErrors.effectiveAt ? "is-bad" : ""}`}
                    value={effectiveDate}
                    disabled={isReadOnlyMovement}
                    onChange={(e) => {
                      setEffectiveDate(e.target.value);
                      setFieldErrors((prev) => ({ ...prev, effectiveAt: "" }));
                    }}
                    required
                  />
                  {fieldErrors.effectiveAt ? (
                    <small className="bad">{fieldErrors.effectiveAt}</small>
                  ) : null}
                </label>

                <label className="field">
                  <span>Categoria *</span>
                  <select
                    className={`select ${fieldErrors.categoryId ? "is-bad" : ""}`}
                    value={categoryId}
                    disabled={isReadOnlyMovement}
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
                  <span>Método de pagamento *</span>
                  <select
                    className={`select ${fieldErrors.method ? "is-bad" : ""}`}
                    value={method}
                    disabled={isReadOnlyMovement}
                    onChange={(e) => {
                      setMethod(e.target.value as FinancialPaymentMethod);
                      setFieldErrors((prev) => ({ ...prev, method: "" }));
                    }}
                    required
                  >
                    {(
                      Object.keys(
                        PAYMENT_METHOD_LABELS,
                      ) as FinancialPaymentMethod[]
                    ).map((key) => (
                      <option key={key} value={key}>
                        {PAYMENT_METHOD_LABELS[key]}
                      </option>
                    ))}
                  </select>
                  {fieldErrors.method ? (
                    <small className="bad">{fieldErrors.method}</small>
                  ) : null}
                </label>
              </div>

              <div className="fsection">
                <span className="fsection__title">
                  Comprovante privado (Storage restrito)
                </span>
                <small className="muted">PDF, JPG, PNG ou WEBP · máx. 10 MB</small>
              </div>

              <div className="fin-attach-box">
                {attachments.length > 0 ? (
                  <div className="fin-attach-list">
                    {attachments.map((att) => (
                      <div key={att.id} className="fin-attach-item">
                        <div className="fin-attach-item__meta">
                          <b>{att.fileName}</b>
                          <small>{formatFileSize(att.fileSizeBytes)}</small>
                        </div>
                        <div style={{ display: "inline-flex", gap: 6 }}>
                          {movement ? (
                            <button
                              type="button"
                              className="btn btn--sm"
                              onClick={() =>
                                onOpenAttachment(movement.id, att.id)
                              }
                            >
                              Abrir
                            </button>
                          ) : null}
                          {!isReadOnlyMovement && canEditAttachments ? (
                            <button
                              type="button"
                              className="btn btn--sm btn--danger"
                              disabled={removingAttachmentId === att.id}
                              onClick={() => handleRemoveAttachment(att.id)}
                            >
                              {removingAttachmentId === att.id
                                ? "Removendo..."
                                : "Remover"}
                            </button>
                          ) : null}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <small className="muted">
                    Nenhum comprovante anexado a este lançamento ainda.
                  </small>
                )}

                {!isReadOnlyMovement && canEditAttachments ? (
                  <label className="field" style={{ marginTop: 4 }}>
                    <span>
                      {isEditing
                        ? "Anexar novo comprovante"
                        : "Anexar comprovante (opcional)"}
                    </span>
                    <input
                      type="file"
                      className="input"
                      style={{ paddingTop: 8 }}
                      accept="application/pdf,image/jpeg,image/png,image/webp"
                      onChange={(e) =>
                        handleSelectFile(e.target.files?.[0] ?? null)
                      }
                    />
                    {pendingFile ? (
                      <small className="muted">
                        Selecionado: {pendingFile.name} (
                        {formatFileSize(pendingFile.size)})
                      </small>
                    ) : null}
                    {fileError ? (
                      <small className="bad">{fileError}</small>
                    ) : null}
                  </label>
                ) : null}
              </div>
            </div>

            <div className="modal__foot">
              <button
                type="button"
                className="btn"
                onClick={onClose}
                disabled={submitting}
              >
                {isReadOnlyMovement ? "Fechar" : "Cancelar"}
              </button>
              {!isReadOnlyMovement ? (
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
              ) : null}
            </div>
          </form>
        </div>
      </div>
    </>
  );
}

