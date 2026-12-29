// The messages to the hosts' chats whose fate isn't known, as this browser keeps them for all its pages (HOST_SENT): each
// tab has its own copy of the ones it knows (host-chats.ts), and this record is what they go by, however many there are.
//   - What became of one is written at once: taken back, or settled (its host has it; or it's the person's again and its
//     host knows). A settled one's id stays for a while, so that a tab that slept through it doesn't take one that is
//     missing here for its own to send: missing says nothing, for the storage may be full, or have been cleared.
//   - Before a tab sends one again by itself, or by hand, it looks here. One that isn't its own to send any more isn't sent.
//   - One tab only gives a message back to the person, in one box: the one that gets its lock (claim), and has it till
//     what became of the message is written. The others wait for that: a lock that's taken says nothing of the message.
//   - Before a page asks its host whether it ever had one, its words are here twice (keepAsked). A page from before there
//     were these writes that it's over, or taken back, without having its words, as it hears the host say so: while the
//     second is here, that says nothing, and the message is in doubt.
// Two tabs that send the same one again do no harm: it has one id, and its host runs it once.
import { HOST_SENT } from "./sign-out";

/** What another page made of one: the person took it back there; its host has it; it's over, its words the person's. */
export type Fate = "taken" | "there" | "back";
/** `alone`: its words belong in its chat's box, whose draft doesn't have them yet (too long, or no room): there after a
 *  reload. `going`: written as it left the box, and nothing has made it one in doubt. `doubt`: it's shown in the chat, in doubt, sent then. `steer`:
 *  guidance for a turn (`turn`: that one's id). `passed`: it doesn't go by itself any more, for one sent
 *  after it is there, or one sent before it went back to the box. `taken`: the person took it back, and
 *  its host hasn't said it knows (`told`: it's too old to, and the person was told). `done`: settled, only its id is kept; and of one whose
 *  words are in the box when it was `sent`, and how those are known there (`len`, `sum`).
 *  `gave`: it went back to the box by itself, so nothing that was sent after it goes without it. */
export type KeptSent = { host: string; chat: string; id: string; text: string; at: number; alone?: true; doubt?: number; held?: number; steer?: true; turn?: string; passed?: true; taken?: true; told?: true; done?: "there" | "back"; asked?: number; in?: string; sent?: number; len?: number; sum?: number; gave?: true; going?: true };
const WEEK = 7 * 86_400_000, DONE_MAX = 200, IN_BOX_MAX = 50, CHARS_MAX = 512 * 1024;
/** how long a tab that gave one back keeps the others from it: until they've surely heard */
const HEARD_MS = 5000;
/** how often, and how many times, one looks whether another is done with it: longer than a host is waited for */
const BUSY_MS = 100, BUSY_LOOKS = 100;

/** What's kept: of the last week; and whatever its age, one that waits or is in doubt till its host has it or the person takes
 *  it back, and one too long for its chat's draft. (`held`: since when one waits, as another version of the page writes it.) */
export function readSent(): KeptSent[] {
  try {
    const v = withoutThere(JSON.parse(localStorage.getItem(HOST_SENT) ?? "[]"));
    return Array.isArray(v) ? unsettled(v.filter((x) => typeof x?.id === "string" && typeof x.host === "string" && (Date.now() - x.at < WEEK || (!x.done && (!!x.alone || (!x.taken && (typeof x.held === "number" || typeof x.doubt === "number"))))))) : [];
  } catch { return []; }
}
/** The second copy of one. An older page keeps it as it is, whatever its age and however many there are, for it's in doubt
 *  (`doubt`); and as its chat is under another name (`in`), that page shows it nowhere and sends it nowhere. */
const SECOND = "-asked", second = (x: KeptSent) => x.id.endsWith(SECOND);
/** What's in the storage, without the second copy of one that its host has, whoever wrote so: an older page leaves it there,
 *  and it would outlast the word of that. Gone from the storage too, as it's read. */
function withoutThere(v: any): any {
  if (!Array.isArray(v)) return v;
  const there = new Set(v.filter((x) => x?.done === "there").map((x) => x.id + SECOND)), l = there.size ? v.filter((x) => !there.has(x?.id)) : v;
  if (l.length < v.length) try { localStorage.setItem(HOST_SENT, JSON.stringify(l)); } catch {}
  return l;
}
/** …with those in doubt still of which only an older page says that they're over: as old as they are (`asked`). */
function unsettled(l: KeptSent[]): KeptSent[] {
  for (const s of l.filter(second)) {
    const id = s.id.slice(0, -SECOND.length), i = l.findIndex((x) => x.id === id), x = l[i];
    if (x && (x.done === "there" || !(x.done || x.taken))) continue;
    const now: KeptSent = { host: s.host, chat: s.in ?? s.chat, id, text: s.text, at: s.at, doubt: s.asked ?? s.at, ...(s.steer ? { steer: true } : {}), ...(s.turn ? { turn: s.turn } : {}), ...(s.passed ? { passed: true } : {}) };
    if (x) l[i] = now; else l.push(now);
  }
  return l;
}
/** One in doubt that its host is asked for now: its words are here till a page knows what became of it. */
export function keepAsked(m: { host: string; chat: string; id: string; text: string; at?: number; steer?: boolean; turn?: string; passed?: boolean }) {
  const l = readSent(), at = Date.now(), id = m.id + SECOND;
  if (!l.some((x) => x.id === id)) writeSent([...l, { host: m.host, chat: undefined as never, in: m.chat, id, text: m.text, at, doubt: at, asked: m.at ?? 0, ...(m.steer ? { steer: true as const } : {}), ...(m.turn ? { turn: m.turn } : {}), ...(m.passed ? { passed: true as const } : {}) }]);
}
/** The kept ones a page loaded now has to know of, those without an answer in the order they were sent, whichever page
 *  wrote them first. */
export const sentHere = (): KeptSent[] => { const l = readSent().filter((x) => !second(x)), when = (x: KeptSent) => x.doubt ?? x.held ?? x.at; return l.sort((a, b) => when(a) - when(b)); };
/** …written: all that wait, are in doubt or taken back (the chats bound them); of the ones in a box, the latest, and of the
 *  settled. False: the storage didn't take it, and what was there is there still. */
export function writeSent(l: KeptSent[]): boolean {
  const unsure = (x: KeptSent) => !x.done && (x.doubt !== undefined || x.held !== undefined || x.taken || x.alone || second(x)), size = (x: KeptSent) => JSON.stringify(x).length, sure = l.filter(unsure);
  let room = CHARS_MAX - sure.reduce((n, x) => n + (second(x) ? 0 : size(x)), 0);
  const all = [...sure, ...l.filter((x) => !x.done && !unsure(x)).slice(-IN_BOX_MAX).reverse().filter((x) => (room -= size(x)) > 0).reverse(), ...l.filter((x) => x.done).slice(-DONE_MAX)];
  const s = all.length ? JSON.stringify(all) : null;
  try { if (s !== null) localStorage.setItem(HOST_SENT, s); else localStorage.removeItem(HOST_SENT); return localStorage.getItem(HOST_SENT) === s; } catch { return false; }
}
/** Whether a message's words are in the record, read back; or it's settled there, and nothing has to keep them. */
export const hasSent = (id: string, text: string): boolean => readSent().some((x) => x.id === id && (!!x.done || x.text === text));
/** One that goes to its host now: written before it leaves the box, as one in doubt, so it's in its chat again if the browser
 *  dies on the way, and goes once, for it has its id. False: there's no room for it, and it has to stay where it was too. */
export function keepGoing(m: { host: string; chat: string; id: string; text: string; steer?: boolean; turn?: string }): boolean {
  const l = readSent(), was = l.find((x) => x.id === m.id), at = Date.now();
  if (was?.done || was?.taken) return true;
  writeSent([...l.filter((x) => x !== was), { host: m.host, chat: m.chat, id: m.id, text: m.text, at, doubt: at, going: true, ...(was?.sent === undefined ? {} : { sent: was.sent }), ...(m.steer ? { steer: true as const } : {}), ...(m.turn ? { turn: m.turn } : {}) }]);
  return hasSent(m.id, m.text);
}
/** The words of one that came back are in its chat's box now, as stored: they needn't come to it from here. */
export function notAlone(id: string) {
  const l = readSent(), x = l.find((y) => y.id === id);
  if (!x?.alone || x.done) return;
  delete x.alone;
  writeSent(l);
}
const fate = (x: KeptSent | undefined): Fate | undefined => x?.done ?? (x?.taken ? "taken" : undefined);
/** What became of one, as far as any page has written. */
export const fateOf = (id: string): Fate | undefined => fate(readSent().find((x) => x.id === id));
/** …of each that something became of. */
export const fates = (): Map<string, Fate> => new Map(readSent().flatMap((x) => { const f = fate(x); return f ? [[x.id, f] as const] : []; }));

/** One sent before these (at `sent`, in `chat`) goes back to its box: from now on no page sends them by itself, nor others
 *  sent after it in that chat, which its page may not know of (and which are so; with those that went back like that). */
export function keepStay(ids: string[], chat: string, sent: number) {
  const its = new Set(ids.flatMap((id) => [id, id + SECOND])), after = (x: KeptSent) => (x.in ?? x.chat) === chat && (x.asked ?? x.doubt ?? 0) > sent;
  const l = readSent(), on = l.filter((x) => (its.has(x.id) || after(x)) && !x.passed && !fate(x) && x.doubt !== undefined);
  if (on.length) writeSent(l.map((x) => (on.includes(x) ? { ...x, passed: true as const } : x)));
}
export const staying = (): Set<string> => new Set(readSent().filter((x) => (fate(x) ? x.gave : x.passed && x.doubt !== undefined)).map((x) => x.id));
/** Whether one sent at `at` in a chat was sent after one that went back to its box by itself, and before that did: so it
 *  doesn't go without it, whichever page has it, and whether or not it was in the record then. */
export function behind(): (chat: string, at: number) => boolean {
  const l = readSent().filter((x) => x.gave && x.done === "back" && x.sent !== undefined);
  return (chat, at) => l.some((x) => x.chat === chat && x.sent! < at && at < x.at);
}

/** What a page that goes keeps: its own (`mine`), as what the others have written of them says; and those of the others.
 *  `known`: the ids it knows, its own or not any more. */
export function asKept(mine: (KeptSent & { /** it knows it only as words in the box, from before */ boxed?: true })[], known: { has(id: string): boolean }): { its: KeptSent[]; others: KeptSent[] } {
  const kept = readSent(), of = new Map(kept.map((x) => [x.id, x])), its: KeptSent[] = [], here = new Set(mine.map((x) => x.id)), stay = new Set<string>();
  for (const { boxed, ...x } of mine) {
    const k = of.get(x.id);
    // (settled in another tab: so it is, whatever this one knows of it; or sent again there, and in doubt)
    if (k?.done) continue;
    if (boxed && x.doubt === undefined && k && !k.taken && k.doubt !== undefined) { stay.add(x.id); continue; }
    // (or taken back there)
    if (x.doubt !== undefined && k?.taken) { delete x.doubt; x.taken = true; }
    // (sent again there, and back: that's when it was sent)
    if (x.doubt === undefined && k?.sent !== undefined) { x.sent = Math.max(k.sent, x.sent ?? 0); if (k.gave) x.gave = true; }
    its.push(x);
  }
  return { its, others: kept.filter((x) => x.done || stay.has(x.id) || (!known.has(x.id) && !here.has(x.id))) };
}

const sumOf = (t: string) => { let h = 2166136261; for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619); return h >>> 0; };
const marks = (text: string, sent?: number) => (text && sent !== undefined ? { sent, len: text.length, sum: sumOf(text) } : {});
/** One that didn't go, for certain: its words are in the box, and every page can tell where. */
export function keepFailed(m: { host: string; chat: string; id: string; text: string; sent?: number; alone?: true }) {
  const l = readSent(), was = l.find((x) => x.id === m.id);
  if (!was?.done && !was?.taken) writeSent([...l.filter((x) => x !== was), { ...m, at: Date.now() }]);
}
/** The messages that came back to a chat's box, on whichever page: when each was sent, and how it's known there. */
export const sentBack = (chat: string): { id: string; sent: number; len: number; is: (text: string) => boolean }[] => readSent().flatMap((x) => {
  if (x.chat !== chat || typeof x.sent !== "number" || !(x.done === "back" || (!x.done && (x.taken || x.doubt === undefined)))) return [];
  const len = x.len ?? x.text.length, sum = x.sum ?? sumOf(x.text);
  return len ? [{ id: x.id, sent: x.sent, len, is: (t: string) => sumOf(t) === sum }] : [];
});

/** What became of one here, for the other pages: at once. (One settled that was never written concerns none of them.) */
export function shareFate(m: { host: string; chat: string; id: string; text: string; sent?: number; gave?: true; alone?: true }, f: Fate) {
  const l = readSent(), i = l.findIndex((x) => x.id === m.id), was = l[i];
  if (was?.done || (f !== "taken" && !was) || (f === "taken" && was?.taken)) return;
  // (it went and its host has it, as most do: no page was in doubt of it)
  if (f === "there" && was!.going && !l.some((x) => x.id === m.id + SECOND)) { writeSent(l.filter((x) => x !== was)); return; }
  const at = Date.now(), x: KeptSent = f === "taken" ? { ...m, at, taken: true } : { host: m.host, chat: m.chat, id: m.id, text: "", at, done: f, ...(f === "back" ? marks(m.text, m.sent ?? was?.sent ?? was?.doubt) : {}), ...(f === "back" && (m.gave || was?.gave) ? { gave: true as const } : {}) };
  writeSent([...l.filter((y) => y !== was && y.id !== m.id + SECOND), x]);
}
/** May this page give one back to the person? `how`: what became of it already; or it's "busy", for another page that's
 *  asking has had it all the while, and nothing is known. Else yes, and no other page may till `free` is called (with true:
 *  what became of it is written, and the others have surely heard a while after). Without either: the browser has no locks. */
export type Claim = { how?: Fate | "busy"; free?: (written: boolean) => void };
export async function claim(id: string): Promise<Claim> {
  const locks = typeof navigator === "undefined" ? undefined : navigator.locks;
  for (let n = 0; ; n++) {
    const was = fateOf(id);
    if (was || !locks) return { how: was };
    const free = await new Promise<((written: boolean) => void) | null | undefined>((r) => {
      locks.request(`sb-sent:${id}`, { ifAvailable: true }, (lock) => lock ? new Promise<void>((done) => r((written) => { if (written) setTimeout(done, HEARD_MS); else done(); })) : void r(null)).catch(() => r(undefined));
    });
    if (free) { const how = fateOf(id); if (how) free(false); return how ? { how } : { free }; }
    if (free === undefined) return {};
    if (n >= BUSY_LOOKS) return { how: "busy" };
    await new Promise((r) => setTimeout(r, BUSY_MS));
  }
}
