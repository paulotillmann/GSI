import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { AppError } from "@/lib/errors/app-error";
import { requireCrmSession, toCrmErrorResponse } from "@/lib/crm/http";
import {
  getClientById,
  setClientActiveStatus,
  updateClientRecord,
} from "@/lib/crm/repository";
import { validateClientInput, type ClientFormInput } from "@/lib/crm/validators";
import { isValidUuid } from "@/lib/crm/types";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireCrmSession("view");
    const { id } = await context.params;
    if (!isValidUuid(id)) {
      throw new AppError("NOT_FOUND", "Cliente não encontrado.");
    }

    const supabase = await createSupabaseServerClient();
    const client = await getClientById(supabase, ctx.organizationId, id);
    if (!client) {
      throw new AppError("NOT_FOUND", "Cliente não encontrado.");
    }

    return NextResponse.json({ ok: true, client });
  } catch (error) {
    return toCrmErrorResponse(error);
  }
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireCrmSession("edit");
    const { id } = await context.params;
    if (!isValidUuid(id)) {
      throw new AppError("NOT_FOUND", "Cliente não encontrado.");
    }

    const body = (await request.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;

    const supabase = await createSupabaseServerClient();

    if (body.action === "toggle_status") {
      const nextActive = Boolean(body.isActive);
      const client = await setClientActiveStatus(
        supabase,
        ctx.organizationId,
        ctx.userId,
        id,
        nextActive,
      );
      return NextResponse.json({ ok: true, client });
    }

    const validated = validateClientInput(body as unknown as ClientFormInput);
    const client = await updateClientRecord(
      supabase,
      ctx.organizationId,
      ctx.userId,
      id,
      validated,
    );

    return NextResponse.json({ ok: true, client });
  } catch (error) {
    return toCrmErrorResponse(error);
  }
}

