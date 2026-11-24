import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isValidUuid } from "@/lib/crm/types";
import { AppError } from "@/lib/errors/app-error";
import {
  requireCatalogoSession,
  toCatalogoErrorResponse,
} from "@/lib/catalogo/http";
import {
  deleteItemCategorySafe,
  setItemCategoryActiveStatus,
  updateItemCategory,
} from "@/lib/catalogo/repository";
import {
  validateCategoryInput,
  type CategoryFormInput,
} from "@/lib/catalogo/validators";

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireCatalogoSession("edit");
    const { id } = await context.params;
    if (!isValidUuid(id)) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Identificador de categoria inválido.",
      );
    }

    const body = (await request.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    const supabase = await createSupabaseServerClient();

    if (body.action === "toggle_status") {
      const category = await setItemCategoryActiveStatus(
        supabase,
        ctx.organizationId,
        ctx.userId,
        id,
        Boolean(body.isActive),
      );
      return NextResponse.json({ ok: true, category });
    }

    const validated = validateCategoryInput(body as CategoryFormInput);
    const category = await updateItemCategory(
      supabase,
      ctx.organizationId,
      ctx.userId,
      id,
      validated,
    );

    return NextResponse.json({ ok: true, category });
  } catch (error) {
    return toCatalogoErrorResponse(error);
  }
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireCatalogoSession("delete");
    const { id } = await context.params;
    if (!isValidUuid(id)) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Identificador de categoria inválido.",
      );
    }

    const supabase = await createSupabaseServerClient();
    await deleteItemCategorySafe(supabase, ctx.organizationId, id);

    return NextResponse.json({ ok: true });
  } catch (error) {
    return toCatalogoErrorResponse(error);
  }
}

