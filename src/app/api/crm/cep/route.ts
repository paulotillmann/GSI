import { NextResponse, type NextRequest } from "next/server";
import { getServerSessionContext } from "@/lib/auth/server-context";
import { hasModulePermission } from "@/lib/auth/guards";
import { AppError } from "@/lib/errors/app-error";
import { lookupCepSafe } from "@/lib/crm/cep";
import { toCrmErrorResponse } from "@/lib/crm/http";

export async function GET(request: NextRequest) {
  try {
    const ctx = await getServerSessionContext();
    if (!ctx) {
      throw new AppError("UNAUTHENTICATED");
    }
    if (
      ctx.status !== "active" ||
      (!hasModulePermission(ctx, "crm", "create") &&
        !hasModulePermission(ctx, "crm", "edit") &&
        !hasModulePermission(ctx, "crm", "view"))
    ) {
      throw new AppError("FORBIDDEN");
    }

    const rawCep = request.nextUrl.searchParams.get("cep") ?? "";
    const result = await lookupCepSafe(rawCep);
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return toCrmErrorResponse(error);
  }
}

