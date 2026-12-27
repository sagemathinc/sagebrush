// TimeTravel's versions of the hosts' files, for every browser paired with them: host-timetravel.ts, a file of its own,
// fetched once a host is listed (host-files.ts). Here: what the page asks of it.
import type { HostConn } from "../../workspace/hostlink/host-location";
import { ownerNow } from "../../workspace/hostlink/sign-out";
import { everywhereOn } from "../../workspace/tt-on";
import type { Left, Side } from "../../workspace/tt-carry";
import type { TreeAddr } from "../../workspace/files-tree";

type Mod = typeof import("../host-timetravel");
let loading: Promise<Mod> | null = null, here: { of: string; v: Promise<import("../host-timetravel").HostVersions> } | null = null;
const load = () => (loading ??= (import(/* @vite-ignore */ new URL("./host-timetravel.js", import.meta.url).href) as Promise<Mod>).catch((e) => { loading = null; throw e; }));
const hash = async (s: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))), (x) => x.toString(16).padStart(2, "0")).join("").slice(0, 32);
let mine: () => Side | null = () => null;
/** What gives My files as a volume (my-files.ts). */
export const myFilesAre = (f: () => Side | null) => { mine = f; };
/** Those of the hosts of whoever is signed in. */
function versions() {
  const of = ownerNow() ?? "";
  if (here?.of !== of) {
    void here?.v.then((v) => v.again.stop(), () => {});
    // (never another account's My files, whoever is signed in by then)
    const it = (here = { of, v: load().then(async (m) => new m.HostVersions(of && (await hash(of)), () => ((ownerNow() ?? "") === of ? mine() : null))) });
    it.v.catch(() => { if (here === it) here = null; });
  }
  return here.v;
}
/** A host's from now on. Returns what ends it. */
export function followVersions(id: string, conn: HostConn): () => void {
  if (!everywhereOn()) return () => {};
  let over = false, stop = () => {}, timer: ReturnType<typeof setTimeout> | undefined;
  const go = () => void versions().then((v) => { if (!over) stop = v.follow(id, conn); }, () => { if (!over) timer = setTimeout(go, 30_000); });
  go();
  return () => { over = true; clearTimeout(timer); stop(); };
}
/** A file or folder has another name now, or another place. */
export const versionsMoved = (from: TreeAddr, to: TreeAddr) => void here?.v.then((v) => { v.moved(); return v.again.moved(from, to); }).catch((e) => console.warn("history:", e));
/** Whether the file at a place's path is another one by now than what is kept here under `key` (a host's; of no other place is
 *  that known), `ms` waited at most: host-timetravel.ts. */
export async function anotherFile(key: string, leave?: () => Promise<unknown>, ms = 3000): Promise<boolean> {
  if (!everywhereOn() || !key.startsWith("place:machine:")) return false;
  // (once it's begun it's waited for)
  let asked = true, begun = false;
  const p = versions().then((x) => x.another(key, () => asked, async () => { begun = true; await leave?.(); })).catch((e) => { console.warn("history:", e); return false; });
  return Promise.race([p, new Promise<boolean>((ok) => setTimeout(() => { if (begun) return ok(p); asked = false; ok(false); }, ms))]);
}
/** Before a sign-out: what no host has yet, sent, `ms` at most. */
export const flushVersions = async (ms: number) => { await here?.v.then((v) => v.flush(ms), () => {}); };
/** …and what of it stays here then, in words ("": nothing). */
export async function versionsWait(): Promise<string> {
  const n = (await here?.v.then((v) => v.waiting()).catch(() => 0)) ?? 0;
  return !n ? "" : `Past versions (TimeTravel) of ${n === 1 ? "a file" : `${n} files`} on your hosts haven't reached ${n === 1 ? "its host" : "them"} yet. They stay in this browser and go there once it's paired again.`;
}
/** Files copied from one place to another, or about to go from there: their versions go along. How many files' didn't
 *  (`left`), and of how many more they will once they can (`later`: noted, tt-again.ts). */
export async function versionsAlong(from: string, to: string, files: { from: string; to: string }[]): Promise<{ left: number; later: number }> {
  const m = await load(), v = await versions(), l: Left[] = [], left = await m.carry(v.side(from), v.side(to), files, undefined, (x) => l.push(x));
  const later = l.length ? await v.again.keep(from, to, l) : 0;
  return { left: left.length - later, later };
}
