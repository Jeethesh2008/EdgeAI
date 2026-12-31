import { SoundClass, CLASS_DB_RANGES } from '../types/telemetry';

interface ScenarioStripProps {
  activeScenario: SoundClass;
  onSelectScenario: (scenario: SoundClass) => void;
  isPaused: boolean;
}

interface ScenarioOption {
  id: SoundClass;
  label: string;
  rangeLabel: string;
  isAlert: boolean;
}

const SCENARIOS: ScenarioOption[] = [
  {
    id: 'Ambient',
    label: 'Quiet Ambient',
    rangeLabel: `${CLASS_DB_RANGES.Ambient.min}–${CLASS_DB_RANGES.Ambient.max} dB`,
    isAlert: false,
  },
  {
    id: 'Traffic',
    label: 'Steady Traffic',
    rangeLabel: `${CLASS_DB_RANGES.Traffic.min}–${CLASS_DB_RANGES.Traffic.max} dB`,
    isAlert: false,
  },
  {
    id: 'Horns',
    label: 'Trigger Horn Spike (>85 dB)',
    rangeLabel: `${CLASS_DB_RANGES.Horns.min}–${CLASS_DB_RANGES.Horns.max} dB`,
    isAlert: true,
  },
  {
    id: 'Construction',
    label: 'Construction Zone (>85 dB)',
    rangeLabel: `${CLASS_DB_RANGES.Construction.min}–${CLASS_DB_RANGES.Construction.max} dB`,
    isAlert: true,
  },
];

export function ScenarioStrip({
  activeScenario,
  onSelectScenario,
  isPaused,
}: ScenarioStripProps) {
  const activeOption = SCENARIOS.find((s) => s.id === activeScenario) ?? SCENARIOS[1];

  return (
    <div className="rounded-xl border border-[#1C2740] bg-[#0E1525] px-4 py-3">
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 min-w-0">
          <span className="text-xs font-semibold text-slate-200 whitespace-nowrap">
            Demo Scenarios
          </span>
          <span className="font-mono text-[11px] text-slate-400 whitespace-nowrap">
            Locked on {activeOption.id} ({activeOption.rangeLabel})
            {isPaused ? ' · Paused' : ''}
          </span>
        </div>

        <div
          role="group"
          aria-label="Quick-select demo scenarios"
          className="flex flex-wrap items-center gap-2"
        >
          {SCENARIOS.map((opt) => {
            const isActive = activeScenario === opt.id;
            const activeClasses = opt.isAlert
              ? 'border-red-500/70 bg-red-500/18 text-red-200'
              : opt.id === 'Ambient'
                ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-200'
                : 'border-cyan-500/60 bg-cyan-500/15 text-cyan-200';
            const inactiveClasses = opt.isAlert
              ? 'border-[#25324E] bg-[#0A0F1D] text-slate-300 hover:border-red-500/45 hover:text-red-200'
              : 'border-[#25324E] bg-[#0A0F1D] text-slate-300 hover:border-slate-500 hover:text-slate-100';

            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={isActive}
                onClick={() => onSelectScenario(opt.id)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors duration-150 cursor-pointer ${
                  isActive ? activeClasses : inactiveClasses
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
