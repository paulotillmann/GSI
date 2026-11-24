import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { AppError } from "@/lib/errors/app-error";
import { hasModulePermission } from "@/lib/auth/guards";
import { getServerSessionContext } from "@/lib/auth/server-context";
import { isValidUuid } from "@/lib/crm/types";
import { toComercialErrorResponse } from "@/lib/comercial/http";
import { validateConvertOrderPayload } from "@/lib/comercial/validators";
import { convertQuoteToOrder, getOrderDetail } from "@/lib/comercial/repository";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await getServerSessionContext();
    if (!ctx) throw new AppError("UNAUTHENTICATED");
    if (ctx.status !== "active") throw new AppError("FORBIDDEN");
    if (
      !hasModulePermission(ctx, "orcamentos", "edit") &&
      !hasModulePermission(ctx, "orcamentos", "create")
    ) {
      throw new AppError(
        "FORBIDDEN",
        "Você não possui permissão para converter orçamentos em pedidos.",
      );
    }

    const { id } = await context.params;
    if (!isValidUuid(id)) {
      throw new AppError("NOT_FOUND", "Orçamento não encontrado.");
    }

    const body = await request.json().catch(() => null);
    const validated = validateConvertOrderPayload(body);

    const supabase = await createSupabaseServerClient();
    const converted = await convertQuoteToOrder(supabase, id, validated);
    const order = await getOrderDetail(
      supabase,
      ctx.organizationId,
      converted.orderId,
    );

    return NextResponse.json(
      { ok: true, order, ...converted },
      { status: 201 },
    );
  } catch (error) {
    return toComercialErrorResponse(error);
  }
}

