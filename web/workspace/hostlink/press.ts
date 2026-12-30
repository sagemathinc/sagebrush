// A press of Send, as the page keeps it with the message: when, by which account, what of the chat the page had then, and
// the signature over all that (signed-words.ts), so that another host of the person's can check that they sent these words.
//   - What the message answers is fixed at the press: hashed here, from what this page has, before anything is waited for.
//   - It's signed at once where the chat and the message's id are known, and once for each id: one that goes again, from
//     another tab too, takes the same signature.
//   - No message waits for it for long, or is lost for it: one that couldn't be signed goes without.
import { sha256Hex } from "../../../src/runtime/sha256";
import type { Thread, Turn } from "../agent-chat/events";
import { messageLink } from "../message-link";
import { agentText, type Answered, questionText, SIGNED_MAX, type Stamp, type Where, wordsText } from "./signed-words";
import type { SignKey } from "./sign-key";

export type Pressed = { /** the account whose page it was pressed in */ of: string; pressed: number; answered: Answered; many?: Stamp["many"]; stamp?: Stamp; /** being signed: as long as this isn't over */ run?: Promise<void>; /** told its signature, whenever it's made, before anything goes with it */ signed?: (s: Stamp) => void };
type Asked = Parameters<typeof questionText>[0];
/** the longest a message waits for its signature */
export const SIGN_MS = 1500;

const hash = (s: string) => sha256Hex(new TextEncoder().encode(s));
type Part = Turn["parts"][number];
const isMessage = (p: Part): p is Extract<Part, { kind: "message" }> => p.kind === "message";
/** What this page has of a chat: the agent's last message that is whole (nothing of its turn follows one still being
 *  written), or the question answered. `t`: none, where it isn't loaded. */
export function answers(t: Thread | undefined, last: number, q?: Asked): Answered {
  if (q) return { is: "question", question: q.id, hash: hash(questionText(q)), at: last };
  if (!t) return { is: "not loaded" };
  // (a session of its own, which a sensor began, isn't the chat's agent)
  const turns = t.entries.filter((e): e is Turn => e.kind === "turn" && !e.fresh), writing = turns.some((x) => !x.outcome);
  for (const x of turns.reverse()) {
    const says = x.parts.filter(isMessage), end = x.parts.at(-1);
    for (const id of [...new Set(says.map((p) => p.id))].reverse()) {
      if (!x.outcome && end?.kind === "message" && end.id === id) continue;
      const text = says.filter((p) => p.id === id).map((p) => p.text).join("");
      if (!text.trim()) continue;
      const link = messageLink(t.id, x.turn_id, id);
      return link ? { is: "after", entry: link.slice(`message:${t.id}/`.length), hash: hash(agentText(text)), at: last, writing } : { is: "not loaded" };
    }
  }
  return { is: "none", at: last, writing };
}
/** …signed, for this chat and id. Never fails: without a key, or with one too late, it stays unsigned. */
export function sign(p: Pressed, w: Where, text: string, key: (of: string) => SignKey | null): Promise<void> {
  if (p.stamp || text.length > SIGNED_MAX) return Promise.resolve();
  if (p.run) return p.run;
  // (none yet: looked for again as it goes)
  const k = key(p.of);
  if (!k) return Promise.resolve();
  const run = (async () => {
    try {
      const s: Omit<Stamp, "sig"> = { key: k.key, pressed: p.pressed, signed: Date.now(), ...(p.many ? { many: p.many } : {}), answered: p.answered };
      p.stamp = { ...s, sig: await k.sign(wordsText(w, text, s)) };
      p.signed?.(p.stamp);
    } catch {}
  })();
  void (p.run = run).then(() => { if (p.run === run) delete p.run; });
  return run;
}
/** …as it's kept with its message, and had again. */
export const signedBefore = (of: string, s: Stamp | undefined): { press?: Pressed } => (s && typeof s === "object" ? { press: { of, pressed: s.pressed, answered: s.answered, ...(s.many ? { many: s.many } : {}), stamp: s } } : {});
