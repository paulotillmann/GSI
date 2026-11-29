"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const SETTINGS_TABS = [
  {
    href: "/configuracoes/usuarios",
    label: "Usuários",
  },
  {
    href: "/configuracoes/whatsapp",
    label: "WhatsApp (Evolution)",
  },
  {
    href: "/configuracoes/aparencia",
    label: "Aparência",
  },
] as const;

export function SettingsTabs() {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Abas de Configurações"
      className="chips"
      style={{ marginTop: 18, marginBottom: 4 }}
    >
      {SETTINGS_TABS.map((tab) => {
        const isActive =
          pathname === tab.href || pathname.startsWith(`${tab.href}/`);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            className="chip"
            aria-current={isActive ? "page" : undefined}
            aria-pressed={isActive}
            style={
              isActive
                ? {
                    background: "var(--ink)",
                    color: "#fff",
                    borderColor: "var(--ink)",
                  }
                : undefined
            }
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
