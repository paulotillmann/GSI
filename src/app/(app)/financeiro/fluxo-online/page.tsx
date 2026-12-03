import Link from "next/link";
import { requireActiveSessionPage } from "@/lib/auth/server-context";
import { hasModulePermission } from "@/lib/auth/guards";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getOnlineCashflowDashboardData } from "@/lib/financeiro/online-repository";
import { ErrorState } from "@/components/ds/StatusStates";
import { OnlineCashflowClient } from "@/components/financeiro/OnlineCashflowClient";

export const dynamic = "force-dynamic";

export default async function FluxoCaixaOnlinePage() {
  const ctx = await requireActiveSessionPage();

  if (!hasModulePermission(ctx, "financeiro", "view")) {
    return (
      <section className="card" style={{ marginTop: 22 }}>
        <ErrorState
          title="Acesso negado ao Fluxo de Caixa Online"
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

  const supabase = await createSupabaseServerClient();
  const initialData = await getOnlineCashflowDashboardData(supabase, ctx);

  return (
    <OnlineCashflowClient
      initialData={initialData}
      organizationId={ctx.organizationId}
      userId={ctx.userId}
      canCreate={hasModulePermission(ctx, "financeiro", "create")}
      canEdit={hasModulePermission(ctx, "financeiro", "edit")}
      canDelete={hasModulePermission(ctx, "financeiro", "delete")}
    />
  );
}

