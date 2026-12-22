"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { formatCurrencyBrl, formatPhoneBr } from "@/lib/format/br";
import {
  WORK_DIARY_SOURCE_LABELS,
  type WorkDiaryDashboardData,
  type WorkDiaryEntryTypeFilter,
  type WorkDiaryEntryView,
  type WorkDiaryPeriodPreset,
  type WorkDiaryProfessionalView,
  type WorkDiaryStatusFilter,
  type WorkDiaryWorkView,
} from "@/lib/diario-trabalho/types";
import {
  formatDateBrFromIso,
  formatMinutesToHoursLabel,
  getPeriodRangeForPreset,
} from "@/lib/diario-trabalho/validators";
import { EmptyState, StatusPill } from "@/components/ds/StatusStates";
import { WorkDiaryEntryFormModal } from "@/components/diario-trabalho/WorkDiaryEntryFormModal";
import { WorkDiaryProfessionalsModal } from "@/components/diario-trabalho/WorkDiaryProfessionalsModal";
import { WorkDiaryWorksModal } from "@/components/diario-trabalho/WorkDiaryWorksModal";
import { DeleteWorkDiaryEntryModal } from "@/components/diario-trabalho/DeleteWorkDiaryEntryModal";
import { WorkDiaryReportModal } from "@/components/diario-trabalho/WorkDiaryReportModal";
import { useWorkDiaryRealtime } from "@/components/diario-trabalho/useWorkDiaryRealtime";

interface WorkDiaryClientProps {
  initialData: WorkDiaryDashboardData;
  organizationId: string;
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
}

interface ToastItem {
  id: number;
  message: string;
  warn?: boolean;
}

export function WorkDiaryClient({
  initialData,
  organizationId,
  canCreate,
  canEdit,
  canDelete,
}: WorkDiaryClientProps) {
  const [data, setData] = useState<WorkDiaryDashboardData>(initialData);
  const [periodPreset, setPeriodPreset] =
    useState<WorkDiaryPeriodPreset>("today");
  const [fromDate, setFromDate] = useState(initialData.fromDate);
  const [toDate, setToDate] = useState(initialData.toDate);
  const [professionalFilter, setProfessionalFilter] = useState("all");
  const [workFilter, setWorkFilter] = useState("all");
  const [statusFilter, setStatusFilter] =
    useState<WorkDiaryStatusFilter>("all");
  const [entryTypeFilter, setEntryTypeFilter] =
    useState<WorkDiaryEntryTypeFilter>("all");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);

  // Modais
  const [entryModalOpen, setEntryModalOpen] = useState(false);
  const [entryModalMode, setEntryModalMode] = useState<
    "create" | "edit" | "close"
  >("create");
  const [activeEntry, setActiveEntry] = useState<WorkDiaryEntryView | null>(
    null,
  );
  const [professionalsModalOpen, setProfessionalsModalOpen] = useState(false);
  const [worksModalOpen, setWorksModalOpen] = useState(false);
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [deletingEntry, setDeletingEntry] = useState<WorkDiaryEntryView | null>(
    null,
  );

  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastSeqRef = useRef(0);
  const searchDebounceRef = useRef<number | null>(null);
  const fetchAbortRef = useRef<AbortController | null>(null);

  const notify = useCallback((message: string, warn = false) => {
    const id = ++toastSeqRef.current;
    setToasts((prev) => [...prev, { id, message, warn }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 4200);
  }, []);

  const fetchDashboard = useCallback(
    async (overrides?: {
      fromDate?: string;
      toDate?: string;
      professionalId?: string;
      workId?: string;
      status?: WorkDiaryStatusFilter;
      entryType?: WorkDiaryEntryTypeFilter;
      search?: string;
      silent?: boolean;
    }) => {
      const nextFrom = overrides?.fromDate ?? fromDate;
      const nextTo = overrides?.toDate ?? toDate;
      const nextProf = overrides?.professionalId ?? professionalFilter;
      const nextWork = overrides?.workId ?? workFilter;
      const nextStatus = overrides?.status ?? statusFilter;
      const nextEntryType = overrides?.entryType ?? entryTypeFilter;
      const nextSearch = overrides?.search ?? search;

      fetchAbortRef.current?.abort();
      const controller = new AbortController();
      fetchAbortRef.current = controller;

      if (!overrides?.silent) {
        setLoading(true);
      }

      try {
        const sp = new URLSearchParams();
        if (nextFrom) sp.set("fromDate", nextFrom);
        if (nextTo) sp.set("toDate", nextTo);
        if (nextProf && nextProf !== "all") sp.set("professionalId", nextProf);
        if (nextWork && nextWork !== "all") sp.set("workId", nextWork);
        if (nextStatus !== "all") sp.set("status", nextStatus);
        if (nextEntryType !== "all") sp.set("entryType", nextEntryType);
        if (nextSearch.trim()) sp.set("search", nextSearch.trim());

        const res = await fetch(
          `/api/diario-trabalho/entries?${sp.toString()}`,
          {
            cache: "no-store",
            signal: controller.signal,
          },
        );
        const payload = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          data?: WorkDiaryDashboardData;
          error?: { message?: string };
        };

        if (res.ok && payload.ok && payload.data) {
          setData(payload.data);
        } else if (!overrides?.silent) {
          notify(
            payload.error?.message ??
              "Não foi possível atualizar o Diário de Trabalho.",
            true,
          );
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (!overrides?.silent) {
          notify("Falha de conexão ao carregar o Diário de Trabalho.", true);
        }
      } finally {
        if (!overrides?.silent) {
          setLoading(false);
        }
      }
    },
    [fromDate, toDate, professionalFilter, workFilter, statusFilter, entryTypeFilter, search, notify],
  );

  useEffect(() => {
    return () => {
      fetchAbortRef.current?.abort();
      if (searchDebounceRef.current !== null) {
        window.clearTimeout(searchDebounceRef.current);
      }
    };
  }, []);

  useWorkDiaryRealtime({
    organizationId,
    onRefresh: () => {
      void fetchDashboard({ silent: true });
    },
    onChange: (event) => {
      if (
        event.entity === "work_diary_entries" &&
        event.source === "whatsapp" &&
        event.op === "insert"
      ) {
        notify("Novo registro recebido via WhatsApp no Diário de Trabalho.");
      }
    },
  });

  function handlePresetChange(preset: "today" | "week" | "month") {
    const range = getPeriodRangeForPreset(preset);
    setPeriodPreset(preset);
    setFromDate(range.fromDate);
    setToDate(range.toDate);
    void fetchDashboard({ fromDate: range.fromDate, toDate: range.toDate });
  }

  function handleFromDateChange(value: string) {
    setPeriodPreset("custom");
    setFromDate(value);
    if (value && toDate) {
      void fetchDashboard({ fromDate: value, toDate });
    }
  }

  function handleToDateChange(value: string) {
    setPeriodPreset("custom");
    setToDate(value);
    if (fromDate && value) {
      void fetchDashboard({ fromDate, toDate: value });
    }
  }

  function handleSearchChange(value: string) {
    setSearch(value);
    if (searchDebounceRef.current !== null) {
      window.clearTimeout(searchDebounceRef.current);
    }
    searchDebounceRef.current = window.setTimeout(() => {
      searchDebounceRef.current = null;
      void fetchDashboard({ search: value });
    }, 260);
  }

  function handleProfessionalsChanged(nextProfessionals: WorkDiaryProfessionalView[]) {
    setData((prev) => ({
      ...prev,
      professionals: nextProfessionals,
    }));
    void fetchDashboard({ silent: true });
  }

  function handleWorksChanged(nextWorks: WorkDiaryWorkView[]) {
    setData((prev) => ({
      ...prev,
      works: nextWorks,
    }));
    void fetchDashboard({ silent: true });
  }

  const activeProfessionalsTotal = data.professionals.filter(
    (p) => p.isActive,
  ).length;
  const selectedProfessional =
    professionalFilter !== "all"
      ? data.professionals.find((p) => p.id === professionalFilter) ?? null
      : null;
  const selectedWork =
    workFilter !== "all"
      ? data.works.find((w) => w.id === workFilter) ?? null
      : null;

  return (
    <div>
      <header className="phead">
        <div className="phead__text">
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              gap: 8,
              marginBottom: 8,
            }}
          >
            <StatusPill tone="info">Assistente operacional</StatusPill>
            <StatusPill tone="neutral" plain>
              Período: {formatDateBrFromIso(data.fromDate)} a{" "}
              {formatDateBrFromIso(data.toDate)}
            </StatusPill>
          </div>
          <h1>Diário de Trabalho</h1>
          <p>
            Acompanhe os horários de início e fim, duração trabalhada e
            descritivo dos serviços realizados por cada profissional.
          </p>
        </div>

        <div className="phead__actions">
          <button
            type="button"
            className="btn"
            disabled={data.entries.length === 0}
            title={
              data.entries.length === 0
                ? "Não há registros no filtro atual para gerar o relatório"
                : "Gerar relatório em PDF com os registros filtrados e enviar por WhatsApp ou E-mail"
            }
            onClick={() => setReportModalOpen(true)}
          >
            Relatório PDF
          </button>

          <button
            type="button"
            className="btn btn--hl"
            onClick={() => setWorksModalOpen(true)}
          >
            Obras ({data.works.length})
          </button>

          <button
            type="button"
            className="btn btn--white"
            onClick={() => setProfessionalsModalOpen(true)}
          >
            Profissionais ({data.professionals.length})
          </button>

          {canCreate ? (
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => {
                setActiveEntry(null);
                setEntryModalMode("create");
                setEntryModalOpen(true);
              }}
            >
              + Novo registro
            </button>
          ) : null}
        </div>
      </header>

      <section
        className="kpis kpis--5"
        aria-label="Indicadores do Diário de Trabalho no período"
      >
        <article className="kpi">
          <div className="kpi__label">Horas trabalhadas</div>
          <div className="kpi__value num">
            {formatMinutesToHoursLabel(data.summary.totalNetMinutes)}
          </div>
          <div className="kpi__foot">
            <small>
              {data.summary.totalOvertimeMinutes > 0 ||
              data.summary.totalHolidayOvertimeMinutes > 0 ? (
                <>
                  {data.summary.totalOvertimeMinutes > 0
                    ? `${formatMinutesToHoursLabel(data.summary.totalOvertimeMinutes)} extra`
                    : ""}
                  {data.summary.totalOvertimeMinutes > 0 &&
                  data.summary.totalHolidayOvertimeMinutes > 0
                    ? " · "
                    : ""}
                  {data.summary.totalHolidayOvertimeMinutes > 0
                    ? `${formatMinutesToHoursLabel(data.summary.totalHolidayOvertimeMinutes)} dom./fer.`
                    : ""}
                </>
              ) : (
                <>
                  {data.summary.completedCount}{" "}
                  {data.summary.completedCount === 1
                    ? "trabalho concluído"
                    : "trabalhos concluídos"}
                </>
              )}
            </small>
          </div>
        </article>

        <article className="kpi kpi--2">
          <div className="kpi__label">Valor no período</div>
          <div className="kpi__value num">
            {data.summary.valuedEntriesCount > 0
              ? formatCurrencyBrl(data.summary.totalValue)
              : "—"}
          </div>
          <div className="kpi__foot">
            <small>
              {data.summary.valuedEntriesCount > 0
                ? `${data.summary.valuedEntriesCount} de ${data.summary.completedCount} ${
                    data.summary.completedCount === 1
                      ? "registro valorado"
                      : "registros valorados"
                  }`
                : "Cadastre o valor/hora nos profissionais"}
            </small>
          </div>
        </article>

        <article className="kpi kpi--3">
          <div className="kpi__label">Registros no período</div>
          <div className="kpi__value num">{data.summary.totalEntries}</div>
          <div className="kpi__foot">
            <small>
              {formatDateBrFromIso(data.fromDate)} –{" "}
              {formatDateBrFromIso(data.toDate)}
            </small>
          </div>
        </article>

        <article className="kpi kpi--4">
          <div className="kpi__label">Em andamento</div>
          <div
            className="kpi__value num"
            style={{
              color:
                data.summary.inProgressCount > 0 ? "var(--warn)" : undefined,
            }}
          >
            {data.summary.inProgressCount}
          </div>
          <div className="kpi__foot">
            <small>
              {data.summary.inProgressCount > 0
                ? "Aguardando hora de término"
                : "Nenhum trabalho em aberto"}
            </small>
          </div>
        </article>

        <article className="kpi kpi--5">
          <div className="kpi__label">Profissionais no período</div>
          <div className="kpi__value num">
            {data.summary.activeProfessionalsInPeriod}
          </div>
          <div className="kpi__foot">
            <small>
              de {activeProfessionalsTotal}{" "}
              {activeProfessionalsTotal === 1
                ? "ativo cadastrado"
                : "ativos cadastrados"}
            </small>
          </div>
        </article>
      </section>

      <section className="card" aria-label="Registros do Diário de Trabalho">
        <div className="work-diary-filters">
          <div className="work-diary-filters__row">
            <div
              className="chips"
              role="group"
              aria-label="Atalhos de período"
            >
              {(
                [
                  ["today", "Hoje"],
                  ["week", "Semana"],
                  ["month", "Mês"],
                ] as const
              ).map(([presetKey, label]) => (
                <button
                  key={presetKey}
                  type="button"
                  className="chip"
                  aria-pressed={periodPreset === presetKey}
                  onClick={() => handlePresetChange(presetKey)}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="work-diary-date-range">
              <label className="work-diary-date-field">
                <span>De</span>
                <input
                  type="date"
                  className="input"
                  value={fromDate}
                  onChange={(e) => handleFromDateChange(e.target.value)}
                  aria-label="Data inicial"
                />
              </label>
              <label className="work-diary-date-field">
                <span>Até</span>
                <input
                  type="date"
                  className="input"
                  value={toDate}
                  onChange={(e) => handleToDateChange(e.target.value)}
                  aria-label="Data final"
                />
              </label>
            </div>
          </div>

          <div className="work-diary-filters__row">
            <div className="searchbox" style={{ flex: "1 1 240px" }}>
              <input
                type="search"
                className="input"
                value={search}
                onChange={(e) => handleSearchChange(e.target.value)}
                placeholder="Buscar no descritivo, obra ou profissional..."
                aria-label="Buscar registros do diário"
              />
            </div>

            <select
              className="select select--sm"
              style={{ width: "auto", minWidth: 200 }}
              value={professionalFilter}
              onChange={(e) => {
                const next = e.target.value;
                setProfessionalFilter(next);
                void fetchDashboard({ professionalId: next });
              }}
              aria-label="Filtrar por profissional"
            >
              <option value="all">Todos os profissionais</option>
              {data.professionals.map((prof) => (
                <option key={prof.id} value={prof.id}>
                  {prof.name}
                  {!prof.isActive ? " (inativo)" : ""}
                </option>
              ))}
            </select>

            <select
              className="select select--sm"
              style={{ width: "auto", minWidth: 190 }}
              value={workFilter}
              onChange={(e) => {
                const next = e.target.value;
                setWorkFilter(next);
                void fetchDashboard({ workId: next });
              }}
              aria-label="Filtrar por obra"
            >
              <option value="all">Todas as obras</option>
              {data.works.map((work) => (
                <option key={work.id} value={work.id}>
                  {work.name}
                  {!work.isActive ? " (inativa)" : ""}
                </option>
              ))}
            </select>

            <div className="chips" role="group" aria-label="Filtrar status">
              {(
                [
                  ["all", "Todos"],
                  ["in_progress", "Em andamento"],
                  ["completed", "Concluídos"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className="chip"
                  aria-pressed={statusFilter === key}
                  onClick={() => {
                    setStatusFilter(key);
                    void fetchDashboard({ status: key });
                  }}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="chips" role="group" aria-label="Filtrar tipo de registro">
              {(
                [
                  ["all", "Todos os tipos"],
                  ["work", "Trabalho"],
                  ["absence", "Ausência"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className="chip"
                  aria-pressed={entryTypeFilter === key}
                  onClick={() => {
                    setEntryTypeFilter(key);
                    void fetchDashboard({ entryType: key });
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {loading && data.entries.length === 0 ? (
          <div
            className="muted"
            style={{ textAlign: "center", padding: "36px 16px" }}
          >
            Carregando registros do Diário de Trabalho...
          </div>
        ) : data.entries.length === 0 ? (
          <EmptyState
            title={
              data.professionals.length === 0
                ? "Cadastre seu primeiro profissional"
                : "Nenhum registro encontrado no período"
            }
            description={
              data.professionals.length === 0
                ? "Antes de lançar o Diário de Trabalho, cadastre os profissionais com nome, WhatsApp, CPF e jornada padrão."
                : "Ajuste os filtros de período/profissional ou clique em Novo registro para lançar um trabalho."
            }
            action={
              data.professionals.length === 0 ? (
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={() => setProfessionalsModalOpen(true)}
                >
                  Gerenciar Profissionais
                </button>
              ) : canCreate ? (
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={() => {
                    setActiveEntry(null);
                    setEntryModalMode("create");
                    setEntryModalOpen(true);
                  }}
                >
                  + Novo registro
                </button>
              ) : undefined
            }
          />
        ) : (
          <div
            className="table-wrap"
            style={{ opacity: loading ? 0.65 : 1, transition: "opacity 0.15s ease" }}
          >
            <table className="table">
              <thead>
                <tr>
                  <th>Dia</th>
                  <th>Profissional</th>
                  <th>Obra</th>
                  <th>Horário</th>
                  <th>Duração</th>
                  <th style={{ textAlign: "right" }}>Valor</th>
                  <th>Descritivo do trabalho</th>
                  <th>Origem</th>
                  {canEdit || canDelete ? (
                    <th style={{ textAlign: "right" }}>Ações</th>
                  ) : null}
                </tr>
              </thead>
              <tbody>
                {data.entries.map((entry) => (
                  <tr key={entry.id}>
                    <td className="num" style={{ whiteSpace: "nowrap" }}>
                      <strong>{formatDateBrFromIso(entry.workDate)}</strong>
                    </td>
                    <td>
                      <div style={{ fontWeight: 700 }}>
                        {entry.professionalName}
                        {!entry.professionalIsActive ? (
                          <span
                            className="muted"
                            style={{ fontWeight: 500, marginLeft: 6 }}
                          >
                            (inativo)
                          </span>
                        ) : null}
                      </div>
                      {entry.professionalWhatsappE164 ? (
                        <small className="muted num">
                          {formatPhoneBr(entry.professionalWhatsappE164)}
                        </small>
                      ) : null}
                    </td>
                    <td>
                      {entry.workName ? (
                        <div style={{ fontWeight: 600 }}>
                          {entry.workName}
                          {entry.workIsActive === false ? (
                            <span
                              className="muted"
                              style={{ fontWeight: 500, marginLeft: 6 }}
                            >
                              (inativa)
                            </span>
                          ) : null}
                        </div>
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                    <td className="num" style={{ whiteSpace: "nowrap" }}>
                      {entry.endTime ? (
                        <span>
                          {entry.startTime} – {entry.endTime}
                        </span>
                      ) : (
                        <span>
                          {entry.startTime} –{" "}
                          <span style={{ color: "var(--warn)", fontWeight: 600 }}>
                            em aberto
                          </span>
                        </span>
                      )}
                    </td>
                    <td style={{ whiteSpace: "nowrap" }}>
                      {entry.entryType === "absence" ? (
                        <div>
                          <strong className="num" style={{ color: "var(--bad)" }}>
                            -{formatMinutesToHoursLabel(entry.netMinutes ?? 0)}
                          </strong>
                          <div style={{ marginTop: 2 }}>
                            <StatusPill tone="bad">
                              {entry.isFullDayAbsence
                                ? "Ausência · dia todo"
                                : "Ausência"}
                            </StatusPill>
                          </div>
                          {entry.breakMinutesApplied > 0 ? (
                            <div>
                              <small className="muted">
                                −{entry.breakMinutesApplied} min intervalo
                              </small>
                            </div>
                          ) : null}
                        </div>
                      ) : entry.status === "in_progress" ? (
                        <StatusPill tone="warn">Em andamento</StatusPill>
                      ) : (
                        <div>
                          <strong className="num">
                            {formatMinutesToHoursLabel(entry.netMinutes ?? 0)}
                          </strong>
                          {entry.breakMinutesApplied > 0 ? (
                            <div>
                              <small className="muted">
                                −{entry.breakMinutesApplied} min intervalo
                              </small>
                            </div>
                          ) : null}
                          {entry.holidayOvertimeMinutes > 0 ? (
                            <div>
                              <small
                                style={{
                                  color: "var(--hl)",
                                  fontWeight: 600,
                                }}
                              >
                                Dom./Fer.{" "}
                                {formatMinutesToHoursLabel(
                                  entry.holidayOvertimeMinutes,
                                )}
                              </small>
                            </div>
                          ) : entry.overtimeMinutes > 0 ? (
                            <div>
                              <small
                                style={{
                                  color: "var(--warn)",
                                  fontWeight: 600,
                                }}
                              >
                                +{formatMinutesToHoursLabel(entry.overtimeMinutes)}{" "}
                                extra
                              </small>
                            </div>
                          ) : null}
                        </div>
                      )}
                    </td>
                    <td
                      className="num"
                      style={{ whiteSpace: "nowrap", textAlign: "right" }}
                    >
                      {entry.status === "in_progress" ? (
                        <span className="muted">—</span>
                      ) : entry.totalValue !== null ? (
                        entry.entryType === "absence" ? (
                          <strong
                            style={{ color: "var(--bad)" }}
                            title={`Desconto na hora normal: ${formatCurrencyBrl(entry.hourlyRateSnapshot ?? 0)}/h`}
                          >
                            {formatCurrencyBrl(-entry.totalValue)}
                          </strong>
                        ) : (
                          <strong
                            title={
                              entry.overtimeMinutes > 0 ||
                              entry.holidayOvertimeMinutes > 0
                                ? `Normal: ${formatCurrencyBrl(entry.regularValue ?? 0)} · Extra: ${formatCurrencyBrl((entry.overtimeValue ?? 0) + (entry.holidayOvertimeValue ?? 0))}`
                                : `Taxa: ${formatCurrencyBrl(entry.hourlyRateSnapshot ?? 0)}/h`
                            }
                          >
                            {formatCurrencyBrl(entry.totalValue)}
                          </strong>
                        )
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                    <td className="work-diary-desc-cell">
                      {entry.description.trim() ? (
                        <div className="work-diary-desc-text">
                          {entry.description}
                        </div>
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                    <td>
                      <StatusPill
                        tone={entry.source === "whatsapp" ? "good" : "neutral"}
                        plain={entry.source === "manual"}
                      >
                        {WORK_DIARY_SOURCE_LABELS[entry.source]}
                      </StatusPill>
                    </td>
                    {canEdit || canDelete ? (
                      <td>
                        <div className="work-diary-row-actions">
                          {canEdit && entry.status === "in_progress" ? (
                            <button
                              type="button"
                              className="btn btn--sm btn--primary"
                              onClick={() => {
                                setActiveEntry(entry);
                                setEntryModalMode("close");
                                setEntryModalOpen(true);
                              }}
                            >
                              Encerrar
                            </button>
                          ) : null}
                          {canEdit ? (
                            <button
                              type="button"
                              className="btn btn--sm"
                              onClick={() => {
                                setActiveEntry(entry);
                                setEntryModalMode("edit");
                                setEntryModalOpen(true);
                              }}
                            >
                              Editar
                            </button>
                          ) : null}
                          {canDelete ? (
                            <button
                              type="button"
                              className="btn btn--sm"
                              onClick={() => setDeletingEntry(entry)}
                            >
                              Excluir
                            </button>
                          ) : null}
                        </div>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <WorkDiaryEntryFormModal
        key={`${entryModalOpen ? "open" : "closed"}:${entryModalMode}:${activeEntry?.id ?? "new"}`}
        open={entryModalOpen}
        mode={entryModalMode}
        entry={activeEntry}
        professionals={data.professionals}
        works={data.works}
        onClose={() => setEntryModalOpen(false)}
        onOpenProfessionals={() => setProfessionalsModalOpen(true)}
        onOpenWorks={() => setWorksModalOpen(true)}
        onSaved={async (_savedEntry, savedMode) => {
          setEntryModalOpen(false);
          await fetchDashboard();
          notify(
            savedMode === "close"
              ? "Trabalho encerrado com sucesso."
              : savedMode === "edit"
                ? "Registro do Diário de Trabalho atualizado."
                : "Registro incluído no Diário de Trabalho.",
          );
        }}
      />

      <WorkDiaryWorksModal
        key={worksModalOpen ? "works-open" : "works-closed"}
        open={worksModalOpen}
        works={data.works}
        canCreate={canCreate}
        canEdit={canEdit}
        canDelete={canDelete}
        onClose={() => setWorksModalOpen(false)}
        onWorksChanged={handleWorksChanged}
        onNotify={notify}
      />

      <WorkDiaryProfessionalsModal
        key={professionalsModalOpen ? "profs-open" : "profs-closed"}
        open={professionalsModalOpen}
        professionals={data.professionals}
        canCreate={canCreate}
        canEdit={canEdit}
        canDelete={canDelete}
        onClose={() => setProfessionalsModalOpen(false)}
        onProfessionalsChanged={handleProfessionalsChanged}
        onNotify={notify}
      />

      <WorkDiaryReportModal
        key={
          reportModalOpen
            ? `report-open:${data.fromDate}:${data.toDate}:${professionalFilter}:${workFilter}:${statusFilter}:${entryTypeFilter}:${search}:${data.summary.totalEntries}:${data.summary.totalNetMinutes}:${data.summary.totalAbsenceMinutes}`
            : "report-closed"
        }
        open={reportModalOpen}
        filters={{
          fromDate: data.fromDate,
          toDate: data.toDate,
          professionalId:
            professionalFilter !== "all" ? professionalFilter : undefined,
          professionalName: selectedProfessional?.name ?? null,
          workId: workFilter !== "all" ? workFilter : undefined,
          workName: selectedWork?.name ?? null,
          status: statusFilter,
          entryType: entryTypeFilter,
          search: search.trim() || undefined,
        }}
        summary={data.summary}
        selectedProfessional={selectedProfessional}
        onClose={() => setReportModalOpen(false)}
        onNotify={notify}
      />

      <DeleteWorkDiaryEntryModal
        open={Boolean(deletingEntry)}
        entry={deletingEntry}
        onClose={() => setDeletingEntry(null)}
        onDeleted={async () => {
          setDeletingEntry(null);
          await fetchDashboard();
          notify("Registro excluído do Diário de Trabalho.");
        }}
      />

      {toasts.length > 0 ? (
        <div className="toasts" role="status" aria-live="polite">
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className={`toast ${toast.warn ? "is-warn" : ""}`}
            >
              <span>{toast.message}</span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
