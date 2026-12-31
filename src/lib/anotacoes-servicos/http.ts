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
import { ServiceNoteValidationError } from "@/lib/anotacoes-servicos/validators";

export async function requireServiceNotesSession(
  action: PermissionAction,
): Promise<ServerSessionContext> {
  const ctx = await getServerSessionContext();
  assertModulePermission(ctx, "anotacoes_servicos", action);
  return ctx;
}

export async function requireServiceNotesAudioSession(): Promise<ServerSessionContext> {
  const ctx = await getServerSessionContext();
  assertAuthenticated(ctx);
  if (
    !hasModulePermission(ctx, "anotacoes_servicos", "create") &&
    !hasModulePermission(ctx, "anotacoes_servicos", "edit")
  ) {
    throw new AppError(
      "FORBIDDEN",
      "Sem permissão para transcrever áudio em Anotações de Serviços.",
    );
  }
  return ctx;
}

export function toServiceNotesErrorResponse(error: unknown) {
  if (error instanceof ServiceNoteValidationError) {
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
      "[anotacoes-servicos] Erro inesperado:",
      error instanceof Error
        ? `${error.name}: ${error.message}\n${error.stack ?? ""}`
        : String(error),
    );
  }
  return NextResponse.json(safe.body, { status: safe.status });
}
