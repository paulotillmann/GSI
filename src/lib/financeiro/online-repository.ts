import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import type { ServerSessionContext } from "@/lib/auth/server-context";
import { AppError } from "@/lib/errors/app-error";
import { isValidUuid } from "@/lib/crm/types";
import {
  FinanceiroValidationError,
  formatMonthLabelPtBr,
  getCurrentSaoPauloMonthKey,
  getMonthBoundsSaoPaulo,
  getSaoPauloDateKeyFromIso,
  isValidMonthKey,
  stepMonthKey,
} from "@/lib/financeiro/validators";
import {
  buildOnlineCashflowSeries,
  buildOnlineCategoryBreakdown,
  calculateOnlineSummary,
  computePercentageDelta,
  getSaoPauloDateTimeLocalFromIso,
  isValidOnlinePaymentMethod,
  type ValidatedOnlineCategoryInput,
  type ValidatedOnlineEntryInput,
} from "@/lib/financeiro/online-validators";
import type {
  OnlineCashflowCategoryView,
  OnlineCashflowDashboardData,
  OnlineCashflowEntryType,
  OnlineCashflowEntryView,
  OnlineCashflowListFilter,
  OnlineCashflowMemberOption,
} from "@/lib/financeiro/online-types";

type DbClient = SupabaseClient<Database>;
type OnlineCategoryRow =
  Database["public"]["Tables"]["online_cashflow_categories"]["Row"];
type OnlineEntryRow =
  Database["public"]["Tables"]["online_cashflow_entries"]["Row"];

function mapCategoryRow(
  row: OnlineCategoryRow,
  entriesCount?: number,
): OnlineCashflowCategoryView {
  return {
    id: row.id,
    organizationId: row.organization_id,
    name: row.name,
    entryType: row.entry_type,
    isSystemDefault: row.is_system_default,
    isActive: row.is_active,
    entriesCount,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapEntryRow(
  row: OnlineEntryRow,
  categoriesMap: Map<string, OnlineCashflowCategoryView>,
  memberNamesMap: Map<string, string>,
): OnlineCashflowEntryView {
  const cat = categoriesMap.get(row.category_id);
  return {
    id: row.id,
    organizationId: row.organization_id,
    ownerUserId: row.owner_user_id,
    ownerUserName: memberNamesMap.get(row.owner_user_id) ?? null,
    entryType: row.entry_type,
    categoryId: row.category_id,
    categoryName: cat?.name ?? "Categoria removida",
    categoryIsActive: cat ? cat.isActive : false,
    reference: row.reference,
    recordedAt: row.recorded_at,
    recordedDateKey: getSaoPauloDateKeyFromIso(row.recorded_at),
    recordedDateTimeLocal: getSaoPauloDateTimeLocalFromIso(row.recorded_at),
    amount: Number(row.amount),
    paymentMethod: row.payment_method,
    source: row.source,
    createdBy: row.created_by,
    createdByName: row.created_by
      ? (memberNamesMap.get(row.created_by) ?? null)
      : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapOnlineCategoryMutationError(error: {
  code?: string;
  message?: string;
}): AppError {
  if (error.code === "23505") {
    return new FinanceiroValidationError({
      name: "Já existe uma categoria com este nome para este tipo no Fluxo de Caixa Online.",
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
    "Não foi possível salvar a categoria do Fluxo de Caixa Online.",
  );
}

function mapOnlineEntryMutationError(error: {
  code?: string;
  message?: string;
}): AppError {
  if (error.code === "23505") {
    return new AppError(
      "CONFLICT",
      "Já existe um registro com este identificador externo.",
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
      amount: "Verifique a referência e informe um valor maior que zero.",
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
    "Não foi possível salvar o registro no Fluxo de Caixa Online.",
  );
}

async function resolveMemberNames(
  supabase: DbClient,
  userIds?: string[] | null,
): Promise<{
  map: Map<string, string>;
  list: OnlineCashflowMemberOption[];
}> {
  const { data } = await supabase.rpc("get_financeiro_member_names", {
    p_user_ids: userIds && userIds.length > 0 ? userIds : null,
  });

  const map = new Map<string, string>();
  const list: OnlineCashflowMemberOption[] = [];

  for (const row of data ?? []) {
    map.set(row.user_id, row.name);
    list.push({ userId: row.user_id, name: row.name });
  }

  list.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  return { map, list };
}

export async function listOnlineCategories(
  supabase: DbClient,
  organizationId: string,
  options?: {
    entryType?: OnlineCashflowEntryType;
    activeOnly?: boolean;
    withCounts?: boolean;
  },
): Promise<OnlineCashflowCategoryView[]> {
  let query = supabase
    .from("online_cashflow_categories")
    .select("*")
    .eq("organization_id", organizationId);

  if (options?.entryType) {
    query = query.eq("entry_type", options.entryType);
  }
  if (options?.activeOnly) {
    query = query.eq("is_active", true);
  }

  const { data, error } = await query
    .order("entry_type", { ascending: false })
    .order("is_active", { ascending: false })
    .order("name", { ascending: true });

  if (error) {
    if (error.code === "42501") {
      throw new AppError("FORBIDDEN");
    }
    throw new AppError(
      "INTERNAL_ERROR",
      "Falha ao listar categorias do Fluxo de Caixa Online.",
    );
  }

  const rows = data ?? [];
  if (!options?.withCounts || rows.length === 0) {
    return rows.map((row) => mapCategoryRow(row));
  }

  const { data: entryRefs } = await supabase
    .from("online_cashflow_entries")
    .select("category_id")
    .eq("organization_id", organizationId);

  const countMap = new Map<string, number>();
  for (const ref of entryRefs ?? []) {
    countMap.set(ref.category_id, (countMap.get(ref.category_id) ?? 0) + 1);
  }

  return rows.map((row) => mapCategoryRow(row, countMap.get(row.id) ?? 0));
}

export async function createOnlineCategory(
  supabase: DbClient,
  organizationId: string,
  actorId: string,
  input: ValidatedOnlineCategoryInput,
): Promise<OnlineCashflowCategoryView> {
  const { data, error } = await supabase
    .from("online_cashflow_categories")
    .insert({
      organization_id: organizationId,
      name: input.name,
      entry_type: input.entry_type,
      is_system_default: false,
      is_active: input.is_active,
      created_by: actorId,
      updated_by: actorId,
    })
    .select("*")
    .single();

  if (error || !data) {
    throw mapOnlineCategoryMutationError(error ?? {});
  }

  return mapCategoryRow(data, 0);
}

export async function updateOnlineCategory(
  supabase: DbClient,
  organizationId: string,
  actorId: string,
  categoryId: string,
  patch: { name?: string; isActive?: boolean },
): Promise<OnlineCashflowCategoryView> {
  const updatePayload: Database["public"]["Tables"]["online_cashflow_categories"]["Update"] =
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
    .from("online_cashflow_categories")
    .update(updatePayload)
    .eq("id", categoryId)
    .eq("organization_id", organizationId)
    .select("*")
    .maybeSingle();

  if (error) {
    throw mapOnlineCategoryMutationError(error);
  }
  if (!data) {
    throw new AppError("NOT_FOUND", "Categoria do Fluxo de Caixa Online não encontrada.");
  }

  return mapCategoryRow(data);
}

export async function deleteOnlineCategorySafe(
  supabase: DbClient,
  organizationId: string,
  categoryId: string,
): Promise<void> {
  const { data: existing, error: fetchError } = await supabase
    .from("online_cashflow_categories")
    .select("id, is_system_default")
    .eq("id", categoryId)
    .eq("organization_id", organizationId)
    .maybeSingle();

  if (fetchError) {
    if (fetchError.code === "42501") {
      throw new AppError("FORBIDDEN");
    }
    throw new AppError("INTERNAL_ERROR", "Falha ao consultar a categoria.");
  }
  if (!existing) {
    throw new AppError("NOT_FOUND", "Categoria não encontrada.");
  }
  if (existing.is_system_default) {
    throw new AppError(
      "CONFLICT",
      "Categorias padrão não podem ser excluídas. Utilize a opção Inativar.",
    );
  }

  const { count } = await supabase
    .from("online_cashflow_entries")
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
    .from("online_cashflow_categories")
    .delete()
    .eq("id", categoryId)
    .eq("organization_id", organizationId);

  if (error) {
    throw mapOnlineCategoryMutationError(error);
  }
}

export async function getOnlineCashflowDashboardData(
  supabase: DbClient,
  ctx: Pick<ServerSessionContext, "organizationId" | "userId" | "role">,
  filter?: OnlineCashflowListFilter,
): Promise<OnlineCashflowDashboardData> {
  const isAdmin = ctx.role === "administrador";
  const isAllPeriods = filter?.month === "all";
  const safeMonth = isAllPeriods
    ? "all"
    : filter?.month && isValidMonthKey(filter.month)
      ? filter.month
      : getCurrentSaoPauloMonthKey();

  const bounds = isAllPeriods ? null : getMonthBoundsSaoPaulo(safeMonth);
  const prevMonthKey = isAllPeriods ? null : stepMonthKey(safeMonth, -1);
  const prevBounds = prevMonthKey ? getMonthBoundsSaoPaulo(prevMonthKey) : null;

  const effectiveOwnerFilter = isAdmin
    ? filter?.ownerUserId && isValidUuid(filter.ownerUserId)
      ? filter.ownerUserId
      : null
    : ctx.userId;

  let entriesQuery = supabase
    .from("online_cashflow_entries")
    .select("*")
    .eq("organization_id", ctx.organizationId);

  if (effectiveOwnerFilter) {
    entriesQuery = entriesQuery.eq("owner_user_id", effectiveOwnerFilter);
  }

  if (bounds) {
    entriesQuery = entriesQuery
      .gte("recorded_at", bounds.startIso)
      .lt("recorded_at", bounds.nextMonthStartIso);
  }

  let prevEntriesQuery = prevBounds
    ? supabase
        .from("online_cashflow_entries")
        .select("entry_type, amount, source")
        .eq("organization_id", ctx.organizationId)
        .gte("recorded_at", prevBounds.startIso)
        .lt("recorded_at", prevBounds.nextMonthStartIso)
    : null;

  if (prevEntriesQuery && effectiveOwnerFilter) {
    prevEntriesQuery = prevEntriesQuery.eq(
      "owner_user_id",
      effectiveOwnerFilter,
    );
  }

  const [categories, entriesResult, prevEntriesResult, membersInfo] =
    await Promise.all([
      listOnlineCategories(supabase, ctx.organizationId, { withCounts: true }),
      entriesQuery
        .order("recorded_at", { ascending: false })
        .order("created_at", { ascending: false }),
      prevEntriesQuery ?? Promise.resolve({ data: null, error: null }),
      resolveMemberNames(supabase, isAdmin ? null : [ctx.userId]),
    ]);

  if (entriesResult.error) {
    if (entriesResult.error.code === "42501") {
      throw new AppError("FORBIDDEN");
    }
    throw new AppError(
      "INTERNAL_ERROR",
      "Falha ao carregar os registros do Fluxo de Caixa Online.",
    );
  }

  const categoriesMap = new Map(categories.map((cat) => [cat.id, cat]));
  const rawEntries = entriesResult.data ?? [];

  const allScopedEntries = rawEntries.map((row) =>
    mapEntryRow(row, categoriesMap, membersInfo.map),
  );

  const sourceFilter =
    filter?.source === "manual" || filter?.source === "whatsapp"
      ? filter.source
      : "all";

  const entriesAfterSource =
    sourceFilter === "all"
      ? allScopedEntries
      : allScopedEntries.filter((e) => e.source === sourceFilter);

  const counts = {
    all: allScopedEntries.length,
    receita: allScopedEntries.filter((e) => e.entryType === "receita").length,
    despesa: allScopedEntries.filter((e) => e.entryType === "despesa").length,
    manual: allScopedEntries.filter((e) => e.source === "manual").length,
    whatsapp: allScopedEntries.filter((e) => e.source === "whatsapp").length,
  };

  const summary = calculateOnlineSummary(safeMonth, entriesAfterSource);
  const chartSeries = buildOnlineCashflowSeries(safeMonth, entriesAfterSource);
  const categoryBreakdown = buildOnlineCategoryBreakdown(entriesAfterSource);

  const prevRows = (prevEntriesResult.data ?? []).filter((row) =>
    sourceFilter === "all" ? true : row.source === sourceFilter,
  );
  const prevSummary = prevMonthKey
    ? calculateOnlineSummary(
        prevMonthKey,
        prevRows.map((r) => ({
          entryType: r.entry_type,
          amount: Number(r.amount),
        })),
      )
    : null;

  const comparisons = {
    hasComparison: Boolean(prevMonthKey && prevSummary),
    previousMonthLabel: prevMonthKey ? formatMonthLabelPtBr(prevMonthKey) : null,
    receitasDeltaPct: prevSummary
      ? computePercentageDelta(summary.totalReceitas, prevSummary.totalReceitas)
      : null,
    despesasDeltaPct: prevSummary
      ? computePercentageDelta(summary.totalDespesas, prevSummary.totalDespesas)
      : null,
    saldoDeltaPct: prevSummary
      ? computePercentageDelta(summary.saldoLiquido, prevSummary.saldoLiquido)
      : null,
    receitasAvgTicket:
      summary.receitasCount > 0
        ? Number((summary.totalReceitas / summary.receitasCount).toFixed(2))
        : 0,
    despesasAvgTicket:
      summary.despesasCount > 0
        ? Number((summary.totalDespesas / summary.despesasCount).toFixed(2))
        : 0,
    receitasSparkline: chartSeries.map((b) => b.inflow),
    despesasSparkline: chartSeries.map((b) => b.outflow),
    saldoSparkline: chartSeries.map((b) => b.periodNet),
  };

  const entryTypeFilter =
    filter?.entryType === "receita" || filter?.entryType === "despesa"
      ? filter.entryType
      : "all";
  const categoryFilter =
    filter?.categoryId && isValidUuid(filter.categoryId)
      ? filter.categoryId
      : null;
  const paymentMethodFilter = isValidOnlinePaymentMethod(filter?.paymentMethod)
    ? filter.paymentMethod
    : "all";
  const normalizedSearch = (filter?.search ?? "").trim().toLowerCase();

  const filteredEntries = entriesAfterSource.filter((entry) => {
    if (entryTypeFilter !== "all" && entry.entryType !== entryTypeFilter) {
      return false;
    }
    if (categoryFilter && entry.categoryId !== categoryFilter) {
      return false;
    }
    if (
      paymentMethodFilter !== "all" &&
      entry.paymentMethod !== paymentMethodFilter
    ) {
      return false;
    }
    if (normalizedSearch) {
      const haystack = [
        entry.reference,
        entry.categoryName,
        entry.ownerUserName ?? "",
      ]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(normalizedSearch)) {
        return false;
      }
    }
    return true;
  });

  return {
    monthKey: safeMonth,
    monthLabel: summary.monthLabel,
    isAdmin,
    summary,
    comparisons,
    chartSeries,
    categoryBreakdown,
    entries: filteredEntries,
    categories,
    members: isAdmin ? membersInfo.list : [],
    counts,
  };
}

async function assertValidOnlineCategory(
  supabase: DbClient,
  organizationId: string,
  categoryId: string,
  entryType: OnlineCashflowEntryType,
  allowInactiveCategoryId?: string,
): Promise<OnlineCashflowCategoryView> {
  const { data, error } = await supabase
    .from("online_cashflow_categories")
    .select("*")
    .eq("id", categoryId)
    .eq("organization_id", organizationId)
    .maybeSingle();

  if (error) {
    if (error.code === "42501") {
      throw new AppError("FORBIDDEN");
    }
    throw new AppError("INTERNAL_ERROR", "Falha ao validar a categoria.");
  }

  if (!data) {
    throw new FinanceiroValidationError({
      categoryId: "Categoria não encontrada nesta organização.",
    });
  }

  if (data.entry_type !== entryType) {
    throw new FinanceiroValidationError({
      categoryId:
        entryType === "receita"
          ? "Selecione uma categoria do tipo Receita."
          : "Selecione uma categoria do tipo Despesa.",
    });
  }

  if (!data.is_active && data.id !== allowInactiveCategoryId) {
    throw new FinanceiroValidationError({
      categoryId:
        "Esta categoria está inativa. Escolha uma categoria ativa ou reative-a.",
    });
  }

  return mapCategoryRow(data);
}

export async function createOnlineEntry(
  supabase: DbClient,
  ctx: Pick<ServerSessionContext, "organizationId" | "userId" | "role">,
  input: ValidatedOnlineEntryInput,
): Promise<OnlineCashflowEntryView> {
  const category = await assertValidOnlineCategory(
    supabase,
    ctx.organizationId,
    input.category_id,
    input.entry_type,
  );

  const { data, error } = await supabase
    .from("online_cashflow_entries")
    .insert({
      organization_id: ctx.organizationId,
      owner_user_id: ctx.userId,
      entry_type: input.entry_type,
      category_id: input.category_id,
      reference: input.reference,
      recorded_at: input.recorded_at,
      amount: input.amount,
      payment_method: input.payment_method,
      source: "manual",
      external_event_id: null,
      created_by: ctx.userId,
      updated_by: ctx.userId,
    })
    .select("*")
    .single();

  if (error || !data) {
    throw mapOnlineEntryMutationError(error ?? {});
  }

  const membersInfo = await resolveMemberNames(supabase, [ctx.userId]);
  const categoriesMap = new Map([[category.id, category]]);
  return mapEntryRow(data, categoriesMap, membersInfo.map);
}

export async function updateOnlineEntry(
  supabase: DbClient,
  ctx: Pick<ServerSessionContext, "organizationId" | "userId" | "role">,
  entryId: string,
  input: ValidatedOnlineEntryInput,
): Promise<OnlineCashflowEntryView> {
  let existingQuery = supabase
    .from("online_cashflow_entries")
    .select("*")
    .eq("id", entryId)
    .eq("organization_id", ctx.organizationId);

  if (ctx.role !== "administrador") {
    existingQuery = existingQuery.eq("owner_user_id", ctx.userId);
  }

  const { data: existing, error: fetchError } =
    await existingQuery.maybeSingle();

  if (fetchError) {
    if (fetchError.code === "42501") {
      throw new AppError("FORBIDDEN");
    }
    throw new AppError("INTERNAL_ERROR", "Falha ao localizar o registro.");
  }

  if (!existing) {
    throw new AppError(
      "NOT_FOUND",
      "Registro do Fluxo de Caixa Online não encontrado.",
    );
  }

  const category = await assertValidOnlineCategory(
    supabase,
    ctx.organizationId,
    input.category_id,
    input.entry_type,
    existing.category_id,
  );

  let updateQuery = supabase
    .from("online_cashflow_entries")
    .update({
      entry_type: input.entry_type,
      category_id: input.category_id,
      reference: input.reference,
      recorded_at: input.recorded_at,
      amount: input.amount,
      payment_method: input.payment_method,
      updated_by: ctx.userId,
    })
    .eq("id", entryId)
    .eq("organization_id", ctx.organizationId);

  if (ctx.role !== "administrador") {
    updateQuery = updateQuery.eq("owner_user_id", ctx.userId);
  }

  const { data, error } = await updateQuery.select("*").maybeSingle();

  if (error) {
    throw mapOnlineEntryMutationError(error);
  }
  if (!data) {
    throw new AppError(
      "NOT_FOUND",
      "Registro do Fluxo de Caixa Online não encontrado.",
    );
  }

  const userIds = Array.from(
    new Set([data.owner_user_id, data.created_by].filter(Boolean) as string[]),
  );
  const membersInfo = await resolveMemberNames(supabase, userIds);
  const categoriesMap = new Map([[category.id, category]]);
  return mapEntryRow(data, categoriesMap, membersInfo.map);
}

export async function deleteOnlineEntry(
  supabase: DbClient,
  ctx: Pick<ServerSessionContext, "organizationId" | "userId" | "role">,
  entryId: string,
): Promise<void> {
  let deleteQuery = supabase
    .from("online_cashflow_entries")
    .delete()
    .eq("id", entryId)
    .eq("organization_id", ctx.organizationId);

  if (ctx.role !== "administrador") {
    deleteQuery = deleteQuery.eq("owner_user_id", ctx.userId);
  }

  const { data, error } = await deleteQuery.select("id").maybeSingle();

  if (error) {
    throw mapOnlineEntryMutationError(error);
  }
  if (!data) {
    throw new AppError(
      "NOT_FOUND",
      "Registro do Fluxo de Caixa Online não encontrado.",
    );
  }
}

