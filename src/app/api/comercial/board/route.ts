import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  requireComercialSession,
  toComercialErrorResponse,
} from "@/lib/comercial/http";
import { listCommercialBoardData } from "@/lib/comercial/repository";

export async function GET(request: Request) {
  try {
    const ctx = await requireComercialSession("view");
    const { searchParams } = new URL(request.url);
    const search = searchParams.get("search") ?? "";
    const typeRaw = searchParams.get("type") ?? "all";
    const typeFilter =
      typeRaw === "quote" || typeRaw === "order" ? typeRaw : "all";
    const statusFilter = searchParams.get("status") ?? "all";

    const supabase = await createSupabaseServerClient();
    const result = await listCommercialBoardData(supabase, ctx.organizationId, {
      search,
      typeFilter,
      statusFilter,
    });

    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return toComercialErrorResponse(error);
  }
}

