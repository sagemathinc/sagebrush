// Whether an agent has what it was being given as its host ended (chats/chats.ts, found). Its program's own record of the
// conversation says so, the one it goes on from: what's in there it has, also if it hadn't answered yet; what isn't, it
// never had and never will. The host notes where that record ended before it gives anything (`Mark`), and after a restart,
// when the program has ended too (left.ts), reads only what came after. What can't be told is "unknown", never a guess: a
// record that's gone or shorter, a line that says something else, or a computer that was started anew since, whose last
// writes may be lost.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, fsyncSync, openSync, readFileSync, readSync, statSync } from "node:fs";
import { startedAt } from "../kernels/started.ts";

/** Where a program's record of a conversation ended. id: its name for the conversation; in: which of its folders, and f:
 *  which file there, if it had begun one (both only to be known again: no path); at: when; boot: since which start; from: it
 *  had none yet, and begins with a copy of another conversation's as far as this. */
export type Mark = { id?: string; in?: string; f?: string; from?: string; size: number; at: number; boot: string };
export type Has = "has" | "hasnt" | "unknown";
/** What a record says after that place, in its order. said: words the agent was given (own: it reads like what the
 *  program itself tells a model, so it counts only where it's known to be one that was given: by its sum, or, but for "", by
 *  words that begin with `own` too); did: something of its own; anew: its
 *  earlier words were put together, so they can't be told apart any more. */
export type Line = { said: string; own?: string } | { did: true; at?: number } | { anew: true };

export const short = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);
let boot: string | undefined;
/** This start of the computer; "": it doesn't say. */
export function bootNow(): string {
  if (boot !== undefined) return boot;
  try {
    const id = process.platform === "linux" ? readFileSync("/proc/sys/kernel/random/boot_id", "utf8") : process.platform === "darwin" ? spawnSync("/usr/sbin/sysctl", ["-n", "kern.bootsessionuuid"], { encoding: "utf8", timeout: 5000 }).stdout ?? "" : "";
    boot = id.trim() ? short(id.trim()) : "";
  } catch { boot = ""; }
  return boot;
}
export const isMark = (x: any): x is Mark => !!x && typeof x === "object" && Number.isSafeInteger(x.size) && x.size >= 0 && Number.isFinite(x.at) && typeof x.boot === "string" && [x.id, x.in, x.f, x.from].every((v) => v === undefined || typeof v === "string");
export const markOf = (of: { id?: string; in?: string; file?: string | null } = {}): Mark => ({
  ...(of.id === undefined ? {} : { id: of.id }), ...(of.in === undefined ? {} : { in: short(of.in) }), ...(of.file ? { f: short(of.file) } : {}),
  size: of.file ? statSync(of.file).size : 0, at: Date.now(), boot: bootNow(),
});

/** No more of a record is read than this: what was given comes first in it. */
const MOST = 64 << 20;
/** The record's lines after a place, read by `line` (null: one that says nothing here); null: they can't be told. `now`: as
 *  far as it's written, while its program may still write (the last one may be cut off). */
export function linesAfter(file: string, size: number, line: (l: any) => Line | Line[] | null, now = false): Line[] | null {
  let fd: number | undefined;
  try {
    const n = statSync(file).size - size;
    if (n < 0 || n > MOST) return null;
    fd = openSync(file, "r");
    const b = Buffer.alloc(n);
    let got = 0;
    for (let k; got < n && (k = readSync(fd, b, got, n - got, size + got)) > 0;) got += k;
    if (got < n) return null;
    const out: Line[] = [];
    // (a line cut off in the middle says nothing that can be relied on)
    const all = b.toString("utf8").split("\n");
    if (now) all.pop();
    for (const l of all) if (l.trim()) { const x = line(JSON.parse(l)); if (x) out.push(...(Array.isArray(x) ? x : [x])); }
    return out;
  } catch { return null; } finally { if (fd !== undefined) closeSync(fd); }
}

/** The host is stopping, and has ended its programs: a record is as it stays once these have (`pids`, waited for till
 *  `until`), and on the disk, whatever becomes of the computer after. False: not known to be. */
export function settled(pids: readonly number[], file: string | null, until: number): boolean {
  while (pids.some((p) => startedAt(p) !== null)) { if (Date.now() >= until) return false; Bun.sleepSync(5); }
  if (!file) return true;
  let fd: number | undefined;
  try { fd = openSync(file, "r"); fsyncSync(fd); return true; } catch { return false; } finally { if (fd !== undefined) closeSync(fd); }
}

const plain = (s: string) => s.replace(/\s+/g, " ").trim();
/** A text as the agent was given it, to be known again whole. */
export const sumOf = (text: string) => short(plain(text));
/** What it was given: a message's words, which what it was given has in it; and the sum of all of that, where it's known. */
export type Given = { words: string; sum?: string; /** the same for those it was given as one: it has them all, or none */ as?: string; /** it's known to have it: of two with the same words, the line is this one's first */ had?: true };
/** The words in a record that the agent was given, without what its program told it by itself. */
const saidIn = (l: Line[], its: readonly { words: string; sum?: string }[]) => l.flatMap((x) => {
  if (!("said" in x)) return [];
  const s = plain(x.said);
  return x.own === undefined || its.some((y) => short(s) === y.sum || !!x.own && y.words.startsWith(x.own) && s.startsWith(y.words)) ? [s] : [];
});
/** Whether the agent has a turn's messages, which it's given as one: it has them all, or none. l: the record after that
 *  place; null: it can't be told; "none": there's no record, nor was there one then. */
export function hasTurn(l: Line[] | null | "none", its: readonly string[], sum: string | undefined, place: Mark): Has {
  if (l === null) return "unknown";
  if (l === "none") return absent(place);
  const want = its.map(plain).filter(Boolean), said = saidIn(l, [{ words: "", sum }, ...want.map((words) => ({ words }))]);
  if (said.some((s) => short(s) === sum || want.some((w) => s.includes(w)))) return "has";
  // (what the turn before did may be written once that's over: as old as it is)
  return said.length || l.some((x) => "anew" in x || ("did" in x && !(x.at !== undefined && x.at < place.at))) ? "unknown" : absent(place);
}
/** …and each of those put into its running turn, which go one by one. also: what else it was given meanwhile. `certain`: only a
 *  line that's just that says so (its sum): what a new session is told of the chat before may quote the same words. */
export function hasEach(l: Line[] | null | "none", its: readonly Given[], also: readonly Given[], place: Mark, certain = false): Has[] {
  if (l === null || l === "none") return its.map(() => (l ? absent(place) : "unknown"));
  const all = [...its, ...also].map((x) => ({ ...x, words: plain(x.words) })), had = new Set<number>(), more: string[] = [], left = new Set(saidIn(l, all).entries());
  // (each in a line of its own, the longest first: "go on" isn't had because "go on with the tests" is)
  const order = [...all.keys()].sort((a, b) => all[b].words.length - all[a].words.length || Number(!!all[b].had) - Number(!!all[a].had));
  // (…first of all those known whole, by their sums: nothing else is in such a line, whatever words of another's it quotes)
  const whole = (s: string, x: Given) => short(s) === x.sum;
  for (const is of certain ? [whole] : [whole, (s: string, x: Given) => s.startsWith(x.words), (s: string, x: Given) => s.includes(x.words)])
    for (const i of order) if (!had.has(i) && (all[i].words || is === whole)) for (const k of left) if (is(k[1], all[i])) {
      let rest = k[1];
      for (const [j, x] of all.entries()) if (j === i || x.as !== undefined && x.as === all[i].as) { had.add(j); rest = rest.replace(x.words, () => ""); }
      left.delete(k); if (is !== whole) more.push(rest); break;
    }
  const rest = left.size || l.some((x) => "anew" in x) ? "unknown" : absent(place);
  // (Codex is given those together that it refused in its turn: what's beside another's words may be this one)
  return its.map((_, i) => (had.has(i) ? "has" : more.some((s) => s.includes(all[i].words)) ? "unknown" : rest));
}
/** What isn't there was never had, but for a computer that went down since: its last writes may be lost. */
const absent = (p: Mark): Has => (p.boot && p.boot === bootNow() ? "hasnt" : "unknown");
