"use client";

import { useMemo, useState, type FormEvent } from "react";
import type {
  WorkDiaryEntryView,
  WorkDiaryProfessionalView,
} from "@/lib/diario-trabalho/types";
import {
  computeEntryDuration,
  formatMinutesToHoursLabel,
  getCurrentTimeHHMMSaoPaulo,
  getTodayDateIsoSaoPaulo,
  timeToMinutes,
  WORK_DIARY_DESCRIPTION_MAX_LENGTH,
} from "@/lib/diario-trabalho/validators";

interface WorkDiaryEntryFormModalProps {
  open: boolean;
  mode: "create" | "edit" | "close";
  entry?: WorkDiaryEntryView | null;
  professionals: WorkDiaryProfessionalView[];
  onClose: () => void;
  onSaved: (entry: WorkDiaryEntryView, mode: "create" | "edit" | "close") => void;
  onOpenProfessionals?: () => void;
}

export function WorkDiaryEntryFormModal({
  open,
  mode,
  entry,
  professionals,
  onClose,
  onSaved,
  onOpenProfessionals,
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

  const [professionalId, setProfessionalId] = useState(() => {
    if (entry) return entry.professionalId;
    return selectableProfessionals.length === 1
      ? selectableProfessionals[0].id
      : "";
  });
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
  const [description, setDescription] = useState(() =>
    entry ? entry.description : "",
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

  function handleApplyFullWorkday() {
    if (
      !selectedProfessional?.workdayStartTime ||
      !selectedProfessional?.workdayEndTime
    ) {
      return;
    }
    setStartTime(selectedProfessional.workdayStartTime);
    setEndTime(selectedProfessional.workdayEndTime);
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

    setSubmitting(true);
    try {
      const payload = {
        professionalId,
        workDate,
        startTime,
        endTime: endTime.trim() || null,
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
        ? "Editar registro do Diário de Trabalho"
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

              <div className="formgrid">
                <label className="field">
                  <span>Profissional *</span>
                  <select
                    className={`select ${fieldErrors.professionalId ? "is-bad" : ""}`}
                    value={professionalId}
                    onChange={(e) => {
                      setProfessionalId(e.target.value);
                      clearFieldError("professionalId");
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

              <div className="work-diary-time-block">
                <div className="work-diary-time-block__head">
                  <span className="work-diary-time-block__label">
                    Horário do trabalho
                  </span>
                  {hasConfiguredWorkday && selectedProfessional ? (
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

                <div className="formgrid">
                  <label className="field">
                    <span>Hora de início *</span>
                    <input
                      type="time"
                      className={`input ${fieldErrors.startTime ? "is-bad" : ""}`}
                      value={startTime}
                      onChange={(e) => {
                        setStartTime(e.target.value);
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
                      Hora de fim {mode === "close" ? "*" : "(opcional)"}
                    </span>
                    <input
                      type="time"
                      className={`input ${fieldErrors.endTime ? "is-bad" : ""}`}
                      value={endTime}
                      onChange={(e) => {
                        setEndTime(e.target.value);
                        clearFieldError("endTime");
                      }}
                      disabled={submitting}
                      autoFocus={mode === "close"}
                      required={mode === "close"}
                    />
                    {fieldErrors.endTime ? (
                      <small className="bad">{fieldErrors.endTime}</small>
                    ) : !endTime && mode !== "close" ? (
                      <small className="muted">
                        Deixe em branco para salvar como &ldquo;Em andamento&rdquo;.
                      </small>
                    ) : null}
                  </label>
                </div>

                {durationPreview && durationPreview.netMinutes !== null ? (
                  <div className="work-diary-duration-hint">
                    <span>
                      Duração calculada:{" "}
                      <strong>
                        {formatMinutesToHoursLabel(durationPreview.netMinutes)}
                      </strong>
                    </span>
                    {durationPreview.breakMinutesApplied > 0 ? (
                      <span className="muted">
                        (Dia todo: {formatMinutesToHoursLabel(durationPreview.grossMinutes ?? 0)}{" "}
                        − {durationPreview.breakMinutesApplied} min de intervalo)
                      </span>
                    ) : null}
                  </div>
                ) : null}
              </div>

              <div className="field">
                <div className="quote-notes-head">
                  <label
                    htmlFor="work-diary-description"
                    className="quote-notes-head__label"
                  >
                    Descritivo do trabalho (local e atividades) *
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
                  placeholder="Ex.: Fazenda Santa Rita — instalação do quadro de comando do poço artesiano e testes de carga..."
                  maxLength={WORK_DIARY_DESCRIPTION_MAX_LENGTH}
                  disabled={submitting}
                  required
                />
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
                      : "Registrar no diário"}
              </button>
            </div>
          </form>
        </div>
      </div>
    </>
  );
}

