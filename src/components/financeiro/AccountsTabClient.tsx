"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { formatCurrencyBrl } from "@/lib/format/br";
import {
  ACCOUNT_STATUS_LABELS,
  type AccountDirection,
  type AccountsStatusFilter,
  type AccountsTabData,
  type FinancialAccountView,
  type FinancialInstallmentView,
  type FinanceiroBadgeCounts,
  type ReceivableOriginFilter,
  type SettlementView,
} from "@/lib/financeiro/types";
import { EmptyState, StatusPill } from "@/components/ds/StatusStates";
import {
  getFinancialAccountCancellability,
  getFinancialAccountEditability,
} from "@/lib/financeiro/validators";
import {
  AccountDetailDrawer,
  getAccountStatusTone,
} from "@/components/financeiro/AccountDetailDrawer";
import { AccountFormModal } from "@/components/financeiro/AccountFormModal";
import { FinanceiroMonthPicker } from "@/components/financeiro/FinanceiroMonthPicker";
import { SettleInstallmentModal } from "@/components/financeiro/SettleInstallmentModal";
import { ReverseOrCancelModal } from "@/components/financeiro/ReverseOrCancelModal";

interface AccountsTabClientProps {
  direction: AccountDirection;
  initialData: AccountsTabData;
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
  onBadgesUpdated: (badges: FinanceiroBadgeCounts) => void;
  onDataUpdated?: (data: AccountsTabData) => void;
  onCashflowDirty: () => void;
  onNotify: (message: string, warn?: boolean) => void;
}

function formatDateBr(dateKey: string | null): string {
  if (!dateKey) return "—";
  const parts = dateKey.slice(0, 10).split("-");
  if (parts.length !== 3) return dateKey;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function resolveDisplayedDueDate(
  acc: FinancialAccountView,
  monthFilter: string,
): {
  dueDate: string | null;
  isOverdue: boolean;
  isDueToday: boolean;
} {
  if (monthFilter === "all") {
    return {
      dueDate: acc.nextDueDate,
      isOverdue: acc.hasOverdue,
      isDueToday: acc.hasDueToday,
    };
  }

  const prefix = `${monthFilter}-`;
  const matching = acc.installments.filter(
    (i) =>
      i.dueDate.startsWith(prefix) &&
      (acc.storedStatus === "cancelado" || i.storedStatus !== "cancelado"),
  );
  const openInMonth = matching.find(
    (i) => i.storedStatus !== "quitado" && i.remainingAmount > 0,
  );
  const target = openInMonth ?? matching[0];
  if (!target) {
    return {
      dueDate: acc.nextDueDate,
      isOverdue: acc.hasOverdue,
      isDueToday: acc.hasDueToday,
    };
  }

  return {
    dueDate: target.dueDate,
    isOverdue: target.isOverdue,
    isDueToday: target.isDueToday,
  };
}

export function AccountsTabClient({
  direction,
  initialData,
  canCreate,
  canEdit,
  canDelete,
  onBadgesUpdated,
  onDataUpdated,
  onCashflowDirty,
  onNotify,
}: AccountsTabClientProps) {
  const isPayable = direction === "payable";
  const apiBase = isPayable
    ? "/api/financeiro/payables"
    : "/api/financeiro/receivables";

  const [data, setData] = useState<AccountsTabData>(initialData);
  const [prevInitialData, setPrevInitialData] = useState(initialData);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [monthFilter, setMonthFilter] = useState<string>(
    initialData.monthKey ?? "all",
  );
  const [statusFilter, setStatusFilter] =
    useState<AccountsStatusFilter>("pending");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [originFilter, setOriginFilter] =
    useState<ReceivableOriginFilter>("all");
  const [searchInput, setSearchInput] = useState("");

  const hasCustomFilter =
    monthFilter !== "all" ||
    statusFilter !== "pending" ||
    categoryFilter !== "all" ||
    originFilter !== "all" ||
    searchInput.trim().length > 0;
  if (prevInitialData !== initialData) {
    setPrevInitialData(initialData);
    if (!hasCustomFilter) {
      setData(initialData);
    }
  }

  const [createOpen, setCreateOpen] = useState(false);
  const [editingAccount, setEditingAccount] =
    useState<FinancialAccountView | null>(null);
  const [activeAccountId, setActiveAccountId] = useState<string | null>(null);
  const [settlingTarget, setSettlingTarget] = useState<{
    account: FinancialAccountView;
    installment: FinancialInstallmentView;
  } | null>(null);
  const [reverseOrCancelTarget, setReverseOrCancelTarget] = useState<{
    mode: "reverse_settlement" | "cancel_account";
    account: FinancialAccountView;
    settlement: SettlementView | null;
  } | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const searchTimerRef = useRef<number | null>(null);

  const fetchTabData = useCallback(
    async (overrides?: {
      month?: string;
      status?: AccountsStatusFilter;
      categoryId?: string;
      origin?: ReceivableOriginFilter;
      search?: string;
    }) => {
      const targetMonth = overrides?.month ?? monthFilter;
      const targetStatus = overrides?.status ?? statusFilter;
      const targetCategory = overrides?.categoryId ?? categoryFilter;
      const targetOrigin = overrides?.origin ?? originFilter;
      const targetSearch = (overrides?.search ?? searchInput).trim();

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setLoading(true);
      setLoadError(null);
      try {
        const params = new URLSearchParams({ status: targetStatus });
        if (targetMonth && targetMonth !== "all") {
          params.set("month", targetMonth);
        }
        if (targetCategory !== "all") params.set("categoryId", targetCategory);
        if (!isPayable && targetOrigin !== "all") {
          params.set("origin", targetOrigin);
        }
        if (targetSearch) params.set("search", targetSearch);

        const res = await fetch(`${apiBase}?${params.toString()}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const payload = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          data?: AccountsTabData;
          badges?: FinanceiroBadgeCounts;
          error?: { message?: string };
        };

        if (controller.signal.aborted) return;

        if (!res.ok || !payload.ok || !payload.data) {
          setLoadError(
            payload.error?.message ?? "Não foi possível carregar as contas.",
          );
          return;
        }
        setData(payload.data);
        if (
          targetMonth === "all" &&
          targetStatus === "pending" &&
          targetCategory === "all" &&
          targetOrigin === "all" &&
          !targetSearch
        ) {
          onDataUpdated?.(payload.data);
        }
        if (payload.badges) {
          onBadgesUpdated(payload.badges);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setLoadError("Erro de conexão ao consultar contas financeiras.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    },
    [
      apiBase,
      categoryFilter,
      isPayable,
      monthFilter,
      onBadgesUpdated,
      onDataUpdated,
      originFilter,
      searchInput,
      statusFilter,
    ],
  );

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      if (searchTimerRef.current !== null) {
        window.clearTimeout(searchTimerRef.current);
      }
    };
  }, []);

  function handleSearchChange(val: string) {
    setSearchInput(val);
    if (searchTimerRef.current !== null) {
      window.clearTimeout(searchTimerRef.current);
    }
    searchTimerRef.current = window.setTimeout(() => {
      void fetchTabData({ search: val });
    }, 250);
  }

  const activeAccount = useMemo(() => {
    if (!activeAccountId || !data) return null;
    return data.accounts.find((a) => a.id === activeAccountId) ?? null;
  }, [activeAccountId, data]);

  const categoriesForFilter = useMemo(() => {
    if (!data) return [];
    const expected = isPayable ? "despesa" : "receita";
    return data.categories.filter((c) => c.movementType === expected);
  }, [data, isPayable]);

  const canSettle = canCreate || canEdit;

  return (
    <>
      <section
        className="kpis kpis--scroll"
        aria-label={
          isPayable
            ? "Indicadores de Contas a Pagar"
            : "Indicadores de Contas a Receber"
        }
      >
        <article className="kpi kpi--1">
          <div className="kpi__label">
            <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
              <rect x="3" y="5" width="18" height="14" rx="2.5" />
              <path d="M3 10h18" />
            </svg>
            <span>{isPayable ? "Saldo a pagar" : "Saldo a receber"}</span>
          </div>
          <div className="kpi__value">
            {formatCurrencyBrl(data?.summary.pendingTotal ?? 0)}
          </div>
          <div className="kpi__foot">
            <span className="delta">
              {data?.summary.openAccountsCount ?? 0}{" "}
              {(data?.summary.openAccountsCount ?? 0) === 1 ? "conta" : "contas"}
            </span>
            <small>Em aberto / parcial</small>
          </div>
        </article>

        <article className="kpi kpi--2">
          <div className="kpi__label">
            <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="9" />
              <path d="M12 7v5l3 2" />
            </svg>
            <span>Atrasado</span>
          </div>
          <div
            className="kpi__value"
            style={{
              color:
                (data?.summary.overdueTotal ?? 0) > 0
                  ? "var(--bad)"
                  : "var(--ink)",
            }}
          >
            {formatCurrencyBrl(data?.summary.overdueTotal ?? 0)}
          </div>
          <div className="kpi__foot">
            <span
              className={`delta ${(data?.summary.overdueInstallmentsCount ?? 0) > 0 ? "delta--down" : ""}`}
            >
              {data?.summary.overdueInstallmentsCount ?? 0} parcela(s)
            </span>
            <small>Vencidas antes de hoje</small>
          </div>
        </article>

        <article className="kpi kpi--3">
          <div className="kpi__label">
            <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
              <rect x="3" y="4" width="18" height="17" rx="2.5" />
              <path d="M8 2v4M16 2v4M3 10h18" />
            </svg>
            <span>Vence hoje</span>
          </div>
          <div className="kpi__value">
            {formatCurrencyBrl(data?.summary.dueTodayTotal ?? 0)}
          </div>
          <div className="kpi__foot">
            <span className="delta">
              {data?.summary.dueTodayInstallmentsCount ?? 0} parcela(s)
            </span>
            <small>Vencimento no dia local</small>
          </div>
        </article>

        <article className="kpi kpi--4">
          <div className="kpi__label">
            <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M5 12l5 5L20 7" />
            </svg>
            <span>{isPayable ? "Pago no mês" : "Recebido no mês"}</span>
          </div>
          <div className="kpi__value" style={{ color: "var(--good)" }}>
            {formatCurrencyBrl(data?.summary.settledThisMonthTotal ?? 0)}
          </div>
          <div className="kpi__foot">
            <span className="delta delta--up">Realizado</span>
            <small>Baixas efetivas do mês</small>
          </div>
        </article>
      </section>

      <section
        className="card card--flush"
        aria-label={
          isPayable ? "Lista de Contas a Pagar" : "Lista de Contas a Receber"
        }
      >
        <div className="chead">
          <div className="chead__text">
            <h2>
              {isPayable ? "Contas a Pagar" : "Contas a Receber"}
              {loading ? (
                <StatusPill tone="info" plain>
                  Atualizando...
                </StatusPill>
              ) : null}
            </h2>
            <p>
              {isPayable
                ? "Fornecedores, vencimentos, comprovantes privados e baixas parciais ou totais integradas ao caixa."
                : "Clientes CRM, parcelas geradas automaticamente na confirmação de pedidos e baixas integradas ao caixa."}
            </p>
          </div>

          <div className="phead__actions">
            <FinanceiroMonthPicker
              monthKey={monthFilter}
              onSelectMonth={(nextMonth) => {
                setMonthFilter(nextMonth);
                void fetchTabData({ month: nextMonth });
              }}
            />

            {canCreate ? (
              <button
                type="button"
                className="btn btn--primary"
                onClick={() => setCreateOpen(true)}
              >
                {isPayable ? "+ Nova conta a pagar" : "+ Nova conta a receber"}
              </button>
            ) : null}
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
                placeholder={
                  isPayable
                    ? "Buscar fornecedor, descrição ou categoria..."
                    : "Buscar cliente, pedido #PED ou descrição..."
                }
                value={searchInput}
                onChange={(e) => handleSearchChange(e.target.value)}
                aria-label="Buscar contas"
              />
            </div>

            <div className="chips" role="group" aria-label="Filtrar por situação">
              <button
                type="button"
                className="chip"
                aria-pressed={statusFilter === "pending"}
                onClick={() => {
                  setStatusFilter("pending");
                  void fetchTabData({ status: "pending" });
                }}
              >
                Pendentes{" "}
                <span className="badge">{data?.counts.pending ?? 0}</span>
              </button>
              <button
                type="button"
                className="chip"
                aria-pressed={statusFilter === "atrasado"}
                onClick={() => {
                  setStatusFilter("atrasado");
                  void fetchTabData({ status: "atrasado" });
                }}
              >
                Atrasadas{" "}
                <span className="badge">{data?.counts.atrasado ?? 0}</span>
              </button>
              <button
                type="button"
                className="chip"
                aria-pressed={statusFilter === "parcial"}
                onClick={() => {
                  setStatusFilter("parcial");
                  void fetchTabData({ status: "parcial" });
                }}
              >
                Parciais{" "}
                <span className="badge">{data?.counts.parcial ?? 0}</span>
              </button>
              <button
                type="button"
                className="chip"
                aria-pressed={statusFilter === "quitado"}
                onClick={() => {
                  setStatusFilter("quitado");
                  void fetchTabData({ status: "quitado" });
                }}
              >
                Quitadas{" "}
                <span className="badge">{data?.counts.quitado ?? 0}</span>
              </button>
              <button
                type="button"
                className="chip"
                aria-pressed={statusFilter === "all"}
                onClick={() => {
                  setStatusFilter("all");
                  void fetchTabData({ status: "all" });
                }}
              >
                Todas <span className="badge">{data?.counts.all ?? 0}</span>
              </button>
            </div>

            <select
              className="select"
              style={{ width: 190, flex: "0 1 190px" }}
              value={categoryFilter}
              onChange={(e) => {
                const next = e.target.value;
                setCategoryFilter(next);
                void fetchTabData({ categoryId: next });
              }}
              aria-label="Filtrar por categoria"
            >
              <option value="all">Todas categorias</option>
              {categoriesForFilter.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {!c.isActive ? " (inativa)" : ""}
                </option>
              ))}
            </select>

            {!isPayable ? (
              <select
                className="select"
                style={{ width: 175, flex: "0 1 175px" }}
                value={originFilter}
                onChange={(e) => {
                  const next = e.target.value as ReceivableOriginFilter;
                  setOriginFilter(next);
                  void fetchTabData({ origin: next });
                }}
                aria-label="Filtrar por origem"
              >
                <option value="all">Todas origens</option>
                <option value="order">Originadas de Pedido</option>
                <option value="manual">Lançamento avulso</option>
              </select>
            ) : null}
          </div>
        </div>

        {loadError ? (
          <div style={{ padding: "0 20px 20px" }}>
            <div className="banner banner--bad">{loadError}</div>
          </div>
        ) : null}

        {!data && loading ? (
          <EmptyState
            title="Carregando contas..."
            description="Buscando títulos, parcelas e histórico de baixas."
          />
        ) : !data || data.accounts.length === 0 ? (
          <EmptyState
            title={
              isPayable
                ? "Nenhuma conta a pagar encontrada"
                : "Nenhuma conta a receber encontrada"
            }
            description={
              isPayable
                ? "Ajuste os filtros ou registre uma nova conta a pagar com parcelas."
                : "Ajuste os filtros, confirme um pedido comercial ou registre uma conta a receber."
            }
            action={
              canCreate ? (
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={() => setCreateOpen(true)}
                >
                  {isPayable ? "+ Nova conta a pagar" : "+ Nova conta a receber"}
                </button>
              ) : undefined
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="table table--stack">
              <thead>
                <tr>
                  <th>{monthFilter === "all" ? "Próx. vencimento" : "Vencimento"}</th>
                  <th>
                    {isPayable ? "Fornecedor / Descrição" : "Cliente / Descrição"}
                  </th>
                  <th>Categoria</th>
                  <th>Parcelas</th>
                  <th>Situação</th>
                  <th className="r">Saldo pendente</th>
                  <th className="r">Ações</th>
                </tr>
              </thead>
              <tbody>
                {data.accounts.map((acc) => {
                  const nextOpenInstallment = acc.installments.find(
                    (i) =>
                      i.storedStatus !== "quitado" &&
                      i.storedStatus !== "cancelado" &&
                      i.remainingAmount > 0,
                  );
                  const editability = getFinancialAccountEditability(acc);
                  const cancellability = getFinancialAccountCancellability(acc);
                  const displayedDue = resolveDisplayedDueDate(acc, monthFilter);

                  return (
                    <tr
                      key={acc.id}
                      className={`is-click ${acc.storedStatus === "cancelado" ? "fin-row-cancelled" : ""}`}
                      onClick={() => setActiveAccountId(acc.id)}
                    >
                      <td className="m-sub">
                        <span
                          style={
                            displayedDue.isOverdue
                              ? { color: "var(--bad)", fontWeight: 700 }
                              : displayedDue.isDueToday
                                ? { color: "var(--warn)", fontWeight: 700 }
                                : undefined
                          }
                        >
                          {formatDateBr(displayedDue.dueDate)}
                        </span>
                      </td>

                      <td className="m-main">
                        <div className="cell__text">
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: 6,
                              flexWrap: "wrap",
                            }}
                          >
                            <b>{acc.counterpartyName}</b>
                            {acc.sourceOrderCode ? (
                              <Link
                                href={`/orcamentos-pedidos?orderId=${acc.sourceOrderId}`}
                                className="pill pill--accent"
                                onClick={(e) => e.stopPropagation()}
                              >
                                {acc.sourceOrderCode}
                              </Link>
                            ) : null}
                            {isPayable && acc.attachments.length > 0 ? (
                              <span className="pill pill--plain">
                                {acc.attachments.length} anexo(s)
                              </span>
                            ) : null}
                          </div>
                          <small>{acc.description}</small>
                        </div>
                      </td>

                      <td>{acc.categoryName}</td>

                      <td>
                        <div className="cell__text">
                          <span>
                            {acc.settledInstallmentsCount}/
                            {acc.installmentsCount} quitada(s)
                          </span>
                          {acc.settledAmount > 0 ? (
                            <small style={{ color: "var(--good)" }}>
                              Baixado: {formatCurrencyBrl(acc.settledAmount)}
                            </small>
                          ) : null}
                        </div>
                      </td>

                      <td className="m-tag">
                        <StatusPill
                          tone={getAccountStatusTone(acc.effectiveStatus)}
                        >
                          {ACCOUNT_STATUS_LABELS[acc.effectiveStatus]}
                        </StatusPill>
                      </td>

                      <td className="r m-end">
                        <div className="cell__text" style={{ alignItems: "flex-end" }}>
                          <b
                            style={{
                              color:
                                acc.hasOverdue && acc.remainingAmount > 0
                                  ? "var(--bad)"
                                  : acc.storedStatus === "quitado"
                                    ? "var(--good)"
                                    : "var(--ink)",
                            }}
                          >
                            {formatCurrencyBrl(acc.remainingAmount)}
                          </b>
                          <small className="muted">
                            de {formatCurrencyBrl(acc.totalAmount)}
                          </small>
                        </div>
                      </td>

                      <td className="r">
                        <div
                          style={{
                            display: "inline-flex",
                            gap: 6,
                            flexWrap: "wrap",
                            justifyContent: "flex-end",
                          }}
                          onClick={(e) => e.stopPropagation()}
                        >
                          {canSettle && nextOpenInstallment ? (
                            <button
                              type="button"
                              className="btn btn--sm btn--primary"
                              onClick={() =>
                                setSettlingTarget({
                                  account: acc,
                                  installment: nextOpenInstallment,
                                })
                              }
                            >
                              Baixar
                            </button>
                          ) : null}
                          {canEdit ? (
                            <button
                              type="button"
                              className="btn btn--sm"
                              disabled={!editability.editable}
                              title={
                                editability.reason ??
                                "Editar dados e parcelas do registro"
                              }
                              onClick={() => setEditingAccount(acc)}
                            >
                              Editar
                            </button>
                          ) : null}
                          <button
                            type="button"
                            className="btn btn--sm"
                            onClick={() => setActiveAccountId(acc.id)}
                          >
                            Parcelas
                          </button>
                          {canDelete && cancellability.cancellable ? (
                            <button
                              type="button"
                              className="btn btn--sm btn--danger"
                              onClick={() =>
                                setReverseOrCancelTarget({
                                  mode: "cancel_account",
                                  account: acc,
                                  settlement: null,
                                })
                              }
                            >
                              Cancelar
                            </button>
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

      {createOpen && data ? (
        <AccountFormModal
          key={`${direction}-create-${data.accounts.length}`}
          open={createOpen}
          mode="create"
          direction={direction}
          categories={data.categories}
          clients={data.clients}
          onClose={() => setCreateOpen(false)}
          onSaved={(msg) => {
            setCreateOpen(false);
            onNotify(msg);
            onCashflowDirty();
            void fetchTabData();
          }}
        />
      ) : null}

      {editingAccount && data ? (
        <AccountFormModal
          key={`${direction}-edit-${editingAccount.id}-${editingAccount.updatedAt}`}
          open={Boolean(editingAccount)}
          mode="edit"
          initialAccount={editingAccount}
          direction={direction}
          categories={data.categories}
          clients={data.clients}
          onClose={() => setEditingAccount(null)}
          onSaved={(msg) => {
            setEditingAccount(null);
            onNotify(msg);
            onCashflowDirty();
            void fetchTabData();
          }}
        />
      ) : null}

      <AccountDetailDrawer
        account={activeAccount}
        canSettle={canSettle}
        canEdit={canEdit}
        canDelete={canDelete}
        onClose={() => setActiveAccountId(null)}
        onRequestEditAccount={(account) => setEditingAccount(account)}
        onRequestSettle={(account, installment) =>
          setSettlingTarget({ account, installment })
        }
        onRequestReverseSettlement={(account, settlement) =>
          setReverseOrCancelTarget({
            mode: "reverse_settlement",
            account,
            settlement,
          })
        }
        onRequestCancelAccount={(account) =>
          setReverseOrCancelTarget({
            mode: "cancel_account",
            account,
            settlement: null,
          })
        }
        onAttachmentsChanged={(msg, warn) => {
          onNotify(msg, warn);
          void fetchTabData();
        }}
      />

      {settlingTarget ? (
        <SettleInstallmentModal
          key={settlingTarget.installment.id}
          account={settlingTarget.account}
          installment={settlingTarget.installment}
          onClose={() => setSettlingTarget(null)}
          onSettled={(msg) => {
            setSettlingTarget(null);
            onNotify(msg);
            onCashflowDirty();
            void fetchTabData();
          }}
        />
      ) : null}

      {reverseOrCancelTarget ? (
        <ReverseOrCancelModal
          key={`${reverseOrCancelTarget.mode}-${reverseOrCancelTarget.settlement?.id ?? reverseOrCancelTarget.account.id}`}
          mode={reverseOrCancelTarget.mode}
          account={reverseOrCancelTarget.account}
          settlement={reverseOrCancelTarget.settlement}
          onClose={() => setReverseOrCancelTarget(null)}
          onCompleted={(msg) => {
            setReverseOrCancelTarget(null);
            onNotify(msg, true);
            onCashflowDirty();
            void fetchTabData();
          }}
        />
      ) : null}
    </>
  );
}

