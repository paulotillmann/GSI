import { formatCurrencyBrl } from "@/lib/format/br";
import type { MonthlyCashflowBucket } from "@/lib/financeiro/types";
import { EmptyState } from "@/components/ds/StatusStates";

function formatCompactBrl(value: number): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? "-" : "";
  if (abs >= 1000) {
    const thousands = (abs / 1000).toFixed(1).replace(".", ",");
    return `${sign}R$ ${thousands}k`;
  }
  return `${sign}R$ ${Math.round(abs)}`;
}

export function FinanceiroCashflowChart({
  series,
  monthLabel,
}: {
  series: MonthlyCashflowBucket[];
  monthLabel: string;
}) {
  const hasAnyMovement = series.some(
    (item) => item.inflow > 0 || item.outflow > 0,
  );

  if (series.length === 0 || !hasAnyMovement) {
    return (
      <EmptyState
        title="Sem movimentações realizadas no mês"
        description={`Não há receitas ou despesas realizadas registradas em ${monthLabel}.`}
      />
    );
  }

  const maxBar = Math.max(
    100,
    ...series.flatMap((item) => [item.inflow, item.outflow]),
  );
  const roundingUnit = maxBar >= 10000 ? 2000 : maxBar >= 1000 ? 500 : 100;
  const stepMax = Math.ceil(maxBar / roundingUnit) * roundingUnit;

  const maxNet = Math.max(
    100,
    ...series.map((item) => Math.abs(item.netAccumulated)),
  );

  const netPoints = series.map((point, index) => {
    const x =
      series.length === 1 ? 50 : ((index + 0.5) / series.length) * 100;
    const normalized = Math.max(
      -0.88,
      Math.min(0.88, point.netAccumulated / maxNet),
    );
    const y = 50 - normalized * 42;
    return `${x.toFixed(2)} ${y.toFixed(2)}`;
  });

  const netPath = `M${netPoints.join(" L")}`;

  return (
    <div className="flow flow--financeiro">
      <div className="flow__grid" aria-hidden="true">
        <div>
          <span>+{formatCompactBrl(stepMax)}</span>
        </div>
        <div>
          <span>+{formatCompactBrl(stepMax / 2)}</span>
        </div>
        <div className="is-zero">
          <span>R$ 0</span>
        </div>
        <div>
          <span>-{formatCompactBrl(stepMax / 2)}</span>
        </div>
        <div>
          <span>-{formatCompactBrl(stepMax)}</span>
        </div>
      </div>

      <div
        className="flow__cols"
        role="img"
        aria-label={`Gráfico de entradas e saídas realizadas em ${monthLabel}`}
      >
        {series.map((item) => {
          const upScale =
            item.inflow > 0 ? Math.max(0.05, item.inflow / stepMax) : 0;
          const downScale =
            item.outflow > 0 ? Math.max(0.05, item.outflow / stepMax) : 0;

          return (
            <div
              key={item.key}
              tabIndex={0}
              className={`flow__col ${item.isCurrent ? "is-hi" : ""}`.trim()}
            >
              <div className="charttip">
                <b>{item.rangeLabel}</b>
                <small>
                  Entradas: {formatCurrencyBrl(item.inflow)} · Saídas:{" "}
                  {formatCurrencyBrl(item.outflow)}
                </small>
                <small>
                  Saldo no bloco: {formatCurrencyBrl(item.periodNet)}
                </small>
              </div>
              <div className="flow__half flow__half--up">
                {upScale > 0 ? (
                  <span
                    className="flow__bar"
                    style={{ transform: `scaleY(${upScale.toFixed(4)})` }}
                  />
                ) : null}
              </div>
              <div className="flow__half flow__half--down">
                {downScale > 0 ? (
                  <span
                    className="flow__bar"
                    style={{ transform: `scaleY(${downScale.toFixed(4)})` }}
                  />
                ) : null}
              </div>
              <span className="flow__label">{item.label}</span>
            </div>
          );
        })}
      </div>

      <svg
        className="flow__net"
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <path d={netPath} vectorEffect="non-scaling-stroke" />
      </svg>
    </div>
  );
}

