// The drafts of a .tex that another version of this editor left in this browser, in databases of its own (hostlink/tex-kept.ts)
// and in the page's records of typed text (agents/page/kept-files.ts), found as the file is opened: they're drafts of other
// writers to the saver (autosave.ts recover), which puts one in the editor, or asks, or keeps each as a version. They go once
// what they say is kept elsewhere. None is too old: how long it was here, nobody could see it.
import { dropTex, FILE_KEPT, SETTLED, texDown, texKept, type TexRow } from "../workspace/hostlink/tex-kept";
import { filesBound, othersSinceKept } from "../workspace/signed-in";
import { sha256Hex } from "../workspace/sha256-hex";
import type { Draft, DraftStore } from "./autosave";

/** Where the document is: its place (hosts' "machine:…", this browser's "browser"), and its path there or, of this browser's
 *  files, its id. */
export type KeptAt = { place: string; path?: string; id?: string };
type Found = TexRow & { db?: string; key?: string };
const WRITER = "kept:", LOCK = "sb-file-kept-", CLOSING_MS = 1500;

/** Whether a text kept of a file at `place` is of whom this browser's files are now. */
function theirs(place: string, v: { of?: string; seen?: any }): boolean {
  if (place !== "browser") return true;
  const of = filesBound();
  return of === null ? !v.of : v.of === of || (!v.of && !!v.seen && !othersSinceKept(v.seen, of));
}
/** The page's records of the file, by the same drafts' ids. */
function records(at: KeptAt): Found[] {
  const l: Found[] = [];
  for (const key of Object.keys(localStorage)) if (key.startsWith(FILE_KEPT)) try {
    const [place, path, id] = JSON.parse(key.slice(FILE_KEPT.length)), row = JSON.parse(localStorage.getItem(key)!);
    if (place === at.place && (at.id && row.fid ? row.fid === at.id : path === at.path) && typeof row.text === "string" && typeof row.at === "number" && (row.as ?? "text") === "text") l.push({ ...row, file: "", id, place, key });
  } catch {}
  return l;
}
/** The drafts a page that is open has: they're its own. (One just closed may take a moment to end.) */
async function openOnes(ids: string[]): Promise<Set<string>> {
  for (const end = Date.now() + CLOSING_MS; ; await new Promise((ok) => setTimeout(ok, 100))) {
    const q = await navigator.locks?.query().catch(() => null), held = new Set((q?.held ?? []).map((x) => x.name ?? "")), l = ids.filter((id) => held.has(LOCK + id));
    if (!l.length || Date.now() > end) return new Set(l);
  }
}

/** `s`, which finds those of document `fid` too. */
export function alsoKept(s: DraftStore, fid: string, at: KeptAt): DraftStore {
  const found = new Map<string, Found[]>(), names = [at.id, at.path].filter((x) => x !== undefined).map((x) => JSON.stringify([at.place, x]));
  const find = async (now?: { text: string; rev: number }): Promise<Draft[]> => {
    const all: Found[] = [...(await texKept().catch(() => [])).filter(({ row }) => names.includes(row.file)).map(({ db, row }) => ({ ...row, db })), ...records(at)].filter((r) => theirs(r.place, r));
    found.clear();
    if (!all.length) return [];
    const open = await openOnes(all.map((r) => r.id)), sha = now && (await sha256Hex(new TextEncoder().encode(now.text)));
    // (one typed on from another has what that one had)
    const over = (r: Found) => all.some((x) => x.id !== r.id && x.was?.some((w) => w.id === r.id && w.at >= r.at));
    for (const r of all) if (!open.has(r.id) && !over(r)) found.set(WRITER + r.id, [...(found.get(WRITER + r.id) ?? []), r].sort((a, b) => b.at - a.at));
    return [...found].map(([writerId, [r]]) => {
      // (put in and saved only over the text it was typed on, or over a write of its own that landed as its page went)
      const mine = !r.old && !!now && (r.base === sha || (!!r.sent && r.sent.text === now.text && r.sent.on !== sha));
      return { fid, writerId, gen: 1, path: at.path ?? "", baseRev: mine ? now!.rev : -1, text: r.text, t: r.at, ...(r.down ? { down: 1 as const } : {}) };
    });
  };
  return {
    put(d) {
      const its = found.get(d.writerId)?.filter((r) => r.db);
      if (!d.writerId.startsWith(WRITER)) return s.put(d);
      return (async () => { if (!its?.length || !(await Promise.all(its.map((r) => texDown(r.db!, r.file, r.id)))).every(Boolean)) throw new Error("it isn't there any more"); })();
    },
    async drop(f, writer, upTo) {
      const its = found.get(writer);
      if (!its) return s.drop(f, writer, upTo);
      found.delete(writer);
      for (const r of its) for (const x of [{ id: r.id, at: r.at }, ...(r.was ?? [])]) {
        // (noted, for a tab that has a copy of its own still)
        try { const k = SETTLED + x.id; if (!(Number(localStorage.getItem(k) ?? 0) >= x.at)) localStorage.setItem(k, String(x.at)); } catch {}
        if (r.db) await dropTex(r.db, r.file, x.id, x.at).catch(() => {});
      }
      for (const r of its) if (r.key) try { if (!(JSON.parse(localStorage.getItem(r.key) ?? "{}").at > r.at)) localStorage.removeItem(r.key); } catch {}
    },
    async all(f, now) {
      const l = await s.all(f, now);
      return f === fid ? l.concat(await find(now).catch(() => [])) : l;
    },
  };
}
