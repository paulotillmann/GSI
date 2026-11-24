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
  initialCashflowData: FinanceiroDashboardData;
  initialPayablesData: AccountsTabData;
  initialReceivablesData: AccountsTabData;
  initialAlertsData: FinancialAlertsTabData;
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
  const [cashflowData, setCashflowData] = useState<FinanceiroDashboardData>(
    initialCashflowData,
  );
  const [payablesData, setPayablesData] =
    useState<AccountsTabData>(initialPayablesData);
  const [receivablesData, setReceivablesData] =
    useState<AccountsTabData>(initialReceivablesData);
  const [cashflowVersion, setCashflowVersion] = useState(0);
  const [cashflowDirty, setCashflowDirty] = useState(false);
  const [alertsData, setAlertsData] =
    useState<FinancialAlertsTabData>(initialAlertsData);
  const [alertsVersion, setAlertsVersion] = useState(0);
  const [alertsDirty, setAlertsDirty] = useState(false);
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
    setCashflowData(initialCashflowData);
    setPayablesData(initialPayablesData);
    setReceivablesData(initialReceivablesData);
    setAlertsData(initialAlertsData);
    setBadges(initialBadges);
  }

  const notify = useCallback((message: string, warn = false) => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev, { id, message, warn }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4400);
  }, []);

  async function refreshCashflowSilently() {
    try {
      const res = await fetch("/api/financeiro/movements?status=realizado", {
        cache: "no-store",
      });
      const payload = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        data?: FinanceiroDashboardData;
      };
      if (res.ok && payload.ok && payload.data) {
        setCashflowData(payload.data);
        setCashflowVersion((v) => v + 1);
        setCashflowDirty(false);
      }
    } catch {
      // Mantém dados atuais em falha transitória
    }
  }

  async function refreshAlertsSilently() {
    try {
      const res = await fetch("/api/financeiro/alerts", {
        cache: "no-store",
      });
      const payload = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        data?: FinancialAlertsTabData;
      };
      if (res.ok && payload.ok && payload.data) {
        setAlertsData(payload.data);
        setAlertsVersion((v) => v + 1);
        setAlertsDirty(false);
      }
    } catch {
      // Mantém dados atuais em falha transitória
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
    if (nextTab === "fluxo" && cashflowDirty) {
      void refreshCashflowSilently();
    } else if (nextTab === "alertas" && alertsDirty) {
      void refreshAlertsSilently();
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
        </button>
      </nav>

      {activeTab === "fluxo" ? (
        <FinanceiroClient
          key={`fluxo-${cashflowVersion}`}
          initialData={cashflowData}
          canCreate={canCreate}
          canEdit={canEdit}
          canDelete={canDelete}
          onNavigateTab={switchTab}
        />
      ) : activeTab === "pagar" ? (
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
      ) : activeTab === "receber" ? (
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
        <FinancialAlertsTabClient
          key={`alertas-${alertsVersion}`}
          initialData={alertsData}
          onNotify={notify}
        />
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
