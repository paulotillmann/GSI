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
  validateWorkPayload,
  WorkDiaryValidationError,
} from "@/lib/diario-trabalho/validators";
import {
  createWorkDiaryProfessional,
  createWorkDiaryWork,
  deleteWorkDiaryProfessional,
  deleteWorkDiaryWork,
} from "@/lib/diario-trabalho/repository";
import { isValidGooglePlaceId } from "@/lib/diario-trabalho/google-places";
import {
  parseWorkDiaryChange,
  workDiaryRealtimeTopic,
} from "@/components/diario-trabalho/useWorkDiaryRealtime";
import {
  generateWorkDiaryReportPdfBuffer,
  groupWorkDiaryEntriesByProfessional,
} from "@/lib/diario-trabalho/pdf";
import { applyDailyOvertimeAndPricing } from "@/lib/diario-trabalho/pricing";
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
const WORK_ID = "55555555-5555-4555-8555-555555555555";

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
      hourlyRate: null,
      overtimePercent: null,
      holidayOvertimePercent: null,
      isActive: true,
    });

    const fullWithWorkday = validateProfessionalPayload({
      name: "Marcos Silva",
      whatsapp: "5534999991111",
      cpf: "529.982.247-25",
      workdayStartTime: "08:00",
      workdayEndTime: "18:00",
      workdayBreakMinutes: 60,
      hourlyRate: "35,50",
      overtimePercent: "50%",
      holidayOvertimePercent: "100",
    });
    expect(fullWithWorkday).toEqual({
      name: "Marcos Silva",
      whatsappE164: "+5534999991111",
      cpf: "52998224725",
      workdayStartTime: "08:00",
      workdayEndTime: "18:00",
      workdayBreakMinutes: 60,
      hourlyRate: "35.50",
      overtimePercent: "50.00",
      holidayOvertimePercent: "100.00",
      isActive: true,
    });

    // Valor da hora negativo ou percentual > 500% deve falhar
    expect(() =>
      validateProfessionalPayload({
        name: "Teste",
        whatsapp: "(34) 99999-1111",
        hourlyRate: "-10",
      }),
    ).toThrow(WorkDiaryValidationError);

    expect(() =>
      validateProfessionalPayload({
        name: "Teste",
        whatsapp: "(34) 99999-1111",
        overtimePercent: "600",
      }),
    ).toThrow(WorkDiaryValidationError);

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

  it("valida apontamentos do diário permitindo hora de fim e obra opcionais e bloqueando fim <= início", () => {
    const inProgress = validateWorkDiaryEntryPayload({
      professionalId: PROF_ID,
      workDate: "2026-12-02",
      startTime: "08:00",
      endTime: null,
      description: "Fazenda Santa Rita — início da montagem do quadro QGBT.",
    });
    expect(inProgress.endTime).toBeNull();
    expect(inProgress.workId).toBeNull();

    const completed = validateWorkDiaryEntryPayload({
      professionalId: PROF_ID,
      workId: WORK_ID,
      workDate: "2026-12-02",
      startTime: "08:00",
      endTime: "18:00",
      description: "Fazenda Santa Rita — montagem e testes concluídos.",
    });
    expect(completed.endTime).toBe("18:00");
    expect(completed.workId).toBe(WORK_ID);

    const withoutDescription = validateWorkDiaryEntryPayload({
      professionalId: PROF_ID,
      workId: WORK_ID,
      workDate: "2026-12-02",
      startTime: "08:00",
      endTime: "12:00",
      description: "   ",
    });
    expect(withoutDescription.description).toBe("");

    expect(() =>
      validateWorkDiaryEntryPayload({
        professionalId: PROF_ID,
        workId: "obra-invalida",
        workDate: "2026-12-02",
        startTime: "08:00",
        description: "Revisão elétrica",
      }),
    ).toThrow(WorkDiaryValidationError);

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

    // Registro estendido que cobre toda a jornada padrão (08:00–20:00) também desconta 60 min
    expect(
      computeEntryDuration({ startTime: "08:00", endTime: "20:00" }, prof),
    ).toEqual({
      grossMinutes: 720,
      breakMinutesApplied: 60,
      netMinutes: 660,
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

  it("calcula horas normais, extras (excedente diário, sábado, domingo/feriado e manual) respeitando snapshot de taxa", () => {
    const prof = {
      id: PROF_ID,
      name: "Marcos Silva",
      whatsappE164: "+5534999991111",
      cpf: null,
      workdayStartTime: "08:00",
      workdayEndTime: "18:00",
      workdayBreakMinutes: 60,
      workdayNetMinutes: 540, // 9h00/dia
      hourlyRate: 50, // Valor atual reajustado (NÃO deve afetar snapshots antigos de R$ 30)
      overtimePercent: 50,
      holidayOvertimePercent: 100,
      isActive: true,
      entriesCount: 5,
      createdAt: "2026-12-01T10:00:00Z",
      updatedAt: "2026-12-01T10:00:00Z",
    };
    const profMap = new Map([[prof.id, prof]]);

    const makeEntry = (
      overrides: Partial<WorkDiaryDashboardData["entries"][number]> & {
        id: string;
        workDate: string;
        startTime: string;
        endTime: string | null;
        netMinutes: number | null;
      },
    ): WorkDiaryDashboardData["entries"][number] => ({
      professionalId: PROF_ID,
      professionalName: prof.name,
      professionalWhatsappE164: prof.whatsappE164,
      professionalIsActive: true,
      workId: null,
      workName: null,
      workIsActive: null,
      status: overrides.endTime ? "completed" : "in_progress",
      entryType: "work",
      isFullDayAbsence: false,
      overtimeMode: "auto",
      grossMinutes: overrides.netMinutes,
      breakMinutesApplied: 0,
      isFullWorkdayMatch: false,
      regularMinutes: 0,
      overtimeMinutes: 0,
      holidayOvertimeMinutes: 0,
      hourlyRateSnapshot: 30,
      overtimePercentSnapshot: 50,
      holidayOvertimePercentSnapshot: 100,
      regularValue: null,
      overtimeValue: null,
      holidayOvertimeValue: null,
      totalValue: null,
      description: "",
      source: "manual",
      createdAt: "2026-12-02T10:00:00Z",
      updatedAt: "2026-12-02T10:00:00Z",
      ...overrides,
    });

    // Quarta-feira (2026-12-02): 2 turnos somando 11h (4h manhã + 7h tarde) -> 5h normais + 2h extras no 2º turno
    const morning = makeEntry({
      id: "w1",
      workDate: "2026-12-02",
      startTime: "08:00",
      endTime: "12:00",
      netMinutes: 240,
      workId: "work-a",
    });
    const afternoon = makeEntry({
      id: "w2",
      workDate: "2026-12-02",
      startTime: "13:00",
      endTime: "20:00",
      netMinutes: 420,
      workId: "work-b",
    });
    // Sábado (2026-12-05): 100% hora extra normal (50%)
    const saturday = makeEntry({
      id: "sat1",
      workDate: "2026-12-05",
      startTime: "08:00",
      endTime: "12:00",
      netMinutes: 240,
    });
    // Domingo (2026-12-06): 100% hora extra domingo/feriado (100%)
    const sunday = makeEntry({
      id: "sun1",
      workDate: "2026-12-06",
      startTime: "08:00",
      endTime: "12:00",
      netMinutes: 240,
    });
    // Feriado manual na quinta (2026-12-03) e registro legado sem snapshot
    const holiday = makeEntry({
      id: "hol1",
      workDate: "2026-12-03",
      startTime: "08:00",
      endTime: "10:00",
      netMinutes: 120,
      overtimeMode: "holiday",
    });
    const legacy = makeEntry({
      id: "leg1",
      workDate: "2026-12-04",
      startTime: "08:00",
      endTime: "12:00",
      netMinutes: 240,
      hourlyRateSnapshot: null,
      overtimePercentSnapshot: null,
      holidayOvertimePercentSnapshot: null,
    });

    const allContext = [morning, afternoon, saturday, sunday, holiday, legacy];

    // Mesmo filtrando só o turno da tarde (work-b), o excedente diário usa o contexto completo do dia!
    const [afternoonFiltered] = applyDailyOvertimeAndPricing(
      [afternoon],
      allContext,
      profMap,
    );
    expect(afternoonFiltered.regularMinutes).toBe(300); // 5h normais
    expect(afternoonFiltered.overtimeMinutes).toBe(120); // 2h extras
    expect(afternoonFiltered.regularValue).toBe(150); // 5 * 30 (snapshot, não 50!)
    expect(afternoonFiltered.overtimeValue).toBe(90); // 2 * 30 * 1.5
    expect(afternoonFiltered.totalValue).toBe(240);

    const enriched = applyDailyOvertimeAndPricing(allContext, allContext, profMap);
    const satRes = enriched.find((e) => e.id === "sat1")!;
    expect(satRes.regularMinutes).toBe(0);
    expect(satRes.overtimeMinutes).toBe(240);
    expect(satRes.totalValue).toBe(180); // 4 * 30 * 1.5

    const sunRes = enriched.find((e) => e.id === "sun1")!;
    expect(sunRes.holidayOvertimeMinutes).toBe(240);
    expect(sunRes.totalValue).toBe(240); // 4 * 30 * 2.0

    const holRes = enriched.find((e) => e.id === "hol1")!;
    expect(holRes.holidayOvertimeMinutes).toBe(120);
    expect(holRes.totalValue).toBe(120); // 2 * 30 * 2.0

    const legRes = enriched.find((e) => e.id === "leg1")!;
    expect(legRes.totalValue).toBeNull();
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
      workId: WORK_ID,
    });
    expect(swapped.fromDate).toBe("2026-12-05");
    expect(swapped.toDate).toBe("2026-12-20");
    expect(swapped.status).toBe("in_progress");
    expect(swapped.professionalId).toBe(PROF_ID);
    expect(swapped.workId).toBe(WORK_ID);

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
    expect(
      parseWorkDiaryChange({
        op: "insert",
        entity: "work_diary_works",
        source: null,
      }),
    ).toEqual({
      op: "insert",
      entity: "work_diary_works",
      source: null,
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

  it("valida cadastro de obras (nome obrigatório, data de início e endereço/Maps opcionais) e conflitos no repositório", async () => {
    const minimal = validateWorkPayload({
      name: "  Fazenda   Santa Rita  ",
    });
    expect(minimal).toEqual({
      name: "Fazenda Santa Rita",
      startDate: null,
      address: null,
      latitude: null,
      longitude: null,
      googlePlaceId: null,
      isActive: true,
    });

    const fullFromMaps = validateWorkPayload({
      name: "Condomínio Horizonte",
      startDate: "2026-12-10",
      address: "Av. Minas Gerais, 1500 - Araguari, MG",
      latitude: -18.64561234,
      longitude: -48.19345678,
      googlePlaceId: "ChIJN1t_tDeuEmsRUsoyG83frY4",
    });
    expect(fullFromMaps).toEqual({
      name: "Condomínio Horizonte",
      startDate: "2026-12-10",
      address: "Av. Minas Gerais, 1500 - Araguari, MG",
      latitude: -18.6456123,
      longitude: -48.1934568,
      googlePlaceId: "ChIJN1t_tDeuEmsRUsoyG83frY4",
      isActive: true,
    });

    // Endereço manual sem lat/lng deve ser aceito
    const manualAddress = validateWorkPayload({
      name: "Obra Rural KM 12",
      address: "Estrada Vicinal KM 12, Zona Rural",
    });
    expect(manualAddress.latitude).toBeNull();
    expect(manualAddress.longitude).toBeNull();

    // Latitude sem longitude deve falhar
    expect(() =>
      validateWorkPayload({
        name: "Obra Teste",
        address: "Rua Central, 100",
        latitude: -18.64,
      }),
    ).toThrow(WorkDiaryValidationError);

    // Coordenadas fora do intervalo geográfico devem falhar
    expect(() =>
      validateWorkPayload({
        name: "Obra Teste",
        address: "Rua Central, 100",
        latitude: 120,
        longitude: -48,
      }),
    ).toThrow(WorkDiaryValidationError);

    // Data inválida deve falhar
    expect(() =>
      validateWorkPayload({
        name: "Obra Teste",
        startDate: "2026-02-31",
      }),
    ).toThrow(WorkDiaryValidationError);

    expect(isValidGooglePlaceId("ChIJN1t_tDeuEmsRUsoyG83frY4")).toBe(true);
    expect(isValidGooglePlaceId("../etc/passwd")).toBe(false);

    const duplicateWorkNameStub = {
      from: vi.fn(() => ({
        insert: vi.fn().mockReturnThis(),
        select: vi.fn().mockReturnThis(),
        single: vi.fn().mockResolvedValue({
          data: null,
          error: {
            code: "23505",
            message:
              "duplicate key value violates unique constraint uq_work_diary_works_org_name_lower",
          },
        }),
      })),
    } as unknown as SupabaseClient<Database>;

    await expect(
      createWorkDiaryWork(
        duplicateWorkNameStub,
        ORG_ID,
        USER_ID,
        validateWorkPayload({ name: "Fazenda Santa Rita" }),
      ),
    ).rejects.toBeInstanceOf(WorkDiaryValidationError);

    const fkBlockedWorkDeleteStub = {
      from: vi.fn(() => ({
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        maybeSingle: vi.fn().mockResolvedValue({
          data: { id: WORK_ID },
          error: null,
        }),
        delete: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: vi.fn().mockResolvedValue({
              error: {
                code: "23503",
                message:
                  "violates foreign key constraint work_diary_entries_work_org_fkey",
              },
            }),
          })),
        })),
      })),
    } as unknown as SupabaseClient<Database>;

    await expect(
      deleteWorkDiaryWork(fkBlockedWorkDeleteStub, ORG_ID, WORK_ID),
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
          hourlyRate: 30,
          overtimePercent: 50,
          holidayOvertimePercent: 100,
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
          hourlyRate: null,
          overtimePercent: null,
          holidayOvertimePercent: null,
          isActive: true,
          entriesCount: 1,
          createdAt: "2026-12-01T10:00:00Z",
          updatedAt: "2026-12-01T10:00:00Z",
        },
      ],
      works: [
        {
          id: WORK_ID,
          name: "Obra Fazenda Santa Rita",
          startDate: "2026-11-15",
          address: "Rodovia MG-223, KM 18 - Araguari, MG",
          latitude: -18.645612,
          longitude: -48.193456,
          googlePlaceId: "ChIJTestPlaceId",
          isActive: true,
          entriesCount: 1,
          createdAt: "2026-11-15T10:00:00Z",
          updatedAt: "2026-11-15T10:00:00Z",
        },
      ],
      entries: [
        {
          id: "e1",
          professionalId: PROF_ID,
          professionalName: "Marcos Silva",
          professionalWhatsappE164: "+5534999991111",
          professionalIsActive: true,
          workId: WORK_ID,
          workName: "Obra Fazenda Santa Rita",
          workIsActive: true,
          workDate: "2026-12-02",
          startTime: "08:00",
          endTime: "18:00",
          status: "completed",
          entryType: "work",
          isFullDayAbsence: false,
          overtimeMode: "auto",
          grossMinutes: 600,
          breakMinutesApplied: 60,
          netMinutes: 540,
          isFullWorkdayMatch: true,
          regularMinutes: 540,
          overtimeMinutes: 0,
          holidayOvertimeMinutes: 0,
          hourlyRateSnapshot: 30,
          overtimePercentSnapshot: 50,
          holidayOvertimePercentSnapshot: 100,
          regularValue: 270,
          overtimeValue: 0,
          holidayOvertimeValue: 0,
          totalValue: 270,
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
          workId: null,
          workName: null,
          workIsActive: null,
          workDate: "2026-12-03",
          startTime: "08:30",
          endTime: null,
          status: "in_progress",
          entryType: "work",
          isFullDayAbsence: false,
          overtimeMode: "auto",
          grossMinutes: null,
          breakMinutesApplied: 0,
          netMinutes: null,
          isFullWorkdayMatch: false,
          regularMinutes: 0,
          overtimeMinutes: 0,
          holidayOvertimeMinutes: 0,
          hourlyRateSnapshot: null,
          overtimePercentSnapshot: null,
          holidayOvertimePercentSnapshot: null,
          regularValue: null,
          overtimeValue: null,
          holidayOvertimeValue: null,
          totalValue: null,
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
          workId: null,
          workName: null,
          workIsActive: null,
          workDate: "2026-12-01",
          startTime: "09:00",
          endTime: "12:00",
          status: "completed",
          entryType: "work",
          isFullDayAbsence: false,
          overtimeMode: "auto",
          grossMinutes: 180,
          breakMinutesApplied: 0,
          netMinutes: 180,
          isFullWorkdayMatch: false,
          regularMinutes: 180,
          overtimeMinutes: 0,
          holidayOvertimeMinutes: 0,
          hourlyRateSnapshot: 30,
          overtimePercentSnapshot: 50,
          holidayOvertimePercentSnapshot: 100,
          regularValue: 90,
          overtimeValue: 0,
          holidayOvertimeValue: 0,
          totalValue: 90,
          description: "Obra Centro - vistoria tecnica",
          source: "manual",
          createdAt: "2026-12-01T12:00:00Z",
          updatedAt: "2026-12-01T15:00:00Z",
        },
      ],
      summary: {
        totalNetMinutes: 720,
        totalRegularMinutes: 720,
        totalOvertimeMinutes: 0,
        totalHolidayOvertimeMinutes: 0,
        totalValue: 360,
        valuedEntriesCount: 2,
        totalAbsenceMinutes: 0,
        totalAbsenceValue: 0,
        absenceEntriesCount: 0,
        valuedAbsenceEntriesCount: 0,
        netBalanceMinutes: 720,
        netBalanceValue: 360,
        workEntriesCount: 3,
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
    expect(text).toContain("Obra: Obra Fazenda Santa Rita");
    expect(text).toContain("Fazenda Santa Rita");
    expect(text).toContain("TOTAL GERAL DE HORAS");
    expect(text).toContain("12h00");
    // Relatório limpo para envio externo: sem CPF e sem valores em R$ por padrão
    expect(text).not.toContain("52998224725");
    expect(text).not.toContain("529.982.247-25");
    expect(text).not.toContain("TOTAL GERAL \\(R$\\)");
    expect(text).not.toContain("360,00");

    // Quando includeValues = true, exibe valores e Total Geral em R$
    const pdfWithValues = generateWorkDiaryReportPdfBuffer({
      data: sampleData,
      filters: {
        fromDate: "2026-12-01",
        toDate: "2026-12-03",
        status: "all",
        includeValues: true,
      },
      generatedAt: new Date("2026-12-03T19:00:00Z"),
    });
    const textWithValues = pdfWithValues.toString("latin1");
    expect(textWithValues).toContain("TOTAL GERAL \\(R$\\)");
    expect(textWithValues).toContain("360,00");
    expect(textWithValues).toContain("270,00");

    // Helpers de arquivo, query, WhatsApp e E-mail (mailto)
    expect(buildWorkDiaryReportFileName("2026-12-03", "2026-12-03")).toBe(
      "diario-trabalho-2026-12-03.pdf",
    );
    expect(buildWorkDiaryReportFileName("2026-12-01", "2026-12-03")).toBe(
      "diario-trabalho-2026-12-01-a-2026-12-03.pdf",
    );
    const qs = buildWorkDiaryReportQueryString(
      {
        fromDate: "2026-12-01",
        toDate: "2026-12-03",
        professionalId: PROF_ID,
        workId: WORK_ID,
        status: "completed",
        search: "Fazenda",
      },
      { download: true },
    );
    expect(qs).toContain("download=1");
    expect(qs).toContain(`workId=${WORK_ID}`);

    const caption = buildDefaultWorkDiaryWhatsappCaption({
      fromDate: "2026-12-01",
      toDate: "2026-12-03",
      professionalName: "Marcos Silva",
      workName: "Obra Fazenda Santa Rita",
      totalEntries: 2,
      totalNetMinutes: 720,
    });
    expect(caption).toContain("Marcos Silva");
    expect(caption).toContain("Obra: Obra Fazenda Santa Rita");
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

  it("valida registros de ausência, gera descritivo automático, isola hora extra e abate horas/R$ no PDF", () => {
    // Ausência exige hora de fim
    expect(() =>
      validateWorkDiaryEntryPayload({
        professionalId: PROF_ID,
        workDate: "2026-12-03",
        startTime: "08:00",
        endTime: null,
        entryType: "absence",
        isFullDayAbsence: true,
        description: "",
      }),
    ).toThrow(WorkDiaryValidationError);

    // Dia todo com descritivo vazio gera texto automático e força overtimeMode = auto
    const fullDayAbsence = validateWorkDiaryEntryPayload({
      professionalId: PROF_ID,
      workDate: "2026-12-03",
      startTime: "08:00",
      endTime: "18:00",
      entryType: "absence",
      isFullDayAbsence: true,
      overtimeMode: "holiday",
      description: "   ",
    });
    expect(fullDayAbsence.entryType).toBe("absence");
    expect(fullDayAbsence.isFullDayAbsence).toBe(true);
    expect(fullDayAbsence.overtimeMode).toBe("auto");
    expect(fullDayAbsence.description).toBe("Ausência de trabalho — dia todo.");

    // Horário específico gera descritivo com faixa de horas
    const partialAbsence = validateWorkDiaryEntryPayload({
      professionalId: PROF_ID,
      workDate: "2026-12-04",
      startTime: "14:00",
      endTime: "16:00",
      entryType: "absence",
      isFullDayAbsence: false,
      description: "",
    });
    expect(partialAbsence.description).toBe(
      "Ausência de trabalho das 14:00 às 16:00.",
    );

    // Descritivo customizado pelo usuário é preservado
    const customAbsence = validateWorkDiaryEntryPayload({
      professionalId: PROF_ID,
      workDate: "2026-12-04",
      startTime: "14:00",
      endTime: "16:00",
      entryType: "absence",
      isFullDayAbsence: false,
      description: "Ausência de trabalho das 14:00 às 16:00. Consulta médica.",
    });
    expect(customAbsence.description).toBe(
      "Ausência de trabalho das 14:00 às 16:00. Consulta médica.",
    );

    // Filtro por entryType
    expect(
      normalizeWorkDiaryFilterParams({
        fromDate: "2026-12-01",
        toDate: "2026-12-31",
        entryType: "absence",
      }).entryType,
    ).toBe("absence");
    expect(
      normalizeWorkDiaryFilterParams({
        fromDate: "2026-12-01",
        toDate: "2026-12-31",
        entryType: "invalido",
      }).entryType,
    ).toBe("all");

    // Precificação: ausência no domingo usa hora normal e NÃO acumula para hora extra
    const prof = {
      id: PROF_ID,
      name: "Marcos Silva",
      whatsappE164: "+5534999991111",
      cpf: null,
      workdayStartTime: "08:00",
      workdayEndTime: "18:00",
      workdayBreakMinutes: 60,
      workdayNetMinutes: 540,
      hourlyRate: 30,
      overtimePercent: 50,
      holidayOvertimePercent: 100,
      isActive: true,
      entriesCount: 0,
      createdAt: "2026-12-01T10:00:00Z",
      updatedAt: "2026-12-01T10:00:00Z",
    };
    const profMap = new Map([[PROF_ID, prof]]);

    const absenceEntry: WorkDiaryDashboardData["entries"][number] = {
      id: "abs1",
      professionalId: PROF_ID,
      professionalName: "Marcos Silva",
      professionalWhatsappE164: "+5534999991111",
      professionalIsActive: true,
      workId: null,
      workName: null,
      workIsActive: null,
      workDate: "2026-12-06", // domingo
      startTime: "08:00",
      endTime: "10:00",
      status: "completed",
      entryType: "absence",
      isFullDayAbsence: false,
      overtimeMode: "auto",
      grossMinutes: 120,
      breakMinutesApplied: 0,
      netMinutes: 120,
      isFullWorkdayMatch: false,
      regularMinutes: 0,
      overtimeMinutes: 0,
      holidayOvertimeMinutes: 0,
      hourlyRateSnapshot: 30,
      overtimePercentSnapshot: 50,
      holidayOvertimePercentSnapshot: 100,
      regularValue: null,
      overtimeValue: null,
      holidayOvertimeValue: null,
      totalValue: null,
      description: "Ausência de trabalho das 08:00 às 10:00.",
      source: "manual",
      createdAt: "2026-12-06T11:00:00Z",
      updatedAt: "2026-12-06T11:00:00Z",
    };
    const weekdayAbsence: WorkDiaryDashboardData["entries"][number] = {
      ...absenceEntry,
      id: "abs-week",
      workDate: "2026-12-02",
      startTime: "08:00",
      endTime: "10:00",
      netMinutes: 120,
    };
    const weekdayWork: WorkDiaryDashboardData["entries"][number] = {
      ...absenceEntry,
      id: "work-week",
      workDate: "2026-12-02",
      startTime: "10:00",
      endTime: "18:00",
      entryType: "work",
      netMinutes: 480,
      description: "Manutenção elétrica",
    };

    const priced = applyDailyOvertimeAndPricing(
      [absenceEntry, weekdayAbsence, weekdayWork],
      [absenceEntry, weekdayAbsence, weekdayWork],
      profMap,
    );
    expect(priced[0].overtimeMinutes).toBe(0);
    expect(priced[0].holidayOvertimeMinutes).toBe(0);
    expect(priced[0].totalValue).toBe(60); // 2h * R$ 30 (sem adicional de domingo)
    expect(priced[2].regularMinutes).toBe(480); // ausência não empurrou trabalho para hora extra
    expect(priced[2].overtimeMinutes).toBe(0);
    expect(priced[2].totalValue).toBe(240);

    // PDF e resumos: saldo positivo com subtração (8h - 2h = 6h, R$ 240 - R$ 60 = R$ 180)
    const reportWithAbsence: WorkDiaryDashboardData = {
      fromDate: "2026-12-01",
      toDate: "2026-12-03",
      professionals: [prof],
      works: [],
      entries: [priced[2], priced[1]],
      summary: {
        totalNetMinutes: 480,
        totalRegularMinutes: 480,
        totalOvertimeMinutes: 0,
        totalHolidayOvertimeMinutes: 0,
        totalValue: 240,
        valuedEntriesCount: 1,
        totalAbsenceMinutes: 120,
        totalAbsenceValue: 60,
        absenceEntriesCount: 1,
        valuedAbsenceEntriesCount: 1,
        netBalanceMinutes: 360,
        netBalanceValue: 180,
        workEntriesCount: 1,
        totalEntries: 2,
        inProgressCount: 0,
        completedCount: 1,
        activeProfessionalsInPeriod: 1,
      },
    };

    const grouped = groupWorkDiaryEntriesByProfessional(reportWithAbsence.entries);
    expect(grouped[0].totalNetMinutes).toBe(480);
    expect(grouped[0].totalAbsenceMinutes).toBe(120);
    expect(grouped[0].netBalanceMinutes).toBe(360);
    expect(grouped[0].netBalanceValue).toBe(180);

    const pdfText = generateWorkDiaryReportPdfBuffer({
      data: reportWithAbsence,
      filters: {
        fromDate: "2026-12-01",
        toDate: "2026-12-03",
        status: "all",
        includeValues: true,
      },
      generatedAt: new Date("2026-12-03T19:00:00Z"),
    }).toString("latin1");

    expect(pdfText).toContain("[AUS");
    expect(pdfText).toContain("-2h00");
    expect(pdfText).toContain("6h00");
    expect(pdfText).toContain("180,00");
    expect(pdfText).toContain("60,00");

    // Saldo negativo quando só há ausência no filtro
    const negativeOnlyData: WorkDiaryDashboardData = {
      ...reportWithAbsence,
      entries: [{ ...priced[1], isFullDayAbsence: true, netMinutes: 540, totalValue: 270 }],
      summary: {
        ...reportWithAbsence.summary,
        totalNetMinutes: 0,
        totalRegularMinutes: 0,
        totalValue: 0,
        valuedEntriesCount: 0,
        totalAbsenceMinutes: 540,
        totalAbsenceValue: 270,
        netBalanceMinutes: -540,
        netBalanceValue: -270,
        workEntriesCount: 0,
        totalEntries: 1,
        completedCount: 0,
      },
    };
    const negativePdfText = generateWorkDiaryReportPdfBuffer({
      data: negativeOnlyData,
      filters: {
        fromDate: "2026-12-02",
        toDate: "2026-12-02",
        status: "all",
        includeValues: true,
      },
      generatedAt: new Date("2026-12-03T19:00:00Z"),
    }).toString("latin1");
    expect(negativePdfText).toContain("-9h00");
    expect(negativePdfText).toContain("270,00");

    // Captions WhatsApp e E-mail refletem saldo líquido
    const waCaption = buildDefaultWorkDiaryWhatsappCaption({
      fromDate: "2026-12-01",
      toDate: "2026-12-03",
      totalEntries: 2,
      totalNetMinutes: 480,
      totalAbsenceMinutes: 120,
      includeValues: true,
      totalValue: 240,
      totalAbsenceValue: 60,
    });
    expect(waCaption).toContain("-2h00");
    expect(waCaption).toContain("6h00");
    expect(waCaption).toContain("180,00");

    const emailDraft = buildDefaultWorkDiaryEmailDraft({
      fromDate: "2026-12-01",
      toDate: "2026-12-03",
      totalEntries: 2,
      totalNetMinutes: 480,
      totalAbsenceMinutes: 120,
      includeValues: true,
      totalValue: 240,
      totalAbsenceValue: 60,
    });
    expect(emailDraft.body).toContain("Ausências (-): -2h00");
    expect(emailDraft.body).toContain("Total líquido: 6h00");
    expect(emailDraft.body).toContain("180,00");

    const qsWithType = buildWorkDiaryReportQueryString({
      fromDate: "2026-12-01",
      toDate: "2026-12-03",
      status: "all",
      entryType: "absence",
    });
    expect(qsWithType).toContain("entryType=absence");
  });
});

