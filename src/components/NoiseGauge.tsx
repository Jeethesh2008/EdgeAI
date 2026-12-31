import {
  DB_ALERT_THRESHOLD,
  DB_MAX,
  DB_MIN,
  DB_MODERATE_THRESHOLD,
  getSeverity,
  getSeverityLabel,
  getTopProbability,
  TelemetryPayload,
} from '../types/telemetry';

interface NoiseGaugeProps {
  latest: TelemetryPayload | null;
}

const CX = 160;
const CY = 152;
const RADIUS = 114;
const STROKE_WIDTH = 16;

function dbToAngleDeg(db: number): number {
  const clamped = Math.min(DB_MAX, Math.max(DB_MIN, db));
  const ratio = (clamped - DB_MIN) / (DB_MAX - DB_MIN);
  // 180° (left) to 0° (right)
  return 180 - ratio * 180;
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = (angleDeg * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy - r * Math.sin(rad),
  };
}

function describeArc(startDb: number, endDb: number, r = RADIUS): string {
  const startAngle = dbToAngleDeg(startDb);
  const endAngle = dbToAngleDeg(endDb);
  const start = polarToCartesian(CX, CY, r, startAngle);
  const end = polarToCartesian(CX, CY, r, endAngle);
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 0 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

const MAJOR_TICKS = [30, 45, 65, 85, 105, 120];
const MINOR_TICKS = [35, 40, 50, 55, 60, 70, 75, 80, 90, 95, 100, 110, 115];

export function NoiseGauge({ latest }: NoiseGaugeProps) {
  const db = latest?.db ?? DB_MIN;
  const severity = getSeverity(db);
  const severityLabel = latest ? getSeverityLabel(db) : 'Standby';
  const top = latest ? getTopProbability(latest) : null;

  // Needle rotates around center from -90deg (left, 30dB) to +90deg (right, 120dB)
  const clamped = Math.min(DB_MAX, Math.max(DB_MIN, db));
  const needleRotation = -90 + ((clamped - DB_MIN) / (DB_MAX - DB_MIN)) * 180;

  const accentColor =
    severity === 'critical'
      ? '#EF4444'
      : severity === 'elevated'
        ? '#F59E0B'
        : '#10B981';

  const statusTextColor =
    severity === 'critical'
      ? 'text-red-400'
      : severity === 'elevated'
        ? 'text-amber-400'
        : 'text-emerald-400';

  const cardBorder =
    severity === 'critical'
      ? 'border-red-500/45'
      : 'border-[#1C2740]';

  return (
    <section
      aria-label="Live noise severity meter"
      className={`flex h-full flex-col justify-between rounded-xl border ${cardBorder} bg-[#0E1525] p-5 transition-colors duration-200`}
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-[15px] font-semibold tracking-tight text-slate-100">
            Noise Severity Meter
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Range 30–120 dB · Alert threshold &gt;85 dB
          </p>
        </div>
        <span className={`font-mono text-xs font-medium whitespace-nowrap ${statusTextColor}`}>
          {severity === 'critical' ? '▲ ' : severity === 'elevated' ? '◆ ' : '● '}
          {severityLabel}
        </span>
      </div>

      {/* Semicircular SVG Gauge */}
      <div className="relative mx-auto mt-2 w-full max-w-[330px] select-none">
        <svg
          viewBox="0 0 320 194"
          className="h-auto w-full overflow-visible"
          role="img"
          aria-label={`Current noise level ${db.toFixed(1)} decibels`}
        >
          {/* Base recessed track */}
          <path
            d={describeArc(DB_MIN, DB_MAX)}
            fill="none"
            stroke="#162036"
            strokeWidth={STROKE_WIDTH + 6}
            strokeLinecap="butt"
          />

          {/* Color-coded calibrated zone arcs */}
          <path
            d={describeArc(DB_MIN, DB_MODERATE_THRESHOLD - 0.5)}
            fill="none"
            stroke="#10B981"
            strokeOpacity={severity === 'nominal' ? 0.95 : 0.35}
            strokeWidth={STROKE_WIDTH}
            strokeLinecap="butt"
            className="transition-opacity duration-200"
          />
          <path
            d={describeArc(DB_MODERATE_THRESHOLD + 0.5, DB_ALERT_THRESHOLD - 0.5)}
            fill="none"
            stroke="#F59E0B"
            strokeOpacity={severity === 'elevated' ? 0.95 : 0.35}
            strokeWidth={STROKE_WIDTH}
            strokeLinecap="butt"
            className="transition-opacity duration-200"
          />
          <path
            d={describeArc(DB_ALERT_THRESHOLD + 0.5, DB_MAX)}
            fill="none"
            stroke="#EF4444"
            strokeOpacity={severity === 'critical' ? 1 : 0.38}
            strokeWidth={STROKE_WIDTH}
            strokeLinecap="butt"
            className="transition-opacity duration-200"
          />

          {/* Minor calibration ticks */}
          {MINOR_TICKS.map((tick) => {
            const angle = dbToAngleDeg(tick);
            const p1 = polarToCartesian(CX, CY, RADIUS - 14, angle);
            const p2 = polarToCartesian(CX, CY, RADIUS - 20, angle);
            return (
              <line
                key={tick}
                x1={p1.x}
                y1={p1.y}
                x2={p2.x}
                y2={p2.y}
                stroke="#334155"
                strokeWidth={1.25}
              />
            );
          })}

          {/* Major ticks & numeric labels */}
          {MAJOR_TICKS.map((tick) => {
            const angle = dbToAngleDeg(tick);
            const p1 = polarToCartesian(CX, CY, RADIUS - 12, angle);
            const p2 = polarToCartesian(CX, CY, RADIUS - 23, angle);
            const labelPos = polarToCartesian(CX, CY, RADIUS - 37, angle);
            const isThreshold = tick === DB_ALERT_THRESHOLD;
            return (
              <g key={tick}>
                <line
                  x1={p1.x}
                  y1={p1.y}
                  x2={p2.x}
                  y2={p2.y}
                  stroke={isThreshold ? '#EF4444' : '#64748B'}
                  strokeWidth={isThreshold ? 2.2 : 1.6}
                />
                <text
                  x={labelPos.x}
                  y={labelPos.y + 3.5}
                  textAnchor="middle"
                  className="font-mono text-[10px]"
                  fill={isThreshold ? '#F87171' : '#94A3B8'}
                >
                  {tick}
                </text>
              </g>
            );
          })}

          {/* Animated Needle */}
          <g
            style={{
              transformOrigin: `${CX}px ${CY}px`,
              transform: `rotate(${needleRotation.toFixed(2)}deg)`,
              transition: 'transform 480ms cubic-bezier(0.16, 1, 0.3, 1)',
            }}
          >
            <polygon
              points={`${CX - 3.5},${CY} ${CX + 3.5},${CY} ${CX},${CY - (RADIUS - 6)}`}
              fill={accentColor}
              fillOpacity={0.95}
            />
          </g>

          {/* Pivot Hub */}
          <circle cx={CX} cy={CY} r={10} fill="#0E1525" stroke={accentColor} strokeWidth={2.5} />
          <circle cx={CX} cy={CY} r={3.5} fill="#F1F5F9" />

          {/* Digital readout baseline */}
          <text
            x={CX}
            y={184}
            textAnchor="middle"
            className="font-mono text-[11px] tracking-wide"
            fill="#64748B"
          >
            {latest ? `PEAK THRESHOLD · 85.0 dB` : 'AWAITING TELEMETRY'}
          </text>
        </svg>

        {/* Primary numeric value */}
        <div className="mt-1 flex items-baseline justify-center gap-1.5">
          <span
            className="font-mono text-[44px] leading-none font-semibold tracking-tight tabular-nums text-slate-50"
          >
            {latest ? latest.db.toFixed(1) : '--.-'}
          </span>
          <span className="font-mono text-sm font-medium text-slate-400">dB</span>
        </div>
      </div>

      {/* Bottom metadata readout strip separated by subtle hairline */}
      <div className="mt-5 grid grid-cols-3 divide-x divide-[#1C2740] border-t border-[#1C2740] pt-4 text-center">
        <div className="px-2">
          <div className="text-[11px] text-slate-400">Detected Class</div>
          <div className="mt-1 text-sm font-semibold text-cyan-300 truncate">
            {latest ? latest.class : '—'}
          </div>
        </div>
        <div className="px-2">
          <div className="text-[11px] text-slate-400">Confidence</div>
          <div className="mt-1 font-mono text-sm font-medium tabular-nums text-slate-100">
            {top ? `${top.confidence.toFixed(1)}%` : '—'}
          </div>
        </div>
        <div className="px-2">
          <div className="text-[11px] text-slate-400">Inference</div>
          <div className="mt-1 font-mono text-sm font-medium tabular-nums text-slate-100">
            {latest ? `${latest.latency_ms} ms` : '—'}
          </div>
        </div>
      </div>
    </section>
  );
}
