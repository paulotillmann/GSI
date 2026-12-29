import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  requireTarefasSession,
  toTarefasErrorResponse,
} from "@/lib/tarefas/http";
import { deleteTask, updateTask } from "@/lib/tarefas/repository";
import { validateUpdateTaskInput } from "@/lib/tarefas/validators";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  try {
    const ctx = await requireTarefasSession("edit");
    const { id } = await context.params;
    const body = await request.json().catch(() => ({}));
    const input = validateUpdateTaskInput(body);
    const supabase = await createSupabaseServerClient();

    const task = await updateTask(supabase, ctx, id, input);
    return NextResponse.json({ ok: true, task });
  } catch (error) {
    return toTarefasErrorResponse(error);
  }
}

export async function DELETE(_request: NextRequest, context: RouteContext) {
  try {
    const ctx = await requireTarefasSession("delete");
    const { id } = await context.params;
    const supabase = await createSupabaseServerClient();

    await deleteTask(supabase, ctx, id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return toTarefasErrorResponse(error);
  }
}
