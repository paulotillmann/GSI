import { describe, expect, it, vi } from "vitest";
import {
  GSI_MODULES,
  assertModulePermission,
  type AuthContext,
  type ModuleKey,
  type ModulePermission,
} from "@/lib/auth/guards";
import { AppError } from "@/lib/errors/app-error";
import { resolveRouteNavigationMeta } from "@/lib/navigation/modules";
import { lookupCepSafe } from "@/lib/crm/cep";
import {
  CrmValidationError,
  validateClientInput,
  validateInteractionInput,
} from "@/lib/crm/validators";
import {
  createClientRecord,
  listClients,
  recordSystemWhatsappInteractionIdempotent,
} from "@/lib/crm/repository";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";

function buildUserContext(
  crmPerm: Partial<ModulePermission>,
  role: "administrador" | "usuario" = "usuario",
): AuthContext {
  const permissions = {} as Record<ModuleKey, ModulePermission>;
  for (const key of GSI_MODULES) {
    permissions[key] = {
      moduleKey: key,
      canView: key === "dashboard",
      canCreate: false,
      canEdit: false,
      canDelete: false,
    };
  }
  permissions.crm = {
    moduleKey: "crm",
    canView: Boolean(crmPerm.canView),
    canCreate: Boolean(crmPerm.canCreate),
    canEdit: Boolean(crmPerm.canEdit),
    canDelete: Boolean(crmPerm.canDelete),
  };

  return {
    userId: "user-crm-1",
    organizationId: "org-1",
    role,
    status: "active",
    permissions,
  };
}

describe("SPEC-03 — Validações de Cliente PF/PJ, Contato Único e E-mail Opcional", () => {
  it("valida cadastro PF com CPF válido e e-mail ausente", () => {
    const validated = validateClientInput({
      kind: "pf",
      displayName: "  João Pedro Almeida ",
      legalName: "Deveria ser ignorado em PF",
      document: "529.982.247-25",
      stateRegistration: "12345",
      municipalRegistration: "67890",
      contactName: "João Pedro Almeida",
      businessPhone: "(11) 3456-7890",
      whatsapp: "(11) 98765-4321",
      email: "",
      zipCode: "01310-100",
      street: "Av. Paulista",
      number: "1000",
      district: "Bela Vista",
      city: "São Paulo",
      state: "sp",
      notes: "Cliente residencial",
      isActive: true,
    });

    expect(validated.kind).toBe("pf");
    expect(validated.display_name).toBe("João Pedro Almeida");
    expect(validated.legal_name).toBeNull();
    expect(validated.state_registration).toBeNull();
    expect(validated.municipal_registration).toBeNull();
    expect(validated.document).toBe("52998224725");
    expect(validated.email).toBeNull();
    expect(validated.business_phone).toBe("+551134567890");
    expect(validated.whatsapp).toBe("+5511987654321");
    expect(validated.zip_code).toBe("01310100");
    expect(validated.state).toBe("SP");
  });

  it("valida cadastro PJ com CNPJ, razão social e IE/IM sem e-mail obrigatório", () => {
    const validated = validateClientInput({
      kind: "pj",
      displayName: "ARI Engenharia",
      legalName: "ARI Instalações Elétricas Ltda",
      document: "11.222.333/0001-81",
      stateRegistration: "110.042.490.114",
      municipalRegistration: "445566",
      contactName: "Carlos Alberto (Contato Único)",
      whatsapp: "(47) 99999-8888",
    });

    expect(validated.kind).toBe("pj");
    expect(validated.legal_name).toBe("ARI Instalações Elétricas Ltda");
    expect(validated.document).toBe("11222333000181");
    expect(validated.state_registration).toBe("110.042.490.114");
    expect(validated.municipal_registration).toBe("445566");
    expect(validated.contact_name).toBe("Carlos Alberto (Contato Único)");
    expect(validated.email).toBeNull();
  });

  it("rejeita PJ sem razão social, documento incompatível, e-mail inválido, UF inválida e contato ausente", () => {
    expect(() =>
      validateClientInput({
        kind: "pj",
        displayName: "Empresa X",
        legalName: "",
        document: "52998224725", // CPF no lugar de CNPJ
        contactName: "",
        email: "email-invalido",
        zipCode: "123",
        state: "XX",
      }),
    ).toThrow(CrmValidationError);

    try {
      validateClientInput({
        kind: "pj",
        displayName: "Empresa X",
        legalName: "",
        document: "52998224725",
        contactName: "",
        email: "email-invalido",
        zipCode: "123",
        state: "XX",
      });
    } catch (err) {
      const validationErr = err as CrmValidationError;
      expect(validationErr.fieldErrors.legalName).toBeDefined();
      expect(validationErr.fieldErrors.document).toBeDefined();
      expect(validationErr.fieldErrors.contactName).toBeDefined();
      expect(validationErr.fieldErrors.email).toBeDefined();
      expect(validationErr.fieldErrors.zipCode).toBeDefined();
      expect(validationErr.fieldErrors.state).toBeDefined();
    }
  });
});

describe("SPEC-03 — Permissões (RBAC), CEP Seguro e Histórico sem Duplicidade", () => {
  it("bloqueia usuário sem permissão CRM e usuário somente leitura", () => {
    const noCrmCtx = buildUserContext({
      canView: false,
      canCreate: false,
      canEdit: false,
    });
    expect(() => assertModulePermission(noCrmCtx, "crm", "view")).toThrow(
      AppError,
    );

    const readOnlyCtx = buildUserContext({
      canView: true,
      canCreate: false,
      canEdit: false,
      canDelete: false,
    });
    expect(() => assertModulePermission(readOnlyCtx, "crm", "view")).not.toThrow();
    expect(() => assertModulePermission(readOnlyCtx, "crm", "create")).toThrow(
      AppError,
    );
    expect(() => assertModulePermission(readOnlyCtx, "crm", "edit")).toThrow(
      AppError,
    );
  });

  it("consulta CEP com sucesso e nunca bloqueia cadastro em caso de falha externa", async () => {
    const okFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          logradouro: "Praça da Sé",
          bairro: "Sé",
          localidade: "São Paulo",
          uf: "SP",
        }),
        { status: 200 },
      ),
    ) as unknown as typeof fetch;

    const hit = await lookupCepSafe("01001-000", okFetch);
    expect(hit.found).toBe(true);
    expect(hit.street).toBe("Praça da Sé");
    expect(hit.state).toBe("SP");

    const failingFetch = vi.fn(async () => {
      throw new Error("network timeout");
    }) as unknown as typeof fetch;

    const fallback = await lookupCepSafe("01001-000", failingFetch);
    expect(fallback.found).toBe(false);
    expect(fallback.message).toContain("manualmente");
  });

  it("valida interação manual e trata deduplicação por external_message_id sem duplicar histórico", async () => {
    const manual = validateInteractionInput({
      kind: "visita",
      occurredAt: "2026-11-15T14:30",
      description: "Visita técnica para levantamento de quadro elétrico.",
      outcome: "Orçamento em elaboração",
      nextContactAt: "2026-11-18T09:00",
    });

    expect(manual.kind).toBe("visita");
    expect(manual.occurred_at).toContain("2026-11-15T17:30:00");
    expect(manual.next_contact_at).toContain("2026-11-18T12:00:00");

    const mockSupabase = {
      from: () => ({
        insert: () => ({
          select: () => ({
            single: async () => ({
              data: null,
              error: { code: "23505", message: "duplicate key value" },
            }),
          }),
        }),
      }),
    } as unknown as SupabaseClient<Database>;

    const dedupeRes = await recordSystemWhatsappInteractionIdempotent(
      mockSupabase,
      {
        organizationId: "org-1",
        clientId: "client-1",
        description: "Confirmação enviada",
        outcome: "Enviada",
        externalMessageId: "wamid.abc123",
      },
    );
    expect(dedupeRes).toEqual({ deduplicated: true, id: null });
  });

  it("converte conflito de unicidade de CPF/CNPJ por organização em AppError(CONFLICT)", async () => {
    const mockSupabase = {
      from: () => ({
        insert: () => ({
          select: () => ({
            single: async () => ({
              data: null,
              error: {
                code: "23505",
                message: 'duplicate key value violates unique constraint "uq_clients_org_document"',
              },
            }),
          }),
        }),
      }),
    } as unknown as SupabaseClient<Database>;

    const input = validateClientInput({
      kind: "pf",
      displayName: "Maria Clara",
      document: "52998224725",
      contactName: "Maria Clara",
    });

    await expect(
      createClientRecord(mockSupabase, "org-1", "user-1", input),
    ).rejects.toMatchObject({
      code: "CONFLICT",
    });
  });

  it("aplica filtros, paginação e resolução de breadcrumb para ficha completa do cliente", async () => {
    const queryRecorder = {
      eqCalls: [] as Array<[string, unknown]>,
      rangeCalls: [] as Array<[number, number]>,
      orCalls: [] as string[],
    };

    const createChain = (headCount = 1, rows: unknown[] = []) => {
      const chain = {
        select: (_cols: string, opts?: { count?: string; head?: boolean }) => {
          if (opts?.head) {
            return {
              eq: () => ({
                eq: async () => ({ count: headCount, error: null }),
                then: (resolve: (v: { count: number; error: null }) => void) =>
                  resolve({ count: headCount, error: null }),
              }),
            };
          }
          return chain;
        },
        eq: (col: string, val: unknown) => {
          queryRecorder.eqCalls.push([col, val]);
          return chain;
        },
        or: (expr: string) => {
          queryRecorder.orCalls.push(expr);
          return chain;
        },
        order: () => chain,
        range: async (from: number, to: number) => {
          queryRecorder.rangeCalls.push([from, to]);
          return { data: rows, error: null, count: 25 };
        },
      };
      return chain;
    };

    const mockSupabase = {
      from: () => createChain(25, [{ id: "c1", display_name: "Cliente Teste" }]),
    } as unknown as SupabaseClient<Database>;

    const result = await listClients(mockSupabase, "org-1", {
      search: "Metalúrgica",
      kind: "pj",
      status: "active",
      page: 2,
      pageSize: 10,
    });

    expect(queryRecorder.eqCalls).toContainEqual(["kind", "pj"]);
    expect(queryRecorder.eqCalls).toContainEqual(["is_active", true]);
    expect(queryRecorder.orCalls[0]).toContain("display_name.ilike.%Metalúrgica%");
    expect(queryRecorder.rangeCalls).toContainEqual([10, 19]);
    expect(result.totalPages).toBe(3);
    expect(result.page).toBe(2);

    const meta = resolveRouteNavigationMeta(
      "/clientes/a973a688-c946-486c-95a3-8136ba43c93a",
      buildUserContext({ canView: true }),
    );
    expect(meta).toEqual({
      sectionLabel: "Clientes",
      pageLabel: "Ficha do cliente",
    });
  });
});

