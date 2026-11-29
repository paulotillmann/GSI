import { formatCurrencyBrl } from "@/lib/format/br";
import type {
  CashflowPoint,
  CommercialBarPoint,
  QuoteStatusSlice,
} from "@/lib/dashboard/types";
import { EmptyState, StatusPill } from "@/components/ds/StatusStates";

function formatCompactBrl(value: number): string {
  if (Math.abs(value) >= 1000) {
    const thousands = (value / 1000).toFixed(1).replace(".", ",");
    return `R$ ${thousands}k`;
  }
  return `R$ ${Math.round(value)}`;
}

export function SparklineSvg({ values }: { values: number[] }) {
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const width = 92;
  const topPad = 4;
  const bottomY = 27;
  const height = bottomY - topPad;

  const coords = values.map((val, idx) => {
    const x = (idx / (values.length - 1)) * width;
    const y = bottomY - ((val - min) / span) * height;
    return `${x.toFixed(1)} ${y.toFixed(1)}`;
  });

  const linePath = `M${coords.join(" L")}`;
  const areaPath = `${linePath} L${width} 30 L0 30 Z`;

  return (
    <svg className="spark" viewBox="0 0 92 30" aria-hidden="true">
      <path className="spark__area" d={areaPath} />
      <path d={linePath} />
    </svg>
  );
}

export function CommercialBarsChart({
  data,
}: {
  data: CommercialBarPoint[];
}) {
  const hasAnyValue = data.some(
    (point) => point.currentValue > 0 || point.previousValue > 0,
  );

  if (data.length === 0 || !hasAnyValue) {
    return (
      <EmptyState
        title="Sem movimentação comercial no período"
        description="Quando houver orçamentos registrados no intervalo selecionado, o comparativo aparecerá aqui."
      />
    );
  }

  const maxVal = Math.max(
    1000,
    ...data.flatMap((point) => [point.currentValue, point.previousValue]),
  );
  const ceiling = Math.ceil(maxVal / 1000) * 1000;
  const ticks = [1, 0.75, 0.5, 0.25, 0].map((ratio) =>
    formatCompactBrl(ceiling * ratio),
  );

  return (
    <div className="bars">
      <div className="bars__grid" aria-hidden="true">
        {ticks.map((label, idx) => (
          <div key={idx}>
            <span>{label}</span>
          </div>
        ))}
      </div>
      <div
        className="bars__cols"
        role="img"
        aria-label="Gráfico de evolução comercial comparando período atual e anterior"
      >
        {data.map((point) => {
          const curRatio =
            point.currentValue > 0
              ? Math.max(0.03, point.currentValue / ceiling)
              : 0;
          const prevRatio =
            point.previousValue > 0
              ? Math.max(0.03, point.previousValue / ceiling)
              : 0;
          return (
            <div
              key={point.label}
              tabIndex={0}
              className={`bars__col ${point.isCurrent ? "is-hi" : ""}`.trim()}
            >
              <div className="charttip">
                <b>{formatCurrencyBrl(point.currentValue)}</b>
                <small>
                  {point.label} · {point.quotesCount} orç. · ant.{" "}
                  {formatCurrencyBrl(point.previousValue)}
                </small>
              </div>
              <div className="bars__track">
                <span
                  className="bars__ghost"
                  style={{ transform: `scale(1, ${prevRatio.toFixed(4)})` }}
                />
                <span
                  className="bars__bar"
                  style={{ transform: `scale(1, ${curRatio.toFixed(4)})` }}
                />
              </div>
              <span className="bars__label">{point.label}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function QuotesDonutChart({
  approvalRatePct,
  totalCount,
  totalApprovedAmount,
  breakdown,
}: {
  approvalRatePct: number;
  totalCount: number;
  totalApprovedAmount: number;
  breakdown: QuoteStatusSlice[];
}) {
  if (breakdown.length === 0 || totalCount === 0) {
    return (
      <EmptyState
        title="Nenhum orçamento registrado"
        description="Quando houver orçamentos cadastrados, a distribuição por status aparecerá aqui."
      />
    );
  }

  const radius = 67;
  const circumference = 2 * Math.PI * radius;
  const clampedPct = Math.max(0, Math.min(100, approvalRatePct));
  const dashOffset = circumference * (1 - clampedPct / 100);

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div className="ov-goal__body">
        <div
          className="ring"
          role="img"
          aria-label={`Taxa de aprovação de orçamentos: ${clampedPct}%`}
        >
          <svg width="148" height="148" viewBox="0 0 148 148" aria-hidden="true">
            <circle
              className="ring__track"
              cx="74"
              cy="74"
              r={radius}
              strokeWidth="14"
            />
            <circle
              className="ring__arc"
              cx="74"
              cy="74"
              r={radius}
              strokeWidth="14"
              strokeDasharray={circumference.toFixed(2)}
              strokeDashoffset={dashOffset.toFixed(2)}
              transform="rotate(-90 74 74)"
            />
          </svg>
          <div className="ring__in">
            <span className="ov-goal__pct">{clampedPct}%</span>
            <small>{formatCompactBrl(totalApprovedAmount)}</small>
          </div>
        </div>

        <dl className="dl">
          {breakdown.map((slice) => (
            <div key={slice.key}>
              <dt
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                }}
              >
                <StatusPill tone={slice.tone}>{slice.label}</StatusPill>
              </dt>
              <dd>
                {slice.count} · {formatCompactBrl(slice.amount)}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}

export function CashflowDivergingChart({
  series,
}: {
  series: CashflowPoint[];
}) {
  const hasAnyMovement = series.some(
    (item) => item.inflow > 0 || item.outflow > 0,
  );

  if (series.length === 0 || !hasAnyMovement) {
    return (
      <EmptyState
        title="Sem movimentações realizadas no mês"
        description="Quando houver receitas ou despesas efetivadas no período, o fluxo aparecerá aqui."
      />
    );
  }

  const maxBar = Math.max(
    1000,
    ...series.flatMap((item) => [item.inflow, item.outflow]),
  );
  const stepMax = Math.ceil(maxBar / 1000) * 1000;
  const maxNet = Math.max(
    1000,
    ...series.map((item) => Math.abs(item.netAccumulated)),
  );

  const netPoints = series.map((point, index) => {
    const x =
      series.length === 1
        ? 50
        : ((index + 0.5) / series.length) * 100;
    const normalized = Math.max(-0.9, Math.min(0.9, point.netAccumulated / maxNet));
    const y = 50 - normalized * 42;
    return `${x.toFixed(2)} ${y.toFixed(2)}`;
  });

  const netPath = `M${netPoints.join(" L")}`;

  return (
    <div className="flow">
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
        aria-label="Gráfico de entradas e saídas financeiras realizadas com linha de saldo líquido"
      >
        {series.map((item) => {
          const upScale =
            item.inflow > 0 ? Math.max(0.05, item.inflow / stepMax) : 0;
          const downScale =
            item.outflow > 0 ? Math.max(0.05, item.outflow / stepMax) : 0;
          return (
            <div
              key={item.label}
              tabIndex={0}
              className={`flow__col ${item.isCurrent ? "is-hi" : ""}`.trim()}
            >
              <div className="charttip">
                <b>{item.label}</b>
                <small>
                  Entradas: {formatCurrencyBrl(item.inflow)} · Saídas:{" "}
                  {formatCurrencyBrl(item.outflow)}
                </small>
              </div>
              <div className="flow__half flow__half--up">
                <span
                  className="flow__bar"
                  style={{ transform: `scaleY(${upScale.toFixed(4)})` }}
                />
              </div>
              <div className="flow__half flow__half--down">
                <span
                  className="flow__bar"
                  style={{ transform: `scaleY(${downScale.toFixed(4)})` }}
                />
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
