import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import {
  GSI_MODULES,
  hasModulePermission,
  type AuthContext,
  type ModuleKey,
  type ModulePermission,
} from "@/lib/auth/guards";
import {
  GSI_NAV_ITEMS,
  resolveRouteNavigationMeta,
} from "@/lib/navigation/modules";
import {
  formatInventoryQuantity,
  isInventoryLowStock,
  isInventoryOutOfStock,
} from "@/lib/estoque/types";
import {
  InventoryValidationError,
  validateInventoryCategoryInput,
  validateInventoryItemInput,
} from "@/lib/estoque/validators";
import { listInventoryItems } from "@/lib/estoque/repository";

function buildContext(
  estoquePerm: Partial<ModulePermission>,
  role: "administrador" | "usuario" = "usuario",
): AuthContext {
  const permissions = {} as Record<ModuleKey, ModulePermission>;
  for (const key of GSI_MODULES) {
    permissions[key] = {
      moduleKey: key,
      canView: key === "dashboard",
      canCreate: false,
      canEdit: false,
      canDelete: false,
    };
  }
  permissions.estoque = {
    moduleKey: "estoque",
    canView: Boolean(estoquePerm.canView),
    canCreate: Boolean(estoquePerm.canCreate),
    canEdit: Boolean(estoquePerm.canEdit),
    canDelete: Boolean(estoquePerm.canDelete),
  };

  return {
    userId: "user-estoque-1",
    organizationId: "org-1",
    role,
    status: "active",
    permissions,
  };
}

describe("Módulo Estoque — Navegação, RBAC, Validação e Listagem", () => {
  it("posiciona Estoque no grupo operacional logo abaixo de Clientes", () => {
    const operacionalItems = GSI_NAV_ITEMS.filter(
      (item) => item.group === "operacional",
    );
    const crmIdx = operacionalItems.findIndex((i) => i.moduleKey === "crm");
    const estoqueIdx = operacionalItems.findIndex(
      (i) => i.moduleKey === "estoque",
    );

    expect(crmIdx).toBeGreaterThanOrEqual(0);
    expect(estoqueIdx).toBe(crmIdx + 1);
    expect(operacionalItems[estoqueIdx]).toMatchObject({
      moduleKey: "estoque",
      label: "Estoque",
      href: "/estoque",
      group: "operacional",
    });

    const meta = resolveRouteNavigationMeta(
      "/estoque",
      buildContext({ canView: true }),
    );
    expect(meta).toEqual({ sectionLabel: "Estoque" });
  });

  it("respeita permissões RBAC do módulo estoque", () => {
    const viewer = buildContext({ canView: true });
    expect(hasModulePermission(viewer, "estoque", "view")).toBe(true);
    expect(hasModulePermission(viewer, "estoque", "create")).toBe(false);
    expect(hasModulePermission(viewer, "estoque", "edit")).toBe(false);
    expect(hasModulePermission(viewer, "estoque", "delete")).toBe(false);

    const admin = buildContext({}, "administrador");
    expect(hasModulePermission(admin, "estoque", "delete")).toBe(true);
  });

  it("valida entrada de peça/equipamento e categoria de estoque", () => {
    const cat = validateInventoryCategoryInput({
      name: "  Ferramentas   elétricas ",
      isActive: true,
    });
    expect(cat).toEqual({ name: "Ferramentas elétricas", is_active: true });

    const item = validateInventoryItemInput({
      itemType: "equipamento",
      categoryId: "11111111-1111-4111-8111-111111111111",
      name: "  Multímetro Fluke 117 ",
      quantity: "3,5",
      minQuantity: "1",
      location: "  Van 01 ",
      notes: "Calibrado em novembro",
      isActive: true,
    });

    expect(item).toEqual({
      item_type: "equipamento",
      category_id: "11111111-1111-4111-8111-111111111111",
      name: "Multímetro Fluke 117",
      quantity: 3.5,
      min_quantity: 1,
      location: "Van 01",
      notes: "Calibrado em novembro",
      is_active: true,
    });

    expect(() =>
      validateInventoryItemInput({
        itemType: "invalido",
        name: "A",
        quantity: "-2",
        minQuantity: "-1",
      }),
    ).toThrow(InventoryValidationError);
  });

  it("calcula alertas de estoque baixo, zerado e formatação pt-BR", () => {
    expect(isInventoryOutOfStock(0, true)).toBe(true);
    expect(isInventoryOutOfStock(0, false)).toBe(false);
    expect(isInventoryLowStock(2, 5, true)).toBe(true);
    expect(isInventoryLowStock(5, 5, true)).toBe(true);
    expect(isInventoryLowStock(6, 5, true)).toBe(false);
    expect(isInventoryLowStock(2, 0, true)).toBe(false);
    expect(isInventoryLowStock(0, 0, true)).toBe(true);
    expect(formatInventoryQuantity(12)).toBe("12");
    expect(formatInventoryQuantity(12.5)).toBe("12,5");
  });

  it("calcula KPIs separados de peças e equipamentos, locais distintos e filtros no repositório", async () => {
    const categories = [
      {
        id: "cat-1",
        organization_id: "org-1",
        name: "Proteção",
        is_active: true,
        created_by: null,
        updated_by: null,
        created_at: "2026-12-01T00:00:00Z",
        updated_at: "2026-12-01T00:00:00Z",
      },
      {
        id: "cat-2",
        organization_id: "org-1",
        name: "Medição",
        is_active: true,
        created_by: null,
        updated_by: null,
        created_at: "2026-12-01T00:00:00Z",
        updated_at: "2026-12-01T00:00:00Z",
      },
    ];

    const items = [
      {
        id: "item-1",
        organization_id: "org-1",
        item_type: "peca",
        category_id: "cat-1",
        name: "Disjuntor 63A",
        quantity: "10.00",
        min_quantity: "4.00",
        location: "Almoxarifado",
        notes: null,
        is_active: true,
        created_by: null,
        updated_by: null,
        created_at: "2026-12-01T00:00:00Z",
        updated_at: "2026-12-01T00:00:00Z",
      },
      {
        id: "item-2",
        organization_id: "org-1",
        item_type: "peca",
        category_id: "cat-1",
        name: "DPS 275V",
        quantity: "2.00",
        min_quantity: "3.00",
        location: "Van 01",
        notes: "Repor urgente",
        is_active: true,
        created_by: null,
        updated_by: null,
        created_at: "2026-12-01T00:00:00Z",
        updated_at: "2026-12-01T00:00:00Z",
      },
      {
        id: "item-3",
        organization_id: "org-1",
        item_type: "equipamento",
        category_id: "cat-2",
        name: "Alicate Amperímetro",
        quantity: "0.00",
        min_quantity: "1.00",
        location: "Van 01",
        notes: null,
        is_active: true,
        created_by: null,
        updated_by: null,
        created_at: "2026-12-01T00:00:00Z",
        updated_at: "2026-12-01T00:00:00Z",
      },
    ];

    const makeChain = (rows: unknown[]) => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        order: () => chain,
        then: (resolve: (value: { data: unknown[]; error: null }) => void) =>
          resolve({ data: rows, error: null }),
      };
      return chain;
    };

    const mockSupabase = {
      from: (table: string) =>
        table === "inventory_categories"
          ? makeChain(categories)
          : makeChain(items),
    } as unknown as SupabaseClient<Database>;

    const result = await listInventoryItems(mockSupabase, "org-1", {
      stockFilter: "low",
      location: "Van 01",
    });

    expect(result.counts).toEqual({
      all: 3,
      active: 3,
      inactive: 0,
      pecasCount: 2,
      pecasTotalQty: 12,
      equipamentosCount: 1,
      equipamentosTotalQty: 0,
      lowStockCount: 2,
      outOfStockCount: 1,
      locationsCount: 2,
    });
    expect(result.locations).toEqual(["Almoxarifado", "Van 01"]);
    expect(result.items.map((i) => i.id)).toEqual(["item-2", "item-3"]);
    expect(result.categories.find((c) => c.id === "cat-1")?.itemsCount).toBe(2);
  });
});

