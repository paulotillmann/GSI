import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import {
  authorizeInternalOrAdminRequest,
  normalizeWhatsappPhone,
  sanitizeTechnicalError,
  sendEvolutionText,
  type EvolutionApiVersion,
} from "../_shared/whatsapp-agent.ts";
import {
  buildFinancialAlertDedupeKey,
  buildFinancialAlertDirectionSummary,
  FINANCIAL_ALERT_ENTITY_TYPE,
  FINANCIAL_ALERT_EVENT_TYPES,
  getSaoPaulo0700ScheduledIso,
  getSaoPauloDateKey,
  isValidIsoDateKey,
  sha256HexString,
  type AccountStoredStatus,
  type FinancialAlertDirection,
  type InstallmentKind,
  type RawFinancialAlertInstallment,
} from "../_shared/financial-daily-alerts.ts";

const MAX_ATTEMPTS = 3;

interface DispatchStats {
  processed: number;
  sent: number;
  failed: number;
  skippedNotConfigured: number;
}

function formatOrderCode(num: number | null | undefined): string | null {
  if (!num || !Number.isFinite(num)) return null;
  return `PED-${String(num).padStart(4, "0")}`;
}

async function resolveAdminOrgScope(
  req: Request,
  admin: ReturnType<typeof createClient>,
): Promise<{ actorId: string | null; scopedOrgId: string | null }> {
  const bearer = (req.headers.get("authorization") ?? "")
    .replace(/^Bearer\s+/i, "")
    .trim();
  if (!bearer || bearer.split(".").length !== 3) {
    return { actorId: null, scopedOrgId: null };
  }
  try {
    const { data: userData } = await admin.auth.getUser(bearer);
    const uid = userData?.user?.id ?? null;
    if (!uid) return { actorId: null, scopedOrgId: null };
    const { data: prof } = await admin
      .from("profiles")
      .select("organization_id, role, status")
      .eq("user_id", uid)
      .eq("status", "active")
      .maybeSingle();
    if (prof?.role === "administrador") {
      return { actorId: uid, scopedOrgId: prof.organization_id };
    }
  } catch {
    // Segue sem escopo de usuário (chamada interna/cron)
  }
  return { actorId: null, scopedOrgId: null };
}

async function dispatchFinancialAlertOutboxRows(params: {
  admin: ReturnType<typeof createClient>;
  organizationId?: string;
}): Promise<DispatchStats> {
  const nowIso = new Date().toISOString();
  const staleLockIso = new Date(Date.now() - 5 * 60 * 1000).toISOString();

  let query = params.admin
    .from("notification_outbox")
    .select(
      "id, organization_id, recipient_phone, message_text, attempts, status, scheduled_for, next_retry_at, locked_at",
    )
    .eq("channel", "whatsapp")
    .eq("entity_type", FINANCIAL_ALERT_ENTITY_TYPE)
    .in("status", ["pending", "failed"])
    .lt("attempts", MAX_ATTEMPTS)
    .lte("scheduled_for", nowIso)
    .or(`next_retry_at.is.null,next_retry_at.lte.${nowIso}`)
    .or(`locked_at.is.null,locked_at.lt.${staleLockIso}`)
    .order("scheduled_for", { ascending: true })
    .order("created_at", { ascending: true })
    .limit(50);

  if (params.organizationId) {
    query = query.eq("organization_id", params.organizationId);
  }

  const { data: candidates, error: fetchError } = await query;
  if (fetchError) {
    throw new Error(sanitizeTechnicalError(fetchError.message));
  }

  let sent = 0;
  let failed = 0;
  let skippedNotConfigured = 0;
  const evoCache = new Map<
    string,
    {
      base_url: string;
      instance_name: string;
      api_key: string;
      api_version: EvolutionApiVersion;
      is_active: boolean;
    } | null
  >();

  for (const row of candidates ?? []) {
    if (!row.recipient_phone) {
      await params.admin
        .from("notification_outbox")
        .update({
          status: "skipped_no_phone",
          last_error: "Destinatário sem telefone WhatsApp válido.",
          locked_at: null,
        })
        .eq("id", row.id);
      continue;
    }

    const { data: claimed } = await params.admin
      .from("notification_outbox")
      .update({ locked_at: nowIso })
      .eq("id", row.id)
      .in("status", ["pending", "failed"])
      .or(`locked_at.is.null,locked_at.lt.${staleLockIso}`)
      .select("id")
      .maybeSingle();

    if (!claimed) continue;

    if (!evoCache.has(row.organization_id)) {
      const { data: evo } = await params.admin
        .from("evolution_settings")
        .select("base_url, instance_name, api_key, api_version, is_active")
        .eq("organization_id", row.organization_id)
        .maybeSingle();
      evoCache.set(
        row.organization_id,
        evo
          ? {
              ...evo,
              api_version: evo.api_version === "v1" ? "v1" : "v2",
            }
          : null,
      );
    }

    const evo = evoCache.get(row.organization_id);
    if (!evo || !evo.is_active || !evo.base_url || !evo.instance_name || !evo.api_key) {
      await params.admin
        .from("notification_outbox")
        .update({
          status: "pending",
          last_error: "Evolution API inativa ou sem credenciais configuradas.",
          locked_at: null,
        })
        .eq("id", row.id);
      skippedNotConfigured += 1;
      continue;
    }

    const result = await sendEvolutionText({
      baseUrl: evo.base_url,
      instanceName: evo.instance_name,
      apiKey: evo.api_key,
      apiVersion: evo.api_version,
      isActive: evo.is_active,
      recipientPhoneE164: row.recipient_phone,
      text: row.message_text,
    });

    if (result.ok) {
      await params.admin
        .from("notification_outbox")
        .update({
          status: "sent",
          attempts: row.attempts + 1,
          external_message_id: result.externalMessageId,
          sent_at: new Date().toISOString(),
          last_error: null,
          next_retry_at: null,
          locked_at: null,
        })
        .eq("id", row.id);
      sent += 1;
    } else {
      const nextAttempts = row.attempts + 1;
      const canRetry = result.retryable && nextAttempts < MAX_ATTEMPTS;
      const delaySeconds = Math.pow(2, nextAttempts) * 60;
      const nextRetryIso = canRetry
        ? new Date(Date.now() + delaySeconds * 1000).toISOString()
        : null;

      await params.admin
        .from("notification_outbox")
        .update({
          status: "failed",
          attempts: nextAttempts,
          last_error: sanitizeTechnicalError(result.error),
          next_retry_at: nextRetryIso,
          locked_at: null,
        })
        .eq("id", row.id);
      failed += 1;
    }
  }

  return {
    processed: (candidates ?? []).length,
    sent,
    failed,
    skippedNotConfigured,
  };
}

async function loadOrganizationInstallments(
  admin: ReturnType<typeof createClient>,
  organizationId: string,
  dateKey: string,
): Promise<RawFinancialAlertInstallment[]> {
  const [{ data: payables }, { data: receivables }, { data: installments }] =
    await Promise.all([
      admin
        .from("payables")
        .select("id, supplier_name, description, status")
        .eq("organization_id", organizationId)
        .in("status", ["aberto", "parcial"]),
      admin
        .from("receivables")
        .select("id, client_id, source_order_id, description, status")
        .eq("organization_id", organizationId)
        .in("status", ["aberto", "parcial"]),
      admin
        .from("financial_installments")
        .select(
          "id, direction, payable_id, receivable_id, installment_no, kind, amount, settled_amount, due_date, status",
        )
        .eq("organization_id", organizationId)
        .in("status", ["aberto", "parcial"])
        .lte("due_date", dateKey),
    ]);

  const payableMap = new Map(
    (payables ?? []).map((p) => [p.id as string, p]),
  );
  const receivableMap = new Map(
    (receivables ?? []).map((r) => [r.id as string, r]),
  );

  const clientIds = Array.from(
    new Set(
      (receivables ?? [])
        .map((r) => r.client_id as string | null)
        .filter((id): id is string => Boolean(id)),
    ),
  );
  const orderIds = Array.from(
    new Set(
      (receivables ?? [])
        .map((r) => r.source_order_id as string | null)
        .filter((id): id is string => Boolean(id)),
    ),
  );

  const [clientsRes, ordersRes] = await Promise.all([
    clientIds.length > 0
      ? admin
          .from("clients")
          .select("id, display_name")
          .eq("organization_id", organizationId)
          .in("id", clientIds)
      : Promise.resolve({ data: [] as Array<{ id: string; display_name: string }> }),
    orderIds.length > 0
      ? admin
          .from("orders")
          .select("id, sequential_number")
          .eq("organization_id", organizationId)
          .in("id", orderIds)
      : Promise.resolve({ data: [] as Array<{ id: string; sequential_number: number }> }),
  ]);

  const clientMap = new Map(
    (clientsRes.data ?? []).map((c) => [c.id as string, c.display_name as string]),
  );
  const orderMap = new Map(
    (ordersRes.data ?? []).map((o) => [
      o.id as string,
      formatOrderCode(o.sequential_number),
    ]),
  );

  // Conta quantas parcelas não-entrada cada conta possui para exibir "Parcela X/Y"
  const accountParcelaCounts = new Map<string, number>();
  const allRelevantAccountIds = Array.from(
    new Set(
      (installments ?? [])
        .map((inst) => (inst.payable_id ?? inst.receivable_id) as string | null)
        .filter((id): id is string => Boolean(id)),
    ),
  );

  if (allRelevantAccountIds.length > 0) {
    const { data: allAccountInstallments } = await admin
      .from("financial_installments")
      .select("payable_id, receivable_id, kind")
      .eq("organization_id", organizationId)
      .eq("kind", "parcela");

    for (const row of allAccountInstallments ?? []) {
      const parentId = (row.payable_id ?? row.receivable_id) as string | null;
      if (!parentId) continue;
      accountParcelaCounts.set(parentId, (accountParcelaCounts.get(parentId) ?? 0) + 1);
    }
  }

  const rows: RawFinancialAlertInstallment[] = [];
  for (const inst of installments ?? []) {
    const direction = inst.direction as FinancialAlertDirection;
    if (direction === "payable") {
      const parent = inst.payable_id ? payableMap.get(inst.payable_id) : undefined;
      if (!parent) continue;
      rows.push({
        installmentId: inst.id,
        accountId: parent.id,
        direction: "payable",
        counterpartyName: parent.supplier_name,
        description: parent.description,
        sourceOrderCode: null,
        installmentNo: inst.installment_no,
        totalInstallments: accountParcelaCounts.get(parent.id) ?? 1,
        kind: inst.kind as InstallmentKind,
        dueDate: inst.due_date,
        amount: inst.amount,
        settledAmount: inst.settled_amount,
        installmentStatus: inst.status as AccountStoredStatus,
        accountStatus: parent.status as AccountStoredStatus,
      });
    } else if (direction === "receivable") {
      const parent = inst.receivable_id ? receivableMap.get(inst.receivable_id) : undefined;
      if (!parent) continue;
      rows.push({
        installmentId: inst.id,
        accountId: parent.id,
        direction: "receivable",
        counterpartyName: clientMap.get(parent.client_id) ?? "Cliente",
        description: parent.description,
        sourceOrderCode: parent.source_order_id
          ? (orderMap.get(parent.source_order_id) ?? null)
          : null,
        installmentNo: inst.installment_no,
        totalInstallments: accountParcelaCounts.get(parent.id) ?? 1,
        kind: inst.kind as InstallmentKind,
        dueDate: inst.due_date,
        amount: inst.amount,
        settledAmount: inst.settled_amount,
        installmentStatus: inst.status as AccountStoredStatus,
        accountStatus: parent.status as AccountStoredStatus,
      });
    }
  }

  return rows;
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") {
    return new Response(
      JSON.stringify({ ok: false, error: "Método não permitido." }),
      { status: 405, headers: { "Content-Type": "application/json" } },
    );
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!supabaseUrl || !serviceRoleKey) {
    return new Response(
      JSON.stringify({ ok: false, error: "Ambiente Supabase incompleto." }),
      { status: 500, headers: { "Content-Type": "application/json" } },
    );
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  });

  const authorized = await authorizeInternalOrAdminRequest({
    req,
    supabaseUrl,
    serviceRoleKey,
    extraSecrets: [
      Deno.env.get("DAILY_FINANCIAL_ALERTS_CRON_SECRET") ?? "",
      Deno.env.get("DAILY_REMINDERS_CRON_SECRET") ?? "",
    ],
    adminClient: admin as unknown as Parameters<
      typeof authorizeInternalOrAdminRequest
    >[0]["adminClient"],
  });

  if (!authorized) {
    return new Response(
      JSON.stringify({ ok: false, error: "Não autorizado." }),
      { status: 401, headers: { "Content-Type": "application/json" } },
    );
  }

  const body = (await req.json().catch(() => ({}))) as {
    mode?: "daily" | "retry_only";
    organizationId?: string;
    dateKey?: string;
    enqueueOnly?: boolean;
    dryRun?: boolean;
    trigger?: string;
  };

  const mode = body.mode === "retry_only" ? "retry_only" : "daily";
  const enqueueOnly = Boolean(body.enqueueOnly);
  const dryRun = Boolean(body.dryRun);
  const dateKey =
    typeof body.dateKey === "string" && isValidIsoDateKey(body.dateKey.trim())
      ? body.dateKey.trim()
      : getSaoPauloDateKey();

  const { actorId, scopedOrgId } = await resolveAdminOrgScope(req, admin);
  const effectiveOrgId =
    scopedOrgId ??
    (typeof body.organizationId === "string" && body.organizationId.trim()
      ? body.organizationId.trim()
      : undefined);

  try {
    if (mode === "retry_only") {
      const stats = await dispatchFinancialAlertOutboxRows({
        admin,
        organizationId: effectiveOrgId,
      });

      if (effectiveOrgId && stats.processed > 0) {
        await admin.from("audit_events").insert({
          organization_id: effectiveOrgId,
          actor_id: actorId,
          action: "financial_alerts.retry_executed",
          entity_type: "notification_outbox",
          entity_id: effectiveOrgId,
          metadata_sanitized: {
            mode,
            date_key: dateKey,
            trigger: body.trigger ?? "manual",
            ...stats,
          },
        });
      }

      return new Response(
        JSON.stringify({
          ok: true,
          mode,
          dateKey,
          queuedPayables: 0,
          queuedReceivables: 0,
          deduped: 0,
          ...stats,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }

    // Modo daily: compila e enfileira 2 mensagens separadas por destinatário autorizado
    let orgsQuery = admin.from("organizations").select("id, name");
    if (effectiveOrgId) {
      orgsQuery = orgsQuery.eq("id", effectiveOrgId);
    }
    const { data: orgs, error: orgErr } = await orgsQuery;
    if (orgErr) {
      throw new Error(sanitizeTechnicalError(orgErr.message));
    }

    let queuedPayables = 0;
    let queuedReceivables = 0;
    let deduped = 0;
    let totalRecipients = 0;
    const previews: Array<{
      organizationId: string;
      payablesDueToday: number;
      payablesOverdue: number;
      receivablesDueToday: number;
      receivablesOverdue: number;
    }> = [];

    for (const org of orgs ?? []) {
      const [{ data: authRows }, { data: profiles }, { data: evo }] =
        await Promise.all([
          admin
            .from("whatsapp_agent_authorizations")
            .select("id, user_id, phone_e164, label, is_active, receives_financial_alerts")
            .eq("organization_id", org.id)
            .eq("is_active", true)
            .eq("receives_financial_alerts", true),
          admin
            .from("profiles")
            .select("user_id, name, role, status")
            .eq("organization_id", org.id)
            .eq("status", "active"),
          admin
            .from("evolution_settings")
            .select("is_active, base_url, instance_name, api_key")
            .eq("organization_id", org.id)
            .maybeSingle(),
        ]);

      const activeProfileById = new Map(
        (profiles ?? []).map((p) => [p.user_id as string, p]),
      );
      const candidateUserIds = Array.from(
        new Set((authRows ?? []).map((a) => a.user_id as string)),
      );

      if (candidateUserIds.length === 0) continue;

      const [{ data: perms }, { data: prefs }] = await Promise.all([
        admin
          .from("module_permissions")
          .select("user_id, can_view")
          .eq("organization_id", org.id)
          .eq("module_key", "financeiro")
          .in("user_id", candidateUserIds),
        admin
          .from("notification_preferences")
          .select("user_id, whatsapp_notifications_enabled")
          .eq("organization_id", org.id)
          .in("user_id", candidateUserIds),
      ]);

      const canViewFinSet = new Set(
        (perms ?? []).filter((p) => p.can_view).map((p) => p.user_id as string),
      );
      const whatsappDisabledSet = new Set(
        (prefs ?? [])
          .filter((p) => p.whatsapp_notifications_enabled === false)
          .map((p) => p.user_id as string),
      );

      // Deduplica por user_id caso exista mais de uma autorização para o mesmo usuário
      const eligibleByUser = new Map<
        string,
        { userId: string; name: string; phoneE164: string }
      >();

      for (const authRow of authRows ?? []) {
        const prof = activeProfileById.get(authRow.user_id);
        if (!prof) continue;
        const hasFinanceiroView =
          prof.role === "administrador" || canViewFinSet.has(prof.user_id);
        if (!hasFinanceiroView) continue;
        if (whatsappDisabledSet.has(prof.user_id)) continue;

        const phoneE164 = normalizeWhatsappPhone(authRow.phone_e164);
        if (!phoneE164) continue;

        if (!eligibleByUser.has(prof.user_id)) {
          eligibleByUser.set(prof.user_id, {
            userId: prof.user_id,
            name: prof.name,
            phoneE164,
          });
        }
      }

      if (eligibleByUser.size === 0) continue;

      const rawRows = await loadOrganizationInstallments(admin, org.id, dateKey);
      const payableSummary = buildFinancialAlertDirectionSummary({
        rows: rawRows,
        direction: "payable",
        dateKey,
      });
      const receivableSummary = buildFinancialAlertDirectionSummary({
        rows: rawRows,
        direction: "receivable",
        dateKey,
      });

      previews.push({
        organizationId: org.id,
        payablesDueToday: payableSummary.dueTodayCount,
        payablesOverdue: payableSummary.overdueCount,
        receivablesDueToday: receivableSummary.dueTodayCount,
        receivablesOverdue: receivableSummary.overdueCount,
      });

      if (dryRun) {
        totalRecipients += eligibleByUser.size;
        continue;
      }

      const evoConfigured = Boolean(
        evo?.is_active && evo?.base_url && evo?.instance_name && evo?.api_key,
      );
      const scheduledIso = getSaoPaulo0700ScheduledIso(dateKey);
      // Garante disparo imediato se acionado após 07:00 BRT ou no mesmo dia cron
      const effectiveScheduledFor =
        new Date(scheduledIso).getTime() > Date.now() && body.trigger !== "manual"
          ? scheduledIso
          : new Date().toISOString();

      let orgQueuedPayables = 0;
      let orgQueuedReceivables = 0;
      let orgDeduped = 0;

      for (const recipient of eligibleByUser.values()) {
        totalRecipients += 1;

        for (const summary of [payableSummary, receivableSummary] as const) {
          const dedupeKey = buildFinancialAlertDedupeKey({
            direction: summary.direction,
            userId: recipient.userId,
            dateKey,
          });
          const payloadHash = await sha256HexString(summary.messageText);

          const { data: insertedRows, error: insertErr } = await admin
            .from("notification_outbox")
            .upsert(
              {
                organization_id: org.id,
                channel: "whatsapp",
                event_type: FINANCIAL_ALERT_EVENT_TYPES[summary.direction],
                entity_type: FINANCIAL_ALERT_ENTITY_TYPE,
                entity_id: recipient.userId,
                recipient_user_id: recipient.userId,
                recipient_phone: recipient.phoneE164,
                recipient_name: recipient.name,
                dedupe_key: dedupeKey,
                payload_hash: payloadHash,
                message_text: summary.messageText,
                metadata: {
                  dateKey,
                  direction: summary.direction,
                  dueTodayCount: summary.dueTodayCount,
                  overdueCount: summary.overdueCount,
                  dueTodayTotalCents: summary.dueTodayTotalCents,
                  overdueTotalCents: summary.overdueTotalCents,
                  grandTotalCents: summary.grandTotalCents,
                  timezone: "America/Sao_Paulo",
                },
                status: "pending",
                last_error: evoConfigured
                  ? null
                  : "Evolution API inativa ou sem credenciais configuradas.",
                scheduled_for: effectiveScheduledFor,
                created_by: actorId,
              },
              { onConflict: "organization_id,dedupe_key", ignoreDuplicates: true },
            )
            .select("id");

          if (insertErr) {
            throw new Error(sanitizeTechnicalError(insertErr.message));
          }

          if ((insertedRows ?? []).length > 0) {
            if (summary.direction === "payable") {
              queuedPayables += 1;
              orgQueuedPayables += 1;
            } else {
              queuedReceivables += 1;
              orgQueuedReceivables += 1;
            }
          } else {
            deduped += 1;
            orgDeduped += 1;
          }
        }
      }

      const dispatchStats = enqueueOnly
        ? { processed: 0, sent: 0, failed: 0, skippedNotConfigured: 0 }
        : await dispatchFinancialAlertOutboxRows({
            admin,
            organizationId: org.id,
          });

      await admin.from("audit_events").insert({
        organization_id: org.id,
        actor_id: actorId,
        action:
          body.trigger === "manual"
            ? "financial_alerts.manual_dispatched"
            : "financial_alerts.cron_executed",
        entity_type: "notification_outbox",
        entity_id: org.id,
        metadata_sanitized: {
          mode,
          date_key: dateKey,
          enqueue_only: enqueueOnly,
          recipients_count: eligibleByUser.size,
          queued_payables: orgQueuedPayables,
          queued_receivables: orgQueuedReceivables,
          deduped: orgDeduped,
          ...dispatchStats,
        },
      });
    }

    const totalDispatch: DispatchStats =
      dryRun || enqueueOnly
        ? { processed: 0, sent: 0, failed: 0, skippedNotConfigured: 0 }
        : {
            processed: queuedPayables + queuedReceivables,
            sent: 0,
            failed: 0,
            skippedNotConfigured: 0,
          };

    // Recalcula resumo real dos envios do dia via query agregada quando não dryRun
    if (!dryRun && !enqueueOnly) {
      let summaryQuery = admin
        .from("notification_outbox")
        .select("status")
        .eq("entity_type", FINANCIAL_ALERT_ENTITY_TYPE)
        .contains("metadata", { dateKey });
      if (effectiveOrgId) {
        summaryQuery = summaryQuery.eq("organization_id", effectiveOrgId);
      }
      const { data: todayRows } = await summaryQuery;
      totalDispatch.processed = (todayRows ?? []).length;
      totalDispatch.sent = (todayRows ?? []).filter((r) => r.status === "sent").length;
      totalDispatch.failed = (todayRows ?? []).filter((r) => r.status === "failed").length;
      totalDispatch.skippedNotConfigured = (todayRows ?? []).filter(
        (r) => r.status === "pending",
      ).length;
    }

    return new Response(
      JSON.stringify({
        ok: true,
        mode,
        dryRun,
        dateKey,
        totalRecipients,
        queuedPayables,
        queuedReceivables,
        deduped,
        previews,
        ...totalDispatch,
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ ok: false, error: sanitizeTechnicalError(err) }),
      { status: 500, headers: { "Content-Type": "application/json" } },
    );
  }
});

