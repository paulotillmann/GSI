import { NextResponse, type NextRequest } from "next/server";
import { getServerSessionContext } from "@/lib/auth/server-context";
import { hasModulePermission } from "@/lib/auth/guards";
import { AppError } from "@/lib/errors/app-error";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { lookupDocumentSafe } from "@/lib/crm/document-lookup";
import { findClientByDocument } from "@/lib/crm/repository";
import { toCrmErrorResponse } from "@/lib/crm/http";
import type { ClientKind } from "@/lib/crm/types";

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

    const sp = new URL(request.url).searchParams;
    const rawDocument = sp.get("document") ?? "";
    const rawKind = (sp.get("kind") ?? "").trim().toLowerCase();
    const kind: ClientKind | null =
      rawKind === "pf" || rawKind === "pj" ? rawKind : null;
    const excludeClientId = sp.get("excludeClientId");

    const supabase = await createSupabaseServerClient();

    // Executa validação + consulta externa e checagem de duplicidade no GSI em paralelo.
    const lookupPromise = lookupDocumentSafe({
      document: rawDocument,
      kind,
    });
    const duplicatePromise = findClientByDocument(
      supabase,
      ctx.organizationId,
      rawDocument,
      excludeClientId,
    ).catch(() => null);

    const [lookupResult, duplicateClient] = await Promise.all([
      lookupPromise,
      duplicatePromise,
    ]);

    return NextResponse.json({
      ok: true,
      ...lookupResult,
      duplicateClient,
    });
  } catch (error) {
    return toCrmErrorResponse(error);
  }
}

