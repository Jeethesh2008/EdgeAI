import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import { TelemetryPayload } from '../types/telemetry';

interface ClimateCardsProps {
  latest: TelemetryPayload | null;
  previous: TelemetryPayload | null;
  history: TelemetryPayload[];
  tempMin: number | null;
  tempMax: number | null;
  humMin: number | null;
  humMax: number | null;
}

function Sparkline({
  values,
  color,
  ariaLabel,
}: {
  values: number[];
  color: string;
  ariaLabel: string;
}) {
  if (values.length < 2) {
    return (
      <div className="flex h-10 items-center text-[11px] text-slate-500">
        Collecting samples...
      </div>
    );
  }

  const width = 200;
  const height = 38;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = Math.max(0.5, max - min);

  const points = values.map((v, idx) => {
    const x = (idx / (values.length - 1)) * width;
    const y = height - 4 - ((v - min) / range) * (height - 8);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const lastPoint = points[points.length - 1].split(',');

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="h-10 w-full overflow-visible"
      preserveAspectRatio="none"
      role="img"
      aria-label={ariaLabel}
    >
      <polyline
        fill="none"
        stroke={color}
        strokeWidth={1.75}
        strokeLinejoin="round"
        strokeLinecap="round"
        points={points.join(' ')}
      />
      <circle
        cx={Number(lastPoint[0])}
        cy={Number(lastPoint[1])}
        r={2.8}
        fill={color}
      />
    </svg>
  );
}

function TrendReadout({
  delta,
  unit,
  decimals,
}: {
  delta: number | null;
  unit: string;
  decimals: number;
}) {
  if (delta === null || Math.abs(delta) < 0.05) {
    return (
      <span className="inline-flex items-center gap-1 font-mono text-xs text-slate-400 tabular-nums">
        <Minus className="h-3.5 w-3.5" aria-hidden="true" />
        Steady
      </span>
    );
  }

  const isUp = delta > 0;
  return (
    <span
      className={`inline-flex items-center gap-0.5 font-mono text-xs tabular-nums ${
        isUp ? 'text-amber-400' : 'text-cyan-400'
      }`}
    >
      {isUp ? (
        <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
      ) : (
        <ArrowDownRight className="h-3.5 w-3.5" aria-hidden="true" />
      )}
      {isUp ? '+' : ''}
      {delta.toFixed(decimals)}
      {unit}
    </span>
  );
}

export function ClimateCards({
  latest,
  previous,
  history,
  tempMin,
  tempMax,
  humMin,
  humMax,
}: ClimateCardsProps) {
  const tempDelta =
    latest && previous ? latest.temp - previous.temp : null;
  const humDelta =
    latest && previous ? latest.humidity - previous.humidity : null;

  const recentTemps = history.slice(-20).map((d) => d.temp);
  const recentHums = history.slice(-20).map((d) => d.humidity);

  return (
    <div className="flex h-full flex-col gap-5">
      {/* Temperature Card */}
      <section
        aria-label="DHT11 ambient temperature"
        className="flex flex-1 flex-col justify-between rounded-xl border border-[#1C2740] bg-[#0E1525] p-5"
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-[15px] font-semibold tracking-tight text-slate-100">
              Temperature
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">DHT11 sensor</p>
          </div>
          <TrendReadout delta={tempDelta} unit="°C" decimals={1} />
        </div>

        <div className="my-2 flex items-baseline gap-1.5">
          <span className="font-mono text-4xl font-semibold tracking-tight tabular-nums text-slate-50">
            {latest ? latest.temp.toFixed(1) : '--.-'}
          </span>
          <span className="font-mono text-sm text-slate-400">°C</span>
        </div>

        <Sparkline
          values={recentTemps}
          color="#38BDF8"
          ariaLabel="Recent temperature trend"
        />

        <div className="mt-3 flex items-center justify-between border-t border-[#1C2740] pt-3 text-xs">
          <span className="text-slate-400">
            Min{' '}
            <span className="font-mono tabular-nums text-slate-200">
              {tempMin !== null ? `${tempMin.toFixed(1)}°` : '—'}
            </span>
          </span>
          <span className="text-slate-400">
            Max{' '}
            <span className="font-mono tabular-nums text-slate-200">
              {tempMax !== null ? `${tempMax.toFixed(1)}°` : '—'}
            </span>
          </span>
        </div>
      </section>

      {/* Relative Humidity Card */}
      <section
        aria-label="DHT11 relative humidity"
        className="flex flex-1 flex-col justify-between rounded-xl border border-[#1C2740] bg-[#0E1525] p-5"
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-[15px] font-semibold tracking-tight text-slate-100">
              Relative Humidity
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">DHT11 sensor</p>
          </div>
          <TrendReadout delta={humDelta} unit="%" decimals={0} />
        </div>

        <div className="my-2 flex items-baseline gap-1.5">
          <span className="font-mono text-4xl font-semibold tracking-tight tabular-nums text-slate-50">
            {latest ? latest.humidity : '--'}
          </span>
          <span className="font-mono text-sm text-slate-400">% RH</span>
        </div>

        <Sparkline
          values={recentHums}
          color="#06B6D4"
          ariaLabel="Recent humidity trend"
        />

        <div className="mt-3 flex items-center justify-between border-t border-[#1C2740] pt-3 text-xs">
          <span className="text-slate-400">
            Min{' '}
            <span className="font-mono tabular-nums text-slate-200">
              {humMin !== null ? `${humMin}%` : '—'}
            </span>
          </span>
          <span className="text-slate-400">
            Max{' '}
            <span className="font-mono tabular-nums text-slate-200">
              {humMax !== null ? `${humMax}%` : '—'}
            </span>
          </span>
        </div>
      </section>
    </div>
  );
}
