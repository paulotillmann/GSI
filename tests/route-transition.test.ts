import { describe, expect, it } from "vitest";
import {
  ROUTE_TRANSITION_CAP_PCT,
  ROUTE_TRANSITION_MAX_MS,
  ROUTE_TRANSITION_START_PCT,
  computeRouteProgress,
  normalizeRoutePath,
  resolveActiveNavPathname,
  shouldTriggerMenuTransition,
} from "../src/lib/navigation/route-transition";

describe("Transição de rotas acionada pelo menu principal", () => {
  it("normaliza caminhos removendo query string, hash e barra final", () => {
    expect(normalizeRoutePath("/")).toBe("/");
    expect(normalizeRoutePath("/clientes/")).toBe("/clientes");
    expect(normalizeRoutePath("/financeiro?tab=contas#topo")).toBe("/financeiro");
    expect(normalizeRoutePath("  /agenda/  ")).toBe("/agenda");
  });

  it("dispara transição apenas para destinos diferentes com clique primário simples", () => {
    expect(shouldTriggerMenuTransition("/", "/clientes")).toBe(true);
    expect(shouldTriggerMenuTransition("/clientes/123", "/clientes")).toBe(true);
    expect(
      shouldTriggerMenuTransition("/configuracoes/whatsapp", "/configuracoes/usuarios"),
    ).toBe(true);

    // Mesma rota já ativa não dispara
    expect(shouldTriggerMenuTransition("/clientes", "/clientes")).toBe(false);
    expect(shouldTriggerMenuTransition("/clientes/", "/clientes")).toBe(false);
    expect(shouldTriggerMenuTransition("/", "/")).toBe(false);

    // Cliques com modificadores ou botão não primário (nova aba/menu contexto) não disparam
    expect(shouldTriggerMenuTransition("/", "/clientes", { ctrlKey: true })).toBe(false);
    expect(shouldTriggerMenuTransition("/", "/clientes", { metaKey: true })).toBe(false);
    expect(shouldTriggerMenuTransition("/", "/clientes", { shiftKey: true })).toBe(false);
    expect(shouldTriggerMenuTransition("/", "/clientes", { altKey: true })).toBe(false);
    expect(shouldTriggerMenuTransition("/", "/clientes", { button: 1 })).toBe(false);
    expect(
      shouldTriggerMenuTransition("/", "/clientes", { defaultPrevented: true }),
    ).toBe(false);
  });

  it("avança a curva de progresso em milissegundos de forma monotônica até o teto em 2000ms", () => {
    const t0 = computeRouteProgress(0);
    const t100 = computeRouteProgress(100);
    const t500 = computeRouteProgress(500);
    const t1200 = computeRouteProgress(1200);
    const t2000 = computeRouteProgress(ROUTE_TRANSITION_MAX_MS);
    const t5000 = computeRouteProgress(5000);

    expect(t0).toBe(ROUTE_TRANSITION_START_PCT);
    expect(t100).toBeGreaterThan(t0);
    expect(t500).toBeGreaterThan(t100);
    expect(t1200).toBeGreaterThan(t500);
    expect(t2000).toBe(ROUTE_TRANSITION_CAP_PCT);
    expect(t5000).toBe(ROUTE_TRANSITION_CAP_PCT);
    expect(computeRouteProgress(-50)).toBe(ROUTE_TRANSITION_START_PCT);
  });

  it("aplica destaque otimista imediato no item clicado enquanto há destino pendente", () => {
    expect(resolveActiveNavPathname("/", "/financeiro")).toBe("/financeiro");
    expect(resolveActiveNavPathname("/financeiro", null)).toBe("/financeiro");
  });
});

