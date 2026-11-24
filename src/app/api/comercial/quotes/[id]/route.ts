import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { AppError } from "@/lib/errors/app-error";
import { isValidUuid } from "@/lib/crm/types";
import {
  requireComercialSession,
  toComercialErrorResponse,
} from "@/lib/comercial/http";
import {
  validateQuotePayload,
  validateQuoteStatusInput,
} from "@/lib/comercial/validators";
import {
  getQuoteDetail,
  transitionQuoteStatus,
  updateQuote,
} from "@/lib/comercial/repository";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireComercialSession("view");
    const { id } = await context.params;
    if (!isValidUuid(id)) {
      throw new AppError("NOT_FOUND", "Orçamento não encontrado.");
    }

    const supabase = await createSupabaseServerClient();
    const quote = await getQuoteDetail(supabase, ctx.organizationId, id);
    if (!quote) {
      throw new AppError("NOT_FOUND", "Orçamento não encontrado.");
    }

    return NextResponse.json({ ok: true, quote });
  } catch (error) {
    return toComercialErrorResponse(error);
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireComercialSession("edit");
    const { id } = await context.params;
    if (!isValidUuid(id)) {
      throw new AppError("NOT_FOUND", "Orçamento não encontrado.");
    }

    const body = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    if (!body || typeof body !== "object") {
      throw new AppError("VALIDATION_ERROR", "Corpo da requisição inválido.");
    }

    const supabase = await createSupabaseServerClient();

    if (body.action === "set_status") {
      const nextStatus = validateQuoteStatusInput(body.status);
      const note = typeof body.note === "string" ? body.note.trim() : null;
      await transitionQuoteStatus(supabase, id, nextStatus, note);
    } else {
      const validated = validateQuotePayload(body);
      await updateQuote(supabase, id, validated);
    }

    const quote = await getQuoteDetail(supabase, ctx.organizationId, id);
    return NextResponse.json({ ok: true, quote });
  } catch (error) {
    return toComercialErrorResponse(error);
  }
}

