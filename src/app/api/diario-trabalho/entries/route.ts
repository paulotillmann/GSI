import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  requireWorkDiarySession,
  toWorkDiaryErrorResponse,
} from "@/lib/diario-trabalho/http";
import {
  createWorkDiaryEntry,
  getWorkDiaryDashboardData,
} from "@/lib/diario-trabalho/repository";
import {
  normalizeWorkDiaryFilterParams,
  validateWorkDiaryEntryPayload,
} from "@/lib/diario-trabalho/validators";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const ctx = await requireWorkDiarySession("view");
    const sp = request.nextUrl.searchParams;
    const filters = normalizeWorkDiaryFilterParams({
      fromDate: sp.get("fromDate"),
      toDate: sp.get("toDate"),
      professionalId: sp.get("professionalId"),
      workId: sp.get("workId"),
      status: sp.get("status"),
      entryType: sp.get("entryType"),
      search: sp.get("search"),
    });

    const supabase = await createSupabaseServerClient();
    const data = await getWorkDiaryDashboardData(
      supabase,
      ctx.organizationId,
      filters,
    );

    return NextResponse.json(
      { ok: true, data },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return toWorkDiaryErrorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const ctx = await requireWorkDiarySession("create");
    const body = await request.json().catch(() => ({}));
    const payload = validateWorkDiaryEntryPayload(body);

    const supabase = await createSupabaseServerClient();
    const entry = await createWorkDiaryEntry(
      supabase,
      ctx.organizationId,
      ctx.userId,
      payload,
    );

    return NextResponse.json({ ok: true, entry }, { status: 201 });
  } catch (error) {
    return toWorkDiaryErrorResponse(error);
  }
}

