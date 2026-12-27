// The host's wire protocol, in one place: how a client (a browser, the terminal client, the app) or a peer host and
// this host agree on a version, the method names each landing slice owns, and the bound contexts that every wrapped
// key is sealed under.
// (The landing plan for the sb-host prototype: P0, "Foundations". Later slices add their methods' types in this file,
// each in its own PR, so the protocol has one owner and one reviewer's view.)
//
// Versions:
//   - A connection's first message is `hello`. Its params carry the client's supported range as `protocol: {min, max}`
//     (a bare number n, as the prototype sent, means {min: n, max: n}). The host answers with the one version it
//     chose, the highest both support, as `result.protocol`; every later message on that connection is of that
//     version. No overlap: the host answers with error PROTOCOL_UNSUPPORTED and its own range, and closes.
//   - Every state file the host writes carries its format's version too (state-file.ts).
// Wrapped keys (wrapAad): every key sealed under another key (an epoch secret wrapped to a device, a volume key handed
//   to a browser, later a share's key wrapped to a recipient) is sealed with AES-256-GCM, or HPKE, whose associated
//   data is the canonical encoding of a WrapContext: the purpose, the format version, the account, which key is
//   wrapped (kind and id, and its generation) and for whom (the recipient's kind and key id). A wrap made for one
//   recipient, key, purpose or version then fails to open as another (the security review, Dec 20 2026: "purpose alone still lets a
//   valid wrap be replayed into a different slot"). The Cloud drive's volume-key rows use the same fields
//   (the Cloud drive's interfaces, §7).

/** The protocol versions this host speaks. 1: the prototype's (Dec 2026). */
export const PROTOCOL = { min: 1, max: 1 } as const;

/** How a host is deployed, which is what its agents can reach. "account": the host program and its agents run as the
 *  person's own user on that machine, and can do what that user can. It's the only way there is; another gets a name of
 *  its own here. The host says it in its answer to hello, so that a page can tell the person: it's the host's word, and
 *  nobody is given a right by it. */
export type Deployment = "account";
export const DEPLOYMENT: Deployment = "account";

export type VersionRange = { min: number; max: number };

/** A client's `hello.protocol`: a range, or one version as a bare number (the prototype's form). */
export function rangeOf(v: unknown): VersionRange | null {
  if (typeof v === "number" && Number.isSafeInteger(v) && v >= 1) return { min: v, max: v };
  if (v && typeof v === "object") {
    const { min, max } = v as { min?: unknown; max?: unknown };
    if (Number.isSafeInteger(min) && Number.isSafeInteger(max) && (min as number) >= 1 && (min as number) <= (max as number)) return { min: min as number, max: max as number };
  }
  return null;
}

/** The version a connection runs at: the highest both sides speak, or null when they share none. */
export function negotiate(client: unknown, host: VersionRange = PROTOCOL): number | null {
  const c = rangeOf(client);
  if (!c) return null;
  const hi = Math.min(c.max, host.max), lo = Math.max(c.min, host.min);
  return hi >= lo ? hi : null;
}

/** JSON-RPC error codes the host answers with (the implementation-defined range, -32000 to -32099). */
export const ERR = {
  PROTOCOL_UNSUPPORTED: -32001,
  UNKNOWN_METHOD: -32601,
  BAD_PARAMS: -32602,
  NOT_ALLOWED: -32003,
  /** a file operation that couldn't be done: data.reason says why (not_found, exists, conflict, not_a_folder,
   *  is_a_folder, not_empty, denied, too_large, refused) */
  FILE: -32004,
  /** a call that came after the time its client gave it (`by`, beat.ts): not begun; data {reason: "late", beat} */
  LATE: -32005,
  INTERNAL: -32603,
} as const;

// ---- method names: which landing slice owns each family (the plan's P1-P12). A method outside every family is
//      refused by the verb registry (verbs.ts), so a new family is added here first, in its slice's PR.
export const FAMILIES = {
  hello: "P1", // the handshake on a paired channel
  ping: "P1", // is the connection alive, and the host's time
  "peer.": "P1", // pairing, peer hosts
  "device.": "P1",
  "link.": "P1", // the connection itself: a direct way in, beside the relay
  "chat.": "P2", // conversations, turns, steering
  "accounts.": "P2", // Claude/Codex subscriptions on the host
  "term.": "P2",
  "usage.": "P2", // what the agents used, added up
  "clone.": "P2", // cloning a conversation, with its authority
  "agentfile.": "P2", // an agent as one file: made, taken in
  "page.": "P4", // the page answering the host's reads and writes of its files
  "host.": "P3", // activity, sessions, upgrades
  "fs.": "P4", // files and folder watches
  "files.": "P4",
  "history.": "P4", // TimeTravel's versions of this host's files
  "kernel.": "P5", // notebooks on hosts
  "memory.": "P6", // agents together: memory, messages, cross-chat reading, search
  "messages.": "P6",
  "board.": "P6",
  "outside.": "P6", // agents outside, over connections they dial
  "global.": "P6", // the records of global notes and board threads, carried by the person's page
  "xchat.": "P6",
  "sensor.": "P7", // sensors, watches, wakes, fresh runs
  "job.": "P7", // the commands an agent started that go on after its turn: which run, and ending one
  "watch.": "P7",
  "wake.": "P7",
  "fresh.": "P7",
  "models.": "P8", // open models and isolation
  "drive.": "P10", // Cloud on hosts
  "grant.": "P10",
  "directory.": "P10",
} as const;

/** The slice that owns a method name, or null for a name in no family. */
export function familyOf(method: string): string | null {
  if (!/^[a-z][a-z0-9]*(\.[a-z][a-zA-Z0-9]*)*$/.test(method)) return null;
  // (own keys only: "constructor" or "toString" are in every object's prototype, never families)
  if (Object.hasOwn(FAMILIES, method)) return FAMILIES[method as keyof typeof FAMILIES];
  const dot = method.indexOf(".");
  if (dot < 0) return null;
  const fam = method.slice(0, dot + 1);
  return Object.hasOwn(FAMILIES, fam) ? FAMILIES[fam as keyof typeof FAMILIES] : null;
}

// ---- bound contexts for wrapped keys

/** What a wrap is for. A new purpose is a new value here, never a reuse of another's. */
export const PURPOSES = ["epoch-to-device", "epoch-to-recovery", "volume-key", "volume-key-to-browser", "share", "account-record"] as const;
export type Purpose = (typeof PURPOSES)[number];
/** What kind of key is wrapped. */
export const KEY_KINDS = ["epoch", "volume", "share", "record"] as const;
export type KeyKind = (typeof KEY_KINDS)[number];
/** Whom it's wrapped for (the Cloud drive's recipient_kind, cloud-drive-interfaces.md §7). */
export const RECIPIENT_KINDS = ["account-epoch", "device", "recovery", "foreign"] as const;
export type RecipientKind = (typeof RECIPIENT_KINDS)[number];

export type WrapContext = {
  purpose: Purpose;
  /** the format version of the wrapped bytes (1 today) */
  version: number;
  /** the account whose key it is */
  account: string;
  key: { kind: KeyKind; id: string; generation: number };
  recipient: { kind: RecipientKind; id: string };
};

const LABEL = "sagebrush.wrap";
const te = new TextEncoder();

export class WrapContextError extends Error {}

function field(s: string, what: string, max = 256): Uint8Array {
  if (typeof s !== "string" || s.length === 0 || s.length > max) throw new WrapContextError(`${what}: 1 to ${max} characters`);
  if (/[\u0000-\u001f\u007f]/.test(s)) throw new WrapContextError(`${what}: no control characters`);
  // (with the u flag a pair is one character, so only a lone surrogate matches; it would be encoded as U+FFFD: two different texts, one encoding)
  if (/\p{Surrogate}/u.test(s)) throw new WrapContextError(`${what}: not well-formed Unicode`);
  return te.encode(s);
}

/** The wraps' formats: the first byte of every sealed key says which one it is (the security review, Dec 20: a stored wrap must say
 *  what it is, so a later algorithm (HPKE, a v2) is a new value here, not a migration). It's bound in the AAD too. */
export const WRAP_ALGS = { AES256GCM_V1: 0x01 } as const;
const KNOWN_ALGS = new Set<number>(Object.values(WRAP_ALGS));

/** The associated data for a wrap: the label, then each field as a 2-byte big-endian length and its UTF-8 bytes, in a
 *  fixed order (so no two contexts encode alike): the label, the wrap format's byte (WRAP_ALGS), the purpose, the
 *  version and the generation as 4-byte big-endian integers, and the rest as text.
 *  Throws WrapContextError for a context that isn't well formed: never a wrap under a partial context. */
export function wrapAad(ctx: WrapContext, alg: number = WRAP_ALGS.AES256GCM_V1): Uint8Array<ArrayBuffer> {
  if (!KNOWN_ALGS.has(alg)) throw new WrapContextError(`alg: unknown wrap format ${alg}`);
  if (!PURPOSES.includes(ctx.purpose)) throw new WrapContextError(`purpose: one of ${PURPOSES.join(", ")}`);
  if (!KEY_KINDS.includes(ctx.key?.kind)) throw new WrapContextError(`key.kind: one of ${KEY_KINDS.join(", ")}`);
  if (!RECIPIENT_KINDS.includes(ctx.recipient?.kind)) throw new WrapContextError(`recipient.kind: one of ${RECIPIENT_KINDS.join(", ")}`);
  for (const [n, v] of [["version", ctx.version], ["key.generation", ctx.key.generation]] as const)
    if (!Number.isSafeInteger(v) || v < 0 || v > 0xffffffff) throw new WrapContextError(`${n}: an integer from 0 to 2^32-1`);
  const parts = [field(LABEL, "label"), new Uint8Array([alg]), field(ctx.purpose, "purpose"), u32(ctx.version), field(ctx.account, "account"), field(ctx.key.kind, "key.kind"), field(ctx.key.id, "key.id"), u32(ctx.key.generation), field(ctx.recipient.kind, "recipient.kind"), field(ctx.recipient.id, "recipient.id")];
  const len = parts.reduce((n, p) => n + 2 + p.length, 0);
  const out = new Uint8Array(len);
  let at = 0;
  for (const p of parts) { out[at] = p.length >> 8; out[at + 1] = p.length & 0xff; out.set(p, at + 2); at += 2 + p.length; }
  return out;
}

function u32(n: number): Uint8Array {
  return new Uint8Array([(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff]);
}

/** Seal a key under a wrapping key, bound to its context: the format byte (AES-256-GCM v1), a random 12-byte nonce,
 *  then the ciphertext and its tag. */
function aes256(wrapping: CryptoKey) {
  const a = wrapping?.algorithm as AesKeyAlgorithm | undefined;
  if (a?.name !== "AES-GCM" || a.length !== 256) throw new WrapContextError("the wrapping key must be AES-GCM with 256 bits (format 0x01)");
}

export async function wrapKey(wrapping: CryptoKey, ctx: WrapContext, key: Uint8Array): Promise<Uint8Array> {
  const alg = WRAP_ALGS.AES256GCM_V1;
  aes256(wrapping);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: wrapAad(ctx, alg) }, wrapping, key as BufferSource));
  const out = new Uint8Array(1 + 12 + ct.length);
  out[0] = alg; out.set(iv, 1); out.set(ct, 13);
  return out;
}

/** Open a wrapped key, only under the context it was made for: any other context fails (as a tampered one does). */
export async function unwrapKey(wrapping: CryptoKey, ctx: WrapContext, sealed: Uint8Array): Promise<Uint8Array> {
  // (the format byte first: one this host doesn't know is refused before any decryption)
  if (sealed.length < 1 + 12 + 16) throw new WrapContextError("sealed: too short");
  if (sealed[0] !== WRAP_ALGS.AES256GCM_V1) throw new WrapContextError(`sealed: unknown wrap format ${sealed[0]}`);
  aes256(wrapping);
  return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: sealed.slice(1, 13), additionalData: wrapAad(ctx, sealed[0]) }, wrapping, sealed.slice(13)));
}
