"use client";

import { useState } from "react";
import Link from "next/link";
import { formatCurrencyBrl, formatDateTimeBr } from "@/lib/format/br";
import {
  COMMERCIAL_ITEM_TYPE_LABELS,
  HISTORY_EVENT_LABELS,
  ORDER_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
  QUOTE_STATUS_LABELS,
  type CommercialLineView,
  type OrderDetailView,
  type OrderStatus,
  type QuoteDetailView,
  type QuoteStatus,
} from "@/lib/comercial/types";
import { StatusPill } from "@/components/ds/StatusStates";
import { CommercialCompanyHeader } from "@/components/comercial/CommercialCompanyHeader";

interface CommercialDetailDrawerProps {
  quote: QuoteDetailView | null;
  order: OrderDetailView | null;
  loading: boolean;
  canEdit: boolean;
  canConvert: boolean;
  onClose: () => void;
  onRequestEditQuote: (quote: QuoteDetailView) => void;
  onRequestSendQuoteWhatsapp: (quote: QuoteDetailView) => void;
  onRequestConvertQuote: (quote: QuoteDetailView) => void;
  onOpenOrderById: (orderId: string) => void;
  onOpenQuoteById: (quoteId: string) => void;
  onMutated: (message: string) => void;
}

function getQuoteTone(status: QuoteStatus) {
  switch (status) {
    case "aprovado":
      return "good" as const;
    case "enviado":
      return "info" as const;
    case "recusado":
    case "cancelado":
      return "bad" as const;
    default:
      return "neutral" as const;
  }
}

function getOrderTone(status: OrderStatus) {
  switch (status) {
    case "concluido":
      return "good" as const;
    case "em_execucao":
      return "warn" as const;
    case "cancelado":
      return "bad" as const;
    default:
      return "info" as const;
  }
}

function formatDateBrOnly(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split("-");
  if (!y || !m || !d) return iso;
  return `${d}/${m}/${y}`;
}

function ItemsMiniTable({ items }: { items: CommercialLineView[] }) {
  return (
    <div style={{ display: "grid", gap: 8 }}>
      {items.map((item) => (
        <div
          key={item.id}
          style={{
            padding: "10px 12px",
            borderRadius: "var(--r-md)",
            background: "var(--card-2)",
            boxShadow: "inset 0 0 0 1px var(--line)",
            display: "grid",
            gap: 4,
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              gap: 8,
              alignItems: "flex-start",
            }}
          >
            <div style={{ minWidth: 0 }}>
              <span
                className={`pill ${item.itemType === "produto" ? "pill--neutral" : "pill--info"}`}
                style={{ marginRight: 6 }}
              >
                {COMMERCIAL_ITEM_TYPE_LABELS[item.itemType]}
              </span>
              <strong style={{ fontSize: "var(--fs-sm)" }}>
                {item.descriptionSnapshot}
              </strong>
            </div>
            <strong
              style={{
                fontSize: "var(--fs-sm)",
                whiteSpace: "nowrap",
                fontVariantNumeric: "tabular-nums",
              }}
            >
              {formatCurrencyBrl(item.lineTotal)}
            </strong>
          </div>
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: "4px 12px",
              fontSize: "var(--fs-xs)",
              color: "var(--muted)",
            }}
          >
            <span>
              {item.qty} {item.unitSnapshot} ×{" "}
              {formatCurrencyBrl(item.unitPrice)}
            </span>
            {item.itemDiscount > 0 ? (
              <span>Desc. item: -{formatCurrencyBrl(item.itemDiscount)}</span>
            ) : null}
            {item.hasManualPriceOverride && item.suggestedUnitPrice !== null ? (
              <span style={{ color: "var(--hl)", fontWeight: 600 }}>
                Catálogo sugeria{" "}
                {formatCurrencyBrl(item.suggestedUnitPrice)} (preço manual)
              </span>
            ) : null}
          </div>
        </div>
      ))}
    </div>
  );
}

export function CommercialDetailDrawer({
  quote,
  order,
  loading,
  canEdit,
  canConvert,
  onClose,
  onRequestEditQuote,
  onRequestSendQuoteWhatsapp,
  onRequestConvertQuote,
  onOpenOrderById,
  onOpenQuoteById,
  onMutated,
}: CommercialDetailDrawerProps) {
  const [tab, setTab] = useState<"resumo" | "original" | "historico">(
    "resumo",
  );
  const [busyAction, setBusyAction] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<{
    kind: "quote" | "order";
    nextStatus: string;
    label: string;
  } | null>(null);
  const [transitionNote, setTransitionNote] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);

  if (!quote && !order && !loading) return null;

  async function applyQuoteTransition(nextStatus: QuoteStatus, note?: string) {
    if (!quote) return;
    setBusyAction(true);
    setActionError(null);
    try {
      const response = await fetch(`/api/comercial/quotes/${quote.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "set_status",
          status: nextStatus,
          note: note?.trim() || null,
        }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: { message?: string };
      };
      if (!response.ok || !data.ok) {
        setActionError(
          data.error?.message ?? "Não foi possível alterar o status.",
        );
        return;
      }
      setPendingConfirm(null);
      setTransitionNote("");
      onMutated(
        `${quote.documentCode} atualizado para ${QUOTE_STATUS_LABELS[nextStatus]}.`,
      );
    } catch {
      setActionError("Falha de conexão ao atualizar orçamento.");
    } finally {
      setBusyAction(false);
    }
  }

  async function applyOrderTransition(nextStatus: OrderStatus, note?: string) {
    if (!order) return;
    setBusyAction(true);
    setActionError(null);
    try {
      const response = await fetch(`/api/comercial/orders/${order.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: nextStatus,
          note: note?.trim() || null,
        }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: { message?: string };
      };
      if (!response.ok || !data.ok) {
        setActionError(
          data.error?.message ?? "Não foi possível alterar o status do pedido.",
        );
        return;
      }
      setPendingConfirm(null);
      setTransitionNote("");
      onMutated(
        `${order.documentCode} atualizado para ${ORDER_STATUS_LABELS[nextStatus]}.`,
      );
    } catch {
      setActionError("Falha de conexão ao atualizar pedido.");
    } finally {
      setBusyAction(false);
    }
  }

  const activeClient = order ? order.client : quote?.client;
  const activeHistory = order ? order.history : (quote?.history ?? []);

  return (
    <>
      <div className="scrim" onClick={onClose} aria-hidden="true" />
      <aside
        className="drawer"
        role="dialog"
        aria-modal="true"
        aria-label={
          order
            ? `Detalhes do Pedido ${order.documentCode}`
            : quote
              ? `Detalhes do Orçamento ${quote.documentCode}`
              : "Detalhes comerciais"
        }
      >
        <div className="drawer__head">
          <div style={{ minWidth: 0, flex: 1 }}>
            {loading ? (
              <h2>Carregando documento...</h2>
            ) : order ? (
              <>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    flexWrap: "wrap",
                  }}
                >
                  <h2>{order.documentCode}</h2>
                  <StatusPill tone={getOrderTone(order.status)}>
                    {ORDER_STATUS_LABELS[order.status]}
                  </StatusPill>
                  <span className="pill pill--plain">
                    Origem: {order.sourceQuoteCode}
                  </span>
                </div>
                <p>
                  Confirmado em{" "}
                  {formatDateTimeBr(order.confirmedAt, {
                    dateStyle: "short",
                    timeStyle: "short",
                  })}
                </p>
              </>
            ) : quote ? (
              <>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    flexWrap: "wrap",
                  }}
                >
                  <h2>{quote.documentCode}</h2>
                  <StatusPill tone={getQuoteTone(quote.status)}>
                    {QUOTE_STATUS_LABELS[quote.status]}
                  </StatusPill>
                  {quote.isExpired ? (
                    <span className="pill pill--warn">Validade vencida</span>
                  ) : null}
                </div>
                <p>
                  Criado em{" "}
                  {formatDateTimeBr(quote.createdAt, {
                    dateStyle: "short",
                  })}{" "}
                  · Validade: {formatDateBrOnly(quote.validUntil)}
                </p>
              </>
            ) : null}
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

        {!loading && (quote || order) ? (
          <div className="drawer__body">
            <CommercialCompanyHeader />

            {/* Stepper Favora DS do Ciclo Comercial Único */}
            <ol className="steps" aria-label="Progresso no ciclo comercial">
              {[
                { label: "Rascunho", step: 0 },
                { label: "Enviado", step: 1 },
                { label: "Confirmado", step: 2 },
                { label: "Em execução", step: 3 },
                { label: "Concluído", step: 4 },
              ].map((node, index, arr) => {
                const currentStep = order
                  ? order.status === "confirmado"
                    ? 2
                    : order.status === "em_execucao"
                      ? 3
                      : order.status === "concluido"
                        ? 4
                        : -1
                  : quote?.status === "rascunho"
                    ? 0
                    : quote?.status === "enviado"
                      ? 1
                      : quote?.status === "aprovado"
                        ? 1.5
                        : -1;
                const isDone = currentStep > node.step;
                const isNow =
                  Math.floor(currentStep) === node.step && currentStep >= 0;
                return (
                  <li
                    key={node.label}
                    className={
                      isDone ? "is-done" : isNow ? "is-now" : undefined
                    }
                  >
                    <span className="steps__dot">
                      {isDone ? "✓" : null}
                    </span>
                    {index < arr.length - 1 ? (
                      <span className="steps__bar">
                        <span
                          className="steps__fill"
                          style={{
                            transform: `scaleX(${isDone ? 1 : 0})`,
                          }}
                        />
                      </span>
                    ) : null}
                    <small>{node.label}</small>
                  </li>
                );
              })}
            </ol>

            {actionError ? (
              <div className="banner banner--bad" role="alert">
                {actionError}
              </div>
            ) : null}

            {quote?.linkedOrder ? (
              <div className="banner banner--info">
                Orçamento convertido manualmente no pedido{" "}
                <strong>{quote.linkedOrder.documentCode}</strong> (
                {ORDER_STATUS_LABELS[quote.linkedOrder.status]}). Este orçamento
                permanece preservado sem edição.
                <div style={{ marginTop: 8 }}>
                  <button
                    type="button"
                    className="btn btn--sm btn--primary"
                    onClick={() => onOpenOrderById(quote.linkedOrder!.id)}
                  >
                    Abrir Pedido {quote.linkedOrder.documentCode}
                  </button>
                </div>
              </div>
            ) : null}

            {activeClient ? (
              <div
                style={{
                  padding: "12px 14px",
                  borderRadius: "var(--r-lg)",
                  background: "var(--card-2)",
                  boxShadow: "inset 0 0 0 1px var(--line)",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 10,
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: "var(--fs-md)" }}>
                    {activeClient.displayName}
                  </div>
                  <div style={{ fontSize: "var(--fs-xs)", color: "var(--muted)" }}>
                    {activeClient.document ?? "Sem CPF/CNPJ"}
                    {activeClient.whatsapp || activeClient.businessPhone
                      ? ` · ${activeClient.whatsapp ?? activeClient.businessPhone}`
                      : ""}
                  </div>
                </div>
                <Link
                  href={`/clientes/${activeClient.id}`}
                  className="btn btn--sm"
                >
                  Ver cliente
                </Link>
              </div>
            ) : null}

            <div className="tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={tab === "resumo"}
                className="tabs__item"
                onClick={() => setTab("resumo")}
              >
                Itens & Valores
              </button>
              {order ? (
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === "original"}
                  className="tabs__item"
                  onClick={() => setTab("original")}
                >
                  Orçamento Original ({order.sourceQuoteCode})
                </button>
              ) : null}
              <button
                type="button"
                role="tab"
                aria-selected={tab === "historico"}
                className="tabs__item"
                onClick={() => setTab("historico")}
              >
                Histórico ({activeHistory.length})
              </button>
            </div>

            {tab === "resumo" ? (
              <>
                <ItemsMiniTable
                  items={order ? order.items : (quote?.items ?? [])}
                />

                <div className="doc-totals">
                  <div className="doc-totals__row">
                    <span>Subtotal bruto</span>
                    <strong>
                      {formatCurrencyBrl(
                        order ? order.subtotal : (quote?.subtotal ?? 0),
                      )}
                    </strong>
                  </div>
                  <div className="doc-totals__row">
                    <span>Descontos por item</span>
                    <strong>
                      -
                      {formatCurrencyBrl(
                        order
                          ? order.itemDiscountTotal
                          : (quote?.itemDiscountTotal ?? 0),
                      )}
                    </strong>
                  </div>
                  <div className="doc-totals__row">
                    <span>Desconto geral</span>
                    <strong>
                      -
                      {formatCurrencyBrl(
                        order
                          ? order.overallDiscount
                          : (quote?.overallDiscount ?? 0),
                      )}
                    </strong>
                  </div>
                  <div className="doc-totals__row doc-totals__final">
                    <span>Total</span>
                    <span>
                      {formatCurrencyBrl(
                        order ? order.total : (quote?.total ?? 0),
                      )}
                    </span>
                  </div>
                </div>

                {(order ? order.notes : quote?.notes) ? (
                  <div className="doc-line-card">
                    <span
                      style={{
                        fontSize: "var(--fs-2xs)",
                        fontWeight: 700,
                        color: "var(--muted)",
                      }}
                    >
                      OBSERVAÇÕES
                    </span>
                    <p style={{ fontSize: "var(--fs-sm)" }}>
                      {order ? order.notes : quote?.notes}
                    </p>
                  </div>
                ) : null}

                {order?.paymentTerms ? (
                  <div className="doc-line-card">
                    <span
                      style={{
                        fontSize: "var(--fs-2xs)",
                        fontWeight: 700,
                        color: "var(--muted)",
                      }}
                    >
                      CONDIÇÕES DE PAGAMENTO (CONTAS A RECEBER)
                    </span>
                    <div style={{ fontSize: "var(--fs-sm)" }}>
                      <strong>
                        {PAYMENT_METHOD_LABELS[order.paymentTerms.method] ??
                          order.paymentTerms.method}
                      </strong>{" "}
                      · Entrada:{" "}
                      {formatCurrencyBrl(order.paymentTerms.downPayment)} ·{" "}
                      {order.paymentTerms.installmentsCount} parcela(s)
                    </div>
                    {order.paymentTerms.notes ? (
                      <div
                        style={{ fontSize: "var(--fs-xs)", color: "var(--muted)" }}
                      >
                        {order.paymentTerms.notes}
                      </div>
                    ) : null}
                    {Array.isArray(order.paymentTerms.schedule) &&
                      order.paymentTerms.schedule.length > 0 ? (
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                        {order.paymentTerms.schedule.map((s, idx) => (
                          <span key={idx} className="pill pill--plain">
                            {s.kind === "entrada"
                              ? "Entrada"
                              : `Parcela ${s.number}`}{" "}
                            · {formatDateBrOnly(s.dueDate)} ·{" "}
                            {formatCurrencyBrl(s.amount)}
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </>
            ) : null}

            {tab === "original" && order ? (
              <div style={{ display: "grid", gap: 12 }}>
                <div className="banner banner--info">
                  Snapshot integral preservado de{" "}
                  <strong>{order.preservedQuote.documentCode}</strong> (total{" "}
                  <strong>
                    {formatCurrencyBrl(order.preservedQuote.total)}
                  </strong>
                  ).
                  <div style={{ marginTop: 8, display: "flex", gap: 8 }}>
                    <button
                      type="button"
                      className="btn btn--sm"
                      onClick={() => onOpenQuoteById(order.preservedQuote.id)}
                    >
                      Ver ficha do orçamento
                    </button>
                    <a
                      href={`/api/comercial/quotes/${order.preservedQuote.id}/pdf`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn--sm"
                    >
                      PDF do orçamento original
                    </a>
                  </div>
                </div>
                <ItemsMiniTable items={order.preservedQuote.items} />
              </div>
            ) : null}

            {tab === "historico" ? (
              <div style={{ display: "grid", gap: 8 }}>
                {activeHistory.length === 0 ? (
                  <p style={{ color: "var(--muted)", fontSize: "var(--fs-sm)" }}>
                    Nenhum evento registrado.
                  </p>
                ) : (
                  activeHistory.map((ev) => (
                    <div key={ev.id} className="doc-line-card">
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          gap: 8,
                          fontSize: "var(--fs-xs)",
                        }}
                      >
                        <strong>
                          {HISTORY_EVENT_LABELS[ev.eventType] ?? ev.eventType}
                        </strong>
                        <span style={{ color: "var(--muted)" }}>
                          {formatDateTimeBr(ev.createdAt, {
                            dateStyle: "short",
                            timeStyle: "short",
                          })}
                        </span>
                      </div>
                      {ev.fromStatus || ev.toStatus ? (
                        <div
                          style={{
                            fontSize: "var(--fs-xs)",
                            color: "var(--muted)",
                          }}
                        >
                          {ev.fromStatus ? `${ev.fromStatus} -> ` : ""}
                          <strong>{ev.toStatus ?? ""}</strong>
                          {ev.actorName ? ` · por ${ev.actorName}` : ""}
                        </div>
                      ) : null}
                      {ev.note ? (
                        <div style={{ fontSize: "var(--fs-xs)" }}>
                          {ev.note}
                        </div>
                      ) : null}
                    </div>
                  ))
                )}
              </div>
            ) : null}

            {pendingConfirm ? (
              <div className="doc-line-card">
                <strong style={{ fontSize: "var(--fs-sm)" }}>
                  Confirmar: {pendingConfirm.label}
                </strong>
                <label className="field">
                  <span>Observação do movimento (opcional)</span>
                  <input
                    type="text"
                    className="input"
                    value={transitionNote}
                    onChange={(e) => setTransitionNote(e.target.value)}
                    placeholder="Motivo ou observação..."
                  />
                </label>
                <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
                  <button
                    type="button"
                    className="btn btn--sm"
                    onClick={() => setPendingConfirm(null)}
                    disabled={busyAction}
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    className="btn btn--sm btn--primary"
                    disabled={busyAction}
                    onClick={() => {
                      if (pendingConfirm.kind === "quote") {
                        void applyQuoteTransition(
                          pendingConfirm.nextStatus as QuoteStatus,
                          transitionNote,
                        );
                      } else {
                        void applyOrderTransition(
                          pendingConfirm.nextStatus as OrderStatus,
                          transitionNote,
                        );
                      }
                    }}
                  >
                    {busyAction ? "Confirmando..." : "Confirmar alteração"}
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        {!loading && (quote || order) ? (
          <div className="drawer__foot">
            <a
              href={
                order
                  ? `/api/comercial/orders/${order.id}/pdf`
                  : `/api/comercial/quotes/${quote!.id}/pdf`
              }
              target="_blank"
              rel="noopener noreferrer"
              className="btn"
            >
              Emitir PDF
            </a>

            {quote && !quote.linkedOrder ? (
              <>
                {canEdit &&
                  quote.status !== "recusado" &&
                  quote.status !== "cancelado" ? (
                  <button
                    type="button"
                    className="btn"
                    onClick={() => onRequestEditQuote(quote)}
                    disabled={busyAction}
                  >
                    Editar
                  </button>
                ) : null}

                {canEdit &&
                (quote.status === "rascunho" || quote.status === "enviado") ? (
                  <button
                    type="button"
                    className="btn"
                    disabled={busyAction}
                    onClick={() => onRequestSendQuoteWhatsapp(quote)}
                  >
                    {quote.status === "enviado"
                      ? "Reenviar ao cliente"
                      : "Enviar ao cliente"}
                  </button>
                ) : null}

                {canEdit &&
                  (quote.status === "rascunho" || quote.status === "enviado") ? (
                  <button
                    type="button"
                    className="btn"
                    disabled={busyAction}
                    onClick={() =>
                      setPendingConfirm({
                        kind: "quote",
                        nextStatus: "aprovado",
                        label: `Aprovar orçamento ${quote.documentCode}`,
                      })
                    }
                  >
                    Aprovar
                  </button>
                ) : null}

                {canEdit &&
                  quote.status !== "recusado" &&
                  quote.status !== "cancelado" ? (
                  <button
                    type="button"
                    className="btn btn--ghost btn--danger"
                    disabled={busyAction}
                    onClick={() =>
                      setPendingConfirm({
                        kind: "quote",
                        nextStatus: "recusado",
                        label: `Recusar orçamento ${quote.documentCode}`,
                      })
                    }
                  >
                    Recusar
                  </button>
                ) : null}

                {canEdit &&
                  (quote.status === "recusado" || quote.status === "cancelado") ? (
                  <button
                    type="button"
                    className="btn"
                    disabled={busyAction}
                    onClick={() => void applyQuoteTransition("rascunho")}
                  >
                    Reabrir p/ Rascunho
                  </button>
                ) : null}

                {canConvert &&
                  quote.status !== "recusado" &&
                  quote.status !== "cancelado" ? (
                  <button
                    type="button"
                    className="btn btn--primary"
                    disabled={busyAction}
                    onClick={() => onRequestConvertQuote(quote)}
                  >
                    Converter em pedido
                  </button>
                ) : null}
              </>
            ) : null}

            {order && canEdit ? (
              <>
                {order.status === "confirmado" ? (
                  <>
                    <button
                      type="button"
                      className="btn btn--primary"
                      disabled={busyAction}
                      onClick={() => void applyOrderTransition("em_execucao")}
                    >
                      Iniciar execução
                    </button>
                    <button
                      type="button"
                      className="btn"
                      disabled={busyAction}
                      onClick={() =>
                        setPendingConfirm({
                          kind: "order",
                          nextStatus: "concluido",
                          label: `Concluir pedido ${order.documentCode}`,
                        })
                      }
                    >
                      Concluir pedido
                    </button>
                  </>
                ) : null}
                {order.status === "em_execucao" ? (
                  <>
                    <button
                      type="button"
                      className="btn"
                      disabled={busyAction}
                      onClick={() => void applyOrderTransition("confirmado")}
                    >
                      Voltar p/ Confirmado
                    </button>
                    <button
                      type="button"
                      className="btn btn--primary"
                      disabled={busyAction}
                      onClick={() =>
                        setPendingConfirm({
                          kind: "order",
                          nextStatus: "concluido",
                          label: `Concluir pedido ${order.documentCode}`,
                        })
                      }
                    >
                      Concluir pedido
                    </button>
                  </>
                ) : null}
                {order.status === "concluido" ? (
                  <>
                    <button
                      type="button"
                      className="btn"
                      disabled={busyAction}
                      onClick={() =>
                        setPendingConfirm({
                          kind: "order",
                          nextStatus: "confirmado",
                          label: `Reabrir pedido ${order.documentCode} para Pedido Confirmado`,
                        })
                      }
                    >
                      Voltar p/ Confirmado
                    </button>
                    <button
                      type="button"
                      className="btn btn--primary"
                      disabled={busyAction}
                      onClick={() =>
                        setPendingConfirm({
                          kind: "order",
                          nextStatus: "em_execucao",
                          label: `Reabrir pedido ${order.documentCode} para Em Execução`,
                        })
                      }
                    >
                      Reabrir p/ Em Execução
                    </button>
                  </>
                ) : null}
                {order.status === "cancelado" ? (
                  <button
                    type="button"
                    className="btn btn--primary"
                    disabled={busyAction}
                    onClick={() =>
                      setPendingConfirm({
                        kind: "order",
                        nextStatus: "confirmado",
                        label: `Reabrir pedido ${order.documentCode} para Pedido Confirmado (reativa a Conta a Receber no Financeiro)`,
                      })
                    }
                  >
                    Reabrir p/ Confirmado
                  </button>
                ) : null}
                {order.status !== "concluido" && order.status !== "cancelado" ? (
                  <button
                    type="button"
                    className="btn btn--ghost btn--danger"
                    disabled={busyAction}
                    onClick={() =>
                      setPendingConfirm({
                        kind: "order",
                        nextStatus: "cancelado",
                        label: `Cancelar pedido ${order.documentCode}`,
                      })
                    }
                  >
                    Cancelar pedido
                  </button>
                ) : null}
              </>
            ) : null}
          </div>
        ) : null}
      </aside>
    </>
  );
}
