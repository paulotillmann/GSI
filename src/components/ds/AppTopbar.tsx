"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { APP_TIMEZONE } from "@/lib/format/br";
import { GsiLogo } from "@/components/ds/GsiLogo";
import type { TopbarNotificationItem } from "@/lib/dashboard/types";

interface AppTopbarProps {
  organizationName: string;
  sectionLabel: string;
  pageLabel?: string;
  userName: string;
  userRole: "administrador" | "usuario";
  onOpenMobileMenu?: () => void;
  notifications?: TopbarNotificationItem[];
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "GS";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function AppTopbar({
  organizationName,
  sectionLabel,
  pageLabel,
  userName,
  userRole,
  onOpenMobileMenu,
  notifications = [],
}: AppTopbarProps) {
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [clock, setClock] = useState<{ time: string; date: string } | null>(
    null,
  );
  const popRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function updateClock() {
      const now = new Date();
      const time = new Intl.DateTimeFormat("pt-BR", {
        timeZone: APP_TIMEZONE,
        hour: "2-digit",
        minute: "2-digit",
      }).format(now);
      const date = new Intl.DateTimeFormat("pt-BR", {
        timeZone: APP_TIMEZONE,
        weekday: "long",
        day: "numeric",
        month: "long",
      }).format(now);
      setClock({ time, date });
    }

    updateClock();
    const timer = window.setInterval(updateClock, 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!notifOpen) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setNotifOpen(false);
      }
    }

    function handleClickOutside(event: MouseEvent) {
      if (
        popRef.current &&
        event.target instanceof Node &&
        !popRef.current.contains(event.target)
      ) {
        setNotifOpen(false);
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("mousedown", handleClickOutside);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("mousedown", handleClickOutside);
    };
  }, [notifOpen]);

  function toggleTheme() {
    const root = document.documentElement;
    const next = root.getAttribute("data-theme") === "dark" ? "light" : "dark";
    root.setAttribute("data-theme", next);
    try {
      window.localStorage.setItem("gsi-theme", next);
    } catch {
      // Ignora caso armazenamento local esteja bloqueado.
    }
  }

  async function handleSignOut() {
    setSigningOut(true);
    try {
      const supabase = createSupabaseBrowserClient();
      await supabase.auth.signOut();
      router.push("/login");
      router.refresh();
    } finally {
      setSigningOut(false);
    }
  }

  const mobileTitle = pageLabel ?? sectionLabel;

  return (
    <header className="top">
      <div className="top__in">
        {onOpenMobileMenu ? (
          <button
            type="button"
            className="ibtn ibtn--flat top__menu"
            onClick={onOpenMobileMenu}
            aria-label="Abrir menu de navegação"
          >
            <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 7h16M4 12h16M4 17h16" />
            </svg>
          </button>
        ) : null}

        <Link href="/" className="top__brand" aria-label="Dashboard GSI">
          <GsiLogo surface="auto" className="gsi-logo--topbar" />
        </Link>

        <span className="top__title">{mobileTitle}</span>

        <nav className="crumbs" aria-label="Navegação estrutural">
          <span>{organizationName}</span>
          <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
            <path d="m9 18 6-6-6-6" />
          </svg>
          {pageLabel ? (
            <>
              <span>{sectionLabel}</span>
              <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
                <path d="m9 18 6-6-6-6" />
              </svg>
              <b>{pageLabel}</b>
            </>
          ) : (
            <b>{sectionLabel}</b>
          )}
        </nav>

        <div className="tools">
          {clock ? (
            <span
              className="clockpill"
              title="Fuso horário operacional: America/Sao_Paulo"
            >
              <span className="live" aria-hidden="true" />
              <span>{clock.time}</span>
              <span className="clockpill__date">· {clock.date}</span>
            </span>
          ) : null}

          <div className="pop-anchor" ref={popRef}>
            <button
              type="button"
              className="ibtn"
              onClick={() => setNotifOpen((prev) => !prev)}
              aria-expanded={notifOpen}
              aria-haspopup="dialog"
              aria-label="Central de notificações"
              title="Notificações"
            >
              <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
                <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
              </svg>
              {notifications.length > 0 ? (
                <span className="ibtn__badge">{notifications.length}</span>
              ) : null}
            </button>

            {notifOpen ? (
              <div
                className="pop"
                role="dialog"
                aria-label="Central de notificações"
              >
                <div className="pop__head">
                  <b>Notificações</b>
                  <span className="pill pill--plain pill--neutral">
                    {notifications.length === 0
                      ? "Em dia"
                      : `${notifications.length} pendência${notifications.length > 1 ? "s" : ""}`}
                  </span>
                </div>
                <div className="pop__list">
                  {notifications.length === 0 ? (
                    <div className="pop__item">
                      <div className="cell__text">
                        <b>Nenhuma pendência imediata</b>
                        <small>
                          Compromissos de hoje, lembretes e vencimentos do dia
                          aparecerão aqui.
                        </small>
                      </div>
                    </div>
                  ) : (
                    notifications.map((item) => {
                      const inner = (
                        <>
                          <span
                            className={`ptile ptile--sm tone--${item.tone}`}
                            aria-hidden="true"
                          >
                            <svg className="ico" viewBox="0 0 24 24">
                              <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
                            </svg>
                          </span>
                          <div className="cell__text">
                            <b>{item.title}</b>
                            <small>
                              {item.subtitle} · {item.timeLabel}
                            </small>
                          </div>
                        </>
                      );

                      return item.href ? (
                        <Link
                          key={item.id}
                          href={item.href}
                          className="pop__item"
                          onClick={() => setNotifOpen(false)}
                        >
                          {inner}
                        </Link>
                      ) : (
                        <div key={item.id} className="pop__item">
                          {inner}
                        </div>
                      );
                    })
                  )}
                </div>
                <div className="pop__foot">
                  <span>Resumo operacional em tempo real</span>
                  <button
                    type="button"
                    className="linkbtn"
                    onClick={() => setNotifOpen(false)}
                  >
                    Fechar
                  </button>
                </div>
              </div>
            ) : null}
          </div>

          <button
            type="button"
            className="ibtn"
            onClick={toggleTheme}
            aria-label="Alternar tema claro/escuro"
            title="Alternar tema"
          >
            <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
            </svg>
          </button>

          <div className="cell" style={{ marginLeft: 2, marginRight: 2 }}>
            <span className="av" aria-hidden="true">
              {getInitials(userName)}
              <span className="av__dot" />
            </span>
            <span className="cell__text" style={{ maxWidth: 160 }}>
              <b>{userName}</b>
              <small>
                {userRole === "administrador" ? "Administrador" : "Usuário"}
              </small>
            </span>
          </div>

          <button
            type="button"
            className="btn btn--sm"
            onClick={handleSignOut}
            disabled={signingOut}
          >
            {signingOut ? "Saindo..." : "Sair"}
          </button>
        </div>
      </div>
    </header>
  );
}
