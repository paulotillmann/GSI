export const TASK_ALERT_ENTITY_TYPE = "task_daily_alert" as const;

export const TASK_ALERT_EVENT_TYPES = {
  daily: "task_daily_alert_0800",
  manual: "task_manual_alert",
} as const;

export const TASK_ALERT_TIMEZONE = "America/Sao_Paulo" as const;
const SAO_PAULO_OFFSET = "-03:00";

export interface DailyAlertTaskItem {
  id: string;
  description: string;
  isCompleted: boolean;
  isSent: boolean;
}

export function getSaoPauloDateKey(date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: TASK_ALERT_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

export function isValidIsoDateKey(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T12:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function getSaoPaulo0800ScheduledIso(dateKey: string): string {
  return new Date(`${dateKey}T08:00:00${SAO_PAULO_OFFSET}`).toISOString();
}

export function formatDateKeyBr(dateKey: string): string {
  if (!isValidIsoDateKey(dateKey)) return dateKey;
  const [year, month, day] = dateKey.split("-");
  return `${day}/${month}/${year}`;
}

export function filterPendingTasks<T extends Pick<DailyAlertTaskItem, "isCompleted" | "isSent">>(
  tasks: readonly T[],
): T[] {
  return tasks.filter((task) => !task.isCompleted || !task.isSent);
}

export function formatTaskStatusTags(
  task: Pick<DailyAlertTaskItem, "isCompleted" | "isSent">,
): string {
  const tags: string[] = [];
  if (!task.isCompleted) tags.push("Não concluída");
  if (!task.isSent) tags.push("Não enviada");
  return tags.length > 0 ? `[${tags.join(" | ")}]` : "";
}

function normalizeTaskLineDescription(description: string): string {
  return description.replace(/\s+/g, " ").trim();
}

/**
 * Monta a lista única numerada das tarefas pendentes (não concluída OU não enviada).
 * Retorna null quando não há nenhuma tarefa nessa condição (não deve enviar mensagem).
 */
export function buildDailyTaskAlertMessage(params: {
  tasks: readonly DailyAlertTaskItem[];
  dateKey: string;
}): string | null {
  const pending = filterPendingTasks(params.tasks);
  if (pending.length === 0) {
    return null;
  }

  const header = [
    `*Bloco de Tarefas GSI — ${formatDateKeyBr(params.dateKey)}*`,
    `Tarefas pendentes (${pending.length}):`,
    "",
  ];

  const lines = pending.map((task, idx) => {
    const desc = normalizeTaskLineDescription(task.description);
    const statusTag = formatTaskStatusTags(task);
    return statusTag ? `${idx + 1}. ${desc} ${statusTag}` : `${idx + 1}. ${desc}`;
  });

  return [...header, ...lines].join("\n");
}

export function buildTaskAlertDedupeKey(params: {
  userId: string;
  dateKey: string;
  trigger: "pg_cron" | "manual";
  nonce?: string;
}): string {
  if (params.trigger === "manual") {
    const safeNonce = (params.nonce ?? crypto.randomUUID()).replace(/[^a-zA-Z0-9_-]/g, "");
    return `task_manual_alert:${params.userId}:${params.dateKey}:${safeNonce}`;
  }
  return `task_daily_alert:${params.userId}:${params.dateKey}`;
}

export async function sha256HexString(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
