import Link from "next/link";
import { requireActiveSessionPage } from "@/lib/auth/server-context";
import { hasModulePermission } from "@/lib/auth/guards";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getFinanceiroDashboardData } from "@/lib/financeiro/repository";
import {
  getAccountsTabData,
  getPayableReceivableBadgeCounts,
} from "@/lib/financeiro/accounts-repository";
import { getFinancialDailyAlertsTabData } from "@/lib/financeiro/daily-alerts";
import type { FinanceiroTabKey } from "@/lib/financeiro/types";
import { ErrorState } from "@/components/ds/StatusStates";
import { FinanceiroWorkspaceClient } from "@/components/financeiro/FinanceiroWorkspaceClient";

export const dynamic = "force-dynamic";

export default async function FinanceiroPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const ctx = await requireActiveSessionPage();

  if (!hasModulePermission(ctx, "financeiro", "view")) {
    return (
      <section className="card" style={{ marginTop: 22 }}>
        <ErrorState
          title="Acesso negado ao módulo Financeiro"
          message="O módulo Financeiro é restrito por padrão. Solicite autorização ao administrador em Configurações > Usuários."
          action={
            <Link href="/" className="btn btn--primary">
              Voltar ao Dashboard
            </Link>
          }
        />
      </section>
    );
  }

  const params = await searchParams;
  const initialTab: FinanceiroTabKey =
    params.tab === "pagar" ||
    params.tab === "receber" ||
    params.tab === "alertas"
      ? params.tab
      : "fluxo";

  const supabase = await createSupabaseServerClient();

  const [
    initialBadges,
    initialCashflowData,
    initialPayablesData,
    initialReceivablesData,
    initialAlertsData,
  ] = await Promise.all([
    getPayableReceivableBadgeCounts(supabase, ctx.organizationId),
    initialTab === "fluxo"
      ? getFinanceiroDashboardData(supabase, ctx.organizationId, {
          status: "realizado",
        })
      : Promise.resolve(null),
    initialTab === "pagar"
      ? getAccountsTabData(supabase, ctx.organizationId, "payable", {
          status: "pending",
        })
      : Promise.resolve(null),
    initialTab === "receber"
      ? getAccountsTabData(supabase, ctx.organizationId, "receivable", {
          status: "pending",
        })
      : Promise.resolve(null),
    initialTab === "alertas"
      ? getFinancialDailyAlertsTabData(supabase, ctx)
      : Promise.resolve(null),
  ]);

  return (
    <FinanceiroWorkspaceClient
      initialTab={initialTab}
      initialCashflowData={initialCashflowData}
      initialPayablesData={initialPayablesData}
      initialReceivablesData={initialReceivablesData}
      initialAlertsData={initialAlertsData}
      initialBadges={initialBadges}
      canCreate={hasModulePermission(ctx, "financeiro", "create")}
      canEdit={hasModulePermission(ctx, "financeiro", "edit")}
      canDelete={hasModulePermission(ctx, "financeiro", "delete")}
    />
  );
}
