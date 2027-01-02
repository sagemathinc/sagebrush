// The account's E2E key chain on the server (design/e2e-encryption.md §2, §2.1, §3.4, §11.2; PR 2c), kept in the
// account's sync object (SyncAccount). The server stores the chain and can't forge it: every entry is checked by the
// E2E core (web/workspace/e2e/core) before it is kept, and devices check it all again themselves.
//
// - An entry is kept only with its package (checkTransition: the new epoch's committed keyring and exactly one wrapper
//   per required recipient), all in one transaction that first checks the head hasn't moved. So no reader ever sees an
//   entry without what must travel with it, and a stale append is refused (`conflict`, with the head).
// - Readers get the chain in pages, a recipient's latest wrapper for the current epoch, and the current epoch's keyring.
//   The recovery key's wrapper is found by account only, never by anything a recovery code derives.
// - What is kept: every keyring row (60 bytes an epoch; keyrings are chained, so a device walks back through them to any
//   earlier epoch's secret, and only a signed coverage manifest may ever drop one), and only the current epoch's
//   wrappers (one per recipient, the latest); superseded wrappers go in the append's own transaction. The chain is
//   bounded by entries since the last reset; past the bound a verified removal or recovery still goes in, and a
//   recovery-signed reset at any length: it compacts the chain to itself (a new generation, the recovering device
//   alone), so the person can always recover, whatever a compromised device appended. The replayed state is cached in
//   memory; a restart rebuilds it once, loading a compacted chain under the anchor and checkpoint hash recorded with the
//   reset.
// - The tables are made on first use, so nothing changes for an account while E2E is off.
// - The chain is the account's identity, so it survives "Delete my synced data" (a new sync generation): the chain, the
//   current keyring and the current wrappers stay (E2E_KEEP), and the mailbox goes. A new genesis would conflict with
//   every honest device's pin, and dropping the recovery key's wrapper would break recovery. Deleting the CoCalc account
//   itself deletes every E2E row.
// - Reads never replay: the head, the current epoch and the current devices are a row written in each append's
//   transaction.
// - The enrollment mailbox: short-lived messages by session and phase, each phase written once and only after the one
//   before it, expiring 10 minutes after phase 1. It is untrusted by design (the protocol authenticates every
//   message); these rules only bound what it stores.
//
// Errors are SyncErrors with fixed messages; the E2E core's own code goes in `detail.reason`.

import { SyncError, same } from "../sync-protocol/protocol.ts";
import * as E from "../workspace/e2e/core/index.mjs";
import { e2eCore } from "../workspace/e2e/core-ready.ts";
import { EPOCH_ID, HOST_VOLUME_ID, KEYED_VOLUME_ID, SEALED_VOLUME_KEY, VOLUME_KEY_ALG, VOLUME_KEY_GENERATION, volumeKeyPutMessage } from "../workspace/e2e/volume-key.mjs";
import { CLOUD_CHALLENGE, cloudTokenMessage } from "../workspace/e2e/cloud-token.mjs";
import { CLI_CHALLENGE, cliTokenMessage } from "../workspace/e2e/cli-token.mjs";
import { CLI_ACCESS, cliAccessHash } from "../workspace/e2e/cli-join.mjs";
import { accountRecordHash, accountRecordMessage, RECORD_KINDS, RECORD_SIZES } from "../workspace/e2e/account-record.mjs";
import { verifyStrict } from "../workspace/e2e/core/sealed-prims.mjs";

export const E2E = Object.freeze({
  /** an entry's bytes, as the core's signed objects are bounded */
  entryBytes: 64 << 10,
  /** wrappers in one append: one per device and the recovery key */
  wrappers: 64,
  /** one wrapper's bytes */
  wrapperBytes: 8 << 10,
  /** a keyring's bytes: one secret, its nonce and tag (chained keyrings: constant, whatever the epoch) */
  keyringBytes: 60,
  /** entries per page of the chain, and its bytes */
  page: 256,
  pageBytes: 1 << 20,
  /** entries in one account's chain: every append replays it (cached), so it is bounded */
  entries: 1024,
  /** past `entries`, room kept for removals and recoveries only: a compromised device that fills the chain with
   * ordinary transitions can't block the person's own removal or recovery (it can only remove, at most the current
   * devices, out of these) */
  reserve: 64,
  /** devices current at once, so an append's package stays bounded */
  devices: 48,
  /** one mailbox message */
  messageBytes: 16 << 10,
  /** live enrollment sessions per account */
  sessions: 16,
  /** an enrollment session's life, from its phase 1 */
  sessionMs: 10 * 60_000,
  phases: 5,
  /** appends a minute, per account: each one replays and checks signatures */
  appendsPerMinute: 30,
  /** mailbox writes and reads a minute, per account */
  mailPerMinute: 240,
  /** verified resets a minute, per account: charged only after a reset's recovery signature and package check, so only
   * the holder of the current recovery code can spend it, and never from the appends' bucket */
  resetsPerMinute: 4,
  /** recovery-signed reset attempts a minute, per account: charged once a claimed reset's outer signature verifies
   * against the current recovery key, before its package is checked; an invalid signature costs one Ed25519 check
   * and draws on nothing, so no other device can spend this */
  resetWorkPerMinute: 30,
  /** volumes an account keeps wrapped keys for. Rows per volume aren't bounded: there's one for each epoch, and a bound
   * there would one day refuse the row that lets the person's devices open the volume */
  volumeKeys: 4096,
  /** volumes' keys that go with one entry that begins an epoch */
  volumeKeysCarried: 256,
  /** volume-key writes a minute, per account: each one replays the chain (cached) and checks a signature */
  volumeKeyPutsPerMinute: 60,
  /** writes of the account's own record a minute, per account: each one checks a signature and replaces up to 256 KiB */
  recordPutsPerMinute: 30,
  /** how far a version of it may be after the stored one: so many that no device gets there, and too few to use up the numbers */
  recordAhead: 1_000_000,
  /** devices' proofs for a cloud token a minute, per account: each one checks a signature (a token lasts 15 minutes) */
  cloudProofsPerMinute: 120,
  /** a command-line device's tokens in cliUsedMs, per device: counted once its signature is good, so nobody else can use
   * them up */
  cliTokens: 20,
  /** how long a used challenge is kept: its two minutes (cloud-route.ts, CLOUD.challengeMs), and one for clocks that
   * differ */
  cliUsedMs: 3 * 60_000,
  /** one-time codes for a command-line device open at once, per account (used ones that haven't ended count) */
  cliCodes: 4,
  /** a joining command-line device's requests a minute, for each code: never drawn from the account's own bucket, so
   * whoever has a stolen code can't use up the browser's */
  cliJoinPerMinute: 120,
  /** how long a replaced recovery code holds back the browsers that came in with one before it (heldBack) */
  heldMs: 7 * 86_400_000,
});

export const E2E_SCHEMA = [
  "CREATE TABLE IF NOT EXISTS e2e_chain (seq INTEGER PRIMARY KEY, entry TEXT NOT NULL, head TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS e2e_keyrings (epoch INTEGER PRIMARY KEY, generation TEXT NOT NULL, suite INTEGER NOT NULL, prev TEXT NOT NULL, prev_ring TEXT NOT NULL, hash TEXT NOT NULL, bytes BLOB NOT NULL)",
  "CREATE TABLE IF NOT EXISTS e2e_wrappers (id TEXT PRIMARY KEY, seq INTEGER NOT NULL, kind TEXT NOT NULL, rid TEXT NOT NULL, epoch INTEGER NOT NULL, bytes TEXT NOT NULL)",
  "CREATE INDEX IF NOT EXISTS e2e_wrappers_to ON e2e_wrappers (kind, rid, seq)",
  "CREATE TABLE IF NOT EXISTS e2e_head (id INTEGER PRIMARY KEY CHECK (id = 1), seq INTEGER NOT NULL, head TEXT NOT NULL, epoch INTEGER NOT NULL, devices TEXT NOT NULL, base INTEGER NOT NULL, generation TEXT NOT NULL, recovery_sign TEXT NOT NULL, recovery_key TEXT NOT NULL)",
  // (after a reset: the anchor the store loads the compacted chain under, and the hash of the checkpoint state it derived)
  "CREATE TABLE IF NOT EXISTS e2e_checkpoint (id INTEGER PRIMARY KEY CHECK (id = 1), seq INTEGER NOT NULL, hash TEXT NOT NULL, generation TEXT NOT NULL, state_hash TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS e2e_mailbox (session TEXT NOT NULL, phase INTEGER NOT NULL, msg TEXT NOT NULL, expires INTEGER NOT NULL, PRIMARY KEY (session, phase))",
  // (a storage volume's wrapped master keys (volume-key.mjs): a row for each volume, key generation and recipient,
  // inserted once and never replaced, so a wrap the server can't open, from a buggy client or a compromised device, never
  // takes the place of a good one. With each: the chain generation and position it was stored at, the device that signed
  // it and its signature, so a device can check who stored a row (and one not kept now could never be added). The table before this one, e2e_volume_keys, replaced wraps in place; no client used it and nothing reads
  // or makes it now)
  "CREATE TABLE IF NOT EXISTS e2e_volume_wraps (vid TEXT NOT NULL, key_gen INTEGER NOT NULL, recipient_kind TEXT NOT NULL, recipient_id TEXT NOT NULL, alg INTEGER NOT NULL, commitment TEXT NOT NULL, sealed BLOB NOT NULL, signer TEXT NOT NULL, sig TEXT NOT NULL, generation TEXT NOT NULL, seq INTEGER NOT NULL, PRIMARY KEY (vid, key_gen, recipient_kind, recipient_id))",
  // (a volume's keys after its first: the number, and the next lower one stored for the volume as this one's first row came
  // (null: none). Written with that row, once, and never worked out again)
  "CREATE TABLE IF NOT EXISTS e2e_volume_before (vid TEXT NOT NULL, key_gen INTEGER NOT NULL, before_gen INTEGER, PRIMARY KEY (vid, key_gen))",
  // (command-line devices' challenges that were used, until they would have lapsed anyway: each gives one token)
  "CREATE TABLE IF NOT EXISTS e2e_cli_used (challenge TEXT PRIMARY KEY, device TEXT NOT NULL, until INTEGER NOT NULL)",
  // (one-time codes for a command-line device to join with (cli-join.mjs): the mailbox's id, the SHA-256 of what opens it,
  // when it lapses, whether it was used or cancelled, and once used the hash of message 1. A row stays a day after it
  // lapsed, so its id is never opened again. Not kept by a purge: "Delete my synced data" ends every open code)
  "CREATE TABLE IF NOT EXISTS e2e_cli_joins (session TEXT PRIMARY KEY, access TEXT NOT NULL, until INTEGER NOT NULL, state TEXT NOT NULL CHECK (state IN ('open', 'used', 'cancelled')), first TEXT)",
  // (when each entry was stored, by this server's clock: for the person to look at, never for a check)
  "CREATE TABLE IF NOT EXISTS e2e_times (seq INTEGER PRIMARY KEY, at INTEGER NOT NULL)",
  // (each time the keys that the recovery code opens were asked for, for the account's browsers to tell. Those within
  //  an hour of a first one, at `at`, are one row: `n` times, the last at `last`; `mail` is a name made up for them)
  "CREATE TABLE IF NOT EXISTS e2e_code_asks (id INTEGER PRIMARY KEY, at INTEGER NOT NULL, last INTEGER NOT NULL, n INTEGER NOT NULL, mail TEXT NOT NULL)",
  // (volumes deleted lately: a key's PUT that found its volume before the deletion is refused after it)
  "CREATE TABLE IF NOT EXISTS e2e_volumes_gone (vid TEXT PRIMARY KEY, at INTEGER NOT NULL)",
  // (the account's own record (account-record.mjs): its newest version, whole, with what its signature covers, so that a
  // device can check who wrote it and when in the key chain's life)
  "CREATE TABLE IF NOT EXISTS e2e_record (id INTEGER PRIMARY KEY CHECK (id = 1), version INTEGER NOT NULL, prev TEXT NOT NULL, hash TEXT NOT NULL, generation TEXT NOT NULL, head TEXT NOT NULL, epoch INTEGER NOT NULL, signer TEXT NOT NULL, sealed BLOB NOT NULL, sig TEXT NOT NULL)",
];

/** The entries that may bring the volumes' keys, sealed for the epoch they begin. (Not a recovery's: the person first says which of
 *  the browsers in it are still theirs) */
const CARRIES = new Set(["remove", "epoch"]);

/** One row of a storage volume's wrapped keys, as a device sends it. */
type VolumeKeyForm = { vid: string; keyGen: number; recipientKind: string; recipientId: string; alg: number; commitment: string; signer: string; sealed: Uint8Array; sig: Uint8Array };
/** `b` read as one: its form alone, not who signed it. */
function volumeKeyForm(vid: unknown, b: Record<string, unknown>): VolumeKeyForm {
  if (typeof vid !== "string" || !KEYED_VOLUME_ID.test(vid)) throw new SyncError("invalid", "a volume id is 26 lowercase base32 characters, or a host copy's");
  const { key_gen: keyGen, recipient_kind: recipientKind, recipient_id: recipientId, alg, commitment, signer } = b;
  if (!Number.isSafeInteger(keyGen) || (keyGen as number) < VOLUME_KEY_GENERATION) throw new SyncError("invalid", `a key's number is an integer from ${VOLUME_KEY_GENERATION} on`);
  if (keyGen !== VOLUME_KEY_GENERATION && HOST_VOLUME_ID.test(vid)) throw new SyncError("invalid", `a host's saved folder has key ${VOLUME_KEY_GENERATION} alone`);
  if (recipientKind !== "account-epoch") throw new SyncError("invalid", "the only recipient kind is account-epoch");
  if (typeof recipientId !== "string" || !EPOCH_ID.test(recipientId)) throw new SyncError("invalid", "an account-epoch's id is its number in decimal");
  if (alg !== VOLUME_KEY_ALG) throw new SyncError("invalid", `the only wrap format is ${VOLUME_KEY_ALG}`);
  if (typeof signer !== "string" || !ID.test(signer)) throw new SyncError("invalid", "the signer is a device id");
  if (typeof b.sealed !== "string" || typeof b.sig !== "string") throw new SyncError("invalid", "sealed and sig are base64url");
  if (typeof commitment !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(commitment) || b64(unb64(commitment)) !== commitment) throw new SyncError("invalid", "a commitment is 32 bytes, base64url");
  const sealed = unb64(b.sealed), sig = unb64(b.sig);
  // (the format byte leads the sealed bytes too; the encoding before this one was 92 bytes and had none)
  if (sealed.length !== SEALED_VOLUME_KEY || b64(sealed) !== b.sealed || sealed[0] !== alg) throw new SyncError("invalid", `a sealed volume key is ${SEALED_VOLUME_KEY} bytes, base64url, the first its format`);
  if (sig.length !== 64 || b64(sig) !== b.sig) throw new SyncError("invalid", "a signature is 64 bytes, base64url");
  return { vid, keyGen: keyGen as number, recipientKind, recipientId, alg, commitment, signer, sealed, sig };
}

/** The entries that need a sign-in confirmed recently: the first, and each that changes who opens the account's files. */
const FRESH_OPS = new Set(["genesis", "add", "remove", "epoch", "replace-recovery", "recover", "reset"]);

/** How long it is told that the recovery key's wrapper was asked for, and how long after a first time the others count with it. */
const ASKS_KEPT_MS = 30 * 86_400_000, ASKS_ONE_MS = 60 * 60_000;

/** The tables a sync-data purge keeps (the account's identity); the mailbox isn't one of them. */
export const E2E_KEEP = Object.freeze(["e2e_chain", "e2e_keyrings", "e2e_wrappers", "e2e_head", "e2e_checkpoint", "e2e_volume_wraps", "e2e_volume_before", "e2e_cli_used", "e2e_volumes_gone", "e2e_times", "e2e_record", "e2e_code_asks"]);
/** How long an expired enrollment session's rows stay, refusing its reuse, before they are swept; and a deleted volume's
 * mark, far longer than any PUT of its key can take. */
const TOMBSTONE_MS = 24 * 3600_000;
/** How long a deleted volume's mark stays: far longer than any PUT of its key can take, and than the site's records are kept. */
export const GONE_MS = 35 * 24 * 3600_000;

// (the fleet core's one crypto backend, installed once per isolate through the page's one way into the fleet core:
// the same object again is a no-op)
function ready() {
  e2eCore();
}

const ID = /^[a-z2-7]{25}[aeimquy4]$/;
const B32 = "abcdefghijklmnopqrstuvwxyz234567";
/** The account's E2E id: the first 16 bytes of its account hash, in the id form (26 base32 characters). */
export function e2eAccount(hash: string): string {
  if (!/^[0-9a-f]{64}$/.test(hash)) throw new SyncError("invalid", "not an account hash");
  let bits = 0, acc = 0, out = "";
  for (let i = 0; i < 32; i += 2) {
    acc = (acc << 8) | parseInt(hash.slice(i, i + 2), 16); bits += 8;
    while (bits >= 5) { out += B32[(acc >>> (bits - 5)) & 31]; bits -= 5; }
    acc &= (1 << bits) - 1;
  }
  return out + B32[(acc << (5 - bits)) & 31];
}
/** The reason an add is refused with no recent sign-in; the site's route answers it as every such refusal (fresh.ts). */
export const FRESH_AUTH = "fresh_auth";
/** The reason a browser that came in with a recovery code replaced since is refused a change (heldBack). */
export const CODE_REPLACED = "code_replaced";
/** The audience a deployment's chain is for. */
export const e2eAud = (dev: boolean) => (dev ? "https://dev.sagebrush.space" : "https://sagebrush.space");

type Sql = { exec(q: string, ...b: unknown[]): { toArray(): unknown[] } };
type Row = Record<string, ArrayBuffer | string | number | null>;
type Ctx = { aud: string; account: string };
type State = { seq: number; head: string; base: number; generation: string; epoch: { n: number; seq: number; keyring: { hash: string } | null }; recovery: { seq: number }; devices: Map<string, { added: number; removed: number | null; by: string | null; code: boolean }> };

const b64 = (b: Uint8Array) => {
  let s = "";
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const unb64 = (s: string): Uint8Array => {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) throw new SyncError("invalid", "not base64url");
  let t: string;
  try {
    t = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  } catch {
    // (a length of 1 mod 4 isn't base64 at all: a refusal, not an internal error)
    throw new SyncError("invalid", "not base64url");
  }
  return Uint8Array.from(t, (c) => c.charCodeAt(0));
};
const utf8 = (s: string) => new TextEncoder().encode(s);
/** A text's SHA-256, in hex. */
const textHash = async (s: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", utf8(s)))].map((x) => x.toString(16).padStart(2, "0")).join("");
/** The refusal of a joining device whose code has ended (lapsed, or cancelled in the browser). */
export const CLI_ENDED = "ended";
export function ended(): never {
  throw new SyncError("missing", "this code has ended", { reason: CLI_ENDED });
}
/** A core refusal as a SyncError: its code in detail.reason; anything else is not ours to name. */
function refused(e: unknown, code: "invalid" | "conflict" = "invalid"): never {
  const reason = (e as { code?: unknown })?.code;
  if (typeof reason === "string" && /^[a-z_]{1,32}$/.test(reason)) throw new SyncError(reason === "chain_fork" ? "conflict" : code, "the key chain refused this", { reason });
  throw e;
}

/**
 * One account's chain store, over its object's SQL storage. `transaction` is the object's transactionSync. The
 * replayed state is cached in memory and rebuilt from storage whenever it isn't the stored head (after a restart, or
 * another append).
 */
export class E2EStore {
  private cache: { seq: number; state: State } | null = null;
  /** how many claimed resets passed the preflight, and how many full transitions (with their packages) were checked */
  counters = { preflights: 0, transitions: 0, replays: 0 };
  /** the bounds this store applies (tests lower them through the object's seam) */
  bounds = { entries: E2E.entries, reserve: E2E.reserve, pageBytes: E2E.pageBytes, volumeKeys: E2E.volumeKeys as number, heldMs: E2E.heldMs };
  /** `pause` runs between an append's checks and its transaction: a test seam that lets another append in between. */
  constructor(private sql: Sql, private transaction: <T>(f: () => T) => T, private ctx: Ctx, private pause: () => Promise<void> = async () => {}) {}

  private has(): boolean {
    return this.sql.exec("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'e2e_chain'").toArray().length > 0;
  }
  storedSeq(): number {
    if (!this.has()) return -1;
    const r = this.sql.exec("SELECT MAX(seq) AS s FROM e2e_chain").toArray()[0] as Row;
    return r.s === null ? -1 : Number(r.s);
  }

  /** The replayed chain at the stored head (null: no chain yet). */
  async state(): Promise<State | null> {
    ready();
    const top = this.storedSeq();
    if (top < 0) return null;
    if (this.cache?.seq === top) return this.cache.state;
    this.counters.replays++;
    const rows = this.sql.exec("SELECT entry FROM e2e_chain ORDER BY seq").toArray() as Row[];
    // (a compacted chain starts at a reset this store verified: it loads under the anchor it recorded then, and the
    // checkpoint state it derives must hash as recorded)
    const cp = this.checkpointRow();
    const anchor = cp ? { account: this.ctx.account, aud: this.ctx.aud, generation: cp.generation, seq: cp.seq, hash: cp.hash } : null;
    let s: State;
    try {
      s = (await E.replayFrom(rows.map((r) => utf8(r.entry as string)), this.ctx, { anchor })) as State;
      if (cp) {
        const first = (await E.loadAnchored(utf8(rows[0].entry as string), this.ctx, anchor)) as State;
        if ((await E.checkpointOf(first)).hash !== cp.state_hash) throw new SyncError("unavailable", "the key chain's checkpoint doesn't verify");
      }
    } catch (e) {
      if (e instanceof SyncError) throw e;
      throw new SyncError("unavailable", "the key chain's stored state doesn't verify", { reason: (e as { code?: string })?.code ?? "error" });
    }
    this.cache = { seq: top, state: s };
    return s;
  }

  private checkpointRow(): { seq: number; hash: string; generation: string; state_hash: string } | null {
    if (this.sql.exec("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'e2e_checkpoint'").toArray().length === 0) return null;
    const r = this.sql.exec("SELECT seq, hash, generation, state_hash FROM e2e_checkpoint WHERE id = 1").toArray()[0] as Row | undefined;
    return r ? { seq: Number(r.seq), hash: r.hash as string, generation: r.generation as string, state_hash: r.state_hash as string } : null;
  }
  /** Entries kept since the last reset (the length bound counts these, not the logical position). */
  private kept(): number {
    const h = this.headRow();
    return h ? h.seq - h.base + 1 : 0;
  }

  /**
   * Append an entry with its package. Checked by the core first; then, in one transaction, the head must still be the
   * one checked against, and the entry, its keyring and its wrappers are written together. A reset is admitted at any
   * length; it is charged to `chargeReset` only once it has verified, and its transaction replaces every chain row and
   * wrapper with the reset and its package, keeps every keyring row, and records the checkpoint anchor.
   * `fresh`: whether the person confirmed their sign-in recently (the caller's answer). An add needs it, whatever kind of
   * device it adds: decided here, from the entry as it verified, so no caller can take one entry for another.
   */
  async append(a: { entry: unknown; keyring?: unknown; wrappers?: unknown; volume_keys?: unknown; fresh?: boolean }, charge: { work?: () => void; verified?: () => void; genesis?: () => void } = {}): Promise<{ seq: number; head: string }> {
    if (typeof a.entry !== "string" || a.entry.length === 0 || utf8(a.entry).length > E2E.entryBytes) throw new SyncError("invalid", "an entry is canonical JSON text, at most 64 KiB");
    const wrappers = a.wrappers ?? [];
    if (!Array.isArray(wrappers) || wrappers.length > E2E.wrappers || wrappers.some((w) => typeof w !== "string" || utf8(w).length > E2E.wrapperBytes)) throw new SyncError("invalid", "wrappers are at most 64 texts of 8 KiB");
    let keyring: Uint8Array | null = null;
    if (a.keyring !== undefined && a.keyring !== null) {
      if (typeof a.keyring !== "string" || a.keyring.length > Math.ceil((E2E.keyringBytes * 4) / 3)) throw new SyncError("invalid", "a keyring is base64url, 60 bytes");
      keyring = unb64(a.keyring);
    }
    // (what the entry claims to be decides only which bound applies before the checks; the checks then decide)
    let claimed: unknown;
    try { claimed = (JSON.parse(a.entry) as { body?: { op?: unknown } })?.body?.op; } catch { claimed = null; }
    const isReset = claimed === "reset";
    // (the hard bound, before any work, for everything but a reset: nothing else goes past entries + reserve)
    if (!isReset && this.kept() + 1 > this.bounds.entries + this.bounds.reserve) throw new SyncError("limit", "the key chain is at its length bound", { max: this.bounds.entries + this.bounds.reserve });
    // (a claimed reset: first its outer signature by the current recovery key, recorded in the head row, so even a cold
    // object does one Ed25519 check and no replay or package work; only then is it charged to the authorized-reset-work
    // bucket, which nobody without the recovery key can reach)
    if (isReset) {
      const h = this.headRow();
      try {
        await E.preflightReset(utf8(a.entry), this.ctx, h ? { sign: unb64(h.recovery_sign), signKey: h.recovery_key } : null);
      } catch (e) {
        refused(e);
      }
      this.counters.preflights++;
      charge.work?.();
    }
    const before = await this.state();
    const at = before ? before.seq : -1;
    this.counters.transitions++;
    let next: State, op: string, held = false, row: { epoch: number; generation: string; suite: number; prev: string; prev_ring: string; bytes: Uint8Array } | null;
    try {
      const t = await E.checkTransition({ state: before, ctx: this.ctx, entry: utf8(a.entry), keyring, wrappers: (wrappers as string[]).map(utf8) });
      next = t.state as State;
      op = t.entry.op as string;
      row = t.row as typeof row;
      if (before) held = this.heldBack(before, op, t.entry.signer as { kind: string; id: string }, (t.entry.body as { remove?: string }).remove);
    } catch (e) {
      // (stale: the answer carries the current head, the same shape as the transaction's own stale refusal)
      if ((e as { code?: unknown })?.code === "chain_fork") this.stale();
      refused(e);
    }
    if (FRESH_OPS.has(op) && a.fresh !== true) throw new SyncError("forbidden", "changing the account's devices or its recovery code needs a recent sign-in", { reason: FRESH_AUTH });
    if (held) throw new SyncError("forbidden", "this browser came in with a recovery code that was replaced since: for a week it can only remove itself and what it let in, and can't replace the code", { reason: CODE_REPLACED });
    if (op === "reset") charge.verified?.();
    // (the one epoch that a replaced recovery code asks for goes on into the reserve too)
    else if (op === "epoch" && before && before.recovery.seq > before.epoch.seq) {}
    // (past the ordinary bound, only a verified removal or recovery goes on, into the reserve; a reset at any length)
    else if (this.kept() + 1 > this.bounds.entries && op !== "remove" && op !== "recover") throw new SyncError("limit", "the key chain is at its length bound: only removing a device, recovering or a reset goes on", { max: this.bounds.entries });
    if ([...next.devices.values()].filter((d) => d.removed === null).length > E2E.devices) throw new SyncError("limit", "too many devices", { max: E2E.devices });
    // (the volumes' keys for the epoch it begins, each checked as a PUT's is, by the chain as the entry leaves it)
    const carried: VolumeKeyForm[] = [];
    if (a.volume_keys !== undefined) {
      if (!Array.isArray(a.volume_keys) || a.volume_keys.length > E2E.volumeKeysCarried || !CARRIES.has(op)) throw new SyncError("invalid", `volume_keys are at most ${E2E.volumeKeysCarried} keys of volumes, with a removal or a new epoch`);
      const those = new Set<string>();
      for (const v of a.volume_keys as Record<string, unknown>[]) {
        const k = volumeKeyForm(v?.vid, v ?? {});
        if (those.has(`${k.vid} ${k.keyGen}`) || k.recipientId !== String(next.epoch.n)) throw new SyncError("invalid", "a volume's key once, for the epoch the entry begins");
        those.add(`${k.vid} ${k.keyGen}`);
        await this.volumeKeySigned(next, k);
        carried.push(k);
      }
    }
    const cpHash = op === "reset" ? (await E.checkpointOf(next)).hash : "";
    await this.pause();
    const parsed = (wrappers as string[]).map((w) => JSON.parse(w).body as { id: string; recipient: { kind: string; id: string }; epoch: number });
    let out: { seq: number; head: string };
    try {
      out = this.transaction(() => {
      for (const s of E2E_SCHEMA) this.sql.exec(s);
      // (the head checked against is still the stored one: another append in between makes this one stale)
      if (this.storedSeq() !== at) this.stale();
      // (a genesis: the caller's own condition, decided here, in the same step as the append, so nothing the caller
      // checks can change between its check and the chain beginning)
      if (op === "genesis") charge.genesis?.();
      // (a reset compacts: the chain's rows and every wrapper go, and the reset and its package take their place)
      if (op === "reset") {
        this.sql.exec("DELETE FROM e2e_chain");
        this.sql.exec("DELETE FROM e2e_wrappers");
        this.sql.exec("DELETE FROM e2e_times");
      }
      this.sql.exec("INSERT INTO e2e_chain (seq, entry, head) VALUES (?, ?, ?)", next.seq, a.entry, next.head);
      this.sql.exec("INSERT INTO e2e_times (seq, at) VALUES (?, ?)", next.seq, Date.now());
      // (every keyring row is kept, whatever the epoch or generation: chained keyrings reach every earlier secret, and
      // only a signed coverage manifest may ever drop one; its prev_ring must be the stored last row's hash)
      // (the stored link: epoch 1 has no predecessor; every later keyring's prev_ring is the stored hash of the row
      // just before it, so the walk the rows promise is intact before anything is published)
      if (row) {
        const last = this.sql.exec("SELECT epoch, hash FROM e2e_keyrings ORDER BY epoch DESC LIMIT 1").toArray()[0] as Row | undefined;
        const linked = row.epoch === 1 ? !last && row.prev_ring === "" : !!last && Number(last.epoch) === row.epoch - 1 && last.hash === row.prev_ring;
        if (!linked) throw new SyncError("invalid", "the key chain refused this", { reason: "bad_package" });
        this.sql.exec("INSERT INTO e2e_keyrings (epoch, generation, suite, prev, prev_ring, hash, bytes) VALUES (?, ?, ?, ?, ?, ?, ?)", row.epoch, row.generation, row.suite, row.prev, row.prev_ring, next.epoch.keyring!.hash, row.bytes);
      }
      // (only the current epoch's wrappers are kept: a new epoch retires the older ones, and a new wrapper to a
      // recipient replaces its last)
      this.sql.exec("DELETE FROM e2e_wrappers WHERE epoch < ?", next.epoch.n);
      parsed.forEach((b, i) => {
        this.sql.exec("DELETE FROM e2e_wrappers WHERE kind = ? AND rid = ?", b.recipient.kind, b.recipient.id);
        this.sql.exec("INSERT INTO e2e_wrappers (id, seq, kind, rid, epoch, bytes) VALUES (?, ?, ?, ?, ?, ?)", b.id, next.seq, b.recipient.kind, b.recipient.id, b.epoch, (wrappers as string[])[i]);
      });
      const current = [...next.devices.entries()].filter(([, d]) => d.removed === null).map(([id]) => id).sort();
      // (a removed device's wrappers go with it)
      this.sql.exec(`DELETE FROM e2e_wrappers WHERE kind = 'device' AND rid NOT IN (${current.map(() => "?").join(",")})`, ...current);
      const rec = (next as unknown as { recovery: { sign: Uint8Array; signKey: string } }).recovery;
      this.sql.exec("INSERT INTO e2e_head (id, seq, head, epoch, devices, base, generation, recovery_sign, recovery_key) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET seq = excluded.seq, head = excluded.head, epoch = excluded.epoch, devices = excluded.devices, base = excluded.base, generation = excluded.generation, recovery_sign = excluded.recovery_sign, recovery_key = excluded.recovery_key",
        next.seq, next.head, next.epoch.n, JSON.stringify(current), next.base, next.generation, b64(rec.sign), rec.signKey);
      if (op === "reset")
        this.sql.exec("INSERT INTO e2e_checkpoint (id, seq, hash, generation, state_hash) VALUES (1, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET seq = excluded.seq, hash = excluded.hash, generation = excluded.generation, state_hash = excluded.state_hash",
          next.seq, next.head, next.generation, cpHash);
      // (only a volume that has its key here already: whose it is was looked at then. One deleted meanwhile, or not known, is left out,
      //  and nothing else waits for it. Another key than the one there: the entry is refused whole, as that volume would be left
      //  behind in the epoch before)
      for (const k of carried) {
        const known = this.sql.exec("SELECT DISTINCT commitment FROM e2e_volume_wraps WHERE vid = ? AND key_gen = ?", k.vid, k.keyGen).toArray() as Row[];
        if (known.some((r) => r.commitment !== k.commitment)) throw new SyncError("invalid", "this volume's key was stored with another commitment", { reason: "commit_mismatch", vid: k.vid });
        if (known.length) this.keepVolumeKey(k, next);
      }
      return { seq: next.seq, head: next.head };
      });
    } catch (e) {
      // (an append that didn't commit, or whose commit is uncertain: the cache is rebuilt from storage next time)
      this.cache = null;
      throw e;
    }
    // (published only after the commit)
    this.cache = { seq: next.seq, state: next };
    return out;
  }

  /**
   * Whether an entry is held back: its signer came in with a recovery code, or was let in, at any remove, by a device that
   * did, and a device from before that one has replaced the code in the last E2E.heldMs. Whoever replaced it may have done
   * so because the code was in other hands: so till then such a signer removes only itself and what it let in, at any remove.
   * Nor does it replace the code again: with one of its own making it would come in anew, held back by nothing. The devices
   * from before remove it at once, as ever.
   */
  private heldBack(before: State, op: string, signer: { kind: string; id: string }, target: string | undefined): boolean {
    if (signer.kind !== "device" || (op !== "remove" && op !== "replace-recovery")) return false;
    const first = (id: string) => { let d = before.devices.get(id); while (d && d.by !== null) d = before.devices.get(d.by); return d; };
    const came = first(signer.id);
    const its = (id: string | null | undefined): boolean => !!id && (id === signer.id || its(before.devices.get(id)?.by));
    if (!came?.code || (op === "remove" && its(target))) return false;
    // (a time that wasn't kept is of long ago: they are, for every entry, since the store keeps any)
    const later = this.sql.exec("SELECT c.entry FROM e2e_chain c JOIN e2e_times t ON t.seq = c.seq WHERE c.seq > ? AND t.at > ?", came.added, Date.now() - this.bounds.heldMs).toArray() as Row[];
    return later.some((r) => {
      const e = JSON.parse(r.entry as string) as { body: { op: string }; signer: { id: string } };
      return e.body.op === "replace-recovery" && (before.devices.get(e.signer.id)?.added ?? Infinity) < came.added;
    });
  }

  /** A stale append's refusal: `conflict`, reason chain_fork, and the current head (or null), never a payload. */
  private stale(): never {
    const h = this.headRow();
    throw new SyncError("conflict", "the key chain moved; read it and try again", { reason: "chain_fork", head: h ? { seq: h.seq, hash: h.head } : null });
  }

  /** The head row: seq, hash, current epoch and current devices (null: no chain). */
  private headRow(): { seq: number; head: string; epoch: number; devices: string[]; base: number; generation: string; recovery_sign: string; recovery_key: string } | null {
    if (this.sql.exec("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'e2e_head'").toArray().length === 0) return null;
    const r = this.sql.exec("SELECT seq, head, epoch, devices, base, generation, recovery_sign, recovery_key FROM e2e_head WHERE id = 1").toArray()[0] as Row | undefined;
    return r ? { seq: Number(r.seq), head: r.head as string, epoch: Number(r.epoch), devices: JSON.parse(r.devices as string) as string[], base: Number(r.base), generation: r.generation as string, recovery_sign: r.recovery_sign as string, recovery_key: r.recovery_key as string } : null;
  }

  /** A page of the chain from `from`, and the head. */
  chain(from: number): { account: string; aud: string; from: number; base: number; entries: string[]; times?: (number | null)[]; head: { seq: number; hash: string } | null } {
    if (!Number.isSafeInteger(from) || from < 0) throw new SyncError("invalid", "from is a non-negative integer");
    if (!this.has()) return { account: this.ctx.account, aud: this.ctx.aud, from, base: 0, entries: [], head: null };
    const all = this.sql.exec("SELECT seq, entry FROM e2e_chain WHERE seq >= ? ORDER BY seq LIMIT ?", from, E2E.page).toArray() as Row[];
    // (a page ends before the entry that would take it past its bytes; one entry always fits, at most 64 KiB)
    const rows: Row[] = [];
    let bytes = 0;
    for (const r of all) {
      bytes += utf8(r.entry as string).length;
      if (rows.length && bytes > this.bounds.pageBytes) break;
      rows.push(r);
    }
    // (times: when each was stored; null for one from before that was kept)
    const kept = this.sql.exec("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'e2e_times'").toArray().length > 0;
    const at = new Map(kept ? (this.sql.exec("SELECT seq, at FROM e2e_times WHERE seq >= ? ORDER BY seq LIMIT ?", from, E2E.page).toArray() as Row[]).map((r) => [Number(r.seq), Number(r.at)]) : []);
    const h = this.headRow();
    // (base: where the kept chain starts, the last reset or genesis; a client loads a chain starting at a reset only under
    // an anchor of its own, never this server's word)
    return { account: this.ctx.account, aud: this.ctx.aud, from, base: h?.base ?? 0, entries: rows.map((r) => r.entry as string), times: rows.map((r) => at.get(Number(r.seq)) ?? null), head: h ? { seq: h.seq, hash: h.head } : null };
  }

  /** The latest wrapper to a recipient for the current epoch: a current device by its id, or the recovery key (by the
   * account alone: a caller's id for it is refused). Null if there is none. The recovery key's is given only once it is
   * written down that it was asked for, and when (`asked`). */
  wrapper(kind: unknown, id?: unknown, now = Date.now()): { wrapper: string; seq: number; epoch: number; asked?: number } | null {
    if (kind === "recovery") {
      if (id !== undefined && id !== null) throw new SyncError("invalid", "the recovery key's wrapper is found by account alone");
      id = this.ctx.account;
    } else if (kind !== "device" || typeof id !== "string" || !ID.test(id)) throw new SyncError("invalid", "kind is device (with its id) or recovery");
    const h = this.headRow();
    if (!h || (kind === "device" && !h.devices.includes(id as string))) return null;
    const r = this.sql.exec("SELECT bytes, seq, epoch FROM e2e_wrappers WHERE kind = ? AND rid = ? AND epoch = ? ORDER BY seq DESC LIMIT 1", kind, id, h.epoch).toArray()[0] as Row | undefined;
    return r ? { wrapper: r.bytes as string, seq: Number(r.seq), epoch: Number(r.epoch), ...(kind === "recovery" ? { asked: this.codeAsked(now) } : {}) } : null;
  }

  /** Writes down that the recovery key's wrapper was asked for: its time. All within an hour of a first one are one row. */
  private codeAsked(now: number): number {
    return this.transaction(() => {
      for (const s of E2E_SCHEMA) this.sql.exec(s);
      this.sql.exec("DELETE FROM e2e_code_asks WHERE last <= ?", now - ASKS_KEPT_MS);
      const r = this.sql.exec("SELECT id, at FROM e2e_code_asks ORDER BY id DESC LIMIT 1").toArray()[0] as Row | undefined;
      if (r && Number(r.at) > now - ASKS_ONE_MS) this.sql.exec("UPDATE e2e_code_asks SET last = MAX(last, ?), n = n + 1 WHERE id = ?", now, r.id);
      else this.sql.exec("INSERT INTO e2e_code_asks (at, last, n, mail) VALUES (?, ?, 1, ?)", now, now, crypto.randomUUID());
      return now;
    });
  }

  /** When the recovery key's wrapper was asked for in the last 30 days, the oldest first: the first and last time and how often, for
   * each hour that began with one. */
  codeAsks(now = Date.now()): { at: number; last: number; n: number }[] {
    if (!this.hasTable("e2e_code_asks")) return [];
    return (this.sql.exec("SELECT at, last, n FROM e2e_code_asks WHERE last > ? ORDER BY id", now - ASKS_KEPT_MS).toArray() as Row[]).map((r) => ({ at: Number(r.at), last: Number(r.last), n: Number(r.n) }));
  }

  /** An epoch's keyring, base64url, or null (only the current epoch's is kept). */
  /** Any epoch's keyring row, its bytes base64url: a device walks back through them (chained keyrings). */
  keyring(epoch: number): { epoch: number; generation: string; suite: number; prev: string; prev_ring: string; keyring: string } | null {
    if (!Number.isSafeInteger(epoch) || epoch < 1) throw new SyncError("invalid", "an epoch from 1 on");
    if (this.sql.exec("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'e2e_keyrings'").toArray().length === 0) return null;
    const r = this.sql.exec("SELECT epoch, generation, suite, prev, prev_ring, bytes FROM e2e_keyrings WHERE epoch = ?", epoch).toArray()[0] as Row | undefined;
    return r ? { epoch: Number(r.epoch), generation: r.generation as string, suite: Number(r.suite), prev: r.prev as string, prev_ring: r.prev_ring as string, keyring: b64(new Uint8Array(r.bytes as ArrayBuffer)) } : null;
  }

  // ---- the enrollment mailbox

  /** Post a phase's message. Phase 1 opens the session; each later phase needs the one before; each is written once. */
  post(session: unknown, phase: unknown, msg: unknown, now = Date.now()): { expires: number } {
    if (typeof session !== "string" || !ID.test(session)) throw new SyncError("invalid", "not a session id");
    if (!Number.isSafeInteger(phase) || (phase as number) < 1 || (phase as number) > E2E.phases) throw new SyncError("invalid", "a phase is 1 to 5");
    if (typeof msg !== "string" || msg.length === 0 || utf8(msg).length > E2E.messageBytes) throw new SyncError("invalid", "a message is text, at most 16 KiB");
    return this.transaction(() => {
      for (const s of E2E_SCHEMA) this.sql.exec(s);
      // (an expired session's rows stay a day, so its id can't be opened again, then are swept)
      this.sql.exec("DELETE FROM e2e_mailbox WHERE expires <= ?", now - TOMBSTONE_MS);
      // (a command-line device's: this way the browser posts its own two messages, and opens nothing)
      const join = this.joinRow(session);
      if (join) {
        if (phase === 1) throw new SyncError("exists", "that session was opened already");
        if (phase !== 2 && phase !== 4) throw new SyncError("forbidden", "that message is the new device's");
        if (join.state === "cancelled") throw new SyncError("missing", "that session was cancelled");
      }
      const first = this.sql.exec("SELECT expires FROM e2e_mailbox WHERE session = ? AND phase = 1", session).toArray()[0] as Row | undefined;
      if (first && Number(first.expires) <= now) throw new SyncError("missing", "that session has expired");
      if (this.sql.exec("SELECT 1 AS x FROM e2e_mailbox WHERE session = ? AND phase = ?", session, phase).toArray().length) throw new SyncError("exists", "that phase was posted already");
      let expires: number;
      if (phase === 1) {
        if (this.sessions(now) >= E2E.sessions) throw new SyncError("limit", "too many enrollments at once", { max: E2E.sessions });
        expires = now + E2E.sessionMs;
      } else {
        if (!first) throw new SyncError("missing", "no such session");
        if (!this.sql.exec("SELECT 1 AS x FROM e2e_mailbox WHERE session = ? AND phase = ?", session, (phase as number) - 1).toArray().length) throw new SyncError("order", "the phase before hasn't been posted");
        expires = Number(first.expires);
      }
      this.sql.exec("INSERT INTO e2e_mailbox (session, phase, msg, expires) VALUES (?, ?, ?, ?)", session, phase, msg, expires);
      return { expires };
    });
  }

  /** Read a phase's message, or null (not posted, or expired). */
  read(session: unknown, phase: unknown, now = Date.now()): { msg: string; expires: number } | null {
    if (typeof session !== "string" || !ID.test(session)) throw new SyncError("invalid", "not a session id");
    if (!Number.isSafeInteger(phase) || (phase as number) < 1 || (phase as number) > E2E.phases) throw new SyncError("invalid", "a phase is 1 to 5");
    if (this.sql.exec("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'e2e_mailbox'").toArray().length === 0) return null;
    const r = this.sql.exec("SELECT msg, expires FROM e2e_mailbox WHERE session = ? AND phase = ? AND expires > ?", session, phase, now).toArray()[0] as Row | undefined;
    return r ? { msg: r.msg as string, expires: Number(r.expires) } : null;
  }

  /** Everything of the key chain's dropped, for good: the account was deleted. */
  static drop(sql: Sql) {
    for (const t of E2E_SCHEMA.map((s) => /^CREATE TABLE IF NOT EXISTS (\w+)/.exec(s)?.[1])) if (t) sql.exec(`DROP TABLE IF EXISTS "${t}"`);
  }

  /** The new browsers waiting for one of the account's devices to answer: each live session with its first message and no
   * second, the one that ends first first. Never a command-line device's, which only the browser that made its code
   * answers. Says nothing of who waits: that is in the messages, and the code both sides show is what tells. */
  waiting(now = Date.now()): { session: string; expires: number }[] {
    if (this.sql.exec("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'e2e_mailbox'").toArray().length === 0) return [];
    const rows = this.sql.exec("SELECT session, expires FROM e2e_mailbox m WHERE phase = 1 AND expires > ? AND NOT EXISTS (SELECT 1 FROM e2e_mailbox n WHERE n.session = m.session AND n.phase = 2) ORDER BY expires, session", now).toArray() as Row[];
    return rows.filter((r) => !this.joinRow(String(r.session))).map((r) => ({ session: String(r.session), expires: Number(r.expires) }));
  }

  /** The enrollments going on: each session with a message, and each code for a command-line device not used yet. A code
   * has its place from when it is made, so using it never adds one. */
  private sessions(now: number): number {
    return Number((this.sql.exec("SELECT COUNT(*) AS n FROM (SELECT session FROM e2e_mailbox WHERE expires > ? UNION SELECT session FROM e2e_cli_joins WHERE until > ? AND state != 'cancelled')", now, now).toArray()[0] as Row).n);
  }

  // ---- a command-line device's one-time code (cli-join.mjs): made by a browser, used once, with message 1

  private joinRow(session: string): { access: string; until: number; state: "open" | "used" | "cancelled"; first: string | null } | null {
    if (this.sql.exec("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'e2e_cli_joins'").toArray().length === 0) return null;
    const r = this.sql.exec("SELECT access, until, state, first FROM e2e_cli_joins WHERE session = ?", session).toArray()[0] as Row | undefined;
    return r ? { access: r.access as string, until: Number(r.until), state: r.state as "open" | "used" | "cancelled", first: r.first as string | null } : null;
  }
  /** Open a code: its mailbox id, new to this account, and the hash of what will open it. */
  cliOpen(session: unknown, access: unknown, now = Date.now()): { expires: number } {
    if (typeof session !== "string" || !ID.test(session) || typeof access !== "string" || !CLI_ACCESS.test(access)) throw new SyncError("invalid", "send {session, access_hash}");
    return this.transaction(() => {
      for (const s of E2E_SCHEMA) this.sql.exec(s);
      if (this.storedSeq() < 0) throw new SyncError("missing", "this account has no key chain");
      this.sql.exec("DELETE FROM e2e_cli_joins WHERE until <= ?", now - TOMBSTONE_MS);
      this.sql.exec("DELETE FROM e2e_mailbox WHERE expires <= ?", now - TOMBSTONE_MS);
      if (this.joinRow(session) || this.sql.exec("SELECT 1 AS x FROM e2e_mailbox WHERE session = ?", session).toArray().length) throw new SyncError("exists", "that session was opened already");
      const live = Number((this.sql.exec("SELECT COUNT(*) AS n FROM e2e_cli_joins WHERE until > ? AND state != 'cancelled'", now).toArray()[0] as Row).n);
      if (live >= E2E.cliCodes) throw new SyncError("limit", "too many open codes: cancel one, or wait", { max: E2E.cliCodes });
      if (this.sessions(now) >= E2E.sessions) throw new SyncError("limit", "too many enrollments at once", { max: E2E.sessions });
      const expires = now + E2E.sessionMs;
      this.sql.exec("INSERT INTO e2e_cli_joins (session, access, until, state) VALUES (?, ?, ?, 'open')", session, access, expires);
      return { expires };
    });
  }
  /** Cancel a code, used or not: from here on it, its token and its messages are nothing. */
  cliCancel(session: unknown): { cancelled: true } {
    if (typeof session !== "string" || !ID.test(session)) throw new SyncError("invalid", "not a session id");
    return this.transaction(() => {
      if (!this.joinRow(session)) throw new SyncError("missing", "no such code");
      this.sql.exec("UPDATE e2e_cli_joins SET state = 'cancelled' WHERE session = ?", session);
      this.sql.exec("DELETE FROM e2e_mailbox WHERE session = ?", session);
      return { cancelled: true as const };
    });
  }
  /**
   * Use a code: with `access`, and message 1 in the same step, once. The very same request again is answered as the first
   * was (its answer may have been lost). Null for any other: no such code, another `access`, lapsed, cancelled or used.
   */
  async cliJoin(session: unknown, access: unknown, msg: unknown, now = Date.now()): Promise<{ first: string; until: number } | null> {
    if (typeof session !== "string" || !ID.test(session) || typeof access !== "string" || !CLI_ACCESS.test(access)) throw new SyncError("invalid", "session and access");
    if (typeof msg !== "string" || msg.length === 0 || utf8(msg).length > E2E.messageBytes) throw new SyncError("invalid", "a message is text, at most 16 KiB");
    ready();
    const hash = await cliAccessHash(access), first = await textHash(msg);
    return this.transaction(() => {
      const j = this.joinRow(session);
      if (!j || !same(j.access, hash) || j.until <= now || j.state === "cancelled") return null;
      if (j.state === "used") return same(j.first ?? "", first) ? { first, until: j.until } : null;
      this.sql.exec("UPDATE e2e_cli_joins SET state = 'used', first = ? WHERE session = ?", first, session);
      this.sql.exec("INSERT INTO e2e_mailbox (session, phase, msg, expires) VALUES (?, 1, ?, ?)", session, msg, j.until);
      return { first, until: j.until };
    });
  }
  /** Whether a used code is still what a join token was made for: not lapsed, not cancelled, and by that message 1. */
  cliJoined(session: string, first: string, now = Date.now()): boolean {
    const j = this.joinRow(session);
    return !!j && j.state === "used" && j.until > now && same(j.first ?? "", first);
  }
  /** A joining device's message: 3 or 5, after the browser's before it. The same again is answered as the first was. */
  cliPost(session: string, first: string, phase: 3 | 5, msg: unknown, now = Date.now()): { expires: number } {
    if (typeof msg !== "string" || msg.length === 0 || utf8(msg).length > E2E.messageBytes) throw new SyncError("invalid", "a message is text, at most 16 KiB");
    return this.transaction(() => {
      if (!this.cliJoined(session, first, now)) ended();
      const [there, before] = [phase, phase - 1].map((n) => this.sql.exec("SELECT msg, expires FROM e2e_mailbox WHERE session = ? AND phase = ?", session, n).toArray()[0] as Row | undefined);
      if (there) {
        if (there.msg !== msg) throw new SyncError("exists", "that message was sent already, and it was another");
        return { expires: Number(there.expires) };
      }
      if (!before) throw new SyncError("order", "the message before hasn't been sent");
      this.sql.exec("INSERT INTO e2e_mailbox (session, phase, msg, expires) VALUES (?, ?, ?, ?)", session, phase, msg, Number(before.expires));
      return { expires: Number(before.expires) };
    });
  }

  /** The stored head, for what is sealed under it (sealed ops, e2e PR 5b): null before the chain's genesis. */
  current(): { seq: number; hash: string; generation: string } | null {
    const h = this.headRow();
    return h ? { seq: h.seq, hash: h.head, generation: h.generation } : null;
  }
  /**
   * Store one row of a storage volume's wrapped keys (volume-key.mjs). The server can't open the wrap; what it checks is
   * the PUT's signature, by a device current in the chain at the stored head, over the account, the chain generation and
   * every column the device sends (the chain position kept with a row, `seq`, is this server's own note, unsigned). A
   * row is inserted once: the same PUT again, its signer and signature too, is answered as stored, another for the same
   * recipient is refused, and so is one committing to another key than the volume's rows of its number do. A new row is
   * for the chain's current epoch; the rows of the epochs before it stay as they are.
   * Keys are numbered from 1. One after the first is begun for the epoch it is needed from, and its number is that epoch's
   * and one more (epochs count from 0). A host's saved folder has its first alone.
   */
  async volumeKeyPut(vid: unknown, b: Record<string, unknown>): Promise<{ vid: string; key_gen: number; recipient_kind: string; recipient_id: string; generation: string; seq: number; stored: "new" | "same" }> {
    const k = volumeKeyForm(vid, b), { keyGen: number, recipientKind, recipientId, commitment, signer } = k;
    ready();
    const st = await this.state();
    if (!st) throw new SyncError("missing", "this account has no key chain");
    const epoch = Number(recipientId);
    if (epoch > st.epoch.n) throw new SyncError("invalid", "an epoch the key chain hasn't started", { epoch: st.epoch.n });
    await this.volumeKeySigned(st, k);
    await this.pause();
    return this.transaction(() => {
      for (const s of E2E_SCHEMA) this.sql.exec(s);
      // (what was checked is still the stored head: a removal of the signer, or a new epoch or generation, in between
      // makes this PUT stale)
      if (this.storedSeq() !== st.seq) this.stale();
      if (this.sql.exec("SELECT 1 AS x FROM e2e_volumes_gone WHERE vid = ?", k.vid).toArray().length) throw new SyncError("missing", "this volume was deleted", { reason: "deleted" });
      const out = { vid: k.vid, key_gen: number, recipient_kind: recipientKind, recipient_id: recipientId };
      // (one number is one key: a row committing to another is refused, whoever it is for)
      const known = this.sql.exec("SELECT DISTINCT commitment FROM e2e_volume_wraps WHERE vid = ? AND key_gen = ?", k.vid, number).toArray()[0] as Row | undefined;
      if (known && known.commitment !== commitment) throw new SyncError("conflict", "this volume's key was stored with another commitment", { reason: "commit_mismatch" });
      const r = this.sql.exec("SELECT sealed, signer, sig, generation, seq FROM e2e_volume_wraps WHERE vid = ? AND key_gen = ? AND recipient_kind = ? AND recipient_id = ?", k.vid, number, recipientKind, recipientId).toArray()[0] as Row | undefined;
      if (r) {
        if (b64(new Uint8Array(r.sealed as ArrayBuffer)) !== b.sealed || r.signer !== signer || r.sig !== b.sig) throw new SyncError("conflict", "this volume's key is already stored for this recipient, and a stored row is never replaced", { reason: "key_exists" });
        // (the stored record, as GET gives it: its own chain position, not the head's now)
        return { ...out, generation: r.generation as string, seq: Number(r.seq), stored: "same" as const };
      }
      // (an epoch that is over may be known to a removed device: nothing new is sealed under it)
      if (epoch < st.epoch.n) throw new SyncError("conflict", "a new row is for the key chain's current epoch", { reason: "epoch_over", epoch: st.epoch.n });
      if (!known) {
        // (a new key is the current epoch's, whichever were made before it, and none comes in below one that is there)
        if (number !== VOLUME_KEY_GENERATION && number !== st.epoch.n + VOLUME_KEY_GENERATION) throw new SyncError("conflict", "a new key is for the key chain's current epoch", { reason: "epoch_over", epoch: st.epoch.n });
        const last = (this.sql.exec("SELECT MAX(key_gen) AS n FROM e2e_volume_wraps WHERE vid = ?", k.vid).toArray()[0] as Row).n;
        if (last !== null && Number(last) > number) throw new SyncError("conflict", "this volume has a later key already", { reason: "key_over", key_gen: Number(last) });
        if (number !== VOLUME_KEY_GENERATION) this.sql.exec("INSERT INTO e2e_volume_before (vid, key_gen, before_gen) VALUES (?, ?, ?)", k.vid, number, last);
        const n = (this.sql.exec("SELECT COUNT(DISTINCT vid) AS n FROM e2e_volume_wraps").toArray()[0] as Row).n;
        if (last === null && Number(n) >= this.bounds.volumeKeys) throw new SyncError("limit", "too many volumes with keys", { limit: "volume_keys", max: this.bounds.volumeKeys });
      }
      this.keepVolumeKey(k, st);
      return { ...out, generation: st.generation, seq: st.seq, stored: "new" as const };
    });
  }

  /** Whether a current device of the chain at `st` signed `k`: throws if not. */
  private async volumeKeySigned(st: State, k: VolumeKeyForm): Promise<void> {
    ready();
    if (k.keyGen > st.epoch.n + VOLUME_KEY_GENERATION) throw new SyncError("invalid", "a key's number is at most the current epoch's and one more", { epoch: st.epoch.n });
    const d = st.devices.get(k.signer) as { removed: number | null; sign?: unknown } | undefined;
    const msg = await volumeKeyPutMessage({ account: this.ctx.account, chainGeneration: st.generation, vid: k.vid, keyGen: k.keyGen, recipientKind: k.recipientKind, recipientId: k.recipientId, alg: k.alg, sealed: k.sealed, commitment: k.commitment, signer: k.signer });
    if (!d || d.removed !== null || !(d.sign instanceof Uint8Array) || !(await verifyStrict(d.sign, msg, k.sig))) throw new SyncError("forbidden", "a volume key not signed by a current device of this account's key chain", { signer: k.signer });
  }
  private keepVolumeKey(k: VolumeKeyForm, st: State): void {
    this.sql.exec("INSERT INTO e2e_volume_wraps (vid, key_gen, recipient_kind, recipient_id, alg, commitment, sealed, signer, sig, generation, seq) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", k.vid, k.keyGen, k.recipientKind, k.recipientId, k.alg, k.commitment, k.sealed, k.signer, b64(k.sig), st.generation, st.seq);
  }

  /** The key chain's epoch, and a volume's newest key as it's sealed for that epoch, in the text that volumeKeys gives (null: there's none for it). */
  static keyNow(sql: Sql, vid: string): { epoch: number; sealed: string | null } {
    for (const x of E2E_SCHEMA) sql.exec(x);
    const epoch = Number((sql.exec("SELECT epoch FROM e2e_head WHERE id = 1").toArray()[0] as Row).epoch);
    const r = sql.exec("SELECT sealed FROM e2e_volume_wraps WHERE vid = ? AND recipient_kind = 'account-epoch' AND recipient_id = ? ORDER BY key_gen DESC", vid, String(epoch)).toArray()[0] as Row | undefined;
    return { epoch, sealed: r ? b64(new Uint8Array(r.sealed as ArrayBuffer)) : null };
  }

  /** The volumes that have a key sealed for the epoch that the key chain has now. (Any of theirs: all there is to know of a computer's copy, which
   *  has one key. My files may have others that wait.) */
  static sealedNow(sql: Sql): string[] {
    for (const x of E2E_SCHEMA) sql.exec(x);
    return (sql.exec("SELECT DISTINCT vid FROM e2e_volume_wraps WHERE recipient_kind = 'account-epoch' AND recipient_id = (SELECT CAST(epoch AS TEXT) FROM e2e_head WHERE id = 1)").toArray() as Row[]).map((r) => String(r.vid));
  }

  /** A volume was deleted with everything in it: its keys go, and one still being stored is refused. The caller's
   * transaction holds both, and the PUT's own is before it or after it. An account with no chain has no keys. `until`:
   * marks of before then may go (web/cloud/records/read.ts, forgetUntil). */
  static volumeGone(sql: Sql, vid: string, now: number, until: number): void {
    for (const s of E2E_SCHEMA) sql.exec(s);
    sql.exec("DELETE FROM e2e_volumes_gone WHERE at <= ?", Math.min(until, now - GONE_MS));
    sql.exec("INSERT INTO e2e_volumes_gone (vid, at) VALUES (?, ?) ON CONFLICT(vid) DO UPDATE SET at = excluded.at", vid, now);
    sql.exec("DELETE FROM e2e_volume_wraps WHERE vid = ?", vid);
    sql.exec("DELETE FROM e2e_volume_before WHERE vid = ?", vid);
  }

  private hasTable(name: string): boolean {
    return this.sql.exec("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = ?", name).toArray().length > 0;
  }
  /** Whether the volume has a key of that number: a row of it is stored. */
  hasKey(vid: string, number: number): boolean {
    return this.hasTable("e2e_volume_wraps") && this.sql.exec("SELECT 1 AS x FROM e2e_volume_wraps WHERE vid = ? AND key_gen = ? LIMIT 1", vid, number).toArray().length > 0;
  }
  /** When the entry that began the current epoch was stored, by this server's clock; null: no chain, or from before that was
   * kept. */
  async epochBegan(): Promise<{ epoch: number; at: number | null } | null> {
    const st = await this.state();
    if (!st) return null;
    const r = this.hasTable("e2e_times") ? (this.sql.exec("SELECT at FROM e2e_times WHERE seq = ?", st.epoch.seq).toArray()[0] as Row | undefined) : undefined;
    return { epoch: st.epoch.n, at: r ? Number(r.at) : null };
  }

  /** A volume's wrapped keys, in the order they were stored (none: an empty list). `before_gen`: the next lower number that was
   * stored for the volume as that key's first row came, or null: there was none. Where that isn't known (a later key with no
   * line of its own) it is left out. For a copy of the store; no device relies on it. */
  volumeKeys(vid: unknown): { vid: string; keys: { key_gen: number; before_gen?: number | null; recipient_kind: string; recipient_id: string; alg: number; commitment: string; sealed: string; signer: string; sig: string; generation: string; seq: number }[] } {
    if (typeof vid !== "string" || !KEYED_VOLUME_ID.test(vid)) throw new SyncError("invalid", "a volume id is 26 lowercase base32 characters, or a host copy's");
    if (this.sql.exec("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'e2e_volume_wraps'").toArray().length === 0) return { vid, keys: [] };
    const rows = this.sql.exec("SELECT key_gen, recipient_kind, recipient_id, alg, commitment, sealed, signer, sig, generation, seq FROM e2e_volume_wraps WHERE vid = ? ORDER BY key_gen, seq, recipient_kind, recipient_id", vid).toArray() as Row[];
    const before = new Map(this.hasTable("e2e_volume_before") ? (this.sql.exec("SELECT key_gen, before_gen FROM e2e_volume_before WHERE vid = ?", vid).toArray() as Row[]).map((r) => [Number(r.key_gen), r.before_gen === null ? null : Number(r.before_gen)]) : []);
    return { vid, keys: rows.map((r) => ({
      key_gen: Number(r.key_gen), ...(before.has(Number(r.key_gen)) || Number(r.key_gen) === VOLUME_KEY_GENERATION ? { before_gen: before.get(Number(r.key_gen)) ?? null } : {}), recipient_kind: r.recipient_kind as string, recipient_id: r.recipient_id as string, alg: Number(r.alg), commitment: r.commitment as string,
      sealed: b64(new Uint8Array(r.sealed as ArrayBuffer)), signer: r.signer as string, sig: r.sig as string, generation: r.generation as string, seq: Number(r.seq),
    })) };
  }

  /** The volumes with wrapped keys, the number of each one's last key, and the newest epoch that key is sealed for: behind the
   * chain's, one of the account's devices has yet to seal it again (volume-keys.ts). `unsealed`: the numbers of all its keys,
   * the earlier ones too, that aren't sealed for the chain's epoch now, in order. */
  volumesSealed(): { volumes: { vid: string; epoch: number; key_gen: number; unsealed: number[] }[] } {
    if (this.sql.exec("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'e2e_volume_wraps'").toArray().length === 0) return { volumes: [] };
    const head = this.sql.exec("SELECT epoch FROM e2e_head WHERE id = 1").toArray()[0] as Row | undefined;
    // (the tables can be there before the account has a key chain)
    if (!head) return { volumes: [] };
    const now = Number(head.epoch);
    // (each number's newest epoch)
    const rows = this.sql.exec("SELECT vid, key_gen, MAX(CAST(recipient_id AS INTEGER)) AS epoch FROM e2e_volume_wraps WHERE recipient_kind = 'account-epoch' GROUP BY vid, key_gen ORDER BY vid, key_gen").toArray() as Row[];
    const volumes = new Map<string, { vid: string; epoch: number; key_gen: number; unsealed: number[] }>();
    for (const r of rows) {
      const vid = String(r.vid), epoch = Number(r.epoch), key_gen = Number(r.key_gen), unsealed = volumes.get(vid)?.unsealed ?? [];
      if (epoch < now) unsealed.push(key_gen);
      volumes.set(vid, { vid, epoch, key_gen, unsealed });
    }
    return { volumes: [...volumes.values()] };
  }

  /**
   * Write the account's own record: the version after the stored one, which it names by its hash. The server can't open
   * it; what it checks is its size, that it is made for the key chain as it stands (its head, so its epoch too), and the
   * signature, by a browser or an app current there. The same write again is answered as stored; one that names another
   * version than the stored one is refused with which that is, for the device to read it, merge and try again. Its number is
   * the next one, or later where the device has seen a later one than this server has, though not by more than recordAhead;
   * and where none is stored, whatever version comes is the first here.
   */
  async recordPut(b: Record<string, unknown>): Promise<{ version: number; hash: string; stored: "new" | "same" }> {
    const { version, prev, head, epoch, signer } = b, hash43 = /^[A-Za-z0-9_-]{43}$/;
    if (!Number.isSafeInteger(version) || (version as number) < 1) throw new SyncError("invalid", "a version is an integer from 1 on");
    if (typeof prev !== "string" || !(version === 1 ? prev === "" : hash43.test(prev))) throw new SyncError("invalid", "prev is the hash of the version before, and empty for the first");
    if (typeof head !== "string" || !hash43.test(head) || !Number.isSafeInteger(epoch)) throw new SyncError("invalid", "head and epoch are the key chain's");
    if (typeof signer !== "string" || !ID.test(signer)) throw new SyncError("invalid", "the signer is a device id");
    if (typeof b.sealed !== "string" || typeof b.sig !== "string") throw new SyncError("invalid", "sealed and sig are base64url");
    const sealed = unb64(b.sealed), sig = unb64(b.sig);
    if (!RECORD_SIZES.includes(sealed.length) || b64(sealed) !== b.sealed) throw new SyncError("invalid", `a sealed record is ${RECORD_SIZES.join(" or ")} bytes, base64url`);
    if (sig.length !== 64 || b64(sig) !== b.sig) throw new SyncError("invalid", "a signature is 64 bytes, base64url");
    ready();
    const st = await this.state();
    if (!st) throw new SyncError("missing", "this account has no key chain");
    if (head !== st.head) this.stale();
    if (epoch !== st.epoch.n) throw new SyncError("invalid", "not the key chain's epoch there", { epoch: st.epoch.n });
    const d = st.devices.get(signer) as { removed: number | null; kind?: unknown; sign?: unknown } | undefined;
    const msg = await accountRecordMessage({ aud: this.ctx.aud, account: this.ctx.account, generation: st.generation, head, epoch: st.epoch.n, version: version as number, prev, sealed, signer });
    if (!d || d.removed !== null || !RECORD_KINDS.includes(d.kind as string) || !(d.sign instanceof Uint8Array) || !(await verifyStrict(d.sign, msg, sig)))
      throw new SyncError("forbidden", "a record not signed by one of this account's browsers", { signer });
    const hash = await accountRecordHash(msg);
    await this.pause();
    return this.transaction(() => {
      for (const s of E2E_SCHEMA) this.sql.exec(s);
      // (the signer removed, or a new epoch, since the check: this write is for a chain that is over)
      if (this.storedSeq() !== st.seq) this.stale();
      const had = this.sql.exec("SELECT version, hash FROM e2e_record").toArray()[0] as Row | undefined;
      if (had && had.hash === hash) return { version: version as number, hash, stored: "same" as const };
      if (had && ((version as number) <= Number(had.version) || (version as number) > Number(had.version) + E2E.recordAhead || prev !== had.hash)) throw new SyncError("conflict", "another version of the record was written first", { reason: "record_moved", version: Number(had.version), hash: had.hash });
      this.sql.exec("INSERT OR REPLACE INTO e2e_record (id, version, prev, hash, generation, head, epoch, signer, sealed, sig) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?)", version, prev, hash, st.generation, head, epoch, signer, sealed, b.sig);
      return { version: version as number, hash, stored: "new" as const };
    });
  }
  /** The account's record as last written, whole; without its bytes for a device that has that very version (`seen`, its
   * hash); null: none was written. */
  record(seen?: string | null): { record: { version: number; prev: string; hash: string; generation: string; head: string; epoch: number; signer: string; sig: string; sealed?: string } | null } {
    if (this.sql.exec("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'e2e_record'").toArray().length === 0) return { record: null };
    const r = this.sql.exec("SELECT version, prev, hash, generation, head, epoch, signer, sig, CASE WHEN hash = ? THEN NULL ELSE sealed END AS sealed FROM e2e_record", seen ?? "").toArray()[0] as Row | undefined;
    if (!r) return { record: null };
    return { record: {
      version: Number(r.version), prev: r.prev as string, hash: r.hash as string, generation: r.generation as string, head: r.head as string, epoch: Number(r.epoch), signer: r.signer as string, sig: r.sig as string,
      ...(r.sealed !== null ? { sealed: b64(new Uint8Array(r.sealed as ArrayBuffer)) } : {}),
    } };
  }
  /** Its version, 0 when there is none. */
  recordVersion(): number {
    if (this.sql.exec("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'e2e_record'").toArray().length === 0) return 0;
    return Number((this.sql.exec("SELECT version FROM e2e_record").toArray()[0] as Row | undefined)?.version ?? 0);
  }

  /** Whether `sig` is device `id`'s signature of a cloud challenge (cloud-token.mjs), and `id` a current device at the
   * stored head when it was checked. Whose the challenge is and when it lapses are the caller's to check. */
  async cloudProof(id: unknown, challenge: unknown, sig: unknown): Promise<boolean> {
    if (typeof id !== "string" || !ID.test(id) || typeof challenge !== "string" || !CLOUD_CHALLENGE.test(challenge) || typeof sig !== "string") throw new SyncError("invalid", "send {device, challenge, sig}");
    const s = unb64(sig);
    if (s.length !== 64 || b64(s) !== sig) throw new SyncError("invalid", "a signature is 64 bytes, base64url");
    ready();
    const key = await this.currentSigner(id);
    return !!key && (await verifyStrict(key, cloudTokenMessage({ account: this.ctx.account, aud: this.ctx.aud, challenge, signer: id }), s));
  }

  /** A current device of kind "cli" at the stored head: its key, and what binds a token to that key and the chain's
   * generation. Null for any other. */
  private async cli(id: string): Promise<{ key: Uint8Array; bind: string; seq: number } | null> {
    ready();
    const st = await this.state();
    const d = st?.devices.get(id) as { removed: number | null; kind?: unknown; sign?: unknown } | undefined;
    if (!st || !d || d.removed !== null || d.kind !== "cli" || !(d.sign instanceof Uint8Array)) return null;
    const h = await crypto.subtle.digest("SHA-256", utf8(["sagebrush.e2e.cli-bind.v1", this.ctx.aud, this.ctx.account, st.generation, id, b64(d.sign)].join("\n")));
    return { key: d.sign, bind: [...new Uint8Array(h)].map((x) => x.toString(16).padStart(2, "0")).join(""), seq: st.seq };
  }
  /** What a command-line device's token must be bound to now, or null if `id` isn't one of this account's. */
  async cliBind(id: unknown): Promise<string | null> {
    return typeof id === "string" && ID.test(id) ? ((await this.cli(id))?.bind ?? null) : null;
  }
  /**
   * A command-line device's proof (cli-token.mjs): what its token is bound to, or null if the signature isn't a current
   * one's or the challenge was used. Whose the challenge is and when it lapses are the caller's to check.
   */
  async cliProof(id: unknown, challenge: unknown, sig: unknown, now: number): Promise<string | null> {
    if (typeof id !== "string" || !ID.test(id) || typeof challenge !== "string" || !CLI_CHALLENGE.test(challenge) || typeof sig !== "string") throw new SyncError("invalid", "send {device, challenge, sig}");
    const s = unb64(sig);
    if (s.length !== 64 || b64(s) !== sig) throw new SyncError("invalid", "a signature is 64 bytes, base64url");
    const c = await this.cli(id);
    if (!c || !(await verifyStrict(c.key, cliTokenMessage({ account: this.ctx.account, aud: this.ctx.aud, challenge, signer: id }), s))) return null;
    await this.pause();
    return this.transaction(() => {
      for (const q of E2E_SCHEMA) this.sql.exec(q);
      // (the chain moved during the check: this device may be the one that was removed)
      if (this.storedSeq() !== c.seq) throw new SyncError("busy", "the key chain moved; try again");
      this.sql.exec("DELETE FROM e2e_cli_used WHERE until <= ?", now);
      if (this.sql.exec("SELECT 1 AS x FROM e2e_cli_used WHERE challenge = ?", challenge).toArray().length) return null;
      const n = Number((this.sql.exec("SELECT COUNT(*) AS n FROM e2e_cli_used WHERE device = ?", id).toArray()[0] as Row).n);
      if (n >= E2E.cliTokens) throw new SyncError("rate", "too many tokens; wait");
      this.sql.exec("INSERT INTO e2e_cli_used (challenge, device, until) VALUES (?, ?, ?)", challenge, id, now + E2E.cliUsedMs);
      return c.bind;
    });
  }

  /** The E2E account id these are made for. */
  get account(): string {
    return this.ctx.account;
  }
  /** Whether `sig` is device `id`'s signature of `text`, and `id` a current device at the stored head. */
  async signedBy(id: string, text: string, sig: string): Promise<boolean> {
    if (!ID.test(id) || !/^[A-Za-z0-9_-]{86}$/.test(sig)) return false;
    const s = unb64(sig);
    if (s.length !== 64 || b64(s) !== sig) return false;
    ready();
    const key = await this.currentSigner(id);
    return !!key && (await verifyStrict(key, utf8(text), s));
  }
  /** Whether device `id` was added in the last `ms`, by the server's own clock: from when it's older than that (`until`), and whether a
   *  browser of the account's is now (`other`). Null: it's older, or it's the one the key chain began with. A chain that began anew
   *  by a reset began with none: that takes a sign-in alone. (A time that wasn't kept is of long ago.) */
  async tooNew(id: string, ms: number): Promise<{ until: number; other: boolean } | null> {
    // (the table comes with the first entry after it was thought of: a chain without it has none but older ones)
    if (!this.sql.exec("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'e2e_times'").toArray().length) return null;
    const st = await this.state(), now = Date.now();
    const from = (d: { added: number }): number => {
      const r = this.sql.exec("SELECT c.entry, t.at FROM e2e_chain c LEFT JOIN e2e_times t ON t.seq = c.seq WHERE c.seq = ?", d.added).toArray()[0] as Row | undefined;
      return !r || r.at === null || (JSON.parse(r.entry as string) as { body: { op: string } }).body.op === "genesis" ? 0 : Number(r.at) + ms;
    };
    const d = st?.devices.get(id), until = d ? from(d) : 0;
    if (until <= now) return null;
    return { until, other: [...st!.devices].some(([of, o]) => of !== id && o.removed === null && (o as { kind?: unknown }).kind === "browser" && from(o) <= now) };
  }
  /** The Ed25519 key of `id` if it is a current (not removed) device at the stored head, else null (sealed ops). */
  async currentSigner(id: string): Promise<Uint8Array | null> {
    const st = await this.state();
    const d = st?.devices.get(id) as { removed: number | null; sign?: unknown } | undefined;
    return d && d.removed === null && d.sign instanceof Uint8Array ? d.sign : null;
  }
}
