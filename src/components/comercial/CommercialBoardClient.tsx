"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { formatCurrencyBrl } from "@/lib/format/br";
import type { ClientSummaryOption } from "@/lib/crm/types";
import type { CatalogSelectOption } from "@/lib/catalogo/types";
import {
  COMMERCIAL_KANBAN_COLUMNS,
  ORDER_STATUS_LABELS,
  type CommercialBoardCard,
  type CommercialBoardResult,
  type CommercialTableRow,
  type KanbanColumnId,
  type OrderDetailView,
  type OrderStatus,
  type QuoteDetailView,
  type QuoteStatus,
} from "@/lib/comercial/types";
import { EmptyState, StatusPill } from "@/components/ds/StatusStates";
import { QuoteFormModal } from "@/components/comercial/QuoteFormModal";
import { ConvertQuoteToOrderModal } from "@/components/comercial/ConvertQuoteToOrderModal";
import { SendQuoteWhatsappModal } from "@/components/comercial/SendQuoteWhatsappModal";
import { CommercialDetailDrawer } from "@/components/comercial/CommercialDetailDrawer";

interface CommercialBoardClientProps {
  initialData: CommercialBoardResult;
  initialClients: ClientSummaryOption[];
  initialCatalogItems: CatalogSelectOption[];
  canCreate: boolean;
  canEdit: boolean;
  canViewClientNotes: boolean;
  initialActiveQuote?: QuoteDetailView | null;
  initialActiveOrder?: OrderDetailView | null;
}

interface PendingDragConfirm {
  card: CommercialBoardCard;
  targetColumn: KanbanColumnId;
  mode: "close_quote" | "conclude_order" | "cancel_order" | "reopen_order";
  chosenStatus: QuoteStatus | OrderStatus;
  note: string;
}

function formatDateBrShort(iso: string | null): string {
  if (!iso) return "—";
  const [y, m, d] = iso.slice(0, 10).split("-");
  if (!y || !m || !d) return iso;
  return `${d}/${m}/${y}`;
}

function getStatusPillTone(kind: "quote" | "order", status: string) {
  if (kind === "quote") {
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

export function CommercialBoardClient({
  initialData,
  initialClients,
  initialCatalogItems,
  canCreate,
  canEdit,
  canViewClientNotes,
  initialActiveQuote = null,
  initialActiveOrder = null,
}: CommercialBoardClientProps) {
  const [board, setBoard] = useState<CommercialBoardResult>(initialData);
  const [clients, setClients] = useState<ClientSummaryOption[]>(initialClients);
  const [catalogItems, setCatalogItems] =
    useState<CatalogSelectOption[]>(initialCatalogItems);

  const [viewMode, setViewMode] = useState<"kanban" | "table">("kanban");
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<"all" | "quote" | "order">("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [loading, setLoading] = useState(false);

  const [draggingKey, setDraggingKey] = useState<string | null>(null);
  const [dragOverColumn, setDragOverColumn] = useState<KanbanColumnId | null>(
    null,
  );
  const [pendingDragConfirm, setPendingDragConfirm] =
    useState<PendingDragConfirm | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const [quoteModalOpen, setQuoteModalOpen] = useState(false);
  const [quoteModalMode, setQuoteModalMode] = useState<"create" | "edit">(
    "create",
  );
  const [editingQuote, setEditingQuote] = useState<QuoteDetailView | null>(
    null,
  );

  const [convertModalOpen, setConvertModalOpen] = useState(false);
  const [convertingQuote, setConvertingQuote] =
    useState<QuoteDetailView | null>(null);

  const [sendWhatsappOpen, setSendWhatsappOpen] = useState(false);
  const [sendingWhatsappQuote, setSendingWhatsappQuote] =
    useState<QuoteDetailView | null>(null);

  const [drawerLoading, setDrawerLoading] = useState(false);
  const [activeQuote, setActiveQuote] = useState<QuoteDetailView | null>(
    initialActiveQuote,
  );
  const [activeOrder, setActiveOrder] = useState<OrderDetailView | null>(
    initialActiveOrder,
  );

  const [toast, setToast] = useState<{ text: string; warn?: boolean } | null>(
    null,
  );
  const isFirstMount = useRef(true);

  const notify = useCallback((text: string, warn = false) => {
    setToast({ text, warn });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 4600);
    return () => window.clearTimeout(t);
  }, [toast]);

  const fetchBoard = useCallback(
    async (params: {
      search: string;
      typeFilter: "all" | "quote" | "order";
      statusFilter: string;
    }) => {
      setLoading(true);
      try {
        const qs = new URLSearchParams();
        if (params.search.trim()) qs.set("search", params.search.trim());
        if (params.typeFilter !== "all") qs.set("type", params.typeFilter);
        if (params.statusFilter !== "all")
          qs.set("status", params.statusFilter);

        const response = await fetch(`/api/comercial/board?${qs.toString()}`, {
          cache: "no-store",
        });
        const data = (await response.json().catch(() => ({}))) as {
          ok?: boolean;
          cards?: CommercialBoardResult["cards"];
          tableRows?: CommercialBoardResult["tableRows"];
          allQuotesCount?: number;
          allOrdersCount?: number;
          counts?: CommercialBoardResult["counts"];
          error?: { message?: string };
        };
        if (!response.ok || !data.ok) {
          notify(
            data.error?.message ?? "Erro ao atualizar painel comercial.",
            true,
          );
          return;
        }
        setBoard({
          cards: data.cards ?? [],
          tableRows: data.tableRows ?? [],
          allQuotesCount: data.allQuotesCount ?? 0,
          allOrdersCount: data.allOrdersCount ?? 0,
          counts: data.counts ?? initialData.counts,
        });
      } finally {
        setLoading(false);
      }
    },
    [initialData.counts, notify],
  );

  const refreshOptions = useCallback(async () => {
    try {
      const response = await fetch("/api/comercial/options", {
        cache: "no-store",
      });
      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        clients?: ClientSummaryOption[];
        catalogItems?: CatalogSelectOption[];
      };
      if (response.ok && data.ok) {
        if (data.clients) setClients(data.clients);
        if (data.catalogItems) setCatalogItems(data.catalogItems);
      }
    } catch {
      // Silencioso: fallback mantém lista inicial
    }
  }, []);

  useEffect(() => {
    if (isFirstMount.current) {
      isFirstMount.current = false;
      return;
    }
    const timer = window.setTimeout(() => {
      void fetchBoard({ search, typeFilter, statusFilter });
    }, 220);
    return () => window.clearTimeout(timer);
  }, [search, typeFilter, statusFilter, fetchBoard]);

  const openQuoteDetail = useCallback(
    async (quoteId: string) => {
      setActiveOrder(null);
      setDrawerLoading(true);
      try {
        const response = await fetch(`/api/comercial/quotes/${quoteId}`, {
          cache: "no-store",
        });
        const data = (await response.json().catch(() => ({}))) as {
          ok?: boolean;
          quote?: QuoteDetailView;
          error?: { message?: string };
        };
        if (!response.ok || !data.ok || !data.quote) {
          notify(
            data.error?.message ?? "Não foi possível abrir o orçamento.",
            true,
          );
          setActiveQuote(null);
          return;
        }
        setActiveQuote(data.quote);
      } finally {
        setDrawerLoading(false);
      }
    },
    [notify],
  );

  const openOrderDetail = useCallback(
    async (orderId: string) => {
      setActiveQuote(null);
      setDrawerLoading(true);
      try {
        const response = await fetch(`/api/comercial/orders/${orderId}`, {
          cache: "no-store",
        });
        const data = (await response.json().catch(() => ({}))) as {
          ok?: boolean;
          order?: OrderDetailView;
          error?: { message?: string };
        };
        if (!response.ok || !data.ok || !data.order) {
          notify(
            data.error?.message ?? "Não foi possível abrir o pedido.",
            true,
          );
          setActiveOrder(null);
          return;
        }
        setActiveOrder(data.order);
      } finally {
        setDrawerLoading(false);
      }
    },
    [notify],
  );

  const openConvertModalForQuoteId = useCallback(
    async (quoteId: string) => {
      await refreshOptions();
      const response = await fetch(`/api/comercial/quotes/${quoteId}`, {
        cache: "no-store",
      });
      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        quote?: QuoteDetailView;
        error?: { message?: string };
      };
      if (!response.ok || !data.ok || !data.quote) {
        notify(
          data.error?.message ?? "Não foi possível carregar o orçamento para revisão.",
          true,
        );
        return;
      }
      setConvertingQuote(data.quote);
      setConvertModalOpen(true);
    },
    [notify, refreshOptions],
  );

  const openSendWhatsappModalForQuoteId = useCallback(
    async (quoteId: string) => {
      const response = await fetch(`/api/comercial/quotes/${quoteId}`, {
        cache: "no-store",
      });
      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        quote?: QuoteDetailView;
        error?: { message?: string };
      };
      if (!response.ok || !data.ok || !data.quote) {
        notify(
          data.error?.message ??
            "Não foi possível carregar o orçamento para envio via WhatsApp.",
          true,
        );
        return;
      }
      setSendingWhatsappQuote(data.quote);
      setSendWhatsappOpen(true);
    },
    [notify],
  );

  const cardsByColumn = useMemo(() => {
    const map = new Map<KanbanColumnId, CommercialBoardCard[]>();
    for (const col of COMMERCIAL_KANBAN_COLUMNS) {
      map.set(col.id, []);
    }
    for (const card of board.cards) {
      map.get(card.columnId)?.push(card);
    }
    return map;
  }, [board.cards]);

  async function executeCardStatusTransition(
    card: CommercialBoardCard,
    nextStatus: QuoteStatus | OrderStatus,
    note?: string,
  ) {
    const url =
      card.entityKind === "quote"
        ? `/api/comercial/quotes/${card.entityId}`
        : `/api/comercial/orders/${card.entityId}`;
    const payload =
      card.entityKind === "quote"
        ? { action: "set_status", status: nextStatus, note: note || null }
        : { status: nextStatus, note: note || null };

    const response = await fetch(url, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = (await response.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: { message?: string };
    };
    if (!response.ok || !data.ok) {
      notify(
        data.error?.message ?? "Não foi possível mover o cartão.",
        true,
      );
      return false;
    }

    await fetchBoard({ search, typeFilter, statusFilter });
    notify(`${card.documentCode} movido com sucesso.`);
    return true;
  }

  function handleDropOnColumn(targetColumn: KanbanColumnId) {
    setDragOverColumn(null);
    if (!draggingKey) return;
    const card = board.cards.find((c) => c.boardKey === draggingKey);
    setDraggingKey(null);
    if (!card || card.columnId === targetColumn) return;

    if (!canEdit) {
      notify("Você não possui permissão para mover cards no Kanban.", true);
      return;
    }

    if (card.entityKind === "quote") {
      // Arrastar qualquer orçamento aberto para Pedido Confirmado abre a revisão manual
      if (targetColumn === "order:confirmado") {
        if (card.status === "recusado" || card.status === "cancelado") {
          notify(
            "Reabra o orçamento para rascunho antes de convertê-lo em pedido.",
            true,
          );
          return;
        }
        void openConvertModalForQuoteId(card.entityId);
        return;
      }

      if (
        targetColumn === "order:em_execucao" ||
        targetColumn === "order:concluido"
      ) {
        notify(
          "Arraste o orçamento para 'Pedido Confirmado' ou clique em 'Converter em pedido' para revisar e gerar o pedido primeiro.",
          true,
        );
        return;
      }

      if (targetColumn === "closed") {
        setPendingDragConfirm({
          card,
          targetColumn,
          mode: "close_quote",
          chosenStatus: "recusado",
          note: "",
        });
        return;
      }

      if (targetColumn === "quote:enviado" && card.status === "rascunho") {
        void openSendWhatsappModalForQuoteId(card.entityId);
        return;
      }

      const nextStatus: QuoteStatus =
        targetColumn === "quote:enviado" ? "enviado" : "rascunho";
      void executeCardStatusTransition(card, nextStatus);
      return;
    }

    // Card é Pedido
    if (
      targetColumn === "quote:rascunho" ||
      targetColumn === "quote:enviado"
    ) {
      notify(
        "Pedidos já confirmados não podem retornar às etapas de orçamento.",
        true,
      );
      return;
    }

    if (targetColumn === "order:concluido") {
      setPendingDragConfirm({
        card,
        targetColumn,
        mode: card.status === "cancelado" ? "reopen_order" : "conclude_order",
        chosenStatus: "concluido",
        note: "",
      });
      return;
    }

    if (targetColumn === "closed") {
      setPendingDragConfirm({
        card,
        targetColumn,
        mode: "cancel_order",
        chosenStatus: "cancelado",
        note: "",
      });
      return;
    }

    const nextOrderStatus: OrderStatus =
      targetColumn === "order:em_execucao" ? "em_execucao" : "confirmado";

    if (card.status === "concluido" || card.status === "cancelado") {
      setPendingDragConfirm({
        card,
        targetColumn,
        mode: "reopen_order",
        chosenStatus: nextOrderStatus,
        note: "",
      });
      return;
    }

    void executeCardStatusTransition(card, nextOrderStatus);
  }

  return (
    <section>
      <div className="phead">
        <div className="phead__text">
          <h1>Orçamentos e Pedidos</h1>
          <p>
            Ciclo comercial unificado em Kanban único, propostas com produtos e
            serviços mistos, PDF e conversão manual para pedido.
          </p>
        </div>
        <div className="phead__actions">
          {canCreate ? (
            <button
              type="button"
              className="btn btn--primary"
              onClick={async () => {
                await refreshOptions();
                setEditingQuote(null);
                setQuoteModalMode("create");
                setQuoteModalOpen(true);
              }}
            >
              + Novo Orçamento
            </button>
          ) : null}
        </div>
      </div>

      {/* KPIs do ciclo comercial */}
      <div className="kpis kpis--scroll" aria-label="Resumo comercial">
        <article className="kpi" data-tile="1">
          <div className="kpi__head">
            <span className="kpi__label">Ciclo Comercial Ativo</span>
          </div>
          <div className="kpi__value">{board.counts.totalActiveCycle}</div>
          <div className="kpi__foot">
            <span className="kpi__comp">
              {board.allQuotesCount} orçamento(s) · {board.allOrdersCount}{" "}
              pedido(s)
            </span>
          </div>
        </article>

        <article className="kpi" data-tile="2">
          <div className="kpi__head">
            <span className="kpi__label">Prontos p/ Converter</span>
          </div>
          <div className="kpi__value">{board.counts.quotesApproved}</div>
          <div className="kpi__foot">
            <span className="kpi__comp">Orçamentos aprovados no Kanban</span>
          </div>
        </article>

        <article className="kpi" data-tile="3">
          <div className="kpi__head">
            <span className="kpi__label">Pedidos em Andamento</span>
          </div>
          <div className="kpi__value">{board.counts.ordersActive}</div>
          <div className="kpi__foot">
            <span className="kpi__comp">
              {board.counts.ordersConcluded} concluído(s)
            </span>
          </div>
        </article>

        <article className="kpi" data-tile="4">
          <div className="kpi__head">
            <span className="kpi__label">Volume em Ciclo Aberto</span>
          </div>
          <div className="kpi__value">
            {formatCurrencyBrl(board.counts.pipelineValue)}
          </div>
          <div className="kpi__foot">
            <span className="kpi__comp">Exclui recusados e cancelados</span>
          </div>
        </article>
      </div>

      {/* Barra de filtros + Alternador Kanban / Tabela */}
      <div className="card" style={{ marginBottom: 16 }}>
        <div className="toolbar">
          <div className="searchbox">
            <input
              type="search"
              className="input"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por #ORC, #PED ou cliente..."
              aria-label="Buscar orçamentos e pedidos"
            />
          </div>

          <div className="chips" role="group" aria-label="Filtrar por tipo">
            <button
              type="button"
              className="chip"
              aria-pressed={typeFilter === "all"}
              onClick={() => setTypeFilter("all")}
            >
              Todos
            </button>
            <button
              type="button"
              className="chip"
              aria-pressed={typeFilter === "quote"}
              onClick={() => setTypeFilter("quote")}
            >
              Orçamentos
              <span className="badge">{board.allQuotesCount}</span>
            </button>
            <button
              type="button"
              className="chip"
              aria-pressed={typeFilter === "order"}
              onClick={() => setTypeFilter("order")}
            >
              Pedidos
              <span className="badge">{board.allOrdersCount}</span>
            </button>
          </div>

          <select
            className="select select--sm"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filtrar por status"
            style={{ width: "auto", minWidth: 165 }}
          >
            <option value="all">Todos os status</option>
            <option value="rascunho">Rascunho</option>
            <option value="enviado">Enviado</option>
            <option value="aprovado">Aprovado</option>
            <option value="confirmado">Pedido Confirmado</option>
            <option value="em_execucao">Em Execução</option>
            <option value="concluido">Concluído</option>
            <option value="closed">Recusados / Cancelados</option>
          </select>

          <div className="seg" role="group" aria-label="Modo de visualização">
            <button
              type="button"
              className="seg__btn"
              aria-pressed={viewMode === "kanban"}
              onClick={() => setViewMode("kanban")}
            >
              Kanban único
            </button>
            <button
              type="button"
              className="seg__btn"
              aria-pressed={viewMode === "table"}
              onClick={() => setViewMode("table")}
            >
              Tabela
            </button>
          </div>
        </div>
      </div>

      {/* Visão Kanban Único */}
      {viewMode === "kanban" ? (
        <div className="kanban-wrap">
          <div className="kanban" aria-label="Kanban único comercial">
            {COMMERCIAL_KANBAN_COLUMNS.map((col) => {
              const colCards = cardsByColumn.get(col.id) ?? [];
              const colSum = colCards.reduce((sum, c) => sum + c.total, 0);
              const isOver = dragOverColumn === col.id;
              return (
                <div
                  key={col.id}
                  className={`kcol ${isOver ? "is-over" : ""}`}
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (dragOverColumn !== col.id) setDragOverColumn(col.id);
                  }}
                  onDragLeave={() => {
                    if (dragOverColumn === col.id) setDragOverColumn(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    handleDropOnColumn(col.id);
                  }}
                >
                  <div className="kcol__head">
                    <div>
                      <div className="kcol__title">{col.title}</div>
                      <span className="kcol__sub">{col.subtitle}</span>
                      <span className="kcol__sum">
                        {formatCurrencyBrl(colSum)}
                      </span>
                    </div>
                    <span className="kcol__count">{colCards.length}</span>
                  </div>

                  <div className="kcol__body">
                    {colCards.length === 0 ? (
                      <div className="kcol__empty">Nenhum card nesta etapa</div>
                    ) : (
                      colCards.map((card) => (
                        <article
                          key={card.boardKey}
                          className={`pcard ${draggingKey === card.boardKey ? "is-dragging" : ""}`}
                          draggable={canEdit}
                          onDragStart={() => setDraggingKey(card.boardKey)}
                          onDragEnd={() => {
                            setDraggingKey(null);
                            setDragOverColumn(null);
                          }}
                          onClick={() => {
                            if (card.entityKind === "quote") {
                              void openQuoteDetail(card.entityId);
                            } else {
                              void openOrderDetail(card.entityId);
                            }
                          }}
                        >
                          <div className="pcard__top">
                            <span className="pcard__code">
                              {card.documentCode}
                            </span>
                            <StatusPill
                              tone={getStatusPillTone(
                                card.entityKind,
                                card.status,
                              )}
                            >
                              {card.entityKind === "order"
                                ? "Pedido"
                                : card.status === "aprovado"
                                  ? "Aprovado"
                                  : "Orçamento"}
                            </StatusPill>
                          </div>

                          <div className="pcard__client">{card.clientName}</div>

                          {card.sourceQuoteCode ? (
                            <div className="pcard__origin">
                              Origem: {card.sourceQuoteCode}
                            </div>
                          ) : null}

                          <div className="pcard__meta">
                            <span>{formatDateBrShort(card.referenceDate)}</span>
                            {card.validUntil ? (
                              <span
                                style={
                                  card.isExpired
                                    ? { color: "var(--bad)", fontWeight: 700 }
                                    : undefined
                                }
                              >
                                Val: {formatDateBrShort(card.validUntil)}
                              </span>
                            ) : null}
                            <span>
                              {card.productItemsCount}p /{" "}
                              {card.serviceItemsCount}s
                            </span>
                          </div>

                          <div className="pcard__foot">
                            <span className="pcard__total">
                              {formatCurrencyBrl(card.total)}
                            </span>
                            {card.entityKind === "quote" &&
                            card.status === "aprovado" &&
                            canEdit ? (
                              <button
                                type="button"
                                className="btn btn--sm btn--primary"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void openConvertModalForQuoteId(
                                    card.entityId,
                                  );
                                }}
                              >
                                Converter em pedido
                              </button>
                            ) : (
                              <a
                                href={`/api/comercial/quotes/${card.sourceQuoteId ?? card.entityId}/pdf`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="btn btn--sm btn--ghost"
                                onClick={(e) => e.stopPropagation()}
                              >
                                PDF
                              </a>
                            )}
                          </div>
                        </article>
                      ))
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        /* Visão Alternativa Tabela */
        <section className="card">
          {board.tableRows.length === 0 ? (
            <EmptyState
              title="Nenhum documento encontrado"
              description={
                loading
                  ? "Carregando orçamentos e pedidos..."
                  : "Crie o primeiro orçamento ou ajuste os filtros para visualizar registros."
              }
            />
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table className="table">
                <thead>
                  <tr>
                    <th>Número</th>
                    <th>Tipo / Origem</th>
                    <th>Cliente</th>
                    <th>Emissão / Validade</th>
                    <th>Itens</th>
                    <th className="r">Total</th>
                    <th>Status</th>
                    <th className="r">Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {board.tableRows.map((row: CommercialTableRow) => (
                    <tr
                      key={row.rowKey}
                      className="is-click"
                      onClick={() => {
                        if (row.entityKind === "quote") {
                          void openQuoteDetail(row.entityId);
                        } else {
                          void openOrderDetail(row.entityId);
                        }
                      }}
                    >
                      <td>
                        <strong>{row.documentCode}</strong>
                      </td>
                      <td>
                        {row.entityKind === "order" ? (
                          <div>
                            <span className="pill pill--accent">Pedido</span>
                            {row.sourceQuoteCode ? (
                              <div
                                style={{
                                  fontSize: "var(--fs-2xs)",
                                  color: "var(--muted)",
                                  marginTop: 2,
                                }}
                              >
                                Origem: {row.sourceQuoteCode}
                              </div>
                            ) : null}
                          </div>
                        ) : (
                          <div>
                            <span className="pill pill--plain">Orçamento</span>
                            {row.convertedOrderCode ? (
                              <div
                                style={{
                                  fontSize: "var(--fs-2xs)",
                                  color: "var(--hl)",
                                  marginTop: 2,
                                  fontWeight: 600,
                                }}
                              >
                                Gerou {row.convertedOrderCode}
                              </div>
                            ) : null}
                          </div>
                        )}
                      </td>
                      <td>{row.clientName}</td>
                      <td>
                        <div>{formatDateBrShort(row.referenceDate)}</div>
                        {row.validUntil ? (
                          <div
                            style={{
                              fontSize: "var(--fs-2xs)",
                              color: row.isExpired
                                ? "var(--bad)"
                                : "var(--muted)",
                            }}
                          >
                            Val.: {formatDateBrShort(row.validUntil)}
                          </div>
                        ) : null}
                      </td>
                      <td>
                        {row.productItemsCount} prod · {row.serviceItemsCount}{" "}
                        serv
                      </td>
                      <td className="r">{formatCurrencyBrl(row.total)}</td>
                      <td>
                        <StatusPill
                          tone={getStatusPillTone(row.entityKind, row.status)}
                        >
                          {row.statusLabel}
                        </StatusPill>
                      </td>
                      <td
                        className="r"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div
                          style={{
                            display: "inline-flex",
                            gap: 6,
                            alignItems: "center",
                          }}
                        >
                          <a
                            href={`/api/comercial/quotes/${row.sourceQuoteId ?? row.entityId}/pdf`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn btn--sm"
                          >
                            PDF
                          </a>
                          {row.entityKind === "quote" &&
                          row.status !== "recusado" &&
                          row.status !== "cancelado" &&
                          !row.convertedOrderCode &&
                          canEdit ? (
                            <button
                              type="button"
                              className="btn btn--sm btn--primary"
                              onClick={() =>
                                void openConvertModalForQuoteId(row.entityId)
                              }
                            >
                              Converter em pedido
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Modal de Confirmação ao Arrastar para Etapa Sensível */}
      {pendingDragConfirm ? (
        <>
          <div
            className="scrim"
            onClick={() => setPendingDragConfirm(null)}
            aria-hidden="true"
          />
          <div
            className="modal-wrap"
            role="dialog"
            aria-modal="true"
            aria-labelledby="drag-confirm-title"
          >
            <div className="modal">
              <div className="modal__head">
                <div style={{ flex: 1 }}>
                  <h2 id="drag-confirm-title">
                    Confirmar movimento ({pendingDragConfirm.card.documentCode})
                  </h2>
                  <p>
                    Cliente:{" "}
                    <strong>{pendingDragConfirm.card.clientName}</strong>
                  </p>
                </div>
                <button
                  type="button"
                  className="ibtn ibtn--sm"
                  onClick={() => setPendingDragConfirm(null)}
                  aria-label="Fechar confirmação"
                >
                  ✕
                </button>
              </div>
              <div className="modal__body">
                {pendingDragConfirm.mode === "close_quote" ? (
                  <label className="field">
                    <span>Motivo do encerramento *</span>
                    <select
                      className="select"
                      value={pendingDragConfirm.chosenStatus}
                      onChange={(e) =>
                        setPendingDragConfirm((prev) =>
                          prev
                            ? {
                                ...prev,
                                chosenStatus: e.target.value as QuoteStatus,
                              }
                            : null,
                        )
                      }
                    >
                      <option value="recusado">Recusado pelo cliente</option>
                      <option value="cancelado">Cancelado internamente</option>
                    </select>
                  </label>
                ) : (
                  <p style={{ fontSize: "var(--fs-sm)" }}>
                    {pendingDragConfirm.mode === "conclude_order"
                      ? "Deseja finalizar este pedido como Concluído?"
                      : pendingDragConfirm.mode === "reopen_order"
                        ? pendingDragConfirm.card.status === "cancelado"
                          ? `Deseja reabrir este pedido cancelado para ${ORDER_STATUS_LABELS[pendingDragConfirm.chosenStatus as OrderStatus]}? A Conta a Receber vinculada também será reativada no Financeiro.`
                          : `Deseja reabrir este pedido concluído para ${ORDER_STATUS_LABELS[pendingDragConfirm.chosenStatus as OrderStatus]}?`
                        : "Deseja cancelar este pedido? Contas a Receber ainda em aberto também serão canceladas (estorne eventuais baixas antes, se houver)."}
                  </p>
                )}

                <label className="field">
                  <span>Observação do histórico (opcional)</span>
                  <input
                    type="text"
                    className="input"
                    value={pendingDragConfirm.note}
                    onChange={(e) =>
                      setPendingDragConfirm((prev) =>
                        prev ? { ...prev, note: e.target.value } : null,
                      )
                    }
                    placeholder="Registre o motivo da alteração..."
                  />
                </label>
              </div>
              <div className="modal__foot">
                <button
                  type="button"
                  className="btn"
                  disabled={confirmBusy}
                  onClick={() => setPendingDragConfirm(null)}
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  className="btn btn--primary"
                  disabled={confirmBusy}
                  onClick={async () => {
                    setConfirmBusy(true);
                    const ok = await executeCardStatusTransition(
                      pendingDragConfirm.card,
                      pendingDragConfirm.chosenStatus,
                      pendingDragConfirm.note,
                    );
                    setConfirmBusy(false);
                    if (ok) setPendingDragConfirm(null);
                  }}
                >
                  {confirmBusy ? "Confirmando..." : "Confirmar movimento"}
                </button>
              </div>
            </div>
          </div>
        </>
      ) : null}

      {/* Modal Criar/Editar Orçamento */}
      <QuoteFormModal
        key={`${quoteModalOpen ? "open" : "closed"}:${quoteModalMode}:${editingQuote?.id ?? "new"}`}
        open={quoteModalOpen}
        mode={quoteModalMode}
        quote={editingQuote}
        clients={clients}
        catalogItems={catalogItems}
        canViewClientNotes={canViewClientNotes}
        onClose={() => setQuoteModalOpen(false)}
        onSaved={async (savedQuote, savedMode) => {
          setQuoteModalOpen(false);
          setActiveQuote(savedQuote);
          await fetchBoard({ search, typeFilter, statusFilter });
          notify(
            savedMode === "create"
              ? `Orçamento ${savedQuote.documentCode} criado.`
              : `Orçamento ${savedQuote.documentCode} atualizado.`,
          );
        }}
      />

      {/* Modal Conversão Manual com Revisão e Condições de Pagamento */}
      <ConvertQuoteToOrderModal
        key={`${convertModalOpen ? "open" : "closed"}:${convertingQuote?.id ?? "none"}`}
        open={convertModalOpen}
        quote={convertingQuote}
        catalogItems={catalogItems}
        onClose={() => setConvertModalOpen(false)}
        onConverted={async (createdOrder) => {
          setConvertModalOpen(false);
          setConvertingQuote(null);
          setActiveQuote(null);
          setActiveOrder(createdOrder);
          await fetchBoard({ search, typeFilter, statusFilter });
          notify(
            `Pedido ${createdOrder.documentCode} gerado manualmente a partir de ${createdOrder.sourceQuoteCode}.`,
          );
        }}
      />

      {/* Modal Envio de Orçamento em PDF via WhatsApp */}
      <SendQuoteWhatsappModal
        key={`${sendWhatsappOpen ? "open" : "closed"}:${sendingWhatsappQuote?.id ?? "none"}:${sendingWhatsappQuote?.status ?? ""}`}
        open={sendWhatsappOpen}
        quote={sendingWhatsappQuote}
        onClose={() => {
          setSendWhatsappOpen(false);
          setSendingWhatsappQuote(null);
        }}
        onSent={async ({
          quote: updatedQuote,
          transitionedToSent,
          phoneSavedToClient,
        }) => {
          setSendWhatsappOpen(false);
          setSendingWhatsappQuote(null);
          if (activeQuote && activeQuote.id === updatedQuote.id) {
            setActiveQuote(updatedQuote);
          }
          await fetchBoard({ search, typeFilter, statusFilter });
          if (phoneSavedToClient) {
            await refreshOptions();
          }
          notify(
            transitionedToSent
              ? `PDF de ${updatedQuote.documentCode} enviado via WhatsApp e status atualizado para Enviado.`
              : `PDF de ${updatedQuote.documentCode} reenviado ao cliente via WhatsApp.`,
          );
        }}
      />

      {/* Drawer Unificado de Detalhes */}
      <CommercialDetailDrawer
        key={activeOrder?.id ?? activeQuote?.id ?? "drawer-empty"}
        quote={activeQuote}
        order={activeOrder}
        loading={drawerLoading}
        canEdit={canEdit}
        canConvert={canEdit || canCreate}
        onClose={() => {
          setActiveQuote(null);
          setActiveOrder(null);
        }}
        onRequestEditQuote={async (quote) => {
          await refreshOptions();
          setEditingQuote(quote);
          setQuoteModalMode("edit");
          setQuoteModalOpen(true);
        }}
        onRequestSendQuoteWhatsapp={(quote) => {
          setSendingWhatsappQuote(quote);
          setSendWhatsappOpen(true);
        }}
        onRequestConvertQuote={async (quote) => {
          await refreshOptions();
          setConvertingQuote(quote);
          setConvertModalOpen(true);
        }}
        onOpenOrderById={(id) => void openOrderDetail(id)}
        onOpenQuoteById={(id) => void openQuoteDetail(id)}
        onMutated={async (msg) => {
          await fetchBoard({ search, typeFilter, statusFilter });
          if (activeOrder) {
            await openOrderDetail(activeOrder.id);
          } else if (activeQuote) {
            await openQuoteDetail(activeQuote.id);
          }
          notify(msg);
        }}
      />

      {toast ? (
        <div className="toasts" role="status" aria-live="polite">
          <div className={`toast ${toast.warn ? "is-warn" : ""}`}>
            <span>{toast.text}</span>
          </div>
        </div>
      ) : null}
    </section>
  );
}
