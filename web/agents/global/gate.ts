// Whose the shared notes and board that a tab has open are, asked at every way in and out of them. A page hears of a change
// of account a moment after it (page/signed-out.ts), a tab behind much later, and what it has open is the last one's till
// then. So nothing here waits to be told: one gate is made before anything is opened (index.ts), it reads the storage at
// each question, and these have no other way:
//   - what is stored: read, or written, in the transaction itself, and once more after what is read (stored.ts)
//   - what is in memory: every reader of the copy (copy.ts), which the notes, the board and what's made of them go by
//   - the signing key; each call to a host, as it is sent; what a window or an agent is answered (index.ts); and what goes
//     to an agent with a message, as it is sent (page/global.ts, globalStill)
import { copyHidden, linkEpoch, ownerNow } from "../../workspace/hostlink/sign-out";
import { accountsSeen, signedInHere } from "../../workspace/signed-in";
import { sha256Hex } from "../../sha256";

/** as sync-protocol/protocol.ts has it (accountHash), but at once: it's asked inside a transaction */
const hashes = new Map<string, string>();
export function hashOfAccount(id: string): string {
  let h = hashes.get(id);
  if (h === undefined) hashes.set(id, (h = sha256Hex(new TextEncoder().encode(`sagebrush-account\n${id}`))));
  return h;
}

export type Gate = {
  /** throws where it's shut */
  ask(): void;
  /** …for readers of what is in memory, thousands at a time: one answer for a run of code that nothing comes between */
  askNow(): void;
  open(): boolean;
  /** for good: another account was in here since, or a sign-out forgot it all. It's opened anew then, for whoever is in */
  over(): boolean;
  /** what `run` makes is given only if it's open before and after */
  through<T>(run: () => T | Promise<T>): Promise<T>;
  close(): void;
};
/** one that is always open (tests of what is behind it) */
export const OPEN: Gate = { ask() {}, askNow() {}, open: () => true, over: () => false, through: async (run) => run(), close() {} };

export const OVER = "another account was signed in here since this was opened: copy what you typed, and open it again";
export const OUT = "signed out";
const NOT_NOW = "it isn't certain here who is signed in, or nobody is";
/** `told`: once, a moment after it's found to be over. */
export function openGate(told?: () => void): Gate {
  const epoch = linkEpoch(), before = accountsSeen();
  let whose = ownerNow(), over = "", now: string | undefined;
  // (how often another account came in, never which page read what: a page that stays may open a copy for each. Nobody had
  //  ever been, and now there is a first: no other)
  const others = (of: string) => { const is = accountsSeen(); return is.n !== before.n && !(before.n === 0 && before.who === "" && is.n === 1 && is.who === of); };
  function look(): string {
    if (over) return over;
    const owner = ownerNow(), of = owner === null ? "" : hashOfAccount(owner), who = signedInHere();
    // (a copy that was nobody's may become an account's: page/global.ts asks whose it is)
    if (linkEpoch() !== epoch || (whose !== null && owner === null)) over = OUT;
    else if ((whose !== null && owner !== whose) || others(of)) over = OVER;
    if (over) { if (told) setTimeout(told, 0); return over; }
    whose = owner;
    // (somebody else is in, and what was the last one's isn't deleted yet)
    return copyHidden() || (owner !== null && !!who && who !== of) ? NOT_NOW : "";
  }
  const no = (why: string) => { if (why) throw new Error(why); }, ask = () => no(look());
  return {
    ask, askNow() { if (now === undefined) { now = look(); queueMicrotask(() => { now = undefined; }); } no(now); },
    open: () => !look(), over: () => { look(); return !!over; },
    async through(run) { ask(); const r = await run(); ask(); return r; },
    close() { over ||= OUT; told = undefined; },
  };
}
