/**
 * Utilitários puros para a transição entre telas acionada pelo menu principal.
 * Mantém a curva de progresso sincronizada com o carregamento real em milissegundos,
 * com teto suave em 2000ms e conclusão imediata para 100% ao montar a nova rota.
 */

export const ROUTE_TRANSITION_START_PCT = 8;
export const ROUTE_TRANSITION_CAP_PCT = 88;
export const ROUTE_TRANSITION_MAX_MS = 2000;
export const ROUTE_TRANSITION_COMPLETE_MS = 240;
export const ROUTE_TRANSITION_FAILSAFE_MS = 10_000;

export type RouteTransitionPhase = "idle" | "loading" | "completing";

export interface RouteClickEventLike {
  button?: number;
  metaKey?: boolean;
  ctrlKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
  defaultPrevented?: boolean;
}

/**
 * Normaliza caminhos de rota removendo query string, hash e barra final
 * (preservando "/" na raiz).
 */
export function normalizeRoutePath(path: string): string {
  const withoutHash = path.split("#")[0] ?? "";
  const withoutQuery = withoutHash.split("?")[0] ?? "";
  const trimmed = withoutQuery.trim();
  if (!trimmed || trimmed === "/") {
    return "/";
  }
  return trimmed.endsWith("/") ? trimmed.slice(0, -1) : trimmed;
}

/**
 * Determina se um clique em um item do menu principal deve iniciar a transição.
 * Ignora cliques modificados (nova aba/janela), botão não primário e a rota já ativa.
 */
export function shouldTriggerMenuTransition(
  currentPathname: string,
  targetHref: string,
  event?: RouteClickEventLike,
): boolean {
  if (event?.defaultPrevented) return false;
  if (event?.button !== undefined && event.button !== 0) return false;
  if (event?.metaKey || event?.ctrlKey || event?.shiftKey || event?.altKey) {
    return false;
  }

  const normalizedCurrent = normalizeRoutePath(currentPathname);
  const normalizedTarget = normalizeRoutePath(targetHref);
  return normalizedCurrent !== normalizedTarget;
}

/**
 * Calcula o percentual da barra de progresso em função do tempo decorrido em ms.
 * Usa curva ease-out cúbica que avança de 8% até 88% em no máximo 2000ms.
 */
export function computeRouteProgress(elapsedMs: number): number {
  if (!Number.isFinite(elapsedMs) || elapsedMs <= 0) {
    return ROUTE_TRANSITION_START_PCT;
  }

  const clampedRatio = Math.min(1, elapsedMs / ROUTE_TRANSITION_MAX_MS);
  const eased = 1 - Math.pow(1 - clampedRatio, 3);
  const value =
    ROUTE_TRANSITION_START_PCT +
    (ROUTE_TRANSITION_CAP_PCT - ROUTE_TRANSITION_START_PCT) * eased;

  return Math.round(value * 10) / 10;
}

/**
 * Retorna o pathname efetivo para destaque otimista imediato do item clicado no menu.
 */
export function resolveActiveNavPathname(
  currentPathname: string,
  pendingHref: string | null,
): string {
  return pendingHref ?? currentPathname;
}

