// The question of folder_close, made by this host (away-asks.ts keeps it): one yes for all of its folders. Here is what's said of each,
// in which order they go, and the one word at the end.
import { quote } from "../checks/checks.ts";
import type { AwayLook } from "./away.ts";
import type { Part } from "./away-asks.ts";
import { under } from "../files/place.ts";

export const CLOSE_LIMITS = { folders: 20, why: 200, ttlMs: 24 * 3_600_000, afterNoMs: 6 * 3_600_000, clockMs: 5 * 60_000, /** a folder begins within this of the yes */ waitMs: 24 * 3_600_000, /** …and is to be through within this, as measured: the site takes no yes that's 14 days old, and a browser or the line may be away for some */ doneMs: 10 * 24 * 3_600_000 };
/** What isn't stored of a folder, as it can be made again. `how`: a name to show, never run by us */
export type Cleaned = { path: string; files: number; bytes: number; frees: number | null; how: string };
/** What an agent said that a folder is for (folder_keep) */
export type KeepNote = { who: string; note: string; until?: number };
/** Beside what a look says of a folder. last: the newest change in it, ms; frees: about how much comes free (a file with another name
 *  elsewhere counts nothing); null: not known. into: folders elsewhere with links into it, which are in this question before it. trees: worktrees elsewhere that need it */
export type CloseFacts = { path: string; last: number | null; frees: number | null; why: string; cleaned: Cleaned[]; kept: KeepNote[]; into: number; /** the folders of this question that have links into it: a yes to it is one to them too */ before: string[]; trees: number };
/** What the look at the whole disk knows of one folder. null: it doesn't know, and the folder stays */
export type Around = { last: number | null; frees: number | null; /** of the folders in it that can be made again, by their paths in it */ again?: Record<string, number>; /** the folders elsewhere with links into it */ into: string[]; trees: number };
export type Sum = { files: number; bytes: number; frees: number | null; cleaned: number };
export type RoomAll = { need: number; free: number | null; max: number | null };

/** (invisible signs and those that change the direction could make one line look like another) */
export const visible = (s: string) => s.replace(/[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Zl}\p{Zp}\u115f\u1160\u3164\uffa0\u2800\ufe00-\ufe0f]/gu, " ").replace(/\s+/g, " ").trim();

const HOW: Record<string, string> = { node_modules: "npm install", ".venv": "making the Python environment again", ".virtualenv": "making the Python environment again", target: "cargo build", __pycache__: "running it" };
export const howMade = (path: string) => HOW[path.split("/").pop()!] ?? "the program that made it";
export const cleanedOf = (l: Pick<AwayLook, "again">, a: Around): Cleaned[] => l.again.map((x) => ({ path: x.path, files: x.files, bytes: x.bytes, frees: a.again?.[x.path] ?? null, how: howMade(x.path) }));
export const sumOf = (f: { files: number; bytes: number; frees?: number | null; cleaned?: Cleaned[] }[]): Sum => ({
  files: f.reduce((n, x) => n + x.files, 0), bytes: f.reduce((n, x) => n + x.bytes, 0),
  frees: f.some((x) => x.frees == null) ? null : f.reduce((n, x) => n + x.frees!, 0), cleaned: f.reduce((n, x) => n + (x.cleaned ?? []).reduce((m, c) => m + c.bytes, 0), 0),
});

/** The folders in an order in which none goes before one that has links into it; and those that can't go, with why. A folder that one
 *  outside of the question needs stays, and then so does what it needs in turn. */
export function inOrder(folders: string[], into: (folder: string) => string[]): { order: string[]; stay: Map<string, string[]> } {
  const stay = new Map<string, string[]>(), holds = (f: string) => into(f).filter((x) => !under(x, f));
  const home = (x: string) => folders.find((f) => !stay.has(f) && under(x, f));
  for (let more = true; more;) {
    more = false;
    for (const f of folders) if (!stay.has(f)) { const by = holds(f).filter((x) => home(x) === undefined); if (by.length) { stay.set(f, by); more = true; } }
  }
  const order: string[] = [], left = folders.filter((f) => !stay.has(f));
  while (left.length) {
    const i = left.findIndex((f) => holds(f).every((x) => order.includes(home(x)!)));
    // (each has a link into another: none can go first)
    if (i < 0) { for (const f of left) stay.set(f, holds(f)); break; }
    order.push(...left.splice(i, 1));
  }
  return { order, stay };
}

export const size = (n: number) => { const [d, u] = n >= 999.5e6 ? [1e9, "GB"] : n >= 999.5e3 ? [1e6, "MB"] : [1e3, "KB"], x = n / d; return `${x < 9.95 ? x.toFixed(1) : Math.round(x)} ${u}`; };
const many = (n: number) => `${n} folder${n === 1 ? "" : "s"}`;
const GONE = new Set<string>(["trashed", "removed"]);
/** Nothing of it goes on by itself any more. */
export const OVER = new Set<string>(["stays", "trashed", "removed", "saved", "stopped", "unclear", "unknown"]);

/** The one word to the agent when all is over. `not`: those that were never begun, each with why. */
export function overText(o: { parts: Part[]; facts: ({ folder: string; bytes: number } & Partial<CloseFacts>)[]; not: { folder: string; why: string }[]; disk?: { before: number | null; now: number | null } }, q: (s: string) => string): string {
  const its = (p: Part) => o.facts.find((f) => f.folder === p.folder), gone = o.parts.filter((p) => GONE.has(p.state ?? "")), here = o.parts.filter((p) => p.state === "saved"), rest = o.parts.filter((p) => !gone.includes(p) && !here.includes(p));
  const cleaned = (p: Part) => (its(p)?.cleaned ?? []).filter((c) => p.leave?.includes(c.path)).reduce((n, c) => n + c.bytes, 0), sum = (l: Part[], f: (p: Part) => number) => l.reduce((n, p) => n + f(p), 0);
  const c = sum(gone, cleaned), stored = sum(gone, (p) => (its(p)?.bytes ?? 0)) - c, bin = gone.filter((p) => p.state === "trashed");
  const out = [gone.length ? `Closed ${many(gone.length)}: ${gone.map((p) => q(p.folder)).join(", ")} (${size(Math.max(0, stored))} stored${c ? `, ${size(c)} cleaned and not stored` : ""}). folder_open brings one back.` : "No folder was closed."];
  if (bin.length) out.push(`${bin.length === gone.length ? "They lie" : `${many(bin.length)} of them lie${bin.length === 1 ? "s" : ""}`} in the Trash, so the room comes free only when the person empties it.`);
  if (gone.length && o.disk?.before != null && o.disk.now != null) out.push(`Free on this disk before: ${size(o.disk.before)}, now: ${size(o.disk.now)} (others write there too).`);
  if (here.length) out.push(`Stored whole, as ${here.length === 1 ? "it was when it was" : "they were when they were"} compared, and not taken from this disk: ${here.map((p) => q(p.folder)).join(", ")}. Only the person moves ${here.length === 1 ? "it" : "them"} to the Trash: don't delete ${here.length === 1 ? "it" : "them"} yourself.`);
  const not = [...rest.map((p) => ({ folder: p.folder, why: p.why ?? "", state: p.state })), ...o.not.map((x) => ({ ...x, state: "stays" as const }))];
  if (not.length) out.push(`Not closed: ${not.map((x) => `${q(x.folder)}${x.state === "stays" ? " (nothing was taken from it)" : x.state === "stopped" ? " (stopped: look whether it's in its place before you work in it)" : " (what became of it isn't known: look before you work in it)"}${x.why ? `: ${x.why}` : ""}`).join("; ")}.`);
  return out.join(" ");
}
export const names = (l: string[], n = 3) => `${l.slice(0, n).map((x) => quote(x, 200)).join(", ")}${l.length > n ? ` and ${l.length - n} more` : ""}`;
