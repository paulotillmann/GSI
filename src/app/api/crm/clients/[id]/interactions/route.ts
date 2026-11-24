import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getServerSessionContext } from "@/lib/auth/server-context";
import { hasModulePermission } from "@/lib/auth/guards";
import { AppError } from "@/lib/errors/app-error";
import { requireCrmSession, toCrmErrorResponse } from "@/lib/crm/http";
import {
  createManualClientInteraction,
  getClientById,
  listClientInteractions,
} from "@/lib/crm/repository";
import {
  validateInteractionInput,
  type InteractionFormInput,
} from "@/lib/crm/validators";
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

    const interactions = await listClientInteractions(
      supabase,
      ctx.organizationId,
      id,
    );

    return NextResponse.json({ ok: true, interactions });
  } catch (error) {
    return toCrmErrorResponse(error);
  }
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await getServerSessionContext();
    if (!ctx) {
      throw new AppError("UNAUTHENTICATED");
    }
    if (
      ctx.status !== "active" ||
      (!hasModulePermission(ctx, "crm", "create") &&
        !hasModulePermission(ctx, "crm", "edit"))
    ) {
      throw new AppError("FORBIDDEN");
    }

    const { id } = await context.params;
    if (!isValidUuid(id)) {
      throw new AppError("NOT_FOUND", "Cliente não encontrado.");
    }

    const body = (await request.json().catch(() => ({}))) as InteractionFormInput;
    const validated = validateInteractionInput(body);

    const supabase = await createSupabaseServerClient();
    const client = await getClientById(supabase, ctx.organizationId, id);
    if (!client) {
      throw new AppError("NOT_FOUND", "Cliente não encontrado.");
    }

    const interaction = await createManualClientInteraction(
      supabase,
      ctx.organizationId,
      ctx.userId,
      id,
      validated,
    );

    return NextResponse.json({ ok: true, interaction }, { status: 201 });
  } catch (error) {
    return toCrmErrorResponse(error);
  }
}

