"use client";

import { useState, type FormEvent } from "react";
import { formatCurrencyBrl, formatPhoneBr } from "@/lib/format/br";
import type {
  WorkDiaryProfessionalView,
  WorkDiarySummary,
} from "@/lib/diario-trabalho/types";
import {
  formatMinutesToHoursLabel,
  formatSignedMinutesToHoursLabel,
} from "@/lib/diario-trabalho/validators";
import {
  buildDefaultWorkDiaryEmailDraft,
  buildDefaultWorkDiaryWhatsappCaption,
  buildWorkDiaryMailtoHref,
  buildWorkDiaryReportFileName,
  buildWorkDiaryReportQueryString,
  formatReportPeriodLabel,
  isValidEmailAddress,
  WORK_DIARY_ENTRY_TYPE_FILTER_LABELS,
  WORK_DIARY_STATUS_LABELS,
  type WorkDiaryReportFilters,
} from "@/lib/diario-trabalho/report";
import { StatusPill } from "@/components/ds/StatusStates";

interface WorkDiaryReportModalProps {
  open: boolean;
  filters: WorkDiaryReportFilters;
  summary: WorkDiarySummary;
  selectedProfessional: WorkDiaryProfessionalView | null;
  onClose: () => void;
  onNotify: (message: string, warn?: boolean) => void;
}

type SendChannel = "whatsapp" | "email";

export function WorkDiaryReportModal({
  open,
  filters,
  summary,
  selectedProfessional,
  onClose,
  onNotify,
}: WorkDiaryReportModalProps) {
  const [channel, setChannel] = useState<SendChannel>("whatsapp");
  const [includeValues, setIncludeValues] = useState(false);

  // WhatsApp
  const [phone, setPhone] = useState("");
  const [caption, setCaption] = useState(() =>
    buildDefaultWorkDiaryWhatsappCaption({
      fromDate: filters.fromDate,
      toDate: filters.toDate,
      professionalName: filters.professionalName,
      workName: filters.workName,
      totalEntries: summary.totalEntries,
      totalNetMinutes: summary.totalNetMinutes,
      totalAbsenceMinutes: summary.totalAbsenceMinutes,
      includeValues: false,
      totalValue: summary.totalValue,
      totalAbsenceValue: summary.totalAbsenceValue,
    }),
  );

  // E-mail (download + mailto)
  const defaultEmail = buildDefaultWorkDiaryEmailDraft({
    fromDate: filters.fromDate,
    toDate: filters.toDate,
    professionalName: filters.professionalName,
    workName: filters.workName,
    totalEntries: summary.totalEntries,
    totalNetMinutes: summary.totalNetMinutes,
    totalAbsenceMinutes: summary.totalAbsenceMinutes,
    includeValues: false,
    totalValue: summary.totalValue,
    totalAbsenceValue: summary.totalAbsenceValue,
  });
  const [emailTo, setEmailTo] = useState("");
  const [emailSubject, setEmailSubject] = useState(defaultEmail.subject);
  const [emailBody, setEmailBody] = useState(defaultEmail.body);

  const [submitting, setSubmitting] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  if (!open) return null;

  const effectiveFilters: WorkDiaryReportFilters = {
    ...filters,
    includeValues,
  };
  const fileName = buildWorkDiaryReportFileName(
    filters.fromDate,
    filters.toDate,
  );
  const periodLabel = formatReportPeriodLabel(filters.fromDate, filters.toDate);
  const previewUrl = `/api/diario-trabalho/report/pdf?${buildWorkDiaryReportQueryString(effectiveFilters)}`;
  const downloadUrl = `/api/diario-trabalho/report/pdf?${buildWorkDiaryReportQueryString(effectiveFilters, { download: true })}`;

  function handleToggleIncludeValues(checked: boolean) {
    setIncludeValues(checked);
    setCaption(
      buildDefaultWorkDiaryWhatsappCaption({
        fromDate: filters.fromDate,
        toDate: filters.toDate,
        professionalName: filters.professionalName,
        workName: filters.workName,
        totalEntries: summary.totalEntries,
        totalNetMinutes: summary.totalNetMinutes,
        totalAbsenceMinutes: summary.totalAbsenceMinutes,
        includeValues: checked,
        totalValue: summary.totalValue,
        totalAbsenceValue: summary.totalAbsenceValue,
      }),
    );
    const nextEmail = buildDefaultWorkDiaryEmailDraft({
      fromDate: filters.fromDate,
      toDate: filters.toDate,
      professionalName: filters.professionalName,
      workName: filters.workName,
      totalEntries: summary.totalEntries,
      totalNetMinutes: summary.totalNetMinutes,
      totalAbsenceMinutes: summary.totalAbsenceMinutes,
      includeValues: checked,
      totalValue: summary.totalValue,
      totalAbsenceValue: summary.totalAbsenceValue,
    });
    setEmailBody(nextEmail.body);
  }

  async function triggerPdfDownload(): Promise<boolean> {
    setErrorMessage(null);
    setDownloading(true);
    try {
      const response = await fetch(downloadUrl, { cache: "no-store" });
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        setErrorMessage(
          data.error?.message ?? "Não foi possível gerar o PDF do relatório.",
        );
        return false;
      }

      const blob = await response.blob();
      const objectUrl = window.URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = fileName;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => window.URL.revokeObjectURL(objectUrl), 1500);
      return true;
    } catch {
      setErrorMessage("Falha de conexão ao baixar o relatório em PDF.");
      return false;
    } finally {
      setDownloading(false);
    }
  }

  async function handleDownloadOnly() {
    const ok = await triggerPdfDownload();
    if (ok) {
      onNotify(`Relatório "${fileName}" baixado.`);
    }
  }

  async function handleSubmitWhatsapp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    const digits = phone.replace(/\D/g, "");
    if (digits.length < 10 || digits.length > 13) {
      setErrorMessage(
        "Informe um número de WhatsApp brasileiro válido com DDD.",
      );
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch(
        "/api/diario-trabalho/report/send-whatsapp",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            phone,
            caption,
            filters: {
              fromDate: filters.fromDate,
              toDate: filters.toDate,
              professionalId: filters.professionalId ?? "all",
              workId: filters.workId ?? "all",
              status: filters.status,
              entryType: filters.entryType ?? "all",
              search: filters.search ?? "",
              includeValues,
            },
          }),
        },
      );

      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        delivery?: {
          fileName?: string;
          phoneMasked?: string;
        };
        error?: { message?: string };
      };

      if (!response.ok || !data.ok) {
        setErrorMessage(
          data.error?.message ??
            "Não foi possível enviar o relatório em PDF via WhatsApp.",
        );
        return;
      }

      onNotify(
        `Relatório PDF enviado por WhatsApp para ${data.delivery?.phoneMasked ?? phone}.`,
      );
      onClose();
    } catch {
      setErrorMessage(
        "Falha de conexão ao enviar o relatório em PDF via WhatsApp.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSubmitEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    if (!isValidEmailAddress(emailTo)) {
      setErrorMessage("Informe um endereço de e-mail válido.");
      return;
    }
    if (!emailSubject.trim()) {
      setErrorMessage("Informe o assunto do e-mail.");
      return;
    }

    const ok = await triggerPdfDownload();
    if (!ok) return;

    const mailtoHref = buildWorkDiaryMailtoHref({
      to: emailTo,
      subject: emailSubject,
      body: emailBody,
    });

    window.location.href = mailtoHref;
    onNotify(
      `PDF "${fileName}" baixado e rascunho aberto para ${emailTo.trim()}. Anexe o arquivo baixado no e-mail.`,
    );
    onClose();
  }

  const busy = submitting || downloading;

  return (
    <>
      <div
        className="scrim"
        style={{ zIndex: 65 }}
        onClick={busy ? undefined : onClose}
        aria-hidden="true"
      />
      <div
        className="modal-wrap"
        role="dialog"
        aria-modal="true"
        aria-labelledby="work-diary-report-modal-title"
      >
        <div className="modal modal--wide">
          <div className="modal__head">
            <div style={{ flex: 1 }}>
              <h2 id="work-diary-report-modal-title">
                Relatório do Diário de Trabalho (PDF)
              </h2>
              <p>
                Gere o PDF com o recorte atualmente filtrado no grid (agrupado
                por profissional) e envie por WhatsApp ou E-mail.
              </p>
            </div>
            <button
              type="button"
              className="ibtn ibtn--sm"
              onClick={onClose}
              disabled={busy}
              aria-label="Fechar modal de relatório"
            >
              ✕
            </button>
          </div>

          <div className="modal__body">
            {/* Resumo dos filtros ativos + download direto */}
            <div className="work-diary-report-summary">
              <div className="work-diary-report-summary__info">
                <div className="work-diary-report-summary__pills">
                  <StatusPill tone="info" plain>
                    Período: {periodLabel}
                  </StatusPill>
                  <StatusPill tone="neutral" plain>
                    {filters.professionalName
                      ? `Profissional: ${filters.professionalName}`
                      : "Todos os profissionais"}
                  </StatusPill>
                  {filters.workName ? (
                    <StatusPill tone="neutral" plain>
                      Obra: {filters.workName}
                    </StatusPill>
                  ) : null}
                  {filters.status !== "all" ? (
                    <StatusPill tone="neutral" plain>
                      Status: {WORK_DIARY_STATUS_LABELS[filters.status]}
                    </StatusPill>
                  ) : null}
                  {filters.entryType && filters.entryType !== "all" ? (
                    <StatusPill tone="neutral" plain>
                      Tipo: {WORK_DIARY_ENTRY_TYPE_FILTER_LABELS[filters.entryType]}
                    </StatusPill>
                  ) : null}
                  {filters.search?.trim() ? (
                    <StatusPill tone="neutral" plain>
                      Busca: &ldquo;{filters.search.trim()}&rdquo;
                    </StatusPill>
                  ) : null}
                </div>
                <div className="work-diary-report-summary__metrics">
                  <span>
                    <strong>{summary.totalEntries}</strong>{" "}
                    {summary.totalEntries === 1 ? "registro" : "registros"}
                  </span>
                  <span>•</span>
                  {summary.totalAbsenceMinutes > 0 ? (
                    <>
                      <span>
                        Trabalhadas:{" "}
                        <strong>
                          {formatMinutesToHoursLabel(summary.totalNetMinutes)}
                        </strong>
                      </span>
                      <span>•</span>
                      <span style={{ color: "var(--bad)", fontWeight: 600 }}>
                        Ausências: -{formatMinutesToHoursLabel(summary.totalAbsenceMinutes)}
                      </span>
                      <span>•</span>
                      <span>
                        Líquido:{" "}
                        <strong
                          style={{
                            color:
                              summary.netBalanceMinutes < 0
                                ? "var(--bad)"
                                : undefined,
                          }}
                        >
                          {formatSignedMinutesToHoursLabel(
                            summary.netBalanceMinutes,
                          )}
                        </strong>
                      </span>
                    </>
                  ) : (
                    <span>
                      Horas trabalhadas:{" "}
                      <strong>
                        {formatMinutesToHoursLabel(summary.totalNetMinutes)}
                      </strong>
                    </span>
                  )}
                  {summary.inProgressCount > 0 ? (
                    <>
                      <span>•</span>
                      <span style={{ color: "var(--warn)", fontWeight: 600 }}>
                        {summary.inProgressCount} em andamento
                      </span>
                    </>
                  ) : null}
                  {includeValues &&
                  (summary.valuedEntriesCount > 0 ||
                    summary.valuedAbsenceEntriesCount > 0) ? (
                    <>
                      <span>•</span>
                      <span>
                        {summary.totalAbsenceMinutes > 0
                          ? "Valor líquido: "
                          : "Valor: "}
                        <strong
                          className="num"
                          style={{
                            color:
                              summary.totalAbsenceMinutes > 0 &&
                              summary.netBalanceValue < 0
                                ? "var(--bad)"
                                : undefined,
                          }}
                        >
                          {formatCurrencyBrl(
                            summary.totalAbsenceMinutes > 0
                              ? summary.netBalanceValue
                              : summary.totalValue,
                          )}
                        </strong>
                      </span>
                    </>
                  ) : null}
                </div>
                <small className="muted">Arquivo: {fileName}</small>
                <label className="work-diary-report-toggle">
                  <input
                    type="checkbox"
                    checked={includeValues}
                    onChange={(e) => handleToggleIncludeValues(e.target.checked)}
                    disabled={busy}
                  />
                  <span>
                    Incluir valores (R$) no PDF{" "}
                    <small className="muted">
                      (desmarque ao enviar para clientes)
                    </small>
                  </span>
                </label>
              </div>

              <div className="work-diary-report-summary__actions">
                <a
                  href={previewUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn--sm"
                >
                  Visualizar PDF
                </a>
                <button
                  type="button"
                  className="btn btn--sm"
                  onClick={handleDownloadOnly}
                  disabled={busy}
                >
                  {downloading ? "Gerando..." : "Baixar PDF"}
                </button>
              </div>
            </div>

            {/* Seletor de canal de envio */}
            <div
              className="chips"
              role="group"
              aria-label="Canal de envio do relatório"
            >
              <button
                type="button"
                className="chip"
                aria-pressed={channel === "whatsapp"}
                onClick={() => {
                  setChannel("whatsapp");
                  setErrorMessage(null);
                }}
                disabled={busy}
              >
                Enviar por WhatsApp
              </button>
              <button
                type="button"
                className="chip"
                aria-pressed={channel === "email"}
                onClick={() => {
                  setChannel("email");
                  setErrorMessage(null);
                }}
                disabled={busy}
              >
                Enviar por E-mail
              </button>
            </div>

            {errorMessage ? (
              <div className="banner banner--bad" role="alert">
                {errorMessage}
              </div>
            ) : null}

            {channel === "whatsapp" ? (
              <form
                id="work-diary-report-whatsapp-form"
                onSubmit={handleSubmitWhatsapp}
                noValidate
                style={{ display: "grid", gap: 12 }}
              >
                <div className="field">
                  <div className="quote-notes-head">
                    <label
                      htmlFor="work-diary-report-phone"
                      className="quote-notes-head__label"
                    >
                      Número do WhatsApp destinatário *
                    </label>
                    {selectedProfessional?.whatsappE164 ? (
                      <button
                        type="button"
                        className="btn btn--sm"
                        onClick={() => {
                          setPhone(
                            formatPhoneBr(selectedProfessional.whatsappE164),
                          );
                          setErrorMessage(null);
                        }}
                        disabled={busy}
                      >
                        Usar WhatsApp de {selectedProfessional.name}
                      </button>
                    ) : null}
                  </div>
                  <input
                    id="work-diary-report-phone"
                    type="tel"
                    inputMode="tel"
                    className="input"
                    value={phone}
                    onChange={(e) => setPhone(formatPhoneBr(e.target.value))}
                    placeholder="(34) 99999-9999"
                    disabled={busy}
                    required
                  />
                  <small className="muted">
                    O PDF ({fileName}) será enviado diretamente como documento
                    pela Evolution API configurada.
                  </small>
                </div>

                <label className="field">
                  <span>Mensagem / legenda (opcional)</span>
                  <textarea
                    className="textarea"
                    rows={4}
                    value={caption}
                    onChange={(e) => setCaption(e.target.value)}
                    maxLength={1000}
                    disabled={busy}
                  />
                </label>
              </form>
            ) : (
              <form
                id="work-diary-report-email-form"
                onSubmit={handleSubmitEmail}
                noValidate
                style={{ display: "grid", gap: 12 }}
              >
                <div className="work-diary-email-notice" role="status">
                  Ao confirmar, o arquivo <strong>{fileName}</strong> será
                  baixado automaticamente e seu aplicativo de e-mail abrirá com
                  destinatário, assunto e mensagem preenchidos — basta anexar o
                  PDF baixado antes de enviar.
                </div>

                <div className="formgrid">
                  <label className="field">
                    <span>E-mail destinatário *</span>
                    <input
                      type="email"
                      className="input"
                      value={emailTo}
                      onChange={(e) => setEmailTo(e.target.value)}
                      placeholder="contato@empresa.com.br"
                      disabled={busy}
                      required
                    />
                  </label>

                  <label className="field">
                    <span>Assunto *</span>
                    <input
                      type="text"
                      className="input"
                      value={emailSubject}
                      onChange={(e) => setEmailSubject(e.target.value)}
                      disabled={busy}
                      required
                    />
                  </label>
                </div>

                <label className="field">
                  <span>Mensagem do e-mail</span>
                  <textarea
                    className="textarea"
                    rows={5}
                    value={emailBody}
                    onChange={(e) => setEmailBody(e.target.value)}
                    disabled={busy}
                  />
                </label>
              </form>
            )}
          </div>

          <div className="modal__foot">
            <button
              type="button"
              className="btn"
              onClick={onClose}
              disabled={busy}
            >
              Fechar
            </button>
            {channel === "whatsapp" ? (
              <button
                type="submit"
                form="work-diary-report-whatsapp-form"
                className="btn btn--primary"
                disabled={busy}
              >
                {submitting ? "Enviando PDF..." : "Enviar PDF no WhatsApp"}
              </button>
            ) : (
              <button
                type="submit"
                form="work-diary-report-email-form"
                className="btn btn--primary"
                disabled={busy}
              >
                {downloading
                  ? "Baixando PDF..."
                  : "Baixar PDF e abrir e-mail"}
              </button>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
