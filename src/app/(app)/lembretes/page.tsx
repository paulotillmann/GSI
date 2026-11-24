import Link from "next/link";
import { requireActiveSessionPage } from "@/lib/auth/server-context";
import { hasModulePermission } from "@/lib/auth/guards";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { listActiveClientsForSelect } from "@/lib/crm/repository";
import { loadLembretesDashboardData } from "@/lib/lembretes/repository";
import { ErrorState } from "@/components/ds/StatusStates";
import { LembretesClient } from "@/components/lembretes/LembretesClient";

export const dynamic = "force-dynamic";

export default async function LembretesPage() {
  const ctx = await requireActiveSessionPage();

  if (!hasModulePermission(ctx, "lembretes", "view")) {
    return (
      <section className="card" style={{ marginTop: 22 }}>
        <ErrorState
          title="Acesso negado ao módulo Lembretes"
          message="Seu usuário não possui permissão para visualizar lembretes e resumos diários."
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
  const [initialData, clients] = await Promise.all([
    loadLembretesDashboardData(supabase, ctx, { status: "pending" }),
    hasModulePermission(ctx, "crm", "view")
      ? listActiveClientsForSelect(supabase, ctx.organizationId, undefined, 50)
      : Promise.resolve([]),
  ]);

  return (
    <LembretesClient
      initialData={initialData}
      clients={clients}
      canCreate={hasModulePermission(ctx, "lembretes", "create")}
      canEdit={hasModulePermission(ctx, "lembretes", "edit")}
      canDelete={hasModulePermission(ctx, "lembretes", "delete")}
    />
  );
}
