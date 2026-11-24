import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { AppError } from "@/lib/errors/app-error";
import { hasModulePermission } from "@/lib/auth/guards";
import { getServerSessionContext } from "@/lib/auth/server-context";
import { isValidUuid } from "@/lib/crm/types";
import { toFinanceiroErrorResponse } from "@/lib/financeiro/http";
import { uploadMovementAttachment } from "@/lib/financeiro/repository";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await getServerSessionContext();
    if (!ctx) {
      throw new AppError("UNAUTHENTICATED");
    }
    if (ctx.status !== "active") {
      throw new AppError(
        "FORBIDDEN",
        "Sua conta precisa estar ativa para enviar comprovantes financeiros.",
      );
    }
    if (
      !hasModulePermission(ctx, "financeiro", "create") &&
      !hasModulePermission(ctx, "financeiro", "edit")
    ) {
      throw new AppError(
        "FORBIDDEN",
        "Você não possui permissão para anexar comprovantes no módulo Financeiro.",
      );
    }

    const { id } = await context.params;
    if (!isValidUuid(id)) {
      throw new AppError("VALIDATION_ERROR", "Identificador de lançamento inválido.");
    }

    const formData = await request.formData().catch(() => null);
    const fileEntry = formData?.get("file");
    if (!fileEntry || !(fileEntry instanceof File)) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Selecione um arquivo de comprovante para envio.",
      );
    }

    const arrayBuffer = await fileEntry.arrayBuffer();
    const supabase = await createSupabaseServerClient();

    const attachment = await uploadMovementAttachment(
      supabase,
      ctx.organizationId,
      ctx.userId,
      id,
      {
        name: fileEntry.name,
        type: fileEntry.type,
        size: fileEntry.size,
        buffer: new Uint8Array(arrayBuffer),
      },
    );

    return NextResponse.json({ ok: true, attachment }, { status: 201 });
  } catch (error) {
    return toFinanceiroErrorResponse(error);
  }
}

