import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { AppError } from "@/lib/errors/app-error";
import {
  isInventoryLowStock,
  isInventoryOutOfStock,
  type InventoryCategoryView,
  type InventoryItemView,
  type InventorySummaryCounts,
  type ListInventoryItemsFilter,
  type ListInventoryItemsResult,
} from "@/lib/estoque/types";
import type {
  ValidatedInventoryCategoryInput,
  ValidatedInventoryItemInput,
} from "@/lib/estoque/validators";

const DEFAULT_PAGE_SIZE = 12;
const MAX_PAGE_SIZE = 50;

type CategoryRow = Database["public"]["Tables"]["inventory_categories"]["Row"];
type ItemRow = Database["public"]["Tables"]["inventory_items"]["Row"];

function normalizeSearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function toNumeric(value: number | string | null | undefined): number {
  const n = typeof value === "number" ? value : Number(value ?? 0);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

function mapInventoryError(error: {
  code?: string;
  message?: string;
}): AppError {
  if (error.code === "23505") {
    return new AppError(
      "CONFLICT",
      "Já existe uma categoria de estoque com este nome.",
    );
  }
  if (error.code === "23503") {
    return new AppError(
      "CONFLICT",
      "Não é possível excluir esta categoria pois existem itens vinculados a ela.",
    );
  }
  if (error.code === "42501") {
    return new AppError("FORBIDDEN");
  }
  if (error.code === "23514") {
    return new AppError(
      "VALIDATION_ERROR",
      "Os dados informados violam uma regra de integridade do estoque.",
    );
  }
  return new AppError(
    "INTERNAL_ERROR",
    "Não foi possível concluir a operação no estoque.",
  );
}

function mapCategoryRow(
  row: CategoryRow,
  itemsCount: number,
): InventoryCategoryView {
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

function mapItemRow(
  row: ItemRow,
  categoryMap: Map<string, CategoryRow>,
): InventoryItemView {
  const category = row.category_id ? categoryMap.get(row.category_id) : null;
  const quantity = toNumeric(row.quantity);
  const minQuantity = toNumeric(row.min_quantity);
  return {
    id: row.id,
    organizationId: row.organization_id,
    itemType: row.item_type,
    categoryId: row.category_id,
    categoryName: category?.name ?? null,
    categoryIsActive: category ? category.is_active : null,
    name: row.name,
    quantity,
    minQuantity,
    isLowStock: isInventoryLowStock(quantity, minQuantity, row.is_active),
    isOutOfStock: isInventoryOutOfStock(quantity, row.is_active),
    location: row.location,
    notes: row.notes,
    isActive: row.is_active,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function listInventoryCategories(
  supabase: SupabaseClient<Database>,
  organizationId: string,
): Promise<InventoryCategoryView[]> {
  const [catRes, itemsRes] = await Promise.all([
    supabase
      .from("inventory_categories")
      .select("*")
      .eq("organization_id", organizationId)
      .order("is_active", { ascending: false })
      .order("name", { ascending: true }),
    supabase
      .from("inventory_items")
      .select("category_id")
      .eq("organization_id", organizationId),
  ]);

  if (catRes.error) {
    throw mapInventoryError(catRes.error);
  }
  if (itemsRes.error) {
    throw mapInventoryError(itemsRes.error);
  }

  const countByCat = new Map<string, number>();
  for (const row of itemsRes.data ?? []) {
    if (row.category_id) {
      countByCat.set(row.category_id, (countByCat.get(row.category_id) ?? 0) + 1);
    }
  }

  return (catRes.data ?? []).map((row) =>
    mapCategoryRow(row, countByCat.get(row.id) ?? 0),
  );
}

export async function createInventoryCategory(
  supabase: SupabaseClient<Database>,
  organizationId: string,
  actorId: string,
  input: ValidatedInventoryCategoryInput,
): Promise<InventoryCategoryView> {
  const { data, error } = await supabase
    .from("inventory_categories")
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
    throw mapInventoryError(error ?? {});
  }

  return mapCategoryRow(data, 0);
}

export async function updateInventoryCategory(
  supabase: SupabaseClient<Database>,
  organizationId: string,
  categoryId: string,
  actorId: string,
  input: ValidatedInventoryCategoryInput,
): Promise<InventoryCategoryView> {
  const { data, error } = await supabase
    .from("inventory_categories")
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
    throw mapInventoryError(error);
  }
  if (!data) {
    throw new AppError("NOT_FOUND", "Categoria de estoque não encontrada.");
  }

  const { count } = await supabase
    .from("inventory_items")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", organizationId)
    .eq("category_id", categoryId);

  return mapCategoryRow(data, count ?? 0);
}

export async function toggleInventoryCategoryStatus(
  supabase: SupabaseClient<Database>,
  organizationId: string,
  categoryId: string,
  actorId: string,
  isActive: boolean,
): Promise<InventoryCategoryView> {
  const { data, error } = await supabase
    .from("inventory_categories")
    .update({
      is_active: isActive,
      updated_by: actorId,
    })
    .eq("organization_id", organizationId)
    .eq("id", categoryId)
    .select("*")
    .maybeSingle();

  if (error) {
    throw mapInventoryError(error);
  }
  if (!data) {
    throw new AppError("NOT_FOUND", "Categoria de estoque não encontrada.");
  }

  const { count } = await supabase
    .from("inventory_items")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", organizationId)
    .eq("category_id", categoryId);

  return mapCategoryRow(data, count ?? 0);
}

export async function deleteInventoryCategory(
  supabase: SupabaseClient<Database>,
  organizationId: string,
  categoryId: string,
): Promise<void> {
  const { count, error: countError } = await supabase
    .from("inventory_items")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", organizationId)
    .eq("category_id", categoryId);

  if (countError) {
    throw mapInventoryError(countError);
  }
  if ((count ?? 0) > 0) {
    throw new AppError(
      "CONFLICT",
      "Não é possível excluir esta categoria pois existem itens vinculados a ela. Inative-a ou mova os itens antes.",
    );
  }

  const { error, count: deleted } = await supabase
    .from("inventory_categories")
    .delete({ count: "exact" })
    .eq("organization_id", organizationId)
    .eq("id", categoryId);

  if (error) {
    throw mapInventoryError(error);
  }
  if (!deleted) {
    throw new AppError("NOT_FOUND", "Categoria de estoque não encontrada.");
  }
}

export async function listInventoryItems(
  supabase: SupabaseClient<Database>,
  organizationId: string,
  filter: ListInventoryItemsFilter = {},
): Promise<ListInventoryItemsResult> {
  const page = Math.max(1, Math.floor(filter.page ?? 1));
  const pageSize = Math.min(
    MAX_PAGE_SIZE,
    Math.max(1, Math.floor(filter.pageSize ?? DEFAULT_PAGE_SIZE)),
  );

  const [catRes, itemsRes] = await Promise.all([
    supabase
      .from("inventory_categories")
      .select("*")
      .eq("organization_id", organizationId)
      .order("is_active", { ascending: false })
      .order("name", { ascending: true }),
    supabase
      .from("inventory_items")
      .select("*")
      .eq("organization_id", organizationId)
      .order("is_active", { ascending: false })
      .order("name", { ascending: true }),
  ]);

  if (catRes.error) {
    throw mapInventoryError(catRes.error);
  }
  if (itemsRes.error) {
    throw mapInventoryError(itemsRes.error);
  }

  const categoryRows = catRes.data ?? [];
  const itemRows = itemsRes.data ?? [];
  const categoryMap = new Map<string, CategoryRow>(
    categoryRows.map((c) => [c.id, c]),
  );

  const countByCat = new Map<string, number>();
  const locationMap = new Map<string, string>();
  const counts: InventorySummaryCounts = {
    all: itemRows.length,
    active: 0,
    inactive: 0,
    pecasCount: 0,
    pecasTotalQty: 0,
    equipamentosCount: 0,
    equipamentosTotalQty: 0,
    lowStockCount: 0,
    outOfStockCount: 0,
    locationsCount: 0,
  };

  const allViews: InventoryItemView[] = itemRows.map((row) => {
    const view = mapItemRow(row, categoryMap);
    if (view.categoryId) {
      countByCat.set(view.categoryId, (countByCat.get(view.categoryId) ?? 0) + 1);
    }
    if (view.isActive) {
      counts.active += 1;
    } else {
      counts.inactive += 1;
    }
    if (view.itemType === "peca") {
      counts.pecasCount += 1;
      if (view.isActive) {
        counts.pecasTotalQty =
          Math.round((counts.pecasTotalQty + view.quantity) * 100) / 100;
      }
    } else {
      counts.equipamentosCount += 1;
      if (view.isActive) {
        counts.equipamentosTotalQty =
          Math.round((counts.equipamentosTotalQty + view.quantity) * 100) / 100;
      }
    }
    if (view.isLowStock) counts.lowStockCount += 1;
    if (view.isOutOfStock) counts.outOfStockCount += 1;

    if (view.location) {
      const key = normalizeSearch(view.location);
      if (key && !locationMap.has(key)) {
        locationMap.set(key, view.location);
      }
    }
    return view;
  });

  const locations = Array.from(locationMap.values()).sort((a, b) =>
    a.localeCompare(b, "pt-BR"),
  );
  counts.locationsCount = locations.length;

  const categories = categoryRows.map((row) =>
    mapCategoryRow(row, countByCat.get(row.id) ?? 0),
  );

  const searchTerm = normalizeSearch(filter.search ?? "");
  const locationTerm = normalizeSearch(filter.location ?? "");

  const filtered = allViews.filter((item) => {
    if (filter.itemType === "peca" || filter.itemType === "equipamento") {
      if (item.itemType !== filter.itemType) return false;
    }
    if (filter.status === "active" && !item.isActive) return false;
    if (filter.status === "inactive" && item.isActive) return false;
    if (filter.categoryId && item.categoryId !== filter.categoryId) {
      return false;
    }
    if (locationTerm) {
      if (!item.location || normalizeSearch(item.location) !== locationTerm) {
        return false;
      }
    }
    if (filter.stockFilter === "low" && !item.isLowStock) return false;
    if (filter.stockFilter === "zero" && !item.isOutOfStock) return false;
    if (searchTerm) {
      const haystack = normalizeSearch(
        [
          item.name,
          item.categoryName ?? "",
          item.location ?? "",
          item.notes ?? "",
        ].join(" "),
      );
      if (!haystack.includes(searchTerm)) return false;
    }
    return true;
  });

  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, totalPages);
  const start = (safePage - 1) * pageSize;
  const items = filtered.slice(start, start + pageSize);

  return {
    items,
    categories,
    locations,
    total,
    page: safePage,
    pageSize,
    totalPages,
    counts,
  };
}

async function resolveCategoryMapForSingle(
  supabase: SupabaseClient<Database>,
  organizationId: string,
  categoryId: string | null,
): Promise<Map<string, CategoryRow>> {
  const map = new Map<string, CategoryRow>();
  if (!categoryId) return map;
  const { data } = await supabase
    .from("inventory_categories")
    .select("*")
    .eq("organization_id", organizationId)
    .eq("id", categoryId)
    .maybeSingle();
  if (data) map.set(data.id, data);
  return map;
}

export async function createInventoryItem(
  supabase: SupabaseClient<Database>,
  organizationId: string,
  actorId: string,
  input: ValidatedInventoryItemInput,
): Promise<InventoryItemView> {
  const { data, error } = await supabase
    .from("inventory_items")
    .insert({
      organization_id: organizationId,
      item_type: input.item_type,
      category_id: input.category_id,
      name: input.name,
      quantity: input.quantity,
      min_quantity: input.min_quantity,
      location: input.location,
      notes: input.notes,
      is_active: input.is_active,
      created_by: actorId,
      updated_by: actorId,
    })
    .select("*")
    .single();

  if (error || !data) {
    throw mapInventoryError(error ?? {});
  }

  const catMap = await resolveCategoryMapForSingle(
    supabase,
    organizationId,
    data.category_id,
  );
  return mapItemRow(data, catMap);
}

export async function updateInventoryItem(
  supabase: SupabaseClient<Database>,
  organizationId: string,
  itemId: string,
  actorId: string,
  input: ValidatedInventoryItemInput,
): Promise<InventoryItemView> {
  const { data, error } = await supabase
    .from("inventory_items")
    .update({
      item_type: input.item_type,
      category_id: input.category_id,
      name: input.name,
      quantity: input.quantity,
      min_quantity: input.min_quantity,
      location: input.location,
      notes: input.notes,
      is_active: input.is_active,
      updated_by: actorId,
    })
    .eq("organization_id", organizationId)
    .eq("id", itemId)
    .select("*")
    .maybeSingle();

  if (error) {
    throw mapInventoryError(error);
  }
  if (!data) {
    throw new AppError("NOT_FOUND", "Item de estoque não encontrado.");
  }

  const catMap = await resolveCategoryMapForSingle(
    supabase,
    organizationId,
    data.category_id,
  );
  return mapItemRow(data, catMap);
}

export async function adjustInventoryItemQuantity(
  supabase: SupabaseClient<Database>,
  organizationId: string,
  itemId: string,
  actorId: string,
  nextQuantity: number,
): Promise<InventoryItemView> {
  const safeQty = Math.max(0, Math.round(nextQuantity * 100) / 100);
  const { data, error } = await supabase
    .from("inventory_items")
    .update({
      quantity: safeQty,
      updated_by: actorId,
    })
    .eq("organization_id", organizationId)
    .eq("id", itemId)
    .select("*")
    .maybeSingle();

  if (error) {
    throw mapInventoryError(error);
  }
  if (!data) {
    throw new AppError("NOT_FOUND", "Item de estoque não encontrado.");
  }

  const catMap = await resolveCategoryMapForSingle(
    supabase,
    organizationId,
    data.category_id,
  );
  return mapItemRow(data, catMap);
}

export async function toggleInventoryItemStatus(
  supabase: SupabaseClient<Database>,
  organizationId: string,
  itemId: string,
  actorId: string,
  isActive: boolean,
): Promise<InventoryItemView> {
  const { data, error } = await supabase
    .from("inventory_items")
    .update({
      is_active: isActive,
      updated_by: actorId,
    })
    .eq("organization_id", organizationId)
    .eq("id", itemId)
    .select("*")
    .maybeSingle();

  if (error) {
    throw mapInventoryError(error);
  }
  if (!data) {
    throw new AppError("NOT_FOUND", "Item de estoque não encontrado.");
  }

  const catMap = await resolveCategoryMapForSingle(
    supabase,
    organizationId,
    data.category_id,
  );
  return mapItemRow(data, catMap);
}

export async function deleteInventoryItem(
  supabase: SupabaseClient<Database>,
  organizationId: string,
  itemId: string,
): Promise<void> {
  const { error, count } = await supabase
    .from("inventory_items")
    .delete({ count: "exact" })
    .eq("organization_id", organizationId)
    .eq("id", itemId);

  if (error) {
    throw mapInventoryError(error);
  }
  if (!count) {
    throw new AppError("NOT_FOUND", "Item de estoque não encontrado.");
  }
}

