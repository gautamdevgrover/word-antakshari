"use client";

const MUTE_STORAGE_KEY = "word_antakshari_muted";

let audioCtx: AudioContext | null = null;
let cachedMuted: boolean | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!audioCtx) {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (Ctx) {
      audioCtx = new Ctx();
    }
  }
  if (audioCtx && audioCtx.state === "suspended") {
    void audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export function unlockAudio(): void {
  getAudioContext();
}

export function isSoundMuted(): boolean {
  if (cachedMuted !== null) return cachedMuted;
  if (typeof window === "undefined") return false;
  cachedMuted = localStorage.getItem(MUTE_STORAGE_KEY) === "true";
  return cachedMuted;
}

export function setSoundMuted(muted: boolean): void {
  cachedMuted = muted;
  if (typeof window !== "undefined") {
    localStorage.setItem(MUTE_STORAGE_KEY, muted ? "true" : "false");
  }
}

function vibrate(pattern: number | number[]): void {
  if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
    try {
      navigator.vibrate(pattern);
    } catch {
      // Ignore on unsupported browsers (e.g. iOS Safari)
    }
  }
}

function playTone(
  freq: number,
  durationSec: number,
  options: {
    type?: OscillatorType;
    gain?: number;
    delaySec?: number;
    endFreq?: number;
    lowpassHz?: number;
  } = {}
): void {
  if (isSoundMuted()) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const {
    type = "sine",
    gain = 0.16,
    delaySec = 0,
    endFreq,
    lowpassHz,
  } = options;

  const start = ctx.currentTime + delaySec;
  const stop = start + durationSec;

  const osc = ctx.createOscillator();
  const gainNode = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  if (endFreq !== undefined) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), stop);
  }

  gainNode.gain.setValueAtTime(0.0001, start);
  gainNode.gain.linearRampToValueAtTime(gain, start + 0.015);
  gainNode.gain.exponentialRampToValueAtTime(0.0001, stop);

  if (lowpassHz) {
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(lowpassHz, start);
    osc.connect(filter);
    filter.connect(gainNode);
  } else {
    osc.connect(gainNode);
  }

  gainNode.connect(ctx.destination);
  osc.start(start);
  osc.stop(stop + 0.02);
}

/** Crisp chime when the match kicks off */
export function playMatchStart(): void {
  playTone(523.25, 0.11, { type: "triangle", gain: 0.16, delaySec: 0 });
  playTone(659.25, 0.11, { type: "triangle", gain: 0.16, delaySec: 0.09 });
  playTone(783.99, 0.22, { type: "triangle", gain: 0.18, delaySec: 0.18 });
}

/** Word accepted pop sound (brighter for your word, softer for opponent's) */
export function playWordAccepted(isMine: boolean): void {
  if (isMine) {
    playTone(659.25, 0.09, { type: "sine", gain: 0.16, delaySec: 0 });
    playTone(880.0, 0.14, { type: "sine", gain: 0.18, delaySec: 0.06 });
  } else {
    playTone(523.25, 0.09, { type: "sine", gain: 0.12, delaySec: 0 });
    playTone(659.25, 0.12, { type: "sine", gain: 0.14, delaySec: 0.06 });
  }
}

/** Wrong/invalid word buzzer + phone vibration */
export function playWordRejected(): void {
  vibrate([70, 45, 90]);
  playTone(195, 0.13, {
    type: "sawtooth",
    gain: 0.16,
    delaySec: 0,
    endFreq: 165,
    lowpassHz: 900,
  });
  playTone(145, 0.22, {
    type: "sawtooth",
    gain: 0.18,
    delaySec: 0.12,
    endFreq: 115,
    lowpassHz: 800,
  });
}

/** Clock tick-tick sound for low remaining seconds */
export function playTick(urgent = false): void {
  playTone(urgent ? 1150 : 880, 0.045, {
    type: "triangle",
    gain: urgent ? 0.16 : 0.11,
    endFreq: urgent ? 700 : 520,
  });
}

/** Time expired on an 11s turn */
export function playTurnTimeout(): void {
  vibrate(140);
  playTone(440, 0.16, { type: "triangle", gain: 0.15, delaySec: 0, endFreq: 330 });
  playTone(311, 0.24, { type: "triangle", gain: 0.15, delaySec: 0.14, endFreq: 220 });
}

/** Celebratory fanfare for match winner */
export function playVictory(): void {
  vibrate([60, 40, 60, 40, 150]);
  playTone(523.25, 0.13, { type: "triangle", gain: 0.18, delaySec: 0 });
  playTone(659.25, 0.13, { type: "triangle", gain: 0.18, delaySec: 0.1 });
  playTone(783.99, 0.13, { type: "triangle", gain: 0.18, delaySec: 0.2 });
  playTone(1046.5, 0.24, { type: "triangle", gain: 0.22, delaySec: 0.3 });
  playTone(783.99, 0.12, { type: "triangle", gain: 0.16, delaySec: 0.48 });
  playTone(1046.5, 0.45, { type: "triangle", gain: 0.22, delaySec: 0.6 });
}

/** Gentle descending cadence for match defeat */
export function playDefeat(): void {
  vibrate(180);
  playTone(392.0, 0.18, { type: "triangle", gain: 0.16, delaySec: 0 });
  playTone(349.23, 0.18, { type: "triangle", gain: 0.16, delaySec: 0.18 });
  playTone(329.63, 0.18, { type: "triangle", gain: 0.16, delaySec: 0.36 });
  playTone(261.63, 0.45, { type: "triangle", gain: 0.18, delaySec: 0.54, endFreq: 235 });
}

/** Neutral chime when match ends in a tie */
export function playTie(): void {
  vibrate([60, 50, 60]);
  playTone(523.25, 0.15, { type: "triangle", gain: 0.15, delaySec: 0 });
  playTone(392.0, 0.15, { type: "triangle", gain: 0.15, delaySec: 0.15 });
  playTone(523.25, 0.3, { type: "triangle", gain: 0.16, delaySec: 0.3 });
}

/** Light playful bubble pop for quick chat reactions */
export function playChatPop(isMine: boolean): void {
  playTone(isMine ? 620 : 500, 0.06, {
    type: "sine",
    gain: 0.08,
    delaySec: 0,
    endFreq: isMine ? 820 : 680,
  });
}
