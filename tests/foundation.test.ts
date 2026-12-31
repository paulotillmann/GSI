import { describe, expect, it, afterEach, vi } from "vitest";
import {
  formatCep,
  formatCnpj,
  formatCpf,
  formatCurrencyBrl,
  formatPhoneBr,
  isValidCnpj,
  isValidCpf,
  normalizePhoneBrE164,
  parseDecimalBrl,
} from "@/lib/format/br";
import {
  AppError,
  sanitizeForLog,
  toSafeErrorResponse,
} from "@/lib/errors/app-error";
import {
  assertModulePermission,
  hasModulePermission,
  type AuthContext,
} from "@/lib/auth/guards";
import { getPublicSupabaseEnv } from "@/lib/supabase/env";

describe("Máscaras e validadores brasileiros (SPEC-00)", () => {
  it("formata e valida CPF com dígitos verificadores", () => {
    expect(formatCpf("52998224725")).toBe("529.982.247-25");
    expect(isValidCpf("529.982.247-25")).toBe(true);
    expect(isValidCpf("111.111.111-11")).toBe(false);
    expect(isValidCpf("529.982.247-26")).toBe(false);
  });

  it("formata e valida CNPJ com dígitos verificadores", () => {
    expect(formatCnpj("11222333000181")).toBe("11.222.333/0001-81");
    expect(isValidCnpj("11.222.333/0001-81")).toBe(true);
    expect(isValidCnpj("11.222.333/0001-82")).toBe(false);
  });

  it("formata CEP e telefone brasileiro com normalização E.164", () => {
    expect(formatCep("01310100")).toBe("01310-100");
    expect(formatPhoneBr("11987654321")).toBe("(11) 98765-4321");
    expect(formatPhoneBr("1134567890")).toBe("(11) 3456-7890");
    expect(normalizePhoneBrE164("(11) 98765-4321")).toBe("+5511987654321");
    expect(normalizePhoneBrE164("5511987654321")).toBe("+5511987654321");
    expect(normalizePhoneBrE164("123")).toBeNull();
  });

  it("formata BRL e converte decimais pt-BR sem float drift", () => {
    expect(formatCurrencyBrl(1234.56)).toContain("1.234,56");
    expect(parseDecimalBrl("R$ 1.234,56")).toBe("1234.56");
    expect(parseDecimalBrl("1500,5")).toBe("1500.50");
    expect(parseDecimalBrl("42")).toBe("42.00");
    expect(parseDecimalBrl("abc")).toBeNull();
  });
});

describe("Tratamento de erros e sanitização de logs", () => {
  it("converte erro desconhecido sem vazar detalhes internos", () => {
    const res = toSafeErrorResponse(new Error("postgres connection string secret"));
    expect(res.status).toBe(500);
    expect(res.body.error.code).toBe("INTERNAL_ERROR");
    expect(res.body.error.message).not.toContain("postgres");
  });

  it("redige campos sensíveis em logs técnicos mínimos", () => {
    const sanitized = sanitizeForLog({
      event: "webhook.received",
      apiKey: "should-never-appear",
      nested: { password: "123", transcript: "audio text", id: "evt-1" },
    }) as Record<string, unknown>;

    expect(sanitized.apiKey).toBe("[REDACTED]");
    expect((sanitized.nested as Record<string, unknown>).password).toBe(
      "[REDACTED]",
    );
    expect((sanitized.nested as Record<string, unknown>).transcript).toBe(
      "[REDACTED]",
    );
    expect((sanitized.nested as Record<string, unknown>).id).toBe("evt-1");
  });
});

describe("Guardas de permissão e configuração Supabase", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("nega usuário desativado e protege módulo financeiro e configurações", () => {
    const commonUser: AuthContext = {
      userId: "u1",
      organizationId: "org1",
      role: "usuario",
      status: "active",
      permissions: {
        dashboard: { moduleKey: "dashboard", canView: true, canCreate: false, canEdit: false, canDelete: false },
        agenda: { moduleKey: "agenda", canView: true, canCreate: true, canEdit: true, canDelete: false },
        crm: { moduleKey: "crm", canView: true, canCreate: true, canEdit: false, canDelete: false },
        estoque: { moduleKey: "estoque", canView: true, canCreate: true, canEdit: true, canDelete: false },
        catalogo: { moduleKey: "catalogo", canView: true, canCreate: false, canEdit: false, canDelete: false },
        orcamentos: { moduleKey: "orcamentos", canView: true, canCreate: true, canEdit: true, canDelete: false },
        notas: { moduleKey: "notas", canView: true, canCreate: true, canEdit: false, canDelete: false },
        tarefas: { moduleKey: "tarefas", canView: true, canCreate: true, canEdit: true, canDelete: false },
        anotacoes_servicos: { moduleKey: "anotacoes_servicos", canView: true, canCreate: true, canEdit: true, canDelete: false },
        lembretes: { moduleKey: "lembretes", canView: true, canCreate: true, canEdit: true, canDelete: false },
        diario_trabalho: { moduleKey: "diario_trabalho", canView: true, canCreate: true, canEdit: true, canDelete: false },
        financeiro: { moduleKey: "financeiro", canView: false, canCreate: false, canEdit: false, canDelete: false },
        configuracoes: { moduleKey: "configuracoes", canView: true, canCreate: true, canEdit: true, canDelete: true },
      },
    };

    expect(hasModulePermission(commonUser, "crm", "create")).toBe(true);
    expect(hasModulePermission(commonUser, "financeiro", "view")).toBe(false);
    // Mesmo que flag venha true por erro, configuracoes é exclusivo de administrador
    expect(hasModulePermission(commonUser, "configuracoes", "view")).toBe(false);
    expect(() => assertModulePermission(commonUser, "financeiro", "view")).toThrow(
      AppError,
    );

    const disabledAdmin: AuthContext = {
      ...commonUser,
      role: "administrador",
      status: "disabled",
    };
    expect(hasModulePermission(disabledAdmin, "financeiro", "view")).toBe(false);
  });

  it("identifica ausência de variáveis públicas Supabase sem lançar segredos", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");

    const env = getPublicSupabaseEnv();
    expect(env.configured).toBe(false);
    if (!env.configured) {
      expect(env.missing).toContain("NEXT_PUBLIC_SUPABASE_URL");
    }
  });
});

