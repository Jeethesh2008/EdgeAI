import { useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import {
  DB_ALERT_THRESHOLD,
  SOUND_CLASSES,
  SoundClass,
  TelemetryPayload,
  formatDateTime,
  getSeverity,
  getSeverityLabel,
  getTopProbability,
} from '../types/telemetry';

interface EventsLogTableProps {
  events: TelemetryPayload[];
}

export function EventsLogTable({ events }: EventsLogTableProps) {
  const [classFilter, setClassFilter] = useState<'All' | SoundClass>('All');
  const [alertsOnly, setAlertsOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return events.filter((ev) => {
      if (classFilter !== 'All' && ev.class !== classFilter) return false;
      if (alertsOnly && ev.db <= DB_ALERT_THRESHOLD) return false;
      if (q) {
        const hay = `${ev.class} ${formatDateTime(ev.timestamp)} ${ev.db.toFixed(1)} ${getSeverityLabel(ev.db)}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [events, classFilter, alertsOnly, searchQuery]);

  const visibleRows = filtered.slice(0, 40);

  return (
    <section
      aria-label="Filterable recent telemetry events table"
      className="rounded-xl border border-[#1C2740] bg-[#0E1525] p-5"
    >
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h2 className="text-[15px] font-semibold tracking-tight text-slate-100">
            Recent Events Log
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Showing{' '}
            <span className="font-mono tabular-nums text-slate-200">{visibleRows.length}</span>{' '}
            of{' '}
            <span className="font-mono tabular-nums text-slate-200">{filtered.length}</span>{' '}
            matching events ({events.length} total recorded)
          </p>
        </div>

        {/* Filter Controls */}
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Class Filter Tabs */}
          <div
            role="tablist"
            aria-label="Filter by sound class"
            className="inline-flex items-center rounded-lg border border-[#1C2740] bg-[#0A0F1D] p-0.5 overflow-x-auto max-w-full"
          >
            {(['All', ...SOUND_CLASSES] as const).map((cls) => (
              <button
                key={cls}
                type="button"
                role="tab"
                aria-selected={classFilter === cls}
                onClick={() => setClassFilter(cls)}
                className={`rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  classFilter === cls
                    ? 'bg-[#18243C] text-slate-50'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {cls}
              </button>
            ))}
          </div>

          {/* Alerts Only Toggle */}
          <button
            type="button"
            onClick={() => setAlertsOnly((prev) => !prev)}
            aria-pressed={alertsOnly}
            className={`rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              alertsOnly
                ? 'border-red-500/60 bg-red-500/15 text-red-300'
                : 'border-[#1C2740] bg-[#0A0F1D] text-slate-300 hover:text-slate-100'
            }`}
          >
            Alerts &gt;85 dB
          </button>

          {/* Search Input */}
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500"
              aria-hidden="true"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search log..."
              aria-label="Search telemetry events"
              className="w-40 rounded-lg border border-[#1C2740] bg-[#0A0F1D] py-1.5 pl-8 pr-7 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500/60 focus:outline-none sm:w-44"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-200 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Responsive Table */}
      <div className="mt-4 overflow-x-auto max-h-[360px] overflow-y-auto">
        <table className="w-full min-w-[740px] border-collapse text-left text-sm">
          <thead className="sticky top-0 z-10 bg-[#0E1525]">
            <tr className="border-b border-[#1C2740] text-xs font-medium text-slate-400">
              <th className="py-2.5 pr-4 font-medium">Timestamp</th>
              <th className="py-2.5 px-4 font-medium">Sound Class</th>
              <th className="py-2.5 px-4 font-medium text-right">Confidence</th>
              <th className="py-2.5 px-4 font-medium text-right">dB Level</th>
              <th className="py-2.5 px-4 font-medium text-right">Temp (°C)</th>
              <th className="py-2.5 px-4 font-medium text-right">Humidity (%)</th>
              <th className="py-2.5 px-4 font-medium text-right">Latency</th>
              <th className="py-2.5 pl-4 font-medium text-right">Alert Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#1C2740]/60">
            {visibleRows.length === 0 ? (
              <tr>
                <td
                  colSpan={8}
                  className="py-10 text-center text-sm text-slate-400"
                >
                  No events match the active filter criteria.
                </td>
              </tr>
            ) : (
              visibleRows.map((ev, idx) => {
                const { confidence } = getTopProbability(ev);
                const severity = getSeverity(ev.db);
                const isCritical = severity === 'critical';
                const isElevated = severity === 'elevated';

                return (
                  <tr
                    key={`${ev.timestamp}-${idx}`}
                    className={`transition-colors hover:bg-[#131C30] ${
                      isCritical ? 'bg-red-500/[0.04]' : ''
                    }`}
                  >
                    <td className="py-2.5 pr-4 font-mono text-xs tabular-nums text-slate-300 whitespace-nowrap">
                      {formatDateTime(ev.timestamp)}
                    </td>
                    <td className="py-2.5 px-4 text-xs font-medium text-slate-100 whitespace-nowrap">
                      {ev.class}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono text-xs tabular-nums text-slate-300 whitespace-nowrap">
                      {confidence.toFixed(1)}%
                    </td>
                    <td
                      className={`py-2.5 px-4 text-right font-mono text-xs font-semibold tabular-nums whitespace-nowrap ${
                        isCritical
                          ? 'text-red-400'
                          : isElevated
                            ? 'text-amber-300'
                            : 'text-emerald-300'
                      }`}
                    >
                      {ev.db.toFixed(1)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono text-xs tabular-nums text-slate-200 whitespace-nowrap">
                      {ev.temp.toFixed(1)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono text-xs tabular-nums text-slate-200 whitespace-nowrap">
                      {ev.humidity}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono text-xs tabular-nums text-slate-400 whitespace-nowrap">
                      {ev.latency_ms} ms
                    </td>
                    <td className="py-2.5 pl-4 text-right text-xs font-medium whitespace-nowrap">
                      <span
                        className={
                          isCritical
                            ? 'text-red-400 font-semibold'
                            : isElevated
                              ? 'text-amber-400'
                              : 'text-emerald-400'
                        }
                      >
                        {isCritical
                          ? 'Alert >85 dB'
                          : isElevated
                            ? 'Elevated'
                            : 'Normal'}
                      </span>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
