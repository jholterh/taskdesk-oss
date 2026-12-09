// A short chime when a task newly lands in Needs you (Settings › Behavior › "Sound when a task needs you", this
// device, on by default). Made with Web Audio, no sound file: two soft bell tones going up. The desktop app may play
// it any time (Electron needs no click first); a browser only after the person clicked or typed in the page once,
// so the context is made, or resumed, at the first gesture.

export const SOUND_OFF_KEY = "needsYouSoundOff";

let ctx: AudioContext | null = null;

function context(): AudioContext | null {
  if (typeof AudioContext === "undefined") return null;
  if (!ctx) {
    try {
      ctx = new AudioContext();
    } catch {
      return null;
    }
  }
  if (ctx.state === "suspended") void ctx.resume().catch(() => {});
  return ctx;
}

// A browser lets audio start only after a gesture: wake the context on the first one, so a later chime plays.
if (typeof window !== "undefined") {
  const wake = () => {
    if (context()?.state === "running") for (const k of ["pointerdown", "keydown"]) window.removeEventListener(k, wake, true);
  };
  for (const k of ["pointerdown", "keydown"]) window.addEventListener(k, wake, true);
}

let last = 0;

/** Play the Needs you chime (at most once every 2 s, so a burst of tasks gives one sound). */
export function chime() {
  const now = Date.now();
  if (now - last < 2000) return;
  const c = context();
  if (!c) return;
  last = now;
  const t0 = c.currentTime + 0.02;
  // E5 then A5: a short rising bell; each tone a quick attack and a soft decay.
  for (const [freq, at] of [
    [659.25, 0],
    [880, 0.12],
  ] as const) {
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = "sine";
    osc.frequency.value = freq;
    const start = t0 + at;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.25, start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.6);
    osc.connect(gain).connect(c.destination);
    osc.start(start);
    osc.stop(start + 0.65);
  }
}
