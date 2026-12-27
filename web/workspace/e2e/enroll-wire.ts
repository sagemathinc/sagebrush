// Adding a second device to the E2E key chain: the wire (notes e2e-enroll-protocol r7). Pure: the five mailbox
// messages' closed schemas and the short code. The flow itself (who sends what, the pending state) is enroll.ts.
//
// Every message is untrusted (the mailbox is the server's): it is refused before any crypto unless it is canonical
// JSON of at most 4 KiB with exactly its phase's keys, each of its exact form. The short code binds the session and
// both devices' keys and nonces (commit-then-reveal: N commits to nN in phase 1, E reveals nE in phase 2, N reveals
// nN in phase 3), so a server in the middle gets one guess at 10^-6. The chain head is not in the code: freshness
// is the chain's job (the add's prev and the core's append check).
import { fleetCore } from "../fleet/install.ts";

const F = () => fleetCore();

/** The largest message any phase may carry, in UTF-8 bytes. */
export const MESSAGE_MAX = 4096;
/** The largest phase-4 draft, in UTF-8 bytes of its canonical text. */
export const DRAFT_MAX = 3072;
export const PHASES = 5;
const V = 1;
// (no control or format characters: bidi overrides and zero-width marks could spoof how E shows the name)
const NAME = /^[^\p{Cc}\p{Cf}]{1,64}$/u;

export class EnrollWireError extends Error {
  constructor(readonly code: "bad_message", message: string) { super(message); }
}
const bad = (why: string): never => { throw new EnrollWireError("bad_message", why); };

/** N's device record as phase 1 carries it, and as the add's `device` names it. */
export type EnrollDevice = { id: string; name: string; kind: "browser" | "cli"; sign: string; kem: string };
export type Phase1 = { v: 1; account: string; device: EnrollDevice; commit: string };
export type Phase2 = { v: 1; device: { id: string; sign: string }; head: { seq: number; hash: string }; nE: string };
export type Phase3 = { v: 1; nN: string };
export type Phase4 = { v: 1; draft: Record<string, unknown>; enc: string };
export type Phase5 = { v: 1; mac: string; cosig: string };
export type Phase = Phase1 | Phase2 | Phase3 | Phase4 | Phase5;

const exact = (o: unknown, keys: string[]): o is Record<string, unknown> =>
  !!o && typeof o === "object" && !Array.isArray(o) && Object.keys(o).length === keys.length && keys.every((k) => Object.hasOwn(o, k));
/** A base64url string of exactly `n` bytes (the fleet core's form). */
const b64of = (s: unknown, n: number): string => {
  if (typeof s !== "string") return bad("not base64url");
  try { F().unb64(s, n); } catch { return bad(`not base64url of ${n} bytes`); }
  return s;
};
const id = (s: unknown): string => (F().isId(s) ? (s as string) : bad("not an id"));

/** Parse and check a phase's message text; anything else refuses (before any crypto). `kind`: what phase 1's device must
 * be: a browser in the ordinary mailbox, a command-line device ("cli") only in one opened with a one-time code
 * (cli-join.mjs), whose envelope is checked first. */
export function parsePhase(phase: 1, text: unknown, kind?: EnrollDevice["kind"]): Phase1;
export function parsePhase(phase: 2, text: unknown): Phase2;
export function parsePhase(phase: 3, text: unknown): Phase3;
export function parsePhase(phase: 4, text: unknown): Phase4;
export function parsePhase(phase: 5, text: unknown): Phase5;
export function parsePhase(phase: number, text: unknown, kind: EnrollDevice["kind"] = "browser"): Phase {
  if (typeof text !== "string" || text.length === 0 || new TextEncoder().encode(text).length > MESSAGE_MAX) bad("not a message of at most 4 KiB");
  let m: unknown;
  try { m = F().parseCanonical(F().enc(text as string), MESSAGE_MAX); } catch { return bad("not canonical JSON"); }
  if (!m || typeof m !== "object" || (m as { v?: unknown }).v !== V) bad("not version 1");
  const o = m as Record<string, unknown>;
  switch (phase) {
    case 1: {
      if (!exact(o, ["v", "account", "device", "commit"])) bad("phase 1's keys");
      if (typeof o.account !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(o.account)) bad("phase 1's account");
      const d = o.device;
      if (!exact(d, ["id", "name", "kind", "sign", "kem"])) bad("phase 1's device keys");
      const dd = d as Record<string, unknown>;
      id(dd.id);
      if (typeof dd.name !== "string" || !NAME.test(dd.name)) bad("phase 1's device name");
      if (dd.kind !== kind) bad("phase 1's device kind");
      b64of(dd.sign, 32);
      b64of(dd.kem, 32);
      b64of(o.commit, 32);
      return o as Phase1;
    }
    case 2: {
      if (!exact(o, ["v", "device", "head", "nE"])) bad("phase 2's keys");
      if (!exact(o.device, ["id", "sign"])) bad("phase 2's device keys");
      const d = o.device as Record<string, unknown>;
      id(d.id);
      b64of(d.sign, 32);
      if (!exact(o.head, ["seq", "hash"])) bad("phase 2's head keys");
      const h = o.head as Record<string, unknown>;
      if (!Number.isSafeInteger(h.seq) || (h.seq as number) < 0) bad("phase 2's head seq");
      b64of(h.hash, 32);
      b64of(o.nE, 32);
      return o as Phase2;
    }
    case 3: {
      if (!exact(o, ["v", "nN"])) bad("phase 3's keys");
      b64of(o.nN, 32);
      return o as Phase3;
    }
    case 4: {
      if (!exact(o, ["v", "draft", "enc"])) bad("phase 4's keys");
      const dr = o.draft;
      if (!dr || typeof dr !== "object" || Array.isArray(dr)) bad("phase 4's draft");
      if (new TextEncoder().encode(F().canonText(dr)).length > DRAFT_MAX) bad("phase 4's draft is too large");
      if ((dr as Record<string, unknown>).op !== "add" || (dr as Record<string, unknown>).pop !== null) bad("phase 4's draft isn't an add with pop null");
      b64of(o.enc, 32);
      return o as Phase4;
    }
    case 5: {
      if (!exact(o, ["v", "mac", "cosig"])) bad("phase 5's keys");
      b64of(o.mac, 32);
      b64of(o.cosig, 64);
      return o as Phase5;
    }
    default:
      return bad("a phase is 1 to 5");
  }
}

/** A message's canonical text (what is posted). */
export const phaseText = (m: Phase): string => F().canonText(m);

/** Each input with a 4-byte big-endian length prefix, so no two input lists give the same bytes. */
function framed(parts: Uint8Array[]): Uint8Array {
  const out: Uint8Array[] = [];
  for (const p of parts) {
    const n = new Uint8Array(4);
    new DataView(n.buffer).setUint32(0, p.length);
    out.push(n, p);
  }
  return F().concat(...out);
}
const keysOf = (d: { id: string; sign: string; kem?: string }): Uint8Array =>
  F().enc(F().canonText(d.kem === undefined ? { id: d.id, sign: d.sign } : { id: d.id, sign: d.sign, kem: d.kem }));

/** N's commitment to its nonce (phase 1): SHA-256 over the label, N's keys and nN, framed. */
export async function commitOf(device: EnrollDevice, nN: Uint8Array): Promise<string> {
  return F().b64(await F().sha256(framed([F().enc("sb.e2e-enroll.v1/commit"), keysOf(device), nN])));
}

/** The short code both devices show: 6 digits from the first 64 bits of the framed hash, mod 10^6. */
export async function shortCode(session: string, n: EnrollDevice, e: { id: string; sign: string }, nN: Uint8Array, nE: Uint8Array): Promise<string> {
  const h = await F().sha256(framed([F().enc("sb.e2e-enroll.v1/sas"), F().enc(session), keysOf(n), keysOf(e), nN, nE]));
  const x = new DataView(h.buffer, h.byteOffset, 8).getBigUint64(0);
  return String(x % 1000000n).padStart(6, "0");
}

/** The SHA-256 (base64url) of a final add body's canonical text: what N records before phase 5, and reconciles on. */
export async function addHashOf(body: Record<string, unknown>): Promise<string> {
  return F().b64(await F().sha256(F().enc(F().canonText(body))));
}
