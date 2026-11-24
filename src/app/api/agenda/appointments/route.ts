import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { requireAgendaSession, toAgendaErrorResponse } from "@/lib/agenda/http";
import { createAppointment, listAppointments } from "@/lib/agenda/repository";
import {
  buildCalendarPeriod,
  isValidDateKey,
  getSaoPauloDateKey,
} from "@/lib/agenda/timezone";
import {
  validateAppointmentInput,
  type AppointmentFormInput,
} from "@/lib/agenda/validators";
import type {
  AgendaScopeFilter,
  AppointmentStatus,
  CalendarViewMode,
} from "@/lib/agenda/types";

export async function GET(request: NextRequest) {
  try {
    const ctx = await requireAgendaSession("view");
    const sp = request.nextUrl.searchParams;

    const viewParam = sp.get("view");
    const view: CalendarViewMode =
      viewParam === "day" || viewParam === "week" || viewParam === "month"
        ? viewParam
        : "week";

    const rawAnchor = sp.get("anchor") ?? "";
    const anchor = isValidDateKey(rawAnchor) ? rawAnchor : getSaoPauloDateKey();
    const period = buildCalendarPeriod(view, anchor);

    const scopeParam = sp.get("scope");
    const scope: AgendaScopeFilter =
      scopeParam === "team" && ctx.role === "administrador" ? "team" : "mine";

    const memberId = sp.get("memberId")?.trim() || null;
    const statusParam = sp.get("status");
    const status: AppointmentStatus | "all" =
      statusParam === "scheduled" ||
      statusParam === "completed" ||
      statusParam === "cancelled"
        ? statusParam
        : "all";

    const supabase = await createSupabaseServerClient();
    const data = await listAppointments(supabase, ctx, {
      rangeStart: period.rangeStartIso,
      rangeEnd: period.rangeEndIso,
      scope,
      memberId,
      status,
    });

    return NextResponse.json({
      ok: true,
      period,
      ...data,
    });
  } catch (error) {
    return toAgendaErrorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const ctx = await requireAgendaSession("create");
    const body = (await request.json().catch(() => ({}))) as AppointmentFormInput;
    const validated = validateAppointmentInput(body, { isCreate: true });

    const supabase = await createSupabaseServerClient();
    const result = await createAppointment(supabase, ctx, validated);

    return NextResponse.json(
      {
        ok: true,
        appointment: result.appointment,
        outboxResult: result.outboxResult,
      },
      { status: 201 },
    );
  } catch (error) {
    return toAgendaErrorResponse(error);
  }
}

