import { describe, expect, it } from "vitest";
import {
  buildNoteTitlePrefix,
  validateCreateNoteInput,
  validateUpdateNoteInput,
} from "../src/lib/notas/validators";
import { validateAndNormalizeAgentCommand } from "../src/lib/whatsapp-agent/command-schema";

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
});

