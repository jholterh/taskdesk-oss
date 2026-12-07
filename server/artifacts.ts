// Design pages (artifacts, like Conductor's and claude.ai's): self-contained HTML pages an agent publishes with the
// `publish_artifact` tool. Taskdesk keeps a copy of each version under <data>/artifacts/<task>/<name>/v<N>/ and shows
// it in the chat (web/ArtifactView.tsx): one page, or a design choice of 2–9 options as tabs with their notes
// (summary, strengths, weaknesses, effort) and a "Choose this" button that answers the agent. `ask_user` with
// `artifact` puts the same page into a question card whose options are the designs.
//
// The page runs sandboxed: served from /artifact/… with a CSP `sandbox allow-scripts` (an opaque origin, so no cookies,
// no API, no fetch except esm.sh) and shown in an iframe with the same sandbox. Its only way out is the small
// `taskdesk` script Taskdesk adds (RUNTIME): `taskdesk.choose(label)` picks an option, and it reports its height so
// the frame fits the page.
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './store.ts';

export type Aspect = 'auto' | '16:9' | '4:3' | '1:1' | '2:1';
export const ASPECTS: Aspect[] = ['auto', '16:9', '4:3', '1:1', '2:1'];
/** One design of a choice: its label (the tab and the card's option) and the notes shown next to it. */
export type ArtifactOptionMeta = { label: string; summary?: string; pros?: string[]; cons?: string[]; effort?: string };
/** What the chat and a card know of a published version. `pages`: the number of HTML pages (1, or one per option). */
export type ArtifactRef = { task: string; name: string; version: number; title: string; subtitle?: string; aspect: Aspect; pages: number; options?: ArtifactOptionMeta[]; /** the agent's pick among the options (0-based) */ recommended?: number; /** why, or a combination ("5 as the page, 1 as the small display") */ recommendation?: string };

export const MAX_PAGE = 8 * 1024 * 1024;
const NAME = /^[a-z0-9][a-z0-9-]{0,47}$/;

/** A short folder name from a title: "Usage page: 5 designs" → "usage-page-5-designs". */
export function slugOf(title: string): string {
  const s = title
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '');
  return s || 'page';
}

export const validName = (name: string) => NAME.test(name);
const root = (dataDir = DATA_DIR) => path.join(dataDir, 'artifacts');
const dirOf = (task: string, name: string, version: number, dataDir = DATA_DIR) => path.join(root(dataDir), task, name, `v${version}`);
const safeTask = (task: string) => /^[\w-]{1,80}$/.test(task);

/** The newest version of a task's artifact, or null. */
export function latestVersion(task: string, name: string, dataDir = DATA_DIR): number | null {
  if (!safeTask(task) || !validName(name)) return null;
  try {
    const vs = fs
      .readdirSync(path.join(root(dataDir), task, name))
      .map((d) => /^v(\d+)$/.exec(d)?.[1])
      .filter((v): v is string => !!v)
      .map(Number);
    return vs.length ? Math.max(...vs) : null;
  } catch {
    return null;
  }
}

export function readRef(task: string, name: string, version: number, dataDir = DATA_DIR): ArtifactRef | null {
  if (!safeTask(task) || !validName(name) || !Number.isInteger(version)) return null;
  try {
    return JSON.parse(fs.readFileSync(path.join(dirOf(task, name, version, dataDir), 'meta.json'), 'utf8')) as ArtifactRef;
  } catch {
    return null;
  }
}

/** Whether a file the agent named may be published: an .html file inside one of `roots` (after symlinks), at most 8 MB.
 *  Returns the problem in words, or null. */
export function pageProblem(file: string, roots: string[]): string | null {
  let real: string;
  try {
    real = fs.realpathSync(file);
  } catch {
    return `"${file}" does not exist.`;
  }
  if (!/\.html?$/i.test(real)) return `"${file}" is not an .html file.`;
  const st = fs.statSync(real);
  if (!st.isFile()) return `"${file}" is not a file.`;
  if (st.size > MAX_PAGE) return `"${file}" is larger than 8 MB: put images in as smaller data: URLs.`;
  const ok = roots.some((r) => {
    try {
      const rr = fs.realpathSync(r);
      return real === rr || real.startsWith(rr + path.sep);
    } catch {
      return false;
    }
  });
  return ok ? null : `"${file}" is outside your home folder.`;
}

/** The aspect a page asks for with <meta name="taskdesk-embed-aspect" content="16:9">, if any. */
export function metaAspect(html: string): Aspect | null {
  const m = /<meta\s+name=["']taskdesk-embed-aspect["']\s+content=["']([\d:a-z]+)["']/i.exec(html);
  return m && (ASPECTS as string[]).includes(m[1]) ? (m[1] as Aspect) : null;
}

/** Saves a new version: copies the pages (already checked) and writes meta.json. Pure apart from the files. */
export function saveVersion(
  input: { task: string; name: string; title: string; subtitle?: string; aspect?: Aspect; files: string[]; options?: ArtifactOptionMeta[]; recommended?: number; recommendation?: string },
  dataDir = DATA_DIR,
): ArtifactRef {
  const version = (latestVersion(input.task, input.name, dataDir) ?? 0) + 1;
  const dir = dirOf(input.task, input.name, version, dataDir);
  fs.mkdirSync(dir, { recursive: true });
  let aspect = input.aspect;
  input.files.forEach((f, i) => {
    const html = fs.readFileSync(f, 'utf8');
    if (!aspect && i === 0) aspect = metaAspect(html) ?? undefined;
    fs.writeFileSync(path.join(dir, `${i}.html`), html);
  });
  const ref: ArtifactRef = {
    task: input.task,
    name: input.name,
    version,
    title: input.title,
    ...(input.subtitle ? { subtitle: input.subtitle } : {}),
    aspect: aspect ?? 'auto',
    pages: input.files.length,
    ...(input.options?.length ? { options: input.options } : {}),
    ...(input.options?.length && input.recommended !== undefined && input.recommended >= 0 && input.recommended < input.options.length ? { recommended: input.recommended } : {}),
    ...(input.recommendation?.trim() ? { recommendation: input.recommendation.trim() } : {}),
  };
  fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(ref, null, 2));
  return ref;
}

/** The HTML of one page, with Taskdesk's runtime (and theme) in front, or null. */
export function pageHtml(task: string, name: string, version: number, page: number, dataDir = DATA_DIR): string | null {
  const ref = readRef(task, name, version, dataDir);
  if (!ref || !Number.isInteger(page) || page < 0 || page >= ref.pages) return null;
  try {
    return withRuntime(fs.readFileSync(path.join(dirOf(task, name, version, dataDir), `${page}.html`), 'utf8'));
  } catch {
    return null;
  }
}

/** The message the agent gets for a pick of option i. */
export const pickReply = (ref: Pick<ArtifactRef, 'title' | 'options'>, i: number) => `I choose design ${i + 1} of "${ref.title}": ${ref.options?.[i]?.label ?? ''}`.trim();

/** The response headers of a page: its own sandbox, nothing but esm.sh and Google Fonts from outside. */
export const PAGE_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline' 'unsafe-eval' https://esm.sh",
  "style-src 'unsafe-inline' https://fonts.googleapis.com https://esm.sh",
  'font-src https://fonts.gstatic.com data:',
  'img-src data: blob:',
  'media-src data: blob:',
  'connect-src https://esm.sh',
  "base-uri 'none'",
  "form-action 'none'",
  'sandbox allow-scripts',
].join('; ');

/** The theme: Taskdesk's colors as CSS variables (light and dark), the same names Conductor's pages use. */
const THEME = `<style id="taskdesk-theme">
:root{color-scheme:light dark;--radius:10px;--font-sans:-apple-system,BlinkMacSystemFont,"Inter","Segoe UI",Roboto,sans-serif;--font-mono:ui-monospace,SFMono-Regular,Menlo,monospace;
--background:#f6f6f8;--foreground:#1b1b1f;--card:#fff;--card-foreground:#1b1b1f;--muted:#eeeef2;--muted-foreground:#6b6b76;--faint:#a0a0aa;--border:#e2e2e8;--input:#e2e2e8;
--primary:#6d28d9;--primary-foreground:#fff;--secondary:#eeeef2;--secondary-foreground:#1b1b1f;--accent:#f0ebfc;--accent-foreground:#4c1d95;--ring:#8b5cf6;
--success:#16a34a;--success-foreground:#fff;--warning:#d97706;--warning-foreground:#fff;--destructive:#dc2626;--destructive-foreground:#fff;--info:#2563eb;--info-foreground:#fff}
@media (prefers-color-scheme:dark){:root{--background:#17171b;--foreground:#ececf1;--card:#202026;--card-foreground:#ececf1;--muted:#2a2a31;--muted-foreground:#9a9aa6;--faint:#6b6b76;--border:#33333b;--input:#33333b;
--primary:#a78bfa;--primary-foreground:#17171b;--secondary:#2a2a31;--secondary-foreground:#ececf1;--accent:#2e2541;--accent-foreground:#ddd6fe;--ring:#a78bfa}}
html{background:var(--background);color:var(--foreground);font-family:var(--font-sans)}
code,pre,kbd,samp{font-family:var(--font-mono)}
</style>`;

/** The page's only way out (postMessage to the Taskdesk window): choose an option, and its height for the frame. */
const RUNTIME = `<script id="taskdesk-runtime">(()=>{const post=(m)=>{try{parent.postMessage(Object.assign({taskdesk:1},m),"*")}catch{}};
window.taskdesk={choose(option,note){post({type:"choose",option:typeof option==="number"?option:String(option),note:note?String(note):""})}};
let last=0;const size=()=>{const b=document.body;if(!b)return;const cs=getComputedStyle(b);const h=Math.ceil(b.getBoundingClientRect().height+parseFloat(cs.marginTop)+parseFloat(cs.marginBottom));if(h!==last){last=h;post({type:"height",height:h})}};
addEventListener("load",size);addEventListener("DOMContentLoaded",()=>new ResizeObserver(size).observe(document.body));setTimeout(size,50);})();</script>`;

/** The page with the runtime (and, unless it opts out, the theme) at the start of its head. */
export function withRuntime(html: string): string {
  const noTheme = /<meta\s+name=["']taskdesk-theme["']\s+content=["']none["']/i.test(html);
  const add = (noTheme ? '' : THEME) + RUNTIME;
  const head = /<head[^>]*>/i.exec(html);
  if (head) return html.slice(0, head.index + head[0].length) + add + html.slice(head.index + head[0].length);
  const doc = /<html[^>]*>/i.exec(html);
  if (doc) return html.slice(0, doc.index + doc[0].length) + `<head>${add}</head>` + html.slice(doc.index + doc[0].length);
  return `<!doctype html><head><meta charset="utf-8">${add}</head>${html}`;
}

/** /artifact/<task>/<name>/<version>/<page> → its parts, or null. */
export function parseArtifactPath(pathname: string): { task: string; name: string; version: number; page: number } | null {
  const m = /^\/artifact\/([\w-]{1,80})\/([a-z0-9][a-z0-9-]{0,47})\/(\d{1,6})\/(\d{1,2})$/.exec(pathname);
  return m ? { task: m[1], name: m[2], version: Number(m[3]), page: Number(m[4]) } : null;
}
