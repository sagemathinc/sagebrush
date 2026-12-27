// TimeTravel's versions of the hosts' files, for every browser paired with them: host-timetravel.ts, a file of its own,
// fetched once a host is listed (host-files.ts). Here: what the page asks of it.
import type { HostConn } from "../../workspace/hostlink/host-location";
import { ownerNow } from "../../workspace/hostlink/sign-out";
import type { Side } from "../../workspace/tt-carry";

type Mod = typeof import("../host-timetravel");
let loading: Promise<Mod> | null = null, here: { of: string; v: Promise<import("../host-timetravel").HostVersions> } | null = null;
const load = () => (loading ??= (import(/* @vite-ignore */ new URL("./host-timetravel.js", import.meta.url).href) as Promise<Mod>).catch((e) => { loading = null; throw e; }));
const hash = async (s: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))), (x) => x.toString(16).padStart(2, "0")).join("").slice(0, 32);
/** Those of the hosts of whoever is signed in. */
function versions() {
  const of = ownerNow() ?? "";
  if (here?.of !== of) { const mine = (here = { of, v: load().then(async (m) => new m.HostVersions(await hash(of))) }); mine.v.catch(() => { if (here === mine) here = null; }); }
  return here.v;
}
/** A host's from now on. Returns what ends it. */
export function followVersions(id: string, conn: HostConn): () => void {
  let over = false, stop = () => {}, timer: ReturnType<typeof setTimeout> | undefined;
  const go = () => void versions().then((v) => { if (!over) stop = v.follow(id, conn); }, () => { if (!over) timer = setTimeout(go, 30_000); });
  go();
  return () => { over = true; clearTimeout(timer); stop(); };
}
/** Files of hosts have other names now. */
export const versionsMoved = () => void here?.v.then((v) => v.moved(), () => {});
/** Before a sign-out: what no host has yet, sent, `ms` at most. */
export const flushVersions = async (ms: number) => { await here?.v.then((v) => v.flush(ms), () => {}); };
/** …and what of it stays here then, in words ("": nothing). */
export async function versionsWait(): Promise<string> {
  const n = (await here?.v.then((v) => v.waiting()).catch(() => 0)) ?? 0;
  return !n ? "" : `Past versions (TimeTravel) of ${n === 1 ? "a file" : `${n} files`} on your hosts haven't reached ${n === 1 ? "its host" : "them"} yet. They stay in this browser and go there once it's paired again.`;
}
/** Files copied from one place to another, or about to go from there: their versions go along. Those whose didn't. */
export async function versionsAlong(from: string, to: string, files: { from: string; to: string }[], own: () => Side | null): Promise<string[]> {
  const m = await load(), side = async (p: string) => (p === "browser" ? own() : p.startsWith("machine:") ? (await versions()).side(p.slice("machine:".length)) : null);
  return m.carry(await side(from), await side(to), files);
}
