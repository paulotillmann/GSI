import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isValidUuid } from "@/lib/crm/types";
import { AppError } from "@/lib/errors/app-error";
import {
  requireCatalogoSession,
  toCatalogoErrorResponse,
} from "@/lib/catalogo/http";
import {
  deleteCatalogItemSafe,
  getCatalogItemById,
  setCatalogItemActiveStatus,
  updateCatalogItem,
} from "@/lib/catalogo/repository";
import {
  validateCatalogItemInput,
  type CatalogItemFormInput,
} from "@/lib/catalogo/validators";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireCatalogoSession("view");
    const { id } = await context.params;
    if (!isValidUuid(id)) {
      throw new AppError("VALIDATION_ERROR", "Identificador do item inválido.");
    }

    const supabase = await createSupabaseServerClient();
    const item = await getCatalogItemById(supabase, ctx.organizationId, id);
    if (!item) {
      throw new AppError("NOT_FOUND", "Item não encontrado no catálogo.");
    }

    return NextResponse.json({ ok: true, item });
  } catch (error) {
    return toCatalogoErrorResponse(error);
  }
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireCatalogoSession("edit");
    const { id } = await context.params;
    if (!isValidUuid(id)) {
      throw new AppError("VALIDATION_ERROR", "Identificador do item inválido.");
    }

    const body = (await request.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    const supabase = await createSupabaseServerClient();

    if (body.action === "toggle_status") {
      const item = await setCatalogItemActiveStatus(
        supabase,
        ctx.organizationId,
        ctx.userId,
        id,
        Boolean(body.isActive),
      );
      return NextResponse.json({ ok: true, item });
    }

    const validated = validateCatalogItemInput(body as CatalogItemFormInput);
    const item = await updateCatalogItem(
      supabase,
      ctx.organizationId,
      ctx.userId,
      id,
      validated,
    );

    return NextResponse.json({ ok: true, item });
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
      throw new AppError("VALIDATION_ERROR", "Identificador do item inválido.");
    }

    const supabase = await createSupabaseServerClient();
    await deleteCatalogItemSafe(supabase, ctx.organizationId, id);

    return NextResponse.json({ ok: true });
  } catch (error) {
    return toCatalogoErrorResponse(error);
  }
}

