import {
  hasModulePermission,
  type AuthContext,
  type ModuleKey,
} from "@/lib/auth/guards";

export type NavGroupKey =
  | "operacional"
  | "assistente"
  | "financeiro"
  | "sistema";

export type NavIconKey = ModuleKey | "fluxo_online";

export interface NavModuleItem {
  moduleKey: ModuleKey;
  iconKey?: NavIconKey;
  label: string;
  shortLabel: string;
  href: string;
  group: NavGroupKey;
  futureSpecLabel?: string;
}

export const NAV_GROUP_LABELS: Record<NavGroupKey, string> = {
  operacional: "OPERACIONAL",
  assistente: "ASSISTENTE",
  financeiro: "FINANCEIRO",
  sistema: "SISTEMA",
};

/**
 * Inventário oficial da navegação do GSI (SPEC-02).
 * Ordem e nomenclatura vinculadas aos moduleKeys da SPEC-01.
 */
export const GSI_NAV_ITEMS: readonly NavModuleItem[] = [
  {
    moduleKey: "dashboard",
    label: "Dashboard",
    shortLabel: "Início",
    href: "/",
    group: "operacional",
  },
  {
    moduleKey: "crm",
    label: "Clientes",
    shortLabel: "Clientes",
    href: "/clientes",
    group: "operacional",
  },
  {
    moduleKey: "estoque",
    label: "Estoque",
    shortLabel: "Estoque",
    href: "/estoque",
    group: "operacional",
  },
  {
    moduleKey: "catalogo",
    label: "Produtos e Serviços",
    shortLabel: "Catálogo",
    href: "/produtos-servicos",
    group: "operacional",
  },
  {
    moduleKey: "orcamentos",
    label: "Orçamentos e Pedidos",
    shortLabel: "Orçamentos",
    href: "/orcamentos-pedidos",
    group: "operacional",
  },
  {
    moduleKey: "notas",
    label: "Bloco de Notas",
    shortLabel: "Notas",
    href: "/bloco-de-notas",
    group: "assistente",
  },
  {
    moduleKey: "tarefas",
    label: "Bloco de Tarefas",
    shortLabel: "Tarefas",
    href: "/bloco-de-tarefas",
    group: "assistente",
  },
  {
    moduleKey: "anotacoes_servicos",
    label: "Anotações de Serviços",
    shortLabel: "Serviços",
    href: "/anotacoes-de-servicos",
    group: "assistente",
  },
  {
    moduleKey: "agenda",
    label: "Agenda",
    shortLabel: "Agenda",
    href: "/agenda",
    group: "assistente",
  },
  {
    moduleKey: "lembretes",
    label: "Lembretes",
    shortLabel: "Lembretes",
    href: "/lembretes",
    group: "assistente",
  },
  {
    moduleKey: "diario_trabalho",
    label: "Diário de Trabalho",
    shortLabel: "Diário",
    href: "/diario-de-trabalho",
    group: "assistente",
  },
  {
    moduleKey: "financeiro",
    label: "Financeiro",
    shortLabel: "Financeiro",
    href: "/financeiro",
    group: "financeiro",
  },
  {
    moduleKey: "financeiro",
    iconKey: "fluxo_online",
    label: "Fluxo de Caixa Online",
    shortLabel: "Fluxo Online",
    href: "/financeiro/fluxo-online",
    group: "financeiro",
  },
  {
    moduleKey: "configuracoes",
    label: "Configurações",
    shortLabel: "Ajustes",
    href: "/configuracoes/usuarios",
    group: "sistema",
  },
];

export function isNavItemActive(pathname: string, itemHref: string): boolean {
  if (itemHref === "/") {
    return pathname === "/";
  }
  if (itemHref === "/financeiro") {
    return pathname === "/financeiro";
  }
  if (itemHref.startsWith("/configuracoes")) {
    return pathname.startsWith("/configuracoes");
  }
  return pathname === itemHref || pathname.startsWith(`${itemHref}/`);
}

export function getAuthorizedNavItems(
  ctx: AuthContext | null | undefined,
): NavModuleItem[] {
  return GSI_NAV_ITEMS.filter((item) =>
    hasModulePermission(ctx, item.moduleKey, "view"),
  );
}

/**
 * Seleciona até 4 atalhos primários permitidos para a `.tabbar` fixa mobile;
 * o 5º slot da `.tabbar` abre o sheet "Mais" com todos os itens permitidos.
 */
export function getMobileTabItems(
  ctx: AuthContext | null | undefined,
): NavModuleItem[] {
  const authorized = getAuthorizedNavItems(ctx);
  const preferredOrder: ModuleKey[] = [
    "dashboard",
    "tarefas",
    "anotacoes_servicos",
    "orcamentos",
    "financeiro",
    "crm",
    "agenda",
    "lembretes",
    "diario_trabalho",
    "estoque",
    "catalogo",
    "notas",
    "configuracoes",
  ];
  const prioritized: NavModuleItem[] = [];
  for (const key of preferredOrder) {
    const found = authorized.find((item) => item.moduleKey === key);
    if (found) prioritized.push(found);
    if (prioritized.length === 4) break;
  }
  return prioritized;
}

export interface RouteNavigationMeta {
  sectionLabel: string;
  pageLabel?: string;
}

/**
 * Resolve breadcrumbs/títulos da topbar com base na rota atual para manter
 * a AppShell persistente durante as navegações.
 */
export function resolveRouteNavigationMeta(
  pathname: string,
  ctx?: AuthContext | null,
): RouteNavigationMeta {
  if (pathname === "/") {
    return {
      sectionLabel:
        ctx && !hasModulePermission(ctx, "dashboard", "view")
          ? "Início"
          : "Dashboard",
    };
  }

  if (pathname.startsWith("/configuracoes/whatsapp")) {
    return { sectionLabel: "Configurações", pageLabel: "WhatsApp (Evolution)" };
  }

  if (pathname.startsWith("/configuracoes/aparencia")) {
    return { sectionLabel: "Configurações", pageLabel: "Aparência" };
  }

  if (pathname.startsWith("/configuracoes/usuarios")) {
    return { sectionLabel: "Configurações", pageLabel: "Usuários" };
  }

  if (pathname.startsWith("/clientes/")) {
    return { sectionLabel: "Clientes", pageLabel: "Ficha do cliente" };
  }

  if (
    pathname === "/financeiro/fluxo-online" ||
    pathname.startsWith("/financeiro/fluxo-online/")
  ) {
    return { sectionLabel: "Financeiro", pageLabel: "Fluxo de Caixa Online" };
  }

  const matched = GSI_NAV_ITEMS.find(
    (item) => item.href !== "/" && isNavItemActive(pathname, item.href),
  );
  if (matched) {
    return { sectionLabel: matched.label };
  }

  return { sectionLabel: "Painel" };
}

