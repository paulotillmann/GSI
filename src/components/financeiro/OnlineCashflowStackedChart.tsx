import { formatCurrencyBrl } from "@/lib/format/br";
import type { OnlineCashflowChartBucket } from "@/lib/financeiro/online-types";
import { EmptyState } from "@/components/ds/StatusStates";

interface OnlineCashflowStackedChartProps {
  series: OnlineCashflowChartBucket[];
  monthKey: string;
  monthLabel: string;
}

export function OnlineCashflowStackedChart({
  series,
  monthKey,
  monthLabel,
}: OnlineCashflowStackedChartProps) {
  const hasAnyMovement = series.some(
    (item) => item.inflow > 0 || item.outflow > 0,
  );

  const subtitle =
    monthKey === "all"
      ? "Consolidado mensal — Receitas e Despesas empilhadas"
      : `Semanas de ${monthLabel} — Receitas e Despesas empilhadas`;

  if (series.length === 0 || !hasAnyMovement) {
    return (
      <article className="card online-chart-card">
        <div className="chead">
          <div className="chead__text">
            <h2>Fluxo de Caixa Online</h2>
            <p>{subtitle}</p>
          </div>
        </div>
        <div className="online-chart-card__empty">
          <EmptyState
            title="Sem movimentações no período"
            description={`Não há receitas ou despesas registradas em ${monthLabel}.`}
          />
        </div>
      </article>
    );
  }

  const maxStacked = Math.max(
    100,
    ...series.map((item) => item.inflow + item.outflow),
  );
  const roundingUnit =
    maxStacked >= 10000 ? 2000 : maxStacked >= 1000 ? 500 : 100;
  const ceiling = Math.ceil(maxStacked / roundingUnit) * roundingUnit;

  return (
    <article
      className="card online-chart-card"
      aria-label="Gráfico de barras verticais empilhadas"
    >
      <div className="chead">
        <div className="chead__text">
          <h2>Fluxo de Caixa Online</h2>
          <p>{subtitle}</p>
        </div>
      </div>

      <div className="ostack">
        <div className="ostack__plot">
          <div className="ostack__grid" aria-hidden="true">
            <div className="ostack__gridline" />
            <div className="ostack__gridline" />
            <div className="ostack__gridline" />
            <div className="ostack__gridline" />
            <div className="ostack__gridline" />
          </div>

          <div
            className="ostack__cols"
            role="img"
            aria-label={`Gráfico empilhado de receitas e despesas em ${monthLabel}`}
          >
            {series.map((item) => {
              const total = item.inflow + item.outflow;
              const totalPct =
                total > 0 ? Math.max(4, (total / ceiling) * 100) : 0;
              const inflowRatio = total > 0 ? (item.inflow / total) * 100 : 0;
              const outflowRatio = total > 0 ? (item.outflow / total) * 100 : 0;
              const hasIn = item.inflow > 0;
              const hasOut = item.outflow > 0;

              return (
                <div
                  key={item.key}
                  tabIndex={0}
                  className={`ostack__col ${item.isCurrent ? "is-hi" : ""}`.trim()}
                >
                  <div className="charttip">
                    <b>{item.rangeLabel}</b>
                    <small>Receitas: {formatCurrencyBrl(item.inflow)}</small>
                    <small>Despesas: {formatCurrencyBrl(item.outflow)}</small>
                    <small>Saldo: {formatCurrencyBrl(item.periodNet)}</small>
                  </div>

                  <div className="ostack__track">
                    {totalPct > 0 ? (
                      <div
                        className="ostack__bar-wrap"
                        style={{ height: `${totalPct.toFixed(2)}%` }}
                      >
                        {hasOut ? (
                          <div
                            className={`ostack__seg ostack__seg--out ${
                              hasIn
                                ? "ostack__seg--top"
                                : "ostack__seg--single"
                            }`}
                            style={{ height: `${outflowRatio.toFixed(2)}%` }}
                          />
                        ) : null}
                        {hasIn ? (
                          <div
                            className={`ostack__seg ostack__seg--in ${
                              hasOut
                                ? "ostack__seg--bottom"
                                : "ostack__seg--single"
                            }`}
                            style={{ height: `${inflowRatio.toFixed(2)}%` }}
                          />
                        ) : null}
                      </div>
                    ) : null}
                  </div>

                  <span className="ostack__label">{item.label}</span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="ostack__legend" aria-label="Legenda do gráfico">
          <span className="ostack__legend-item">
            <i className="ostack__swatch ostack__swatch--in" />
            Receitas
          </span>
          <span className="ostack__legend-item">
            <i className="ostack__swatch ostack__swatch--out" />
            Despesas
          </span>
        </div>
      </div>
    </article>
  );
}

