import { Mic, MicOff, RotateCcw } from 'lucide-react';
import { DB_ALERT_THRESHOLD, DB_MAX, DB_MIN, MicStatus } from '../types/telemetry';

interface LiveMicBarProps {
  status: MicStatus;
  errorMessage: string | null;
  calibrationOffsetDb: number;
  onCalibrationChange: (val: number) => void;
  inputPercent: number;
  rmsDb: number | null;
  peakDb: number | null;
  onStart: () => void;
  onStop: () => void;
  onSwitchToDemo: () => void;
}

const THRESHOLD_PCT = ((DB_ALERT_THRESHOLD - DB_MIN) / (DB_MAX - DB_MIN)) * 100;

export function LiveMicBar({
  status,
  errorMessage,
  calibrationOffsetDb,
  onCalibrationChange,
  inputPercent,
  rmsDb,
  peakDb,
  onStart,
  onStop,
  onSwitchToDemo,
}: LiveMicBarProps) {
  const isActive = status === 'active';
  const isRequesting = status === 'requesting';
  const meterColor =
    (peakDb ?? 0) > DB_ALERT_THRESHOLD
      ? 'bg-red-500'
      : (rmsDb ?? 0) >= 65
        ? 'bg-amber-400'
        : 'bg-emerald-400';

  return (
    <div className="rounded-xl border border-[#1C2740] bg-[#0E1525] px-4 py-3">
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        {/* Left: Start/Stop control + live status */}
        <div className="flex flex-wrap items-center gap-3">
          {isActive ? (
            <button
              type="button"
              onClick={onStop}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/50 bg-red-500/15 px-3 py-1.5 text-xs font-medium text-red-200 whitespace-nowrap shrink-0 hover:bg-red-500/25 transition-colors cursor-pointer"
            >
              <MicOff className="h-3.5 w-3.5" aria-hidden="true" />
              Stop Microphone
            </button>
          ) : (
            <button
              type="button"
              onClick={onStart}
              disabled={isRequesting}
              className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950 whitespace-nowrap shrink-0 hover:bg-cyan-400 disabled:opacity-60 transition-colors cursor-pointer"
            >
              <Mic className="h-3.5 w-3.5" aria-hidden="true" />
              {isRequesting ? 'Requesting Access...' : 'Start Microphone'}
            </button>
          )}

          <div className="flex items-center gap-2 text-xs text-slate-400">
            <span>
              {isActive
                ? 'Listening via laptop mic · Clap or play audio to test >85 dB alert'
                : 'Uses Web Audio API · DHT11 values keep slow drift (~29.0°C / 62%)'}
            </span>
          </div>
        </div>

        {/* Right: Calibration slider + compact input meter */}
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2.5">
            <label
              htmlFor="mic-calibration"
              className="text-xs font-medium text-slate-300 whitespace-nowrap"
            >
              Calibration
            </label>
            <input
              id="mic-calibration"
              type="range"
              min={-20}
              max={25}
              step={1}
              value={calibrationOffsetDb}
              onChange={(e) => onCalibrationChange(Number(e.target.value))}
              className="h-1.5 w-28 accent-cyan-400 cursor-pointer"
            />
            <span className="w-12 text-right font-mono text-xs tabular-nums text-slate-200 whitespace-nowrap">
              {calibrationOffsetDb > 0 ? `+${calibrationOffsetDb}` : calibrationOffsetDb} dB
            </span>
            {calibrationOffsetDb !== 0 && (
              <button
                type="button"
                onClick={() => onCalibrationChange(0)}
                title="Reset calibration offset to 0 dB"
                aria-label="Reset calibration offset"
                className="text-slate-400 hover:text-slate-100 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            <span className="text-[11px] text-slate-400 whitespace-nowrap">Input</span>
            <div className="relative h-2 w-28 overflow-hidden rounded-sm bg-[#162036]">
              <div
                className={`h-full w-full origin-left transition-transform duration-75 ${meterColor}`}
                style={{ transform: `scaleX(${(inputPercent / 100).toFixed(3)})` }}
              />
              <span
                aria-hidden="true"
                className="absolute top-0 bottom-0 w-px bg-red-400/90"
                style={{ left: `${THRESHOLD_PCT.toFixed(1)}%` }}
              />
            </div>
            <span className="w-16 text-right font-mono text-[11px] tabular-nums text-slate-400 whitespace-nowrap">
              {isActive && peakDb !== null ? `${peakDb.toFixed(0)} pk` : 'Idle'}
            </span>
          </div>
        </div>
      </div>

      {errorMessage && (
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-[#1C2740] pt-2.5 text-xs">
          <span className="text-amber-300">{errorMessage}</span>
          <button
            type="button"
            onClick={onSwitchToDemo}
            className="font-medium text-cyan-400 hover:text-cyan-300 underline underline-offset-2 whitespace-nowrap cursor-pointer"
          >
            Switch back to Demo Simulator
          </button>
        </div>
      )}
    </div>
  );
}
