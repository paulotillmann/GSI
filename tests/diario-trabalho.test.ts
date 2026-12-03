import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import {
  assertModulePermission,
  GSI_MODULES,
  hasModulePermission,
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
  computeEntryDuration,
  computeWorkdayNetMinutes,
  formatMinutesToHoursLabel,
  getPeriodRangeForPreset,
  normalizeWorkDiaryFilterParams,
  validateProfessionalPayload,
  validateWorkDiaryEntryPayload,
  WorkDiaryValidationError,
} from "@/lib/diario-trabalho/validators";
import {
  createWorkDiaryProfessional,
  deleteWorkDiaryProfessional,
} from "@/lib/diario-trabalho/repository";
import {
  parseWorkDiaryChange,
  workDiaryRealtimeTopic,
} from "@/components/diario-trabalho/useWorkDiaryRealtime";
import {
  generateWorkDiaryReportPdfBuffer,
  groupWorkDiaryEntriesByProfessional,
} from "@/lib/diario-trabalho/pdf";
import {
  buildDefaultWorkDiaryEmailDraft,
  buildDefaultWorkDiaryWhatsappCaption,
  buildWorkDiaryMailtoHref,
  buildWorkDiaryReportFileName,
  buildWorkDiaryReportQueryString,
  isValidEmailAddress,
  validateSendWorkDiaryWhatsappInput,
} from "@/lib/diario-trabalho/report";
import type { WorkDiaryDashboardData } from "@/lib/diario-trabalho/types";

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "22222222-2222-4222-8222-222222222222";
const PROF_ID = "33333333-3333-4333-8333-333333333333";

function makeAuthCtx(
  role: "administrador" | "usuario",
  diaryPerm?: Partial<ModulePermission>,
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
  if (role === "usuario" && diaryPerm) {
    permissions.diario_trabalho = {
      moduleKey: "diario_trabalho",
      canView: Boolean(diaryPerm.canView),
      canCreate: Boolean(diaryPerm.canCreate),
      canEdit: Boolean(diaryPerm.canEdit),
      canDelete: Boolean(diaryPerm.canDelete),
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

describe("Diário de Trabalho (Etapa 1) — Domínio, RBAC, Jornada e Realtime", () => {
  it("registra o item Diário de Trabalho no bloco Assistente e aplica RBAC granular", () => {
    const navItem = GSI_NAV_ITEMS.find(
      (item) => item.moduleKey === "diario_trabalho",
    );
    expect(navItem).toBeDefined();
    expect(navItem?.group).toBe("assistente");
    expect(navItem?.label).toBe("Diário de Trabalho");
    expect(navItem?.href).toBe("/diario-de-trabalho");

    const meta = resolveRouteNavigationMeta("/diario-de-trabalho");
    expect(meta.sectionLabel).toBe("Diário de Trabalho");

    const viewerOnly = makeAuthCtx("usuario", {
      canView: true,
      canCreate: false,
      canEdit: false,
      canDelete: false,
    });
    expect(hasModulePermission(viewerOnly, "diario_trabalho", "view")).toBe(
      true,
    );
    expect(hasModulePermission(viewerOnly, "diario_trabalho", "create")).toBe(
      false,
    );
    expect(() =>
      assertModulePermission(viewerOnly, "diario_trabalho", "edit"),
    ).toThrow(AppError);

    const admin = makeAuthCtx("administrador");
    expect(hasModulePermission(admin, "diario_trabalho", "delete")).toBe(true);
  });

  it("valida cadastro de profissional: WhatsApp obrigatório em E.164, CPF opcional validado e jornada padrão opcional", () => {
    const minimal = validateProfessionalPayload({
      name: "  Carlos   Henrique  ",
      whatsapp: "(34) 98855-6808",
    });
    expect(minimal).toEqual({
      name: "Carlos Henrique",
      whatsappE164: "+5534988556808",
      cpf: null,
      workdayStartTime: null,
      workdayEndTime: null,
      workdayBreakMinutes: null,
      isActive: true,
    });

    const fullWithWorkday = validateProfessionalPayload({
      name: "Marcos Silva",
      whatsapp: "5534999991111",
      cpf: "529.982.247-25",
      workdayStartTime: "08:00",
      workdayEndTime: "18:00",
      workdayBreakMinutes: 60,
    });
    expect(fullWithWorkday).toEqual({
      name: "Marcos Silva",
      whatsappE164: "+5534999991111",
      cpf: "52998224725",
      workdayStartTime: "08:00",
      workdayEndTime: "18:00",
      workdayBreakMinutes: 60,
      isActive: true,
    });

    // CPF inválido deve falhar
    expect(() =>
      validateProfessionalPayload({
        name: "Teste",
        whatsapp: "(34) 99999-1111",
        cpf: "111.111.111-11",
      }),
    ).toThrow(WorkDiaryValidationError);

    // Jornada parcial (só início sem fim) deve falhar
    expect(() =>
      validateProfessionalPayload({
        name: "Teste",
        whatsapp: "(34) 99999-1111",
        workdayStartTime: "08:00",
      }),
    ).toThrow(WorkDiaryValidationError);

    // Hora fim <= hora início deve falhar
    expect(() =>
      validateProfessionalPayload({
        name: "Teste",
        whatsapp: "(34) 99999-1111",
        workdayStartTime: "18:00",
        workdayEndTime: "08:00",
      }),
    ).toThrow(WorkDiaryValidationError);

    // Intervalo sem jornada configurada ou >= jornada deve falhar
    expect(() =>
      validateProfessionalPayload({
        name: "Teste",
        whatsapp: "(34) 99999-1111",
        workdayBreakMinutes: 60,
      }),
    ).toThrow(WorkDiaryValidationError);

    expect(() =>
      validateProfessionalPayload({
        name: "Teste",
        whatsapp: "(34) 99999-1111",
        workdayStartTime: "08:00",
        workdayEndTime: "10:00",
        workdayBreakMinutes: 120,
      }),
    ).toThrow(WorkDiaryValidationError);
  });

  it("valida apontamentos do diário permitindo hora de fim opcional e bloqueando fim <= início", () => {
    const inProgress = validateWorkDiaryEntryPayload({
      professionalId: PROF_ID,
      workDate: "2026-12-02",
      startTime: "08:00",
      endTime: null,
      description: "Fazenda Santa Rita — início da montagem do quadro QGBT.",
    });
    expect(inProgress.endTime).toBeNull();

    const completed = validateWorkDiaryEntryPayload({
      professionalId: PROF_ID,
      workDate: "2026-12-02",
      startTime: "08:00",
      endTime: "18:00",
      description: "Fazenda Santa Rita — montagem e testes concluídos.",
    });
    expect(completed.endTime).toBe("18:00");

    expect(() =>
      validateWorkDiaryEntryPayload({
        professionalId: PROF_ID,
        workDate: "2026-12-02",
        startTime: "14:00",
        endTime: "13:30",
        description: "Revisão elétrica",
      }),
    ).toThrow(WorkDiaryValidationError);

    expect(() =>
      validateWorkDiaryEntryPayload({
        professionalId: "invalido",
        workDate: "2026-12-02",
        startTime: "08:00",
        description: "Obra central",
      }),
    ).toThrow(WorkDiaryValidationError);
  });

  it("desconta o intervalo automaticamente quando o registro coincide com a jornada padrão (dia todo)", () => {
    const prof = {
      workdayStartTime: "08:00",
      workdayEndTime: "18:00",
      workdayBreakMinutes: 60,
    };

    expect(computeWorkdayNetMinutes("08:00", "18:00", 60)).toBe(540);
    expect(formatMinutesToHoursLabel(540)).toBe("9h00");
    expect(formatMinutesToHoursLabel(95)).toBe("1h35");

    // Registro em andamento não computa horas
    expect(
      computeEntryDuration({ startTime: "08:00", endTime: null }, prof),
    ).toEqual({
      grossMinutes: null,
      breakMinutesApplied: 0,
      netMinutes: null,
      isFullWorkdayMatch: false,
    });

    // Registro dia todo exato desconta 60 min de intervalo
    expect(
      computeEntryDuration({ startTime: "08:00", endTime: "18:00" }, prof),
    ).toEqual({
      grossMinutes: 600,
      breakMinutesApplied: 60,
      netMinutes: 540,
      isFullWorkdayMatch: true,
    });

    // Registro parcial NÃO desconta o intervalo de almoço
    expect(
      computeEntryDuration({ startTime: "08:00", endTime: "11:30" }, prof),
    ).toEqual({
      grossMinutes: 210,
      breakMinutesApplied: 0,
      netMinutes: 210,
      isFullWorkdayMatch: false,
    });
  });

  it("calcula presets de período (Hoje, Semana, Mês) e normaliza filtros invertidos", () => {
    const refDate = new Date("2026-12-02T15:00:00Z"); // Quarta-feira em SP
    expect(getPeriodRangeForPreset("today", refDate)).toEqual({
      fromDate: "2026-12-02",
      toDate: "2026-12-02",
    });
    expect(getPeriodRangeForPreset("week", refDate)).toEqual({
      fromDate: "2026-11-30",
      toDate: "2026-12-06",
    });
    expect(getPeriodRangeForPreset("month", refDate)).toEqual({
      fromDate: "2026-12-01",
      toDate: "2026-12-31",
    });

    const swapped = normalizeWorkDiaryFilterParams({
      fromDate: "2026-12-20",
      toDate: "2026-12-05",
      status: "in_progress",
      professionalId: PROF_ID,
    });
    expect(swapped.fromDate).toBe("2026-12-05");
    expect(swapped.toDate).toBe("2026-12-20");
    expect(swapped.status).toBe("in_progress");
    expect(swapped.professionalId).toBe(PROF_ID);

    const defaults = normalizeWorkDiaryFilterParams({});
    const todayRange = getPeriodRangeForPreset("today");
    expect(defaults.fromDate).toBe(todayRange.fromDate);
    expect(defaults.toDate).toBe(todayRange.toDate);
  });

  it("interpreta eventos do canal Realtime privado e mapeia conflitos do Postgres", async () => {
    expect(workDiaryRealtimeTopic(ORG_ID)).toBe(`diario_trabalho:${ORG_ID}`);
    expect(
      parseWorkDiaryChange({
        op: "insert",
        entity: "work_diary_entries",
        source: "whatsapp",
      }),
    ).toEqual({
      op: "insert",
      entity: "work_diary_entries",
      source: "whatsapp",
    });
    expect(parseWorkDiaryChange({ op: "invalid" })).toBeNull();

    const duplicateWhatsappStub = {
      from: vi.fn(() => ({
        insert: vi.fn().mockReturnThis(),
        select: vi.fn().mockReturnThis(),
        single: vi.fn().mockResolvedValue({
          data: null,
          error: {
            code: "23505",
            message: "duplicate key value violates unique constraint uq_work_diary_professionals_org_whatsapp",
          },
        }),
      })),
    } as unknown as SupabaseClient<Database>;

    await expect(
      createWorkDiaryProfessional(
        duplicateWhatsappStub,
        ORG_ID,
        USER_ID,
        validateProfessionalPayload({
          name: "Pedro",
          whatsapp: "(34) 98855-6808",
        }),
      ),
    ).rejects.toBeInstanceOf(WorkDiaryValidationError);

    const fkBlockedDeleteStub = {
      from: vi.fn(() => ({
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        maybeSingle: vi.fn().mockResolvedValue({
          data: { id: PROF_ID },
          error: null,
        }),
        delete: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: vi.fn().mockResolvedValue({
              error: {
                code: "23503",
                message: "violates foreign key constraint work_diary_entries_professional_org_fkey",
              },
            }),
          })),
        })),
      })),
    } as unknown as SupabaseClient<Database>;

    await expect(
      deleteWorkDiaryProfessional(fkBlockedDeleteStub, ORG_ID, PROF_ID),
    ).rejects.toMatchObject({
      code: "CONFLICT",
      httpStatus: 409,
    });
  });

  it("gera PDF 1.4 do relatório agrupado por profissional com cabeçalho do Orçamento (sem CPF/origem) e valida helpers de envio", () => {
    const prof2Id = "44444444-4444-4444-8444-444444444444";
    const sampleData: WorkDiaryDashboardData = {
      fromDate: "2026-12-01",
      toDate: "2026-12-03",
      professionals: [
        {
          id: PROF_ID,
          name: "Marcos Silva",
          whatsappE164: "+5534999991111",
          cpf: "52998224725",
          workdayStartTime: "08:00",
          workdayEndTime: "18:00",
          workdayBreakMinutes: 60,
          workdayNetMinutes: 540,
          isActive: true,
          entriesCount: 2,
          createdAt: "2026-12-01T10:00:00Z",
          updatedAt: "2026-12-01T10:00:00Z",
        },
        {
          id: prof2Id,
          name: "Ana Souza",
          whatsappE164: "+5534988882222",
          cpf: null,
          workdayStartTime: null,
          workdayEndTime: null,
          workdayBreakMinutes: null,
          workdayNetMinutes: null,
          isActive: true,
          entriesCount: 1,
          createdAt: "2026-12-01T10:00:00Z",
          updatedAt: "2026-12-01T10:00:00Z",
        },
      ],
      entries: [
        {
          id: "e1",
          professionalId: PROF_ID,
          professionalName: "Marcos Silva",
          professionalWhatsappE164: "+5534999991111",
          professionalIsActive: true,
          workDate: "2026-12-02",
          startTime: "08:00",
          endTime: "18:00",
          status: "completed",
          grossMinutes: 600,
          breakMinutesApplied: 60,
          netMinutes: 540,
          isFullWorkdayMatch: true,
          description: "Fazenda Santa Rita - montagem do QGBT",
          source: "whatsapp",
          createdAt: "2026-12-02T11:00:00Z",
          updatedAt: "2026-12-02T21:00:00Z",
        },
        {
          id: "e2",
          professionalId: prof2Id,
          professionalName: "Ana Souza",
          professionalWhatsappE164: "+5534988882222",
          professionalIsActive: true,
          workDate: "2026-12-03",
          startTime: "08:30",
          endTime: null,
          status: "in_progress",
          grossMinutes: null,
          breakMinutesApplied: 0,
          netMinutes: null,
          isFullWorkdayMatch: false,
          description: "Condominio Horizonte - passagem de cabos",
          source: "manual",
          createdAt: "2026-12-03T11:30:00Z",
          updatedAt: "2026-12-03T11:30:00Z",
        },
        {
          id: "e3",
          professionalId: PROF_ID,
          professionalName: "Marcos Silva",
          professionalWhatsappE164: "+5534999991111",
          professionalIsActive: true,
          workDate: "2026-12-01",
          startTime: "09:00",
          endTime: "12:00",
          status: "completed",
          grossMinutes: 180,
          breakMinutesApplied: 0,
          netMinutes: 180,
          isFullWorkdayMatch: false,
          description: "Obra Centro - vistoria tecnica",
          source: "manual",
          createdAt: "2026-12-01T12:00:00Z",
          updatedAt: "2026-12-01T15:00:00Z",
        },
      ],
      summary: {
        totalNetMinutes: 720,
        totalEntries: 3,
        inProgressCount: 1,
        completedCount: 2,
        activeProfessionalsInPeriod: 2,
      },
    };

    const grouped = groupWorkDiaryEntriesByProfessional(sampleData.entries);
    expect(grouped.map((g) => g.professionalName)).toEqual([
      "Ana Souza",
      "Marcos Silva",
    ]);
    expect(grouped[1].entries.map((e) => e.workDate)).toEqual([
      "2026-12-01",
      "2026-12-02",
    ]);
    expect(grouped[1].totalNetMinutes).toBe(720);

    const pdf = generateWorkDiaryReportPdfBuffer({
      data: sampleData,
      filters: {
        fromDate: "2026-12-01",
        toDate: "2026-12-03",
        status: "all",
      },
      generatedAt: new Date("2026-12-03T19:00:00Z"),
    });
    const text = pdf.toString("latin1");

    expect(text.startsWith("%PDF-1.4")).toBe(true);
    expect(text.trimEnd().endsWith("%%EOF")).toBe(true);
    expect(text).toContain("xref");
    expect(text).toContain("/Subtype /Image");
    expect(text).toContain("/Im1 Do");
    expect(text).toContain("ARAGUARI INSTALA");
    expect(text).toContain("\\(34\\) 98855-6808");
    expect(text).toContain("Ana Souza");
    expect(text).toContain("Marcos Silva");
    expect(text).toContain("Fazenda Santa Rita");
    expect(text).toContain("TOTAL GERAL DE HORAS");
    expect(text).toContain("12h00");
    // Relatório limpo para envio externo: sem CPF
    expect(text).not.toContain("52998224725");
    expect(text).not.toContain("529.982.247-25");

    // Helpers de arquivo, query, WhatsApp e E-mail (mailto)
    expect(buildWorkDiaryReportFileName("2026-12-03", "2026-12-03")).toBe(
      "diario-trabalho-2026-12-03.pdf",
    );
    expect(buildWorkDiaryReportFileName("2026-12-01", "2026-12-03")).toBe(
      "diario-trabalho-2026-12-01-a-2026-12-03.pdf",
    );
    expect(
      buildWorkDiaryReportQueryString(
        {
          fromDate: "2026-12-01",
          toDate: "2026-12-03",
          professionalId: PROF_ID,
          status: "completed",
          search: "Fazenda",
        },
        { download: true },
      ),
    ).toContain("download=1");

    const caption = buildDefaultWorkDiaryWhatsappCaption({
      fromDate: "2026-12-01",
      toDate: "2026-12-03",
      professionalName: "Marcos Silva",
      totalEntries: 2,
      totalNetMinutes: 720,
    });
    expect(caption).toContain("Marcos Silva");
    expect(caption).toContain("12h00");

    const emailDraft = buildDefaultWorkDiaryEmailDraft({
      fromDate: "2026-12-03",
      toDate: "2026-12-03",
      totalEntries: 3,
      totalNetMinutes: 720,
    });
    expect(emailDraft.subject).toContain("03/12/2026");
    expect(isValidEmailAddress("cliente@empresa.com.br")).toBe(true);
    expect(isValidEmailAddress("invalido")).toBe(false);
    expect(
      buildWorkDiaryMailtoHref({
        to: "cliente@empresa.com.br",
        subject: emailDraft.subject,
        body: emailDraft.body,
      }),
    ).toMatch(/^mailto:cliente%40empresa\.com\.br\?subject=/);

    expect(
      validateSendWorkDiaryWhatsappInput({
        phone: "(34) 98855-6808",
        caption: "  Segue relatório  ",
      }),
    ).toEqual({
      recipientPhoneE164: "+5534988556808",
      caption: "Segue relatório",
    });

    expect(() =>
      validateSendWorkDiaryWhatsappInput({ phone: "123" }),
    ).toThrow(WorkDiaryValidationError);
  });
});

