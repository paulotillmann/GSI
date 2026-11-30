import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import type { ServerSessionContext } from "@/lib/auth/server-context";
import { hasModulePermission } from "@/lib/auth/guards";
import { APP_TIMEZONE, formatCurrencyBrl } from "@/lib/format/br";
import {
  getSaoPauloDateKey,
  getSaoPauloDayBounds,
  getSaoPauloTimeKey,
  isValidDateKey,
} from "@/lib/agenda/timezone";
import { formatQuoteCode } from "@/lib/comercial/types";
import type {
  DailySummaryAppointmentItem,
  DailySummaryCrmContactItem,
  DailySummaryPersonalReminderItem,
  DailySummaryPreview,
  DailySummaryQuoteItem,
  ReminderSourceType,
} from "@/lib/lembretes/types";

function formatDateKeyBr(dateKey: string): string {
  const [y, m, d] = dateKey.split("-");
  if (!y || !m || !d) return dateKey;
  return `${d}/${m}/${y}`;
}

export function composeDailySummaryMessage(params: {
  dateKey: string;
  ownerName: string;
  appointments: DailySummaryAppointmentItem[];
  crmNextContacts: DailySummaryCrmContactItem[];
  pendingQuotes: DailySummaryQuoteItem[];
  personalReminders: DailySummaryPersonalReminderItem[];
}): string {
  const lines: string[] = [
    `*Resumo diário GSI — ${formatDateKeyBr(params.dateKey)}*`,
    `Bom dia, ${params.ownerName}.`,
    "",
    `Agenda de hoje (${params.appointments.length}):`,
  ];

  if (params.appointments.length === 0) {
    lines.push("- Nenhum compromisso agendado para hoje.");
  } else {
    for (const appt of params.appointments.slice(0, 6)) {
      lines.push(
        `- ${appt.timeLabel} • ${appt.title}${appt.clientName ? ` (${appt.clientName})` : ""}`,
      );
    }
    if (params.appointments.length > 6) {
      lines.push(`- +${params.appointments.length - 6} outro(s) na Agenda.`);
    }
  }

  lines.push("", `Próximos contatos CRM (${params.crmNextContacts.length}):`);
  if (params.crmNextContacts.length === 0) {
    lines.push("- Nenhum retorno pendente até hoje.");
  } else {
    for (const crm of params.crmNextContacts.slice(0, 6)) {
      const tag = crm.isOverdue ? "Atrasado" : "Hoje";
      lines.push(`- [${tag}] ${crm.clientName}: ${crm.summary}`);
    }
    if (params.crmNextContacts.length > 6) {
      lines.push(`- +${params.crmNextContacts.length - 6} outro(s) no CRM.`);
    }
  }

  lines.push("", `Orçamentos aguardando retorno (${params.pendingQuotes.length}):`);
  if (params.pendingQuotes.length === 0) {
    lines.push("- Nenhum orçamento enviado em aberto.");
  } else {
    for (const quote of params.pendingQuotes.slice(0, 6)) {
      const valTag = quote.isExpired
        ? "vencido"
        : `val. ${formatDateKeyBr(quote.validUntil)}`;
      lines.push(
        `- ${quote.documentCode} • ${quote.clientName} (${formatCurrencyBrl(quote.total)}, ${valTag})`,
      );
    }
    if (params.pendingQuotes.length > 6) {
      lines.push(`- +${params.pendingQuotes.length - 6} orçamento(s) em aberto.`);
    }
  }

  lines.push("", `Lembretes pessoais (${params.personalReminders.length}):`);
  if (params.personalReminders.length === 0) {
    lines.push("- Sem lembretes avulsos vencendo hoje.");
  } else {
    for (const rem of params.personalReminders.slice(0, 6)) {
      const tag = rem.isOverdue ? "Atrasado" : getSaoPauloTimeKey(rem.dueAt);
      lines.push(
        `- [${tag}] ${rem.title}${rem.clientName ? ` (${rem.clientName})` : ""}`,
      );
    }
  }

  return lines.join("\n");
}

export async function buildDailySummaryForUser(
  supabase: SupabaseClient<Database>,
  ctx: ServerSessionContext,
  options: {
    dateKey?: string;
    scheduledTime?: string;
  } = {},
): Promise<DailySummaryPreview> {
  const dateKey =
    options.dateKey && isValidDateKey(options.dateKey)
      ? options.dateKey
      : getSaoPauloDateKey();
  const scheduledTime = options.scheduledTime ?? "07:00";
  const bounds = getSaoPauloDayBounds(dateKey);

  // 1. Agenda do dia apenas onde o usuário é criador ou técnico atribuído
  let appointments: DailySummaryAppointmentItem[] = [];
  if (hasModulePermission(ctx, "agenda", "view")) {
    const [assignedRes, createdApptsRes] = await Promise.all([
      supabase
        .from("appointment_assignees")
        .select("appointment_id")
        .eq("organization_id", ctx.organizationId)
        .eq("user_id", ctx.userId),
      supabase
        .from("appointments")
        .select("id")
        .eq("organization_id", ctx.organizationId)
        .eq("creator_id", ctx.userId)
        .eq("status", "scheduled")
        .gte("starts_at", bounds.startIso)
        .lte("starts_at", bounds.endIso),
    ]);

    const candidateIds = Array.from(
      new Set([
        ...(assignedRes.data ?? []).map((r) => r.appointment_id),
        ...(createdApptsRes.data ?? []).map((r) => r.id),
      ]),
    );

    if (candidateIds.length > 0) {
      const { data: dayAppts } = await supabase
        .from("appointments")
        .select("id, title, starts_at, client_id, client_label")
        .eq("organization_id", ctx.organizationId)
        .eq("status", "scheduled")
        .in("id", candidateIds)
        .gte("starts_at", bounds.startIso)
        .lte("starts_at", bounds.endIso)
        .order("starts_at", { ascending: true });

      const clientIds = (dayAppts ?? [])
        .map((a) => a.client_id)
        .filter((id): id is string => Boolean(id));
      const clientMap = new Map<string, string>();
      if (clientIds.length > 0) {
        const { data: labels } = await supabase.rpc(
          "get_lembretes_client_labels",
          { p_client_ids: Array.from(new Set(clientIds)) },
        );
        for (const c of labels ?? []) clientMap.set(c.id, c.display_name);
      }

      appointments = (dayAppts ?? []).map((a) => ({
        id: a.id,
        title: a.title,
        startsAt: a.starts_at,
        timeLabel: getSaoPauloTimeKey(a.starts_at),
        clientName: a.client_id
          ? (clientMap.get(a.client_id) ?? null)
          : (a.client_label ?? null),
      }));
    }
  }

  // 2. Próximos contatos CRM criados pelo usuário até o fim do dia
  let crmNextContacts: DailySummaryCrmContactItem[] = [];
  if (hasModulePermission(ctx, "crm", "view")) {
    const { data: interactions } = await supabase
      .from("client_interactions")
      .select("id, client_id, next_contact_at, description")
      .eq("organization_id", ctx.organizationId)
      .eq("actor_id", ctx.userId)
      .not("next_contact_at", "is", null)
      .lte("next_contact_at", bounds.endIso)
      .order("next_contact_at", { ascending: true })
      .limit(20);

    const rows = interactions ?? [];
    const clientIds = Array.from(new Set(rows.map((r) => r.client_id)));
    const clientMap = new Map<string, string>();
    if (clientIds.length > 0) {
      const { data: labels } = await supabase.rpc(
        "get_lembretes_client_labels",
        { p_client_ids: clientIds },
      );
      for (const c of labels ?? []) clientMap.set(c.id, c.display_name);
    }

    crmNextContacts = rows
      .filter((r) => Boolean(r.next_contact_at))
      .map((r) => {
        const dueDateKey = getSaoPauloDateKey(r.next_contact_at!);
        return {
          interactionId: r.id,
          clientId: r.client_id,
          clientName: clientMap.get(r.client_id) ?? "Cliente",
          nextContactAt: r.next_contact_at!,
          summary: r.description.slice(0, 80),
          isOverdue: dueDateKey < dateKey,
        };
      });
  }

  // 3. Orçamentos enviados em aberto criados pelo próprio usuário
  let pendingQuotes: DailySummaryQuoteItem[] = [];
  if (hasModulePermission(ctx, "orcamentos", "view")) {
    const { data: quotes } = await supabase
      .from("quotes")
      .select("id, sequential_number, client_id, valid_until, total")
      .eq("organization_id", ctx.organizationId)
      .eq("created_by", ctx.userId)
      .eq("status", "enviado")
      .order("valid_until", { ascending: true })
      .limit(20);

    const rows = quotes ?? [];
    const clientIds = Array.from(new Set(rows.map((q) => q.client_id)));
    const clientMap = new Map<string, string>();
    if (clientIds.length > 0) {
      const { data: labels } = await supabase.rpc(
        "get_lembretes_client_labels",
        { p_client_ids: clientIds },
      );
      for (const c of labels ?? []) clientMap.set(c.id, c.display_name);
    }

    pendingQuotes = rows.map((q) => ({
      quoteId: q.id,
      documentCode: formatQuoteCode(q.sequential_number),
      clientName: clientMap.get(q.client_id) ?? "Cliente",
      validUntil: q.valid_until,
      total: Number(q.total),
      isExpired: q.valid_until < dateKey,
    }));
  }

  // 4. Lembretes pessoais manuais ou via agente pendentes até o fim do dia
  const { data: personalRows } = await supabase
    .from("reminders")
    .select("id, title, due_at, source_type, client_id, client_label")
    .eq("organization_id", ctx.organizationId)
    .eq("owner_user_id", ctx.userId)
    .eq("status", "pending")
    .in("source_type", ["manual", "agent_whatsapp"])
    .lte("due_at", bounds.endIso)
    .order("due_at", { ascending: true })
    .limit(20);

  const personalClientIds = (personalRows ?? [])
    .map((r) => r.client_id)
    .filter((id): id is string => Boolean(id));
  const personalClientMap = new Map<string, string>();
  if (personalClientIds.length > 0) {
    const { data: labels } = await supabase.rpc(
      "get_lembretes_client_labels",
      { p_client_ids: Array.from(new Set(personalClientIds)) },
    );
    for (const c of labels ?? []) personalClientMap.set(c.id, c.display_name);
  }

  const personalReminders: DailySummaryPersonalReminderItem[] = (
    personalRows ?? []
  ).map((r) => ({
    id: r.id,
    title: r.title,
    dueAt: r.due_at,
    sourceType: r.source_type as ReminderSourceType,
    clientName: r.client_id
      ? (personalClientMap.get(r.client_id) ?? null)
      : (r.client_label ?? null),
    isOverdue: getSaoPauloDateKey(r.due_at) < dateKey,
  }));

  const formattedMessage = composeDailySummaryMessage({
    dateKey,
    ownerName: ctx.name,
    appointments,
    crmNextContacts,
    pendingQuotes,
    personalReminders,
  });

  const payloadHash = createHash("sha256")
    .update(formattedMessage)
    .digest("hex");

  return {
    dateKey,
    scheduledTime,
    timezone: APP_TIMEZONE,
    ownerUserId: ctx.userId,
    ownerName: ctx.name,
    appointments,
    crmNextContacts,
    pendingQuotes,
    personalReminders,
    formattedMessage,
    payloadHash,
    dedupeKey: `daily_summary:${ctx.userId}:${dateKey}`,
  };
}
