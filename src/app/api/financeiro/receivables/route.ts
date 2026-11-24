import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  requireFinanceiroSession,
  toFinanceiroErrorResponse,
} from "@/lib/financeiro/http";
import {
  createReceivableAccount,
  getAccountsTabData,
  getPayableReceivableBadgeCounts,
} from "@/lib/financeiro/accounts-repository";
import { validateReceivableCreateInput } from "@/lib/financeiro/validators";
import type {
  AccountsStatusFilter,
  ReceivableOriginFilter,
} from "@/lib/financeiro/types";

function parseStatusFilter(raw: string | null): AccountsStatusFilter {
  if (
    raw === "aberto" ||
    raw === "atrasado" ||
    raw === "parcial" ||
    raw === "quitado" ||
    raw === "cancelado" ||
    raw === "all"
  ) {
    return raw;
  }
  return "pending";
}

function parseOriginFilter(raw: string | null): ReceivableOriginFilter {
  if (raw === "order" || raw === "manual") return raw;
  return "all";
}

export async function GET(request: NextRequest) {
  try {
    const ctx = await requireFinanceiroSession("view");
    const supabase = await createSupabaseServerClient();
    const { searchParams } = new URL(request.url);

    const status = parseStatusFilter(searchParams.get("status"));
    const categoryId = searchParams.get("categoryId") ?? undefined;
    const origin = parseOriginFilter(searchParams.get("origin"));
    const search = searchParams.get("search") ?? undefined;
    const month = searchParams.get("month") ?? undefined;

    const [data, badges] = await Promise.all([
      getAccountsTabData(supabase, ctx.organizationId, "receivable", {
        status,
        categoryId,
        origin,
        search,
        month,
      }),
      getPayableReceivableBadgeCounts(supabase, ctx.organizationId),
    ]);

    return NextResponse.json({ ok: true, data, badges });
  } catch (error) {
    return toFinanceiroErrorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    await requireFinanceiroSession("create");
    const body = await request.json().catch(() => null);
    const validated = validateReceivableCreateInput(body);
    const supabase = await createSupabaseServerClient();

    const created = await createReceivableAccount(supabase, validated);
    return NextResponse.json({ ok: true, ...created }, { status: 201 });
  } catch (error) {
    return toFinanceiroErrorResponse(error);
  }
}

