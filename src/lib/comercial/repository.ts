import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/types/database";
import type { ServerSessionContext } from "@/lib/auth/server-context";
import { hasModulePermission } from "@/lib/auth/guards";
import { AppError } from "@/lib/errors/app-error";
import {
  formatOrderCode,
  formatQuoteCode,
  getTodayDateIsoBr,
  ORDER_STATUS_LABELS,
  QUOTE_STATUS_LABELS,
  type ClientCommercialTabRecord,
  type CommercialBoardCard,
  type CommercialBoardCounts,
  type CommercialBoardFilter,
  type CommercialBoardResult,
  type CommercialClientSummary,
  type CommercialHistoryEventView,
  type CommercialLineView,
  type CommercialTableRow,
  type KanbanColumnId,
  type OrderDetailView,
  type OrderPaymentTerms,
  type OrderStatus,
  type QuoteDetailView,
  type QuoteStatus,
} from "@/lib/comercial/types";
import type {
  ValidatedConvertOrderPayload,
  ValidatedQuotePayload,
} from "@/lib/comercial/validators";

type QuoteRow = Database["public"]["Tables"]["quotes"]["Row"];
type QuoteItemRow = Database["public"]["Tables"]["quote_items"]["Row"];
type OrderRow = Database["public"]["Tables"]["orders"]["Row"];
type OrderItemRow = Database["public"]["Tables"]["order_items"]["Row"];
type HistoryRow =
  Database["public"]["Tables"]["commercial_status_history"]["Row"];

function mapRpcCommercialError(error: {
  code?: string;
  message?: string;
}): AppError {
  const msg = error.message ?? "";
  if (msg.includes("DUPLICATE_CONVERSION") || error.code === "23505") {
    return new AppError(
      "CONFLICT",
      "Este orçamento já foi convertido em pedido.",
    );
  }
  if (msg.includes("QUOTE_ALREADY_CONVERTED")) {
    return new AppError(
      "CONFLICT",
      "Este orçamento já possui pedido vinculado e permanece preservado sem edição.",
    );
  }
  if (msg.includes("QUOTE_NOT_APPROVED")) {
    return new AppError(
      "VALIDATION_ERROR",
      "Orçamentos recusados ou cancelados precisam ser reabertos para rascunho antes de converter em pedido.",
    );
  }
  if (msg.includes("QUOTE_LOCKED_STATUS")) {
    return new AppError(
      "VALIDATION_ERROR",
      "Reabra o orçamento para rascunho antes de alterar itens.",
    );
  }
  if (msg.includes("ORDER_FINAL_STATUS_LOCKED")) {
    return new AppError(
      "VALIDATION_ERROR",
      "Pedidos concluídos ou cancelados não permitem alteração de status.",
    );
  }
  if (msg.includes("ORDER_HAS_ACTIVE_SETTLEMENTS")) {
    return new AppError(
      "CONFLICT",
      "Este pedido já possui baixas financeiras em Contas a Receber. Estorne as baixas antes de cancelar o pedido.",
    );
  }
  if (msg.includes("OVERALL_DISCOUNT_EXCEEDS_NET")) {
    return new AppError(
      "VALIDATION_ERROR",
      "O desconto geral excede o total líquido após descontos por item.",
    );
  }
  if (msg.includes("INVALID_ITEM_DISCOUNT")) {
    return new AppError(
      "VALIDATION_ERROR",
      "O desconto de um item não pode superar o valor bruto da linha.",
    );
  }
  if (msg.includes("CLIENT_NOT_FOUND")) {
    return new AppError("NOT_FOUND", "Cliente não encontrado na organização.");
  }
  if (msg.includes("CATALOG_ITEM_NOT_FOUND")) {
    return new AppError("NOT_FOUND", "Item do catálogo não encontrado.");
  }
  if (
    msg.includes("QUOTE_NOT_FOUND") ||
    msg.includes("ORDER_NOT_FOUND") ||
    error.code === "P0002"
  ) {
    return new AppError("NOT_FOUND", "Documento comercial não encontrado.");
  }
  if (error.code === "42501") {
    return new AppError("FORBIDDEN");
  }
  if (error.code === "22023" || error.code === "23514") {
    return new AppError(
      "VALIDATION_ERROR",
      "Os valores ou status informados violam as regras comerciais.",
    );
  }
  return new AppError(
    "INTERNAL_ERROR",
    "Não foi possível concluir a operação comercial.",
  );
}

function getQuoteColumnId(status: QuoteStatus): KanbanColumnId {
  if (status === "recusado" || status === "cancelado") return "closed";
  if (status === "aprovado") return "quote:enviado";
  return `quote:${status}` as KanbanColumnId;
}

function getOrderColumnId(status: OrderStatus): KanbanColumnId {
  if (status === "cancelado") return "closed";
  return `order:${status}` as KanbanColumnId;
}

function formatAddressSummary(row: {
  street: string | null;
  number: string | null;
  complement: string | null;
  district: string | null;
  city: string | null;
  state: string | null;
  zip_code: string | null;
}): string | null {
  const line1 = [row.street, row.number, row.complement]
    .filter((v) => Boolean(v && v.trim()))
    .join(", ");
  const line2 = [row.district, row.city, row.state]
    .filter((v) => Boolean(v && v.trim()))
    .join(" - ");
  const full = [line1, line2, row.zip_code ? `CEP ${row.zip_code}` : null]
    .filter((v) => Boolean(v && v.trim()))
    .join(" | ");
  return full || null;
}

async function fetchClientLabelsMap(
  supabase: SupabaseClient<Database>,
  clientIds: string[],
): Promise<Map<string, CommercialClientSummary>> {
  const map = new Map<string, CommercialClientSummary>();
  if (clientIds.length === 0) return map;

  const uniqueIds = Array.from(new Set(clientIds));
  const { data } = await supabase.rpc("get_commercial_client_labels", {
    p_client_ids: uniqueIds,
  });

  for (const row of data ?? []) {
    map.set(row.id, {
      id: row.id,
      displayName: row.display_name,
      legalName: row.legal_name,
      contactName: row.contact_name,
      whatsapp: row.whatsapp,
      businessPhone: row.business_phone,
      email: row.email,
      document: row.document,
      kind: row.kind,
      addressLine: formatAddressSummary(row),
    });
  }
  return map;
}

async function fetchActorNamesMap(
  supabase: SupabaseClient<Database>,
  actorIds: string[],
): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  const uniqueIds = Array.from(new Set(actorIds.filter(Boolean)));
  if (uniqueIds.length === 0) return map;

  const { data } = await supabase.rpc("get_crm_member_names", {
    p_user_ids: uniqueIds,
  });
  for (const row of data ?? []) {
    map.set(row.user_id, row.name);
  }
  return map;
}

function mapLineRow(row: QuoteItemRow | OrderItemRow): CommercialLineView {
  const unitPrice = Number(row.unit_price);
  const suggested =
    row.suggested_unit_price !== null ? Number(row.suggested_unit_price) : null;
  return {
    id: row.id,
    sortOrder: row.sort_order,
    catalogItemId: row.catalog_item_id,
    itemType: row.item_type,
    descriptionSnapshot: row.description_snapshot,
    unitSnapshot: row.unit_snapshot,
    qty: Number(row.qty),
    suggestedUnitPrice: suggested,
    unitPrice,
    itemDiscount: Number(row.item_discount),
    lineTotal: Number(row.line_total),
    hasManualPriceOverride: suggested !== null && suggested !== unitPrice,
  };
}

function mapHistoryRows(
  rows: HistoryRow[],
  actorsMap: Map<string, string>,
): CommercialHistoryEventView[] {
  return rows.map((row) => ({
    id: row.id,
    entityType: row.entity_type,
    quoteId: row.quote_id,
    orderId: row.order_id,
    eventType: row.event_type,
    fromStatus: row.from_status,
    toStatus: row.to_status,
    note: row.note,
    metadata:
      row.metadata &&
      typeof row.metadata === "object" &&
      !Array.isArray(row.metadata)
        ? (row.metadata as Record<string, unknown>)
        : {},
    actorId: row.actor_id,
    actorName: row.actor_id ? (actorsMap.get(row.actor_id) ?? null) : null,
    createdAt: row.created_at,
  }));
}

function buildRpcLinesPayload(
  lines: ValidatedQuotePayload["computed"]["lines"],
): Json {
  return lines.map((line) => ({
    catalog_item_id: line.catalogItemId,
    item_type: line.itemType,
    description_snapshot: line.descriptionSnapshot,
    unit_snapshot: line.unitSnapshot,
    qty: line.qtyDecimal,
    suggested_unit_price: line.suggestedUnitPriceDecimal,
    unit_price: line.unitPriceDecimal,
    item_discount: line.itemDiscountDecimal,
  }));
}

export async function listCommercialBoardData(
  supabase: SupabaseClient<Database>,
  organizationId: string,
  filter: CommercialBoardFilter = {},
): Promise<CommercialBoardResult> {
  const [quotesRes, quoteItemsRes, ordersRes, orderItemsRes] =
    await Promise.all([
      supabase
        .from("quotes")
        .select("*")
        .eq("organization_id", organizationId)
        .order("sequential_number", { ascending: false }),
      supabase
        .from("quote_items")
        .select("quote_id, item_type")
        .eq("organization_id", organizationId),
      supabase
        .from("orders")
        .select("*")
        .eq("organization_id", organizationId)
        .order("sequential_number", { ascending: false }),
      supabase
        .from("order_items")
        .select("order_id, item_type")
        .eq("organization_id", organizationId),
    ]);

  if (quotesRes.error || ordersRes.error) {
    if (quotesRes.error?.code === "42501" || ordersRes.error?.code === "42501") {
      throw new AppError("FORBIDDEN");
    }
    throw new AppError(
      "INTERNAL_ERROR",
      "Falha ao carregar orçamentos e pedidos.",
    );
  }

  const quotes = quotesRes.data ?? [];
  const orders = ordersRes.data ?? [];
  const clientIds = [
    ...quotes.map((q) => q.client_id),
    ...orders.map((o) => o.client_id),
  ];
  const clientsMap = await fetchClientLabelsMap(supabase, clientIds);

  const quoteCountsMap = new Map<
    string,
    { total: number; prod: number; srv: number }
  >();
  for (const item of quoteItemsRes.data ?? []) {
    const cur = quoteCountsMap.get(item.quote_id) ?? {
      total: 0,
      prod: 0,
      srv: 0,
    };
    cur.total += 1;
    if (item.item_type === "produto") cur.prod += 1;
    else cur.srv += 1;
    quoteCountsMap.set(item.quote_id, cur);
  }

  const orderCountsMap = new Map<
    string,
    { total: number; prod: number; srv: number }
  >();
  for (const item of orderItemsRes.data ?? []) {
    const cur = orderCountsMap.get(item.order_id) ?? {
      total: 0,
      prod: 0,
      srv: 0,
    };
    cur.total += 1;
    if (item.item_type === "produto") cur.prod += 1;
    else cur.srv += 1;
    orderCountsMap.set(item.order_id, cur);
  }

  const orderBySourceQuote = new Map<string, OrderRow>();
  const quoteById = new Map<string, QuoteRow>();
  for (const quote of quotes) quoteById.set(quote.id, quote);
  for (const order of orders) orderBySourceQuote.set(order.source_quote_id, order);

  const todayIso = getTodayDateIsoBr();
  const allBoardCards: CommercialBoardCard[] = [];
  const allTableRows: CommercialTableRow[] = [];

  for (const quote of quotes) {
    const linkedOrder = orderBySourceQuote.get(quote.id) ?? null;
    const itemStats = quoteCountsMap.get(quote.id) ?? {
      total: 0,
      prod: 0,
      srv: 0,
    };
    const clientName =
      clientsMap.get(quote.client_id)?.displayName ?? "Cliente não localizado";
    const isExpired =
      quote.valid_until < todayIso &&
      quote.status !== "recusado" &&
      quote.status !== "cancelado" &&
      !linkedOrder;
    const docCode = formatQuoteCode(quote.sequential_number);
    const refDate = quote.created_at.slice(0, 10);

    allTableRows.push({
      rowKey: `quote:${quote.id}`,
      entityKind: "quote",
      entityId: quote.id,
      documentCode: docCode,
      sequentialNumber: quote.sequential_number,
      clientId: quote.client_id,
      clientName,
      status: quote.status,
      statusLabel: QUOTE_STATUS_LABELS[quote.status],
      referenceDate: refDate,
      validUntil: quote.valid_until,
      isExpired,
      sourceQuoteId: null,
      sourceQuoteCode: null,
      convertedOrderId: linkedOrder?.id ?? null,
      convertedOrderCode: linkedOrder
        ? formatOrderCode(linkedOrder.sequential_number)
        : null,
      subtotal: Number(quote.subtotal),
      itemDiscountTotal: Number(quote.item_discount_total),
      overallDiscount: Number(quote.overall_discount),
      total: Number(quote.total),
      itemsCount: itemStats.total,
      productItemsCount: itemStats.prod,
      serviceItemsCount: itemStats.srv,
      createdAt: quote.created_at,
    });

    // Kanban único: se já foi convertido em Pedido, o cartão ativo no board passa a ser o Pedido
    if (!linkedOrder) {
      allBoardCards.push({
        boardKey: `quote:${quote.id}`,
        entityKind: "quote",
        entityId: quote.id,
        columnId: getQuoteColumnId(quote.status),
        sequentialNumber: quote.sequential_number,
        documentCode: docCode,
        sourceQuoteId: null,
        sourceQuoteSequentialNumber: null,
        sourceQuoteCode: null,
        clientId: quote.client_id,
        clientName,
        status: quote.status,
        statusLabel: QUOTE_STATUS_LABELS[quote.status],
        validUntil: quote.valid_until,
        isExpired,
        referenceDate: refDate,
        subtotal: Number(quote.subtotal),
        itemDiscountTotal: Number(quote.item_discount_total),
        overallDiscount: Number(quote.overall_discount),
        total: Number(quote.total),
        itemsCount: itemStats.total,
        productItemsCount: itemStats.prod,
        serviceItemsCount: itemStats.srv,
        convertedOrderId: null,
        convertedOrderCode: null,
        createdAt: quote.created_at,
        updatedAt: quote.updated_at,
      });
    }
  }

  for (const order of orders) {
    const sourceQuote = quoteById.get(order.source_quote_id) ?? null;
    const itemStats = orderCountsMap.get(order.id) ?? {
      total: 0,
      prod: 0,
      srv: 0,
    };
    const clientName =
      clientsMap.get(order.client_id)?.displayName ?? "Cliente não localizado";
    const docCode = formatOrderCode(order.sequential_number);
    const sourceCode = sourceQuote
      ? formatQuoteCode(sourceQuote.sequential_number)
      : null;
    const refDate = order.confirmed_at.slice(0, 10);

    allTableRows.push({
      rowKey: `order:${order.id}`,
      entityKind: "order",
      entityId: order.id,
      documentCode: docCode,
      sequentialNumber: order.sequential_number,
      clientId: order.client_id,
      clientName,
      status: order.status,
      statusLabel: ORDER_STATUS_LABELS[order.status],
      referenceDate: refDate,
      validUntil: sourceQuote?.valid_until ?? null,
      isExpired: false,
      sourceQuoteId: order.source_quote_id,
      sourceQuoteCode: sourceCode,
      convertedOrderId: null,
      convertedOrderCode: null,
      subtotal: Number(order.subtotal),
      itemDiscountTotal: Number(order.item_discount_total),
      overallDiscount: Number(order.overall_discount),
      total: Number(order.total),
      itemsCount: itemStats.total,
      productItemsCount: itemStats.prod,
      serviceItemsCount: itemStats.srv,
      createdAt: order.created_at,
    });

    allBoardCards.push({
      boardKey: `order:${order.id}`,
      entityKind: "order",
      entityId: order.id,
      columnId: getOrderColumnId(order.status),
      sequentialNumber: order.sequential_number,
      documentCode: docCode,
      sourceQuoteId: order.source_quote_id,
      sourceQuoteSequentialNumber: sourceQuote?.sequential_number ?? null,
      sourceQuoteCode: sourceCode,
      clientId: order.client_id,
      clientName,
      status: order.status,
      statusLabel: ORDER_STATUS_LABELS[order.status],
      validUntil: sourceQuote?.valid_until ?? null,
      isExpired: false,
      referenceDate: refDate,
      subtotal: Number(order.subtotal),
      itemDiscountTotal: Number(order.item_discount_total),
      overallDiscount: Number(order.overall_discount),
      total: Number(order.total),
      itemsCount: itemStats.total,
      productItemsCount: itemStats.prod,
      serviceItemsCount: itemStats.srv,
      convertedOrderId: null,
      convertedOrderCode: null,
      createdAt: order.created_at,
      updatedAt: order.updated_at,
    });
  }

  const counts: CommercialBoardCounts = {
    totalActiveCycle: allBoardCards.length,
    quotesOpen: allBoardCards.filter(
      (c) =>
        c.entityKind === "quote" &&
        (c.status === "rascunho" || c.status === "enviado"),
    ).length,
    quotesApproved: allBoardCards.filter(
      (c) => c.entityKind === "quote" && c.status === "aprovado",
    ).length,
    ordersActive: allBoardCards.filter(
      (c) =>
        c.entityKind === "order" &&
        (c.status === "confirmado" || c.status === "em_execucao"),
    ).length,
    ordersConcluded: allBoardCards.filter(
      (c) => c.entityKind === "order" && c.status === "concluido",
    ).length,
    closed: allBoardCards.filter((c) => c.columnId === "closed").length,
    pipelineValue: allBoardCards
      .filter((c) => c.columnId !== "closed")
      .reduce((acc, c) => acc + c.total, 0),
  };

  const term = (filter.search ?? "").trim().toLowerCase();
  const typeFilter = filter.typeFilter ?? "all";
  const statusFilter = (filter.statusFilter ?? "all").trim();

  const matchesFilter = (item: {
    entityKind: "quote" | "order";
    documentCode: string;
    sourceQuoteCode: string | null;
    convertedOrderCode?: string | null;
    clientName: string;
    status: string;
  }) => {
    if (typeFilter !== "all" && item.entityKind !== typeFilter) return false;
    if (statusFilter && statusFilter !== "all") {
      if (statusFilter === "closed") {
        if (item.status !== "recusado" && item.status !== "cancelado") {
          return false;
        }
      } else if (item.status !== statusFilter) {
        return false;
      }
    }
    if (!term) return true;
    return (
      item.documentCode.toLowerCase().includes(term) ||
      item.clientName.toLowerCase().includes(term) ||
      (item.sourceQuoteCode?.toLowerCase().includes(term) ?? false) ||
      (item.convertedOrderCode?.toLowerCase().includes(term) ?? false)
    );
  };

  allTableRows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return {
    cards: allBoardCards.filter(matchesFilter),
    tableRows: allTableRows.filter(matchesFilter),
    allQuotesCount: quotes.length,
    allOrdersCount: orders.length,
    counts,
  };
}

export async function getQuoteDetail(
  supabase: SupabaseClient<Database>,
  organizationId: string,
  quoteId: string,
): Promise<QuoteDetailView | null> {
  const [quoteRes, itemsRes, orderRes, historyRes] = await Promise.all([
    supabase
      .from("quotes")
      .select("*")
      .eq("organization_id", organizationId)
      .eq("id", quoteId)
      .maybeSingle(),
    supabase
      .from("quote_items")
      .select("*")
      .eq("organization_id", organizationId)
      .eq("quote_id", quoteId)
      .order("sort_order", { ascending: true }),
    supabase
      .from("orders")
      .select("*")
      .eq("organization_id", organizationId)
      .eq("source_quote_id", quoteId)
      .maybeSingle(),
    supabase
      .from("commercial_status_history")
      .select("*")
      .eq("organization_id", organizationId)
      .eq("quote_id", quoteId)
      .order("created_at", { ascending: false }),
  ]);

  if (quoteRes.error) {
    if (quoteRes.error.code === "42501") throw new AppError("FORBIDDEN");
    throw new AppError("INTERNAL_ERROR", "Falha ao carregar orçamento.");
  }
  const quote = quoteRes.data;
  if (!quote) return null;

  const historyRows = historyRes.data ?? [];
  const [clientsMap, actorsMap] = await Promise.all([
    fetchClientLabelsMap(supabase, [quote.client_id]),
    fetchActorNamesMap(
      supabase,
      historyRows.map((h) => h.actor_id ?? ""),
    ),
  ]);

  const client: CommercialClientSummary = clientsMap.get(quote.client_id) ?? {
    id: quote.client_id,
    displayName: "Cliente não localizado",
    legalName: null,
    contactName: "",
    whatsapp: null,
    businessPhone: null,
    email: null,
    document: null,
    kind: "pj",
    addressLine: null,
  };

  const linkedOrder = orderRes.data;
  const todayIso = getTodayDateIsoBr();

  return {
    id: quote.id,
    organizationId: quote.organization_id,
    sequentialNumber: quote.sequential_number,
    documentCode: formatQuoteCode(quote.sequential_number),
    clientId: quote.client_id,
    client,
    status: quote.status,
    validUntil: quote.valid_until,
    isExpired:
      quote.valid_until < todayIso &&
      quote.status !== "recusado" &&
      quote.status !== "cancelado" &&
      !linkedOrder,
    notes: quote.notes,
    subtotal: Number(quote.subtotal),
    itemDiscountTotal: Number(quote.item_discount_total),
    overallDiscount: Number(quote.overall_discount),
    total: Number(quote.total),
    items: (itemsRes.data ?? []).map(mapLineRow),
    linkedOrder: linkedOrder
      ? {
          id: linkedOrder.id,
          sequentialNumber: linkedOrder.sequential_number,
          documentCode: formatOrderCode(linkedOrder.sequential_number),
          status: linkedOrder.status,
          total: Number(linkedOrder.total),
          confirmedAt: linkedOrder.confirmed_at,
        }
      : null,
    history: mapHistoryRows(historyRows, actorsMap),
    createdAt: quote.created_at,
    updatedAt: quote.updated_at,
  };
}

export async function getOrderDetail(
  supabase: SupabaseClient<Database>,
  organizationId: string,
  orderId: string,
): Promise<OrderDetailView | null> {
  const [orderRes, orderItemsRes, historyRes] = await Promise.all([
    supabase
      .from("orders")
      .select("*")
      .eq("organization_id", organizationId)
      .eq("id", orderId)
      .maybeSingle(),
    supabase
      .from("order_items")
      .select("*")
      .eq("organization_id", organizationId)
      .eq("order_id", orderId)
      .order("sort_order", { ascending: true }),
    supabase
      .from("commercial_status_history")
      .select("*")
      .eq("organization_id", organizationId)
      .eq("order_id", orderId)
      .order("created_at", { ascending: false }),
  ]);

  if (orderRes.error) {
    if (orderRes.error.code === "42501") throw new AppError("FORBIDDEN");
    throw new AppError("INTERNAL_ERROR", "Falha ao carregar pedido.");
  }
  const order = orderRes.data;
  if (!order) return null;

  const [quoteRes, quoteItemsRes] = await Promise.all([
    supabase
      .from("quotes")
      .select("*")
      .eq("organization_id", organizationId)
      .eq("id", order.source_quote_id)
      .single(),
    supabase
      .from("quote_items")
      .select("*")
      .eq("organization_id", organizationId)
      .eq("quote_id", order.source_quote_id)
      .order("sort_order", { ascending: true }),
  ]);

  const historyRows = historyRes.data ?? [];
  const [clientsMap, actorsMap] = await Promise.all([
    fetchClientLabelsMap(supabase, [order.client_id]),
    fetchActorNamesMap(
      supabase,
      historyRows.map((h) => h.actor_id ?? ""),
    ),
  ]);

  const client: CommercialClientSummary = clientsMap.get(order.client_id) ?? {
    id: order.client_id,
    displayName: "Cliente não localizado",
    legalName: null,
    contactName: "",
    whatsapp: null,
    businessPhone: null,
    email: null,
    document: null,
    kind: "pj",
    addressLine: null,
  };

  const quote = quoteRes.data;
  const paymentTerms =
    order.payment_terms &&
    typeof order.payment_terms === "object" &&
    !Array.isArray(order.payment_terms) &&
    "method" in order.payment_terms
      ? (order.payment_terms as unknown as OrderPaymentTerms)
      : null;

  return {
    id: order.id,
    organizationId: order.organization_id,
    sequentialNumber: order.sequential_number,
    documentCode: formatOrderCode(order.sequential_number),
    sourceQuoteId: order.source_quote_id,
    sourceQuoteSequentialNumber: quote?.sequential_number ?? 0,
    sourceQuoteCode: quote
      ? formatQuoteCode(quote.sequential_number)
      : "ORC-ORIGEM",
    clientId: order.client_id,
    client,
    status: order.status,
    confirmedAt: order.confirmed_at,
    notes: order.notes,
    subtotal: Number(order.subtotal),
    itemDiscountTotal: Number(order.item_discount_total),
    overallDiscount: Number(order.overall_discount),
    total: Number(order.total),
    paymentTerms,
    items: (orderItemsRes.data ?? []).map(mapLineRow),
    preservedQuote: {
      id: order.source_quote_id,
      documentCode: quote
        ? formatQuoteCode(quote.sequential_number)
        : "ORC-ORIGEM",
      validUntil: quote?.valid_until ?? order.created_at.slice(0, 10),
      notes: quote?.notes ?? null,
      subtotal: Number(quote?.subtotal ?? 0),
      itemDiscountTotal: Number(quote?.item_discount_total ?? 0),
      overallDiscount: Number(quote?.overall_discount ?? 0),
      total: Number(quote?.total ?? 0),
      createdAt: quote?.created_at ?? order.created_at,
      items: (quoteItemsRes.data ?? []).map(mapLineRow),
    },
    history: mapHistoryRows(historyRows, actorsMap),
    createdAt: order.created_at,
    updatedAt: order.updated_at,
  };
}

export async function createQuote(
  supabase: SupabaseClient<Database>,
  payload: ValidatedQuotePayload,
): Promise<{ quoteId: string; sequentialNumber: number }> {
  const { data, error } = await supabase.rpc("create_commercial_quote", {
    p_client_id: payload.clientId,
    p_valid_until: payload.validUntil,
    p_notes: payload.notes,
    p_overall_discount: payload.computed.overallDiscountDecimal,
    p_items: buildRpcLinesPayload(payload.computed.lines),
  });

  if (error || !data || typeof data !== "object" || Array.isArray(data)) {
    throw mapRpcCommercialError(error ?? {});
  }
  const res = data as { quoteId?: string; sequentialNumber?: number };
  if (!res.quoteId || !res.sequentialNumber) {
    throw new AppError("INTERNAL_ERROR", "Resposta inválida ao criar orçamento.");
  }
  return { quoteId: res.quoteId, sequentialNumber: res.sequentialNumber };
}

export async function updateQuote(
  supabase: SupabaseClient<Database>,
  quoteId: string,
  payload: ValidatedQuotePayload,
): Promise<{ quoteId: string; sequentialNumber: number }> {
  const { data, error } = await supabase.rpc("update_commercial_quote", {
    p_quote_id: quoteId,
    p_client_id: payload.clientId,
    p_valid_until: payload.validUntil,
    p_notes: payload.notes,
    p_overall_discount: payload.computed.overallDiscountDecimal,
    p_items: buildRpcLinesPayload(payload.computed.lines),
  });

  if (error || !data || typeof data !== "object" || Array.isArray(data)) {
    throw mapRpcCommercialError(error ?? {});
  }
  const res = data as { quoteId?: string; sequentialNumber?: number };
  return {
    quoteId: res.quoteId ?? quoteId,
    sequentialNumber: res.sequentialNumber ?? 0,
  };
}

export async function transitionQuoteStatus(
  supabase: SupabaseClient<Database>,
  quoteId: string,
  nextStatus: QuoteStatus,
  note?: string | null,
): Promise<{ quoteId: string; status: QuoteStatus }> {
  const { data, error } = await supabase.rpc("transition_quote_status", {
    p_quote_id: quoteId,
    p_next_status: nextStatus,
    p_note: note ?? null,
  });

  if (error || !data || typeof data !== "object" || Array.isArray(data)) {
    throw mapRpcCommercialError(error ?? {});
  }

  // SPEC-07: Lembrete opcional configurável quando orçamento é marcado como enviado
  if (typeof supabase.from === "function") {
    try {
      const { data: quoteRow } = await supabase
        .from("quotes")
        .select("id, sequential_number, client_id, valid_until, created_by")
        .eq("id", quoteId)
        .maybeSingle();
      if (quoteRow?.created_by) {
        const { data: pref } = await supabase
          .from("notification_preferences")
          .select("quote_reminders_enabled")
          .eq("user_id", quoteRow.created_by)
          .maybeSingle();
        const active =
          Boolean(pref?.quote_reminders_enabled) && nextStatus === "enviado";
        await supabase.rpc("sync_system_reminders_for_source", {
          p_source_type: "quote",
          p_source_id: quoteRow.id,
          p_owner_user_ids: [quoteRow.created_by],
          p_client_id: quoteRow.client_id,
          p_title: `Acompanhar orçamento ${formatQuoteCode(quoteRow.sequential_number)}`,
          p_description: `Proposta enviada com validade até ${quoteRow.valid_until.split("-").reverse().join("/")}.`,
          p_due_at: `${quoteRow.valid_until}T12:00:00Z`,
          p_active: active,
        });
      }
    } catch {
      // Silencioso se cliente mock/parcial
    }
  }

  return { quoteId, status: nextStatus };
}

export async function convertQuoteToOrder(
  supabase: SupabaseClient<Database>,
  quoteId: string,
  payload: ValidatedConvertOrderPayload,
): Promise<{
  orderId: string;
  orderSequentialNumber: number;
  sourceQuoteId: string;
}> {
  const { data, error } = await supabase.rpc("convert_quote_to_order", {
    p_quote_id: quoteId,
    p_notes: payload.notes,
    p_overall_discount: payload.computed.overallDiscountDecimal,
    p_items: buildRpcLinesPayload(payload.computed.lines),
    p_payment_terms: payload.paymentTerms as unknown as Json,
  });

  if (error || !data || typeof data !== "object" || Array.isArray(data)) {
    throw mapRpcCommercialError(error ?? {});
  }
  const res = data as {
    orderId?: string;
    orderSequentialNumber?: number;
    sourceQuoteId?: string;
  };
  if (!res.orderId || !res.orderSequentialNumber) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Resposta inválida ao converter orçamento em pedido.",
    );
  }
  return {
    orderId: res.orderId,
    orderSequentialNumber: res.orderSequentialNumber,
    sourceQuoteId: res.sourceQuoteId ?? quoteId,
  };
}

export async function transitionOrderStatus(
  supabase: SupabaseClient<Database>,
  orderId: string,
  nextStatus: OrderStatus,
  note?: string | null,
): Promise<{ orderId: string; status: OrderStatus }> {
  const { data, error } = await supabase.rpc("transition_order_status", {
    p_order_id: orderId,
    p_next_status: nextStatus,
    p_note: note ?? null,
  });

  if (error || !data || typeof data !== "object" || Array.isArray(data)) {
    throw mapRpcCommercialError(error ?? {});
  }
  return { orderId, status: nextStatus };
}

/**
 * Contrato da aba Orçamentos/Pedidos dentro da ficha de Cliente (SPEC-03 + SPEC-06).
 */
export async function listCommercialRecordsForClientTab(
  supabase: SupabaseClient<Database>,
  ctx: ServerSessionContext,
  clientId: string,
): Promise<{
  hasOrcamentosPermission: boolean;
  items: ClientCommercialTabRecord[];
}> {
  if (!hasModulePermission(ctx, "orcamentos", "view")) {
    return { hasOrcamentosPermission: false, items: [] };
  }

  const [quotesRes, ordersRes] = await Promise.all([
    supabase
      .from("quotes")
      .select("*")
      .eq("organization_id", ctx.organizationId)
      .eq("client_id", clientId)
      .order("created_at", { ascending: false })
      .limit(30),
    supabase
      .from("orders")
      .select("*")
      .eq("organization_id", ctx.organizationId)
      .eq("client_id", clientId)
      .order("created_at", { ascending: false })
      .limit(30),
  ]);

  const quotes = quotesRes.data ?? [];
  const orders = ordersRes.data ?? [];
  const orderByQuote = new Map<string, OrderRow>();
  const quoteById = new Map<string, QuoteRow>();
  for (const q of quotes) quoteById.set(q.id, q);
  for (const o of orders) orderByQuote.set(o.source_quote_id, o);

  const items: ClientCommercialTabRecord[] = [];
  for (const o of orders) {
    const src = quoteById.get(o.source_quote_id);
    items.push({
      entityKind: "order",
      entityId: o.id,
      documentCode: formatOrderCode(o.sequential_number),
      status: o.status,
      statusLabel: ORDER_STATUS_LABELS[o.status],
      referenceDate: o.confirmed_at.slice(0, 10),
      validUntil: null,
      sourceQuoteCode: src ? formatQuoteCode(src.sequential_number) : null,
      convertedOrderCode: null,
      total: Number(o.total),
      createdAt: o.created_at,
    });
  }
  for (const q of quotes) {
    const linked = orderByQuote.get(q.id);
    items.push({
      entityKind: "quote",
      entityId: q.id,
      documentCode: formatQuoteCode(q.sequential_number),
      status: q.status,
      statusLabel: QUOTE_STATUS_LABELS[q.status],
      referenceDate: q.created_at.slice(0, 10),
      validUntil: q.valid_until,
      sourceQuoteCode: null,
      convertedOrderCode: linked
        ? formatOrderCode(linked.sequential_number)
        : null,
      total: Number(q.total),
      createdAt: q.created_at,
    });
  }

  items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return { hasOrcamentosPermission: true, items };
}

