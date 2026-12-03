import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import type { ServerSessionContext } from "@/lib/auth/server-context";
import { hasModulePermission } from "@/lib/auth/guards";
import { AppError } from "@/lib/errors/app-error";
import { isValidUuid } from "@/lib/crm/types";
import type {
  ClientNoteSource,
  ClientNoteView,
  NotasDashboardData,
} from "./types";
import {
  validateCreateNoteInput,
  validateUpdateNoteInput,
} from "./validators";

type DbClient = SupabaseClient<Database>;

export async function listClientNotes(
  supabase: DbClient,
  ctx: ServerSessionContext,
  filters?: {
    clientId?: string;
    source?: ClientNoteSource | "all";
    search?: string;
  },
): Promise<NotasDashboardData> {
  const scopedClientId =
    filters?.clientId && filters.clientId !== "all"
      ? filters.clientId.trim()
      : undefined;

  if (scopedClientId && !isValidUuid(scopedClientId)) {
    return {
      notes: [],
      counts: { total: 0, web: 0, whatsapp: 0 },
    };
  }

  let query = supabase
    .from("client_notes")
    .select(
      "id, client_id, author_id, source, title, transcription_text, summary_text, created_at, updated_at",
    )
    .eq("organization_id", ctx.organizationId);

  if (scopedClientId) {
    query = query.eq("client_id", scopedClientId);
  }

  const { data: rows, error } = await query
    .order("created_at", { ascending: false })
    .limit(150);

  if (error) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Não foi possível carregar as notas de clientes.",
    );
  }

  const noteRows = rows ?? [];
  const clientIds = Array.from(new Set(noteRows.map((r) => r.client_id)));
  const authorIds = Array.from(new Set(noteRows.map((r) => r.author_id)));

  const [clientsRes, profilesRes] = await Promise.all([
    clientIds.length > 0
      ? supabase
          .from("clients")
          .select("id, display_name")
          .eq("organization_id", ctx.organizationId)
          .in("id", clientIds)
      : Promise.resolve({ data: [], error: null }),
    authorIds.length > 0
      ? supabase
          .from("profiles")
          .select("user_id, name")
          .eq("organization_id", ctx.organizationId)
          .in("user_id", authorIds)
      : Promise.resolve({ data: [], error: null }),
  ]);

  const clientMap = new Map(
    (clientsRes.data ?? []).map((c) => [c.id, c.display_name]),
  );
  const authorMap = new Map(
    (profilesRes.data ?? []).map((p) => [p.user_id, p.name]),
  );

  const allMapped: ClientNoteView[] = noteRows.map((r) => ({
    id: r.id,
    clientId: r.client_id,
    clientName: clientMap.get(r.client_id) ?? "Cliente",
    authorId: r.author_id,
    authorName: authorMap.get(r.author_id) ?? "Equipe",
    source: r.source,
    title: r.title,
    transcriptionText: r.transcription_text,
    summaryText: r.summary_text,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));

  const searchLower = filters?.search?.trim().toLowerCase() ?? "";
  const filtered = allMapped.filter((note) => {
    if (filters?.clientId && filters.clientId !== "all") {
      if (note.clientId !== filters.clientId) return false;
    }
    if (filters?.source && filters.source !== "all") {
      if (note.source !== filters.source) return false;
    }
    if (searchLower) {
      const hay =
        `${note.title} ${note.clientName} ${note.summaryText} ${note.transcriptionText} ${note.authorName}`.toLowerCase();
      if (!hay.includes(searchLower)) return false;
    }
    return true;
  });

  return {
    notes: filtered,
    counts: {
      total: allMapped.length,
      web: allMapped.filter((n) => n.source === "web").length,
      whatsapp: allMapped.filter((n) => n.source === "whatsapp").length,
    },
  };
}

export async function listClientNotesForClientTab(
  supabase: DbClient,
  ctx: ServerSessionContext,
  clientId: string,
): Promise<ClientNoteView[]> {
  if (
    !hasModulePermission(ctx, "notas", "view") ||
    !hasModulePermission(ctx, "crm", "view")
  ) {
    return [];
  }

  const data = await listClientNotes(supabase, ctx, { clientId });
  return data.notes;
}

export async function createClientNote(
  supabase: DbClient,
  ctx: ServerSessionContext,
  rawInput: unknown,
): Promise<ClientNoteView> {
  const input = validateCreateNoteInput(rawInput);

  const { data: client, error: clientErr } = await supabase
    .from("clients")
    .select("id, display_name")
    .eq("id", input.clientId)
    .eq("organization_id", ctx.organizationId)
    .maybeSingle();

  if (clientErr || !client) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Cliente obrigatório não encontrado na organização.",
    );
  }

  const { data: inserted, error: insertErr } = await supabase
    .from("client_notes")
    .insert({
      organization_id: ctx.organizationId,
      client_id: client.id,
      author_id: ctx.userId,
      source: input.source,
      title: input.title,
      transcription_text: input.transcriptionText,
      summary_text: input.summaryText,
    })
    .select(
      "id, client_id, author_id, source, title, transcription_text, summary_text, created_at, updated_at",
    )
    .single();

  if (insertErr || !inserted) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Não foi possível salvar a nota do cliente.",
    );
  }

  await supabase.from("audit_events").insert({
    organization_id: ctx.organizationId,
    actor_id: ctx.userId,
    action: "client_note.created",
    entity_type: "client_notes",
    entity_id: inserted.id,
    metadata_sanitized: {
      client_id: client.id,
      source: inserted.source,
      has_summary: Boolean(inserted.summary_text),
    },
  });

  return {
    id: inserted.id,
    clientId: inserted.client_id,
    clientName: client.display_name,
    authorId: inserted.author_id,
    authorName: ctx.name,
    source: inserted.source,
    title: inserted.title,
    transcriptionText: inserted.transcription_text,
    summaryText: inserted.summary_text,
    createdAt: inserted.created_at,
    updatedAt: inserted.updated_at,
  };
}

export async function updateClientNote(
  supabase: DbClient,
  ctx: ServerSessionContext,
  noteId: string,
  rawInput: unknown,
): Promise<ClientNoteView> {
  const input = validateUpdateNoteInput(rawInput);

  if (input.clientId !== undefined) {
    const { data: targetClient } = await supabase
      .from("clients")
      .select("id")
      .eq("id", input.clientId)
      .eq("organization_id", ctx.organizationId)
      .maybeSingle();
    if (!targetClient) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Cliente selecionado não encontrado na organização.",
      );
    }
  }

  const patch: Database["public"]["Tables"]["client_notes"]["Update"] = {};
  if (input.clientId !== undefined) patch.client_id = input.clientId;
  if (input.title !== undefined) patch.title = input.title;
  if (input.transcriptionText !== undefined) {
    patch.transcription_text = input.transcriptionText;
  }
  if (input.summaryText !== undefined) patch.summary_text = input.summaryText;

  const { data: updated, error } = await supabase
    .from("client_notes")
    .update(patch)
    .eq("id", noteId)
    .eq("organization_id", ctx.organizationId)
    .select(
      "id, client_id, author_id, source, title, transcription_text, summary_text, created_at, updated_at",
    )
    .maybeSingle();

  if (error || !updated) {
    throw new AppError(
      "NOT_FOUND",
      "Nota não encontrada ou sem permissão para edição.",
    );
  }

  const [{ data: client }, { data: author }] = await Promise.all([
    supabase
      .from("clients")
      .select("display_name")
      .eq("id", updated.client_id)
      .maybeSingle(),
    supabase
      .from("profiles")
      .select("name")
      .eq("user_id", updated.author_id)
      .maybeSingle(),
  ]);

  await supabase.from("audit_events").insert({
    organization_id: ctx.organizationId,
    actor_id: ctx.userId,
    action: "client_note.updated",
    entity_type: "client_notes",
    entity_id: updated.id,
    metadata_sanitized: { client_id: updated.client_id },
  });

  return {
    id: updated.id,
    clientId: updated.client_id,
    clientName: client?.display_name ?? "Cliente",
    authorId: updated.author_id,
    authorName: author?.name ?? "Equipe",
    source: updated.source,
    title: updated.title,
    transcriptionText: updated.transcription_text,
    summaryText: updated.summary_text,
    createdAt: updated.created_at,
    updatedAt: updated.updated_at,
  };
}

export async function deleteClientNote(
  supabase: DbClient,
  ctx: ServerSessionContext,
  noteId: string,
): Promise<void> {
  const { data: existing } = await supabase
    .from("client_notes")
    .select("id")
    .eq("id", noteId)
    .eq("organization_id", ctx.organizationId)
    .maybeSingle();

  if (!existing) {
    throw new AppError(
      "NOT_FOUND",
      "Nota não encontrada ou sem permissão para exclusão.",
    );
  }

  const { error } = await supabase
    .from("client_notes")
    .delete()
    .eq("id", noteId)
    .eq("organization_id", ctx.organizationId);

  if (error) {
    throw new AppError("INTERNAL_ERROR", "Não foi possível excluir a nota.");
  }

  await supabase.from("audit_events").insert({
    organization_id: ctx.organizationId,
    actor_id: ctx.userId,
    action: "client_note.deleted",
    entity_type: "client_notes",
    entity_id: noteId,
    metadata_sanitized: {},
  });
}
