import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  requireServiceNotesSession,
  toServiceNotesErrorResponse,
} from "@/lib/anotacoes-servicos/http";
import {
  createServiceNote,
  listServiceNotesDashboard,
} from "@/lib/anotacoes-servicos/repository";
import {
  validateCreateServiceNoteInput,
  validateServiceNoteFilter,
} from "@/lib/anotacoes-servicos/validators";

export async function GET(request: NextRequest) {
  try {
    const ctx = await requireServiceNotesSession("view");
    const supabase = await createSupabaseServerClient();
    const { searchParams } = new URL(request.url);
    const filter = validateServiceNoteFilter(searchParams.get("filter"));
    const search = searchParams.get("search") ?? "";

    const data = await listServiceNotesDashboard(supabase, ctx.organizationId, {
      filter,
      search,
      isAdmin: ctx.role === "administrador",
    });

    return NextResponse.json({ ok: true, data });
  } catch (error) {
    return toServiceNotesErrorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const ctx = await requireServiceNotesSession("create");
    const body = await request.json().catch(() => ({}));
    const input = validateCreateServiceNoteInput(body);
    const supabase = await createSupabaseServerClient();

    const item = await createServiceNote(supabase, ctx, input);
    return NextResponse.json({ ok: true, item }, { status: 201 });
  } catch (error) {
    return toServiceNotesErrorResponse(error);
  }
}
