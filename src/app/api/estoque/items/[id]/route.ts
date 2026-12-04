import { NextResponse, type NextRequest } from "next/server";
import { AppError } from "@/lib/errors/app-error";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  requireInventorySession,
  toInventoryErrorResponse,
} from "@/lib/estoque/http";
import {
  adjustInventoryItemQuantity,
  deleteInventoryItem,
  toggleInventoryItemStatus,
  updateInventoryItem,
} from "@/lib/estoque/repository";
import {
  parseNonNegativeQuantity,
  validateInventoryItemInput,
  type InventoryItemInput,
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
      throw new AppError("VALIDATION_ERROR", "Identificador de item inválido.");
    }

    const body = (await request.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    const supabase = await createSupabaseServerClient();

    if (body.action === "toggle_status") {
      const isActive = Boolean(body.isActive);
      const item = await toggleInventoryItemStatus(
        supabase,
        ctx.organizationId,
        id,
        ctx.userId,
        isActive,
      );
      return NextResponse.json({ ok: true, item });
    }

    if (body.action === "adjust_quantity") {
      const nextQty = parseNonNegativeQuantity(body.quantity);
      if (nextQty === null) {
        throw new AppError(
          "VALIDATION_ERROR",
          "Informe uma quantidade válida maior ou igual a zero.",
        );
      }
      const item = await adjustInventoryItemQuantity(
        supabase,
        ctx.organizationId,
        id,
        ctx.userId,
        nextQty,
      );
      return NextResponse.json({ ok: true, item });
    }

    const validated = validateInventoryItemInput(
      body as unknown as InventoryItemInput,
    );
    const item = await updateInventoryItem(
      supabase,
      ctx.organizationId,
      id,
      ctx.userId,
      validated,
    );
    return NextResponse.json({ ok: true, item });
  } catch (error) {
    return toInventoryErrorResponse(error);
  }
}

export async function DELETE(_request: NextRequest, context: RouteContext) {
  try {
    const ctx = await requireInventorySession("delete");
    const { id } = await context.params;
    if (!isValidInventoryUuid(id)) {
      throw new AppError("VALIDATION_ERROR", "Identificador de item inválido.");
    }

    const supabase = await createSupabaseServerClient();
    await deleteInventoryItem(supabase, ctx.organizationId, id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return toInventoryErrorResponse(error);
  }
}

