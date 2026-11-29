"use client";

import { useState } from "react";
import Link from "next/link";
import type {
  CommercialPeriodKey,
  DashboardSnapshot,
} from "@/lib/dashboard/types";
import { formatCurrencyBrl } from "@/lib/format/br";
import { EmptyState, StatusPill } from "@/components/ds/StatusStates";
import {
  CashflowDivergingChart,
  CommercialBarsChart,
  QuotesDonutChart,
  SparklineSvg,
} from "@/components/dashboard/DashboardCharts";

interface DashboardClientProps {
  firstName: string;
  organizationName: string;
  snapshot: DashboardSnapshot;
  canViewAgenda: boolean;
  canViewQuotes: boolean;
  canViewReminders: boolean;
  isAdmin: boolean;
}

function KpiIcon({ id }: { id: string }) {
  switch (id) {
    case "clientes":
      return (
        <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="9" cy="8" r="3.5" />
          <path d="M3 19a6 6 0 0 1 12 0" />
          <circle cx="17" cy="9" r="2.5" />
          <path d="M16 19a4.5 4.5 0 0 1 5-4.4" />
        </svg>
      );
    case "orcamentos_abertos":
      return (
        <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M7 3h10v18l-2.5-1.5L12 21l-2.5-1.5L7 21V3Z" />
          <path d="M10 8h4M10 12h4" />
        </svg>
      );
    case "pedidos_execucao":
      return (
        <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M21 8l-9-5-9 5v8l9 5 9-5V8Z" />
          <path d="M3 8l9 5 9-5M12 13v9" />
        </svg>
      );
    default:
      return (
        <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
          <rect x="3" y="5" width="18" height="14" rx="2.5" />
          <path d="M3 10h18" />
        </svg>
      );
  }
}

export function DashboardClient({
  firstName,
  organizationName,
  snapshot,
  canViewAgenda,
  canViewQuotes,
  canViewReminders,
  isAdmin,
}: DashboardClientProps) {
  const [period, setPeriod] = useState<CommercialPeriodKey>("6m");

  const commercialPoints = snapshot.commercialSeries?.[period] ?? [];
  const kpiGridClass =
    snapshot.kpis.length >= 5
      ? "kpis kpis--5 kpis--scroll"
      : "kpis kpis--scroll";

  return (
    <>
      <header className="phead" style={{ marginTop: 18 }}>
        <div className="phead__text">
          <div
            style={{
              display: "flex",
              alignItems: "center",
              flexWrap: "wrap",
              gap: 10,
              marginBottom: 8,
            }}
          >
            {snapshot.isDemo ? (
              <StatusPill tone="warn">{snapshot.notice}</StatusPill>
            ) : (
              <StatusPill tone="good">{snapshot.notice}</StatusPill>
            )}
            <StatusPill tone="neutral" plain>
              {organizationName}
            </StatusPill>
          </div>
          <h1>Olá, {firstName}</h1>
          <p>
            {snapshot.isDemo ? (
              <>
                Visão executiva demonstrativa com indicadores operacionais e
                comerciais simulados. Os valores exibidos são{" "}
                <b>{snapshot.notice.toLowerCase()}</b>.
              </>
            ) : (
              "Visão executiva consolidada em tempo real com indicadores comerciais, operacionais e financeiros autorizados ao seu perfil."
            )}
          </p>
        </div>

        <div className="phead__actions">
          {isAdmin ? (
            <Link href="/configuracoes/usuarios" className="btn btn--primary">
              Configurações e Usuários
            </Link>
          ) : null}
        </div>
      </header>

      {/* Faixa de KPIs */}
      {snapshot.kpis.length > 0 ? (
        <section className={kpiGridClass} aria-label="Indicadores principais">
          {snapshot.kpis.map((kpi, idx) => (
            <Link
              key={kpi.id}
              href={kpi.href}
              className={`kpi kpi--${idx + 1}`}
              title={kpi.label}
            >
              <div className="kpi__label">
                <KpiIcon id={kpi.id} />
                <span>{kpi.label}</span>
              </div>
              <div className="kpi__value">
                {kpi.valueType === "currency" ? (
                  formatCurrencyBrl(kpi.value)
                ) : (
                  <>
                    {kpi.value}{" "}
                    {kpi.unitLabel ? (
                      <span className="kpi__unit">{kpi.unitLabel}</span>
                    ) : null}
                  </>
                )}
              </div>
              <div className="kpi__foot">
                <span
                  className={`delta ${kpi.deltaPositive ? "delta--up" : "delta--down"}`}
                >
                  {kpi.deltaLabel}
                </span>
                <small>{kpi.comparisonText}</small>
                {kpi.sparkline ? <SparklineSvg values={kpi.sparkline} /> : null}
              </div>
            </Link>
          ))}
        </section>
      ) : null}

      {/* Linha A: Evolução Comercial + Situação dos Orçamentos */}
      <section className="ov-row ov-row--a" aria-label="Desempenho comercial">
        <article className="card">
          <div className="chead" style={{ flexWrap: "wrap" }}>
            <div className="chead__text">
              <h2>
                Evolução comercial
                {snapshot.isDemo ? (
                  <StatusPill tone="warn" plain>
                    {snapshot.notice}
                  </StatusPill>
                ) : null}
              </h2>
              <p>
                {snapshot.commercialSeries
                  ? "Comparativo entre período selecionado e período anterior"
                  : "Visualização condicionada à permissão do módulo Orçamentos e Pedidos"}
              </p>
            </div>

            {snapshot.commercialSeries ? (
              <>
                <div className="legend">
                  <span>
                    <i style={{ ["--k" as string]: "var(--ink)" }} />
                    Atual
                  </span>
                  <span>
                    <i style={{ ["--k" as string]: "var(--card-3)" }} />
                    Anterior
                  </span>
                </div>

                <div
                  className="seg"
                  role="group"
                  aria-label="Período da evolução comercial"
                >
                  <button
                    type="button"
                    className="seg__btn"
                    aria-pressed={period === "6m"}
                    onClick={() => setPeriod("6m")}
                  >
                    6 meses
                  </button>
                  <button
                    type="button"
                    className="seg__btn"
                    aria-pressed={period === "6s"}
                    onClick={() => setPeriod("6s")}
                  >
                    6 semanas
                  </button>
                </div>
              </>
            ) : null}
          </div>

          {snapshot.commercialSeries ? (
            <CommercialBarsChart data={commercialPoints} />
          ) : (
            <EmptyState
              title="Acesso comercial restrito"
              description="Seu perfil não possui autorização para visualizar a evolução comercial."
            />
          )}
        </article>

        <article className="card">
          <div className="chead">
            <div className="chead__text">
              <h2>
                Situação dos orçamentos
                {snapshot.isDemo ? (
                  <StatusPill tone="warn" plain>
                    {snapshot.notice}
                  </StatusPill>
                ) : null}
              </h2>
              <p>
                {snapshot.quoteStatus
                  ? `${snapshot.quoteStatus.totalCount} ${snapshot.quoteStatus.totalCount === 1 ? "proposta registrada" : "propostas registradas"} por etapa do funil`
                  : "Visualização condicionada à permissão do módulo Orçamentos e Pedidos"}
              </p>
            </div>
            {canViewQuotes ? (
              <Link href="/orcamentos-pedidos" className="linkbtn">
                Ver módulo
              </Link>
            ) : null}
          </div>

          {snapshot.quoteStatus ? (
            <QuotesDonutChart
              approvalRatePct={snapshot.quoteStatus.approvalRatePct}
              totalCount={snapshot.quoteStatus.totalCount}
              totalApprovedAmount={snapshot.quoteStatus.totalApprovedAmount}
              breakdown={snapshot.quoteStatus.breakdown}
            />
          ) : (
            <EmptyState
              title="Acesso comercial restrito"
              description="Seu perfil não possui autorização para visualizar a situação dos orçamentos."
            />
          )}
        </article>
      </section>

      {/* Linha B: Entradas e Saídas + Compromissos + Lembretes */}
      <section
        className="ov-row ov-row--b"
        aria-label="Fluxo financeiro e agenda operacional"
      >
        <article className="card">
          <div className="chead">
            <div className="chead__text">
              <h2>
                Entradas e saídas
                {snapshot.isDemo ? (
                  <StatusPill tone="warn" plain>
                    {snapshot.notice}
                  </StatusPill>
                ) : null}
              </h2>
              <p>
                {snapshot.cashflow
                  ? snapshot.cashflow.periodLabel
                  : "Visualização condicionada à permissão do módulo Financeiro"}
              </p>
            </div>
            {snapshot.canViewFinance ? (
              <Link href="/financeiro" className="linkbtn">
                Financeiro
              </Link>
            ) : null}
          </div>

          {snapshot.cashflow ? (
            <div style={{ display: "grid", gap: 14 }}>
              <CashflowDivergingChart series={snapshot.cashflow.series} />
              <dl className="dl">
                <div>
                  <dt>Entradas realizadas</dt>
                  <dd style={{ color: "var(--good)" }}>
                    {formatCurrencyBrl(snapshot.cashflow.totalInflow)}
                  </dd>
                </div>
                <div>
                  <dt>Saídas realizadas</dt>
                  <dd style={{ color: "var(--bad)" }}>
                    {formatCurrencyBrl(snapshot.cashflow.totalOutflow)}
                  </dd>
                </div>
                <div>
                  <dt>Saldo líquido realizado</dt>
                  <dd>{formatCurrencyBrl(snapshot.cashflow.netBalance)}</dd>
                </div>
              </dl>
            </div>
          ) : (
            <EmptyState
              title="Acesso financeiro restrito"
              description="Seu perfil não possui autorização para visualizar indicadores de entradas e saídas financeiras."
            />
          )}
        </article>

        <article className="card">
          <div className="chead">
            <div className="chead__text">
              <h2>
                <span className="live" aria-hidden="true" />
                Compromissos
              </h2>
              <p>Próximas visitas e reuniões · fuso America/Sao_Paulo</p>
            </div>
            {canViewAgenda ? (
              <Link href="/agenda" className="linkbtn">
                Ver agenda
              </Link>
            ) : null}
          </div>

          {!canViewAgenda ? (
            <EmptyState
              title="Acesso à agenda restrito"
              description="Seu perfil não possui permissão para visualizar compromissos da agenda."
            />
          ) : snapshot.appointments.length === 0 ? (
            <EmptyState
              title="Nenhum compromisso agendado"
              description="Quando houver visitas técnicas ou reuniões programadas, elas aparecerão aqui."
            />
          ) : (
            <div className="ov-feed__list">
              {snapshot.appointments.map((item) => (
                <div key={item.id} className="ov-feed__row">
                  <span className="ptile ptile--sm" aria-hidden="true">
                    <svg className="ico" viewBox="0 0 24 24">
                      <rect x="3" y="5" width="18" height="16" rx="2.5" />
                      <path d="M8 3v4M16 3v4M3 10h18" />
                    </svg>
                  </span>
                  <div className="cell__text">
                    <b>
                      {item.title} <small>· {item.technicianName}</small>
                    </b>
                    <small>{item.clientName}</small>
                  </div>
                  <div className="ov-feed__end">
                    <b>{item.timeWindow}</b>
                    <small>
                      {item.dateLabel} · {item.statusLabel}
                    </small>
                  </div>
                </div>
              ))}
            </div>
          )}
        </article>

        <article className="card ov-wait">
          <div className="chead">
            <div className="chead__text">
              <h2>
                Lembretes
                {snapshot.isDemo ? (
                  <StatusPill tone="warn" plain>
                    {snapshot.notice}
                  </StatusPill>
                ) : null}
              </h2>
              <p>Pendências operacionais e comerciais ativas</p>
            </div>
            {canViewReminders ? (
              <Link href="/lembretes" className="linkbtn">
                Ver lembretes
              </Link>
            ) : null}
          </div>

          {!canViewReminders ? (
            <EmptyState
              title="Acesso a lembretes restrito"
              description="Seu perfil não possui permissão para visualizar lembretes."
            />
          ) : snapshot.reminders.length === 0 ? (
            <EmptyState
              title="Nenhum lembrete pendente"
              description="Novos lembretes da web, do WhatsApp ou do resumo diário aparecerão aqui."
            />
          ) : (
            <div>
              {snapshot.reminders.map((rem) => (
                <div key={rem.id} className="ov-wait__row">
                  <span
                    className={`ptile ptile--sm tone--${rem.priorityTone}`}
                    aria-hidden="true"
                  >
                    <svg className="ico" viewBox="0 0 24 24">
                      <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
                    </svg>
                  </span>
                  <div className="cell__text">
                    <b>{rem.title}</b>
                    <small>
                      {rem.context} · {rem.dueLabel}
                    </small>
                  </div>
                  <StatusPill tone="neutral" plain>
                    {rem.sourceLabel}
                  </StatusPill>
                </div>
              ))}
            </div>
          )}
        </article>
      </section>
    </>
  );
}
