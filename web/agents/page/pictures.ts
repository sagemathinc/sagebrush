// The Agents page: pictures the person attached to a chat, shown in the message box and in the messages sent: read from
// this browser's files (/Attachments/<chat>/) or from the chat's host (its Attachments folder), never from the site, and
// shown from memory (blob:). Only what the page attached itself is followed: any other path is left as its words. Each
// is judged by its bytes (a raster picture, its size within image-size.ts's bounds), and at most KEEP are held.
import { ATTACH_COPY, ATTACH_MAX, FILE_BYTES_MAX, safeName } from "../attach";
import { toast } from "./dom";
import { imageSizeOf, PixelBudget } from "../../image-size";
import { safeImage } from "../../safe-html";
import { IMAGE_NAME, imageType } from "../../workspace/image-store";
import { HOSTS_FORGOTTEN } from "../../workspace/hostlink/sign-out";
import { type FileLocation, isGone } from "../../workspace/locations";
import { hostAgents, workspace } from "./state";

export type Shown = { url: string; w: number; h: number };
const KEEP = 60, TRIES = 8, WAIT_MS = 1500;
const held = new Map<string, Shown | null>(), used = new Map<string, number>(), reading = new Map<string, Promise<boolean>>();

/** Whose file `src` is: a name for it here and how it is read; null when it isn't a picture the page attached
 *  (to any chat of this browser's, as its line may have been copied from another; on a host, one in its Attachments). */
function place(chat: string, src: string): { key: string; read(): Promise<Uint8Array> } | null {
  if (hostAgents?.attach(chat)) return hostAgents.picture(chat, src);
  const p = src.replace(/^browser:/, ""), s = p.split("/"), ws = workspace;
  if (!ws || s.length !== 4 || s[0] !== "" || s[1] !== "Attachments" || s.some((x) => x === "." || x === "..") || !IMAGE_NAME.test(p)) return null;
  return { key: p, read: async () => { const { content } = await ws.read(p); if (!(content instanceof Uint8Array)) throw new Error("not a file"); return content; } };
}
function hold(key: string, u: Uint8Array): Shown | null {
  const type = u.length <= FILE_BYTES_MAX ? imageType(u) : null, size = type && imageSizeOf(type.mime, u);
  const it = type && size && new PixelBudget(Infinity).take(size) === null ? { url: URL.createObjectURL(new Blob([u as BlobPart], { type: type.mime })), ...size } : null;
  drop(key);
  held.set(key, it); used.set(key, Date.now());
  // (the ones not asked for the longest go first; a picture on the page stays drawn, and is read again when drawn anew)
  while (held.size > KEEP) drop(held.keys().next().value!);
  return it;
}
function drop(key: string) { const x = held.get(key); if (x) URL.revokeObjectURL(x.url); held.delete(key); used.delete(key); }

/** An image just attached: its bytes are at hand, so it isn't read back. */
export function put(chat: string, path: string, u: Uint8Array) { const at = place(chat, path); if (at) hold(at.key, u); }
/** The picture if it is at hand. */
export function get(chat: string, src: string): Shown | null {
  const at = place(chat, src), it = at ? held.get(at.key) : null;
  if (it) { held.delete(at!.key); held.set(at!.key, it); used.set(at!.key, Date.now()); }
  return it ?? null;
}
/** As many held as may be, all of them in use just now: one more would only put out another, which is then asked for again. */
export const full = () => held.size >= KEEP && Date.now() - (used.get(held.keys().next().value!) ?? 0) < 5000;
/** Read one that isn't at hand: whether it can be shown now. As a page comes up its files, or the chat's host, aren't
 *  there yet: tried again for a few seconds. */
export function load(chat: string, src: string): Promise<boolean> {
  if (!IMAGE_NAME.test(src) || /^[a-z][a-z0-9+.-]*:/i.test(src) && !src.startsWith("browser:/")) return Promise.resolve(false);
  const id = `${chat}\n${src}`;
  let p = reading.get(id);
  if (!p) reading.set(id, p = (async () => {
    for (let i = 0; i < TRIES; i++) {
      if (i) await new Promise((ok) => setTimeout(ok, WAIT_MS));
      const at = place(chat, src);
      if (!at) continue;
      if (held.has(at.key)) return !!held.get(at.key);
      try { const e = epoch, u = await at.read(); return e === epoch && !!hold(at.key, u); } catch {}
    }
    return false;
  })().finally(() => reading.delete(id)));
  return p;
}

/** Whether `src` names something that is no file here: another site, a mail address. */
export const elsewhere = (src: string) => /^\s*(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(src);
/** A picture that is in the text itself (data:), as it's shown where the text is read (safe-html.ts); undefined: another. */
export const inText = (src: string): string | null | undefined => (/^\s*data:/i.test(src) ? safeImage(src, { remote: false }) : undefined);
/** The path that `src`, an address in the file at `path`, names in the same place; null: it isn't one of that place's. */
export function besideFile(path: string, src: string): string | null {
  if (elsewhere(src)) return null;
  let p = src.split(/[?#]/)[0];
  try { p = decodeURIComponent(p); } catch {}
  const at = p.startsWith("/") ? [] : path.split("/").slice(1, -1);
  for (const n of p.split("/")) if (n === "..") { if (!at.length) return null; at.pop(); } else if (n && n !== ".") at.push(n);
  return p ? `/${at.join("/")}` : null;
}
// ---- a Markdown file's own pictures, those that are files beside it ("plots/a.png") or anywhere else in its place
let docs = 0;
/** …read a few at a time of each place, the others in line (a line's next: null when it isn't wanted any more). */
const AT_ONCE = 4, LOOK_MS = 1000, lines = new Map<string, { on: number; next: (() => Promise<unknown> | null)[] }>();
function inLine(place: string, read: () => Promise<unknown> | null) {
  let l = lines.get(place);
  if (!l) lines.set(place, l = { on: 0, next: [] });
  const line = l, go = () => {
    while (line.on < AT_ONCE && line.next.length) {
      const p = line.next.shift()!();
      if (p) { line.on++; void p.finally(() => { line.on--; go(); }); }
    }
  };
  line.next.push(read);
  go();
}
/** Of the file at `path`, wherever that is by now. `get`: one that's at hand; one that isn't is read from `loc`, and `ready` told once it's there. One that changes there is
 *  read again, the one before shown until then; `again`: all of them are. `end`: all let go. */
export function picturesOf(loc: FileLocation | undefined, path: () => string, ready: () => void) {
  const id = `file ${++docs}\n`, asked = new Set<string>(), stop = new AbortController();
  // (each as it was last read (version null: it wasn't there), how often it was asked for, and the folders followed)
  const read = new Map<string, { version: string | null; sha: string }>(), turn = new Map<string, number>(), offs = new Map<string, () => void>();
  let over = false, frame = 0, wait = 0;
  const drawn = () => { frame ||= requestAnimationFrame(() => { frame = 0; if (!over) ready(); }); };
  const gone = (p: string) => { read.set(p, { version: null, sha: "" }); if (held.has(id + p)) { drop(id + p); drawn(); } };
  const follow = (p: string) => { const dir = p.slice(0, p.lastIndexOf("/")); if (!offs.has(dir)) offs.set(dir, loc!.onChange(look, p)); };
  const ask = (p: string) => {
    const e = epoch, n = (turn.get(p) ?? 0) + 1, on = () => !over && e === epoch && turn.get(p) === n;
    asked.add(p); turn.set(p, n); follow(p);
    // (one that's too large isn't asked for again; one that couldn't be read is, when the text is drawn anew)
    inLine(loc!.id, () => (!on() ? null : loc!.read(p, { max: FILE_BYTES_MAX, signal: stop.signal }).then(({ bytes, version, sha256: sha }) => {
      if (!on()) return;
      const was = read.get(p);
      read.set(p, { version, sha });
      if (was?.sha === sha && held.has(id + p)) return;
      if (hold(id + p, bytes) || was) drawn();
    }, (err) => {
      if (!on()) return;
      if (err?.code !== "too_large") asked.delete(p); else if (held.has(id + p)) { drop(id + p); drawn(); }
      if (isGone(err)) gone(p);
    })));
  };
  // (told that something changed there: which of them did is asked, LOOK_MS after it at the soonest)
  const look = () => {
    if (over || wait || !read.size) return;
    wait = window.setTimeout(async () => {
      try {
        for (const v of await loc!.versions([...read.keys()])) {
          const now = "version" in v ? v.version : null, was = read.get(v.path);
          if (over || !was || now === was.version) continue;
          if (now === null) gone(v.path); else { was.version = now; ask(v.path); }
        }
      } catch {} finally { wait = 0; } // (away: told again once it's back)
    }, LOOK_MS);
  };
  const where = (src: string): string | null => {
    const p = besideFile(path(), src);
    return p && IMAGE_NAME.test(p) ? p : null;
  };
  return {
    get(src: string): Shown | null {
      const p = where(src), it = p === null ? null : held.get(id + p);
      if (it || p === null || !loc || over || asked.has(p) || asked.size >= KEEP) return it ?? null;
      ask(p);
      return null;
    },
    /** every one read again from where it is */
    again() { for (const p of [...asked]) if (read.has(p)) ask(p); else asked.delete(p); drawn(); },
    /** as many as may be added at once (false: said) */
    few: (n: number) => n <= ATTACH_MAX || (toast(ATTACH_COPY.tooMany), false),
    /** One pasted or dropped, saved beside the file under a name that's free: its Markdown; null: said why not. */
    async add(f: File, width?: number): Promise<string | null> {
      if (f.size > FILE_BYTES_MAX) return toast(ATTACH_COPY.fileTooBig(f.size)), null;
      let u: Uint8Array;
      try { u = new Uint8Array(await f.arrayBuffer()); } catch { return toast(ATTACH_COPY.failed(ATTACH_COPY.why.read)), null; }
      const type = imageType(u);
      if (!type) return toast(ATTACH_COPY.notImage), null;
      if (!loc) return toast(ATTACH_COPY.failed(ATTACH_COPY.why.other)), null;
      // (nothing in its name that means something in the text or in an address)
      const name = safeName(f.name).replace(/[&<>"\\#?%:]/g, "_").replace(IMAGE_NAME, "") || "image", dir = path().slice(0, path().lastIndexOf("/") + 1), e = epoch;
      for (let n = 1; n <= 200; n++) {
        const own = `${name}${n > 1 ? `-${n}` : ""}.${type.ext}`;
        let made: { version: string };
        try { made = await (loc.createByPerson ?? loc.create).call(loc, dir + own, u); }
        catch (err: any) {
          if (err?.code === "exists") continue;
          return toast(ATTACH_COPY.failed(Object.hasOwn(ATTACH_COPY.why, err?.code ?? "") ? ATTACH_COPY.why[err.code] : `${loc.label} didn't take it.`)), null;
        }
        if (!over && e === epoch) { hold(id + dir + own, u); asked.add(dir + own); read.set(dir + own, { version: made.version, sha: "" }); follow(dir + own); }
        return ATTACH_COPY.picture(name, own, width);
      }
      return toast(ATTACH_COPY.failed(ATTACH_COPY.why.exists)), null;
    },
    /** One saved when its text was no longer being written in: said, as it's in no text. */
    late(md: string) { toast(`Saved beside ${path().slice(path().lastIndexOf("/") + 1)}, but not put in its text: ${md}`, 8000); },
    end() { over = true; stop.abort(); clearTimeout(wait); for (const off of offs.values()) off(); for (const k of [...held.keys()]) if (k.startsWith(id)) drop(k); },
  };
}

// ---- a message being drawn: what it asks for, and drawn again once what was missing is read
let now: { chat: string; missing: Set<string> } | null = null;
/** For the Markdown of the message being drawn (safe-html.ts's `picture`). */
export const shown = (src: string): Shown | null => {
  if (!now) return null;
  const it = get(now.chat, src);
  if (!it) now.missing.add(src);
  return it;
};
/** Each entry: when it was last drawn again for a picture read, and those asked for so far. */
const redrawn = new Map<string, { at: number; asked: Set<string> }>();
export function drawing<T>(chat: string, entry: string, draw: () => T, again: () => void): T {
  const was = now, me = (now = { chat, missing: new Set<string>() });
  try { return draw(); } finally {
    now = was;
    const ask = [...me.missing].filter((s) => { const at = place(chat, s); return !at || !held.has(at.key); });
    const id = `${chat}\n${entry}`, its = redrawn.get(id) ?? { at: 0, asked: new Set<string>() }, just = Date.now() - its.at < 5000;
    if (ask.length) redrawn.set(id, its);
    // (one asked for already isn't read again a moment after the entry was drawn again: with more pictures than are held it
    //  would never end. One that's new to it, a second picture sent right after the first, always is; and each is shown as
    //  it comes: one that can't be read keeps none of the others waiting)
    for (const s of ask) if (!just || !its.asked.has(s)) {
      its.asked.add(s);
      void load(chat, s).then((ok) => { if (ok) { its.at = Date.now(); again(); } else its.asked.delete(s); });
    }
  }
}
// (another person, or the hosts let go: nothing of a host's stays)
let epoch = 0;
if (typeof window !== "undefined") window.addEventListener(HOSTS_FORGOTTEN, () => { epoch++; for (const k of [...held.keys()]) if (!k.startsWith("/")) drop(k); });
