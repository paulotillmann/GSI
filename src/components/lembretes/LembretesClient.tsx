"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { formatDateTimeBr } from "@/lib/format/br";
import type { ClientSummaryOption } from "@/lib/crm/types";
import {
  REMINDER_ORIGIN_LABELS,
  REMINDER_SOURCE_LABELS,
  REMINDER_STATUS_LABELS,
  type LembretesDashboardData,
  type ReminderSourceType,
  type ReminderStatus,
  type ReminderView,
} from "@/lib/lembretes/types";
import {
  buildCalendarPeriod,
  formatShortDayHeader,
  getSaoPauloDateKey,
  getSaoPauloTimeKey,
  stepAnchorDateKey,
  type CalendarPeriodDescriptor,
} from "@/lib/agenda/timezone";
import type { CalendarViewMode } from "@/lib/agenda/types";
import { EmptyState, StatusPill } from "@/components/ds/StatusStates";
import { ReminderFormModal } from "@/components/lembretes/ReminderFormModal";

interface LembretesClientProps {
  initialData: LembretesDashboardData;
  clients: ClientSummaryOption[];
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
}

const WEEKDAY_HEADERS = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];

function getStatusTone(status: ReminderStatus, isOverdue: boolean) {
  if (status === "done") return "good" as const;
  if (status === "cancelled") return "bad" as const;
  if (isOverdue) return "warn" as const;
  return "info" as const;
}

function getOutboxTone(status: string) {
  switch (status) {
    case "sent":
      return "good" as const;
    case "failed":
    case "skipped_no_phone":
      return "warn" as const;
    case "cancelled":
      return "bad" as const;
    default:
      return "neutral" as const;
  }
}

export function LembretesClient({
  initialData,
  clients,
  canCreate,
  canEdit,
  canDelete,
}: LembretesClientProps) {
  const [data, setData] = useState<LembretesDashboardData>(initialData);
  const [activeTab, setActiveTab] = useState<
    "reminders" | "summary" | "preferences"
  >("reminders");
  const [statusFilter, setStatusFilter] = useState<ReminderStatus | "all">(
    "pending",
  );
  const [sourceFilter, setSourceFilter] = useState<ReminderSourceType | "all">(
    "all",
  );
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<"create" | "edit">("create");
  const [editingReminder, setEditingReminder] = useState<ReminderView | null>(
    null,
  );

  const todayKey = getSaoPauloDateKey();
  const [displayMode, setDisplayMode] = useState<"calendar" | "table">(
    "calendar",
  );
  const [viewMode, setViewMode] = useState<CalendarViewMode>("week");
  const [anchorDateKey, setAnchorDateKey] = useState<string>(() =>
    getSaoPauloDateKey(),
  );
  const [formDefaultDateKey, setFormDefaultDateKey] = useState<string>(() =>
    getSaoPauloDateKey(),
  );
  const [period, setPeriod] = useState<CalendarPeriodDescriptor>(() =>
    buildCalendarPeriod("week", getSaoPauloDateKey()),
  );

  // Preferências pessoais
  const [dailyEnabled, setDailyEnabled] = useState(
    initialData.preferences.dailySummaryEnabled,
  );
  const [dailyTime, setDailyTime] = useState(
    initialData.preferences.dailySummaryTime,
  );
  const [quoteRemindersEnabled, setQuoteRemindersEnabled] = useState(
    initialData.preferences.quoteRemindersEnabled,
  );
  const [whatsappEnabled, setWhatsappEnabled] = useState(
    initialData.preferences.whatsappNotificationsEnabled,
  );
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [queueingSummary, setQueueingSummary] = useState(false);

  const [toast, setToast] = useState<{ text: string; warn?: boolean } | null>(
    null,
  );
  const isFirstMount = useRef(true);

  const notify = useCallback((text: string, warn = false) => {
    setToast({ text, warn });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 4500);
    return () => window.clearTimeout(t);
  }, [toast]);

  const fetchDashboard = useCallback(
    async (params: {
      status: ReminderStatus | "all";
      sourceType: ReminderSourceType | "all";
      search: string;
    }) => {
      setLoading(true);
      try {
        const qs = new URLSearchParams();
        if (params.status !== "all") qs.set("status", params.status);
        if (params.sourceType !== "all")
          qs.set("sourceType", params.sourceType);
        if (params.search.trim()) qs.set("search", params.search.trim());

        const response = await fetch(
          `/api/lembretes/reminders?${qs.toString()}`,
          { cache: "no-store" },
        );
        const json = (await response.json().catch(() => ({}))) as {
          ok?: boolean;
          reminders?: LembretesDashboardData["reminders"];
          counts?: LembretesDashboardData["counts"];
          preferences?: LembretesDashboardData["preferences"];
          summaryPreview?: LembretesDashboardData["summaryPreview"];
          outboxItems?: LembretesDashboardData["outboxItems"];
          evolutionActive?: boolean;
          hasOwnerPhone?: boolean;
        };
        if (response.ok && json.ok && json.reminders && json.counts) {
          setData({
            reminders: json.reminders,
            counts: json.counts,
            preferences: json.preferences ?? data.preferences,
            summaryPreview: json.summaryPreview ?? data.summaryPreview,
            outboxItems: json.outboxItems ?? data.outboxItems,
            evolutionActive: Boolean(json.evolutionActive),
            hasOwnerPhone: Boolean(json.hasOwnerPhone),
          });
        }
      } finally {
        setLoading(false);
      }
    },
    [data.outboxItems, data.preferences, data.summaryPreview],
  );

  useEffect(() => {
    if (isFirstMount.current) {
      isFirstMount.current = false;
      return;
    }
    const timer = window.setTimeout(() => {
      void fetchDashboard({
        status: statusFilter,
        sourceType: sourceFilter,
        search,
      });
    }, 200);
    return () => window.clearTimeout(timer);
  }, [statusFilter, sourceFilter, search, fetchDashboard]);

  const remindersByDayKey = useMemo(() => {
    const map = new Map<string, ReminderView[]>();
    for (const item of data.reminders) {
      const list = map.get(item.dueDateKey) ?? [];
      list.push(item);
      map.set(item.dueDateKey, list);
    }
    return map;
  }, [data.reminders]);

  const activeMonthPrefix = anchorDateKey.slice(0, 7);

  function handleViewModeChange(nextMode: CalendarViewMode) {
    setViewMode(nextMode);
    setPeriod(buildCalendarPeriod(nextMode, anchorDateKey));
  }

  function handleAnchorDateChange(nextKey: string) {
    setAnchorDateKey(nextKey);
    setPeriod(buildCalendarPeriod(viewMode, nextKey));
  }

  function openCreateForDate(dayKey: string) {
    setFormDefaultDateKey(dayKey);
    setEditingReminder(null);
    setModalMode("create");
    setModalOpen(true);
  }

  function handleCardClick(rem: ReminderView) {
    if (
      canEdit &&
      (rem.sourceType === "manual" || rem.sourceType === "agent_whatsapp")
    ) {
      setEditingReminder(rem);
      setModalMode("edit");
      setModalOpen(true);
    } else if (rem.sourceType === "appointment") {
      notify(`Lembrete sincronizado da Agenda: "${rem.title}".`);
    } else if (rem.sourceType === "crm_next_contact") {
      notify(`Lembrete de próximo contato CRM: "${rem.title}".`);
    } else if (rem.sourceType === "quote") {
      notify(`Lembrete de acompanhamento de proposta: "${rem.title}".`);
    }
  }

  async function handleSetStatus(id: string, nextStatus: ReminderStatus) {
    setBusyId(id);
    try {
      const response = await fetch(`/api/lembretes/reminders/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "set_status", status: nextStatus }),
      });
      const json = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: { message?: string };
      };
      if (!response.ok || !json.ok) {
        notify(
          json.error?.message ?? "Não foi possível atualizar o lembrete.",
          true,
        );
        return;
      }
      await fetchDashboard({
        status: statusFilter,
        sourceType: sourceFilter,
        search,
      });
      notify(
        nextStatus === "done"
          ? "Lembrete marcado como concluído."
          : nextStatus === "cancelled"
            ? "Lembrete cancelado."
            : "Lembrete reaberto.",
      );
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(id: string) {
    setBusyId(id);
    try {
      const response = await fetch(`/api/lembretes/reminders/${id}`, {
        method: "DELETE",
      });
      const json = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: { message?: string };
      };
      if (!response.ok || !json.ok) {
        notify(
          json.error?.message ?? "Não foi possível excluir o lembrete.",
          true,
        );
        return;
      }
      await fetchDashboard({
        status: statusFilter,
        sourceType: sourceFilter,
        search,
      });
      notify("Lembrete removido.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleEnqueueSummaryToday() {
    setQueueingSummary(true);
    try {
      const response = await fetch("/api/lembretes/summary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dateKey: data.summaryPreview.dateKey }),
      });
      const json = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        queued?: boolean;
        deduped?: boolean;
        status?: string;
        error?: { message?: string };
      };
      if (!response.ok || !json.ok) {
        notify(
          json.error?.message ?? "Erro ao agendar resumo diário na fila.",
          true,
        );
        return;
      }
      await fetchDashboard({
        status: statusFilter,
        sourceType: sourceFilter,
        search,
      });
      if (json.deduped) {
        notify(
          "Resumo diário de hoje já estava agendado na fila (idempotência).",
          true,
        );
      } else if (json.status === "skipped_no_phone") {
        notify(
          "Resumo registrado como ignorado: usuário sem telefone WhatsApp cadastrado.",
          true,
        );
      } else {
        notify(
          data.evolutionActive
            ? "Resumo diário agendado na notification_outbox."
            : "Resumo diário agendado na fila (aguardando conector Evolution da SPEC-08).",
        );
      }
    } finally {
      setQueueingSummary(false);
    }
  }

  async function handleSavePreferences(event: React.FormEvent) {
    event.preventDefault();
    setSavingPrefs(true);
    try {
      const response = await fetch("/api/lembretes/preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dailySummaryEnabled: dailyEnabled,
          dailySummaryTime: dailyTime,
          quoteRemindersEnabled,
          whatsappNotificationsEnabled: whatsappEnabled,
        }),
      });
      const json = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: { message?: string };
      };
      if (!response.ok || !json.ok) {
        notify(
          json.error?.message ?? "Não foi possível salvar preferências.",
          true,
        );
        return;
      }
      await fetchDashboard({
        status: statusFilter,
        sourceType: sourceFilter,
        search,
      });
      notify("Preferências pessoais de lembretes e resumo atualizadas.");
    } finally {
      setSavingPrefs(false);
    }
  }

  function renderDayView() {
    const dayItems = remindersByDayKey.get(anchorDateKey) ?? [];
    if (dayItems.length === 0) {
      return (
        <EmptyState
          title="Nenhum lembrete para este dia"
          description="Você não possui lembretes agendados nesta data."
          action={
            canCreate ? (
              <button
                type="button"
                className="btn btn--primary"
                onClick={() => openCreateForDate(anchorDateKey)}
              >
                + Criar lembrete neste dia
              </button>
            ) : undefined
          }
        />
      );
    }

    return (
      <div className="cal-day-list">
        {dayItems.map((rem) => {
          const isEditable =
            canEdit &&
            (rem.sourceType === "manual" ||
              rem.sourceType === "agent_whatsapp");

          return (
            <div
              key={rem.id}
              className={`cal-day-item ${rem.status === "done" ? "is-done" : ""} ${rem.status === "cancelled" ? "is-cancelled" : ""}`}
            >
              <div className="cal-day-item__time">
                <strong>{getSaoPauloTimeKey(rem.dueAt)}</strong>
                <span
                  className="pill pill--plain"
                  style={{
                    fontSize: 10,
                    padding: "2px 6px",
                    lineHeight: "1.2",
                    alignSelf: "flex-start",
                  }}
                >
                  {REMINDER_SOURCE_LABELS[rem.sourceType]}
                </span>
              </div>

              <div style={{ minWidth: 0 }}>
                <div
                  style={{
                    fontWeight: 700,
                    fontSize: "var(--fs-md)",
                    textDecoration:
                      rem.status === "done" ? "line-through" : "none",
                    opacity: rem.status === "done" ? 0.75 : 1,
                  }}
                >
                  {rem.title}
                </div>
                {rem.description ? (
                  <div
                    className="muted"
                    style={{ fontSize: "var(--fs-xs)", marginTop: 3 }}
                  >
                    {rem.description}
                  </div>
                ) : null}
                {rem.clientName ? (
                  <div style={{ marginTop: 4 }}>
                    {rem.clientId ? (
                      <Link
                        href={`/clientes/${rem.clientId}`}
                        className="linkbtn"
                        style={{ fontSize: "var(--fs-xs)" }}
                      >
                        👤 {rem.clientName}
                      </Link>
                    ) : (
                      <span
                        className="muted"
                        style={{ fontSize: "var(--fs-xs)" }}
                      >
                        👤 {rem.clientName}
                      </span>
                    )}
                  </div>
                ) : null}
              </div>

              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  flexWrap: "wrap",
                  justifyContent: "flex-end",
                }}
              >
                <StatusPill tone={getStatusTone(rem.status, rem.isOverdue)}>
                  {rem.isOverdue
                    ? "Atrasado"
                    : REMINDER_STATUS_LABELS[rem.status]}
                </StatusPill>

                {canEdit && rem.status === "pending" ? (
                  <button
                    type="button"
                    className="btn btn--sm btn--primary"
                    disabled={busyId === rem.id}
                    onClick={() => void handleSetStatus(rem.id, "done")}
                  >
                    Concluir
                  </button>
                ) : null}

                {canEdit && rem.status !== "pending" ? (
                  <button
                    type="button"
                    className="btn btn--sm"
                    disabled={busyId === rem.id}
                    onClick={() => void handleSetStatus(rem.id, "pending")}
                  >
                    Reabrir
                  </button>
                ) : null}

                {isEditable ? (
                  <button
                    type="button"
                    className="btn btn--sm"
                    disabled={busyId === rem.id}
                    onClick={() => {
                      setEditingReminder(rem);
                      setModalMode("edit");
                      setModalOpen(true);
                    }}
                  >
                    Editar
                  </button>
                ) : null}

                {canDelete && isEditable ? (
                  <button
                    type="button"
                    className="btn btn--sm btn--ghost btn--danger"
                    disabled={busyId === rem.id}
                    onClick={() => void handleDelete(rem.id)}
                  >
                    Excluir
                  </button>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  function renderWeekView() {
    return (
      <div className="cal-week">
        {period.dayKeys.map((dayKey) => {
          const header = formatShortDayHeader(dayKey);
          const dayItems = remindersByDayKey.get(dayKey) ?? [];
          const isToday = dayKey === todayKey;

          return (
            <div
              key={dayKey}
              className={`cal-col ${isToday ? "is-today" : ""}`}
            >
              <div className="cal-col__head">
                <div>
                  <div className="cal-col__dow">{header.weekday}</div>
                  <div className="cal-col__num">
                    {header.dayNumber} {header.monthShort}
                  </div>
                </div>
                {canCreate ? (
                  <button
                    type="button"
                    className="ibtn ibtn--sm ibtn--flat"
                    title={`Criar lembrete em ${header.dayNumber}/${header.monthShort}`}
                    aria-label={`Criar lembrete em ${dayKey}`}
                    onClick={() => openCreateForDate(dayKey)}
                  >
                    +
                  </button>
                ) : null}
              </div>

              <div className="cal-col__list">
                {dayItems.length === 0 ? (
                  <span
                    className="muted"
                    style={{ fontSize: "var(--fs-xs)", padding: "6px 2px" }}
                  >
                    Sem lembretes
                  </span>
                ) : (
                  dayItems.map((rem) => {
                    const isEditable =
                      canEdit &&
                      (rem.sourceType === "manual" ||
                        rem.sourceType === "agent_whatsapp");

                    return (
                      <div
                        key={rem.id}
                        role="button"
                        tabIndex={0}
                        className={`cal-card ${rem.status === "done" ? "is-done" : ""} ${rem.status === "cancelled" ? "is-cancelled" : ""}`}
                        onClick={() => handleCardClick(rem)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            handleCardClick(rem);
                          }
                        }}
                        style={{
                          cursor: isEditable ? "pointer" : "default",
                        }}
                        title={
                          isEditable
                            ? "Clique para editar o lembrete"
                            : `${REMINDER_SOURCE_LABELS[rem.sourceType]} (sincronizado)`
                        }
                      >
                        <div className="cal-card__top">
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: 6,
                              minWidth: 0,
                            }}
                          >
                            <span
                              style={{
                                fontWeight: 700,
                                whiteSpace: "nowrap",
                              }}
                            >
                              {getSaoPauloTimeKey(rem.dueAt)}
                            </span>
                            <StatusPill
                              tone={getStatusTone(rem.status, rem.isOverdue)}
                            >
                              {rem.isOverdue
                                ? "Atrasado"
                                : REMINDER_STATUS_LABELS[rem.status]}
                            </StatusPill>
                          </div>

                          {canEdit ? (
                            <button
                              type="button"
                              className={`ibtn ibtn--sm ${rem.status === "done" ? "btn--good" : "ibtn--flat"}`}
                              title={
                                rem.status === "done"
                                  ? "Reabrir lembrete"
                                  : "Marcar como concluído"
                              }
                              aria-label={
                                rem.status === "done"
                                  ? "Reabrir lembrete"
                                  : "Marcar como concluído"
                              }
                              style={{
                                width: 24,
                                height: 24,
                                borderRadius: "50%",
                                padding: 0,
                                display: "inline-flex",
                                alignItems: "center",
                                justifyContent: "center",
                                background:
                                  rem.status === "done"
                                    ? "var(--good-bg, #e8f5e9)"
                                    : "var(--card-2, #f5f5f5)",
                                color:
                                  rem.status === "done"
                                    ? "var(--good, #2e7d32)"
                                    : "var(--muted)",
                                border:
                                  rem.status === "done"
                                    ? "1px solid var(--good)"
                                    : "1px solid var(--line)",
                                fontSize: 13,
                                fontWeight: 700,
                                cursor: "pointer",
                                flexShrink: 0,
                              }}
                              disabled={busyId === rem.id}
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleSetStatus(
                                  rem.id,
                                  rem.status === "done" ? "pending" : "done",
                                );
                              }}
                            >
                              {rem.status === "done" ? "✓" : "○"}
                            </button>
                          ) : null}
                        </div>

                        <div className="cal-card__title">{rem.title}</div>

                        {rem.description ? (
                          <div
                            style={{
                              fontSize: "var(--fs-2xs)",
                              color: "var(--muted)",
                              lineHeight: 1.3,
                              display: "-webkit-box",
                              WebkitLineClamp: 2,
                              WebkitBoxOrient: "vertical",
                              overflow: "hidden",
                            }}
                          >
                            {rem.description}
                          </div>
                        ) : null}

                        <div
                          className="cal-card__foot"
                          style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: 6,
                            marginTop: 4,
                            minWidth: 0,
                          }}
                        >
                          <span
                            className="pill pill--plain"
                            style={{
                              fontSize: 10,
                              padding: "2px 6px",
                              lineHeight: "1.2",
                              flexShrink: 0,
                            }}
                          >
                            {REMINDER_SOURCE_LABELS[rem.sourceType]}
                          </span>

                          {rem.clientName ? (
                            rem.clientId ? (
                              <Link
                                href={`/clientes/${rem.clientId}`}
                                className="linkbtn"
                                style={{
                                  fontSize: 11,
                                  maxWidth: 105,
                                  overflow: "hidden",
                                  textOverflow: "ellipsis",
                                  whiteSpace: "nowrap",
                                }}
                                onClick={(e) => e.stopPropagation()}
                                title={`Cliente: ${rem.clientName}`}
                              >
                                👤 {rem.clientName}
                              </Link>
                            ) : (
                              <span
                                className="muted"
                                style={{
                                  fontSize: 11,
                                  maxWidth: 105,
                                  overflow: "hidden",
                                  textOverflow: "ellipsis",
                                  whiteSpace: "nowrap",
                                }}
                                title={`Cliente: ${rem.clientName}`}
                              >
                                👤 {rem.clientName}
                              </span>
                            )
                          ) : null}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  function renderMonthView() {
    return (
      <>
        <div className="cal-month-head">
          {WEEKDAY_HEADERS.map((wd) => (
            <span key={wd}>{wd}</span>
          ))}
        </div>
        <div className="cal-month">
          {period.dayKeys.map((dayKey) => {
            const isOutside = !dayKey.startsWith(activeMonthPrefix);
            const isToday = dayKey === todayKey;
            const dayItems = remindersByDayKey.get(dayKey) ?? [];
            const visibleItems = dayItems.slice(0, 3);
            const hiddenCount = dayItems.length - visibleItems.length;

            return (
              <div
                key={dayKey}
                className={`cal-cell ${isOutside ? "is-outside" : ""} ${isToday ? "is-today" : ""}`}
              >
                <div className="cal-cell__head">
                  <button
                    type="button"
                    className="cal-cell__day"
                    onClick={() => {
                      setAnchorDateKey(dayKey);
                      setPeriod(buildCalendarPeriod("day", dayKey));
                      setViewMode("day");
                    }}
                    title="Abrir visão do dia"
                  >
                    {dayKey.slice(8, 10)}
                  </button>
                  {canCreate && !isOutside ? (
                    <button
                      type="button"
                      className="ibtn ibtn--sm ibtn--flat"
                      style={{ width: 24, height: 24 }}
                      aria-label={`Novo lembrete em ${dayKey}`}
                      onClick={() => openCreateForDate(dayKey)}
                    >
                      +
                    </button>
                  ) : null}
                </div>

                {visibleItems.map((rem) => {
                  const isEditable =
                    canEdit &&
                    (rem.sourceType === "manual" ||
                      rem.sourceType === "agent_whatsapp");

                  return (
                    <button
                      key={rem.id}
                      type="button"
                      className={`cal-event ${rem.status === "done" ? "is-done" : ""} ${rem.status === "cancelled" ? "is-cancelled" : ""}`}
                      onClick={() => handleCardClick(rem)}
                      title={`${getSaoPauloTimeKey(rem.dueAt)} — ${rem.title} (${REMINDER_SOURCE_LABELS[rem.sourceType]})${rem.clientName ? ` · ${rem.clientName}` : ""}`}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 4,
                        cursor: isEditable ? "pointer" : "default",
                      }}
                    >
                      <span
                        style={{
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {getSaoPauloTimeKey(rem.dueAt)} {rem.title}
                      </span>
                      {rem.status === "done" ? (
                        <span
                          style={{
                            fontSize: 10,
                            color: "var(--good)",
                            fontWeight: 700,
                            flexShrink: 0,
                          }}
                        >
                          ✓
                        </span>
                      ) : null}
                    </button>
                  );
                })}

                {hiddenCount > 0 ? (
                  <button
                    type="button"
                    className="linkbtn"
                    style={{ textAlign: "left", fontSize: 11 }}
                    onClick={() => {
                      setAnchorDateKey(dayKey);
                      setPeriod(buildCalendarPeriod("day", dayKey));
                      setViewMode("day");
                    }}
                  >
                    +{hiddenCount} mais
                  </button>
                ) : null}
              </div>
            );
          })}
        </div>
      </>
    );
  }

  return (
    <section>
      <div className="phead">
        <div className="phead__text">
          <h1>Lembretes</h1>
          <p>
            Lembretes pessoais sincronizados com sua Agenda e CRM, mais resumo
            diário pessoal às {data.preferences.dailySummaryTime} (
            {data.preferences.timezone}).
          </p>
        </div>
        <div className="phead__actions">
          {canCreate ? (
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => {
                setFormDefaultDateKey(todayKey);
                setEditingReminder(null);
                setModalMode("create");
                setModalOpen(true);
              }}
            >
              + Novo Lembrete
            </button>
          ) : null}
        </div>
      </div>

      {/* KPIs */}
      <div className="kpis kpis--scroll" aria-label="Resumo de lembretes">
        <article className="kpi" data-tile="1">
          <div className="kpi__head">
            <span className="kpi__label">Pendentes</span>
          </div>
          <div className="kpi__value">{data.counts.pending}</div>
          <div className="kpi__foot">
            <span className="kpi__comp">Seus lembretes ativos</span>
          </div>
        </article>

        <article className="kpi" data-tile="2">
          <div className="kpi__head">
            <span className="kpi__label">Atrasados</span>
          </div>
          <div className="kpi__value">{data.counts.overdue}</div>
          <div className="kpi__foot">
            <span className="kpi__comp">Vencidos antes de agora</span>
          </div>
        </article>

        <article className="kpi" data-tile="3">
          <div className="kpi__head">
            <span className="kpi__label">Para Hoje</span>
          </div>
          <div className="kpi__value">{data.counts.today}</div>
          <div className="kpi__foot">
            <span className="kpi__comp">Fuso America/Sao_Paulo</span>
          </div>
        </article>

        <article className="kpi" data-tile="4">
          <div className="kpi__head">
            <span className="kpi__label">Concluídos</span>
          </div>
          <div className="kpi__value">{data.counts.done}</div>
          <div className="kpi__foot">
            <span className="kpi__comp">
              {data.counts.cancelled} cancelado(s)
            </span>
          </div>
        </article>
      </div>

      {/* Abas */}
      <div className="tabs" role="tablist" style={{ marginBottom: 16 }}>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "reminders"}
          className="tabs__item"
          onClick={() => setActiveTab("reminders")}
        >
          Meus Lembretes ({data.counts.pending})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "summary"}
          className="tabs__item"
          onClick={() => setActiveTab("summary")}
        >
          Resumo Diário {data.preferences.dailySummaryTime}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "preferences"}
          className="tabs__item"
          onClick={() => setActiveTab("preferences")}
        >
          Preferências
        </button>
      </div>

      {activeTab === "reminders" ? (
        <>
          <div className="card" style={{ marginBottom: 16 }}>
            <div className="toolbar">
              <div className="searchbox">
                <input
                  type="search"
                  className="input"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar por título, cliente ou observação..."
                  aria-label="Buscar lembretes"
                />
              </div>

              <div className="chips" role="group" aria-label="Filtrar status">
                {(
                  [
                    ["pending", "Pendentes", data.counts.pending],
                    ["done", "Concluídos", data.counts.done],
                    ["cancelled", "Cancelados", data.counts.cancelled],
                    ["all", "Todos", null],
                  ] as const
                ).map(([key, label, count]) => (
                  <button
                    key={key}
                    type="button"
                    className="chip"
                    aria-pressed={statusFilter === key}
                    onClick={() => setStatusFilter(key)}
                  >
                    {label}
                    {count !== null ? (
                      <span className="badge">{count}</span>
                    ) : null}
                  </button>
                ))}
              </div>

              <select
                className="select select--sm"
                value={sourceFilter}
                onChange={(e) =>
                  setSourceFilter(e.target.value as ReminderSourceType | "all")
                }
                aria-label="Filtrar origem"
                style={{ width: "auto", minWidth: 180 }}
              >
                <option value="all">Todas as origens</option>
                <option value="manual">Manual</option>
                <option value="appointment">Agenda (Obrigatório)</option>
                <option value="crm_next_contact">Próximo Contato CRM</option>
                <option value="quote">Orçamento Enviado</option>
                <option value="agent_whatsapp">Agente WhatsApp</option>
              </select>

              <div
                className="seg"
                role="group"
                aria-label="Formato de exibição"
                style={{ marginLeft: "auto" }}
              >
                <button
                  type="button"
                  className="seg__btn"
                  aria-pressed={displayMode === "calendar"}
                  onClick={() => setDisplayMode("calendar")}
                  title="Visualização em Calendário"
                >
                  Calendário
                </button>
                <button
                  type="button"
                  className="seg__btn"
                  aria-pressed={displayMode === "table"}
                  onClick={() => setDisplayMode("table")}
                  title="Visualização em Tabela"
                >
                  Tabela
                </button>
              </div>
            </div>
          </div>

          <section className="card">
            {displayMode === "calendar" ? (
              <>
                <div className="cal-bar">
                  <div className="cal-bar__nav">
                    <button
                      type="button"
                      className="btn btn--sm"
                      onClick={() =>
                        handleAnchorDateChange(
                          stepAnchorDateKey(viewMode, anchorDateKey, -1),
                        )
                      }
                    >
                      ← Anterior
                    </button>
                    <button
                      type="button"
                      className="btn btn--sm"
                      onClick={() => handleAnchorDateChange(todayKey)}
                    >
                      Hoje
                    </button>
                    <button
                      type="button"
                      className="btn btn--sm"
                      onClick={() =>
                        handleAnchorDateChange(
                          stepAnchorDateKey(viewMode, anchorDateKey, 1),
                        )
                      }
                    >
                      Próximo →
                    </button>
                    <span className="cal-bar__title">{period.titleLabel}</span>
                    {loading ? (
                      <span className="pill pill--plain">Atualizando...</span>
                    ) : null}
                  </div>

                  <div className="cal-bar__controls">
                    <div
                      className="seg"
                      role="group"
                      aria-label="Modo de visualização"
                    >
                      {(
                        [
                          ["day", "Dia"],
                          ["week", "Semana"],
                          ["month", "Mês"],
                        ] as const
                      ).map(([modeKey, label]) => (
                        <button
                          key={modeKey}
                          type="button"
                          className="seg__btn"
                          aria-pressed={viewMode === modeKey}
                          onClick={() => handleViewModeChange(modeKey)}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {viewMode === "day" && renderDayView()}
                {viewMode === "week" && renderWeekView()}
                {viewMode === "month" && renderMonthView()}
              </>
            ) : data.reminders.length === 0 ? (
              <EmptyState
                title="Nenhum lembrete nesta visualização"
                description={
                  loading
                    ? "Carregando lembretes..."
                    : "Crie um lembrete manual ou registre compromissos na Agenda e próximos contatos no CRM."
                }
              />
            ) : (
              <div style={{ overflowX: "auto" }}>
                <table className="table">
                  <thead>
                    <tr>
                      <th>Lembrete</th>
                      <th>Origem</th>
                      <th>Cliente</th>
                      <th>Horário</th>
                      <th>Status</th>
                      <th className="r">Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.reminders.map((rem) => (
                      <tr key={rem.id}>
                        <td>
                          <div style={{ fontWeight: 700 }}>{rem.title}</div>
                          {rem.description ? (
                            <div
                              style={{
                                fontSize: "var(--fs-xs)",
                                color: "var(--muted)",
                                marginTop: 2,
                              }}
                            >
                              {rem.description}
                            </div>
                          ) : null}
                        </td>
                        <td>
                          <span className="pill pill--plain">
                            {REMINDER_SOURCE_LABELS[rem.sourceType]}
                          </span>
                          <div
                            style={{
                              fontSize: "var(--fs-2xs)",
                              color: "var(--muted)",
                              marginTop: 2,
                            }}
                          >
                            {REMINDER_ORIGIN_LABELS[rem.origin]}
                          </div>
                        </td>
                        <td>
                          {rem.clientId && rem.clientName ? (
                            <Link
                              href={`/clientes/${rem.clientId}`}
                              className="linkbtn"
                            >
                              {rem.clientName}
                            </Link>
                          ) : (
                            <span style={{ color: "var(--muted)" }}>—</span>
                          )}
                        </td>
                        <td style={{ whiteSpace: "nowrap" }}>
                          {formatDateTimeBr(rem.dueAt, {
                            dateStyle: "short",
                            timeStyle: "short",
                          })}
                        </td>
                        <td>
                          <StatusPill
                            tone={getStatusTone(rem.status, rem.isOverdue)}
                          >
                            {rem.isOverdue
                              ? "Atrasado"
                              : REMINDER_STATUS_LABELS[rem.status]}
                          </StatusPill>
                        </td>
                        <td className="r">
                          <div
                            style={{
                              display: "inline-flex",
                              gap: 6,
                              alignItems: "center",
                              flexWrap: "wrap",
                              justifyContent: "flex-end",
                            }}
                          >
                            {canEdit && rem.status === "pending" ? (
                              <button
                                type="button"
                                className="btn btn--sm btn--primary"
                                disabled={busyId === rem.id}
                                onClick={() =>
                                  void handleSetStatus(rem.id, "done")
                                }
                              >
                                Concluir
                              </button>
                            ) : null}
                            {canEdit && rem.status !== "pending" ? (
                              <button
                                type="button"
                                className="btn btn--sm"
                                disabled={busyId === rem.id}
                                onClick={() =>
                                  void handleSetStatus(rem.id, "pending")
                                }
                              >
                                Reabrir
                              </button>
                            ) : null}
                            {canEdit &&
                            (rem.sourceType === "manual" ||
                              rem.sourceType === "agent_whatsapp") ? (
                              <button
                                type="button"
                                className="btn btn--sm"
                                disabled={busyId === rem.id}
                                onClick={() => {
                                  setEditingReminder(rem);
                                  setModalMode("edit");
                                  setModalOpen(true);
                                }}
                              >
                                Editar
                              </button>
                            ) : null}
                            {canDelete &&
                            (rem.sourceType === "manual" ||
                              rem.sourceType === "agent_whatsapp") ? (
                              <button
                                type="button"
                                className="btn btn--sm btn--ghost btn--danger"
                                disabled={busyId === rem.id}
                                onClick={() => void handleDelete(rem.id)}
                              >
                                Excluir
                              </button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      ) : null}

      {activeTab === "summary" ? (
        <div className="grid2">
          <section className="card">
            <div className="fsection" style={{ marginTop: 0 }}>
              <span className="fsection__title">
                PRÉVIA DO RESUMO PESSOAL DE HOJE ({data.preferences.dailySummaryTime} BRT)
              </span>
              <button
                type="button"
                className="btn btn--sm btn--primary"
                disabled={queueingSummary}
                onClick={() => void handleEnqueueSummaryToday()}
              >
                {queueingSummary
                  ? "Agendando..."
                  : "Enfileirar Resumo na Outbox"}
              </button>
            </div>

            <pre
              style={{
                background: "var(--card-2)",
                padding: 14,
                borderRadius: "var(--r-md)",
                whiteSpace: "pre-wrap",
                wordBreak: "break-word",
                fontSize: "var(--fs-xs)",
                fontFamily: "var(--font-mono)",
                lineHeight: 1.5,
                margin: 0,
              }}
            >
              {data.summaryPreview.formattedMessage}
            </pre>
          </section>

          <section className="card">
            <div className="fsection" style={{ marginTop: 0 }}>
              <span className="fsection__title">
                FILA DE NOTIFICAÇÕES (NOTIFICATION_OUTBOX)
              </span>
            </div>

            {data.outboxItems.length === 0 ? (
              <EmptyState
                title="Fila vazia"
                description="Nenhuma notificação registrada na outbox recente para o seu usuário."
              />
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {data.outboxItems.map((item) => (
                  <div
                    key={item.id}
                    style={{
                      padding: "10px 12px",
                      borderRadius: "var(--r-md)",
                      background: "var(--card-2)",
                      display: "flex",
                      flexDirection: "column",
                      gap: 4,
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 8,
                      }}
                    >
                      <strong style={{ fontSize: "var(--fs-xs)" }}>
                        {item.eventType}
                      </strong>
                      <StatusPill tone={getOutboxTone(item.status)}>
                        {item.status}
                      </StatusPill>
                    </div>
                    <div style={{ fontSize: "var(--fs-xs)", color: "var(--muted)" }}>
                      Agendado para:{" "}
                      {formatDateTimeBr(item.scheduledFor, {
                        dateStyle: "short",
                        timeStyle: "short",
                      })}
                      {item.recipientPhone ? ` · ${item.recipientPhone}` : ""}
                    </div>
                    {item.lastError ? (
                      <div style={{ fontSize: "var(--fs-xs)", color: "var(--hl)" }}>
                        {item.lastError}
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      ) : null}

      {activeTab === "preferences" ? (
        <section className="card" style={{ maxWidth: 680 }}>
          <form onSubmit={handleSavePreferences} style={{ display: "grid", gap: 16 }}>
            <div className="fsection" style={{ marginTop: 0 }}>
              <span className="fsection__title">
                PREFERÊNCIAS PESSOAIS DE LEMBRETES E RESUMO
              </span>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={dailyEnabled}
              className="toggle-row"
              style={{ height: "auto", minHeight: 58, padding: "12px 14px" }}
              onClick={() => setDailyEnabled((prev) => !prev)}
            >
              <div>
                <div style={{ fontWeight: 700, fontSize: "var(--fs-md)" }}>
                  Receber resumo diário automático
                </div>
                <div style={{ fontSize: "var(--fs-xs)", color: "var(--muted)" }}>
                  Compila exclusivamente sua agenda, próximos contatos CRM e
                  orçamentos pendentes.
                </div>
              </div>
              <span className="toggle" aria-hidden="true" />
            </button>

            <label className="field" style={{ maxWidth: 220 }}>
              <span>Horário do resumo (America/Sao_Paulo)</span>
              <input
                type="time"
                className="input"
                value={dailyTime}
                onChange={(e) => setDailyTime(e.target.value)}
                required
              />
            </label>

            <button
              type="button"
              role="switch"
              aria-checked={quoteRemindersEnabled}
              className="toggle-row"
              style={{ height: "auto", minHeight: 58, padding: "12px 14px" }}
              onClick={() => setQuoteRemindersEnabled((prev) => !prev)}
            >
              <div>
                <div style={{ fontWeight: 700, fontSize: "var(--fs-md)" }}>
                  Gerar lembretes para Orçamentos Enviados (opcional)
                </div>
                <div style={{ fontSize: "var(--fs-xs)", color: "var(--muted)" }}>
                  Compromissos da Agenda e próximos contatos do CRM já geram
                  lembretes obrigatórios.
                </div>
              </div>
              <span className="toggle" aria-hidden="true" />
            </button>

            <button
              type="button"
              role="switch"
              aria-checked={whatsappEnabled}
              className="toggle-row"
              style={{ height: "auto", minHeight: 58, padding: "12px 14px" }}
              onClick={() => setWhatsappEnabled((prev) => !prev)}
            >
              <div>
                <div style={{ fontWeight: 700, fontSize: "var(--fs-md)" }}>
                  Permitir alertas via WhatsApp
                </div>
                <div style={{ fontSize: "var(--fs-xs)", color: "var(--muted)" }}>
                  Quando desativado, novos lembretes não entram na fila de envio
                  WhatsApp.
                </div>
              </div>
              <span className="toggle" aria-hidden="true" />
            </button>

            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <button
                type="submit"
                className="btn btn--primary"
                disabled={savingPrefs}
              >
                {savingPrefs ? "Salvando..." : "Salvar preferências"}
              </button>
            </div>
          </form>
        </section>
      ) : null}

      <ReminderFormModal
        key={`${modalOpen ? "open" : "closed"}:${modalMode}:${editingReminder?.id ?? "new"}:${formDefaultDateKey}`}
        open={modalOpen}
        mode={modalMode}
        reminder={editingReminder}
        defaultDateKey={formDefaultDateKey}
        clients={clients}
        onClose={() => setModalOpen(false)}
        onSaved={async (_saved, savedMode) => {
          setModalOpen(false);
          await fetchDashboard({
            status: statusFilter,
            sourceType: sourceFilter,
            search,
          });
          notify(
            savedMode === "create"
              ? "Lembrete criado com sucesso."
              : "Lembrete atualizado.",
          );
        }}
      />

      {toast ? (
        <div className="toasts" role="status" aria-live="polite">
          <div className={`toast ${toast.warn ? "is-warn" : ""}`}>
            <span>{toast.text}</span>
          </div>
        </div>
      ) : null}
    </section>
  );
}
