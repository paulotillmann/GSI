export type CatalogItemType = "produto" | "servico";

export type CatalogItemTypeFilter = "all" | CatalogItemType;

export type CatalogStatusFilter = "all" | "active" | "inactive";

export const CATALOG_ITEM_TYPE_LABELS: Record<CatalogItemType, string> = {
  produto: "Produto",
  servico: "Serviço",
};

export const COMMON_CATALOG_UNITS: readonly string[] = [
  "un",
  "m",
  "cx",
  "kit",
  "h",
  "serviço",
  "dia",
  "m²",
];

export interface ItemCategoryView {
  id: string;
  organizationId: string;
  name: string;
  isActive: boolean;
  itemsCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface CatalogItemView {
  id: string;
  organizationId: string;
  itemType: CatalogItemType;
  categoryId: string | null;
  categoryName: string | null;
  categoryIsActive: boolean | null;
  name: string;
  description: string | null;
  unit: string;
  basePrice: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CatalogSummaryCounts {
  all: number;
  produto: number;
  servico: number;
  active: number;
  inactive: number;
}

export interface ListCatalogItemsFilter {
  search?: string;
  itemType?: CatalogItemTypeFilter;
  categoryId?: string;
  status?: CatalogStatusFilter;
  page?: number;
  pageSize?: number;
}

export interface ListCatalogItemsResult {
  items: CatalogItemView[];
  categories: ItemCategoryView[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  counts: CatalogSummaryCounts;
}

/**
 * Contrato reutilizável pelo módulo de Orçamentos e Pedidos (SPEC-06).
 */
export interface CatalogSelectOption {
  id: string;
  itemType: CatalogItemType;
  categoryId: string | null;
  categoryName: string | null;
  name: string;
  description: string | null;
  unit: string;
  basePrice: number;
}

