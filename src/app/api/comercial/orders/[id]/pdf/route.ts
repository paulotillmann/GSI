import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { AppError } from "@/lib/errors/app-error";
import { isValidUuid } from "@/lib/crm/types";
import {
  requireComercialSession,
  toComercialErrorResponse,
} from "@/lib/comercial/http";
import { getOrderDetail } from "@/lib/comercial/repository";
import { generateOrderPdfBuffer } from "@/lib/comercial/pdf";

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

    const pdfBuffer = generateOrderPdfBuffer({
      order,
      organizationName: ctx.organizationName,
    });

    return new NextResponse(new Uint8Array(pdfBuffer), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="pedido-${order.documentCode}.pdf"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return toComercialErrorResponse(error);
  }
}

