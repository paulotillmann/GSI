import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  requireFinanceiroSession,
  toFinanceiroErrorResponse,
} from "@/lib/financeiro/http";
import { validateCashMovementInput } from "@/lib/financeiro/validators";
import {
  createCashMovement,
  getFinanceiroDashboardData,
} from "@/lib/financeiro/repository";
import type {
  FinanceiroStatusFilter,
  FinancialMovementType,
  FinancialPaymentMethod,
} from "@/lib/financeiro/types";

export async function GET(request: NextRequest) {
  try {
    const ctx = await requireFinanceiroSession("view");
    const supabase = await createSupabaseServerClient();
    const { searchParams } = new URL(request.url);

    const month = searchParams.get("month") ?? undefined;
    const rawType = searchParams.get("type");
    const movementType: FinancialMovementType | "all" =
      rawType === "receita" || rawType === "despesa" ? rawType : "all";

    const categoryId = searchParams.get("categoryId") ?? undefined;

    const rawMethod = searchParams.get("method");
    const method: FinancialPaymentMethod | "all" =
      rawMethod === "pix" ||
      rawMethod === "dinheiro" ||
      rawMethod === "cartao" ||
      rawMethod === "outros"
        ? rawMethod
        : "all";

    const rawStatus = searchParams.get("status");
    const status: FinanceiroStatusFilter =
      rawStatus === "all" || rawStatus === "cancelled"
        ? rawStatus
        : "realizado";

    const search = searchParams.get("search") ?? undefined;

    const data = await getFinanceiroDashboardData(supabase, ctx.organizationId, {
      month,
      movementType,
      categoryId,
      method,
      status,
      search,
    });

    return NextResponse.json({ ok: true, data });
  } catch (error) {
    return toFinanceiroErrorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const ctx = await requireFinanceiroSession("create");
    const body = await request.json().catch(() => null);
    const validated = validateCashMovementInput(body);
    const supabase = await createSupabaseServerClient();

    const movement = await createCashMovement(
      supabase,
      ctx.organizationId,
      ctx.userId,
      validated,
    );

    return NextResponse.json({ ok: true, movement }, { status: 201 });
  } catch (error) {
    return toFinanceiroErrorResponse(error);
  }
}

