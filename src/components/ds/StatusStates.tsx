import type { ReactNode } from "react";

interface EmptyStateProps {
  title: string;
  description: string;
  icon?: ReactNode;
  action?: ReactNode;
}

/**
 * Estado vazio reutilizando fielmente as classes `.empty` e `.empty__icon`
 * do Design System (webapp-design-system/references/components.md).
 */
export function EmptyState({
  title,
  description,
  icon,
  action,
}: EmptyStateProps) {
  return (
    <div className="empty" role="status">
      <div className="empty__icon" aria-hidden="true">
        {icon ?? (
          <svg className="ico" viewBox="0 0 24 24">
            <rect x="4" y="4" width="16" height="16" rx="3" />
            <path d="M9 12h6" />
          </svg>
        )}
      </div>
      <h3>{title}</h3>
      <p>{description}</p>
      {action ? <div style={{ marginTop: 8 }}>{action}</div> : null}
    </div>
  );
}

interface ErrorStateProps {
  title?: string;
  message: string;
  action?: ReactNode;
}

/**
 * Estado de erro reutilizando `.empty` + `.pill--bad` do Design System.
 */
export function ErrorState({
  title = "Não foi possível carregar os dados",
  message,
  action,
}: ErrorStateProps) {
  return (
    <div className="empty" role="alert">
      <div className="empty__icon" aria-hidden="true">
        <svg className="ico" viewBox="0 0 24 24" style={{ color: "var(--bad)" }}>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 8v5M12 16h.01" />
        </svg>
      </div>
      <span className="pill pill--bad">Atenção</span>
      <h3>{title}</h3>
      <p>{message}</p>
      {action ? <div style={{ marginTop: 8 }}>{action}</div> : null}
    </div>
  );
}

export type PillTone = "neutral" | "accent" | "good" | "warn" | "bad" | "info";

export function StatusPill({
  tone = "neutral",
  plain = false,
  children,
}: {
  tone?: PillTone;
  plain?: boolean;
  children: ReactNode;
}) {
  const toneClass = tone === "neutral" ? "" : `pill--${tone}`;
  const plainClass = plain ? "pill--plain" : "";
  return (
    <span className={`pill ${toneClass} ${plainClass}`.trim()}>{children}</span>
  );
}

