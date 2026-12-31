export type SoundClass = 'Traffic' | 'Horns' | 'Construction' | 'Ambient';

export const SOUND_CLASSES: SoundClass[] = [
  'Traffic',
  'Horns',
  'Construction',
  'Ambient',
];

export type SoundProbabilities = Record<SoundClass, number>;

export interface TelemetryPayload {
  timestamp: string;
  db: number;
  class: SoundClass;
  probabilities: SoundProbabilities;
  temp: number;
  humidity: number;
  latency_ms: number;
}

export interface AlertRecord {
  id: string;
  timestamp: string;
  db: number;
  class: SoundClass;
  confidence: number;
  temp: number;
  humidity: number;
  latency_ms: number;
}

export type DataSourceMode = 'simulator' | 'live' | 'mic';
export type ConnectionStatus = 'simulated' | 'online' | 'connecting' | 'offline' | 'mic-active';
export type LiveTransport = 'polling' | 'websocket';
export type MicStatus = 'idle' | 'requesting' | 'active' | 'error';

export const CLASS_DB_RANGES: Record<SoundClass, { min: number; max: number }> = {
  Ambient: { min: 40, max: 55 },
  Traffic: { min: 62, max: 78 },
  Horns: { min: 82, max: 95 },
  Construction: { min: 84, max: 98 },
};

export const DB_MIN = 30;
export const DB_MAX = 120;
export const DB_MODERATE_THRESHOLD = 65;
export const DB_ALERT_THRESHOLD = 85;
export const CHART_HISTORY_LIMIT = 30;
export const EVENT_LOG_LIMIT = 250;
export const SAVE_INTERVAL_MS = 60_000;

export type SeverityLevel = 'nominal' | 'elevated' | 'critical';

export function getSeverity(db: number): SeverityLevel {
  if (db > DB_ALERT_THRESHOLD) return 'critical';
  if (db >= DB_MODERATE_THRESHOLD) return 'elevated';
  return 'nominal';
}

export function getSeverityLabel(db: number): string {
  if (db > DB_ALERT_THRESHOLD) return 'Critical';
  if (db >= DB_MODERATE_THRESHOLD) return 'Elevated';
  return 'Normal';
}

export function getTopProbability(payload: TelemetryPayload): {
  soundClass: SoundClass;
  confidence: number;
} {
  let bestClass: SoundClass = payload.class;
  let bestProb = payload.probabilities[payload.class] ?? 0;

  for (const cls of SOUND_CLASSES) {
    const val = payload.probabilities[cls] ?? 0;
    if (val > bestProb) {
      bestProb = val;
      bestClass = cls;
    }
  }

  return { soundClass: bestClass, confidence: Math.round(bestProb * 1000) / 10 };
}

export function normalizePayload(raw: unknown): TelemetryPayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  const db = Number(obj.db);
  const temp = Number(obj.temp);
  const humidity = Number(obj.humidity);
  const latency = Number(obj.latency_ms);

  if (!Number.isFinite(db) || !Number.isFinite(temp) || !Number.isFinite(humidity)) {
    return null;
  }

  const timestamp =
    typeof obj.timestamp === 'string' && !Number.isNaN(Date.parse(obj.timestamp))
      ? obj.timestamp
      : new Date().toISOString();

  const rawProbs =
    obj.probabilities && typeof obj.probabilities === 'object'
      ? (obj.probabilities as Record<string, unknown>)
      : {};

  const probabilities: SoundProbabilities = {
    Traffic: clampNum(Number(rawProbs.Traffic ?? 0), 0, 1),
    Horns: clampNum(Number(rawProbs.Horns ?? 0), 0, 1),
    Construction: clampNum(Number(rawProbs.Construction ?? 0), 0, 1),
    Ambient: clampNum(Number(rawProbs.Ambient ?? 0), 0, 1),
  };

  const sum =
    probabilities.Traffic +
    probabilities.Horns +
    probabilities.Construction +
    probabilities.Ambient;

  if (sum <= 0) {
    const fallbackClass = isSoundClass(obj.class) ? obj.class : 'Ambient';
    probabilities[fallbackClass] = 1;
  }

  let predictedClass: SoundClass = isSoundClass(obj.class) ? obj.class : 'Ambient';
  if (!isSoundClass(obj.class)) {
    let maxVal = -1;
    for (const cls of SOUND_CLASSES) {
      if (probabilities[cls] > maxVal) {
        maxVal = probabilities[cls];
        predictedClass = cls;
      }
    }
  }

  return {
    timestamp,
    db: round1(clampNum(db, DB_MIN, DB_MAX)),
    class: predictedClass,
    probabilities,
    temp: round1(temp),
    humidity: Math.round(clampNum(humidity, 0, 100)),
    latency_ms: Math.max(1, Math.round(Number.isFinite(latency) ? latency : 42)),
  };
}

function isSoundClass(value: unknown): value is SoundClass {
  return (
    value === 'Traffic' ||
    value === 'Horns' ||
    value === 'Construction' ||
    value === 'Ambient'
  );
}

function clampNum(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export function floorToMinuteIso(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    const fallback = new Date();
    fallback.setSeconds(0, 0);
    return fallback.toISOString();
  }
  date.setSeconds(0, 0);
  return date.toISOString();
}

export function formatTimeShort(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '--:--';
  return date.toLocaleTimeString('en-GB', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('en-GB', {
    hour12: false,
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function escapeCsvCell(value: string | number): string {
  const str = String(value);
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportTelemetryToCsv(events: TelemetryPayload[]): void {
  const headers = [
    'Timestamp',
    'Sound Class',
    'Confidence (%)',
    'dB Level',
    'Temp (C)',
    'Humidity (%)',
    'Latency (ms)',
    'Alert Status',
    'Traffic Prob',
    'Horns Prob',
    'Construction Prob',
    'Ambient Prob',
  ];

  const rows = events.map((ev) => {
    const { confidence } = getTopProbability(ev);
    const status = getSeverityLabel(ev.db);
    return [
      floorToMinuteIso(ev.timestamp),
      ev.class,
      confidence.toFixed(1),
      ev.db.toFixed(1),
      ev.temp.toFixed(1),
      ev.humidity,
      ev.latency_ms,
      status,
      ev.probabilities.Traffic.toFixed(3),
      ev.probabilities.Horns.toFixed(3),
      ev.probabilities.Construction.toFixed(3),
      ev.probabilities.Ambient.toFixed(3),
    ]
      .map(escapeCsvCell)
      .join(',');
  });

  const csvContent = [headers.join(','), ...rows].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  link.href = url;
  link.download = `acoustic-telemetry-${stamp}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
