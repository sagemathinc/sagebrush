// Whether the person's browser signed a message (web/workspace/hostlink/signed-words.ts): checked as it comes, against
// the key of the connection it came on, and again by whoever is shown it.
import { createHash, createPublicKey, verify } from "node:crypto";
import { agentText, filled, questionText, SIGNED_MAX, type Stamp, stampOk, type Where, wordsText } from "../../../web/workspace/hostlink/signed-words.ts";
import type { Question } from "../chats/questions.ts";

/** (a P-256 public key's DER, up to its point) */
const SPKI = Buffer.from("3059301306072a8648ce3d020106082a8648ce3d030107034200", "hex");
/** Whether `sig` is that browser key's over `text` (both base64url, as sign-key.ts makes them). */
export function browserSigned(key: string, sig: string, text: string): boolean {
  try {
    const k = createPublicKey({ key: Buffer.concat([SPKI, Buffer.from(key, "base64url")]), format: "der", type: "spki" });
    return verify("sha256", Buffer.from(text), { key: k, dsaEncoding: "ieee-p1363" }, Buffer.from(sig, "base64url"));
  } catch { return false; }
}
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
export const questionHash = (q: Question) => hash(questionText(q));
export const agentHash = (text: string) => hash(agentText(text));

/** Whether this stamp is that message's: form and sizes first, then what was filled in, then the signature. */
export function stamped(w: Where, text: string, s: unknown): s is Stamp {
  return text.length <= SIGNED_MAX && stampOk(s) && (!s.many || filled(s.many.typed, s.many.n) === text) && browserSigned(s.key, s.sig, wordsText(w, text, s));
}
/** What is kept in the log of a message's stamp: the stamp itself, if it's right and by `key`, the one of the connection
 *  it came on, or one that browser had before (a message sent again keeps its first signature); "wrong" if it isn't;
 *  nothing where none came, or that browser hasn't said its key. A message is never refused for it. */
export const keepStamp = (w: Where, text: string, s: unknown, keys: string[]): Stamp | "wrong" | undefined =>
  (s === undefined || !keys.length ? undefined : stamped(w, text, s) && keys.includes(s.key) ? s : "wrong");
