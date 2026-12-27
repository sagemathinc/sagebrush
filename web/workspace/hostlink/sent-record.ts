// The messages to the hosts' chats whose fate isn't known, as this browser keeps them for all its pages (HOST_SENT): each
// tab has its own copy of the ones it knows (host-chats.ts), and this record is what they go by, however many there are.
//   - What became of one is written at once: taken back, or settled (its host has it; or it's the person's again and its
//     host knows). A settled one's id stays for a while, so that a tab that slept through it doesn't take one that is
//     missing here for its own to send: missing says nothing, for the storage may be full, or have been cleared.
//   - Before a tab sends one again by itself, or by hand, it looks here. One that isn't its own to send any more isn't sent.
//   - One tab only gives a message back to the person, in one box: the one that gets its lock (claim).
// Two tabs that send the same one again do no harm: it has one id, and its host runs it once.
import { HOST_SENT } from "./sign-out";

/** What another page made of one: the person took it back there; its host has it; it's over, its words the person's. */
export type Fate = "taken" | "there" | "back";
/** `alone`: its chat's draft was too long to keep it. `doubt`: it's shown in the chat, in doubt, sent then. `held`: it
 *  waits for its host, which was offline as it was written, then (`doubt` too, for a page from before there were these).
 *  `steer`: guidance for a turn (`turn`: that one's id). `passed`: one sent after it is there. `taken`: the person took it back, and
 *  its host hasn't said it knows (`told`: it's too old to, and the person was told). `done`: settled, only its id is kept. */
export type KeptSent = { host: string; chat: string; id: string; text: string; at: number; alone?: true | 1; doubt?: number; held?: number; steer?: true; turn?: string; passed?: true; taken?: true | 1; told?: true; done?: "there" | "back" };
const WEEK = 7 * 86_400_000, DONE_MAX = 200, IN_BOX_MAX = 50, CHARS_MAX = 512 * 1024;
/** how long a tab that gave one back keeps the others from it: until they've surely heard */
const HEARD_MS = 5000;

/** What's kept: of the last week; and however long, what has words that are nowhere else, for it's in its chat, waiting or
 *  in doubt, or was too long for the draft. (One over a while in doubt goes back in the box, never to the host.) */
export function readSent(): KeptSent[] {
  try {
    const v = JSON.parse(localStorage.getItem(HOST_SENT) ?? "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x?.id === "string" && typeof x.host === "string" && (Date.now() - x.at < WEEK || (!x.done && (!!x.alone || (!x.taken && (typeof x.held === "number" || typeof x.doubt === "number")))))) : [];
  } catch { return []; }
}
/** …written: all that are in doubt or taken back (the chats bound them); of the ones in a box, the latest, and of the
 *  settled. False: the storage didn't take it, and what was there is there still. */
export function writeSent(l: KeptSent[]): boolean {
  const unsure = (x: KeptSent) => !x.done && (x.doubt !== undefined || x.taken), size = (x: KeptSent) => JSON.stringify(x).length, sure = l.filter(unsure);
  let room = CHARS_MAX - sure.reduce((n, x) => n + size(x), 0);
  const all = [...sure, ...l.filter((x) => !x.done && !unsure(x)).slice(-IN_BOX_MAX).reverse().filter((x) => (room -= size(x)) > 0).reverse(), ...l.filter((x) => x.done).slice(-DONE_MAX)];
  const s = all.length ? JSON.stringify(all) : null;
  try { if (s !== null) localStorage.setItem(HOST_SENT, s); else localStorage.removeItem(HOST_SENT); return localStorage.getItem(HOST_SENT) === s; } catch { return false; }
}
/** Whether a message's words are in the record, read back; or it's settled there, and nothing has to keep them. */
export const hasSent = (id: string, text: string): boolean => readSent().some((x) => x.id === id && (!!x.done || x.text === text));
const fate = (x: KeptSent | undefined): Fate | undefined => x?.done ?? (x?.taken ? "taken" : undefined);
/** What became of one, as far as any page has written. */
export const fateOf = (id: string): Fate | undefined => fate(readSent().find((x) => x.id === id));
/** …of each that something became of. */
export const fates = (): Map<string, Fate> => new Map(readSent().flatMap((x) => { const f = fate(x); return f ? [[x.id, f] as const] : []; }));

/** One that waits for its host from now on: written at once, so the browser may die, and the other tabs have it too. False:
 *  there's no room for it. */
export function keepHeld(m: { host: string; chat: string; id: string; text: string; held: number }): boolean {
  writeSent([...readSent().filter((x) => x.id !== m.id), { ...m, at: Date.now(), doubt: m.held }]);
  return readSent().some((x) => x.id === m.id && x.held === m.held && x.text === m.text);
}

/** One that goes to its host now: written before it leaves the box or the list it waited in, as one in doubt, so it's in its
 *  chat again if the browser dies on the way, and goes once, for it has its id. (One that waits, or is settled, is there.)
 *  False: there's no room for it, and it's to stay where it was too. */
export function keepGoing(m: { host: string; chat: string; id: string; text: string; steer?: boolean; turn?: string }): boolean {
  const l = readSent(), at = Date.now();
  if (l.some((x) => x.id === m.id && (x.done || x.taken || x.held !== undefined))) return true;
  writeSent([...l.filter((x) => x.id !== m.id), { host: m.host, chat: m.chat, id: m.id, text: m.text, at, doubt: at, ...(m.steer ? { steer: true as const } : {}), ...(m.turn ? { turn: m.turn } : {}) }]);
  return hasSent(m.id, m.text);
}
/** …which didn't go, for certain: its words are the box's. */
export function notGoing(id: string) {
  const l = readSent(), now = l.filter((x) => x.id !== id || x.done || x.taken || x.held !== undefined);
  if (now.length < l.length) writeSent(now);
}
/** Chats that are no more, and what was on its way to them. */
export function dropSent(chats: string[]) {
  const l = readSent(), now = l.filter((x) => x.done || !chats.includes(x.chat));
  if (now.length < l.length) writeSent(now);
}

/** One taken back whose words the box couldn't be given in the storage: they stay here, and come to the box after a reload.
 *  In one write, no longer than what it takes the place of, so there's always room for it. False: it isn't here. */
export function takenAlone(m: { host: string; chat: string; id: string; text: string }): boolean {
  const l = readSent(), was = l.find((x) => x.id === m.id);
  if (was?.done) return true;
  if (!was?.taken || !was.alone) writeSent([...l.filter((x) => x !== was), { host: m.host, chat: m.chat, id: m.id, text: m.text, at: was?.at ?? Date.now(), taken: 1, alone: 1 }]);
  return readSent().some((x) => x.id === m.id && !!x.taken && !!x.alone);
}
/** …the box has them now. */
export function notAlone(id: string) {
  const l = readSent(), x = l.find((y) => y.id === id);
  if (!x?.alone || !x.taken) return;
  delete x.alone; x.at = Date.now();
  writeSent(l);
}

/** What became of one here, for the other pages: at once. (One settled that was never written concerns none of them.) */
export function shareFate(m: { host: string; chat: string; id: string; text: string }, f: Fate) {
  const l = readSent(), i = l.findIndex((x) => x.id === m.id), was = l[i];
  if (was?.done || (f !== "taken" && !was) || (f === "taken" && was?.taken)) return;
  const at = Date.now(), x: KeptSent = f === "taken" ? { ...m, at, taken: true } : { host: m.host, chat: m.chat, id: m.id, text: "", at, done: f };
  writeSent([...l.filter((y) => y !== was), x]);
}
/** May this page give one back to the person? undefined: yes, and no other will; else what became of it. */
export async function claim(id: string): Promise<Fate | undefined> {
  const was = fateOf(id), locks = typeof navigator === "undefined" ? undefined : navigator.locks;
  if (was || !locks) return was;
  const mine = await new Promise<boolean>((r) => {
    locks.request(`sb-sent:${id}`, { ifAvailable: true }, (lock) => { r(!!lock); return lock ? new Promise<void>((done) => setTimeout(done, HEARD_MS)) : undefined; }).catch(() => r(true));
  });
  return mine ? fateOf(id) : "taken";
}
