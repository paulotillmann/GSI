import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { AppError } from "@/lib/errors/app-error";
import { isValidUuid } from "@/lib/crm/types";
import {
  requireComercialSession,
  toComercialErrorResponse,
} from "@/lib/comercial/http";
import { getQuoteDetail } from "@/lib/comercial/repository";
import { generateQuotePdfBuffer } from "@/lib/comercial/pdf";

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

    const pdfBuffer = generateQuotePdfBuffer({
      quote,
      organizationName: ctx.organizationName,
    });

    return new NextResponse(new Uint8Array(pdfBuffer), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="orcamento-${quote.documentCode}.pdf"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return toComercialErrorResponse(error);
  }
}

