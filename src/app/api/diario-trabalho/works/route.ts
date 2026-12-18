import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  requireWorkDiarySession,
  toWorkDiaryErrorResponse,
} from "@/lib/diario-trabalho/http";
import {
  createWorkDiaryWork,
  listWorkDiaryWorks,
} from "@/lib/diario-trabalho/repository";
import { validateWorkPayload } from "@/lib/diario-trabalho/validators";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const ctx = await requireWorkDiarySession("view");
    const supabase = await createSupabaseServerClient();
    const works = await listWorkDiaryWorks(supabase, ctx.organizationId);

    return NextResponse.json(
      { ok: true, works },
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
    const payload = validateWorkPayload(body);

    const supabase = await createSupabaseServerClient();
    const work = await createWorkDiaryWork(
      supabase,
      ctx.organizationId,
      ctx.userId,
      payload,
    );

    return NextResponse.json({ ok: true, work }, { status: 201 });
  } catch (error) {
    return toWorkDiaryErrorResponse(error);
  }
}
