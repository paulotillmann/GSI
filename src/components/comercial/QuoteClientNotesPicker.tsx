"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { formatDateTimeBr } from "@/lib/format/br";
import {
  NOTE_SOURCE_LABELS,
  type ClientNoteView,
  type NotasDashboardData,
} from "@/lib/notas/types";
import {
  buildClientNotePreview,
  filterClientNotesForPicker,
  resolveClientNoteContent,
} from "@/lib/comercial/quote-client-notes";

interface QuoteClientNotesPickerProps {
  clientId: string;
  clientName?: string;
  onSelectNote: (note: ClientNoteView) => void;
  disabled?: boolean;
}

interface LoadedNotesState {
  clientId: string;
  notes: ClientNoteView[];
  error: string | null;
}

interface PopoverGeometry {
  left: number;
  width: number;
  top?: number;
  bottom?: number;
  maxHeight: number;
}

const POPOVER_MARGIN = 12;
const POPOVER_GAP = 6;
const POPOVER_MAX_WIDTH = 420;
const POPOVER_MAX_HEIGHT = 360;
const MIN_NOTES_FOR_SEARCH = 4;

function computePopoverGeometry(triggerEl: HTMLElement): PopoverGeometry {
  const rect = triggerEl.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  const width = Math.min(POPOVER_MAX_WIDTH, Math.max(260, vw - POPOVER_MARGIN * 2));
  const preferredLeft = rect.right - width;
  const left = Math.max(
    POPOVER_MARGIN,
    Math.min(preferredLeft, vw - width - POPOVER_MARGIN),
  );

  const spaceBelow = vh - rect.bottom - POPOVER_MARGIN - POPOVER_GAP;
  const spaceAbove = rect.top - POPOVER_MARGIN - POPOVER_GAP;

  if (spaceBelow >= 260 || spaceBelow >= spaceAbove) {
    return {
      left,
      width,
      top: rect.bottom + POPOVER_GAP,
      maxHeight: Math.max(160, Math.min(POPOVER_MAX_HEIGHT, spaceBelow)),
    };
  }

  return {
    left,
    width,
    bottom: vh - rect.top + POPOVER_GAP,
    maxHeight: Math.max(160, Math.min(POPOVER_MAX_HEIGHT, spaceAbove)),
  };
}

export function QuoteClientNotesPicker({
  clientId,
  clientName,
  onSelectNote,
  disabled = false,
}: QuoteClientNotesPickerProps) {
  const [loaded, setLoaded] = useState<LoadedNotesState | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [reloading, setReloading] = useState(false);
  const [openForClientId, setOpenForClientId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [geometry, setGeometry] = useState<PopoverGeometry | null>(null);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const hasClient = Boolean(clientId);
  const isCurrentLoaded = hasClient && loaded?.clientId === clientId;
  const notes = useMemo(
    () => (isCurrentLoaded && loaded ? loaded.notes : []),
    [isCurrentLoaded, loaded],
  );
  const errorMessage = isCurrentLoaded && loaded ? loaded.error : null;
  const loading = hasClient && (!isCurrentLoaded || reloading);
  const isOpen = hasClient && !disabled && openForClientId === clientId;

  useEffect(() => {
    if (!clientId) {
      return;
    }

    const controller = new AbortController();
    let active = true;

    async function loadNotes() {
      try {
        const qs = new URLSearchParams({ clientId });
        const response = await fetch(`/api/notas?${qs.toString()}`, {
          cache: "no-store",
          signal: controller.signal,
        });

        const payload = (await response.json().catch(() => ({}))) as
          | NotasDashboardData
          | { error?: { message?: string } };

        if (!active) return;

        if (!response.ok || !("notes" in payload) || !Array.isArray(payload.notes)) {
          const msg =
            "error" in payload && payload.error?.message
              ? payload.error.message
              : "Não foi possível carregar as notas salvas do cliente.";
          setLoaded({ clientId, notes: [], error: msg });
          return;
        }

        setLoaded({ clientId, notes: payload.notes, error: null });
      } catch (err) {
        if (!active) return;
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        setLoaded({
          clientId,
          notes: [],
          error: "Falha de conexão ao carregar as notas do cliente.",
        });
      } finally {
        if (active) {
          setReloading(false);
        }
      }
    }

    void loadNotes();

    return () => {
      active = false;
      controller.abort();
    };
  }, [clientId, reloadNonce]);

  useEffect(() => {
    if (!isOpen) return;

    function handlePointerDown(event: MouseEvent) {
      const target = event.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target)) return;
      if (popoverRef.current?.contains(target)) return;
      setOpenForClientId(null);
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setOpenForClientId(null);
        triggerRef.current?.focus();
      }
    }

    function handleReposition(event: Event) {
      const target = event.target as Node | null;
      if (target && popoverRef.current?.contains(target)) {
        return;
      }
      if (!triggerRef.current) return;
      const rect = triggerRef.current.getBoundingClientRect();
      if (rect.bottom < 0 || rect.top > window.innerHeight) {
        setOpenForClientId(null);
        return;
      }
      setGeometry(computePopoverGeometry(triggerRef.current));
    }

    document.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown, true);
    window.addEventListener("resize", handleReposition);
    window.addEventListener("scroll", handleReposition, true);

    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown, true);
      window.removeEventListener("resize", handleReposition);
      window.removeEventListener("scroll", handleReposition, true);
    };
  }, [isOpen]);

  const showSearch = notes.length >= MIN_NOTES_FOR_SEARCH;

  useEffect(() => {
    if (isOpen && showSearch) {
      searchInputRef.current?.focus();
    }
  }, [isOpen, showSearch]);

  const visibleNotes = useMemo(
    () => filterClientNotesForPicker(notes, searchQuery),
    [notes, searchQuery],
  );

  function handleToggle() {
    if (!hasClient || disabled) return;
    if (isOpen) {
      setOpenForClientId(null);
      return;
    }
    if (triggerRef.current) {
      setGeometry(computePopoverGeometry(triggerRef.current));
    }
    setSearchQuery("");
    setOpenForClientId(clientId);
  }

  function handleRetry() {
    if (!clientId) return;
    setReloading(true);
    setReloadNonce((n) => n + 1);
  }

  function handlePickNote(note: ClientNoteView) {
    onSelectNote(note);
    setOpenForClientId(null);
    setSearchQuery("");
  }

  const popoverStyle: CSSProperties | undefined = geometry
    ? {
        left: geometry.left,
        width: geometry.width,
        top: geometry.top,
        bottom: geometry.bottom,
        maxHeight: geometry.maxHeight,
      }
    : undefined;

  return (
    <div className="quote-notes-picker">
      <button
        ref={triggerRef}
        type="button"
        className="btn btn--sm quote-notes-picker__trigger"
        disabled={!hasClient || disabled}
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        aria-controls={isOpen ? "quote-client-notes-popover" : undefined}
        title={
          hasClient
            ? "Consultar notas salvas do cliente para colar nas observações"
            : "Selecione um cliente para consultar as notas salvas"
        }
        onClick={handleToggle}
      >
        <svg className="ico ico--sm" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
          <path d="M14 3v5h5" />
          <path d="M9 13h6M9 17h4" />
        </svg>
        <span>Notas do cliente</span>
        {hasClient ? (
          <span
            className={`quote-notes-picker__count ${!loading && notes.length > 0 ? "is-has-items" : ""}`}
          >
            {loading ? "…" : notes.length}
          </span>
        ) : null}
      </button>

      {isOpen && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={popoverRef}
              id="quote-client-notes-popover"
              className="quote-notes-picker__popover"
              role="dialog"
              aria-label="Notas salvas do cliente"
              style={popoverStyle}
            >
              <div className="quote-notes-picker__head">
                <div className="quote-notes-picker__head-text">
                  <strong>Notas salvas do cliente</strong>
                  {clientName ? (
                    <span className="quote-notes-picker__client">{clientName}</span>
                  ) : null}
                </div>
                <button
                  type="button"
                  className="ibtn ibtn--sm"
                  onClick={() => setOpenForClientId(null)}
                  aria-label="Fechar lista de notas"
                >
                  ✕
                </button>
              </div>

              {showSearch ? (
                <div className="quote-notes-picker__search">
                  <input
                    ref={searchInputRef}
                    type="search"
                    className="input"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Buscar por título ou conteúdo..."
                    aria-label="Buscar notas do cliente"
                  />
                </div>
              ) : null}

              <div className="quote-notes-picker__list">
                {loading ? (
                  <div className="quote-notes-picker__state">
                    Carregando notas do cliente...
                  </div>
                ) : errorMessage ? (
                  <div className="quote-notes-picker__state quote-notes-picker__state--error">
                    <span>{errorMessage}</span>
                    <button
                      type="button"
                      className="btn btn--sm"
                      onClick={handleRetry}
                    >
                      Tentar novamente
                    </button>
                  </div>
                ) : notes.length === 0 ? (
                  <div className="quote-notes-picker__state">
                    Nenhuma nota salva para este cliente.
                  </div>
                ) : visibleNotes.length === 0 ? (
                  <div className="quote-notes-picker__state">
                    Nenhuma nota encontrada para &ldquo;{searchQuery.trim()}&rdquo;.
                  </div>
                ) : (
                  visibleNotes.map((note) => {
                    const { origin } = resolveClientNoteContent(note);
                    const preview = buildClientNotePreview(note, 130);
                    return (
                      <button
                        key={note.id}
                        type="button"
                        className="quote-notes-picker__item"
                        onClick={() => handlePickNote(note)}
                      >
                        <div className="quote-notes-picker__item-top">
                          <span className="quote-notes-picker__item-title">
                            {note.title}
                          </span>
                          <span
                            className={`pill ${note.source === "whatsapp" ? "pill--good" : "pill--plain"} quote-notes-picker__pill`}
                          >
                            {NOTE_SOURCE_LABELS[note.source]}
                          </span>
                        </div>
                        <div className="quote-notes-picker__item-meta">
                          <span>{formatDateTimeBr(note.createdAt)}</span>
                          <span>•</span>
                          <span>
                            {origin === "summary"
                              ? "Resumo da IA"
                              : "Transcrição integral"}
                          </span>
                        </div>
                        {preview ? (
                          <span className="quote-notes-picker__item-preview">
                            {preview}
                          </span>
                        ) : null}
                      </button>
                    );
                  })
                )}
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}

