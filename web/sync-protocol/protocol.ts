// The sync protocol, version 1 (design/sync-server.md §5): the limits of
// §8, the forms of ids, and the checks every message passes before
// anything is written.  This is the open contract (MIT OR Apache-2.0) between
// the sync client (web/workspace/) and the sync server: the server's Worker
// (web/sync/server.ts) and objects (account.ts, doc.ts) import it, as will
// sagemathinc/sagebrush-cloud's after the split (plan-cloud-split-r1); the
// client (web/workspace/sync-client.ts) is tested against the same rules.

import { normPath, PathError, type Kind } from "../workspace/paths.ts";

// (2: every notebook merges exactly, CoCalc's way (plan-exact-only r1, Oct 30): a version 1 client merged concurrent
// edits by the older rule, so it is refused at hello (`invalid`) and never syncs with a version 2 one)
// (3: a blob is named by its `address` in blobs/check, the PUT's answer and a conflict's `held` (e2e PR 3a), where
// version 2 said `sha256`: a version 2 page is refused at hello and reloads, never sending a check this server refuses)
export const VERSION = 3;

/** §8: the server's limits.  Each has a test in web/sync/test-sync.mjs. */
export const LIMITS = {
  /**
   * a message on a socket, in UTF-8 bytes: a batch's largest body (1 MiB)
   * is 1.33 MiB as base64, and its 2,000 envelopes up to about 0.4 MiB more
   * (LIMIT-321-3: the design's 1 MiB + 64 KiB couldn't carry a full batch)
   */
  messageBytes: 2 << 20,
  batchBytes: 1 << 20,
  batchPatches: 2000,
  patchParents: 8,
  patchBlobs: 8,
  /** a patch inline in a batch; larger ones go as a blob (Env.blobs) */
  patchBytes: 256 << 10,
  opsPerMessage: 500,
  /** a sealed op's envelope, in bytes (design/e2e-encryption.md §4; e2e PR 5b) */
  sealedOpBytes: 64 << 10,
  /** the blob references one sealed op may add, and release, each */
  sealedOpRefs: 64,
  /** sealed ops an account's log keeps, until a signed checkpoint lets older ones go (§4.1; e2e PR 5e) */
  sealedLog: 1_000_000,
  entries: 100_000,
  folderEntries: 10_000,
  docsPerAccount: 100_000,
  /** requests a socket may have unanswered */
  inflight: 8,
  accountSockets: 20,
  docSocketsPerDoc: 50,
  docSocketsPerAccount: 64,
  docSocketsPerSession: 16,
  ticketsPerSession: 32,
  helloDocs: 1000,
  indexPage: 1000,
  indexPageBytes: 1 << 20,
  pullDefault: 100,
  pullMax: 500,
  pullBytes: 4 << 20,
  checkItems: 1000,
  /** batches per account: a burst, and the sustained rate a second */
  batchBurst: 20,
  batchRate: 4,
  opsPerMinute: 2000,
  uploadsAtOnce: 4,
  urlsPerMinute: 600,
  snapshotsKept: 3,
  liveBatches: 200,
  /** refusals a device may collect before it must rebuild (§5.2) */
  refusalsPerDevice: 10_000,
  /** a keepalive request (a page being hidden) */
  keepaliveBytes: 64 << 10,
};

/** How long a session is trusted on a socket before it is checked again (§2). */
export const RECHECK_MS = 10 * 60_000;
/** How long the limits from CoCalc are cached (§6). */
export const LIMITS_TTL_MS = 6 * 3600_000;
/** A document socket's ticket (§2). */
export const TICKET_MS = 2 * 60_000;
/** A pin's forward, and a grant's admission (§4.3, §4.5). */
export const PIN_MS = 5 * 60_000;
export const ADMIT_MS = 60_000;
/** A signed blob URL (§5.4). */
export const URL_MS = 5 * 60_000;

/** The codes a refusal uses (§5.2; slice 2's claims and fences, plan-sync-slice2-r9.md §5.8).  "unavailable": a feature
 * the deployment has switched off (2b-7's snapshots: `{why: "snapshots_off"}`, no retry_after; the client stops asking
 * for the session), doc-vectors.json's `refusals`. */
export const CODES = Object.freeze([
  "invalid", "exists", "missing", "conflict", "order", "epoch", "unknown_doc", "forbidden",
  "limit", "storage_full", "rate", "readonly", "deleting", "busy",
  "unknown_client", "fenced", "stale_epoch", "unavailable",
  // (force-reload plan r7.2 §2: a build below the floor, or not a registered release; and a commit whose floors went
  // stale between its two stages, retried)
  "stale_build", "floor_refresh",
] as const);
export type Code = (typeof CODES)[number];
const KNOWN_CODES: ReadonlySet<string> = new Set(CODES);
/** Whether `c` is one of the codes this build knows. */
export const isCode = (c: unknown): c is Code => typeof c === "string" && KNOWN_CODES.has(c);

export class SyncError extends Error {
  constructor(public code: Code, message: string, public detail?: Record<string, unknown>) { super(message); }
}
/**
 * What an RPC to an object answers: a refusal is a value, not a thrown
 * error, since an error's own fields don't survive the call.  A thrown
 * error therefore always means the answer was lost (design/sync-server.md §4.3).
 */
export type Result<T> = { ok: T } | { error: { code: SyncError["code"]; message: string; detail?: Record<string, unknown> } };
export function attempt<T>(f: () => T): Result<T> {
  try {
    return { ok: f() };
  } catch (e) {
    if (e instanceof SyncError) return { error: { code: e.code, message: e.message, ...(e.detail ? { detail: e.detail } : {}) } };
    throw e;
  }
}
export async function attemptAsync<T>(f: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: await f() };
  } catch (e) {
    if (e instanceof SyncError) return { error: { code: e.code, message: e.message, ...(e.detail ? { detail: e.detail } : {}) } };
    throw e;
  }
}
/** The value of a Result, or its refusal thrown as a SyncError. */
export function unwrap<T>(r: Result<T>): T {
  if ("error" in r) throw refusalOf(r.error);
  return r.ok;
}
/** A refusal as it arrived, as a SyncError.  A code this build doesn't know (a newer server's, or anything else) fails
 * closed: it becomes "invalid", which is final and never sent again, with the code it had in `detail.unknown_code`. */
export function refusalOf(e: { code?: unknown; message?: unknown; detail?: Record<string, unknown> }): SyncError {
  const message = typeof e?.message === "string" ? e.message : "refused";
  if (isCode(e?.code)) return new SyncError(e.code, message, e.detail);
  return new SyncError("invalid", `a refusal this build doesn't know: ${message}`, { unknown_code: typeof e?.code === "string" ? e.code.slice(0, 64) : null, final: true });
}

export const invalid = (m: string) => new SyncError("invalid", m);

// ---- the force-reload floors (plan force-reload r7.2 §1-§2)

/** A client's declared release: a registered build's ordinal `n` (releases.json, plus 1 per release) and the exact core
 * sha it was built from, or none (`n = 0`: a dev, CI or playground build).  A compatibility and accident guard, not
 * attestation: a client can claim any pair, and every write is still checked as before. */
export interface Release { n: number; core: string }
export const NO_RELEASE: Release = Object.freeze({ n: 0, core: "" });
export const RELEASE_MAX = 2 ** 31 - 1;
/** hello's optional `release` (absent: NO_RELEASE). */
export function checkRelease(v: unknown): Release {
  if (v === undefined) return NO_RELEASE;
  const o = fields(v, ["n", "core"], "release");
  if (!Number.isSafeInteger(o.n) || (o.n as number) < 1 || (o.n as number) > RELEASE_MAX) throw invalid("release: n");
  if (typeof o.core !== "string" || !/^[0-9a-f]{40}$/.test(o.core)) throw invalid("release: core");
  return { n: o.n as number, core: o.core };
}
/** The floors in force: the reload floor R, the compat floor C, and the served release's n. */
export interface Floors { reload: number; compat: number; served: number }
/** The admission bound: a release below it is refused.  R never locks out the served release (a rollback lowers it);
 * C is never lowered by a deployment. */
export const admissionBound = (f: Floors) => Math.max(Math.min(f.reload, f.served), f.compat);
/** Why `r` may not write under `f` (a stale_build refusal), or null.  A registered release is an exact {n, core} pair
 * of `registry` (n -> core): a known n with another sha, and an unknown n, are refused at any bound. */
export function releaseRefusal(r: Release, f: Floors, registry: ReadonlyMap<number, string>): SyncError | null {
  const bound = admissionBound(f);
  if (r.n === 0) return bound > 0 ? new SyncError("stale_build", "Sagebrush was updated: reload this page", { bound, why: "below" }) : null;
  if (registry.get(r.n) !== r.core) return new SyncError("stale_build", "this build isn't a registered release: reload this page", { bound, why: "unknown" });
  if (r.n < bound) return new SyncError("stale_build", "Sagebrush was updated: reload this page", { bound, why: "below" });
  return null;
}
const tooBig = (limit: string, max: number, m: string) => new SyncError("limit", m, { limit, max });

// ---- ids: the client's own, keyed by account (§3)

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const HEX12 = /^[0-9a-f]{12}$/;
const HEX16 = /^[0-9a-f]{16}$/;
export const HEX64 = /^[0-9a-f]{64}$/;
/** A device's id: 8-64 of [0-9A-Za-z_-]. */
const DEVICE = /^[0-9A-Za-z_-]{8,64}$/;

/** A document's id: a notebook's UUID or a board's (or chat's) 12 hex. */
export const isDocId = (s: unknown): s is string => typeof s === "string" && (UUID.test(s) || HEX12.test(s));
export const isFid = (s: unknown): s is string => typeof s === "string" && HEX16.test(s);
export const isSha = (s: unknown): s is string => typeof s === "string" && HEX64.test(s);
export const isHash = isSha;
/** A blob's address (e2e PR 3a, 3b; design/e2e-encryption.md §3.3): 64 hex, a plaintext account's (its bytes' SHA-256),
 * or a versioned keyed address, "a1:" and 64 hex (an end-to-end account's: HMAC under the epoch's address key). Only
 * where an address is meant: a plaintext op's sha256 and every ct_sha256 stay isSha. */
export const ADDRESS = /^(?:a1:)?[0-9a-f]{64}$/;
export const isAddress = (s: unknown): s is string => typeof s === "string" && ADDRESS.test(s);
/** A versioned keyed address only ("a1:" and 64 hex): what an end-to-end account's blobs are named by. */
export const isKeyedAddress = (s: unknown): s is string => typeof s === "string" && /^a1:[0-9a-f]{64}$/.test(s);
/**
 * Whether a patch's payload has a sealed slice's form (web/workspace/doc-seal.ts): the format byte 0x01, its key
 * generation (a cekId of 1 to 256 bytes of UTF-8, after its u32 length, then a u64 key epoch of at most 2^53 - 1), then
 * at least a seal id (32 bytes) and one chunk's tag (16). The server can't open it; this is the form an end-to-end
 * account's patches must have, so a client sending plain patches into one is refused, never stored.
 */
export function isSealedSlice(slice: Uint8Array): boolean {
  if (slice.length < 1 + 4 || slice[0] !== 0x01) return false;
  const view = new DataView(slice.buffer, slice.byteOffset, slice.byteLength);
  const len = view.getUint32(1);
  if (len < 1 || len > 256 || slice.length < 1 + 4 + len + 8 + 32 + 16) return false;
  try { new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(slice.subarray(5, 5 + len)); } catch { return false; }
  return view.getBigUint64(5 + len) <= BigInt(Number.MAX_SAFE_INTEGER);
}
export const isDevice = (s: unknown): s is string => typeof s === "string" && DEVICE.test(s);
export const isNat = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) >= 0;

export type DocKind = "notebook" | "board" | "chat";
const DOC_KINDS = new Set<string>(["notebook", "board", "chat"]);
const KINDS = new Set<string>(["notebook", "board", "file", "folder"]);

// ---- plain objects only, with exactly the fields allowed (§5: an unknown field is refused)

/** A plain object whose own keys are all in `allowed`: never a prototype's, never one more. */
export function fields(v: unknown, allowed: readonly string[], what: string): Record<string, unknown> {
  if (!v || typeof v !== "object" || Array.isArray(v) || Object.getPrototypeOf(v) !== Object.prototype) throw invalid(`${what}: an object`);
  for (const k of Object.keys(v)) if (!allowed.includes(k)) throw invalid(`${what}: unknown field ${JSON.stringify(k.slice(0, 40))}`);
  return v as Record<string, unknown>;
}
export const has = (o: Record<string, unknown>, k: string) => Object.prototype.hasOwnProperty.call(o, k);

function path(p: unknown, what: string): string {
  try {
    const n = normPath(p);
    // (only the normal form: two spellings of one path never reach the log)
    if (n !== p) throw new PathError("not in normal form");
    return n;
  } catch (e) {
    throw invalid(`${what}: ${e instanceof Error ? e.message : String(e)}`);
  }
}

// ---- index ops (§3; the client's Op with ref, fid, sha256, size, base)

export const OPS = ["create", "mkdir", "write", "rename", "duplicate", "remove", "restore", "adopt", "forget", "dropVersions"] as const;
export type OpName = (typeof OPS)[number];
/** Ops only a person may send, from a session: never a grant (§3, design/agent-endpoint.md §4). */
export const PERSON_ONLY = new Set<OpName>(["forget", "dropVersions"]);

export interface Op {
  dseq: number;
  t: number;
  by: string;
  op: OpName;
  path: string;
  to?: string;
  kind: Kind;
  ref?: string;
  fid?: string;
  sha256?: string;
  size?: number;
  base?: string;
  /** The fid of the folder this op puts something in (§3): a hint for the reducer, never checked here. */
  parent?: string;
}
const OP_FIELDS = ["dseq", "t", "by", "op", "path", "to", "kind", "ref", "fid", "sha256", "size", "base", "parent"] as const;
/** The ops that may say `to`: where it goes. */
const TO_OPS = new Set<string>(["rename", "duplicate", "remove", "restore"]);
/** The ops that put something in a folder, and so may name it by `parent`: on rename and duplicate, the destination's. */
const PLACES = new Set<string>(["create", "mkdir", "adopt", "write", "rename", "duplicate", "restore"]);

/** One op, checked: its shape, its paths, and the identity its kind needs. */
export function checkOp(v: unknown): Op {
  const o = fields(v, OP_FIELDS, "op");
  if (!isNat(o.dseq) || o.dseq < 1) throw invalid("op: dseq is a positive integer");
  if (!isNat(o.t)) throw invalid("op: t is a time in ms");
  if (typeof o.by !== "string" || !/^(person|agent:[^\u0000-\u001f\u007f]{1,64})$/.test(o.by)) throw invalid("op: by");
  if (typeof o.op !== "string" || !(OPS as readonly string[]).includes(o.op)) throw invalid("op: unknown op");
  if (typeof o.kind !== "string" || !KINDS.has(o.kind)) throw invalid("op: kind");
  const op: Op = { dseq: o.dseq, t: o.t, by: o.by, op: o.op as OpName, path: path(o.path, "op path"), kind: o.kind as Kind };
  if (has(o, "to")) op.to = path(o.to, "op to");
  // (rename and duplicate need `to`; remove and restore may say where in Trash, or where back to, as the client's
  // log and the shared reducer have them (sync-reduce.ts remove(to), restore(to)); no other op has it)
  if ((op.op === "rename" || op.op === "duplicate") && op.to === undefined) throw invalid("op: rename and duplicate need `to`");
  if (op.to !== undefined && !TO_OPS.has(op.op)) throw invalid("op: `to` is for rename, duplicate, remove and restore only");
  if (has(o, "ref")) {
    if (typeof o.ref !== "string" || o.ref.length === 0 || o.ref.length > 1024) throw invalid("op: ref");
    op.ref = o.ref;
  }
  if (has(o, "fid")) {
    if (!isFid(o.fid)) throw invalid("op: fid is 16 hex");
    op.fid = o.fid;
  }
  if (has(o, "sha256")) {
    if (!isSha(o.sha256)) throw invalid("op: sha256");
    op.sha256 = o.sha256;
  }
  if (has(o, "base")) {
    if (!isSha(o.base)) throw invalid("op: base");
    op.base = o.base;
  }
  if (has(o, "parent")) {
    if (!isFid(o.parent)) throw invalid("op: parent is a folder's fid, 16 hex");
    if (!PLACES.has(op.op)) throw invalid("op: parent is for an op that puts something in a folder");
    op.parent = o.parent;
  }
  if (has(o, "size")) {
    if (!isNat(o.size)) throw invalid("op: size");
    op.size = o.size;
  }
  const makes = op.op === "create" || op.op === "adopt" || op.op === "write";
  // (a document's contents are its id; a data file's are its bytes, by hash)
  if (makes && (op.kind === "notebook" || op.kind === "board") && !isDocId(op.ref)) throw invalid("op: a document's ref is its id");
  if (makes && op.kind === "file" && (!isFid(op.fid) || !isSha(op.sha256) || op.size === undefined)) throw invalid("op: a data file needs fid, sha256 and size");
  if (op.base !== undefined && !(op.op === "write" && op.kind === "file")) throw invalid("op: base is for a data file's write");
  return op;
}

// ---- sealed ops (design/e2e-encryption.md §4, §4.1; e2e PR 5b): an index op as the server sees it under end-to-end
// encryption.  The op is ciphertext the server never opens: it checks the envelope's form and size, the device's order,
// the key chain's head the op was sealed under (the current one), the signature of a device current in that chain over
// the op's place, envelope and references (so a device removed from the chain, or a session that isn't an E2E device,
// can't append or move a reference), and the references the op adds and releases, which are all it counts.

/** The key chain's head: the SHA-256 of its last entry, as unpadded base64url (43 characters). */
const CHAIN_HEAD = /^[A-Za-z0-9_-]{43}$/;
export const isChainHead = (s: unknown): s is string => typeof s === "string" && CHAIN_HEAD.test(s);

/** An E2E device's id in the key chain (26 base32 characters, as the fleet core's isId checks). */
const E2E_ID = /^[a-z2-7]{25}[aeimquy4]$/;
/** An Ed25519 signature: 64 bytes as unpadded base64url (86 characters). */
const SIG = /^[A-Za-z0-9_-]{86}$/;

/** A key chain's generation: its genesis entry's hash (a head's form) or, after a reset, the id it names (an E2E id). */
export const isChainGeneration = (s: unknown): s is string => isChainHead(s) || (typeof s === "string" && E2E_ID.test(s));

/** A release of one index reference: the address, and the seq of the accepted sealed op whose adds named it (e2e PR
 * 5d): it ends exactly that add, never a reference of another kind (a document's pin, a chunked file's manifest). */
export interface SealedRelease { address: string; add: number }

/** A sealed op: the envelope it follows (`after`: its hash, "" for its device's first; absent: the first signed form, which
 * is taken for no new op), its device order, the chain head (and that chain's generation) it was sealed under, its envelope, its
 * visible blob references, and the E2E device that signed it (web/workspace/e2e/sealed-op.mjs says what is signed). */
export interface SealedOp { dseq: number; head: string; chainGen: string; env: Uint8Array; adds: string[]; releases: SealedRelease[]; signer: string; sig: string; after?: string }

/** An envelope's SHA-256 as an ack names it: unpadded base64url, 43 characters (e2e/index-op.ts opHash, encoded). */
export const isEnvHash = (s: unknown): s is string => isChainHead(s);

/** One sealed op, checked: its form only (the server can't read it). */
export function checkSealedOp(v: unknown): SealedOp {
  const o = fields(v, ["dseq", "head", "chain_gen", "env", "adds", "releases", "signer", "sig", "after"], "sealed op");
  if (!isNat(o.dseq) || o.dseq < 1) throw invalid("sealed op: dseq is a positive integer");
  if (!isChainHead(o.head)) throw invalid("sealed op: head is the key chain's head, 43 base64url characters");
  if (!isChainGeneration(o.chain_gen)) throw invalid("sealed op: chain_gen is the key chain's generation");
  const env = fromB64(o.env, LIMITS.sealedOpBytes, "sealed_op_bytes");
  if (env.length === 0) throw invalid("sealed op: env is empty");
  const refs = (x: unknown, what: string): string[] => {
    if (x === undefined) return [];
    if (!Array.isArray(x) || !x.every(isAddress)) throw invalid(`sealed op: ${what} is a list of blob addresses`);
    if (x.length > LIMITS.sealedOpRefs) throw tooBig("sealed_op_refs", LIMITS.sealedOpRefs, `sealed op: at most ${LIMITS.sealedOpRefs} ${what}`);
    if (new Set(x).size !== x.length) throw invalid(`sealed op: ${what} names an address twice`);
    return x as string[];
  };
  // (each release names the add it ends; one address may be released more than once, an add at a time)
  const releases = (x: unknown): SealedRelease[] => {
    if (x === undefined) return [];
    if (!Array.isArray(x)) throw invalid("sealed op: releases is a list of {address, add}");
    if (x.length > LIMITS.sealedOpRefs) throw tooBig("sealed_op_refs", LIMITS.sealedOpRefs, `sealed op: at most ${LIMITS.sealedOpRefs} releases`);
    const out: SealedRelease[] = [];
    const seen = new Set<string>();
    for (const r of x) {
      const f = fields(r, ["address", "add"], "release");
      if (!isAddress(f.address) || !isNat(f.add) || f.add < 1) throw invalid("sealed op: a release is {address, add}: a blob address and the seq of the op that added it");
      const k = f.address + ":" + f.add;
      if (seen.has(k)) throw invalid("sealed op: releases names one add twice");
      seen.add(k);
      out.push({ address: f.address, add: f.add });
    }
    return out;
  };
  if (typeof o.signer !== "string" || !E2E_ID.test(o.signer)) throw invalid("sealed op: signer is an E2E device's id");
  if (typeof o.sig !== "string" || !SIG.test(o.sig)) throw invalid("sealed op: sig is an Ed25519 signature, 86 base64url characters");
  if (o.after !== undefined && o.after !== "" && !isEnvHash(o.after)) throw invalid("sealed op: after is an envelope's hash, or empty");
  return { ...(o.after === undefined ? {} : { after: o.after as string }), dseq: o.dseq, head: o.head, chainGen: o.chain_gen, env, adds: refs(o.adds, "adds"), releases: releases(o.releases), signer: o.signer, sig: o.sig };
}

// ---- batches (§4.1, §5.3)

/** A patch's checked envelope: its graph, beside its opaque payload. */
export interface Env { cseq: number; id: string; parents: string[]; size: number; blobs?: string[] }
export interface Head { epoch: number; seq: number }
export interface Batch { owner?: string; doc: string; kind?: DocKind; epoch: number; expect_head?: Head; patches: Env[]; body: Uint8Array }

/** patchflow's PatchId: 11 base-36 characters of time, "_", the client's id (patch-id.js). */
const PATCH_ID = /^[0-9a-z]{11}_[0-9A-Za-z_-]{1,64}$/;
export const isPatchId = (s: unknown): s is string => typeof s === "string" && PATCH_ID.test(s);
/** The patchflow client a patch id names. */
export const clientOf = (id: string) => id.slice(12);

/** base64 to bytes, bounded by its length before anything is decoded. */
export function fromB64(s: unknown, max: number, limit = "batch_bytes"): Uint8Array {
  if (typeof s !== "string" || !/^[A-Za-z0-9+/]*={0,2}$/.test(s) || s.length % 4 !== 0) throw invalid("body: base64");
  if (s.length > Math.ceil(max / 3) * 4) throw tooBig(limit, max, `body: at most ${max} bytes`);
  const bin = atob(s);
  if (bin.length > max) throw tooBig(limit, max, `body: at most ${max} bytes`);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
export function toB64(b: Uint8Array): string {
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

export function checkHead(v: unknown, what: string): Head {
  const h = fields(v, ["epoch", "seq"], what);
  if (!isNat(h.epoch) || !isNat(h.seq)) throw invalid(`${what}: epoch and seq`);
  return { epoch: h.epoch, seq: h.seq };
}

/** One patch's envelope, checked for shape and size. */
export function checkEnv(p: unknown): Env {
  const e = fields(p, ["cseq", "id", "parents", "size", "blobs"], "patch");
  if (!isNat(e.cseq) || e.cseq < 1) throw invalid("patch: cseq is a positive integer");
  if (!isPatchId(e.id)) throw invalid("patch: id");
  if (!Array.isArray(e.parents) || !e.parents.every(isPatchId)) throw invalid("patch: parents");
  if (e.parents.length > LIMITS.patchParents) throw tooBig("patch_parents", LIMITS.patchParents, "patch: too many parents");
  if (new Set(e.parents).size !== e.parents.length || e.parents.includes(e.id)) throw invalid("patch: parents repeat, or name the patch itself");
  if (!isNat(e.size)) throw invalid("patch: size");
  if (e.size > LIMITS.patchBytes) throw tooBig("patch_bytes", LIMITS.patchBytes, "a patch over the inline limit goes as a blob");
  const env: Env = { cseq: e.cseq, id: e.id, parents: e.parents as string[], size: e.size };
  if (has(e, "blobs")) {
    if (!Array.isArray(e.blobs) || e.blobs.length === 0 || !e.blobs.every(isSha) || new Set(e.blobs).size !== e.blobs.length) throw invalid("patch: blobs");
    if (e.blobs.length > LIMITS.patchBlobs) throw tooBig("patch_blobs", LIMITS.patchBlobs, "patch: too many blobs");
    env.blobs = e.blobs as string[];
  }
  return env;
}

/** A batch's envelopes and body, checked for shape and size; the order is the document's to check (§4.2). */
export function checkBatch(v: Record<string, unknown>, opts: { bodyKey?: string } = {}): Batch {
  if (!isDocId(v.doc)) throw invalid("batch: doc");
  if (has(v, "owner") && !isHash(v.owner)) throw invalid("batch: owner is an account hash");
  if (!isNat(v.epoch)) throw invalid("batch: epoch");
  if (has(v, "kind") && !(typeof v.kind === "string" && DOC_KINDS.has(v.kind))) throw invalid("batch: kind");
  if (!Array.isArray(v.patches) || v.patches.length === 0) throw invalid("batch: patches");
  if (v.patches.length > LIMITS.batchPatches) throw tooBig("batch_patches", LIMITS.batchPatches, "too many patches");
  const body = fromB64(v[opts.bodyKey ?? "body"], LIMITS.batchBytes);
  const patches = v.patches.map(checkEnv);
  // (the payloads are the body, exactly: no bytes the envelopes don't account for, none they claim that aren't there)
  if (patches.reduce((n, p) => n + p.size, 0) !== body.length) throw invalid("batch: the patches' sizes don't add up to the body");
  const b: Batch = { doc: v.doc, epoch: v.epoch, patches, body };
  if (has(v, "owner")) b.owner = v.owner as string;
  if (has(v, "kind")) b.kind = v.kind as DocKind;
  if (has(v, "expect_head")) b.expect_head = checkHead(v.expect_head, "batch: expect_head");
  return b;
}

/** A plain JSON message from a socket or request, bounded before it is parsed. */
export function parseMessage(raw: string | ArrayBuffer, max = LIMITS.messageBytes): Record<string, unknown> {
  if (typeof raw !== "string") throw invalid("messages are text");
  // (a UTF-16 length over max is over in bytes too; the exact check is on the encoding)
  if (raw.length > max || enc.encode(raw).length > max) throw tooBig("message_bytes", max, "message too large");
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    throw invalid("not JSON");
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) throw invalid("a message is an object");
  return v as Record<string, unknown>;
}

// ---- small helpers shared by the objects

export const enc = new TextEncoder();
export const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
export async function sha256Hex(data: Uint8Array | string): Promise<string> {
  return hex(await crypto.subtle.digest("SHA-256", typeof data === "string" ? enc.encode(data) : (data as BufferSource)));
}
export async function hmacHex(key: string, msg: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", enc.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", k, enc.encode(msg)));
}
/** Equal strings, in time independent of where they differ. */
export function same(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
/** The account's hash, as sharing names it (web/share/server.ts accountHash). */
export const accountHash = (account: string) => sha256Hex("sagebrush-account\n" + account);
export const randomHex = (n: number) => hex(crypto.getRandomValues(new Uint8Array(n)));

/** A token bucket: `burst` at once, refilled at `rate` a second.  In memory (§2). */
export class Bucket {
  private tokens: number;
  private at: number;
  constructor(private burst: number, private rate: number, now = Date.now()) {
    this.tokens = burst;
    this.at = now;
  }
  /**
   * Takes `n` if there are that many, and returns 0; otherwise takes none
   * and returns the ms until there are (Infinity if `n` is over the burst,
   * which can never fit).
   */
  take(n = 1, now = Date.now()): number {
    this.tokens = Math.min(this.burst, this.tokens + (Math.max(0, now - this.at) / 1000) * this.rate);
    this.at = now;
    if (n > this.burst) return Infinity;
    if (this.tokens >= n) {
      this.tokens -= n;
      return 0;
    }
    return Math.ceil(((n - this.tokens) / this.rate) * 1000);
  }
}
