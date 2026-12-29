import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  GSI_MODULES,
  assertModulePermission,
  hasModulePermission,
  type AuthContext,
  type ModuleKey,
  type ModulePermission,
} from "../src/lib/auth/guards";
import {
  GSI_NAV_ITEMS,
  resolveRouteNavigationMeta,
} from "../src/lib/navigation/modules";
import {
  TASK_DESCRIPTION_MAX_LENGTH,
  TaskValidationError,
  appendTranscribedText,
  isTaskStrikethrough,
  matchesTaskFilter,
  validateCreateTaskInput,
  validateTaskFilter,
  validateUpdateTaskInput,
} from "../src/lib/tarefas/validators";
import {
  computeTaskCounts,
  filterTaskItems,
} from "../src/lib/tarefas/repository";
import {
  parseTaskChange,
  tasksRealtimeTopic,
} from "../src/components/tarefas/useTasksRealtime";
import {
  buildDailyTaskAlertMessage,
  buildTaskAlertDedupeKey,
  filterPendingTasks,
  formatTaskStatusTags,
  getSaoPaulo0800ScheduledIso,
  isValidIsoDateKey,
} from "../supabase/functions/_shared/task-daily-alerts";

function buildContext(
  role: "administrador" | "usuario",
  taskPerm: Partial<ModulePermission> = {},
): AuthContext {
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
  if (role === "usuario") {
    permissions.tarefas = {
      moduleKey: "tarefas",
      canView: Boolean(taskPerm.canView),
      canCreate: Boolean(taskPerm.canCreate),
      canEdit: Boolean(taskPerm.canEdit),
      canDelete: Boolean(taskPerm.canDelete),
    };
  }
  return {
    userId: "user-tarefas-1",
    organizationId: "org-tarefas-1",
    role,
    status: "active",
    permissions,
  };
}

describe("Bloco de Tarefas — Navegação e RBAC", () => {
  it("posiciona Bloco de Tarefas no grupo assistente logo após Bloco de Notas", () => {
    const assistenteItems = GSI_NAV_ITEMS.filter(
      (item) => item.group === "assistente",
    );
    const notasIdx = assistenteItems.findIndex((i) => i.moduleKey === "notas");
    const tarefasIdx = assistenteItems.findIndex(
      (i) => i.moduleKey === "tarefas",
    );
    expect(tarefasIdx).toBe(notasIdx + 1);
    expect(assistenteItems[tarefasIdx]).toMatchObject({
      moduleKey: "tarefas",
      label: "Bloco de Tarefas",
      shortLabel: "Tarefas",
      href: "/bloco-de-tarefas",
      group: "assistente",
    });

    const meta = resolveRouteNavigationMeta(
      "/bloco-de-tarefas",
      buildContext("administrador"),
    );
    expect(meta).toEqual({ sectionLabel: "Bloco de Tarefas" });
  });

  it("respeita permissões RBAC do módulo tarefas", () => {
    const viewerOnly = buildContext("usuario", { canView: true });
    expect(hasModulePermission(viewerOnly, "tarefas", "view")).toBe(true);
    expect(hasModulePermission(viewerOnly, "tarefas", "create")).toBe(false);
    expect(hasModulePermission(viewerOnly, "tarefas", "edit")).toBe(false);
    expect(hasModulePermission(viewerOnly, "tarefas", "delete")).toBe(false);
    expect(() => assertModulePermission(viewerOnly, "tarefas", "edit")).toThrow();

    const admin = buildContext("administrador");
    expect(hasModulePermission(admin, "tarefas", "delete")).toBe(true);
  });
});

describe("Bloco de Tarefas — Validadores, filtros, tachado e transcrição", () => {
  it("valida criação e atualização de tarefas", () => {
    expect(() => validateCreateTaskInput({ description: "   " })).toThrow(
      TaskValidationError,
    );
    expect(() =>
      validateCreateTaskInput({
        description: "a".repeat(TASK_DESCRIPTION_MAX_LENGTH + 1),
      }),
    ).toThrow(TaskValidationError);

    expect(validateCreateTaskInput({ description: "  Revisar painel  " })).toEqual({
      description: "Revisar painel",
      isCompleted: false,
      isSent: false,
    });

    expect(() => validateUpdateTaskInput({})).toThrow(TaskValidationError);
    expect(() =>
      validateUpdateTaskInput({ isCompleted: "true" as unknown as boolean }),
    ).toThrow(TaskValidationError);

    expect(validateUpdateTaskInput({ isCompleted: true })).toEqual({
      isCompleted: true,
    });
    expect(validateUpdateTaskInput({ isSent: false })).toEqual({
      isSent: false,
    });
  });

  it("valida filtros e aplica regra de tachado apenas quando concluída E enviada", () => {
    expect(validateTaskFilter("completed")).toBe("completed");
    expect(validateTaskFilter("sent")).toBe("sent");
    expect(validateTaskFilter("outro")).toBe("all");

    const open = { isCompleted: false, isSent: false };
    const onlyCompleted = { isCompleted: true, isSent: false };
    const onlySent = { isCompleted: false, isSent: true };
    const bothDone = { isCompleted: true, isSent: true };

    expect(isTaskStrikethrough(open)).toBe(false);
    expect(isTaskStrikethrough(onlyCompleted)).toBe(false);
    expect(isTaskStrikethrough(onlySent)).toBe(false);
    expect(isTaskStrikethrough(bothDone)).toBe(true);

    // Tarefa com ambos os checks aparece em Todas, Concluídas e Enviadas
    expect(matchesTaskFilter(bothDone, "all")).toBe(true);
    expect(matchesTaskFilter(bothDone, "completed")).toBe(true);
    expect(matchesTaskFilter(bothDone, "sent")).toBe(true);

    expect(matchesTaskFilter(onlyCompleted, "completed")).toBe(true);
    expect(matchesTaskFilter(onlyCompleted, "sent")).toBe(false);
    expect(matchesTaskFilter(onlySent, "completed")).toBe(false);
    expect(matchesTaskFilter(onlySent, "sent")).toBe(true);
  });

  it("calcula contagens e filtra por texto preservando a ordem recebida", () => {
    const items = [
      { id: "1", description: "Comprar cabo 10mm", isCompleted: false, isSent: false },
      { id: "2", description: "Revisar quadro", isCompleted: true, isSent: false },
      { id: "3", description: "Emitir nota", isCompleted: true, isSent: true },
      { id: "4", description: "Confirmar entrega", isCompleted: false, isSent: true },
    ];

    expect(computeTaskCounts(items)).toEqual({
      all: 4,
      completed: 2,
      sent: 2,
      pendingAlert: 3,
    });

    expect(filterTaskItems(items, "completed").map((i) => i.id)).toEqual([
      "2",
      "3",
    ]);
    expect(filterTaskItems(items, "sent").map((i) => i.id)).toEqual([
      "3",
      "4",
    ]);
    expect(filterTaskItems(items, "all", "quadro").map((i) => i.id)).toEqual([
      "2",
    ]);
  });

  it("acrescenta texto transcrito sem apagar conteúdo existente", () => {
    expect(appendTranscribedText("", "  Comprar disjuntor  ")).toBe(
      "Comprar disjuntor",
    );
    expect(
      appendTranscribedText("Revisar obra A", "Ligar para fornecedor"),
    ).toBe("Revisar obra A\nLigar para fornecedor");
    expect(appendTranscribedText("Texto atual", "   ")).toBe("Texto atual");
  });
});

describe("Bloco de Tarefas — Edge Function diária às 08h BRT e Realtime", () => {
  it("aplica condição OR (não concluída OU não enviada) e retorna null quando vazio", () => {
    const tasks = [
      { id: "1", description: "Comprar cabo 10mm", isCompleted: false, isSent: false },
      { id: "2", description: "Revisar quadro", isCompleted: false, isSent: true },
      { id: "3", description: "Emitir boleto", isCompleted: true, isSent: false },
      { id: "4", description: "Tarefa encerrada", isCompleted: true, isSent: true },
    ];

    expect(filterPendingTasks(tasks).map((t) => t.id)).toEqual(["1", "2", "3"]);
    expect(formatTaskStatusTags(tasks[0])).toBe("[Não concluída | Não enviada]");
    expect(formatTaskStatusTags(tasks[1])).toBe("[Não concluída]");
    expect(formatTaskStatusTags(tasks[2])).toBe("[Não enviada]");
    expect(formatTaskStatusTags(tasks[3])).toBe("");

    expect(
      buildDailyTaskAlertMessage({ tasks: [tasks[3]], dateKey: "2026-12-29" }),
    ).toBeNull();
    expect(
      buildDailyTaskAlertMessage({ tasks: [], dateKey: "2026-12-29" }),
    ).toBeNull();

    const message = buildDailyTaskAlertMessage({ tasks, dateKey: "2026-12-29" });
    expect(message).toBe(
      [
        "*Bloco de Tarefas GSI — 29/12/2026*",
        "Tarefas pendentes (3):",
        "",
        "1. Comprar cabo 10mm [Não concluída | Não enviada]",
        "2. Revisar quadro [Não concluída]",
        "3. Emitir boleto [Não enviada]",
      ].join("\n"),
    );
  });

  it("gera chaves de deduplicação diferentes para cron diário e disparo manual", () => {
    expect(
      buildTaskAlertDedupeKey({
        userId: "u-1",
        dateKey: "2026-12-29",
        trigger: "pg_cron",
      }),
    ).toBe("task_daily_alert:u-1:2026-12-29");

    const m1 = buildTaskAlertDedupeKey({
      userId: "u-1",
      dateKey: "2026-12-29",
      trigger: "manual",
      nonce: "abc-1",
    });
    const m2 = buildTaskAlertDedupeKey({
      userId: "u-1",
      dateKey: "2026-12-29",
      trigger: "manual",
      nonce: "abc-2",
    });
    expect(m1).toBe("task_manual_alert:u-1:2026-12-29:abc-1");
    expect(m2).toBe("task_manual_alert:u-1:2026-12-29:abc-2");
    expect(m1).not.toBe(m2);
  });

  it("agenda horário 08:00 America/Sao_Paulo corretamente (11:00 UTC)", () => {
    expect(isValidIsoDateKey("2026-12-29")).toBe(true);
    expect(isValidIsoDateKey("2026-02-30")).toBe(false);
    expect(getSaoPaulo0800ScheduledIso("2026-12-29")).toBe(
      "2026-12-29T11:00:00.000Z",
    );
  });

  it("formata tópico e parser de eventos Realtime Broadcast", () => {
    expect(tasksRealtimeTopic("org-1")).toBe("tarefas:org-1");
    expect(parseTaskChange({ op: "update", task_id: "t-1" })).toEqual({
      op: "update",
      taskId: "t-1",
    });
    expect(parseTaskChange({ op: "unknown" })).toBeNull();
  });

  it("migration 0040 define RBAC, RLS FORCE, receives_task_alerts, Realtime e cron 08h BRT", () => {
    const sql = readFileSync(
      resolve("supabase/migrations/0040_bloco_tarefas.sql"),
      "utf8",
    );
    expect(sql).toContain("'tarefas'");
    expect(sql).toContain("receives_task_alerts boolean not null default false");
    expect(sql).toContain("alter table public.tasks enable row level security;");
    expect(sql).toContain("alter table public.tasks force row level security;");
    expect(sql).toContain("realtime.send(");
    expect(sql).toContain("tarefas_broadcast_select");
    expect(sql).toContain("task_daily_alert");
    expect(sql).toContain("evolution_test_message");
    expect(sql).toContain("0 11 * * *");
    expect(sql).toContain("/functions/v1/daily-task-alerts");
  });
});
