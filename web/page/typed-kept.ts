// What is typed in a page that can't open this browser's files (its workspace) isn't saved, and the page asks for a
// reload.  It is kept over that reload in the tab's own sessionStorage, and made a notebook of its own by the next page
// here that has the files open: never put over the notebook it was typed in, which may have been changed meanwhile.
// Nothing here may keep a page from starting: the storage may be blocked, and Web Locks need https.

import { awayFrom, filesLocked, firstAccountHere, othersSinceKept, pageSeen, sameTurn, signedInHere, SIGNED_IN_EVENT, SIGNED_IN_KEY, turnNow, type Seen } from "../workspace/signed-in";

const KEY = "sagebrush-typed";
/** `seen`: the last account that had been signed in as its page began. `whose`: the account signed in all the while that page
 * was there; "" if nobody was for some of it, or another. `apart`: the files here were closed for some of it, an account's
 * that wasn't signed in. (An older page wrote no `whose`, one before it no `apart` either, and the first no `seen`.) */
type Kept = { id: string; doc: any; seen?: Seen; apart?: boolean; whose?: string };
const read = (at: Storage): Kept[] => { try { const l = JSON.parse(at.getItem(KEY) ?? "[]"); return Array.isArray(l) ? l.filter((k) => typeof k?.id === "string" && k.doc?.cells?.length) : []; } catch { return []; } };
const write = (at: Storage, l: Kept[]) => (l.length ? at.setItem(KEY, JSON.stringify(l)) : at.removeItem(KEY));
let whose = signedInHere() ?? "", closed = filesLocked();
const turn = turnNow();
// (a frozen tab hears late that somebody went, when they may be in again: by what the event says, and by whose turn it is, for
// one that heard nothing)
const look = (ev?: Event) => {
  const e = ev?.type === "storage" ? (ev as StorageEvent) : null, other = e?.key === SIGNED_IN_KEY && (e.oldValue !== whose || e.newValue !== whose);
  if (other || signedInHere() !== whose || !sameTurn(turn)) whose = "";
  closed ||= filesLocked();
};
if (typeof addEventListener === "function") for (const e of ["storage", SIGNED_IN_EVENT]) addEventListener(e, look);
/** Whether `k` doesn't say that it was typed as `owner`, whose the files here are (null: nobody's): then the person is asked. */
const unsure = (k: Kept, owner: string | null) => k.apart === true || (owner !== null && !(k.apart === false && k.whose === owner) && !firstAccountHere(owner, k.seen));
const storage = (): Storage | null => { try { return sessionStorage; } catch { return null; } };
/** Without what a run or a picture put there: every cell's own text */
const texts = ({ doc, ...k }: Kept): Kept => ({ ...k, doc: { ...doc, cells: doc.cells.map(({ outputs: _o, attachments: _a, ...c }: any) => c) } });

/** What a person writes of `doc`: its name and its cells, without results */
export const written = (doc: any) => JSON.stringify([doc.name ?? "", (doc.cells ?? []).map((c: any) => [c.type ?? "code", c.code ?? "", c.attachments ?? 0])]);

/** `doc()`: the document shown, if what is written in it can't be saved from this page; else null.  Kept as the page goes
 * away; taken back if it is shown again as it was (the back button), its text still in it.  With more written by the time it
 * goes away again, it is another one: the next page may have made a notebook of the first already. */
export function keepTyped(doc: () => any) {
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
      look();
      const kept = [...others(), { id, doc: d, seen: pageSeen(), apart: closed, whose }];
      // (too large: without any's outputs and pictures.  Too large even so: what is kept already stays as it is, and for
      // this one the browser has asked before leaving)
      try { write(at, kept); } catch { write(at, kept.map(texts)); }
    } catch (e) { console.warn("typed text:", e); }
  });
  addEventListener("pageshow", (ev) => { if (ev.persisted) try { write(at, others()); } catch {} });
}

/** Each kept document given to `make`, the oldest first, and let go once that has resolved; one that can't be made stays
 * for the next page.  One page at a time: another of this tab (a frame), or a tab opened from it, whose storage begins as
 * a copy of this one's, may have the same; `make` is told each one's `id`, to make it once.  `owner`: the account whose
 * the files are, if one's: what was typed with another in since its page began stays where it is, and `left` is told (so for
 * one that doesn't say, where another was ever in).
 * `ask` is told of what doesn't say that it's that account's, which stays where it is too: `said`, the words for it, and
 * `take`, the person's word that it is made here, as the others are. If that fails, it's told of it again, in other words. */
export async function typedKept(make: (doc: any, id: string) => Promise<unknown>, owner: string | null, left: () => void, ask: (said: string, take: () => Promise<void>) => void) {
  const at = storage();
  if (!at || !read(at).length) return;
  const locked = (f: () => Promise<void>) => (navigator.locks ? navigator.locks.request("sagebrush-typed", f) : f());
  const one = async (k: Kept): Promise<boolean> => {
    try {
      await make(k.doc, k.id);
      write(at, read(at).filter((x) => x.id !== k.id));
      return true;
    } catch (e) { console.warn("typed text:", e); return false; }
  };
  const nameOf = (k: Kept) => `"${String(k.doc.name || "Untitled").slice(0, 200)}"`;
  const asking = (k: Kept, said: string) => ask(said, async () => {
    let made = false;
    await locked(async () => { made = await one(k); });
    if (!made) asking(k, `${nameOf(k)} couldn't be added to your files. It's still kept in this tab.`);
  });
  await locked(async () => {
    for (const k of read(at)) {
      if (owner && (k.seen ? othersSinceKept(k.seen, owner) : awayFrom(owner, null))) left();
      else if (unsure(k, owner)) asking(k, `${nameOf(k)} was changed in this tab${k.apart || k.seen?.out ? " while you were signed out" : ", and that couldn't be saved"}. It isn't in your files.`);
      else await one(k);
    }
  });
}
