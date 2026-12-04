import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { AppError } from "@/lib/errors/app-error";
import { onlyDigits } from "@/lib/format/br";
import {
  isValidUuid,
  type ClientInteractionView,
  type ClientRow,
  type ClientSummaryOption,
  type ClientsListCounts,
  type DuplicateClientMatch,
  type ListClientsFilter,
  type ListClientsResult,
} from "@/lib/crm/types";
import type {
  ValidatedClientInput,
  ValidatedInteractionInput,
} from "@/lib/crm/validators";

const DEFAULT_PAGE_SIZE = 12;
const MAX_PAGE_SIZE = 50;

function sanitizeSearchTerm(raw: string | undefined): string {
  return (raw ?? "")
    .trim()
    .replace(/[%_,()*]/g, " ")
    .replace(/\s+/g, " ")
    .slice(0, 80);
}

function mapClientMutationError(error: {
  code?: string;
  message?: string;
}): AppError {
  if (error.code === "23505") {
    return new AppError(
      "CONFLICT",
      "Já existe um cliente cadastrado com este CPF/CNPJ nesta organização.",
    );
  }
  if (error.code === "42501") {
    return new AppError("FORBIDDEN");
  }
  if (error.code === "23514") {
    return new AppError(
      "VALIDATION_ERROR",
      "Os dados informados violam uma regra cadastral do cliente.",
    );
  }
  return new AppError(
    "INTERNAL_ERROR",
    "Não foi possível salvar os dados do cliente.",
  );
}

export async function getClientsSummaryCounts(
  supabase: SupabaseClient<Database>,
  organizationId: string,
): Promise<ClientsListCounts> {
  const [allRes, activeRes, inactiveRes, pfRes, pjRes] = await Promise.all([
    supabase
      .from("clients")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", organizationId),
    supabase
      .from("clients")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", organizationId)
      .eq("is_active", true),
    supabase
      .from("clients")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", organizationId)
      .eq("is_active", false),
    supabase
      .from("clients")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", organizationId)
      .eq("kind", "pf"),
    supabase
      .from("clients")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", organizationId)
      .eq("kind", "pj"),
  ]);

  return {
    all: allRes.count ?? 0,
    active: activeRes.count ?? 0,
    inactive: inactiveRes.count ?? 0,
    pf: pfRes.count ?? 0,
    pj: pjRes.count ?? 0,
  };
}

export async function listClients(
  supabase: SupabaseClient<Database>,
  organizationId: string,
  filter: ListClientsFilter = {},
): Promise<ListClientsResult> {
  const page = Math.max(1, Math.floor(filter.page ?? 1));
  const pageSize = Math.min(
    MAX_PAGE_SIZE,
    Math.max(1, Math.floor(filter.pageSize ?? DEFAULT_PAGE_SIZE)),
  );
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  let query = supabase
    .from("clients")
    .select("*", { count: "exact" })
    .eq("organization_id", organizationId);

  if (filter.kind === "pf" || filter.kind === "pj") {
    query = query.eq("kind", filter.kind);
  }

  if (filter.status === "active") {
    query = query.eq("is_active", true);
  } else if (filter.status === "inactive") {
    query = query.eq("is_active", false);
  }

  const term = sanitizeSearchTerm(filter.search);
  if (term) {
    const digits = onlyDigits(term);
    const clauses = [
      `display_name.ilike.%${term}%`,
      `legal_name.ilike.%${term}%`,
      `contact_name.ilike.%${term}%`,
      `email.ilike.%${term}%`,
      `city.ilike.%${term}%`,
    ];
    if (digits.length >= 3) {
      clauses.push(`document.ilike.%${digits}%`);
      clauses.push(`whatsapp.ilike.%${digits}%`);
      clauses.push(`business_phone.ilike.%${digits}%`);
    }
    query = query.or(clauses.join(","));
  }

  const [{ data, error, count }, counts] = await Promise.all([
    query
      .order("is_active", { ascending: false })
      .order("display_name", { ascending: true })
      .range(from, to),
    getClientsSummaryCounts(supabase, organizationId),
  ]);

  if (error) {
    if (error.code === "42501") {
      throw new AppError("FORBIDDEN");
    }
    throw new AppError("INTERNAL_ERROR", "Falha ao consultar clientes.");
  }

  const total = count ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return {
    items: data ?? [],
    total,
    page: Math.min(page, totalPages),
    pageSize,
    totalPages,
    counts,
  };
}

/**
 * Contrato reutilizável para módulos dependentes (Agenda SPEC-04, Orçamentos SPEC-06, Notas SPEC-09).
 */
export async function listActiveClientsForSelect(
  supabase: SupabaseClient<Database>,
  organizationId: string,
  search?: string,
  limit = 50,
): Promise<ClientSummaryOption[]> {
  let query = supabase
    .from("clients")
    .select(
      "id, kind, display_name, legal_name, document, contact_name, whatsapp, city, state",
    )
    .eq("organization_id", organizationId)
    .eq("is_active", true);

  const term = sanitizeSearchTerm(search);
  if (term) {
    const digits = onlyDigits(term);
    const filters = [
      `display_name.ilike.%${term}%`,
      `legal_name.ilike.%${term}%`,
      `contact_name.ilike.%${term}%`,
      `document.ilike.%${term}%`,
    ];
    if (digits.length >= 2 && digits !== term) {
      filters.push(`document.ilike.%${digits}%`);
    }
    query = query.or(filters.join(","));
  }

  const { data, error } = await query
    .order("display_name", { ascending: true })
    .limit(Math.min(100, Math.max(1, limit)));

  if (error) {
    if (error.code === "42501") {
      throw new AppError("FORBIDDEN");
    }
    throw new AppError("INTERNAL_ERROR", "Falha ao listar clientes ativos.");
  }

  return (data ?? []) as ClientSummaryOption[];
}

export async function getClientById(
  supabase: SupabaseClient<Database>,
  organizationId: string,
  clientId: string,
): Promise<ClientRow | null> {
  const { data, error } = await supabase
    .from("clients")
    .select("*")
    .eq("organization_id", organizationId)
    .eq("id", clientId)
    .maybeSingle();

  if (error) {
    if (error.code === "42501") {
      throw new AppError("FORBIDDEN");
    }
    throw new AppError("INTERNAL_ERROR", "Falha ao carregar ficha do cliente.");
  }

  return data;
}

export async function findClientByDocument(
  supabase: SupabaseClient<Database>,
  organizationId: string,
  rawDocument: string,
  excludeClientId?: string | null,
): Promise<DuplicateClientMatch | null> {
  const digits = onlyDigits(rawDocument);
  if (digits.length !== 11 && digits.length !== 14) {
    return null;
  }

  let query = supabase
    .from("clients")
    .select("id, display_name, legal_name, is_active")
    .eq("organization_id", organizationId)
    .eq("document", digits);

  if (excludeClientId && isValidUuid(excludeClientId)) {
    query = query.neq("id", excludeClientId.trim());
  }

  const { data, error } = await query.limit(1).maybeSingle();
  if (error || !data) {
    return null;
  }

  return {
    id: data.id,
    displayName: data.display_name,
    legalName: data.legal_name,
    isActive: data.is_active,
  };
}

export async function createClientRecord(
  supabase: SupabaseClient<Database>,
  organizationId: string,
  actorId: string,
  input: ValidatedClientInput,
): Promise<ClientRow> {
  const { data, error } = await supabase
    .from("clients")
    .insert({
      organization_id: organizationId,
      ...input,
      created_by: actorId,
      updated_by: actorId,
    })
    .select("*")
    .single();

  if (error || !data) {
    throw mapClientMutationError(error ?? {});
  }

  return data;
}

export async function updateClientRecord(
  supabase: SupabaseClient<Database>,
  organizationId: string,
  actorId: string,
  clientId: string,
  input: ValidatedClientInput,
): Promise<ClientRow> {
  const { data, error } = await supabase
    .from("clients")
    .update({
      ...input,
      updated_by: actorId,
    })
    .eq("organization_id", organizationId)
    .eq("id", clientId)
    .select("*")
    .maybeSingle();

  if (error) {
    throw mapClientMutationError(error);
  }
  if (!data) {
    throw new AppError("NOT_FOUND", "Cliente não encontrado.");
  }

  return data;
}

export async function setClientActiveStatus(
  supabase: SupabaseClient<Database>,
  organizationId: string,
  actorId: string,
  clientId: string,
  isActive: boolean,
): Promise<ClientRow> {
  const { data, error } = await supabase
    .from("clients")
    .update({
      is_active: isActive,
      updated_by: actorId,
    })
    .eq("organization_id", organizationId)
    .eq("id", clientId)
    .select("*")
    .maybeSingle();

  if (error) {
    throw mapClientMutationError(error);
  }
  if (!data) {
    throw new AppError("NOT_FOUND", "Cliente não encontrado.");
  }

  return data;
}

export async function listClientInteractions(
  supabase: SupabaseClient<Database>,
  organizationId: string,
  clientId: string,
): Promise<ClientInteractionView[]> {
  const { data, error } = await supabase
    .from("client_interactions")
    .select("*")
    .eq("organization_id", organizationId)
    .eq("client_id", clientId)
    .order("occurred_at", { ascending: false })
    .order("created_at", { ascending: false });

  if (error) {
    if (error.code === "42501") {
      throw new AppError("FORBIDDEN");
    }
    throw new AppError(
      "INTERNAL_ERROR",
      "Falha ao carregar histórico de interações.",
    );
  }

  const rows = data ?? [];
  const actorIds = Array.from(
    new Set(rows.map((r) => r.actor_id).filter((id): id is string => Boolean(id))),
  );

  const actorMap = new Map<string, string>();
  if (actorIds.length > 0) {
    const { data: names } = await supabase.rpc("get_crm_member_names", {
      p_user_ids: actorIds,
    });
    for (const item of names ?? []) {
      actorMap.set(item.user_id, item.name);
    }
  }

  return rows.map((row) => ({
    ...row,
    actor_name: row.actor_id ? (actorMap.get(row.actor_id) ?? null) : null,
  }));
}

export async function createManualClientInteraction(
  supabase: SupabaseClient<Database>,
  organizationId: string,
  actorId: string,
  clientId: string,
  input: ValidatedInteractionInput,
): Promise<ClientInteractionView> {
  const { data, error } = await supabase
    .from("client_interactions")
    .insert({
      organization_id: organizationId,
      client_id: clientId,
      actor_id: actorId,
      kind: input.kind,
      origin: "manual",
      occurred_at: input.occurred_at,
      description: input.description,
      outcome: input.outcome,
      next_contact_at: input.next_contact_at,
      external_message_id: null,
    })
    .select("*")
    .single();

  if (error || !data) {
    if (error?.code === "42501") {
      throw new AppError("FORBIDDEN");
    }
    if (error?.code === "23503") {
      throw new AppError("NOT_FOUND", "Cliente não encontrado.");
    }
    throw new AppError(
      "INTERNAL_ERROR",
      "Não foi possível registrar a interação do cliente.",
    );
  }

  const { data: names } = await supabase.rpc("get_crm_member_names", {
    p_user_ids: [actorId],
  });
  const actorName = names?.[0]?.name ?? null;

  // SPEC-07: Próximo contato do CRM gera lembrete obrigatório automático
  if (data.next_contact_at) {
    try {
      const { data: cli } = await supabase
        .from("clients")
        .select("display_name")
        .eq("id", clientId)
        .eq("organization_id", organizationId)
        .maybeSingle();
      await supabase.rpc("sync_system_reminders_for_source", {
        p_source_type: "crm_next_contact",
        p_source_id: data.id,
        p_owner_user_ids: [actorId],
        p_client_id: clientId,
        p_title: `Retornar contato: ${cli?.display_name ?? "Cliente"}`,
        p_description: data.description.slice(0, 300),
        p_due_at: data.next_contact_at,
        p_active: true,
      });
    } catch {
      // Não falha o registro de interação se lembretes ainda não estiverem em mock
    }
  }

  return {
    ...data,
    actor_name: actorName,
  };
}

/**
 * Contrato preparado para mensagens WhatsApp enviadas automaticamente pelo sistema (SPEC-08),
 * garantindo idempotência estrita via `external_message_id` por organização.
 * Não executa envio externo nesta SPEC-03.
 */
export async function recordSystemWhatsappInteractionIdempotent(
  supabase: SupabaseClient<Database>,
  params: {
    organizationId: string;
    clientId: string;
    actorId?: string | null;
    occurredAt?: string;
    description: string;
    outcome: string;
    externalMessageId: string;
  },
): Promise<{ deduplicated: boolean; id: string | null }> {
  const externalId = params.externalMessageId.trim();
  if (!externalId) {
    throw new AppError(
      "VALIDATION_ERROR",
      "externalMessageId é obrigatório para registro automático sem duplicidade.",
    );
  }

  const { data, error } = await supabase
    .from("client_interactions")
    .insert({
      organization_id: params.organizationId,
      client_id: params.clientId,
      actor_id: params.actorId ?? null,
      kind: "whatsapp",
      origin: "system",
      occurred_at: params.occurredAt ?? new Date().toISOString(),
      description: params.description.trim(),
      outcome: params.outcome.trim(),
      next_contact_at: null,
      external_message_id: externalId,
    })
    .select("id")
    .single();

  if (error) {
    if (error.code === "23505") {
      return { deduplicated: true, id: null };
    }
    throw new AppError(
      "INTERNAL_ERROR",
      "Falha ao registrar interação automática do sistema.",
    );
  }

  return { deduplicated: false, id: data?.id ?? null };
}

