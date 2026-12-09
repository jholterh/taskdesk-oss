// Settings › Behavior: which sound plays when a task needs you. A click on a sound picks it and plays it; "Add your
// own…" takes any audio file (MP3, WAV, M4A, …) and keeps it on this device; × removes an own sound.
import { useRef, useState } from "react";
import { t as tr } from "./i18n.ts";
import { I } from "./icons.tsx";
import { addOwnSound, pickedSound, pickSound, playSound, removeOwnSound, soundChoices } from "./sound.ts";

export function SoundPick({ flash }: { flash: (text: string) => void }) {
  const [, redraw] = useState(0);
  const file = useRef<HTMLInputElement>(null);
  const picked = pickedSound();
  const choices = soundChoices();
  const pick = (id: string) => {
    pickSound(id);
    playSound(id);
    redraw((n) => n + 1);
  };
  const add = async (f: File | undefined) => {
    if (!f) return;
    try {
      const s = await addOwnSound(f);
      playSound(s.id);
      flash(`“${s.name}” plays when a task needs you.`);
    } catch (e) {
      flash((e as Error).message);
    }
    redraw((n) => n + 1);
  };
  return (
    <div className="mrow set-row sound-row">
      <span className="set-label">{tr("Sound")}</span>
      <span className="sound-pick" role="radiogroup" aria-label={tr("Sound")}>
        {choices.map((c) => (
          <span key={c.id} className={`sound-chip ${c.id === picked ? "on" : ""}`}>
            <button type="button" role="radio" aria-checked={c.id === picked} onClick={() => pick(c.id)} data-tip={tr("Pick and play")}>
              {c.id === picked && <I.check />}
              <span className="sound-name">{c.name}</span>
            </button>
            {c.own && (
              <button
                type="button"
                className="sound-x"
                aria-label={`${tr("Remove")} ${c.name}`}
                data-tip={tr("Remove this sound")}
                onClick={() => {
                  removeOwnSound(c.id);
                  redraw((n) => n + 1);
                }}
              >
                <I.close />
              </button>
            )}
          </span>
        ))}
        <button type="button" className="sound-chip sound-add" onClick={() => file.current?.click()} data-tip={tr("An MP3, WAV or M4A up to 1 MB; kept on this device")}>
          <I.plus />
          {tr("Add your own…")}
        </button>
        <input
          ref={file}
          type="file"
          accept="audio/*"
          hidden
          onChange={(e) => {
            void add(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </span>
    </div>
  );
}
