// Two of an account's browsers compared by six digits: the messages, what each side signs, and the digits. Both are in the
// key chain already. The one to be confirmed (N) shows six digits; at the one that confirms (E) the person types them.
// Nothing here adds a device, gives a key or changes the chain: what comes of it is E's own answer, "it's the one I type
// from", kept by E.
//
//   1 N: a commitment to its nonce, signed
//   2 E: its nonce and message 1's hash, signed
//   3 N: its nonce
//
// The digits come from the session, where the key chain stands, both devices' ids and keys (each side's own, from the chain
// it verified), both messages and both nonces. N is bound before it sees E's nonce, and E's is bound to message 1, so
// somebody between them, or another of the account's devices, has one guess in a million for each run.
//
// The server keeps the messages (web/sync/e2e-compare.ts) and can read them: it learns that two devices compared, and with
// both nonces the digits, which are of no use without a person who types them.
//
// Every message names what it is, first thing: none is an enrollment's (enroll-wire.ts), nor the other way round.

import { b64, canonText, enc, parseCanonical, sha256, sha256b64, unb64 } from "./core/sealed-prims.mjs";

export const COMPARE = "sagebrush.e2e.compare.v1";
/** The most bytes a message has. */
export const COMPARE_MAX = 2048;
/** The kinds of device that compare: the ones a person sits at. */
export const COMPARE_KINDS = Object.freeze(["browser", "app"]);

const ID = /^[a-z2-7]{25}[aeimquy4]$/;
const bad = () => { throw new TypeError("not a message of a comparison"); };
const KEYS = {
  1: ["what", "step", "session", "aud", "account", "generation", "head", "device", "commit", "sig"],
  2: ["what", "step", "session", "aud", "account", "generation", "head", "device", "first", "nonce", "sig"],
  3: ["what", "step", "session", "nonce"],
};
const bytes = (s, n) => { if (typeof s !== "string") bad(); try { return unb64(s, n); } catch { return bad(); } };

/**
 * A message from its text: canonical, of exactly this step's fields, each of its form. Anything else throws, before any of
 * it is used.
 * @param {1 | 2 | 3} step
 * @param {unknown} text
 * @returns {Record<string, any>}
 */
export function readCompare(step, text) {
  if (typeof text !== "string" || !text || text.length > COMPARE_MAX) bad();
  let m;
  try { m = parseCanonical(enc(text), COMPARE_MAX); } catch { bad(); }
  const keys = KEYS[step];
  if (!m || typeof m !== "object" || Array.isArray(m) || Object.keys(m).length !== keys.length || !keys.every((k) => Object.hasOwn(m, k))) bad();
  if (m.what !== COMPARE || m.step !== step || typeof m.session !== "string" || !ID.test(m.session)) bad();
  if (step !== 3) {
    if (typeof m.aud !== "string" || typeof m.account !== "string" || typeof m.generation !== "string" || typeof m.device !== "string" || !ID.test(m.device)) bad();
    bytes(m.head, 32); bytes(m.sig, 64);
  }
  if (step === 1) bytes(m.commit, 32);
  else bytes(m.nonce, 32);
  if (step === 2) bytes(m.first, 32);
  return m;
}
export const compareText = (m) => canonText(m);

/** The bytes a device signs for message 1 or 2: all of it but the signature. */
export function compareSigned(m) {
  const { sig: _, ...rest } = m;
  return enc(`${COMPARE}/${m.step}\n${canonText(rest)}`);
}
/** A message's hash, its signature with it. */
export const compareHash = (m) => sha256b64(enc(`${COMPARE}/message\n${canonText(m)}`));

/** N's commitment to `nonce`. */
export const compareCommit = (session, device, nonce) => sha256b64(enc(`${COMPARE}/commit\n${canonText({ session, device, nonce: b64(nonce) })}`));

/**
 * The six digits. `n` and `e`: the two devices as the chain has them.
 * @param {{ first: Record<string, any>, second: Record<string, any>, nonce: Uint8Array, n: { id: string, sign: Uint8Array, kem: Uint8Array }, e: { id: string, sign: Uint8Array, kem: Uint8Array } }} p
 * @returns {Promise<string>}
 */
export async function compareDigits(p) {
  const who = (d) => ({ id: d.id, sign: b64(d.sign), kem: b64(d.kem) });
  const h = await sha256(enc(`${COMPARE}/digits\n${canonText({
    session: p.first.session, aud: p.first.aud, account: p.first.account, generation: p.first.generation, head: p.first.head,
    first: await compareHash(p.first), second: await compareHash(p.second), n: who(p.n), e: who(p.e), nn: b64(p.nonce), ne: p.second.nonce,
  })}`));
  return String(new DataView(h.buffer, h.byteOffset, 8).getBigUint64(0) % 1000000n).padStart(6, "0");
}
