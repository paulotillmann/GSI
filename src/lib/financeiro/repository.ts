import crypto from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { AppError } from "@/lib/errors/app-error";
import { isValidUuid } from "@/lib/crm/types";
import {
  buildCategoryBreakdown,
  buildMonthlyCashflowSeries,
  calculateMonthlySummary,
} from "@/lib/financeiro/aggregation";
import {
  FINANCIAL_RECEIPTS_BUCKET,
  type AllowedReceiptContentType,
  type CashMovementView,
  type FinanceiroDashboardData,
  type FinanceiroListFilter,
  type FinancialCategoryView,
  type FinancialMovementType,
  type MovementAttachmentView,
} from "@/lib/financeiro/types";
import {
  FinanceiroValidationError,
  getCurrentSaoPauloMonthKey,
  getMonthBoundsSaoPaulo,
  getSaoPauloDateKeyFromIso,
  isValidMonthKey,
  validateAttachmentFileMetadata,
  type ValidatedCancelMovementInput,
  type ValidatedCashMovementInput,
  type ValidatedFinancialCategoryInput,
} from "@/lib/financeiro/validators";

type DbClient = SupabaseClient<Database>;
type CategoryRow = Database["public"]["Tables"]["financial_categories"]["Row"];
type MovementRow = Database["public"]["Tables"]["cash_movements"]["Row"];
type AttachmentRow = Database["public"]["Tables"]["movement_attachments"]["Row"];

function mapCategoryRow(
  row: CategoryRow,
  movementsCount?: number,
): FinancialCategoryView {
  return {
    id: row.id,
    organizationId: row.organization_id,
    name: row.name,
    movementType: row.movement_type,
    isSystemDefault: row.is_system_default,
    isActive: row.is_active,
    movementsCount,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapAttachmentRow(row: AttachmentRow): MovementAttachmentView {
  return {
    id: row.id,
    movementId: row.movement_id,
    fileName: row.file_name,
    contentType: row.content_type as AllowedReceiptContentType,
    fileSizeBytes: Number(row.file_size_bytes ?? 0),
    createdAt: row.created_at,
  };
}

function mapMovementRow(
  row: MovementRow,
  categoriesMap: Map<string, FinancialCategoryView>,
  memberNamesMap: Map<string, string>,
  attachmentsMap: Map<string, MovementAttachmentView[]>,
): CashMovementView {
  const cat = categoriesMap.get(row.category_id);
  return {
    id: row.id,
    organizationId: row.organization_id,
    movementType: row.movement_type,
    categoryId: row.category_id,
    categoryName: cat?.name ?? "Categoria removida",
    categoryIsActive: cat ? cat.isActive : false,
    effectiveAt: row.effective_at,
    effectiveDateKey: getSaoPauloDateKeyFromIso(row.effective_at),
    description: row.description,
    amount: Number(row.amount),
    method: row.method,
    sourceType: row.source_type,
    sourceId: row.source_id,
    status: row.status,
    cancelledAt: row.cancelled_at,
    cancelledBy: row.cancelled_by,
    cancelledByName: row.cancelled_by
      ? (memberNamesMap.get(row.cancelled_by) ?? null)
      : null,
    cancelReason: row.cancel_reason,
    createdBy: row.created_by,
    createdByName: row.created_by
      ? (memberNamesMap.get(row.created_by) ?? null)
      : null,
    attachments: attachmentsMap.get(row.id) ?? [],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapCategoryMutationError(error: {
  code?: string;
  message?: string;
}): AppError {
  if (error.code === "23505") {
    return new FinanceiroValidationError({
      name: "Já existe uma categoria com este nome para este tipo de movimentação.",
    });
  }
  if (error.code === "23503") {
    return new AppError(
      "CONFLICT",
      "Esta categoria possui lançamentos vinculados e não pode ser excluída. Utilize a opção Inativar.",
    );
  }
  if (error.code === "42501") {
    return new AppError("FORBIDDEN");
  }
  return new AppError(
    "INTERNAL_ERROR",
    "Não foi possível salvar a categoria financeira.",
  );
}

function mapMovementMutationError(error: {
  code?: string;
  message?: string;
}): AppError {
  if (error.code === "23505") {
    return new AppError(
      "CONFLICT",
      "Já existe um lançamento registrado para esta mesma origem de baixa.",
    );
  }
  if (error.code === "23503") {
    return new FinanceiroValidationError({
      categoryId:
        "A categoria selecionada não pertence à organização ou não corresponde ao tipo (Receita/Despesa).",
    });
  }
  if (error.code === "23514") {
    return new FinanceiroValidationError({
      amount: "Verifique valor (> 0), status e motivo de cancelamento/estorno.",
    });
  }
  if (error.code === "42501") {
    return new AppError("FORBIDDEN");
  }
  if (error.code === "P0001" && error.message) {
    return new AppError("CONFLICT", error.message);
  }
  return new AppError(
    "INTERNAL_ERROR",
    "Não foi possível salvar o lançamento financeiro.",
  );
}

export async function listFinancialCategories(
  supabase: DbClient,
  organizationId: string,
  options?: {
    movementType?: FinancialMovementType;
    activeOnly?: boolean;
    withCounts?: boolean;
  },
): Promise<FinancialCategoryView[]> {
  let query = supabase
    .from("financial_categories")
    .select("*")
    .eq("organization_id", organizationId);

  if (options?.movementType) {
    query = query.eq("movement_type", options.movementType);
  }
  if (options?.activeOnly) {
    query = query.eq("is_active", true);
  }

  const { data, error } = await query
    .order("movement_type", { ascending: false })
    .order("is_active", { ascending: false })
    .order("name", { ascending: true });

  if (error) {
    if (error.code === "42501") {
      throw new AppError("FORBIDDEN");
    }
    throw new AppError(
      "INTERNAL_ERROR",
      "Falha ao listar categorias financeiras.",
    );
  }

  const rows = data ?? [];
  if (!options?.withCounts || rows.length === 0) {
    return rows.map((row) => mapCategoryRow(row));
  }

  const { data: movementRefs } = await supabase
    .from("cash_movements")
    .select("category_id")
    .eq("organization_id", organizationId);

  const countMap = new Map<string, number>();
  for (const ref of movementRefs ?? []) {
    countMap.set(ref.category_id, (countMap.get(ref.category_id) ?? 0) + 1);
  }

  return rows.map((row) => mapCategoryRow(row, countMap.get(row.id) ?? 0));
}

export async function createFinancialCategory(
  supabase: DbClient,
  organizationId: string,
  actorId: string,
  input: ValidatedFinancialCategoryInput,
): Promise<FinancialCategoryView> {
  const { data, error } = await supabase
    .from("financial_categories")
    .insert({
      organization_id: organizationId,
      name: input.name,
      movement_type: input.movement_type,
      is_system_default: false,
      is_active: input.is_active,
      created_by: actorId,
      updated_by: actorId,
    })
    .select("*")
    .single();

  if (error || !data) {
    throw mapCategoryMutationError(error ?? {});
  }

  return mapCategoryRow(data, 0);
}

export async function updateFinancialCategory(
  supabase: DbClient,
  organizationId: string,
  actorId: string,
  categoryId: string,
  patch: { name?: string; isActive?: boolean },
): Promise<FinancialCategoryView> {
  const updatePayload: Database["public"]["Tables"]["financial_categories"]["Update"] =
    {
      updated_by: actorId,
    };

  if (patch.name !== undefined) {
    const trimmed = patch.name.trim();
    if (trimmed.length < 2) {
      throw new FinanceiroValidationError({
        name: "Informe o nome da categoria (mínimo 2 caracteres).",
      });
    }
    if (trimmed.length > 80) {
      throw new FinanceiroValidationError({
        name: "O nome da categoria pode ter no máximo 80 caracteres.",
      });
    }
    updatePayload.name = trimmed;
  }

  if (patch.isActive !== undefined) {
    updatePayload.is_active = patch.isActive;
  }

  const { data, error } = await supabase
    .from("financial_categories")
    .update(updatePayload)
    .eq("organization_id", organizationId)
    .eq("id", categoryId)
    .select("*")
    .maybeSingle();

  if (error) {
    throw mapCategoryMutationError(error);
  }
  if (!data) {
    throw new AppError("NOT_FOUND", "Categoria financeira não encontrada.");
  }

  return mapCategoryRow(data);
}

export async function deleteFinancialCategorySafe(
  supabase: DbClient,
  organizationId: string,
  categoryId: string,
): Promise<void> {
  const { data: existing, error: fetchErr } = await supabase
    .from("financial_categories")
    .select("id, is_system_default")
    .eq("organization_id", organizationId)
    .eq("id", categoryId)
    .maybeSingle();

  if (fetchErr) {
    if (fetchErr.code === "42501") throw new AppError("FORBIDDEN");
    throw new AppError("INTERNAL_ERROR", "Falha ao consultar categoria.");
  }
  if (!existing) {
    throw new AppError("NOT_FOUND", "Categoria financeira não encontrada.");
  }
  if (existing.is_system_default) {
    throw new AppError(
      "CONFLICT",
      "Categorias padrão do sistema não podem ser excluídas. Você pode renomeá-las ou inativá-las.",
    );
  }

  const { count } = await supabase
    .from("cash_movements")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", organizationId)
    .eq("category_id", categoryId);

  if ((count ?? 0) > 0) {
    throw new AppError(
      "CONFLICT",
      "Esta categoria possui lançamentos vinculados e não pode ser excluída. Utilize a opção Inativar.",
    );
  }

  const { error } = await supabase
    .from("financial_categories")
    .delete()
    .eq("organization_id", organizationId)
    .eq("id", categoryId);

  if (error) {
    throw mapCategoryMutationError(error);
  }
}

async function ensureCompatibleCategory(
  supabase: DbClient,
  organizationId: string,
  categoryId: string,
  movementType: FinancialMovementType,
  allowInactiveCategoryId?: string,
): Promise<CategoryRow> {
  const { data, error } = await supabase
    .from("financial_categories")
    .select("*")
    .eq("organization_id", organizationId)
    .eq("id", categoryId)
    .maybeSingle();

  if (error) {
    if (error.code === "42501") throw new AppError("FORBIDDEN");
    throw new AppError(
      "INTERNAL_ERROR",
      "Falha ao validar categoria financeira.",
    );
  }

  if (!data) {
    throw new FinanceiroValidationError({
      categoryId: "Categoria financeira não encontrada nesta organização.",
    });
  }

  if (data.movement_type !== movementType) {
    throw new FinanceiroValidationError({
      categoryId:
        movementType === "receita"
          ? "Selecione uma categoria do tipo Receita."
          : "Selecione uma categoria do tipo Despesa.",
    });
  }

  if (!data.is_active && data.id !== allowInactiveCategoryId) {
    throw new FinanceiroValidationError({
      categoryId:
        "Esta categoria está inativa. Selecione uma categoria ativa ou reative-a.",
    });
  }

  return data;
}

export async function getFinanceiroDashboardData(
  supabase: DbClient,
  organizationId: string,
  filter: FinanceiroListFilter = {},
): Promise<FinanceiroDashboardData> {
  const isAll = filter.month === "all";
  const monthKey = isAll
    ? "all"
    : isValidMonthKey(filter.month)
    ? filter.month
    : getCurrentSaoPauloMonthKey();
  const bounds = isAll ? null : getMonthBoundsSaoPaulo(monthKey);

  let movementsQuery = supabase
    .from("cash_movements")
    .select("*")
    .eq("organization_id", organizationId);

  if (bounds) {
    movementsQuery = movementsQuery
      .gte("effective_at", bounds.startIso)
      .lt("effective_at", bounds.nextMonthStartIso);
  }

  const [categories, movementsRes] = await Promise.all([
    listFinancialCategories(supabase, organizationId, { withCounts: true }),
    movementsQuery
      .order("effective_at", { ascending: false })
      .order("created_at", { ascending: false }),
  ]);

  if (movementsRes.error) {
    if (movementsRes.error.code === "42501") {
      throw new AppError("FORBIDDEN");
    }
    throw new AppError(
      "INTERNAL_ERROR",
      "Falha ao carregar movimentações financeiras do mês.",
    );
  }

  const rawMovements = movementsRes.data ?? [];
  const movementIds = rawMovements.map((m) => m.id);
  const memberIds = Array.from(
    new Set(
      rawMovements
        .flatMap((m) => [m.created_by, m.cancelled_by])
        .filter((id): id is string => Boolean(id)),
    ),
  );

  const [attachmentsRes, membersRes] = await Promise.all([
    movementIds.length > 0
      ? supabase
          .from("movement_attachments")
          .select("*")
          .eq("organization_id", organizationId)
          .in("movement_id", movementIds)
          .order("created_at", { ascending: false })
      : Promise.resolve({ data: [] as AttachmentRow[], error: null }),
    memberIds.length > 0
      ? supabase.rpc("get_financeiro_member_names", { p_user_ids: memberIds })
      : Promise.resolve({
          data: [] as { user_id: string; name: string }[],
          error: null,
        }),
  ]);

  const categoriesMap = new Map(categories.map((c) => [c.id, c]));
  const memberNamesMap = new Map(
    (membersRes.data ?? []).map((m) => [m.user_id, m.name]),
  );
  const attachmentsMap = new Map<string, MovementAttachmentView[]>();

  for (const att of attachmentsRes.data ?? []) {
    const mapped = mapAttachmentRow(att);
    const list = attachmentsMap.get(att.movement_id) ?? [];
    list.push(mapped);
    attachmentsMap.set(att.movement_id, list);
  }

  const allMonthMovements = rawMovements.map((row) =>
    mapMovementRow(row, categoriesMap, memberNamesMap, attachmentsMap),
  );

  // KPIs, gráfico e breakdown SEMPRE refletem exclusivamente o REALIZADO do mês selecionado
  const summary = calculateMonthlySummary(monthKey, allMonthMovements);
  const cashflowSeries = buildMonthlyCashflowSeries(
    monthKey,
    allMonthMovements,
  );
  const categoryBreakdown = buildCategoryBreakdown(allMonthMovements);

  // Filtros aplicados apenas sobre a tabela de lançamentos do mês
  const statusFilter = filter.status ?? "realizado";
  const searchLower = (filter.search ?? "").trim().toLowerCase();

  const filteredMovements = allMonthMovements.filter((mov) => {
    if (statusFilter === "realizado" && mov.status !== "realizado") {
      return false;
    }
    if (statusFilter === "cancelled" && mov.status === "realizado") {
      return false;
    }
    if (
      filter.movementType &&
      filter.movementType !== "all" &&
      mov.movementType !== filter.movementType
    ) {
      return false;
    }
    if (
      filter.categoryId &&
      filter.categoryId !== "all" &&
      isValidUuid(filter.categoryId) &&
      mov.categoryId !== filter.categoryId
    ) {
      return false;
    }
    if (
      filter.method &&
      filter.method !== "all" &&
      mov.method !== filter.method
    ) {
      return false;
    }
    if (searchLower) {
      const hay =
        `${mov.description} ${mov.categoryName} ${mov.method} ${mov.cancelReason ?? ""} ${mov.createdByName ?? ""}`.toLowerCase();
      if (!hay.includes(searchLower)) return false;
    }
    return true;
  });

  const counts = {
    all: allMonthMovements.length,
    realizado: summary.realizadosCount,
    cancelled: summary.cancelledOrReversedCount,
    receita: summary.receitasCount,
    despesa: summary.despesasCount,
  };

  return {
    monthKey: bounds?.monthKey ?? "all",
    monthLabel: bounds?.monthLabel ?? "Todos os períodos",
    summary,
    cashflowSeries,
    categoryBreakdown,
    movements: filteredMovements,
    categories,
    counts,
  };
}

export async function createCashMovement(
  supabase: DbClient,
  organizationId: string,
  actorId: string,
  input: ValidatedCashMovementInput,
): Promise<CashMovementView> {
  const category = await ensureCompatibleCategory(
    supabase,
    organizationId,
    input.category_id,
    input.movement_type,
  );

  const { data, error } = await supabase
    .from("cash_movements")
    .insert({
      organization_id: organizationId,
      movement_type: input.movement_type,
      category_id: input.category_id,
      effective_at: input.effective_at,
      description: input.description,
      amount: input.amount,
      method: input.method,
      source_type: "manual",
      source_id: null,
      status: "realizado",
      created_by: actorId,
      updated_by: actorId,
    })
    .select("*")
    .single();

  if (error || !data) {
    throw mapMovementMutationError(error ?? {});
  }

  const catMap = new Map<string, FinancialCategoryView>([
    [category.id, mapCategoryRow(category)],
  ]);
  return mapMovementRow(data, catMap, new Map(), new Map());
}

export async function updateCashMovement(
  supabase: DbClient,
  organizationId: string,
  actorId: string,
  movementId: string,
  input: ValidatedCashMovementInput,
): Promise<CashMovementView> {
  const { data: existing, error: fetchErr } = await supabase
    .from("cash_movements")
    .select("*")
    .eq("organization_id", organizationId)
    .eq("id", movementId)
    .maybeSingle();

  if (fetchErr) {
    if (fetchErr.code === "42501") throw new AppError("FORBIDDEN");
    throw new AppError("INTERNAL_ERROR", "Falha ao carregar lançamento.");
  }
  if (!existing) {
    throw new AppError("NOT_FOUND", "Lançamento financeiro não encontrado.");
  }
  if (existing.status !== "realizado") {
    throw new AppError(
      "CONFLICT",
      "Lançamentos cancelados ou estornados não podem ser editados.",
    );
  }
  if (existing.source_type === "settlement") {
    throw new AppError(
      "CONFLICT",
      "Lançamentos gerados por baixa não podem ser editados manualmente.",
    );
  }

  const category = await ensureCompatibleCategory(
    supabase,
    organizationId,
    input.category_id,
    input.movement_type,
    existing.category_id,
  );

  const { data, error } = await supabase
    .from("cash_movements")
    .update({
      movement_type: input.movement_type,
      category_id: input.category_id,
      effective_at: input.effective_at,
      description: input.description,
      amount: input.amount,
      method: input.method,
      updated_by: actorId,
    })
    .eq("organization_id", organizationId)
    .eq("id", movementId)
    .eq("status", "realizado")
    .select("*")
    .maybeSingle();

  if (error) {
    throw mapMovementMutationError(error);
  }
  if (!data) {
    throw new AppError("NOT_FOUND", "Lançamento financeiro não encontrado.");
  }

  const { data: attRows } = await supabase
    .from("movement_attachments")
    .select("*")
    .eq("organization_id", organizationId)
    .eq("movement_id", movementId)
    .order("created_at", { ascending: false });

  const attMap = new Map<string, MovementAttachmentView[]>([
    [movementId, (attRows ?? []).map(mapAttachmentRow)],
  ]);
  const catMap = new Map<string, FinancialCategoryView>([
    [category.id, mapCategoryRow(category)],
  ]);

  return mapMovementRow(data, catMap, new Map(), attMap);
}

/**
 * Cancelamento ou estorno rastreável (sem exclusão física invisível).
 * Exige motivo obrigatório e preserva os dados originais + histórico auditável.
 */
export async function cancelOrReverseCashMovement(
  supabase: DbClient,
  organizationId: string,
  actorId: string,
  movementId: string,
  input: ValidatedCancelMovementInput,
): Promise<CashMovementView> {
  const { data: existing, error: fetchErr } = await supabase
    .from("cash_movements")
    .select("*")
    .eq("organization_id", organizationId)
    .eq("id", movementId)
    .maybeSingle();

  if (fetchErr) {
    if (fetchErr.code === "42501") throw new AppError("FORBIDDEN");
    throw new AppError("INTERNAL_ERROR", "Falha ao carregar lançamento.");
  }
  if (!existing) {
    throw new AppError("NOT_FOUND", "Lançamento financeiro não encontrado.");
  }
  if (existing.status !== "realizado") {
    throw new AppError(
      "CONFLICT",
      "Este lançamento já foi cancelado ou estornado anteriormente.",
    );
  }
  if (existing.source_type === "settlement") {
    throw new AppError(
      "CONFLICT",
      "Lançamentos gerados por baixa devem ser estornados pela própria baixa em Contas a Pagar ou Contas a Receber.",
    );
  }

  const { data, error } = await supabase
    .from("cash_movements")
    .update({
      status: input.status,
      cancelled_at: new Date().toISOString(),
      cancelled_by: actorId,
      cancel_reason: input.cancelReason,
      updated_by: actorId,
    })
    .eq("organization_id", organizationId)
    .eq("id", movementId)
    .eq("status", "realizado")
    .select("*")
    .maybeSingle();

  if (error) {
    throw mapMovementMutationError(error);
  }
  if (!data) {
    throw new AppError(
      "CONFLICT",
      "Não foi possível concluir o cancelamento/estorno do lançamento.",
    );
  }

  const { data: catRow } = await supabase
    .from("financial_categories")
    .select("*")
    .eq("organization_id", organizationId)
    .eq("id", data.category_id)
    .maybeSingle();

  const catMap = new Map<string, FinancialCategoryView>();
  if (catRow) catMap.set(catRow.id, mapCategoryRow(catRow));

  return mapMovementRow(data, catMap, new Map(), new Map());
}

export async function uploadMovementAttachment(
  supabase: DbClient,
  organizationId: string,
  actorId: string,
  movementId: string,
  file: {
    name: string;
    type: string;
    size: number;
    buffer: Uint8Array;
  },
): Promise<MovementAttachmentView> {
  const meta = validateAttachmentFileMetadata(file);

  const { data: movement, error: movErr } = await supabase
    .from("cash_movements")
    .select("id, status")
    .eq("organization_id", organizationId)
    .eq("id", movementId)
    .maybeSingle();

  if (movErr) {
    if (movErr.code === "42501") throw new AppError("FORBIDDEN");
    throw new AppError("INTERNAL_ERROR", "Falha ao validar lançamento.");
  }
  if (!movement) {
    throw new AppError("NOT_FOUND", "Lançamento financeiro não encontrado.");
  }
  if (movement.status !== "realizado") {
    throw new AppError(
      "CONFLICT",
      "Não é possível anexar comprovantes a lançamentos cancelados ou estornados.",
    );
  }

  const attachmentId = crypto.randomUUID();
  const privateStoragePath = `${organizationId}/${movementId}/${attachmentId}_${meta.safeStorageFileName}`;

  const { error: uploadErr } = await supabase.storage
    .from(FINANCIAL_RECEIPTS_BUCKET)
    .upload(privateStoragePath, file.buffer, {
      contentType: meta.contentType,
      upsert: false,
    });

  if (uploadErr) {
    const statusCode = (uploadErr as { statusCode?: string | number }).statusCode;
    if (statusCode === 403 || statusCode === "403") {
      throw new AppError("FORBIDDEN");
    }
    throw new AppError(
      "INTERNAL_ERROR",
      "Não foi possível enviar o comprovante ao armazenamento privado.",
    );
  }

  const { data: inserted, error: insertErr } = await supabase
    .from("movement_attachments")
    .insert({
      id: attachmentId,
      organization_id: organizationId,
      movement_id: movementId,
      private_storage_path: privateStoragePath,
      file_name: meta.fileName,
      content_type: meta.contentType,
      file_size_bytes: meta.fileSizeBytes,
      uploaded_by: actorId,
    })
    .select("*")
    .single();

  if (insertErr || !inserted) {
    // Rollback compensatório no Storage para não deixar objeto órfão
    await supabase.storage
      .from(FINANCIAL_RECEIPTS_BUCKET)
      .remove([privateStoragePath]);

    if (insertErr?.code === "42501") {
      throw new AppError("FORBIDDEN");
    }
    throw new AppError(
      "INTERNAL_ERROR",
      "Não foi possível registrar o comprovante anexado.",
    );
  }

  return mapAttachmentRow(inserted);
}

/**
 * Gera URL assinada temporária (120s) no bucket privado 'financial-receipts'.
 * Jamais expõe URL pública; exige sessão ativa + organização + financeiro:view (enforced por RLS + guard).
 */
export async function createAttachmentSignedUrl(
  supabase: DbClient,
  organizationId: string,
  movementId: string,
  attachmentId: string,
  expiresInSeconds = 120,
): Promise<{
  signedUrl: string;
  fileName: string;
  contentType: AllowedReceiptContentType;
  expiresIn: number;
}> {
  const { data: row, error } = await supabase
    .from("movement_attachments")
    .select("*")
    .eq("organization_id", organizationId)
    .eq("movement_id", movementId)
    .eq("id", attachmentId)
    .maybeSingle();

  if (error) {
    if (error.code === "42501") throw new AppError("FORBIDDEN");
    throw new AppError("INTERNAL_ERROR", "Falha ao localizar comprovante.");
  }
  if (!row) {
    throw new AppError("NOT_FOUND", "Comprovante não encontrado.");
  }

  const safeTtl = Math.min(300, Math.max(30, expiresInSeconds));
  const { data: signed, error: signErr } = await supabase.storage
    .from(FINANCIAL_RECEIPTS_BUCKET)
    .createSignedUrl(row.private_storage_path, safeTtl);

  if (signErr || !signed?.signedUrl) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Não foi possível gerar link temporário para o comprovante.",
    );
  }

  return {
    signedUrl: signed.signedUrl,
    fileName: row.file_name,
    contentType: row.content_type as AllowedReceiptContentType,
    expiresIn: safeTtl,
  };
}

export async function deleteMovementAttachment(
  supabase: DbClient,
  organizationId: string,
  movementId: string,
  attachmentId: string,
): Promise<void> {
  const { data: row, error: fetchErr } = await supabase
    .from("movement_attachments")
    .select("*")
    .eq("organization_id", organizationId)
    .eq("movement_id", movementId)
    .eq("id", attachmentId)
    .maybeSingle();

  if (fetchErr) {
    if (fetchErr.code === "42501") throw new AppError("FORBIDDEN");
    throw new AppError("INTERNAL_ERROR", "Falha ao localizar comprovante.");
  }
  if (!row) {
    throw new AppError("NOT_FOUND", "Comprovante não encontrado.");
  }

  const { error: deleteErr } = await supabase
    .from("movement_attachments")
    .delete()
    .eq("organization_id", organizationId)
    .eq("movement_id", movementId)
    .eq("id", attachmentId);

  if (deleteErr) {
    if (deleteErr.code === "42501") {
      throw new AppError(
        "FORBIDDEN",
        "Não é permitido remover comprovante deste lançamento.",
      );
    }
    throw new AppError(
      "INTERNAL_ERROR",
      "Não foi possível remover o comprovante.",
    );
  }

  await supabase.storage
    .from(FINANCIAL_RECEIPTS_BUCKET)
    .remove([row.private_storage_path]);
}

