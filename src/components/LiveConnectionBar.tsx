import { RefreshCw } from 'lucide-react';
import { ConnectionStatus, LiveTransport } from '../types/telemetry';

interface LiveConnectionBarProps {
  backendUrl: string;
  onBackendUrlChange: (url: string) => void;
  transport: LiveTransport;
  onTransportChange: (t: LiveTransport) => void;
  status: ConnectionStatus;
  errorMessage: string | null;
  onReconnect: () => void;
  onSwitchToDemo: () => void;
}

export function LiveConnectionBar({
  backendUrl,
  onBackendUrlChange,
  transport,
  onTransportChange,
  status,
  errorMessage,
  onReconnect,
  onSwitchToDemo,
}: LiveConnectionBarProps) {
  const cleanUrl = backendUrl.replace(/\/+$/, '');
  const wsPreview = cleanUrl.replace(/^http/i, 'ws') + '/ws';

  return (
    <div className="rounded-xl border border-[#1C2740] bg-[#0E1525] px-4 py-3">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <label
            htmlFor="backend-url"
            className="text-xs font-medium text-slate-300 whitespace-nowrap"
          >
            Backend URL
          </label>
          <input
            id="backend-url"
            type="text"
            value={backendUrl}
            onChange={(e) => onBackendUrlChange(e.target.value)}
            placeholder="http://localhost:8000"
            className="w-60 rounded-md border border-[#1C2740] bg-[#070B14] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-cyan-500/70 focus:outline-none"
          />

          <div
            role="tablist"
            aria-label="Live backend transport"
            className="inline-flex items-center rounded-md border border-[#1C2740] bg-[#070B14] p-0.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={transport === 'polling'}
              onClick={() => onTransportChange('polling')}
              className={`rounded px-2.5 py-1 text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                transport === 'polling'
                  ? 'bg-[#18243C] text-slate-100'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              HTTP Polling (1.5s)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={transport === 'websocket'}
              onClick={() => onTransportChange('websocket')}
              className={`rounded px-2.5 py-1 text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                transport === 'websocket'
                  ? 'bg-[#18243C] text-slate-100'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              WebSocket
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <span className="hidden xl:inline font-mono text-[11px] text-slate-500">
            {transport === 'polling'
              ? `${cleanUrl}/api/latest & /api/history`
              : wsPreview}
          </span>
          <button
            type="button"
            onClick={onReconnect}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#1C2740] bg-[#131C30] px-3 py-1.5 text-xs font-medium text-slate-200 whitespace-nowrap hover:bg-[#1B2844] transition-colors cursor-pointer"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${status === 'connecting' ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            Reconnect
          </button>
        </div>
      </div>

      {errorMessage && (
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-[#1C2740] pt-2.5 text-xs">
          <span className="text-amber-300">
            {errorMessage}
          </span>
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
