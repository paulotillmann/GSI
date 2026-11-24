import { NextResponse } from "next/server";
import {
  getServerSessionContext,
  type ServerSessionContext,
} from "@/lib/auth/server-context";
import { hasModulePermission } from "@/lib/auth/guards";
import { AppError, toSafeErrorResponse } from "@/lib/errors/app-error";
import { CatalogValidationError } from "@/lib/catalogo/validators";

export async function requireCatalogoSession(
  action: "view" | "create" | "edit" | "delete",
): Promise<ServerSessionContext> {
  const ctx = await getServerSessionContext();
  if (!ctx) {
    throw new AppError("UNAUTHENTICATED");
  }
  if (ctx.status !== "active") {
    throw new AppError(
      "FORBIDDEN",
      "Sua conta precisa estar ativa para acessar Produtos e Serviços.",
    );
  }
  if (!hasModulePermission(ctx, "catalogo", action)) {
    throw new AppError(
      "FORBIDDEN",
      "Você não possui permissão para esta operação no Catálogo.",
    );
  }
  return ctx;
}

export function toCatalogoErrorResponse(error: unknown): NextResponse {
  if (error instanceof CatalogValidationError) {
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

