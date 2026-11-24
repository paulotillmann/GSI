"use client";

import { useMemo, useState } from "react";
import { formatCurrencyBrl } from "@/lib/format/br";
import type { CatalogSelectOption } from "@/lib/catalogo/types";
import {
  computeCommercialDocumentTotals,
  computePaymentInstallmentPreview,
  parseMoneyCents,
  type RawCommercialLineInput,
} from "@/lib/comercial/pricing";
import {
  getDefaultValidUntilIso,
  getTodayDateIsoBr,
  PAYMENT_METHOD_LABELS,
  type OrderDetailView,
  type PaymentMethodOption,
  type QuoteDetailView,
} from "@/lib/comercial/types";
import {
  CommercialItemsComposer,
  type EditableCommercialLine,
} from "@/components/comercial/CommercialItemsComposer";

interface ConvertQuoteToOrderModalProps {
  open: boolean;
  quote: QuoteDetailView | null;
  catalogItems: CatalogSelectOption[];
  onClose: () => void;
  onConverted: (order: OrderDetailView) => void;
}

function formatMoneyInput(value: number): string {
  return value.toFixed(2).replace(".", ",");
}

function formatDateBrShort(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split("-");
  if (!y || !m || !d) return iso;
  return `${d}/${m}/${y}`;
}

export function ConvertQuoteToOrderModal({
  open,
  quote,
  catalogItems,
  onClose,
  onConverted,
}: ConvertQuoteToOrderModalProps) {
  const [lines, setLines] = useState<EditableCommercialLine[]>(() =>
    quote
      ? quote.items.map((item, idx) => ({
          key: `conv-${item.id}-${idx}`,
          catalogItemId: item.catalogItemId ?? "",
          itemType: item.itemType,
          descriptionSnapshot: item.descriptionSnapshot,
          unitSnapshot: item.unitSnapshot,
          qty: String(item.qty).replace(".", ","),
          suggestedUnitPrice:
            item.suggestedUnitPrice !== null
              ? formatMoneyInput(item.suggestedUnitPrice)
              : null,
          unitPrice: formatMoneyInput(item.unitPrice),
          itemDiscount: formatMoneyInput(item.itemDiscount),
        }))
      : [],
  );
  const [overallDiscount, setOverallDiscount] = useState(() =>
    quote ? formatMoneyInput(quote.overallDiscount) : "0,00",
  );
  const [notes, setNotes] = useState(() => (quote ? (quote.notes ?? "") : ""));
  const [method, setMethod] = useState<PaymentMethodOption>("pix");
  const [downPayment, setDownPayment] = useState("0,00");
  const [downPaymentDate, setDownPaymentDate] = useState(() =>
    getTodayDateIsoBr(),
  );
  const [installmentsCount, setInstallmentsCount] = useState(1);
  const [firstDueDate, setFirstDueDate] = useState(() =>
    getDefaultValidUntilIso(30),
  );
  const [intervalDays, setIntervalDays] = useState(30);
  const [paymentNotes, setPaymentNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const previewTotals = useMemo(() => {
    const rawLines: RawCommercialLineInput[] = lines.map((line) => ({
      catalogItemId: line.catalogItemId || null,
      itemType: line.itemType,
      descriptionSnapshot: line.descriptionSnapshot,
      unitSnapshot: line.unitSnapshot,
      qty: line.qty,
      suggestedUnitPrice: line.suggestedUnitPrice,
      unitPrice: line.unitPrice,
      itemDiscount: line.itemDiscount,
    }));
    return computeCommercialDocumentTotals(rawLines, overallDiscount);
  }, [lines, overallDiscount]);

  const paymentPreview = useMemo(() => {
    if (!previewTotals.ok) return [];
    const downCents = parseMoneyCents(downPayment) ?? 0;
    return computePaymentInstallmentPreview({
      totalCents: previewTotals.data.totalCents,
      downPaymentCents: Math.max(0, downCents),
      downPaymentDate: downCents > 0 ? downPaymentDate : null,
      installmentsCount,
      firstDueDate,
      intervalDays,
    });
  }, [
    previewTotals,
    downPayment,
    downPaymentDate,
    installmentsCount,
    firstDueDate,
    intervalDays,
  ]);

  if (!open || !quote) return null;

  async function handleConfirmConversion(event: React.FormEvent) {
    event.preventDefault();
    if (!quote) return;
    setErrorMessage(null);
    if (lines.length === 0) {
      setErrorMessage(
        "Inclua pelo menos um item no grid antes de confirmar o pedido.",
      );
      return;
    }
    setSubmitting(true);

    try {
      const response = await fetch(`/api/comercial/quotes/${quote.id}/convert`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          notes: notes.trim() || null,
          overallDiscount,
          items: lines.map((line) => ({
            catalogItemId: line.catalogItemId || null,
            itemType: line.itemType,
            descriptionSnapshot: line.descriptionSnapshot.trim(),
            unitSnapshot: line.unitSnapshot.trim(),
            qty: line.qty,
            suggestedUnitPrice: line.suggestedUnitPrice,
            unitPrice: line.unitPrice,
            itemDiscount: line.itemDiscount || "0",
          })),
          paymentTerms: {
            method,
            downPayment,
            downPaymentDate,
            installmentsCount,
            firstDueDate,
            intervalDays,
            notes: paymentNotes.trim() || null,
          },
        }),
      });

      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        order?: OrderDetailView;
        error?: { message?: string };
      };

      if (!response.ok || !data.ok || !data.order) {
        setErrorMessage(
          data.error?.message ??
            "Não foi possível converter o orçamento em pedido.",
        );
        return;
      }

      onConverted(data.order);
    } catch {
      setErrorMessage("Falha de comunicação ao confirmar pedido.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <div
        className="scrim"
        style={{ zIndex: 65 }}
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        className="modal-wrap"
        role="dialog"
        aria-modal="true"
        aria-labelledby="convert-modal-title"
      >
        <div className="modal modal--xl">
          <form onSubmit={handleConfirmConversion} noValidate>
            <div className="modal__head">
              <div style={{ flex: 1 }}>
                <h2 id="convert-modal-title">
                  Converter {quote.documentCode} em Pedido
                </h2>
                <p>
                  Cliente: <strong>{quote.client.displayName}</strong> · Valor
                  original preservado:{" "}
                  <strong>{formatCurrencyBrl(quote.total)}</strong>
                </p>
              </div>
              <button
                type="button"
                className="ibtn ibtn--sm"
                onClick={onClose}
                aria-label="Fechar revisão"
              >
                ✕
              </button>
            </div>

            <div className="modal__body">
              <div className="banner banner--info">
                O orçamento original <strong>{quote.documentCode}</strong>{" "}
                permanece preservado integralmente como snapshot histórico.
                Eventuais ajustes abaixo aplicam-se apenas ao novo Pedido.
              </div>

              {errorMessage ? (
                <div className="banner banner--bad" role="alert">
                  {errorMessage}
                </div>
              ) : null}

              <CommercialItemsComposer
                lines={lines}
                catalogItems={catalogItems}
                onChange={setLines}
                title="REVISÃO DE ITENS DO PEDIDO"
                emptyText="Todos os itens foram removidos. Inclua pelo menos um produto ou serviço acima antes de confirmar o pedido."
              />

              <div className="formgrid">
                <label className="field">
                  <span>Desconto geral do pedido (R$)</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    className="input"
                    value={overallDiscount}
                    onChange={(e) => setOverallDiscount(e.target.value)}
                  />
                </label>

                <label className="field">
                  <span>Observações do pedido</span>
                  <input
                    type="text"
                    className="input"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Ajustes combinados com o cliente..."
                  />
                </label>
              </div>

              <div className="doc-totals">
                <div className="doc-totals__row">
                  <span>Subtotal bruto</span>
                  <strong>
                    {previewTotals.ok
                      ? formatCurrencyBrl(previewTotals.data.subtotalDecimal)
                      : "—"}
                  </strong>
                </div>
                <div className="doc-totals__row">
                  <span>Descontos por item + desconto geral</span>
                  <strong>
                    {previewTotals.ok
                      ? `-${formatCurrencyBrl((previewTotals.data.itemDiscountTotalCents + previewTotals.data.overallDiscountCents) / 100)}`
                      : "—"}
                  </strong>
                </div>
                <div className="doc-totals__row doc-totals__final">
                  <span>Total Confirmado do Pedido</span>
                  <span>
                    {previewTotals.ok
                      ? formatCurrencyBrl(previewTotals.data.totalDecimal)
                      : "—"}
                  </span>
                </div>
              </div>

              <div className="fsection">
                <span className="fsection__title">
                  CONDIÇÕES DE PAGAMENTO E CONTAS A RECEBER
                </span>
              </div>

              <div className="formgrid">
                <label className="field">
                  <span>Forma de pagamento</span>
                  <select
                    className="select"
                    value={method}
                    onChange={(e) =>
                      setMethod(e.target.value as PaymentMethodOption)
                    }
                  >
                    {Object.entries(PAYMENT_METHOD_LABELS).map(
                      ([key, label]) => (
                        <option key={key} value={key}>
                          {label}
                        </option>
                      ),
                    )}
                  </select>
                </label>

                <label className="field">
                  <span>Valor de entrada (R$)</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    className="input"
                    value={downPayment}
                    onChange={(e) => setDownPayment(e.target.value)}
                  />
                </label>

                <label className="field">
                  <span>Data prevista da entrada</span>
                  <input
                    type="date"
                    className="input"
                    value={downPaymentDate}
                    onChange={(e) => setDownPaymentDate(e.target.value)}
                  />
                </label>

                <label className="field">
                  <span>Parcelas do saldo</span>
                  <input
                    type="number"
                    min={1}
                    max={36}
                    className="input"
                    value={installmentsCount}
                    onChange={(e) =>
                      setInstallmentsCount(
                        Math.max(1, Math.min(36, Number(e.target.value) || 1)),
                      )
                    }
                  />
                </label>

                <label className="field">
                  <span>1º vencimento do saldo</span>
                  <input
                    type="date"
                    className="input"
                    value={firstDueDate}
                    onChange={(e) => setFirstDueDate(e.target.value)}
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
                    onChange={(e) =>
                      setIntervalDays(
                        Math.max(1, Math.min(365, Number(e.target.value) || 30)),
                      )
                    }
                  />
                </label>

                <label className="field span2">
                  <span>Observações das condições de pagamento</span>
                  <input
                    type="text"
                    className="input"
                    value={paymentNotes}
                    onChange={(e) => setPaymentNotes(e.target.value)}
                    placeholder="Ex.: 50% na aprovação e saldo na conclusão..."
                  />
                </label>
              </div>

              {paymentPreview.length > 0 ? (
                <div className="doc-line-card">
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 8,
                    }}
                  >
                    <strong style={{ fontSize: "var(--fs-xs)" }}>
                      Parcelas a gerar automaticamente em Contas a Receber
                    </strong>
                    <span className="pill pill--plain">
                      {paymentPreview.length}{" "}
                      {paymentPreview.length === 1 ? "lançamento previsto" : "lançamentos previstos"}
                    </span>
                  </div>
                  <div
                    style={{
                      display: "flex",
                      flexWrap: "wrap",
                      gap: 8,
                    }}
                  >
                    {paymentPreview.map((item, idx) => (
                      <span key={idx} className="pill pill--neutral">
                        {item.kind === "entrada"
                          ? "Entrada"
                          : `Parcela ${item.number}`}{" "}
                        · {formatDateBrShort(item.dueDate)} ·{" "}
                        {formatCurrencyBrl(item.amount)}
                      </span>
                    ))}
                  </div>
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
                Voltar
              </button>
              <button
                type="submit"
                className="btn btn--primary"
                disabled={submitting || (lines.length > 0 && !previewTotals.ok)}
              >
                {submitting
                  ? "Confirmando pedido..."
                  : "Confirmar e Gerar Pedido"}
              </button>
            </div>
          </form>
        </div>
      </div>
    </>
  );
}
