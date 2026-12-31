let audioCtx: AudioContext | null = null;
let lastBeepAt = 0;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  return audioCtx;
}

export function unlockAlertAudio(): void {
  const ctx = getAudioContext();
  if (ctx && ctx.state === 'suspended') {
    ctx.resume().catch(() => {
      // Ignore autoplay restriction errors until user interacts again
    });
  }
}

export function playThresholdAlertSound(): void {
  const nowMs = Date.now();
  // Throttle repeated alarms so continuous >85 dB events beep cleanly at most once per 3 seconds
  if (nowMs - lastBeepAt < 3000) return;

  const ctx = getAudioContext();
  if (!ctx || ctx.state !== 'running') return;

  lastBeepAt = nowMs;
  const start = ctx.currentTime;

  const tones = [
    { freq: 880, offset: 0, duration: 0.14 },
    { freq: 1174.66, offset: 0.17, duration: 0.18 },
  ];

  for (const tone of tones) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(tone.freq, start + tone.offset);

    gain.gain.setValueAtTime(0.0001, start + tone.offset);
    gain.gain.exponentialRampToValueAtTime(0.11, start + tone.offset + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + tone.offset + tone.duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start + tone.offset);
    osc.stop(start + tone.offset + tone.duration + 0.02);
  }
}
