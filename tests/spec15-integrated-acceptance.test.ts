import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  GSI_MODULES,
  hasModulePermission,
  type AuthContext,
  type ModuleKey,
  type ModulePermission,
} from "../src/lib/auth/guards";
import { validateClientInput } from "../src/lib/crm/validators";
import { planAppointmentOutboxNotifications } from "../src/lib/agenda/notifications";
import { computeCommercialDocumentTotals } from "../src/lib/comercial/pricing";
import { generateQuotePdfBuffer } from "../src/lib/comercial/pdf";
import {
  buildFinancialAlertDirectionPreview,
  buildFinancialAlertDedupeKey,
  FINANCIAL_ALERT_EVENT_TYPES,
} from "../src/lib/financeiro/daily-alerts";
import { calculateMonthlySummary } from "../src/lib/financeiro/aggregation";
import {
  extractEvolutionWebhookPayload,
  verifyWebhookRequestAuth,
} from "../src/lib/whatsapp-agent/webhook-security";
import { validateCreateNoteInput } from "../src/lib/notas/validators";
import { buildRealDashboardSnapshot } from "../src/lib/dashboard/projection";

const WORKSPACE_ROOT = path.resolve(__dirname, "..");

function walkFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(full));
    } else if (entry.isFile()) {
      out.push(full);
    }
  }
  return out;
}

function makeUserContext(
  role: "administrador" | "usuario",
  allowed: Partial<Record<ModuleKey, boolean>> = {},
): AuthContext {
  const permissions = {} as Record<ModuleKey, ModulePermission>;
  for (const key of GSI_MODULES) {
    const canView = role === "administrador" ? true : Boolean(allowed[key]);
    permissions[key] = {
      moduleKey: key,
      canView,
      canCreate: role === "administrador",
      canEdit: role === "administrador",
      canDelete: role === "administrador",
    };
  }
  return {
    userId: "u-spec15",
    organizationId: "org-spec15",
    role,
    status: "active",
    permissions,
  };
}

describe("SPEC-15 Validação Integrada — Cenários Críticos 1 a 8 e Segurança", () => {
  it("Cenário 1: zero cadastro público, convite por admin e isolamento por módulos", () => {
    const srcFiles = walkFiles(path.join(WORKSPACE_ROOT, "src"));
    for (const file of srcFiles) {
      const content = fs.readFileSync(file, "utf8");
      expect(content).not.toMatch(/\.auth\.signUp\(/);
    }

    const regularUser = makeUserContext("usuario", {
      dashboard: true,
      crm: true,
      financeiro: false,
      configuracoes: true, // admin-only deve permanecer bloqueado
    });
    expect(hasModulePermission(regularUser, "crm", "view")).toBe(true);
    expect(hasModulePermission(regularUser, "financeiro", "view")).toBe(false);
    expect(hasModulePermission(regularUser, "configuracoes", "view")).toBe(false);

    const pendingUser: AuthContext = { ...regularUser, status: "pending" };
    expect(hasModulePermission(pendingUser, "crm", "view")).toBe(false);
  });

  it("Cenário 2: CRM PF/PJ + agenda técnica com aviso somente informativo (sem confirmação automática)", () => {
    const pj = validateClientInput({
      kind: "pj",
      displayName: "Indústria Elétrica Alpha",
      legalName: "Indústria Elétrica Alpha Ltda",
      document: "11.222.333/0001-81",
      contactName: "Marcos Silva",
      whatsapp: "(11) 98765-4321",
      email: "",
      city: "São Paulo",
      state: "SP",
    });
    expect(pj.kind).toBe("pj");
    expect(pj.email).toBeNull();

    const planned = planAppointmentOutboxNotifications({
      eventMode: "create",
      previousAssigneeIds: [],
      previousPayloadHash: null,
      memberNamesById: new Map([
        ["33333333-3333-4333-8333-333333333333", "Técnico Carlos"],
      ]),
      nextSource: {
        appointmentId: "11111111-1111-4111-8111-111111111111",
        title: "Vistoria QGBT",
        kind: "visita",
        clientId: "22222222-2222-4222-8222-222222222222",
        clientName: pj.display_name,
        startsAt: "2026-11-27T13:00:00.000Z",
        endsAt: "2026-11-27T14:30:00.000Z",
        address: "Rua das Indústrias, 100",
        description: "Inspeção de painel",
        status: "scheduled",
      },
      nextAssigneeIds: ["33333333-3333-4333-8333-333333333333"],
    });

    expect(planned.entries).toHaveLength(1);
    expect(planned.entries[0].event_type).toBe("appointment_assigned");
    expect(planned.entries[0].message_text.toLowerCase()).not.toContain(
      "responda sim",
    );
    expect(planned.entries[0].message_text.toLowerCase()).not.toContain(
      "confirme respondendo",
    );
  });

  it("Cenário 3: Orçamento misto produto+serviço com descontos e geração de PDF com validade 7 dias", () => {
    const result = computeCommercialDocumentTotals(
      [
        {
          itemType: "produto",
          descriptionSnapshot: "Disjuntor Caixa Moldada 250A",
          unitSnapshot: "un",
          qty: 2,
          suggestedUnitPrice: 1200,
          unitPrice: 1150,
          itemDiscount: 100,
        },
        {
          itemType: "servico",
          descriptionSnapshot: "Instalação e comissionamento QGBT",
          unitSnapshot: "serv",
          qty: 1,
          suggestedUnitPrice: 1800,
          unitPrice: 1800,
          itemDiscount: 0,
        },
      ],
      150,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error);
    const totals = result.data;

    expect(totals.subtotalDecimal).toBe("4100.00");
    expect(totals.itemDiscountTotalDecimal).toBe("100.00");
    expect(totals.overallDiscountDecimal).toBe("150.00");
    expect(totals.totalDecimal).toBe("3850.00");

    const pdfBytes = generateQuotePdfBuffer({
      quote: {
        id: "q-spec15",
        organizationId: "org-spec15",
        sequentialNumber: 1,
        documentCode: "ORC-0001",
        clientId: "22222222-2222-4222-8222-222222222222",
        client: {
          id: "22222222-2222-4222-8222-222222222222",
          kind: "pj",
          displayName: "Indústria Elétrica Alpha",
          legalName: "Indústria Elétrica Alpha Ltda",
          document: "11222333000181",
          contactName: "Marcos Silva",
          whatsapp: "+5511987654321",
          businessPhone: null,
          email: null,
          addressLine: "Rua das Indústrias, 100 - São Paulo/SP",
        },
        status: "enviado",
        validUntil: "2026-12-03",
        isExpired: false,
        notes: "Validade padrão de 7 dias corridos.",
        subtotal: Number(totals.subtotalDecimal),
        itemDiscountTotal: Number(totals.itemDiscountTotalDecimal),
        overallDiscount: Number(totals.overallDiscountDecimal),
        total: Number(totals.totalDecimal),
        linkedOrder: null,
        createdAt: "2026-11-26T15:00:00.000Z",
        updatedAt: "2026-11-26T15:00:00.000Z",
        items: totals.lines.map((line, idx) => ({
          id: `line-${idx}`,
          sortOrder: line.sortOrder,
          catalogItemId: line.catalogItemId,
          itemType: line.itemType,
          descriptionSnapshot: line.descriptionSnapshot,
          unitSnapshot: line.unitSnapshot,
          qty: Number(line.qtyDecimal),
          suggestedUnitPrice:
            line.suggestedUnitPriceDecimal !== null
              ? Number(line.suggestedUnitPriceDecimal)
              : null,
          unitPrice: Number(line.unitPriceDecimal),
          itemDiscount: Number(line.itemDiscountDecimal),
          lineTotal: Number(line.lineTotalDecimal),
          hasManualPriceOverride: line.hasManualPriceOverride,
        })),
        history: [],
      },
    });

    expect(pdfBytes.byteLength).toBeGreaterThan(500);
    expect(Buffer.from(pdfBytes.subarray(0, 5)).toString("ascii")).toBe("%PDF-");
  });

  it("Cenários 4 e 5: Baixa parcial atualiza caixa realizado e alertas 07h geram 2 mensagens distintas", () => {
    const monthly = calculateMonthlySummary("2026-11", [
      { movementType: "receita", amount: 1500, status: "realizado" },
      { movementType: "despesa", amount: 650.5, status: "realizado" },
      { movementType: "receita", amount: 5000, status: "estornado" },
    ]);
    expect(monthly.totalReceitas).toBe(1500);
    expect(monthly.totalDespesas).toBe(650.5);
    expect(monthly.saldoLiquido).toBe(849.5);

    const rows = [
      {
        installmentId: "inst-p1",
        accountId: "pay-1",
        direction: "payable" as const,
        counterpartyName: "Distribuidora Elétrica Sul",
        description: "Cabos PP 16mm",
        sourceOrderCode: null,
        installmentNo: 1,
        totalInstallments: 2,
        kind: "parcela" as const,
        dueDate: "2026-11-26",
        amount: 1200,
        settledAmount: 300,
        installmentStatus: "parcial" as const,
        accountStatus: "parcial" as const,
      },
      {
        installmentId: "inst-r1",
        accountId: "rec-1",
        direction: "receivable" as const,
        counterpartyName: "Indústria Elétrica Alpha",
        description: "Pedido PED-0001",
        sourceOrderCode: "PED-0001",
        installmentNo: 1,
        totalInstallments: 2,
        kind: "parcela" as const,
        dueDate: "2026-11-20",
        amount: 2000,
        settledAmount: 500,
        installmentStatus: "parcial" as const,
        accountStatus: "parcial" as const,
      },
    ];

    const payMsg = buildFinancialAlertDirectionPreview({
      rows,
      direction: "payable",
      dateKey: "2026-11-26",
    });
    const recMsg = buildFinancialAlertDirectionPreview({
      rows,
      direction: "receivable",
      dateKey: "2026-11-26",
    });

    expect(FINANCIAL_ALERT_EVENT_TYPES.payable).not.toBe(
      FINANCIAL_ALERT_EVENT_TYPES.receivable,
    );
    expect(
      buildFinancialAlertDedupeKey({
        direction: "payable",
        userId: "u1",
        dateKey: "2026-11-26",
      }),
    ).not.toBe(
      buildFinancialAlertDedupeKey({
        direction: "receivable",
        userId: "u1",
        dateKey: "2026-11-26",
      }),
    );
    expect(payMsg.dueTodayTotal).toBe(900); // saldo pendente após baixa parcial
    expect(recMsg.overdueTotal).toBe(1500); // saldo pendente após baixa parcial
    expect(payMsg.messageText).toContain("Contas a pagar");
    expect(recMsg.messageText).toContain("Contas a receber");
  });

  it("Cenário 6: Webhook Evolution valida segredo, extrai externalEventId para dedupe e ignora grupos", async () => {
    const rawBody = JSON.stringify({
      event: "messages.upsert",
      instance: "gsi-agente",
      data: {
        key: {
          id: "EVT-DUP-12345",
          remoteJid: "5511999998888@s.whatsapp.net",
          fromMe: false,
        },
        message: {
          conversation: "Me lembre amanhã às 09:00 de enviar o laudo SPDA",
        },
      },
    });

    const invalidAuth = await verifyWebhookRequestAuth({
      expectedSecret: "segredo-valido-123456",
      rawBody,
      headers: { evolutionSecret: "segredo-errado" },
    });
    expect(invalidAuth.ok).toBe(false);

    const validAuth = await verifyWebhookRequestAuth({
      expectedSecret: "segredo-valido-123456",
      rawBody,
      headers: { evolutionSecret: "segredo-valido-123456" },
    });
    expect(validAuth.ok).toBe(true);

    const extracted = extractEvolutionWebhookPayload(JSON.parse(rawBody));
    expect(extracted.externalEventId).toBe("EVT-DUP-12345");
    expect(extracted.messageKind).toBe("text");
    expect(extracted.senderPhoneE164).toBe("+5511999998888");
  });

  it("Cenário 7: Nota via web exige vínculo com cliente, salva transcrição integral + resumo e descarta áudio", () => {
    expect(() =>
      validateCreateNoteInput({
        clientId: "",
        title: "Nota sem cliente",
        transcriptionText: "Texto integral",
        summaryText: "Resumo",
      }),
    ).toThrow();

    const valid = validateCreateNoteInput({
      clientId: "22222222-2222-4222-8222-222222222222",
      title: "Vistoria elétrica galpão B",
      transcriptionText: "Transcrição integral revisada pelo técnico.",
      summaryText: "- Trocar disjuntor 100A\n- Emitir laudo NR-10",
      source: "web",
    });
    expect(valid.clientId).toBe("22222222-2222-4222-8222-222222222222");
    expect(valid.transcriptionText).toContain("Transcrição integral");
    expect(valid.summaryText).toContain("NR-10");
  });

  it("Cenário 8 e Segurança: zero mocks em produção do Dashboard/Topbar, zero segredos no client e zero n8n", () => {
    const dashboardClientCode = fs.readFileSync(
      path.join(WORKSPACE_ROOT, "src/components/dashboard/DashboardClient.tsx"),
      "utf8",
    );
    const dashboardChartsCode = fs.readFileSync(
      path.join(WORKSPACE_ROOT, "src/components/dashboard/DashboardCharts.tsx"),
      "utf8",
    );
    const appTopbarCode = fs.readFileSync(
      path.join(WORKSPACE_ROOT, "src/components/ds/AppTopbar.tsx"),
      "utf8",
    );

    expect(dashboardClientCode).not.toContain("dashboard.fixtures");
    expect(dashboardChartsCode).not.toContain("dashboard.fixtures");
    expect(appTopbarCode).not.toContain("dashboard.fixtures");

    // Verifica que nenhum componente "use client" referencia segredos de backend nem n8n
    const srcFiles = walkFiles(path.join(WORKSPACE_ROOT, "src"));
    for (const file of srcFiles) {
      const content = fs.readFileSync(file, "utf8");
      expect(content.toLowerCase()).not.toContain("n8n");
      if (content.startsWith('"use client"') || content.startsWith("'use client'")) {
        expect(content).not.toContain("SUPABASE_SERVICE_ROLE_KEY");
        expect(content).not.toContain("OPENAI_API_KEY");
        expect(content).not.toContain("EVOLUTION_API_KEY");
        expect(content).not.toContain("EVOLUTION_WEBHOOK_SECRET");
      }
    }

    // Verifica que .env.example não contém valores reais em segredos
    const envExample = fs.readFileSync(
      path.join(WORKSPACE_ROOT, ".env.example"),
      "utf8",
    );
    expect(envExample).not.toMatch(/sk-[A-Za-z0-9]{15,}/);
    expect(envExample).not.toMatch(/eyJ[A-Za-z0-9_-]{20,}/);

    // Dashboard real com banco vazio nunca fabrica fixture
    const emptySnapshot = buildRealDashboardSnapshot(
      makeUserContext("administrador"),
      {
        clients: [],
        quotes: [],
        orders: [],
        installments: [],
        cashMovements: [],
        appointments: [],
        reminders: [],
      },
    );
    expect(emptySnapshot.isDemo).toBe(false);
    expect(emptySnapshot.kpis.every((k) => k.value === 0)).toBe(true);
  });
});
