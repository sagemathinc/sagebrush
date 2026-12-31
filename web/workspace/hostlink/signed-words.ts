// What the person's browser signs of a message it sends to a host, so that another host of theirs can check for itself
// that they sent it: one text, made the same way by the page and by a host (host/src/xchat/signed.ts). A signature fits
// one message, in one chat, on one host, and what it answered.
//   - The key is the browser's own (sign-key.ts), as for the shared notes. The label comes first in the list, so neither
//     can pass for the other.
//   - What it answers was fixed as the person pressed Send: what the page HAD then, by its hash; not that they read it.
//   - It says who sent these words and what they answered. It's a yes to nothing else.
export const WORDS_LABEL = "sagebrush person's message, v1";
/** the longest message that is signed (what a host takes), and of what is hashed beside it */
export const SIGNED_MAX = 64_000, ASKED_MAX = 32_000, MANY_MAX = 1000;

/** What a message answered, as the page had it: a question; the agent's last finished message (its address in the chat,
 *  `writing`: that agent was at work on more); nothing said yet; or a page that hadn't loaded it. `at`: the last event of
 *  the chat's log that the page had. */
export type Answered = { is: "question"; question: string; hash: string; at: number } | { is: "after"; entry: string; hash: string; at: number; writing: boolean } | { is: "none"; at: number; writing: boolean } | { is: "not loaded" };
/** What goes beside a message's own text and id. `many`: one text for several new chats: `typed`, with {n} in place of a
 *  number, was filled in with this one's. */
export type Stamp = { /** the browser's public key */ key: string; /** by its clock: the press, and the signing */ pressed: number; signed: number; many?: { typed: string; n: number; of: number }; answered: Answered; sig: string };
/** Where it's sent. hostKey: that host's channel key, which the page pinned as it paired. */
export type Where = { host: string; hostKey: string; chat: string; id: string };

const KEY = /^B[A-Za-z0-9_-]{86}$/, SIG = /^[A-Za-z0-9_-]{86}$/, HASH = /^[0-9a-f]{64}$/, QUESTION = /^q[1-9][0-9]{0,8}$/;
const obj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const only = (o: Record<string, unknown>, ...keys: string[]) => Object.keys(o).every((k) => keys.includes(k)) && keys.every((k) => k === "many" || k in o);
const num = (x: unknown): x is number => Number.isSafeInteger(x) && (x as number) >= 0;
function answeredOk(x: unknown): x is Answered {
  if (!obj(x)) return false;
  const hash = typeof x.hash === "string" && HASH.test(x.hash);
  if (x.is === "question") return only(x, "is", "question", "hash", "at") && typeof x.question === "string" && QUESTION.test(x.question) && hash && num(x.at);
  if (x.is === "after") return only(x, "is", "entry", "hash", "at", "writing") && typeof x.entry === "string" && !!x.entry && x.entry.length <= 200 && hash && num(x.at) && typeof x.writing === "boolean";
  if (x.is === "none") return only(x, "is", "at", "writing") && num(x.at) && typeof x.writing === "boolean";
  return x.is === "not loaded" && only(x, "is");
}
/** Whether it has a stamp's form: exactly its fields, each within its size. Nothing is hashed or checked before this. */
export const stampOk = (x: unknown): x is Stamp => obj(x) && only(x, "key", "pressed", "signed", "many", "answered", "sig")
  && typeof x.key === "string" && KEY.test(x.key) && typeof x.sig === "string" && SIG.test(x.sig) && num(x.pressed) && num(x.signed) && answeredOk(x.answered)
  && (x.many === undefined || (obj(x.many) && only(x.many, "typed", "n", "of") && typeof x.many.typed === "string" && x.many.typed.length <= SIGNED_MAX && num(x.many.n) && num(x.many.of) && x.many.n >= 1 && x.many.n <= x.many.of && x.many.of <= MANY_MAX));

/** The text of one of several: its number wherever {n} stands. */
export const filled = (typed: string, n: number) => typed.replaceAll("{n}", () => String(n));

/** The text that is signed: every field, in one order. */
export function wordsText(w: Where, text: string, s: Omit<Stamp, "sig">): string {
  const a = s.answered;
  return JSON.stringify([WORDS_LABEL, w.host, w.hostKey, w.chat, w.id, s.key, s.pressed, s.signed, s.many ? s.many.typed : text, s.many ? [s.many.n, s.many.of] : null,
    a.is === "question" ? [a.is, a.question, a.hash, a.at] : a.is === "after" ? [a.is, a.entry, a.hash, a.at, a.writing] : a.is === "none" ? [a.is, a.at, a.writing] : [a.is]]);
}

/** What is hashed of a question: all that its card shows. */
export const questionText = (q: { id: string; title?: string; text: string; options?: { label: string; description?: string }[]; multiple?: boolean }): string =>
  JSON.stringify(["sagebrush question, v1", q.id, q.title ?? "", q.text, (q.options ?? []).map((o) => [o.label, o.description ?? ""]), q.multiple === true]);
/** …and of an agent's message. */
export const agentText = (text: string): string => JSON.stringify(["sagebrush agent's message, v1", text]);
