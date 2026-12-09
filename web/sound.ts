// The sound when a task newly lands in Needs you (Settings › Behavior › "Sound when a task needs you", this device, on
// by default). Built-in sounds are made with Web Audio (no sound files in the repo); the person can add their own
// (any audio file the browser can decode, kept in this device's local storage). The desktop app may play any time
// (Electron needs no click first); a browser only after the person clicked or typed in the page once, so the context
// is made, or resumed, at the first gesture.

export const SOUND_OFF_KEY = "needsYouSoundOff";
const PICK_KEY = "needsYouSound";
const OWN_KEY = "needsYouSounds";
/** Largest own sound file (bytes): local storage holds a few MB per site, the sound goes in as base64. */
export const OWN_MAX = 1_000_000;

export type OwnSound = { id: string; name: string; data: string };
export type SoundChoice = { id: string; name: string; own: boolean };

type Tone = { freq: number; at: number; dur: number; type?: OscillatorType; to?: number; vol?: number };

// Each built-in: tones with a quick attack and a soft decay (`to`: the pitch it glides to).
const BUILTIN: { id: string; name: string; tones: Tone[] }[] = [
  {
    id: "chime",
    name: "Chime",
    tones: [
      { freq: 659.25, at: 0, dur: 0.6 },
      { freq: 880, at: 0.12, dur: 0.6 },
    ],
  },
  { id: "pop", name: "Pop", tones: [{ freq: 880, to: 330, at: 0, dur: 0.12, vol: 0.35 }] },
  {
    id: "ding",
    name: "Ding",
    tones: [
      { freq: 1318.5, at: 0, dur: 1.1, type: "triangle" },
      { freq: 2637, at: 0, dur: 0.5, vol: 0.05 },
    ],
  },
  {
    id: "marimba",
    name: "Marimba",
    tones: [
      { freq: 523.25, at: 0, dur: 0.3 },
      { freq: 2093, at: 0, dur: 0.08, vol: 0.06 },
      { freq: 783.99, at: 0.14, dur: 0.35 },
      { freq: 3136, at: 0.14, dur: 0.08, vol: 0.06 },
    ],
  },
  {
    id: "arpeggio",
    name: "Arpeggio",
    tones: [
      { freq: 523.25, at: 0, dur: 0.35, type: "triangle" },
      { freq: 659.25, at: 0.09, dur: 0.35, type: "triangle" },
      { freq: 783.99, at: 0.18, dur: 0.35, type: "triangle" },
      { freq: 1046.5, at: 0.27, dur: 0.6, type: "triangle" },
    ],
  },
  {
    id: "knock",
    name: "Knock",
    tones: [
      { freq: 220, to: 120, at: 0, dur: 0.09, vol: 0.5 },
      { freq: 220, to: 120, at: 0.16, dur: 0.09, vol: 0.5 },
    ],
  },
];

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

// A browser lets audio start only after a gesture: wake the context on the first one, so a later sound plays.
if (typeof window !== "undefined") {
  const wake = () => {
    if (context()?.state === "running") for (const k of ["pointerdown", "keydown"]) window.removeEventListener(k, wake, true);
  };
  for (const k of ["pointerdown", "keydown"]) window.addEventListener(k, wake, true);
}

function storage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

/** The person's own sounds on this device. */
export function ownSounds(): OwnSound[] {
  try {
    const list = JSON.parse(storage()?.getItem(OWN_KEY) ?? "[]");
    return Array.isArray(list) ? list.filter((s) => s && typeof s.id === "string" && typeof s.data === "string") : [];
  } catch {
    return [];
  }
}

/** Every sound to pick from: the built-ins, then the person's own. */
export function soundChoices(): SoundChoice[] {
  return [...BUILTIN.map((b) => ({ id: b.id, name: b.name, own: false })), ...ownSounds().map((s) => ({ id: s.id, name: s.name, own: true }))];
}

/** The picked sound (a built-in or an own one that still exists), else the chime. */
export function pickedSound(): string {
  const id = storage()?.getItem(PICK_KEY) ?? "";
  return soundChoices().some((c) => c.id === id) ? id : "chime";
}

export function pickSound(id: string) {
  storage()?.setItem(PICK_KEY, id);
}

/** A file name as a sound's name: without its extension, dashes and underscores as spaces. */
export function soundName(file: string): string {
  const base = file.replace(/\.[a-z0-9]{1,5}$/i, "").replace(/[-_]+/g, " ").trim();
  return (base || "My sound").slice(0, 40);
}

/** Add an own sound from a file; it becomes the picked one. Throws with a reason the person can read. */
export async function addOwnSound(file: File): Promise<OwnSound> {
  if (file.size > OWN_MAX) throw new Error(`That file is ${Math.round(file.size / 1000)} KB; a sound can be at most ${OWN_MAX / 1000} KB.`);
  const data = await new Promise<string>((ok, fail) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result));
    r.onerror = () => fail(new Error("Could not read that file."));
    r.readAsDataURL(file);
  });
  // Only what this browser can play.
  const c = context();
  if (c) {
    try {
      await c.decodeAudioData(dataBytes(data));
    } catch {
      throw new Error("That file is not a sound this app can play (try MP3, WAV or M4A).");
    }
  }
  const sound: OwnSound = { id: `own-${Date.now().toString(36)}`, name: soundName(file.name), data };
  try {
    storage()?.setItem(OWN_KEY, JSON.stringify([...ownSounds(), sound]));
  } catch {
    throw new Error("No room for another sound on this device: remove one of your sounds first.");
  }
  pickSound(sound.id);
  return sound;
}

export function removeOwnSound(id: string) {
  storage()?.setItem(OWN_KEY, JSON.stringify(ownSounds().filter((s) => s.id !== id)));
  buffers.delete(id);
  if (storage()?.getItem(PICK_KEY) === id) pickSound("chime");
}

function dataBytes(dataUrl: string): ArrayBuffer {
  const bin = atob(dataUrl.slice(dataUrl.indexOf(",") + 1));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

const buffers = new Map<string, Promise<AudioBuffer>>();

function playTones(c: AudioContext, tones: Tone[]) {
  const t0 = c.currentTime + 0.02;
  for (const t of tones) {
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = t.type ?? "sine";
    const start = t0 + t.at;
    osc.frequency.setValueAtTime(t.freq, start);
    if (t.to) osc.frequency.exponentialRampToValueAtTime(t.to, start + t.dur);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(t.vol ?? 0.25, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + t.dur);
    osc.connect(gain).connect(c.destination);
    osc.start(start);
    osc.stop(start + t.dur + 0.05);
  }
}

/** Play one sound now (a preview in Settings, or the Needs you sound). */
export function playSound(id: string) {
  const c = context();
  if (!c) return;
  const b = BUILTIN.find((x) => x.id === id);
  if (b) return playTones(c, b.tones);
  const own = ownSounds().find((s) => s.id === id);
  if (!own) return playTones(c, BUILTIN[0].tones);
  let buf = buffers.get(id);
  if (!buf) {
    buf = c.decodeAudioData(dataBytes(own.data));
    buffers.set(id, buf);
  }
  void buf.then(
    (audio) => {
      const src = c.createBufferSource();
      src.buffer = audio;
      src.connect(c.destination);
      src.start();
    },
    () => buffers.delete(id),
  );
}

let last = 0;

/** The Needs you sound: the picked one, at most once every 2 s, so a burst of tasks gives one sound. */
export function chime() {
  const now = Date.now();
  if (now - last < 2000) return;
  last = now;
  playSound(pickedSound());
}
