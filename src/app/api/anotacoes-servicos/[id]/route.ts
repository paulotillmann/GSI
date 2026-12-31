import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  requireServiceNotesSession,
  toServiceNotesErrorResponse,
} from "@/lib/anotacoes-servicos/http";
import {
  deleteServiceNote,
  updateServiceNote,
} from "@/lib/anotacoes-servicos/repository";
import { validateUpdateServiceNoteInput } from "@/lib/anotacoes-servicos/validators";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  try {
    const ctx = await requireServiceNotesSession("edit");
    const { id } = await context.params;
    const body = await request.json().catch(() => ({}));
    const input = validateUpdateServiceNoteInput(body);
    const supabase = await createSupabaseServerClient();

    const item = await updateServiceNote(supabase, ctx, id, input);
    return NextResponse.json({ ok: true, item });
  } catch (error) {
    return toServiceNotesErrorResponse(error);
  }
}

export async function DELETE(_request: NextRequest, context: RouteContext) {
  try {
    const ctx = await requireServiceNotesSession("delete");
    const { id } = await context.params;
    const supabase = await createSupabaseServerClient();

    await deleteServiceNote(supabase, ctx, id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return toServiceNotesErrorResponse(error);
  }
}
