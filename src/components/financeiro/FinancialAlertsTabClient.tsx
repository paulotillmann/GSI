"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { formatCurrencyBrl, formatDateTimeBr } from "@/lib/format/br";
import type {
  FinancialAlertDirectionPreview,
  FinancialAlertOutboxStatus,
  FinancialAlertsTabData,
} from "@/lib/financeiro/types";
import { EmptyState, StatusPill } from "@/components/ds/StatusStates";

interface FinancialAlertsTabClientProps {
  initialData: FinancialAlertsTabData;
  onNotify: (message: string, warn?: boolean) => void;
}

function getOutboxStatusMeta(status: FinancialAlertOutboxStatus): {
  tone: "good" | "warn" | "bad" | "neutral";
  label: string;
} {
  switch (status) {
    case "sent":
      return { tone: "good", label: "Enviada" };
    case "failed":
      return { tone: "bad", label: "Falhou" };
    case "skipped_no_phone":
      return { tone: "warn", label: "Sem WhatsApp" };
    case "cancelled":
      return { tone: "neutral", label: "Cancelada" };
    default:
      return { tone: "neutral", label: "Na fila" };
  }
}

function formatAuditActionLabel(action: string): string {
  switch (action) {
    case "financial_alerts.cron_executed":
      return "Rotina automática 07h";
    case "financial_alerts.manual_dispatched":
      return "Disparo manual (Admin)";
    case "financial_alerts.retry_executed":
      return "Reprocessamento de falhas";
    default:
      return action;
  }
}

function renderDirectionPreviewCard(
  title: string,
  subtitle: string,
  preview: FinancialAlertDirectionPreview,
) {
  return (
    <section className="card">
      <div className="fsection" style={{ marginTop: 0 }}>
        <div>
          <span className="fsection__title">{title}</span>
          <div style={{ fontSize: "var(--fs-xs)", color: "var(--muted)", marginTop: 2 }}>
            {subtitle}
          </div>
        </div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
          <StatusPill tone={preview.dueTodayCount > 0 ? "info" : "neutral"}>
            Hoje: {preview.dueTodayCount}
          </StatusPill>
          <StatusPill tone={preview.overdueCount > 0 ? "bad" : "good"}>
            Atrasadas: {preview.overdueCount}
          </StatusPill>
        </div>
      </div>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))",
          gap: 10,
          marginBottom: 12,
        }}
      >
        <div
          style={{
            background: "var(--card-2)",
            borderRadius: "var(--r-md)",
            padding: "10px 12px",
          }}
        >
          <div style={{ fontSize: "var(--fs-2xs)", color: "var(--muted)" }}>
            Vencem hoje
          </div>
          <strong style={{ fontSize: "var(--fs-md)" }}>
            {formatCurrencyBrl(preview.dueTodayTotal)}
          </strong>
        </div>
        <div
          style={{
            background: "var(--card-2)",
            borderRadius: "var(--r-md)",
            padding: "10px 12px",
          }}
        >
          <div style={{ fontSize: "var(--fs-2xs)", color: "var(--muted)" }}>
            Atrasadas pendentes
          </div>
          <strong
            style={{
              fontSize: "var(--fs-md)",
              color: preview.overdueTotal > 0 ? "var(--bad)" : undefined,
            }}
          >
            {formatCurrencyBrl(preview.overdueTotal)}
          </strong>
        </div>
        <div
          style={{
            background: "var(--card-2)",
            borderRadius: "var(--r-md)",
            padding: "10px 12px",
          }}
        >
          <div style={{ fontSize: "var(--fs-2xs)", color: "var(--muted)" }}>
            Total pendente
          </div>
          <strong style={{ fontSize: "var(--fs-md)" }}>
            {formatCurrencyBrl(preview.grandTotal)}
          </strong>
        </div>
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
        {preview.messageText}
      </pre>
    </section>
  );
}

export function FinancialAlertsTabClient({
  initialData,
  onNotify,
}: FinancialAlertsTabClientProps) {
  const [data, setData] = useState<FinancialAlertsTabData>(initialData);
  const [refreshing, setRefreshing] = useState(false);
  const [dispatching, setDispatching] = useState<"daily" | "retry_only" | null>(
    null,
  );

  const refreshAlertsData = useCallback(async () => {
    setRefreshing(true);
    try {
      const res = await fetch("/api/financeiro/alerts", { cache: "no-store" });
      const payload = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        data?: FinancialAlertsTabData;
        error?: { message?: string };
      };
      if (res.ok && payload.ok && payload.data) {
        setData(payload.data);
      } else {
        onNotify(
          payload.error?.message ??
            "Não foi possível atualizar a prévia e logs dos alertas financeiros.",
          true,
        );
      }
    } finally {
      setRefreshing(false);
    }
  }, [onNotify]);

  async function handleRunAction(mode: "daily" | "retry_only") {
    setDispatching(mode);
    try {
      const res = await fetch("/api/financeiro/alerts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        result?: {
          totalRecipients: number;
          queuedPayables: number;
          queuedReceivables: number;
          deduped: number;
          processed: number;
          sent: number;
          failed: number;
          skippedNotConfigured: number;
        };
        error?: { message?: string };
      };

      if (!res.ok || !payload.ok || !payload.result) {
        onNotify(
          payload.error?.message ??
            "Não foi possível executar os alertas financeiros via Edge Function.",
          true,
        );
        return;
      }

      const r = payload.result;
      await refreshAlertsData();

      if (mode === "retry_only") {
        onNotify(
          r.processed === 0
            ? "Nenhum alerta pendente elegível para reenvio neste momento."
            : `Reprocessamento concluído: ${r.sent} enviado(s), ${r.failed} falha(s), ${r.skippedNotConfigured} aguardando ativação da Evolution.`,
          r.failed > 0 || r.skippedNotConfigured > 0,
        );
      } else if (r.totalRecipients === 0) {
        onNotify(
          "Nenhum destinatário elegível (ativo, autorizado no WhatsApp e com acesso ao Financeiro).",
          true,
        );
      } else {
        onNotify(
          `Alertas processados (${r.queuedPayables + r.queuedReceivables} novo(s), ${r.deduped} dedupado(s)): ${r.sent} enviado(s), ${r.failed} falha(s), ${r.skippedNotConfigured} aguardando Evolution.`,
          r.failed > 0 || r.skippedNotConfigured > 0,
        );
      }
    } finally {
      setDispatching(null);
    }
  }

  const failedPendingRetryCount = data.outboxLogs.filter(
    (item) =>
      (item.status === "failed" || item.status === "pending") &&
      item.attempts < item.maxAttempts,
  ).length;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "var(--gap)" }}>
      <div className="phead" style={{ marginBottom: 0 }}>
        <div className="phead__text">
          <h2 style={{ fontSize: "var(--fs-lg)", fontWeight: 700, margin: 0 }}>
            Alertas Financeiros Diários ({data.scheduledTimeLabel} {data.timezone})
          </h2>
          <p style={{ margin: "4px 0 0", color: "var(--muted)", fontSize: "var(--fs-xs)" }}>
            Todos os dias às 07:00 o agente GSI envia exatamente duas mensagens
            separadas (Contas a Pagar e Contas a Receber) para os destinatários
            autorizados com permissão financeira — rotina independente do resumo
            pessoal de Lembretes e nunca enviada a clientes ou técnicos.
          </p>
        </div>
        <div
          className="phead__actions"
          style={{ display: "flex", gap: 8, flexWrap: "wrap" }}
        >
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            onClick={() => void refreshAlertsData()}
            disabled={refreshing || dispatching !== null}
          >
            {refreshing ? "Atualizando..." : "Atualizar"}
          </button>
          {data.canDispatchManual ? (
            <>
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                onClick={() => void handleRunAction("retry_only")}
                disabled={dispatching !== null || failedPendingRetryCount === 0}
                title={
                  failedPendingRetryCount === 0
                    ? "Sem envios pendentes ou com falha para reprocessar"
                    : "Reprocessar envios pendentes ou com falha elegíveis"
                }
              >
                {dispatching === "retry_only"
                  ? "Reenviando..."
                  : `Reprocessar fila (${failedPendingRetryCount})`}
              </button>
              <button
                type="button"
                className="btn btn--primary btn--sm"
                onClick={() => void handleRunAction("daily")}
                disabled={dispatching !== null}
              >
                {dispatching === "daily"
                  ? "Processando alertas..."
                  : "Executar alertas de hoje"}
              </button>
            </>
          ) : null}
        </div>
      </div>

      {/* KPIs separados por direção (sem somar pagar + receber) */}
      <div className="kpis kpis--scroll" aria-label="Resumo dos alertas das 07h">
        <article className="kpi" data-tile="1">
          <div className="kpi__head">
            <span className="kpi__label">Pagar hoje</span>
          </div>
          <div className="kpi__value">
            {formatCurrencyBrl(data.payablesPreview.dueTodayTotal)}
          </div>
          <div className="kpi__foot">
            <span className="kpi__comp">
              {data.payablesPreview.dueTodayCount} parcela(s) vencendo hoje
            </span>
          </div>
        </article>

        <article className="kpi" data-tile="2">
          <div className="kpi__head">
            <span className="kpi__label">Pagar atrasadas</span>
          </div>
          <div className="kpi__value">
            {formatCurrencyBrl(data.payablesPreview.overdueTotal)}
          </div>
          <div className="kpi__foot">
            <span className="kpi__comp">
              {data.payablesPreview.overdueCount} parcela(s) em atraso
            </span>
          </div>
        </article>

        <article className="kpi" data-tile="3">
          <div className="kpi__head">
            <span className="kpi__label">Receber hoje</span>
          </div>
          <div className="kpi__value">
            {formatCurrencyBrl(data.receivablesPreview.dueTodayTotal)}
          </div>
          <div className="kpi__foot">
            <span className="kpi__comp">
              {data.receivablesPreview.dueTodayCount} parcela(s) vencendo hoje
            </span>
          </div>
        </article>

        <article className="kpi" data-tile="4">
          <div className="kpi__head">
            <span className="kpi__label">Receber atrasadas</span>
          </div>
          <div className="kpi__value">
            {formatCurrencyBrl(data.receivablesPreview.overdueTotal)}
          </div>
          <div className="kpi__foot">
            <span className="kpi__comp">
              {data.receivablesPreview.overdueCount} parcela(s) em atraso
            </span>
          </div>
        </article>
      </div>

      {/* Destinatários autorizados */}
      <section className="card">
        <div className="fsection" style={{ marginTop: 0 }}>
          <div>
            <span className="fsection__title">
              DESTINATÁRIOS AUTORIZADOS PARA ALERTAS FINANCEIROS (
              {data.eligibleRecipientsCount} ELEGÍVEL(IS))
            </span>
            <div style={{ fontSize: "var(--fs-xs)", color: "var(--muted)", marginTop: 2 }}>
              Exige número autorizado ativo, preferência habilitada, perfil ativo e
              acesso ao módulo Financeiro.
            </div>
          </div>
          {data.canDispatchManual ? (
            <Link href="/configuracoes/whatsapp" className="btn btn--ghost btn--sm">
              Gerenciar em Configurações &gt; WhatsApp
            </Link>
          ) : null}
        </div>

        {data.recipients.length === 0 ? (
          <EmptyState
            title="Nenhum número autorizado cadastrado"
            description="Cadastre e habilite o WhatsApp autorizado (ex.: Reinaldo) em Configurações > WhatsApp > Números Autorizados."
          />
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table className="table">
              <thead>
                <tr>
                  <th>Usuário</th>
                  <th>Rótulo</th>
                  <th>WhatsApp</th>
                  <th>Financeiro</th>
                  <th>Status para 07h</th>
                </tr>
              </thead>
              <tbody>
                {data.recipients.map((rec) => (
                  <tr key={rec.authorizationId}>
                    <td>
                      <div style={{ fontWeight: 700 }}>{rec.userName}</div>
                      <div style={{ fontSize: "var(--fs-2xs)", color: "var(--muted)" }}>
                        {rec.userRole === "administrador" ? "Administrador" : "Usuário"} ·{" "}
                        {rec.userStatus === "active" ? "Ativo" : rec.userStatus}
                      </div>
                    </td>
                    <td>{rec.label || "—"}</td>
                    <td>{rec.phoneMasked}</td>
                    <td>
                      <StatusPill tone={rec.hasFinanceiroView ? "good" : "warn"}>
                        {rec.hasFinanceiroView ? "Permitido" : "Sem acesso"}
                      </StatusPill>
                    </td>
                    <td>
                      <StatusPill
                        tone={
                          rec.isEligible
                            ? "good"
                            : !rec.receivesFinancialAlerts || !rec.authIsActive
                              ? "neutral"
                              : "warn"
                        }
                      >
                        {rec.isEligible
                          ? "Elegível às 07h"
                          : !rec.authIsActive
                            ? "Autorização suspensa"
                            : !rec.receivesFinancialAlerts
                              ? "Alertas 07h desativados"
                              : rec.userStatus !== "active"
                                ? "Perfil não ativado"
                                : !rec.hasFinanceiroView
                                  ? "Sem permissão Financeiro"
                                  : "WhatsApp desativado"}
                      </StatusPill>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Prévias determinísticas separadas */}
      <div className="grid2">
        {renderDirectionPreviewCard(
          "MENSAGEM 1 — CONTAS A PAGAR",
          "Inclui apenas parcelas abertas ou parciais vencendo hoje ou atrasadas (saldo pendente).",
          data.payablesPreview,
        )}
        {renderDirectionPreviewCard(
          "MENSAGEM 2 — CONTAS A RECEBER",
          "Inclui apenas parcelas abertas ou parciais vencendo hoje ou atrasadas (saldo pendente).",
          data.receivablesPreview,
        )}
      </div>

      {/* Auditoria de envios e retries */}
      <section className="card">
        <div className="fsection" style={{ marginTop: 0 }}>
          <span className="fsection__title">
            HISTÓRICO DE ENVIOS, IDEMPOTÊNCIA E RETRIES (NOTIFICATION_OUTBOX)
          </span>
        </div>

        {data.outboxLogs.length === 0 ? (
          <EmptyState
            title="Nenhum alerta financeiro registrado ainda"
            description="Quando a rotina das 07:00 ou o disparo manual executar, as duas mensagens separadas e seus retries aparecerão aqui."
          />
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table className="table">
              <thead>
                <tr>
                  <th>Data / Direção</th>
                  <th>Destinatário</th>
                  <th>Status</th>
                  <th>Tentativas</th>
                  <th>Agendado / Enviado</th>
                  <th>Observação técnica</th>
                </tr>
              </thead>
              <tbody>
                {data.outboxLogs.map((log) => {
                  const statusMeta = getOutboxStatusMeta(log.status);
                  return (
                    <tr key={log.id}>
                      <td>
                        <div style={{ fontWeight: 700 }}>
                          {log.direction === "payable"
                            ? "Contas a pagar"
                            : log.direction === "receivable"
                              ? "Contas a receber"
                              : log.eventType}
                        </div>
                        <div style={{ fontSize: "var(--fs-2xs)", color: "var(--muted)" }}>
                          Ref.: {log.dateKey ? log.dateKey.split("-").reverse().join("/") : "—"}
                        </div>
                      </td>
                      <td>
                        <div>{log.recipientName || "—"}</div>
                        <div style={{ fontSize: "var(--fs-2xs)", color: "var(--muted)" }}>
                          {log.recipientPhoneMasked ?? "Sem telefone"}
                        </div>
                      </td>
                      <td>
                        <StatusPill tone={statusMeta.tone}>{statusMeta.label}</StatusPill>
                      </td>
                      <td>
                        {log.attempts}/{log.maxAttempts}
                      </td>
                      <td style={{ whiteSpace: "nowrap", fontSize: "var(--fs-xs)" }}>
                        <div>
                          {formatDateTimeBr(log.sentAt ?? log.scheduledFor, {
                            dateStyle: "short",
                            timeStyle: "short",
                          })}
                        </div>
                        {log.nextRetryAt ? (
                          <div style={{ fontSize: "var(--fs-2xs)", color: "var(--warn)" }}>
                            Próx. retry:{" "}
                            {formatDateTimeBr(log.nextRetryAt, {
                              timeStyle: "short",
                            })}
                          </div>
                        ) : null}
                      </td>
                      <td style={{ fontSize: "var(--fs-xs)", color: "var(--muted)" }}>
                        {log.lastError ??
                          (log.externalMessageId
                            ? `ID externo: ${log.externalMessageId.slice(0, 18)}`
                            : "—")}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {data.auditLogs.length > 0 ? (
          <div style={{ marginTop: 16 }}>
            <div className="fsection" style={{ marginTop: 0 }}>
              <span className="fsection__title">
                AUDITORIA DE EXECUÇÕES (AUDIT_EVENTS)
              </span>
            </div>
            <div style={{ overflowX: "auto" }}>
              <table className="table">
                <thead>
                  <tr>
                    <th>Quando</th>
                    <th>Execução</th>
                    <th>Ref.</th>
                    <th>Destinatários</th>
                    <th>Fila / Dedupe</th>
                    <th>Resultado</th>
                  </tr>
                </thead>
                <tbody>
                  {data.auditLogs.map((aud) => (
                    <tr key={aud.id}>
                      <td style={{ whiteSpace: "nowrap" }}>
                        {formatDateTimeBr(aud.createdAt, {
                          dateStyle: "short",
                          timeStyle: "short",
                        })}
                      </td>
                      <td>{formatAuditActionLabel(aud.action)}</td>
                      <td>
                        {aud.dateKey ? aud.dateKey.split("-").reverse().join("/") : "—"}
                      </td>
                      <td>{aud.recipientsCount}</td>
                      <td>
                        Pagar: {aud.queuedPayables} · Receber: {aud.queuedReceivables} · Dedupe:{" "}
                        {aud.deduped}
                      </td>
                      <td>
                        Enviadas: {aud.sent} · Falhas: {aud.failed} · Aguardando:{" "}
                        {aud.skippedNotConfigured}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}
      </section>
    </div>
  );
}

