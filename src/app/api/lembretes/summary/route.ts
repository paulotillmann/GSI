import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  requireLembretesSession,
  toLembretesErrorResponse,
} from "@/lib/lembretes/http";
import { enqueueDailySummaryForUser } from "@/lib/lembretes/repository";

export async function POST(request: Request) {
  try {
    const ctx = await requireLembretesSession("view");
    const body = (await request.json().catch(() => ({}))) as {
      dateKey?: string;
    };

    const supabase = await createSupabaseServerClient();
    const result = await enqueueDailySummaryForUser(
      supabase,
      ctx,
      typeof body.dateKey === "string" ? body.dateKey.trim() : undefined,
    );

    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return toLembretesErrorResponse(error);
  }
}
