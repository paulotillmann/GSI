"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import type {
  AccountsTabData,
  FinancialAlertsTabData,
  FinanceiroBadgeCounts,
  FinanceiroDashboardData,
  FinanceiroTabKey,
} from "@/lib/financeiro/types";
import { FinanceiroClient } from "@/components/financeiro/FinanceiroClient";
import { AccountsTabClient } from "@/components/financeiro/AccountsTabClient";
import { FinancialAlertsTabClient } from "@/components/financeiro/FinancialAlertsTabClient";

interface FinanceiroWorkspaceClientProps {
  initialTab: FinanceiroTabKey;
  initialCashflowData: FinanceiroDashboardData | null;
  initialPayablesData: AccountsTabData | null;
  initialReceivablesData: AccountsTabData | null;
  initialAlertsData: FinancialAlertsTabData | null;
  initialBadges: FinanceiroBadgeCounts;
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
}

interface ToastItem {
  id: number;
  message: string;
  warn?: boolean;
}

function TabLoadingSkeleton() {
  return (
    <div style={{ paddingTop: 14 }} aria-busy="true" aria-live="polite">
      <section className="kpis" aria-label="Carregando aba financeira">
        {[1, 2, 3, 4].map((item) => (
          <div key={item} className={`kpi kpi--${item}`}>
            <div className="skeleton" style={{ width: "55%", height: 14 }} />
            <div
              className="skeleton"
              style={{ width: "70%", height: 26, marginTop: 12 }}
            />
            <div
              className="skeleton"
              style={{ width: "80%", height: 12, marginTop: "auto" }}
            />
          </div>
        ))}
      </section>
      <section className="card" style={{ marginTop: 14 }}>
        <div
          className="skeleton"
          style={{ width: 220, height: 20, marginBottom: 14 }}
        />
        <div className="skeleton" style={{ width: "100%", height: 210 }} />
      </section>
    </div>
  );
}

export function FinanceiroWorkspaceClient({
  initialTab,
  initialCashflowData,
  initialPayablesData,
  initialReceivablesData,
  initialAlertsData,
  initialBadges,
  canCreate,
  canEdit,
  canDelete,
}: FinanceiroWorkspaceClientProps) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<FinanceiroTabKey>(initialTab);
  const [badges, setBadges] = useState<FinanceiroBadgeCounts>(initialBadges);
  const [cashflowData, setCashflowData] =
    useState<FinanceiroDashboardData | null>(initialCashflowData);
  const [payablesData, setPayablesData] = useState<AccountsTabData | null>(
    initialPayablesData,
  );
  const [receivablesData, setReceivablesData] =
    useState<AccountsTabData | null>(initialReceivablesData);
  const [cashflowVersion, setCashflowVersion] = useState(0);
  const [cashflowDirty, setCashflowDirty] = useState(false);
  const [alertsData, setAlertsData] =
    useState<FinancialAlertsTabData | null>(initialAlertsData);
  const [alertsVersion, setAlertsVersion] = useState(0);
  const [alertsDirty, setAlertsDirty] = useState(false);
  const [loadingTab, setLoadingTab] = useState<FinanceiroTabKey | null>(null);
  const [tabError, setTabError] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const [prevProps, setPrevProps] = useState({
    initialCashflowData,
    initialPayablesData,
    initialReceivablesData,
    initialAlertsData,
    initialBadges,
  });

  if (
    prevProps.initialCashflowData !== initialCashflowData ||
    prevProps.initialPayablesData !== initialPayablesData ||
    prevProps.initialReceivablesData !== initialReceivablesData ||
    prevProps.initialAlertsData !== initialAlertsData ||
    prevProps.initialBadges !== initialBadges
  ) {
    setPrevProps({
      initialCashflowData,
      initialPayablesData,
      initialReceivablesData,
      initialAlertsData,
      initialBadges,
    });
    if (initialCashflowData) setCashflowData(initialCashflowData);
    if (initialPayablesData) setPayablesData(initialPayablesData);
    if (initialReceivablesData) setReceivablesData(initialReceivablesData);
    if (initialAlertsData) setAlertsData(initialAlertsData);
    setBadges(initialBadges);
  }

  const notify = useCallback((message: string, warn = false) => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev, { id, message, warn }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4400);
  }, []);

  async function loadTabData(tab: FinanceiroTabKey, showLoading: boolean) {
    if (showLoading && loadingTab === tab) return;
    if (showLoading) {
      setLoadingTab(tab);
      setTabError(null);
    }
    try {
      if (tab === "fluxo") {
        const res = await fetch("/api/financeiro/movements?status=realizado", {
          cache: "no-store",
        });
        const payload = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          data?: FinanceiroDashboardData;
          error?: { message?: string };
        };
        if (res.ok && payload.ok && payload.data) {
          setCashflowData(payload.data);
          setCashflowVersion((v) => v + 1);
          setCashflowDirty(false);
        } else if (showLoading) {
          setTabError(
            payload.error?.message ?? "Não foi possível carregar o Fluxo de Caixa.",
          );
        }
      } else if (tab === "pagar" || tab === "receber") {
        const endpoint =
          tab === "pagar"
            ? "/api/financeiro/payables?status=pending"
            : "/api/financeiro/receivables?status=pending";
        const res = await fetch(endpoint, { cache: "no-store" });
        const payload = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          data?: AccountsTabData;
          badges?: FinanceiroBadgeCounts;
          error?: { message?: string };
        };
        if (res.ok && payload.ok && payload.data) {
          if (tab === "pagar") {
            setPayablesData(payload.data);
          } else {
            setReceivablesData(payload.data);
          }
          if (payload.badges) {
            setBadges(payload.badges);
          }
        } else if (showLoading) {
          setTabError(
            payload.error?.message ?? "Não foi possível carregar os títulos.",
          );
        }
      } else {
        const res = await fetch("/api/financeiro/alerts", {
          cache: "no-store",
        });
        const payload = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          data?: FinancialAlertsTabData;
          error?: { message?: string };
        };
        if (res.ok && payload.ok && payload.data) {
          setAlertsData(payload.data);
          setAlertsVersion((v) => v + 1);
          setAlertsDirty(false);
        } else if (showLoading) {
          setTabError(
            payload.error?.message ??
              "Não foi possível carregar os Alertas 07h.",
          );
        }
      }
    } catch {
      if (showLoading) {
        setTabError("Erro de conexão ao carregar esta seção financeira.");
      }
    } finally {
      if (showLoading) {
        setLoadingTab((cur) => (cur === tab ? null : cur));
      }
    }
  }

  function handleBadgesChange(nextBadges: FinanceiroBadgeCounts) {
    setBadges(nextBadges);
    setAlertsDirty(true);
  }

  function handleAccountsMutated() {
    setCashflowDirty(true);
    setAlertsDirty(true);
    router.refresh();
  }

  function switchTab(nextTab: FinanceiroTabKey) {
    setActiveTab(nextTab);
    setTabError(null);
    if (nextTab === "fluxo" && (!cashflowData || cashflowDirty)) {
      void loadTabData("fluxo", !cashflowData);
    } else if (nextTab === "pagar" && !payablesData) {
      void loadTabData("pagar", true);
    } else if (nextTab === "receber" && !receivablesData) {
      void loadTabData("receber", true);
    } else if (nextTab === "alertas" && (!alertsData || alertsDirty)) {
      void loadTabData("alertas", !alertsData);
    }
    try {
      const url = new URL(window.location.href);
      if (nextTab === "fluxo") {
        url.searchParams.delete("tab");
      } else {
        url.searchParams.set("tab", nextTab);
      }
      window.history.replaceState({}, "", url.toString());
    } catch {
      // Ignora em ambientes sem window.history completo
    }
  }

  return (
    <>
      <nav
        className="tabs"
        role="tablist"
        aria-label="Seções do módulo Financeiro"
        style={{ marginTop: 14 }}
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "fluxo"}
          className="tabs__item"
          onClick={() => switchTab("fluxo")}
        >
          Fluxo de Caixa
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "pagar"}
          className="tabs__item"
          onClick={() => switchTab("pagar")}
        >
          Contas a Pagar
          <span
            className="tabs__badge"
            style={
              badges.payablesOverdue > 0
                ? { background: "var(--bad-soft)", color: "var(--bad)" }
                : undefined
            }
          >
            {badges.payablesPending}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "receber"}
          className="tabs__item"
          onClick={() => switchTab("receber")}
        >
          Contas a Receber
          <span
            className="tabs__badge"
            style={
              badges.receivablesOverdue > 0
                ? { background: "var(--bad-soft)", color: "var(--bad)" }
                : undefined
            }
          >
            {badges.receivablesPending}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "alertas"}
          className="tabs__item"
          onClick={() => switchTab("alertas")}
        >
          Alertas 07h
          {alertsData ? (
            <span
              className="tabs__badge"
              style={
                alertsData.eligibleRecipientsCount === 0
                  ? { background: "var(--warn-soft)", color: "var(--warn)" }
                  : undefined
              }
            >
              {alertsData.eligibleRecipientsCount}
            </span>
          ) : null}
        </button>
      </nav>

      {tabError &&
      ((activeTab === "fluxo" && !cashflowData) ||
        (activeTab === "pagar" && !payablesData) ||
        (activeTab === "receber" && !receivablesData) ||
        (activeTab === "alertas" && !alertsData)) ? (
        <section className="card" style={{ marginTop: 14 }}>
          <div className="banner banner--bad" style={{ marginBottom: 12 }}>
            {tabError}
          </div>
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => void loadTabData(activeTab, true)}
          >
            Tentar novamente
          </button>
        </section>
      ) : activeTab === "fluxo" ? (
        cashflowData ? (
          <FinanceiroClient
            key={`fluxo-${cashflowVersion}`}
            initialData={cashflowData}
            canCreate={canCreate}
            canEdit={canEdit}
            canDelete={canDelete}
            onNavigateTab={switchTab}
          />
        ) : (
          <TabLoadingSkeleton />
        )
      ) : activeTab === "pagar" ? (
        payablesData ? (
          <AccountsTabClient
            key="accounts-pagar"
            direction="payable"
            initialData={payablesData}
            canCreate={canCreate}
            canEdit={canEdit}
            canDelete={canDelete}
            onBadgesUpdated={handleBadgesChange}
            onDataUpdated={setPayablesData}
            onCashflowDirty={handleAccountsMutated}
            onNotify={notify}
          />
        ) : (
          <TabLoadingSkeleton />
        )
      ) : activeTab === "receber" ? (
        receivablesData ? (
          <AccountsTabClient
            key="accounts-receber"
            direction="receivable"
            initialData={receivablesData}
            canCreate={canCreate}
            canEdit={canEdit}
            canDelete={canDelete}
            onBadgesUpdated={handleBadgesChange}
            onDataUpdated={setReceivablesData}
            onCashflowDirty={handleAccountsMutated}
            onNotify={notify}
          />
        ) : (
          <TabLoadingSkeleton />
        )
      ) : alertsData ? (
        <FinancialAlertsTabClient
          key={`alertas-${alertsVersion}`}
          initialData={alertsData}
          onNotify={notify}
        />
      ) : (
        <TabLoadingSkeleton />
      )}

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
