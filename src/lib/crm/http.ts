import { NextResponse } from "next/server";
import { getServerSessionContext, type ServerSessionContext } from "@/lib/auth/server-context";
import {
  assertModulePermission,
  type PermissionAction,
} from "@/lib/auth/guards";
import { toSafeErrorResponse } from "@/lib/errors/app-error";
import { CrmValidationError } from "@/lib/crm/validators";

export async function requireCrmSession(
  action: PermissionAction,
): Promise<ServerSessionContext> {
  const ctx = await getServerSessionContext();
  assertModulePermission(ctx, "crm", action);
  return ctx;
}

export function toCrmErrorResponse(error: unknown) {
  if (error instanceof CrmValidationError) {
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

