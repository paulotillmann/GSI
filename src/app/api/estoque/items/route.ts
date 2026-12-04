import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  requireInventorySession,
  toInventoryErrorResponse,
} from "@/lib/estoque/http";
import {
  createInventoryItem,
  listInventoryItems,
} from "@/lib/estoque/repository";
import {
  validateInventoryItemInput,
  type InventoryItemInput,
} from "@/lib/estoque/validators";
import {
  isValidInventoryUuid,
  type InventoryItemTypeFilter,
  type InventoryStatusFilter,
  type InventoryStockFilter,
} from "@/lib/estoque/types";

export async function GET(request: NextRequest) {
  try {
    const ctx = await requireInventorySession("view");
    const sp = new URL(request.url).searchParams;

    const rawType = sp.get("itemType");
    const itemType: InventoryItemTypeFilter =
      rawType === "peca" || rawType === "equipamento" ? rawType : "all";

    const rawStatus = sp.get("status");
    const status: InventoryStatusFilter =
      rawStatus === "active" || rawStatus === "inactive" ? rawStatus : "all";

    const rawStock = sp.get("stockFilter");
    const stockFilter: InventoryStockFilter =
      rawStock === "low" || rawStock === "zero" ? rawStock : "all";

    const rawCategoryId = sp.get("categoryId")?.trim() ?? "";
    const categoryId = isValidInventoryUuid(rawCategoryId)
      ? rawCategoryId
      : undefined;

    const location = sp.get("location")?.trim() || undefined;
    const search = sp.get("search") ?? "";
    const page = Number(sp.get("page") ?? "1") || 1;
    const pageSize = Number(sp.get("pageSize") ?? "12") || 12;

    const supabase = await createSupabaseServerClient();
    const result = await listInventoryItems(supabase, ctx.organizationId, {
      search,
      itemType,
      categoryId,
      location,
      status,
      stockFilter,
      page,
      pageSize,
    });

    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return toInventoryErrorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const ctx = await requireInventorySession("create");
    const body = (await request.json().catch(() => ({}))) as InventoryItemInput;
    const validated = validateInventoryItemInput(body);

    const supabase = await createSupabaseServerClient();
    const item = await createInventoryItem(
      supabase,
      ctx.organizationId,
      ctx.userId,
      validated,
    );

    return NextResponse.json({ ok: true, item }, { status: 201 });
  } catch (error) {
    return toInventoryErrorResponse(error);
  }
}

