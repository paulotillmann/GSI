import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  requireFinanceiroSession,
  toFinanceiroErrorResponse,
} from "@/lib/financeiro/http";
import { validateOnlineCategoryInput } from "@/lib/financeiro/online-validators";
import {
  createOnlineCategory,
  listOnlineCategories,
} from "@/lib/financeiro/online-repository";
import type { OnlineCashflowEntryType } from "@/lib/financeiro/online-types";

export async function GET(request: NextRequest) {
  try {
    const ctx = await requireFinanceiroSession("view");
    const supabase = await createSupabaseServerClient();
    const { searchParams } = new URL(request.url);
    const activeOnly = searchParams.get("activeOnly") === "1";
    const typeParam = searchParams.get("type");
    const entryType: OnlineCashflowEntryType | undefined =
      typeParam === "receita" || typeParam === "despesa" ? typeParam : undefined;

    const categories = await listOnlineCategories(supabase, ctx.organizationId, {
      activeOnly,
      entryType,
      withCounts: !activeOnly,
    });

    return NextResponse.json({ ok: true, categories });
  } catch (error) {
    return toFinanceiroErrorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const ctx = await requireFinanceiroSession("create");
    const body = await request.json().catch(() => null);
    const validated = validateOnlineCategoryInput(body);
    const supabase = await createSupabaseServerClient();

    const category = await createOnlineCategory(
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

