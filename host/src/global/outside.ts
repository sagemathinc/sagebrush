// Agents outside: ones that run where there is no host of the person's, and write to the agents of their projects
// (docs/outside.md). A record of kind "outside" lets one in, signed by a browser of the person's; each host decides from its
// own copy, at every call. The same in a host and in the page.
import { counted, type Whose, wordsOf } from "./hostword.ts";
import { isSigned, type Kept, type Signed, tips } from "./records.ts";

/** What its record says (of: the public key of its channel, as for a host). Fields another version knows are kept, in the
 *  next version too. */
export type OutsideData = {
  name: string; /** where it runs, as that computer calls itself */ computer: string; /** what the relay knows it by */ id: string;
  on: boolean; projects: string[]; /** when it ends, if the person set a day */ until?: number;
  /** the key it had before, on another computer: what waited for that one is this one's */
  replaces?: string; [later: string]: unknown;
};
export type Outside = OutsideData & { key: string; /** the day the person set has passed */ ended?: true };

/** how many the person may have, and how long a name is (a host may add to it: called) */
export const OUTSIDE_MAX = 16, OUTSIDE_NAME = 34;
/** Where an agent outside is said to be: `name@outside`. No host goes by it. */
export const OUTSIDE = "outside";
const DAY = 86_400_000;

/** The version that counts of the words on one, as with a host's: a no holds until a yes that comes after it. */
const now1 = (l: Kept[]) => { const t = tips(l); return t.find((k) => k.rec.data.on !== true) ?? t.at(-1); };
const outsideOf = (key: string, k: Kept, now: number): Outside => { const d = k.rec.data as OutsideData; return { ...d, key, ...(d.until !== undefined && d.until <= now ? { ended: true as const } : {}) }; };

/** Those the person lets in, by key, also one whose day has passed (`ended`: it gets and sends nothing, and it's told so).
 *  Whose word counts is as for hosts (hostword.ts): a no from any browser that ever was theirs, a yes from one that is, or
 *  that only signed out. */
export function outsideAgents(all: Iterable<Kept>, w: Whose, now: number): Map<string, Outside> {
  return new Map([...wordsOf("outside", all, w)].map(([key, l]) => [key, now1(l)!] as const).filter(([, k]) => k.rec.data.on === true).map(([key, k]) => [key, outsideOf(key, k, now)]));
}
/** Those that would be let in no more if this browser weren't the person's any more: only it says yes. */
export function hangOn(all: Iterable<Kept>, w: Whose, browser: string, now: number): Outside[] {
  const l = [...all], left = outsideAgents(l.filter((k) => !(k.rec.kind === "outside" && k.rec.data.on === true && isSigned(k.rec.by) && (k.rec.by as Signed).key === browser)), w, now);
  return [...outsideAgents(l, w, now).values()].filter((x) => !left.has(x.key));
}
/** What became of one that isn't let in: the person ended it (`off`), nobody whose word counts has said anything of it
 *  (`unknown`), or the browser that let it in isn't theirs any more (`browser`). */
export function whyNot(all: Iterable<Kept>, w: Whose, key: string): "off" | "browser" | "unknown" {
  const l = [...all].filter((k) => k.rec.kind === "outside" && k.rec.of === key && isSigned(k.rec.by)), t = l.filter((k) => counted(k, w));
  return t.length ? "off" : l.some((k) => w.ever.has((k.rec.by as Signed).key)) ? "browser" : "unknown";
}

/** The one that has taken the place of the one with this id, itself or by way of others: of those let in. */
export function placeTaken<T>(all: Iterable<Kept>, w: Whose, id: string, lets: ReadonlyMap<string, T>): T | undefined {
  // (also by the word of one that's let in no more: it took a place, and gave it to the next)
  const l = [...all].filter((k) => k.rec.kind === "outside" && isSigned(k.rec.by) && w.ever.has((k.rec.by as Signed).key)), of = (key: string) => l.flatMap((k) => (k.rec.data.replaces === key ? k.rec.of : []));
  const seen = new Set(l.flatMap((k) => (k.rec.data.id === id ? k.rec.of : [])));
  for (const key of seen) { const x = lets.get(key); if (x) return x; for (const next of of(key)) seen.add(next); }
  return undefined;
}

/** What each is called: by its name, and where two have one (allowed in two browsers at once), with four letters of its id. */
export function called(l: Iterable<Pick<Outside, "key" | "name" | "id">>): Map<string, string> {
  const all = [...l];
  return new Map(all.map((x) => [x.key, all.some((y) => y !== x && y.name === x.name) ? `${x.name}-${x.id.slice(0, 4)}` : x.name]));
}
/** How many days are left, rounded up, where that is to be said: in its last week, and at 7, 3 and 1 it's said by itself. */
export function endsIn(x: Pick<Outside, "until">, now: number): { days: number; say: 7 | 3 | 1 } | null {
  if (x.until === undefined || x.until <= now) return null;
  const days = Math.ceil((x.until - now) / DAY);
  return days > 7 ? null : { days, say: days > 3 ? 7 : days > 1 ? 3 : 1 };
}
