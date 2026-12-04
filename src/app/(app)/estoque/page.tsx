import Link from "next/link";
import { requireActiveSessionPage } from "@/lib/auth/server-context";
import { hasModulePermission } from "@/lib/auth/guards";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { listInventoryItems } from "@/lib/estoque/repository";
import { ErrorState } from "@/components/ds/StatusStates";
import { InventoryListClient } from "@/components/estoque/InventoryListClient";

export const dynamic = "force-dynamic";

export default async function EstoquePage() {
  const ctx = await requireActiveSessionPage();

  if (!hasModulePermission(ctx, "estoque", "view")) {
    return (
      <section className="card" style={{ marginTop: 22 }}>
        <ErrorState
          title="Acesso negado ao módulo Estoque"
          message="Seu usuário não possui permissão para visualizar o estoque."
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
  const initialData = await listInventoryItems(supabase, ctx.organizationId, {
    status: "active",
    page: 1,
    pageSize: 12,
  });

  return (
    <InventoryListClient
      initialData={initialData}
      canCreate={hasModulePermission(ctx, "estoque", "create")}
      canEdit={hasModulePermission(ctx, "estoque", "edit")}
      canDelete={hasModulePermission(ctx, "estoque", "delete")}
    />
  );
}

