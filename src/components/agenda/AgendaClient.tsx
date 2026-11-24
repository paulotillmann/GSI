"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  APPOINTMENT_KIND_LABELS,
  APPOINTMENT_STATUS_LABELS,
  type AgendaListResponse,
  type AgendaMemberOption,
  type AgendaScopeFilter,
  type AppointmentDetailView,
  type AppointmentStatus,
  type AppointmentView,
  type CalendarViewMode,
} from "@/lib/agenda/types";
import {
  buildCalendarPeriod,
  formatShortDayHeader,
  getSaoPauloDateKey,
  getSaoPauloTimeKey,
  stepAnchorDateKey,
  type CalendarPeriodDescriptor,
} from "@/lib/agenda/timezone";
import type { OutboxEnqueueResult } from "@/lib/agenda/notifications";
import { EmptyState, StatusPill } from "@/components/ds/StatusStates";
import { AppointmentFormModal } from "@/components/agenda/AppointmentFormModal";
import { AppointmentDetailDrawer } from "@/components/agenda/AppointmentDetailDrawer";

interface AgendaClientProps {
  initialData: AgendaListResponse;
  initialPeriod: CalendarPeriodDescriptor;
  currentUserId: string;
  isAdmin: boolean;
  canCreate: boolean;
}

const WEEKDAY_HEADERS = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "GS";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function getStatusPillTone(status: AppointmentStatus) {
  switch (status) {
    case "completed":
      return "good" as const;
    case "cancelled":
      return "bad" as const;
    default:
      return "info" as const;
  }
}

function buildOutboxToastMessage(
  baseText: string,
  outbox: OutboxEnqueueResult,
): { text: string; warn: boolean } {
  if (outbox.skippedNoPhoneCount > 0 && outbox.queuedCount === 0) {
    return {
      text: `${baseText} Aviso WhatsApp marcado como "Sem telefone" para ${outbox.skippedNoPhoneCount} técnico(s).`,
      warn: true,
    };
  }
  if (outbox.skippedNoPhoneCount > 0) {
    return {
      text: `${baseText} ${outbox.queuedCount} aviso(s) na fila; ${outbox.skippedNoPhoneCount} sem telefone.`,
      warn: true,
    };
  }
  if (outbox.queuedCount > 0) {
    return {
      text: `${baseText} ${outbox.queuedCount} aviso(s) informativo(s) registrado(s) na fila WhatsApp.`,
      warn: false,
    };
  }
  return { text: baseText, warn: false };
}

export function AgendaClient({
  initialData,
  initialPeriod,
  currentUserId,
  isAdmin,
  canCreate,
}: AgendaClientProps) {
  const [viewMode, setViewMode] = useState<CalendarViewMode>(initialPeriod.view);
  const [anchorDateKey, setAnchorDateKey] = useState<string>(
    initialPeriod.anchorDateKey,
  );
  const [scope, setScope] = useState<AgendaScopeFilter>(
    isAdmin ? "team" : "mine",
  );
  const [memberFilter, setMemberFilter] = useState<string>("");
  const [statusFilter, setStatusFilter] = useState<AppointmentStatus | "all">(
    "all",
  );

  const [data, setData] = useState<AgendaListResponse>(initialData);
  const [period, setPeriod] =
    useState<CalendarPeriodDescriptor>(initialPeriod);
  const [loading, setLoading] = useState(false);

  const [formOpen, setFormOpen] = useState(false);
  const [formMode, setFormMode] = useState<"create" | "edit">("create");
  const [formDefaultDateKey, setFormDefaultDateKey] = useState<string>(
    initialPeriod.anchorDateKey,
  );
  const [editingDetail, setEditingDetail] =
    useState<AppointmentDetailView | null>(null);

  const [drawerDetail, setDrawerDetail] =
    useState<AppointmentDetailView | null>(null);
  const [drawerLoading, setDrawerLoading] = useState(false);

  const [toast, setToast] = useState<{ text: string; warn?: boolean } | null>(
    null,
  );
  const isFirstMount = useRef(true);
  const todayKey = getSaoPauloDateKey();

  const notify = useCallback((text: string, warn = false) => {
    setToast({ text, warn });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 4600);
    return () => window.clearTimeout(t);
  }, [toast]);

  const fetchAgenda = useCallback(
    async (params: {
      view: CalendarViewMode;
      anchor: string;
      scope: AgendaScopeFilter;
      memberId: string;
      status: AppointmentStatus | "all";
    }) => {
      setLoading(true);
      try {
        const qs = new URLSearchParams({
          view: params.view,
          anchor: params.anchor,
          scope: params.scope,
          status: params.status,
        });
        if (params.memberId && params.scope === "team") {
          qs.set("memberId", params.memberId);
        }
        const response = await fetch(`/api/agenda/appointments?${qs.toString()}`, {
          cache: "no-store",
        });
        const payload = (await response.json().catch(() => ({}))) as {
          ok?: boolean;
          period?: CalendarPeriodDescriptor;
          items?: AppointmentView[];
          members?: AgendaMemberOption[];
          rangeStart?: string;
          rangeEnd?: string;
          summary?: AgendaListResponse["summary"];
        };

        if (response.ok && payload.ok && payload.period && payload.items) {
          setPeriod(payload.period);
          setData({
            items: payload.items,
            members: payload.members ?? [],
            rangeStart: payload.rangeStart ?? payload.period.rangeStartIso,
            rangeEnd: payload.rangeEnd ?? payload.period.rangeEndIso,
            summary: payload.summary ?? {
              total: payload.items.length,
              scheduled: 0,
              completed: 0,
              cancelled: 0,
              pendingNotices: 0,
              noPhoneNotices: 0,
            },
          });
        }
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (isFirstMount.current) {
      isFirstMount.current = false;
      return;
    }
    void fetchAgenda({
      view: viewMode,
      anchor: anchorDateKey,
      scope,
      memberId: memberFilter,
      status: statusFilter,
    });
  }, [viewMode, anchorDateKey, scope, memberFilter, statusFilter, fetchAgenda]);

  async function openDetailDrawer(appointmentId: string) {
    setDrawerLoading(true);
    setDrawerDetail(null);
    try {
      const response = await fetch(`/api/agenda/appointments/${appointmentId}`, {
        cache: "no-store",
      });
      const payload = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        appointment?: AppointmentDetailView;
        error?: { message?: string };
      };
      if (response.ok && payload.ok && payload.appointment) {
        setDrawerDetail(payload.appointment);
      } else {
        notify(
          payload.error?.message ?? "Não foi possível abrir o compromisso.",
          true,
        );
      }
    } catch {
      notify("Erro de conexão ao carregar compromisso.", true);
    } finally {
      setDrawerLoading(false);
    }
  }

  function openCreateForDate(dateKey: string) {
    setFormMode("create");
    setEditingDetail(null);
    setFormDefaultDateKey(dateKey);
    setFormOpen(true);
  }

  function handleEditFromDrawer(detail: AppointmentDetailView) {
    setDrawerDetail(null);
    setFormMode("edit");
    setEditingDetail(detail);
    setFormOpen(true);
  }

  async function handleSavedAppointment(result: {
    appointment: AppointmentDetailView;
    outboxResult: OutboxEnqueueResult;
  }) {
    const wasCreate = formMode === "create";
    setFormOpen(false);
    setEditingDetail(null);
    await fetchAgenda({
      view: viewMode,
      anchor: anchorDateKey,
      scope,
      memberId: memberFilter,
      status: statusFilter,
    });
    const msg = buildOutboxToastMessage(
      wasCreate
        ? `Compromisso "${result.appointment.title}" agendado.`
        : `Compromisso "${result.appointment.title}" atualizado.`,
      result.outboxResult,
    );
    notify(msg.text, msg.warn);
  }

  async function handleStatusUpdated(result: {
    appointment: AppointmentDetailView;
    outboxResult: OutboxEnqueueResult;
  }) {
    setDrawerDetail(result.appointment);
    await fetchAgenda({
      view: viewMode,
      anchor: anchorDateKey,
      scope,
      memberId: memberFilter,
      status: statusFilter,
    });
    const msg = buildOutboxToastMessage(
      `Situação atualizada para "${APPOINTMENT_STATUS_LABELS[result.appointment.status]}".`,
      result.outboxResult,
    );
    notify(msg.text, msg.warn);
  }

  const itemsByDayKey = useMemo(() => {
    const map = new Map<string, AppointmentView[]>();
    for (const item of data.items) {
      const key = getSaoPauloDateKey(item.startsAt);
      const list = map.get(key) ?? [];
      list.push(item);
      map.set(key, list);
    }
    return map;
  }, [data.items]);

  const activeMonthPrefix = anchorDateKey.slice(0, 7);

  function renderOutboxBadge(item: AppointmentView) {
    if (item.outboxSummary.skippedNoPhone > 0) {
      return (
        <span className="bad" style={{ fontSize: 11, fontWeight: 700 }}>
          Sem tel.
        </span>
      );
    }
    if (item.outboxSummary.pending > 0) {
      return (
        <span className="muted" style={{ fontSize: 11, fontWeight: 600 }}>
          Fila WA
        </span>
      );
    }
    return null;
  }

  function renderViewContent() {
    if (viewMode === "day") {
      const dayItems = itemsByDayKey.get(anchorDateKey) ?? [];
      if (dayItems.length === 0) {
        return (
          <EmptyState
            title="Nenhum compromisso para este dia"
            description={
              scope === "team"
                ? "Não há compromissos registrados para a equipe nesta data."
                : "Você não possui compromissos atribuídos ou criados nesta data."
            }
            action={
              canCreate ? (
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={() => openCreateForDate(anchorDateKey)}
                >
                  Agendar neste dia
                </button>
              ) : undefined
            }
          />
        );
      }

      return (
        <div className="cal-day-list">
          {dayItems.map((item) => {
            const startTime = getSaoPauloTimeKey(item.startsAt);
            const endTime = item.endsAt
              ? getSaoPauloTimeKey(item.endsAt)
              : null;

            return (
              <button
                key={item.id}
                type="button"
                className="cal-day-item"
                onClick={() => openDetailDrawer(item.id)}
              >
                <div className="cal-day-item__time">
                  <strong>
                    {startTime}
                    {endTime ? ` – ${endTime}` : ""}
                  </strong>
                  <span className="muted" style={{ fontSize: "var(--fs-xs)" }}>
                    {APPOINTMENT_KIND_LABELS[item.kind]}
                  </span>
                </div>

                <div style={{ minWidth: 0 }}>
                  <div
                    style={{
                      fontWeight: 700,
                      fontSize: "var(--fs-md)",
                      textDecoration:
                        item.status === "cancelled" ? "line-through" : "none",
                    }}
                  >
                    {item.title}
                  </div>
                  <div
                    className="muted"
                    style={{ fontSize: "var(--fs-xs)", marginTop: 3 }}
                  >
                    {item.clientName
                      ? `Cliente: ${item.clientName}`
                      : "Sem cliente vinculado"}
                    {item.address ? ` · ${item.address}` : ""}
                  </div>
                </div>

                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    flexWrap: "wrap",
                  }}
                >
                  <div className="av-stack">
                    {item.assignees.slice(0, 4).map((a, idx) => (
                      <span
                        key={a.userId}
                        className="av av--xs"
                        title={a.name}
                        style={{ background: `var(--h${idx % 6})` }}
                      >
                        {getInitials(a.name)}
                      </span>
                    ))}
                  </div>
                  {renderOutboxBadge(item)}
                  <StatusPill tone={getStatusPillTone(item.status)}>
                    {APPOINTMENT_STATUS_LABELS[item.status]}
                  </StatusPill>
                </div>
              </button>
            );
          })}
        </div>
      );
    }

    if (viewMode === "week") {
      return (
        <div className="cal-week">
          {period.dayKeys.map((dayKey) => {
            const header = formatShortDayHeader(dayKey);
            const dayItems = itemsByDayKey.get(dayKey) ?? [];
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
                      title={`Agendar em ${header.dayNumber}/${header.monthShort}`}
                      aria-label={`Agendar em ${dayKey}`}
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
                      Sem eventos
                    </span>
                  ) : (
                    dayItems.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        className={`cal-card ${item.status === "cancelled" ? "is-cancelled" : ""}`}
                        onClick={() => openDetailDrawer(item.id)}
                      >
                        <div className="cal-card__top">
                          <span>{getSaoPauloTimeKey(item.startsAt)}</span>
                          <StatusPill tone={getStatusPillTone(item.status)}>
                            {APPOINTMENT_STATUS_LABELS[item.status]}
                          </StatusPill>
                        </div>
                        <div className="cal-card__title">{item.title}</div>
                        <div className="cal-card__sub">
                          {item.clientName ?? APPOINTMENT_KIND_LABELS[item.kind]}
                        </div>
                        <div className="cal-card__foot">
                          <div className="av-stack">
                            {item.assignees.slice(0, 3).map((a, idx) => (
                              <span
                                key={a.userId}
                                className="av av--xs"
                                title={a.name}
                                style={{ background: `var(--h${idx % 6})` }}
                              >
                                {getInitials(a.name)}
                              </span>
                            ))}
                          </div>
                          {renderOutboxBadge(item)}
                        </div>
                      </button>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      );
    }

    // Visão Mês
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
            const dayItems = itemsByDayKey.get(dayKey) ?? [];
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
                      aria-label={`Novo compromisso em ${dayKey}`}
                      onClick={() => openCreateForDate(dayKey)}
                    >
                      +
                    </button>
                  ) : null}
                </div>

                {visibleItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={`cal-event ${item.status === "cancelled" ? "is-cancelled" : ""}`}
                    onClick={() => openDetailDrawer(item.id)}
                    title={`${getSaoPauloTimeKey(item.startsAt)} — ${item.title}`}
                  >
                    {getSaoPauloTimeKey(item.startsAt)} {item.title}
                  </button>
                ))}

                {hiddenCount > 0 ? (
                  <button
                    type="button"
                    className="linkbtn"
                    style={{ textAlign: "left", fontSize: 11 }}
                    onClick={() => {
                      setAnchorDateKey(dayKey);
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
    <div style={{ paddingTop: 14 }}>
      <div className="phead">
        <div className="phead__text">
          <h1>Agenda</h1>
          <p>
            {isAdmin
              ? "Agenda individual e visão completa da equipe técnica com avisos informativos por WhatsApp."
              : "Sua agenda individual de visitas e compromissos atribuídos."}
          </p>
        </div>

        <div className="phead__actions">
          {canCreate ? (
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => openCreateForDate(anchorDateKey)}
            >
              + Novo compromisso
            </button>
          ) : null}
        </div>
      </div>

      <section className="kpis" aria-label="Resumo do período da agenda">
        <div className="kpi kpi--1">
          <div className="kpi__label">Compromissos no período</div>
          <div className="kpi__value">{data.summary.total}</div>
          <div className="kpi__foot">
            <small>{scope === "team" ? "Equipe completa" : "Minha agenda"}</small>
          </div>
        </div>
        <div className="kpi kpi--2">
          <div className="kpi__label">Agendados</div>
          <div className="kpi__value">{data.summary.scheduled}</div>
          <div className="kpi__foot">
            <small>Em aberto no período</small>
          </div>
        </div>
        <div className="kpi kpi--3">
          <div className="kpi__label">Concluídos</div>
          <div className="kpi__value">{data.summary.completed}</div>
          <div className="kpi__foot">
            <small>Visitas/atividades finalizadas</small>
          </div>
        </div>
        <div className="kpi kpi--4">
          <div className="kpi__label">Avisos WhatsApp (Outbox)</div>
          <div className="kpi__value">
            {data.summary.pendingNotices}
            <span className="kpi__unit"> na fila</span>
          </div>
          <div className="kpi__foot">
            <small>
              {data.summary.noPhoneNotices > 0
                ? `${data.summary.noPhoneNotices} sem telefone no perfil`
                : "Fila idempotente (SPEC-08)"}
            </small>
          </div>
        </div>
      </section>

      <section className="card">
        <div className="cal-bar">
          <div className="cal-bar__nav">
            <button
              type="button"
              className="btn btn--sm"
              onClick={() =>
                setAnchorDateKey((prev) => stepAnchorDateKey(viewMode, prev, -1))
              }
            >
              ← Anterior
            </button>
            <button
              type="button"
              className="btn btn--sm"
              onClick={() => setAnchorDateKey(todayKey)}
            >
              Hoje
            </button>
            <button
              type="button"
              className="btn btn--sm"
              onClick={() =>
                setAnchorDateKey((prev) => stepAnchorDateKey(viewMode, prev, 1))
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
            <div className="seg" role="group" aria-label="Modo de visualização">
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
                  onClick={() => {
                    setPeriod(buildCalendarPeriod(modeKey, anchorDateKey));
                    setViewMode(modeKey);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>

            {isAdmin ? (
              <div className="seg" role="group" aria-label="Escopo da agenda">
                <button
                  type="button"
                  className="seg__btn"
                  aria-pressed={scope === "team"}
                  onClick={() => setScope("team")}
                >
                  Equipe
                </button>
                <button
                  type="button"
                  className="seg__btn"
                  aria-pressed={scope === "mine"}
                  onClick={() => {
                    setScope("mine");
                    setMemberFilter("");
                  }}
                >
                  Minha agenda
                </button>
              </div>
            ) : null}
          </div>
        </div>

        <div className="toolbar" style={{ marginBottom: 14 }}>
          <div className="chips" role="group" aria-label="Filtrar por situação">
            {(
              [
                ["all", "Todos"],
                ["scheduled", "Agendados"],
                ["completed", "Concluídos"],
                ["cancelled", "Cancelados"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className="chip"
                aria-pressed={statusFilter === key}
                onClick={() => setStatusFilter(key)}
              >
                {label}
              </button>
            ))}
          </div>

          {isAdmin && scope === "team" ? (
            <select
              className="select select--sm"
              style={{ maxWidth: 260 }}
              value={memberFilter}
              onChange={(e) => setMemberFilter(e.target.value)}
              aria-label="Filtrar por colaborador"
            >
              <option value="">Todos os colaboradores</option>
              {data.members.map((m) => (
                <option key={m.userId} value={m.userId}>
                  {m.name}
                </option>
              ))}
            </select>
          ) : null}
        </div>

        {renderViewContent()}
      </section>

      <AppointmentFormModal
        open={formOpen}
        mode={formMode}
        initialAppointment={editingDetail}
        defaultDateKey={formDefaultDateKey}
        currentUserId={currentUserId}
        members={data.members}
        onClose={() => {
          setFormOpen(false);
          setEditingDetail(null);
        }}
        onSaved={handleSavedAppointment}
      />

      <AppointmentDetailDrawer
        appointment={drawerDetail}
        loading={drawerLoading}
        onClose={() => {
          setDrawerDetail(null);
          setDrawerLoading(false);
        }}
        onRequestEdit={handleEditFromDrawer}
        onStatusUpdated={handleStatusUpdated}
      />

      {toast ? (
        <div className="toasts" role="status" aria-live="polite">
          <div className={`toast ${toast.warn ? "is-warn" : ""}`}>
            <span>{toast.text}</span>
          </div>
        </div>
      ) : null}
    </div>
  );
}

