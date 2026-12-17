import crypto from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/types/database";
import { AppError } from "@/lib/errors/app-error";
import { isValidUuid } from "@/lib/crm/types";
import { listFinancialCategories } from "@/lib/financeiro/repository";
import {
  FINANCIAL_RECEIPTS_BUCKET,
  type AccountDirection,
  type AccountEffectiveStatus,
  type AccountsListFilter,
  type AccountsSummaryView,
  type AccountsTabData,
  type AllowedReceiptContentType,
  type FinancialAccountView,
  type FinancialInstallmentView,
  type FinanceiroActiveClientOption,
  type FinanceiroBadgeCounts,
  type PayableAttachmentView,
  type SettlementView,
} from "@/lib/financeiro/types";
import {
  FinanceiroValidationError,
  computeEffectiveAccountStatus,
  computeEffectiveInstallmentStatus,
  getCurrentSaoPauloDateKey,
  getCurrentSaoPauloMonthKey,
  getSaoPauloDateKeyFromIso,
  isValidMonthKey,
  validateAttachmentFileMetadata,
  type ValidatedPayableCreateInput,
  type ValidatedReceivableCreateInput,
  type ValidatedSettleInstallmentInput,
} from "@/lib/financeiro/validators";

type DbClient = SupabaseClient<Database>;
type PayableRow = Database["public"]["Tables"]["payables"]["Row"];
type ReceivableRow = Database["public"]["Tables"]["receivables"]["Row"];
type InstallmentRow =
  Database["public"]["Tables"]["financial_installments"]["Row"];
type SettlementRow = Database["public"]["Tables"]["settlements"]["Row"];
type PayableAttachmentRow =
  Database["public"]["Tables"]["payable_attachments"]["Row"];

function toCents(val: number | string): number {
  const num = typeof val === "string" ? Number(val) : val;
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100);
}

function fromCents(cents: number): number {
  return Number((cents / 100).toFixed(2));
}

function mapRpcAccountsError(error: {
  code?: string;
  message?: string;
}): AppError {
  const msg = error.message ?? "";
  if (msg.includes("SETTLEMENT_EXCEEDS_BALANCE")) {
    return new FinanceiroValidationError({
      amount: "O valor da baixa não pode ultrapassar o saldo pendente da parcela.",
    });
  }
  if (msg.includes("INVALID_SETTLEMENT_AMOUNT")) {
    return new FinanceiroValidationError({
      amount: "Informe um valor de baixa maior que zero.",
    });
  }
  if (msg.includes("INSTALLMENT_ALREADY_SETTLED")) {
    return new AppError("CONFLICT", "Esta parcela já foi totalmente quitada.");
  }
  if (msg.includes("INSTALLMENT_CANCELLED") || msg.includes("ACCOUNT_CANCELLED")) {
    return new AppError(
      "CONFLICT",
      "Não é possível baixar parcelas de uma conta cancelada.",
    );
  }
  if (msg.includes("SETTLEMENT_ALREADY_REVERSED")) {
    return new AppError("CONFLICT", "Esta baixa já foi estornada.");
  }
  if (msg.includes("ACCOUNT_ALREADY_CANCELLED")) {
    return new AppError("CONFLICT", "Esta conta já foi cancelada.");
  }
  if (msg.includes("ACCOUNT_PARTIAL_CANNOT_CANCEL")) {
    return new AppError(
      "CONFLICT",
      "Contas com pagamento parcial não podem ser canceladas diretamente. Estorne as baixas parciais ou quite a conta antes.",
    );
  }
  if (msg.includes("ACCOUNT_HAS_ACTIVE_SETTLEMENTS") || msg.includes("ACCOUNT_HAS_SETTLEMENTS")) {
    return new AppError(
      "CONFLICT",
      "Esta conta já possui baixa registrada e não pode mais ser editada ou cancelada.",
    );
  }
  if (msg.includes("ORDER_CLIENT_LOCKED")) {
    return new FinanceiroValidationError({
      clientId:
        "Contas a receber originadas de Pedido não permitem alterar o cliente.",
    });
  }
  if (msg.includes("ORDER_TOTAL_LOCKED")) {
    return new FinanceiroValidationError({
      installments:
        "A soma das parcelas deve manter exatamente o valor total do Pedido vinculado.",
    });
  }
  if (msg.includes("INVALID_SUPPLIER")) {
    return new FinanceiroValidationError({
      supplierName: "Informe o fornecedor (mínimo 2 caracteres).",
    });
  }
  if (msg.includes("INVALID_DESCRIPTION")) {
    return new FinanceiroValidationError({
      description: "Informe a descrição (mínimo 2 caracteres).",
    });
  }
  if (msg.includes("INVALID_PAYABLE_CATEGORY")) {
    return new FinanceiroValidationError({
      categoryId: "Selecione uma categoria ativa do tipo Despesa.",
    });
  }
  if (msg.includes("INVALID_RECEIVABLE_CATEGORY")) {
    return new FinanceiroValidationError({
      categoryId: "Selecione uma categoria ativa do tipo Receita.",
    });
  }
  if (msg.includes("INACTIVE_CATEGORY")) {
    return new FinanceiroValidationError({
      categoryId: "A categoria selecionada está inativa.",
    });
  }
  if (msg.includes("CLIENT_NOT_FOUND")) {
    return new FinanceiroValidationError({
      clientId: "Cliente não encontrado na organização.",
    });
  }
  if (msg.includes("REASON_REQUIRED")) {
    return new FinanceiroValidationError({
      reason: "Informe o motivo para rastreabilidade (mínimo 3 caracteres).",
    });
  }
  if (
    msg.includes("INSTALLMENT_NOT_FOUND") ||
    msg.includes("SETTLEMENT_NOT_FOUND") ||
    msg.includes("ACCOUNT_NOT_FOUND") ||
    error.code === "P0002"
  ) {
    return new AppError("NOT_FOUND", "Registro financeiro não encontrado.");
  }
  if (error.code === "42501") {
    return new AppError("FORBIDDEN");
  }
  if (error.code === "22023" || error.code === "23514") {
    return new AppError(
      "VALIDATION_ERROR",
      "Verifique os valores e datas informados.",
    );
  }
  return new AppError(
    "INTERNAL_ERROR",
    "Não foi possível concluir a operação financeira.",
  );
}

function formatInstallmentLabel(
  kind: "entrada" | "parcela",
  installmentNo: number,
  totalParcelasCount: number,
): string {
  if (kind === "entrada") return "Entrada";
  if (totalParcelasCount <= 1) return "Parcela única";
  return `Parcela ${installmentNo}/${totalParcelasCount}`;
}

function mapPayableAttachmentRow(
  row: PayableAttachmentRow,
): PayableAttachmentView {
  return {
    id: row.id,
    payableId: row.payable_id,
    fileName: row.file_name,
    contentType: row.content_type as AllowedReceiptContentType,
    fileSizeBytes: Number(row.file_size_bytes ?? 0),
    createdAt: row.created_at,
  };
}

function formatOrderCode(seq: number): string {
  return `PED-${String(seq).padStart(4, "0")}`;
}

export async function getPayableReceivableBadgeCounts(
  supabase: DbClient,
  organizationId: string,
  todayDateKey: string = getCurrentSaoPauloDateKey(),
): Promise<FinanceiroBadgeCounts> {
  const { data, error } = await supabase
    .from("financial_installments")
    .select("direction, payable_id, receivable_id, status, due_date, amount, settled_amount")
    .eq("organization_id", organizationId)
    .in("status", ["aberto", "parcial"]);

  if (error || !data) {
    return {
      payablesPending: 0,
      payablesOverdue: 0,
      receivablesPending: 0,
      receivablesOverdue: 0,
    };
  }

  const payableIds = new Set<string>();
  const receivableIds = new Set<string>();
  let payablesOverdue = 0;
  let receivablesOverdue = 0;

  for (const row of data) {
    const remaining = toCents(row.amount) - toCents(row.settled_amount);
    if (remaining <= 0) continue;
    const isOverdue = row.due_date < todayDateKey;

    if (row.direction === "payable") {
      if (row.payable_id) payableIds.add(row.payable_id);
      if (isOverdue) payablesOverdue += 1;
    } else {
      if (row.receivable_id) receivableIds.add(row.receivable_id);
      if (isOverdue) receivablesOverdue += 1;
    }
  }

  return {
    payablesPending: payableIds.size,
    payablesOverdue,
    receivablesPending: receivableIds.size,
    receivablesOverdue,
  };
}

export function computeAccountsSummary(
  accounts: readonly FinancialAccountView[],
  todayDateKey: string,
  monthKey: string,
): AccountsSummaryView {
  let pendingCents = 0;
  let overdueCents = 0;
  let dueTodayCents = 0;
  let settledMonthCents = 0;
  let openAccountsCount = 0;
  let overdueInstallmentsCount = 0;
  let dueTodayInstallmentsCount = 0;
  let partialAccountsCount = 0;

  for (const acc of accounts) {
    if (acc.effectiveStatus !== "cancelado" && acc.effectiveStatus !== "quitado") {
      openAccountsCount += 1;
    }
    if (acc.storedStatus === "parcial") {
      partialAccountsCount += 1;
    }

    for (const inst of acc.installments) {
      if (inst.storedStatus !== "cancelado") {
        const remCents = toCents(inst.remainingAmount);
        pendingCents += remCents;
        if (inst.isOverdue && remCents > 0) {
          overdueCents += remCents;
          overdueInstallmentsCount += 1;
        }
        if (inst.isDueToday && remCents > 0) {
          dueTodayCents += remCents;
          dueTodayInstallmentsCount += 1;
        }
      }

      for (const s of inst.settlements) {
        if (!s.reversedAt && s.settledDateKey.startsWith(`${monthKey}-`)) {
          settledMonthCents += toCents(s.amount);
        }
      }
    }
  }

  return {
    pendingTotal: fromCents(pendingCents),
    overdueTotal: fromCents(overdueCents),
    dueTodayTotal: fromCents(dueTodayCents),
    settledThisMonthTotal: fromCents(settledMonthCents),
    openAccountsCount,
    overdueInstallmentsCount,
    dueTodayInstallmentsCount,
    partialAccountsCount,
  };
}

export function filterAccountsByDueMonth(
  accounts: readonly FinancialAccountView[],
  monthFilter: string,
): FinancialAccountView[] {
  if (!monthFilter || monthFilter === "all" || !isValidMonthKey(monthFilter)) {
    return [...accounts];
  }
  const prefix = `${monthFilter}-`;
  return accounts.filter((acc) =>
    acc.installments.some(
      (inst) =>
        inst.dueDate.startsWith(prefix) &&
        (acc.storedStatus === "cancelado" || inst.storedStatus !== "cancelado"),
    ),
  );
}

export async function getAccountsTabData(
  supabase: DbClient,
  organizationId: string,
  direction: AccountDirection,
  filter: AccountsListFilter = {},
): Promise<AccountsTabData> {
  const todayDateKey = getCurrentSaoPauloDateKey();
  const currentMonthKey = getCurrentSaoPauloMonthKey();
  const rawMonth = filter.month?.trim();
  const monthFilter =
    rawMonth && isValidMonthKey(rawMonth) ? rawMonth : "all";
  const summaryMonthKey =
    monthFilter === "all" ? currentMonthKey : monthFilter;

  const [
    categories,
    accountsRes,
    installmentsRes,
    settlementsRes,
    attachmentsRes,
    clientsRes,
  ] = await Promise.all([
    listFinancialCategories(supabase, organizationId),
    direction === "payable"
      ? supabase
          .from("payables")
          .select("*")
          .eq("organization_id", organizationId)
          .order("created_at", { ascending: false })
      : supabase
          .from("receivables")
          .select("*")
          .eq("organization_id", organizationId)
          .order("created_at", { ascending: false }),
    supabase
      .from("financial_installments")
      .select("*")
      .eq("organization_id", organizationId)
      .eq("direction", direction)
      .order("due_date", { ascending: true })
      .order("installment_no", { ascending: true }),
    supabase
      .from("settlements")
      .select("*")
      .eq("organization_id", organizationId)
      .order("settled_at", { ascending: false })
      .order("created_at", { ascending: false }),
    direction === "payable"
      ? supabase
          .from("payable_attachments")
          .select("*")
          .eq("organization_id", organizationId)
          .order("created_at", { ascending: false })
      : Promise.resolve({ data: [] as PayableAttachmentRow[], error: null }),
    direction === "receivable"
      ? supabase.rpc("get_financeiro_active_clients", { p_search: null })
      : Promise.resolve({
          data: [] as FinanceiroActiveClientOption[],
          error: null,
        }),
  ]);

  if (accountsRes.error || installmentsRes.error || settlementsRes.error) {
    if (
      accountsRes.error?.code === "42501" ||
      installmentsRes.error?.code === "42501"
    ) {
      throw new AppError("FORBIDDEN");
    }
    throw new AppError(
      "INTERNAL_ERROR",
      "Falha ao carregar contas e parcelas financeiras.",
    );
  }

  const rawAccounts = (accountsRes.data ?? []) as Array<
    PayableRow | ReceivableRow
  >;
  const rawInstallments = (installmentsRes.data ?? []) as InstallmentRow[];
  const rawSettlements = (settlementsRes.data ?? []) as SettlementRow[];
  const rawAttachments = (attachmentsRes.data ?? []) as PayableAttachmentRow[];

  const memberIds = Array.from(
    new Set(
      [
        ...rawAccounts.flatMap((a) => [a.created_by, a.cancelled_by]),
        ...rawSettlements.flatMap((s) => [s.created_by, s.reversed_by]),
      ].filter((id): id is string => Boolean(id)),
    ),
  );

  const clientIds =
    direction === "receivable"
      ? Array.from(
          new Set((rawAccounts as ReceivableRow[]).map((r) => r.client_id)),
        )
      : [];

  const orderIds =
    direction === "receivable"
      ? Array.from(
          new Set(
            (rawAccounts as ReceivableRow[])
              .map((r) => r.source_order_id)
              .filter((id): id is string => Boolean(id)),
          ),
        )
      : [];

  const [membersRes, clientLabelsRes, orderLabelsRes] = await Promise.all([
    memberIds.length > 0
      ? supabase.rpc("get_financeiro_member_names", { p_user_ids: memberIds })
      : Promise.resolve({
          data: [] as { user_id: string; name: string }[],
          error: null,
        }),
    clientIds.length > 0
      ? supabase.rpc("get_financeiro_client_labels", {
          p_client_ids: clientIds,
        })
      : Promise.resolve({
          data: [] as {
            id: string;
            display_name: string;
            document: string | null;
          }[],
          error: null,
        }),
    orderIds.length > 0
      ? supabase.rpc("get_financeiro_order_labels", { p_order_ids: orderIds })
      : Promise.resolve({
          data: [] as {
            id: string;
            sequential_number: number;
            status: string;
          }[],
          error: null,
        }),
  ]);

  const categoriesMap = new Map(categories.map((c) => [c.id, c]));
  const membersMap = new Map(
    (membersRes.data ?? []).map((m) => [m.user_id, m.name]),
  );
  const clientLabelsMap = new Map(
    (clientLabelsRes.data ?? []).map((c) => [c.id, c]),
  );
  const orderLabelsMap = new Map(
    (orderLabelsRes.data ?? []).map((o) => [o.id, o]),
  );

  const instIdsSet = new Set(rawInstallments.map((i) => i.id));
  const settlementsByInst = new Map<string, SettlementView[]>();

  for (const s of rawSettlements) {
    if (!instIdsSet.has(s.installment_id)) continue;
    const list = settlementsByInst.get(s.installment_id) ?? [];
    list.push({
      id: s.id,
      installmentId: s.installment_id,
      settledAt: s.settled_at,
      settledDateKey: getSaoPauloDateKeyFromIso(s.settled_at),
      amount: Number(s.amount),
      method: s.method,
      notes: s.notes,
      createdBy: s.created_by,
      createdByName: s.created_by
        ? (membersMap.get(s.created_by) ?? null)
        : null,
      reversedAt: s.reversed_at,
      reversedBy: s.reversed_by,
      reversedByName: s.reversed_by
        ? (membersMap.get(s.reversed_by) ?? null)
        : null,
      reverseReason: s.reverse_reason,
      createdAt: s.created_at,
    });
    settlementsByInst.set(s.installment_id, list);
  }

  const installmentsByParent = new Map<string, InstallmentRow[]>();
  for (const inst of rawInstallments) {
    const parentId =
      direction === "payable" ? inst.payable_id : inst.receivable_id;
    if (!parentId) continue;
    const list = installmentsByParent.get(parentId) ?? [];
    list.push(inst);
    installmentsByParent.set(parentId, list);
  }

  const attachmentsByPayable = new Map<string, PayableAttachmentView[]>();
  for (const att of rawAttachments) {
    const list = attachmentsByPayable.get(att.payable_id) ?? [];
    list.push(mapPayableAttachmentRow(att));
    attachmentsByPayable.set(att.payable_id, list);
  }

  const allAccounts: FinancialAccountView[] = rawAccounts.map((acc) => {
    const rawInsts = installmentsByParent.get(acc.id) ?? [];
    const regularCount = rawInsts.filter((i) => i.kind !== "entrada").length;

    const installments: FinancialInstallmentView[] = rawInsts.map((inst) => {
      const computed = computeEffectiveInstallmentStatus({
        storedStatus: inst.status,
        amount: inst.amount,
        settledAmount: inst.settled_amount,
        dueDate: inst.due_date,
        todayDateKey,
      });

      return {
        id: inst.id,
        direction: inst.direction,
        payableId: inst.payable_id,
        receivableId: inst.receivable_id,
        installmentNo: inst.installment_no,
        kind: inst.kind,
        label: formatInstallmentLabel(
          inst.kind,
          inst.installment_no,
          regularCount,
        ),
        amount: Number(inst.amount),
        settledAmount: Number(inst.settled_amount),
        remainingAmount: computed.remainingAmount,
        dueDate: inst.due_date,
        storedStatus: inst.status,
        effectiveStatus: computed.effectiveStatus,
        isOverdue: computed.isOverdue,
        isDueToday: computed.isDueToday,
        settlements: settlementsByInst.get(inst.id) ?? [],
      };
    });

    const settledCents = installments.reduce(
      (sum, i) => sum + toCents(i.settledAmount),
      0,
    );
    const totalCents = toCents(acc.total_amount);
    const remainingCents =
      acc.status === "cancelado" ? 0 : Math.max(0, totalCents - settledCents);
    const overdueCents = installments.reduce(
      (sum, i) => sum + (i.isOverdue ? toCents(i.remainingAmount) : 0),
      0,
    );

    const pendingInstallments = installments.filter(
      (i) => i.storedStatus !== "cancelado" && i.storedStatus !== "quitado",
    );
    const nextDueDate =
      pendingInstallments[0]?.dueDate ??
      installments[installments.length - 1]?.dueDate ??
      null;

    const effectiveStatus = computeEffectiveAccountStatus({
      storedStatus: acc.status,
      installments,
    });

    const cat = categoriesMap.get(acc.category_id);
    const isPayable = direction === "payable";
    const payableRow = isPayable ? (acc as PayableRow) : null;
    const receivableRow = !isPayable ? (acc as ReceivableRow) : null;
    const clientInfo = receivableRow
      ? clientLabelsMap.get(receivableRow.client_id)
      : null;
    const orderInfo = receivableRow?.source_order_id
      ? orderLabelsMap.get(receivableRow.source_order_id)
      : null;

    return {
      id: acc.id,
      organizationId: acc.organization_id,
      direction,
      counterpartyName: payableRow
        ? payableRow.supplier_name
        : (clientInfo?.display_name ?? "Cliente não localizado"),
      clientId: receivableRow?.client_id ?? null,
      clientDocument: clientInfo?.document ?? null,
      sourceOrderId: receivableRow?.source_order_id ?? null,
      sourceOrderCode: orderInfo
        ? formatOrderCode(orderInfo.sequential_number)
        : null,
      categoryId: acc.category_id,
      categoryName: cat?.name ?? "Categoria removida",
      description: acc.description,
      issueDate: acc.issue_date,
      totalAmount: Number(acc.total_amount),
      settledAmount: fromCents(settledCents),
      remainingAmount: fromCents(remainingCents),
      nextDueDate,
      storedStatus: acc.status,
      effectiveStatus,
      hasOverdue: overdueCents > 0,
      hasDueToday: installments.some((i) => i.isDueToday),
      overdueAmount: fromCents(overdueCents),
      installmentsCount: installments.length,
      settledInstallmentsCount: installments.filter(
        (i) => i.storedStatus === "quitado",
      ).length,
      notes: acc.notes,
      cancelledAt: acc.cancelled_at,
      cancelledByName: acc.cancelled_by
        ? (membersMap.get(acc.cancelled_by) ?? null)
        : null,
      cancelReason: acc.cancel_reason,
      createdByName: acc.created_by
        ? (membersMap.get(acc.created_by) ?? null)
        : null,
      installments,
      attachments: isPayable ? (attachmentsByPayable.get(acc.id) ?? []) : [],
      createdAt: acc.created_at,
      updatedAt: acc.updated_at,
    };
  });

  // Ordenação operacional: atrasadas primeiro, depois próximo vencimento, depois quitadas/canceladas
  const statusWeight: Record<AccountEffectiveStatus, number> = {
    atrasado: 0,
    parcial: 1,
    aberto: 2,
    quitado: 3,
    cancelado: 4,
  };
  allAccounts.sort((a, b) => {
    const wa = statusWeight[a.effectiveStatus];
    const wb = statusWeight[b.effectiveStatus];
    if (wa !== wb) return wa - wb;
    if (a.nextDueDate && b.nextDueDate && a.nextDueDate !== b.nextDueDate) {
      return a.nextDueDate.localeCompare(b.nextDueDate);
    }
    return b.createdAt.localeCompare(a.createdAt);
  });

  const monthScopedAccounts = filterAccountsByDueMonth(allAccounts, monthFilter);

  const summary = computeAccountsSummary(
    monthScopedAccounts,
    todayDateKey,
    summaryMonthKey,
  );

  const counts = {
    all: monthScopedAccounts.length,
    pending: monthScopedAccounts.filter(
      (a) =>
        a.effectiveStatus === "aberto" ||
        a.effectiveStatus === "atrasado" ||
        a.effectiveStatus === "parcial",
    ).length,
    aberto: monthScopedAccounts.filter((a) => a.effectiveStatus === "aberto")
      .length,
    atrasado: monthScopedAccounts.filter((a) => a.effectiveStatus === "atrasado")
      .length,
    parcial: monthScopedAccounts.filter((a) => a.effectiveStatus === "parcial")
      .length,
    quitado: monthScopedAccounts.filter((a) => a.effectiveStatus === "quitado")
      .length,
    cancelado: monthScopedAccounts.filter(
      (a) => a.effectiveStatus === "cancelado",
    ).length,
  };

  const statusFilter = filter.status ?? "pending";
  const searchLower = (filter.search ?? "").trim().toLowerCase();

  const filteredAccounts = monthScopedAccounts.filter((acc) => {
    if (statusFilter === "pending") {
      if (
        acc.effectiveStatus === "quitado" ||
        acc.effectiveStatus === "cancelado"
      ) {
        return false;
      }
    } else if (statusFilter !== "all") {
      if (acc.effectiveStatus !== statusFilter) {
        return false;
      }
    }

    if (
      filter.categoryId &&
      filter.categoryId !== "all" &&
      isValidUuid(filter.categoryId) &&
      acc.categoryId !== filter.categoryId
    ) {
      return false;
    }

    if (direction === "receivable" && filter.origin && filter.origin !== "all") {
      if (filter.origin === "order" && !acc.sourceOrderId) return false;
      if (filter.origin === "manual" && acc.sourceOrderId) return false;
    }

    if (searchLower) {
      const hay =
        `${acc.counterpartyName} ${acc.description} ${acc.categoryName} ${acc.sourceOrderCode ?? ""} ${acc.notes ?? ""}`.toLowerCase();
      if (!hay.includes(searchLower)) return false;
    }
    return true;
  });

  const activeClients: FinanceiroActiveClientOption[] = (
    (clientsRes.data ?? []) as Array<{
      id: string;
      display_name: string;
      legal_name: string | null;
      document: string | null;
      kind: "pf" | "pj";
    }>
  ).map((c) => ({
    id: c.id,
    displayName: c.display_name,
    legalName: c.legal_name,
    document: c.document,
    kind: c.kind,
  }));

  return {
    direction,
    todayDateKey,
    monthKey: monthFilter,
    summary,
    accounts: filteredAccounts,
    categories,
    clients: activeClients,
    counts,
  };
}

export async function createPayableAccount(
  supabase: DbClient,
  input: ValidatedPayableCreateInput,
): Promise<{ payableId: string; totalAmount: number; installmentsCount: number }> {
  const { data, error } = await supabase.rpc(
    "create_payable_with_installments",
    {
      p_supplier_name: input.supplierName,
      p_category_id: input.categoryId,
      p_description: input.description,
      p_issue_date: input.issueDate,
      p_notes: input.notes,
      p_installments: input.installments as unknown as Json,
    },
  );

  if (error || !data || typeof data !== "object" || Array.isArray(data)) {
    throw mapRpcAccountsError(error ?? {});
  }

  const res = data as {
    payableId?: string;
    totalAmount?: number;
    installmentsCount?: number;
  };
  if (!res.payableId) {
    throw new AppError("INTERNAL_ERROR", "Resposta inválida ao criar conta a pagar.");
  }

  return {
    payableId: res.payableId,
    totalAmount: Number(res.totalAmount ?? 0),
    installmentsCount: Number(res.installmentsCount ?? 0),
  };
}

export async function createReceivableAccount(
  supabase: DbClient,
  input: ValidatedReceivableCreateInput,
): Promise<{
  receivableId: string;
  totalAmount: number;
  installmentsCount: number;
}> {
  const { data, error } = await supabase.rpc(
    "create_receivable_with_installments",
    {
      p_client_id: input.clientId,
      p_category_id: input.categoryId,
      p_description: input.description,
      p_issue_date: input.issueDate,
      p_notes: input.notes,
      p_installments: input.installments as unknown as Json,
      p_payment_terms: input.paymentTerms as Json,
    },
  );

  if (error || !data || typeof data !== "object" || Array.isArray(data)) {
    throw mapRpcAccountsError(error ?? {});
  }

  const res = data as {
    receivableId?: string;
    totalAmount?: number;
    installmentsCount?: number;
  };
  if (!res.receivableId) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Resposta inválida ao criar conta a receber.",
    );
  }

  return {
    receivableId: res.receivableId,
    totalAmount: Number(res.totalAmount ?? 0),
    installmentsCount: Number(res.installmentsCount ?? 0),
  };
}

export async function updatePayableAccount(
  supabase: DbClient,
  payableId: string,
  input: ValidatedPayableCreateInput,
): Promise<{ payableId: string; totalAmount: number; installmentsCount: number }> {
  const { data, error } = await supabase.rpc(
    "update_payable_with_installments",
    {
      p_payable_id: payableId,
      p_supplier_name: input.supplierName,
      p_category_id: input.categoryId,
      p_description: input.description,
      p_issue_date: input.issueDate,
      p_notes: input.notes,
      p_installments: input.installments as unknown as Json,
    },
  );

  if (error || !data || typeof data !== "object" || Array.isArray(data)) {
    throw mapRpcAccountsError(error ?? {});
  }

  const res = data as {
    payableId?: string;
    totalAmount?: number;
    installmentsCount?: number;
  };
  if (!res.payableId) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Resposta inválida ao atualizar conta a pagar.",
    );
  }

  return {
    payableId: res.payableId,
    totalAmount: Number(res.totalAmount ?? 0),
    installmentsCount: Number(res.installmentsCount ?? 0),
  };
}

export async function updateReceivableAccount(
  supabase: DbClient,
  receivableId: string,
  input: ValidatedReceivableCreateInput,
): Promise<{
  receivableId: string;
  totalAmount: number;
  installmentsCount: number;
}> {
  const { data, error } = await supabase.rpc(
    "update_receivable_with_installments",
    {
      p_receivable_id: receivableId,
      p_client_id: input.clientId,
      p_category_id: input.categoryId,
      p_description: input.description,
      p_issue_date: input.issueDate,
      p_notes: input.notes,
      p_installments: input.installments as unknown as Json,
      p_payment_terms: input.paymentTerms as Json,
    },
  );

  if (error || !data || typeof data !== "object" || Array.isArray(data)) {
    throw mapRpcAccountsError(error ?? {});
  }

  const res = data as {
    receivableId?: string;
    totalAmount?: number;
    installmentsCount?: number;
  };
  if (!res.receivableId) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Resposta inválida ao atualizar conta a receber.",
    );
  }

  return {
    receivableId: res.receivableId,
    totalAmount: Number(res.totalAmount ?? 0),
    installmentsCount: Number(res.installmentsCount ?? 0),
  };
}

export async function settleFinancialInstallment(
  supabase: DbClient,
  installmentId: string,
  input: ValidatedSettleInstallmentInput,
): Promise<{
  settlementId: string;
  cashMovementId: string;
  installmentId: string;
  installmentStatus: string;
  parentStatus: string;
  settledAmount: number;
  remainingAmount: number;
  idempotentReplay: boolean;
}> {
  const { data, error } = await supabase.rpc("settle_financial_installment", {
    p_installment_id: installmentId,
    p_amount: input.amount,
    p_settled_at: input.settledAt,
    p_method: input.method,
    p_notes: input.notes,
    p_idempotency_key: input.idempotencyKey,
  });

  if (error || !data || typeof data !== "object" || Array.isArray(data)) {
    throw mapRpcAccountsError(error ?? {});
  }

  const res = data as {
    settlementId?: string;
    cashMovementId?: string;
    installmentId?: string;
    installmentStatus?: string;
    parentStatus?: string;
    settledAmount?: number;
    remainingAmount?: number;
    idempotentReplay?: boolean;
  };
  if (!res.settlementId || !res.cashMovementId) {
    throw new AppError("INTERNAL_ERROR", "Resposta inválida ao registrar baixa.");
  }

  return {
    settlementId: res.settlementId,
    cashMovementId: res.cashMovementId,
    installmentId: res.installmentId ?? installmentId,
    installmentStatus: res.installmentStatus ?? "parcial",
    parentStatus: res.parentStatus ?? "parcial",
    settledAmount: Number(res.settledAmount ?? 0),
    remainingAmount: Number(res.remainingAmount ?? 0),
    idempotentReplay: Boolean(res.idempotentReplay),
  };
}

export async function reverseFinancialSettlement(
  supabase: DbClient,
  settlementId: string,
  reason: string,
): Promise<{
  settlementId: string;
  cashMovementId: string | null;
  installmentId: string;
  installmentStatus: string;
  parentStatus: string;
  settledAmount: number;
  remainingAmount: number;
}> {
  const { data, error } = await supabase.rpc("reverse_financial_settlement", {
    p_settlement_id: settlementId,
    p_reason: reason,
  });

  if (error || !data || typeof data !== "object" || Array.isArray(data)) {
    throw mapRpcAccountsError(error ?? {});
  }

  const res = data as {
    settlementId?: string;
    cashMovementId?: string | null;
    installmentId?: string;
    installmentStatus?: string;
    parentStatus?: string;
    settledAmount?: number;
    remainingAmount?: number;
  };
  if (!res.settlementId) {
    throw new AppError("INTERNAL_ERROR", "Resposta inválida ao estornar baixa.");
  }

  return {
    settlementId: res.settlementId,
    cashMovementId: res.cashMovementId ?? null,
    installmentId: res.installmentId ?? "",
    installmentStatus: res.installmentStatus ?? "aberto",
    parentStatus: res.parentStatus ?? "aberto",
    settledAmount: Number(res.settledAmount ?? 0),
    remainingAmount: Number(res.remainingAmount ?? 0),
  };
}

export async function cancelFinancialAccount(
  supabase: DbClient,
  direction: AccountDirection,
  accountId: string,
  reason: string,
): Promise<{
  direction: AccountDirection;
  accountId: string;
  status: string;
  reversedSettlementsCount: number;
  reversedCashMovementsCount: number;
}> {
  const { data, error } = await supabase.rpc("cancel_financial_account", {
    p_direction: direction,
    p_account_id: accountId,
    p_reason: reason,
  });

  if (error || !data || typeof data !== "object" || Array.isArray(data)) {
    throw mapRpcAccountsError(error ?? {});
  }

  const res = data as {
    direction?: AccountDirection;
    accountId?: string;
    status?: string;
    reversedSettlementsCount?: number;
    reversedCashMovementsCount?: number;
  };
  return {
    direction: res.direction ?? direction,
    accountId: res.accountId ?? accountId,
    status: res.status ?? "cancelado",
    reversedSettlementsCount: Number(res.reversedSettlementsCount ?? 0),
    reversedCashMovementsCount: Number(res.reversedCashMovementsCount ?? 0),
  };
}

export async function uploadPayableAttachment(
  supabase: DbClient,
  organizationId: string,
  actorId: string,
  payableId: string,
  file: {
    name: string;
    type: string;
    size: number;
    buffer: Uint8Array;
  },
): Promise<PayableAttachmentView> {
  const meta = validateAttachmentFileMetadata(file);

  const { data: payable, error: payErr } = await supabase
    .from("payables")
    .select("id, status")
    .eq("organization_id", organizationId)
    .eq("id", payableId)
    .maybeSingle();

  if (payErr) {
    if (payErr.code === "42501") throw new AppError("FORBIDDEN");
    throw new AppError("INTERNAL_ERROR", "Falha ao validar conta a pagar.");
  }
  if (!payable) {
    throw new AppError("NOT_FOUND", "Conta a pagar não encontrada.");
  }
  if (payable.status === "cancelado") {
    throw new AppError(
      "CONFLICT",
      "Não é possível anexar comprovantes a uma conta cancelada.",
    );
  }

  const attachmentId = crypto.randomUUID();
  const privateStoragePath = `${organizationId}/payables/${payableId}/${attachmentId}_${meta.safeStorageFileName}`;

  const { error: uploadErr } = await supabase.storage
    .from(FINANCIAL_RECEIPTS_BUCKET)
    .upload(privateStoragePath, file.buffer, {
      contentType: meta.contentType,
      upsert: false,
    });

  if (uploadErr) {
    const statusCode = (uploadErr as { statusCode?: string | number }).statusCode;
    if (statusCode === 403 || statusCode === "403") {
      throw new AppError("FORBIDDEN");
    }
    throw new AppError(
      "INTERNAL_ERROR",
      "Não foi possível enviar o comprovante ao armazenamento privado.",
    );
  }

  const { data: inserted, error: insertErr } = await supabase
    .from("payable_attachments")
    .insert({
      id: attachmentId,
      organization_id: organizationId,
      payable_id: payableId,
      private_storage_path: privateStoragePath,
      file_name: meta.fileName,
      content_type: meta.contentType,
      file_size_bytes: meta.fileSizeBytes,
      uploaded_by: actorId,
    })
    .select("*")
    .single();

  if (insertErr || !inserted) {
    await supabase.storage
      .from(FINANCIAL_RECEIPTS_BUCKET)
      .remove([privateStoragePath]);

    if (insertErr?.code === "42501") {
      throw new AppError("FORBIDDEN");
    }
    throw new AppError(
      "INTERNAL_ERROR",
      "Não foi possível registrar o comprovante da conta a pagar.",
    );
  }

  return mapPayableAttachmentRow(inserted);
}

export async function createPayableAttachmentSignedUrl(
  supabase: DbClient,
  organizationId: string,
  payableId: string,
  attachmentId: string,
  expiresInSeconds = 120,
): Promise<{
  signedUrl: string;
  fileName: string;
  contentType: AllowedReceiptContentType;
  expiresIn: number;
}> {
  const { data: row, error } = await supabase
    .from("payable_attachments")
    .select("*")
    .eq("organization_id", organizationId)
    .eq("payable_id", payableId)
    .eq("id", attachmentId)
    .maybeSingle();

  if (error) {
    if (error.code === "42501") throw new AppError("FORBIDDEN");
    throw new AppError("INTERNAL_ERROR", "Falha ao localizar comprovante.");
  }
  if (!row) {
    throw new AppError("NOT_FOUND", "Comprovante não encontrado.");
  }

  const safeTtl = Math.min(300, Math.max(30, expiresInSeconds));
  const { data: signed, error: signErr } = await supabase.storage
    .from(FINANCIAL_RECEIPTS_BUCKET)
    .createSignedUrl(row.private_storage_path, safeTtl);

  if (signErr || !signed?.signedUrl) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Não foi possível gerar link temporário para o comprovante.",
    );
  }

  return {
    signedUrl: signed.signedUrl,
    fileName: row.file_name,
    contentType: row.content_type as AllowedReceiptContentType,
    expiresIn: safeTtl,
  };
}

export async function deletePayableAttachment(
  supabase: DbClient,
  organizationId: string,
  payableId: string,
  attachmentId: string,
): Promise<void> {
  const { data: row, error: fetchErr } = await supabase
    .from("payable_attachments")
    .select("*")
    .eq("organization_id", organizationId)
    .eq("payable_id", payableId)
    .eq("id", attachmentId)
    .maybeSingle();

  if (fetchErr) {
    if (fetchErr.code === "42501") throw new AppError("FORBIDDEN");
    throw new AppError("INTERNAL_ERROR", "Falha ao localizar comprovante.");
  }
  if (!row) {
    throw new AppError("NOT_FOUND", "Comprovante não encontrado.");
  }

  const { error: deleteErr } = await supabase
    .from("payable_attachments")
    .delete()
    .eq("organization_id", organizationId)
    .eq("payable_id", payableId)
    .eq("id", attachmentId);

  if (deleteErr) {
    if (deleteErr.code === "42501") {
      throw new AppError(
        "FORBIDDEN",
        "Não é permitido remover comprovante desta conta a pagar.",
      );
    }
    throw new AppError(
      "INTERNAL_ERROR",
      "Não foi possível remover o comprovante.",
    );
  }

  await supabase.storage
    .from(FINANCIAL_RECEIPTS_BUCKET)
    .remove([row.private_storage_path]);
}

