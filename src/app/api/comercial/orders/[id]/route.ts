import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { AppError } from "@/lib/errors/app-error";
import { isValidUuid } from "@/lib/crm/types";
import {
  requireComercialSession,
  toComercialErrorResponse,
} from "@/lib/comercial/http";
import { validateOrderStatusInput } from "@/lib/comercial/validators";
import {
  getOrderDetail,
  transitionOrderStatus,
} from "@/lib/comercial/repository";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireComercialSession("view");
    const { id } = await context.params;
    if (!isValidUuid(id)) {
      throw new AppError("NOT_FOUND", "Pedido não encontrado.");
    }

    const supabase = await createSupabaseServerClient();
    const order = await getOrderDetail(supabase, ctx.organizationId, id);
    if (!order) {
      throw new AppError("NOT_FOUND", "Pedido não encontrado.");
    }

    return NextResponse.json({ ok: true, order });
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
      throw new AppError("NOT_FOUND", "Pedido não encontrado.");
    }

    const body = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    if (!body || typeof body !== "object") {
      throw new AppError("VALIDATION_ERROR", "Corpo da requisição inválido.");
    }

    const nextStatus = validateOrderStatusInput(body.status);
    const note = typeof body.note === "string" ? body.note.trim() : null;

    const supabase = await createSupabaseServerClient();
    await transitionOrderStatus(supabase, id, nextStatus, note);
    const order = await getOrderDetail(supabase, ctx.organizationId, id);

    return NextResponse.json({ ok: true, order });
  } catch (error) {
    return toComercialErrorResponse(error);
  }
}

