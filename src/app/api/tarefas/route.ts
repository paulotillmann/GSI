import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  requireTarefasSession,
  toTarefasErrorResponse,
} from "@/lib/tarefas/http";
import { createTask, listTasksDashboard } from "@/lib/tarefas/repository";
import {
  validateCreateTaskInput,
  validateTaskFilter,
} from "@/lib/tarefas/validators";

export async function GET(request: NextRequest) {
  try {
    const ctx = await requireTarefasSession("view");
    const supabase = await createSupabaseServerClient();
    const { searchParams } = new URL(request.url);
    const filter = validateTaskFilter(searchParams.get("filter"));
    const search = searchParams.get("search") ?? "";

    const data = await listTasksDashboard(supabase, ctx.organizationId, {
      filter,
      search,
      isAdmin: ctx.role === "administrador",
    });

    return NextResponse.json({ ok: true, data });
  } catch (error) {
    return toTarefasErrorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const ctx = await requireTarefasSession("create");
    const body = await request.json().catch(() => ({}));
    const input = validateCreateTaskInput(body);
    const supabase = await createSupabaseServerClient();

    const task = await createTask(supabase, ctx, input);
    return NextResponse.json({ ok: true, task }, { status: 201 });
  } catch (error) {
    return toTarefasErrorResponse(error);
  }
}
