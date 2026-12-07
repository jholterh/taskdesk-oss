// Design pages in the chat (server/artifacts.ts): what an agent published with `publish_artifact`. One page, or a
// design choice: the options as numbered tabs, the page of the shown one in a sandboxed frame, its notes (summary,
// strengths, weaknesses, effort) next to it and "Choose this", which answers the agent (as a pick of the question card
// when one shows the page, else as a message). ⤢ (or F while the pointer is over it) opens it full screen, where
// 1–9 and ← → switch the designs, ↵ chooses and Esc closes.
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ArtifactRef } from "./api.ts";
import { I } from "./icons.tsx";
import { designPick, pageUrl } from "./artifacts.ts";

/** The width a page lays out at in the chat before it is scaled down to fit. */
const PAGE_W = 1200;
/** Below this width full screen scales the page down too. */
const NARROW = 700;

type Props = {
  a: ArtifactRef;
  /** Choose design i (null: nothing to choose here: a past card, someone who may not answer). */
  onChoose: ((i: number) => void) | null;
  /** The design already chosen (a past card), if known. */
  chosen?: number | null;
};

/** The view in the chat: the same as full screen, smaller, plus the ⤢ button. */
export function ArtifactView(p: Props) {
  const [full, setFull] = useState(false);
  const [tab, setTab] = useState(p.chosen ?? 0);
  return (
    <>
      <Design {...p} tab={tab} setTab={setTab} full={false} onFull={() => setFull(true)} />
      {full &&
        createPortal(
          <div className="design-full" role="dialog" aria-label={p.a.title}>
            <Design {...p} tab={tab} setTab={setTab} full onClose={() => setFull(false)} />
          </div>,
          document.body,
        )}
    </>
  );
}

function Design({ a, onChoose, chosen, tab, setTab, full, onFull, onClose }: Props & { tab: number; setTab: (i: number) => void; full: boolean; onFull?: () => void; onClose?: () => void }) {
  const opts = a.options ?? [];
  const frames = useRef<(HTMLIFrameElement | null)[]>([]);
  const [heights, setHeights] = useState<Record<number, number>>({});
  const [picked, setPicked] = useState<number | null>(null);
  const shown = Math.min(tab, a.pages - 1);
  const choose = useMemo(
    () =>
      onChoose
        ? (i: number) => {
            setPicked(i);
            onChoose(i);
          }
        : null,
    [onChoose],
  );

  // The pages talk only through postMessage (their origin is opaque): match the sender to one of our frames.
  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      const k = frames.current.findIndex((f) => f?.contentWindow && f.contentWindow === e.source);
      if (k < 0 || !e.data || typeof e.data !== "object" || e.data.taskdesk !== 1) return;
      if (e.data.type === "height" && typeof e.data.height === "number") setHeights((h) => (h[k] === e.data.height ? h : { ...h, [k]: Math.min(20000, Math.max(80, e.data.height)) }));
      if (e.data.type === "choose" && choose) {
        const i = designPick(opts, e.data.option, k, a.pages);
        if (i >= 0) choose(i);
      }
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, [a, choose, opts]);

  // Full screen: 1–9 and ← → switch, ↵ chooses, Esc closes.
  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const n = opts.length;
      if (e.key === "Escape") onClose?.();
      else if (n && /^[1-9]$/.test(e.key) && Number(e.key) <= n) setTab(Number(e.key) - 1);
      else if (n && e.key === "ArrowRight") setTab((shown + 1) % n);
      else if (n && e.key === "ArrowLeft") setTab((shown - 1 + n) % n);
      else if (n && e.key === "Enter" && choose) choose(shown);
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [full, opts.length, shown, choose, onClose, setTab]);

  // Inline the page lays out at desktop width (PAGE_W) and is scaled down to the chat's width, so a mockup looks as
  // designed, only smaller; full screen shows it at its real size.
  const box = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const read = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    const ro = new ResizeObserver(read);
    ro.observe(el);
    read();
    return () => ro.disconnect();
  }, []);
  const width = size.w;
  // Full screen keeps the real size, unless the window is narrower than a phone-sized page.
  const scale = width > 0 && width < (full ? NARROW : PAGE_W) ? width / PAGE_W : 1;
  const ratio = a.aspect === "auto" ? null : a.aspect.split(":").map(Number);
  const pageH = ratio ? (PAGE_W * ratio[1]) / ratio[0] : (heights[shown] ?? 600);
  const frameStyle = full ? undefined : { height: Math.round(Math.min(pageH, 2400) * scale) };
  const innerStyle = scale === 1 ? undefined : { width: PAGE_W, height: full ? size.h / scale : Math.min(pageH, 2400), transform: `scale(${scale})`, transformOrigin: "0 0" };
  const o = opts[shown];
  const done = picked ?? chosen ?? null;
  return (
    <div className={`design${full ? " full" : ""}`}>
      <div className="design-head">
        <div className="design-titles">
          <div className="design-title">
            <span className="artifact-icon sm">
              <I.artifact />
            </span>
            {a.title}
            {a.version > 1 && <span className="design-ver">v{a.version}</span>}
          </div>
          {a.subtitle && <div className="design-sub">{a.subtitle}</div>}
        </div>
        <a className="icon-btn" href={pageUrl(a, shown)} download={`${a.name}-v${a.version}${opts.length ? `-${shown + 1}` : ""}.html`} data-tip="Download this page" aria-label="Download this page">
          <I.download />
        </a>
        {full ? (
          <button type="button" className="icon-btn" onClick={onClose} data-tip="Close · Esc" aria-label="Close">
            <I.close />
          </button>
        ) : (
          <button type="button" className="icon-btn" onClick={onFull} data-tip="Full screen" aria-label="Full screen">
            <I.expand />
          </button>
        )}
      </div>
      {opts.length > 0 && (
        <div className="design-tabs" role="tablist">
          {opts.map((x, i) => (
            <button
              type="button"
              role="tab"
              key={x.label + i}
              aria-selected={i === shown}
              className={`design-tab${i === shown ? " on" : ""}${done === i ? " chosen" : ""}`}
              onClick={() => setTab(i)}
              data-tip={full && i < 9 ? `Show this design · ${i + 1}` : "Show this design"}
            >
              <span className="design-n">{done === i ? <I.check /> : i + 1}</span>
              {x.label}
              {a.recommended === i && <span className="design-rec">Recommended</span>}
            </button>
          ))}
        </div>
      )}
      <div className={`design-body${o ? " with-notes" : ""}`}>
        <div className="design-frame" ref={box} style={frameStyle}>
          <div className="design-scaled" style={innerStyle}>
          {Array.from({ length: a.pages }, (_, i) => (
            <iframe
              key={`${a.version}-${i}`}
              ref={(el) => {
                frames.current[i] = el;
              }}
              hidden={i !== shown}
              title={opts[i]?.label ?? a.title}
              src={pageUrl(a, i)}
              sandbox="allow-scripts"
              referrerPolicy="no-referrer"
              loading={i === shown ? "eager" : "lazy"}
            />
          ))}
          </div>
        </div>
        {o && (
          <aside className="design-notes">
            {a.recommendation && (
              <div className="design-recbox">
                <h4>Recommendation</h4>
                <p>{a.recommendation}</p>
              </div>
            )}
            {o.summary && <p className="design-summary">{o.summary}</p>}
            {!!o.pros?.length && (
              <div className="design-sec">
                <h4>Strengths</h4>
                <ul className="design-list pros">
                  {o.pros.map((t) => (
                    <li key={t}>{t}</li>
                  ))}
                </ul>
              </div>
            )}
            {!!o.cons?.length && (
              <div className="design-sec">
                <h4>Weaknesses</h4>
                <ul className="design-list cons">
                  {o.cons.map((t) => (
                    <li key={t}>{t}</li>
                  ))}
                </ul>
              </div>
            )}
            {o.effort && (
              <div className="design-sec">
                <h4>Effort</h4>
                <p className="design-effort">{o.effort}</p>
              </div>
            )}
            {choose ? (
              <button type="button" className={`btn ${done === shown ? "" : "primary"} design-choose`} onClick={() => choose(shown)} disabled={done === shown} data-tip={full ? "Choose this design · ↵" : "Choose this design: the agent goes on with it"}>
                {done === shown ? (
                  <>
                    <I.check /> Chosen
                  </>
                ) : (
                  <>Choose “{o.label}”</>
                )}
                {full && done !== shown && <kbd>↵</kbd>}
              </button>
            ) : (
              done === shown && (
                <div className="design-was">
                  <I.check /> Chosen
                </div>
              )
            )}
          </aside>
        )}
      </div>
    </div>
  );
}
