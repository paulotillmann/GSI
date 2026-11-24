import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  requireFinanceiroSession,
  toFinanceiroErrorResponse,
} from "@/lib/financeiro/http";
import { validateFinancialCategoryInput } from "@/lib/financeiro/validators";
import {
  createFinancialCategory,
  listFinancialCategories,
} from "@/lib/financeiro/repository";
import type { FinancialMovementType } from "@/lib/financeiro/types";

export async function GET(request: NextRequest) {
  try {
    const ctx = await requireFinanceiroSession("view");
    const supabase = await createSupabaseServerClient();
    const { searchParams } = new URL(request.url);
    const activeOnly = searchParams.get("activeOnly") === "1";
    const typeParam = searchParams.get("type");
    const movementType: FinancialMovementType | undefined =
      typeParam === "receita" || typeParam === "despesa" ? typeParam : undefined;

    const categories = await listFinancialCategories(
      supabase,
      ctx.organizationId,
      {
        activeOnly,
        movementType,
        withCounts: !activeOnly,
      },
    );

    return NextResponse.json({ ok: true, categories });
  } catch (error) {
    return toFinanceiroErrorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const ctx = await requireFinanceiroSession("create");
    const body = await request.json().catch(() => null);
    const validated = validateFinancialCategoryInput(body);
    const supabase = await createSupabaseServerClient();

    const category = await createFinancialCategory(
      supabase,
      ctx.organizationId,
      ctx.userId,
      validated,
    );

    return NextResponse.json({ ok: true, category }, { status: 201 });
  } catch (error) {
    return toFinanceiroErrorResponse(error);
  }
}

