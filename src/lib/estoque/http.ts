import { NextResponse } from "next/server";
import {
  getServerSessionContext,
  type ServerSessionContext,
} from "@/lib/auth/server-context";
import {
  assertModulePermission,
  type PermissionAction,
} from "@/lib/auth/guards";
import { toSafeErrorResponse } from "@/lib/errors/app-error";
import { InventoryValidationError } from "@/lib/estoque/validators";

export async function requireInventorySession(
  action: PermissionAction,
): Promise<ServerSessionContext> {
  const ctx = await getServerSessionContext();
  assertModulePermission(ctx, "estoque", action);
  return ctx;
}

export function toInventoryErrorResponse(error: unknown) {
  if (error instanceof InventoryValidationError) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: error.code,
          message: error.userMessage,
          fieldErrors: error.fieldErrors,
        },
      },
      { status: error.httpStatus },
    );
  }
  const safe = toSafeErrorResponse(error);
  return NextResponse.json(safe.body, { status: safe.status });
}

