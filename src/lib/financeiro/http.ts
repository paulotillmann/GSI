import { NextResponse } from "next/server";
import {
  getServerSessionContext,
  type ServerSessionContext,
} from "@/lib/auth/server-context";
import { hasModulePermission } from "@/lib/auth/guards";
import { AppError, toSafeErrorResponse } from "@/lib/errors/app-error";
import { FinanceiroValidationError } from "@/lib/financeiro/validators";

export async function requireFinanceiroSession(
  action: "view" | "create" | "edit" | "delete",
): Promise<ServerSessionContext> {
  const ctx = await getServerSessionContext();
  if (!ctx) {
    throw new AppError("UNAUTHENTICATED");
  }
  if (ctx.status !== "active") {
    throw new AppError(
      "FORBIDDEN",
      "Sua conta precisa estar ativa para acessar o módulo Financeiro.",
    );
  }
  if (!hasModulePermission(ctx, "financeiro", action)) {
    throw new AppError(
      "FORBIDDEN",
      "Você não possui permissão para esta operação no módulo Financeiro.",
    );
  }
  return ctx;
}

export function toFinanceiroErrorResponse(error: unknown): NextResponse {
  if (error instanceof FinanceiroValidationError) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: error.code,
          message: error.message,
          fieldErrors: error.fieldErrors,
        },
      },
      { status: 400 },
    );
  }

  const safe = toSafeErrorResponse(error);
  return NextResponse.json(safe.body, { status: safe.status });
}

