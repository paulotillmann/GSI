import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import type { ServerSessionContext } from "@/lib/auth/server-context";
import { AppError } from "@/lib/errors/app-error";
import type {
  ServiceNoteFilter,
  ServiceNoteItemView,
  ServiceNotesCounts,
  ServiceNotesDashboardData,
} from "./types";
import {
  matchesServiceNoteFilter,
  type CreateServiceNoteInput,
  type UpdateServiceNoteInput,
} from "./validators";

type DbClient = SupabaseClient<Database>;

interface RawServiceNoteRow {
  id: string;
  description: string;
  is_completed: boolean;
}

function mapServiceNoteRow(row: RawServiceNoteRow): ServiceNoteItemView {
  return {
    id: row.id,
    description: row.description,
    isCompleted: row.is_completed,
  };
}

export function computeServiceNoteCounts(
  items: readonly ServiceNoteItemView[],
): ServiceNotesCounts {
  let completed = 0;
  let pendingAlert = 0;
  for (const item of items) {
    if (item.isCompleted) {
      completed += 1;
    } else {
      pendingAlert += 1;
    }
  }
  return {
    all: items.length,
    completed,
    pendingAlert,
  };
}

export function filterServiceNoteItems(
  items: readonly ServiceNoteItemView[],
  filter: ServiceNoteFilter,
  search = "",
): ServiceNoteItemView[] {
  const needle = search.trim().toLocaleLowerCase("pt-BR");
  return items.filter((item) => {
    if (!matchesServiceNoteFilter(item, filter)) return false;
    if (!needle) return true;
    return item.description.toLocaleLowerCase("pt-BR").includes(needle);
  });
}

export async function listServiceNotesDashboard(
  supabase: DbClient,
  organizationId: string,
  options?: { filter?: ServiceNoteFilter; search?: string; isAdmin?: boolean },
): Promise<ServiceNotesDashboardData> {
  const { data, error } = await supabase
    .from("service_notes")
    .select("id, description, is_completed")
    .eq("organization_id", organizationId)
    .order("created_at", { ascending: false });

  if (error) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Não foi possível carregar as anotações de serviços.",
    );
  }

  const allItems = (data ?? []).map(mapServiceNoteRow);
  const counts = computeServiceNoteCounts(allItems);
  const items = filterServiceNoteItems(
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
      .eq("receives_service_note_alerts", true);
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

export async function createServiceNote(
  supabase: DbClient,
  ctx: ServerSessionContext,
  input: CreateServiceNoteInput,
): Promise<ServiceNoteItemView> {
  const { data, error } = await supabase
    .from("service_notes")
    .insert({
      organization_id: ctx.organizationId,
      description: input.description,
      is_completed: input.isCompleted,
      created_by: ctx.userId,
      updated_by: ctx.userId,
    })
    .select("id, description, is_completed")
    .single();

  if (error || !data) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Não foi possível salvar a anotação de serviço.",
    );
  }

  return mapServiceNoteRow(data);
}

export async function updateServiceNote(
  supabase: DbClient,
  ctx: ServerSessionContext,
  id: string,
  input: UpdateServiceNoteInput,
): Promise<ServiceNoteItemView> {
  const patch: Database["public"]["Tables"]["service_notes"]["Update"] = {
    updated_by: ctx.userId,
  };
  if (input.description !== undefined) patch.description = input.description;
  if (input.isCompleted !== undefined) patch.is_completed = input.isCompleted;

  const { data, error } = await supabase
    .from("service_notes")
    .update(patch)
    .eq("id", id)
    .eq("organization_id", ctx.organizationId)
    .select("id, description, is_completed")
    .maybeSingle();

  if (error) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Não foi possível atualizar a anotação de serviço.",
    );
  }
  if (!data) {
    throw new AppError("NOT_FOUND", "Anotação de serviço não encontrada.");
  }

  return mapServiceNoteRow(data);
}

export async function deleteServiceNote(
  supabase: DbClient,
  ctx: ServerSessionContext,
  id: string,
): Promise<void> {
  const { data, error } = await supabase
    .from("service_notes")
    .delete()
    .eq("id", id)
    .eq("organization_id", ctx.organizationId)
    .select("id")
    .maybeSingle();

  if (error) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Não foi possível excluir a anotação de serviço.",
    );
  }
  if (!data) {
    throw new AppError("NOT_FOUND", "Anotação de serviço não encontrada.");
  }
}
