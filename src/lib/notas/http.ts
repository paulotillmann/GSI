import { NextResponse } from "next/server";
import { hasModulePermission } from "@/lib/auth/guards";
import { getServerSessionContext } from "@/lib/auth/server-context";
import { AppError, toSafeErrorResponse } from "@/lib/errors/app-error";

export async function requireNotasApiContext(
  action: "view" | "create" | "edit" | "delete" | "create_or_edit",
) {
  const ctx = await getServerSessionContext();
  if (!ctx) {
    throw new AppError("UNAUTHENTICATED");
  }
  if (ctx.status !== "active") {
    throw new AppError("FORBIDDEN", "Seu usuário não está ativo.");
  }
  const hasNotasPermission =
    action === "create_or_edit"
      ? hasModulePermission(ctx, "notas", "create") ||
        hasModulePermission(ctx, "notas", "edit")
      : hasModulePermission(ctx, "notas", action);

  if (!hasNotasPermission || !hasModulePermission(ctx, "crm", "view")) {
    throw new AppError(
      "FORBIDDEN",
      "Seu perfil requer permissão em Bloco de Notas e acesso a Clientes.",
    );
  }
  return ctx;
}

export function notasErrorResponse(err: unknown) {
  const safe = toSafeErrorResponse(err);
  return NextResponse.json(safe.body, { status: safe.status });
}

