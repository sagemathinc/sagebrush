// "Was this you?": the browsers that came in at the person's hosts and that nobody has answered for. Which ones are asked
// about, in what words, and what a No has done at each host. No drawing and no connection here (page/new-browser.ts has both).
// - A host says for each device whether it's answered for, and whether this browser may answer (host/docs/protocol.md). One
//   that says neither is an older host: it's asked about nothing, and nothing is promised of it.
// - One browser at several hosts is one question only where its `identity` is one that this page has itself found in the
//   account's keys (`known`). A host's word isn't enough: one that isn't honest could give a browser of its making the
//   identity of another, and one Yes would answer for both. A name proves nothing, so two of one name are two questions.
// - What a browser calls itself is text from a stranger: short, on one line, and always said to be its own word.

/** a device as a host lists it, of what's read here */
export type Came = { key: string; code: string; name: string; at: number; last: number; identity?: string; answered?: boolean; mayAnswer?: boolean; current: boolean; /** the codes of those it let in there, at any remove */ letIn: string[]; /** its request is over: no code lets it in till it asks again */ over?: Over };
/** too many wrong codes, or nobody typed it in time; it has asked as often as it may today: the host counts
 *  and says it. After the first two it may ask again. */
export type Over = "tries" | "time" | "asked";
const OVERS: readonly unknown[] = ["tries", "time", "asked"];
export const readOver = (x: unknown): Over | undefined => (OVERS.includes(x) ? (x as Over) : undefined);
export const mayAskAgain = (o: Over): boolean => o !== "asked";
/** …to one that the person said no to. */
export const lockedOut = (host: string): string => `This browser was locked out of ${host}.`;
/** How many the host turned away without asking anybody, in its last day. */
export const readAway = (x: unknown): number => (isMap(x) && typeof x.turnedAway === "number" && Number.isSafeInteger(x.turnedAway) && x.turnedAway > 0 ? x.turnedAway : 0);
export const awayWords = (n: number, host: string): string => `${host} turned ${n} more away today, without asking you.`;
/** A device's code as a host gave it, in a command the person is to paste: only if it's nothing but a code. */
export const forCommand = (code: string): string => (/^[A-Za-z0-9][A-Za-z0-9: -]*$/.test(code) ? code : "");
export type AtHost = { host: string; name: string; /** connected now */ on: boolean; devices: Came[] };
export type Ask = { id: string; name: string; /** when it came in first */ at: number; last: number; hosts: { host: string; name: string; key: string; code: string; letIn: string[]; on: boolean; over?: Over }[] };

const NAME_MAX = 40;
/** What a browser calls itself, as it may be shown: on one line, nothing that isn't seen or that turns the writing's direction. */
export function calledItself(x: unknown): string {
  const s = typeof x === "string" ? x.normalize("NFC").replace(/[\p{C}\p{Zl}\p{Zp}]/gu, " ").replace(/\s+/gu, " ").trim() : "";
  const l = [...s];
  return l.length > NAME_MAX ? `${l.slice(0, NAME_MAX - 1).join("").trimEnd()}…` : s;
}
const isMap = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const time = (x: unknown) => (typeof x === "number" && Number.isFinite(x) && x > 0 ? x : 0);
const text = (x: unknown, max: number) => (typeof x === "string" && x.length > 0 && x.length <= max ? x : undefined);
/** A host's answer to device.list, as far as it can be read. */
export function readCame(x: unknown): Came[] {
  const l = isMap(x) && Array.isArray(x.devices) ? x.devices : [];
  return l.flatMap((d): Came[] => {
    const key = isMap(d) ? text(d.key, 200) : undefined, code = isMap(d) ? text(d.fingerprint, 80) : undefined;
    if (!isMap(d) || !key || !code) return [];
    const identity = text(d.identity, 200), over = readOver(d.over);
    return [{ key, code, name: calledItself(d.name), at: time(d.added), last: time(d.lastUsed), current: d.current === true, letIn: Array.isArray(d.letIn) ? d.letIn.filter((c): c is string => typeof c === "string" && c.length <= 80) : [],
      ...(identity ? { identity } : {}), ...(over ? { over } : {}), ...(typeof d.answered === "boolean" ? { answered: d.answered } : {}), ...(typeof d.mayAnswer === "boolean" ? { mayAnswer: d.mayAnswer } : {}) }];
  });
}
/** Whether the host keeps this at all: it says so of every device. */
export const keeps = (l: Came[]): boolean => l.length > 0 && l.every((d) => d.answered !== undefined);

/** What this browser is to ask the person, the last to come first. A browser that isn't answered for itself asks nothing. */
export function asksOf(hosts: AtHost[], known: (identity: string) => boolean = () => false): Ask[] {
  const out = new Map<string, Ask>();
  for (const h of hosts) {
    if (!keeps(h.devices) || h.devices.find((d) => d.current)?.answered !== true) continue;
    for (const d of h.devices) {
      if (d.current || d.answered !== false || d.mayAnswer !== true) continue;
      const id = d.identity && known(d.identity) ? `id ${d.identity}` : `at ${h.host} ${d.key}`, was = out.get(id), its = { host: h.host, name: h.name, key: d.key, code: d.code, letIn: d.letIn, on: h.on, ...(d.over ? { over: d.over } : {}) };
      if (!was) out.set(id, { id, name: d.name, at: d.at, last: d.last, hosts: [its] });
      else { was.hosts.push(its); if (d.at && (!was.at || d.at < was.at)) was.at = d.at; if (d.last > was.last) { was.last = d.last; was.name = d.name || was.name; } }
    }
  }
  return [...out.values()].sort((a, b) => b.at - a.at || a.id.localeCompare(b.id));
}

const and = (l: string[]) => (l.length > 1 ? `${l.slice(0, -1).join(", ")} and ${l.at(-1)}` : l[0] ?? "");
/** The question's one sentence. `when`: a time as this page writes them. */
export const question = (a: Ask, when: (at: number) => string): string =>
  `A new browser asks to come in on ${and(a.hosts.map((h) => h.name))}${a.at ? ` ${when(a.at)}` : ""}: ${a.name || "without a name"}. Was this you?`;
/** What a host said to a code: let in; not, with so many tries left; the request is over; or it said something else. */
export type Said = { is: "in" } | { is: "wrong"; left: number } | { is: "over"; why: Over } | { is: "no" };
export function readSaid(x: unknown): Said {
  if (!isMap(x)) return { is: "no" };
  const why = readOver(x.over);
  return x.answered === true ? { is: "in" } : why ? { is: "over", why } : typeof x.left === "number" && Number.isInteger(x.left) && x.left > 0 ? { is: "wrong", left: x.left } : { is: "no" };
}
/** The request is over, on the browser that is asked, and on the one that asked. */
export const overWords = (why: Over): string => (why === "asked" ? "It has asked too often today. Only that computer's own command lets it in now." : `${why === "tries" ? "Too many wrong codes" : "Nobody typed its code in 10 minutes"}, so it can't come in with this request. It can ask again.`);
export const overHere = (why: Over, host: string): string => (why === "asked" ? `This browser has asked too often today. To let it in on ${host}, type this on that computer:` : `${why === "tries" ? "Too many wrong codes were typed" : "Nobody typed the code in 10 minutes"}. This browser isn't let in on ${host}.`);
/** Several at once: one notice, this many rows, the rest counted. */
export const ROWS = 3;

/** What a No came to at one host. `in`: the person let it in there before the No got there, so it stays; `refused`: the host said no, in its own words; `away`: it isn't connected; `none`: it
 *  didn't answer, so nobody knows. */
export type Out = { host: string; name: string; is: "out" | "away" | "refused" | "none" | "in"; said?: string; code: string; /** those it let in that stay, by the person's word or since the host kept them */ stay: number };
/** …in words: never that it's locked out where that isn't known. */
export function outWords(o: Out, command: string): { text: string; bad: boolean; done: boolean } {
  const stay = o.stay ? ` ${o.stay === 1 ? "One it let in is" : `${o.stay} it let in are`} still there.` : "";
  if (o.is === "out") return { text: `Locked out of ${o.name}.${stay}`, bad: !!o.stay, done: !o.stay };
  if (o.is === "away") return { text: `${o.name} isn't connected: it can still get in there. It's locked out as soon as ${o.name} is back and this page is open.`, bad: true, done: false };
  if (o.is === "in") return { text: `NOT locked out of ${o.name}: it was let in there in the meantime. To lock it out, type this on that computer: ${command}`, bad: true, done: false };
  if (o.is === "none") return { text: `${o.name} didn't answer, so it may still get in there. It's tried again.`, bad: true, done: false };
  return { text: `NOT locked out of ${o.name}${o.said ? `: ${o.said}` : ""}. Type this on that computer: ${command}`, bad: true, done: false };
}

/** The locking out that isn't done: kept in this browser until each host has confirmed it, a line per host and key. */
export type Due = { host: string; name: string; key: string; code: string; since: number };
export function readDue(x: string | null): Due[] {
  try {
    const l: unknown = JSON.parse(x ?? "[]");
    return (Array.isArray(l) ? l : []).flatMap((d) => { const host = text(d?.host, 80), name = text(d?.name, 80), key = text(d?.key, 200), code = text(d?.code, 80); return host && name && key && code ? [{ host, name, key, code, since: time(d.since) }] : []; });
  } catch { return []; }
}
export const withDue = (l: Due[], d: Due): Due[] => [...l.filter((x) => x.host !== d.host || x.key !== d.key), d];
export const withoutDue = (l: Due[], host: string, key: string): Due[] => l.filter((x) => x.host !== host || x.key !== key);
