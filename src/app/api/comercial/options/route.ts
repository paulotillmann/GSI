import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { hasModulePermission } from "@/lib/auth/guards";
import {
  requireComercialSession,
  toComercialErrorResponse,
} from "@/lib/comercial/http";
import { listActiveClientsForSelect } from "@/lib/crm/repository";
import { listActiveCatalogItemsForSelect } from "@/lib/catalogo/repository";

export async function GET(request: Request) {
  try {
    const ctx = await requireComercialSession("view");
    const { searchParams } = new URL(request.url);
    const clientSearch = searchParams.get("clientSearch") ?? undefined;
    const itemSearch = searchParams.get("itemSearch") ?? undefined;

    const supabase = await createSupabaseServerClient();

    const clientsPromise = hasModulePermission(ctx, "crm", "view")
      ? listActiveClientsForSelect(supabase, ctx.organizationId, clientSearch, 50)
      : Promise.resolve([]);

    const catalogPromise = hasModulePermission(ctx, "catalogo", "view")
      ? listActiveCatalogItemsForSelect(supabase, ctx.organizationId, itemSearch, 80)
      : Promise.resolve([]);

    const [clients, catalogItems] = await Promise.all([
      clientsPromise,
      catalogPromise,
    ]);

    return NextResponse.json({
      ok: true,
      clients,
      catalogItems,
      hasCrmPermission: hasModulePermission(ctx, "crm", "view"),
      hasCatalogoPermission: hasModulePermission(ctx, "catalogo", "view"),
    });
  } catch (error) {
    return toComercialErrorResponse(error);
  }
}

