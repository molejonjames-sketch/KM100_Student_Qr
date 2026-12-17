export type CueType = 'present' | 'late' | 'duplicate' | 'error';

let sharedCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedCtx) {
    sharedCtx = new AudioCtx();
  }
  if (sharedCtx.state === 'suspended') {
    sharedCtx.resume().catch(() => undefined);
  }
  return sharedCtx;
}

function playTone(
  ctx: AudioContext,
  freq: number,
  startOffset: number,
  duration: number,
  type: OscillatorType = 'sine',
  gainPeak = 0.14
) {
  const now = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);

  gain.gain.setValueAtTime(0.001, now);
  gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

export function playScanCue(cue: CueType, enabled = true): void {
  if (!enabled) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    if (cue === 'present') {
      playTone(ctx, 784, 0, 0.11, 'sine', 0.15); // G5
      playTone(ctx, 1046.5, 0.09, 0.18, 'sine', 0.16); // C6
    } else if (cue === 'late') {
      playTone(ctx, 587.33, 0, 0.12, 'triangle', 0.14); // D5
      playTone(ctx, 493.88, 0.13, 0.18, 'triangle', 0.14); // B4
    } else if (cue === 'duplicate') {
      playTone(ctx, 523.25, 0, 0.08, 'sine', 0.1);
      playTone(ctx, 523.25, 0.12, 0.08, 'sine', 0.1);
    } else {
      playTone(ctx, 220, 0, 0.16, 'sawtooth', 0.1);
      playTone(ctx, 185, 0.16, 0.22, 'sawtooth', 0.1);
    }
  } catch {
    // Ignore audio errors on restricted devices
  }
}
