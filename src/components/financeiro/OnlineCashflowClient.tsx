"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { formatCurrencyBrl } from "@/lib/format/br";
import { getCurrentSaoPauloMonthKey } from "@/lib/financeiro/validators";
import {
  ONLINE_ENTRY_TYPE_LABELS,
  ONLINE_PAYMENT_METHOD_LABELS,
  ONLINE_PAYMENT_METHOD_VALUES,
  ONLINE_SOURCE_LABELS,
  type OnlineCashflowCategoryView,
  type OnlineCashflowDashboardData,
  type OnlineCashflowEntryType,
  type OnlineCashflowEntryView,
  type OnlineCashflowPaymentMethod,
  type OnlineCashflowSource,
} from "@/lib/financeiro/online-types";
import { formatOnlineDateTimeBr } from "@/lib/financeiro/online-validators";
import { EmptyState, StatusPill } from "@/components/ds/StatusStates";
import { FinanceiroMonthPicker } from "@/components/financeiro/FinanceiroMonthPicker";
import { OnlineCashflowFormModal } from "@/components/financeiro/OnlineCashflowFormModal";
import { OnlineCashflowCategoriesModal } from "@/components/financeiro/OnlineCashflowCategoriesModal";
import { DeleteOnlineEntryModal } from "@/components/financeiro/DeleteOnlineEntryModal";
import { OnlineCashflowStackedChart } from "@/components/financeiro/OnlineCashflowStackedChart";
import { useOnlineCashflowRealtime } from "@/components/financeiro/useOnlineCashflowRealtime";

interface OnlineCashflowClientProps {
  initialData: OnlineCashflowDashboardData;
  organizationId: string;
  userId: string;
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
}

interface ToastItem {
  id: number;
  message: string;
  warn?: boolean;
}

function formatCompactDelta(deltaPct: number | null): {
  label: string;
  tone: "up" | "down" | "flat";
} {
  if (deltaPct === null) {
    return { label: "— Novo", tone: "flat" };
  }
  if (deltaPct === 0) {
    return { label: "— 0%", tone: "flat" };
  }
  const absFormatted = Math.abs(deltaPct).toFixed(1).replace(".", ",");
  if (deltaPct > 0) {
    return { label: `↗ +${absFormatted}%`, tone: "up" };
  }
  return { label: `↘ -${absFormatted}%`, tone: "down" };
}

function OnlineKpiSparkline({
  values,
  strokeColor,
}: {
  values: number[];
  strokeColor: string;
}) {
  const gradId = useId().replace(/:/g, "");
  const safeValues =
    values.length >= 2 ? values : [0, values[0] ?? 0];
  const min = Math.min(...safeValues);
  const max = Math.max(...safeValues);
  const span = max - min || 1;
  const width = 88;
  const topPad = 4;
  const bottomY = 24;
  const height = bottomY - topPad;

  const coords = safeValues.map((val, idx) => {
    const x = (idx / (safeValues.length - 1)) * width;
    const y =
      max === min ? bottomY - height * 0.35 : bottomY - ((val - min) / span) * height;
    return `${x.toFixed(1)} ${y.toFixed(1)}`;
  });

  const linePath = `M${coords.join(" L")}`;
  const areaPath = `${linePath} L${width} 28 L0 28 Z`;

  return (
    <svg className="okpi__spark" viewBox="0 0 88 28" aria-hidden="true">
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={strokeColor} stopOpacity="0.28" />
          <stop offset="100%" stopColor={strokeColor} stopOpacity="0.02" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#${gradId})`} stroke="none" />
      <path
        d={linePath}
        fill="none"
        stroke={strokeColor}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function OnlineCashflowClient({
  initialData,
  organizationId,
  userId,
  canCreate,
  canEdit,
  canDelete,
}: OnlineCashflowClientProps) {
  const [data, setData] = useState<OnlineCashflowDashboardData>(initialData);
  const [monthKey, setMonthKey] = useState(initialData.monthKey);
  const [typeFilter, setTypeFilter] = useState<"all" | OnlineCashflowEntryType>(
    "all",
  );
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [paymentMethodFilter, setPaymentMethodFilter] = useState<
    "all" | OnlineCashflowPaymentMethod
  >("all");
  const [sourceFilter, setSourceFilter] = useState<
    "all" | OnlineCashflowSource
  >("all");
  const [ownerFilter, setOwnerFilter] = useState<string>("all");
  const [searchInput, setSearchInput] = useState("");

  const abortControllerRef = useRef<AbortController | null>(null);
  const searchTimerRef = useRef<number | null>(null);

  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [entryModalOpen, setEntryModalOpen] = useState(false);
  const [editingEntry, setEditingEntry] =
    useState<OnlineCashflowEntryView | null>(null);
  const [deletingEntry, setDeletingEntry] =
    useState<OnlineCashflowEntryView | null>(null);
  const [categoriesModalOpen, setCategoriesModalOpen] = useState(false);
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
      type?: "all" | OnlineCashflowEntryType;
      categoryId?: string;
      paymentMethod?: "all" | OnlineCashflowPaymentMethod;
      source?: "all" | OnlineCashflowSource;
      ownerUserId?: string;
      search?: string;
    }) => {
      const targetMonth = overrides?.month ?? monthKey;
      const targetType = overrides?.type ?? typeFilter;
      const targetCategory = overrides?.categoryId ?? categoryFilter;
      const targetPaymentMethod =
        overrides?.paymentMethod ?? paymentMethodFilter;
      const targetSource = overrides?.source ?? sourceFilter;
      const targetOwner = overrides?.ownerUserId ?? ownerFilter;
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
          paymentMethod: targetPaymentMethod,
          source: targetSource,
        });
        if (targetCategory !== "all") {
          params.set("categoryId", targetCategory);
        }
        if (data.isAdmin && targetOwner !== "all") {
          params.set("ownerUserId", targetOwner);
        }
        if (targetSearch) {
          params.set("search", targetSearch);
        }

        const res = await fetch(
          `/api/financeiro/online/entries?${params.toString()}`,
          { cache: "no-store", signal: controller.signal },
        );
        const payload = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          data?: OnlineCashflowDashboardData;
          error?: { message?: string };
        };

        if (controller.signal.aborted) return;

        if (!res.ok || !payload.ok || !payload.data) {
          setLoadError(
            payload.error?.message ??
              "Não foi possível carregar os registros do Fluxo de Caixa Online.",
          );
          return;
        }
        setData(payload.data);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        setLoadError("Erro de conexão ao consultar o Fluxo de Caixa Online.");
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    },
    [
      monthKey,
      typeFilter,
      categoryFilter,
      paymentMethodFilter,
      sourceFilter,
      ownerFilter,
      searchInput,
      data.isAdmin,
    ],
  );

  useOnlineCashflowRealtime({
    organizationId,
    userId,
    isAdmin: data.isAdmin,
    onRefresh: () => {
      void fetchDashboard();
    },
    onChange: (event) => {
      if (event.op === "insert" && event.source === "whatsapp") {
        notify("Novo lançamento recebido pelo WhatsApp.");
      }
    },
  });

  function handleSearchChange(value: string) {
    setSearchInput(value);
    if (searchTimerRef.current !== null) {
      window.clearTimeout(searchTimerRef.current);
    }
    searchTimerRef.current = window.setTimeout(() => {
      void fetchDashboard({ search: value });
    }, 260);
  }

  function handleSelectMonth(nextMonth: string) {
    setMonthKey(nextMonth);
    void fetchDashboard({ month: nextMonth });
  }

  function handleCategoriesChanged(
    updatedCategories: OnlineCashflowCategoryView[],
  ) {
    setData((prev) => ({
      ...prev,
      categories: updatedCategories,
    }));
  }

  const currentMonthKey = getCurrentSaoPauloMonthKey();
  const categoriesForFilter =
    typeFilter === "all"
      ? data.categories
      : data.categories.filter((c) => c.entryType === typeFilter);

  const netIsNegative = data.summary.saldoLiquido < 0;

  const receitasDelta = data.comparisons.hasComparison
    ? formatCompactDelta(data.comparisons.receitasDeltaPct)
    : { label: "Período geral", tone: "flat" as const };

  const despesasDeltaRaw = data.comparisons.hasComparison
    ? formatCompactDelta(data.comparisons.despesasDeltaPct)
    : { label: "Período geral", tone: "flat" as const };
  const despesasDelta =
    despesasDeltaRaw.tone === "up"
      ? { label: despesasDeltaRaw.label, tone: "down" as const }
      : despesasDeltaRaw.tone === "down"
        ? { label: despesasDeltaRaw.label, tone: "up" as const }
        : despesasDeltaRaw;

  const saldoDelta = data.comparisons.hasComparison
    ? formatCompactDelta(data.comparisons.saldoDeltaPct)
    : { label: "Período geral", tone: "flat" as const };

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
            <StatusPill tone="info">Fluxo independente</StatusPill>
            <StatusPill tone="neutral" plain>
              Competência: {data.monthLabel}
            </StatusPill>
          </div>
          <h1>Fluxo de Caixa Online</h1>
          <p>
            Controle ágil de receitas e despesas por categoria, totalmente
            independente de Contas a Pagar, Contas a Receber e do Fluxo de Caixa
            realizado.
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
                setEditingEntry(null);
                setEntryModalOpen(true);
              }}
            >
              + Novo registro
            </button>
          ) : null}
        </div>
      </header>

      {/* Bloco superior (Anexo 1): KPIs à esquerda (2 + 1) e Gráfico Empilhado à direita (Anexo 2) */}
      <section
        className="online-top-grid"
        aria-label="Indicadores e gráfico do Fluxo de Caixa Online"
      >
        <div className="okpis" aria-label="Resumo do Fluxo de Caixa Online">
          <article className="okpi">
            <div className="okpi__head">
              <span className="okpi__title">Receitas</span>
              <span className="okpi__icon okpi__icon--in" aria-hidden="true">
                <svg className="ico" viewBox="0 0 24 24">
                  <path d="M12 19V5M5 12l7-7 7 7" />
                </svg>
              </span>
            </div>

            <div className="okpi__value" style={{ color: "var(--good)" }}>
              {formatCurrencyBrl(data.summary.totalReceitas)}
            </div>

            <div className="okpi__divider" />

            <div className="okpi__foot">
              <div className="okpi__meta">
                <span className={`okpi__delta okpi__delta--${receitasDelta.tone}`}>
                  {receitasDelta.label}
                </span>
                <span className="okpi__sub">
                  {data.summary.receitasCount}{" "}
                  {data.summary.receitasCount === 1 ? "entrada" : "entradas"} ·
                  Méd: {formatCurrencyBrl(data.comparisons.receitasAvgTicket)}
                </span>
              </div>
              <OnlineKpiSparkline
                values={data.comparisons.receitasSparkline}
                strokeColor="var(--good)"
              />
            </div>
          </article>

          <article className="okpi">
            <div className="okpi__head">
              <span className="okpi__title">Despesas</span>
              <span className="okpi__icon okpi__icon--out" aria-hidden="true">
                <svg className="ico" viewBox="0 0 24 24">
                  <path d="M12 5v14M19 12l-7 7-7-7" />
                </svg>
              </span>
            </div>

            <div className="okpi__value" style={{ color: "var(--hl)" }}>
              {formatCurrencyBrl(data.summary.totalDespesas)}
            </div>

            <div className="okpi__divider" />

            <div className="okpi__foot">
              <div className="okpi__meta">
                <span className={`okpi__delta okpi__delta--${despesasDelta.tone}`}>
                  {despesasDelta.label}
                </span>
                <span className="okpi__sub">
                  {data.summary.despesasCount}{" "}
                  {data.summary.despesasCount === 1 ? "saída" : "saídas"} · Méd:{" "}
                  {formatCurrencyBrl(data.comparisons.despesasAvgTicket)}
                </span>
              </div>
              <OnlineKpiSparkline
                values={data.comparisons.despesasSparkline}
                strokeColor="var(--hl)"
              />
            </div>
          </article>

          <article className="okpi okpi--full">
            <div className="okpi__head">
              <span className="okpi__title">Saldo do período</span>
              <span
                className={`okpi__icon ${
                  netIsNegative ? "okpi__icon--out" : "okpi__icon--net"
                }`}
                aria-hidden="true"
              >
                <svg className="ico" viewBox="0 0 24 24">
                  <path d="M3 12h4l3-7 4 14 3-7h4" />
                </svg>
              </span>
            </div>

            <div
              className="okpi__value"
              style={{ color: netIsNegative ? "var(--bad)" : "var(--ink)" }}
            >
              {formatCurrencyBrl(data.summary.saldoLiquido)}
            </div>

            <div className="okpi__divider" />

            <div className="okpi__foot">
              <div className="okpi__meta">
                <span className={`okpi__delta okpi__delta--${saldoDelta.tone}`}>
                  {saldoDelta.label}
                </span>
                <span className="okpi__sub">
                  Receitas − Despesas · {data.summary.totalCount}{" "}
                  {data.summary.totalCount === 1
                    ? "lançamento"
                    : "lançamentos"}
                  {data.comparisons.previousMonthLabel
                    ? ` · vs. ${data.comparisons.previousMonthLabel}`
                    : ""}
                </span>
              </div>
              <OnlineKpiSparkline
                values={data.comparisons.saldoSparkline}
                strokeColor={netIsNegative ? "var(--bad)" : "var(--data)"}
              />
            </div>
          </article>
        </div>

        <OnlineCashflowStackedChart
          series={data.chartSeries}
          monthKey={data.monthKey}
          monthLabel={data.monthLabel}
        />
      </section>

      {/* Grid de Registros (Anexo 1) */}
      <section
        className="card card--flush"
        aria-label="Registros do Fluxo de Caixa Online"
      >
        <div className="chead">
          <div className="chead__text">
            <h2>
              Registros de {data.monthLabel}
              {loading ? (
                <StatusPill tone="info" plain>
                  Atualizando...
                </StatusPill>
              ) : null}
            </h2>
            <p>
              {data.entries.length}{" "}
              {data.entries.length === 1
                ? "registro exibido"
                : "registros exibidos"}
              {data.isAdmin
                ? " · Visão administrativa (todos os usuários)"
                : " · Seus registros"}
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
                placeholder="Buscar referência ou categoria..."
                value={searchInput}
                onChange={(e) => handleSearchChange(e.target.value)}
                aria-label="Buscar registros"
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
                Todos <span className="badge">{data.counts.all}</span>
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
              style={{ width: 185, flex: "0 1 185px" }}
              value={paymentMethodFilter}
              onChange={(e) => {
                const nextMethod = e.target.value as
                  | "all"
                  | OnlineCashflowPaymentMethod;
                setPaymentMethodFilter(nextMethod);
                void fetchDashboard({ paymentMethod: nextMethod });
              }}
              aria-label="Filtrar por forma de pagamento"
            >
              <option value="all">Todas formas</option>
              {ONLINE_PAYMENT_METHOD_VALUES.map((method) => (
                <option key={method} value={method}>
                  {ONLINE_PAYMENT_METHOD_LABELS[method]}
                </option>
              ))}
            </select>

            <select
              className="select"
              style={{ width: 165, flex: "0 1 165px" }}
              value={sourceFilter}
              onChange={(e) => {
                const nextSource = e.target.value as
                  | "all"
                  | OnlineCashflowSource;
                setSourceFilter(nextSource);
                void fetchDashboard({ source: nextSource });
              }}
              aria-label="Filtrar por origem"
            >
              <option value="all">Todas origens ({data.counts.all})</option>
              <option value="manual">Manual ({data.counts.manual})</option>
              <option value="whatsapp">
                WhatsApp ({data.counts.whatsapp})
              </option>
            </select>

            {data.isAdmin && data.members.length > 0 ? (
              <select
                className="select"
                style={{ width: 190, flex: "0 1 190px" }}
                value={ownerFilter}
                onChange={(e) => {
                  const nextOwner = e.target.value;
                  setOwnerFilter(nextOwner);
                  void fetchDashboard({ ownerUserId: nextOwner });
                }}
                aria-label="Filtrar por usuário"
              >
                <option value="all">Todos os usuários</option>
                {data.members.map((member) => (
                  <option key={member.userId} value={member.userId}>
                    {member.name}
                  </option>
                ))}
              </select>
            ) : null}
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

        {data.entries.length === 0 ? (
          <EmptyState
            title="Nenhum registro encontrado"
            description="Ajuste os filtros ou adicione um novo registro de receita ou despesa neste período."
            action={
              canCreate ? (
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={() => {
                    setEditingEntry(null);
                    setEntryModalOpen(true);
                  }}
                >
                  + Novo registro
                </button>
              ) : undefined
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="table table--stack">
              <thead>
                <tr>
                  <th>Data e hora</th>
                  <th>Referência</th>
                  <th>Tipo</th>
                  <th>Categoria</th>
                  <th>Forma de pagamento</th>
                  <th>Origem</th>
                  <th className="r">Valor</th>
                  <th className="r">Ações</th>
                </tr>
              </thead>
              <tbody>
                {data.entries.map((entry) => {
                  const isReceita = entry.entryType === "receita";

                  return (
                    <tr key={entry.id}>
                      <td className="m-sub" style={{ whiteSpace: "nowrap" }}>
                        <span>{formatOnlineDateTimeBr(entry.recordedAt)}</span>
                      </td>

                      <td className="m-main">
                        <div className="cell__text">
                          <b>{entry.reference}</b>
                          {data.isAdmin && entry.ownerUserName ? (
                            <small>Usuário: {entry.ownerUserName}</small>
                          ) : null}
                        </div>
                      </td>

                      <td className="m-tag">
                        <StatusPill tone={isReceita ? "good" : "accent"}>
                          {ONLINE_ENTRY_TYPE_LABELS[entry.entryType]}
                        </StatusPill>
                      </td>

                      <td>
                        <span>
                          {entry.categoryName}
                          {!entry.categoryIsActive ? (
                            <small className="muted"> (inativa)</small>
                          ) : null}
                        </span>
                      </td>

                      <td>
                        {ONLINE_PAYMENT_METHOD_LABELS[entry.paymentMethod]}
                      </td>

                      <td>
                        <StatusPill
                          tone={entry.source === "whatsapp" ? "info" : "neutral"}
                          plain={entry.source === "manual"}
                        >
                          {ONLINE_SOURCE_LABELS[entry.source]}
                        </StatusPill>
                      </td>

                      <td className="r m-end" style={{ whiteSpace: "nowrap" }}>
                        <span
                          style={{
                            color: isReceita ? "var(--good)" : "var(--bad)",
                          }}
                        >
                          {isReceita ? "+ " : "− "}
                          {formatCurrencyBrl(entry.amount)}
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
                          {canEdit ? (
                            <button
                              type="button"
                              className="btn btn--sm"
                              onClick={() => {
                                setEditingEntry(entry);
                                setEntryModalOpen(true);
                              }}
                            >
                              Editar
                            </button>
                          ) : null}
                          {canDelete ? (
                            <button
                              type="button"
                              className="btn btn--sm btn--danger"
                              onClick={() => setDeletingEntry(entry)}
                            >
                              Excluir
                            </button>
                          ) : null}
                          {!canEdit && !canDelete ? (
                            <span className="muted">—</span>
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

      {entryModalOpen ? (
        <OnlineCashflowFormModal
          key={editingEntry?.id ?? "new-online-entry"}
          open={entryModalOpen}
          entry={editingEntry}
          categories={data.categories}
          onClose={() => {
            setEntryModalOpen(false);
            setEditingEntry(null);
          }}
          onSaved={(message, targetMonthKey) => {
            setEntryModalOpen(false);
            setEditingEntry(null);
            notify(message);
            const nextMonth =
              monthKey === "all"
                ? "all"
                : targetMonthKey && targetMonthKey !== monthKey
                  ? targetMonthKey
                  : monthKey;
            if (nextMonth !== monthKey) {
              setMonthKey(nextMonth);
            }
            void fetchDashboard({ month: nextMonth });
          }}
        />
      ) : null}

      <DeleteOnlineEntryModal
        entry={deletingEntry}
        onClose={() => setDeletingEntry(null)}
        onDeleted={(message) => {
          setDeletingEntry(null);
          notify(message, true);
          void fetchDashboard();
        }}
      />

      <OnlineCashflowCategoriesModal
        open={categoriesModalOpen}
        categories={data.categories}
        canCreate={canCreate}
        canEdit={canEdit}
        canDelete={canDelete}
        onClose={() => setCategoriesModalOpen(false)}
        onCategoriesChanged={(updated) => {
          handleCategoriesChanged(updated);
          void fetchDashboard();
        }}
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
