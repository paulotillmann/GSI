import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { AppError } from "@/lib/errors/app-error";
import { isValidUuid } from "@/lib/crm/types";
import {
  requireFinanceiroSession,
  toFinanceiroErrorResponse,
} from "@/lib/financeiro/http";
import { validateOnlineEntryInput } from "@/lib/financeiro/online-validators";
import {
  deleteOnlineEntry,
  updateOnlineEntry,
} from "@/lib/financeiro/online-repository";

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireFinanceiroSession("edit");
    const { id } = await context.params;
    if (!isValidUuid(id)) {
      throw new AppError("VALIDATION_ERROR", "Identificador de registro inválido.");
    }

    const body = await request.json().catch(() => null);
    const validated = validateOnlineEntryInput(body, {
      defaultRecordedAtNow: false,
    });
    const supabase = await createSupabaseServerClient();

    const entry = await updateOnlineEntry(supabase, ctx, id, validated);
    return NextResponse.json({ ok: true, entry });
  } catch (error) {
    return toFinanceiroErrorResponse(error);
  }
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireFinanceiroSession("delete");
    const { id } = await context.params;
    if (!isValidUuid(id)) {
      throw new AppError("VALIDATION_ERROR", "Identificador de registro inválido.");
    }

    const supabase = await createSupabaseServerClient();
    await deleteOnlineEntry(supabase, ctx, id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return toFinanceiroErrorResponse(error);
  }
}

