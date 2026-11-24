import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { AppError } from "@/lib/errors/app-error";
import { hasModulePermission } from "@/lib/auth/guards";
import { getServerSessionContext } from "@/lib/auth/server-context";
import { isValidUuid } from "@/lib/crm/types";
import { toFinanceiroErrorResponse } from "@/lib/financeiro/http";
import { settleFinancialInstallment } from "@/lib/financeiro/accounts-repository";
import { validateSettleInstallmentInput } from "@/lib/financeiro/validators";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await getServerSessionContext();
    if (!ctx) throw new AppError("UNAUTHENTICATED");
    if (ctx.status !== "active") {
      throw new AppError(
        "FORBIDDEN",
        "Sua conta precisa estar ativa para registrar baixas financeiras.",
      );
    }
    if (
      !hasModulePermission(ctx, "financeiro", "create") &&
      !hasModulePermission(ctx, "financeiro", "edit")
    ) {
      throw new AppError(
        "FORBIDDEN",
        "Você não possui permissão para registrar baixas no módulo Financeiro.",
      );
    }

    const { id } = await context.params;
    if (!isValidUuid(id)) {
      throw new AppError("VALIDATION_ERROR", "Identificador de parcela inválido.");
    }

    const body = await request.json().catch(() => null);
    const validated = validateSettleInstallmentInput(body);
    const supabase = await createSupabaseServerClient();

    const result = await settleFinancialInstallment(supabase, id, validated);
    return NextResponse.json(
      { ok: true, ...result },
      { status: result.idempotentReplay ? 200 : 201 },
    );
  } catch (error) {
    return toFinanceiroErrorResponse(error);
  }
}

