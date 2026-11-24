import { describe, expect, it } from "vitest";
import {
  GSI_MODULES,
  type AuthContext,
  type ModuleKey,
  type ModulePermission,
} from "../src/lib/auth/guards";
import {
  GSI_NAV_ITEMS,
  getAuthorizedNavItems,
  getMobileTabItems,
  isNavItemActive,
  resolveRouteNavigationMeta,
} from "../src/lib/navigation/modules";
import { MockDashboardService } from "../src/lib/dashboard/service";
import { DASHBOARD_DEMO_NOTICE } from "../src/mocks/dashboard.fixtures";
import { formatCurrencyBrl } from "../src/lib/format/br";

function buildContext(
  role: "administrador" | "usuario",
  allowedOverrides: Partial<Record<ModuleKey, boolean>> = {},
): AuthContext {
  const permissions = {} as Record<ModuleKey, ModulePermission>;
  for (const key of GSI_MODULES) {
    const canView =
      role === "administrador"
        ? true
        : (allowedOverrides[key] ?? key === "dashboard");
    permissions[key] = {
      moduleKey: key,
      canView,
      canCreate: role === "administrador",
      canEdit: role === "administrador",
      canDelete: role === "administrador",
    };
  }
  return {
    userId: "user-1",
    organizationId: "org-1",
    role,
    status: "active",
    permissions,
  };
}

describe("SPEC-02 Navegação e permissões", () => {
  it("contém os 9 itens oficiais da SPEC-02 para administrador", () => {
    const adminCtx = buildContext("administrador");
    const items = getAuthorizedNavItems(adminCtx);
    expect(GSI_NAV_ITEMS).toHaveLength(9);
    expect(items.map((item) => item.label)).toEqual([
      "Dashboard",
      "Agenda",
      "Clientes",
      "Orçamentos e Pedidos",
      "Produtos e Serviços",
      "Bloco de Notas",
      "Lembretes",
      "Financeiro",
      "Configurações",
    ]);
  });

  it("oculta Financeiro e Configurações quando usuário não possui permissão", () => {
    const userCtx = buildContext("usuario", {
      dashboard: true,
      agenda: true,
      crm: true,
      financeiro: false,
      configuracoes: true, // Admin-only override deve bloquear mesmo se true no objeto
    });
    const keys = getAuthorizedNavItems(userCtx).map((item) => item.moduleKey);
    expect(keys).toEqual(["dashboard", "agenda", "crm"]);
    expect(keys).not.toContain("financeiro");
    expect(keys).not.toContain("configuracoes");
  });

  it("gera até 4 atalhos na tabbar mobile respeitando permissões", () => {
    const userCtx = buildContext("usuario", {
      dashboard: true,
      agenda: true,
      crm: false,
      orcamentos: true,
      lembretes: true,
      financeiro: false,
    });
    const tabs = getMobileTabItems(userCtx);
    expect(tabs.map((item) => item.moduleKey)).toEqual([
      "dashboard",
      "agenda",
      "orcamentos",
      "lembretes",
    ]);
  });

  it("identifica rota ativa corretamente em subrotas", () => {
    expect(isNavItemActive("/", "/")).toBe(true);
    expect(isNavItemActive("/agenda", "/")).toBe(false);
    expect(isNavItemActive("/configuracoes/usuarios", "/configuracoes/usuarios")).toBe(true);
    expect(isNavItemActive("/clientes/123", "/clientes")).toBe(true);
  });

  it("resolve breadcrumbs e título da topbar para o layout persistente", () => {
    const adminCtx = buildContext("administrador");
    const restrictedCtx = buildContext("usuario", { dashboard: false });
    expect(resolveRouteNavigationMeta("/", adminCtx)).toEqual({
      sectionLabel: "Dashboard",
    });
    expect(resolveRouteNavigationMeta("/", restrictedCtx)).toEqual({
      sectionLabel: "Início",
    });
    expect(resolveRouteNavigationMeta("/configuracoes/usuarios", adminCtx)).toEqual({
      sectionLabel: "Configurações",
      pageLabel: "Usuários",
    });
    expect(resolveRouteNavigationMeta("/orcamentos-pedidos", adminCtx)).toEqual({
      sectionLabel: "Orçamentos e Pedidos",
    });
  });
});

describe("SPEC-02 Dashboard demonstrativo (MockDashboardService)", () => {
  it("sinaliza explicitamente Dados demonstrativos e entrega 5 KPIs ao administrador", async () => {
    const service = new MockDashboardService();
    const snapshot = await service.getSnapshot(buildContext("administrador"));

    expect(snapshot.isDemo).toBe(true);
    expect(snapshot.notice).toBe(DASHBOARD_DEMO_NOTICE);
    expect(snapshot.canViewFinance).toBe(true);
    expect(snapshot.kpis.map((k) => k.id)).toEqual([
      "clientes",
      "orcamentos_abertos",
      "pedidos_execucao",
      "contas_pagar",
      "contas_receber",
    ]);
    expect(snapshot.commercialSeries["6m"].length).toBeGreaterThan(0);
    expect(snapshot.commercialSeries["6s"].length).toBeGreaterThan(0);
    expect(snapshot.quoteStatus.breakdown.length).toBe(4);
    expect(snapshot.cashflow?.series.length).toBeGreaterThan(0);
    expect(snapshot.appointments.length).toBeGreaterThan(0);
    expect(snapshot.reminders.length).toBeGreaterThan(0);
    for (const kpi of snapshot.kpis) {
      if (kpi.valueType === "currency") {
        expect(formatCurrencyBrl(kpi.value)).toContain("R$");
      }
    }
  });

  it("omite cards e série financeira quando usuário não tem permissão Financeiro", async () => {
    const service = new MockDashboardService();
    const snapshot = await service.getSnapshot(
      buildContext("usuario", { dashboard: true, financeiro: false }),
    );

    expect(snapshot.canViewFinance).toBe(false);
    expect(snapshot.cashflow).toBeNull();
    expect(snapshot.kpis.map((k) => k.id)).toEqual([
      "clientes",
      "orcamentos_abertos",
      "pedidos_execucao",
    ]);
  });
});

