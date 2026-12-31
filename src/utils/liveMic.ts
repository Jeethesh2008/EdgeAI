import { DB_MAX, DB_MIN, SoundClass } from '../types/telemetry';
import { buildCorrelatedProbabilities } from './simulator';

export interface MicSample {
  db: number;
  rmsDb: number;
  peakDb: number;
  inputPercent: number;
  soundClass: SoundClass;
  probabilities: Record<SoundClass, number>;
  latencyMs: number;
}

export class LiveMicMeter {
  private audioCtx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private analyser: AnalyserNode | null = null;
  private timeBuffer: Float32Array<ArrayBuffer> | null = null;
  private smoothedDb = 44;
  private peakHoldDb = 44;
  private peakHoldUntil = 0;

  public async start(): Promise<void> {
    if (this.stream) return;

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('Microphone API is unavailable in this browser or context.');
    }

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });
    } catch {
      // Fallback for devices rejecting raw constraints
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    }

    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) {
      this.stop();
      throw new Error('Web Audio API is not supported in this browser.');
    }

    this.audioCtx = new Ctx();
    if (this.audioCtx.state === 'suspended') {
      await this.audioCtx.resume();
    }

    this.source = this.audioCtx.createMediaStreamSource(this.stream);
    this.analyser = this.audioCtx.createAnalyser();
    this.analyser.fftSize = 2048;
    this.analyser.smoothingTimeConstant = 0.25;
    this.source.connect(this.analyser);
    this.timeBuffer = new Float32Array(new ArrayBuffer(this.analyser.fftSize * 4));
    this.smoothedDb = 44;
    this.peakHoldDb = 44;
    this.peakHoldUntil = 0;
  }

  public stop(): void {
    if (this.source) {
      try {
        this.source.disconnect();
      } catch {
        // ignore disconnect errors
      }
      this.source = null;
    }

    if (this.analyser) {
      try {
        this.analyser.disconnect();
      } catch {
        // ignore disconnect errors
      }
      this.analyser = null;
    }

    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }

    if (this.audioCtx) {
      this.audioCtx.close().catch(() => {
        // ignore close errors
      });
      this.audioCtx = null;
    }

    this.timeBuffer = null;
  }

  public readSample(calibrationOffsetDb: number): MicSample | null {
    if (!this.analyser || !this.timeBuffer) return null;

    const startPerf = performance.now();
    this.analyser.getFloatTimeDomainData(this.timeBuffer);

    let sumSquares = 0;
    let maxAbs = 0;
    const buf = this.timeBuffer;
    for (let i = 0; i < buf.length; i += 1) {
      const sample = buf[i];
      sumSquares += sample * sample;
      const absVal = Math.abs(sample);
      if (absVal > maxAbs) maxAbs = absVal;
    }

    const rms = Math.sqrt(sumSquares / buf.length);
    const rmsDbfs = 20 * Math.log10(Math.max(rms, 0.0001));
    const peakDbfs = 20 * Math.log10(Math.max(maxAbs, 0.0001));

    // Balanced baseline calibration: quiet room (~-50 dBFS) -> ~48 dB, speech -> ~68-76 dB, clap/loud -> >85 dB
    const baseOffset = 98 + calibrationOffsetDb;
    const instantRmsDb = Math.min(DB_MAX, Math.max(DB_MIN, rmsDbfs + baseOffset));
    const instantPeakDb = Math.min(DB_MAX, Math.max(DB_MIN, peakDbfs + baseOffset - 4));

    const nowMs = Date.now();
    // Fast attack for claps, smooth release for readability
    const combinedTarget = Math.max(instantRmsDb, instantPeakDb * 0.94);
    const alpha = combinedTarget > this.smoothedDb ? 0.52 : 0.16;
    this.smoothedDb = this.smoothedDb + (combinedTarget - this.smoothedDb) * alpha;

    if (combinedTarget >= this.peakHoldDb || nowMs > this.peakHoldUntil) {
      this.peakHoldDb = combinedTarget;
      this.peakHoldUntil = nowMs + 480;
    }

    const measuredDb = Math.round(
      Math.min(DB_MAX, Math.max(DB_MIN, Math.max(this.smoothedDb, this.peakHoldDb * 0.95))) * 10
    ) / 10;

    // Crest factor distinguishes sharp claps/horns from continuous noise
    const crestFactor = rms > 0.0001 ? maxAbs / rms : 1;

    let soundClass: SoundClass = 'Ambient';
    let confidence = 0.84;

    if (measuredDb < 58) {
      soundClass = 'Ambient';
      confidence = Math.min(0.92, Math.max(0.75, 0.82 + (58 - measuredDb) * 0.006));
    } else if (measuredDb <= 80) {
      soundClass = 'Traffic';
      const distFromMid = Math.abs(measuredDb - 69) / 11;
      confidence = Math.min(0.91, Math.max(0.75, 0.88 - distFromMid * 0.11));
    } else if (crestFactor > 2.6 || instantPeakDb - instantRmsDb > 8) {
      // Sharp transient spikes (hand claps, sudden bangs, horn bursts)
      soundClass = 'Horns';
      confidence = Math.min(0.92, Math.max(0.77, 0.82 + (measuredDb - 80) * 0.005));
    } else {
      // Sustained loud energy (music, drilling, continuous engine/machinery)
      soundClass = 'Construction';
      confidence = Math.min(0.92, Math.max(0.76, 0.8 + (measuredDb - 80) * 0.006));
    }

    const inputPercent = Math.min(100, Math.max(0, ((measuredDb - DB_MIN) / (DB_MAX - DB_MIN)) * 100));
    const latencyMs = Math.max(12, Math.round(performance.now() - startPerf + 18));

    return {
      db: measuredDb,
      rmsDb: Math.round(instantRmsDb * 10) / 10,
      peakDb: Math.round(this.peakHoldDb * 10) / 10,
      inputPercent,
      soundClass,
      probabilities: buildCorrelatedProbabilities(soundClass, confidence),
      latencyMs,
    };
  }
}
