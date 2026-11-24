"use client";

import { useMemo, useState, type FormEvent } from "react";
import { formatCurrencyBrl } from "@/lib/format/br";
import {
  ALLOWED_RECEIPT_MIME_TYPES,
  MAX_RECEIPT_FILE_SIZE_BYTES,
  type AccountDirection,
  type FinancialAccountView,
  type FinancialCategoryView,
  type FinanceiroActiveClientOption,
} from "@/lib/financeiro/types";
import {
  generateInstallmentScheduleItems,
  getCurrentSaoPauloDateKey,
  parseMoneyInputToCents,
} from "@/lib/financeiro/validators";

interface AccountFormModalProps {
  open: boolean;
  mode?: "create" | "edit";
  initialAccount?: FinancialAccountView | null;
  direction: AccountDirection;
  categories: FinancialCategoryView[];
  clients: FinanceiroActiveClientOption[];
  onClose: () => void;
  onSaved: (message: string) => void;
}

interface EditableInstallmentRow {
  installmentNo: number;
  kind: "entrada" | "parcela";
  amount: string;
  dueDate: string;
}

function formatCentsInput(cents: number): string {
  return (cents / 100).toFixed(2).replace(".", ",");
}

function addDaysToDateKey(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  if (!y || !m || !d) return dateKey;
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export function AccountFormModal({
  open,
  mode = "create",
  initialAccount = null,
  direction,
  categories,
  clients,
  onClose,
  onSaved,
}: AccountFormModalProps) {
  const isEdit = mode === "edit" && Boolean(initialAccount);
  const isOrderLinked = Boolean(isEdit && initialAccount?.sourceOrderId);
  const isPayable = direction === "payable";
  const expectedType = isPayable ? "despesa" : "receita";

  const activeCategories = useMemo(
    () =>
      categories.filter(
        (c) =>
          c.movementType === expectedType &&
          (c.isActive || (isEdit && initialAccount?.categoryId === c.id)),
      ),
    [categories, expectedType, isEdit, initialAccount?.categoryId],
  );

  const todayKey = getCurrentSaoPauloDateKey();
  const initialEntrada = initialAccount?.installments.find(
    (inst) => inst.kind === "entrada",
  );
  const initialParcelas =
    initialAccount?.installments.filter((inst) => inst.kind === "parcela") ?? [];

  const [supplierName, setSupplierName] = useState(
    () => (isEdit && isPayable ? initialAccount?.counterpartyName ?? "" : ""),
  );
  const [clientSearch, setClientSearch] = useState("");
  const [clientId, setClientId] = useState(
    () => (isEdit && !isPayable ? initialAccount?.clientId ?? "" : clients[0]?.id ?? ""),
  );
  const [categoryId, setCategoryId] = useState(
    () => (isEdit ? initialAccount?.categoryId ?? "" : activeCategories[0]?.id ?? ""),
  );
  const [description, setDescription] = useState(
    () => (isEdit ? initialAccount?.description ?? "" : ""),
  );
  const [issueDate, setIssueDate] = useState(
    () => (isEdit ? initialAccount?.issueDate ?? todayKey : todayKey),
  );
  const [totalAmountInput, setTotalAmountInput] = useState(() =>
    isEdit && initialAccount
      ? formatCentsInput(Math.round(initialAccount.totalAmount * 100))
      : "",
  );
  const [downPaymentInput, setDownPaymentInput] = useState(() =>
    isEdit && initialEntrada
      ? formatCentsInput(Math.round(initialEntrada.amount * 100))
      : "0,00",
  );
  const [downPaymentDate, setDownPaymentDate] = useState(
    () => (isEdit && initialEntrada ? initialEntrada.dueDate : todayKey),
  );
  const [installmentsCount, setInstallmentsCount] = useState(() =>
    isEdit && initialParcelas.length > 0 ? initialParcelas.length : 1,
  );
  const [firstDueDate, setFirstDueDate] = useState(() =>
    isEdit && initialParcelas[0]
      ? initialParcelas[0].dueDate
      : addDaysToDateKey(todayKey, 30),
  );
  const [intervalDays, setIntervalDays] = useState(30);
  const [notes, setNotes] = useState(
    () => (isEdit ? initialAccount?.notes ?? "" : ""),
  );
  const [customSchedule, setCustomSchedule] = useState<
    EditableInstallmentRow[] | null
  >(() =>
    isEdit && initialAccount
      ? initialAccount.installments.map((inst) => ({
          installmentNo: inst.installmentNo,
          kind: inst.kind,
          amount: formatCentsInput(Math.round(inst.amount * 100)),
          dueDate: inst.dueDate,
        }))
      : null,
  );

  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const filteredClients = useMemo(() => {
    const q = clientSearch.trim().toLowerCase();
    if (!q) return clients;
    return clients.filter(
      (c) =>
        c.displayName.toLowerCase().includes(q) ||
        (c.legalName?.toLowerCase().includes(q) ?? false) ||
        (c.document?.toLowerCase().includes(q) ?? false),
    );
  }, [clients, clientSearch]);

  const generatedSchedule = useMemo<EditableInstallmentRow[]>(() => {
    const totalCents = parseMoneyInputToCents(totalAmountInput) ?? 0;
    if (totalCents <= 0) return [];
    const downCents = isPayable
      ? 0
      : Math.max(0, parseMoneyInputToCents(downPaymentInput) ?? 0);
    const items = generateInstallmentScheduleItems({
      totalCents,
      installmentsCount,
      firstDueDate,
      intervalDays,
      downPaymentCents: downCents,
      downPaymentDate: downCents > 0 ? downPaymentDate : null,
    });
    return items.map((item) => ({
      installmentNo: item.installment_no,
      kind: item.kind,
      amount: item.amount.replace(".", ","),
      dueDate: item.due_date,
    }));
  }, [
    totalAmountInput,
    isPayable,
    downPaymentInput,
    installmentsCount,
    firstDueDate,
    intervalDays,
    downPaymentDate,
  ]);

  const activeSchedule = customSchedule ?? generatedSchedule;

  const scheduleSumCents = useMemo(() => {
    return activeSchedule.reduce(
      (sum, row) => sum + (parseMoneyInputToCents(row.amount) ?? 0),
      0,
    );
  }, [activeSchedule]);

  if (!open) return null;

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

  function handleRowChange(
    idx: number,
    patch: Partial<EditableInstallmentRow>,
  ) {
    const base = [...activeSchedule];
    const current = base[idx];
    if (!current) return;
    base[idx] = { ...current, ...patch };
    setCustomSchedule(base);

    if (patch.dueDate !== undefined) {
      if (current.kind === "entrada") {
        setDownPaymentDate(patch.dueDate);
      } else {
        const firstParcelaIdx = base.findIndex((r) => r.kind === "parcela");
        if (idx === firstParcelaIdx) {
          setFirstDueDate(patch.dueDate);
        }
      }
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    setFieldErrors({});

    if (activeSchedule.length === 0) {
      setFormError(
        "Informe um valor total maior que zero para gerar ao menos uma parcela.",
      );
      return;
    }

    if (isOrderLinked && initialAccount) {
      const expectedOrderCents = Math.round(initialAccount.totalAmount * 100);
      if (scheduleSumCents !== expectedOrderCents) {
        setFormError(
          `A soma das parcelas (${formatCurrencyBrl(scheduleSumCents / 100)}) deve manter exatamente o valor do Pedido (${formatCurrencyBrl(initialAccount.totalAmount)}).`,
        );
        return;
      }
    }

    setSubmitting(true);
    try {
      const baseEndpoint = isPayable
        ? "/api/financeiro/payables"
        : "/api/financeiro/receivables";
      const endpoint =
        isEdit && initialAccount
          ? `${baseEndpoint}/${initialAccount.id}`
          : baseEndpoint;

      const installmentsPayload = activeSchedule.map((row) => ({
        installmentNo: row.installmentNo,
        kind: row.kind,
        amount: row.amount,
        dueDate: row.dueDate,
      }));

      const payload = isPayable
        ? {
            supplierName: supplierName.trim(),
            categoryId,
            description: description.trim(),
            issueDate,
            notes: notes.trim() || null,
            installments: installmentsPayload,
          }
        : {
            clientId,
            categoryId,
            description: description.trim(),
            issueDate,
            notes: notes.trim() || null,
            installments: installmentsPayload,
            paymentTerms: {
              downPayment: parseMoneyInputToCents(downPaymentInput)
                ? Number(
                    (
                      (parseMoneyInputToCents(downPaymentInput) ?? 0) / 100
                    ).toFixed(2),
                  )
                : 0,
              installmentsCount,
              firstDueDate,
              intervalDays,
            },
          };

      const res = await fetch(endpoint, {
        method: isEdit ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        payableId?: string;
        receivableId?: string;
        error?: { message?: string; fieldErrors?: Record<string, string> };
      };

      if (!res.ok || !data.ok) {
        if (data.error?.fieldErrors) {
          setFieldErrors(data.error.fieldErrors);
        }
        setFormError(
          data.error?.message ??
            (isPayable
              ? isEdit
                ? "Não foi possível atualizar a conta a pagar."
                : "Não foi possível registrar a conta a pagar."
              : isEdit
                ? "Não foi possível atualizar a conta a receber."
                : "Não foi possível registrar a conta a receber."),
        );
        return;
      }

      if (!isEdit && isPayable && data.payableId && pendingFile) {
        const formData = new FormData();
        formData.append("file", pendingFile);
        const attRes = await fetch(
          `/api/financeiro/payables/${data.payableId}/attachments`,
          { method: "POST", body: formData },
        );
        if (!attRes.ok) {
          onSaved(
            "Conta a pagar registrada, mas o comprovante não pôde ser anexado.",
          );
          return;
        }
      }

      onSaved(
        isEdit
          ? isPayable
            ? "Conta a pagar e parcelas atualizadas com sucesso."
            : "Conta a receber e parcelas atualizadas com sucesso."
          : isPayable
            ? "Conta a pagar e parcelas registradas com sucesso."
            : "Conta a receber e parcelas registradas com sucesso.",
      );
    } catch {
      setFormError("Erro de conexão ao salvar conta financeira.");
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
        aria-labelledby="account-form-modal-title"
      >
        <div className="modal modal--wide">
          <form onSubmit={handleSubmit} noValidate>
            <div className="modal__head">
              <div style={{ flex: 1 }}>
                <h2 id="account-form-modal-title">
                  {isEdit
                    ? isPayable
                      ? "Editar conta a pagar"
                      : "Editar conta a receber"
                    : isPayable
                      ? "Nova conta a pagar"
                      : "Nova conta a receber"}
                </h2>
                <p>
                  {isOrderLinked
                    ? `Conta vinculada ao ${initialAccount?.sourceOrderCode ?? "Pedido"}. Cliente e valor total ficam preservados; ajuste categoria, descrição, vencimentos ou divisão das parcelas.`
                    : isPayable
                      ? "Cadastre ou ajuste fornecedor, categoria de despesa, vencimentos e valores antes de haver baixas. Somente baixas efetivas entram no caixa."
                      : "Cadastre ou ajuste cobrança avulsa para cliente CRM com condições e parcelas antes de haver baixas."}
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

              <div className="formgrid">
                {isPayable ? (
                  <label className="field span2">
                    <span>Fornecedor *</span>
                    <input
                      className={`input ${fieldErrors.supplierName ? "is-bad" : ""}`}
                      value={supplierName}
                      onChange={(e) => {
                        setSupplierName(e.target.value);
                        setFieldErrors((prev) => ({
                          ...prev,
                          supplierName: "",
                        }));
                      }}
                      placeholder="Ex.: Distribuidora Elétrica Triângulo Ltda"
                      required
                    />
                    {fieldErrors.supplierName ? (
                      <small className="bad">{fieldErrors.supplierName}</small>
                    ) : null}
                  </label>
                ) : (
                  <div className="field span2">
                    <span>Cliente CRM *</span>
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "minmax(150px, 0.7fr) minmax(0, 1.3fr)",
                        gap: 8,
                      }}
                    >
                      <input
                        type="search"
                        className="input"
                        value={clientSearch}
                        onChange={(e) => setClientSearch(e.target.value)}
                        placeholder="Filtrar cliente..."
                        aria-label="Filtrar cliente"
                        disabled={isOrderLinked}
                      />
                      <select
                        className={`select ${fieldErrors.clientId ? "is-bad" : ""}`}
                        value={clientId}
                        onChange={(e) => {
                          setClientId(e.target.value);
                          setFieldErrors((prev) => ({ ...prev, clientId: "" }));
                        }}
                        disabled={isOrderLinked}
                        required
                      >
                        <option value="">Selecione um cliente...</option>
                        {filteredClients.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.displayName}
                            {c.document ? ` (${c.document})` : ""}
                          </option>
                        ))}
                      </select>
                    </div>
                    {fieldErrors.clientId ? (
                      <small className="bad">{fieldErrors.clientId}</small>
                    ) : null}
                  </div>
                )}

                <label className="field span2">
                  <span>Descrição *</span>
                  <input
                    className={`input ${fieldErrors.description ? "is-bad" : ""}`}
                    value={description}
                    onChange={(e) => {
                      setDescription(e.target.value);
                      setFieldErrors((prev) => ({ ...prev, description: "" }));
                    }}
                    placeholder={
                      isPayable
                        ? "Ex.: Compra de quadros e disjuntores — NF 1420"
                        : "Ex.: Manutenção preventiva mensal — Contrato"
                    }
                    required
                  />
                  {fieldErrors.description ? (
                    <small className="bad">{fieldErrors.description}</small>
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
                    {activeCategories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.name}
                      </option>
                    ))}
                  </select>
                  {fieldErrors.categoryId ? (
                    <small className="bad">{fieldErrors.categoryId}</small>
                  ) : null}
                </label>

                <label className="field">
                  <span>Data de emissão *</span>
                  <input
                    type="date"
                    className={`input ${fieldErrors.issueDate ? "is-bad" : ""}`}
                    value={issueDate}
                    onChange={(e) => setIssueDate(e.target.value)}
                    required
                  />
                </label>

                <label className="field">
                  <span>Valor total (R$) *</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    className="input"
                    value={totalAmountInput}
                    onChange={(e) => {
                      setTotalAmountInput(e.target.value);
                      setCustomSchedule(null);
                    }}
                    placeholder="0,00"
                    disabled={isOrderLinked}
                    readOnly={isOrderLinked}
                    title={
                      isOrderLinked
                        ? "Valor total vinculado ao Pedido confirmado"
                        : undefined
                    }
                    required
                  />
                </label>

                <label className="field">
                  <span>Qtd. parcelas *</span>
                  <input
                    type="number"
                    min={1}
                    max={60}
                    className="input"
                    value={installmentsCount}
                    onChange={(e) => {
                      setInstallmentsCount(
                        Math.max(1, Math.min(60, Number(e.target.value) || 1)),
                      );
                      setCustomSchedule(null);
                    }}
                  />
                </label>

                {!isPayable ? (
                  <>
                    <label className="field">
                      <span>Entrada opcional (R$)</span>
                      <input
                        type="text"
                        inputMode="decimal"
                        className="input"
                        value={downPaymentInput}
                        onChange={(e) => {
                          setDownPaymentInput(e.target.value);
                          setCustomSchedule(null);
                        }}
                        placeholder="0,00"
                      />
                    </label>
                    <label className="field">
                      <span>Vencimento da entrada</span>
                      <input
                        type="date"
                        className="input"
                        value={downPaymentDate}
                        onChange={(e) => {
                          setDownPaymentDate(e.target.value);
                          setCustomSchedule(null);
                        }}
                      />
                    </label>
                  </>
                ) : null}

                <label className="field">
                  <span>
                    {isPayable ? "1º vencimento *" : "1º vencimento do saldo *"}
                  </span>
                  <input
                    type="date"
                    className="input"
                    value={firstDueDate}
                    onChange={(e) => {
                      setFirstDueDate(e.target.value);
                      setCustomSchedule(null);
                    }}
                    required
                  />
                </label>

                <label className="field">
                  <span>Intervalo entre parcelas (dias)</span>
                  <input
                    type="number"
                    min={1}
                    max={365}
                    className="input"
                    value={intervalDays}
                    onChange={(e) => {
                      setIntervalDays(
                        Math.max(1, Math.min(365, Number(e.target.value) || 30)),
                      );
                      setCustomSchedule(null);
                    }}
                  />
                </label>
              </div>

              {activeSchedule.length > 0 ? (
                <div className="doc-line-card">
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 8,
                      flexWrap: "wrap",
                    }}
                  >
                    <span className="fsection__title">
                      Vencimentos e parcelas ({activeSchedule.length})
                    </span>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      {customSchedule ? (
                        <button
                          type="button"
                          className="linkbtn"
                          onClick={() => setCustomSchedule(null)}
                        >
                          Recalcular automático
                        </button>
                      ) : null}
                      <span className="pill pill--plain">
                        Total:{" "}
                        {formatCurrencyBrl(
                          Number(formatCentsInput(scheduleSumCents).replace(",", ".")),
                        )}
                      </span>
                    </div>
                  </div>

                  <div style={{ display: "grid", gap: 8 }}>
                    {activeSchedule.map((row, idx) => (
                      <div
                        key={`${row.kind}-${row.installmentNo}-${idx}`}
                        style={{
                          display: "grid",
                          gridTemplateColumns:
                            "minmax(90px, 0.7fr) minmax(130px, 1fr) minmax(130px, 1fr)",
                          gap: 8,
                          alignItems: "center",
                        }}
                      >
                        <span style={{ fontSize: "var(--fs-sm)", fontWeight: 700 }}>
                          {row.kind === "entrada"
                            ? "Entrada"
                            : activeSchedule.length === 1
                              ? "Parcela única"
                              : `Parcela ${row.installmentNo}`}
                        </span>
                        <input
                          type="date"
                          className="input"
                          style={{ height: 36 }}
                          value={row.dueDate}
                          onChange={(e) =>
                            handleRowChange(idx, { dueDate: e.target.value })
                          }
                          aria-label={`Vencimento parcela ${idx + 1}`}
                        />
                        <input
                          type="text"
                          inputMode="decimal"
                          className="input"
                          style={{ height: 36 }}
                          value={row.amount}
                          onChange={(e) =>
                            handleRowChange(idx, { amount: e.target.value })
                          }
                          aria-label={`Valor parcela ${idx + 1}`}
                        />
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              <label className="field">
                <span>Observações (opcional)</span>
                <textarea
                  className="textarea"
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Número da nota fiscal, boleto ou condições combinadas..."
                />
              </label>

              {isPayable && !isEdit ? (
                <div className="fin-attach-box">
                  <div className="fsection" style={{ marginTop: 0 }}>
                    <span className="fsection__title">
                      Comprovante / Boleto / Nota (Storage privado)
                    </span>
                    <small className="muted">
                      PDF, JPG, PNG ou WEBP · máx. 10 MB
                    </small>
                  </div>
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
                      Selecionado: {pendingFile.name}
                    </small>
                  ) : null}
                  {fileError ? <small className="bad">{fileError}</small> : null}
                </div>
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
                  : isEdit
                    ? "Salvar alterações"
                    : isPayable
                      ? "Registrar conta a pagar"
                      : "Registrar conta a receber"}
              </button>
            </div>
          </form>
        </div>
      </div>
    </>
  );
}

