"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import type { ServerSessionContext } from "@/lib/auth/server-context";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import {
  NAV_GROUP_LABELS,
  getAuthorizedNavItems,
  getMobileTabItems,
  isNavItemActive,
  resolveRouteNavigationMeta,
  type NavGroupKey,
} from "@/lib/navigation/modules";
import { AppTopbar } from "@/components/ds/AppTopbar";
import { GsiLogo } from "@/components/ds/GsiLogo";
import { ModuleIcon } from "@/components/shell/ModuleIcons";

interface AppShellProps {
  ctx: ServerSessionContext;
  sectionLabel?: string;
  pageLabel?: string;
  wrapMain?: boolean;
  children: ReactNode;
}

const GROUP_ORDER: readonly NavGroupKey[] = [
  "operacional",
  "assistente",
  "financeiro",
  "sistema",
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "GS";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

const RAIL_EVENT = "gsi-rail-change";
const AppShellPresenceContext = createContext(false);

function subscribeRail(callback: () => void) {
  window.addEventListener(RAIL_EVENT, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(RAIL_EVENT, callback);
    window.removeEventListener("storage", callback);
  };
}

function getRailSnapshot(): boolean {
  try {
    return window.localStorage.getItem("gsi-rail") === "1";
  } catch {
    return false;
  }
}

export function AppShell({
  ctx,
  sectionLabel,
  pageLabel,
  wrapMain = true,
  children,
}: AppShellProps) {
  const pathname = usePathname() || "/";
  const router = useRouter();
  const alreadyInsideShell = useContext(AppShellPresenceContext);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const isRail = useSyncExternalStore(subscribeRail, getRailSnapshot, () => false);

  const authorizedItems = getAuthorizedNavItems(ctx);
  const mobileTabs = getMobileTabItems(ctx);
  const routeMeta = resolveRouteNavigationMeta(pathname, ctx);
  const resolvedSectionLabel = sectionLabel ?? routeMeta.sectionLabel;
  const resolvedPageLabel = pageLabel ?? routeMeta.pageLabel;

  useEffect(() => {
    try {
      const savedTheme = window.localStorage.getItem("gsi-theme");
      if (savedTheme === "dark" || savedTheme === "light") {
        document.documentElement.setAttribute("data-theme", savedTheme);
      }
    } catch {
      // Ignora falhas de acesso ao localStorage.
    }
    document.documentElement.classList.toggle("is-rail", isRail);
  }, [isRail]);

  const toggleRail = useCallback(() => {
    const next = !document.documentElement.classList.contains("is-rail");
    document.documentElement.classList.toggle("is-rail", next);
    try {
      window.localStorage.setItem("gsi-rail", next ? "1" : "0");
    } catch {
      // Ignora caso armazenamento esteja indisponível.
    }
    window.dispatchEvent(new Event(RAIL_EVENT));
  }, []);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && mobileMenuOpen) {
        setMobileMenuOpen(false);
        return;
      }
      if (
        event.key === "[" &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        !(event.target instanceof HTMLInputElement) &&
        !(event.target instanceof HTMLTextAreaElement) &&
        !(event.target instanceof HTMLSelectElement)
      ) {
        toggleRail();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [mobileMenuOpen, toggleRail]);

  async function handleMobileSignOut() {
    const supabase = createSupabaseBrowserClient();
    await supabase.auth.signOut();
    setMobileMenuOpen(false);
    router.push("/login");
    router.refresh();
  }

  if (alreadyInsideShell) {
    return <>{children}</>;
  }

  return (
    <AppShellPresenceContext.Provider value={true}>
      <aside className="side" aria-label="Menu principal lateral">
        <div className="side__head">
          <Link href="/" className="brand" aria-label="Início GSI — Gestão Inteligente">
            <GsiLogo surface="on-dark" className="gsi-logo--side" />
          </Link>

          <button
            type="button"
            className="collapse"
            onClick={toggleRail}
            aria-label={
              isRail ? "Expandir barra lateral" : "Recolher barra lateral"
            }
            aria-pressed={isRail}
            title="Alternar largura da barra lateral ([)"
          >
            <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
              <rect x="3" y="4" width="18" height="16" rx="3" />
              <path d="M9 4v16" />
              <path d="m14 10-2 2 2 2" />
            </svg>
          </button>
        </div>

        <nav className="snav" aria-label="Módulos do sistema">
          {GROUP_ORDER.map((groupKey) => {
            const items = authorizedItems.filter(
              (item) => item.group === groupKey,
            );
            if (items.length === 0) return null;

            return (
              <div
                key={groupKey}
                className={
                  groupKey === "sistema"
                    ? "snav__group snav__group--end"
                    : "snav__group"
                }
              >
                <span className="side__group">
                  {NAV_GROUP_LABELS[groupKey]}
                </span>
                {items.map((item) => {
                  const active = isNavItemActive(pathname, item.href);
                  return (
                    <Link
                      key={item.moduleKey}
                      href={item.href}
                      prefetch={false}
                      className="snav__item"
                      aria-current={active ? "page" : undefined}
                      title={item.label}
                    >
                      <ModuleIcon moduleKey={item.moduleKey} />
                      <span className="snav__label">{item.label}</span>
                    </Link>
                  );
                })}
              </div>
            );
          })}
        </nav>

        <div className="side__foot">
          <div className="side__me" aria-label="Usuário conectado">
            <span
              className="av"
              style={{
                background: "var(--side-pill)",
                color: "var(--side-ink)",
              }}
              aria-hidden="true"
            >
              {getInitials(ctx.name)}
            </span>
            <span className="cell__text">
              <b>{ctx.name}</b>
              <small>
                {ctx.role === "administrador" ? "Administrador" : "Usuário"} ·{" "}
                {ctx.organizationName}
              </small>
            </span>
          </div>
        </div>
      </aside>

      <div className="main">
        <AppTopbar
          organizationName={ctx.organizationName}
          sectionLabel={resolvedSectionLabel}
          pageLabel={resolvedPageLabel}
          userName={ctx.name}
          userRole={ctx.role}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
        />

        {wrapMain ? (
          <main className="content" id="main">
            {children}
          </main>
        ) : (
          children
        )}
      </div>

      {/* Tabbar inferior fixa em telas <= 760px */}
      <nav className="tabbar" aria-label="Navegação rápida mobile">
        {mobileTabs.map((item) => {
          const active = isNavItemActive(pathname, item.href);
          return (
            <Link
              key={item.moduleKey}
              href={item.href}
              prefetch={false}
              aria-current={active ? "page" : undefined}
            >
              <ModuleIcon moduleKey={item.moduleKey} />
              <span>{item.shortLabel}</span>
            </Link>
          );
        })}
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          aria-expanded={mobileMenuOpen}
          aria-label="Abrir todos os módulos"
        >
          <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="1.5" />
            <circle cx="6" cy="12" r="1.5" />
            <circle cx="18" cy="12" r="1.5" />
          </svg>
          <span>Mais</span>
        </button>
      </nav>

      {/* Bottom sheet mobile com todos os módulos permitidos */}
      {mobileMenuOpen ? (
        <>
          <div
            className="scrim"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <div className="modal-wrap" role="presentation">
            <div
              className="modal"
              role="dialog"
              aria-modal="true"
              aria-label="Menu de módulos do GSI"
            >
              <div className="sheet__grip" aria-hidden="true" />
              <div className="modal__head">
                <div style={{ flex: 1 }}>
                  <h2>Navegação GSI</h2>
                  <p>
                    {ctx.name} ·{" "}
                    {ctx.role === "administrador" ? "Administrador" : "Usuário"}
                  </p>
                </div>
                <button
                  type="button"
                  className="ibtn ibtn--sm ibtn--flat"
                  aria-label="Fechar menu"
                  onClick={() => setMobileMenuOpen(false)}
                >
                  ✕
                </button>
              </div>

              <div className="modal__body" style={{ gap: 8 }}>
                {authorizedItems.map((item) => {
                  const active = isNavItemActive(pathname, item.href);
                  return (
                    <Link
                      key={item.moduleKey}
                      href={item.href}
                      prefetch={false}
                      className="btn"
                      onClick={() => setMobileMenuOpen(false)}
                      aria-current={active ? "page" : undefined}
                      style={{
                        justifyContent: "space-between",
                        width: "100%",
                        background: active ? "var(--accent)" : undefined,
                        color: active ? "var(--accent-ink)" : undefined,
                      }}
                    >
                      <span
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 10,
                        }}
                      >
                        <ModuleIcon moduleKey={item.moduleKey} />
                        <span>{item.label}</span>
                      </span>
                      {item.futureSpecLabel ? (
                        <small style={{ opacity: 0.72 }}>Em dev</small>
                      ) : null}
                    </Link>
                  );
                })}
              </div>

              <div className="modal__foot">
                <button
                  type="button"
                  className="btn btn--danger"
                  onClick={handleMobileSignOut}
                >
                  Sair da conta
                </button>
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={() => setMobileMenuOpen(false)}
                >
                  Fechar
                </button>
              </div>
            </div>
          </div>
        </>
      ) : null}
    </AppShellPresenceContext.Provider>
  );
}
