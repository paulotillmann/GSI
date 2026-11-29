"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ROUTE_TRANSITION_COMPLETE_MS,
  ROUTE_TRANSITION_FAILSAFE_MS,
  ROUTE_TRANSITION_MAX_MS,
  ROUTE_TRANSITION_START_PCT,
  computeRouteProgress,
  normalizeRoutePath,
  resolveActiveNavPathname,
  shouldTriggerMenuTransition,
  type RouteClickEventLike,
  type RouteTransitionPhase,
} from "@/lib/navigation/route-transition";

interface InternalTransitionState {
  active: boolean;
  transitionId: number;
  originPathname: string;
  pendingHref: string | null;
  startedAt: number;
  progress: number;
}

const IDLE_STATE: InternalTransitionState = {
  active: false,
  transitionId: 0,
  originPathname: "",
  pendingHref: null,
  startedAt: 0,
  progress: 0,
};

export interface MenuRouteTransitionController {
  phase: RouteTransitionPhase;
  progress: number;
  activeNavPathname: string;
  handleMenuClick: (href: string, event?: RouteClickEventLike) => void;
}

/**
 * Orquestra o ciclo de vida da transição acionada exclusivamente pelo menu principal:
 * - Início imediato no clique com destaque otimista no item clicado
 * - Barra de progresso em ms (requestAnimationFrame) até o teto suave de 2000ms
 * - Conclusão imediata para 100% + entrada animada da nova tela assim que pathname muda
 */
export function useMenuRouteTransition(
  pathname: string,
): MenuRouteTransitionController {
  const [state, setState] = useState<InternalTransitionState>(IDLE_STATE);

  const normalizedPathname = normalizeRoutePath(pathname);
  const hasArrived =
    state.active &&
    normalizedPathname !== normalizeRoutePath(state.originPathname);

  const phase: RouteTransitionPhase = !state.active
    ? "idle"
    : hasArrived
      ? "completing"
      : "loading";

  const effectivePendingHref = phase === "loading" ? state.pendingHref : null;
  const activeNavPathname = resolveActiveNavPathname(
    pathname,
    effectivePendingHref,
  );
  const effectiveProgress =
    phase === "completing"
      ? 100
      : phase === "loading"
        ? state.progress
        : 0;

  // Avança a barra de progresso quadro a quadro (ms) até o teto suave de 2000ms
  useEffect(() => {
    if (phase !== "loading") return;

    const currentTransitionId = state.transitionId;
    const startedAt = state.startedAt;
    let rafId = 0;

    const tick = () => {
      const elapsedMs = performance.now() - startedAt;
      const nextProgress = computeRouteProgress(elapsedMs);

      setState((prev) => {
        if (!prev.active || prev.transitionId !== currentTransitionId) {
          return prev;
        }
        if (prev.progress === nextProgress) {
          return prev;
        }
        return { ...prev, progress: nextProgress };
      });

      if (elapsedMs < ROUTE_TRANSITION_MAX_MS) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    rafId = window.requestAnimationFrame(tick);

    const failsafeTimer = window.setTimeout(() => {
      setState((prev) => {
        if (!prev.active || prev.transitionId !== currentTransitionId) {
          return prev;
        }
        return { ...IDLE_STATE, transitionId: prev.transitionId };
      });
    }, ROUTE_TRANSITION_FAILSAFE_MS);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(failsafeTimer);
    };
  }, [phase, state.startedAt, state.transitionId]);

  // Encerra o estado de entrada/conclusão após a animação de entrada da nova tela
  useEffect(() => {
    if (phase !== "completing") return;

    const currentTransitionId = state.transitionId;
    const doneTimer = window.setTimeout(() => {
      setState((prev) => {
        if (!prev.active || prev.transitionId !== currentTransitionId) {
          return prev;
        }
        return { ...IDLE_STATE, transitionId: prev.transitionId };
      });
    }, ROUTE_TRANSITION_COMPLETE_MS);

    return () => {
      window.clearTimeout(doneTimer);
    };
  }, [phase, state.transitionId]);

  const handleMenuClick = useCallback(
    (href: string, event?: RouteClickEventLike) => {
      // Se o usuário clicar novamente na rota atual enquanto outro destino ainda carrega, cancela o pendente.
      if (
        phase === "loading" &&
        normalizeRoutePath(href) === normalizedPathname &&
        !event?.metaKey &&
        !event?.ctrlKey &&
        !event?.shiftKey &&
        !event?.altKey &&
        (event?.button === undefined || event.button === 0)
      ) {
        setState((prev) => ({ ...IDLE_STATE, transitionId: prev.transitionId }));
        return;
      }

      if (!shouldTriggerMenuTransition(pathname, href, event)) {
        return;
      }

      setState((prev) => ({
        active: true,
        transitionId: prev.transitionId + 1,
        originPathname: pathname,
        pendingHref: href,
        startedAt: performance.now(),
        progress: ROUTE_TRANSITION_START_PCT,
      }));
    },
    [normalizedPathname, pathname, phase],
  );

  return {
    phase,
    progress: effectiveProgress,
    activeNavPathname,
    handleMenuClick,
  };
}

