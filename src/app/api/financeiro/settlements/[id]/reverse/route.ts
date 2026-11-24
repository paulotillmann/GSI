import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { AppError } from "@/lib/errors/app-error";
import { isValidUuid } from "@/lib/crm/types";
import {
  requireFinanceiroSession,
  toFinanceiroErrorResponse,
} from "@/lib/financeiro/http";
import { reverseFinancialSettlement } from "@/lib/financeiro/accounts-repository";
import { validateReasonInput } from "@/lib/financeiro/validators";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    await requireFinanceiroSession("delete");
    const { id } = await context.params;
    if (!isValidUuid(id)) {
      throw new AppError("VALIDATION_ERROR", "Identificador de baixa inválido.");
    }

    const body = await request.json().catch(() => null);
    const reason = validateReasonInput(body);
    const supabase = await createSupabaseServerClient();

    const result = await reverseFinancialSettlement(supabase, id, reason);
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return toFinanceiroErrorResponse(error);
  }
}

