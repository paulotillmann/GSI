import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import type { ServerSessionContext } from "@/lib/auth/server-context";
import { AppError } from "@/lib/errors/app-error";
import type {
  TaskFilter,
  TaskItemView,
  TasksCounts,
  TasksDashboardData,
} from "./types";
import {
  matchesTaskFilter,
  type CreateTaskInput,
  type UpdateTaskInput,
} from "./validators";

type DbClient = SupabaseClient<Database>;

interface RawTaskRow {
  id: string;
  description: string;
  is_completed: boolean;
  is_sent: boolean;
}

function mapTaskRow(row: RawTaskRow): TaskItemView {
  return {
    id: row.id,
    description: row.description,
    isCompleted: row.is_completed,
    isSent: row.is_sent,
  };
}

export function computeTaskCounts(items: readonly TaskItemView[]): TasksCounts {
  let completed = 0;
  let sent = 0;
  let pendingAlert = 0;
  for (const item of items) {
    if (item.isCompleted) completed += 1;
    if (item.isSent) sent += 1;
    if (!item.isCompleted || !item.isSent) pendingAlert += 1;
  }
  return {
    all: items.length,
    completed,
    sent,
    pendingAlert,
  };
}

export function filterTaskItems(
  items: readonly TaskItemView[],
  filter: TaskFilter,
  search = "",
): TaskItemView[] {
  const needle = search.trim().toLocaleLowerCase("pt-BR");
  return items.filter((item) => {
    if (!matchesTaskFilter(item, filter)) return false;
    if (!needle) return true;
    return item.description.toLocaleLowerCase("pt-BR").includes(needle);
  });
}

export async function listTasksDashboard(
  supabase: DbClient,
  organizationId: string,
  options?: { filter?: TaskFilter; search?: string; isAdmin?: boolean },
): Promise<TasksDashboardData> {
  const { data, error } = await supabase
    .from("tasks")
    .select("id, description, is_completed, is_sent")
    .eq("organization_id", organizationId)
    .order("created_at", { ascending: false });

  if (error) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Não foi possível carregar as tarefas.",
    );
  }

  const allItems = (data ?? []).map(mapTaskRow);
  const counts = computeTaskCounts(allItems);
  const items = filterTaskItems(
    allItems,
    options?.filter ?? "all",
    options?.search ?? "",
  );

  let eligibleRecipientsCount: number | null = null;
  if (options?.isAdmin) {
    const { count, error: countErr } = await supabase
      .from("whatsapp_agent_authorizations")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", organizationId)
      .eq("is_active", true)
      .eq("receives_task_alerts", true);
    if (!countErr && typeof count === "number") {
      eligibleRecipientsCount = count;
    }
  }

  return {
    items,
    counts,
    eligibleRecipientsCount,
  };
}

export async function createTask(
  supabase: DbClient,
  ctx: ServerSessionContext,
  input: CreateTaskInput,
): Promise<TaskItemView> {
  const { data, error } = await supabase
    .from("tasks")
    .insert({
      organization_id: ctx.organizationId,
      description: input.description,
      is_completed: input.isCompleted,
      is_sent: input.isSent,
      created_by: ctx.userId,
      updated_by: ctx.userId,
    })
    .select("id, description, is_completed, is_sent")
    .single();

  if (error || !data) {
    throw new AppError("INTERNAL_ERROR", "Não foi possível criar a tarefa.");
  }

  return mapTaskRow(data);
}

export async function updateTask(
  supabase: DbClient,
  ctx: ServerSessionContext,
  id: string,
  input: UpdateTaskInput,
): Promise<TaskItemView> {
  const patch: Database["public"]["Tables"]["tasks"]["Update"] = {
    updated_by: ctx.userId,
  };
  if (input.description !== undefined) patch.description = input.description;
  if (input.isCompleted !== undefined) patch.is_completed = input.isCompleted;
  if (input.isSent !== undefined) patch.is_sent = input.isSent;

  const { data, error } = await supabase
    .from("tasks")
    .update(patch)
    .eq("id", id)
    .eq("organization_id", ctx.organizationId)
    .select("id, description, is_completed, is_sent")
    .maybeSingle();

  if (error) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Não foi possível atualizar a tarefa.",
    );
  }
  if (!data) {
    throw new AppError("NOT_FOUND", "Tarefa não encontrada.");
  }

  return mapTaskRow(data);
}

export async function deleteTask(
  supabase: DbClient,
  ctx: ServerSessionContext,
  id: string,
): Promise<void> {
  const { data, error } = await supabase
    .from("tasks")
    .delete()
    .eq("id", id)
    .eq("organization_id", ctx.organizationId)
    .select("id")
    .maybeSingle();

  if (error) {
    throw new AppError("INTERNAL_ERROR", "Não foi possível excluir a tarefa.");
  }
  if (!data) {
    throw new AppError("NOT_FOUND", "Tarefa não encontrada.");
  }
}
