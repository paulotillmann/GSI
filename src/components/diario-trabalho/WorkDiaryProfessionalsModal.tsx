"use client";

import { useMemo, useState, type FormEvent } from "react";
import {
  formatCpf,
  formatCurrencyBrl,
  formatPhoneBr,
  parseDecimalBrl,
} from "@/lib/format/br";
import type { WorkDiaryProfessionalView } from "@/lib/diario-trabalho/types";
import {
  computeWorkdayNetMinutes,
  formatMinutesToHoursLabel,
  timeToMinutes,
} from "@/lib/diario-trabalho/validators";
import {
  computeEffectiveHourlyRate,
  formatDecimalInputPtBr,
  formatPercentBr,
} from "@/lib/diario-trabalho/pricing";
import { StatusPill } from "@/components/ds/StatusStates";

interface WorkDiaryProfessionalsModalProps {
  open: boolean;
  professionals: WorkDiaryProfessionalView[];
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
  onClose: () => void;
  onProfessionalsChanged: (professionals: WorkDiaryProfessionalView[]) => void;
  onNotify: (message: string, warn?: boolean) => void;
}

export function WorkDiaryProfessionalsModal({
  open,
  professionals,
  canCreate,
  canEdit,
  canDelete,
  onClose,
  onProfessionalsChanged,
  onNotify,
}: WorkDiaryProfessionalsModalProps) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive">(
    "all",
  );

  // Formulário de criação / edição
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [cpf, setCpf] = useState("");
  const [workdayStartTime, setWorkdayStartTime] = useState("");
  const [workdayEndTime, setWorkdayEndTime] = useState("");
  const [workdayBreakMinutes, setWorkdayBreakMinutes] = useState("");
  const [hourlyRate, setHourlyRate] = useState("");
  const [overtimePercent, setOvertimePercent] = useState("");
  const [holidayOvertimePercent, setHolidayOvertimePercent] = useState("");
  const [isActive, setIsActive] = useState(true);

  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const visibleProfessionals = useMemo(() => {
    const q = search
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .trim();

    return professionals.filter((p) => {
      if (statusFilter === "active" && !p.isActive) return false;
      if (statusFilter === "inactive" && p.isActive) return false;
      if (!q) return true;
      const hay = `${p.name} ${p.whatsappE164} ${p.cpf ?? ""}`
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [professionals, search, statusFilter]);

  const workdayPreview = useMemo(() => {
    if (!workdayStartTime || !workdayEndTime) return null;
    const gross =
      timeToMinutes(workdayEndTime) - timeToMinutes(workdayStartTime);
    if (gross <= 0) return null;
    const brkRaw = workdayBreakMinutes.trim()
      ? Number(workdayBreakMinutes.trim())
      : 0;
    const brk = Number.isInteger(brkRaw) && brkRaw > 0 ? brkRaw : 0;
    const net = computeWorkdayNetMinutes(workdayStartTime, workdayEndTime, brk);
    if (net === null) return null;
    return { gross, brk, net };
  }, [workdayStartTime, workdayEndTime, workdayBreakMinutes]);

  const ratePreview = useMemo(() => {
    const parsedRate = parseDecimalBrl(hourlyRate);
    if (!parsedRate) return null;
    const base = Number(parsedRate);
    if (!Number.isFinite(base) || base < 0) return null;
    const parsedOt = parseDecimalBrl(overtimePercent.replace(/%/g, ""));
    const parsedHol = parseDecimalBrl(holidayOvertimePercent.replace(/%/g, ""));
    const otPct = parsedOt ? Number(parsedOt) : null;
    const holPct = parsedHol ? Number(parsedHol) : null;
    return {
      base,
      otPct,
      holPct,
      otRate: otPct !== null ? computeEffectiveHourlyRate(base, otPct) : null,
      holRate: holPct !== null ? computeEffectiveHourlyRate(base, holPct) : null,
    };
  }, [hourlyRate, overtimePercent, holidayOvertimePercent]);

  if (!open) return null;

  const canShowForm = editingId ? canEdit : canCreate;

  function resetForm() {
    setEditingId(null);
    setName("");
    setWhatsapp("");
    setCpf("");
    setWorkdayStartTime("");
    setWorkdayEndTime("");
    setWorkdayBreakMinutes("");
    setHourlyRate("");
    setOvertimePercent("");
    setHolidayOvertimePercent("");
    setIsActive(true);
    setFormError(null);
    setFieldErrors({});
  }

  function startEdit(prof: WorkDiaryProfessionalView) {
    setEditingId(prof.id);
    setName(prof.name);
    setWhatsapp(formatPhoneBr(prof.whatsappE164));
    setCpf(prof.cpf ? formatCpf(prof.cpf) : "");
    setWorkdayStartTime(prof.workdayStartTime ?? "");
    setWorkdayEndTime(prof.workdayEndTime ?? "");
    setWorkdayBreakMinutes(
      prof.workdayBreakMinutes !== null ? String(prof.workdayBreakMinutes) : "",
    );
    setHourlyRate(formatDecimalInputPtBr(prof.hourlyRate));
    setOvertimePercent(
      prof.overtimePercent !== null ? formatDecimalInputPtBr(prof.overtimePercent) : "",
    );
    setHolidayOvertimePercent(
      prof.holidayOvertimePercent !== null
        ? formatDecimalInputPtBr(prof.holidayOvertimePercent)
        : "",
    );
    setIsActive(prof.isActive);
    setFormError(null);
    setFieldErrors({});
    setConfirmDeleteId(null);
  }

  function clearFieldError(field: string) {
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  }

  async function reloadProfessionals() {
    const res = await fetch("/api/diario-trabalho/professionals", {
      cache: "no-store",
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      professionals?: WorkDiaryProfessionalView[];
    };
    if (res.ok && data.ok && Array.isArray(data.professionals)) {
      onProfessionalsChanged(data.professionals);
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    setFieldErrors({});
    setSubmitting(true);

    try {
      const payload = {
        name: name.trim(),
        whatsapp,
        cpf: cpf.trim() || null,
        workdayStartTime: workdayStartTime.trim() || null,
        workdayEndTime: workdayEndTime.trim() || null,
        workdayBreakMinutes: workdayBreakMinutes.trim()
          ? Number(workdayBreakMinutes.trim())
          : null,
        hourlyRate: hourlyRate.trim() || null,
        overtimePercent: overtimePercent.trim() || null,
        holidayOvertimePercent: holidayOvertimePercent.trim() || null,
        isActive,
      };

      const url = editingId
        ? `/api/diario-trabalho/professionals/${editingId}`
        : "/api/diario-trabalho/professionals";
      const method = editingId ? "PATCH" : "POST";

      const response = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        professional?: WorkDiaryProfessionalView;
        error?: { message?: string; fieldErrors?: Record<string, string> };
      };

      if (!response.ok || !data.ok || !data.professional) {
        setFormError(
          data.error?.message ?? "Não foi possível salvar o profissional.",
        );
        if (data.error?.fieldErrors) {
          setFieldErrors(data.error.fieldErrors);
        }
        return;
      }

      const wasEditing = Boolean(editingId);
      const savedName = data.professional.name;
      resetForm();
      await reloadProfessionals();
      onNotify(
        wasEditing
          ? `Profissional "${savedName}" atualizado.`
          : `Profissional "${savedName}" cadastrado.`,
      );
    } catch {
      setFormError("Falha de conexão ao salvar o profissional.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleActive(prof: WorkDiaryProfessionalView) {
    setFormError(null);
    setBusyId(prof.id);
    const nextActive = !prof.isActive;
    try {
      const response = await fetch(
        `/api/diario-trabalho/professionals/${prof.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: prof.name,
            whatsapp: prof.whatsappE164,
            cpf: prof.cpf,
            workdayStartTime: prof.workdayStartTime,
            workdayEndTime: prof.workdayEndTime,
            workdayBreakMinutes: prof.workdayBreakMinutes,
            hourlyRate: prof.hourlyRate,
            overtimePercent: prof.overtimePercent,
            holidayOvertimePercent: prof.holidayOvertimePercent,
            isActive: nextActive,
          }),
        },
      );
      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: { message?: string };
      };
      if (!response.ok || !data.ok) {
        setFormError(
          data.error?.message ?? "Não foi possível alterar o status.",
        );
        return;
      }
      if (editingId === prof.id) {
        setIsActive(nextActive);
      }
      await reloadProfessionals();
      onNotify(
        nextActive
          ? `Profissional "${prof.name}" reativado.`
          : `Profissional "${prof.name}" inativado.`,
      );
    } catch {
      setFormError("Erro de conexão ao atualizar profissional.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(prof: WorkDiaryProfessionalView) {
    setFormError(null);
    setBusyId(prof.id);
    try {
      const response = await fetch(
        `/api/diario-trabalho/professionals/${prof.id}`,
        {
          method: "DELETE",
        },
      );
      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: { message?: string };
      };
      if (!response.ok || !data.ok) {
        setFormError(
          data.error?.message ?? "Não foi possível excluir o profissional.",
        );
        return;
      }
      if (editingId === prof.id) {
        resetForm();
      }
      setConfirmDeleteId(null);
      await reloadProfessionals();
      onNotify(`Profissional "${prof.name}" excluído.`);
    } catch {
      setFormError("Erro de conexão ao excluir profissional.");
    } finally {
      setBusyId(null);
    }
  }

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
        aria-labelledby="work-diary-professionals-modal-title"
      >
        <div className="modal modal--xl">
          <div className="modal__head">
            <div>
              <h2 id="work-diary-professionals-modal-title">
                Profissionais do Diário de Trabalho
              </h2>
              <p>
                Cadastre nome, WhatsApp (para identificação futura no agente do
                WhatsApp), CPF e a jornada padrão de &ldquo;dia todo&rdquo;.
              </p>
            </div>
            <button
              type="button"
              className="ibtn ibtn--sm"
              onClick={onClose}
              disabled={submitting}
              aria-label="Fechar modal de profissionais"
            >
              ✕
            </button>
          </div>

          <div className="modal__body">
            {formError ? (
              <div className="banner banner--bad" role="alert">
                {formError}
              </div>
            ) : null}

            {canShowForm ? (
              <form
                onSubmit={handleSubmit}
                noValidate
                className="work-diary-prof-form"
              >
                <div className="work-diary-prof-form__head">
                  <strong>
                    {editingId
                      ? "Editar profissional"
                      : "Cadastrar novo profissional"}
                  </strong>
                  {editingId ? (
                    <button
                      type="button"
                      className="btn btn--sm"
                      onClick={resetForm}
                      disabled={submitting}
                    >
                      Cancelar edição
                    </button>
                  ) : null}
                </div>

                <div className="work-diary-prof-grid">
                  <label className="field">
                    <span>Nome do profissional *</span>
                    <input
                      type="text"
                      className={`input ${fieldErrors.name ? "is-bad" : ""}`}
                      value={name}
                      onChange={(e) => {
                        setName(e.target.value);
                        clearFieldError("name");
                      }}
                      placeholder="Ex.: João Silva"
                      maxLength={120}
                      disabled={submitting}
                      required
                    />
                    {fieldErrors.name ? (
                      <small className="bad">{fieldErrors.name}</small>
                    ) : null}
                  </label>

                  <label className="field">
                    <span>WhatsApp *</span>
                    <input
                      type="tel"
                      inputMode="tel"
                      className={`input ${fieldErrors.whatsapp ? "is-bad" : ""}`}
                      value={whatsapp}
                      onChange={(e) => {
                        setWhatsapp(formatPhoneBr(e.target.value));
                        clearFieldError("whatsapp");
                      }}
                      placeholder="(34) 99999-9999"
                      disabled={submitting}
                      required
                    />
                    {fieldErrors.whatsapp ? (
                      <small className="bad">{fieldErrors.whatsapp}</small>
                    ) : null}
                  </label>

                  <label className="field">
                    <span>CPF (opcional)</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      className={`input ${fieldErrors.cpf ? "is-bad" : ""}`}
                      value={cpf}
                      onChange={(e) => {
                        setCpf(formatCpf(e.target.value));
                        clearFieldError("cpf");
                      }}
                      placeholder="000.000.000-00"
                      maxLength={14}
                      disabled={submitting}
                    />
                    {fieldErrors.cpf ? (
                      <small className="bad">{fieldErrors.cpf}</small>
                    ) : null}
                  </label>
                </div>

                <div className="work-diary-prof-workday">
                  <div className="work-diary-prof-workday__title">
                    <span>Jornada padrão (&ldquo;Dia todo&rdquo; — opcional)</span>
                    {workdayPreview ? (
                      <StatusPill tone="info" plain>
                        {formatMinutesToHoursLabel(workdayPreview.net)}/dia
                        {workdayPreview.brk > 0
                          ? ` (${formatMinutesToHoursLabel(workdayPreview.gross)} − ${workdayPreview.brk} min)`
                          : ""}
                      </StatusPill>
                    ) : (
                      <small className="muted">
                        Usada no atalho &ldquo;Dia todo&rdquo; e pelo agente do WhatsApp na Etapa 2
                      </small>
                    )}
                  </div>

                  <div className="work-diary-prof-grid">
                    <label className="field">
                      <span>Hora início</span>
                      <input
                        type="time"
                        className={`input ${fieldErrors.workdayStartTime ? "is-bad" : ""}`}
                        value={workdayStartTime}
                        onChange={(e) => {
                          setWorkdayStartTime(e.target.value);
                          clearFieldError("workdayStartTime");
                          clearFieldError("workdayEndTime");
                          clearFieldError("workdayBreakMinutes");
                        }}
                        disabled={submitting}
                      />
                      {fieldErrors.workdayStartTime ? (
                        <small className="bad">
                          {fieldErrors.workdayStartTime}
                        </small>
                      ) : null}
                    </label>

                    <label className="field">
                      <span>Hora fim</span>
                      <input
                        type="time"
                        className={`input ${fieldErrors.workdayEndTime ? "is-bad" : ""}`}
                        value={workdayEndTime}
                        onChange={(e) => {
                          setWorkdayEndTime(e.target.value);
                          clearFieldError("workdayEndTime");
                          clearFieldError("workdayBreakMinutes");
                        }}
                        disabled={submitting}
                      />
                      {fieldErrors.workdayEndTime ? (
                        <small className="bad">
                          {fieldErrors.workdayEndTime}
                        </small>
                      ) : null}
                    </label>

                    <label className="field">
                      <span>Intervalo / almoço (min)</span>
                      <input
                        type="number"
                        min={0}
                        max={720}
                        step={5}
                        inputMode="numeric"
                        className={`input ${fieldErrors.workdayBreakMinutes ? "is-bad" : ""}`}
                        value={workdayBreakMinutes}
                        onChange={(e) => {
                          setWorkdayBreakMinutes(e.target.value);
                          clearFieldError("workdayBreakMinutes");
                        }}
                        placeholder="Ex.: 60"
                        disabled={submitting}
                      />
                      {fieldErrors.workdayBreakMinutes ? (
                        <small className="bad">
                          {fieldErrors.workdayBreakMinutes}
                        </small>
                      ) : null}
                    </label>
                  </div>
                </div>

                <div className="work-diary-prof-workday">
                  <div className="work-diary-prof-workday__title">
                    <span>Remuneração e horas extras (opcional)</span>
                    {ratePreview ? (
                      <StatusPill tone="info" plain>
                        {formatCurrencyBrl(ratePreview.base)}/h
                        {ratePreview.otRate !== null
                          ? ` · Extra: ${formatCurrencyBrl(ratePreview.otRate)}/h`
                          : ""}
                        {ratePreview.holRate !== null
                          ? ` · Dom./Fer.: ${formatCurrencyBrl(ratePreview.holRate)}/h`
                          : ""}
                      </StatusPill>
                    ) : (
                      <small className="muted">
                        Usada no cálculo automático dos novos registros do diário
                      </small>
                    )}
                  </div>

                  <div className="work-diary-prof-grid">
                    <label className="field">
                      <span>Valor da hora (R$)</span>
                      <input
                        type="text"
                        inputMode="decimal"
                        className={`input ${fieldErrors.hourlyRate ? "is-bad" : ""}`}
                        value={hourlyRate}
                        onChange={(e) => {
                          setHourlyRate(e.target.value);
                          clearFieldError("hourlyRate");
                        }}
                        placeholder="Ex.: 35,00"
                        disabled={submitting}
                      />
                      {fieldErrors.hourlyRate ? (
                        <small className="bad">{fieldErrors.hourlyRate}</small>
                      ) : null}
                    </label>

                    <label className="field">
                      <span>Hora extra normal (%)</span>
                      <input
                        type="text"
                        inputMode="decimal"
                        className={`input ${fieldErrors.overtimePercent ? "is-bad" : ""}`}
                        value={overtimePercent}
                        onChange={(e) => {
                          setOvertimePercent(e.target.value);
                          clearFieldError("overtimePercent");
                        }}
                        placeholder="Ex.: 50"
                        disabled={submitting}
                      />
                      {fieldErrors.overtimePercent ? (
                        <small className="bad">
                          {fieldErrors.overtimePercent}
                        </small>
                      ) : null}
                    </label>

                    <label className="field">
                      <span>Hora extra dom./feriado (%)</span>
                      <input
                        type="text"
                        inputMode="decimal"
                        className={`input ${fieldErrors.holidayOvertimePercent ? "is-bad" : ""}`}
                        value={holidayOvertimePercent}
                        onChange={(e) => {
                          setHolidayOvertimePercent(e.target.value);
                          clearFieldError("holidayOvertimePercent");
                        }}
                        placeholder="Ex.: 100"
                        disabled={submitting}
                      />
                      {fieldErrors.holidayOvertimePercent ? (
                        <small className="bad">
                          {fieldErrors.holidayOvertimePercent}
                        </small>
                      ) : null}
                    </label>
                  </div>
                </div>

                <div className="work-diary-prof-form__foot">
                  <button
                    type="submit"
                    className="btn btn--primary"
                    disabled={submitting}
                  >
                    {submitting
                      ? "Salvando..."
                      : editingId
                        ? "Salvar profissional"
                        : "+ Cadastrar profissional"}
                  </button>
                </div>
              </form>
            ) : null}

            <div className="toolbar" style={{ marginBottom: 0 }}>
              <div className="searchbox">
                <input
                  type="search"
                  className="input"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar por nome, WhatsApp ou CPF..."
                  aria-label="Buscar profissionais"
                />
              </div>
              <div className="chips" role="group" aria-label="Filtrar status">
                {(
                  [
                    ["all", "Todos"],
                    ["active", "Ativos"],
                    ["inactive", "Inativos"],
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
            </div>

            {visibleProfessionals.length === 0 ? (
              <div
                className="muted"
                style={{
                  textAlign: "center",
                  padding: "24px 12px",
                  fontSize: "var(--fs-sm)",
                }}
              >
                {professionals.length === 0
                  ? "Nenhum profissional cadastrado ainda."
                  : "Nenhum profissional encontrado para os filtros aplicados."}
              </div>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Profissional</th>
                      <th>WhatsApp</th>
                      <th>CPF</th>
                      <th>Jornada padrão</th>
                      <th>Valor / Extras</th>
                      <th>Status</th>
                      <th style={{ textAlign: "right" }}>Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleProfessionals.map((prof) => {
                      const isBusy = busyId === prof.id;
                      const isConfirmingDelete = confirmDeleteId === prof.id;
                      return (
                        <tr key={prof.id}>
                          <td>
                            <div style={{ fontWeight: 700 }}>{prof.name}</div>
                            <small className="muted">
                              {prof.entriesCount}{" "}
                              {prof.entriesCount === 1
                                ? "apontamento"
                                : "apontamentos"}
                            </small>
                          </td>
                          <td className="num">
                            {formatPhoneBr(prof.whatsappE164)}
                          </td>
                          <td className="num">
                            {prof.cpf ? formatCpf(prof.cpf) : "—"}
                          </td>
                          <td>
                            {prof.workdayStartTime && prof.workdayEndTime ? (
                              <div>
                                <div className="num" style={{ fontWeight: 600 }}>
                                  {prof.workdayStartTime} – {prof.workdayEndTime}
                                </div>
                                <small className="muted">
                                  {prof.workdayNetMinutes !== null
                                    ? `${formatMinutesToHoursLabel(prof.workdayNetMinutes)}/dia`
                                    : ""}
                                  {prof.workdayBreakMinutes
                                    ? ` · ${prof.workdayBreakMinutes} min intervalo`
                                    : ""}
                                </small>
                              </div>
                            ) : (
                              <span className="muted">Não definida</span>
                            )}
                          </td>
                          <td>
                            {prof.hourlyRate !== null ? (
                              <div>
                                <div className="num" style={{ fontWeight: 600 }}>
                                  {formatCurrencyBrl(prof.hourlyRate)}/h
                                </div>
                                {prof.overtimePercent !== null ||
                                prof.holidayOvertimePercent !== null ? (
                                  <small className="muted">
                                    {prof.overtimePercent !== null
                                      ? `Extra ${formatPercentBr(prof.overtimePercent)}`
                                      : ""}
                                    {prof.overtimePercent !== null &&
                                    prof.holidayOvertimePercent !== null
                                      ? " · "
                                      : ""}
                                    {prof.holidayOvertimePercent !== null
                                      ? `Dom./Fer. ${formatPercentBr(prof.holidayOvertimePercent)}`
                                      : ""}
                                  </small>
                                ) : null}
                              </div>
                            ) : (
                              <span className="muted">Não definido</span>
                            )}
                          </td>
                          <td>
                            <StatusPill tone={prof.isActive ? "good" : "neutral"}>
                              {prof.isActive ? "Ativo" : "Inativo"}
                            </StatusPill>
                          </td>
                          <td>
                            <div className="work-diary-row-actions">
                              {canEdit ? (
                                <button
                                  type="button"
                                  className="btn btn--sm"
                                  onClick={() => startEdit(prof)}
                                  disabled={isBusy}
                                >
                                  Editar
                                </button>
                              ) : null}
                              {canEdit ? (
                                <button
                                  type="button"
                                  className="btn btn--sm"
                                  onClick={() => handleToggleActive(prof)}
                                  disabled={isBusy}
                                >
                                  {prof.isActive ? "Inativar" : "Reativar"}
                                </button>
                              ) : null}
                              {canDelete ? (
                                prof.entriesCount > 0 ? (
                                  <button
                                    type="button"
                                    className="btn btn--sm"
                                    disabled
                                    title="Possui apontamentos no diário; use Inativar para preservar o histórico."
                                  >
                                    Excluir
                                  </button>
                                ) : isConfirmingDelete ? (
                                  <>
                                    <button
                                      type="button"
                                      className="btn btn--sm btn--danger"
                                      onClick={() => handleDelete(prof)}
                                      disabled={isBusy}
                                    >
                                      {isBusy ? "..." : "Confirmar"}
                                    </button>
                                    <button
                                      type="button"
                                      className="btn btn--sm"
                                      onClick={() => setConfirmDeleteId(null)}
                                      disabled={isBusy}
                                    >
                                      Cancelar
                                    </button>
                                  </>
                                ) : (
                                  <button
                                    type="button"
                                    className="btn btn--sm"
                                    onClick={() => setConfirmDeleteId(prof.id)}
                                    disabled={isBusy}
                                  >
                                    Excluir
                                  </button>
                                )
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="modal__foot">
            <button
              type="button"
              className="btn"
              onClick={onClose}
              disabled={submitting}
            >
              Fechar
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
