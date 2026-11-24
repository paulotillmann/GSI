import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  requireLembretesSession,
  toLembretesErrorResponse,
} from "@/lib/lembretes/http";
import { validateReminderInput } from "@/lib/lembretes/validators";
import {
  createManualReminder,
  enqueueReminderNotification,
  loadLembretesDashboardData,
} from "@/lib/lembretes/repository";
import type { ReminderSourceType, ReminderStatus } from "@/lib/lembretes/types";

export async function GET(request: NextRequest) {
  try {
    const ctx = await requireLembretesSession("view");
    const sp = request.nextUrl.searchParams;

    const statusParam = sp.get("status");
    const status: ReminderStatus | "all" =
      statusParam === "pending" ||
      statusParam === "done" ||
      statusParam === "cancelled"
        ? statusParam
        : "all";

    const srcParam = sp.get("sourceType");
    const sourceType: ReminderSourceType | "all" =
      srcParam === "manual" ||
      srcParam === "appointment" ||
      srcParam === "crm_next_contact" ||
      srcParam === "quote" ||
      srcParam === "agent_whatsapp"
        ? srcParam
        : "all";

    const search = sp.get("search") ?? "";
    const supabase = await createSupabaseServerClient();
    const dashboard = await loadLembretesDashboardData(supabase, ctx, {
      status,
      sourceType,
      search,
    });

    return NextResponse.json({ ok: true, ...dashboard });
  } catch (error) {
    return toLembretesErrorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const ctx = await requireLembretesSession("create");
    const body = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    const validated = validateReminderInput(body);
    const scheduleWhatsapp = body?.scheduleWhatsapp !== false;

    const supabase = await createSupabaseServerClient();
    const reminder = await createManualReminder(supabase, ctx, validated, "web");

    let outboxResult: { queued: boolean; deduped: boolean; status: string } | null =
      null;
    if (scheduleWhatsapp) {
      outboxResult = await enqueueReminderNotification(supabase, reminder);
    }

    return NextResponse.json(
      { ok: true, reminder, outboxResult },
      { status: 201 },
    );
  } catch (error) {
    return toLembretesErrorResponse(error);
  }
}
