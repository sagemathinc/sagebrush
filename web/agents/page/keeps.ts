// What a computer's host program can't do yet, known before the person relies on it (the hosts update by themselves, but not
// all, and not at once): whether it keeps their projects, bookmarks and history, which an older one refuses without a word
// to anybody, and whether it has a verb at all.
import type { Reply } from "../../workspace/hostlink/host-client";
import type { HostRecord } from "../../workspace/hostlink/hosts";
import { callerOf, type HostLink, linkOf, ourHosts } from "./host-live";

export type Kind = "project" | "mark" | "seen";
const KINDS: Kind[] = ["project", "mark", "seen"], NO_METHOD = -32601;
/** What a host says to a record of a kind, or with a field, that it doesn't know (host/src/global/records.ts, check). */
const UNREAD = "not a record this version reads";
/** One of each kind that nobody signed. No host keeps it: one that knows the kind says that only the person's own browser
 *  says that, an older one that it can't read it. */
const by = { host: "asks", name: "asks" }, blank = (kind: Kind, of: string, data: object) => ({ v: 2, kind, of, after: [], n: 1, by, data });
const ASKS: Record<Kind, object> = {
  project: blank("project", `pj-${"a".repeat(16)}`, { name: "asks" }),
  mark: blank("mark", `mk-${"0".repeat(32)}`, { kind: "chat", to: "asks" }),
  seen: blank("seen", `sn-${"0".repeat(16)}-2026w01-0`, { device: { id: "asks", name: "asks" }, items: [] }),
};
type Known = { gen: number; run: Promise<void>; /** the kinds it said it doesn't keep */ lacks: Set<Kind>; /** it answered for all of them: the others it keeps */ all: boolean };
/** by host, as it last said: also while it's away */
const known = new Map<string, Known>();
/** Told as that changes. */
export const onKeeps = new Set<() => void>();
const tell = () => { for (const f of [...onKeeps]) { try { f(); } catch (e) { console.warn("keeps:", e); } } };
type Said = { at?: unknown; why?: unknown };
const refusedIn = (r: Reply): Said[] => { const l = (r.result as { refused?: unknown } | undefined)?.refused; return Array.isArray(l) ? l : []; };

/** The one rule, of which every word here is made: whether a host keeps all of these kinds; "open": not known yet. */
function keeps(id: string, kinds: readonly Kind[]): "yes" | "no" | "open" {
  const k = known.get(id);
  return k && kinds.some((x) => k.lacks.has(x)) ? "no" : k?.all ? "yes" : "open";
}
/** Asks a host that has just connected (once for each connection: it may have been updated). */
export function askKeeps(l: HostLink): Promise<void> {
  const id = l.record.id, was = known.get(id), gen = l.gen;
  if (was?.gen === gen) return was.run;
  // (it may have been updated since it said that it can't: not known, until it answers)
  const anew = !!was?.lacks.size, k: Known = { gen, lacks: new Set(), all: !!was?.all && !anew, run: Promise.resolve() };
  known.set(id, k);
  if (anew) tell();
  k.run = (async () => {
    const r = await callerOf(l).call("global.give", { records: KINDS.map((x) => ASKS[x]), ages: [0, 0, 0] }, 30_000).catch((): Reply => ({})), said = refusedIn(r);
    if (known.get(id) !== k) return;
    // (no answer: asked again as it connects again; what it said before stands)
    if (r.error?.code !== NO_METHOD && said.length !== KINDS.length) { if (!r.error) k.gen = -1; if (anew) { k.lacks = new Set([...was.lacks, ...k.lacks]); k.all = was.all; tell(); } return; }
    k.lacks = new Set(KINDS.filter((_, at) => !said.length || said.find((x) => x?.at === at)?.why === UNREAD)); k.all = true;
    tell();
  })();
  return k.run;
}
/** What a host answered as it was given records: one of a kind it knows may have what only a newer one reads. */
export function heardGiven(id: string, records: unknown, r: Reply): void {
  const k = known.get(id), l = Array.isArray(records) ? records : [], no = refusedIn(r).flatMap((x) => (x?.why === UNREAD ? [(l[x.at as number] as { kind?: Kind } | undefined)?.kind] : [])).filter((x): x is Kind => KINDS.includes(x as Kind) && !k?.lacks.has(x as Kind));
  if (!k || !no.length) return;
  k.lacks = new Set([...k.lacks, ...no]);
  tell();
}
/** A host's name, with when it was added where another one has that name too. */
function called(h: HostRecord, all: readonly HostRecord[]): string {
  const twins = all.filter((x) => x.name === h.name), day = { month: "short", day: "numeric", year: "numeric" } as const, at = (o: Intl.DateTimeFormatOptions) => (x: HostRecord) => `added ${new Date(x.paired).toLocaleString("en-US", o)}`;
  const by = [at(day), at({ ...day, hour: "numeric", minute: "2-digit" }), (x: HostRecord) => x.id].find((f) => new Set(twins.map(f)).size === twins.length);
  return twins.length < 2 || !by ? h.name : `${h.name} (${by(h)})`;
}
/** The person's hosts, by name: those that keep these kinds, those that don't, and those that haven't said. */
export function keepers(...kinds: Kind[]): { yes: string[]; no: string[]; open: string[] } {
  const all = { yes: [] as string[], no: [] as string[], open: [] as string[] };
  const hosts = ourHosts() ?? [];
  for (const h of hosts) { all[keeps(h.id, kinds)].push(called(h, hosts)); }
  return all;
}
/** Something was made while a connected host hadn't said whether it keeps it: `say` is told the words of it when
 *  one of those says that it can't. Called before it's made, as being given it may be what one refuses; what it answers with
 *  ends it, if it wasn't made. */
export function saidLater(kind: Kind, what: string, say: (words: string) => void): () => void {
  const ids = (ourHosts() ?? []).filter((h) => linkOf(h).client && keeps(h.id, [kind]) === "open").map((h) => h.id);
  let told = 0;
  const heard = () => {
    const lack = ids.filter((id) => keeps(id, [kind]) === "no").length, left = ids.some((id) => keeps(id, [kind]) === "open" && (ourHosts() ?? []).some((h) => h.id === id));
    if (!left) onKeeps.delete(heard);
    if (lack > told) { told = lack; say(notKept(keepers(kind), what)); }
  };
  if (ids.length) onKeeps.add(heard);
  return () => { onKeeps.delete(heard); };
}
/** …once those that are connected have said, or after a while. */
export async function keepersNow(...kinds: Kind[]) {
  await Promise.race([Promise.all((ourHosts() ?? []).map(linkOf).filter((l) => l.client).map(askKeeps)), new Promise((r) => setTimeout(r, 3000))]);
  return keepers(...kinds);
}
export const names = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);
/** "lab box runs an older host program, which can't keep projects. Update it there." */
export const olderWords = (hosts: string[], what: string) => `${names(hosts)} ${hosts.length > 1 ? "run older host programs" : "runs an older host program"}, which can't ${what}. Update ${hosts.length > 1 ? "them" : "it"} there.`;
/** That things are in this browser: only there, or it isn't known yet whether these keep them too. */
const inBrowser = (open: string[]) => (open.length ? `in this browser. Whether ${names(open)} ${open.length > 1 ? "keep" : "keeps"} them isn't known yet.` : "in this browser only.");
/** What the person should know of things they're about to have kept ("projects"); "": nothing. */
export function notKept({ yes, no, open }: ReturnType<typeof keepers>, what: string): string {
  return !no.length ? "" : `${olderWords(no, `keep ${what}`)} Until then ${what} are kept ${yes.length ? `on ${names(yes)}, and in this browser.` : inBrowser(open)}`;
}
/** Where the bookmarks and the history are kept, under their lists. */
export function whereKept(): string {
  const { yes, no, open } = keepers("mark", "seen"), too = "where your agents can search them", all = "Your bookmarks, with their first lines, and your history are";
  if (!no.length) return yes.length || !open.length ? `${all} also kept on the computers you connected, ${too}.` : `${all} kept in this browser, and on the computers you connected once they're reached, ${too}.`;
  return `${yes.length ? `${all} also kept on ${names(yes)}, ${too}.` : `Your bookmarks and your history are kept ${inBrowser(open)}`} ${olderWords(no, "keep them")}`;
}
/** Whether no computer of theirs keeps them: then another browser never gets them by being paired with the same one. */
export const keptByNone = () => { const k = keepers("mark", "seen"); return k.no.length > 0 && !k.yes.length && !k.open.length; };
/** Whether a host has no such verb: asked with nothing, which every host that has it refuses before it does anything (for
 *  verbs whose conversation must be named). No answer: false, and the call itself says why. */
export async function lacksVerb(l: HostLink, method: "chat.clear" | "agentfile.export"): Promise<boolean> {
  const r = await callerOf(l).call(method, {}, 5000).catch((): Reply => ({}));
  return r.error?.code === NO_METHOD;
}
