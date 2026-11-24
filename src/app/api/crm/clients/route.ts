import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { requireCrmSession, toCrmErrorResponse } from "@/lib/crm/http";
import { createClientRecord, listClients } from "@/lib/crm/repository";
import { validateClientInput, type ClientFormInput } from "@/lib/crm/validators";
import type { ClientKindFilter, ClientStatusFilter } from "@/lib/crm/types";

export async function GET(request: NextRequest) {
  try {
    const ctx = await requireCrmSession("view");
    const sp = request.nextUrl.searchParams;

    const kindParam = sp.get("kind");
    const kind: ClientKindFilter =
      kindParam === "pf" || kindParam === "pj" ? kindParam : "all";

    const statusParam = sp.get("status");
    const status: ClientStatusFilter =
      statusParam === "active" || statusParam === "inactive"
        ? statusParam
        : "all";

    const page = Number(sp.get("page") ?? "1") || 1;
    const pageSize = Number(sp.get("pageSize") ?? "12") || 12;
    const search = sp.get("search") ?? "";

    const supabase = await createSupabaseServerClient();
    const result = await listClients(supabase, ctx.organizationId, {
      search,
      kind,
      status,
      page,
      pageSize,
    });

    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return toCrmErrorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const ctx = await requireCrmSession("create");
    const body = (await request.json().catch(() => ({}))) as ClientFormInput;
    const validated = validateClientInput(body);

    const supabase = await createSupabaseServerClient();
    const client = await createClientRecord(
      supabase,
      ctx.organizationId,
      ctx.userId,
      validated,
    );

    return NextResponse.json({ ok: true, client }, { status: 201 });
  } catch (error) {
    return toCrmErrorResponse(error);
  }
}

