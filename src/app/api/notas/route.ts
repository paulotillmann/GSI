import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  notasErrorResponse,
  requireNotasApiContext,
} from "@/lib/notas/http";
import { createClientNote, listClientNotes } from "@/lib/notas/repository";
import type { ClientNoteSource } from "@/lib/notas/types";

export async function GET(request: NextRequest) {
  try {
    const ctx = await requireNotasApiContext("view");
    const sp = request.nextUrl.searchParams;
    const clientId = sp.get("clientId")?.trim() || undefined;
    const sourceParam = sp.get("source")?.trim() ?? "all";
    const source: ClientNoteSource | "all" =
      sourceParam === "web" || sourceParam === "whatsapp" ? sourceParam : "all";
    const search = sp.get("search")?.trim() || undefined;

    const supabase = await createSupabaseServerClient();
    const data = await listClientNotes(supabase, ctx, {
      clientId,
      source,
      search,
    });
    return NextResponse.json(data);
  } catch (err) {
    return notasErrorResponse(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const ctx = await requireNotasApiContext("create");
    const body = await request.json().catch(() => ({}));
    const supabase = await createSupabaseServerClient();
    const note = await createClientNote(supabase, ctx, body);
    return NextResponse.json({ ok: true, note }, { status: 201 });
  } catch (err) {
    return notasErrorResponse(err);
  }
}

