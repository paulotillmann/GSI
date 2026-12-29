import { NextResponse } from "next/server";
import {
  assertAuthenticated,
  assertModulePermission,
  hasModulePermission,
  type PermissionAction,
} from "@/lib/auth/guards";
import {
  getServerSessionContext,
  type ServerSessionContext,
} from "@/lib/auth/server-context";
import { AppError, toSafeErrorResponse } from "@/lib/errors/app-error";
import { TaskValidationError } from "@/lib/tarefas/validators";

export async function requireTarefasSession(
  action: PermissionAction,
): Promise<ServerSessionContext> {
  const ctx = await getServerSessionContext();
  assertModulePermission(ctx, "tarefas", action);
  return ctx;
}

export async function requireTarefasAudioSession(): Promise<ServerSessionContext> {
  const ctx = await getServerSessionContext();
  assertAuthenticated(ctx);
  if (
    !hasModulePermission(ctx, "tarefas", "create") &&
    !hasModulePermission(ctx, "tarefas", "edit")
  ) {
    throw new AppError(
      "FORBIDDEN",
      "Sem permissão para transcrever áudio no Bloco de Tarefas.",
    );
  }
  return ctx;
}

export function toTarefasErrorResponse(error: unknown) {
  if (error instanceof TaskValidationError) {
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
  if (safe.status >= 500) {
    console.error(
      "[tarefas] Erro inesperado:",
      error instanceof Error
        ? `${error.name}: ${error.message}\n${error.stack ?? ""}`
        : String(error),
    );
  }
  return NextResponse.json(safe.body, { status: safe.status });
}
