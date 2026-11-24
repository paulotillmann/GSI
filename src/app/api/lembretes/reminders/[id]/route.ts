import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { AppError } from "@/lib/errors/app-error";
import { isValidUuid } from "@/lib/crm/types";
import {
  requireLembretesSession,
  toLembretesErrorResponse,
} from "@/lib/lembretes/http";
import {
  validateReminderInput,
  validateReminderStatus,
} from "@/lib/lembretes/validators";
import {
  deleteManualReminder,
  enqueueReminderNotification,
  getReminderById,
  setReminderStatus,
  updateManualReminder,
} from "@/lib/lembretes/repository";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireLembretesSession("edit");
    const { id } = await context.params;
    if (!isValidUuid(id)) {
      throw new AppError("NOT_FOUND", "Lembrete não encontrado.");
    }

    const body = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    if (!body || typeof body !== "object") {
      throw new AppError("VALIDATION_ERROR", "Corpo da requisição inválido.");
    }

    const supabase = await createSupabaseServerClient();

    if (body.action === "set_status") {
      const nextStatus = validateReminderStatus(body.status);
      const reminder = await setReminderStatus(supabase, ctx, id, nextStatus);
      return NextResponse.json({ ok: true, reminder });
    }

    if (body.action === "enqueue_outbox") {
      const reminder = await getReminderById(supabase, ctx, id);
      if (!reminder) {
        throw new AppError("NOT_FOUND", "Lembrete não encontrado.");
      }
      const outboxResult = await enqueueReminderNotification(supabase, reminder);
      return NextResponse.json({ ok: true, reminder, outboxResult });
    }

    const validated = validateReminderInput(body);
    const reminder = await updateManualReminder(supabase, ctx, id, validated);
    return NextResponse.json({ ok: true, reminder });
  } catch (error) {
    return toLembretesErrorResponse(error);
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireLembretesSession("delete");
    const { id } = await context.params;
    if (!isValidUuid(id)) {
      throw new AppError("NOT_FOUND", "Lembrete não encontrado.");
    }

    const supabase = await createSupabaseServerClient();
    await deleteManualReminder(supabase, ctx, id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return toLembretesErrorResponse(error);
  }
}
