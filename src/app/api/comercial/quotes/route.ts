import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  requireComercialSession,
  toComercialErrorResponse,
} from "@/lib/comercial/http";
import { validateQuotePayload } from "@/lib/comercial/validators";
import { createQuote, getQuoteDetail } from "@/lib/comercial/repository";

export async function POST(request: Request) {
  try {
    const ctx = await requireComercialSession("create");
    const body = await request.json().catch(() => null);
    const validated = validateQuotePayload(body);

    const supabase = await createSupabaseServerClient();
    const created = await createQuote(supabase, validated);
    const detail = await getQuoteDetail(
      supabase,
      ctx.organizationId,
      created.quoteId,
    );

    return NextResponse.json(
      { ok: true, quote: detail, ...created },
      { status: 201 },
    );
  } catch (error) {
    return toComercialErrorResponse(error);
  }
}

