"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { formatCurrencyBrl } from "@/lib/format/br";
import {
  MOVEMENT_SOURCE_LABELS,
  MOVEMENT_STATUS_LABELS,
  MOVEMENT_TYPE_LABELS,
  PAYMENT_METHOD_LABELS,
  type CashMovementView,
  type FinanceiroDashboardData,
  type FinanceiroStatusFilter,
  type FinancialCategoryView,
  type FinancialMovementType,
  type FinancialPaymentMethod,
} from "@/lib/financeiro/types";
import {
  getCurrentSaoPauloMonthKey,
  stepMonthKey,
} from "@/lib/financeiro/validators";
import { EmptyState, StatusPill } from "@/components/ds/StatusStates";
import { FinanceiroCashflowChart } from "@/components/financeiro/FinanceiroCashflowChart";
import { CashMovementFormModal } from "@/components/financeiro/CashMovementFormModal";
import { CancelMovementModal } from "@/components/financeiro/CancelMovementModal";
import { FinancialCategoriesModal } from "@/components/financeiro/FinancialCategoriesModal";
import { FinanceiroMonthPicker } from "@/components/financeiro/FinanceiroMonthPicker";

interface FinanceiroClientProps {
  initialData: FinanceiroDashboardData;
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
  onNavigateTab?: (tab: "pagar" | "receber") => void;
}

interface ToastItem {
  id: number;
  message: string;
  warn?: boolean;
}

function formatDateKeyBr(dateKey: string): string {
  const parts = dateKey.split("-");
  if (parts.length !== 3) return dateKey;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function FinanceiroClient({
  initialData,
  canCreate,
  canEdit,
  canDelete,
  onNavigateTab,
}: FinanceiroClientProps) {
  const [data, setData] = useState<FinanceiroDashboardData>(initialData);
  const [monthKey, setMonthKey] = useState(initialData.monthKey);
  const [typeFilter, setTypeFilter] = useState<"all" | FinancialMovementType>(
    "all",
  );
  const [statusFilter, setStatusFilter] =
    useState<FinanceiroStatusFilter>("realizado");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [methodFilter, setMethodFilter] = useState<
    "all" | FinancialPaymentMethod
  >("all");
  const [searchInput, setSearchInput] = useState("");
  const abortControllerRef = useRef<AbortController | null>(null);
  const searchTimerRef = useRef<number | null>(null);

  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [movementModalOpen, setMovementModalOpen] = useState(false);
  const [editingMovement, setEditingMovement] =
    useState<CashMovementView | null>(null);
  const [cancellingMovement, setCancellingMovement] =
    useState<CashMovementView | null>(null);
  const [categoriesModalOpen, setCategoriesModalOpen] = useState(false);
  const [openingAttachmentId, setOpeningAttachmentId] = useState<string | null>(
    null,
  );
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const notify = useCallback((message: string, warn = false) => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev, { id, message, warn }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      if (searchTimerRef.current !== null) {
        window.clearTimeout(searchTimerRef.current);
      }
    };
  }, []);

  const fetchDashboard = useCallback(
    async (overrides?: {
      month?: string;
      type?: "all" | FinancialMovementType;
      status?: FinanceiroStatusFilter;
      categoryId?: string;
      method?: "all" | FinancialPaymentMethod;
      search?: string;
    }) => {
      const targetMonth = overrides?.month ?? monthKey;
      const targetType = overrides?.type ?? typeFilter;
      const targetStatus = overrides?.status ?? statusFilter;
      const targetCategory = overrides?.categoryId ?? categoryFilter;
      const targetMethod = overrides?.method ?? methodFilter;
      const targetSearch = (overrides?.search ?? searchInput).trim();

      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      setLoading(true);
      setLoadError(null);
      try {
        const params = new URLSearchParams({
          month: targetMonth,
          type: targetType,
          status: targetStatus,
          method: targetMethod,
        });
        if (targetCategory !== "all") {
          params.set("categoryId", targetCategory);
        }
        if (targetSearch) {
          params.set("search", targetSearch);
        }

        const res = await fetch(
          `/api/financeiro/movements?${params.toString()}`,
          { cache: "no-store", signal: controller.signal },
        );
        const payload = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          data?: FinanceiroDashboardData;
          error?: { message?: string };
        };

        if (controller.signal.aborted) return;

        if (!res.ok || !payload.ok || !payload.data) {
          setLoadError(
            payload.error?.message ??
              "Não foi possível carregar os dados financeiros do mês.",
          );
          return;
        }
        setData(payload.data);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        setLoadError("Erro de conexão ao consultar o fluxo de caixa.");
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    },
    [
      monthKey,
      typeFilter,
      statusFilter,
      categoryFilter,
      methodFilter,
      searchInput,
    ],
  );

  function handleSearchChange(value: string) {
    setSearchInput(value);
    if (searchTimerRef.current !== null) {
      window.clearTimeout(searchTimerRef.current);
    }
    searchTimerRef.current = window.setTimeout(() => {
      void fetchDashboard({ search: value });
    }, 260);
  }

  async function handleOpenAttachment(
    movementId: string,
    attachmentId: string,
  ) {
    setOpeningAttachmentId(attachmentId);
    try {
      const res = await fetch(
        `/api/financeiro/movements/${movementId}/attachments/${attachmentId}`,
        { cache: "no-store" },
      );
      const payload = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        signedUrl?: string;
        error?: { message?: string };
      };
      if (!res.ok || !payload.ok || !payload.signedUrl) {
        notify(
          payload.error?.message ??
            "Não foi possível abrir o comprovante privado.",
          true,
        );
        return;
      }
      window.open(payload.signedUrl, "_blank", "noopener,noreferrer");
    } catch {
      notify("Erro de conexão ao obter link seguro do comprovante.", true);
    } finally {
      setOpeningAttachmentId(null);
    }
  }

  function handleSelectMonth(nextMonth: string) {
    setMonthKey(nextMonth);
    void fetchDashboard({ month: nextMonth });
  }

  function handleCategoriesChanged(updatedCategories: FinancialCategoryView[]) {
    setData((prev) => ({
      ...prev,
      categories: updatedCategories,
    }));
  }

  const currentMonthKey = getCurrentSaoPauloMonthKey();
  const categoriesForFilter =
    typeFilter === "all"
      ? data.categories
      : data.categories.filter((c) => c.movementType === typeFilter);

  const topCategories = data.categoryBreakdown.slice(0, 6);
  const netIsNegative = data.summary.saldoLiquido < 0;

  return (
    <>
      <header className="phead" style={{ marginTop: 18 }}>
        <div className="phead__text">
          <div
            style={{
              display: "flex",
              alignItems: "center",
              flexWrap: "wrap",
              gap: 8,
              marginBottom: 8,
            }}
          >
            <StatusPill tone="info">Fluxo realizado</StatusPill>
            <StatusPill tone="neutral" plain>
              Competência: {data.monthLabel}
            </StatusPill>
          </div>
          <h1>Financeiro</h1>
          <p>
            Fluxo de caixa{" "}
            <b>
              {monthKey === "all"
                ? "realizado em todos os períodos"
                : "realizado no mês selecionado"}
            </b>
            . Exibe apenas entradas e saídas efetivadas — sem previsões e sem
            acumular saldo bancário de períodos anteriores.
          </p>
        </div>

        <div className="phead__actions">
          <FinanceiroMonthPicker
            monthKey={monthKey}
            onSelectMonth={handleSelectMonth}
          />

          {monthKey !== currentMonthKey ? (
            <button
              type="button"
              className="btn"
              onClick={() => handleSelectMonth(currentMonthKey)}
            >
              Mês atual
            </button>
          ) : null}

          <button
            type="button"
            className="btn"
            onClick={() => setCategoriesModalOpen(true)}
          >
            Categorias
          </button>

          {canCreate ? (
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => {
                setEditingMovement(null);
                setMovementModalOpen(true);
              }}
            >
              + Novo lançamento
            </button>
          ) : null}
        </div>
      </header>

      {/* 3 Cards KPI do mês selecionado (somente realizado) */}
      <section
        className="kpis kpis--3 kpis--scroll"
        aria-label="Resumo financeiro realizado do mês"
      >
        <article className="kpi kpi--1">
          <div className="kpi__label">
            <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 19V5M5 12l7-7 7 7" />
            </svg>
            <span>Receitas realizadas</span>
          </div>
          <div className="kpi__value" style={{ color: "var(--good)" }}>
            {formatCurrencyBrl(data.summary.totalReceitas)}
          </div>
          <div className="kpi__foot">
            <span className="delta delta--up">
              {data.summary.receitasCount}{" "}
              {data.summary.receitasCount === 1 ? "entrada" : "entradas"}
            </span>
            <small>Efetivadas em {data.monthLabel}</small>
          </div>
        </article>

        <article className="kpi kpi--2">
          <div className="kpi__label">
            <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 5v14M19 12l-7 7-7-7" />
            </svg>
            <span>Despesas realizadas</span>
          </div>
          <div className="kpi__value" style={{ color: "var(--hl)" }}>
            {formatCurrencyBrl(data.summary.totalDespesas)}
          </div>
          <div className="kpi__foot">
            <span className="delta" style={{ color: "var(--hl)" }}>
              {data.summary.despesasCount}{" "}
              {data.summary.despesasCount === 1 ? "saída" : "saídas"}
            </span>
            <small>Efetivadas em {data.monthLabel}</small>
          </div>
        </article>

        <article className="kpi kpi--3">
          <div className="kpi__label">
            <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
              <rect x="3" y="5" width="18" height="14" rx="2.5" />
              <path d="M3 10h18" />
            </svg>
            <span>Saldo líquido do período</span>
          </div>
          <div
            className="kpi__value"
            style={{ color: netIsNegative ? "var(--bad)" : "var(--ink)" }}
          >
            {formatCurrencyBrl(data.summary.saldoLiquido)}
          </div>
          <div className="kpi__foot">
            <span
              className={`delta ${netIsNegative ? "delta--down" : "delta--up"}`}
            >
              Receitas − Despesas
            </span>
            <small>Apenas realizado no mês</small>
          </div>
        </article>
      </section>

      {/* Gráfico de entradas/saídas realizadas + Distribuição por categoria */}
      <section
        className="ov-row ov-row--a"
        aria-label="Gráfico de fluxo realizado e categorias"
      >
        <article className="card">
          <div className="chead">
            <div className="chead__text">
              <h2>Entradas e saídas realizadas</h2>
              <p>
                Distribuição semanal em {data.monthLabel} · somente lançamentos
                efetivados (cancelados/estornados excluídos)
              </p>
            </div>
            <div className="legend">
              <span>
                <i style={{ ["--k" as string]: "var(--good)" }} />
                Entradas
              </span>
              <span>
                <i style={{ ["--k" as string]: "var(--hl)" }} />
                Saídas
              </span>
              <span>
                <i
                  className="legend__dotted"
                  style={{ ["--k" as string]: "var(--data-2)" }}
                />
                Saldo do mês
              </span>
            </div>
          </div>

          <FinanceiroCashflowChart
            series={data.cashflowSeries}
            monthLabel={data.monthLabel}
          />
        </article>

        <article className="card">
          <div className="chead">
            <div className="chead__text">
              <h2>Principais categorias no mês</h2>
              <p>Concentração dos valores realizados por categoria</p>
            </div>
            <button
              type="button"
              className="linkbtn"
              onClick={() => setCategoriesModalOpen(true)}
            >
              Gerenciar
            </button>
          </div>

          {topCategories.length === 0 ? (
            <EmptyState
              title="Sem categorias movimentadas"
              description="As categorias com receitas ou despesas realizadas neste mês aparecerão aqui."
            />
          ) : (
            <div className="fin-cat-bars">
              {topCategories.map((item) => (
                <div key={item.categoryId} className="fin-cat-row">
                  <div className="fin-cat-row__top">
                    <span
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 6,
                        minWidth: 0,
                      }}
                    >
                      <StatusPill
                        tone={item.movementType === "receita" ? "good" : "accent"}
                        plain
                      >
                        {item.movementType === "receita" ? "R" : "D"}
                      </StatusPill>
                      <span
                        style={{
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {item.categoryName}
                      </span>
                    </span>
                    <span style={{ whiteSpace: "nowrap" }}>
                      {formatCurrencyBrl(item.totalAmount)}{" "}
                      <small className="muted">({item.sharePct}%)</small>
                    </span>
                  </div>
                  <div className="fin-cat-row__track">
                    <div
                      className={`fin-cat-row__fill ${
                        item.movementType === "receita"
                          ? "fin-cat-row__fill--in"
                          : "fin-cat-row__fill--out"
                      }`}
                      style={{ width: `${Math.max(4, item.sharePct)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </article>
      </section>

      {/* Tabela filtrável de lançamentos do mês */}
      <section className="card card--flush" aria-label="Lançamentos financeiros">
        <div className="chead">
          <div className="chead__text">
            <h2>
              Lançamentos de {data.monthLabel}
              {loading ? (
                <StatusPill tone="info" plain>
                  Atualizando...
                </StatusPill>
              ) : null}
            </h2>
            <p>
              {data.summary.realizadosCount} realizados
              {data.summary.cancelledOrReversedCount > 0
                ? ` · ${data.summary.cancelledOrReversedCount} cancelado(s)/estornado(s) fora do saldo`
                : ""}
            </p>
          </div>
          <div style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            <input
              type="month"
              className="input"
              style={{ height: 34, width: 162 }}
              value={monthKey === "all" ? "" : monthKey}
              onChange={(e) => {
                if (e.target.value) handleSelectMonth(e.target.value);
              }}
              aria-label="Ir para mês e ano"
            />
          </div>
        </div>

        <div style={{ padding: "0 20px" }}>
          <div className="toolbar">
            <div className="inwrap">
              <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="11" cy="11" r="7" />
                <path d="m20 20-3.5-3.5" />
              </svg>
              <input
                type="search"
                className="input"
                placeholder="Buscar descrição, categoria ou motivo..."
                value={searchInput}
                onChange={(e) => handleSearchChange(e.target.value)}
                aria-label="Buscar lançamentos"
              />
            </div>

            <div className="chips" role="group" aria-label="Filtrar por tipo">
              <button
                type="button"
                className="chip"
                aria-pressed={typeFilter === "all"}
                onClick={() => {
                  setTypeFilter("all");
                  setCategoryFilter("all");
                  void fetchDashboard({ type: "all", categoryId: "all" });
                }}
              >
                Todos <span className="badge">{data.counts.realizado}</span>
              </button>
              <button
                type="button"
                className="chip"
                aria-pressed={typeFilter === "receita"}
                onClick={() => {
                  setTypeFilter("receita");
                  setCategoryFilter("all");
                  void fetchDashboard({ type: "receita", categoryId: "all" });
                }}
              >
                Receitas <span className="badge">{data.counts.receita}</span>
              </button>
              <button
                type="button"
                className="chip"
                aria-pressed={typeFilter === "despesa"}
                onClick={() => {
                  setTypeFilter("despesa");
                  setCategoryFilter("all");
                  void fetchDashboard({ type: "despesa", categoryId: "all" });
                }}
              >
                Despesas <span className="badge">{data.counts.despesa}</span>
              </button>
            </div>

            <select
              className="select"
              style={{ width: 200, flex: "0 1 200px" }}
              value={categoryFilter}
              onChange={(e) => {
                const nextCat = e.target.value;
                setCategoryFilter(nextCat);
                void fetchDashboard({ categoryId: nextCat });
              }}
              aria-label="Filtrar por categoria"
            >
              <option value="all">Todas as categorias</option>
              {categoriesForFilter.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                  {!cat.isActive ? " (inativa)" : ""}
                </option>
              ))}
            </select>

            <select
              className="select"
              style={{ width: 150, flex: "0 1 150px" }}
              value={methodFilter}
              onChange={(e) => {
                const nextMethod = e.target.value as
                  | "all"
                  | FinancialPaymentMethod;
                setMethodFilter(nextMethod);
                void fetchDashboard({ method: nextMethod });
              }}
              aria-label="Filtrar por método de pagamento"
            >
              <option value="all">Todos métodos</option>
              {(
                Object.keys(PAYMENT_METHOD_LABELS) as FinancialPaymentMethod[]
              ).map((m) => (
                <option key={m} value={m}>
                  {PAYMENT_METHOD_LABELS[m]}
                </option>
              ))}
            </select>

            <select
              className="select"
              style={{ width: 195, flex: "0 1 195px" }}
              value={statusFilter}
              onChange={(e) => {
                const nextStatus = e.target.value as FinanceiroStatusFilter;
                setStatusFilter(nextStatus);
                void fetchDashboard({ status: nextStatus });
              }}
              aria-label="Filtrar por situação"
            >
              <option value="realizado">
                Apenas realizados ({data.counts.realizado})
              </option>
              <option value="all">
                Todos com histórico ({data.counts.all})
              </option>
              <option value="cancelled">
                Cancelados / Estornados ({data.counts.cancelled})
              </option>
            </select>
          </div>
        </div>

        {loadError ? (
          <div style={{ padding: "0 20px 20px" }}>
            <div
              className="pill pill--bad"
              style={{ height: "auto", padding: "8px 12px" }}
            >
              {loadError}
            </div>
          </div>
        ) : null}

        {data.movements.length === 0 ? (
          <EmptyState
            title="Nenhum lançamento encontrado"
            description="Ajuste os filtros ou registre um novo lançamento realizado neste mês."
            action={
              canCreate ? (
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={() => {
                    setEditingMovement(null);
                    setMovementModalOpen(true);
                  }}
                >
                  + Novo lançamento
                </button>
              ) : undefined
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="table table--stack">
              <thead>
                <tr>
                  <th>Efetivação</th>
                  <th>Descrição / Categoria</th>
                  <th>Método</th>
                  <th>Comprovante</th>
                  <th>Situação</th>
                  <th className="r">Valor</th>
                  <th className="r">Ações</th>
                </tr>
              </thead>
              <tbody>
                {data.movements.map((mov) => {
                  const isCancelled = mov.status !== "realizado";
                  const isReceita = mov.movementType === "receita";

                  return (
                    <tr
                      key={mov.id}
                      className={isCancelled ? "fin-row-cancelled" : undefined}
                    >
                      <td className="m-sub">
                        <span>{formatDateKeyBr(mov.effectiveDateKey)}</span>
                      </td>

                      <td className="m-main">
                        <div className="cell__text">
                          <b>{mov.description}</b>
                          <small>
                            {MOVEMENT_TYPE_LABELS[mov.movementType]} ·{" "}
                            {mov.categoryName} ·{" "}
                            {MOVEMENT_SOURCE_LABELS[mov.sourceType]}
                            {mov.createdByName
                              ? ` · por ${mov.createdByName}`
                              : ""}
                          </small>
                          {isCancelled && mov.cancelReason ? (
                            <small style={{ color: "var(--bad)" }}>
                              Motivo ({MOVEMENT_STATUS_LABELS[mov.status]}):{" "}
                              {mov.cancelReason}
                              {mov.cancelledByName
                                ? ` · por ${mov.cancelledByName}`
                                : ""}
                            </small>
                          ) : null}
                        </div>
                      </td>

                      <td>{PAYMENT_METHOD_LABELS[mov.method]}</td>

                      <td>
                        {mov.attachments.length === 0 ? (
                          <span className="muted">—</span>
                        ) : (
                          <div
                            style={{
                              display: "inline-flex",
                              gap: 4,
                              flexWrap: "wrap",
                            }}
                          >
                            {mov.attachments.map((att, idx) => (
                              <button
                                key={att.id}
                                type="button"
                                className="btn btn--sm"
                                disabled={openingAttachmentId === att.id}
                                onClick={() =>
                                  handleOpenAttachment(mov.id, att.id)
                                }
                                title={`Abrir comprovante privado: ${att.fileName}`}
                              >
                                {openingAttachmentId === att.id
                                  ? "Abrindo..."
                                  : mov.attachments.length === 1
                                    ? "Comprovante"
                                    : `Anexo ${idx + 1}`}
                              </button>
                            ))}
                          </div>
                        )}
                      </td>

                      <td className="m-tag">
                        {mov.status === "realizado" ? (
                          <StatusPill tone="good">Realizado</StatusPill>
                        ) : mov.status === "estornado" ? (
                          <StatusPill tone="warn">Estornado</StatusPill>
                        ) : (
                          <StatusPill tone="bad">Cancelado</StatusPill>
                        )}
                      </td>

                      <td className="r m-end">
                        <span
                          className={
                            isCancelled ? "fin-amount--cancelled" : undefined
                          }
                          style={
                            isCancelled
                              ? undefined
                              : {
                                  color: isReceita
                                    ? "var(--good)"
                                    : "var(--bad)",
                                }
                          }
                        >
                          {isReceita ? "+ " : "− "}
                          {formatCurrencyBrl(mov.amount)}
                        </span>
                      </td>

                      <td className="r">
                        <div
                          style={{
                            display: "inline-flex",
                            gap: 6,
                            flexWrap: "wrap",
                            justifyContent: "flex-end",
                          }}
                        >
                          {!isCancelled &&
                          canEdit &&
                          mov.sourceType === "manual" ? (
                            <button
                              type="button"
                              className="btn btn--sm"
                              onClick={() => {
                                setEditingMovement(mov);
                                setMovementModalOpen(true);
                              }}
                            >
                              Editar
                            </button>
                          ) : null}

                          {!isCancelled &&
                          canDelete &&
                          mov.sourceType === "manual" ? (
                            <button
                              type="button"
                              className="btn btn--sm btn--danger"
                              onClick={() => setCancellingMovement(mov)}
                            >
                              Cancelar/Estornar
                            </button>
                          ) : null}

                          {!isCancelled &&
                          mov.sourceType === "settlement" &&
                          onNavigateTab ? (
                            <button
                              type="button"
                              className="btn btn--sm"
                              onClick={() =>
                                onNavigateTab(
                                  mov.movementType === "receita"
                                    ? "receber"
                                    : "pagar",
                                )
                              }
                            >
                              Ver baixa
                            </button>
                          ) : null}

                          {isCancelled ? (
                            <span className="muted">Auditado</span>
                          ) : !canEdit && !canDelete ? (
                            <span className="muted">Leitura</span>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {movementModalOpen ? (
        <CashMovementFormModal
          key={editingMovement?.id ?? `new-${monthKey}`}
          open={movementModalOpen}
          movement={editingMovement}
          categories={data.categories}
          defaultMonthKey={monthKey === "all" ? currentMonthKey : monthKey}
          canEditAttachments={editingMovement ? canEdit : canCreate}
          onClose={() => {
            setMovementModalOpen(false);
            setEditingMovement(null);
          }}
          onOpenAttachment={handleOpenAttachment}
          onSaved={(message, targetMonthKey) => {
            setMovementModalOpen(false);
            setEditingMovement(null);
            notify(message);
            const nextMonth = targetMonthKey ?? monthKey;
            if (nextMonth !== monthKey) {
              setMonthKey(nextMonth);
            }
            void fetchDashboard({ month: nextMonth });
          }}
        />
      ) : null}

      <CancelMovementModal
        movement={cancellingMovement}
        onClose={() => setCancellingMovement(null)}
        onCompleted={(actionLabel) => {
          setCancellingMovement(null);
          notify(`Lançamento ${actionLabel} com rastreabilidade registrada.`, true);
          void fetchDashboard();
        }}
      />

      <FinancialCategoriesModal
        open={categoriesModalOpen}
        categories={data.categories}
        canCreate={canCreate}
        canEdit={canEdit}
        canDelete={canDelete}
        onClose={() => setCategoriesModalOpen(false)}
        onCategoriesChanged={handleCategoriesChanged}
        onNotify={notify}
      />

      {toasts.length > 0 ? (
        <div className="toasts" aria-live="polite" role="status">
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className={`toast ${toast.warn ? "is-warn" : ""}`.trim()}
            >
              <span>{toast.message}</span>
            </div>
          ))}
        </div>
      ) : null}
    </>
  );
}
