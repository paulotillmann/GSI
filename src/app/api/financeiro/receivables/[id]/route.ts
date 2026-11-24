import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { AppError } from "@/lib/errors/app-error";
import { isValidUuid } from "@/lib/crm/types";
import {
  requireFinanceiroSession,
  toFinanceiroErrorResponse,
} from "@/lib/financeiro/http";
import {
  cancelFinancialAccount,
  updateReceivableAccount,
} from "@/lib/financeiro/accounts-repository";
import {
  validateReasonInput,
  validateReceivableCreateInput,
} from "@/lib/financeiro/validators";

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    await requireFinanceiroSession("edit");
    const { id } = await context.params;
    if (!isValidUuid(id)) {
      throw new AppError("VALIDATION_ERROR", "Identificador de conta inválido.");
    }

    const body = await request.json().catch(() => null);
    const validated = validateReceivableCreateInput(body);
    const supabase = await createSupabaseServerClient();

    const updated = await updateReceivableAccount(supabase, id, validated);
    return NextResponse.json({ ok: true, ...updated });
  } catch (error) {
    return toFinanceiroErrorResponse(error);
  }
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    await requireFinanceiroSession("delete");
    const { id } = await context.params;
    if (!isValidUuid(id)) {
      throw new AppError("VALIDATION_ERROR", "Identificador de conta inválido.");
    }

    const body = await request.json().catch(() => null);
    const reason = validateReasonInput(body);
    const supabase = await createSupabaseServerClient();

    const result = await cancelFinancialAccount(
      supabase,
      "receivable",
      id,
      reason,
    );
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return toFinanceiroErrorResponse(error);
  }
}

export async function DELETE() {
  return NextResponse.json(
    {
      ok: false,
      error: {
        code: "CONFLICT",
        message:
          "Exclusão física de contas financeiras não é permitida. Utilize o cancelamento rastreável.",
      },
    },
    { status: 405 },
  );
}

