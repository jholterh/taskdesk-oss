// Pure parts of the design pages (web/ArtifactView.tsx, server/artifacts.ts), tested in web/artifacts.test.ts.
import type { ArtifactRef, Option } from './api.ts';

/** Where a page of a published version is served (server/routes/media.ts serveArtifact). */
export const pageUrl = (a: Pick<ArtifactRef, 'task' | 'name' | 'version'>, page: number) =>
  `/artifact/${encodeURIComponent(a.task)}/${encodeURIComponent(a.name)}/${a.version}/${page}`;

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

/** Which design a page's `taskdesk.choose(x)` means: a label (case and spaces ignored) or a number (1-based); with
 *  nothing it names, the page's own design when every design has its own page. -1: none. */
export function designPick(options: { label: string }[], x: unknown, frame: number, pages: number): number {
  if (!options.length) return -1;
  if (typeof x === 'number') return Number.isInteger(x) && x >= 1 && x <= options.length ? x - 1 : -1;
  if (typeof x === 'string' && x.trim()) {
    const i = options.findIndex((o) => norm(o.label) === norm(x));
    if (i >= 0) return i;
    const n = /^\d+$/.test(x.trim()) ? Number(x.trim()) : NaN;
    if (n >= 1 && n <= options.length) return n - 1;
    return -1;
  }
  return pages === options.length ? frame : -1;
}

/** The message for a pick outside a card (the same text the server puts on a card's option, artifacts.ts pickReply). */
export const pickText = (a: Pick<ArtifactRef, 'title' | 'options'>, i: number) => `I choose design ${i + 1} of "${a.title}": ${a.options?.[i]?.label ?? ''}`.trim();

/** A card that shows the page: the card option of design i (same label), so a pick from the page is the card's pick. */
export function cardOptionFor(options: Option[], a: Pick<ArtifactRef, 'options'>, i: number): Option | null {
  const label = a.options?.[i]?.label;
  if (!label) return null;
  return options.find((o) => o.kind !== 'remind' && norm(o.label) === norm(label)) ?? null;
}

/** Which design a past card picked: the option whose reply (or label) the person sent. */
export function chosenDesign(options: Option[], a: Pick<ArtifactRef, 'options'>, sent: string | undefined): number | null {
  if (!sent || !a.options?.length) return null;
  const o = options.find((x) => sent.startsWith(x.reply || x.label));
  if (!o) return null;
  const i = a.options.findIndex((d) => norm(d.label) === norm(o.label));
  return i >= 0 ? i : null;
}
