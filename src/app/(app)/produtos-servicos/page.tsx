import Link from "next/link";
import { requireActiveSessionPage } from "@/lib/auth/server-context";
import { hasModulePermission } from "@/lib/auth/guards";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { listCatalogItems } from "@/lib/catalogo/repository";
import { ErrorState } from "@/components/ds/StatusStates";
import { CatalogListClient } from "@/components/catalogo/CatalogListClient";

export const dynamic = "force-dynamic";

export default async function ProdutosServicosPage() {
  const ctx = await requireActiveSessionPage();

  if (!hasModulePermission(ctx, "catalogo", "view")) {
    return (
      <section className="card" style={{ marginTop: 22 }}>
        <ErrorState
          title="Acesso negado ao módulo Produtos e Serviços"
          message="Seu usuário não possui permissão para visualizar o catálogo."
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
  const initialData = await listCatalogItems(supabase, ctx.organizationId, {
    page: 1,
    pageSize: 12,
  });

  return (
    <CatalogListClient
      initialData={initialData}
      canCreate={hasModulePermission(ctx, "catalogo", "create")}
      canEdit={hasModulePermission(ctx, "catalogo", "edit")}
    />
  );
}
