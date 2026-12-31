import {
  SOUND_CLASSES,
  SoundClass,
  TelemetryPayload,
  getSeverity,
} from '../types/telemetry';

interface ConfidenceBarsProps {
  latest: TelemetryPayload | null;
}

const CLASS_DESCRIPTIONS: Record<SoundClass, string> = {
  Traffic: 'Continuous road noise',
  Horns: 'Impulse horn bursts',
  Construction: 'Drilling & impact events',
  Ambient: 'Background baseline',
};

const CLASS_BAR_COLORS: Record<SoundClass, string> = {
  Traffic: 'bg-cyan-400',
  Horns: 'bg-amber-400',
  Construction: 'bg-rose-400',
  Ambient: 'bg-emerald-400',
};

export function ConfidenceBars({ latest }: ConfidenceBarsProps) {
  const topClass = latest?.class ?? null;
  const severity = latest ? getSeverity(latest.db) : 'nominal';

  return (
    <section
      aria-label="Sound classification probabilities"
      className="flex h-full flex-col justify-between rounded-xl border border-[#1C2740] bg-[#0E1525] p-5"
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-[15px] font-semibold tracking-tight text-slate-100">
            Classification Confidence
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            TinyML softmax probability distribution
          </p>
        </div>
        <span className="font-mono text-xs tabular-nums text-slate-400 whitespace-nowrap">
          {latest ? `${latest.latency_ms} ms` : '—'}
        </span>
      </div>

      <div className="my-6 flex flex-col gap-5">
        {SOUND_CLASSES.map((cls) => {
          const rawProb = latest?.probabilities[cls] ?? 0;
          const pct = Math.max(0, Math.min(100, rawProb * 100));
          const isTop = topClass === cls;
          const barColor =
            isTop && severity === 'critical' && (cls === 'Horns' || cls === 'Construction')
              ? 'bg-red-500'
              : isTop
                ? CLASS_BAR_COLORS[cls]
                : 'bg-slate-600/80';

          return (
            <div key={cls} className="flex flex-col gap-1.5">
              <div className="flex items-baseline justify-between gap-3">
                <div className="flex items-baseline gap-2 min-w-0">
                  <span
                    className={`text-sm font-medium truncate ${
                      isTop ? 'text-slate-50 font-semibold' : 'text-slate-300'
                    }`}
                  >
                    {cls}
                  </span>
                  <span className="hidden sm:inline text-xs text-slate-500 truncate">
                    {isTop ? 'Top prediction' : CLASS_DESCRIPTIONS[cls]}
                  </span>
                </div>
                <span
                  className={`font-mono text-sm tabular-nums whitespace-nowrap ${
                    isTop ? 'font-semibold text-slate-50' : 'text-slate-400'
                  }`}
                >
                  {latest ? `${pct.toFixed(1)}%` : '—'}
                </span>
              </div>

              <div className="h-2.5 w-full overflow-hidden rounded-sm bg-[#162036]">
                <div
                  className={`h-full w-full origin-left rounded-sm transition-transform duration-300 ease-out ${barColor}`}
                  style={{ transform: `scaleX(${(pct / 100).toFixed(4)})` }}
                />
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex items-center justify-between border-t border-[#1C2740] pt-4 text-xs text-slate-400">
        <span>Active model</span>
        <span className="font-mono text-slate-300">ESP32 Audio CNN · 4 classes</span>
      </div>
    </section>
  );
}
