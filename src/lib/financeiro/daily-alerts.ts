import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import type { ServerSessionContext } from "@/lib/auth/server-context";
import { AppError } from "@/lib/errors/app-error";
import { maskWhatsappPhone, normalizeWhatsappPhone } from "@/lib/whatsapp-agent/phone";
import type {
  AccountDirection,
  AccountStoredStatus,
  FinancialAccountView,
  FinancialAlertAuditLogView,
  FinancialAlertDirectionPreview,
  FinancialAlertOutboxLogView,
  FinancialAlertOutboxStatus,
  FinancialAlertPreviewItem,
  FinancialAlertRecipientView,
  FinancialAlertsTabData,
  InstallmentKind,
} from "@/lib/financeiro/types";

export const FINANCIAL_ALERT_ENTITY_TYPE = "financial_daily_alert";
export const FINANCIAL_ALERT_EVENT_TYPES: Record<AccountDirection, string> = {
  payable: "financial_payables_0700",
  receivable: "financial_receivables_0700",
};
export const FINANCIAL_ALERT_MAX_ATTEMPTS = 3;

const SAO_PAULO_TZ = "America/Sao_Paulo";
const SAO_PAULO_OFFSET = "-03:00";

export interface RawFinancialAlertInstallment {
  installmentId: string;
  accountId: string;
  direction: AccountDirection;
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

export interface ClassifiedInstallmentInternal extends FinancialAlertPreviewItem {
  amountCents: number;
  settledCents: number;
  remainingCents: number;
}

export interface RecipientEligibilityCandidate {
  authorizationId: string;
  userId: string;
  userName: string;
  userRole: string;
  userStatus: string;
  label: string;
  phoneE164: string;
  authIsActive: boolean;
  receivesFinancialAlerts: boolean;
  hasFinanceiroView: boolean;
  whatsappNotificationsEnabled: boolean;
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

export function getSaoPauloDateKeyFromInstant(now: Date = new Date()): string {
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

export function fromCents(cents: number): number {
  return Number((cents / 100).toFixed(2));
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

export function formatAlertInstallmentLabel(
  kind: InstallmentKind,
  installmentNo: number,
  totalParcelasCount: number,
): string {
  if (kind === "entrada") return "Entrada";
  if (totalParcelasCount <= 1) return "Parcela única";
  return `Parcela ${installmentNo}/${totalParcelasCount}`;
}

export function buildFinancialAlertDedupeKey(params: {
  direction: AccountDirection;
  userId: string;
  dateKey: string;
}): string {
  return `financial_alert:${params.direction}:${params.userId}:${params.dateKey}`;
}

export function classifyFinancialAlertInstallments(
  rows: readonly RawFinancialAlertInstallment[],
  direction: AccountDirection,
  todayDateKey: string,
): {
  dueToday: ClassifiedInstallmentInternal[];
  overdue: ClassifiedInstallmentInternal[];
  dueTodayTotalCents: number;
  overdueTotalCents: number;
  grandTotalCents: number;
} {
  const dueToday: ClassifiedInstallmentInternal[] = [];
  const overdue: ClassifiedInstallmentInternal[] = [];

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

    const item: ClassifiedInstallmentInternal = {
      installmentId: row.installmentId,
      accountId: row.accountId,
      direction,
      counterpartyName:
        row.counterpartyName.trim() ||
        (direction === "payable" ? "Fornecedor" : "Cliente"),
      description: row.description.trim() || "Lançamento financeiro",
      sourceOrderCode: row.sourceOrderCode,
      installmentNo: row.installmentNo,
      totalInstallments: Math.max(1, row.totalInstallments),
      kind: row.kind,
      installmentLabel: formatAlertInstallmentLabel(
        row.kind,
        row.installmentNo,
        Math.max(1, row.totalInstallments),
      ),
      dueDate: row.dueDate,
      daysOverdue,
      amount: fromCents(amountCents),
      settledAmount: fromCents(settledCents),
      remainingAmount: fromCents(remainingCents),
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

function formatMessageItemLine(
  item: ClassifiedInstallmentInternal,
  includeOverdueDate: boolean,
): string {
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
  direction: AccountDirection;
  dateKey: string;
  dueToday: ClassifiedInstallmentInternal[];
  overdue: ClassifiedInstallmentInternal[];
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
      lines.push(formatMessageItemLine(item, false));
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
      lines.push(formatMessageItemLine(item, true));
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

export function buildFinancialAlertDirectionPreview(params: {
  rows: readonly RawFinancialAlertInstallment[];
  direction: AccountDirection;
  dateKey: string;
  maxItemsPerBlock?: number;
}): FinancialAlertDirectionPreview {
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

  const stripInternal = (
    item: ClassifiedInstallmentInternal,
  ): FinancialAlertPreviewItem => ({
    installmentId: item.installmentId,
    accountId: item.accountId,
    direction: item.direction,
    counterpartyName: item.counterpartyName,
    description: item.description,
    sourceOrderCode: item.sourceOrderCode,
    installmentNo: item.installmentNo,
    totalInstallments: item.totalInstallments,
    kind: item.kind,
    installmentLabel: item.installmentLabel,
    dueDate: item.dueDate,
    daysOverdue: item.daysOverdue,
    amount: item.amount,
    settledAmount: item.settledAmount,
    remainingAmount: item.remainingAmount,
    isPartial: item.isPartial,
  });

  return {
    direction: params.direction,
    dateKey: params.dateKey,
    dueTodayCount: classified.dueToday.length,
    overdueCount: classified.overdue.length,
    dueTodayTotal: fromCents(classified.dueTodayTotalCents),
    overdueTotal: fromCents(classified.overdueTotalCents),
    grandTotal: fromCents(classified.grandTotalCents),
    dueToday: classified.dueToday.map(stripInternal),
    overdue: classified.overdue.map(stripInternal),
    messageText,
  };
}

export function accountsViewToAlertRows(
  accounts: readonly FinancialAccountView[],
): RawFinancialAlertInstallment[] {
  const rows: RawFinancialAlertInstallment[] = [];
  for (const account of accounts) {
    if (account.storedStatus !== "aberto" && account.storedStatus !== "parcial") {
      continue;
    }
    const parcelasCount = Math.max(
      1,
      account.installments.filter((inst) => inst.kind === "parcela").length,
    );
    for (const inst of account.installments) {
      rows.push({
        installmentId: inst.id,
        accountId: account.id,
        direction: account.direction,
        counterpartyName: account.counterpartyName,
        description: account.description,
        sourceOrderCode: account.sourceOrderCode,
        installmentNo: inst.installmentNo,
        totalInstallments: parcelasCount,
        kind: inst.kind,
        dueDate: inst.dueDate,
        amount: inst.amount,
        settledAmount: inst.settledAmount,
        installmentStatus: inst.storedStatus,
        accountStatus: account.storedStatus,
      });
    }
  }
  return rows;
}

export function selectEligibleFinancialAlertRecipients(
  candidates: readonly RecipientEligibilityCandidate[],
): Array<RecipientEligibilityCandidate & { normalizedPhoneE164: string }> {
  const dedupedByUser = new Map<
    string,
    RecipientEligibilityCandidate & { normalizedPhoneE164: string }
  >();

  for (const cand of candidates) {
    if (!cand.authIsActive) continue;
    if (!cand.receivesFinancialAlerts) continue;
    if (cand.userStatus !== "active") continue;
    const hasAccess = cand.userRole === "administrador" || cand.hasFinanceiroView;
    if (!hasAccess) continue;
    if (!cand.whatsappNotificationsEnabled) continue;

    const normalized = normalizeWhatsappPhone(cand.phoneE164);
    if (!normalized) continue;

    if (!dedupedByUser.has(cand.userId)) {
      dedupedByUser.set(cand.userId, {
        ...cand,
        normalizedPhoneE164: normalized,
      });
    }
  }

  return Array.from(dedupedByUser.values());
}

export function computeOutboxRetryOutcome(params: {
  currentAttempts: number;
  nowMs: number;
  result: {
    ok: boolean;
    configured: boolean;
    retryable: boolean;
    externalMessageId: string | null;
    error: string | null;
  };
}): {
  status: FinancialAlertOutboxStatus;
  attempts: number;
  nextRetryAt: string | null;
  sentAt: string | null;
  lastError: string | null;
  externalMessageId: string | null;
} {
  if (!params.result.configured) {
    return {
      status: "pending",
      attempts: params.currentAttempts,
      nextRetryAt: null,
      sentAt: null,
      lastError: "Evolution API inativa ou sem credenciais configuradas.",
      externalMessageId: null,
    };
  }

  if (params.result.ok) {
    return {
      status: "sent",
      attempts: params.currentAttempts + 1,
      nextRetryAt: null,
      sentAt: new Date(params.nowMs).toISOString(),
      lastError: null,
      externalMessageId: params.result.externalMessageId,
    };
  }

  const nextAttempts = params.currentAttempts + 1;
  const canRetry = params.result.retryable && nextAttempts < FINANCIAL_ALERT_MAX_ATTEMPTS;
  const delaySeconds = Math.pow(2, nextAttempts) * 60;

  return {
    status: "failed",
    attempts: nextAttempts,
    nextRetryAt: canRetry
      ? new Date(params.nowMs + delaySeconds * 1000).toISOString()
      : null,
    sentAt: null,
    lastError: params.result.error ?? "Falha ao enviar mensagem pela Evolution API.",
    externalMessageId: null,
  };
}

type DbClient = SupabaseClient<Database>;

export async function getFinancialDailyAlertsTabData(
  supabase: DbClient,
  ctx: ServerSessionContext,
  options: {
    payablesAccounts?: FinancialAccountView[];
    receivablesAccounts?: FinancialAccountView[];
    dateKey?: string;
  } = {},
): Promise<FinancialAlertsTabData> {
  const dateKey =
    options.dateKey && isValidIsoDateKey(options.dateKey)
      ? options.dateKey
      : getSaoPauloDateKeyFromInstant();

  let payablesAccounts = options.payablesAccounts;
  let receivablesAccounts = options.receivablesAccounts;
  if (!payablesAccounts || !receivablesAccounts) {
    const { getAccountsTabData } = await import(
      "@/lib/financeiro/accounts-repository"
    );
    const [pTab, rTab] = await Promise.all([
      payablesAccounts
        ? Promise.resolve({ accounts: payablesAccounts })
        : getAccountsTabData(supabase, ctx.organizationId, "payable", {
            status: "pending",
          }),
      receivablesAccounts
        ? Promise.resolve({ accounts: receivablesAccounts })
        : getAccountsTabData(supabase, ctx.organizationId, "receivable", {
            status: "pending",
          }),
    ]);
    payablesAccounts = pTab.accounts;
    receivablesAccounts = rTab.accounts;
  }

  const alertRows = [
    ...accountsViewToAlertRows(payablesAccounts),
    ...accountsViewToAlertRows(receivablesAccounts),
  ];

  const payablesPreview = buildFinancialAlertDirectionPreview({
    rows: alertRows,
    direction: "payable",
    dateKey,
  });
  const receivablesPreview = buildFinancialAlertDirectionPreview({
    rows: alertRows,
    direction: "receivable",
    dateKey,
  });

  const isAdmin = ctx.role === "administrador";

  const [recipientsRes, outboxRes, auditRes, evoRes] = await Promise.all([
    supabase.rpc("get_financial_alert_recipients_status"),
    supabase
      .from("notification_outbox")
      .select(
        "id, event_type, recipient_user_id, recipient_name, recipient_phone, status, attempts, last_error, external_message_id, scheduled_for, next_retry_at, sent_at, created_at, metadata",
      )
      .eq("organization_id", ctx.organizationId)
      .eq("entity_type", FINANCIAL_ALERT_ENTITY_TYPE)
      .order("created_at", { ascending: false })
      .limit(30),
    isAdmin
      ? supabase
          .from("audit_events")
          .select("id, action, created_at, metadata_sanitized")
          .eq("organization_id", ctx.organizationId)
          .in("action", [
            "financial_alerts.cron_executed",
            "financial_alerts.manual_dispatched",
            "financial_alerts.retry_executed",
          ])
          .order("created_at", { ascending: false })
          .limit(15)
      : Promise.resolve({
          data: [] as Array<{
            id: string;
            action: string;
            created_at: string;
            metadata_sanitized: Record<string, unknown>;
          }>,
          error: null,
        }),
    isAdmin
      ? supabase
          .from("evolution_settings")
          .select("is_active")
          .eq("organization_id", ctx.organizationId)
          .maybeSingle()
      : Promise.resolve({ data: null as { is_active: boolean } | null, error: null }),
  ]);

  if (recipientsRes.error) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Não foi possível consultar os destinatários autorizados dos alertas financeiros.",
    );
  }
  if (outboxRes.error) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Não foi possível consultar o histórico da fila de alertas financeiros.",
    );
  }

  const recipients: FinancialAlertRecipientView[] = (recipientsRes.data ?? []).map(
    (row) => ({
      authorizationId: row.authorization_id,
      userId: row.user_id,
      userName: row.user_name,
      userRole: row.user_role,
      userStatus: row.user_status,
      label: row.label,
      phoneMasked: row.phone_masked,
      authIsActive: row.auth_is_active,
      receivesFinancialAlerts: row.receives_financial_alerts,
      hasFinanceiroView: row.has_financeiro_view,
      whatsappNotificationsEnabled: row.whatsapp_notifications_enabled,
      isEligible: row.is_eligible,
    }),
  );

  const outboxLogs: FinancialAlertOutboxLogView[] = (outboxRes.data ?? []).map(
    (row) => {
      const meta =
        row.metadata && typeof row.metadata === "object" && !Array.isArray(row.metadata)
          ? (row.metadata as Record<string, unknown>)
          : {};
      const metaDirection = meta.direction;
      const direction: AccountDirection | null =
        metaDirection === "payable" ||
        row.event_type === FINANCIAL_ALERT_EVENT_TYPES.payable
          ? "payable"
          : metaDirection === "receivable" ||
              row.event_type === FINANCIAL_ALERT_EVENT_TYPES.receivable
            ? "receivable"
            : null;

      return {
        id: row.id,
        eventType: row.event_type,
        direction,
        recipientUserId: row.recipient_user_id,
        recipientName: row.recipient_name,
        recipientPhoneMasked: row.recipient_phone
          ? maskWhatsappPhone(row.recipient_phone)
          : null,
        status: row.status as FinancialAlertOutboxStatus,
        attempts: row.attempts,
        maxAttempts: FINANCIAL_ALERT_MAX_ATTEMPTS,
        lastError: row.last_error,
        externalMessageId: row.external_message_id,
        scheduledFor: row.scheduled_for,
        nextRetryAt: row.next_retry_at,
        sentAt: row.sent_at,
        createdAt: row.created_at,
        dateKey: typeof meta.dateKey === "string" ? meta.dateKey : null,
      };
    },
  );

  const auditLogs: FinancialAlertAuditLogView[] = (auditRes.data ?? []).map(
    (row) => {
      const meta =
        row.metadata_sanitized &&
        typeof row.metadata_sanitized === "object" &&
        !Array.isArray(row.metadata_sanitized)
          ? (row.metadata_sanitized as Record<string, unknown>)
          : {};

      return {
        id: row.id,
        action: row.action,
        createdAt: row.created_at,
        dateKey: typeof meta.date_key === "string" ? meta.date_key : null,
        mode: typeof meta.mode === "string" ? meta.mode : null,
        recipientsCount: Number(meta.recipients_count ?? 0),
        queuedPayables: Number(meta.queued_payables ?? 0),
        queuedReceivables: Number(meta.queued_receivables ?? 0),
        deduped: Number(meta.deduped ?? 0),
        sent: Number(meta.sent ?? 0),
        failed: Number(meta.failed ?? 0),
        skippedNotConfigured: Number(meta.skippedNotConfigured ?? meta.skipped_not_configured ?? 0),
      };
    },
  );

  return {
    dateKey,
    timezone: SAO_PAULO_TZ,
    scheduledTimeLabel: "07:00",
    evolutionActive: Boolean(evoRes.data?.is_active),
    canDispatchManual: isAdmin,
    payablesPreview,
    receivablesPreview,
    recipients,
    eligibleRecipientsCount: recipients.filter((r) => r.isEligible).length,
    outboxLogs,
    auditLogs,
  };
}

