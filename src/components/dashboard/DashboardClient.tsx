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
  canViewQuotes: boolean;
  canViewTasks: boolean;
  canViewServiceNotes: boolean;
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
  canViewQuotes,
  canViewTasks,
  canViewServiceNotes,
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

      {/* Linha B: Entradas e Saídas + Tarefas + Anotações de Serviços */}
      <section
        className="ov-row ov-row--b"
        aria-label="Fluxo financeiro e acompanhamento operacional"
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
                Tarefas
                {snapshot.isDemo ? (
                  <StatusPill tone="warn" plain>
                    {snapshot.notice}
                  </StatusPill>
                ) : null}
              </h2>
              <p>Tarefas pendentes de conclusão ou envio</p>
            </div>
            {canViewTasks ? (
              <Link href="/bloco-de-tarefas" className="linkbtn">
                Ver tarefas
              </Link>
            ) : null}
          </div>

          {!canViewTasks ? (
            <EmptyState
              title="Acesso a tarefas restrito"
              description="Seu perfil não possui permissão para visualizar o Bloco de Tarefas."
            />
          ) : snapshot.tasks.length === 0 ? (
            <EmptyState
              title="Nenhuma tarefa pendente"
              description="Todas as tarefas estão concluídas e enviadas, ou ainda não há tarefas cadastradas."
            />
          ) : (
            <div>
              {snapshot.tasks.map((task) => (
                <div key={task.id} className="ov-wait__row">
                  <span
                    className={`ptile ptile--sm tone--${task.priorityTone}`}
                    aria-hidden="true"
                  >
                    <svg className="ico" viewBox="0 0 24 24">
                      <rect x="4" y="4" width="16" height="16" rx="3" />
                      <path d="m8.5 12.2 2.4 2.4 4.6-4.8" />
                    </svg>
                  </span>
                  <div className="cell__text">
                    <b>{task.description}</b>
                    <small>{task.statusLabel}</small>
                  </div>
                  <StatusPill tone={task.pillTone} plain>
                    {task.badgeLabel}
                  </StatusPill>
                </div>
              ))}
            </div>
          )}
        </article>

        <article className="card ov-wait">
          <div className="chead">
            <div className="chead__text">
              <h2>
                Anotações de Serviços
                {snapshot.isDemo ? (
                  <StatusPill tone="warn" plain>
                    {snapshot.notice}
                  </StatusPill>
                ) : null}
              </h2>
              <p>Serviços pendentes de conclusão</p>
            </div>
            {canViewServiceNotes ? (
              <Link href="/anotacoes-de-servicos" className="linkbtn">
                Ver serviços
              </Link>
            ) : null}
          </div>

          {!canViewServiceNotes ? (
            <EmptyState
              title="Acesso a serviços restrito"
              description="Seu perfil não possui permissão para visualizar Anotações de Serviços."
            />
          ) : snapshot.serviceNotes.length === 0 ? (
            <EmptyState
              title="Nenhum serviço pendente"
              description="Todos os serviços estão concluídos ou ainda não há anotações cadastradas."
            />
          ) : (
            <div>
              {snapshot.serviceNotes.map((item) => (
                <div key={item.id} className="ov-wait__row">
                  <span
                    className={`ptile ptile--sm tone--${item.priorityTone}`}
                    aria-hidden="true"
                  >
                    <svg className="ico" viewBox="0 0 24 24">
                      <rect x="5" y="4" width="14" height="17" rx="2.5" />
                      <path d="M9 2.5h6a1 1 0 0 1 1 1V5H8V3.5a1 1 0 0 1 1-1Z" />
                      <path d="M9 11h6M9 15h4" />
                    </svg>
                  </span>
                  <div className="cell__text">
                    <b>{item.description}</b>
                    <small>{item.statusLabel}</small>
                  </div>
                  <StatusPill tone={item.pillTone} plain>
                    {item.badgeLabel}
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
