import { describe, expect, it } from "vitest";
import {
  buildFinancialAlertDedupeKey,
  buildFinancialAlertDirectionPreview,
  classifyFinancialAlertInstallments,
  computeOutboxRetryOutcome,
  diffDaysIsoDate,
  FINANCIAL_ALERT_ENTITY_TYPE,
  FINANCIAL_ALERT_EVENT_TYPES,
  getSaoPaulo0700ScheduledIso,
  getSaoPauloDateKeyFromInstant,
  selectEligibleFinancialAlertRecipients,
  type RawFinancialAlertInstallment,
} from "@/lib/financeiro/daily-alerts";
import {
  buildFinancialAlertDedupeKey as buildEdgeDedupeKey,
  buildFinancialAlertDirectionSummary as buildEdgeSummary,
  getSaoPauloDateKey as getEdgeSaoPauloDateKey,
} from "../supabase/functions/_shared/financial-daily-alerts";

const USER_REINALDO = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const USER_TECNICO = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const USER_ADMIN = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

describe("SPEC-12 — Alertas Financeiros Diários das 07h (WhatsApp)", () => {
  it("resolve corretamente 07:00 America/Sao_Paulo e virada de mês/ano sem drift de timezone", () => {
    // 2026-12-01T02:59:59Z ainda é 2026-11-30 23:59:59 BRT
    const beforeMidnightBrt = new Date("2026-12-01T02:59:59.000Z");
    expect(getSaoPauloDateKeyFromInstant(beforeMidnightBrt)).toBe("2026-11-30");
    expect(getEdgeSaoPauloDateKey(beforeMidnightBrt)).toBe("2026-11-30");

    // 2026-12-01T10:00:00Z é exatamente 07:00:00 BRT na virada para dezembro
    const sevenAmBrt = new Date("2026-12-01T10:00:00.000Z");
    expect(getSaoPauloDateKeyFromInstant(sevenAmBrt)).toBe("2026-12-01");
    expect(getEdgeSaoPauloDateKey(sevenAmBrt)).toBe("2026-12-01");
    expect(getSaoPaulo0700ScheduledIso("2026-12-01")).toBe("2026-12-01T10:00:00.000Z");

    // Virada de mês e ano em dias de atraso
    expect(diffDaysIsoDate("2026-11-30", "2026-12-01")).toBe(1);
    expect(diffDaysIsoDate("2026-12-31", "2027-01-01")).toBe(1);
    expect(diffDaysIsoDate("2028-02-29", "2028-03-01")).toBe(1);
  });

  it("separa exatamente em duas mensagens (pagar vs receber), com blocos hoje/atrasadas distintos e saldo após baixas parciais", () => {
    const rows: RawFinancialAlertInstallment[] = [
      // Pagar hoje com baixa parcial: 600,00 - 250,00 = saldo 350,00
      {
        installmentId: "i-pay-today",
        accountId: "acc-p1",
        direction: "payable",
        counterpartyName: "Distribuidora Energia Sul",
        description: "Disjuntores caixa moldada",
        sourceOrderCode: null,
        installmentNo: 1,
        totalInstallments: 2,
        kind: "parcela",
        dueDate: "2026-12-01",
        amount: "600.00",
        settledAmount: "250.00",
        installmentStatus: "parcial",
        accountStatus: "parcial",
      },
      // Pagar atrasada na virada de mês (30/11 -> 01/12 = 1d atraso)
      {
        installmentId: "i-pay-overdue",
        accountId: "acc-p2",
        direction: "payable",
        counterpartyName: "Cemig Energia",
        description: "Conta energia galpão",
        sourceOrderCode: null,
        installmentNo: 1,
        totalInstallments: 1,
        kind: "parcela",
        dueDate: "2026-11-30",
        amount: "420.50",
        settledAmount: "0.00",
        installmentStatus: "aberto",
        accountStatus: "aberto",
      },
      // Pagar quitada e futura: devem ser ignoradas
      {
        installmentId: "i-pay-paid",
        accountId: "acc-p3",
        direction: "payable",
        counterpartyName: "Fornecedor Quitado",
        description: "Cabos",
        sourceOrderCode: null,
        installmentNo: 1,
        totalInstallments: 1,
        kind: "parcela",
        dueDate: "2026-11-29",
        amount: "100.00",
        settledAmount: "100.00",
        installmentStatus: "quitado",
        accountStatus: "quitado",
      },
      {
        installmentId: "i-pay-future",
        accountId: "acc-p1",
        direction: "payable",
        counterpartyName: "Distribuidora Energia Sul",
        description: "Disjuntores caixa moldada",
        sourceOrderCode: null,
        installmentNo: 2,
        totalInstallments: 2,
        kind: "parcela",
        dueDate: "2026-12-15",
        amount: "600.00",
        settledAmount: "0.00",
        installmentStatus: "aberto",
        accountStatus: "parcial",
      },
      // Receber hoje (pedido confirmado com entrada quitada e parcela 1/2 vencendo hoje)
      {
        installmentId: "i-rec-today",
        accountId: "acc-r1",
        direction: "receivable",
        counterpartyName: "Metalúrgica Vale Sul",
        description: "Adequação QGBT",
        sourceOrderCode: "PED-0014",
        installmentNo: 1,
        totalInstallments: 2,
        kind: "parcela",
        dueDate: "2026-12-01",
        amount: "1500.00",
        settledAmount: "500.00",
        installmentStatus: "parcial",
        accountStatus: "parcial",
      },
      // Receber atrasada
      {
        installmentId: "i-rec-overdue",
        accountId: "acc-r2",
        direction: "receivable",
        counterpartyName: "Supermercado Horizonte",
        description: "Manutenção SPDA",
        sourceOrderCode: null,
        installmentNo: 1,
        totalInstallments: 1,
        kind: "parcela",
        dueDate: "2026-11-25",
        amount: "890.00",
        settledAmount: "0.00",
        installmentStatus: "aberto",
        accountStatus: "aberto",
      },
      // Receber cancelada: deve ser ignorada
      {
        installmentId: "i-rec-cancelled",
        accountId: "acc-r3",
        direction: "receivable",
        counterpartyName: "Cliente Cancelado",
        description: "Serviço cancelado",
        sourceOrderCode: null,
        installmentNo: 1,
        totalInstallments: 1,
        kind: "parcela",
        dueDate: "2026-11-20",
        amount: "300.00",
        settledAmount: "0.00",
        installmentStatus: "cancelado",
        accountStatus: "cancelado",
      },
    ];

    const payPreview = buildFinancialAlertDirectionPreview({
      rows,
      direction: "payable",
      dateKey: "2026-12-01",
    });
    const recPreview = buildFinancialAlertDirectionPreview({
      rows,
      direction: "receivable",
      dateKey: "2026-12-01",
    });

    // Paridade exata entre runtime Next.js e runtime Deno Edge Function
    const edgePay = buildEdgeSummary({
      rows,
      direction: "payable",
      dateKey: "2026-12-01",
    });
    const edgeRec = buildEdgeSummary({
      rows,
      direction: "receivable",
      dateKey: "2026-12-01",
    });
    expect(payPreview.messageText).toBe(edgePay.messageText);
    expect(recPreview.messageText).toBe(edgeRec.messageText);

    // Totais independentes (sem misturar pagar + receber)
    expect(payPreview.dueTodayCount).toBe(1);
    expect(payPreview.dueTodayTotal).toBe(350);
    expect(payPreview.overdueCount).toBe(1);
    expect(payPreview.overdueTotal).toBe(420.5);
    expect(payPreview.grandTotal).toBe(770.5);

    expect(recPreview.dueTodayCount).toBe(1);
    expect(recPreview.dueTodayTotal).toBe(1000);
    expect(recPreview.overdueCount).toBe(1);
    expect(recPreview.overdueTotal).toBe(890);
    expect(recPreview.grandTotal).toBe(1890);

    // Mensagem Contas a pagar não vaza contas a receber
    expect(payPreview.messageText).toContain("*Contas a pagar — GSI (01/12/2026)*");
    expect(payPreview.messageText).toContain("*Vencem hoje (1):*");
    expect(payPreview.messageText).toContain("saldo R$ 350,00 (parcial de R$ 600,00)");
    expect(payPreview.messageText).toContain("*Atrasadas (1):*");
    expect(payPreview.messageText).toContain("[30/11/2026 · 1d atraso]");
    expect(payPreview.messageText).toContain("Total pendente (hoje + atrasadas): R$ 770,50");
    expect(payPreview.messageText).not.toContain("Metalúrgica Vale Sul");
    expect(payPreview.messageText).not.toContain("Fornecedor Quitado");

    // Mensagem Contas a receber não vaza contas a pagar
    expect(recPreview.messageText).toContain("*Contas a receber — GSI (01/12/2026)*");
    expect(recPreview.messageText).toContain("[PED-0014]");
    expect(recPreview.messageText).toContain("saldo R$ 1.000,00 (parcial de R$ 1.500,00)");
    expect(recPreview.messageText).toContain("[25/11/2026 · 6d atraso]");
    expect(recPreview.messageText).toContain("Total pendente (hoje + atrasadas): R$ 1.890,00");
    expect(recPreview.messageText).not.toContain("Distribuidora Energia Sul");
    expect(recPreview.messageText).not.toContain("Cliente Cancelado");
  });

  it("gera texto explícito 'Sem contas ... hoje' e 'Sem atrasadas' quando não há pendências", () => {
    const emptyPay = buildFinancialAlertDirectionPreview({
      rows: [],
      direction: "payable",
      dateKey: "2026-12-01",
    });
    const emptyRec = buildFinancialAlertDirectionPreview({
      rows: [],
      direction: "receivable",
      dateKey: "2026-12-01",
    });

    expect(emptyPay.messageText).toContain("- Sem contas a pagar hoje.");
    expect(emptyPay.messageText).toContain("- Sem atrasadas.");
    expect(emptyPay.messageText).toContain("R$ 0,00");

    expect(emptyRec.messageText).toContain("- Sem contas a receber hoje.");
    expect(emptyRec.messageText).toContain("- Sem atrasadas.");
    expect(emptyRec.messageText).toContain("R$ 0,00");
  });

  it("gera chaves idempotentes distintas por data, direção e usuário sem colidir com SPEC-07", () => {
    const kPay = buildFinancialAlertDedupeKey({
      direction: "payable",
      userId: USER_REINALDO,
      dateKey: "2026-12-01",
    });
    const kRec = buildFinancialAlertDedupeKey({
      direction: "receivable",
      userId: USER_REINALDO,
      dateKey: "2026-12-01",
    });
    const kNextDay = buildFinancialAlertDedupeKey({
      direction: "payable",
      userId: USER_REINALDO,
      dateKey: "2026-12-02",
    });

    expect(kPay).toBe(`financial_alert:payable:${USER_REINALDO}:2026-12-01`);
    expect(kRec).toBe(`financial_alert:receivable:${USER_REINALDO}:2026-12-01`);
    expect(kPay).not.toBe(kRec);
    expect(kPay).not.toBe(kNextDay);
    expect(kPay).toBe(
      buildEdgeDedupeKey({
        direction: "payable",
        userId: USER_REINALDO,
        dateKey: "2026-12-01",
      }),
    );

    // Rotina distinta da SPEC-07 (daily_summary)
    expect(FINANCIAL_ALERT_ENTITY_TYPE).toBe("financial_daily_alert");
    expect(FINANCIAL_ALERT_EVENT_TYPES.payable).toBe("financial_payables_0700");
    expect(FINANCIAL_ALERT_EVENT_TYPES.receivable).toBe("financial_receivables_0700");
    expect(kPay).not.toContain("daily_summary");
  });

  it("filtra estritamente destinatários autorizados com perfil ativo e acesso ao Financeiro (nunca técnicos/clientes/inativos)", () => {
    const eligible = selectEligibleFinancialAlertRecipients([
      // Técnico sem acesso ao módulo financeiro -> BLOQUEADO
      {
        authorizationId: "auth-tec",
        userId: USER_TECNICO,
        userName: "Técnico Campo",
        userRole: "usuario",
        userStatus: "active",
        label: "Técnico",
        phoneE164: "+5534988881111",
        authIsActive: true,
        receivesFinancialAlerts: true,
        hasFinanceiroView: false,
        whatsappNotificationsEnabled: true,
      },
      // Reinaldo pendente ainda não aprovado -> BLOQUEADO até aprovação
      {
        authorizationId: "auth-pending",
        userId: USER_REINALDO,
        userName: "José Reinaldo",
        userRole: "usuario",
        userStatus: "pending",
        label: "Reinaldo",
        phoneE164: "+5534999990000",
        authIsActive: true,
        receivesFinancialAlerts: true,
        hasFinanceiroView: true,
        whatsappNotificationsEnabled: true,
      },
      // Admin ativo autorizado com alertas ligados -> PERMITIDO
      {
        authorizationId: "auth-admin",
        userId: USER_ADMIN,
        userName: "Reinaldo Diretoria",
        userRole: "administrador",
        userStatus: "active",
        label: "Diretoria",
        phoneE164: "(34) 98832-2462",
        authIsActive: true,
        receivesFinancialAlerts: true,
        hasFinanceiroView: false, // admin tem acesso implícito
        whatsappNotificationsEnabled: true,
      },
      // Segundo número do mesmo usuário já elegível -> deduplicado por userId
      {
        authorizationId: "auth-admin-2",
        userId: USER_ADMIN,
        userName: "Reinaldo Diretoria",
        userRole: "administrador",
        userStatus: "active",
        label: "Secundário",
        phoneE164: "+5534988322462",
        authIsActive: true,
        receivesFinancialAlerts: true,
        hasFinanceiroView: true,
        whatsappNotificationsEnabled: true,
      },
    ]);

    expect(eligible).toHaveLength(1);
    expect(eligible[0].userId).toBe(USER_ADMIN);
    expect(eligible[0].normalizedPhoneE164).toBe("+5534988322462");
  });

  it("audita falhas e agenda backoff de retry sem simular sucesso quando Evolution está inativa ou falha", () => {
    const nowMs = Date.parse("2026-12-01T10:00:00.000Z");

    // Evolution inativa: nunca marca sent nem incrementa tentativas
    const unconfigured = computeOutboxRetryOutcome({
      currentAttempts: 0,
      nowMs,
      result: {
        ok: false,
        configured: false,
        retryable: false,
        externalMessageId: null,
        error: "Evolution API inativa",
      },
    });
    expect(unconfigured.status).toBe("pending");
    expect(unconfigured.attempts).toBe(0);
    expect(unconfigured.sentAt).toBeNull();

    // Falha 1 (retryable HTTP 503): status failed, attempts=1, nextRetry em +2min
    const retry1 = computeOutboxRetryOutcome({
      currentAttempts: 0,
      nowMs,
      result: {
        ok: false,
        configured: true,
        retryable: true,
        externalMessageId: null,
        error: "Evolution HTTP 503",
      },
    });
    expect(retry1.status).toBe("failed");
    expect(retry1.attempts).toBe(1);
    expect(retry1.nextRetryAt).toBe("2026-12-01T10:02:00.000Z");

    // Falha 3 (esgotou MAX_ATTEMPTS=3): sem próximo retry automático
    const exhausted = computeOutboxRetryOutcome({
      currentAttempts: 2,
      nowMs,
      result: {
        ok: false,
        configured: true,
        retryable: true,
        externalMessageId: null,
        error: "Evolution HTTP 502",
      },
    });
    expect(exhausted.status).toBe("failed");
    expect(exhausted.attempts).toBe(3);
    expect(exhausted.nextRetryAt).toBeNull();

    // Sucesso no retry 2: marca sent + externalMessageId e limpa erro
    const success = computeOutboxRetryOutcome({
      currentAttempts: 1,
      nowMs,
      result: {
        ok: true,
        configured: true,
        retryable: false,
        externalMessageId: "evo-msg-123",
        error: null,
      },
    });
    expect(success.status).toBe("sent");
    expect(success.attempts).toBe(2);
    expect(success.externalMessageId).toBe("evo-msg-123");
    expect(success.lastError).toBeNull();
  });

  it("ordena parcelas atrasadas da mais antiga para a mais recente e preserva resumo correto acima de 12 itens", () => {
    const manyOverdue: RawFinancialAlertInstallment[] = Array.from(
      { length: 14 },
      (_, idx) => ({
        installmentId: `over-${idx + 1}`,
        accountId: `acc-${idx + 1}`,
        direction: "payable",
        counterpartyName: `Fornecedor ${String(idx + 1).padStart(2, "0")}`,
        description: "Compra material",
        sourceOrderCode: null,
        installmentNo: 1,
        totalInstallments: 1,
        kind: "parcela",
        dueDate: `2026-11-${String(10 + idx).padStart(2, "0")}`,
        amount: "100.00",
        settledAmount: "0.00",
        installmentStatus: "aberto",
        accountStatus: "aberto",
      }),
    );

    const classified = classifyFinancialAlertInstallments(
      manyOverdue,
      "payable",
      "2026-12-01",
    );
    expect(classified.overdue[0].dueDate).toBe("2026-11-10");
    expect(classified.overdueTotalCents).toBe(140_000);

    const preview = buildFinancialAlertDirectionPreview({
      rows: manyOverdue,
      direction: "payable",
      dateKey: "2026-12-01",
      maxItemsPerBlock: 12,
    });
    expect(preview.overdueCount).toBe(14);
    expect(preview.overdueTotal).toBe(1400);
    expect(preview.messageText).toContain("+2 outra(s) parcela(s) atrasada(s) (R$ 200,00)");
    expect(preview.messageText).toContain("Subtotal atrasadas: R$ 1.400,00");
  });
});

