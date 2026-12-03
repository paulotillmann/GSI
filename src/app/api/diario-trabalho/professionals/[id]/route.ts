import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isValidUuid } from "@/lib/crm/types";
import { AppError } from "@/lib/errors/app-error";
import {
  requireWorkDiarySession,
  toWorkDiaryErrorResponse,
} from "@/lib/diario-trabalho/http";
import {
  deleteWorkDiaryProfessional,
  updateWorkDiaryProfessional,
} from "@/lib/diario-trabalho/repository";
import { validateProfessionalPayload } from "@/lib/diario-trabalho/validators";

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireWorkDiarySession("edit");
    const { id } = await context.params;
    if (!isValidUuid(id)) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Identificador de profissional inválido.",
      );
    }

    const body = await request.json().catch(() => ({}));
    const payload = validateProfessionalPayload(body);

    const supabase = await createSupabaseServerClient();
    const professional = await updateWorkDiaryProfessional(
      supabase,
      ctx.organizationId,
      id,
      ctx.userId,
      payload,
    );

    return NextResponse.json({ ok: true, professional });
  } catch (error) {
    return toWorkDiaryErrorResponse(error);
  }
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireWorkDiarySession("delete");
    const { id } = await context.params;
    if (!isValidUuid(id)) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Identificador de profissional inválido.",
      );
    }

    const supabase = await createSupabaseServerClient();
    await deleteWorkDiaryProfessional(supabase, ctx.organizationId, id);

    return NextResponse.json({ ok: true });
  } catch (error) {
    return toWorkDiaryErrorResponse(error);
  }
}

