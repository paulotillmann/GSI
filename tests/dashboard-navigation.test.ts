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
import {
  MockDashboardService,
  SupabaseDashboardService,
  dashboardService,
} from "../src/lib/dashboard/service";
import {
  buildRealDashboardSnapshot,
  buildTopbarNotifications,
} from "../src/lib/dashboard/projection";
import { DASHBOARD_LIVE_NOTICE } from "../src/lib/dashboard/types";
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
  it("contém os 14 itens oficiais (incluindo Bloco de Tarefas, Anotações de Serviços, Estoque, Diário de Trabalho e Fluxo de Caixa Online) para administrador", () => {
    const adminCtx = buildContext("administrador");
    const items = getAuthorizedNavItems(adminCtx);
    expect(GSI_NAV_ITEMS).toHaveLength(14);
    expect(items.map((item) => item.label)).toEqual([
      "Dashboard",
      "Clientes",
      "Estoque",
      "Produtos e Serviços",
      "Orçamentos e Pedidos",
      "Bloco de Notas",
      "Bloco de Tarefas",
      "Anotações de Serviços",
      "Agenda",
      "Lembretes",
      "Diário de Trabalho",
      "Financeiro",
      "Fluxo de Caixa Online",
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
    expect(keys).toEqual(["dashboard", "crm", "agenda"]);
    expect(keys).not.toContain("financeiro");
    expect(keys).not.toContain("configuracoes");
  });

  it("gera até 4 atalhos na tabbar mobile priorizando Bloco de Tarefas e Anotações de Serviços no lugar de Agenda e Clientes", () => {
    const adminTabs = getMobileTabItems(buildContext("administrador"));
    expect(adminTabs.map((item) => item.moduleKey)).toEqual([
      "dashboard",
      "tarefas",
      "anotacoes_servicos",
      "orcamentos",
    ]);

    const userCtx = buildContext("usuario", {
      dashboard: true,
      tarefas: true,
      anotacoes_servicos: true,
      agenda: true,
      crm: false,
      orcamentos: true,
      lembretes: true,
      financeiro: false,
    });
    const tabs = getMobileTabItems(userCtx);
    expect(tabs.map((item) => item.moduleKey)).toEqual([
      "dashboard",
      "tarefas",
      "anotacoes_servicos",
      "orcamentos",
    ]);
  });

  it("identifica rota ativa corretamente em subrotas", () => {
    expect(isNavItemActive("/", "/")).toBe(true);
    expect(isNavItemActive("/agenda", "/")).toBe(false);
    expect(isNavItemActive("/configuracoes/usuarios", "/configuracoes/usuarios")).toBe(true);
    expect(isNavItemActive("/clientes/123", "/clientes")).toBe(true);
    expect(isNavItemActive("/financeiro", "/financeiro")).toBe(true);
    expect(isNavItemActive("/financeiro/fluxo-online", "/financeiro")).toBe(false);
    expect(
      isNavItemActive("/financeiro/fluxo-online", "/financeiro/fluxo-online"),
    ).toBe(true);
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
    expect(resolveRouteNavigationMeta("/bloco-de-tarefas", adminCtx)).toEqual({
      sectionLabel: "Bloco de Tarefas",
    });
    expect(
      resolveRouteNavigationMeta("/anotacoes-de-servicos", adminCtx),
    ).toEqual({
      sectionLabel: "Anotações de Serviços",
    });
    expect(
      resolveRouteNavigationMeta("/financeiro/fluxo-online", adminCtx),
    ).toEqual({
      sectionLabel: "Financeiro",
      pageLabel: "Fluxo de Caixa Online",
    });
  });
});

describe("SPEC-15 Dashboard em produção (SupabaseDashboardService — zero fixtures)", () => {
  it("usa SupabaseDashboardService como provider padrão de produção", () => {
    expect(dashboardService).toBeInstanceOf(SupabaseDashboardService);
  });

  it("retorna zeros e estados vazios honestos quando banco está vazio (nunca injeta fixtures)", () => {
    const adminCtx = buildContext("administrador");
    const snapshot = buildRealDashboardSnapshot(
      adminCtx,
      {
        clients: [],
        quotes: [],
        orders: [],
        installments: [],
        cashMovements: [],
        appointments: [],
        reminders: [],
      },
      new Date("2026-11-26T15:00:00-03:00"),
    );

    expect(snapshot.isDemo).toBe(false);
    expect(snapshot.notice).toBe(DASHBOARD_LIVE_NOTICE);
    expect(snapshot.kpis.map((k) => [k.id, k.value])).toEqual([
      ["clientes", 0],
      ["orcamentos_abertos", 0],
      ["pedidos_execucao", 0],
      ["contas_pagar", 0],
      ["contas_receber", 0],
    ]);
    expect(snapshot.quoteStatus?.totalCount).toBe(0);
    expect(snapshot.quoteStatus?.approvalRatePct).toBe(0);
    expect(snapshot.cashflow?.totalInflow).toBe(0);
    expect(snapshot.cashflow?.totalOutflow).toBe(0);
    expect(snapshot.cashflow?.netBalance).toBe(0);
    expect(snapshot.appointments).toEqual([]);
    expect(snapshot.reminders).toEqual([]);
    expect(snapshot.tasks).toEqual([]);
    expect(snapshot.serviceNotes).toEqual([]);
    expect(snapshot.notifications).toEqual([]);
  });

  it("calcula indicadores reais (incluindo baixas parciais e caixa realizado) respeitando permissões", () => {
    const adminCtx = buildContext("administrador");
    const now = new Date("2026-11-26T10:00:00-03:00");
    const snapshot = buildRealDashboardSnapshot(
      adminCtx,
      {
        clients: [
          { id: "c1", is_active: true, created_at: "2026-11-05T12:00:00-03:00" },
          { id: "c2", is_active: true, created_at: "2026-10-01T12:00:00-03:00" },
          { id: "c3", is_active: false, created_at: "2026-11-10T12:00:00-03:00" },
        ],
        quotes: [
          { id: "q1", status: "aprovado", total: "5000.00", created_at: "2026-11-10T12:00:00-03:00" },
          { id: "q2", status: "enviado", total: "2500.50", created_at: "2026-11-20T12:00:00-03:00" },
        ],
        orders: [
          { id: "o1", status: "em_execucao", total: "5000.00", created_at: "2026-11-12T12:00:00-03:00" },
        ],
        installments: [
          {
            id: "i1",
            direction: "payable",
            amount: "1000.00",
            settled_amount: "400.00",
            due_date: "2026-11-25",
            status: "parcial",
          },
          {
            id: "i2",
            direction: "receivable",
            amount: "3000.00",
            settled_amount: "1000.00",
            due_date: "2026-11-26",
            status: "parcial",
          },
        ],
        cashMovements: [
          {
            id: "m1",
            movement_type: "receita",
            amount: "1000.00",
            status: "realizado",
            effective_at: "2026-11-20T12:00:00-03:00",
          },
          {
            id: "m2",
            movement_type: "despesa",
            amount: "400.00",
            status: "realizado",
            effective_at: "2026-11-21T12:00:00-03:00",
          },
          {
            id: "m3",
            movement_type: "despesa",
            amount: "9999.00",
            status: "cancelado",
            effective_at: "2026-11-22T12:00:00-03:00",
          },
        ],
        appointments: [
          {
            id: "a1",
            title: "Vistoria QGBT",
            kind: "visita_tecnica",
            status: "scheduled",
            starts_at: "2026-11-26T14:00:00-03:00",
            ends_at: "2026-11-26T15:30:00-03:00",
            clientName: "Cliente Real Ltda",
            technicianNames: ["Técnico Carlos"],
          },
        ],
        reminders: [
          {
            id: "r1",
            title: "Ligar para aprovação",
            description: "Confirmar disjuntores",
            due_at: "2026-11-26T16:00:00-03:00",
            status: "pending",
            origin: "whatsapp_agent",
            source_type: "agent_whatsapp",
            clientName: "Cliente Real Ltda",
          },
        ],
        tasks: [
          {
            id: "t1",
            description: "Comprar cabo 10mm",
            is_completed: false,
            is_sent: false,
          },
          {
            id: "t2",
            description: "Revisar quadro",
            is_completed: true,
            is_sent: false,
          },
          {
            id: "t3",
            description: "Enviar nota",
            is_completed: false,
            is_sent: true,
          },
          {
            id: "t4",
            description: "Tarefa finalizada",
            is_completed: true,
            is_sent: true,
          },
        ],
        serviceNotes: [
          {
            id: "s1",
            description: "Trocar disjuntor 63A",
            is_completed: false,
          },
          {
            id: "s2",
            description: "Instalação concluída",
            is_completed: true,
          },
        ],
      },
      now,
    );

    expect(snapshot.isDemo).toBe(false);
    expect(snapshot.kpis.find((k) => k.id === "clientes")?.value).toBe(2);
    expect(snapshot.kpis.find((k) => k.id === "orcamentos_abertos")?.value).toBe(1);
    expect(snapshot.kpis.find((k) => k.id === "pedidos_execucao")?.value).toBe(1);
    expect(snapshot.kpis.find((k) => k.id === "contas_pagar")?.value).toBe(600);
    expect(snapshot.kpis.find((k) => k.id === "contas_receber")?.value).toBe(2000);
    expect(snapshot.quoteStatus?.approvalRatePct).toBe(50);
    expect(snapshot.cashflow?.totalInflow).toBe(1000);
    expect(snapshot.cashflow?.totalOutflow).toBe(400);
    expect(snapshot.cashflow?.netBalance).toBe(600);
    expect(snapshot.appointments).toHaveLength(1);
    expect(snapshot.reminders).toHaveLength(1);
    expect(snapshot.reminders[0].sourceLabel).toBe("WhatsApp");
    expect(snapshot.tasks).toEqual([
      {
        id: "t1",
        description: "Comprar cabo 10mm",
        statusLabel: "Não concluída · Não enviada",
        badgeLabel: "Pendente",
        priorityTone: "warn",
        pillTone: "warn",
      },
      {
        id: "t2",
        description: "Revisar quadro",
        statusLabel: "Concluída · Não enviada",
        badgeLabel: "Concluída",
        priorityTone: "accent",
        pillTone: "info",
      },
      {
        id: "t3",
        description: "Enviar nota",
        statusLabel: "Não concluída · Enviada",
        badgeLabel: "Enviada",
        priorityTone: "accent",
        pillTone: "accent",
      },
    ]);
    expect(snapshot.serviceNotes).toEqual([
      {
        id: "s1",
        description: "Trocar disjuntor 63A",
        statusLabel: "Serviço não concluído",
        badgeLabel: "Pendente",
        priorityTone: "warn",
        pillTone: "warn",
      },
    ]);
    expect(snapshot.notifications.length).toBeGreaterThan(0);
  });

  it("bloqueia KPIs, gráficos e notificações de módulos sem permissão", () => {
    const restrictedCtx = buildContext("usuario", {
      dashboard: true,
      crm: true,
      orcamentos: false,
      agenda: false,
      lembretes: false,
      tarefas: false,
      anotacoes_servicos: false,
      financeiro: false,
    });

    const snapshot = buildRealDashboardSnapshot(
      restrictedCtx,
      {
        clients: [{ id: "c1", is_active: true, created_at: "2026-11-05T12:00:00-03:00" }],
        quotes: [{ id: "q1", status: "aprovado", total: "5000.00", created_at: "2026-11-10T12:00:00-03:00" }],
        orders: [{ id: "o1", status: "em_execucao", total: "5000.00", created_at: "2026-11-12T12:00:00-03:00" }],
        installments: [
          {
            id: "i1",
            direction: "payable",
            amount: "1000.00",
            settled_amount: "0",
            due_date: "2026-11-26",
            status: "aberto",
          },
        ],
        cashMovements: [
          {
            id: "m1",
            movement_type: "receita",
            amount: "1000.00",
            status: "realizado",
            effective_at: "2026-11-20T12:00:00-03:00",
          },
        ],
        appointments: [
          {
            id: "a1",
            title: "Visita privada",
            kind: "visita_tecnica",
            status: "scheduled",
            starts_at: "2026-11-26T14:00:00-03:00",
            ends_at: "2026-11-26T15:00:00-03:00",
            clientName: "Cliente",
            technicianNames: [],
          },
        ],
        reminders: [
          {
            id: "r1",
            title: "Lembrete privado",
            description: null,
            due_at: "2026-11-26T16:00:00-03:00",
            status: "pending",
            origin: "web",
            source_type: "manual",
          },
        ],
        tasks: [
          {
            id: "t1",
            description: "Tarefa restrita",
            is_completed: false,
            is_sent: false,
          },
        ],
        serviceNotes: [
          {
            id: "s1",
            description: "Serviço restrito",
            is_completed: false,
          },
        ],
      },
      new Date("2026-11-26T10:00:00-03:00"),
    );

    expect(snapshot.kpis.map((k) => k.id)).toEqual(["clientes"]);
    expect(snapshot.commercialSeries).toBeNull();
    expect(snapshot.quoteStatus).toBeNull();
    expect(snapshot.cashflow).toBeNull();
    expect(snapshot.appointments).toEqual([]);
    expect(snapshot.reminders).toEqual([]);
    expect(snapshot.tasks).toEqual([]);
    expect(snapshot.serviceNotes).toEqual([]);
    expect(
      buildTopbarNotifications({
        ctx: restrictedCtx,
        appointments: [],
        reminders: [],
        installments: [],
      }),
    ).toEqual([]);
  });
});

describe("SPEC-02 MockDashboardService (contrato legado isolado)", () => {
  it("sinaliza explicitamente Dados demonstrativos quando instanciado em teste isolado", async () => {
    const service = new MockDashboardService();
    const snapshot = await service.getSnapshot(buildContext("administrador"));

    expect(snapshot.isDemo).toBe(true);
    expect(snapshot.notice).toBe(DASHBOARD_DEMO_NOTICE);
    expect(snapshot.canViewFinance).toBe(true);
    for (const kpi of snapshot.kpis) {
      if (kpi.valueType === "currency") {
        expect(formatCurrencyBrl(kpi.value)).toContain("R$");
      }
    }
  });
});
