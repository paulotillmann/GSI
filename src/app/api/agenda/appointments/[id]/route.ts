import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isValidUuid } from "@/lib/crm/types";
import { AppError } from "@/lib/errors/app-error";
import { requireAgendaSession, toAgendaErrorResponse } from "@/lib/agenda/http";
import {
  getAppointmentDetail,
  rescheduleAppointment,
  updateAppointment,
  updateAppointmentStatusOnly,
} from "@/lib/agenda/repository";
import {
  validateAppointmentInput,
  type AppointmentFormInput,
} from "@/lib/agenda/validators";
import type { AppointmentStatus } from "@/lib/agenda/types";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireAgendaSession("view");
    const { id } = await context.params;
    if (!isValidUuid(id)) {
      throw new AppError("VALIDATION_ERROR", "Identificador de compromisso inválido.");
    }

    const supabase = await createSupabaseServerClient();
    const appointment = await getAppointmentDetail(supabase, ctx, id);
    if (!appointment) {
      throw new AppError("NOT_FOUND", "Compromisso não encontrado ou sem acesso.");
    }

    return NextResponse.json({ ok: true, appointment });
  } catch (error) {
    return toAgendaErrorResponse(error);
  }
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireAgendaSession("edit");
    const { id } = await context.params;
    if (!isValidUuid(id)) {
      throw new AppError("VALIDATION_ERROR", "Identificador de compromisso inválido.");
    }

    const body = (await request.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    const supabase = await createSupabaseServerClient();

    if (body.action === "set_status") {
      const nextStatus = body.status;
      if (
        nextStatus !== "scheduled" &&
        nextStatus !== "completed" &&
        nextStatus !== "cancelled"
      ) {
        throw new AppError("VALIDATION_ERROR", "Status de compromisso inválido.");
      }

      const cancelReason =
        typeof body.cancelReason === "string" ? body.cancelReason.trim() : null;

      const result = await updateAppointmentStatusOnly(
        supabase,
        ctx,
        id,
        nextStatus as AppointmentStatus,
        cancelReason,
      );

      return NextResponse.json({
        ok: true,
        appointment: result.appointment,
        outboxResult: result.outboxResult,
        changed: result.changed,
      });
    }

    if (body.action === "reschedule") {
      const targetDateKey =
        typeof body.targetDateKey === "string" ? body.targetDateKey.trim() : "";
      const newStartTime =
        typeof body.newStartTime === "string" ? body.newStartTime.trim() : "";

      const result = await rescheduleAppointment(supabase, ctx, id, {
        targetDateKey,
        newStartTime,
      });

      return NextResponse.json({
        ok: true,
        appointment: result.appointment,
        outboxResult: result.outboxResult,
        changed: result.changed,
      });
    }

    const validated = validateAppointmentInput(body as AppointmentFormInput, {
      isCreate: false,
    });
    const result = await updateAppointment(supabase, ctx, id, validated);

    return NextResponse.json({
      ok: true,
      appointment: result.appointment,
      outboxResult: result.outboxResult,
      changed: result.changed,
    });
  } catch (error) {
    return toAgendaErrorResponse(error);
  }
}

