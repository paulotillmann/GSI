import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  requireCatalogoSession,
  toCatalogoErrorResponse,
} from "@/lib/catalogo/http";
import {
  createItemCategory,
  listItemCategories,
} from "@/lib/catalogo/repository";
import {
  validateCategoryInput,
  type CategoryFormInput,
} from "@/lib/catalogo/validators";

export async function GET(request: NextRequest) {
  try {
    const ctx = await requireCatalogoSession("view");
    const activeOnly = request.nextUrl.searchParams.get("activeOnly") === "1";

    const supabase = await createSupabaseServerClient();
    const categories = await listItemCategories(supabase, ctx.organizationId, {
      activeOnly,
      withCounts: true,
    });

    return NextResponse.json({ ok: true, categories });
  } catch (error) {
    return toCatalogoErrorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const ctx = await requireCatalogoSession("create");
    const body = (await request.json().catch(() => ({}))) as CategoryFormInput;
    const validated = validateCategoryInput(body);

    const supabase = await createSupabaseServerClient();
    const category = await createItemCategory(
      supabase,
      ctx.organizationId,
      ctx.userId,
      validated,
    );

    return NextResponse.json({ ok: true, category }, { status: 201 });
  } catch (error) {
    return toCatalogoErrorResponse(error);
  }
}

