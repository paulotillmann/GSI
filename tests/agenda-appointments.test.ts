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
  addHoursToDateTimeLocal,
  buildCalendarPeriod,
  computeRescheduledRange,
  getSaoPauloDateKey,
  getSaoPauloTimeKey,
  isValidTimeKey,
  parseSaoPauloDateTimeToIso,
  stepAnchorDateKey,
  toSaoPauloDateTimeLocalInput,
} from "@/lib/agenda/timezone";
import {
  AgendaValidationError,
  validateAppointmentInput,
} from "@/lib/agenda/validators";
import {
  buildInformativeAppointmentMessage,
  computeAppointmentPayloadHash,
  planAppointmentOutboxNotifications,
} from "@/lib/agenda/notifications";
import {
  createAppointment,
  listAgendaClientOptions,
  listAppointmentsForClientTab,
  updateAppointment,
} from "@/lib/agenda/repository";
import { filterAgendaClientsByPrefix } from "@/lib/agenda/client-search";
import type { AgendaClientOption } from "@/lib/agenda/types";

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const USER_ADMIN = "22222222-2222-4222-8222-222222222221";
const USER_TECH_A = "22222222-2222-4222-8222-222222222222";
const USER_TECH_B = "22222222-2222-4222-8222-222222222223";
const CLIENT_ID = "33333333-3333-4333-8333-333333333333";
const APPT_ID = "44444444-4444-4444-8444-444444444444";

function buildSessionContext(params: {
  userId: string;
  role?: "administrador" | "usuario";
  agendaPerm?: Partial<ModulePermission>;
}): ServerSessionContext {
  const role = params.role ?? "usuario";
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
  if (role === "usuario" && params.agendaPerm) {
    permissions.agenda = {
      moduleKey: "agenda",
      canView: Boolean(params.agendaPerm.canView),
      canCreate: Boolean(params.agendaPerm.canCreate),
      canEdit: Boolean(params.agendaPerm.canEdit),
      canDelete: Boolean(params.agendaPerm.canDelete),
    };
  }
  return {
    userId: params.userId,
    organizationId: ORG_ID,
    organizationName: "ARI Instal Elétrica",
    name: "Usuário Teste",
    email: "teste@gsi.local",
    phone: "+5551999990000",
    role,
    status: "active",
    permissions,
  };
}

describe("SPEC-04 — Agenda Multiusuário, Fuso Horário, Notificações e Segregação", () => {
  it("preserva datas e horários em America/Sao_Paulo sem drift de dia na virada UTC", () => {
    // 22:45 de 16/11 em -03:00 equivale a 01:45 UTC de 17/11, mas no Brasil ainda é 16/11
    const iso = parseSaoPauloDateTimeToIso("2026-11-16T22:45");
    expect(iso).toBe("2026-11-17T01:45:00.000Z");
    expect(getSaoPauloDateKey(iso!)).toBe("2026-11-16");
    expect(getSaoPauloTimeKey(iso!)).toBe("22:45");
    expect(toSaoPauloDateTimeLocalInput(iso)).toBe("2026-11-16T22:45");

    const week = buildCalendarPeriod("week", "2026-11-18");
    expect(week.dayKeys).toHaveLength(7);
    expect(week.dayKeys[0]).toBe("2026-11-16");
    expect(week.dayKeys[6]).toBe("2026-11-22");
    expect(week.rangeStartIso).toBe("2026-11-16T03:00:00.000Z");
    expect(week.rangeEndIso).toBe("2026-11-23T02:59:59.999Z");

    const month = buildCalendarPeriod("month", "2026-11-18");
    expect(month.dayKeys.length % 7).toBe(0);
    expect(stepAnchorDateKey("month", "2026-11-18", 1)).toBe("2026-12-01");

    expect(addHoursToDateTimeLocal("2026-11-30T14:30", 1)).toBe(
      "2026-11-30T15:30",
    );
    expect(addHoursToDateTimeLocal("2026-11-30T23:30", 1)).toBe(
      "2026-12-01T00:30",
    );
    expect(addHoursToDateTimeLocal("", 1)).toBe("");
    expect(addHoursToDateTimeLocal("2026-02-30T10:00", 1)).toBe("");
  });

  it("valida título, término posterior ao início e deduplica múltiplos colaboradores atribuídos", () => {
    expect(() =>
      validateAppointmentInput(
        {
          title: "A",
          startsAt: "2026-11-18T10:00",
        },
        { isCreate: true },
      ),
    ).toThrow(AgendaValidationError);

    expect(() =>
      validateAppointmentInput(
        {
          title: "Visita Técnica",
          startsAt: "2026-11-18T14:00",
          endsAt: "2026-11-18T13:00",
        },
        { isCreate: true },
      ),
    ).toThrow(AgendaValidationError);

    const validated = validateAppointmentInput(
      {
        title: "Instalação de Quadro Geral",
        kind: "instalacao",
        clientId: CLIENT_ID,
        startsAt: "2026-11-18T09:00",
        endsAt: "2026-11-18T11:30",
        address: "Rua das Indústrias, 420",
        description: "Levar alicate amperímetro e EPI.",
        assigneeIds: [USER_TECH_A, USER_TECH_B, USER_TECH_A],
      },
      { isCreate: true },
    );

    expect(validated.assigneeIds).toEqual([USER_TECH_A, USER_TECH_B]);
    expect(validated.startsAt).toBe("2026-11-18T12:00:00.000Z");
    expect(validated.endsAt).toBe("2026-11-18T14:30:00.000Z");
  });

  it("monta mensagem WhatsApp estritamente informativa sem exigir confirmação", () => {
    const message = buildInformativeAppointmentMessage({
      eventType: "appointment_assigned",
      recipientName: "José Reinaldo",
      source: {
        appointmentId: APPT_ID,
        title: "Vistoria Subestação",
        kind: "visita",
        clientId: CLIENT_ID,
        clientName: "Metalúrgica Alfa Ltda",
        startsAt: "2026-11-18T12:00:00.000Z",
        endsAt: "2026-11-18T13:30:00.000Z",
        address: "Av. Industrial, 900 — Porto Alegre/RS",
        description: "Avaliar disjuntor principal.",
        status: "scheduled",
      },
    });

    expect(message).toContain("Metalúrgica Alfa Ltda");
    expect(message).toContain("09:00 às 10:30");
    expect(message).toContain("Av. Industrial, 900");
    expect(message).toContain("Avaliar disjuntor principal.");
    expect(message).toContain("Não é necessário responder para confirmar");
  });

  it("evita aviso duplicado quando edição não altera payload informativo e notifica apenas novos técnicos ou alterações reais", () => {
    const memberNames = new Map<string, string>([
      [USER_TECH_A, "Técnico A"],
      [USER_TECH_B, "Técnico B"],
    ]);

    const baseSource = {
      appointmentId: APPT_ID,
      title: "Manutenção Preventiva",
      kind: "manutencao" as const,
      clientId: CLIENT_ID,
      clientName: "Cliente Industrial",
      startsAt: "2026-11-18T13:00:00.000Z",
      endsAt: null,
      address: "Rua Central, 10",
      description: "Checar aterramento.",
      status: "scheduled" as const,
    };

    const prevHash = computeAppointmentPayloadHash(baseSource);

    // Mesmo payload, apenas adicionando Técnico B: Técnico A NÃO recebe aviso repetido
    const planAddTech = planAppointmentOutboxNotifications({
      eventMode: "update",
      previousAssigneeIds: [USER_TECH_A],
      nextAssigneeIds: [USER_TECH_A, USER_TECH_B],
      previousPayloadHash: prevHash,
      nextSource: baseSource,
      memberNamesById: memberNames,
    });

    expect(planAddTech.entries).toHaveLength(1);
    expect(planAddTech.entries[0].recipient_user_id).toBe(USER_TECH_B);
    expect(planAddTech.entries[0].event_type).toBe("appointment_assigned");

    // Alteração real de endereço gera 1 aviso de atualização por atribuído
    const planUpdatedAddress = planAppointmentOutboxNotifications({
      eventMode: "update",
      previousAssigneeIds: [USER_TECH_A, USER_TECH_B],
      nextAssigneeIds: [USER_TECH_A, USER_TECH_B],
      previousPayloadHash: prevHash,
      nextSource: { ...baseSource, address: "Rua Nova, 99" },
      memberNamesById: memberNames,
    });

    expect(planUpdatedAddress.entries).toHaveLength(2);
    expect(
      planUpdatedAddress.entries.every(
        (e) => e.event_type === "appointment_updated",
      ),
    ).toBe(true);
    expect(planUpdatedAddress.entries[0].dedupe_key).not.toBe(
      planAddTech.entries[0].dedupe_key,
    );
  });

  it("não falha o agendamento quando colaborador não possui telefone cadastrado no perfil", async () => {
    const adminCtx = buildSessionContext({
      userId: USER_ADMIN,
      role: "administrador",
    });

    const insertedRow = {
      id: APPT_ID,
      organization_id: ORG_ID,
      client_id: CLIENT_ID,
      title: "Visita sem telefone do técnico",
      kind: "visita",
      starts_at: "2026-11-18T12:00:00.000Z",
      ends_at: null,
      address: "Rua X, 123",
      description: null,
      creator_id: USER_ADMIN,
      updated_by: USER_ADMIN,
      status: "scheduled",
      cancelled_at: null,
      cancel_reason: null,
      created_at: "2026-11-15T20:00:00.000Z",
      updated_at: "2026-11-15T20:00:00.000Z",
    };

    const fakeSupabase = {
      rpc: vi.fn().mockImplementation(async (fnName: string) => {
        if (fnName === "get_agenda_client_labels") {
          return {
            data: [
              {
                id: CLIENT_ID,
                kind: "pj",
                display_name: "Empresa Teste",
                legal_name: "Empresa Teste Ltda",
                contact_name: "Carlos",
              },
            ],
            error: null,
          };
        }
        if (fnName === "get_agenda_members") {
          return {
            data: [
              {
                user_id: USER_TECH_A,
                name: "Técnico Sem Telefone",
                role: "usuario",
                status: "active",
                has_phone: false,
              },
            ],
            error: null,
          };
        }
        return { data: [], error: null };
      }),
      from: vi.fn().mockImplementation((table: string) => {
        if (table === "appointments") {
          return {
            insert: vi.fn().mockReturnValue({
              select: vi.fn().mockReturnValue({
                single: vi.fn().mockResolvedValue({
                  data: insertedRow,
                  error: null,
                }),
              }),
            }),
            select: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                eq: vi.fn().mockReturnValue({
                  maybeSingle: vi.fn().mockResolvedValue({
                    data: insertedRow,
                    error: null,
                  }),
                }),
              }),
            }),
          };
        }
        if (table === "appointment_assignees") {
          return {
            insert: vi.fn().mockResolvedValue({ error: null }),
            select: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                eq: vi.fn().mockResolvedValue({
                  data: [{ user_id: USER_TECH_A }],
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === "appointment_history") {
          return {
            insert: vi.fn().mockResolvedValue({ error: null }),
            select: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                eq: vi.fn().mockReturnValue({
                  order: vi.fn().mockResolvedValue({ data: [], error: null }),
                }),
              }),
            }),
          };
        }
        if (table === "notification_outbox") {
          return {
            select: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                eq: vi.fn().mockReturnValue({
                  eq: vi.fn().mockReturnValue({
                    order: vi.fn().mockResolvedValue({
                      data: [
                        {
                          id: "55555555-5555-4555-8555-555555555555",
                          event_type: "appointment_assigned",
                          recipient_user_id: USER_TECH_A,
                          recipient_name: "Técnico Sem Telefone",
                          recipient_phone: null,
                          status: "skipped_no_phone",
                          last_error:
                            "Colaborador sem telefone/WhatsApp válido cadastrado no perfil.",
                          message_text: "Aviso informativo",
                          created_at: "2026-11-15T20:00:00.000Z",
                          sent_at: null,
                        },
                      ],
                      error: null,
                    }),
                  }),
                }),
              }),
            }),
          };
        }
        return {};
      }),
    } as unknown as SupabaseClient<Database>;

    const result = await createAppointment(
      fakeSupabase,
      adminCtx,
      {
        title: insertedRow.title,
        kind: "visita",
        clientId: CLIENT_ID,
        startsAt: insertedRow.starts_at,
        endsAt: null,
        address: insertedRow.address,
        description: null,
        assigneeIds: [USER_TECH_A],
        status: "scheduled",
        cancelReason: null,
      },
      {
        enqueueBatch: vi.fn().mockResolvedValue({
          queuedCount: 0,
          skippedNoPhoneCount: 1,
          dedupedCount: 0,
        }),
      },
    );

    expect(result.appointment.id).toBe(APPT_ID);
    expect(result.outboxResult.skippedNoPhoneCount).toBe(1);
    expect(result.appointment.outboxSummary.skippedNoPhone).toBe(1);
  });

  it("bloqueia reatribuição de equipe e cancelamento por colaborador que não é criador nem admin", async () => {
    const assigneeCtx = buildSessionContext({
      userId: USER_TECH_A,
      role: "usuario",
      agendaPerm: { canView: true, canCreate: false, canEdit: true },
    });

    const existingRow = {
      id: APPT_ID,
      organization_id: ORG_ID,
      client_id: null,
      title: "Visita Criada Pelo Admin",
      kind: "visita" as const,
      starts_at: "2026-11-18T12:00:00.000Z",
      ends_at: null,
      address: "Rua X, 1",
      description: null,
      creator_id: USER_ADMIN,
      updated_by: USER_ADMIN,
      status: "scheduled" as const,
      cancelled_at: null,
      cancel_reason: null,
      created_at: "2026-11-15T20:00:00.000Z",
      updated_at: "2026-11-15T20:00:00.000Z",
    };

    const fakeSupabase = {
      rpc: vi.fn().mockResolvedValue({
        data: [
          {
            user_id: USER_ADMIN,
            name: "Admin",
            role: "administrador",
            status: "active",
            has_phone: true,
          },
          {
            user_id: USER_TECH_A,
            name: "Técnico A",
            role: "usuario",
            status: "active",
            has_phone: true,
          },
        ],
        error: null,
      }),
      from: vi.fn().mockImplementation((table: string) => {
        if (table === "appointments") {
          return {
            select: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                eq: vi.fn().mockReturnValue({
                  maybeSingle: vi.fn().mockResolvedValue({
                    data: existingRow,
                    error: null,
                  }),
                }),
              }),
            }),
          };
        }
        if (table === "appointment_assignees") {
          return {
            select: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                eq: vi.fn().mockResolvedValue({
                  data: [{ user_id: USER_TECH_A }],
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === "appointment_history") {
          return {
            select: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                eq: vi.fn().mockReturnValue({
                  order: vi.fn().mockResolvedValue({ data: [], error: null }),
                }),
              }),
            }),
          };
        }
        if (table === "notification_outbox") {
          return {
            select: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                eq: vi.fn().mockReturnValue({
                  eq: vi.fn().mockReturnValue({
                    order: vi.fn().mockResolvedValue({ data: [], error: null }),
                  }),
                }),
              }),
            }),
          };
        }
        return {};
      }),
    } as unknown as SupabaseClient<Database>;

    await expect(
      updateAppointment(fakeSupabase, assigneeCtx, APPT_ID, {
        title: existingRow.title,
        kind: "visita",
        clientId: null,
        startsAt: existingRow.starts_at,
        endsAt: null,
        address: existingRow.address,
        description: null,
        assigneeIds: [USER_TECH_A, USER_TECH_B],
        status: "scheduled",
        cancelReason: null,
      }),
    ).rejects.toThrow(AppError);

    await expect(
      updateAppointment(fakeSupabase, assigneeCtx, APPT_ID, {
        title: existingRow.title,
        kind: "visita",
        clientId: null,
        startsAt: existingRow.starts_at,
        endsAt: null,
        address: existingRow.address,
        description: null,
        assigneeIds: [USER_TECH_A],
        status: "cancelled",
        cancelReason: "Tentativa indevida",
      }),
    ).rejects.toThrow(AppError);
  });

  it("respeita RBAC fechado para usuários sem permissão de Agenda e remove marcador futuro da navegação", async () => {
    const noAgendaCtx = buildSessionContext({
      userId: USER_TECH_A,
      role: "usuario",
      agendaPerm: { canView: false, canCreate: false, canEdit: false },
    });

    expect(hasModulePermission(noAgendaCtx, "agenda", "view")).toBe(false);
    expect(() =>
      assertModulePermission(noAgendaCtx, "agenda", "create"),
    ).toThrow(AppError);

    const fakeSupabase = {} as SupabaseClient<Database>;
    const tabRes = await listAppointmentsForClientTab(
      fakeSupabase,
      noAgendaCtx,
      CLIENT_ID,
    );
    expect(tabRes).toEqual({ hasAgendaPermission: false, items: [] });

    const agendaNav = GSI_NAV_ITEMS.find((i) => i.moduleKey === "agenda");
    expect(agendaNav?.futureSpecLabel).toBeUndefined();
    expect(resolveRouteNavigationMeta("/agenda")).toEqual({
      sectionLabel: "Agenda",
    });
  });

  it("filtra clientes pela parte inicial do texto (prefixo, sem acentos/maiúsculas)", async () => {
    const clients: AgendaClientOption[] = [
      {
        id: "c1",
        kind: "pf",
        displayName: "Álvaro Mendes",
        legalName: null,
        contactName: "Álvaro",
        addressSummary: null,
        city: "Porto Alegre",
        state: "RS",
      },
      {
        id: "c2",
        kind: "pj",
        displayName: "Comercial Silva",
        legalName: "Alfa Distribuidora Ltda",
        contactName: "Marina",
        addressSummary: null,
        city: "Canoas",
        state: "RS",
      },
      {
        id: "c3",
        kind: "pf",
        displayName: "João Alvaro",
        legalName: null,
        contactName: "João",
        addressSummary: null,
        city: null,
        state: null,
      },
    ];

    // "al" casa com "Álvaro Mendes" (displayName) e "Alfa Distribuidora Ltda" (legalName),
    // mas não casa com "João Alvaro" porque "al" não está na parte inicial do texto.
    const matches = filterAgendaClientsByPrefix(clients, "al");
    expect(matches.map((c) => c.id)).toEqual(["c1", "c2"]);

    // Termo vazio mantém todos os clientes
    expect(filterAgendaClientsByPrefix(clients, "   ")).toHaveLength(3);

    // listAgendaClientOptions também aplica filtro por prefixo sobre o retorno da RPC
    const rpcSpy = vi.fn().mockResolvedValue({
      data: clients.map((c) => ({
        id: c.id,
        kind: c.kind,
        display_name: c.displayName,
        legal_name: c.legalName,
        contact_name: c.contactName,
        address_summary: c.addressSummary,
        city: c.city,
        state: c.state,
      })),
      error: null,
    });
    const fakeSupabase = {
      rpc: rpcSpy,
    } as unknown as SupabaseClient<Database>;

    const result = await listAgendaClientOptions(fakeSupabase, "al", 60);
    expect(rpcSpy).toHaveBeenCalledWith("get_agenda_client_options", {
      p_search: "al",
      p_limit: 100,
    });
    expect(result.map((c) => c.id)).toEqual(["c1", "c2"]);
  });

  it("calcula novo intervalo ao reagendar por arraste preservando duração original ou aplicando +1h padrão", () => {
    expect(isValidTimeKey("14:30")).toBe(true);
    expect(isValidTimeKey("24:00")).toBe(false);
    expect(isValidTimeKey("09:60")).toBe(false);

    // Duração original de 2 horas (09:00 -> 11:00) preservada ao mover para outro dia às 14:30
    const preserved = computeRescheduledRange({
      targetDateKey: "2026-12-04",
      newStartTime: "14:30",
      originalStartsAtIso: "2026-11-30T12:00:00.000Z", // 09:00 BRT
      originalEndsAtIso: "2026-11-30T14:00:00.000Z", // 11:00 BRT
    });
    expect(preserved).not.toBeNull();
    expect(preserved?.startsAtLocal).toBe("2026-12-04T14:30");
    expect(preserved?.endsAtLocal).toBe("2026-12-04T16:30");
    expect(preserved?.durationMinutes).toBe(120);
    expect(preserved?.preservedOriginalDuration).toBe(true);

    // Sem término original: aplica padrão de +1h (incluindo virada de dia 23:30 -> 00:30)
    const fallbackPlusOneHour = computeRescheduledRange({
      targetDateKey: "2026-11-30",
      newStartTime: "23:30",
      originalStartsAtIso: "2026-11-29T12:00:00.000Z",
      originalEndsAtIso: null,
    });
    expect(fallbackPlusOneHour).not.toBeNull();
    expect(fallbackPlusOneHour?.startsAtLocal).toBe("2026-11-30T23:30");
    expect(fallbackPlusOneHour?.endsAtLocal).toBe("2026-12-01T00:30");
    expect(fallbackPlusOneHour?.durationMinutes).toBe(60);
    expect(fallbackPlusOneHour?.preservedOriginalDuration).toBe(false);

    // Entradas inválidas retornam null
    expect(
      computeRescheduledRange({
        targetDateKey: "2026-02-30",
        newStartTime: "10:00",
        originalStartsAtIso: "2026-11-29T12:00:00.000Z",
        originalEndsAtIso: null,
      }),
    ).toBeNull();
  });
});

