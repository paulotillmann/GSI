import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  requireCatalogoSession,
  toCatalogoErrorResponse,
} from "@/lib/catalogo/http";
import {
  createCatalogItem,
  listCatalogItems,
} from "@/lib/catalogo/repository";
import {
  validateCatalogItemInput,
  type CatalogItemFormInput,
} from "@/lib/catalogo/validators";
import type {
  CatalogItemTypeFilter,
  CatalogStatusFilter,
} from "@/lib/catalogo/types";

export async function GET(request: NextRequest) {
  try {
    const ctx = await requireCatalogoSession("view");
    const sp = request.nextUrl.searchParams;

    const typeParam = sp.get("itemType");
    const itemType: CatalogItemTypeFilter =
      typeParam === "produto" || typeParam === "servico" ? typeParam : "all";

    const statusParam = sp.get("status");
    const status: CatalogStatusFilter =
      statusParam === "active" || statusParam === "inactive"
        ? statusParam
        : "all";

    const categoryId = sp.get("categoryId")?.trim() || undefined;
    const search = sp.get("search") ?? "";
    const page = Number(sp.get("page") ?? "1") || 1;
    const pageSize = Number(sp.get("pageSize") ?? "12") || 12;

    const supabase = await createSupabaseServerClient();
    const result = await listCatalogItems(supabase, ctx.organizationId, {
      search,
      itemType,
      categoryId,
      status,
      page,
      pageSize,
    });

    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return toCatalogoErrorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const ctx = await requireCatalogoSession("create");
    const body = (await request
      .json()
      .catch(() => ({}))) as CatalogItemFormInput;
    const validated = validateCatalogItemInput(body);

    const supabase = await createSupabaseServerClient();
    const item = await createCatalogItem(
      supabase,
      ctx.organizationId,
      ctx.userId,
      validated,
    );

    return NextResponse.json({ ok: true, item }, { status: 201 });
  } catch (error) {
    return toCatalogoErrorResponse(error);
  }
}

