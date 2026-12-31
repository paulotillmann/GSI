import { describe, expect, it } from "vitest";
import {
  SERVICE_NOTE_DESCRIPTION_MAX_LENGTH,
  ServiceNoteValidationError,
  appendTranscribedText,
  isServiceNoteStrikethrough,
  matchesServiceNoteFilter,
  validateCreateServiceNoteInput,
  validateServiceNoteFilter,
  validateUpdateServiceNoteInput,
} from "@/lib/anotacoes-servicos/validators";
import {
  computeServiceNoteCounts,
  filterServiceNoteItems,
} from "@/lib/anotacoes-servicos/repository";
import {
  buildDailyServiceNoteAlertMessage,
  buildServiceNoteAlertDedupeKey,
  filterPendingServiceNotes,
  getSaoPaulo0900ScheduledIso,
} from "../supabase/functions/_shared/service-note-daily-alerts";

describe("Anotações de Serviços — validadores e regras de exibição", () => {
  it("valida criação com texto obrigatório e limite máximo", () => {
    expect(
      validateCreateServiceNoteInput({ description: "  Trocar disjuntor 50A  " }),
    ).toEqual({
      description: "Trocar disjuntor 50A",
      isCompleted: false,
    });

    expect(() =>
      validateCreateServiceNoteInput({ description: "   " }),
    ).toThrow(ServiceNoteValidationError);

    expect(() =>
      validateCreateServiceNoteInput({
        description: "a".repeat(SERVICE_NOTE_DESCRIPTION_MAX_LENGTH + 1),
      }),
    ).toThrow(ServiceNoteValidationError);
  });

  it("valida atualização parcial e rejeita payload vazio ou booleano inválido", () => {
    expect(validateUpdateServiceNoteInput({ isCompleted: true })).toEqual({
      isCompleted: true,
    });
    expect(validateUpdateServiceNoteInput({ description: "Revisão quadro" })).toEqual({
      description: "Revisão quadro",
    });
    expect(() => validateUpdateServiceNoteInput({})).toThrow(
      ServiceNoteValidationError,
    );
    expect(() =>
      validateUpdateServiceNoteInput({ isCompleted: "sim" }),
    ).toThrow(ServiceNoteValidationError);
  });

  it("normaliza filtros para 'all' e 'completed'", () => {
    expect(validateServiceNoteFilter("completed")).toBe("completed");
    expect(validateServiceNoteFilter("all")).toBe("all");
    expect(validateServiceNoteFilter("sent")).toBe("all");
    expect(validateServiceNoteFilter(undefined)).toBe("all");
  });

  it("aplica tachado imediatamente ao concluir e filtra corretamente", () => {
    const pending = { id: "1", description: "Instalar DPS", isCompleted: false };
    const done = { id: "2", description: "Testar aterramento", isCompleted: true };

    expect(isServiceNoteStrikethrough(pending)).toBe(false);
    expect(isServiceNoteStrikethrough(done)).toBe(true);

    expect(matchesServiceNoteFilter(pending, "all")).toBe(true);
    expect(matchesServiceNoteFilter(pending, "completed")).toBe(false);
    expect(matchesServiceNoteFilter(done, "all")).toBe(true);
    expect(matchesServiceNoteFilter(done, "completed")).toBe(true);

    expect(computeServiceNoteCounts([pending, done])).toEqual({
      all: 2,
      completed: 1,
      pendingAlert: 1,
    });

    expect(filterServiceNoteItems([pending, done], "all", "dps")).toEqual([
      pending,
    ]);
    expect(filterServiceNoteItems([pending, done], "completed", "")).toEqual([
      done,
    ]);
  });

  it("acrescenta transcrição de áudio sem sobrescrever texto existente", () => {
    expect(appendTranscribedText("", "Trocar tomada")).toBe("Trocar tomada");
    expect(appendTranscribedText("Cliente João", "Trocar tomada")).toBe(
      "Cliente João\nTrocar tomada",
    );
    expect(appendTranscribedText("Cliente João", "   ")).toBe("Cliente João");
  });
});

describe("Anotações de Serviços — alerta diário WhatsApp às 09:00 BRT", () => {
  it("filtra somente serviços não concluídos", () => {
    const pending = filterPendingServiceNotes([
      { id: "1", description: "Serviço A", isCompleted: false },
      { id: "2", description: "Serviço B", isCompleted: true },
      { id: "3", description: "Serviço C", isCompleted: false },
    ]);
    expect(pending.map((p) => p.id)).toEqual(["1", "3"]);
  });

  it("retorna null quando não há serviços pendentes e formata lista numerada quando há", () => {
    expect(
      buildDailyServiceNoteAlertMessage({
        items: [{ id: "1", description: "Concluído", isCompleted: true }],
        dateKey: "2026-12-31",
      }),
    ).toBeNull();

    const msg = buildDailyServiceNoteAlertMessage({
      items: [
        { id: "1", description: "Instalar quadro\ngeral", isCompleted: false },
        { id: "2", description: "Já pronto", isCompleted: true },
        { id: "3", description: "Trocar fiação 6mm", isCompleted: false },
      ],
      dateKey: "2026-12-31",
    });

    expect(msg).toBe(
      [
        "*Anotações de Serviços GSI — 31/12/2026*",
        "Serviços pendentes (2):",
        "",
        "1. Instalar quadro geral",
        "2. Trocar fiação 6mm",
      ].join("\n"),
    );
  });

  it("calcula agendamento às 09:00 America/Sao_Paulo (12:00 UTC) e chaves de deduplicação", () => {
    expect(getSaoPaulo0900ScheduledIso("2026-12-31")).toBe(
      "2026-12-31T12:00:00.000Z",
    );
    expect(
      buildServiceNoteAlertDedupeKey({
        userId: "user-1",
        dateKey: "2026-12-31",
        trigger: "pg_cron",
      }),
    ).toBe("service_note_daily_alert:user-1:2026-12-31");
    expect(
      buildServiceNoteAlertDedupeKey({
        userId: "user-1",
        dateKey: "2026-12-31",
        trigger: "manual",
        nonce: "abc-123",
      }),
    ).toBe("service_note_manual_alert:user-1:2026-12-31:abc-123");
  });
});
