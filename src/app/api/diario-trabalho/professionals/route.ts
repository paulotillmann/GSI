import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  requireWorkDiarySession,
  toWorkDiaryErrorResponse,
} from "@/lib/diario-trabalho/http";
import {
  createWorkDiaryProfessional,
  listWorkDiaryProfessionals,
} from "@/lib/diario-trabalho/repository";
import { validateProfessionalPayload } from "@/lib/diario-trabalho/validators";

export async function GET() {
  try {
    const ctx = await requireWorkDiarySession("view");
    const supabase = await createSupabaseServerClient();
    const professionals = await listWorkDiaryProfessionals(
      supabase,
      ctx.organizationId,
    );

    return NextResponse.json({ ok: true, professionals });
  } catch (error) {
    return toWorkDiaryErrorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const ctx = await requireWorkDiarySession("create");
    const body = await request.json().catch(() => ({}));
    const payload = validateProfessionalPayload(body);

    const supabase = await createSupabaseServerClient();
    const professional = await createWorkDiaryProfessional(
      supabase,
      ctx.organizationId,
      ctx.userId,
      payload,
    );

    return NextResponse.json({ ok: true, professional }, { status: 201 });
  } catch (error) {
    return toWorkDiaryErrorResponse(error);
  }
}

