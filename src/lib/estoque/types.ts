export type InventoryItemType = "peca" | "equipamento";

export type InventoryItemTypeFilter = "all" | InventoryItemType;

export type InventoryStatusFilter = "all" | "active" | "inactive";

export type InventoryStockFilter = "all" | "low" | "zero";

export const INVENTORY_ITEM_TYPE_LABELS: Record<InventoryItemType, string> = {
  peca: "Peça",
  equipamento: "Equipamento",
};

export interface InventoryCategoryView {
  id: string;
  organizationId: string;
  name: string;
  isActive: boolean;
  itemsCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface InventoryItemView {
  id: string;
  organizationId: string;
  itemType: InventoryItemType;
  categoryId: string | null;
  categoryName: string | null;
  categoryIsActive: boolean | null;
  name: string;
  quantity: number;
  minQuantity: number;
  isLowStock: boolean;
  isOutOfStock: boolean;
  location: string | null;
  notes: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface InventorySummaryCounts {
  all: number;
  active: number;
  inactive: number;
  pecasCount: number;
  pecasTotalQty: number;
  equipamentosCount: number;
  equipamentosTotalQty: number;
  lowStockCount: number;
  outOfStockCount: number;
  locationsCount: number;
}

export interface ListInventoryItemsFilter {
  search?: string;
  itemType?: InventoryItemTypeFilter;
  categoryId?: string;
  location?: string;
  status?: InventoryStatusFilter;
  stockFilter?: InventoryStockFilter;
  page?: number;
  pageSize?: number;
}

export interface ListInventoryItemsResult {
  items: InventoryItemView[];
  categories: InventoryCategoryView[];
  locations: string[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  counts: InventorySummaryCounts;
}

export const INVENTORY_UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidInventoryUuid(value: string): boolean {
  return INVENTORY_UUID_REGEX.test(value.trim());
}

export function isInventoryOutOfStock(
  quantity: number,
  isActive: boolean,
): boolean {
  return isActive && quantity <= 0;
}

export function isInventoryLowStock(
  quantity: number,
  minQuantity: number,
  isActive: boolean,
): boolean {
  if (!isActive) return false;
  if (quantity <= 0) return true;
  return minQuantity > 0 && quantity <= minQuantity;
}

export function formatInventoryQuantity(value: number): string {
  if (!Number.isFinite(value)) return "0";
  const rounded = Math.round(value * 100) / 100;
  const hasDecimals = Math.abs(rounded - Math.trunc(rounded)) > 1e-9;
  return new Intl.NumberFormat("pt-BR", {
    minimumFractionDigits: hasDecimals ? 1 : 0,
    maximumFractionDigits: 2,
  }).format(rounded);
}

