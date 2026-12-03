import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  requireFinanceiroSession,
  toFinanceiroErrorResponse,
} from "@/lib/financeiro/http";
import {
  isValidOnlinePaymentMethod,
  validateOnlineEntryInput,
} from "@/lib/financeiro/online-validators";
import {
  createOnlineEntry,
  getOnlineCashflowDashboardData,
} from "@/lib/financeiro/online-repository";
import type {
  OnlineCashflowEntryType,
  OnlineCashflowPaymentMethod,
  OnlineCashflowSource,
} from "@/lib/financeiro/online-types";

export async function GET(request: NextRequest) {
  try {
    const ctx = await requireFinanceiroSession("view");
    const supabase = await createSupabaseServerClient();
    const { searchParams } = new URL(request.url);

    const month = searchParams.get("month") ?? undefined;
    const typeParam = searchParams.get("type");
    const entryType: OnlineCashflowEntryType | "all" =
      typeParam === "receita" || typeParam === "despesa" ? typeParam : "all";
    const categoryId = searchParams.get("categoryId") ?? undefined;
    const paymentMethodParam = searchParams.get("paymentMethod");
    const paymentMethod: OnlineCashflowPaymentMethod | "all" =
      isValidOnlinePaymentMethod(paymentMethodParam)
        ? paymentMethodParam
        : "all";
    const sourceParam = searchParams.get("source");
    const source: OnlineCashflowSource | "all" =
      sourceParam === "manual" || sourceParam === "whatsapp"
        ? sourceParam
        : "all";
    const ownerUserId = searchParams.get("ownerUserId") ?? undefined;
    const search = searchParams.get("search") ?? undefined;

    const data = await getOnlineCashflowDashboardData(supabase, ctx, {
      month,
      entryType,
      categoryId,
      paymentMethod,
      source,
      ownerUserId,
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
    const validated = validateOnlineEntryInput(body, {
      defaultRecordedAtNow: true,
    });
    const supabase = await createSupabaseServerClient();

    const entry = await createOnlineEntry(supabase, ctx, validated);
    return NextResponse.json({ ok: true, entry }, { status: 201 });
  } catch (error) {
    return toFinanceiroErrorResponse(error);
  }
}

