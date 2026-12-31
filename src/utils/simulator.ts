import {
  CLASS_DB_RANGES,
  DB_MAX,
  DB_MIN,
  SOUND_CLASSES,
  SoundClass,
  SoundProbabilities,
  TelemetryPayload,
} from '../types/telemetry';

interface SimulatorState {
  lockedScenario: SoundClass;
  lastDb: number;
  targetDb: number;
  tempFloat: number;
  humidityFloat: number;
  driftDirection: 1 | -1;
}

const CLASS_BASE_LATENCY: Record<SoundClass, number> = {
  Ambient: 36,
  Traffic: 42,
  Horns: 48,
  Construction: 52,
};

// Neighboring class spillover weights for realistic softmax probability distributions
const SPILLOVER_WEIGHTS: Record<SoundClass, Record<SoundClass, number>> = {
  Ambient: { Ambient: 0, Traffic: 0.65, Horns: 0.15, Construction: 0.2 },
  Traffic: { Ambient: 0.42, Traffic: 0, Horns: 0.34, Construction: 0.24 },
  Horns: { Ambient: 0.08, Traffic: 0.56, Horns: 0, Construction: 0.36 },
  Construction: { Ambient: 0.06, Traffic: 0.46, Horns: 0.48, Construction: 0 },
};

function randomBetween(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export function buildCorrelatedProbabilities(
  dominant: SoundClass,
  confidenceOverride?: number
): SoundProbabilities {
  // Dominant class stays strictly realistic: 75% to 92%
  const dominantProb =
    confidenceOverride !== undefined
      ? clamp(confidenceOverride, 0.75, 0.92)
      : randomBetween(0.75, 0.92);

  const remaining = Math.max(0.08, 1 - dominantProb);
  const weights = SPILLOVER_WEIGHTS[dominant];
  const nonDominant = SOUND_CLASSES.filter((c) => c !== dominant);

  const jittered = nonDominant.map((cls) => ({
    cls,
    weight: Math.max(0.02, weights[cls] * randomBetween(0.8, 1.2)),
  }));
  const weightSum = jittered.reduce((sum, item) => sum + item.weight, 0) || 1;

  const probs: SoundProbabilities = {
    Traffic: 0,
    Horns: 0,
    Construction: 0,
    Ambient: 0,
  };

  let allocated = 0;
  jittered.forEach((item, index) => {
    if (index === jittered.length - 1) {
      probs[item.cls] = Math.max(0.01, Math.round((remaining - allocated) * 100) / 100);
    } else {
      const share = Math.max(0.01, Math.round((item.weight / weightSum) * remaining * 100) / 100);
      probs[item.cls] = share;
      allocated += share;
    }
  });

  // Guarantee exact sum of 1.00
  const othersTotal = nonDominant.reduce((sum, cls) => sum + probs[cls], 0);
  probs[dominant] = Math.round((1 - othersTotal) * 100) / 100;

  return probs;
}

export class TelemetrySimulator {
  private state: SimulatorState;

  constructor() {
    this.state = {
      lockedScenario: 'Traffic',
      lastDb: 68.5,
      targetDb: 71.0,
      tempFloat: 29.0,
      humidityFloat: 62.0,
      driftDirection: 1,
    };
  }

  public getScenario(): SoundClass {
    return this.state.lockedScenario;
  }

  /**
   * Lock the simulator onto a specific scenario until changed manually.
   * For alert scenarios (>85 dB), returns an immediate spike reading inside the band
   * so presenters trigger alerts instantaneously on command.
   */
  public setScenario(scenario: SoundClass): TelemetryPayload {
    this.state.lockedScenario = scenario;
    const range = CLASS_DB_RANGES[scenario];

    if (scenario === 'Horns') {
      this.state.lastDb = round1(randomBetween(87.6, 92.4));
      this.state.targetDb = round1(randomBetween(86.0, 94.0));
      this.state.driftDirection = -1;
    } else if (scenario === 'Construction') {
      this.state.lastDb = round1(randomBetween(88.8, 94.6));
      this.state.targetDb = round1(randomBetween(87.0, 96.5));
      this.state.driftDirection = 1;
    } else if (scenario === 'Ambient') {
      this.state.lastDb = round1(randomBetween(45.5, 50.5));
      this.state.targetDb = round1(randomBetween(range.min + 1, range.max - 1));
      this.state.driftDirection = Math.random() > 0.5 ? 1 : -1;
    } else {
      // Traffic
      this.state.lastDb = round1(randomBetween(67.0, 72.5));
      this.state.targetDb = round1(randomBetween(range.min + 1.5, range.max - 1.5));
      this.state.driftDirection = Math.random() > 0.5 ? 1 : -1;
    }

    return this.emit(scenario, this.state.lastDb, undefined, randomBetween(0.81, 0.91));
  }

  /**
   * Gently advance DHT11 temperature (±0.1°C around 29.0°C) and humidity (±0.5% RH around 62%).
   * Reused by Live Mic Test mode so environmental cards keep realistic slow drift.
   */
  public advanceClimate(): { temp: number; humidity: number } {
    const tempPull = (29.0 - this.state.tempFloat) * 0.04;
    const tempDelta = clamp(randomBetween(-0.1, 0.1) + tempPull, -0.1, 0.1);
    this.state.tempFloat = clamp(this.state.tempFloat + tempDelta, 27.5, 30.8);

    const humPull = (62.0 - this.state.humidityFloat) * 0.04;
    const humDelta = clamp(randomBetween(-0.5, 0.5) + humPull, -0.5, 0.5);
    this.state.humidityFloat = clamp(this.state.humidityFloat + humDelta, 56.0, 68.0);

    return {
      temp: round1(this.state.tempFloat),
      humidity: Math.round(this.state.humidityFloat),
    };
  }

  public next(timestampOverride?: string): TelemetryPayload {
    const scenario = this.state.lockedScenario;
    const range = CLASS_DB_RANGES[scenario];

    // Smooth bounded step between 1.5 and 3.0 dB per update
    const stepMag = randomBetween(1.5, 3.0);

    // Flip direction softly when approaching band edges or after reaching drifting target
    if (this.state.lastDb <= range.min + 1.8) {
      this.state.driftDirection = 1;
      this.state.targetDb = randomBetween(range.min + 3.5, range.max - 1.0);
    } else if (this.state.lastDb >= range.max - 1.8) {
      this.state.driftDirection = -1;
      this.state.targetDb = randomBetween(range.min + 1.0, range.max - 3.5);
    } else if (Math.abs(this.state.targetDb - this.state.lastDb) <= 2.2) {
      this.state.driftDirection = this.state.driftDirection === 1 ? -1 : 1;
      this.state.targetDb =
        this.state.driftDirection === 1
          ? randomBetween(this.state.lastDb + 2.5, range.max)
          : randomBetween(range.min, this.state.lastDb - 2.5);
    }

    const rawNext = this.state.lastDb + this.state.driftDirection * stepMag;
    const nextDb = round1(clamp(rawNext, Math.max(DB_MIN, range.min), Math.min(DB_MAX, range.max)));
    this.state.lastDb = nextDb;

    // Confidence scales realistically when dB sits squarely inside its class band
    const mid = (range.min + range.max) / 2;
    const halfSpan = Math.max(1, (range.max - range.min) / 2);
    const centrality = 1 - Math.min(1, Math.abs(nextDb - mid) / halfSpan);
    const confidence = clamp(0.76 + centrality * 0.13 + randomBetween(-0.02, 0.03), 0.75, 0.92);

    return this.emit(scenario, nextDb, timestampOverride, confidence);
  }

  private emit(
    cls: SoundClass,
    db: number,
    timestampOverride: string | undefined,
    confidence: number
  ): TelemetryPayload {
    const { temp, humidity } = this.advanceClimate();
    const latency = Math.round(CLASS_BASE_LATENCY[cls] + randomBetween(-4, 6));

    return {
      timestamp: timestampOverride ?? new Date().toISOString(),
      db,
      class: cls,
      probabilities: buildCorrelatedProbabilities(cls, confidence),
      temp,
      humidity,
      latency_ms: Math.max(26, latency),
    };
  }

  /**
   * Generate calm 1-minute-spaced history transitioning naturally between Ambient and Traffic,
   * ending firmly in Steady Traffic so the presentation opens smoothly without arrival alerts.
   */
  public generateSeedHistory(count = 20, intervalMs = 60_000): TelemetryPayload[] {
    const base = new Date();
    base.setSeconds(0, 0);
    const nowMs = base.getTime();
    const history: TelemetryPayload[] = [];

    // First ~9 minutes Ambient, then remaining minutes Steady Traffic
    this.state.lockedScenario = 'Ambient';
    this.state.lastDb = 46.5;
    this.state.targetDb = 50.0;
    this.state.driftDirection = 1;

    for (let i = count - 1; i >= 0; i -= 1) {
      const idx = count - 1 - i;
      if (idx === Math.floor(count * 0.45)) {
        this.state.lockedScenario = 'Traffic';
        this.state.lastDb = 66.2;
        this.state.targetDb = 72.5;
        this.state.driftDirection = 1;
      }
      const ts = new Date(nowMs - i * intervalMs).toISOString();
      history.push(this.next(ts));
    }

    // Leave simulator locked on Steady Traffic
    this.state.lockedScenario = 'Traffic';
    return history;
  }
}
