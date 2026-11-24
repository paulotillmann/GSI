import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import {
  GSI_MODULES,
  assertModulePermission,
  hasModulePermission,
  type AuthContext,
  type ModuleKey,
  type ModulePermission,
} from "@/lib/auth/guards";
import { AppError } from "@/lib/errors/app-error";
import {
  GSI_NAV_ITEMS,
  resolveRouteNavigationMeta,
} from "@/lib/navigation/modules";
import {
  CatalogValidationError,
  validateCatalogItemInput,
  validateCategoryInput,
} from "@/lib/catalogo/validators";
import {
  createItemCategory,
  deleteCatalogItemSafe,
  deleteItemCategorySafe,
  listActiveCatalogItemsForSelect,
} from "@/lib/catalogo/repository";

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "22222222-2222-4222-8222-222222222222";
const CAT_PROD_ID = "33333333-3333-4333-8333-333333333331";
const CAT_SERV_ID = "33333333-3333-4333-8333-333333333332";

function buildUserContext(
  catalogoPerm: Partial<ModulePermission>,
  role: "administrador" | "usuario" = "usuario",
): AuthContext {
  const permissions = {} as Record<ModuleKey, ModulePermission>;
  for (const key of GSI_MODULES) {
    permissions[key] = {
      moduleKey: key,
      canView: role === "administrador",
      canCreate: role === "administrador",
      canEdit: role === "administrador",
      canDelete: role === "administrador",
    };
  }
  if (role === "usuario") {
    permissions.catalogo = {
      moduleKey: "catalogo",
      canView: Boolean(catalogoPerm.canView),
      canCreate: Boolean(catalogoPerm.canCreate),
      canEdit: Boolean(catalogoPerm.canEdit),
      canDelete: Boolean(catalogoPerm.canDelete),
    };
  }
  return {
    userId: USER_ID,
    organizationId: ORG_ID,
    role,
    status: "active",
    permissions,
  };
}

describe("SPEC-05 — Catálogo de Produtos, Serviços e Categorias", () => {
  it("valida produtos e serviços com preço decimal BRL >= 0 e sem campos de estoque", () => {
    const product = validateCatalogItemInput({
      itemType: "produto",
      categoryId: CAT_PROD_ID,
      name: "Disjuntor Tripolar DIN 63A",
      description: "Curva C 6kA",
      unit: "un",
      basePrice: "1.250,90",
    });

    expect(product.item_type).toBe("produto");
    expect(product.base_price).toBe("1250.90");
    expect(product.unit).toBe("un");
    expect(product).not.toHaveProperty("stock");

    const service = validateCatalogItemInput({
      itemType: "servico",
      categoryId: CAT_SERV_ID,
      name: "Instalação de Quadro Geral",
      unit: "serviço",
      basePrice: 0,
    });

    expect(service.item_type).toBe("servico");
    expect(service.base_price).toBe("0.00");
    expect(service.description).toBeNull();

    expect(() =>
      validateCatalogItemInput({
        itemType: "produto",
        categoryId: CAT_PROD_ID,
        name: "Item Negativo",
        unit: "un",
        basePrice: "-15,00",
      }),
    ).toThrow(CatalogValidationError);

    expect(() =>
      validateCatalogItemInput({
        itemType: "invalido",
        categoryId: "",
        name: "A",
        unit: "",
        basePrice: "abc",
      }),
    ).toThrow(CatalogValidationError);

    expect(() => validateCategoryInput({ name: "X" })).toThrow(
      CatalogValidationError,
    );
  });

  it("mapeia conflito 23505 de categoria duplicada para erro de validação", async () => {
    const fakeSupabase = {
      from: vi.fn().mockReturnValue({
        insert: vi.fn().mockReturnValue({
          select: vi.fn().mockReturnValue({
            single: vi.fn().mockResolvedValue({
              data: null,
              error: { code: "23505", message: "duplicate key" },
            }),
          }),
        }),
      }),
    } as unknown as SupabaseClient<Database>;

    await expect(
      createItemCategory(fakeSupabase, ORG_ID, USER_ID, {
        name: "Manutenção",
        is_active: true,
      }),
    ).rejects.toThrow(CatalogValidationError);
  });

  it("impede exclusão de categoria com itens vinculados e de item referenciado em orçamentos (preferir inativação)", async () => {
    const fakeCatDeleteSupabase = {
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            eq: vi.fn().mockResolvedValue({ count: 3 }),
          }),
        }),
      }),
    } as unknown as SupabaseClient<Database>;

    await expect(
      deleteItemCategorySafe(fakeCatDeleteSupabase, ORG_ID, CAT_PROD_ID),
    ).rejects.toMatchObject({ code: "CONFLICT" });

    const fakeItemDeleteSupabase = {
      from: vi.fn().mockReturnValue({
        delete: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            eq: vi.fn().mockResolvedValue({
              error: { code: "23503", message: "foreign key violation" },
            }),
          }),
        }),
      }),
    } as unknown as SupabaseClient<Database>;

    await expect(
      deleteCatalogItemSafe(
        fakeItemDeleteSupabase,
        ORG_ID,
        "44444444-4444-4444-8444-444444444444",
      ),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("lista produtos e serviços ativos coexistindo para seleção em orçamentos (SPEC-06)", async () => {
    const fakeSupabase = {
      from: vi.fn().mockImplementation((table: string) => {
        if (table === "catalog_items") {
          return {
            select: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                eq: vi.fn().mockReturnValue({
                  order: vi.fn().mockReturnValue({
                    order: vi.fn().mockReturnValue({
                      limit: vi.fn().mockResolvedValue({
                        data: [
                          {
                            id: "55555555-5555-4555-8555-555555555551",
                            organization_id: ORG_ID,
                            item_type: "produto",
                            category_id: CAT_PROD_ID,
                            name: "Cabo Flexível 6mm",
                            description: "Rolo 100m",
                            unit: "m",
                            base_price: 8.5,
                            is_active: true,
                            created_by: USER_ID,
                            updated_by: USER_ID,
                            created_at: "2026-11-16T12:00:00Z",
                            updated_at: "2026-11-16T12:00:00Z",
                          },
                          {
                            id: "55555555-5555-4555-8555-555555555552",
                            organization_id: ORG_ID,
                            item_type: "servico",
                            category_id: CAT_SERV_ID,
                            name: "Manutenção Preventiva QGBT",
                            description: null,
                            unit: "serviço",
                            base_price: 450,
                            is_active: true,
                            created_by: USER_ID,
                            updated_by: USER_ID,
                            created_at: "2026-11-16T12:00:00Z",
                            updated_at: "2026-11-16T12:00:00Z",
                          },
                        ],
                        error: null,
                      }),
                    }),
                  }),
                }),
              }),
            }),
          };
        }
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              order: vi.fn().mockReturnValue({
                order: vi.fn().mockResolvedValue({
                  data: [
                    {
                      id: CAT_PROD_ID,
                      organization_id: ORG_ID,
                      name: "Elétrica Industrial",
                      is_active: true,
                      created_by: null,
                      updated_by: null,
                      created_at: "2026-11-16T12:00:00Z",
                      updated_at: "2026-11-16T12:00:00Z",
                    },
                    {
                      id: CAT_SERV_ID,
                      organization_id: ORG_ID,
                      name: "Manutenção",
                      is_active: true,
                      created_by: null,
                      updated_by: null,
                      created_at: "2026-11-16T12:00:00Z",
                      updated_at: "2026-11-16T12:00:00Z",
                    },
                  ],
                  error: null,
                }),
              }),
            }),
          }),
        };
      }),
    } as unknown as SupabaseClient<Database>;

    const options = await listActiveCatalogItemsForSelect(fakeSupabase, ORG_ID);
    expect(options).toHaveLength(2);
    expect(options.map((o) => o.itemType)).toEqual(["produto", "servico"]);
    expect(options[0].categoryName).toBe("Elétrica Industrial");
    expect(options[1].basePrice).toBe(450);
  });

  it("valida RBAC fechado para módulo catalogo e navegação ativa sem marcador futuro", () => {
    const readOnlyCtx = buildUserContext({ canView: true });
    expect(hasModulePermission(readOnlyCtx, "catalogo", "view")).toBe(true);
    expect(hasModulePermission(readOnlyCtx, "catalogo", "create")).toBe(false);
    expect(() =>
      assertModulePermission(readOnlyCtx, "catalogo", "edit"),
    ).toThrow(AppError);

    const deniedCtx = buildUserContext({ canView: false });
    expect(hasModulePermission(deniedCtx, "catalogo", "view")).toBe(false);

    const navItem = GSI_NAV_ITEMS.find((item) => item.moduleKey === "catalogo");
    expect(navItem?.futureSpecLabel).toBeUndefined();
    expect(resolveRouteNavigationMeta("/produtos-servicos")).toEqual({
      sectionLabel: "Produtos e Serviços",
    });
  });
});

