import { NextResponse } from "next/server";
import {
  getServerSessionContext,
  type ServerSessionContext,
} from "@/lib/auth/server-context";
import { hasModulePermission } from "@/lib/auth/guards";
import { AppError, toSafeErrorResponse } from "@/lib/errors/app-error";
import { CommercialValidationError } from "@/lib/comercial/validators";

export async function requireComercialSession(
  action: "view" | "create" | "edit" | "delete",
): Promise<ServerSessionContext> {
  const ctx = await getServerSessionContext();
  if (!ctx) {
    throw new AppError("UNAUTHENTICATED");
  }
  if (ctx.status !== "active") {
    throw new AppError(
      "FORBIDDEN",
      "Sua conta precisa estar ativa para acessar Orçamentos e Pedidos.",
    );
  }
  if (!hasModulePermission(ctx, "orcamentos", action)) {
    throw new AppError(
      "FORBIDDEN",
      "Você não possui permissão para esta operação em Orçamentos e Pedidos.",
    );
  }
  return ctx;
}

export function toComercialErrorResponse(error: unknown): NextResponse {
  if (error instanceof CommercialValidationError) {
    return NextResponse.json(
      {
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

