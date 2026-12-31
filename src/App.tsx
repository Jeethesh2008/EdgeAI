import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Download,
  Pause,
  Play,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { AlertBanner } from './components/AlertBanner';
import { AlertHistoryPanel } from './components/AlertHistoryPanel';
import { ClimateCards } from './components/ClimateCards';
import { ConfidenceBars } from './components/ConfidenceBars';
import { EventsLogTable } from './components/EventsLogTable';
import { LiveConnectionBar } from './components/LiveConnectionBar';
import { LiveMicBar } from './components/LiveMicBar';
import { NoiseGauge } from './components/NoiseGauge';
import { ScenarioStrip } from './components/ScenarioStrip';
import { TrendChart } from './components/TrendChart';
import {
  AlertRecord,
  ConnectionStatus,
  DB_ALERT_THRESHOLD,
  DataSourceMode,
  EVENT_LOG_LIMIT,
  LiveTransport,
  MicStatus,
  SAVE_INTERVAL_MS,
  SoundClass,
  TelemetryPayload,
  exportTelemetryToCsv,
  floorToMinuteIso,
  formatTimeShort,
  getTopProbability,
  normalizePayload,
} from './types/telemetry';
import { playThresholdAlertSound, unlockAlertAudio } from './utils/alertAudio';
import { LiveMicMeter } from './utils/liveMic';
import { TelemetrySimulator } from './utils/simulator';

const DEFAULT_BACKEND_URL = 'http://localhost:8000';
const POLL_INTERVAL_MS = 1500;

export default function App() {
  const simulatorRef = useRef<TelemetrySimulator | null>(null);
  if (!simulatorRef.current) {
    simulatorRef.current = new TelemetrySimulator();
  }

  // Pre-seed realistic calm history spaced 1 minute apart so the dashboard is rich immediately
  const initialSeedRef = useRef<TelemetryPayload[] | null>(null);
  if (!initialSeedRef.current) {
    initialSeedRef.current = simulatorRef.current.generateSeedHistory(20, SAVE_INTERVAL_MS);
  }

  const micMeterRef = useRef<LiveMicMeter | null>(null);
  if (!micMeterRef.current) {
    micMeterRef.current = new LiveMicMeter();
  }

  const [mode, setMode] = useState<DataSourceMode>('simulator');
  const [activeScenario, setActiveScenario] = useState<SoundClass>(() =>
    simulatorRef.current?.getScenario() ?? 'Traffic'
  );
  const [isPaused, setIsPaused] = useState(false);
  const [isMuted, setIsMuted] = useState(true);
  const [backendUrl, setBackendUrl] = useState(DEFAULT_BACKEND_URL);
  const [transport, setTransport] = useState<LiveTransport>('polling');
  const [liveStatus, setLiveStatus] = useState<ConnectionStatus>('offline');
  const [liveError, setLiveError] = useState<string | null>(null);
  const [reconnectToken, setReconnectToken] = useState(0);

  // Live Mic Test state
  const [micStatus, setMicStatus] = useState<MicStatus>('idle');
  const [micError, setMicError] = useState<string | null>(null);
  const [calibrationOffsetDb, setCalibrationOffsetDb] = useState(0);
  const [micInputPercent, setMicInputPercent] = useState(0);
  const [micRmsDb, setMicRmsDb] = useState<number | null>(null);
  const [micPeakDb, setMicPeakDb] = useState<number | null>(null);
  const calibrationRef = useRef(calibrationOffsetDb);
  calibrationRef.current = calibrationOffsetDb;
  const micClimateRef = useRef<{ temp: number; humidity: number }>({
    temp: initialSeedRef.current?.[initialSeedRef.current.length - 1]?.temp ?? 29.0,
    humidity: initialSeedRef.current?.[initialSeedRef.current.length - 1]?.humidity ?? 62,
  });
  const lastClimateStepRef = useRef<number>(0);

  // Live readings update every 1.5s for smooth gauge, probability, and DHT11 cards
  const [latest, setLatest] = useState<TelemetryPayload | null>(() => {
    const seed = initialSeedRef.current;
    return seed && seed.length > 0 ? seed[seed.length - 1] : null;
  });
  const [previous, setPrevious] = useState<TelemetryPayload | null>(() => {
    const seed = initialSeedRef.current;
    return seed && seed.length > 1 ? seed[seed.length - 2] : null;
  });

  // Saved logs & chart history retain exactly one entry per 1-minute timestamp bucket
  const [history, setHistory] = useState<TelemetryPayload[]>(() => initialSeedRef.current ?? []);
  const [eventLog, setEventLog] = useState<TelemetryPayload[]>(() =>
    [...(initialSeedRef.current ?? [])].reverse()
  );
  const [alerts, setAlerts] = useState<AlertRecord[]>([]);
  const [activeBanner, setActiveBanner] = useState<AlertRecord | null>(null);

  const latestRef = useRef<TelemetryPayload | null>(
    initialSeedRef.current && initialSeedRef.current.length > 0
      ? initialSeedRef.current[initialSeedRef.current.length - 1]
      : null
  );
  const lastSeenRawTimestampRef = useRef<string | null>(
    initialSeedRef.current?.[initialSeedRef.current.length - 1]?.timestamp ?? null
  );
  const lastAlertMinuteRef = useRef<string | null>(null);
  const isMutedRef = useRef(isMuted);
  isMutedRef.current = isMuted;

  const ingestReading = useCallback(
    (payload: TelemetryPayload, allowAlert = true, forceBanner = false) => {
      // Always advance live meter cards immediately
      setPrevious(latestRef.current);
      latestRef.current = payload;
      setLatest(payload);
      lastSeenRawTimestampRef.current = payload.timestamp;

      // Save one timestamped record per 1-minute bucket
      const minuteTs = floorToMinuteIso(payload.timestamp);
      const savedPayload: TelemetryPayload = {
        ...payload,
        timestamp: minuteTs,
      };

      setHistory((prev) => {
        if (prev.length > 0 && prev[prev.length - 1].timestamp === minuteTs) {
          const next = [...prev];
          next[next.length - 1] = savedPayload;
          return next;
        }
        return [...prev.slice(-119), savedPayload];
      });

      setEventLog((prev) => {
        if (prev.length > 0 && prev[0].timestamp === minuteTs) {
          const next = [...prev];
          next[0] = savedPayload;
          return next;
        }
        return [savedPayload, ...prev].slice(0, EVENT_LOG_LIMIT);
      });

      if (allowAlert && payload.db > DB_ALERT_THRESHOLD) {
        const { confidence } = getTopProbability(payload);
        const record: AlertRecord = {
          id: `${minuteTs}`,
          timestamp: minuteTs,
          db: payload.db,
          class: payload.class,
          confidence,
          temp: payload.temp,
          humidity: payload.humidity,
          latency_ms: payload.latency_ms,
        };

        const isNewAlertMinute = lastAlertMinuteRef.current !== minuteTs;
        setAlerts((prev) => {
          const existingIdx = prev.findIndex((item) => item.timestamp === minuteTs);
          if (existingIdx !== -1) {
            if (payload.db >= prev[existingIdx].db) {
              const next = [...prev];
              next[existingIdx] = record;
              return next;
            }
            return prev;
          }
          return [record, ...prev].slice(0, 100);
        });

        if (isNewAlertMinute || forceBanner) {
          lastAlertMinuteRef.current = minuteTs;
          setActiveBanner({
            ...record,
            id: `${minuteTs}-${Date.now()}`,
          });
          if (!isMutedRef.current) {
            playThresholdAlertSound();
          }
        }
      }
    },
    []
  );

  // Auto-dismiss alert banner after 8 seconds unless replaced by a newer spike
  useEffect(() => {
    if (!activeBanner) return;
    const timer = window.setTimeout(() => {
      setActiveBanner((current) => (current?.id === activeBanner.id ? null : current));
    }, 8000);
    return () => window.clearTimeout(timer);
  }, [activeBanner]);

  // Built-in Demo Simulator loop (every 1.5s)
  useEffect(() => {
    if (mode !== 'simulator' || isPaused) return;
    const interval = window.setInterval(() => {
      const sim = simulatorRef.current;
      if (!sim) return;
      const sample = sim.next();
      ingestReading(sample, true);
    }, POLL_INTERVAL_MS);

    return () => window.clearInterval(interval);
  }, [mode, isPaused, ingestReading]);

  // Live Backend Mode (HTTP Polling to /api/history + /api/latest, or WebSocket)
  useEffect(() => {
    if (mode !== 'live') {
      setLiveError(null);
      return;
    }

    const baseUrl = backendUrl.trim().replace(/\/+$/, '');
    if (!baseUrl) {
      setLiveStatus('offline');
      setLiveError('Enter a valid backend base URL (e.g., http://localhost:8000).');
      return;
    }

    let cancelled = false;
    let pollTimer: number | null = null;
    let ws: WebSocket | null = null;

    const loadInitialHistory = async () => {
      try {
        const res = await fetch(`${baseUrl}/api/history`, {
          method: 'GET',
          headers: { Accept: 'application/json' },
        });
        if (!res.ok) return;
        const json: unknown = await res.json();
        const items = Array.isArray(json)
          ? json
          : json && typeof json === 'object' && Array.isArray((json as Record<string, unknown>).history)
            ? ((json as Record<string, unknown>).history as unknown[])
            : [];

        const normalizedRaw = items
          .map(normalizePayload)
          .filter((item): item is TelemetryPayload => item !== null)
          .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));

        // Collapse initial history into one saved reading per minute bucket
        const byMinute = new Map<string, TelemetryPayload>();
        for (const item of normalizedRaw) {
          const minuteTs = floorToMinuteIso(item.timestamp);
          byMinute.set(minuteTs, { ...item, timestamp: minuteTs });
        }
        const normalized = Array.from(byMinute.values()).sort(
          (a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp)
        );

        if (!cancelled && normalized.length > 0) {
          setHistory(normalized.slice(-120));
          setEventLog([...normalized].reverse().slice(0, EVENT_LOG_LIMIT));
          const latestRaw = normalizedRaw[normalizedRaw.length - 1];
          latestRef.current = latestRaw;
          setLatest(latestRaw);
          setPrevious(normalizedRaw.length > 1 ? normalizedRaw[normalizedRaw.length - 2] : null);
          lastSeenRawTimestampRef.current = latestRaw.timestamp;
        }
      } catch {
        // Initial history is optional; primary connection status is driven by /api/latest or WebSocket
      }
    };

    if (transport === 'polling') {
      setLiveStatus('connecting');
      setLiveError(null);

      const pollLatest = async () => {
        try {
          const controller = new AbortController();
          const timeoutId = window.setTimeout(() => controller.abort(), 3000);
          const res = await fetch(`${baseUrl}/api/latest`, {
            method: 'GET',
            headers: { Accept: 'application/json' },
            signal: controller.signal,
          });
          window.clearTimeout(timeoutId);

          if (!res.ok) {
            throw new Error(`HTTP ${res.status}`);
          }
          const raw: unknown = await res.json();
          const parsed = normalizePayload(raw);
          if (!parsed) {
            throw new Error('Invalid JSON payload format');
          }

          if (!cancelled) {
            setLiveStatus('online');
            setLiveError(null);
            if (parsed.timestamp !== lastSeenRawTimestampRef.current) {
              ingestReading(parsed, true);
            }
          }
        } catch (err) {
          if (!cancelled) {
            setLiveStatus('offline');
            const detail = err instanceof Error ? err.message : 'Network error';
            setLiveError(
              `Unable to reach ${baseUrl}/api/latest (${detail}). Ensure the backend server is running with CORS enabled.`
            );
          }
        }
      };

      void loadInitialHistory().then(() => {
        if (!cancelled) void pollLatest();
      });
      pollTimer = window.setInterval(() => {
        if (!cancelled) void pollLatest();
      }, POLL_INTERVAL_MS);
    } else {
      setLiveStatus('connecting');
      setLiveError(null);
      void loadInitialHistory();

      try {
        const wsUrl = baseUrl.replace(/^http/i, 'ws') + '/ws';
        ws = new WebSocket(wsUrl);

        ws.onopen = () => {
          if (!cancelled) {
            setLiveStatus('online');
            setLiveError(null);
          }
        };

        ws.onmessage = (event) => {
          if (cancelled) return;
          try {
            const raw: unknown = JSON.parse(event.data);
            const parsed = normalizePayload(raw);
            if (parsed) {
              ingestReading(parsed, true);
            }
          } catch {
            // Ignore malformed WebSocket frames
          }
        };

        ws.onerror = () => {
          if (!cancelled) {
            setLiveStatus('offline');
            setLiveError(
              `WebSocket connection failed at ${wsUrl}. Verify the backend server is running or switch to HTTP Polling.`
            );
          }
        };

        ws.onclose = () => {
          if (!cancelled) {
            setLiveStatus((prev) => (prev === 'online' ? 'offline' : prev));
          }
        };
      } catch {
        setLiveStatus('offline');
        setLiveError('Invalid WebSocket URL.');
      }
    }

    return () => {
      cancelled = true;
      if (pollTimer !== null) window.clearInterval(pollTimer);
      if (ws) ws.close();
    };
  }, [mode, backendUrl, transport, reconnectToken, ingestReading]);

  const stopMicStream = useCallback(() => {
    micMeterRef.current?.stop();
    setMicStatus((prev) => (prev === 'error' ? prev : 'idle'));
    setMicInputPercent(0);
    setMicRmsDb(null);
    setMicPeakDb(null);
  }, []);

  const startMicStream = useCallback(async () => {
    if (!micMeterRef.current) return;
    unlockAlertAudio();
    setMicStatus('requesting');
    setMicError(null);

    try {
      await micMeterRef.current.start();
      setMicStatus('active');
    } catch (err) {
      micMeterRef.current.stop();
      setMicStatus('error');
      const message =
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'Microphone permission was denied. Allow mic access in your browser address bar and try again.'
          : err instanceof Error && err.name === 'NotFoundError'
            ? 'No microphone input device was detected on this system.'
            : err instanceof Error
              ? err.message
              : 'Unable to access microphone.';
      setMicError(message);
    }
  }, []);

  // Poll Web Audio API analyser while Live Mic Test mode is active
  useEffect(() => {
    if (mode !== 'mic' || micStatus !== 'active') return;

    const timer = window.setInterval(() => {
      const meter = micMeterRef.current;
      const sim = simulatorRef.current;
      if (!meter || !sim) return;

      const sample = meter.readSample(calibrationRef.current);
      if (!sample) return;

      setMicInputPercent(sample.inputPercent);
      setMicRmsDb(sample.rmsDb);
      setMicPeakDb(sample.peakDb);

      // Advance DHT11 micro-climate slowly (~every 1.5s) around 29.0°C / 62% RH
      const nowMs = Date.now();
      if (nowMs - lastClimateStepRef.current >= POLL_INTERVAL_MS) {
        lastClimateStepRef.current = nowMs;
        micClimateRef.current = sim.advanceClimate();
      }

      const payload: TelemetryPayload = {
        timestamp: new Date().toISOString(),
        db: sample.db,
        class: sample.soundClass,
        probabilities: sample.probabilities,
        temp: micClimateRef.current.temp,
        humidity: micClimateRef.current.humidity,
        latency_ms: sample.latencyMs,
      };
      ingestReading(payload, true, false);
    }, 120);

    return () => window.clearInterval(timer);
  }, [mode, micStatus, ingestReading]);

  // Cleanly release microphone whenever leaving mic mode or unmounting
  useEffect(() => {
    if (mode !== 'mic') {
      stopMicStream();
      setMicError(null);
    }
  }, [mode, stopMicStream]);

  useEffect(() => {
    return () => {
      micMeterRef.current?.stop();
    };
  }, []);

  const handleToggleMute = () => {
    setIsMuted((prev) => {
      const nextMuted = !prev;
      if (!nextMuted) {
        unlockAlertAudio();
      }
      return nextMuted;
    });
  };

  const handleSwitchMode = (nextMode: DataSourceMode) => {
    if (nextMode === mode) return;
    if (mode === 'mic' && nextMode !== 'mic') {
      stopMicStream();
    }
    setMode(nextMode);
    if (nextMode === 'simulator') {
      setIsPaused(false);
      setLiveError(null);
    } else if (nextMode === 'live') {
      setLiveStatus('connecting');
    } else {
      setLiveError(null);
      setMicError(null);
    }
  };

  const handleSelectScenario = (scenario: SoundClass) => {
    const sim = simulatorRef.current;
    if (!sim) return;
    unlockAlertAudio();
    setActiveScenario(scenario);
    const sample = sim.setScenario(scenario);
    const isAlertScenario = scenario === 'Horns' || scenario === 'Construction';
    ingestReading(sample, true, isAlertScenario);
  };

  const handleExportCsv = () => {
    if (eventLog.length === 0) return;
    exportTelemetryToCsv(eventLog);
  };

  const sessionStats = useMemo(() => {
    if (eventLog.length === 0 && !latest) {
      return { tempMin: null, tempMax: null, humMin: null, humMax: null };
    }
    let tempMin = Infinity;
    let tempMax = -Infinity;
    let humMin = Infinity;
    let humMax = -Infinity;

    for (const item of eventLog) {
      if (item.temp < tempMin) tempMin = item.temp;
      if (item.temp > tempMax) tempMax = item.temp;
      if (item.humidity < humMin) humMin = item.humidity;
      if (item.humidity > humMax) humMax = item.humidity;
    }
    if (latest) {
      if (latest.temp < tempMin) tempMin = latest.temp;
      if (latest.temp > tempMax) tempMax = latest.temp;
      if (latest.humidity < humMin) humMin = latest.humidity;
      if (latest.humidity > humMax) humMax = latest.humidity;
    }

    return {
      tempMin: Number.isFinite(tempMin) ? tempMin : null,
      tempMax: Number.isFinite(tempMax) ? tempMax : null,
      humMin: Number.isFinite(humMin) ? humMin : null,
      humMax: Number.isFinite(humMax) ? humMax : null,
    };
  }, [eventLog, latest]);

  const connectionStatus: ConnectionStatus =
    mode === 'simulator'
      ? 'simulated'
      : mode === 'mic'
        ? micStatus === 'active'
          ? 'mic-active'
          : micStatus === 'requesting'
            ? 'connecting'
            : 'offline'
        : liveStatus;

  const statusMeta =
    connectionStatus === 'online'
      ? { label: 'Online', color: 'text-emerald-400', dot: 'bg-emerald-400' }
      : connectionStatus === 'mic-active'
        ? { label: 'Mic Live', color: 'text-emerald-400', dot: 'bg-emerald-400' }
        : connectionStatus === 'simulated'
          ? { label: 'Simulated Mode', color: 'text-cyan-400', dot: 'bg-cyan-400' }
          : connectionStatus === 'connecting'
            ? { label: 'Connecting', color: 'text-amber-400', dot: 'bg-amber-400' }
            : {
                label: mode === 'mic' ? 'Mic Standby' : 'Offline',
                color: mode === 'mic' ? 'text-slate-400' : 'text-red-400',
                dot: mode === 'mic' ? 'bg-slate-400' : 'bg-red-400',
              };

  return (
    <div className="min-h-screen bg-[#070B14] text-slate-100">
      {/* Dismissible High-Visibility Threshold Alert Banner (>85 dB) */}
      {activeBanner && (
        <AlertBanner
          alert={activeBanner}
          isMuted={isMuted}
          onToggleMute={handleToggleMute}
          onDismiss={() => setActiveBanner(null)}
        />
      )}

      {/* Top Status Bar */}
      <header className="sticky top-0 z-30 border-b border-[#1C2740] bg-[#070B14]/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-4 px-4 py-3 sm:px-6 lg:px-8">
          {/* Brand + Live Node Status */}
          <div className="flex items-center gap-4 min-w-0">
            <a
              href="#top"
              className="flex items-center gap-2.5 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 rounded-md"
            >
              <Activity className="h-5 w-5 text-cyan-400" aria-hidden="true" />
              <span className="text-[17px] font-semibold tracking-tight text-slate-50">
                Edge-AI Acoustic Monitor
              </span>
            </a>

            <span
              className={`hidden sm:inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${statusMeta.color}`}
              aria-live="polite"
            >
              <span className={`h-2 w-2 rounded-full ${statusMeta.dot}`} aria-hidden="true" />
              {statusMeta.label}
            </span>
          </div>

          {/* Primary Controls */}
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {/* Data Source Toggle */}
            <div
              role="tablist"
              aria-label="Telemetry data source"
              className="inline-flex items-center rounded-lg border border-[#1C2740] bg-[#0E1525] p-0.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'simulator'}
                onClick={() => handleSwitchMode('simulator')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  mode === 'simulator'
                    ? 'bg-cyan-500/20 text-cyan-200'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Demo Simulator
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'live'}
                onClick={() => handleSwitchMode('live')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  mode === 'live'
                    ? 'bg-emerald-500/20 text-emerald-200'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Live Backend
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'mic'}
                onClick={() => handleSwitchMode('mic')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  mode === 'mic'
                    ? 'bg-amber-500/20 text-amber-200'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Live Mic Test
              </button>
            </div>

            {/* Alert Audio Mute Toggle */}
            <button
              type="button"
              onClick={handleToggleMute}
              aria-pressed={!isMuted}
              title={isMuted ? 'Enable alert sound for >85 dB events' : 'Mute alert sound'}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                isMuted
                  ? 'border-[#1C2740] bg-[#0E1525] text-slate-300 hover:text-slate-100'
                  : 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25'
              }`}
            >
              {isMuted ? (
                <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span className="hidden sm:inline">{isMuted ? 'Alert Muted' : 'Alert Sound'}</span>
            </button>

            {/* CSV Export */}
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={eventLog.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 whitespace-nowrap shrink-0 transition-colors hover:bg-cyan-400 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Export CSV
            </button>
          </div>
        </div>
      </header>

      {/* Main Dashboard Workspace */}
      <main
        id="top"
        className="mx-auto flex max-w-[1440px] flex-col gap-5 px-4 py-5 sm:px-6 lg:px-8"
      >
        {/* Project Context & Presentation Toolbar */}
        <div className="flex flex-col gap-3 border-b border-[#1C2740]/80 pb-4 md:flex-row md:items-center md:justify-between">
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-slate-50 text-balance">
              Edge-AI Powered Acoustic Anomaly Detection &amp; Environmental Monitoring
            </h1>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-400">
              <span>ESP32 + TinyML + MQTT</span>
              <span aria-hidden="true">·</span>
              <span className={`sm:hidden ${statusMeta.color}`}>{statusMeta.label}</span>
              <span className="sm:hidden" aria-hidden="true">·</span>
              <span>
                Last reading{' '}
                <span className="font-mono tabular-nums text-slate-200">
                  {latest ? formatTimeShort(latest.timestamp) : '--:--'}
                </span>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Minutes logged{' '}
                <span className="font-mono tabular-nums text-slate-200">
                  {eventLog.length}
                </span>
              </span>
            </div>
          </div>

          {mode === 'simulator' && (
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setIsPaused((p) => !p)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#1C2740] bg-[#0E1525] px-3 py-1.5 text-xs font-medium text-slate-200 whitespace-nowrap hover:bg-[#162036] transition-colors cursor-pointer"
              >
                {isPaused ? (
                  <>
                    <Play className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                    Resume Stream
                  </>
                ) : (
                  <>
                    <Pause className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                    Pause Stream
                  </>
                )}
              </button>
            </div>
          )}
        </div>

        {/* Mode-specific Control Strips */}
        {mode === 'simulator' && (
          <ScenarioStrip
            activeScenario={activeScenario}
            onSelectScenario={handleSelectScenario}
            isPaused={isPaused}
          />
        )}

        {mode === 'live' && (
          <LiveConnectionBar
            backendUrl={backendUrl}
            onBackendUrlChange={setBackendUrl}
            transport={transport}
            onTransportChange={setTransport}
            status={liveStatus}
            errorMessage={liveError}
            onReconnect={() => setReconnectToken((t) => t + 1)}
            onSwitchToDemo={() => handleSwitchMode('simulator')}
          />
        )}

        {mode === 'mic' && (
          <LiveMicBar
            status={micStatus}
            errorMessage={micError}
            calibrationOffsetDb={calibrationOffsetDb}
            onCalibrationChange={setCalibrationOffsetDb}
            inputPercent={micInputPercent}
            rmsDb={micRmsDb}
            peakDb={micPeakDb}
            onStart={() => void startMicStream()}
            onStop={stopMicStream}
            onSwitchToDemo={() => handleSwitchMode('simulator')}
          />
        )}

        {/* Row 1: Live Gauge + Classification Probabilities + DHT11 Micro-Climate */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-stretch">
          <div className="lg:col-span-5">
            <NoiseGauge latest={latest} />
          </div>
          <div className="lg:col-span-4">
            <ConfidenceBars latest={latest} />
          </div>
          <div className="lg:col-span-3">
            <ClimateCards
              latest={latest}
              previous={previous}
              history={history}
              tempMin={sessionStats.tempMin}
              tempMax={sessionStats.tempMax}
              humMin={sessionStats.humMin}
              humMax={sessionStats.humMax}
            />
          </div>
        </div>

        {/* Row 2: Historical Dual-Axis Trend Chart + Alert History Log Panel */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-stretch">
          <div className="lg:col-span-8">
            <TrendChart history={history} />
          </div>
          <div className="lg:col-span-4">
            <AlertHistoryPanel
              alerts={alerts}
              onClear={() => {
                setAlerts([]);
                setActiveBanner(null);
              }}
            />
          </div>
        </div>

        {/* Row 3: Filterable Recent Events Table */}
        <EventsLogTable events={eventLog} />

        {/* Quiet Footer */}
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[#1C2740]/70 py-4 text-xs text-slate-500">
          <span>
            Edge-AI Acoustic Anomaly Detection &amp; Environmental Monitoring
          </span>
          <span className="font-mono">
            Log interval 1 min · Live refresh 1.5 s · Threshold 85.0 dB
          </span>
        </footer>
      </main>
    </div>
  );
}
