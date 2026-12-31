import { AlertTriangle, Volume2, VolumeX, X } from 'lucide-react';
import { AlertRecord, formatTimeShort } from '../types/telemetry';

interface AlertBannerProps {
  alert: AlertRecord;
  isMuted: boolean;
  onToggleMute: () => void;
  onDismiss: () => void;
}

export function AlertBanner({
  alert,
  isMuted,
  onToggleMute,
  onDismiss,
}: AlertBannerProps) {
  return (
    <div
      role="alert"
      aria-live="assertive"
      className="animate-alert-in fixed left-1/2 top-4 z-50 w-[calc(100%-2rem)] max-w-2xl -translate-x-1/2 rounded-xl border border-red-500/70 bg-[#1B0D12]/95 px-4 py-3.5 shadow-2xl shadow-red-950/50 backdrop-blur-md"
    >
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-red-500/20 text-red-400">
            <AlertTriangle className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span className="text-sm font-semibold text-red-100">
                Noise Threshold Exceeded
              </span>
              <span className="font-mono text-sm font-semibold tabular-nums text-red-400">
                {alert.db.toFixed(1)} dB
              </span>
            </div>
            <p className="mt-0.5 truncate font-mono text-xs text-red-200/80 tabular-nums">
              {alert.class} ({alert.confidence.toFixed(0)}%) · {formatTimeShort(alert.timestamp)} · {alert.temp.toFixed(1)}°C
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={isMuted ? 'Unmute alert sound' : 'Mute alert sound'}
            className="flex h-8 w-8 items-center justify-center rounded-md border border-red-500/30 text-red-200 transition-colors hover:bg-red-500/20 cursor-pointer"
          >
            {isMuted ? (
              <VolumeX className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Volume2 className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss alert banner"
            className="flex h-8 w-8 items-center justify-center rounded-md border border-red-500/30 text-red-200 transition-colors hover:bg-red-500/20 cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
