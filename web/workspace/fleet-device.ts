// This browser's device key and chain pin for an Autonomous fleet (design: agent-autonomous-app-pairing r4 §1-§2;
// schemas r2.3 §1.4, §2.4). Storage, and narrow signers: deviceSigner gives the fleet's modules a signer for ONE
// envelope type over the stored key (the host channel's sessions: sb.browser-session.v1), refused when the fleet is
// forked here; and createFleet, which makes the key and the fleet's genesis in one call that takes no body (the security review's G1).
// No other protocol here, and no verifying beyond createFleet's check of its own genesis.
//
// - The key: Ed25519, made by WebCrypto with `extractable: false`, kept as its CryptoKey pair in this origin's
//   IndexedDB (PROD and DEV are separate origins, so separate keys). Its private half never leaves WebCrypto: this
//   module gives out the public key's 32 raw bytes and signatures made by WebCrypto, and has no way to read the
//   private half. One key per fleet per install.
// - A browser without WebCrypto Ed25519 gets no key and no fallback (no JavaScript-library key): ed25519Available()
//   says so, and makeDeviceKey refuses.
// - The pin: (seq, hash) of the newest chain entry this device has verified. It only moves forward. An equal seq with
//   another hash is a fork, and a lower one a rollback: either marks the fleet forked, permanently. A forked device
//   signs nothing, and nothing here clears the mark or the pin but resetDevice, which deletes the key too (§2: the
//   device then becomes a new device, enrolled again).

import { fleetCore } from "./fleet/install.ts";

const DB = "sagebrush-fleet-v1";
/** The sign-in a genesis needs when the caller names no window of its own (the core's chain.mjs, which exports neither): at
 * most 15 minutes old. Always at most the 5-minute clock skew ahead. test-fleet-auth-window.mjs keeps every copy equal. */
const AUTH_MAX_AGE_MS = 15 * 60_000;
const AUTH_SKEW_MS = 5 * 60_000;
/** A fleet id (schemas r2.3 §1.1): 26 lowercase base32 characters, 128 random bits and 2 zero bits. */
export const FLEET_ID = /^[a-z2-7]{25}[aeimquy4]$/;
/** A pin's hash: the base64url SHA-256 of a chain entry's signed bytes, canonical (schemas r2.3 §1.2, §2.1): 43
 * characters (256 bits: 42 full characters and 4 bits), the last carrying those 4 bits and 2 zero pad bits, so it is one of
 * A E I M Q U Y c g k o s w 0 4 8. */
const HASH = /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/;

export type Pin = { seq: number; hash: string };
/** A key's record. `device`: this install's device id in the fleet, when createFleet enrolled it (its genesis). */
type KeyRecord = { keys: CryptoKeyPair; publicRaw: Uint8Array; created: number; device?: string };
type PinRecord = Pin & { forked?: { at: number; seen: Pin } };

const req = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const done = (tx: IDBTransaction) => new Promise<void>((ok, no) => { tx.oncomplete = () => ok(); tx.onerror = () => no(tx.error); tx.onabort = () => no(tx.error ?? new Error("aborted")); });
let db: Promise<IDBDatabase> | undefined;
function open(): Promise<IDBDatabase> {
  return (db ??= new Promise((ok, no) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { for (const s of ["keys", "pins"]) r.result.createObjectStore(s); };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  }));
}
const fleetOk = (fleet: string) => { if (typeof fleet !== "string" || !FLEET_ID.test(fleet)) throw new Error("not a fleet id"); };

/** Whether this browser's WebCrypto makes non-extractable Ed25519 keys (no fallback when it doesn't). */
export async function ed25519Available(): Promise<boolean> {
  try {
    const k = (await crypto.subtle.generateKey({ name: "Ed25519" }, false, ["sign", "verify"])) as CryptoKeyPair;
    return k.privateKey.extractable === false && k.privateKey.algorithm.name === "Ed25519";
  } catch { return false; }
}

/** This install's device key for `fleet`: its public key's raw 32 bytes and when it was made, or null if none. */
export async function deviceKey(fleet: string): Promise<{ publicRaw: Uint8Array; created: number } | null> {
  fleetOk(fleet);
  const tx = (await open()).transaction("keys", "readonly");
  const k = (await req(tx.objectStore("keys").get(fleet))) as KeyRecord | undefined;
  return k ? { publicRaw: new Uint8Array(k.publicRaw), created: k.created } : null;
}

/** Make this install's device key for `fleet`: Ed25519, its private half non-extractable. Refused if one exists (one
 * per fleet per install; resetDevice first), or if this browser has no WebCrypto Ed25519. Its public key's raw bytes. */
export async function makeDeviceKey(fleet: string): Promise<Uint8Array> {
  fleetOk(fleet);
  let keys: CryptoKeyPair;
  try { keys = (await crypto.subtle.generateKey({ name: "Ed25519" }, false, ["sign", "verify"])) as CryptoKeyPair; } catch { throw new Error("this browser can't hold a Sagebrush device key"); }
  if (keys.privateKey.extractable !== false) throw new Error("this browser can't hold a Sagebrush device key");
  const publicRaw = new Uint8Array(await crypto.subtle.exportKey("raw", keys.publicKey));
  if (publicRaw.length !== 32) throw new Error("not an Ed25519 public key");
  const tx = (await open()).transaction("keys", "readwrite");
  const s = tx.objectStore("keys");
  // (in the same transaction as the write: two tabs making a key at once can't both keep one)
  if ((await req(s.getKey(fleet))) !== undefined) { tx.abort(); throw new Error("this install already has a device key for the fleet"); }
  s.add({ keys, publicRaw, created: Date.now() } satisfies KeyRecord, fleet);
  await done(tx);
  return new Uint8Array(publicRaw);
}

/** The envelope types a signer may be asked for. The same key signs chain entries (sb.device-chain.v1: adding a device is
 * lasting access to the fleet), repo keys and agent messages: each of those gets its own signer, from its own
 * person-started flow, and none is given here yet. */
export const SIGNER_TYPES = Object.freeze(["sb.browser-session.v1"] as const);
export type SignerType = (typeof SIGNER_TYPES)[number];

/** A signer over this install's device key for `fleet`, for ONE envelope type (fleet core asKey's shape: the public key's
 * raw bytes and sign(bytes) -> 64 bytes, plus its type). It signs only bytes that are that type's envelope (envelope.mjs
 * signedBytes: they begin "sagebrush.sig.v1\n<type>\n"), so a caller can't get any other kind of statement signed. The
 * signature is WebCrypto's, over the non-extractable private key; the key itself is never handed out. Refused when there's
 * no key, when the fleet is forked here, or when the key was reset: now, and before and after each signature (another tab
 * may fork or reset meanwhile; a signature made across a fork or reset is dropped): a forked device signs nothing. */
export async function deviceSigner(fleet: string, type: SignerType): Promise<{ type: SignerType; publicRaw: Uint8Array; sign(msg: Uint8Array): Promise<Uint8Array> }> {
  fleetOk(fleet);
  if (!(SIGNER_TYPES as readonly string[]).includes(type)) throw new Error("no device signer for that kind of statement");
  const prefix = new TextEncoder().encode(`sagebrush.sig.v1\n${type}\n`);
  const tx = (await open()).transaction("keys", "readonly");
  const k = (await req(tx.objectStore("keys").get(fleet))) as KeyRecord | undefined;
  if (!k) throw new Error("this install has no device key for the fleet");
  const priv = k.keys.privateKey, publicRaw = new Uint8Array(k.publicRaw);
  // (and the key still the one stored: after resetDevice, a signer handed out before it signs nothing)
  const check = async () => {
    if ((await pin(fleet))?.forked) throw new Error("this device's view of the fleet is forked: it signs nothing until it is reset");
    const now = await deviceKey(fleet);
    if (!now || now.publicRaw.length !== 32 || now.publicRaw.some((b, i) => b !== publicRaw[i])) throw new Error("this install's device key for the fleet changed");
  };
  await check();
  return Object.freeze({
    type,
    publicRaw: new Uint8Array(publicRaw),
    sign: async (msg: Uint8Array) => {
      // (any realm's byte view, as WebCrypto takes: an iframe's Uint8Array isn't this realm's instanceof)
      if (!ArrayBuffer.isView(msg) || (msg as ArrayBufferView & { BYTES_PER_ELEMENT?: number }).BYTES_PER_ELEMENT !== 1 || Object.prototype.toString.call(msg) === "[object DataView]") throw new Error(`this signer signs ${type} envelopes only`);
      // (a copy, checked and signed: the caller's array can't change between the check and the signature)
      const m = new Uint8Array(msg.buffer, msg.byteOffset, msg.byteLength).slice();
      if (m.length <= prefix.length || prefix.some((b, i) => m[i] !== b)) throw new Error(`this signer signs ${type} envelopes only`);
      await check();
      const sig = new Uint8Array(await crypto.subtle.sign("Ed25519", priv, m));
      // (and again after: a fork or reset another tab committed while this one signed means the signature is dropped)
      await check();
      return sig;
    },
  });
}

/** The pin for `fleet`: the newest verified chain entry, and whether the fleet is forked here; null if none. */
export async function pin(fleet: string): Promise<{ seq: number; hash: string; forked: boolean } | null> {
  fleetOk(fleet);
  const tx = (await open()).transaction("pins", "readonly");
  const p = (await req(tx.objectStore("pins").get(fleet))) as PinRecord | undefined;
  return p ? { seq: p.seq, hash: p.hash, forked: !!p.forked } : null;
}

/** Move the pin to `next`, a chain entry the caller has verified from the current pin. Forward only: a higher seq
 * moves it; the same seq with the same hash changes nothing; the same seq with another hash (a fork) or a lower seq (a
 * rollback) marks the fleet forked, for good, and is refused. A forked fleet's pin never moves again. */
export async function advancePin(fleet: string, next: Pin): Promise<"moved" | "same"> {
  fleetOk(fleet);
  if (!Number.isSafeInteger(next.seq) || next.seq < 0 || typeof next.hash !== "string" || !HASH.test(next.hash)) throw new Error("not a chain position");
  const tx = (await open()).transaction("pins", "readwrite");
  const s = tx.objectStore("pins");
  const cur = (await req(s.get(fleet))) as PinRecord | undefined;
  let out: "moved" | "same" | "fork";
  if (cur?.forked) out = "fork";
  else if (!cur || next.seq > cur.seq) { s.put({ seq: next.seq, hash: next.hash } satisfies PinRecord, fleet); out = "moved"; }
  else if (next.seq === cur.seq && next.hash === cur.hash) out = "same";
  else { s.put({ ...cur, forked: { at: Date.now(), seen: { seq: next.seq, hash: next.hash } } } satisfies PinRecord, fleet); out = "fork"; }
  await done(tx);
  if (out === "fork") throw new Error("chain_fork");
  return out;
}

/** Move the pin to `head`, the head of a chain the caller verified, whose entry hashes by seq are `hashes`, in one
 * transaction (a compare-and-set, so tabs can't interleave): only if the stored pin is one of that chain's entries.
 * A stored pin at another hash than the chain's at its seq (another tab pinned another branch) marks the fleet forked,
 * for good, and is refused (chain_fork), as is a forked fleet. A stored pin past the head (another tab pinned further)
 * proves nothing about that chain: nothing is written and "behind" says to sync again. */
export async function advancePinOnChain(fleet: string, hashes: readonly string[], head: Pin): Promise<"moved" | "same" | "behind"> {
  fleetOk(fleet);
  if (!Number.isSafeInteger(head.seq) || head.seq < 0 || typeof head.hash !== "string" || !HASH.test(head.hash) || hashes[head.seq] !== head.hash) throw new Error("not a chain position");
  const tx = (await open()).transaction("pins", "readwrite");
  const s = tx.objectStore("pins");
  const cur = (await req(s.get(fleet))) as PinRecord | undefined;
  let out: "moved" | "same" | "behind" | "fork";
  if (cur?.forked) out = "fork";
  else if (!cur) { s.put({ seq: head.seq, hash: head.hash } satisfies PinRecord, fleet); out = "moved"; }
  else if (cur.seq > head.seq) out = "behind";
  else if (hashes[cur.seq] !== cur.hash) { s.put({ ...cur, forked: { at: Date.now(), seen: { seq: cur.seq, hash: String(hashes[cur.seq]) } } } satisfies PinRecord, fleet); out = "fork"; }
  else if (cur.seq === head.seq) out = "same";
  else { s.put({ seq: head.seq, hash: head.hash } satisfies PinRecord, fleet); out = "moved"; }
  await done(tx);
  if (out === "fork") throw new Error("chain_fork");
  return out;
}

/** What createFleet gives back: the genesis entry to POST to /api/fleet/v1/chain, the recovery code to show the person
 * once (in groups of four), this device's id in the fleet, and commit(), which keeps the device key and pins the
 * genesis: called once the server has the fleet, never before. */
export type NewFleet = { entry: Uint8Array; recoveryCode: string; device: string; commit(): Promise<void> };

/**
 * Start `fleet` from this browser (the Dec 12 path, piece 7; the security review's G1-G5): this install's device key and the fleet's
 * genesis, in one call that hands out nothing chain-shaped. It makes the device key (Ed25519, non-extractable, tier
 * "browser": what a WebCrypto key honestly is), a recovery code and the recovery key it derives (core recovery.mjs),
 * builds the genesis body ITSELF (fleet.schema.json's sb.device-chain.v1 "genesis", as is: this device's id, key and
 * tier, the recovery key's public half), seals it with the new key, and checks the entry as the chain's own genesis rules
 * do (core apply, the server's check) before keeping anything. A caller supplies no body and no bytes: only the fleet's
 * id, the audience, the device's name and what the signer's session reports: the sign-in time (auth_time_ms), how long
 * it counts (`freshMs`, the session's own grant: 15 minutes to 72 hours) and the service's clock (`now`), which also
 * dates the genesis, so a browser clock that is off neither refuses a good sign-in nor misdates the entry.
 *   - Nothing is kept until the server has the fleet: the key lives in this call's result until commit(), which the
 *     caller runs after the genesis POST succeeds (or a conflict verifies as this genesis). A POST the server refuses
 *     (a sign-in that ran out in between, stale_auth) leaves nothing behind, so a new createFleet after signing in again
 *     goes ahead (the Codex review's final round).
 *   - One use (G3), enforced here: refused if this install already has a key or a pin for the fleet, checked first and
 *     again by commit(), inside the one IndexedDB transaction that stores the key and pins the genesis (seq 0). Two tabs
 *     creating at once can't both keep a key: the second commit is refused. commit() runs at most once.
 *   - The recovery key's private half never leaves this call (G4): only its public half is in the body, and only the
 *     code is returned, to be shown once. Neither is stored or sent anywhere here.
 */
export async function createFleet(fleet: string, opts: { aud: string; authTimeMs: number; name: string; now?: number; freshMs?: number }): Promise<NewFleet> {
  fleetOk(fleet);
  const c = fleetCore();
  if (!c.AUDIENCES.includes(opts.aud)) throw new Error("not a Sagebrush audience");
  if (!Number.isSafeInteger(opts.authTimeMs) || opts.authTimeMs < 0) throw new Error("not a sign-in time");
  // (the name is signed into the chain and shown on the fleet's other devices and hosts: NFC, no control or format
  //  character (bidi overrides, zero-width characters), no line or paragraph separator; the security review's N1)
  // (checked before any trimming, so nothing forbidden hides at an edge; then only spaces are trimmed; the length in
  //  characters (code points), as the schema counts it, not UTF-16 units)
  const raw = String(opts.name ?? "").normalize("NFC");
  if (/[\p{Cc}\p{Cf}\u2028\u2029]/u.test(raw)) throw new Error("a device's name can't have control or formatting characters");
  const name = raw.trim();
  if ([...name].length < 1 || [...name].length > 64) throw new Error("a device's name is 1 to 64 characters");
  // (the sign-in the genesis names must still be fresh, as the server will check (person.ts reauthCovers: the session's
  //  own grant, on its clock): else no key is made for an entry it would refuse)
  const now = opts.now ?? Date.now(), freshMs = opts.freshMs ?? AUTH_MAX_AGE_MS;
  if (!Number.isSafeInteger(now) || !Number.isSafeInteger(freshMs) || freshMs < 0) throw new Error("not a sign-in window");
  if (now - opts.authTimeMs > freshMs || opts.authTimeMs > now + AUTH_SKEW_MS) throw new Error("the sign-in is too old to create a fleet: sign in again");
  if (await deviceKey(fleet)) throw new Error("this install already has a device key for the fleet");
  if (await pin(fleet)) throw new Error("this install already follows that fleet");
  let keys: CryptoKeyPair;
  try { keys = (await crypto.subtle.generateKey({ name: "Ed25519" }, false, ["sign", "verify"])) as CryptoKeyPair; } catch { throw new Error("this browser can't hold a Sagebrush device key"); }
  if (keys.privateKey.extractable !== false) throw new Error("this browser can't hold a Sagebrush device key");
  const publicRaw = new Uint8Array(await crypto.subtle.exportKey("raw", keys.publicKey));
  if (publicRaw.length !== 32) throw new Error("not an Ed25519 public key");
  const code = c.newRecoveryCode();
  const recovery = await c.recoveryKey(code, fleet);
  const device = c.newId();
  const body = {
    fleet, aud: opts.aud, seq: 0, prev: "", at_ms: now, auth_time_ms: opts.authTimeMs, op: "genesis",
    device: { id: device, alg: "ed25519", key: c.b64(publicRaw), name, tier: "browser" },
    recovery_key: { alg: "ed25519", key: c.b64(recovery.raw) },
  };
  c.bodyValidator("device-chain")(body);
  const signer = { kind: "device", id: device, alg: "ed25519", key: await c.keyId("ed25519", publicRaw) };
  const key = await c.asKey(publicRaw, async (m: Uint8Array) => new Uint8Array(await crypto.subtle.sign("Ed25519", keys.privateKey, new Uint8Array(m))));
  const entry: Uint8Array = await c.seal("sb.device-chain.v1", signer, body, key);
  // (the chain's genesis rules, as the server applies them: a chain's first entry, signed by the device it enrolls)
  const { state } = await c.applyChainEntry(null, entry, { aud: opts.aud, fleet });
  // (the chain state's own position: seq, and head, the entry's hash)
  const head: Pin = { seq: state.seq, hash: state.head };
  if (head.seq !== 0 || typeof head.hash !== "string" || !HASH.test(head.hash)) throw new Error("the genesis didn't verify");
  // (one commit at a time, and none after one succeeded; a commit that failed (storage full, the database closed) kept
  //  nothing, all or nothing in its transaction, so it may run again: the server may already hold this genesis, and
  //  this key is then the fleet's only device key (the Codex review's final round))
  let phase: "open" | "running" | "kept" = "open";
  const commit = async () => {
    if (phase === "kept") throw new Error("this fleet's key is already kept");
    if (phase === "running") throw new Error("this fleet's key is being kept");
    phase = "running";
    try {
      const tx = (await open()).transaction(["keys", "pins"], "readwrite");
      const ks = tx.objectStore("keys"), ps = tx.objectStore("pins");
      if ((await req(ks.getKey(fleet))) !== undefined || (await req(ps.getKey(fleet))) !== undefined) {
        tx.abort();
        throw new Error("this install already has a device key for the fleet");
      }
      // (both or neither: a request that throws aborts the transaction, so no key is kept without its pin)
      try {
        ks.add({ keys, publicRaw, created: Date.now(), device } satisfies KeyRecord, fleet);
        ps.add({ seq: 0, hash: head.hash } satisfies PinRecord, fleet);
      } catch (e) { try { tx.abort(); } catch { /* (already ended) */ } throw e; }
      await done(tx);
      phase = "kept";
    } finally {
      if (phase === "running") phase = "open";
    }
  };
  return { entry, recoveryCode: c.showCode(code), device, commit };
}

/** The /api/fleet/v1/pairings/lookup answer's fields (web/cloud/fleet/pairing.ts): the waiting host, by its code. */
export type PairLookup = { pairing: string; host: string; sign_key: string; enc_key: string; fingerprint: string; name: string; expires_at_ms: number };
/** What approveHostPair gives back: the two signed objects for POST /api/fleet/v1/pairings/approve, and what the page
 * shows: the host's name and the fingerprint as recomputed here from its keys, in the form the GPU card shows. */
export type HostApproval = { approval: Uint8Array; cert: Uint8Array; fingerprint: string; host: string; name: string };

/**
 * Approve one waiting host (the Dec 12 path, piece 7; the security review's G1 shape and conditions for PR 3): this
 * device signs the sb.approval.v1 "host-pair" approval and the sb.host-cert.v1 certificate the approve route needs, both
 * built HERE from the lookup's answer, and nothing else, so no signer for approvals or certificates is handed out.
 *   - The lookup's fields are re-checked: ids, both keys exactly 32 bytes (the signing key a valid Ed25519 key, the
 *     encryption key not zero), the name by the schema and the N1 rule, the code's expiry in the future, and the
 *     fingerprint recomputed from host and keys (core hostFingerprint): a mismatch signs nothing.
 *   - chain_seq is this device's own pin, read here (never the caller's); a forked or missing pin signs nothing.
 *   - The approval lives until min(now + 10 minutes, the code's expiry) (verify.mjs's cap); the certificate has no
 *     expiry field (§3.1): the server's quiet-host backstop and revocation bound it.
 *   - Both bodies pass the schema before signing; the fork and reset checks run before and after, as deviceSigner's.
 *   - Nothing is stored. The page shows the returned fingerprint and name, and calls this only after the person's click.
 */
export async function approveHostPair(fleet: string, lookup: PairLookup, opts: { aud: string; authTimeMs: number; now?: number }): Promise<HostApproval> {
  fleetOk(fleet);
  const c = fleetCore();
  if (!c.AUDIENCES.includes(opts.aud)) throw new Error("not a Sagebrush audience");
  if (!Number.isSafeInteger(opts.authTimeMs) || opts.authTimeMs < 0) throw new Error("not a sign-in time");
  const L = (lookup ?? {}) as Partial<PairLookup>;
  if (!c.isId(L.pairing) || !c.isId(L.host)) throw new Error("not a pairing");
  let signRaw: Uint8Array, encRaw: Uint8Array;
  try {
    signRaw = c.unb64(L.sign_key, 32);
    encRaw = c.unb64(L.enc_key, 32);
    c.checkPublicKey(signRaw);
  } catch { throw new Error("that computer's keys aren't valid"); }
  if (encRaw.every((x: number) => x === 0)) throw new Error("that computer's keys aren't valid");
  const name = typeof L.name === "string" ? L.name : "";
  if (name !== name.normalize("NFC") || /[\p{Cc}\p{Cf}\u2028\u2029]/u.test(name)) throw new Error("that computer's name isn't valid");
  const full: Uint8Array = await c.hostFingerprint(L.host, signRaw, encRaw);
  if (c.b64(full) !== L.fingerprint) throw new Error("that computer's fingerprint doesn't match its keys: nothing was signed");
  const at = opts.now ?? Date.now();
  if (!Number.isSafeInteger(L.expires_at_ms) || (L.expires_at_ms as number) <= at) throw new Error("this pairing code has expired");
  const p = await pin(fleet);
  if (!p) throw new Error("this device doesn't follow that fleet");
  if (p.forked) throw new Error("this device's view of the fleet is forked: it signs nothing until it is reset");
  const subject = { host: L.host, sign_key: c.b64(signRaw), enc_key: c.b64(encRaw), fingerprint: c.b64(full), name };
  const approvalBody = {
    fleet, aud: opts.aud, approval: c.newId(), subject_hash: await c.sha256b64(c.enc(c.canonText(subject))), chain_seq: p.seq,
    at_ms: at, not_after_ms: Math.min(at + 10 * 60_000, L.expires_at_ms as number), auth_time_ms: opts.authTimeMs,
    kind: "host-pair", subject, requester: { pairing: L.pairing },
  };
  const certBody = { fleet, aud: opts.aud, host: L.host, sign_key: subject.sign_key, enc_key: subject.enc_key, fingerprint: subject.fingerprint, name, chain_seq: p.seq, at_ms: at };
  c.bodyValidator("approval")(approvalBody);
  c.bodyValidator("host-cert")(certBody);
  // (the stored key, as deviceSigner reads it, and the same checks: no fork, the key still the one stored)
  const tx = (await open()).transaction("keys", "readonly");
  const k = (await req(tx.objectStore("keys").get(fleet))) as KeyRecord | undefined;
  if (!k) throw new Error("this install has no device key for the fleet");
  if (!k.device || !c.isId(k.device)) throw new Error("this install's key wasn't enrolled here (createFleet): it can't approve");
  const publicRaw = new Uint8Array(k.publicRaw), priv = k.keys.privateKey;
  const check = async () => {
    const now = await pin(fleet);
    if (!now || now.forked) throw new Error("this device's view of the fleet is forked: it signs nothing until it is reset");
    if (now.seq !== p.seq || now.hash !== p.hash) throw new Error("the fleet's chain moved while approving: try again");
    const key = await deviceKey(fleet);
    if (!key || key.publicRaw.length !== 32 || key.publicRaw.some((b, i) => b !== publicRaw[i])) throw new Error("this install's device key for the fleet changed");
  };
  await check();
  const signer = { kind: "device", id: k.device, alg: "ed25519", key: await c.keyId("ed25519", publicRaw) };
  const key = await c.asKey(publicRaw, async (m: Uint8Array) => new Uint8Array(await crypto.subtle.sign("Ed25519", priv, new Uint8Array(m))));
  const approval: Uint8Array = await c.seal("sb.approval.v1", signer, approvalBody, key);
  const cert: Uint8Array = await c.seal("sb.host-cert.v1", signer, certBody, key);
  await check();
  return { approval, cert, fingerprint: c.showFingerprint(full), host: L.host as string, name };
}

/** How long a host-engine grant from this page lives; the person renews it from the keys page. */
export const HOST_GRANT_LIFE_MS = 30 * 24 * 60 * 60_000;

/**
 * Turn on one host's engine (notebooks and terminals: the host opens a kernel or a terminal only for the owner's session
 * under a grant with host_engine true, agent dispatch.mjs). This device signs ONE sb.host-grant.v1, built HERE from the
 * host's certificate as the server stored it, and nothing else, so no grant signer is handed out (G1, as approveHostPair):
 *   - the certificate is parsed here: an sb.host-cert.v1 of this fleet and audience, its host an id; the grant names its
 *     hash (the hash of its signed bytes), which the server checks against the host's current certificate;
 *   - the grant gives host_engine only: no agents, tags or subscriptions (the route refuses anything more);
 *   - gen is the caller's next generation (the host's grant_gen + 1); the server refuses one not strictly higher;
 *   - chain_seq is this device's own pin, read here; a forked or missing pin signs nothing;
 *   - it lives HOST_GRANT_LIFE_MS from now (not_before 60 s earlier, for clock skew), offline bounds as dev-init's;
 *   - auth_time_ms is the session's fresh sign-in (the route checks it is exactly that session's, reauthCovers);
 *   - the body passes the schema before signing; the fork, chain-move and key-reset checks run before and after.
 */
export async function grantHostEngine(fleet: string, certBytes: Uint8Array, opts: { aud: string; authTimeMs: number; gen: number; now?: number }): Promise<{ grant: Uint8Array; host: string; name: string }> {
  fleetOk(fleet);
  const c = fleetCore();
  if (!c.AUDIENCES.includes(opts.aud)) throw new Error("not a Sagebrush audience");
  if (!Number.isSafeInteger(opts.authTimeMs) || opts.authTimeMs < 0) throw new Error("not a sign-in time");
  if (!Number.isSafeInteger(opts.gen) || opts.gen < 1) throw new Error("not a grant generation");
  let env: { type?: unknown; signer?: unknown; body?: Record<string, unknown> };
  try { env = c.parseCanonical(certBytes); } catch { throw new Error("the machine's certificate isn't valid"); }
  const cb = env?.body;
  if (env?.type !== "sb.host-cert.v1" || !cb || cb.fleet !== fleet || cb.aud !== opts.aud || !c.isId(cb.host)) throw new Error("that isn't one of this fleet's machines");
  const certHash: string = await c.sha256b64(c.signedBytes("sb.host-cert.v1", env.signer, cb));
  const p = await pin(fleet);
  if (!p) throw new Error("this device doesn't follow that fleet");
  if (p.forked) throw new Error("this device's view of the fleet is forked: it signs nothing until it is reset");
  const at = opts.now ?? Date.now();
  const body = {
    fleet, aud: opts.aud, chain_seq: p.seq, host: cb.host as string, gen: opts.gen, cert: certHash, at_ms: at,
    not_before_ms: at - 60_000, not_after_ms: at + HOST_GRANT_LIFE_MS, auth_time_ms: opts.authTimeMs,
    agents: [], tags: [], subscriptions: [], offline: { revocation_check_s: 900, horizon_s: 3600 }, host_engine: true,
  };
  c.bodyValidator("host-grant")(body);
  const tx = (await open()).transaction("keys", "readonly");
  const k = (await req(tx.objectStore("keys").get(fleet))) as KeyRecord | undefined;
  if (!k) throw new Error("this install has no device key for the fleet");
  if (!k.device || !c.isId(k.device)) throw new Error("this install's key wasn't enrolled here (createFleet): it can't grant");
  const publicRaw = new Uint8Array(k.publicRaw), priv = k.keys.privateKey;
  const check = async () => {
    const now = await pin(fleet);
    if (!now || now.forked) throw new Error("this device's view of the fleet is forked: it signs nothing until it is reset");
    if (now.seq !== p.seq || now.hash !== p.hash) throw new Error("the fleet's chain moved while granting: try again");
    const key = await deviceKey(fleet);
    if (!key || key.publicRaw.length !== 32 || key.publicRaw.some((b, i) => b !== publicRaw[i])) throw new Error("this install's device key for the fleet changed");
  };
  await check();
  const signer = { kind: "device", id: k.device, alg: "ed25519", key: await c.keyId("ed25519", publicRaw) };
  const key = await c.asKey(publicRaw, async (m: Uint8Array) => new Uint8Array(await crypto.subtle.sign("Ed25519", priv, new Uint8Array(m))));
  const grant: Uint8Array = await c.seal("sb.host-grant.v1", signer, body, key);
  await check();
  return { grant, host: cb.host as string, name: typeof cb.name === "string" ? cb.name : "" };
}

/** How long a browser-key binding lives (the security review's ruling: at most 7 days; rebinding is one click). */
export const BIND_LIFE_MS = 7 * 24 * 60 * 60_000;
/** What bindBrowserKey gives back: the chain entry to POST to /api/fleet/v1/chain, the new binding's id (for the site
 * page), and when it ends. */
export type NewBinding = { entry: Uint8Array; binding: string; notAfterMs: number };

/**
 * Bind the site page's own key to this device (the Dec 12 path, piece 7, PR 4; the binding spec and the security
 * review's B1-B10): one sb.device-chain.v1 "bind" entry, built HERE, so no chain signer is handed out (G1). The caller
 * gives only the site key's 32 raw bytes and the site's 32-byte request, as base64url, and, for a rebind, the id of
 * this device's live binding to supersede (the server checks it is one). In the body:
 *   - device: this install's own device id (createFleet's record), signing its own binding;
 *   - bound: exactly one key, purpose "channel-sign", alg ed25519 (a valid Ed25519 key): nothing else may be bound;
 *   - seq and prev: this device's pin, the next position after it (the page syncs the chain first);
 *   - not_after_ms: at_ms + 7 days (BIND_LIFE_MS).
 * Signed with the stored key, with the fork, chain-move and key-reset checks before and after. Nothing is stored here.
 */
export async function bindBrowserKey(fleet: string, site: { key: string; request: string }, opts: { aud: string; authTimeMs: number; supersedes?: string; now?: number }): Promise<NewBinding> {
  fleetOk(fleet);
  const c = fleetCore();
  if (!c.AUDIENCES.includes(opts.aud)) throw new Error("not a Sagebrush audience");
  if (!Number.isSafeInteger(opts.authTimeMs) || opts.authTimeMs < 0) throw new Error("not a sign-in time");
  let keyRaw: Uint8Array, request: Uint8Array;
  try {
    keyRaw = c.unb64(site?.key, 32);
    c.checkPublicKey(keyRaw);
    request = c.unb64(site?.request, 32);
  } catch { throw new Error("the browser's key or request isn't valid"); }
  if (opts.supersedes !== undefined && !c.isId(opts.supersedes)) throw new Error("not a binding id");
  const p = await pin(fleet);
  if (!p) throw new Error("this device doesn't follow that fleet");
  if (p.forked) throw new Error("this device's view of the fleet is forked: it signs nothing until it is reset");
  const tx = (await open()).transaction("keys", "readonly");
  const k = (await req(tx.objectStore("keys").get(fleet))) as KeyRecord | undefined;
  if (!k) throw new Error("this install has no device key for the fleet");
  if (!k.device || !c.isId(k.device)) throw new Error("this install's key wasn't enrolled here (createFleet): it can't bind");
  const publicRaw = new Uint8Array(k.publicRaw), priv = k.keys.privateKey;
  // (the device's own key is never bound back to it: a site page must never hold the root key's binding)
  if (keyRaw.length === publicRaw.length && keyRaw.every((x: number, i: number) => x === publicRaw[i])) throw new Error("that is this device's own key: it can't be bound");
  const at = opts.now ?? Date.now();
  const binding = c.newId() as string;
  const body: Record<string, unknown> = {
    fleet, aud: opts.aud, seq: p.seq + 1, prev: p.hash, at_ms: at, auth_time_ms: opts.authTimeMs, op: "bind",
    binding, device: k.device, bound: [{ purpose: "channel-sign", alg: "ed25519", key: c.b64(keyRaw) }],
    not_after_ms: at + BIND_LIFE_MS, request: c.b64(request),
  };
  if (opts.supersedes !== undefined) body.supersedes = opts.supersedes;
  c.bodyValidator("device-chain")(body);
  const check = async () => {
    const now = await pin(fleet);
    if (!now || now.forked) throw new Error("this device's view of the fleet is forked: it signs nothing until it is reset");
    if (now.seq !== p.seq || now.hash !== p.hash) throw new Error("the fleet's chain moved while binding: try again");
    const key = await deviceKey(fleet);
    if (!key || key.publicRaw.length !== 32 || key.publicRaw.some((b, i) => b !== publicRaw[i])) throw new Error("this install's device key for the fleet changed");
  };
  await check();
  const signer = { kind: "device", id: k.device, alg: "ed25519", key: await c.keyId("ed25519", publicRaw) };
  const key = await c.asKey(publicRaw, async (m: Uint8Array) => new Uint8Array(await crypto.subtle.sign("Ed25519", priv, new Uint8Array(m))));
  const entry: Uint8Array = await c.seal("sb.device-chain.v1", signer, body, key);
  await check();
  return { entry, binding, notAfterMs: at + BIND_LIFE_MS };
}

/** The fleets this install holds a key or a pin for (the signer page's "unfinished fleet" check: a key made, its
 * genesis never accepted by the server). */
export async function fleetsHere(): Promise<string[]> {
  const tx = (await open()).transaction(["keys", "pins"], "readonly");
  const keys = (await req(tx.objectStore("keys").getAllKeys())) as IDBValidKey[];
  const pins = (await req(tx.objectStore("pins").getAllKeys())) as IDBValidKey[];
  return [...new Set([...keys, ...pins].map(String))].filter((f) => FLEET_ID.test(f)).sort();
}

/** "Reset this device" (§2): this install's key and pin for `fleet` deleted, the fork mark with them. The install is
 * then a new device, enrolled again from another device or with the recovery code. */
export async function resetDevice(fleet: string): Promise<void> {
  fleetOk(fleet);
  const tx = (await open()).transaction(["keys", "pins"], "readwrite");
  tx.objectStore("keys").delete(fleet);
  tx.objectStore("pins").delete(fleet);
  await done(tx);
}

/** The signer page's "unfinished fleet" reset (#6804): every listed fleet's key and pin deleted in ONE transaction, all
 * or none. Each pin is read inside it, and any one past genesis or marked forked (the server took that fleet, under
 * some account) refuses the whole reset with nothing deleted: another tab that moves a pin between the page's check
 * and the delete can't lose that fleet's key, and no reset is ever partial. */
export async function resetUnfinished(fleets: readonly string[]): Promise<void> {
  for (const f of fleets) fleetOk(f);
  const tx = (await open()).transaction(["keys", "pins"], "readwrite");
  const ks = tx.objectStore("keys"), ps = tx.objectStore("pins");
  for (const f of fleets) {
    const p = (await req(ps.get(f))) as PinRecord | undefined;
    if (p && (p.seq > 0 || p.forked)) {
      tx.abort();
      throw new Error("this browser's fleet moved on since it was checked: nothing was reset");
    }
  }
  for (const f of fleets) { ks.delete(f); ps.delete(f); }
  await done(tx);
}
