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
import { AppError } from "@/lib/errors/app-error";
import {
  FinanceiroValidationError,
  computeEffectiveAccountStatus,
  computeEffectiveInstallmentStatus,
  generateInstallmentScheduleItems,
  getFinancialAccountCancellability,
  getFinancialAccountEditability,
  validatePayableCreateInput,
  validateReasonInput,
  validateReceivableCreateInput,
  validateSettleInstallmentInput,
} from "@/lib/financeiro/validators";
import {
  cancelFinancialAccount,
  computeAccountsSummary,
  createPayableAccount,
  createPayableAttachmentSignedUrl,
  createReceivableAccount,
  filterAccountsByDueMonth,
  reverseFinancialSettlement,
  settleFinancialInstallment,
  updatePayableAccount,
  updateReceivableAccount,
  uploadPayableAttachment,
} from "@/lib/financeiro/accounts-repository";
import { cancelOrReverseCashMovement } from "@/lib/financeiro/repository";
import { transitionOrderStatus } from "@/lib/comercial/repository";
import {
  FINANCIAL_RECEIPTS_BUCKET,
  type FinancialAccountView,
} from "@/lib/financeiro/types";

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "22222222-2222-4222-8222-222222222222";
const CLIENT_ID = "33333333-3333-4333-8333-333333333331";
const CAT_DESP_ID = "33333333-3333-4333-8333-333333333332";
const CAT_REC_ID = "33333333-3333-4333-8333-333333333333";
const PAYABLE_ID = "44444444-4444-4444-8444-444444444441";
const RECEIVABLE_ID = "44444444-4444-4444-8444-444444444442";
const INST_ID = "55555555-5555-4555-8555-555555555551";
const SETTLEMENT_ID = "66666666-6666-4666-8666-666666666661";
const ATT_ID = "77777777-7777-4777-8777-777777777771";
const ORDER_ID = "88888888-8888-4888-8888-888888888881";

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

describe("SPEC-11 — Contas a Pagar e Receber, Parcelas e Baixas", () => {
  it("bloqueia acesso ao módulo Financeiro sem permissão e valida RBAC granular", () => {
    const noFin = buildUserContext({});
    expect(hasModulePermission(noFin, "financeiro", "view")).toBe(false);
    expect(() =>
      assertModulePermission(noFin, "financeiro", "view"),
    ).toThrow(AppError);

    const viewOnly = buildUserContext({ canView: true });
    expect(hasModulePermission(viewOnly, "financeiro", "view")).toBe(true);
    expect(hasModulePermission(viewOnly, "financeiro", "create")).toBe(false);
    expect(hasModulePermission(viewOnly, "financeiro", "delete")).toBe(false);
  });

  it("gera cronograma de parcelas exato sem float drift e valida payloads de pagar/receber", () => {
    const items = generateInstallmentScheduleItems({
      totalCents: 100000, // R$ 1.000,00
      installmentsCount: 3, // 333.33 + 333.33 + 333.34
      firstDueDate: "2026-12-01",
      intervalDays: 30,
    });
    expect(items).toHaveLength(3);
    expect(items[0].amount).toBe("333.33");
    expect(items[1].amount).toBe("333.33");
    expect(items[2].amount).toBe("333.34");
    expect(items[1].due_date).toBe("2026-12-31");

    const payable = validatePayableCreateInput({
      supplierName: "Fornecedor CaboSul",
      categoryId: CAT_DESP_ID,
      description: "Compra de condutores 10mm",
      issueDate: "2026-11-21",
      installments: items,
    });
    expect(payable.supplierName).toBe("Fornecedor CaboSul");
    expect(payable.installments).toHaveLength(3);

    const receivable = validateReceivableCreateInput({
      clientId: CLIENT_ID,
      categoryId: CAT_REC_ID,
      description: "Laudo técnico SPDA",
      issueDate: "2026-11-21",
      installments: [
        { installmentNo: 0, kind: "entrada", amount: "500,00", dueDate: "2026-11-21" },
        { installmentNo: 1, kind: "parcela", amount: "1000,00", dueDate: "2026-12-21" },
      ],
    });
    expect(receivable.clientId).toBe(CLIENT_ID);
    expect(receivable.installments).toHaveLength(2);

    expect(() =>
      validatePayableCreateInput({
        supplierName: "A",
        categoryId: "bad-uuid",
        description: "X",
        installments: [],
      }),
    ).toThrow(FinanceiroValidationError);
  });

  it("calcula situação aberto/atrasado/parcial/quitado/cancelado com base no dia local", () => {
    const today = "2026-11-21";

    // Vencido antes do dia local com saldo pendente => atrasado
    const overdue = computeEffectiveInstallmentStatus({
      storedStatus: "parcial",
      amount: 1000,
      settledAmount: 300,
      dueDate: "2026-11-20",
      todayDateKey: today,
    });
    expect(overdue.effectiveStatus).toBe("atrasado");
    expect(overdue.isOverdue).toBe(true);
    expect(overdue.remainingAmount).toBe(700);

    // Vencendo hoje com baixa parcial => parcial + isDueToday=true
    const partialToday = computeEffectiveInstallmentStatus({
      storedStatus: "parcial",
      amount: 500,
      settledAmount: 200,
      dueDate: "2026-11-21",
      todayDateKey: today,
    });
    expect(partialToday.effectiveStatus).toBe("parcial");
    expect(partialToday.isOverdue).toBe(false);
    expect(partialToday.isDueToday).toBe(true);
    expect(partialToday.remainingAmount).toBe(300);

    // Quitado com vencimento antigo NÃO fica atrasado
    const settledOld = computeEffectiveInstallmentStatus({
      storedStatus: "quitado",
      amount: 500,
      settledAmount: 500,
      dueDate: "2026-10-01",
      todayDateKey: today,
    });
    expect(settledOld.effectiveStatus).toBe("quitado");
    expect(settledOld.isOverdue).toBe(false);
    expect(settledOld.remainingAmount).toBe(0);

    expect(
      computeEffectiveAccountStatus({
        storedStatus: "parcial",
        installments: [overdue, partialToday],
      }),
    ).toBe("atrasado");
  });

  it("calcula KPIs consolidados onde baixa parcial reduz saldo e soma apenas realizado no mês", () => {
    const sampleAccounts: FinancialAccountView[] = [
      {
        id: PAYABLE_ID,
        organizationId: ORG_ID,
        direction: "payable",
        counterpartyName: "Fornecedor A",
        clientId: null,
        clientDocument: null,
        sourceOrderId: null,
        sourceOrderCode: null,
        categoryId: CAT_DESP_ID,
        categoryName: "Materiais",
        description: "Compra QGBT",
        issueDate: "2026-11-01",
        totalAmount: 1000,
        settledAmount: 350,
        remainingAmount: 650,
        nextDueDate: "2026-11-15",
        storedStatus: "parcial",
        effectiveStatus: "atrasado",
        hasOverdue: true,
        hasDueToday: false,
        overdueAmount: 150,
        installmentsCount: 2,
        settledInstallmentsCount: 0,
        notes: null,
        cancelledAt: null,
        cancelledByName: null,
        cancelReason: null,
        createdByName: "Reinaldo",
        attachments: [],
        createdAt: "2026-11-01T12:00:00Z",
        updatedAt: "2026-11-10T12:00:00Z",
        installments: [
          {
            id: "i1",
            direction: "payable",
            payableId: PAYABLE_ID,
            receivableId: null,
            installmentNo: 1,
            kind: "parcela",
            label: "Parcela 1/2",
            amount: 500,
            settledAmount: 350,
            remainingAmount: 150,
            dueDate: "2026-11-15",
            storedStatus: "parcial",
            effectiveStatus: "atrasado",
            isOverdue: true,
            isDueToday: false,
            settlements: [
              {
                id: "s1",
                installmentId: "i1",
                settledAt: "2026-11-10T15:00:00Z",
                settledDateKey: "2026-11-10",
                amount: 350,
                method: "pix",
                notes: null,
                createdBy: USER_ID,
                createdByName: "Reinaldo",
                reversedAt: null,
                reversedBy: null,
                reversedByName: null,
                reverseReason: null,
                createdAt: "2026-11-10T15:00:00Z",
              },
              // Baixa estornada não entra no total realizado do mês
              {
                id: "s2",
                installmentId: "i1",
                settledAt: "2026-11-09T15:00:00Z",
                settledDateKey: "2026-11-09",
                amount: 100,
                method: "pix",
                notes: null,
                createdBy: USER_ID,
                createdByName: "Reinaldo",
                reversedAt: "2026-11-09T16:00:00Z",
                reversedBy: USER_ID,
                reversedByName: "Reinaldo",
                reverseReason: "Erro",
                createdAt: "2026-11-09T15:00:00Z",
              },
            ],
          },
          {
            id: "i2",
            direction: "payable",
            payableId: PAYABLE_ID,
            receivableId: null,
            installmentNo: 2,
            kind: "parcela",
            label: "Parcela 2/2",
            amount: 500,
            settledAmount: 0,
            remainingAmount: 500,
            dueDate: "2026-11-21",
            storedStatus: "aberto",
            effectiveStatus: "aberto",
            isOverdue: false,
            isDueToday: true,
            settlements: [],
          },
        ],
      },
    ];

    const summary = computeAccountsSummary(sampleAccounts, "2026-11-21", "2026-11");
    expect(summary.pendingTotal).toBe(650);
    expect(summary.overdueTotal).toBe(150);
    expect(summary.dueTodayTotal).toBe(500);
    expect(summary.settledThisMonthTotal).toBe(350);
    expect(summary.overdueInstallmentsCount).toBe(1);
    expect(summary.dueTodayInstallmentsCount).toBe(1);
  });

  it("valida baixas, mapeia erros de saldo excedido/idempotência e reversão via RPC", async () => {
    const settleInput = validateSettleInstallmentInput({
      amount: "250,50",
      settledAt: "2026-11-21",
      method: "pix",
      idempotencyKey: "key-123",
    });
    expect(settleInput.amount).toBe("250.50");
    expect(settleInput.settledAt).toBe("2026-11-21T15:00:00.000Z");

    expect(() =>
      validateSettleInstallmentInput({
        amount: "0,00",
        settledAt: "2026-11-21",
        method: "pix",
      }),
    ).toThrow(FinanceiroValidationError);

    expect(() => validateReasonInput({ reason: "ab" })).toThrow(
      FinanceiroValidationError,
    );

    const rpcMock = vi
      .fn()
      .mockResolvedValueOnce({
        data: {
          settlementId: SETTLEMENT_ID,
          cashMovementId: "99999999-9999-4999-8999-999999999991",
          installmentId: INST_ID,
          installmentStatus: "parcial",
          parentStatus: "parcial",
          settledAmount: 250.5,
          remainingAmount: 249.5,
          idempotentReplay: false,
        },
        error: null,
      })
      .mockResolvedValueOnce({
        data: null,
        error: { code: "22023", message: "SETTLEMENT_EXCEEDS_BALANCE" },
      })
      .mockResolvedValueOnce({
        data: {
          settlementId: SETTLEMENT_ID,
          cashMovementId: "99999999-9999-4999-8999-999999999991",
          installmentId: INST_ID,
          installmentStatus: "aberto",
          parentStatus: "aberto",
          settledAmount: 0,
          remainingAmount: 500,
        },
        error: null,
      })
      .mockResolvedValueOnce({
        data: null,
        error: { code: "22023", message: "ACCOUNT_HAS_ACTIVE_SETTLEMENTS" },
      });

    const supabaseStub = {
      rpc: rpcMock,
    } as unknown as SupabaseClient<Database>;

    const settled = await settleFinancialInstallment(
      supabaseStub,
      INST_ID,
      settleInput,
    );
    expect(settled.settlementId).toBe(SETTLEMENT_ID);
    expect(settled.remainingAmount).toBe(249.5);

    await expect(
      settleFinancialInstallment(supabaseStub, INST_ID, settleInput),
    ).rejects.toThrow(FinanceiroValidationError);

    const reversed = await reverseFinancialSettlement(
      supabaseStub,
      SETTLEMENT_ID,
      "Pix devolvido",
    );
    expect(reversed.installmentStatus).toBe("aberto");
    expect(reversed.settledAmount).toBe(0);

    await expect(
      cancelFinancialAccount(supabaseStub, "payable", PAYABLE_ID, "Cancelar"),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("cria contas a pagar/receber via RPC e impede estorno direto de movimento gerado por baixa", async () => {
    const rpcMock = vi
      .fn()
      .mockResolvedValueOnce({
        data: { payableId: PAYABLE_ID, totalAmount: 300, installmentsCount: 1 },
        error: null,
      })
      .mockResolvedValueOnce({
        data: {
          receivableId: "44444444-4444-4444-8444-444444444449",
          totalAmount: 500,
          installmentsCount: 1,
        },
        error: null,
      })
      .mockResolvedValueOnce({
        data: null,
        error: { code: "22023", message: "ORDER_HAS_ACTIVE_SETTLEMENTS" },
      });

    const supabaseStub = {
      rpc: rpcMock,
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockResolvedValue({
                data: {
                  id: "mov-1",
                  status: "realizado",
                  source_type: "settlement",
                },
                error: null,
              }),
            }),
          }),
        }),
      }),
    } as unknown as SupabaseClient<Database>;

    const createdPayable = await createPayableAccount(
      supabaseStub,
      validatePayableCreateInput({
        supplierName: "Fornecedor X",
        categoryId: CAT_DESP_ID,
        description: "Material",
        installments: [{ amount: "300,00", dueDate: "2026-12-01" }],
      }),
    );
    expect(createdPayable.payableId).toBe(PAYABLE_ID);

    const createdRec = await createReceivableAccount(
      supabaseStub,
      validateReceivableCreateInput({
        clientId: CLIENT_ID,
        categoryId: CAT_REC_ID,
        description: "Serviço avulso",
        installments: [{ amount: "500,00", dueDate: "2026-12-05" }],
      }),
    );
    expect(createdRec.totalAmount).toBe(500);

    // Impede cancelar pedido com baixas financeiras ativas
    await expect(
      transitionOrderStatus(supabaseStub, ORDER_ID, "cancelado"),
    ).rejects.toMatchObject({ code: "CONFLICT" });

    // Impede cancelar/estornar diretamente no fluxo de caixa um movimento de baixa
    await expect(
      cancelOrReverseCashMovement(supabaseStub, ORG_ID, USER_ID, "mov-1", {
        status: "estornado",
        cancelReason: "Tentativa direta",
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("armazena comprovantes de contas a pagar em Storage privado com Signed URL e rollback", async () => {
    const createSignedUrlMock = vi.fn().mockResolvedValue({
      data: { signedUrl: "https://example.supabase.co/storage/v1/object/sign/financial-receipts/abc" },
      error: null,
    });
    const getPublicUrlMock = vi.fn();
    const removeMock = vi.fn().mockResolvedValue({ data: [], error: null });

    const storageSupabase = {
      from: vi.fn().mockImplementation((table: string) => {
        if (table === "payables") {
          return {
            select: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                eq: vi.fn().mockReturnValue({
                  maybeSingle: vi.fn().mockResolvedValue({
                    data: { id: PAYABLE_ID, status: "aberto" },
                    error: null,
                  }),
                }),
              }),
            }),
          };
        }
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                eq: vi.fn().mockReturnValue({
                  maybeSingle: vi.fn().mockResolvedValue({
                    data: {
                      id: ATT_ID,
                      organization_id: ORG_ID,
                      payable_id: PAYABLE_ID,
                      private_storage_path: `${ORG_ID}/payables/${PAYABLE_ID}/${ATT_ID}_boleto.pdf`,
                      file_name: "boleto.pdf",
                      content_type: "application/pdf",
                      file_size_bytes: 5120,
                      uploaded_by: USER_ID,
                      created_at: "2026-11-21T12:00:00Z",
                    },
                    error: null,
                  }),
                }),
              }),
            }),
          }),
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
            createSignedUrl: createSignedUrlMock,
            getPublicUrl: getPublicUrlMock,
          };
        }),
      },
    } as unknown as SupabaseClient<Database>;

    const signed = await createPayableAttachmentSignedUrl(
      storageSupabase,
      ORG_ID,
      PAYABLE_ID,
      ATT_ID,
      120,
    );
    expect(signed.signedUrl).toContain("/object/sign/");
    expect(getPublicUrlMock).not.toHaveBeenCalled();

    await expect(
      uploadPayableAttachment(storageSupabase, ORG_ID, USER_ID, PAYABLE_ID, {
        name: "boleto.pdf",
        type: "application/pdf",
        size: 1024,
        buffer: new Uint8Array([1, 2, 3]),
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(removeMock).toHaveBeenCalledTimes(1);
  });

  it("permite edição apenas quando não houve nenhuma baixa (nem estornada) e conta não está cancelada, respeitando travas de Pedido", async () => {
    expect(
      getFinancialAccountEditability({
        storedStatus: "aberto",
        settledAmount: 0,
        installments: [{ settlements: [] }],
      }),
    ).toEqual({ editable: true, reason: null });

    const cancelled = getFinancialAccountEditability({
      storedStatus: "cancelado",
      settledAmount: 0,
      installments: [{ settlements: [] }],
    });
    expect(cancelled.editable).toBe(false);
    expect(cancelled.reason).toContain("cancelada");

    // Mesmo após estorno total (settledAmount = 0), existência de baixa histórica bloqueia edição
    const reversedHistory = getFinancialAccountEditability({
      storedStatus: "aberto",
      settledAmount: 0,
      installments: [{ settlements: [{ id: "rev-1", reversedAt: "2026-11-24T01:00:00Z" }] }],
    });
    expect(reversedHistory.editable).toBe(false);
    expect(reversedHistory.reason).toContain("baixa");

    const partial = getFinancialAccountEditability({
      storedStatus: "parcial",
      settledAmount: 100,
      installments: [{ settlements: [{ id: "s-1", reversedAt: null }] }],
    });
    expect(partial.editable).toBe(false);

    const rpcMock = vi
      .fn()
      .mockResolvedValueOnce({
        data: { payableId: PAYABLE_ID, totalAmount: 900, installmentsCount: 2 },
        error: null,
      })
      .mockResolvedValueOnce({
        data: null,
        error: { code: "22023", message: "ACCOUNT_HAS_SETTLEMENTS" },
      })
      .mockResolvedValueOnce({
        data: null,
        error: { code: "22023", message: "ORDER_TOTAL_LOCKED" },
      });

    const stub = { rpc: rpcMock } as unknown as SupabaseClient<Database>;

    const payableInput = validatePayableCreateInput({
      supplierName: "Fornecedor Editado Ltda",
      categoryId: CAT_DESP_ID,
      description: "Compra atualizada",
      issueDate: "2026-11-24",
      installments: [
        { installmentNo: 1, kind: "parcela", amount: "450,00", dueDate: "2026-12-01" },
        { installmentNo: 2, kind: "parcela", amount: "450,00", dueDate: "2027-01-01" },
      ],
    });
    const updatedPayable = await updatePayableAccount(stub, PAYABLE_ID, payableInput);
    expect(updatedPayable.totalAmount).toBe(900);
    expect(updatedPayable.installmentsCount).toBe(2);

    await expect(
      updatePayableAccount(stub, PAYABLE_ID, payableInput),
    ).rejects.toMatchObject({ code: "CONFLICT" });

    const receivableInput = validateReceivableCreateInput({
      clientId: CLIENT_ID,
      categoryId: CAT_REC_ID,
      description: "Recebível Pedido ajustado",
      issueDate: "2026-11-24",
      installments: [
        { installmentNo: 1, kind: "parcela", amount: "500,00", dueDate: "2026-12-05" },
      ],
    });
    await expect(
      updateReceivableAccount(stub, RECEIVABLE_ID, receivableInput),
    ).rejects.toBeInstanceOf(FinanceiroValidationError);
  });

  it("filtra contas a pagar/receber por mês de vencimento das parcelas", () => {
    const makeAccount = (
      id: string,
      installmentsDueDates: string[],
      storedStatus: "aberto" | "cancelado" = "aberto",
    ) =>
      ({
        id,
        storedStatus,
        installments: installmentsDueDates.map((dueDate, idx) => ({
          id: `${id}-inst-${idx + 1}`,
          dueDate,
          storedStatus,
        })),
      }) as unknown as Parameters<typeof computeAccountsSummary>[0][number];

    const accounts = [
      makeAccount("acc-nov", ["2026-11-25"]),
      makeAccount("acc-multi", ["2026-11-28", "2026-12-28"]),
      makeAccount("acc-jan", ["2027-01-10"]),
      makeAccount("acc-cancel", ["2026-12-05"], "cancelado"),
    ];

    expect(filterAccountsByDueMonth(accounts, "all").map((a) => a.id)).toEqual([
      "acc-nov",
      "acc-multi",
      "acc-jan",
      "acc-cancel",
    ]);

    expect(
      filterAccountsByDueMonth(accounts, "2026-11").map((a) => a.id),
    ).toEqual(["acc-nov", "acc-multi"]);

    expect(
      filterAccountsByDueMonth(accounts, "2026-12").map((a) => a.id),
    ).toEqual(["acc-multi", "acc-cancel"]);

    expect(
      filterAccountsByDueMonth(accounts, "2027-01").map((a) => a.id),
    ).toEqual(["acc-jan"]);

    expect(
      filterAccountsByDueMonth(accounts, "2027-02").map((a) => a.id),
    ).toEqual([]);
  });

  it("permite cancelar contas em aberto ou quitadas (estornando baixas e fluxo de caixa) e bloqueia parciais/canceladas", async () => {
    expect(getFinancialAccountCancellability({ storedStatus: "aberto" })).toEqual({
      cancellable: true,
      reason: null,
    });
    expect(getFinancialAccountCancellability({ storedStatus: "quitado" })).toEqual({
      cancellable: true,
      reason: null,
    });

    const partial = getFinancialAccountCancellability({ storedStatus: "parcial" });
    expect(partial.cancellable).toBe(false);
    expect(partial.reason).toContain("parcial");

    const cancelled = getFinancialAccountCancellability({ storedStatus: "cancelado" });
    expect(cancelled.cancellable).toBe(false);
    expect(cancelled.reason).toContain("cancelada");

    const rpcMock = vi
      .fn()
      .mockResolvedValueOnce({
        data: {
          direction: "receivable",
          accountId: RECEIVABLE_ID,
          status: "cancelado",
          reversedSettlementsCount: 2,
          reversedCashMovementsCount: 2,
        },
        error: null,
      })
      .mockResolvedValueOnce({
        data: null,
        error: { code: "22023", message: "ACCOUNT_PARTIAL_CANNOT_CANCEL" },
      });

    const stub = { rpc: rpcMock } as unknown as SupabaseClient<Database>;

    const result = await cancelFinancialAccount(
      stub,
      "receivable",
      RECEIVABLE_ID,
      "Lançamento duplicado",
    );
    expect(result).toEqual({
      direction: "receivable",
      accountId: RECEIVABLE_ID,
      status: "cancelado",
      reversedSettlementsCount: 2,
      reversedCashMovementsCount: 2,
    });

    await expect(
      cancelFinancialAccount(stub, "receivable", RECEIVABLE_ID, "Cancelar parcial"),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });
});

