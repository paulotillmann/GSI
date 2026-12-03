import { NextResponse } from "next/server";
import {
  assertModulePermission,
  type PermissionAction,
} from "@/lib/auth/guards";
import {
  getServerSessionContext,
  type ServerSessionContext,
} from "@/lib/auth/server-context";
import { toSafeErrorResponse } from "@/lib/errors/app-error";
import { WorkDiaryValidationError } from "@/lib/diario-trabalho/validators";

export async function requireWorkDiarySession(
  action: PermissionAction,
): Promise<ServerSessionContext> {
  const ctx = await getServerSessionContext();
  assertModulePermission(ctx, "diario_trabalho", action);
  return ctx;
}

export function toWorkDiaryErrorResponse(error: unknown) {
  if (error instanceof WorkDiaryValidationError) {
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
      "[diario-trabalho] Erro inesperado:",
      error instanceof Error
        ? `${error.name}: ${error.message}\n${error.stack ?? ""}`
        : String(error),
    );
  }
  return NextResponse.json(safe.body, { status: safe.status });
}

