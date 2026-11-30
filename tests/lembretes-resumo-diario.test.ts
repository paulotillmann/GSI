import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import {
  GSI_MODULES,
  assertModulePermission,
  hasModulePermission,
  type ModuleKey,
  type ModulePermission,
} from "@/lib/auth/guards";
import type { ServerSessionContext } from "@/lib/auth/server-context";
import { AppError } from "@/lib/errors/app-error";
import {
  GSI_NAV_ITEMS,
  resolveRouteNavigationMeta,
} from "@/lib/navigation/modules";
import {
  LembreteValidationError,
  validateAgentReminderDraft,
  validatePreferencesInput,
  validateReminderInput,
} from "@/lib/lembretes/validators";
import { composeDailySummaryMessage } from "@/lib/lembretes/summary";
import { enqueueReminderNotification } from "@/lib/lembretes/repository";
import type { ReminderView } from "@/lib/lembretes/types";

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "22222222-2222-4222-8222-222222222222";

function makeSessionCtx(
  role: "administrador" | "usuario",
  lembretesPerm?: Partial<ModulePermission>,
): ServerSessionContext {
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
  if (role === "usuario" && lembretesPerm) {
    permissions.lembretes = {
      moduleKey: "lembretes",
      canView: Boolean(lembretesPerm.canView),
      canCreate: Boolean(lembretesPerm.canCreate),
      canEdit: Boolean(lembretesPerm.canEdit),
      canDelete: Boolean(lembretesPerm.canDelete),
    };
  }
  return {
    userId: USER_ID,
    organizationId: ORG_ID,
    organizationName: "ARI Instal Elétrica",
    name: "Reinaldo Teste",
    email: "reinaldo@teste.com.br",
    phone: "+5547999990000",
    role,
    status: "active",
    permissions,
  };
}

describe("SPEC-07 — Lembretes Pessoais, Preferências e Resumo Diário 07:00", () => {
  it("valida lembrete web no fuso America/Sao_Paulo (-03:00)", () => {
    const valid = validateReminderInput({
      title: "Confirmar entrega de disjuntores",
      dueAt: "2026-11-17T08:30",
      description: "Ligar antes das 9h",
    });

    expect(valid.title).toBe("Confirmar entrega de disjuntores");
    // 08:30 BRT (-03:00) == 11:30 UTC
    expect(valid.dueAtIso).toBe("2026-11-17T11:30:00.000Z");

    expect(() =>
      validateReminderInput({ title: "A", dueAt: "" }),
    ).toThrow(LembreteValidationError);
  });

  it("não inventa data ou título no rascunho de agente e pergunta o campo faltante", () => {
    const missingDate = validateAgentReminderDraft({
      title: "Cobrar retorno da proposta",
      dueAt: null,
    });
    expect(missingDate.ok).toBe(false);
    if (!missingDate.ok) {
      expect(missingDate.missingFields).toEqual(["dueAt"]);
      expect(missingDate.promptQuestion).toContain("data e horário");
    }

    const missingTitle = validateAgentReminderDraft({
      title: "",
      dueAt: "2026-11-17T09:00",
    });
    expect(missingTitle.ok).toBe(false);
    if (!missingTitle.ok) {
      expect(missingTitle.missingFields).toEqual(["title"]);
    }

    const okDraft = validateAgentReminderDraft({
      title: "Ligar para Metalúrgica",
      dueAt: "2026-11-17T14:00",
    });
    expect(okDraft.ok).toBe(true);
  });

  it("valida preferências pessoais e horário 07:00", () => {
    const prefs = validatePreferencesInput({
      dailySummaryEnabled: true,
      dailySummaryTime: "07:00",
      quoteRemindersEnabled: true,
      whatsappNotificationsEnabled: true,
    });
    expect(prefs.dailySummaryTime).toBe("07:00");
    expect(prefs.quoteRemindersEnabled).toBe(true);

    expect(() =>
      validatePreferencesInput({ dailySummaryTime: "25:99" }),
    ).toThrow(LembreteValidationError);
  });

  it("antecedência do aviso no WhatsApp: padrão 30 min, configurável entre 0 e 1440", () => {
    expect(validatePreferencesInput({}).reminderLeadMinutes).toBe(30);
    expect(
      validatePreferencesInput({ reminderLeadMinutes: 60 }).reminderLeadMinutes,
    ).toBe(60);
    expect(
      validatePreferencesInput({ reminderLeadMinutes: 0 }).reminderLeadMinutes,
    ).toBe(0);

    for (const invalid of [-5, 1441, 12.5, "abc"]) {
      expect(() =>
        validatePreferencesInput({ reminderLeadMinutes: invalid }),
      ).toThrow(LembreteValidationError);
    }
  });

  it("formata resumo diário conciso contemplando Agenda, CRM, Orçamentos e Lembretes pessoais", () => {
    const text = composeDailySummaryMessage({
      dateKey: "2026-11-17",
      ownerName: "Reinaldo",
      appointments: [
        {
          id: "a1",
          title: "Vistoria Subestação",
          startsAt: "2026-11-17T12:00:00Z",
          timeLabel: "09:00",
          clientName: "Metalúrgica Vale Sul",
        },
      ],
      crmNextContacts: [
        {
          interactionId: "i1",
          clientId: "c1",
          clientName: "Ricardo Almeida",
          nextContactAt: "2026-11-16T15:00:00Z",
          summary: "Retornar sobre fechamento do quadro",
          isOverdue: true,
        },
      ],
      pendingQuotes: [
        {
          quoteId: "q1",
          documentCode: "ORC-0001",
          clientName: "Metalúrgica Vale Sul",
          validUntil: "2026-11-23",
          total: 1250,
          isExpired: false,
        },
      ],
      personalReminders: [
        {
          id: "r1",
          title: "Separar multímetro calibrado",
          dueAt: "2026-11-17T11:00:00Z",
          sourceType: "manual",
          clientName: null,
          isOverdue: false,
        },
      ],
    });

    expect(text).toContain("Resumo diário GSI — 17/11/2026");
    expect(text).toContain("Agenda de hoje (1)");
    expect(text).toContain("09:00 • Vistoria Subestação (Metalúrgica Vale Sul)");
    expect(text).toContain("Próximos contatos CRM (1)");
    expect(text).toContain("[Atrasado] Ricardo Almeida");
    expect(text).toContain("Orçamentos aguardando retorno (1)");
    expect(text).toContain("ORC-0001");
    expect(text).toContain("Lembretes pessoais (1)");
    expect(text).toContain("Separar multímetro calibrado");
  });

  it("enfileira lembrete na outbox sem duplicação e propaga erro técnico sem simular sucesso", async () => {
    const rpcMock = vi
      .fn()
      .mockResolvedValueOnce({
        data: { queued: true, deduped: false, status: "pending" },
        error: null,
      })
      .mockResolvedValueOnce({
        data: { queued: false, deduped: true, status: "pending" },
        error: null,
      })
      .mockResolvedValueOnce({
        data: null,
        error: { code: "42501", message: "forbidden" },
      });

    const stub = { rpc: rpcMock } as unknown as SupabaseClient<Database>;
    const sampleReminder: ReminderView = {
      id: "55555555-5555-4555-8555-555555555555",
      organizationId: ORG_ID,
      ownerUserId: USER_ID,
      clientId: null,
      clientName: null,
      sourceType: "manual",
      sourceId: null,
      title: "Testar envio",
      description: null,
      dueAt: "2026-11-17T12:00:00.000Z",
      dueDateKey: "2026-11-17",
      isOverdue: false,
      isDueToday: false,
      status: "pending",
      origin: "web",
      completedAt: null,
      createdAt: "2026-11-16T12:00:00.000Z",
      updatedAt: "2026-11-16T12:00:00.000Z",
    };

    const first = await enqueueReminderNotification(stub, sampleReminder);
    expect(first).toEqual({ queued: true, deduped: false, status: "pending" });

    const second = await enqueueReminderNotification(stub, sampleReminder);
    expect(second.deduped).toBe(true);

    await expect(
      enqueueReminderNotification(stub, sampleReminder),
    ).rejects.toBeInstanceOf(AppError);
  });

  it("aplica permissões RBAC de lembretes e ativa rota /lembretes sem futureSpecLabel", () => {
    const viewerOnly = makeSessionCtx("usuario", {
      canView: true,
      canCreate: false,
      canEdit: false,
      canDelete: false,
    });
    expect(hasModulePermission(viewerOnly, "lembretes", "view")).toBe(true);
    expect(() =>
      assertModulePermission(viewerOnly, "lembretes", "create"),
    ).toThrow(AppError);

    const navItem = GSI_NAV_ITEMS.find(
      (item) => item.moduleKey === "lembretes",
    );
    expect(navItem?.href).toBe("/lembretes");
    expect(navItem?.futureSpecLabel).toBeUndefined();
    expect(resolveRouteNavigationMeta("/lembretes").sectionLabel).toBe(
      "Lembretes",
    );
  });
});
