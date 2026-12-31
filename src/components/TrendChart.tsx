import { useState, useMemo, MouseEvent } from 'react';
import {
  CHART_HISTORY_LIMIT,
  DB_ALERT_THRESHOLD,
  DB_MAX,
  DB_MIN,
  TelemetryPayload,
  formatTimeShort,
} from '../types/telemetry';

interface TrendChartProps {
  history: TelemetryPayload[];
}

type SeriesMode = 'both' | 'db' | 'temp';

const SVG_W = 860;
const SVG_H = 300;
const PAD = { top: 24, right: 54, bottom: 38, left: 48 };
const PLOT_W = SVG_W - PAD.left - PAD.right;
const PLOT_H = SVG_H - PAD.top - PAD.bottom;

export function TrendChart({ history }: TrendChartProps) {
  const [seriesMode, setSeriesMode] = useState<SeriesMode>('both');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const data = useMemo(
    () => history.slice(-CHART_HISTORY_LIMIT),
    [history]
  );

  const tempBounds = useMemo(() => {
    if (data.length === 0) return { min: 22, max: 36 };
    const temps = data.map((d) => d.temp);
    const min = Math.floor(Math.min(...temps) - 2);
    const max = Math.ceil(Math.max(...temps) + 2);
    if (max - min < 6) {
      return { min: min - 2, max: max + 2 };
    }
    return { min, max };
  }, [data]);

  const showDb = seriesMode === 'both' || seriesMode === 'db';
  const showTemp = seriesMode === 'both' || seriesMode === 'temp';

  const getX = (idx: number) => {
    if (data.length <= 1) return PAD.left + PLOT_W;
    return PAD.left + (idx / (data.length - 1)) * PLOT_W;
  };

  const getDbY = (db: number) => {
    const clamped = Math.min(DB_MAX, Math.max(DB_MIN, db));
    return PAD.top + PLOT_H - ((clamped - DB_MIN) / (DB_MAX - DB_MIN)) * PLOT_H;
  };

  const getTempY = (temp: number) => {
    const ratio = (temp - tempBounds.min) / (tempBounds.max - tempBounds.min);
    return PAD.top + PLOT_H - ratio * PLOT_H;
  };

  const dbPolyline = useMemo(
    () => data.map((d, i) => `${getX(i).toFixed(1)},${getDbY(d.db).toFixed(1)}`).join(' '),
    [data]
  );

  const dbAreaPath = useMemo(() => {
    if (data.length < 2) return '';
    const linePts = data.map((d, i) => `${getX(i).toFixed(1)},${getDbY(d.db).toFixed(1)}`).join(' L ');
    const baseY = PAD.top + PLOT_H;
    const firstX = getX(0).toFixed(1);
    const lastX = getX(data.length - 1).toFixed(1);
    return `M ${firstX},${baseY} L ${linePts} L ${lastX},${baseY} Z`;
  }, [data]);

  const tempPolyline = useMemo(
    () => data.map((d, i) => `${getX(i).toFixed(1)},${getTempY(d.temp).toFixed(1)}`).join(' '),
    [data, tempBounds]
  );

  const dbGridTicks = [30, 50, 65, 85, 100, 120];
  const tempGridTicks = useMemo(() => {
    const step = (tempBounds.max - tempBounds.min) / 4;
    return [0, 1, 2, 3, 4].map((i) => Math.round((tempBounds.min + i * step) * 10) / 10);
  }, [tempBounds]);

  const xTickIndices = useMemo(() => {
    if (data.length <= 1) return data.map((_, i) => i);
    const count = Math.min(6, data.length);
    const step = (data.length - 1) / (count - 1);
    const indices = new Set<number>();
    for (let i = 0; i < count; i += 1) {
      indices.add(Math.round(i * step));
    }
    return Array.from(indices);
  }, [data]);

  const handleMouseMove = (e: MouseEvent<SVGSVGElement>) => {
    if (data.length === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const scaleX = SVG_W / rect.width;
    const relX = (e.clientX - rect.left) * scaleX;
    const clampedX = Math.max(PAD.left, Math.min(PAD.left + PLOT_W, relX));
    if (data.length === 1) {
      setHoverIdx(0);
      return;
    }
    const idx = Math.round(((clampedX - PAD.left) / PLOT_W) * (data.length - 1));
    setHoverIdx(Math.max(0, Math.min(data.length - 1, idx)));
  };

  const hovered = hoverIdx !== null ? data[hoverIdx] : null;
  const thresholdY = getDbY(DB_ALERT_THRESHOLD);

  const tooltipLeftPercent =
    hoverIdx !== null ? (getX(hoverIdx) / SVG_W) * 100 : 0;

  return (
    <section
      aria-label="Historical decibel and temperature trend chart"
      className="flex h-full flex-col justify-between rounded-xl border border-[#1C2740] bg-[#0E1525] p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[15px] font-semibold tracking-tight text-slate-100">
            Historical Trend Analytics
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Last {data.length} of {CHART_HISTORY_LIMIT} minutes · Decibel (dB) and temperature (°C)
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div
            role="tablist"
            aria-label="Chart series selector"
            className="inline-flex items-center rounded-lg border border-[#1C2740] bg-[#0A0F1D] p-0.5"
          >
            {(
              [
                { id: 'both', label: 'Dual Axis' },
                { id: 'db', label: 'Noise (dB)' },
                { id: 'temp', label: 'Temp (°C)' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                role="tab"
                type="button"
                aria-selected={seriesMode === opt.id}
                onClick={() => setSeriesMode(opt.id)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  seriesMode === opt.id
                    ? 'bg-[#18243C] text-slate-50'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Inline series legend */}
      <div className="mt-3 flex flex-wrap items-center gap-5 text-xs text-slate-400">
        {showDb && (
          <div className="flex items-center gap-2">
            <span className="h-0.5 w-4 rounded-full bg-cyan-400" aria-hidden="true" />
            <span>Sound Level (dB)</span>
          </div>
        )}
        {showTemp && (
          <div className="flex items-center gap-2">
            <span className="h-0 w-4 border-t-2 border-dashed border-sky-300/90" aria-hidden="true" />
            <span>Temperature (°C)</span>
          </div>
        )}
        {showDb && (
          <div className="flex items-center gap-2">
            <span className="h-0 w-4 border-t border-dashed border-red-500/80" aria-hidden="true" />
            <span className="text-red-400/90">Alert Threshold (85 dB)</span>
          </div>
        )}
      </div>

      {/* Chart Canvas */}
      <div className="relative mt-3 w-full">
        {data.length === 0 ? (
          <div className="flex h-[260px] items-center justify-center rounded-lg border border-dashed border-[#1C2740] text-sm text-slate-400">
            Waiting for telemetry readings to plot trend curves.
          </div>
        ) : (
          <svg
            viewBox={`0 0 ${SVG_W} ${SVG_H}`}
            className="h-auto w-full cursor-crosshair select-none"
            onMouseMove={handleMouseMove}
            onMouseLeave={() => setHoverIdx(null)}
            role="img"
            aria-label="Dual axis line chart of decibels and temperature over time"
          >
            <defs>
              <linearGradient id="dbAreaGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#06B6D4" stopOpacity="0.22" />
                <stop offset="100%" stopColor="#06B6D4" stopOpacity="0" />
              </linearGradient>
            </defs>

            {/* Horizontal grid lines */}
            {(showDb ? dbGridTicks : tempGridTicks).map((val) => {
              const y = showDb ? getDbY(val) : getTempY(val);
              const isAlertLine = showDb && val === DB_ALERT_THRESHOLD;
              return (
                <g key={val}>
                  <line
                    x1={PAD.left}
                    y1={y}
                    x2={PAD.left + PLOT_W}
                    y2={y}
                    stroke={isAlertLine ? '#EF4444' : '#1E293B'}
                    strokeOpacity={isAlertLine ? 0.75 : 0.7}
                    strokeWidth={isAlertLine ? 1.3 : 1}
                    strokeDasharray={isAlertLine ? '5 4' : undefined}
                  />
                  {showDb && (
                    <text
                      x={PAD.left - 10}
                      y={y + 3.5}
                      textAnchor="end"
                      className="font-mono text-[10px] tabular-nums"
                      fill={isAlertLine ? '#F87171' : '#64748B'}
                    >
                      {val}
                    </text>
                  )}
                </g>
              );
            })}

            {/* Right Y axis labels (Temp °C) */}
            {showTemp &&
              tempGridTicks.map((val) => {
                const y = getTempY(val);
                return (
                  <text
                    key={`t-${val}`}
                    x={PAD.left + PLOT_W + 10}
                    y={y + 3.5}
                    textAnchor="start"
                    className="font-mono text-[10px] tabular-nums"
                    fill="#7DD3FC"
                  >
                    {val.toFixed(0)}°
                  </text>
                );
              })}

            {/* Axis Titles */}
            {showDb && (
              <text
                x={PAD.left}
                y={12}
                textAnchor="start"
                className="font-mono text-[10px]"
                fill="#64748B"
              >
                dB SPL
              </text>
            )}
            {showTemp && (
              <text
                x={PAD.left + PLOT_W}
                y={12}
                textAnchor="end"
                className="font-mono text-[10px]"
                fill="#7DD3FC"
              >
                Temp (°C)
              </text>
            )}

            {/* Threshold inline annotation */}
            {showDb && (
              <text
                x={PAD.left + 6}
                y={thresholdY - 5}
                className="font-mono text-[9.5px]"
                fill="#F87171"
              >
                85 dB alert limit
              </text>
            )}

            {/* X-axis timestamps */}
            {xTickIndices.map((idx) => {
              const pt = data[idx];
              if (!pt) return null;
              return (
                <text
                  key={`x-${idx}`}
                  x={getX(idx)}
                  y={SVG_H - 12}
                  textAnchor="middle"
                  className="font-mono text-[10px] tabular-nums"
                  fill="#64748B"
                >
                  {formatTimeShort(pt.timestamp)}
                </text>
              );
            })}

            {/* Temperature line */}
            {showTemp && data.length >= 2 && (
              <polyline
                fill="none"
                stroke="#38BDF8"
                strokeOpacity={0.85}
                strokeWidth={1.75}
                strokeDasharray="4 3"
                strokeLinejoin="round"
                strokeLinecap="round"
                points={tempPolyline}
              />
            )}

            {/* Decibel area + main line */}
            {showDb && data.length >= 2 && (
              <>
                <path d={dbAreaPath} fill="url(#dbAreaGrad)" />
                <polyline
                  fill="none"
                  stroke="#06B6D4"
                  strokeWidth={2.2}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  points={dbPolyline}
                />
              </>
            )}

            {/* Alert peak markers (>85 dB) */}
            {showDb &&
              data.map((d, i) =>
                d.db > DB_ALERT_THRESHOLD ? (
                  <circle
                    key={`alert-${d.timestamp}-${i}`}
                    cx={getX(i)}
                    cy={getDbY(d.db)}
                    r={4}
                    fill="#EF4444"
                    stroke="#0E1525"
                    strokeWidth={1.5}
                  />
                ) : null
              )}

            {/* Interactive Hover Crosshair */}
            {hoverIdx !== null && hovered && (
              <g>
                <line
                  x1={getX(hoverIdx)}
                  y1={PAD.top}
                  x2={getX(hoverIdx)}
                  y2={PAD.top + PLOT_H}
                  stroke="#475569"
                  strokeWidth={1}
                  strokeDasharray="3 3"
                />
                {showDb && (
                  <circle
                    cx={getX(hoverIdx)}
                    cy={getDbY(hovered.db)}
                    r={5}
                    fill={hovered.db > DB_ALERT_THRESHOLD ? '#EF4444' : '#06B6D4'}
                    stroke="#F8FAFC"
                    strokeWidth={1.75}
                  />
                )}
                {showTemp && (
                  <circle
                    cx={getX(hoverIdx)}
                    cy={getTempY(hovered.temp)}
                    r={4.2}
                    fill="#38BDF8"
                    stroke="#F8FAFC"
                    strokeWidth={1.5}
                  />
                )}
              </g>
            )}
          </svg>
        )}

        {/* Hover Floating Monospace HUD */}
        {hovered && (
          <div
            className={`pointer-events-none absolute top-4 z-10 w-48 rounded-lg border border-[#2A3A5C] bg-[#0B1220]/95 p-3 shadow-lg backdrop-blur-sm ${
              tooltipLeftPercent > 62 ? '-translate-x-[calc(100%+12px)]' : 'translate-x-3'
            }`}
            style={{ left: `${tooltipLeftPercent}%` }}
          >
            <div className="font-mono text-[11px] text-slate-400 tabular-nums">
              {formatTimeShort(hovered.timestamp)}
            </div>
            <div className="mt-1.5 flex items-baseline justify-between">
              <span className="text-xs text-slate-300">Sound</span>
              <span
                className={`font-mono text-xs font-semibold tabular-nums ${
                  hovered.db > DB_ALERT_THRESHOLD ? 'text-red-400' : 'text-cyan-300'
                }`}
              >
                {hovered.db.toFixed(1)} dB
              </span>
            </div>
            <div className="mt-0.5 flex items-baseline justify-between">
              <span className="text-xs text-slate-300">Class</span>
              <span className="text-xs font-medium text-slate-100">{hovered.class}</span>
            </div>
            <div className="mt-0.5 flex items-baseline justify-between">
              <span className="text-xs text-slate-300">Temp</span>
              <span className="font-mono text-xs tabular-nums text-sky-300">
                {hovered.temp.toFixed(1)} °C
              </span>
            </div>
            <div className="mt-0.5 flex items-baseline justify-between">
              <span className="text-xs text-slate-300">Humidity</span>
              <span className="font-mono text-xs tabular-nums text-slate-200">
                {hovered.humidity}% RH
              </span>
            </div>
            <div className="mt-0.5 flex items-baseline justify-between">
              <span className="text-xs text-slate-300">Latency</span>
              <span className="font-mono text-xs tabular-nums text-slate-400">
                {hovered.latency_ms} ms
              </span>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
