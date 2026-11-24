import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { AppError } from "@/lib/errors/app-error";
import { isValidUuid } from "@/lib/crm/types";
import {
  requireFinanceiroSession,
  toFinanceiroErrorResponse,
} from "@/lib/financeiro/http";
import {
  validateCancelMovementInput,
  validateCashMovementInput,
} from "@/lib/financeiro/validators";
import {
  cancelOrReverseCashMovement,
  updateCashMovement,
} from "@/lib/financeiro/repository";

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    if (!isValidUuid(id)) {
      throw new AppError("VALIDATION_ERROR", "Identificador de lançamento inválido.");
    }

    const body = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    if (!body) {
      throw new AppError("VALIDATION_ERROR", "Corpo da requisição inválido.");
    }

    const supabase = await createSupabaseServerClient();

    if (body.action === "cancel" || body.action === "reverse") {
      const ctx = await requireFinanceiroSession("delete");
      const validatedCancel = validateCancelMovementInput(body);
      const movement = await cancelOrReverseCashMovement(
        supabase,
        ctx.organizationId,
        ctx.userId,
        id,
        validatedCancel,
      );
      return NextResponse.json({ ok: true, movement });
    }

    const ctx = await requireFinanceiroSession("edit");
    const validatedEdit = validateCashMovementInput(body);
    const movement = await updateCashMovement(
      supabase,
      ctx.organizationId,
      ctx.userId,
      id,
      validatedEdit,
    );

    return NextResponse.json({ ok: true, movement });
  } catch (error) {
    return toFinanceiroErrorResponse(error);
  }
}

/**
 * SPEC-10: exclusão física invisível de lançamentos financeiros é proibida.
 * Utilize PATCH com action='cancel' ou 'reverse' para rastreabilidade auditável.
 */
export async function DELETE() {
  return NextResponse.json(
    {
      ok: false,
      error: {
        code: "CONFLICT",
        message:
          "Exclusão física de lançamentos financeiros não é permitida. Utilize cancelamento ou estorno rastreável.",
      },
    },
    { status: 405 },
  );
}

