"use client";

import type { ReactNode } from "react";
import type { RouteTransitionPhase } from "@/lib/navigation/route-transition";

interface RouteTransitionStageProps {
  phase: RouteTransitionPhase;
  progress: number;
  children: ReactNode;
}

/**
 * Palco de transição entre telas da AppShell:
 * - Durante "loading": atenua suavemente o conteúdo atual e centraliza a barra minimalista sobre blur leve.
 * - Durante "completing": conclui a barra em 100% com fade-out rápido e aplica entrada (fade + slide-up) na nova tela.
 * - Em "idle": não mantém transform/filter no container para preservar modais e drawers com position: fixed.
 */
export function RouteTransitionStage({
  phase,
  progress,
  children,
}: RouteTransitionStageProps) {
  const showOverlay = phase === "loading" || phase === "completing";
  const displayProgress =
    phase === "completing" ? 100 : Math.max(0, Math.min(100, progress));

  const bodyClassName =
    phase === "loading"
      ? "route-stage__body route-stage__body--leaving"
      : phase === "completing"
        ? "route-stage__body route-stage__body--entering"
        : "route-stage__body";

  return (
    <div
      className="route-stage"
      data-transition-phase={phase}
      aria-busy={phase === "loading" ? true : undefined}
    >
      <div className={bodyClassName}>{children}</div>

      {showOverlay ? (
        <div
          className={
            phase === "completing"
              ? "route-progress-overlay route-progress-overlay--completing"
              : "route-progress-overlay"
          }
          aria-hidden={phase === "completing" ? true : undefined}
        >
          <div
            className="route-progress-track"
            role="progressbar"
            aria-label="Carregando tela"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(displayProgress)}
          >
            <div
              className="route-progress-bar"
              style={{ width: `${displayProgress}%` }}
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}

