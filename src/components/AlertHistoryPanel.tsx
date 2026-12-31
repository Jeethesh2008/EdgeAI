import { AlertTriangle, Trash2 } from 'lucide-react';
import { AlertRecord, formatTimeShort } from '../types/telemetry';

interface AlertHistoryPanelProps {
  alerts: AlertRecord[];
  onClear: () => void;
}

export function AlertHistoryPanel({ alerts, onClear }: AlertHistoryPanelProps) {
  return (
    <section
      id="alert-history"
      aria-label="Alert history log for readings above 85 dB"
      className="flex h-full flex-col rounded-xl border border-[#1C2740] bg-[#0E1525] p-5"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-[15px] font-semibold tracking-tight text-slate-100">
            Alert History
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Threshold exceedances (&gt;85 dB) ·{' '}
            <span className="font-mono tabular-nums text-slate-300">{alerts.length}</span>{' '}
            logged
          </p>
        </div>

        <button
          type="button"
          onClick={onClear}
          disabled={alerts.length === 0}
          className="inline-flex items-center gap-1.5 rounded-md border border-[#1C2740] px-2.5 py-1.5 text-xs font-medium text-slate-300 whitespace-nowrap shrink-0 transition-colors hover:bg-[#162036] hover:text-slate-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
        >
          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          Clear
        </button>
      </div>

      <div className="mt-4 flex-1 overflow-y-auto max-h-[296px] divide-y divide-[#1C2740]/80 pr-1">
        {alerts.length === 0 ? (
          <div className="flex h-[220px] flex-col items-center justify-center rounded-lg border border-dashed border-[#1C2740] px-6 text-center">
            <AlertTriangle className="h-5 w-5 text-slate-600" aria-hidden="true" />
            <p className="mt-2.5 text-sm font-medium text-slate-300">
              No threshold alerts recorded
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Events exceeding 85.0 dB will appear here automatically with timestamp and sound class.
            </p>
          </div>
        ) : (
          alerts.map((alert) => (
            <div
              key={alert.id}
              className="flex items-center justify-between gap-3 py-3 first:pt-1"
            >
              <div className="min-w-0">
                <div className="flex items-baseline gap-2">
                  <span className="text-sm font-semibold text-slate-100 truncate">
                    {alert.class}
                  </span>
                  <span className="font-mono text-xs tabular-nums text-slate-400">
                    {alert.confidence.toFixed(0)}% conf
                  </span>
                </div>
                <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500">
                  {formatTimeShort(alert.timestamp)} · {alert.temp.toFixed(1)}°C · {alert.humidity}% RH
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="font-mono text-sm font-semibold tabular-nums text-red-400">
                  {alert.db.toFixed(1)} dB
                </div>
                <div className="text-[11px] text-red-400/80">Critical</div>
              </div>
            </div>
          ))
        )}
      </div>
    </section>
  );
}
