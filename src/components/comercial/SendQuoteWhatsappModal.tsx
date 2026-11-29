"use client";

import { useState, type FormEvent } from "react";
import { formatCurrencyBrl, formatPhoneBr } from "@/lib/format/br";
import type { QuoteDetailView } from "@/lib/comercial/types";
import {
  buildDefaultQuoteWhatsappCaption,
  resolveInitialClientWhatsapp,
} from "@/lib/comercial/whatsapp-quote";

interface SendQuoteWhatsappModalProps {
  open: boolean;
  quote: QuoteDetailView | null;
  onClose: () => void;
  onSent: (result: {
    quote: QuoteDetailView;
    transitionedToSent: boolean;
    phoneSavedToClient: boolean;
    phoneMasked: string;
  }) => void;
}

export function SendQuoteWhatsappModal({
  open,
  quote,
  onClose,
  onSent,
}: SendQuoteWhatsappModalProps) {
  const suggestion = quote
    ? resolveInitialClientWhatsapp(quote.client)
    : { phone: "", source: "none" as const };

  const [phone, setPhone] = useState(() =>
    suggestion.phone ? formatPhoneBr(suggestion.phone) : "",
  );
  const [caption, setCaption] = useState(() =>
    quote
      ? buildDefaultQuoteWhatsappCaption({
          documentCode: quote.documentCode,
          total: quote.total,
          validUntil: quote.validUntil,
          client: quote.client,
        })
      : "",
  );
  const [savePhoneToClient, setSavePhoneToClient] = useState(
    () => suggestion.source !== "whatsapp",
  );
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  if (!open || !quote) return null;

  const isResend = quote.status === "enviado";

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!quote) return;
    setErrorMessage(null);

    const digits = phone.replace(/\D/g, "");
    if (digits.length < 10 || digits.length > 13) {
      setErrorMessage(
        "Informe um número de WhatsApp brasileiro válido com DDD.",
      );
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch(
        `/api/comercial/quotes/${quote.id}/send-whatsapp`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            phone,
            caption,
            savePhoneToClient,
          }),
        },
      );

      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        quote?: QuoteDetailView;
        delivery?: {
          transitionedToSent?: boolean;
          phoneSavedToClient?: boolean;
          phoneMasked?: string;
        };
        error?: string | { message?: string };
      };

      if (!response.ok || !data.ok || !data.quote) {
        const msg =
          typeof data.error === "string"
            ? data.error
            : data.error?.message ??
              "Não foi possível enviar o orçamento em PDF via WhatsApp.";
        setErrorMessage(msg);
        return;
      }

      onSent({
        quote: data.quote,
        transitionedToSent: Boolean(data.delivery?.transitionedToSent),
        phoneSavedToClient: Boolean(data.delivery?.phoneSavedToClient),
        phoneMasked: data.delivery?.phoneMasked ?? phone,
      });
    } catch {
      setErrorMessage(
        "Erro de comunicação ao enviar o orçamento via WhatsApp. O status não foi alterado.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <div
        className="scrim"
        onClick={() => {
          if (!submitting) onClose();
        }}
        aria-hidden="true"
      />
      <div className="modal-wrap">
        <div
          className="modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="send-quote-whatsapp-title"
        >
          <div className="modal__head">
            <div style={{ flex: 1 }}>
              <h2 id="send-quote-whatsapp-title">
                {isResend
                  ? `Reenviar orçamento ${quote.documentCode} via WhatsApp`
                  : `Enviar orçamento ${quote.documentCode} ao cliente`}
              </h2>
              <p>
                O PDF oficial ({`orcamento-${quote.documentCode}.pdf`}) será
                enviado ao cliente pelo WhatsApp configurado na Evolution API.
              </p>
            </div>
            <button
              type="button"
              className="ibtn ibtn--sm ibtn--flat"
              aria-label="Fechar"
              onClick={onClose}
              disabled={submitting}
            >
              ✕
            </button>
          </div>

          <form onSubmit={handleSubmit} noValidate>
            <div className="modal__body" style={{ display: "grid", gap: 14 }}>
              <div
                className="card--well"
                style={{
                  padding: "12px 14px",
                  borderRadius: "12px",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 12,
                  flexWrap: "wrap",
                }}
              >
                <div style={{ display: "grid", gap: 2 }}>
                  <strong style={{ fontSize: "var(--fs-sm)" }}>
                    {quote.client.displayName}
                  </strong>
                  <span
                    style={{
                      fontSize: "var(--fs-xs)",
                      color: "var(--muted)",
                    }}
                  >
                    {quote.documentCode} · Total{" "}
                    <strong>{formatCurrencyBrl(quote.total)}</strong>
                  </span>
                </div>
                <a
                  href={`/api/comercial/quotes/${quote.id}/pdf`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn--sm"
                >
                  Visualizar PDF
                </a>
              </div>

              {errorMessage ? (
                <div
                  role="alert"
                  className="card--well"
                  style={{
                    padding: "10px 12px",
                    borderRadius: "11px",
                    color: "var(--bad)",
                    fontSize: "var(--fs-sm)",
                    fontWeight: 600,
                  }}
                >
                  {errorMessage}
                </div>
              ) : null}

              <label className="field">
                <span>WhatsApp do cliente</span>
                <input
                  className="input"
                  type="tel"
                  placeholder="(34) 99999-9999"
                  value={phone}
                  onChange={(e) => setPhone(formatPhoneBr(e.target.value))}
                  disabled={submitting}
                  required
                />
                <small className="muted">
                  {suggestion.source === "whatsapp"
                    ? "Pré-preenchido com o WhatsApp cadastrado no CRM. Você pode editar se precisar enviar para outro número."
                    : suggestion.source === "business_phone"
                      ? "Sugerido a partir do telefone comercial no CRM — confirme se este número possui WhatsApp."
                      : "Cliente sem WhatsApp cadastrado no CRM. Informe o número com DDD para enviar."}
                </small>
              </label>

              <label
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  fontSize: "var(--fs-sm)",
                  cursor: submitting ? "not-allowed" : "pointer",
                }}
              >
                <input
                  type="checkbox"
                  checked={savePhoneToClient}
                  onChange={(e) => setSavePhoneToClient(e.target.checked)}
                  disabled={submitting}
                />
                <span>
                  Salvar este número como WhatsApp no cadastro do cliente
                </span>
              </label>

              <label className="field">
                <span>Mensagem de acompanhamento (legenda do PDF)</span>
                <textarea
                  className="textarea"
                  rows={4}
                  maxLength={1000}
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  placeholder="Mensagem opcional enviada junto ao arquivo PDF..."
                  disabled={submitting}
                />
              </label>

              {!isResend ? (
                <div className="banner banner--info">
                  Assim que o envio pelo WhatsApp for confirmado, o status deste
                  orçamento será atualizado automaticamente de{" "}
                  <strong>Rascunho</strong> para <strong>Enviado</strong>. Em
                  caso de falha, ele permanecerá em Rascunho.
                </div>
              ) : (
                <div className="banner banner--info">
                  O PDF atualizado será reenviado ao cliente e registrado no
                  histórico do orçamento, mantendo o status{" "}
                  <strong>Enviado</strong>.
                </div>
              )}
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
                  ? "Enviando PDF..."
                  : isResend
                    ? "Reenviar PDF via WhatsApp"
                    : "Enviar PDF via WhatsApp"}
              </button>
            </div>
          </form>
        </div>
      </div>
    </>
  );
}

