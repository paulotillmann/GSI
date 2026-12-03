import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { AppError } from "@/lib/errors/app-error";
import { isValidUuid } from "@/lib/crm/types";
import {
  requireFinanceiroSession,
  toFinanceiroErrorResponse,
} from "@/lib/financeiro/http";
import {
  deleteOnlineCategorySafe,
  updateOnlineCategory,
} from "@/lib/financeiro/online-repository";

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireFinanceiroSession("edit");
    const { id } = await context.params;
    if (!isValidUuid(id)) {
      throw new AppError("VALIDATION_ERROR", "Identificador de categoria inválido.");
    }

    const body = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    if (!body) {
      throw new AppError("VALIDATION_ERROR", "Corpo da requisição inválido.");
    }

    const supabase = await createSupabaseServerClient();

    if (body.action === "toggle_status") {
      if (typeof body.isActive !== "boolean") {
        throw new AppError(
          "VALIDATION_ERROR",
          "Informe o novo status da categoria.",
        );
      }
      const category = await updateOnlineCategory(
        supabase,
        ctx.organizationId,
        ctx.userId,
        id,
        { isActive: body.isActive },
      );
      return NextResponse.json({ ok: true, category });
    }

    const category = await updateOnlineCategory(
      supabase,
      ctx.organizationId,
      ctx.userId,
      id,
      {
        name: typeof body.name === "string" ? body.name : undefined,
        isActive: typeof body.isActive === "boolean" ? body.isActive : undefined,
      },
    );

    return NextResponse.json({ ok: true, category });
  } catch (error) {
    return toFinanceiroErrorResponse(error);
  }
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireFinanceiroSession("delete");
    const { id } = await context.params;
    if (!isValidUuid(id)) {
      throw new AppError("VALIDATION_ERROR", "Identificador de categoria inválido.");
    }

    const supabase = await createSupabaseServerClient();
    await deleteOnlineCategorySafe(supabase, ctx.organizationId, id);

    return NextResponse.json({ ok: true });
  } catch (error) {
    return toFinanceiroErrorResponse(error);
  }
}

