import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { AppError } from "@/lib/errors/app-error";
import { isValidUuid } from "@/lib/crm/types";
import {
  CatalogValidationError,
  type ValidatedCatalogItemInput,
  type ValidatedCategoryInput,
} from "@/lib/catalogo/validators";
import type {
  CatalogItemView,
  CatalogSelectOption,
  CatalogSummaryCounts,
  ItemCategoryView,
  ListCatalogItemsFilter,
  ListCatalogItemsResult,
} from "@/lib/catalogo/types";

type CategoryRow = Database["public"]["Tables"]["item_categories"]["Row"];
type CatalogItemRow = Database["public"]["Tables"]["catalog_items"]["Row"];

function sanitizeSearchTerm(raw: string | undefined): string {
  if (!raw) return "";
  return raw.replace(/[%_,()]/g, " ").trim();
}

function mapCategoryRow(
  row: CategoryRow,
  itemsCount?: number,
): ItemCategoryView {
  return {
    id: row.id,
    organizationId: row.organization_id,
    name: row.name,
    isActive: row.is_active,
    itemsCount,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapCatalogItemRow(
  row: CatalogItemRow,
  categoriesMap: Map<string, CategoryRow>,
): CatalogItemView {
  const cat = row.category_id ? categoriesMap.get(row.category_id) : undefined;
  return {
    id: row.id,
    organizationId: row.organization_id,
    itemType: row.item_type,
    categoryId: row.category_id,
    categoryName: cat?.name ?? null,
    categoryIsActive: cat ? cat.is_active : null,
    name: row.name,
    description: row.description,
    unit: row.unit,
    basePrice: Number(row.base_price),
    isActive: row.is_active,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapCategoryMutationError(error: {
  code?: string;
  message?: string;
}): AppError {
  if (error.code === "23505") {
    return new CatalogValidationError({
      name: "Já existe uma categoria com este nome nesta organização.",
    });
  }
  if (error.code === "23503") {
    return new AppError(
      "CONFLICT",
      "Esta categoria possui produtos ou serviços vinculados e não pode ser excluída. Utilize a opção Inativar.",
    );
  }
  if (error.code === "42501") {
    return new AppError("FORBIDDEN");
  }
  return new AppError("INTERNAL_ERROR", "Falha ao salvar categoria do catálogo.");
}

function mapCatalogMutationError(error: {
  code?: string;
  message?: string;
}): AppError {
  if (error.code === "23503") {
    return new AppError(
      "CONFLICT",
      "Este item está vinculado a orçamentos ou pedidos e não pode ser excluído. Utilize a opção Inativar.",
    );
  }
  if (error.code === "23514") {
    return new CatalogValidationError({
      basePrice: "O preço base deve ser maior ou igual a zero.",
    });
  }
  if (error.code === "42501") {
    return new AppError("FORBIDDEN");
  }
  return new AppError("INTERNAL_ERROR", "Falha ao salvar item do catálogo.");
}

export async function listItemCategories(
  supabase: SupabaseClient<Database>,
  organizationId: string,
  options?: { activeOnly?: boolean; withCounts?: boolean },
): Promise<ItemCategoryView[]> {
  let query = supabase
    .from("item_categories")
    .select("*")
    .eq("organization_id", organizationId);

  if (options?.activeOnly) {
    query = query.eq("is_active", true);
  }

  const { data, error } = await query
    .order("is_active", { ascending: false })
    .order("name", { ascending: true });

  if (error) {
    if (error.code === "42501") {
      throw new AppError("FORBIDDEN");
    }
    throw new AppError("INTERNAL_ERROR", "Falha ao listar categorias do catálogo.");
  }

  const rows = data ?? [];
  if (!options?.withCounts || rows.length === 0) {
    return rows.map((row) => mapCategoryRow(row));
  }

  const { data: itemRefs } = await supabase
    .from("catalog_items")
    .select("category_id")
    .eq("organization_id", organizationId);

  const countMap = new Map<string, number>();
  for (const item of itemRefs ?? []) {
    if (item.category_id) {
      countMap.set(item.category_id, (countMap.get(item.category_id) ?? 0) + 1);
    }
  }

  return rows.map((row) => mapCategoryRow(row, countMap.get(row.id) ?? 0));
}

export async function createItemCategory(
  supabase: SupabaseClient<Database>,
  organizationId: string,
  actorId: string,
  input: ValidatedCategoryInput,
): Promise<ItemCategoryView> {
  const { data, error } = await supabase
    .from("item_categories")
    .insert({
      organization_id: organizationId,
      name: input.name,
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

export async function updateItemCategory(
  supabase: SupabaseClient<Database>,
  organizationId: string,
  actorId: string,
  categoryId: string,
  input: ValidatedCategoryInput,
): Promise<ItemCategoryView> {
  const { data, error } = await supabase
    .from("item_categories")
    .update({
      name: input.name,
      is_active: input.is_active,
      updated_by: actorId,
    })
    .eq("organization_id", organizationId)
    .eq("id", categoryId)
    .select("*")
    .maybeSingle();

  if (error) {
    throw mapCategoryMutationError(error);
  }
  if (!data) {
    throw new AppError("NOT_FOUND", "Categoria não encontrada.");
  }

  return mapCategoryRow(data);
}

export async function setItemCategoryActiveStatus(
  supabase: SupabaseClient<Database>,
  organizationId: string,
  actorId: string,
  categoryId: string,
  isActive: boolean,
): Promise<ItemCategoryView> {
  const { data, error } = await supabase
    .from("item_categories")
    .update({
      is_active: isActive,
      updated_by: actorId,
    })
    .eq("organization_id", organizationId)
    .eq("id", categoryId)
    .select("*")
    .maybeSingle();

  if (error) {
    throw mapCategoryMutationError(error);
  }
  if (!data) {
    throw new AppError("NOT_FOUND", "Categoria não encontrada.");
  }

  return mapCategoryRow(data);
}

export async function deleteItemCategorySafe(
  supabase: SupabaseClient<Database>,
  organizationId: string,
  categoryId: string,
): Promise<void> {
  const { count } = await supabase
    .from("catalog_items")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", organizationId)
    .eq("category_id", categoryId);

  if ((count ?? 0) > 0) {
    throw new AppError(
      "CONFLICT",
      "Esta categoria possui produtos ou serviços vinculados e não pode ser excluída. Utilize a opção Inativar.",
    );
  }

  const { error } = await supabase
    .from("item_categories")
    .delete()
    .eq("organization_id", organizationId)
    .eq("id", categoryId);

  if (error) {
    throw mapCategoryMutationError(error);
  }
}

export async function getCatalogSummaryCounts(
  supabase: SupabaseClient<Database>,
  organizationId: string,
): Promise<CatalogSummaryCounts> {
  const [allRes, prodRes, servRes, activeRes, inactiveRes] = await Promise.all([
    supabase
      .from("catalog_items")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", organizationId),
    supabase
      .from("catalog_items")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", organizationId)
      .eq("item_type", "produto"),
    supabase
      .from("catalog_items")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", organizationId)
      .eq("item_type", "servico"),
    supabase
      .from("catalog_items")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", organizationId)
      .eq("is_active", true),
    supabase
      .from("catalog_items")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", organizationId)
      .eq("is_active", false),
  ]);

  return {
    all: allRes.count ?? 0,
    produto: prodRes.count ?? 0,
    servico: servRes.count ?? 0,
    active: activeRes.count ?? 0,
    inactive: inactiveRes.count ?? 0,
  };
}

export async function listCatalogItems(
  supabase: SupabaseClient<Database>,
  organizationId: string,
  filter: ListCatalogItemsFilter = {},
): Promise<ListCatalogItemsResult> {
  const page = Math.max(1, filter.page ?? 1);
  const pageSize = Math.min(50, Math.max(1, filter.pageSize ?? 12));
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  let query = supabase
    .from("catalog_items")
    .select("*", { count: "exact" })
    .eq("organization_id", organizationId);

  if (filter.itemType === "produto" || filter.itemType === "servico") {
    query = query.eq("item_type", filter.itemType);
  }

  if (filter.categoryId && isValidUuid(filter.categoryId)) {
    query = query.eq("category_id", filter.categoryId);
  }

  if (filter.status === "active") {
    query = query.eq("is_active", true);
  } else if (filter.status === "inactive") {
    query = query.eq("is_active", false);
  }

  const term = sanitizeSearchTerm(filter.search);
  if (term) {
    query = query.or(
      `name.ilike.%${term}%,description.ilike.%${term}%,unit.ilike.%${term}%`,
    );
  }

  const [{ data, error, count }, categories, counts] = await Promise.all([
    query
      .order("is_active", { ascending: false })
      .order("name", { ascending: true })
      .range(from, to),
    listItemCategories(supabase, organizationId, { withCounts: true }),
    getCatalogSummaryCounts(supabase, organizationId),
  ]);

  if (error) {
    if (error.code === "42501") {
      throw new AppError("FORBIDDEN");
    }
    throw new AppError("INTERNAL_ERROR", "Falha ao listar produtos e serviços.");
  }

  const categoriesMap = new Map<string, CategoryRow>();
  for (const cat of categories) {
    categoriesMap.set(cat.id, {
      id: cat.id,
      organization_id: cat.organizationId,
      name: cat.name,
      is_active: cat.isActive,
      created_by: null,
      updated_by: null,
      created_at: cat.createdAt,
      updated_at: cat.updatedAt,
    });
  }

  const total = count ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return {
    items: (data ?? []).map((row) => mapCatalogItemRow(row, categoriesMap)),
    categories,
    total,
    page: Math.min(page, totalPages),
    pageSize,
    totalPages,
    counts,
  };
}

/**
 * Contrato reutilizável para Orçamentos e Pedidos (SPEC-06):
 * retorna produtos e serviços ativos coexistindo para seleção comercial.
 */
export async function listActiveCatalogItemsForSelect(
  supabase: SupabaseClient<Database>,
  organizationId: string,
  search?: string,
  limit = 60,
): Promise<CatalogSelectOption[]> {
  let query = supabase
    .from("catalog_items")
    .select("*")
    .eq("organization_id", organizationId)
    .eq("is_active", true);

  const term = sanitizeSearchTerm(search);
  if (term) {
    query = query.or(`name.ilike.%${term}%,description.ilike.%${term}%`);
  }

  const [{ data, error }, categories] = await Promise.all([
    query
      .order("item_type", { ascending: true })
      .order("name", { ascending: true })
      .limit(Math.min(100, Math.max(1, limit))),
    listItemCategories(supabase, organizationId),
  ]);

  if (error) {
    if (error.code === "42501") {
      throw new AppError("FORBIDDEN");
    }
    throw new AppError(
      "INTERNAL_ERROR",
      "Falha ao listar itens ativos do catálogo.",
    );
  }

  const categoryNames = new Map(categories.map((c) => [c.id, c.name]));

  return (data ?? []).map((row) => ({
    id: row.id,
    itemType: row.item_type,
    categoryId: row.category_id,
    categoryName: row.category_id ? categoryNames.get(row.category_id) ?? null : null,
    name: row.name,
    description: row.description,
    unit: row.unit,
    basePrice: Number(row.base_price),
  }));
}

async function ensureCategoryExistsInOrg(
  supabase: SupabaseClient<Database>,
  organizationId: string,
  categoryId: string | null,
): Promise<CategoryRow | null> {
  if (!categoryId) return null;
  const { data, error } = await supabase
    .from("item_categories")
    .select("*")
    .eq("organization_id", organizationId)
    .eq("id", categoryId)
    .maybeSingle();

  if (error) {
    if (error.code === "42501") {
      throw new AppError("FORBIDDEN");
    }
    throw new AppError("INTERNAL_ERROR", "Falha ao validar categoria selecionada.");
  }

  if (!data) {
    throw new CatalogValidationError({
      categoryId: "A categoria selecionada não pertence à sua organização.",
    });
  }

  return data;
}

export async function getCatalogItemById(
  supabase: SupabaseClient<Database>,
  organizationId: string,
  itemId: string,
): Promise<CatalogItemView | null> {
  const { data, error } = await supabase
    .from("catalog_items")
    .select("*")
    .eq("organization_id", organizationId)
    .eq("id", itemId)
    .maybeSingle();

  if (error) {
    if (error.code === "42501") {
      throw new AppError("FORBIDDEN");
    }
    throw new AppError("INTERNAL_ERROR", "Falha ao carregar item do catálogo.");
  }

  if (!data) return null;

  const categoriesMap = new Map<string, CategoryRow>();
  if (data.category_id) {
    const { data: cat } = await supabase
      .from("item_categories")
      .select("*")
      .eq("organization_id", organizationId)
      .eq("id", data.category_id)
      .maybeSingle();
    if (cat) categoriesMap.set(cat.id, cat);
  }

  return mapCatalogItemRow(data, categoriesMap);
}

export async function createCatalogItem(
  supabase: SupabaseClient<Database>,
  organizationId: string,
  actorId: string,
  input: ValidatedCatalogItemInput,
): Promise<CatalogItemView> {
  const cat = await ensureCategoryExistsInOrg(
    supabase,
    organizationId,
    input.category_id,
  );

  const { data, error } = await supabase
    .from("catalog_items")
    .insert({
      organization_id: organizationId,
      ...input,
      created_by: actorId,
      updated_by: actorId,
    })
    .select("*")
    .single();

  if (error || !data) {
    throw mapCatalogMutationError(error ?? {});
  }

  const categoriesMap = new Map<string, CategoryRow>();
  if (cat) categoriesMap.set(cat.id, cat);

  return mapCatalogItemRow(data, categoriesMap);
}

export async function updateCatalogItem(
  supabase: SupabaseClient<Database>,
  organizationId: string,
  actorId: string,
  itemId: string,
  input: ValidatedCatalogItemInput,
): Promise<CatalogItemView> {
  const cat = await ensureCategoryExistsInOrg(
    supabase,
    organizationId,
    input.category_id,
  );

  const { data, error } = await supabase
    .from("catalog_items")
    .update({
      ...input,
      updated_by: actorId,
    })
    .eq("organization_id", organizationId)
    .eq("id", itemId)
    .select("*")
    .maybeSingle();

  if (error) {
    throw mapCatalogMutationError(error);
  }
  if (!data) {
    throw new AppError("NOT_FOUND", "Item do catálogo não encontrado.");
  }

  const categoriesMap = new Map<string, CategoryRow>();
  if (cat) categoriesMap.set(cat.id, cat);

  return mapCatalogItemRow(data, categoriesMap);
}

export async function setCatalogItemActiveStatus(
  supabase: SupabaseClient<Database>,
  organizationId: string,
  actorId: string,
  itemId: string,
  isActive: boolean,
): Promise<CatalogItemView> {
  const { data, error } = await supabase
    .from("catalog_items")
    .update({
      is_active: isActive,
      updated_by: actorId,
    })
    .eq("organization_id", organizationId)
    .eq("id", itemId)
    .select("*")
    .maybeSingle();

  if (error) {
    throw mapCatalogMutationError(error);
  }
  if (!data) {
    throw new AppError("NOT_FOUND", "Item do catálogo não encontrado.");
  }

  const categoriesMap = new Map<string, CategoryRow>();
  if (data.category_id) {
    const cat = await ensureCategoryExistsInOrg(
      supabase,
      organizationId,
      data.category_id,
    );
    if (cat) categoriesMap.set(cat.id, cat);
  }

  return mapCatalogItemRow(data, categoriesMap);
}

/**
 * Exclusão protegida: bloqueia se referenciada em orçamentos/pedidos (FK 23503)
 * orientando a preferir inativação conforme regra da SPEC-05.
 */
export async function deleteCatalogItemSafe(
  supabase: SupabaseClient<Database>,
  organizationId: string,
  itemId: string,
): Promise<void> {
  const { error } = await supabase
    .from("catalog_items")
    .delete()
    .eq("organization_id", organizationId)
    .eq("id", itemId);

  if (error) {
    throw mapCatalogMutationError(error);
  }
}

