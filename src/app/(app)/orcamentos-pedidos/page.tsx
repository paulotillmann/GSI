import Link from "next/link";
import { requireActiveSessionPage } from "@/lib/auth/server-context";
import { hasModulePermission } from "@/lib/auth/guards";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  getOrderDetail,
  getQuoteDetail,
  listCommercialBoardData,
} from "@/lib/comercial/repository";
import { isValidUuid } from "@/lib/crm/types";
import { listActiveClientsForSelect } from "@/lib/crm/repository";
import { listActiveCatalogItemsForSelect } from "@/lib/catalogo/repository";
import { ErrorState } from "@/components/ds/StatusStates";
import { CommercialBoardClient } from "@/components/comercial/CommercialBoardClient";

export const dynamic = "force-dynamic";

export default async function OrcamentosPedidosPage({
  searchParams,
}: {
  searchParams: Promise<{ quoteId?: string; orderId?: string }>;
}) {
  const ctx = await requireActiveSessionPage();

  if (!hasModulePermission(ctx, "orcamentos", "view")) {
    return (
      <section className="card" style={{ marginTop: 22 }}>
        <ErrorState
          title="Acesso negado ao módulo Orçamentos e Pedidos"
          message="Seu usuário não possui permissão para visualizar propostas e pedidos comerciais."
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
  const supabase = await createSupabaseServerClient();

  const [
    initialData,
    initialClients,
    initialCatalogItems,
    initialActiveQuote,
    initialActiveOrder,
  ] = await Promise.all([
    listCommercialBoardData(supabase, ctx.organizationId),
    hasModulePermission(ctx, "crm", "view")
      ? listActiveClientsForSelect(supabase, ctx.organizationId, undefined, 50)
      : Promise.resolve([]),
    hasModulePermission(ctx, "catalogo", "view")
      ? listActiveCatalogItemsForSelect(supabase, ctx.organizationId, undefined, 80)
      : Promise.resolve([]),
    params.quoteId && isValidUuid(params.quoteId)
      ? getQuoteDetail(supabase, ctx.organizationId, params.quoteId)
      : Promise.resolve(null),
    params.orderId && isValidUuid(params.orderId)
      ? getOrderDetail(supabase, ctx.organizationId, params.orderId)
      : Promise.resolve(null),
  ]);

  return (
    <CommercialBoardClient
      initialData={initialData}
      initialClients={initialClients}
      initialCatalogItems={initialCatalogItems}
      canCreate={hasModulePermission(ctx, "orcamentos", "create")}
      canEdit={hasModulePermission(ctx, "orcamentos", "edit")}
      canViewClientNotes={
        hasModulePermission(ctx, "notas", "view") &&
        hasModulePermission(ctx, "crm", "view")
      }
      initialActiveQuote={initialActiveQuote}
      initialActiveOrder={initialActiveOrder}
    />
  );
}
