export type FinancialAlertDirection = "payable" | "receivable";
export type InstallmentKind = "entrada" | "parcela";
export type AccountStoredStatus = "aberto" | "parcial" | "quitado" | "cancelado";

export const FINANCIAL_ALERT_ENTITY_TYPE = "financial_daily_alert";
export const FINANCIAL_ALERT_EVENT_TYPES: Record<FinancialAlertDirection, string> = {
  payable: "financial_payables_0700",
  receivable: "financial_receivables_0700",
};

const SAO_PAULO_TZ = "America/Sao_Paulo";
const SAO_PAULO_OFFSET = "-03:00";

export interface RawFinancialAlertInstallment {
  installmentId: string;
  accountId: string;
  direction: FinancialAlertDirection;
  counterpartyName: string;
  description: string;
  sourceOrderCode: string | null;
  installmentNo: number;
  totalInstallments: number;
  kind: InstallmentKind;
  dueDate: string;
  amount: number | string;
  settledAmount: number | string;
  installmentStatus: AccountStoredStatus;
  accountStatus: AccountStoredStatus;
}

export interface FinancialAlertInstallmentItem {
  installmentId: string;
  accountId: string;
  direction: FinancialAlertDirection;
  counterpartyName: string;
  description: string;
  sourceOrderCode: string | null;
  installmentNo: number;
  totalInstallments: number;
  kind: InstallmentKind;
  installmentLabel: string;
  dueDate: string;
  daysOverdue: number;
  amountCents: number;
  settledCents: number;
  remainingCents: number;
  isPartial: boolean;
}

export interface FinancialAlertDirectionSummary {
  direction: FinancialAlertDirection;
  dateKey: string;
  dueToday: FinancialAlertInstallmentItem[];
  overdue: FinancialAlertInstallmentItem[];
  dueTodayCount: number;
  overdueCount: number;
  dueTodayTotalCents: number;
  overdueTotalCents: number;
  grandTotalCents: number;
  messageText: string;
}

export function isValidIsoDateKey(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function getSaoPauloDateKey(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: SAO_PAULO_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const year = parts.find((p) => p.type === "year")?.value ?? "2026";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
}

export function getSaoPaulo0700ScheduledIso(dateKey: string): string {
  return new Date(`${dateKey}T07:00:00${SAO_PAULO_OFFSET}`).toISOString();
}

export function formatIsoDateBr(dateKey: string): string {
  const parts = dateKey.slice(0, 10).split("-");
  if (parts.length !== 3) return dateKey;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function diffDaysIsoDate(earlierDateKey: string, laterDateKey: string): number {
  const [y1, m1, d1] = earlierDateKey.split("-").map(Number);
  const [y2, m2, d2] = laterDateKey.split("-").map(Number);
  const utc1 = Date.UTC(y1, m1 - 1, d1, 12, 0, 0);
  const utc2 = Date.UTC(y2, m2 - 1, d2, 12, 0, 0);
  return Math.max(0, Math.round((utc2 - utc1) / 86_400_000));
}

export function toCents(val: number | string): number {
  const num = typeof val === "string" ? Number(val) : val;
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100);
}

export function formatBrlFromCents(cents: number): string {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
    .format(cents / 100)
    .replace(/\u00a0/g, " ");
}

export function formatInstallmentLabel(
  kind: InstallmentKind,
  installmentNo: number,
  totalParcelasCount: number,
): string {
  if (kind === "entrada") return "Entrada";
  if (totalParcelasCount <= 1) return "Parcela única";
  return `Parcela ${installmentNo}/${totalParcelasCount}`;
}

export function buildFinancialAlertDedupeKey(params: {
  direction: FinancialAlertDirection;
  userId: string;
  dateKey: string;
}): string {
  return `financial_alert:${params.direction}:${params.userId}:${params.dateKey}`;
}

export function classifyFinancialAlertInstallments(
  rows: readonly RawFinancialAlertInstallment[],
  direction: FinancialAlertDirection,
  todayDateKey: string,
): {
  dueToday: FinancialAlertInstallmentItem[];
  overdue: FinancialAlertInstallmentItem[];
  dueTodayTotalCents: number;
  overdueTotalCents: number;
  grandTotalCents: number;
} {
  const dueToday: FinancialAlertInstallmentItem[] = [];
  const overdue: FinancialAlertInstallmentItem[] = [];

  for (const row of rows) {
    if (row.direction !== direction) continue;
    if (row.installmentStatus !== "aberto" && row.installmentStatus !== "parcial") {
      continue;
    }
    if (row.accountStatus !== "aberto" && row.accountStatus !== "parcial") {
      continue;
    }
    if (!isValidIsoDateKey(row.dueDate)) continue;
    if (row.dueDate > todayDateKey) continue;

    const amountCents = toCents(row.amount);
    const settledCents = Math.max(0, Math.min(amountCents, toCents(row.settledAmount)));
    const remainingCents = amountCents - settledCents;
    if (remainingCents <= 0) continue;

    const daysOverdue =
      row.dueDate < todayDateKey ? diffDaysIsoDate(row.dueDate, todayDateKey) : 0;

    const item: FinancialAlertInstallmentItem = {
      installmentId: row.installmentId,
      accountId: row.accountId,
      direction,
      counterpartyName: row.counterpartyName.trim() || (direction === "payable" ? "Fornecedor" : "Cliente"),
      description: row.description.trim() || "Lançamento financeiro",
      sourceOrderCode: row.sourceOrderCode,
      installmentNo: row.installmentNo,
      totalInstallments: Math.max(1, row.totalInstallments),
      kind: row.kind,
      installmentLabel: formatInstallmentLabel(
        row.kind,
        row.installmentNo,
        Math.max(1, row.totalInstallments),
      ),
      dueDate: row.dueDate,
      daysOverdue,
      amountCents,
      settledCents,
      remainingCents,
      isPartial: settledCents > 0,
    };

    if (daysOverdue > 0) {
      overdue.push(item);
    } else {
      dueToday.push(item);
    }
  }

  dueToday.sort(
    (a, b) =>
      b.remainingCents - a.remainingCents ||
      a.counterpartyName.localeCompare(b.counterpartyName, "pt-BR") ||
      a.installmentNo - b.installmentNo,
  );

  overdue.sort(
    (a, b) =>
      a.dueDate.localeCompare(b.dueDate) ||
      b.remainingCents - a.remainingCents ||
      a.counterpartyName.localeCompare(b.counterpartyName, "pt-BR") ||
      a.installmentNo - b.installmentNo,
  );

  const dueTodayTotalCents = dueToday.reduce((acc, item) => acc + item.remainingCents, 0);
  const overdueTotalCents = overdue.reduce((acc, item) => acc + item.remainingCents, 0);

  return {
    dueToday,
    overdue,
    dueTodayTotalCents,
    overdueTotalCents,
    grandTotalCents: dueTodayTotalCents + overdueTotalCents,
  };
}

function formatItemLine(item: FinancialAlertInstallmentItem, includeOverdueDate: boolean): string {
  const orderTag = item.sourceOrderCode ? ` [${item.sourceOrderCode}]` : "";
  const partialTag = item.isPartial
    ? ` (parcial de ${formatBrlFromCents(item.amountCents)})`
    : "";
  const prefix = includeOverdueDate
    ? `[${formatIsoDateBr(item.dueDate)} · ${item.daysOverdue}d atraso] `
    : "";
  return `- ${prefix}${item.counterpartyName} • ${item.description}${orderTag} (${item.installmentLabel}) — saldo ${formatBrlFromCents(item.remainingCents)}${partialTag}`;
}

export function composeFinancialAlertMessage(params: {
  direction: FinancialAlertDirection;
  dateKey: string;
  dueToday: FinancialAlertInstallmentItem[];
  overdue: FinancialAlertInstallmentItem[];
  dueTodayTotalCents: number;
  overdueTotalCents: number;
  grandTotalCents: number;
  maxItemsPerBlock?: number;
}): string {
  const maxItems = Math.max(1, params.maxItemsPerBlock ?? 12);
  const dateBr = formatIsoDateBr(params.dateKey);
  const title =
    params.direction === "payable"
      ? `*Contas a pagar — GSI (${dateBr})*`
      : `*Contas a receber — GSI (${dateBr})*`;
  const emptyTodayLine =
    params.direction === "payable"
      ? "- Sem contas a pagar hoje."
      : "- Sem contas a receber hoje.";

  const lines: string[] = [
    title,
    "",
    `*Vencem hoje (${params.dueToday.length}):*`,
  ];

  if (params.dueToday.length === 0) {
    lines.push(emptyTodayLine);
  } else {
    for (const item of params.dueToday.slice(0, maxItems)) {
      lines.push(formatItemLine(item, false));
    }
    if (params.dueToday.length > maxItems) {
      const hidden = params.dueToday.slice(maxItems);
      const hiddenCents = hidden.reduce((acc, item) => acc + item.remainingCents, 0);
      lines.push(
        `- +${hidden.length} outra(s) parcela(s) de hoje (${formatBrlFromCents(hiddenCents)})`,
      );
    }
  }
  lines.push(`Subtotal hoje: ${formatBrlFromCents(params.dueTodayTotalCents)}`);

  lines.push("", `*Atrasadas (${params.overdue.length}):*`);
  if (params.overdue.length === 0) {
    lines.push("- Sem atrasadas.");
  } else {
    for (const item of params.overdue.slice(0, maxItems)) {
      lines.push(formatItemLine(item, true));
    }
    if (params.overdue.length > maxItems) {
      const hidden = params.overdue.slice(maxItems);
      const hiddenCents = hidden.reduce((acc, item) => acc + item.remainingCents, 0);
      lines.push(
        `- +${hidden.length} outra(s) parcela(s) atrasada(s) (${formatBrlFromCents(hiddenCents)})`,
      );
    }
  }
  lines.push(`Subtotal atrasadas: ${formatBrlFromCents(params.overdueTotalCents)}`);

  lines.push(
    "",
    `*Total pendente (hoje + atrasadas): ${formatBrlFromCents(params.grandTotalCents)}*`,
  );

  return lines.join("\n");
}

export function buildFinancialAlertDirectionSummary(params: {
  rows: readonly RawFinancialAlertInstallment[];
  direction: FinancialAlertDirection;
  dateKey: string;
  maxItemsPerBlock?: number;
}): FinancialAlertDirectionSummary {
  const classified = classifyFinancialAlertInstallments(
    params.rows,
    params.direction,
    params.dateKey,
  );

  const messageText = composeFinancialAlertMessage({
    direction: params.direction,
    dateKey: params.dateKey,
    dueToday: classified.dueToday,
    overdue: classified.overdue,
    dueTodayTotalCents: classified.dueTodayTotalCents,
    overdueTotalCents: classified.overdueTotalCents,
    grandTotalCents: classified.grandTotalCents,
    maxItemsPerBlock: params.maxItemsPerBlock,
  });

  return {
    direction: params.direction,
    dateKey: params.dateKey,
    dueToday: classified.dueToday,
    overdue: classified.overdue,
    dueTodayCount: classified.dueToday.length,
    overdueCount: classified.overdue.length,
    dueTodayTotalCents: classified.dueTodayTotalCents,
    overdueTotalCents: classified.overdueTotalCents,
    grandTotalCents: classified.grandTotalCents,
    messageText,
  };
}

export async function sha256HexString(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

