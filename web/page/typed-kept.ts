// What is typed in a page that can't open this browser's files (its workspace) isn't saved, and the page asks for a
// reload.  It is kept over that reload in the tab's own sessionStorage, and made a notebook of its own by the next page
// here that has the files open: never put over the notebook it was typed in, which may have been changed meanwhile.
// Nothing here may keep a page from starting: the storage may be blocked, and Web Locks need https.

import { filesLocked, othersSinceKept, pageSeen, type Seen } from "../workspace/signed-in";

const KEY = "sagebrush-typed";
/** `seen`: the account signed in as its page began. `apart`: the files here were closed while it was typed, an account's that
 * wasn't signed in */
type Kept = { id: string; doc: any; seen?: Seen; apart?: boolean };
const read = (at: Storage): Kept[] => { try { const l = JSON.parse(at.getItem(KEY) ?? "[]"); return Array.isArray(l) ? l.filter((k) => typeof k?.id === "string" && k.doc?.cells?.length) : []; } catch { return []; } };
const write = (at: Storage, l: Kept[]) => (l.length ? at.setItem(KEY, JSON.stringify(l)) : at.removeItem(KEY));
const closedAtLoad = filesLocked();
const storage = (): Storage | null => { try { return sessionStorage; } catch { return null; } };
/** Without what a run or a picture put there: every cell's own text */
const texts = ({ doc, ...k }: Kept): Kept => ({ ...k, doc: { ...doc, cells: doc.cells.map(({ outputs: _o, attachments: _a, ...c }: any) => c) } });

/** What a person writes of `doc`: its name and its cells, without results */
export const written = (doc: any) => JSON.stringify([doc.name ?? "", (doc.cells ?? []).map((c: any) => [c.type ?? "code", c.code ?? "", c.attachments ?? 0])]);

/** `doc()`: the document shown, if what is written in it can't be saved from this page; else null.  Kept as the page goes
 * away; taken back if it is shown again as it was (the back button), its text still in it.  With more written by the time it
 * goes away again, it is another one: the next page may have made a notebook of the first already.  `kept(true)`: it is kept
 * here, so nothing else need keep it; `kept(false)`: taken back. */
export function keepTyped(doc: () => any, tell: (kept: boolean) => void = () => {}) {
  const at = storage();
  if (!at) return;
  const newId = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
  let id = newId(), last: string | undefined;
  const others = () => read(at).filter((k) => k.id !== id);
  addEventListener("pagehide", () => {
    try {
      const d = doc();
      if (!d) return;
      const now = written(d);
      if (last !== undefined && last !== now) id = newId();
      last = now;
      const kept = [...others(), { id, doc: d, seen: pageSeen(), apart: closedAtLoad || filesLocked() }];
      // (too large: without any's outputs and pictures.  Too large even so: what is kept already stays as it is, and for
      // this one the browser has asked before leaving)
      try { write(at, kept); } catch { write(at, kept.map(texts)); }
      tell(true);
    } catch (e) { console.warn("typed text:", e); }
  });
  addEventListener("pageshow", (ev) => { if (ev.persisted) try { write(at, others()); tell(false); } catch {} });
}

/** Each kept document given to `make`, the oldest first, and let go once that has resolved; one that can't be made stays
 * for the next page.  One page at a time: another of this tab (a frame), or a tab opened from it, whose storage begins as
 * a copy of this one's, may have the same; `make` is told each one's `id`, to make it once.  `owner`: the account whose
 * the files are, if one's: what was typed with another in since its page began stays where it is, and `left` is told.
 * `ask`, if given, is told of what was typed while these files were closed, which stays where it is too: `take` is then the
 * person's word that it is made here, as the others are. */
export async function typedKept(make: (doc: any, id: string) => Promise<unknown>, owner: string | null = null, left: () => void = () => {}, ask?: (doc: any, take: () => Promise<void>) => void) {
  const at = storage();
  if (!at || !read(at).length) return;
  const locked = (f: () => Promise<void>) => (navigator.locks ? navigator.locks.request("sagebrush-typed", f) : f());
  const one = async (k: Kept) => {
    try {
      await make(k.doc, k.id);
      write(at, read(at).filter((x) => x.id !== k.id));
    } catch (e) { console.warn("typed text:", e); }
  };
  await locked(async () => {
    for (const k of read(at)) {
      if (owner && (!k.seen || othersSinceKept(k.seen, owner))) left();
      // (kept before `apart` was: nobody was signed in then)
      else if (ask && (k.apart ?? !!(owner && k.seen?.out))) ask(k.doc, () => locked(() => one(k)));
      else await one(k);
    }
  });
}
