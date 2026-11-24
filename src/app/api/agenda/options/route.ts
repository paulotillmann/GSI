import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { requireAgendaSession, toAgendaErrorResponse } from "@/lib/agenda/http";
import {
  listAgendaClientOptions,
  listAgendaMembers,
} from "@/lib/agenda/repository";

export async function GET(request: NextRequest) {
  try {
    await requireAgendaSession("view");
    const search = request.nextUrl.searchParams.get("search") ?? "";
    const supabase = await createSupabaseServerClient();

    const [clients, members] = await Promise.all([
      listAgendaClientOptions(supabase, search, 60),
      listAgendaMembers(supabase),
    ]);

    return NextResponse.json({
      ok: true,
      clients,
      members,
    });
  } catch (error) {
    return toAgendaErrorResponse(error);
  }
}

