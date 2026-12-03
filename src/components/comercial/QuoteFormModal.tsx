"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { formatCurrencyBrl } from "@/lib/format/br";
import type { ClientSummaryOption } from "@/lib/crm/types";
import type { CatalogSelectOption } from "@/lib/catalogo/types";
import type { ClientNoteView } from "@/lib/notas/types";
import { filterCommercialClientsByQuery } from "@/lib/comercial/client-search";
import {
  appendNoteContentToQuoteNotes,
  QUOTE_NOTES_MAX_LENGTH,
  resolveClientNoteContent,
} from "@/lib/comercial/quote-client-notes";
import {
  computeCommercialDocumentTotals,
  type RawCommercialLineInput,
} from "@/lib/comercial/pricing";
import {
  getDefaultValidUntilIso,
  type QuoteDetailView,
} from "@/lib/comercial/types";
import {
  CommercialItemsComposer,
  type EditableCommercialLine,
} from "@/components/comercial/CommercialItemsComposer";
import { CommercialCompanyHeader } from "@/components/comercial/CommercialCompanyHeader";
import { QuoteClientNotesPicker } from "@/components/comercial/QuoteClientNotesPicker";

interface QuoteFormModalProps {
  open: boolean;
  mode: "create" | "edit";
  quote?: QuoteDetailView | null;
  clients: ClientSummaryOption[];
  catalogItems: CatalogSelectOption[];
  canViewClientNotes?: boolean;
  onClose: () => void;
  onSaved: (quote: QuoteDetailView, mode: "create" | "edit") => void;
}

function formatMoneyInput(value: number): string {
  return value.toFixed(2).replace(".", ",");
}

function buildInitialQuoteLines(
  mode: "create" | "edit",
  quote?: QuoteDetailView | null,
): EditableCommercialLine[] {
  if (mode === "edit" && quote && quote.items.length > 0) {
    return quote.items.map((item, idx) => ({
      key: `edit-${item.id}-${idx}`,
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
    }));
  }
  return [];
}

export function QuoteFormModal({
  open,
  mode,
  quote,
  clients,
  catalogItems,
  canViewClientNotes = false,
  onClose,
  onSaved,
}: QuoteFormModalProps) {
  const [clientId, setClientId] = useState(() =>
    mode === "edit" && quote ? quote.clientId : "",
  );
  const [clientSearch, setClientSearch] = useState(() =>
    mode === "edit" && quote ? quote.client.displayName : "",
  );
  const [remoteClients, setRemoteClients] = useState<ClientSummaryOption[]>([]);
  const [loadingClients, setLoadingClients] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);

  const comboboxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const notesTextareaRef = useRef<HTMLTextAreaElement>(null);
  const notesNoticeTimerRef = useRef<number | null>(null);

  const [validUntil, setValidUntil] = useState(() =>
    mode === "edit" && quote ? quote.validUntil : getDefaultValidUntilIso(7),
  );
  const [overallDiscount, setOverallDiscount] = useState(() =>
    mode === "edit" && quote
      ? formatMoneyInput(quote.overallDiscount)
      : "0,00",
  );
  const [notes, setNotes] = useState(() =>
    mode === "edit" && quote ? (quote.notes ?? "") : "",
  );
  const [notesInsertedNotice, setNotesInsertedNotice] = useState<string | null>(
    null,
  );
  const [lines, setLines] = useState<EditableCommercialLine[]>(() =>
    buildInitialQuoteLines(mode, quote),
  );
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const activeClientQuery = clientId ? "" : clientSearch.trim();

  useEffect(() => {
    if (!open || !activeClientQuery) {
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoadingClients(true);
      try {
        const qs = new URLSearchParams({ clientSearch: activeClientQuery });
        const response = await fetch(`/api/comercial/options?${qs.toString()}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const payload = (await response.json().catch(() => ({}))) as {
          ok?: boolean;
          clients?: ClientSummaryOption[];
        };
        if (response.ok && payload.ok && Array.isArray(payload.clients)) {
          setRemoteClients(payload.clients);
        }
      } catch {
        // Ignora abort
      } finally {
        setLoadingClients(false);
      }
    }, 180);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [activeClientQuery, open]);

  useEffect(() => {
    function handleOutsideMouseDown(event: MouseEvent) {
      if (
        comboboxRef.current &&
        !comboboxRef.current.contains(event.target as Node)
      ) {
        setDropdownOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutsideMouseDown);
    return () =>
      document.removeEventListener("mousedown", handleOutsideMouseDown);
  }, []);

  useEffect(() => {
    return () => {
      if (notesNoticeTimerRef.current !== null) {
        window.clearTimeout(notesNoticeTimerRef.current);
      }
    };
  }, []);

  const filteredClients = useMemo(() => {
    const merged = new Map<string, ClientSummaryOption>();
    for (const c of clients) merged.set(c.id, c);
    for (const c of remoteClients) {
      if (!merged.has(c.id)) merged.set(c.id, c);
    }
    const allCandidates = Array.from(merged.values());
    if (clientId || !clientSearch.trim()) {
      return allCandidates;
    }
    return filterCommercialClientsByQuery(allCandidates, clientSearch);
  }, [clientId, clientSearch, clients, remoteClients]);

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

  if (!open) return null;

  function clearClientFieldError() {
    setFieldErrors((prev) => {
      if (!prev.clientId) return prev;
      const next = { ...prev };
      delete next.clientId;
      return next;
    });
  }

  function handleSelectClient(client: ClientSummaryOption) {
    setClientId(client.id);
    setClientSearch(client.display_name);
    setDropdownOpen(false);
    setHighlightedIndex(0);
    clearClientFieldError();
  }

  function handleClearClient() {
    setClientId("");
    setClientSearch("");
    setHighlightedIndex(0);
    setDropdownOpen(true);
    clearClientFieldError();
    inputRef.current?.focus();
  }

  function handleClientInputChange(value: string) {
    setClientSearch(value);
    if (clientId) {
      setClientId("");
    }
    if (!value.trim()) {
      setLoadingClients(false);
    }
    setDropdownOpen(true);
    setHighlightedIndex(0);
    clearClientFieldError();
  }

  function handleClientKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!dropdownOpen) {
        setDropdownOpen(true);
        setHighlightedIndex(0);
        return;
      }
      if (filteredClients.length > 0) {
        setHighlightedIndex((prev) =>
          Math.min(prev + 1, filteredClients.length - 1),
        );
      }
      return;
    }

    if (event.key === "ArrowUp") {
      if (!dropdownOpen) return;
      event.preventDefault();
      setHighlightedIndex((prev) => Math.max(prev - 1, 0));
      return;
    }

    if (event.key === "Enter") {
      if (dropdownOpen && filteredClients[highlightedIndex]) {
        event.preventDefault();
        handleSelectClient(filteredClients[highlightedIndex]);
      }
      return;
    }

    if (event.key === "Escape" && dropdownOpen) {
      event.preventDefault();
      event.stopPropagation();
      setDropdownOpen(false);
    }
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setErrorMessage(null);
    setFieldErrors({});

    if (!clientId) {
      setFieldErrors({ clientId: "Selecione um cliente da lista." });
      inputRef.current?.focus();
      return;
    }

    if (lines.length === 0) {
      setFieldErrors({
        items: "Inclua pelo menos um produto ou serviço no grid antes de salvar.",
      });
      return;
    }

    const trimmedNotesLen = notes.trim().length;
    if (trimmedNotesLen > QUOTE_NOTES_MAX_LENGTH) {
      const excess = trimmedNotesLen - QUOTE_NOTES_MAX_LENGTH;
      setFieldErrors({
        notes: `As observações ultrapassam o limite de ${QUOTE_NOTES_MAX_LENGTH.toLocaleString("pt-BR")} caracteres em ${excess.toLocaleString("pt-BR")} ${excess === 1 ? "caractere" : "caracteres"}.`,
      });
      notesTextareaRef.current?.focus();
      return;
    }

    setSubmitting(true);

    try {
      const payload = {
        clientId,
        validUntil,
        overallDiscount,
        notes: notes.trim() || null,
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
      };

      const url =
        mode === "edit" && quote
          ? `/api/comercial/quotes/${quote.id}`
          : "/api/comercial/quotes";
      const method = mode === "edit" ? "PATCH" : "POST";

      const response = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        quote?: QuoteDetailView;
        error?: { message?: string; fieldErrors?: Record<string, string> };
      };

      if (!response.ok || !data.ok || !data.quote) {
        setErrorMessage(
          data.error?.message ?? "Não foi possível salvar o orçamento.",
        );
        if (data.error?.fieldErrors) {
          setFieldErrors(data.error.fieldErrors);
        }
        return;
      }

      onSaved(data.quote, mode);
    } catch {
      setErrorMessage("Falha de conexão ao salvar o orçamento.");
    } finally {
      setSubmitting(false);
    }
  }

  function handleSelectClientNote(note: ClientNoteView) {
    const { text } = resolveClientNoteContent(note);
    if (!text) return;

    const nextNotes = appendNoteContentToQuoteNotes(notes, text);
    setNotes(nextNotes);
    setFieldErrors((prev) => {
      if (!prev.notes) return prev;
      const copy = { ...prev };
      delete copy.notes;
      return copy;
    });

    setNotesInsertedNotice("Nota inserida nas observações.");
    if (notesNoticeTimerRef.current !== null) {
      window.clearTimeout(notesNoticeTimerRef.current);
    }
    notesNoticeTimerRef.current = window.setTimeout(() => {
      setNotesInsertedNotice(null);
      notesNoticeTimerRef.current = null;
    }, 3500);

    window.requestAnimationFrame(() => {
      const el = notesTextareaRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
      el.scrollTop = el.scrollHeight;
    });
  }

  const trimmedNotesLength = notes.trim().length;
  const notesOverLimit = trimmedNotesLength > QUOTE_NOTES_MAX_LENGTH;
  const notesExcessChars = Math.max(
    0,
    trimmedNotesLength - QUOTE_NOTES_MAX_LENGTH,
  );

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
        aria-labelledby="quote-modal-title"
      >
        <div className="modal modal--xl">
          <form onSubmit={handleSubmit} noValidate>
            <div className="modal__head">
              <div style={{ flex: 1 }}>
                <h2 id="quote-modal-title">
                  {mode === "edit" && quote
                    ? `Editar Orçamento ${quote.documentCode}`
                    : "Novo Orçamento"}
                </h2>
                <p>
                  Combine produtos e serviços do catálogo ou avulsos. Validade
                  padrão de 7 dias; descontos por item e geral calculados sem
                  duplicidade.
                </p>
              </div>
              <button
                type="button"
                className="ibtn ibtn--sm"
                onClick={onClose}
                aria-label="Fechar formulário"
              >
                ✕
              </button>
            </div>

            <div className="modal__body">
              {mode !== "create" ? <CommercialCompanyHeader /> : null}

              {errorMessage ? (
                <div className="banner banner--bad" role="alert">
                  {errorMessage}
                </div>
              ) : null}

              <div className="formgrid">
                <div className="field span2">
                  <span>Cliente *</span>
                  <div className="client-combobox" ref={comboboxRef}>
                    <div className="inwrap inwrap--end">
                      <svg
                        className="ico"
                        viewBox="0 0 24 24"
                        aria-hidden="true"
                      >
                        <circle cx="11" cy="11" r="7" />
                        <path d="m20 20-3.5-3.5" />
                      </svg>
                      <input
                        ref={inputRef}
                        type="text"
                        role="combobox"
                        aria-label="Cliente *"
                        aria-autocomplete="list"
                        aria-expanded={dropdownOpen}
                        aria-controls="quote-client-listbox"
                        aria-activedescendant={
                          dropdownOpen && filteredClients[highlightedIndex]
                            ? `quote-client-opt-${filteredClients[highlightedIndex].id}`
                            : undefined
                        }
                        className={`input ${fieldErrors.clientId ? "is-bad" : ""}`}
                        value={clientSearch}
                        placeholder="Digite parte do nome, contato ou CPF/CNPJ do cliente..."
                        onFocus={() => {
                          setDropdownOpen(true);
                          setHighlightedIndex(0);
                        }}
                        onChange={(e) => handleClientInputChange(e.target.value)}
                        onKeyDown={handleClientKeyDown}
                      />
                      {clientSearch || clientId ? (
                        <button
                          type="button"
                          className="inwrap__toggle"
                          aria-label="Limpar cliente"
                          title="Limpar cliente"
                          onClick={handleClearClient}
                        >
                          <svg
                            className="ico ico--sm"
                            viewBox="0 0 24 24"
                            aria-hidden="true"
                          >
                            <path d="M18 6 6 18M6 6l12 12" />
                          </svg>
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="inwrap__toggle"
                          aria-label={
                            dropdownOpen
                              ? "Fechar lista de clientes"
                              : "Abrir lista de clientes"
                          }
                          onClick={() => {
                            setDropdownOpen((prev) => !prev);
                            setHighlightedIndex(0);
                            inputRef.current?.focus();
                          }}
                        >
                          <svg
                            className="ico ico--sm"
                            viewBox="0 0 24 24"
                            aria-hidden="true"
                          >
                            <path d="m6 9 6 6 6-6" />
                          </svg>
                        </button>
                      )}
                    </div>

                    {dropdownOpen ? (
                      <div
                        id="quote-client-listbox"
                        className="client-combobox__menu"
                        role="listbox"
                        aria-label="Sugestões de clientes"
                      >
                        {loadingClients && filteredClients.length === 0 ? (
                          <div className="client-combobox__empty">
                            Buscando clientes...
                          </div>
                        ) : filteredClients.length === 0 ? (
                          <div className="client-combobox__empty">
                            {clientSearch.trim()
                              ? `Nenhum cliente encontrado para "${clientSearch.trim()}".`
                              : "Nenhum cliente ativo encontrado."}
                          </div>
                        ) : (
                          filteredClients.map((client, idx) => {
                            const isSelected = client.id === clientId;
                            const isActive = idx === highlightedIndex;
                            const showLegal =
                              client.legal_name &&
                              client.legal_name.trim().toLowerCase() !==
                              client.display_name.trim().toLowerCase();
                            return (
                              <button
                                key={client.id}
                                id={`quote-client-opt-${client.id}`}
                                type="button"
                                role="option"
                                aria-selected={isSelected}
                                className={`client-combobox__item ${isActive ? "is-active" : ""} ${isSelected ? "is-selected" : ""}`}
                                onMouseEnter={() => setHighlightedIndex(idx)}
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() => handleSelectClient(client)}
                              >
                                <span className="client-combobox__name">
                                  {client.display_name}
                                </span>
                                <span className="client-combobox__meta">
                                  {client.contact_name}
                                  {showLegal ? ` • ${client.legal_name}` : ""}
                                  {client.document ? ` • ${client.document}` : ""}
                                  {client.city
                                    ? ` • ${client.city}${client.state ? `/${client.state}` : ""}`
                                    : ""}
                                </span>
                              </button>
                            );
                          })
                        )}
                      </div>
                    ) : null}
                  </div>
                  {clientId ? (
                    <small className="client-combobox__status">
                      Cliente selecionado para o orçamento.
                    </small>
                  ) : clientSearch.trim() && !dropdownOpen ? (
                    <small className="muted">
                      Selecione um cliente da lista para vincular ao orçamento.
                    </small>
                  ) : null}
                  {fieldErrors.clientId ? (
                    <small className="bad">{fieldErrors.clientId}</small>
                  ) : null}
                </div>
              </div>

              <CommercialItemsComposer
                lines={lines}
                catalogItems={catalogItems}
                onChange={(nextLines) => {
                  setLines(nextLines);
                  setFieldErrors((prev) => {
                    if (!prev.items) return prev;
                    const copy = { ...prev };
                    delete copy.items;
                    return copy;
                  });
                }}
                title="ITENS DO ORÇAMENTO (PRODUTOS E SERVIÇOS)"
                itemsError={fieldErrors.items}
              />

              <div className="quote-summary-grid">
                <div className="field quote-summary-grid__notes">
                  <div className="quote-notes-head">
                    <label
                      htmlFor="quote-notes-textarea"
                      className="quote-notes-head__label"
                    >
                      Observações da proposta (opcional)
                    </label>
                    {canViewClientNotes ? (
                      <QuoteClientNotesPicker
                        clientId={clientId}
                        clientName={clientId ? clientSearch : undefined}
                        onSelectNote={handleSelectClientNote}
                        disabled={submitting}
                      />
                    ) : null}
                  </div>
                  <textarea
                    id="quote-notes-textarea"
                    ref={notesTextareaRef}
                    className={`textarea ${notesOverLimit || fieldErrors.notes ? "is-bad" : ""}`}
                    value={notes}
                    onChange={(e) => {
                      setNotes(e.target.value);
                      if (fieldErrors.notes) {
                        setFieldErrors((prev) => {
                          if (!prev.notes) return prev;
                          const copy = { ...prev };
                          delete copy.notes;
                          return copy;
                        });
                      }
                    }}
                    placeholder="Escopo técnico, materiais inclusos ou condições comerciais observadas..."
                  />
                  <div className="quote-notes-foot">
                    <div className="quote-notes-foot__status">
                      {notesOverLimit ? (
                        <small className="bad" role="alert">
                          Limite excedido em{" "}
                          {notesExcessChars.toLocaleString("pt-BR")}{" "}
                          {notesExcessChars === 1 ? "caractere" : "caracteres"}.
                          Reduza o texto antes de salvar.
                        </small>
                      ) : fieldErrors.notes ? (
                        <small className="bad" role="alert">
                          {fieldErrors.notes}
                        </small>
                      ) : notesInsertedNotice ? (
                        <small className="quote-notes-foot__ok" role="status">
                          {notesInsertedNotice}
                        </small>
                      ) : canViewClientNotes && !clientId ? (
                        <small className="muted">
                          Selecione um cliente para consultar as notas salvas.
                        </small>
                      ) : null}
                    </div>
                    <small
                      className={`quote-notes-foot__counter ${
                        notesOverLimit
                          ? "is-bad"
                          : trimmedNotesLength >= 3600
                            ? "is-warn"
                            : ""
                      }`}
                    >
                      {trimmedNotesLength.toLocaleString("pt-BR")} /{" "}
                      {QUOTE_NOTES_MAX_LENGTH.toLocaleString("pt-BR")}
                    </small>
                  </div>
                </div>

                <div className="quote-summary-grid__totals">
                  <div className="formgrid">
                    <label className="field">
                      <span>Validade da proposta * (padrão 7 dias)</span>
                      <input
                        type="date"
                        className={`input ${fieldErrors.validUntil ? "is-bad" : ""}`}
                        value={validUntil}
                        onChange={(e) => setValidUntil(e.target.value)}
                        required
                      />
                      {fieldErrors.validUntil ? (
                        <small className="bad">{fieldErrors.validUntil}</small>
                      ) : null}
                    </label>

                    <label className="field">
                      <span>Desconto geral adicional (R$)</span>
                      <input
                        type="text"
                        inputMode="decimal"
                        className={`input ${fieldErrors.overallDiscount ? "is-bad" : ""}`}
                        value={overallDiscount}
                        onChange={(e) => setOverallDiscount(e.target.value)}
                        placeholder="0,00"
                      />
                      {fieldErrors.overallDiscount ? (
                        <small className="bad">
                          {fieldErrors.overallDiscount}
                        </small>
                      ) : null}
                    </label>
                  </div>

                  <div className="doc-totals">
                    <div className="doc-totals__row">
                      <span>Subtotal bruto</span>
                      <strong>
                        {lines.length === 0
                          ? "R$ 0,00"
                          : previewTotals.ok
                            ? formatCurrencyBrl(
                              previewTotals.data.subtotalDecimal,
                            )
                            : "—"}
                      </strong>
                    </div>
                    <div className="doc-totals__row">
                      <span>Desc. por item</span>
                      <strong>
                        {lines.length === 0
                          ? "-R$ 0,00"
                          : previewTotals.ok
                            ? `-${formatCurrencyBrl(previewTotals.data.itemDiscountTotalDecimal)}`
                            : "—"}
                      </strong>
                    </div>
                    <div className="doc-totals__row">
                      <span>Desc. geral</span>
                      <strong>
                        {lines.length === 0
                          ? "-R$ 0,00"
                          : previewTotals.ok
                            ? `-${formatCurrencyBrl(previewTotals.data.overallDiscountDecimal)}`
                            : "—"}
                      </strong>
                    </div>
                    <div className="doc-totals__row doc-totals__final">
                      <span>Total do orçamento</span>
                      <span>
                        {lines.length === 0
                          ? "R$ 0,00"
                          : previewTotals.ok
                            ? formatCurrencyBrl(previewTotals.data.totalDecimal)
                            : "Revise os descontos"}
                      </span>
                    </div>
                  </div>
                </div>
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
                disabled={submitting || (lines.length > 0 && !previewTotals.ok)}
              >
                {submitting
                  ? "Salvando..."
                  : mode === "edit"
                    ? "Salvar alterações"
                    : "Criar orçamento"}
              </button>
            </div>
          </form>
        </div>
      </div>
    </>
  );
}
