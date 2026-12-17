"use client";

import { useState } from "react";
import Link from "next/link";
import { formatCurrencyBrl, formatDateTimeBr } from "@/lib/format/br";
import {
  ACCOUNT_STATUS_LABELS,
  ALLOWED_RECEIPT_MIME_TYPES,
  MAX_RECEIPT_FILE_SIZE_BYTES,
  PAYMENT_METHOD_LABELS,
  type AccountEffectiveStatus,
  type FinancialAccountView,
  type FinancialInstallmentView,
  type SettlementView,
} from "@/lib/financeiro/types";
import { StatusPill, type PillTone } from "@/components/ds/StatusStates";
import {
  getFinancialAccountCancellability,
  getFinancialAccountEditability,
} from "@/lib/financeiro/validators";

interface AccountDetailDrawerProps {
  account: FinancialAccountView | null;
  canSettle: boolean;
  canEdit: boolean;
  canDelete: boolean;
  onClose: () => void;
  onRequestEditAccount?: (account: FinancialAccountView) => void;
  onRequestSettle: (
    account: FinancialAccountView,
    installment: FinancialInstallmentView,
  ) => void;
  onRequestReverseSettlement: (
    account: FinancialAccountView,
    settlement: SettlementView,
  ) => void;
  onRequestCancelAccount: (account: FinancialAccountView) => void;
  onAttachmentsChanged: (message: string, warn?: boolean) => void;
}

export function getAccountStatusTone(status: AccountEffectiveStatus): PillTone {
  switch (status) {
    case "quitado":
      return "good";
    case "atrasado":
      return "bad";
    case "parcial":
      return "warn";
    case "cancelado":
      return "neutral";
    default:
      return "info";
  }
}

function formatDateBr(dateKey: string): string {
  const parts = dateKey.slice(0, 10).split("-");
  if (parts.length !== 3) return dateKey;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

export function AccountDetailDrawer({
  account,
  canSettle,
  canEdit,
  canDelete,
  onClose,
  onRequestEditAccount,
  onRequestSettle,
  onRequestReverseSettlement,
  onRequestCancelAccount,
  onAttachmentsChanged,
}: AccountDetailDrawerProps) {
  const [uploadingFile, setUploadingFile] = useState(false);
  const [openingAttId, setOpeningAttId] = useState<string | null>(null);
  const [removingAttId, setRemovingAttId] = useState<string | null>(null);
  const [attachError, setAttachError] = useState<string | null>(null);

  if (!account) return null;

  const isPayable = account.direction === "payable";
  const editability = getFinancialAccountEditability(account);
  const canCancelAccount =
    canDelete && getFinancialAccountCancellability(account).cancellable;

  async function handleUploadAttachment(file: File | null) {
    if (!file || !account) return;
    setAttachError(null);

    if (!(ALLOWED_RECEIPT_MIME_TYPES as readonly string[]).includes(file.type)) {
      setAttachError("Formato não suportado. Envie PDF, JPG, PNG ou WEBP.");
      return;
    }
    if (file.size > MAX_RECEIPT_FILE_SIZE_BYTES) {
      setAttachError("O comprovante excede o limite de 10 MB.");
      return;
    }

    setUploadingFile(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch(
        `/api/financeiro/payables/${account.id}/attachments`,
        { method: "POST", body: formData },
      );
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: { message?: string };
      };
      if (!res.ok || !data.ok) {
        setAttachError(
          data.error?.message ?? "Não foi possível anexar o comprovante.",
        );
        return;
      }
      onAttachmentsChanged("Comprovante anexado no armazenamento privado.");
    } catch {
      setAttachError("Erro de conexão ao enviar comprovante.");
    } finally {
      setUploadingFile(false);
    }
  }

  async function handleOpenAttachment(attachmentId: string) {
    if (!account) return;
    setOpeningAttId(attachmentId);
    try {
      const res = await fetch(
        `/api/financeiro/payables/${account.id}/attachments/${attachmentId}`,
        { cache: "no-store" },
      );
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        signedUrl?: string;
        error?: { message?: string };
      };
      if (!res.ok || !data.ok || !data.signedUrl) {
        onAttachmentsChanged(
          data.error?.message ?? "Não foi possível abrir o comprovante.",
          true,
        );
        return;
      }
      window.open(data.signedUrl, "_blank", "noopener,noreferrer");
    } catch {
      onAttachmentsChanged("Erro ao obter link seguro do comprovante.", true);
    } finally {
      setOpeningAttId(null);
    }
  }

  async function handleDeleteAttachment(attachmentId: string) {
    if (!account) return;
    setRemovingAttId(attachmentId);
    try {
      const res = await fetch(
        `/api/financeiro/payables/${account.id}/attachments/${attachmentId}`,
        { method: "DELETE" },
      );
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: { message?: string };
      };
      if (!res.ok || !data.ok) {
        onAttachmentsChanged(
          data.error?.message ?? "Não foi possível remover o comprovante.",
          true,
        );
        return;
      }
      onAttachmentsChanged("Comprovante removido.", true);
    } catch {
      onAttachmentsChanged("Erro ao remover comprovante.", true);
    } finally {
      setRemovingAttId(null);
    }
  }

  return (
    <>
      <div className="scrim" onClick={onClose} aria-hidden="true" />
      <aside
        className="drawer"
        role="dialog"
        aria-modal="true"
        aria-label={account.description}
      >
        <div className="drawer__head">
          <div style={{ minWidth: 0, flex: 1 }}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                flexWrap: "wrap",
                marginBottom: 4,
              }}
            >
              <StatusPill tone={getAccountStatusTone(account.effectiveStatus)}>
                {ACCOUNT_STATUS_LABELS[account.effectiveStatus]}
              </StatusPill>
              {account.sourceOrderCode ? (
                <Link
                  href={`/orcamentos-pedidos?orderId=${account.sourceOrderId}`}
                  className="pill pill--accent"
                >
                  Origem: {account.sourceOrderCode}
                </Link>
              ) : null}
              <StatusPill tone="neutral" plain>
                {account.categoryName}
              </StatusPill>
            </div>
            <h2>{account.description}</h2>
            <p className="muted" style={{ fontSize: "var(--fs-sm)", marginTop: 4 }}>
              {isPayable ? "Fornecedor" : "Cliente"}:{" "}
              <strong>{account.counterpartyName}</strong>
              {account.clientDocument ? ` · ${account.clientDocument}` : ""}
            </p>
          </div>
          <button
            type="button"
            className="ibtn ibtn--sm"
            onClick={onClose}
            aria-label="Fechar detalhes"
          >
            ✕
          </button>
        </div>

        <div className="drawer__body">
          <div className="doc-totals">
            <div className="doc-totals__row">
              <span>Valor total da conta</span>
              <strong>{formatCurrencyBrl(account.totalAmount)}</strong>
            </div>
            <div className="doc-totals__row">
              <span>Total já baixado (no caixa)</span>
              <strong style={{ color: "var(--good)" }}>
                {formatCurrencyBrl(account.settledAmount)}
              </strong>
            </div>
            <div className="doc-totals__row doc-totals__final">
              <span>Saldo pendente</span>
              <span
                style={{
                  color:
                    account.hasOverdue && account.remainingAmount > 0
                      ? "var(--bad)"
                      : undefined,
                }}
              >
                {formatCurrencyBrl(account.remainingAmount)}
              </span>
            </div>
          </div>

          <div className="card card--well" style={{ padding: "12px 14px" }}>
            <dl className="dl">
              <div>
                <dt>Data de emissão</dt>
                <dd>{formatDateBr(account.issueDate)}</dd>
              </div>
              <div>
                <dt>Parcelas</dt>
                <dd>
                  {account.settledInstallmentsCount}/{account.installmentsCount}{" "}
                  quitada(s)
                </dd>
              </div>
              {account.createdByName ? (
                <div>
                  <dt>Registrado por</dt>
                  <dd>{account.createdByName}</dd>
                </div>
              ) : null}
              {account.notes ? (
                <div>
                  <dt>Observações</dt>
                  <dd>{account.notes}</dd>
                </div>
              ) : null}
            </dl>
          </div>

          {account.storedStatus === "cancelado" && account.cancelReason ? (
            <div className="banner banner--bad">
              <strong>Conta cancelada:</strong> {account.cancelReason}
              {account.cancelledByName ? ` · por ${account.cancelledByName}` : ""}
            </div>
          ) : null}

          {isPayable ? (
            <div className="fin-attach-box">
              <div className="fsection" style={{ marginTop: 0 }}>
                <span className="fsection__title">
                  Comprovantes privados ({account.attachments.length})
                </span>
                <small className="muted">Bucket restrito</small>
              </div>

              {account.attachments.length === 0 ? (
                <small className="muted">
                  Nenhum comprovante anexado a esta conta a pagar.
                </small>
              ) : (
                <div className="fin-attach-list">
                  {account.attachments.map((att) => (
                    <div key={att.id} className="fin-attach-item">
                      <div className="fin-attach-item__meta">
                        <b>{att.fileName}</b>
                        <small>{formatFileSize(att.fileSizeBytes)}</small>
                      </div>
                      <div style={{ display: "inline-flex", gap: 6 }}>
                        <button
                          type="button"
                          className="btn btn--sm"
                          disabled={openingAttId === att.id}
                          onClick={() => void handleOpenAttachment(att.id)}
                        >
                          {openingAttId === att.id ? "Abrindo..." : "Abrir"}
                        </button>
                        {(canEdit || canDelete) &&
                        account.storedStatus !== "cancelado" ? (
                          <button
                            type="button"
                            className="btn btn--sm btn--danger"
                            disabled={removingAttId === att.id}
                            onClick={() => void handleDeleteAttachment(att.id)}
                          >
                            {removingAttId === att.id ? "..." : "Remover"}
                          </button>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {(canSettle || canEdit) && account.storedStatus !== "cancelado" ? (
                <label className="field" style={{ marginTop: 4 }}>
                  <span>
                    {uploadingFile ? "Enviando arquivo..." : "Anexar comprovante"}
                  </span>
                  <input
                    type="file"
                    className="input"
                    style={{ paddingTop: 8 }}
                    disabled={uploadingFile}
                    accept="application/pdf,image/jpeg,image/png,image/webp"
                    onChange={(e) => {
                      const file = e.target.files?.[0] ?? null;
                      void handleUploadAttachment(file);
                      e.target.value = "";
                    }}
                  />
                  {attachError ? <small className="bad">{attachError}</small> : null}
                </label>
              ) : null}
            </div>
          ) : null}

          <div className="fsection">
            <span className="fsection__title">
              Parcelas e histórico de baixas ({account.installments.length})
            </span>
          </div>

          <div style={{ display: "grid", gap: 10 }}>
            {account.installments.map((inst) => {
              const canSettleThis =
                canSettle &&
                inst.storedStatus !== "quitado" &&
                inst.storedStatus !== "cancelado" &&
                inst.remainingAmount > 0;

              return (
                <div key={inst.id} className="doc-line-card">
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 8,
                      flexWrap: "wrap",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <strong style={{ fontSize: "var(--fs-md)" }}>
                        {inst.label}
                      </strong>
                      <StatusPill tone={getAccountStatusTone(inst.effectiveStatus)}>
                        {ACCOUNT_STATUS_LABELS[inst.effectiveStatus]}
                      </StatusPill>
                      {inst.isDueToday ? (
                        <StatusPill tone="warn" plain>
                          Vence hoje
                        </StatusPill>
                      ) : null}
                    </div>
                    <span
                      style={{
                        fontSize: "var(--fs-xs)",
                        color: inst.isOverdue ? "var(--bad)" : "var(--muted)",
                        fontWeight: 600,
                      }}
                    >
                      Venc.: {formatDateBr(inst.dueDate)}
                    </span>
                  </div>

                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 10,
                      flexWrap: "wrap",
                    }}
                  >
                    <div
                      style={{
                        fontSize: "var(--fs-xs)",
                        color: "var(--muted)",
                        display: "flex",
                        gap: 12,
                        flexWrap: "wrap",
                      }}
                    >
                      <span>
                        Valor: <b>{formatCurrencyBrl(inst.amount)}</b>
                      </span>
                      {inst.settledAmount > 0 ? (
                        <span>
                          Baixado:{" "}
                          <b style={{ color: "var(--good)" }}>
                            {formatCurrencyBrl(inst.settledAmount)}
                          </b>
                        </span>
                      ) : null}
                      {inst.remainingAmount > 0 ? (
                        <span>
                          Pendente:{" "}
                          <b style={{ color: "var(--ink)" }}>
                            {formatCurrencyBrl(inst.remainingAmount)}
                          </b>
                        </span>
                      ) : null}
                    </div>

                    {canSettleThis ? (
                      <button
                        type="button"
                        className="btn btn--sm btn--primary"
                        onClick={() => onRequestSettle(account, inst)}
                      >
                        {inst.settledAmount > 0
                          ? "Baixar restante"
                          : isPayable
                            ? "Pagar / Baixar"
                            : "Receber / Baixar"}
                      </button>
                    ) : null}
                  </div>

                  {inst.settlements.length > 0 ? (
                    <div
                      style={{
                        borderTop: "1px solid var(--line)",
                        paddingTop: 8,
                        display: "grid",
                        gap: 6,
                      }}
                    >
                      {inst.settlements.map((s) => {
                        const isReversed = Boolean(s.reversedAt);
                        return (
                          <div
                            key={s.id}
                            style={{
                              display: "flex",
                              justifyContent: "space-between",
                              alignItems: "center",
                              gap: 8,
                              fontSize: "var(--fs-xs)",
                              opacity: isReversed ? 0.65 : 1,
                            }}
                          >
                            <div style={{ minWidth: 0 }}>
                              <div
                                style={{
                                  display: "flex",
                                  alignItems: "center",
                                  gap: 6,
                                  flexWrap: "wrap",
                                }}
                              >
                                <span
                                  style={{
                                    textDecoration: isReversed
                                      ? "line-through"
                                      : undefined,
                                    fontWeight: 700,
                                  }}
                                >
                                  {formatCurrencyBrl(s.amount)}
                                </span>
                                <span>
                                  · {PAYMENT_METHOD_LABELS[s.method]} ·{" "}
                                  {formatDateBr(s.settledDateKey)}
                                </span>
                                {isReversed ? (
                                  <StatusPill tone="warn" plain>
                                    Estornado
                                  </StatusPill>
                                ) : (
                                  <StatusPill tone="good" plain>
                                    No caixa
                                  </StatusPill>
                                )}
                              </div>
                              {s.notes ? (
                                <div className="muted">{s.notes}</div>
                              ) : null}
                              {isReversed && s.reverseReason ? (
                                <div style={{ color: "var(--bad)" }}>
                                  Estorno ({formatDateTimeBr(s.reversedAt!, { dateStyle: "short" })}):{" "}
                                  {s.reverseReason}
                                </div>
                              ) : null}
                            </div>

                            {!isReversed && canDelete ? (
                              <button
                                type="button"
                                className="btn btn--sm btn--danger"
                                onClick={() =>
                                  onRequestReverseSettlement(account, s)
                                }
                              >
                                Estornar
                              </button>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>

        <div className="drawer__foot">
          {canEdit && onRequestEditAccount ? (
            <button
              type="button"
              className="btn"
              disabled={!editability.editable}
              title={editability.reason ?? "Editar dados e parcelas"}
              onClick={() => onRequestEditAccount(account)}
            >
              Editar
            </button>
          ) : null}
          {canCancelAccount ? (
            <button
              type="button"
              className="btn btn--danger"
              onClick={() => onRequestCancelAccount(account)}
            >
              Cancelar conta
            </button>
          ) : null}
          <button type="button" className="btn btn--primary" onClick={onClose}>
            Fechar
          </button>
        </div>
      </aside>
    </>
  );
}

