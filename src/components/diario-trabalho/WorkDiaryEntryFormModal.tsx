"use client";

import { useMemo, useRef, useState, type FormEvent } from "react";
import { formatCurrencyBrl } from "@/lib/format/br";
import {
  WORK_DIARY_ENTRY_TYPE_LABELS,
  WORK_DIARY_OVERTIME_MODE_LABELS,
  type WorkDiaryEntryType,
  type WorkDiaryEntryView,
  type WorkDiaryOvertimeMode,
  type WorkDiaryProfessionalView,
  type WorkDiaryWorkView,
} from "@/lib/diario-trabalho/types";
import {
  buildAbsenceDescription,
  computeEntryDuration,
  formatMinutesToHoursLabel,
  getCurrentTimeHHMMSaoPaulo,
  getTodayDateIsoSaoPaulo,
  timeToMinutes,
  WORK_DIARY_DESCRIPTION_MAX_LENGTH,
} from "@/lib/diario-trabalho/validators";
import {
  computeSingleEntryPricingPreview,
  getIsoDateDayOfWeek,
} from "@/lib/diario-trabalho/pricing";

interface WorkDiaryEntryFormModalProps {
  open: boolean;
  mode: "create" | "edit" | "close";
  entry?: WorkDiaryEntryView | null;
  professionals: WorkDiaryProfessionalView[];
  works: WorkDiaryWorkView[];
  onClose: () => void;
  onSaved: (entry: WorkDiaryEntryView, mode: "create" | "edit" | "close") => void;
  onOpenProfessionals?: () => void;
  onOpenWorks?: () => void;
}

export function WorkDiaryEntryFormModal({
  open,
  mode,
  entry,
  professionals,
  works,
  onClose,
  onSaved,
  onOpenProfessionals,
  onOpenWorks,
}: WorkDiaryEntryFormModalProps) {
  const selectableProfessionals = useMemo(() => {
    const active = professionals.filter((p) => p.isActive);
    if (
      entry &&
      !active.some((p) => p.id === entry.professionalId)
    ) {
      const inactiveCurrent = professionals.find(
        (p) => p.id === entry.professionalId,
      );
      if (inactiveCurrent) {
        return [inactiveCurrent, ...active];
      }
    }
    return active;
  }, [professionals, entry]);

  const selectableWorks = useMemo(() => {
    const active = works.filter((w) => w.isActive);
    if (entry?.workId && !active.some((w) => w.id === entry.workId)) {
      const inactiveCurrent = works.find((w) => w.id === entry.workId);
      if (inactiveCurrent) {
        return [inactiveCurrent, ...active];
      }
    }
    return active;
  }, [works, entry]);

  const [professionalId, setProfessionalId] = useState(() => {
    if (entry) return entry.professionalId;
    return selectableProfessionals.length === 1
      ? selectableProfessionals[0].id
      : "";
  });
  const [workId, setWorkId] = useState(() => entry?.workId ?? "");
  const [workDate, setWorkDate] = useState(() =>
    entry ? entry.workDate : getTodayDateIsoSaoPaulo(),
  );
  const [startTime, setStartTime] = useState(() =>
    entry ? entry.startTime : getCurrentTimeHHMMSaoPaulo(),
  );
  const [endTime, setEndTime] = useState(() => {
    if (!entry) return "";
    if (mode === "close") {
      const nowTime = getCurrentTimeHHMMSaoPaulo();
      return timeToMinutes(nowTime) > timeToMinutes(entry.startTime)
        ? nowTime
        : "";
    }
    return entry.endTime ?? "";
  });
  const [entryType, setEntryType] = useState<WorkDiaryEntryType>(() =>
    mode === "close" ? "work" : entry?.entryType ?? "work",
  );
  const [isFullDayAbsence, setIsFullDayAbsence] = useState<boolean>(() =>
    entry?.entryType === "absence" ? entry.isFullDayAbsence : false,
  );
  const [overtimeMode, setOvertimeMode] = useState<WorkDiaryOvertimeMode>(
    () => entry?.overtimeMode ?? "auto",
  );
  const [description, setDescription] = useState(() =>
    entry ? entry.description : "",
  );
  const lastAutoDescRef = useRef<string | null>(
    entry && entry.entryType === "absence" && entry.endTime
      ? buildAbsenceDescription({
          isFullDayAbsence: entry.isFullDayAbsence,
          startTime: entry.startTime,
          endTime: entry.endTime,
        })
      : null,
  );
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const selectedProfessional = useMemo(
    () => professionals.find((p) => p.id === professionalId) ?? null,
    [professionals, professionalId],
  );

  const durationPreview = useMemo(() => {
    if (!startTime || !endTime) return null;
    if (timeToMinutes(endTime) <= timeToMinutes(startTime)) return null;
    return computeEntryDuration(
      { startTime, endTime },
      {
        workdayStartTime: selectedProfessional?.workdayStartTime ?? null,
        workdayEndTime: selectedProfessional?.workdayEndTime ?? null,
        workdayBreakMinutes: selectedProfessional?.workdayBreakMinutes ?? null,
      },
    );
  }, [startTime, endTime, selectedProfessional]);

  const workDateDow = useMemo(
    () => (workDate ? getIsoDateDayOfWeek(workDate) : 1),
    [workDate],
  );

  const pricingPreview = useMemo(() => {
    if (!durationPreview || durationPreview.netMinutes === null) return null;
    const keepingOriginalProf = Boolean(
      entry && entry.professionalId === professionalId,
    );
    const effectiveRate = keepingOriginalProf
      ? entry!.hourlyRateSnapshot
      : selectedProfessional?.hourlyRate ?? null;
    const effectiveOtPct = keepingOriginalProf
      ? entry!.overtimePercentSnapshot
      : selectedProfessional?.overtimePercent ?? null;
    const effectiveHolPct = keepingOriginalProf
      ? entry!.holidayOvertimePercentSnapshot
      : selectedProfessional?.holidayOvertimePercent ?? null;

    return computeSingleEntryPricingPreview({
      workDate,
      netMinutes: durationPreview.netMinutes,
      entryType,
      overtimeMode: entryType === "absence" ? "auto" : overtimeMode,
      workdayNetMinutes: selectedProfessional?.workdayNetMinutes ?? null,
      hourlyRate: effectiveRate,
      overtimePercent: effectiveOtPct,
      holidayOvertimePercent: effectiveHolPct,
    });
  }, [durationPreview, entry, entryType, professionalId, selectedProfessional, workDate, overtimeMode]);

  if (!open) return null;

  const hasConfiguredWorkday = Boolean(
    selectedProfessional?.workdayStartTime &&
      selectedProfessional?.workdayEndTime,
  );

  function clearFieldError(field: string) {
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  }

  const isAbsence = entryType === "absence";

  function syncAbsenceDescription(params: {
    nextIsFullDay: boolean;
    nextStart: string;
    nextEnd: string;
  }) {
    if (!params.nextStart || !params.nextEnd) return;
    if (
      !params.nextIsFullDay &&
      timeToMinutes(params.nextEnd) <= timeToMinutes(params.nextStart)
    ) {
      return;
    }
    const nextAuto = buildAbsenceDescription({
      isFullDayAbsence: params.nextIsFullDay,
      startTime: params.nextStart,
      endTime: params.nextEnd,
    });
    setDescription((prev) => {
      const trimmed = prev.trim();
      if (!trimmed || trimmed === lastAutoDescRef.current) {
        lastAutoDescRef.current = nextAuto;
        return nextAuto;
      }
      return prev;
    });
  }

  function handleEntryTypeChange(nextType: WorkDiaryEntryType) {
    setEntryType(nextType);
    clearFieldError("entryType");
    clearFieldError("endTime");
    if (nextType === "absence") {
      setOvertimeMode("auto");
      const hasWorkday = Boolean(
        selectedProfessional?.workdayStartTime &&
          selectedProfessional?.workdayEndTime,
      );
      if (hasWorkday && selectedProfessional) {
        const s = selectedProfessional.workdayStartTime!;
        const e = selectedProfessional.workdayEndTime!;
        setIsFullDayAbsence(true);
        setStartTime(s);
        setEndTime(e);
        syncAbsenceDescription({
          nextIsFullDay: true,
          nextStart: s,
          nextEnd: e,
        });
      } else {
        setIsFullDayAbsence(false);
        if (startTime && endTime) {
          syncAbsenceDescription({
            nextIsFullDay: false,
            nextStart: startTime,
            nextEnd: endTime,
          });
        }
      }
    } else {
      setIsFullDayAbsence(false);
      setDescription((prev) => {
        if (prev.trim() === lastAutoDescRef.current) {
          lastAutoDescRef.current = null;
          return "";
        }
        return prev;
      });
    }
  }

  function handleAbsenceModeChange(nextFullDay: boolean) {
    setIsFullDayAbsence(nextFullDay);
    clearFieldError("startTime");
    clearFieldError("endTime");
    if (
      nextFullDay &&
      selectedProfessional?.workdayStartTime &&
      selectedProfessional?.workdayEndTime
    ) {
      const s = selectedProfessional.workdayStartTime;
      const e = selectedProfessional.workdayEndTime;
      setStartTime(s);
      setEndTime(e);
      syncAbsenceDescription({
        nextIsFullDay: true,
        nextStart: s,
        nextEnd: e,
      });
    } else {
      syncAbsenceDescription({
        nextIsFullDay: false,
        nextStart: startTime,
        nextEnd: endTime,
      });
    }
  }

  function handleApplyFullWorkday() {
    if (
      !selectedProfessional?.workdayStartTime ||
      !selectedProfessional?.workdayEndTime
    ) {
      return;
    }
    const s = selectedProfessional.workdayStartTime;
    const e = selectedProfessional.workdayEndTime;
    setStartTime(s);
    setEndTime(e);
    if (isAbsence) {
      setIsFullDayAbsence(true);
      syncAbsenceDescription({
        nextIsFullDay: true,
        nextStart: s,
        nextEnd: e,
      });
    }
    clearFieldError("startTime");
    clearFieldError("endTime");
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setErrorMessage(null);
    setFieldErrors({});

    if (mode === "close" && !endTime.trim()) {
      setFieldErrors({
        endTime: "Informe a hora de fim para encerrar este trabalho.",
      });
      return;
    }

    if (isAbsence && !endTime.trim()) {
      setFieldErrors({
        endTime: "Informe a hora de fim para registrar uma ausência de trabalho.",
      });
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        professionalId,
        workId: workId.trim() || null,
        workDate,
        startTime,
        endTime: endTime.trim() || null,
        entryType,
        isFullDayAbsence: isAbsence ? isFullDayAbsence : false,
        overtimeMode: isAbsence ? "auto" : overtimeMode,
        description,
      };

      const isUpdate = (mode === "edit" || mode === "close") && Boolean(entry);
      const url = isUpdate
        ? `/api/diario-trabalho/entries/${entry!.id}`
        : "/api/diario-trabalho/entries";
      const method = isUpdate ? "PATCH" : "POST";

      const response = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        entry?: WorkDiaryEntryView;
        error?: { message?: string; fieldErrors?: Record<string, string> };
      };

      if (!response.ok || !data.ok || !data.entry) {
        setErrorMessage(
          data.error?.message ?? "Não foi possível salvar o registro.",
        );
        if (data.error?.fieldErrors) {
          setFieldErrors(data.error.fieldErrors);
        }
        return;
      }

      onSaved(data.entry, mode);
    } catch {
      setErrorMessage("Falha de conexão ao salvar o registro.");
    } finally {
      setSubmitting(false);
    }
  }

  const descLength = description.trim().length;
  const titleText =
    mode === "close"
      ? "Encerrar trabalho em andamento"
      : mode === "edit"
        ? isAbsence
          ? "Editar registro de ausência"
          : "Editar registro do Diário de Trabalho"
        : isAbsence
          ? "Registrar ausência de trabalho"
          : "Novo registro no Diário de Trabalho";

  return (
    <>
      <div
        className="scrim"
        style={{ zIndex: 65 }}
        onClick={submitting ? undefined : onClose}
        aria-hidden="true"
      />
      <div
        className="modal-wrap"
        role="dialog"
        aria-modal="true"
        aria-labelledby="work-diary-entry-modal-title"
      >
        <div className="modal modal--wide">
          <form onSubmit={handleSubmit} noValidate>
            <div className="modal__head">
              <div>
                <h2 id="work-diary-entry-modal-title">{titleText}</h2>
                <p>
                  {mode === "close"
                    ? "Informe o horário de término e complemente o descritivo se necessário."
                    : isAbsence
                      ? "Informe o profissional, a data e o período de ausência (dia todo ou horário específico). As horas serão subtraídas no relatório PDF."
                      : "Registre o dia, o horário de início (e fim, se já concluído) e o descritivo com o local e atividades."}
                </p>
              </div>
              <button
                type="button"
                className="ibtn ibtn--sm"
                onClick={onClose}
                disabled={submitting}
                aria-label="Fechar formulário"
              >
                ✕
              </button>
            </div>

            <div className="modal__body">
              {errorMessage ? (
                <div className="banner banner--bad" role="alert">
                  {errorMessage}
                </div>
              ) : null}

              {selectableProfessionals.length === 0 ? (
                <div className="banner banner--warn" role="status">
                  <div>
                    <strong>Nenhum profissional ativo cadastrado.</strong>{" "}
                    Cadastre ao menos um profissional antes de registrar um
                    diário de trabalho.
                  </div>
                  {onOpenProfessionals ? (
                    <button
                      type="button"
                      className="btn btn--sm"
                      onClick={() => {
                        onClose();
                        onOpenProfessionals();
                      }}
                    >
                      Cadastrar profissional
                    </button>
                  ) : null}
                </div>
              ) : null}

              {mode !== "close" ? (
                <div className="field">
                  <span>Tipo de registro</span>
                  <div
                    className="chips"
                    role="group"
                    aria-label="Tipo de registro"
                  >
                    {(["work", "absence"] as const).map((typeKey) => (
                      <button
                        key={typeKey}
                        type="button"
                        className="chip"
                        aria-pressed={entryType === typeKey}
                        onClick={() => handleEntryTypeChange(typeKey)}
                        disabled={submitting}
                      >
                        {WORK_DIARY_ENTRY_TYPE_LABELS[typeKey]}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              <div className="formgrid">
                <label className="field">
                  <span>Profissional *</span>
                  <select
                    className={`select ${fieldErrors.professionalId ? "is-bad" : ""}`}
                    value={professionalId}
                    onChange={(e) => {
                      const nextProfId = e.target.value;
                      setProfessionalId(nextProfId);
                      clearFieldError("professionalId");
                      if (isAbsence && isFullDayAbsence) {
                        const nextProf =
                          professionals.find((p) => p.id === nextProfId) ?? null;
                        if (
                          nextProf?.workdayStartTime &&
                          nextProf?.workdayEndTime
                        ) {
                          setStartTime(nextProf.workdayStartTime);
                          setEndTime(nextProf.workdayEndTime);
                          syncAbsenceDescription({
                            nextIsFullDay: true,
                            nextStart: nextProf.workdayStartTime,
                            nextEnd: nextProf.workdayEndTime,
                          });
                        } else {
                          setIsFullDayAbsence(false);
                        }
                      }
                    }}
                    disabled={submitting || selectableProfessionals.length === 0}
                    required
                  >
                    <option value="">Selecione um profissional...</option>
                    {selectableProfessionals.map((prof) => (
                      <option key={prof.id} value={prof.id}>
                        {prof.name}
                        {!prof.isActive ? " (inativo)" : ""}
                      </option>
                    ))}
                  </select>
                  {fieldErrors.professionalId ? (
                    <small className="bad">{fieldErrors.professionalId}</small>
                  ) : null}
                </label>

                <label className="field">
                  <span>Dia do trabalho *</span>
                  <input
                    type="date"
                    className={`input ${fieldErrors.workDate ? "is-bad" : ""}`}
                    value={workDate}
                    onChange={(e) => {
                      setWorkDate(e.target.value);
                      clearFieldError("workDate");
                    }}
                    disabled={submitting}
                    required
                  />
                  {fieldErrors.workDate ? (
                    <small className="bad">{fieldErrors.workDate}</small>
                  ) : null}
                </label>
              </div>

              <div className={isAbsence ? "" : "formgrid"}>
                <div className="field">
                  <div className="quote-notes-head">
                    <label
                      htmlFor="work-diary-entry-work"
                      className="quote-notes-head__label"
                    >
                      Obra de trabalho (opcional)
                    </label>
                    {onOpenWorks ? (
                      <button
                        type="button"
                        className="btn btn--sm"
                        onClick={() => {
                          onClose();
                          onOpenWorks();
                        }}
                        disabled={submitting}
                      >
                        + Gerenciar obras
                      </button>
                    ) : null}
                  </div>
                  <select
                    id="work-diary-entry-work"
                    className={`select ${fieldErrors.workId ? "is-bad" : ""}`}
                    value={workId}
                    onChange={(e) => {
                      setWorkId(e.target.value);
                      clearFieldError("workId");
                    }}
                    disabled={submitting}
                  >
                    <option value="">Sem obra vinculada</option>
                    {selectableWorks.map((work) => (
                      <option key={work.id} value={work.id}>
                        {work.name}
                        {!work.isActive ? " (inativa)" : ""}
                      </option>
                    ))}
                  </select>
                  {fieldErrors.workId ? (
                    <small className="bad">{fieldErrors.workId}</small>
                  ) : null}
                </div>

                {!isAbsence ? (
                  <label className="field">
                    <span>Regime de horas</span>
                    <select
                      className={`select ${fieldErrors.overtimeMode ? "is-bad" : ""}`}
                      value={overtimeMode}
                      onChange={(e) => {
                        setOvertimeMode(e.target.value as WorkDiaryOvertimeMode);
                        clearFieldError("overtimeMode");
                      }}
                      disabled={submitting}
                    >
                      {(["auto", "overtime", "holiday"] as const).map((opt) => (
                        <option key={opt} value={opt}>
                          {WORK_DIARY_OVERTIME_MODE_LABELS[opt]}
                        </option>
                      ))}
                    </select>
                    {fieldErrors.overtimeMode ? (
                      <small className="bad">{fieldErrors.overtimeMode}</small>
                    ) : overtimeMode === "auto" && workDateDow === 0 ? (
                      <small className="muted">
                        Domingo: aplica automaticamente % de domingo/feriado.
                      </small>
                    ) : overtimeMode === "auto" && workDateDow === 6 ? (
                      <small className="muted">
                        Sábado: aplica automaticamente % de hora extra normal.
                      </small>
                    ) : null}
                  </label>
                ) : null}
              </div>

              <div className="work-diary-time-block">
                <div className="work-diary-time-block__head">
                  <span className="work-diary-time-block__label">
                    {isAbsence ? "Período da ausência" : "Horário do trabalho"}
                  </span>
                  {isAbsence ? (
                    <div
                      className="chips"
                      role="group"
                      aria-label="Duração da ausência"
                    >
                      <button
                        type="button"
                        className="chip"
                        aria-pressed={isFullDayAbsence}
                        onClick={() => handleAbsenceModeChange(true)}
                        disabled={submitting || !hasConfiguredWorkday}
                        title={
                          hasConfiguredWorkday && selectedProfessional
                            ? `Preencher com a jornada padrão (${selectedProfessional.workdayStartTime} – ${selectedProfessional.workdayEndTime})`
                            : "Configure a jornada padrão do profissional para usar a opção Dia todo"
                        }
                      >
                        Dia todo
                        {hasConfiguredWorkday && selectedProfessional
                          ? ` (${selectedProfessional.workdayStartTime} – ${selectedProfessional.workdayEndTime})`
                          : ""}
                      </button>
                      <button
                        type="button"
                        className="chip"
                        aria-pressed={!isFullDayAbsence}
                        onClick={() => handleAbsenceModeChange(false)}
                        disabled={submitting}
                      >
                        Horário específico
                      </button>
                    </div>
                  ) : hasConfiguredWorkday && selectedProfessional ? (
                    <button
                      type="button"
                      className="btn btn--sm"
                      onClick={handleApplyFullWorkday}
                      disabled={submitting}
                      title="Preencher início e fim com a jornada padrão cadastrada para este profissional"
                    >
                      Dia todo ({selectedProfessional.workdayStartTime} –{" "}
                      {selectedProfessional.workdayEndTime})
                    </button>
                  ) : null}
                </div>

                {isAbsence && !hasConfiguredWorkday && selectedProfessional ? (
                  <small className="muted" style={{ display: "block" }}>
                    Este profissional não possui jornada padrão configurada.
                    Informe manualmente a hora de início e fim da ausência.
                  </small>
                ) : null}

                <div className="formgrid">
                  <label className="field">
                    <span>Hora de início *</span>
                    <input
                      type="time"
                      className={`input ${fieldErrors.startTime ? "is-bad" : ""}`}
                      value={startTime}
                      onChange={(e) => {
                        const nextStart = e.target.value;
                        setStartTime(nextStart);
                        if (isAbsence) {
                          setIsFullDayAbsence(false);
                          syncAbsenceDescription({
                            nextIsFullDay: false,
                            nextStart,
                            nextEnd: endTime,
                          });
                        }
                        clearFieldError("startTime");
                        clearFieldError("endTime");
                      }}
                      disabled={submitting}
                      required
                    />
                    {fieldErrors.startTime ? (
                      <small className="bad">{fieldErrors.startTime}</small>
                    ) : null}
                  </label>

                  <label className="field">
                    <span>
                      Hora de fim{" "}
                      {mode === "close" || isAbsence ? "*" : "(opcional)"}
                    </span>
                    <input
                      type="time"
                      className={`input ${fieldErrors.endTime ? "is-bad" : ""}`}
                      value={endTime}
                      onChange={(e) => {
                        const nextEnd = e.target.value;
                        setEndTime(nextEnd);
                        if (isAbsence) {
                          setIsFullDayAbsence(false);
                          syncAbsenceDescription({
                            nextIsFullDay: false,
                            nextStart: startTime,
                            nextEnd,
                          });
                        }
                        clearFieldError("endTime");
                      }}
                      disabled={submitting}
                      autoFocus={mode === "close"}
                      required={mode === "close" || isAbsence}
                    />
                    {fieldErrors.endTime ? (
                      <small className="bad">{fieldErrors.endTime}</small>
                    ) : !endTime && mode !== "close" && !isAbsence ? (
                      <small className="muted">
                        Deixe em branco para salvar como &ldquo;Em andamento&rdquo;.
                      </small>
                    ) : null}
                  </label>
                </div>

                {durationPreview && durationPreview.netMinutes !== null ? (
                  <div className="work-diary-duration-hint">
                    {isAbsence ? (
                      <>
                        <span>
                          Ausência a abater no PDF:{" "}
                          <strong style={{ color: "var(--bad)" }}>
                            -{formatMinutesToHoursLabel(durationPreview.netMinutes)}
                          </strong>
                        </span>
                        {durationPreview.breakMinutesApplied > 0 ? (
                          <span className="muted">
                            (−{durationPreview.breakMinutesApplied} min de intervalo)
                          </span>
                        ) : null}
                        {pricingPreview && pricingPreview.totalValue !== null ? (
                          <span>
                            · Desconto estimado:{" "}
                            <strong className="num" style={{ color: "var(--bad)" }}>
                              {formatCurrencyBrl(-pricingPreview.totalValue)}
                            </strong>
                          </span>
                        ) : null}
                      </>
                    ) : (
                      <>
                        <span>
                          Duração calculada:{" "}
                          <strong>
                            {formatMinutesToHoursLabel(durationPreview.netMinutes)}
                          </strong>
                        </span>
                        {durationPreview.breakMinutesApplied > 0 ? (
                          <span className="muted">
                            (−{durationPreview.breakMinutesApplied} min de intervalo)
                          </span>
                        ) : null}
                        {pricingPreview && pricingPreview.holidayOvertimeMinutes > 0 ? (
                          <span className="muted">
                            · Dom./Fer.:{" "}
                            <strong>
                              {formatMinutesToHoursLabel(
                                pricingPreview.holidayOvertimeMinutes,
                              )}
                            </strong>
                          </span>
                        ) : pricingPreview && pricingPreview.overtimeMinutes > 0 ? (
                          <span className="muted">
                            ·{" "}
                            {pricingPreview.regularMinutes > 0
                              ? `${formatMinutesToHoursLabel(pricingPreview.regularMinutes)} normal + `
                              : ""}
                            <strong>
                              {formatMinutesToHoursLabel(
                                pricingPreview.overtimeMinutes,
                              )}{" "}
                              extra
                            </strong>
                          </span>
                        ) : null}
                        {pricingPreview && pricingPreview.totalValue !== null ? (
                          <span>
                            · Valor estimado:{" "}
                            <strong className="num">
                              {formatCurrencyBrl(pricingPreview.totalValue)}
                            </strong>
                          </span>
                        ) : null}
                      </>
                    )}
                  </div>
                ) : null}
              </div>

              <div className="field">
                <div className="quote-notes-head">
                  <label
                    htmlFor="work-diary-description"
                    className="quote-notes-head__label"
                  >
                    {isAbsence
                      ? "Descritivo da ausência (editável)"
                      : "Descritivo do trabalho (opcional)"}
                  </label>
                  <small className="muted">
                    {descLength.toLocaleString("pt-BR")} /{" "}
                    {WORK_DIARY_DESCRIPTION_MAX_LENGTH.toLocaleString("pt-BR")}
                  </small>
                </div>
                <textarea
                  id="work-diary-description"
                  className={`textarea ${fieldErrors.description ? "is-bad" : ""}`}
                  rows={5}
                  value={description}
                  onChange={(e) => {
                    setDescription(e.target.value);
                    clearFieldError("description");
                  }}
                  placeholder={
                    isAbsence
                      ? "Ex.: Ausência de trabalho — dia todo. Motivo: consulta médica."
                      : "Ex.: Instalação do quadro de comando do poço artesiano e testes de carga..."
                  }
                  maxLength={WORK_DIARY_DESCRIPTION_MAX_LENGTH}
                  disabled={submitting}
                />
                {isAbsence ? (
                  <small className="muted">
                    Se ficar em branco ao salvar, o sistema gera automaticamente a
                    mensagem padrão de ausência de trabalho.
                  </small>
                ) : null}
                {fieldErrors.description ? (
                  <small className="bad">{fieldErrors.description}</small>
                ) : null}
              </div>
            </div>

            <div className="modal__foot">
              <button
                type="button"
                className="btn"
                onClick={onClose}
                disabled={submitting}
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="btn btn--primary"
                disabled={submitting || selectableProfessionals.length === 0}
              >
                {submitting
                  ? "Salvando..."
                  : mode === "close"
                    ? "Confirmar encerramento"
                    : mode === "edit"
                      ? "Salvar alterações"
                      : isAbsence
                        ? "Registrar ausência"
                        : "Registrar no diário"}
              </button>
            </div>
          </form>
        </div>
      </div>
    </>
  );
}

