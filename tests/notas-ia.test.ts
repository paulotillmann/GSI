import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import type { ServerSessionContext } from "@/lib/auth/server-context";
import { listClientNotes } from "../src/lib/notas/repository";
import {
  buildNoteTitlePrefix,
  validateCreateNoteInput,
  validateUpdateNoteInput,
} from "../src/lib/notas/validators";
import { validateAndNormalizeAgentCommand } from "../src/lib/whatsapp-agent/command-schema";
import {
  capitalizeListItems,
  NOTE_DICTATION_RULES,
  NOTE_FORMAT_RULES,
  NOTE_SUMMARY_SYSTEM_PROMPT,
} from "../supabase/functions/_shared/note-dictation";
import { insertTextAtCursor } from "../src/lib/notas/text-insert";
import { DICTATION_GUIDE } from "../src/lib/notas/dictation-guide";

describe("SPEC-09: Bloco de Notas com IA (Web e WhatsApp)", () => {
  it("exige cliente obrigatório (UUID válido), título não vazio e transcrição integral não vazia", () => {
    expect(() =>
      validateCreateNoteInput({
        clientId: "",
        title: "Visita QGBT",
        transcriptionText: "Cliente pediu orçamento de QGBT.",
        summaryText: "",
      }),
    ).toThrow(/cliente/i);

    expect(() =>
      validateCreateNoteInput({
        clientId: "b7cf90c8-ea04-4d96-87f2-c15da17316c1",
        title: "   ",
        transcriptionText: "Cliente pediu orçamento de QGBT.",
        summaryText: "",
      }),
    ).toThrow(/título/i);

    expect(() =>
      validateCreateNoteInput({
        clientId: "b7cf90c8-ea04-4d96-87f2-c15da17316c1",
        title: "Visita técnica",
        transcriptionText: "   ",
        summaryText: "Resumo",
      }),
    ).toThrow(/texto integral/i);

    const valid = validateCreateNoteInput({
      clientId: "b7cf90c8-ea04-4d96-87f2-c15da17316c1",
      title: "  Inspeção   QGBT Metalúrgica  ",
      transcriptionText: "  Visita técnica no quadro geral da Metalúrgica.  ",
      summaryText: "  - Inspeção do QGBT\n- Enviar proposta  ",
      source: "web",
    });

    expect(valid).toEqual({
      clientId: "b7cf90c8-ea04-4d96-87f2-c15da17316c1",
      title: "Inspeção QGBT Metalúrgica",
      transcriptionText: "Visita técnica no quadro geral da Metalúrgica.",
      summaryText: "- Inspeção do QGBT\n- Enviar proposta",
      source: "web",
    });
  });

  it("valida edição parcial de nota preservando obrigatoriedade de título e texto integral", () => {
    expect(() => validateUpdateNoteInput({})).toThrow(/ao menos um campo/i);
    expect(() => validateUpdateNoteInput({ title: "   " })).toThrow(/título/i);
    expect(() =>
      validateUpdateNoteInput({ transcriptionText: "   " }),
    ).toThrow(/vazio/i);

    const updated = validateUpdateNoteInput({
      title: "  Novo título da nota  ",
      summaryText: "Resumo revisado pelo operador",
    });
    expect(updated).toEqual({
      title: "Novo título da nota",
      summaryText: "Resumo revisado pelo operador",
    });
  });

  it("gera prefixo de título padrão a partir do texto para WhatsApp/legado", () => {
    expect(buildNoteTitlePrefix("")).toBe("Nota do cliente");
    expect(buildNoteTitlePrefix("  Troca\n\nde   disjuntor 200A  ")).toBe(
      "Troca de disjuntor 200A",
    );
    const longText = "A".repeat(100);
    const prefixed = buildNoteTitlePrefix(longText, 80);
    expect(prefixed.length).toBe(80);
    expect(prefixed.endsWith("...")).toBe(true);
  });

  it("valida comando create_note via WhatsApp exigindo cliente e evitando criação acidental", () => {
    const validNote = validateAndNormalizeAgentCommand({
      action: "create_note",
      title: null,
      description: null,
      dueDate: null,
      dueTime: null,
      clientQuery: "Metalúrgica Vale Sul",
      noteText: "Cliente solicitou troca do disjuntor geral de 200A na sexta.",
      noteSummary: "Troca de disjuntor geral 200A na sexta-feira.",
      missingFields: [],
      clarificationQuestion: null,
    });
    expect(validNote.command.action).toBe("create_note");
    expect(validNote.command.clientQuery).toBe("Metalúrgica Vale Sul");

    const missingClient = validateAndNormalizeAgentCommand({
      action: "create_note",
      title: null,
      description: null,
      dueDate: null,
      dueTime: null,
      clientQuery: null,
      noteText: "Anotar que o cliente pediu visita técnica.",
      noteSummary: null,
      missingFields: [],
      clarificationQuestion: null,
    });
    expect(missingClient.command.action).toBe("clarify");
    expect(missingClient.command.missingFields).toContain("clientQuery");

    const normalChat = validateAndNormalizeAgentCommand({
      action: "unsupported",
      title: null,
      description: null,
      dueDate: null,
      dueTime: null,
      clientQuery: null,
      noteText: null,
      noteSummary: null,
      missingFields: [],
      clarificationQuestion: null,
    });
    expect(normalChat.command.action).toBe("unsupported");
  });

  it("Gerar resumo aplica os comandos de ditado dois pontos, parágrafo e traço", () => {
    expect(NOTE_SUMMARY_SYSTEM_PROMPT).toContain(NOTE_DICTATION_RULES);
    expect(NOTE_DICTATION_RULES).toMatch(/"dois pontos": substitua pelo sinal ":"/);
    expect(NOTE_DICTATION_RULES).toMatch(/"parágrafo": encerre a linha atual/);
    expect(NOTE_DICTATION_RULES).toMatch(/"traço": comece uma nova linha iniciada por "- "/);
    // Usos normais das mesmas palavras não podem virar formatação.
    expect(NOTE_DICTATION_RULES).toContain("instalar dois pontos de tomada");
  });

  it("Gerar resumo usa maiúscula após traço e datas no padrão dd/mm/aaaa", () => {
    expect(NOTE_SUMMARY_SYSTEM_PROMPT).toContain(NOTE_FORMAT_RULES);
    expect(NOTE_FORMAT_RULES).toContain('"24 de fevereiro de 2026" vira "24/02/2026"');
    expect(NOTE_FORMAT_RULES).toMatch(/nunca invente o ano/);
    expect(NOTE_FORMAT_RULES).toContain('"58 mil" vira "58.000,00"');
    expect(NOTE_FORMAT_RULES).toContain('"58 mil reais" vira "R$ 58.000,00"');
    expect(NOTE_DICTATION_RULES).toMatch(/"ponto final": coloque um "\." no final/);

    expect(
      capitalizeListItems(
        "Pendências:\n- trocar disjuntor\n  - ótimo estado\n- Já feito\nTexto - sem item",
      ),
    ).toBe(
      "Pendências:\n- Trocar disjuntor\n  - Ótimo estado\n- Já feito\nTexto - sem item",
    );
    // Itens que começam com número ou símbolo ficam como estão.
    expect(capitalizeListItems("- 10 m de cabo\n- \"aterramento\"")).toBe(
      "- 10 m de cabo\n- \"aterramento\"",
    );
  });

  it("modal Regras de ditado mostra os mesmos resultados que a IA recebe", () => {
    const rules = DICTATION_GUIDE.flatMap((section) => section.rules);
    for (const command of [
      "dois pontos",
      "parágrafo",
      "saltar linha",
      "traço",
      "ponto final",
    ]) {
      expect(rules.some((r) => r.rule.includes(`“${command}”`))).toBe(true);
    }
    const prompt = NOTE_SUMMARY_SYSTEM_PROMPT.replace(/\\n/g, "\n");
    for (const written of [
      "Material: cabo 10 mm",
      "Opção 1\n\nOpção 2",
      "Pendências:\n- Trocar disjuntor\n- Refazer aterramento",
      "24/02/2026",
      "05/06",
      "58.000,00",
      "R$ 58.000,00",
      "2.000 metros de cabo",
    ]) {
      expect(rules.some((r) => r.written === written)).toBe(true);
      expect(prompt).toContain(written);
    }
  });

  it("Transcrever com IA cola o resumo na posição do cursor sem apagar o texto existente", () => {
    expect(insertTextAtCursor("", "Resumo novo", null)).toEqual({
      value: "Resumo novo",
      caret: 11,
    });

    // Campo nunca focado: o texto entra no final, em nova linha.
    expect(insertTextAtCursor("Anotação antiga", "Resumo", null).value).toBe(
      "Anotação antiga\nResumo",
    );

    // Cursor no meio de uma linha: o bloco fica isolado em linhas próprias.
    const middle = insertTextAtCursor("Início Fim", "- item", 6);
    expect(middle.value).toBe("Início\n- item\n Fim");
    expect(middle.value.slice(0, middle.caret)).toBe("Início\n- item");

    // Cursor no início de uma linha já separada: sem quebras extras.
    expect(insertTextAtCursor("Linha 1\nLinha 2", "Novo", 8).value).toBe(
      "Linha 1\nNovo\nLinha 2",
    );

    // Cursor fora do intervalo é ajustado; texto vazio não altera o campo.
    expect(insertTextAtCursor("abc", "X", 99).value).toBe("abc\nX");
    expect(insertTextAtCursor("abc", "   ", 1)).toEqual({ value: "abc", caret: 1 });
  });

  it("listClientNotes filtra client_id direto na query SQL quando informado e evita erro com UUID inválido", async () => {
    const eqCalls: Array<[string, string]> = [];
    const clientNotesQuery = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn((col: string, val: string) => {
        eqCalls.push([col, val]);
        return clientNotesQuery;
      }),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue({ data: [], error: null }),
    };

    const supabaseStub = {
      from: vi.fn(() => clientNotesQuery),
    } as unknown as SupabaseClient<Database>;

    const ctx = {
      organizationId: "11111111-1111-4111-8111-111111111111",
      userId: "22222222-2222-4222-8222-222222222222",
      name: "Operador",
    } as unknown as ServerSessionContext;

    const validClientId = "33333333-3333-4333-8333-333333333333";
    const result = await listClientNotes(supabaseStub, ctx, {
      clientId: validClientId,
    });
    expect(result.notes).toEqual([]);
    expect(eqCalls).toContainEqual(["organization_id", ctx.organizationId]);
    expect(eqCalls).toContainEqual(["client_id", validClientId]);

    const invalidResult = await listClientNotes(supabaseStub, ctx, {
      clientId: "nao-e-uuid",
    });
    expect(invalidResult).toEqual({
      notes: [],
      counts: { total: 0, web: 0, whatsapp: 0 },
    });
  });
});
