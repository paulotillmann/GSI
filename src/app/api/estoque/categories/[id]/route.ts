import { NextResponse, type NextRequest } from "next/server";
import { AppError } from "@/lib/errors/app-error";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  requireInventorySession,
  toInventoryErrorResponse,
} from "@/lib/estoque/http";
import {
  deleteInventoryCategory,
  toggleInventoryCategoryStatus,
  updateInventoryCategory,
} from "@/lib/estoque/repository";
import {
  validateInventoryCategoryInput,
  type InventoryCategoryInput,
} from "@/lib/estoque/validators";
import { isValidInventoryUuid } from "@/lib/estoque/types";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  try {
    const ctx = await requireInventorySession("edit");
    const { id } = await context.params;
    if (!isValidInventoryUuid(id)) {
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
      const category = await toggleInventoryCategoryStatus(
        supabase,
        ctx.organizationId,
        id,
        ctx.userId,
        Boolean(body.isActive),
      );
      return NextResponse.json({ ok: true, category });
    }

    const validated = validateInventoryCategoryInput(
      body as unknown as InventoryCategoryInput,
    );
    const category = await updateInventoryCategory(
      supabase,
      ctx.organizationId,
      id,
      ctx.userId,
      validated,
    );
    return NextResponse.json({ ok: true, category });
  } catch (error) {
    return toInventoryErrorResponse(error);
  }
}

export async function DELETE(_request: NextRequest, context: RouteContext) {
  try {
    const ctx = await requireInventorySession("delete");
    const { id } = await context.params;
    if (!isValidInventoryUuid(id)) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Identificador de categoria inválido.",
      );
    }

    const supabase = await createSupabaseServerClient();
    await deleteInventoryCategory(supabase, ctx.organizationId, id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return toInventoryErrorResponse(error);
  }
}

