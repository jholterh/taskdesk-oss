import { useCallback, useRef, useState } from 'react';
import { api, type Upload } from './api.ts';
import { I } from './icons.tsx';
import { Lightbox } from './Lightbox.tsx';

type Item = { key: string; name: string; size: number; preview?: string; upload?: Upload; error?: string };

const kb = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

/** Files the person drops, pastes or picks for a message. They upload at once; the message then names their paths. */
export function useAttachments() {
  const [items, setItems] = useState<Item[]>([]);
  const [dragging, setDragging] = useState(false);
  // The composer's image open in the lightbox (its index among the images) and where its tile sits.
  const [open, setOpen] = useState<{ i: number; from: DOMRect } | null>(null);
  const depth = useRef(0);
  const input = useRef<HTMLInputElement>(null);
  // Each upload's promise: a message can be sent before its uploads end (see `settled`).
  const uploads = useRef(new Map<string, Promise<Upload | null>>());

  const add = useCallback((files: FileList | File[] | null) => {
    for (const file of Array.from(files ?? [])) {
      const key = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const preview = file.type.startsWith('image/') ? URL.createObjectURL(file) : undefined;
      setItems((list) => [...list, { key, name: file.name || 'Pasted image', size: file.size, preview }]);
      const p = api.upload(file).then(
        (u) => (setItems((list) => list.map((it) => (it.key === key ? { ...it, upload: u } : it))), u),
        (e: Error) => (setItems((list) => list.map((it) => (it.key === key ? { ...it, error: e.message } : it))), null),
      );
      uploads.current.set(key, p);
    }
  }, []);

  const remove = (key: string) => {
    setOpen(null);
    setItems((list) => {
      const it = list.find((x) => x.key === key);
      if (it?.preview) URL.revokeObjectURL(it.preview);
      uploads.current.delete(key);
      return list.filter((x) => x.key !== key);
    });
  };
  const clear = () => {
    setOpen(null);
    items.forEach((it) => it.preview && URL.revokeObjectURL(it.preview));
    uploads.current.clear();
    setItems([]);
  };

  const uploading = items.some((it) => !it.upload && !it.error);
  const ready = items.filter((it) => it.upload);

  /** The message text with the uploaded files listed for the agent. */
  const compose = (text: string) => {
    if (!ready.length) return text;
    const list = ready.map((it) => `- ${it.upload!.path}`).join('\n');
    return `${text}\n\nAttached files (open them with the Read tool):\n${list}`.trim();
  };

  /**
   * The message text once every file is uploaded (failed ones left out). For a message that goes before its uploads
   * end: the UI moves on at once, the send waits for this in the background.
   */
  const settled = () => {
    const pending = items.filter((it) => !it.error).map((it) => it.upload ?? uploads.current.get(it.key) ?? Promise.resolve(null));
    return async (text: string) => {
      const done = (await Promise.all(pending)).filter((u): u is Upload => !!u);
      if (!done.length) return text;
      return `${text}\n\nAttached files (open them with the Read tool):\n${done.map((u) => `- ${u.path}`).join('\n')}`.trim();
    };
  };

  const hasFiles = (e: React.DragEvent) => Array.from(e.dataTransfer.types).includes('Files');
  const dropProps = {
    onDragEnter: (e: React.DragEvent) => {
      if (!hasFiles(e)) return;
      depth.current += 1;
      setDragging(true);
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!hasFiles(e)) return;
      depth.current = Math.max(0, depth.current - 1);
      if (!depth.current) setDragging(false);
    },
    onDragOver: (e: React.DragEvent) => {
      if (hasFiles(e)) e.preventDefault();
    },
    onDrop: (e: React.DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth.current = 0;
      setDragging(false);
      add(e.dataTransfer.files);
    },
  };

  const onPaste = (e: React.ClipboardEvent) => {
    if (!e.clipboardData.files.length) return;
    e.preventDefault();
    add(e.clipboardData.files);
  };

  const pick = () => input.current?.click();

  const picker = <input ref={input} type="file" multiple hidden onChange={(e) => (add(e.target.files), (e.target.value = ''))} />;

  // Images show as tiles like in the chat (a click opens them full size, numbered in order); other files as chips.
  const images = items.filter((it) => it.preview);
  const chips = items.length ? (
    <div className="attach-row">
      {items.map((it) => {
        const status = it.error ?? (it.upload ? kb(it.size) : 'Uploading…');
        if (it.preview) {
          const n = images.indexOf(it);
          return (
            <span key={it.key} className={`attach-tile${it.error ? ' bad' : ''}${it.upload || it.error ? '' : ' busy'}`}>
              <button
                type="button"
                className="attach-tile-open"
                onClick={(e) => setOpen({ i: n, from: e.currentTarget.getBoundingClientRect() })}
                data-tip={`${it.name} · ${status}`}
                aria-label={`Open ${it.name} full size`}
              >
                <img src={it.preview} alt="" draggable={false} />
              </button>
              <span className="attach-tile-n" aria-hidden="true">{n + 1}</span>
              <button type="button" className="attach-tile-x" onClick={() => remove(it.key)} data-tip="Remove" aria-label={`Remove ${it.name}`}>
                <I.close />
              </button>
            </span>
          );
        }
        return (
          <span key={it.key} className={`attach ${it.error ? 'bad' : ''}`} title={it.error ?? it.upload?.path ?? 'Uploading…'}>
            <span className="attach-icon"><I.clip /></span>
            <span className="attach-text">
              <span className="attach-name">{it.name}</span>
              <span className="attach-meta">{status}</span>
            </span>
            <button type="button" className="attach-x" onClick={() => remove(it.key)} aria-label={`Remove ${it.name}`}>
              <I.close />
            </button>
          </span>
        );
      })}
      {open && images[open.i] && (
        <Lightbox paths={images.map((it) => it.preview!)} names={images.map((it) => it.name)} start={open.i} from={open.from} onClose={() => setOpen(null)} />
      )}
    </div>
  ) : null;

  const overlay = dragging ? <div className="drop-overlay">Drop files to attach</div> : null;

  return { add, items, ready, uploading, compose, settled, clear, dropProps, onPaste, pick, picker, chips, overlay };
}

/**
 * Send a message with its files without waiting for their uploads: the typed text shows at once and the full text
 * (with the file list) follows when the uploads end. Only files, no text: it goes when they are uploaded.
 */
export function deferSend(files: ReturnType<typeof useAttachments>, typed: string, send: (t: string, full?: () => Promise<string>) => void) {
  const uploading = files.uploading;
  const full = files.settled();
  const now = uploading ? "" : files.compose(typed);
  files.clear();
  if (!uploading) return send(now);
  if (typed) return send(typed, () => full(typed));
  void full("").then((t) => t && send(t));
}
