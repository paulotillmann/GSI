import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import {
  GSI_MODULES,
  assertModulePermission,
  hasModulePermission,
  type AuthContext,
  type ModuleKey,
  type ModulePermission,
} from "@/lib/auth/guards";
import { createDefaultPermissionsDraft } from "@/lib/auth/admin-service";
import { AppError } from "@/lib/errors/app-error";
import {
  GSI_NAV_ITEMS,
  resolveRouteNavigationMeta,
} from "@/lib/navigation/modules";
import {
  FinanceiroValidationError,
  getMonthBoundsSaoPaulo,
  parseEffectiveAtSaoPaulo,
  sanitizeAttachmentFileName,
  stepMonthKey,
  validateAttachmentFileMetadata,
  validateCancelMovementInput,
  validateCashMovementInput,
  validateFinancialCategoryInput,
} from "@/lib/financeiro/validators";
import {
  buildCategoryBreakdown,
  buildMonthlyCashflowSeries,
  calculateMonthlySummary,
} from "@/lib/financeiro/aggregation";
import {
  cancelOrReverseCashMovement,
  createAttachmentSignedUrl,
  createFinancialCategory,
  deleteFinancialCategorySafe,
  uploadMovementAttachment,
} from "@/lib/financeiro/repository";
import {
  FINANCIAL_RECEIPTS_BUCKET,
  MAX_RECEIPT_FILE_SIZE_BYTES,
} from "@/lib/financeiro/types";

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "22222222-2222-4222-8222-222222222222";
const CAT_REC_ID = "33333333-3333-4333-8333-333333333331";
const CAT_DESP_ID = "33333333-3333-4333-8333-333333333332";
const MOV_ID = "44444444-4444-4444-8444-444444444441";
const ATT_ID = "55555555-5555-4555-8555-555555555551";

function buildUserContext(
  finPerm: Partial<ModulePermission>,
  role: "administrador" | "usuario" = "usuario",
): AuthContext {
  const permissions = {} as Record<ModuleKey, ModulePermission>;
  for (const key of GSI_MODULES) {
    permissions[key] = {
      moduleKey: key,
      canView: role === "administrador",
      canCreate: role === "administrador",
      canEdit: role === "administrador",
      canDelete: role === "administrador",
    };
  }
  if (role === "usuario") {
    permissions.financeiro = {
      moduleKey: "financeiro",
      canView: Boolean(finPerm.canView),
      canCreate: Boolean(finPerm.canCreate),
      canEdit: Boolean(finPerm.canEdit),
      canDelete: Boolean(finPerm.canDelete),
    };
  }
  return {
    userId: USER_ID,
    organizationId: ORG_ID,
    role,
    status: "active",
    permissions,
  };
}

describe("SPEC-10 — Categorias Financeiras e Fluxo de Caixa Realizado", () => {
  it("bloqueia acesso ao Financeiro por padrão para usuário comum e valida RBAC granular", () => {
    const defaultDraft = createDefaultPermissionsDraft("usuario");
    expect(defaultDraft.financeiro).toEqual({
      canView: false,
      canCreate: false,
      canEdit: false,
      canDelete: false,
    });

    const commonUser = buildUserContext({});
    expect(hasModulePermission(commonUser, "financeiro", "view")).toBe(false);
    expect(() =>
      assertModulePermission(commonUser, "financeiro", "view"),
    ).toThrow(AppError);

    const readOnlyFin = buildUserContext({ canView: true });
    expect(hasModulePermission(readOnlyFin, "financeiro", "view")).toBe(true);
    expect(hasModulePermission(readOnlyFin, "financeiro", "create")).toBe(false);
    expect(hasModulePermission(readOnlyFin, "financeiro", "edit")).toBe(false);
    expect(hasModulePermission(readOnlyFin, "financeiro", "delete")).toBe(false);

    const adminCtx = buildUserContext({}, "administrador");
    expect(hasModulePermission(adminCtx, "financeiro", "view")).toBe(true);
    expect(hasModulePermission(adminCtx, "financeiro", "create")).toBe(true);
    expect(hasModulePermission(adminCtx, "financeiro", "edit")).toBe(true);
    expect(hasModulePermission(adminCtx, "financeiro", "delete")).toBe(true);

    const navItem = GSI_NAV_ITEMS.find((i) => i.moduleKey === "financeiro");
    expect(navItem?.futureSpecLabel).toBeUndefined();
    expect(resolveRouteNavigationMeta("/financeiro", adminCtx)).toEqual({
      sectionLabel: "Financeiro",
    });
  });

  it("valida categorias financeiras, lançamentos manuais (>0) e cancelamento/estorno rastreável", () => {
    const cat = validateFinancialCategoryInput({
      name: "Consultoria Elétrica",
      movementType: "receita",
    });
    expect(cat).toEqual({
      name: "Consultoria Elétrica",
      movement_type: "receita",
      is_active: true,
    });

    expect(() =>
      validateFinancialCategoryInput({ name: "A", movementType: "invalido" }),
    ).toThrow(FinanceiroValidationError);

    const movement = validateCashMovementInput({
      movementType: "receita",
      categoryId: CAT_REC_ID,
      description: "Instalação de painel QGBT",
      amount: "4.850,75",
      effectiveAt: "2026-11-18",
      method: "pix",
    });

    expect(movement.movement_type).toBe("receita");
    expect(movement.amount).toBe("4850.75");
    expect(movement.method).toBe("pix");
    expect(movement.effective_at).toBe("2026-11-18T15:00:00.000Z");

    // Rejeita valor zero ou negativo
    expect(() =>
      validateCashMovementInput({
        movementType: "despesa",
        categoryId: CAT_DESP_ID,
        description: "Material elétrico",
        amount: "0,00",
        effectiveAt: "2026-11-18",
        method: "dinheiro",
      }),
    ).toThrow(FinanceiroValidationError);

    expect(() =>
      validateCashMovementInput({
        movementType: "despesa",
        categoryId: CAT_DESP_ID,
        description: "Material elétrico",
        amount: "-50,00",
        effectiveAt: "2026-11-18",
        method: "cartao",
      }),
    ).toThrow(FinanceiroValidationError);

    // Cancelamento e estorno exigem motivo mínimo de 3 caracteres
    expect(
      validateCancelMovementInput({
        action: "reverse",
        cancelReason: "Pix devolvido ao cliente",
      }),
    ).toEqual({
      status: "estornado",
      cancelReason: "Pix devolvido ao cliente",
    });

    expect(() =>
      validateCancelMovementInput({ action: "cancel", cancelReason: "ok" }),
    ).toThrow(FinanceiroValidationError);
  });

  it("calcula agregação mensal e série semanal considerando APENAS realizados e sem float drift", () => {
    const monthKey = "2026-11";
    const movements = [
      {
        movementType: "receita" as const,
        categoryId: CAT_REC_ID,
        categoryName: "Prestação de serviços",
        amount: 1000.1,
        status: "realizado" as const,
        effectiveAt: "2026-11-03T15:00:00.000Z",
        effectiveDateKey: "2026-11-03",
      },
      {
        movementType: "receita" as const,
        categoryId: CAT_REC_ID,
        categoryName: "Prestação de serviços",
        amount: 500.2,
        status: "realizado" as const,
        effectiveAt: "2026-11-12T15:00:00.000Z",
        effectiveDateKey: "2026-11-12",
      },
      {
        movementType: "despesa" as const,
        categoryId: CAT_DESP_ID,
        categoryName: "Materiais",
        amount: 400.05,
        status: "realizado" as const,
        effectiveAt: "2026-11-12T18:00:00.000Z",
        effectiveDateKey: "2026-11-12",
      },
      // Cancelado: NÃO pode entrar nos totais nem no gráfico
      {
        movementType: "receita" as const,
        categoryId: CAT_REC_ID,
        categoryName: "Prestação de serviços",
        amount: 9999.99,
        status: "cancelado" as const,
        effectiveAt: "2026-11-15T15:00:00.000Z",
        effectiveDateKey: "2026-11-15",
      },
      // Estornado: NÃO pode entrar nos totais nem no gráfico
      {
        movementType: "despesa" as const,
        categoryId: CAT_DESP_ID,
        categoryName: "Materiais",
        amount: 2500.0,
        status: "estornado" as const,
        effectiveAt: "2026-11-20T15:00:00.000Z",
        effectiveDateKey: "2026-11-20",
      },
    ];

    const summary = calculateMonthlySummary(monthKey, movements);
    expect(summary.totalReceitas).toBe(1500.3);
    expect(summary.totalDespesas).toBe(400.05);
    expect(summary.saldoLiquido).toBe(1100.25);
    expect(summary.receitasCount).toBe(2);
    expect(summary.despesasCount).toBe(1);
    expect(summary.realizadosCount).toBe(3);
    expect(summary.cancelledOrReversedCount).toBe(2);

    const series = buildMonthlyCashflowSeries(
      monthKey,
      movements,
      "2026-11-12",
    );
    expect(series).toHaveLength(5); // Novembro tem 30 dias -> 5 blocos (01-07 .. 29-30)
    expect(series[0].inflow).toBe(1000.1);
    expect(series[0].outflow).toBe(0);
    expect(series[1].inflow).toBe(500.2);
    expect(series[1].outflow).toBe(400.05);
    expect(series[1].isCurrent).toBe(true);
    expect(series[2].inflow).toBe(0); // Cancelado em 15/11 ignorado
    expect(series[2].outflow).toBe(0); // Estornado em 20/11 ignorado
    expect(series[4].netAccumulated).toBe(1100.25);

    // Suporte a "Todos os períodos"
    const summaryAll = calculateMonthlySummary("all", movements);
    expect(summaryAll.monthLabel).toBe("Todos os períodos");
    expect(summaryAll.saldoLiquido).toBe(1100.25);

    const seriesAll = buildMonthlyCashflowSeries("all", movements, "2026-11-12");
    expect(seriesAll).toHaveLength(12); // 12 meses do ano
    expect(seriesAll[10].label).toBe("Nov");
    expect(seriesAll[10].inflow).toBe(1500.3);
    expect(seriesAll[10].outflow).toBe(400.05);
    expect(seriesAll[10].isCurrent).toBe(true);

    const breakdown = buildCategoryBreakdown(movements);
    expect(breakdown).toHaveLength(2);
    expect(breakdown[0].categoryName).toBe("Prestação de serviços");
    expect(breakdown[0].totalAmount).toBe(1500.3);
    expect(breakdown[0].sharePct).toBe(100);
    expect(breakdown[1].categoryName).toBe("Materiais");
    expect(breakdown[1].totalAmount).toBe(400.05);
  });

  it("respeita limites de mês e fuso America/Sao_Paulo sem vazamento de fim de mês", () => {
    const bounds = getMonthBoundsSaoPaulo("2026-11");
    expect(bounds.daysInMonth).toBe(30);
    expect(bounds.startIso).toBe("2026-11-01T03:00:00.000Z");
    expect(bounds.nextMonthStartIso).toBe("2026-12-01T03:00:00.000Z");

    // 30/11 às 23:30 em São Paulo -> 01/12 02:30 UTC, mas ainda < 2026-12-01T03:00:00.000Z!
    const lateNightNov = parseEffectiveAtSaoPaulo("2026-11-30T23:30");
    expect(lateNightNov).toBe("2026-12-01T02:30:00.000Z");
    expect(lateNightNov! < bounds.nextMonthStartIso).toBe(true);

    expect(stepMonthKey("2026-12", 1)).toBe("2027-01");
    expect(stepMonthKey("2026-01", -1)).toBe("2025-12");
  });

  it("valida metadados de comprovante privado (MIME, tamanho <= 10MB e sanitização)", () => {
    const ok = validateAttachmentFileMetadata({
      name: "Nota Fiscal #12 (São Paulo).pdf",
      type: "application/pdf",
      size: 204800,
    });
    expect(ok.contentType).toBe("application/pdf");
    expect(ok.safeStorageFileName).toBe("Nota_Fiscal_12_Sao_Paulo_.pdf");

    expect(sanitizeAttachmentFileName("../../secret.png")).toBe("secret.png");

    expect(() =>
      validateAttachmentFileMetadata({
        name: "script.exe",
        type: "application/x-msdownload",
        size: 1024,
      }),
    ).toThrow(FinanceiroValidationError);

    expect(() =>
      validateAttachmentFileMetadata({
        name: "muito-grande.pdf",
        type: "application/pdf",
        size: MAX_RECEIPT_FILE_SIZE_BYTES + 1,
      }),
    ).toThrow(FinanceiroValidationError);
  });

  it("protege categorias padrão/vinculadas, mapeia conflito 23505 e usa Signed URL privada (nunca pública)", async () => {
    const dupSupabase = {
      from: vi.fn().mockReturnValue({
        insert: vi.fn().mockReturnValue({
          select: vi.fn().mockReturnValue({
            single: vi.fn().mockResolvedValue({
              data: null,
              error: { code: "23505", message: "duplicate key" },
            }),
          }),
        }),
      }),
    } as unknown as SupabaseClient<Database>;

    await expect(
      createFinancialCategory(dupSupabase, ORG_ID, USER_ID, {
        name: "Materiais",
        movement_type: "despesa",
        is_active: true,
      }),
    ).rejects.toThrow(FinanceiroValidationError);

    // Impede exclusão de categoria padrão do sistema
    const defaultCatSupabase = {
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockResolvedValue({
                data: { id: CAT_DESP_ID, is_system_default: true },
                error: null,
              }),
            }),
          }),
        }),
      }),
    } as unknown as SupabaseClient<Database>;

    await expect(
      deleteFinancialCategorySafe(defaultCatSupabase, ORG_ID, CAT_DESP_ID),
    ).rejects.toMatchObject({ code: "CONFLICT" });

    // Impede novo cancelamento de lançamento já estornado
    const alreadyCancelledSupabase = {
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockResolvedValue({
                data: { id: MOV_ID, status: "estornado" },
                error: null,
              }),
            }),
          }),
        }),
      }),
    } as unknown as SupabaseClient<Database>;

    await expect(
      cancelOrReverseCashMovement(
        alreadyCancelledSupabase,
        ORG_ID,
        USER_ID,
        MOV_ID,
        { status: "cancelado", cancelReason: "Tentativa duplicada" },
      ),
    ).rejects.toMatchObject({ code: "CONFLICT" });

    // Gera URL assinada temporária sem jamais invocar getPublicUrl
    const createSignedUrlMock = vi.fn().mockResolvedValue({
      data: { signedUrl: "https://example.supabase.co/storage/v1/object/sign/financial-receipts/token" },
      error: null,
    });
    const getPublicUrlMock = vi.fn();

    const storageSupabase = {
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                maybeSingle: vi.fn().mockResolvedValue({
                  data: {
                    id: ATT_ID,
                    organization_id: ORG_ID,
                    movement_id: MOV_ID,
                    private_storage_path: `${ORG_ID}/${MOV_ID}/${ATT_ID}_recibo.pdf`,
                    file_name: "recibo.pdf",
                    content_type: "application/pdf",
                    file_size_bytes: 12345,
                    uploaded_by: USER_ID,
                    created_at: "2026-11-18T12:00:00Z",
                  },
                  error: null,
                }),
              }),
            }),
          }),
        }),
      }),
      storage: {
        from: vi.fn().mockReturnValue({
          createSignedUrl: createSignedUrlMock,
          getPublicUrl: getPublicUrlMock,
        }),
      },
    } as unknown as SupabaseClient<Database>;

    const signed = await createAttachmentSignedUrl(
      storageSupabase,
      ORG_ID,
      MOV_ID,
      ATT_ID,
      120,
    );
    expect(signed.signedUrl).toContain("/object/sign/");
    expect(signed.expiresIn).toBe(120);
    expect(createSignedUrlMock).toHaveBeenCalledWith(
      `${ORG_ID}/${MOV_ID}/${ATT_ID}_recibo.pdf`,
      120,
    );
    expect(getPublicUrlMock).not.toHaveBeenCalled();

    // Upload compensa removendo objeto do Storage se o insert em movement_attachments falhar
    const removeMock = vi.fn().mockResolvedValue({ data: [], error: null });
    const uploadRollbackSupabase = {
      from: vi.fn().mockImplementation((table: string) => {
        if (table === "cash_movements") {
          return {
            select: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                eq: vi.fn().mockReturnValue({
                  maybeSingle: vi.fn().mockResolvedValue({
                    data: { id: MOV_ID, status: "realizado" },
                    error: null,
                  }),
                }),
              }),
            }),
          };
        }
        return {
          insert: vi.fn().mockReturnValue({
            select: vi.fn().mockReturnValue({
              single: vi.fn().mockResolvedValue({
                data: null,
                error: { code: "42501", message: "rls denied" },
              }),
            }),
          }),
        };
      }),
      storage: {
        from: vi.fn().mockImplementation((bucket: string) => {
          expect(bucket).toBe(FINANCIAL_RECEIPTS_BUCKET);
          return {
            upload: vi.fn().mockResolvedValue({ data: { path: "x" }, error: null }),
            remove: removeMock,
          };
        }),
      },
    } as unknown as SupabaseClient<Database>;

    await expect(
      uploadMovementAttachment(uploadRollbackSupabase, ORG_ID, USER_ID, MOV_ID, {
        name: "comprovante.png",
        type: "image/png",
        size: 1024,
        buffer: new Uint8Array([1, 2, 3]),
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(removeMock).toHaveBeenCalledTimes(1);
  });
});

