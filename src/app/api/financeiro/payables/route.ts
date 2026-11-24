import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  requireFinanceiroSession,
  toFinanceiroErrorResponse,
} from "@/lib/financeiro/http";
import {
  createPayableAccount,
  getAccountsTabData,
  getPayableReceivableBadgeCounts,
} from "@/lib/financeiro/accounts-repository";
import { validatePayableCreateInput } from "@/lib/financeiro/validators";
import type { AccountsStatusFilter } from "@/lib/financeiro/types";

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

export async function GET(request: NextRequest) {
  try {
    const ctx = await requireFinanceiroSession("view");
    const supabase = await createSupabaseServerClient();
    const { searchParams } = new URL(request.url);

    const status = parseStatusFilter(searchParams.get("status"));
    const categoryId = searchParams.get("categoryId") ?? undefined;
    const search = searchParams.get("search") ?? undefined;
    const month = searchParams.get("month") ?? undefined;

    const [data, badges] = await Promise.all([
      getAccountsTabData(supabase, ctx.organizationId, "payable", {
        status,
        categoryId,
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
    const validated = validatePayableCreateInput(body);
    const supabase = await createSupabaseServerClient();

    const created = await createPayableAccount(supabase, validated);
    return NextResponse.json({ ok: true, ...created }, { status: 201 });
  } catch (error) {
    return toFinanceiroErrorResponse(error);
  }
}

