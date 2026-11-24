import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isValidUuid } from "@/lib/crm/types";
import { AppError } from "@/lib/errors/app-error";
import {
  notasErrorResponse,
  requireNotasApiContext,
} from "@/lib/notas/http";
import { deleteClientNote, updateClientNote } from "@/lib/notas/repository";

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireNotasApiContext("edit");
    const { id } = await context.params;
    if (!isValidUuid(id)) {
      throw new AppError("VALIDATION_ERROR", "ID da nota inválido.");
    }
    const body = await request.json().catch(() => ({}));
    const supabase = await createSupabaseServerClient();
    const note = await updateClientNote(supabase, ctx, id, body);
    return NextResponse.json({ ok: true, note });
  } catch (err) {
    return notasErrorResponse(err);
  }
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireNotasApiContext("delete");
    const { id } = await context.params;
    if (!isValidUuid(id)) {
      throw new AppError("VALIDATION_ERROR", "ID da nota inválido.");
    }
    const supabase = await createSupabaseServerClient();
    await deleteClientNote(supabase, ctx, id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return notasErrorResponse(err);
  }
}

