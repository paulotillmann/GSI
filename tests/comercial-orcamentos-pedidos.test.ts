import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import {
  assertModulePermission,
  hasModulePermission,
  GSI_MODULES,
  type AuthContext,
  type ModuleKey,
  type ModulePermission,
} from "@/lib/auth/guards";
import { AppError } from "@/lib/errors/app-error";
import {
  GSI_NAV_ITEMS,
  resolveRouteNavigationMeta,
} from "@/lib/navigation/modules";
import {
  computeCommercialDocumentTotals,
  computePaymentInstallmentPreview,
} from "@/lib/comercial/pricing";
import {
  CommercialValidationError,
  validateConvertOrderPayload,
  validateQuotePayload,
} from "@/lib/comercial/validators";
import {
  COMMERCIAL_KANBAN_COLUMNS,
  formatOrderCode,
  formatQuoteCode,
  getDefaultValidUntilIso,
  type OrderDetailView,
  type QuoteDetailView,
} from "@/lib/comercial/types";
import {
  generateOrderPdfBuffer,
  generateQuotePdfBuffer,
} from "@/lib/comercial/pdf";
import { convertQuoteToOrder, transitionQuoteStatus } from "@/lib/comercial/repository";
import { filterCommercialClientsByQuery } from "@/lib/comercial/client-search";
import { filterCatalogItemsByQuery } from "@/lib/comercial/catalog-search";
import {
  appendNoteContentToQuoteNotes,
  buildClientNotePreview,
  filterClientNotesForPicker,
  QUOTE_NOTES_MAX_LENGTH,
  resolveClientNoteContent,
} from "@/lib/comercial/quote-client-notes";
import type { ClientNoteView } from "@/lib/notas/types";
import {
  buildDefaultQuoteWhatsappCaption,
  resolveInitialClientWhatsapp,
  validateSendQuoteWhatsappInput,
} from "@/lib/comercial/whatsapp-quote";
import {
  buildEvolutionSendDocumentRequest,
  sendEvolutionDocumentMessage,
} from "@/lib/whatsapp-agent/evolution-client";
import type { ClientSummaryOption } from "@/lib/crm/types";
import type { CatalogSelectOption } from "@/lib/catalogo/types";

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const CLIENT_ID = "33333333-3333-4333-8333-333333333333";
const QUOTE_ID = "44444444-4444-4444-8444-444444444444";

function makeAuthCtx(
  role: "administrador" | "usuario",
  orcamentosPerm?: Partial<ModulePermission>,
): AuthContext {
  const permissions = {} as Record<ModuleKey, ModulePermission>;
  for (const mod of GSI_MODULES) {
    permissions[mod] = {
      moduleKey: mod,
      canView: role === "administrador",
      canCreate: role === "administrador",
      canEdit: role === "administrador",
      canDelete: role === "administrador",
    };
  }
  if (role === "usuario" && orcamentosPerm) {
    permissions.orcamentos = {
      moduleKey: "orcamentos",
      canView: Boolean(orcamentosPerm.canView),
      canCreate: Boolean(orcamentosPerm.canCreate),
      canEdit: Boolean(orcamentosPerm.canEdit),
      canDelete: Boolean(orcamentosPerm.canDelete),
    };
  }
  return {
    userId: "22222222-2222-4222-8222-222222222222",
    organizationId: ORG_ID,
    role,
    status: "active",
    permissions,
  };
}

describe("SPEC-06 — Motor Decimal, Validade, Conversão e PDF Comercial", () => {
  it("calcula produtos e serviços mistos com desconto por item + desconto geral sem duplicação", () => {
    const result = computeCommercialDocumentTotals(
      [
        {
          catalogItemId: "55555555-5555-4555-8555-555555555555",
          itemType: "produto",
          descriptionSnapshot: "Disjuntor Tripolar 63A",
          unitSnapshot: "un",
          qty: "2",
          suggestedUnitPrice: "120,00",
          unitPrice: "110,00", // preço manual diferente do sugerido
          itemDiscount: "10,00",
        },
        {
          catalogItemId: "66666666-6666-4666-8666-666666666666",
          itemType: "servico",
          descriptionSnapshot: "Instalação de QDC",
          unitSnapshot: "serviço",
          qty: "1",
          suggestedUnitPrice: "450,00",
          unitPrice: "450,00",
          itemDiscount: "0",
        },
      ],
      "20,00",
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    // 2 * 110 = 220 - 10 = 210; + 450 = 660 líquido após descontos por item; - 20 geral = 640,00
    expect(result.data.subtotalDecimal).toBe("670.00"); // 220 + 450
    expect(result.data.itemDiscountTotalDecimal).toBe("10.00");
    expect(result.data.netAfterItemDiscountCents).toBe(66000);
    expect(result.data.overallDiscountDecimal).toBe("20.00");
    expect(result.data.totalDecimal).toBe("640.00");
    expect(result.data.lines[0].hasManualPriceOverride).toBe(true);
    expect(result.data.lines[1].hasManualPriceOverride).toBe(false);
  });

  it("evita float drift e bloqueia descontos acima do valor bruto/líquido", () => {
    const okPrecision = computeCommercialDocumentTotals(
      [
        {
          itemType: "produto",
          descriptionSnapshot: "Cabo 6mm",
          unitSnapshot: "m",
          qty: "1,333",
          unitPrice: "10,00",
          itemDiscount: "0,03",
        },
      ],
      "0",
    );
    expect(okPrecision.ok).toBe(true);
    if (okPrecision.ok) {
      expect(okPrecision.data.subtotalDecimal).toBe("13.33");
      expect(okPrecision.data.totalDecimal).toBe("13.30");
    }

    const badItemDisc = computeCommercialDocumentTotals(
      [
        {
          itemType: "servico",
          descriptionSnapshot: "Visita",
          unitSnapshot: "un",
          qty: "1",
          unitPrice: "100,00",
          itemDiscount: "120,00",
        },
      ],
      "0",
    );
    expect(badItemDisc.ok).toBe(false);

    const badOverallDisc = computeCommercialDocumentTotals(
      [
        {
          itemType: "servico",
          descriptionSnapshot: "Visita",
          unitSnapshot: "un",
          qty: "1",
          unitPrice: "100,00",
          itemDiscount: "20,00",
        },
      ],
      "85,00",
    );
    expect(badOverallDisc.ok).toBe(false);
  });

  it("define validade padrão de 7 dias e formata códigos ORC/PED independentes", () => {
    const valid = getDefaultValidUntilIso(7, new Date("2026-11-16T15:00:00Z"));
    expect(valid).toBe("2026-11-23");
    expect(formatQuoteCode(1)).toBe("ORC-0001");
    expect(formatOrderCode(1)).toBe("PED-0001");
  });

  it("calcula entrada e parcelas com soma exata dos centavos para SPEC-11", () => {
    const schedule = computePaymentInstallmentPreview({
      totalCents: 100000, // R$ 1.000,00
      downPaymentCents: 20000, // R$ 200,00
      downPaymentDate: "2026-11-16",
      installmentsCount: 3, // 800 / 3 = 266.66 + 266.66 + 266.68
      firstDueDate: "2026-12-16",
      intervalDays: 30,
    });

    expect(schedule).toHaveLength(4);
    expect(schedule[0].kind).toBe("entrada");
    expect(schedule[0].amount).toBe(200);
    expect(schedule[1].amount).toBe(266.66);
    expect(schedule[2].amount).toBe(266.66);
    expect(schedule[3].amount).toBe(266.68);
    const totalSum = schedule.reduce(
      (acc, s) => acc + Math.round(s.amount * 100),
      0,
    );
    expect(totalSum).toBe(100000);
  });

  it("valida payloads de criação de orçamento e conversão manual de pedido", () => {
    const validQuote = validateQuotePayload({
      clientId: CLIENT_ID,
      validUntil: "2026-11-23",
      overallDiscount: "10,00",
      items: [
        {
          itemType: "servico",
          descriptionSnapshot: "Revisão elétrica",
          unitSnapshot: "serviço",
          qty: "1",
          unitPrice: "250,00",
        },
      ],
    });
    expect(validQuote.computed.totalDecimal).toBe("240.00");

    expect(() =>
      validateQuotePayload({ clientId: "invalido", items: [] }),
    ).toThrow(CommercialValidationError);

    const convertValid = validateConvertOrderPayload({
      notes: "Confirmado via WhatsApp",
      overallDiscount: "0",
      items: [
        {
          itemType: "produto",
          descriptionSnapshot: "Cabo Flexível",
          unitSnapshot: "m",
          qty: "10",
          unitPrice: "12,00",
        },
      ],
      paymentTerms: {
        method: "pix",
        downPayment: "40,00",
        downPaymentDate: "2026-11-16",
        installmentsCount: 2,
        firstDueDate: "2026-12-16",
        intervalDays: 30,
      },
    });
    expect(convertValid.computed.totalDecimal).toBe("120.00");
    expect(convertValid.paymentTerms.schedule).toHaveLength(3);
  });

  it("gera PDF 1.4 válido com xref íntegra, itens mistos, validade 7 dias e observações", () => {
    const sampleQuote: QuoteDetailView = {
      id: QUOTE_ID,
      organizationId: ORG_ID,
      sequentialNumber: 12,
      documentCode: "ORC-0012",
      clientId: CLIENT_ID,
      client: {
        id: CLIENT_ID,
        displayName: "Indústria Alpha Ltda",
        legalName: "Indústria Alpha Serviços Elétricos Ltda",
        contactName: "Marcos Pereira",
        whatsapp: "+5547999998888",
        businessPhone: null,
        email: "compras@alpha.com.br",
        document: "11222333000181",
        kind: "pj",
        addressLine: "Rua XV de Novembro, 100 | Centro - Blumenau/SC",
      },
      status: "enviado",
      validUntil: "2026-11-23",
      isExpired: false,
      notes: "Execução sujeita a desligamento programado da subestação.",
      subtotal: 670,
      itemDiscountTotal: 10,
      overallDiscount: 20,
      total: 640,
      items: [
        {
          id: "item-1",
          sortOrder: 0,
          catalogItemId: "cat-1",
          itemType: "produto",
          descriptionSnapshot: "Disjuntor Tripolar 63A DIN",
          unitSnapshot: "un",
          qty: 2,
          suggestedUnitPrice: 120,
          unitPrice: 110,
          itemDiscount: 10,
          lineTotal: 210,
          hasManualPriceOverride: true,
        },
        {
          id: "item-2",
          sortOrder: 1,
          catalogItemId: "cat-2",
          itemType: "servico",
          descriptionSnapshot: "Montagem e comissionamento QDC",
          unitSnapshot: "serviço",
          qty: 1,
          suggestedUnitPrice: 450,
          unitPrice: 450,
          itemDiscount: 0,
          lineTotal: 450,
          hasManualPriceOverride: false,
        },
      ],
      linkedOrder: null,
      history: [],
      createdAt: "2026-11-16T12:00:00Z",
      updatedAt: "2026-11-16T12:00:00Z",
    };

    const pdf = generateQuotePdfBuffer({
      quote: sampleQuote,
      organizationName: "ARI Instal Elétrica",
    });
    const text = pdf.toString("latin1");

    expect(text.startsWith("%PDF-1.4")).toBe(true);
    expect(text.trimEnd().endsWith("%%EOF")).toBe(true);
    expect(text).toContain("ORC-0012");
    expect(text).toContain("23/11/2026");
    expect(text).toContain("Disjuntor Tripolar 63A DIN");
    expect(text).toContain("Montagem e comissionamento QDC");
    expect(text).toContain("OBSERVACOES");
    expect(text).toContain("xref");
  });

  it("mapeia erro de conversão duplicada (23505) e orçamento não aprovado no repository", async () => {
    const rpcMock = vi
      .fn()
      .mockResolvedValueOnce({
        data: null,
        error: { code: "23505", message: "DUPLICATE_CONVERSION" },
      })
      .mockResolvedValueOnce({
        data: null,
        error: { code: "22023", message: "QUOTE_NOT_APPROVED" },
      })
      .mockResolvedValueOnce({
        data: null,
        error: { code: "23505", message: "QUOTE_ALREADY_CONVERTED" },
      });

    const supabaseStub = {
      rpc: rpcMock,
    } as unknown as SupabaseClient<Database>;

    const convertPayload = validateConvertOrderPayload({
      items: [
        {
          itemType: "servico",
          descriptionSnapshot: "Instalação",
          unitSnapshot: "un",
          qty: "1",
          unitPrice: "500,00",
        },
      ],
      paymentTerms: { method: "pix", installmentsCount: 1 },
    });

    await expect(
      convertQuoteToOrder(supabaseStub, QUOTE_ID, convertPayload),
    ).rejects.toMatchObject({
      code: "CONFLICT",
      httpStatus: 409,
    });

    await expect(
      convertQuoteToOrder(supabaseStub, QUOTE_ID, convertPayload),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      httpStatus: 400,
    });

    await expect(
      transitionQuoteStatus(supabaseStub, QUOTE_ID, "rascunho"),
    ).rejects.toBeInstanceOf(AppError);
  });

  it("aplica permissões RBAC de orcamentos e ativa rota /orcamentos-pedidos sem badge futura", () => {
    const viewerOnly = makeAuthCtx("usuario", {
      canView: true,
      canCreate: false,
      canEdit: false,
    });
    expect(hasModulePermission(viewerOnly, "orcamentos", "view")).toBe(true);
    expect(() =>
      assertModulePermission(viewerOnly, "orcamentos", "create"),
    ).toThrow(AppError);

    const navItem = GSI_NAV_ITEMS.find(
      (item) => item.moduleKey === "orcamentos",
    );
    expect(navItem?.href).toBe("/orcamentos-pedidos");
    expect(navItem?.futureSpecLabel).toBeUndefined();

    const meta = resolveRouteNavigationMeta("/orcamentos-pedidos");
    expect(meta.sectionLabel).toBe("Orçamentos e Pedidos");
  });

  it("filtra clientes do orçamento por digitação parcial em nome, razão social, contato e CPF/CNPJ", () => {
    const clients: ClientSummaryOption[] = [
      {
        id: "c1",
        kind: "pj",
        display_name: "Indústria Alpha",
        legal_name: "Alpha Soluções Elétricas Ltda",
        document: "11222333000181",
        contact_name: "João Mendes",
        whatsapp: null,
        city: "Blumenau",
        state: "SC",
      },
      {
        id: "c2",
        kind: "pf",
        display_name: "Maria Clara Oliveira",
        legal_name: null,
        document: "12345678901",
        contact_name: "Maria Clara",
        whatsapp: null,
        city: "Porto Alegre",
        state: "RS",
      },
    ];

    expect(
      filterCommercialClientsByQuery(clients, "alpha").map((c) => c.id),
    ).toEqual(["c1"]);
    expect(
      filterCommercialClientsByQuery(clients, "joao").map((c) => c.id),
    ).toEqual(["c1"]);
    expect(
      filterCommercialClientsByQuery(clients, "oliv").map((c) => c.id),
    ).toEqual(["c2"]);
    expect(
      filterCommercialClientsByQuery(clients, "123.456").map((c) => c.id),
    ).toEqual(["c2"]);
    expect(filterCommercialClientsByQuery(clients, "   ")).toHaveLength(2);
  });

  it("filtra itens do catálogo por digitação parcial priorizando as iniciais do nome", () => {
    const items: CatalogSelectOption[] = [
      {
        id: "p1",
        itemType: "produto",
        categoryId: "cat-1",
        categoryName: "Proteção Elétrica",
        name: "Kit Disjuntor 32A",
        description: "Conjunto residencial",
        unit: "kit",
        basePrice: 180,
      },
      {
        id: "p2",
        itemType: "produto",
        categoryId: "cat-1",
        categoryName: "Proteção Elétrica",
        name: "Disjuntor Tripolar 63A",
        description: "Curva C DIN",
        unit: "un",
        basePrice: 120,
      },
      {
        id: "p3",
        itemType: "produto",
        categoryId: "cat-2",
        categoryName: "Condutores",
        name: "Cabo Flexível 2,5mm",
        description: "Rolo 100m",
        unit: "m",
        basePrice: 3.5,
      },
    ];

    // Iniciais "disj" prioriza "Disjuntor Tripolar 63A" (prefixo) antes de "Kit Disjuntor 32A" (parcial)
    expect(filterCatalogItemsByQuery(items, "disj").map((i) => i.id)).toEqual([
      "p2",
      "p1",
    ]);

    // Digitação parcial no meio do texto ou categoria/descrição também encontra
    expect(filterCatalogItemsByQuery(items, "63a").map((i) => i.id)).toEqual([
      "p2",
    ]);
    expect(
      filterCatalogItemsByQuery(items, "condutores").map((i) => i.id),
    ).toEqual(["p3"]);
    expect(filterCatalogItemsByQuery(items, "   ")).toHaveLength(3);
  });

  it("inclui logomarca e dados da empresa Araguari instalações Elétricas nos PDFs de orçamento e pedido", () => {
    const sampleQuote: QuoteDetailView = {
      id: QUOTE_ID,
      organizationId: ORG_ID,
      sequentialNumber: 21,
      documentCode: "ORC-0021",
      clientId: CLIENT_ID,
      client: {
        id: CLIENT_ID,
        displayName: "Condomínio Horizonte",
        legalName: null,
        contactName: "Ana Paula",
        whatsapp: "+5534999990000",
        businessPhone: null,
        email: null,
        document: "22333444000155",
        kind: "pj",
        addressLine: "Rua Central, 50 - Araguari/MG",
      },
      status: "aprovado",
      validUntil: "2026-11-23",
      isExpired: false,
      notes: "Serviço programado.",
      subtotal: 1200,
      itemDiscountTotal: 0,
      overallDiscount: 0,
      total: 1200,
      items: [
        {
          id: "item-q1",
          sortOrder: 0,
          catalogItemId: null,
          itemType: "servico",
          descriptionSnapshot: "Instalação elétrica residencial",
          unitSnapshot: "serviço",
          qty: 1,
          suggestedUnitPrice: null,
          unitPrice: 1200,
          itemDiscount: 0,
          lineTotal: 1200,
          hasManualPriceOverride: false,
        },
      ],
      linkedOrder: null,
      history: [],
      createdAt: "2026-11-16T14:00:00Z",
      updatedAt: "2026-11-16T14:00:00Z",
    };

    const quotePdf = generateQuotePdfBuffer({ quote: sampleQuote });
    const quoteText = quotePdf.toString("latin1");
    expect(quoteText.startsWith("%PDF-1.4")).toBe(true);
    expect(quoteText).toContain("/Subtype /Image");
    expect(quoteText).toContain("/Im1 Do");
    expect(quoteText).toContain("ARAGUARI INSTALA");
    expect(quoteText).toContain("Av. Jos");
    expect(quoteText).toContain("38.441-563");
    expect(quoteText).toContain("\\(34\\) 98855-6808");

    const sampleOrder: OrderDetailView = {
      id: "55555555-5555-4555-8555-555555555555",
      organizationId: ORG_ID,
      sequentialNumber: 7,
      documentCode: "PED-0007",
      sourceQuoteId: QUOTE_ID,
      sourceQuoteSequentialNumber: 21,
      sourceQuoteCode: "ORC-0021",
      clientId: CLIENT_ID,
      client: sampleQuote.client,
      status: "confirmado",
      confirmedAt: "2026-11-16T17:00:00Z",
      notes: sampleQuote.notes,
      subtotal: 1200,
      itemDiscountTotal: 0,
      overallDiscount: 0,
      total: 1200,
      paymentTerms: {
        method: "pix",
        downPayment: 400,
        downPaymentDate: "2026-11-16",
        installmentsCount: 2,
        firstDueDate: "2026-12-16",
        intervalDays: 30,
        notes: "Chave PIX CNPJ",
        schedule: [
          { number: 0, dueDate: "2026-11-16", amount: 400, kind: "entrada" },
          { number: 1, dueDate: "2026-12-16", amount: 400, kind: "parcela" },
          { number: 2, dueDate: "2027-01-15", amount: 400, kind: "parcela" },
        ],
      },
      items: sampleQuote.items,
      preservedQuote: {
        id: sampleQuote.id,
        documentCode: sampleQuote.documentCode,
        validUntil: sampleQuote.validUntil,
        notes: sampleQuote.notes,
        subtotal: sampleQuote.subtotal,
        itemDiscountTotal: sampleQuote.itemDiscountTotal,
        overallDiscount: sampleQuote.overallDiscount,
        total: sampleQuote.total,
        createdAt: sampleQuote.createdAt,
        items: sampleQuote.items,
      },
      history: [],
      createdAt: "2026-11-16T17:00:00Z",
      updatedAt: "2026-11-16T17:00:00Z",
    };

    const orderPdf = generateOrderPdfBuffer({ order: sampleOrder });
    const orderText = orderPdf.toString("latin1");
    expect(orderText.startsWith("%PDF-1.4")).toBe(true);
    expect(orderText.trimEnd().endsWith("%%EOF")).toBe(true);
    expect(orderText).toContain("/Subtype /Image");
    expect(orderText).toContain("/Im1 Do");
    expect(orderText).toContain("PEDIDO PED-0007");
    expect(orderText).toContain("ARAGUARI INSTALA");
    expect(orderText).toContain("\\(34\\) 98855-6808");
    expect(orderText).toContain("CONDICOES DE PAGAMENTO");
  });

  it("remove a coluna quote:aprovado do Kanban único mantendo 6 etapas e preserva fluxo completo de pedidos", () => {
    expect(COMMERCIAL_KANBAN_COLUMNS.map((c) => c.id)).toEqual([
      "quote:rascunho",
      "quote:enviado",
      "order:confirmado",
      "order:em_execucao",
      "order:concluido",
      "closed",
    ]);
  });

  it("sugere WhatsApp do cliente, monta legenda padrão e valida payload de envio de PDF", () => {
    expect(
      resolveInitialClientWhatsapp({
        whatsapp: "+5534999991111",
        businessPhone: "+553432220000",
      }),
    ).toEqual({ phone: "+5534999991111", source: "whatsapp" });

    expect(
      resolveInitialClientWhatsapp({
        whatsapp: null,
        businessPhone: "(34) 3222-0000",
      }),
    ).toEqual({ phone: "(34) 3222-0000", source: "business_phone" });

    expect(
      resolveInitialClientWhatsapp({ whatsapp: null, businessPhone: null }),
    ).toEqual({ phone: "", source: "none" });

    const caption = buildDefaultQuoteWhatsappCaption({
      documentCode: "ORC-0012",
      total: 564.5,
      validUntil: "2026-12-05",
      client: { displayName: "Empresa Alpha", contactName: "João" },
    });
    expect(caption).toContain("João");
    expect(caption).toContain("ORC-0012");
    expect(caption).toContain("564,50");
    expect(caption).toContain("05/12/2026");

    const validated = validateSendQuoteWhatsappInput({
      phone: "(34) 98855-6808",
      caption: "  Segue proposta  ",
      savePhoneToClient: true,
    });
    expect(validated).toEqual({
      recipientPhoneE164: "+5534988556808",
      caption: "Segue proposta",
      savePhoneToClient: true,
    });

    expect(() =>
      validateSendQuoteWhatsappInput({ phone: "123", caption: "Oi" }),
    ).toThrow(AppError);
  });

  it("monta payload Evolution API v2 e v1 para envio de PDF em base64 puro", async () => {
    const reqV2 = buildEvolutionSendDocumentRequest({
      baseUrl: "https://evo.exemplo.com/",
      instanceName: "ari-principal",
      apiKey: "secret-key",
      apiVersion: "v2",
      recipientPhoneE164: "+5534988556808",
      mediaBase64: "data:application/pdf;base64,JVBERi0xLjQK",
      fileName: "orcamento-ORC-0012.pdf",
      caption: "Segue orçamento",
    });

    expect(reqV2.url).toBe("https://evo.exemplo.com/message/sendMedia/ari-principal");
    expect(reqV2.body).toEqual({
      number: "5534988556808",
      mediatype: "document",
      mimetype: "application/pdf",
      caption: "Segue orçamento",
      media: "JVBERi0xLjQK",
      fileName: "orcamento-ORC-0012.pdf",
    });

    const reqV1 = buildEvolutionSendDocumentRequest({
      baseUrl: "https://evo.exemplo.com",
      instanceName: "ari-principal",
      apiKey: "secret-key",
      apiVersion: "v1",
      recipientPhoneE164: "+5534988556808",
      mediaBase64: "JVBERi0xLjQK",
      fileName: "orcamento-ORC-0012.pdf",
      caption: "Segue orçamento",
    });
    expect(reqV1.body).toEqual({
      number: "5534988556808",
      mediaMessage: {
        mediatype: "document",
        mimetype: "application/pdf",
        caption: "Segue orçamento",
        media: "JVBERi0xLjQK",
        fileName: "orcamento-ORC-0012.pdf",
      },
    });

    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 201,
      json: async () => ({ key: { id: "msg-pdf-01" } }),
    });
    const sendRes = await sendEvolutionDocumentMessage({
      baseUrl: "https://evo.exemplo.com",
      instanceName: "ari-principal",
      apiKey: "secret-key",
      apiVersion: "v2",
      isActive: true,
      recipientPhoneE164: "+5534988556808",
      mediaBase64: "JVBERi0xLjQK",
      fileName: "orcamento-ORC-0012.pdf",
      caption: "Segue orçamento",
      fetchFn: mockFetch as unknown as typeof fetch,
    });
    expect(sendRes.ok).toBe(true);
    expect(sendRes.externalMessageId).toBe("msg-pdf-01");
  });

  it("resolve conteúdo da nota do cliente (Resumo com fallback para Transcrição), acrescenta às observações e valida limite de 4.000 caracteres", () => {
    const noteWithSummary: ClientNoteView = {
      id: "note-1",
      clientId: CLIENT_ID,
      clientName: "Indústria Alpha",
      authorId: "user-1",
      authorName: "Carlos",
      source: "web",
      title: "Vistoria técnica QGBT",
      transcriptionText: "Transcrição longa da visita técnica.",
      summaryText: "  - Trocar disjuntor geral 200A\n- Revisar barramento  ",
      createdAt: "2026-11-20T14:00:00Z",
      updatedAt: "2026-11-20T14:00:00Z",
    };

    const noteWithoutSummary: ClientNoteView = {
      ...noteWithSummary,
      id: "note-2",
      source: "whatsapp",
      title: "Solicitação via WhatsApp",
      summaryText: "   ",
      transcriptionText: "  Incluir ponto extra 220V na cozinha industrial.  ",
    };

    expect(resolveClientNoteContent(noteWithSummary)).toEqual({
      text: "- Trocar disjuntor geral 200A\n- Revisar barramento",
      origin: "summary",
    });

    expect(resolveClientNoteContent(noteWithoutSummary)).toEqual({
      text: "Incluir ponto extra 220V na cozinha industrial.",
      origin: "transcription",
    });

    // Colagem sem título: preenche diretamente quando vazio e acrescenta com linha em branco quando já há texto
    const firstPaste = appendNoteContentToQuoteNotes(
      "",
      resolveClientNoteContent(noteWithSummary).text,
    );
    expect(firstPaste).toBe(
      "- Trocar disjuntor geral 200A\n- Revisar barramento",
    );
    expect(firstPaste).not.toContain("Vistoria técnica QGBT");

    const secondPaste = appendNoteContentToQuoteNotes(
      `${firstPaste}   \n`,
      resolveClientNoteContent(noteWithoutSummary).text,
    );
    expect(secondPaste).toBe(
      "- Trocar disjuntor geral 200A\n- Revisar barramento\n\nIncluir ponto extra 220V na cozinha industrial.",
    );

    expect(buildClientNotePreview(noteWithSummary, 30)).toBe(
      "- Trocar disjuntor geral 20...",
    );

    expect(
      filterClientNotesForPicker(
        [noteWithSummary, noteWithoutSummary],
        "solicitacao",
      ).map((n) => n.id),
    ).toEqual(["note-2"]);

    expect(
      filterClientNotesForPicker(
        [noteWithSummary, noteWithoutSummary],
        "barramento",
      ).map((n) => n.id),
    ).toEqual(["note-1"]);

    // Validação explícita do limite de 4.000 caracteres sem truncamento silencioso
    expect(() =>
      validateQuotePayload({
        clientId: CLIENT_ID,
        validUntil: "2026-11-23",
        notes: "A".repeat(QUOTE_NOTES_MAX_LENGTH + 1),
        items: [
          {
            itemType: "servico",
            descriptionSnapshot: "Revisão elétrica",
            unitSnapshot: "serviço",
            qty: "1",
            unitPrice: "250,00",
          },
        ],
      }),
    ).toThrow(CommercialValidationError);
  });
});
