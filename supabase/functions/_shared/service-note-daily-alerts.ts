export const SERVICE_NOTE_ALERT_ENTITY_TYPE = "service_note_daily_alert" as const;

export const SERVICE_NOTE_ALERT_EVENT_TYPES = {
  daily: "service_note_daily_alert_0900",
  manual: "service_note_manual_alert",
} as const;

export const SERVICE_NOTE_ALERT_TIMEZONE = "America/Sao_Paulo" as const;
const SAO_PAULO_OFFSET = "-03:00";

export interface DailyAlertServiceNoteItem {
  id: string;
  description: string;
  isCompleted: boolean;
}

export function getSaoPauloDateKey(date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: SERVICE_NOTE_ALERT_TIMEZONE,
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

export function getSaoPaulo0900ScheduledIso(dateKey: string): string {
  return new Date(`${dateKey}T09:00:00${SAO_PAULO_OFFSET}`).toISOString();
}

export function formatDateKeyBr(dateKey: string): string {
  if (!isValidIsoDateKey(dateKey)) return dateKey;
  const [year, month, day] = dateKey.split("-");
  return `${day}/${month}/${year}`;
}

export function filterPendingServiceNotes<
  T extends Pick<DailyAlertServiceNoteItem, "isCompleted">,
>(items: readonly T[]): T[] {
  return items.filter((item) => !item.isCompleted);
}

function normalizeDescriptionLine(description: string): string {
  return description.replace(/\s+/g, " ").trim();
}

/**
 * Monta a lista única numerada das anotações de serviços não concluídas.
 * Retorna null quando não há nenhum serviço pendente (não deve enviar mensagem).
 */
export function buildDailyServiceNoteAlertMessage(params: {
  items: readonly DailyAlertServiceNoteItem[];
  dateKey: string;
}): string | null {
  const pending = filterPendingServiceNotes(params.items);
  if (pending.length === 0) {
    return null;
  }

  const header = [
    `*Anotações de Serviços GSI — ${formatDateKeyBr(params.dateKey)}*`,
    `Serviços pendentes (${pending.length}):`,
    "",
  ];

  const lines = pending.map((item, idx) => {
    const desc = normalizeDescriptionLine(item.description);
    return `${idx + 1}. ${desc}`;
  });

  return [...header, ...lines].join("\n");
}

export function buildServiceNoteAlertDedupeKey(params: {
  userId: string;
  dateKey: string;
  trigger: "pg_cron" | "manual";
  nonce?: string;
}): string {
  if (params.trigger === "manual") {
    const safeNonce = (params.nonce ?? crypto.randomUUID()).replace(
      /[^a-zA-Z0-9_-]/g,
      "",
    );
    return `service_note_manual_alert:${params.userId}:${params.dateKey}:${safeNonce}`;
  }
  return `service_note_daily_alert:${params.userId}:${params.dateKey}`;
}

export async function sha256HexString(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
