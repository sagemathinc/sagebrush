// This browser's E2E device for the signed-in account (design/e2e-encryption.md §2, §3.4; plan notes m1-page-keys-plan
// M1a): its keys and chain pin in IndexedDB, the account's key chain verified from the server's entries, and the epoch
// keys its wrappers carry. It gives the sync client its OpKeys (sync-seal.ts). Adding devices, removal and provisioned
// machines come next (M1b, M1c), on this module.
//
// - The keys: an Ed25519 signing pair and an X25519 pair, made by WebCrypto with `extractable: false` and kept as
//   CryptoKeys in this origin's IndexedDB (PROD and DEV are separate origins). Their private halves never leave
//   WebCrypto: nothing here can read them.
// - The pin: the chain position this device last verified, {seq, hash, generation}. Each load replays the server's
//   chain under it (replayFrom with the pin), so a chain that rolls back or forks from it is refused, and the account
//   is then marked forked here, for good: a forked device signs nothing and opens nothing until "Reset this device".
//   The pin only moves forward, in one transaction (a compare-and-set, so two tabs can't interleave).
// - Epoch secrets: opened from the device's wrapper and, for older epochs, from the chained keyrings; held in this
//   object's memory only, never stored. The derived keys are non-extractable.
// - Keys are deleted here at the person's word, or because the verified chain says that they have no use: another entry has
//   the place theirs would have, or the device was removed. Both are for good, so a chain that was read before the keys were
//   stored, or before another tab's change, says the same. That a chain doesn't have an entry (yet) is no reason.
// - A chain that starts at a reset (compacted) needs an anchor; that comes with recovery (M1b), and is refused here.
import { e2eCore } from "./core-ready.ts";
import { hpke } from "./hpke.ts";
import { deriveEpochKeys, type EpochKeys } from "./keys.ts";
import { checkFloor, makeKeyPairs } from "./floor.ts";
import { holdsKey, type KeptKem, keepsKem, KeyLost, KeyUntried, kemPrivate, newBox } from "./account-box.ts";
import { isSealed } from "../sealed-x25519.ts";
import { fleetCore } from "../fleet/install.ts";
import type { ChainView, OpKeys } from "../sync-seal.ts";
import { CliJoinChannel, CLI_ACCOUNT, CLI_SITES, newCliCode, readCliCode } from "./cli-join.mjs";
import { cloudTokenMessage } from "./cloud-token.mjs";
import { acquire, giveUp, held, left, EnrollError, post as mailPost, wait as mailWait, type Envelope, type WaitOpts } from "./enroll-mailbox.ts";
import { CODE_KEY, RecoveryCode, type CodeRecord, type CodeTaker } from "./recovery-code.ts";
import { seenAny } from "./volume-seen.ts";
import { HOST_VOLUME_ID } from "./volume-key.mjs";
import { sealedForNext, unlimited, wantsSignIn, type CarriedKey, type Limit } from "./volume-keys.ts";
import { addHashOf, commitOf, shortCode, type EnrollDevice, type Phase2 } from "./enroll-wire.ts";
import { byOlder } from "./removed-by.ts";

// (the fleet core's bytes and Ed25519 helpers, through the page's one way into it: fleet/install.ts)
const b64 = (b: Uint8Array): string => fleetCore().b64(b);
const unb64 = (s: string): Uint8Array => fleetCore().unb64(s);
const newId = (): string => fleetCore().newId();
const asKey = (...a: Parameters<ReturnType<typeof fleetCore>["asKey"]>): ReturnType<ReturnType<typeof fleetCore>["asKey"]> => fleetCore().asKey(...a);

const DB = "sagebrush-e2e-v1";
/** After a lost genesis answer with no entry yet, how long before the chain is read once more */
export const GENESIS_RECHECK_MS = 1500;
const API = "/api/sync/v1/e2e";

/** How the module reaches the sync server: same-origin requests with the session cookie (tests can give another). */
export type Transport = (method: "GET" | "POST" | "PUT", path: string, body?: unknown, limitMs?: number) => Promise<{ status: number; json: Record<string, unknown> }>;
/** How long one read of a key (the wrapper, a keyring) may take, its body with it: then it is given up, its request ended, and
 * whoever waits for it hears so.  All who ask for keys meanwhile wait for the same read. */
export const KEY_READ = { ms: 20_000 };
/** (a string body is JSON text sent exactly as given: the only raw-bytes path, used by enrollment's stored request,
 * re-sent byte for byte; every other caller passes an object.  `limitMs`: the request ended after that, a rejection) */
export const sameOrigin: Transport = async (method, path, body, limitMs) => {
  const signal = limitMs === undefined ? undefined : AbortSignal.timeout(limitMs);
  const r = await fetch(path, { method, ...(signal ? { signal } : {}), credentials: "same-origin", headers: body === undefined ? {} : { "content-type": "application/json" }, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body) });
  const json = (await r.json().catch(() => ({}))) ?? {};
  // (a body cut short is no answer without one)
  signal?.throwIfAborted();
  return { status: r.status, json: json as Record<string, unknown> };
};

/** A refusal of this module's, by code (the E2E core's codes, and its own: forked, no_device, no_chain, server). */
export class DeviceKeysError extends Error {
  /** `status`: the answer's, where it was one that couldn't be used; `tests`: of a no_crypto, the floor's probes this browser failed */
  constructor(readonly code: string, message: string, readonly status?: number, readonly tests?: readonly string[]) { super(message); }
}
/** Volumes by what they are: My files' own among them or not, and how many folders of computers. */
export type Behind = { own: boolean; folders: number };
export const behindOf = (vids: readonly string[]): Behind => { const folders = vids.filter((v) => HOST_VOLUME_ID.test(v)).length; return { own: vids.length > folders, folders }; };
/** Nothing was sent: the keys of these volumes couldn't be brought along to the epoch that the entry begins. */
export class KeysLeft extends DeviceKeysError {
  /** whether My files' own is among them, and how many folders of computers are; neither: they couldn't be listed. `over`: how many
   *  of those are past the most that go with one entry (another try changes nothing for them) */
  readonly own: boolean; readonly folders: number; readonly over: number;
  /** what doesn't open here whatever is done, and so holds nothing up: only said */
  readonly closed: Behind;
  constructor(left: readonly string[], over = 0, closed: readonly string[] = []) {
    super("keys_left", "some volumes' keys couldn't be brought along, so nothing was changed");
    ({ own: this.own, folders: this.folders } = behindOf(left));
    [this.over, this.closed] = [over, behindOf(closed)];
  }
}
/** The chain shown has something this version doesn't know (core/chain.mjs): with a pin here, a newer client of the account
 * wrote it; with none, the server may have made the chain up. `pending`: this browser's own setup waits on it. */
const tooOld = (pending = false) => Object.assign(new DeviceKeysError("unsupported_op", "this account's key chain has something this version of Sagebrush doesn't know"), { pending });

type Signer = Awaited<ReturnType<typeof asKey>>;
type Kem = { publicRaw: Uint8Array; privateKey: CryptoKey };
type Pin = { seq: number; hash: string; generation: string };
/** `recoveryShown`: false from genesis's append until the person confirms they saved the recovery code (create's
 * `confirm`, called by the page once they say so). A device found with it false (the append's answer was lost, or the
 * page closed before the person confirmed) has a recovery key nobody may have saved: the caller is told
 * (recoveryUnconfirmed), and recovery's rotation (M1b) replaces the key. No secret in it. `newCode`: that key's public half:
 * once the account has another code, made elsewhere, whether that one was saved isn't known here.
 * `savedCode`: the public key of the code the person said here that they saved. Not there: nothing here says that they did
 * (a browser that another one approved), and once the account has another code, nothing does again (recoverySaved).
 * `savedAt`: when they said it, or last typed the code to check it. */
/** `kem`: the pair, or a box (account-box.ts). What opens a box is never put in a record. */
/** (Stored only once the chain has it: until then it is a try, `PendingTry`, or an approval, `PendingN`.) */
type DeviceRecord = { id: string; sign: CryptoKeyPair; signRaw: Uint8Array; kem: KeptKem; kemRaw: Uint8Array; created: number; recoveryShown?: boolean; newCode?: string; savedCode?: string; savedAt?: number };
/** `seen`: when this browser first saw each device in the chain (removed-by.ts). */
type PinRecord = Pin & { forked?: { at: number; code: string }; seen?: Record<string, number> };
/** The verified chain state as chain.mjs makes it (the fields read here). */
type State = {
  readonly head: string; readonly generation: string; readonly seq: number; readonly base: number; readonly hashes: readonly string[];
  readonly epoch: { n: number; suite: number; commit: string; keyring: { hash: string } | null; seq: number }; readonly epochs: readonly { n: number; commit: string; seq: number; by?: string }[];
  readonly devices: ReadonlyMap<string, ChainDevice>; readonly recovery: { signKey: string; seq: number; from: number; by: string };
};
/** A chain's position, and the head of the chain an entry there would extend. */
type Place = { seq: number; prev: string };
type RecoveryKeys = { sign: Signer & { raw: Uint8Array }; kem: Kem };
/** What opening the account's volumes needs of a device (volume-keys.ts): this browser's, or a recovery's, before there is
 * one. */
export type EpochReader = Pick<DeviceKeys, "account" | "device" | "chain" | "chainAsPinned" | "epochKeys"> & {
  /** The first epoch whose keys nobody has who isn't in the account now (heldSince): what is sealed for one from there on is as
   * good as for the current one. Without it only the current one is. */
  readonly heldSince?: number;
};
/** A device as the verified chain holds it (chain.mjs enroll): `provisioned` only on a provisioned machine's add. */
export type ChainDevice = {
  readonly id: string; readonly name: string; readonly kind: string; readonly sign: Uint8Array; readonly signKey: string; readonly kem: Uint8Array;
  readonly added: number; readonly removed: number | null;
  readonly provisioned: { reservation: string; instance: string | null; retireOn: string | null; approved: "start" | "card" } | null;
  /** the device that let it in; null: the account's first one, or one that came in with the recovery code */
  readonly by: string | null;
  /** whether it came in with the recovery code, or was let in, at any remove, by one that did */
  readonly code: boolean;
};

const req = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const done = (tx: IDBTransaction) => new Promise<void>((ok, no) => { tx.oncomplete = () => ok(); tx.onerror = () => no(tx.error); tx.onabort = () => no(tx.error ?? new Error("aborted")); });
let db: Promise<IDBDatabase> | undefined;
/** Version 2 adds the "pending" store (second-device enrollment's in-flight sessions); the upgrade only adds stores,
 * never touches the devices, pins or fork marks a version 1 database holds. */
const DB_VERSION = 2;
/** How long an upgrade waits for another tab to close its older connection before saying so */
export const BLOCKED_MS = 5000;
function open(): Promise<IDBDatabase> {
  return (db ??= new Promise((ok, no) => {
    const r = indexedDB.open(DB, DB_VERSION);
    r.onupgradeneeded = () => { for (const s of ["devices", "pins", "pending"]) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s); };
    let blocked: ReturnType<typeof setTimeout> | undefined, gaveUp = false;
    r.onsuccess = () => {
      clearTimeout(blocked);
      // (the wait already gave up and was reported: this late connection isn't the module's; close it)
      if (gaveUp) { r.result.close(); return; }
      // (another tab opening a newer version: close ours, so it isn't blocked; the next call opens afresh)
      r.result.onversionchange = () => { r.result.close(); db = undefined; };
      ok(r.result);
    };
    r.onerror = () => { clearTimeout(blocked); db = undefined; no(r.error); };
    // (an older tab still holds version 1 open: it is asked to close (its versionchange); if it hasn't within a few
    //  seconds, say so instead of waiting forever)
    r.onblocked = () => {
      blocked ??= setTimeout(() => { gaveUp = true; db = undefined; no(new DeviceKeysError("blocked", "close other Sagebrush tabs, then try again")); }, BLOCKED_MS);
    };
  }));
}
/** A transaction that stores keys before what uses them leaves this browser: on the disk once it is done. */
const strictly = async (stores: string | string[]): Promise<IDBTransaction> => (await open()).transaction(stores, "readwrite", { durability: "strict" });
async function get<T>(store: string, key: string): Promise<T | undefined> {
  const tx = (await open()).transaction(store, "readonly");
  return (await req(tx.objectStore(store).get(key))) as T | undefined;
}

const whose = (account: string, device: string) => ({ site: location.origin, account, device });
/** A key of this browser's was kept and can't be read: it stays as it is until the person forgets it (forgetLost). `device`:
 * its device's id, null where the whole row is unreadable; `approval`: it is an approval's, begun and not settled; `other`:
 * it may well be read, but isn't the one the account has for this device: its public key. */
export type Lost = { device: string | null; approval?: boolean; other?: string };
const lost = (l: Lost) => Object.assign(new DeviceKeysError("key_lost", "this browser can't read its key"), { lost: l });
/** The account's device row: undefined, there is none. Throws `key_lost` for one that isn't a record any more. */
async function deviceRow(account: string): Promise<DeviceRecord | undefined> {
  const r = await getWhole<DeviceRecord>("devices", account, (x) => x);
  if (r === undefined || isRecord(r)) return r;
  throw lost({ device: null });
}
const isRecord = (r: unknown): r is DeviceRecord => {
  const x = r as Partial<DeviceRecord> | null;
  return typeof x === "object" && x !== null && typeof x.id === "string" && x.signRaw instanceof Uint8Array && x.kemRaw instanceof Uint8Array;
};
/** What is at `key`, read once more where there's no key in its record (`of`) at all: that says nothing yet. */
async function getWhole<T>(store: string, key: string, of: (row: T) => unknown): Promise<T | null | undefined> {
  const r = await get<T | null>(store, key), rec = r && of(r);
  return r === undefined || (isRecord(rec) && holdsKey(rec.kem)) ? r : get<T | null>(store, key);
}
/** The private half of `rec`'s X25519 key, for use here; null: it's lost. Fails where that can't be told now: later, again. */
const kemOf = (account: string, rec: DeviceRecord): Promise<CryptoKey | null> => kemPrivate(rec.kem, whose(account, rec.id), rec.kemRaw).catch((e) => {
  if (e instanceof KeyLost) return null;
  throw e instanceof KeyUntried ? new DeviceKeysError("server", e.message) : e;
});

/** Whether a pair of each kind would stay in this browser. "kept": it passes the floor (floor.ts). "lost": it passes all of it
 * but that the X25519 pair doesn't come back from storage, and a box would do (keepsKem). "unknown": that couldn't be told,
 * or the two tries of it disagree. "no": it fails anything else. */
async function keepsKeys(): Promise<{ keeps: "kept" | "lost" | "unknown" | "no"; missing: readonly string[]; message: string }> {
  const floor = await checkFloor();
  if (floor.ok !== false) return { keeps: "kept", missing: [], message: "" };
  const { missing, message } = floor;
  if (missing.length !== 1 || missing[0] !== "x25519Stored") return { keeps: "no", missing, message };
  return { keeps: (await keepsKem()) === "lost" ? "lost" : "unknown", missing, message };
}

/** A new device: its record, and its X25519 private key to use here. Non-extractable keys, made only in a browser that passes
 * the floor (floor.ts: every primitive the encryption uses gives its standard's known answer, and both kinds of key can be
 * stored and used after); where it loses the X25519 one alone, that is kept in a box if the site has them (`boxes`). Else
 * refused with what to do, and nothing is stored or sent. */
async function newDevice(account: string, boxes: boolean): Promise<{ rec: DeviceRecord; priv: CryptoKey }> {
  const { keeps, missing, message } = await keepsKeys();
  if (keeps !== "kept" && !(keeps === "lost" && boxes)) throw new DeviceKeysError("no_crypto", message, undefined, missing);
  const id = newId();
  let sign: CryptoKeyPair, kem: KeptKem, kemRaw: Uint8Array;
  try {
    ({ sign, kem } = await makeKeyPairs(crypto.subtle));
    if (keeps === "lost") ({ kem, kemRaw } = await newBox(whose(account, id)));
    else kemRaw = new Uint8Array(await crypto.subtle.exportKey("raw", kem.publicKey));
  } catch {
    throw new DeviceKeysError("no_crypto", "this browser can't hold end-to-end keys", undefined, ["newKeys"]);
  }
  kemRaw = e2eCore().checkKemPublic(kemRaw) as Uint8Array;
  const rec: DeviceRecord = { id, created: Date.now(), sign, signRaw: new Uint8Array(await crypto.subtle.exportKey("raw", sign.publicKey)), kem, kemRaw };
  const priv = await kemOf(account, rec);
  if (sign.privateKey.extractable !== false || !priv) throw new DeviceKeysError("no_crypto", "this browser can't hold end-to-end keys", undefined, ["newKeys"]);
  return { rec, priv };
}

/** Whether `rec`, just put into "pending" under `key`, is there: read over a connection of its own, and both its keys used.
 * `gone`: another tab has settled or ended what it was for. */
async function keptWell(account: string, key: string, rec: DeviceRecord): Promise<"yes" | "no" | "gone"> {
  const r = indexedDB.open(DB), d = await req(r);
  let row: { rec?: DeviceRecord; commit?: { rec: DeviceRecord } } | null | undefined;
  try { row = await req(d.transaction("pending", "readonly").objectStore("pending").get(key)); } finally { d.close(); }
  if (row === undefined) return "gone";
  const back = row?.commit?.rec ?? row?.rec;
  if (row && isRecord(back) && back.id !== rec.id) return "gone";
  try {
    if (!isRecord(back) || b64(back.signRaw) !== b64(rec.signRaw) || b64(back.kemRaw) !== b64(rec.kemRaw) || back.sign.privateKey.extractable !== false) return "no";
    const m = new TextEncoder().encode("sagebrush: whether this key was kept"), pub = await crypto.subtle.importKey("raw", rec.signRaw as BufferSource, "Ed25519", true, ["verify"]);
    if (!(await crypto.subtle.verify("Ed25519", pub, (await rawSign(back.sign.privateKey)(m)) as BufferSource, m))) return "no";
    return (await kemOf(account, back)) ? "yes" : "no";
  } catch { return "no"; }
}
const notKept = () => new DeviceKeysError("no_crypto", "this browser can't keep its keys safely, so nothing was sent");

/** Whether `pin` is a position of the chain `state`. */
const onChain = (pin: Pin, state: { generation: string; base: number; hashes: readonly string[] }): boolean => pin.generation === state.generation && pin.seq >= state.base && state.hashes[pin.seq - state.base] === pin.hash;

/** Move the pin forward to `next`, which the caller verified as extending the stored pin, in one transaction. */
async function advance(account: string, next: Pin, { hashes, base, devices }: Pick<State, "hashes" | "base" | "devices">): Promise<void> {
  const tx = (await open()).transaction("pins", "readwrite");
  const s = tx.objectStore("pins");
  const cur = (await req(s.get(account))) as PinRecord | undefined;
  // (another tab may have pinned meanwhile: only forward, and only along this chain)
  if (cur?.forked) { tx.abort(); throw new DeviceKeysError("forked", "this device saw a forked key chain"); }
  if (cur && !onChain(cur, { generation: next.generation, base, hashes }) && cur.seq <= next.seq) {
    s.put({ ...cur, forked: { at: Date.now(), code: "chain_fork" } } satisfies PinRecord, account);
    await done(tx);
    throw new DeviceKeysError("forked", "this device saw a forked key chain");
  }
  const now = Date.now(), fresh = [...devices.keys()].filter((id) => !Object.hasOwn(cur?.seen ?? {}, id));
  if (!cur || cur.seq < next.seq || (cur.seq === next.seq && fresh.length)) s.put({ seq: next.seq, hash: next.hash, generation: next.generation, seen: { ...cur?.seen, ...Object.fromEntries(fresh.map((id) => [id, now])) } } satisfies PinRecord, account);
  await done(tx);
}
async function markForked(account: string, code: string): Promise<void> {
  const tx = (await open()).transaction("pins", "readwrite");
  const s = tx.objectStore("pins");
  const cur = (await req(s.get(account))) as PinRecord | undefined;
  if (cur && !cur.forked) s.put({ ...cur, forked: { at: Date.now(), code } } satisfies PinRecord, account);
  await done(tx);
}

/** The server's chain for the signed-in account: its E2E account id, audience and entries. The server gives a long one a page
 * at a time: all of them are read, up to the head it names. */
type ChainAnswer = { account: string; aud: string; entries: string[]; times: (number | null)[]; /** the site lets a browser that needs one keep its key in a box */ boxes: boolean };
async function fetchChain(t: Transport, expect: string | null): Promise<ChainAnswer> {
  const E = e2eCore(), isEntries = (x: unknown): x is string[] => Array.isArray(x) && x.every((e) => typeof e === "string");
  const notOne = () => new DeviceKeysError("server", "the key chain's answer isn't one");
  let out: ChainAnswer | null = null, from = 0;
  for (;;) {
    const r = await t("GET", `${API}/chain?from=${from}`);
    // (the server's own reason: none begins while the account has files in the notebook page's sync)
    if (r.status === 404 && (r.json as { reason?: unknown } | null)?.reason === "plaintext_log") throw new DeviceKeysError("plaintext_log", "this account has files in the notebook page's sync: no key chain begins yet", 404);
    if (r.status !== 200) throw new DeviceKeysError("server", `the key chain couldn't be read (${r.status})`, r.status);
    const { account, aud, entries, times, head, key_box } = r.json as { key_box?: unknown; account?: unknown; aud?: unknown; entries?: unknown; times?: unknown; head?: { seq?: unknown } | null };
    if (typeof account !== "string" || typeof aud !== "string" || !E.AUDIENCES.includes(aud) || !isEntries(entries)) throw notOne();
    if (expect !== null && account !== expect) throw new DeviceKeysError("wrong_account", "the key chain's answer is for another account");
    if (out && (account !== out.account || aud !== out.aud)) throw notOne();
    out ??= { account, aud, entries: [], times: [], boxes: key_box === "on" };
    entries.forEach((e, i) => { const at = Array.isArray(times) ? times[i] : null; out!.entries.push(e); out!.times.push(Number.isSafeInteger(at) ? (at as number) : null); });
    const base = firstSeq(out.entries), last = head?.seq;
    // (entries whose positions don't join up don't verify)
    if (base === null || !Number.isSafeInteger(last) || base + out.entries.length > (last as number)) return out;
    if (entries.length === 0) throw notOne();
    from = base + out.entries.length;
  }
}

/**
 * This browser's E2E device for the signed-in account, its chain verified under its pin: the sync client's OpKeys.
 * `load` returns null when this browser has no device for the account (it hasn't opted in here, or was reset).
 */
export class DeviceKeys implements OpKeys {
  readonly device: { readonly id: string; sign(bytes: Uint8Array): Promise<Uint8Array> };
  /** the site this key chain is for, as its entries name it */
  get site(): string { return this.ctx.aud; }
  /** whether this browser keeps its key in a box (account-box.ts) */
  get boxed(): boolean { return isSealed(this.rec.kem); }
  /** whether this device's recovery code may never have been saved (see DeviceRecord.recoveryShown) */
  get recoveryUnconfirmed(): boolean { return this.#unconfirmed && (this.rec.newCode ?? this.state.recovery.signKey) === this.state.recovery.signKey; }
  #unconfirmed: boolean;
  /** whether the person said, in this browser, that they saved the recovery code the account has now */
  get recoverySaved(): boolean { return this.#savedCode === this.state.recovery.signKey; }
  #savedCode: string | null;
  /** …and when they said it or last typed it (checkCode), null where that isn't known. */
  get recoveryCheckedAt(): number | null { return this.recoverySaved ? this.#savedAt : null; }
  #savedAt: number | null;
  /** …they do now, of `code` (the one that the account has, unless another browser has replaced it since). */
  async #saved(code: string): Promise<void> {
    const at = Date.now();
    await shown(this.account, this.rec.id, code, at);
    this.#unconfirmed = false;
    this.#savedCode = code;
    this.#savedAt = at;
  }
  /** Whether `typed` is the recovery code the account has now ("old": one it had before). Its public key is
   *  made here and compared with the one in the key chain, read afresh: nothing of the code is sent or kept, not even
   *  something made from a part of it, which would give that part away to whoever reads this browser's storage. */
  async checkCode(typed: string): Promise<"ok" | "old" | "wrong"> {
    const E = e2eCore();
    let seed: Uint8Array;
    try { seed = E.seedOfCode(typed); } catch { return "wrong"; }
    try {
      await this.chain(true);
      if (!(await E.currentRecovery(seed, this.state, this.ctx.aud))) return this.#codes.has(b64(((await E.recoveryKeys(seed, this.account, this.ctx.aud)) as RecoveryKeys).sign.raw)) ? "old" : "wrong";
      await this.#saved(this.state.recovery.signKey);
      return "ok";
    } finally { seed.fill(0); }
  }
  /** when this browser became one of the account's */
  get since(): number { return this.rec.created; }
  /** whether no other browser can open the account's files, by the chain as last read */
  get alone(): boolean { return ![...this.state.devices.values()].some((d) => d.removed === null && d.id !== this.rec.id && d.kind === "browser"); }
  // (only the current epoch's raw secret is kept: an older one is used once, to derive its keys, which are cached)
  #current: { n: number; S: Uint8Array } | null = null;
  #derived = new Map<number, EpochKeys>();
  #seen = new Set<string>();
  #opening: Promise<boolean> | null = null;
  #ended: "forked" | "no_device" | null = null;
  /** the public keys of the recovery codes there have been, in the verified chain as last read whole */
  #codes = new Set<unknown>();
  /** when each entry was stored, by the server's word */
  #times: (number | null)[] = [];

  private constructor(
    readonly account: string,
    private readonly ctx: { aud: string; account: string },
    private rec: DeviceRecord,
    /** the private half of `rec.kem` */
    private readonly priv: CryptoKey,
    private readonly signer: Signer,
    private state: State,
    private readonly t: Transport,
  ) {
    this.device = { id: rec.id, sign: async (b) => { await this.live(); return signer.sign(b); } };
    this.#unconfirmed = rec.recoveryShown === false;
    this.#savedCode = rec.recoveryShown === false ? null : rec.savedCode ?? null;
    this.#savedAt = rec.savedAt ?? null;
  }

  /** Refuses once the account is marked forked here, or this device is no longer this browser's for the account (Reset
   * this device, in this tab or another), by this object or another: every sign, chain view and epoch key goes through
   * it, and the cached epoch secrets are dropped on the first refusal. */
  private async live(): Promise<void> {
    if (!this.#ended) {
      const tx = (await open()).transaction(["pins", "devices"], "readonly");
      const [pin, rec] = await Promise.all([req(tx.objectStore("pins").get(this.account)), req(tx.objectStore("devices").get(this.account))]) as [PinRecord | undefined, DeviceRecord | undefined];
      if (pin?.forked) this.#ended = "forked";
      else if (rec?.id !== this.rec.id) this.#ended = "no_device";
    }
    if (!this.#ended) return;
    this.#current?.S.fill(0);
    this.#current = null;
    this.#derived.clear();
    throw this.#ended === "forked" ? new DeviceKeysError("forked", "this device saw a forked key chain") : new DeviceKeysError("no_device", "this device was reset in this browser");
  }

  /** The device for the signed-in account, or null if this browser has none. Refuses a forked account, or a chain
   * that doesn't extend this device's pin (marking it forked), or one this device isn't current in. `expect` (required: the
   * account binding): the E2E account id the page derived for the signed-in account (e2e-here.ts e2eAccountOf); a chain answer
   * naming another is refused (wrong_account), so a device is only ever read and stored where the page's own checks look. */
  static async load(expect: string, t: Transport = sameOrigin): Promise<DeviceKeys | null> {
    for (;;) {
      const r = await DeviceKeys.#loadOnce(expect, t);
      if (r !== "again") return r;
    }
  }
  /** `again`: another tab stored this browser's device while the chain was being read, so that chain can be from before it. */
  static async #loadOnce(expect: string, t: Transport): Promise<DeviceKeys | null | "again"> {
    const E = e2eCore();
    // (the stored device and pin first, then the chain, as chain() does: a pin another tab moves on meanwhile, read after an
    // older answer, would look like a rollback and mark this account forked for good)
    const had = (await get<DeviceRecord | null>("devices", expect))?.id, pin = await get<PinRecord>("pins", expect);
    const c = await fetchChain(t, expect);
    // (a chain or a recovery begun here whose entry was stored after all)
    let settled: string | null = null;
    if ((await triesOf(c.account)).length && e2eFirstIsGenesis(c.entries[0] ?? "") && !pin?.forked)
      settled = await settleTries(c.account, await DeviceKeys.verify(E, c.entries, { aud: c.aud, account: c.account }, pin ?? null, c.account));
    const row = await getWhole<DeviceRecord>("devices", c.account, (x) => x), rec = isRecord(row) ? row : null;
    if (rec && rec.id !== had && rec.id !== settled) return "again";
    if (row === undefined) {
      // (a second-device enrollment past phase 5: reconcile it now, H2; still pending says so)
      const r = await reconcileN(c.account, t);
      if (r.state === "device") return r.keys;
      if ((await get("devices", c.account)) !== undefined) return "again";
      if (r.state === "lost") { if (pin?.forked) throw new DeviceKeysError("forked", "this device saw a forked key chain"); throw lost({ device: r.device, approval: true }); }
      if (r.state === "pending") throw new DeviceKeysError("enroll_pending", "finishing setup: open Sagebrush on your other device, or choose Start over");
      return null;
    }
    if (pin?.forked) throw new DeviceKeysError("forked", "this device saw a forked key chain");
    // (with a pin, an empty chain is a rollback to nothing and a compacted one can't be checked against it: each marks the
    // account forked here, as a rollback does; with no pin yet, each is only refused)
    if (c.entries.length === 0) {
      if (pin) await markForked(c.account, "chain_fork");
      throw new DeviceKeysError("no_chain", "the account's key chain is gone");
    }
    const ctx = { aud: c.aud, account: c.account };
    if (!e2eFirstIsGenesis(c.entries[0])) {
      if (pin) await markForked(c.account, "chain_unanchored");
      throw new DeviceKeysError("chain_unanchored", "a compacted key chain needs its anchor (recovery)");
    }
    const state = await DeviceKeys.verify(E, c.entries, ctx, pin ?? null, c.account);
    if (!rec) throw lost({ device: null });
    const signer = await asKey(rec.signRaw, async (m: Uint8Array) => new Uint8Array(await crypto.subtle.sign("Ed25519", rec.sign.privateKey, m as BufferSource)));
    const me = E.currentDevice(state, rec.id);
    // (`removed`: this browser's own replay of the chain names the entry that removed `device`. Not in the chain at all: it was
    //  made to begin the chain, and another one did. `older`: removed by name, by one that had been there for a while)
    const was = state.devices.get(rec.id);
    if (!me || me.signKey !== signer.key) {
      const removed = !!was && was.removed !== null && was.signKey === signer.key;
      throw Object.assign(new DeviceKeysError("no_device", "this device isn't one of the account's current devices"), { removed, device: rec.id,
        older: removed && byOlder({ entries: c.entries, times: c.times, at: was.removed! - state.base, device: rec.id, seen: pin?.seen }) });
    }
    await advance(c.account, E.pinOf(state), state);
    // (after what the chain says of this device: one removed is told that, whatever became of its key)
    if (b64(me.kem) !== b64(rec.kemRaw)) throw lost({ device: rec.id, other: b64(rec.kemRaw) });
    const priv = await kemOf(c.account, rec);
    if (!priv) throw lost({ device: rec.id });
    const keys = new DeviceKeys(c.account, ctx, rec, priv, signer, state, t);
    keys.#times = c.times;
    return keys;
  }

  /** Whether the account has a key chain, for a browser that has no device of it: `gone`, there is none, though this browser
   * has seen one (or a key kept under it). */
  static async standing(expect: string, t: Transport = sameOrigin): Promise<"none" | "exists" | "gone"> {
    // (what was seen first, then the chain: another tab may begin it meanwhile)
    const seen = !!(await get<PinRecord>("pins", expect)) || (await seenAny(expect));
    if ((await fetchChain(t, expect)).entries.length > 0) return "exists";
    return seen ? "gone" : "none";
  }

  /** Whether this browser could be made a device of the account now: its keys would stay, as they are or in a box. */
  static async canBe(expect: string, t: Transport = sameOrigin): Promise<boolean> {
    const { boxes } = await fetchChain(t, expect);
    const { keeps } = await keepsKeys();
    if (keeps === "unknown") throw new DeviceKeysError("server", "whether this browser keeps its keys couldn't be tried");
    return keeps === "kept" || (keeps === "lost" && boxes);
  }

  /** Set this browser up as a new device of the signed-in account from another of its devices (second-device
   * enrollment, N's side): fresh non-extractable keys and an enrollment session; the page shows the session (QR or
   * text) for the other device, then code(), approved() and finish() in turn. */
  static async enroll(name: string, expect: string, t: Transport = sameOrigin): Promise<NewDeviceEnrollment> {
    return NewDeviceEnrollment.start(name, expect, t);
  }

  /** @internal A device for a chain the caller verified (second-device enrollment's last step). */
  static adopt(account: string, ctx: { aud: string; account: string }, rec: DeviceRecord, priv: CryptoKey, signer: Signer, state: State, t: Transport): DeviceKeys {
    return new DeviceKeys(account, ctx, rec, priv, signer, state, t);
  }

  /** Replay entries under the pin; a fork, rollback or reset refuses and marks the account forked here. */
  /** @internal */
  static async verify(E: ReturnType<typeof e2eCore>, entries: string[], ctx: { aud: string; account: string }, pin: Pin | null, account: string): Promise<State> {
    const bytes = entries.map((e) => new TextEncoder().encode(e));
    try {
      return (await E.replayFrom(bytes, ctx, { pin: pin ? { seq: pin.seq, hash: pin.hash, generation: pin.generation } : null })) as State;
    } catch (e) {
      const code = (e as { code?: string })?.code ?? "bad_form";
      if (code === "chain_fork" || code === "chain_reset") await markForked(account, code);
      if (code === "unsupported_op") throw tooOld();
      throw new DeviceKeysError(code, "the account's key chain doesn't verify on this device");
    }
  }

  /**
   * Turn end-to-end encryption on for the signed-in account from this browser (genesis, §2): a new device, a new
   * recovery key and epoch 0, appended with their wrappers. Returns the device, the recovery code, which is shown once
   * and never stored (the caller shows it), and `confirm`, which the caller calls once the person says they saved the
   * code: until then the device stays unconfirmed (recoveryUnconfirmed), here and after a reload. Refused if the account
   * already has a chain, or if the chain answer names another E2E account than `expect` (as load). It may be asked for again
   * after any failure: `exists`, an earlier try of this browser's began it after all, or another tab's (load gives it).
   */
  static async create(name: string, expect: string, t: Transport = sameOrigin): Promise<{ keys: DeviceKeys; recoveryCode: string; confirm: () => Promise<void> }> {
    const E = e2eCore();
    const seen = !!(await get<PinRecord>("pins", expect)) || (await seenAny(expect)); // (before the chain, as in standing)
    const c = await fetchChain(t, expect);
    if (c.entries.length > 0) throw new DeviceKeysError("exists", "this account's key chain already exists");
    // (this browser has seen the account's key chain, or a key kept under it: that there is none now is no reason to
    //  begin another)
    if (seen) throw new DeviceKeysError("keys_gone", "this account's keys are gone from the server");
    const ctx = { aud: c.aud, account: c.account };
    await deviceRow(c.account);
    const { rec, priv } = await newDevice(c.account, c.boxes);
    const signer = await asKey(rec.signRaw, async (m: Uint8Array) => new Uint8Array(await crypto.subtle.sign("Ed25519", rec.sign.privateKey, m as BufferSource)));
    // (the recovery seed lives only until its keys and code are made: zeroed in the finally below, on success and on
    //  every failure; the epoch secret too, unless it was handed to the device)
    const seed = E.newRecoverySeed();
    let S: Uint8Array | null = null, kept = false;
    try {
      const rk = await E.recoveryKeys(seed, c.account, c.aud);
      const recoveryCode = E.showCode(E.codeOfSeed(seed));
      seed.fill(0);
      const Sn = E.newEpochSecret();
      S = Sn;
      const epoch = { n: 0, suite: 1, commit: await E.epochCommit(Sn, c.account, 0), keyring: null };
      const device = { id: rec.id, name, kind: "browser", sign: b64(rec.signRaw), kem: b64(rec.kemRaw) };
      const body = E.nextBody(null, ctx, "genesis", { device, recovery: { sign: b64(rk.sign.raw), kem: b64(rk.kem.publicRaw) }, epoch });
      const entry = await E.sealEntry(E.deviceSigner(rec.id, signer), body, signer, { recovery: rk.sign });
      const { state } = await E.applyChainEntry(null, entry, ctx);
      const sender = { id: rec.id, sign: signer };
      const wrappers = [];
      for (const recipient of [{ kind: "device", id: rec.id }, { kind: "recovery", id: c.account }]) wrappers.push(new TextDecoder().decode(await E.wrapEpoch({ hpke, state, ctx, sender, recipient, n: 0, S: Sn })));
      const exists = () => new DeviceKeysError("exists", "this browser already has a device for the account");
      if (await deviceRow(c.account)) throw exists();
      // (kept before the append, and after one that failed or got no answer, as a recovery's: the entry may be stored yet, and
      // the person may try again meanwhile. Whichever is stored first is this browser's device; settleTries)
      if (!(await keepTry(c.account, { role: "R", seq: 0, prev: "", code: rk.sign.key, rec }))) throw new DeviceKeysError("server", "the key chain couldn't be started; try again");
      const text = new TextDecoder().decode(entry);
      // (the append's status, or null when its answer was lost on the way)
      let status: number | null = null, why: unknown = undefined;
      try {
        const r = await t("POST", `${API}/chain`, { entry: text, keyring: null, wrappers });
        status = r.status;
        why = (r.json as { reason?: unknown } | null)?.reason;
      } catch { /* (decided below, from the chain) */ }
      let now = status === 201 ? (state as State) : null;
      // (a failed or lost append: the chain says what is stored, read once more after a pause where it has nothing yet)
      const refused = status !== null && status >= 400 && status < 500;
      for (let i = 0; i < 2 && !now; i++) {
        if (i > 0) await new Promise((r) => setTimeout(r, GENESIS_RECHECK_MS));
        try {
          const { entries } = await fetchChain(t, c.account);
          if (entries.length) now = await DeviceKeys.verify(E, entries, ctx, null, c.account);
          else if (refused) break;
        } catch { /* (it couldn't be read, or doesn't verify: it says nothing) */ }
      }
      if (now) await settleTries(c.account, now);
      const mine = (await deviceRow(c.account))?.id;
      if (mine !== rec.id) {
        if (mine !== undefined) throw exists();
        if (status === 401) throw signIn();
        // (the server's own reason, when it refused genesis because the account has files synced in the clear)
        if (refused && why === "plaintext_log") throw new DeviceKeysError("plaintext_log", "this account has files in the notebook page's sync: no key chain begins yet");
        throw new DeviceKeysError("server", "the key chain couldn't be started; try again");
      }
      await advance(c.account, E.pinOf(state), state);
      const keys = new DeviceKeys(c.account, ctx, { ...rec, recoveryShown: false, newCode: rk.sign.key }, priv, signer, state as State, t);
      keys.#current = { n: 0, S: Sn };
      kept = true;
      const confirm = () => keys.#saved(rk.sign.key);
      return { keys, recoveryCode, confirm };
    } finally {
      seed.fill(0);
      if (!kept) S?.fill(0);
    }
  }

  /** This device's answer to a cloud token's challenge (cloud-token.mjs): its id and its signature. */
  async cloudProof(challenge: string): Promise<{ device: string; sig: string }> {
    const { id } = this.device;
    return { device: id, sig: b64(await this.device.sign(cloudTokenMessage({ ...this.ctx, challenge, signer: id }))) };
  }

  /** The verified chain as a ChainView; `refresh` reads the server's newer entries first, verified under this device's
   * pin (and the pin moves forward). */
  async chain(refresh?: boolean, t = this.t): Promise<ChainView> {
    if (refresh) {
      const E = e2eCore();
      // (the stored pin first, then the chain: a fork mark another tab writes meanwhile is caught by advance's own check,
      // inside its transaction, so it is never overwritten)
      await this.live();
      const pin = await get<PinRecord>("pins", this.account);
      const c = await fetchChain(t, null);
      if (c.account !== this.account) throw new DeviceKeysError("server", "the signed-in account changed");
      const next = await DeviceKeys.verify(E, c.entries, this.ctx, pin ?? E.pinOf(this.state), this.account);
      await advance(this.account, E.pinOf(next), next);
      // (an answer from before an entry that this page made or read meanwhile takes nothing back)
      if (next.generation !== this.state.generation || next.seq >= this.state.seq) {
        this.state = next;
        this.#times = c.times;
        this.#codes = new Set(c.entries.map((x) => (JSON.parse(x) as { body: { recovery?: { sign?: unknown } } }).body.recovery?.sign));
      }
    }
    await this.live();
    return viewOf(this.state);
  }

  /** The chain as verified here, or null if this browser has verified a newer one by now: another tab moves the stored pin,
   *  not this client's view, and a refresh whose answer is older than that pin leaves the view behind it. Reads only the
   *  pin, no request. */
  async chainAsPinned(): Promise<ChainView | null> {
    await this.live();
    const pin = await get<PinRecord>("pins", this.account);
    return pin && !pin.forked && pin.seq <= e2eCore().pinOf(this.state).seq ? viewOf(this.state) : null;
  }

  /** Approve a new browser's enrollment from this device (E's side, notes e2e-enroll-protocol r8): reads the new
   * browser's request from the mailbox and answers with this device and the head it builds on. The page then shows
   * the code (approval.code()), and only after the person confirms it matches calls approve() and complete(). */
  async approveEnrollment(session: string, o?: WaitOpts): Promise<EnrollApproval> {
    await this.live();
    return EnrollApproval.start(session, this.#approver(), o);
  }
  #approver(env?: Envelope, until?: number): Approver {
    return {
      until,
      account: this.account, ctx: this.ctx, t: this.t, id: this.rec.id, signRaw: this.rec.signRaw, signer: this.signer, env,
      refresh: async () => { await this.chain(true); return this.state; },
      secret: async (n: number) => { await this.live(); return this.secret(n); },
    };
  }

  /** The signed-in account's id, when this site lets a command-line device join it with a one-time code; null when it
   * doesn't, or can't say now. The id is the server's word, so it is checked to be the one this device's keys are for. */
  async cliAccount(): Promise<string | null> {
    if (!(Object.values(CLI_SITES) as string[]).includes(this.ctx.aud)) return null;
    const r = await this.t("GET", `${API}/enroll-cli`).catch(() => null);
    const id = r?.status === 200 ? r.json.account : null;
    if (typeof id !== "string" || !CLI_ACCOUNT.test(id)) return null;
    const F = fleetCore();
    return F.idOfBytes((await F.sha256(F.enc("sagebrush-account\n" + id))).slice(0, 16)) === this.account ? id : null;
  }
  /** Make a one-time code for a command-line device (cli-join.mjs), and open it at the server, which has only a hash of
   * what will use it. `sign_in`: the server wants the sign-in confirmed first, and no code was made. */
  async inviteCli(): Promise<CliInvite> {
    await this.live();
    const id = await this.cliAccount();
    if (id === null) throw new EnrollError("server", "command-line devices can't be added here now");
    const text = await newCliCode({ aud: this.ctx.aud, account: id }), code = await readCliCode(text), until = Date.now() + CLI_FINISH_MS;
    const r = await this.t("POST", `${API}/enroll-cli`, { session: code.session, access_hash: code.accessHash }).catch(() => ({ status: 0, json: {} as Record<string, unknown> }));
    if (r.status === 401 && r.json.error === "fresh_auth_required") throw new EnrollError("sign_in", "a code needs a recent sign-in");
    if (r.json.error === "limit") throw new EnrollError("limit", "too many device setups at once for this account; try again in a few minutes");
    if (r.status !== 201) {
      // (it may have been made all the same, the answer lost: ended, or it would keep its place until it lapses)
      await this.endCode(code.session);
      throw new EnrollError("server", `the code couldn't be made (${r.status})`);
    }
    return new CliInvite(text, () => this.endCode(code.session), code.session, this.#approver(new CliJoinChannel(code, "browser"), until));
  }
  /** End a code: nobody can use it, and a device that did gets nothing more. (It doesn't undo an add on the chain.) False
   * when the server didn't confirm it: the code then lapses by itself, 10 minutes after it was made. */
  async endCode(session: string): Promise<boolean> {
    for (let i = 0; i < 2; i++) {
      const r = await Promise.race([this.t("POST", `${API}/enroll-cli/${session}/cancel`, {}).catch(() => null), new Promise<null>((ok) => setTimeout(() => ok(null), END_MS))]);
      // (404: there is no such code)
      if (r?.status === 200 || r?.status === 404) return true;
    }
    return false;
  }

  /** Finish this device's enrollment approvals that reached their append (after a reload, a crash or a lost answer):
   * each stored request is re-sent byte for byte, or found on the chain. Returns each session's outcome.
   * Only what the person approved within APPROVED_MS is sent: an older one is looked for on the chain and dropped. And
   * one the server refused for want of a recent sign-in is never sent from here: it waits for the person to say so
   * (heldEnrollments), or a sign-in confirmed for something else would add a device somebody tried to add before. That
   * one is only looked for: finished before, its answer lost, it is on the chain, and nothing is left to ask. */
  async resumeEnrollments(): Promise<{ session: string; outcome: Appended }[]> {
    await this.live();
    const tx = (await open()).transaction("pending", "readonly");
    const keys = (await req(tx.objectStore("pending").getAllKeys())) as string[];
    const out: { session: string; outcome: Appended }[] = [];
    for (const k of keys) {
      if (!k.startsWith(`E:${this.account}:`)) continue;
      const p = await pendingGet<PendingE>(k);
      if (!p) continue;
      // (an approval that never reached its append: left alone while another tab drives it (its session lock held)
      //  or while its session can still be live; after that it is abandoned, the new browser's session long expired)
      if (!p.pkg) {
        if (Date.now() - p.created > SESSION_MS && !(await held(p.session))) await pendingDelete(k);
        continue;
      }
      if (p.pkg.held && approvedNow(p)) {
        const at = await entryAt(this.t, this.account, p.pkg.seq, p.pkg.entryHash);
        if (at === "done" || at === "stale") { await pendingDelete(k); out.push({ session: p.session, outcome: at }); }
        continue;
      }
      out.push({ session: p.session, outcome: await appendStored(this.account, p.session, this.t) });
    }
    return out;
  }

  /** The adds approved here that the server refused because the sign-in wasn't recent, each while its approval is good:
   * the person confirms their sign-in, then finishes it (finishEnrollment) or drops it (dropEnrollment). */
  async heldEnrollments(): Promise<HeldAdd[]> {
    await this.live();
    const tx = (await open()).transaction("pending", "readonly");
    const all = (await req(tx.objectStore("pending").getAll(IDBKeyRange.bound(eKey(this.account, ""), eKey(this.account, "\uffff"))))) as PendingE[];
    return all.filter((p) => p.pkg?.held && approvedNow(p)).map((p) => ({ session: p.session, name: p.pkg!.held!, device: addedDevice(p.pkg!.requestBytes).id, ...(p.until !== undefined ? { cli: true as const } : {}) }));
  }
  /** Send a held add again, byte for byte: only at the person's own word, after they confirmed their sign-in. Its record
   * may be gone by now (finished or dropped in another tab, or found on the chain by a page's load): then the chain says
   * which it was, `done` or `stale`, or `pending` when it can't be read. */
  async finishEnrollment(x: HeldAdd): Promise<Appended> {
    await this.live();
    return oneAtATime(x.session, async () => {
      const r = await appendStored(this.account, x.session, this.t);
      if (r !== "stale") return r;
      const there = await this.#isDevice(x.device);
      return there === null ? "pending" : there ? "done" : "stale";
    });
  }
  /** Drop a held add: it is never sent again. `done`: too late, the device is one of the account's (finished before, the
   * answer lost, or in another tab), so it has to be removed instead. `pending`: the chain can't be read to tell, and
   * nothing changed. That the record is gone never means that the device wasn't added: only the chain says so. */
  async dropEnrollment(x: HeldAdd): Promise<"dropped" | "done" | "pending"> {
    await this.live();
    return oneAtATime(x.session, async () => {
      const there = await this.#isDevice(x.device);
      if (there === null) return "pending";
      await pendingDelete(eKey(this.account, x.session));
      return there ? "done" : "dropped";
    });
  }
  /** Whether `id` is one of the account's current devices, by the chain read afresh; null when it can't be read. */
  async #isDevice(id: string): Promise<boolean | null> {
    try { await this.chain(true); } catch { return null; }
    return this.state.devices.get(id)?.removed === null;
  }

  /** The account's current devices, as this device's own verified replay of the chain lists them (read afresh
   * first): never from a server field, so what the person is shown, and what removal keys on, is what the chain's
   * signatures say (r12.1: a provisioned add's reservation and how it was approved). */
  async devices(o: { removed?: boolean; asLoaded?: boolean } = {}): Promise<{ device: ChainDevice; current: boolean; at: number | null }[]> {
    // (`asLoaded`: as the chain was when these keys were loaded just now, without reading it again)
    if (!o.asLoaded) await this.chain(true);
    // (`removed`: the removed ones too, as the chain keeps them, for a report about one already gone)
    // (copies: the verified state's own key buffers are never handed out, so nothing a caller does to these changes
    //  what this device verifies with)
    return [...this.state.devices.values()].filter((d) => o.removed || d.removed === null).map((d) => ({
      device: Object.freeze({ ...d, sign: d.sign.slice(), kem: d.kem.slice(), provisioned: d.provisioned ? Object.freeze({ ...d.provisioned }) : null }),
      current: d.id === this.rec.id,
      // (when it was added: the server's word, to look at)
      at: this.#times[d.added - this.state.base] ?? null,
    }));
  }

  /** Which of the devices `ids`, removed or not, came in with the recovery code that is in use, or were let in, at any remove, by
   * one that did: whoever had them may have the code. Read from the chain as it was read last. */
  codeKnownTo(ids: string[]): ChainDevice[] {
    const { devices, recovery } = this.state;
    // (what came in before the entry that made this code had another one)
    return ids.flatMap((id) => {
      const d = devices.get(id);
      let from = d;
      while (from?.by) from = devices.get(from.by);
      return d?.code && from && from.added >= recovery.from ? [d] : [];
    });
  }

  /** The one of the devices `ids`, removed or not, that made the recovery code in use, if one did: it had it, however it came in. */
  codeMadeBy(ids: string[]): ChainDevice | null {
    const { devices, recovery } = this.state;
    return ids.includes(recovery.by) ? devices.get(recovery.by) ?? null : null;
  }

  /** The removed devices that made the recovery code in use, or may know it: until it's replaced, whoever has them can come in again. */
  codeAway(): ChainDevice[] {
    const gone = [...this.state.devices.values()].filter((d) => d.removed !== null).map((d) => d.id), made = this.codeMadeBy(gone);
    return [...(made ? [made] : []), ...this.codeKnownTo(gone).filter((d) => d !== made)];
  }

  /** Remove another current device of the account (§2.2): one entry that removes it and starts the next epoch, the
   * epoch's keyring carrying the current secret, wrapped to every remaining device and the recovery key, so the
   * removed key gets nothing written after. The request is checked as every device and the server check it
   * (checkTransition) before it is sent, and sent byte for byte again on an ambiguous answer; the chain at the next
   * position decides. A removal that loses its position to another entry refuses ("stale"): nothing was removed. So does one
   * that can't bring every volume's key along ("keys_left", KeysLeft): the recovery code and each browser open what they did.
   * `anyway`: sent all the same, by the person's word for this one removal: until it's finished (volume-keys.ts sealAgain), a new
   * browser can only read and copy My files, and can't open a computer's folder at all, where its key is left behind. `tell`: also
   * refused where a volume doesn't open here whatever is done (KeysLeft.closed), for the person to hear of it first. */
  async removeDevice(id: string, o: { anyway?: boolean; tell?: boolean } = {}): Promise<void> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.#removeOnce(id, o);
      } catch (e) {
        if ((e as { code?: string })?.code !== "stale" || attempt >= 2) throw e;
        // (another entry took the position: rebase on the chain as it is now, §2.1; the device already gone is done)
        await this.chain(true);
        const d = this.state.devices.get(id);
        if (!d || d.removed !== null) return;
      }
    }
  }

  async #removeOnce(id: string, o: { anyway?: boolean; tell?: boolean }): Promise<void> {
    await this.chain(true);
    const state = this.state;
    const gone = state.devices.get(id);
    if (!gone || gone.removed !== null) throw new DeviceKeysError("device_unknown", "that isn't one of the account's current devices");
    if (id === this.rec.id) throw new DeviceKeysError("bad_form", "a device can't remove itself: reset this device instead");
    await this.#nextEpoch(state, "remove", { remove: id }, undefined, undefined, o);
  }

  /** Whether the recovery code was replaced and no epoch has begun since: `finishCode` begins it. By the chain as last read,
   * so every browser of the account sees it. (A provisioned machine signs no entry.) */
  get codeUnfinished(): boolean {
    return this.state.recovery.seq > this.state.epoch.seq && this.state.devices.get(this.rec.id)?.kind !== "provisioned";
  }
  /** Whether what is left to do is of a new recovery code: its epoch isn't begun, or is the current one, which no removal or
   * recovery began. By the chain as last read, so a page loaded anew says the same. */
  get ofCode(): boolean {
    const { recovery, epoch, devices } = this.state;
    return this.codeUnfinished || (recovery.seq > 0 && recovery.seq < epoch.seq && ![...devices.values()].some((d) => d.removed === epoch.seq));
  }
  /** Begin the epoch that a replaced recovery code asks for, unless one has begun since. The volumes' keys are then sealed for
   * it by volume-keys.ts sealAgain, which calls this. `t` and `limit`: each step under it. An entry given up on its way may
   * have reached the chain: the next look says so. */
  async finishCode(t = this.t, limit = unlimited): Promise<void> {
    for (let attempt = 0; ; attempt++) {
      await limit(() => this.chain(true, t));
      if (!this.codeUnfinished) return;
      try { return await this.#nextEpoch(this.state, "epoch", {}, t, limit); } catch (e) {
        // (another entry took the position: it may have been this one, from another browser)
        if ((e as { code?: string })?.code !== "stale" || attempt >= 2) throw e;
      }
    }
  }

  /** The device that began epoch `n`, where it is still one of the account's, by the chain as last read. */
  beganBy(n: number): { id: string; name: string; current: boolean } | null {
    const by = this.state.epochs.find((e) => e.n === n)?.by, d = by === undefined ? undefined : this.state.devices.get(by);
    return d && d.removed === null ? { id: d.id, name: d.name, current: d.id === this.rec.id } : null;
  }
  /** One entry on `state` that starts the next epoch, as `op` does (`what`: its other fields), with the epoch's package, and the
   * volumes' keys sealed for it: stored together, so nobody has to finish anything once it's there. Not sent without one of them, but `anyway`; and
   * of an epoch alone, which nobody is asked about, those past the most that fit are finished after it. */
  async #nextEpoch(state: State, op: "remove" | "epoch", what: Record<string, unknown>, t = this.t, limit: Limit = unlimited, { anyway = false, tell = false }: { anyway?: boolean; tell?: boolean } = {}): Promise<void> {
    const E = e2eCore(), n = state.epoch.n, S = E.newEpochSecret();
    try {
      // (before the epoch's own secret is taken: what is read meanwhile may move this device on to a later one)
      const { keys: volumes, left, over, never, error } = await sealedForNext(this, this.t, { keys: await deriveEpochKeys(S, this.account, n + 1), chainGeneration: state.generation, signer: this.device }, anyway).catch((error: unknown) => ({ keys: [], left: null, over: [], never: [], error }));
      const behind = [...(left ?? []), ...(op === "remove" ? over : [])];
      if (!anyway && (!left || behind.length || (tell && never.length))) throw wantsSignIn(error) ? signIn() : new KeysLeft(behind, op === "remove" ? over.length : 0, never);
      const old = await limit(() => this.secret(n));
      if (!old) throw new DeviceKeysError("no_epoch", "this device can't read the current epoch");
      const ring = await E.sealKeyring({ S, account: this.account, meta: { epoch: n + 1, generation: state.generation, suite: state.epoch.suite, prev: state.head, prev_ring: state.epoch.keyring?.hash ?? "" }, secret: old });
      const epoch = { n: n + 1, suite: state.epoch.suite, commit: await E.epochCommit(S, this.account, n + 1), keyring: { hash: ring.hash } };
      const entry = await E.sealEntry(E.deviceSigner(this.rec.id, this.signer), E.nextBody(state, this.ctx, op, { ...what, epoch }), this.signer);
      const next = (await E.applyChainEntry(state, entry, this.ctx)).state as State;
      const wrappers = await wrapAll(next, this.ctx, { id: this.rec.id, sign: this.signer }, S);
      await this.#send(state, next, entry, ring.bytes, wrappers, volumes, t, limit, anyway);
      this.#current?.S.fill(0);
      this.#current = { n: n + 1, S: S.slice() };
      this.#derived.delete(n + 1);
    } finally {
      S.fill(0);
    }
  }

  /** Send an entry this device made on `state`, with its package, and take `next` once it is on the chain. */
  async #send(state: State, next: State, entry: Uint8Array, keyring: Uint8Array | null, wrappers: string[], volumes: CarriedKey[] = [], t = this.t, limit: Limit = unlimited, anyway = false): Promise<void> {
    const E = e2eCore();
    await sendEntry(t, this.ctx, state, entry, keyring, wrappers, volumes, anyway);
    await limit(() => advance(this.account, E.pinOf(next), next));
    this.state = next;
  }

  /** The account's recovery code, replaced (recovery-code.ts). `more`: what else the same code opens. */
  recoveryCode(more: CodeTaker[] = []): RecoveryCode {
    const E = e2eCore();
    const keysOf = (seed: Uint8Array) => E.recoveryKeys(seed, this.account, this.ctx.aud) as Promise<RecoveryKeys>;
    const mine: CodeTaker = {
      what: "files",
      idOf: async (seed) => (await keysOf(seed)).sign.key,
      now: async () => { await this.chain(true); return this.state.recovery.signKey; },
      // (just read, for `now`)
      has: async (id, seed) => (seed ? !!(await E.currentRecovery(seed, this.state, this.ctx.aud)) : (this.state as unknown as { used: ReadonlySet<string> }).used.has("ed25519:" + id)),
      take: async (seed) => this.#replaceRecovery(await keysOf(seed)),
    };
    const key = CODE_KEY + this.account;
    return new RecoveryCode([mine, ...more], {
      alone: (f) => oneAtATime("code:" + this.account, f),
      get: () => pendingGet<CodeRecord>(key),
      put: async (r) => {
        const tx = (await open()).transaction("pending", "readwrite"), st = tx.objectStore("pending");
        if (r) st.put(r, key); else st.delete(key);
        await done(tx);
      },
    }, () => this.#saved(this.state.recovery.signKey));
  }
  /** `id` and whatever it let in, at any remove: those that are still the account's, by the chain as last read. */
  letInBy(id: string): ChainDevice[] {
    const all = this.state.devices, from = (d: ChainDevice | undefined): boolean => !!d && (d.id === id || (d.by !== null && from(all.get(d.by))));
    return [...all.values()].filter((d) => d.removed === null && from(d));
  }
  /** What is still to go of those being locked out, and of whatever came in with the recovery code since that began. */
  #toLock(r: LockRecord): ChainDevice[] {
    const since = [...this.state.devices.values()].filter((d) => d.by === null && d.code && d.added > r.seq).map((d) => d.id);
    const out = new Map([...r.out.map((x) => x.id), ...since].flatMap((id) => this.letInBy(id)).map((d) => [d.id, d]));
    return [...out.values()].sort((a, b) => a.added - b.added);
  }
  /** Lock out a browser that came in with the recovery code: it and whatever it let in are removed, and a new code is in use,
   * at once, since the old one is in other hands. Returns the new code, to show; till `confirm` nobody has said they saved it.
   * What was begun and stopped halfway is noted here (`lockedOut`), and asked for again it goes on. The next epoch, and the
   * volumes' keys sealed for it, are volume-keys.ts sealAgain's, as after any new code. `remove`: how the page removes a
   * browser (volume-keys.ts removeBrowser). `removed`: all that went since it began. */
  lockOut(x: { id: string; name: string }, remove: (id: string) => Promise<void> = (id) => this.removeDevice(id)): Promise<{ code: string; removed: string[]; confirm: () => Promise<void> }> {
    const E = e2eCore(), key = LOCK_KEY + this.account, codeKey = CODE_KEY + this.account;
    return oneAtATime("code:" + this.account, async () => {
      await this.chain(true);
      if (this.letInBy(x.id).some((d) => d.id === this.rec.id)) throw new DeviceKeysError("bad_form", "this browser was let in by that one: it can't lock it out");
      const was = await pendingGet<LockRecord>(key), out = [...(was?.out ?? []).filter((y) => y.id !== x.id), { id: x.id, name: x.name }];
      let r: LockRecord = { role: "X", seq: was?.seq ?? this.state.seq, out };
      await pendingPut(key, r);
      const sweep = async () => {
        for (let l = this.#toLock(r); l.length; await this.chain(true), l = this.#toLock(r)) for (const d of l) {
          if (d.id === this.rec.id) throw new DeviceKeysError("bad_form", "this browser came in after that began: it can't lock it out");
          try { await remove(d.id); } catch (e) { if ((e as { code?: string })?.code !== "device_unknown") throw e; }
        }
      };
      // (one that may not do this began nothing; nor did one whose first removal wasn't sent, for a key that couldn't go along)
      await sweep().catch(async (e) => { const c = (e as { code?: string })?.code; if (!was && (c === "code_replaced" || (c === "keys_left" && this.state.seq === r.seq))) await pendingDelete(key); throw e; });
      const seed = E.newRecoverySeed();
      try {
        const rk = (await E.recoveryKeys(seed, this.account, this.ctx.aud)) as RecoveryKeys, code = E.showCode(E.codeOfSeed(seed)) as string;
        // (noted before it's sent: were the page gone next, nobody has seen the code in use)
        await pendingPut(key, (r = { ...r, code: rk.sign.key }));
        await unshown(this.account, this.rec.id, rk.sign.key);
        this.rec = { ...this.rec, recoveryShown: false, newCode: rk.sign.key };
        this.#unconfirmed = true;
        await this.#replaceRecovery(rk);
        // (one that came in with the old code just before the new one took its place)
        await this.chain(true);
        await sweep();
        await pendingDelete(codeKey);
        await pendingDelete(key);
        return { code, removed: [...this.state.devices.values()].filter((d) => d.removed !== null && d.removed > r.seq).map((d) => d.id), confirm: () => this.#saved(rk.sign.key) };
      } finally { seed.fill(0); }
    });
  }
  /** A lock-out that stopped halfway, by the chain as last read: who can still open the files, and whether the old recovery code
   * still works. */
  async lockedOut(): Promise<LockedOut | null> {
    const r = await pendingGet<LockRecord>(LOCK_KEY + this.account);
    if (!r) return null;
    const left = this.#toLock(r).map((d) => d.name), code = this.state.recovery.signKey !== r.code;
    if (!left.length && !code) { await this.leaveLockOut(); return null; }
    return { ...r.out.at(-1)!, left, code };
  }
  /** The person leaves it as it is. */
  async leaveLockOut(): Promise<void> { await pendingDelete(LOCK_KEY + this.account); }

  /** One entry: the account's recovery key is `rk` from here on, and the current epoch's secret is wrapped to it.
   * The next epoch is begun apart (finishCode), once this browser knows every volume's key. */
  async #replaceRecovery(rk: RecoveryKeys): Promise<void> {
    const E = e2eCore();
    for (let attempt = 0; ; attempt++) {
      await this.chain(true);
      const state = this.state;
      if (state.recovery.signKey === rk.sign.key) return;
      const S = await this.secret(state.epoch.n);
      if (!S) throw new DeviceKeysError("no_epoch", "this device can't read the current epoch");
      const draft = E.nextBody(state, this.ctx, "replace-recovery", { recovery: { sign: b64(rk.sign.raw), kem: b64(rk.kem.publicRaw) }, pop: null });
      const pre = await E.preEntryHash(draft), ch = await E.challenge(hpke, rk.kem.publicRaw, pre);
      const mac = await E.respond(hpke, rk.kem, ch.enc, pre);
      await E.checkResponse(ch.secret, ch.enc, pre, mac);
      const entry = await E.sealEntry(E.deviceSigner(this.rec.id, this.signer), { ...draft, pop: { enc: b64(ch.enc), mac: b64(mac) } }, this.signer, { recovery: rk.sign });
      const next = (await E.applyChainEntry(state, entry, this.ctx)).state as State;
      const wrapper = new TextDecoder().decode(await E.wrapEpoch({ hpke, state: next, ctx: this.ctx, sender: { id: this.rec.id, sign: this.signer }, recipient: { kind: "recovery", id: this.account }, n: state.epoch.n, S }));
      try { return await this.#send(state, next, entry, null, [wrapper]); } catch (e) {
        if ((e as { code?: string })?.code !== "stale" || attempt >= 2) throw e;
      }
    }
  }

  /**
   * Make this browser one of the account's devices with the recovery code, when none of its others can be asked: a new
   * device and a new epoch, in one entry. The code stays the person's: the entry's new recovery key comes from it too
   * (core/recovery.mjs), so wherever this is cut short, the code opens the account. `before` runs
   * with what the code opens, before anything changes: the account's volumes are opened there, so this browser knows
   * their keys when it seals them for the new epoch; if it throws, nothing was changed. The rest is as `create`'s. Every
   * code that doesn't open the account is the same `recovery_failed` (`replaced`: one that did, until then); `sign_in`: confirm the sign-in first; `busy`: another
   * tab is doing it. Where another device's change reached the chain first, it is done again on the chain as it is then,
   * `before` too.
   *
   * Each try's keys are kept until the chain has its entry, or another in its place: an entry may be stored long after its
   * request got no answer. Where an earlier try of this browser's is found there, that is the device given. One of a page that
   * made a new code each time has that code, which nobody may have seen: `recoverySaved` says whether the person needs a new one.
   */
  static async recover(typed: string, name: string, expect: string, before: (r: EpochReader) => Promise<void>, t: Transport = sameOrigin): Promise<DeviceKeys> {
    const release = await acquire("recover:" + expect);
    try {
      for (let attempt = 0; ; attempt++) {
        try { return await DeviceKeys.#recoverOnce(typed, name, expect, before, t); } catch (e) {
          if ((e as { code?: string })?.code !== "stale" || attempt >= 2) throw e;
        }
      }
    } finally { release(); }
  }
  static async #recoverOnce(typed: string, name: string, expect: string, before: (r: EpochReader) => Promise<void>, t: Transport): Promise<DeviceKeys> {
    const E = e2eCore(), utf8 = new TextEncoder();
    const pin = await get<PinRecord>("pins", expect); // (before the chain, as in load)
    const c = await fetchChain(t, expect), account = c.account, ctx = { aud: c.aud, account };
    if (pin?.forked) throw new DeviceKeysError("forked", "this device saw a forked key chain");
    if (c.entries.length === 0) throw new DeviceKeysError("no_chain", "this account has no key chain");
    if (!e2eFirstIsGenesis(c.entries[0])) throw new DeviceKeysError("chain_unanchored", "a compacted key chain can't be recovered here yet");
    const state = await DeviceKeys.verify(E, c.entries, ctx, pin ?? null, account);
    if (await settleTries(account, state)) {
      const keys = await DeviceKeys.load(account, t);
      if (keys) return keys;
    }
    if (await deviceRow(account)) throw new DeviceKeysError("exists", "this browser already has a device for the account");
    const w = await t("GET", `${API}/wrapper?kind=recovery&code=stays`);
    if (w.status !== 200 || typeof w.json.wrapper !== "string") throw new DeviceKeysError("server", `the account's keys couldn't be read (${w.status})`);
    const r = (await E.openRecovery({ hpke, state, ctx, typed, wrapper: utf8.encode(w.json.wrapper), seen: () => false }).catch(async (e: unknown) => {
      if ((e as { code?: unknown })?.code !== "recovery_failed") throw e;
      // (the code is the one of this chain: what the server gave with it isn't)
      if (await inForce(typed, state, ctx)) throw new DeviceKeysError("server", "the account's keys aren't the ones of its key chain");
      throw Object.assign(e as Error, { replaced: await replacedAt(typed, ctx, c) });
    })) as { sign: Signer; n: number; S: Uint8Array };
    const seed: Uint8Array = E.seedOfCode(typed), n = state.epoch.n;
    let S: Uint8Array | null = null, kept = false;
    try {
      if (r.n !== n) throw new DeviceKeysError("server", "the account's keys aren't the current ones");
      const view = viewOf(state), old = await deriveEpochKeys(r.S, account, n);
      // (before anything is done for the account: a browser that can't keep keys does none of it)
      const { rec, priv } = await newDevice(account, c.boxes);
      await before({
        account, device: { id: "", sign: async () => { throw new DeviceKeysError("no_device", "not a device yet"); } }, chainAsPinned: async () => view,
        // (a recovery that was cut short before the volumes were sealed for its epoch: they are for an earlier one still)
        heldSince: await heldSince(seed, ctx, c.entries),
        epochKeys: async (k) => {
          if (k === n) return old;
          const at = await walkTo(t, account, state, r.S, k);
          try { return await deriveEpochKeys(at, account, k); } finally { at.fill(0); }
        },
        chain: async () => { if ((await DeviceKeys.verify(E, (await fetchChain(t, account)).entries, ctx, E.pinOf(state), account)).head !== state.head) throw new DeviceKeysError("stale", "the key chain changed; try again"); return view; },
      });
      const signer = await asKey(rec.signRaw, rawSign(rec.sign.privateKey));
      const rk = await E.recoveryKeys(seed, account, c.aud, state.head);
      const Sn: Uint8Array = (S = E.newEpochSecret());
      const ring = await E.sealKeyring({ S: Sn, account, meta: { epoch: n + 1, generation: state.generation, suite: state.epoch.suite, prev: state.head, prev_ring: state.epoch.keyring?.hash ?? "" }, secret: r.S });
      const epoch = { n: n + 1, suite: state.epoch.suite, commit: await E.epochCommit(Sn, account, n + 1), keyring: { hash: ring.hash } };
      const device = { id: rec.id, name, kind: "browser", sign: b64(rec.signRaw), kem: b64(rec.kemRaw) };
      const body = E.nextBody(state, ctx, "recover", { device, recovery: { sign: b64(rk.sign.raw), kem: b64(rk.kem.publicRaw) }, epoch });
      const entry = await E.sealEntry(E.recoverySigner(account, r.sign), body, r.sign, { device: signer, recovery: rk.sign });
      const next = (await E.applyChainEntry(state, entry, ctx)).state as State;
      const wrappers = await wrapAll(next, ctx, { id: rec.id, sign: signer }, Sn);
      // (kept before the append, and after one that failed or got no answer: only the chain says that it has no use)
      if (!(await keepTry(account, { role: "R", seq: next.seq, prev: state.head, code: rk.sign.key, rec, saved: Date.now() }))) throw new DeviceKeysError("stale", "another change reached the key chain first; try again");
      await sendEntry(t, ctx, state, entry, ring.bytes, wrappers);
      // (or another tab found it on the chain by now, and settled it)
      await settleTries(account, next);
      const mine = (await deviceRow(account))?.id;
      if (mine === undefined) throw new DeviceKeysError("unconfirmed", "this change couldn't be confirmed; look at the devices list again");
      if (mine !== rec.id) throw new DeviceKeysError("exists", "this browser already has a device for the account");
      await advance(account, E.pinOf(next), next);
      const keys = new DeviceKeys(account, ctx, { ...rec, ...codeOf(rk.sign.key, Date.now()) }, priv, signer, next, t);
      keys.#current = { n: n + 1, S: Sn };
      keys.#times = [...c.times, Date.now()];
      kept = true;
      return keys;
    } finally {
      seed.fill(0);
      r.S.fill(0);
      if (!kept) S?.fill(0);
    }
  }

  /** Whether the server's chain was longer than this copy when `waitingEnrollments` last asked: the account's devices
   *  changed, and this one may be gone. (Its word alone: what changed is only ever read from the chain.) */
  behind = false;
  /** The new browsers that wait for one of the account's to answer: their sessions, for approveEnrollment. Without the
   *  tries this browser began itself, which can still wait there once it is one of the account's. */
  async waitingEnrollments(): Promise<string[]> {
    await this.live();
    const r = await this.t("GET", `${API}/enroll`);
    if (r.status !== 200) throw new DeviceKeysError("server", "which browsers wait couldn't be read", r.status);
    const { waiting: w, seq } = r.json as { waiting?: unknown; seq?: unknown };
    this.behind = typeof seq === "number" && seq > e2eCore().pinOf(this.state).seq;
    // (read after the list: a try is noted here before it is sent)
    const own = new Set((await get<OwnTry[]>("pending", oKey(this.account)))?.map((x) => x.session));
    return Array.isArray(w) ? w.map((x) => (x as { session?: unknown })?.session).filter((x): x is string => typeof x === "string" && SESSION.test(x) && !own.has(x)) : [];
  }

  /** Epoch n's keys: from the device's wrapper (the current epoch) or the keyrings back from it; null if this device
   * can't reach them (it was added after that epoch's keyring chain began, or removed). */
  async epochKeys(n: number): Promise<EpochKeys | null> {
    if (!Number.isSafeInteger(n) || n < 0) return null;
    await this.live();
    const have = this.#derived.get(n);
    if (have) return have;
    const S = await this.secret(n);
    if (!S) return null;
    const keys = await deriveEpochKeys(S, this.account, n);
    // (and again after the wrapper's fetch: a mark written meanwhile)
    await this.live();
    this.#derived.set(n, keys);
    return keys;
  }

  /** Whether epoch n's keys were refused: what the server gave for them doesn't verify (epochKeys answered null, and asking
   * again won't help).  Those that couldn't be read just now aren't. */
  refused(n: number): boolean { return this.#refused.has(n); }
  readonly #refused = new Set<number>();

  private async secret(n: number): Promise<Uint8Array | null> {
    if (n > this.state.epoch.n) return null;
    // (again if the chain moved on to a next epoch while a wrapper was fetched)
    while (this.#current?.n !== this.state.epoch.n) if (!(await this.#open())) return null;
    // (the current epoch, its secret and its keyring's hash, all read here with no wait between: a removal meanwhile
    //  overwrites the old secret, and the walk below goes on from its own copy)
    const now = this.#current!.S;
    if (n === this.state.epoch.n) return now;
    const own = now.slice();
    // (an older epoch: back along the chained keyrings from the current one, each checked against the chain)
    try {
      const S = await walkTo(this.t, this.account, this.state, own, n);
      this.#refused.delete(n);
      return S;
    } catch (e) {
      // (the core's own refusals, by code; anything else, no answer among them, may pass)
      if (!(e instanceof DeviceKeysError) && typeof (e as { code?: unknown })?.code === "string") this.#refused.add(n);
      return null;
    } finally {
      own.fill(0);
    }
  }

  /** The current epoch's wrapper fetched and opened, once for all who ask meanwhile (two notebooks do, as a page connects): it
   * opens only once, so the second to open it would be refused as a replay. Only this is shared: an older epoch's walk, which
   * may wait long for a keyring, keeps nobody else waiting. False: it can't be had now, and the next to ask tries again. */
  #open(): Promise<boolean> {
    return (this.#opening ??= this.#openWrapper().finally(() => { this.#opening = null; }));
  }
  async #openWrapper(): Promise<boolean> {
    const E = e2eCore(), asked = this.state.epoch.n;
    const r = await this.t("GET", `${API}/wrapper?kind=device&id=${encodeURIComponent(this.rec.id)}`, undefined, KEY_READ.ms);
    if (r.status !== 200 || typeof r.json.wrapper !== "string") return false;
    const me = { kind: "device", id: this.rec.id, recipient: { publicRaw: this.rec.kemRaw, privateKey: this.priv } as Kem };
    const got = await E.openWrapper({ hpke, state: this.state, ctx: this.ctx, bytes: new TextEncoder().encode(r.json.wrapper), me, seen: (id: string) => this.#seen.has(id) });
    this.#seen.add(got.id);
    // (never back to an older epoch than a removal here has begun meanwhile)
    if (!this.#current || this.#current.n < got.n) this.#current = { n: got.n, S: got.S };
    else got.S.fill(0);
    return got.n === asked || got.n === this.state.epoch.n;
  }
}

const SESSION = /^[a-z2-7]{25}[aeimquy4]$/;
const signIn = () => new DeviceKeysError("sign_in", "this needs a recent sign-in");

/** The new epoch's secret, wrapped to every current device of `next` and to the recovery key. */
async function wrapAll(next: State, ctx: { aud: string; account: string }, sender: { id: string; sign: Signer }, S: Uint8Array): Promise<string[]> {
  const to = [...[...next.devices.values()].filter((d) => d.removed === null).map((d) => ({ kind: "device", id: d.id })), { kind: "recovery", id: ctx.account }], out: string[] = [];
  for (const recipient of to) out.push(new TextDecoder().decode(await e2eCore().wrapEpoch({ hpke, state: next, ctx, sender, recipient, n: next.epoch.n, S })));
  return out;
}

/** Send an entry that extends `state`, with its package. Throws unless it is on the chain: `sign_in`, `stale` (another
 * change was first: nothing was done), `server`, or `unconfirmed` (not known whether it was stored). */
async function sendEntry(t: Transport, ctx: { aud: string; account: string }, state: State, entry: Uint8Array, keyring: Uint8Array | null, wrappers: string[], volumes: CarriedKey[] = [], anyway = false): Promise<void> {
  const F = fleetCore(), text = new TextDecoder().decode(entry);
  // (the package exactly as the server and every device will check it, before it leaves this page)
  await e2eCore().checkTransition({ state, ctx, entry, keyring, wrappers: wrappers.map((w) => new TextEncoder().encode(w)) });
  const hash = F.b64(await F.sha256(F.enc(text))), send = (more: object) => appendBytes(t, ctx.account, state.seq + 1, hash, F.canonText({ entry: text, keyring: keyring && b64(keyring), wrappers, ...more }));
  // (a removal says which volumes' keys it brings, none too: the server takes none that doesn't say, where the account has some)
  const says = (JSON.parse(text) as { body?: { op?: unknown } }).body?.op === "remove";
  let r = await send(volumes.length || says ? { volume_keys: volumes } : {});
  // (without the volumes' keys only by the person's word: until they are stored after it, only this browser can write those volumes)
  if (r === "refused" && volumes.length && !anyway) throw new KeysLeft(volumes.map((v) => v.vid));
  if (r === "refused" && volumes.length && says) r = await send({ volume_keys: [] });
  // (a server that knows nothing of them refuses the word itself)
  if (r === "refused" && (volumes.length || says)) r = await send({});
  if (r === "stale") throw new DeviceKeysError("stale", "another change reached the key chain first; try again");
  if (r === "sign_in") throw signIn();
  if (r === "refused") throw new DeviceKeysError("server", "the server refused this change");
  if (r === "held") throw new DeviceKeysError("code_replaced", "this browser came in with a recovery code that was replaced since");
  if (r === "pending") throw new DeviceKeysError("unconfirmed", "this change couldn't be confirmed; look at the devices list again");
}

/** Whether a chain's first entry is genesis (a compacted chain starts at a reset, which needs an anchor). */
function e2eFirstIsGenesis(entry: string): boolean {
  try { return (JSON.parse(entry) as { body?: { op?: unknown } })?.body?.op === "genesis"; } catch { return false; }
}

/** A ChainView of a verified state (absolute positions, as the sync client reads them). */
function viewOf(state: State): ChainView {
  const E = e2eCore();
  const position = (h: string) => { const i = state.hashes.indexOf(h); return i < 0 ? null : state.base + i; };
  return Object.freeze({
    head: state.head, generation: state.generation, currentEpoch: state.epoch.n, position,
    signerAt: (h: string, id: string) => {
      const p = position(h), d = state.devices.get(id);
      return p !== null && d && d.added <= p && (d.removed === null || d.removed > p) ? new Uint8Array(d.sign) : null;
    },
    epochAt: (h: string) => { const p = position(h); return p === null ? null : (E.epochAt(state, p)?.n ?? null); },
    device: (id: string) => { const d = state.devices.get(id); return d ? { added: d.added, removed: d.removed, kind: d.kind } : null; },
  });
}

/** Mark the account's device `id` as one whose person saved the recovery code `code` (its public key), `at` then. */
async function shown(account: string, id: string, code: string, at: number): Promise<void> {
  const tx = (await open()).transaction("devices", "readwrite");
  const d = tx.objectStore("devices");
  const cur = (await req(d.get(account))) as DeviceRecord | undefined;
  if (cur?.id === id) { const { newCode: _, ...r } = cur; d.put({ ...r, recoveryShown: true, savedCode: code, savedAt: at } satisfies DeviceRecord, account); }
  await done(tx);
}

/** …and as one whose person hasn't seen the recovery code `code` yet, once that is the account's. */
async function unshown(account: string, id: string, code: string): Promise<void> {
  const tx = (await open()).transaction("devices", "readwrite"), d = tx.objectStore("devices"), cur = (await req(d.get(account))) as DeviceRecord | undefined;
  if (cur?.id === id) d.put({ ...cur, recoveryShown: false, newCode: code } satisfies DeviceRecord, account);
  await done(tx);
}

/** Whether the code `typed` is the one that the verified chain `state` has now. */
async function inForce(typed: string, state: State, ctx: { aud: string }): Promise<boolean> {
  const E = e2eCore();
  let seed: Uint8Array;
  try { seed = E.seedOfCode(typed); } catch { return false; }
  try { return !!(await E.currentRecovery(seed, state, ctx.aud)); } finally { seed.fill(0); }
}
/** When the code `typed`, which doesn't open the account's chain, was replaced there, by the server's word (ms; null: not known);
 *  undefined: it never was the account's, or isn't a code. */
async function replacedAt(typed: string, ctx: { aud: string; account: string }, c: { entries: string[]; times: (number | null)[] }): Promise<number | null | undefined> {
  const E = e2eCore();
  let seed: Uint8Array;
  try { seed = E.seedOfCode(typed); } catch { return undefined; }
  try {
    const rawOf = async (after: string | null) => b64(((await E.recoveryKeys(seed, ctx.account, ctx.aud, after)) as RecoveryKeys).sign.raw);
    const first = await rawOf(null);
    let was = false;
    for (const [i, x] of c.entries.entries()) {
      const { op, prev, recovery } = (JSON.parse(x) as { body: { op?: string; prev?: string; recovery?: { sign?: unknown } } }).body;
      if (!recovery) continue;
      if (recovery.sign === first || (was && op === "recover" && prev && recovery.sign === (await rawOf(prev)))) was = true;
      else if (was) return c.times[i] ?? null;
    }
    return undefined;
  } finally { seed.fill(0); }
}
/** The first epoch whose keys nobody has who has left the account since, by the verified chain's `entries`: from there on no
 *  device was removed, and the recovery code was `seed` throughout. (An entry that begins an epoch, of a kind not named here, counts as a removal.) */
async function heldSince(seed: Uint8Array, ctx: { aud: string; account: string }, entries: string[]): Promise<number> {
  const E = e2eCore(), rawOf = async (after: string | null) => b64(((await E.recoveryKeys(seed, ctx.account, ctx.aud, after)) as RecoveryKeys).sign.raw);
  const first = await rawOf(null), KEEPS = new Set(["add", "recover", "epoch", "min-suite"]);
  let n = 0, since = Infinity, mine = false;
  for (const x of entries) {
    const { op, prev, recovery, epoch } = (JSON.parse(x) as { body: { op: string; prev: string; recovery?: { sign?: unknown }; epoch?: { n: number } } }).body;
    if (epoch) n = epoch.n;
    if (recovery) {
      const was: boolean = mine;
      mine = recovery.sign === first || (was && op === "recover" && recovery.sign === (await rawOf(prev)));
      // (a code made in this one's place, or this one in another's: whoever had the one before has the keys of the epoch then)
      if (!mine) since = Infinity; else if (!was) since = epoch ? n : n + 1;
    }
    if (mine && !KEEPS.has(op) && epoch) since = Math.max(n, since === Infinity ? n : since);
  }
  return since;
}
/** The secret of the epoch `n`, back from the current one's, `S`, along the chained keyrings, each checked against the chain. */
function walkTo(t: Transport, account: string, state: State, S: Uint8Array, n: number): Promise<Uint8Array> {
  const { epoch, epochs } = state, commits = new Map(epochs.map((e: { n: number; commit: string }) => [e.n, e.commit]));
  // (walkBack's JSDoc types its callbacks loosely)
  const walkBack = e2eCore().walkBack as unknown as (a: Record<string, unknown>) => Promise<Uint8Array>;
  return walkBack({
    S, n: epoch.n, expect: epoch.keyring?.hash, to: n, account,
    row: async (k: number) => {
      const r = await t("GET", `${API}/keyring/${k}`, undefined, KEY_READ.ms);
      if (r.status !== 200) throw new DeviceKeysError("server", "a keyring couldn't be read");
      // (exactly the row's metadata and its bytes: the server's answer also carries the bytes as `keyring`, and
      //  the core refuses a row with any other key)
      const j = r.json as Record<string, unknown>;
      if (typeof j?.keyring !== "string") throw new DeviceKeysError("server", "a keyring couldn't be read");
      return { epoch: j.epoch, generation: j.generation, suite: j.suite, prev: j.prev, prev_ring: j.prev_ring, bytes: unb64(j.keyring) };
    },
    commit: (k: number) => commits.get(k),
  });
}
/** What a new device's record says of the account's code: `saved`, when the person had it; else that nobody may have. */
const codeOf = (code: string, saved?: number) => (saved ? { recoveryShown: true, savedCode: code, savedAt: saved } : { recoveryShown: false, newCode: code });

/** The device of a chain begun or a recovery made here (key "R:" + account + ":" + its id), from before its entry is sent
 * until the chain says what became of it. The entry's place is all it can ever have. `code`: the public key of the recovery
 * code it has; `saved`: when the person typed that code, for a recovery. Without, nobody may have seen it. */
type PendingTry = Place & { role: "R"; code: string; rec: DeviceRecord; saved?: number };
const rKey = (account: string, id: string) => `R:${account}:${id}`;
const rKeys = (account: string) => IDBKeyRange.bound(rKey(account, ""), rKey(account, "\uffff"));
/** (one whose record can't be read says nothing of itself: it is passed over and stays in this browser, where nothing uses it) */
const isTry = (p: unknown): p is PendingTry => isRecord((p as PendingTry | null)?.rec);
async function triesOf(account: string): Promise<PendingTry[]> {
  const tx = (await open()).transaction("pending", "readonly");
  return (await req(tx.objectStore("pending").getAll(rKeys(account)))).filter(isTry);
}
/** Keeps a try and reads it back, before its entry is sent. False: another tab settled it already. */
async function keepTry(account: string, p: PendingTry): Promise<boolean> {
  const tx = await strictly("pending"), key = rKey(account, p.rec.id);
  tx.objectStore("pending").put(p, key);
  await done(tx);
  const there = await keptWell(account, key, p.rec).catch(() => "no" as const);
  if (there !== "no") return there === "yes";
  await pendingDelete(key);
  throw notKept();
}
/** What the verified chain `state` says of a device whose entry would be at `p`: `in`, it has it, by its signing key (its id
 * is in what was sent, so another's entry can name it too); `over`, it never will, or removed it; `open`, neither, or this
 * isn't the chain the entry was made for. `over` is for good: the chain only grows. */
function verdict(state: State, p: Place, rec: DeviceRecord): "in" | "over" | "open" {
  if (state.seq < p.seq || (p.seq > 0 && state.hashes[p.seq - 1 - state.base] !== p.prev)) return "open";
  const d = state.devices.get(rec.id);
  return d?.removed === null && b64(d.sign) === b64(rec.signRaw) ? "in" : "over";
}
/** The tries begun here, as the verified chain `state` has them. One in it is this browser's device from now on (its id),
 * its code saved, or not shown, while that is the one that opens the account, with the pin moved on in the same transaction: a
 * chain from before it is refused from then on. Where this browser has another, that one stays, and the keys of both, and it says
 * the same of the code. One that can't be in the chain any more goes. */
async function settleTries(account: string, state: State): Promise<string | null> {
  const tx = (await open()).transaction(["devices", "pins", "pending"], "readwrite");
  const ds = tx.objectStore("devices"), pins = tx.objectStore("pins"), ps = tx.objectStore("pending");
  const pin = (await req(pins.get(account))) as PinRecord | undefined;
  const row = (await req(ds.get(account))) as DeviceRecord | null | undefined;
  let had = isRecord(row) ? row : undefined, found: string | null = null;
  // (another tab has verified a newer chain, or marked this account: that one says it)
  // (nor over a device whose row can't be read: that stays until the person forgets it, and the tries until then)
  if ((row === undefined || had) && (!pin || (!pin.forked && onChain(pin, state)))) {
    for (const p of (await req(ps.getAll(rKeys(account)))).filter(isTry)) {
      const is = verdict(state, p, p.rec);
      if (is === "open") continue;
      if (is === "in" && had && had.id !== p.rec.id) {
        if (state.recovery.signKey === p.code && (p.saved ? had.savedCode !== p.code : !(had.recoveryShown === false && had.newCode === p.code))) {
          const { newCode: _, ...r } = had;
          ds.put((had = { ...r, ...codeOf(p.code, p.saved) }), account);
        }
        continue;
      }
      if (is === "in" && !had) {
        ds.add((had = { ...p.rec, ...(state.recovery.signKey === p.code ? codeOf(p.code, p.saved) : {}) }), account);
        pins.put({ ...e2eCore().pinOf(state), ...(pin?.seen ? { seen: pin.seen } : {}) } satisfies PinRecord, account);
        found = p.rec.id;
      }
      ps.delete(rKey(account, p.rec.id));
    }
    // (an approval of this browser that was being asked for)
    const n = (await req(ps.get(nKey(account)))) as PendingN | null | undefined;
    if (n && (n.commit ? verdict(state, n.commit, n.commit.rec) === "over" : found !== null)) ps.delete(nKey(account));
  }
  await done(tx);
  return found;
}
/** This browser's keys for the account forgotten: the person said so as they signed out, or its device `removed` was (the
 * one load names; any other stays). The pin stays: an older chain, or none, is still refused here, and the browser may be
 * approved again. (A recovery's keys stay until the chain has settled it: settleTries. An approval's go at the person's
 * word only.) */
export async function forgetKeys(account: string, removed?: string): Promise<void> {
  const tx = (await open()).transaction(["devices", "pending"], "readwrite"), ds = tx.objectStore("devices"), ps = tx.objectStore("pending");
  if (removed === undefined || ((await req(ds.get(account))) as DeviceRecord | undefined)?.id === removed) {
    ds.delete(account);
    ps.delete(CODE_KEY + account);
    ps.delete(LOCK_KEY + account);
    if (removed === undefined) ps.delete(nKey(account));
  }
  await done(tx);
}

/** The lost key `l` (`key_lost`) forgotten, at the person's word: that row alone, and only while it is still that one and still
 * can't be read. True: it's gone; false: it can be read after all, another is there by now, or none. Fails, and forgets nothing,
 * where the row can't be looked at or this browser can't use such keys at the moment. The pin, what was begun here otherwise,
 * and every file stay. */
export async function forgetLost(account: string, l: Lost): Promise<boolean> {
  const store = l.approval ? "pending" : "devices", key = l.approval ? nKey(account) : account;
  type Row = DeviceRecord | PendingN | null | undefined;
  const recOf = (row: Row): unknown => (l.approval ? (row as PendingN | null | undefined)?.commit?.rec : row);
  // (an approval that is under way, before its keys are kept, is a row without them, and no lost one)
  const is = (row: Row): boolean => {
    const rec = recOf(row);
    if (row === undefined || l.device !== null) return isRecord(rec) && rec.id === l.device && (l.other === undefined || b64(rec.kemRaw) === l.other);
    return l.approval ? row === null || (!!(row as PendingN).commit && !isRecord(rec)) : !isRecord(row);
  };
  const now = await getWhole<NonNullable<Row>>(store, key, recOf), rec = recOf(now);
  if (!is(now)) return false;
  // (tried again. Before the transaction, which ends rather than wait for this: under its id a device has one key)
  if (isRecord(rec) && l.other === undefined && (await kemOf(account, rec))) return false;
  const tx = (await open()).transaction(store, "readwrite"), s = tx.objectStore(store), still = is((await req(s.get(key))) as Row);
  if (still) s.delete(key);
  await done(tx);
  return still;
}
/** A lock-out begun here, kept till all of it is done (LOCK_KEY + account, among the pending ones). `out`: who; `seq`: the
 * chain's position as it began; `code`: the public key of the recovery code made for it. */
type LockRecord = { role: "X"; seq: number; out: { id: string; name: string }[]; code?: string };
const LOCK_KEY = "X:";
/** `left`: the names of those that can still open the files; `code`: the old recovery code still works. */
export type LockedOut = { id: string; name: string; left: string[]; code: boolean };

/** Whether something begun here (setting up, or a recovery) got no answer yet, or another browser may still add this one: if
 * the server stores it after all, this browser is one of the account's, whatever was forgotten here meanwhile. */
export async function begunHere(account: string): Promise<boolean> {
  const s = (await open()).transaction("pending").objectStore("pending"), tries = req(s.count(rKeys(account))), added = req(s.get(nKey(account)));
  return (await tries) > 0 || !!((await added) as PendingN | undefined)?.commit;
}

/** "Reset this device": its keys and pin for the account deleted, the fork mark with them (it then enrolls again; and
 * with neither left, this browser no longer refuses plain sync for the account: e2e-here.ts). */
export async function resetDevice(account: string): Promise<void> {
  const tx = (await open()).transaction(["devices", "pins"], "readwrite");
  tx.objectStore("devices").delete(account);
  tx.objectStore("pins").delete(account);
  await done(tx);
}

// ---- second-device enrollment (notes e2e-enroll-protocol r8, SEC A and B CLEAR)
//
// N (this browser, new) and E (a current device) talk through the server's enrollment mailbox, five phases:
//   1 N: account, N's device record, commit(nN)   2 E: E's device and key, the head it builds on, nE
//   3 N: nN (both now show the six-digit code)     4 E: the add draft (pop null) and the PoP challenge enc
//   5 N: mac (PoP response) and cosig (N's countersignature over the final body)
// E then signs the add, wraps the current epoch to N, and appends. Nothing is trusted from the server: N checks E
// against a tentative replay of the chain (no durable pin before the add is seen and its wrapper opened, H1); N
// records commit-uncertain before posting phase 5 and never erases its keys after that by time or cancel, only by
// reconciliation at position h+1 or the person's explicit Start over (H2); E stores the exact request bytes before
// its first append and only ever re-sends them (SEC A H2).

/** N's in-flight record (store "pending", key "N:" + account). Before phase 5 only {session, phase}: a reload then
 * aborts the session. From phase 5 on (commit-uncertain) it also holds N's keys (non-extractable CryptoKeys), its
 * device, E's signer, the predecessor and the exact add's hash. No raw secret. */
type PendingN = { role: "N"; session: string; phase: number; created: number; commit?: { rec: DeviceRecord; device: EnrollDevice; seq: number; prev: string; addHash: string; aud: string } };
/** E's in-flight record (key "E:" + account + ":" + session): {session, phase}, and from the append on the exact request
 * (`created` is then when the person approved it). `held`: the server refused it because the sign-in wasn't
 * recent; it is the new device's name, to ask the person about it by. */
type PendingE = { role: "E"; session: string; phase: number; created: number; until?: number; pkg?: { seq: number; entryHash: string; requestBytes: string; held?: string } };
/** How long an approval is good for: past it (or dated after now), a stored add is never sent again. */
export const APPROVED_MS = 15 * 60_000;
/** From making a command-line device's code to its last add (a pending record's `until`): the code ends 10 minutes after
 * it is made, and the device has to find its add on the chain before that, or it would be added and never know. */
export const CLI_FINISH_MS = 10 * 60_000 - 30_000;
/** How long one request to end a code may take. */
const END_MS = 5_000;
const approvedNow = (p: PendingE) => { const age = Date.now() - p.created; return age >= -60_000 && age <= APPROVED_MS && (p.until === undefined || Date.now() <= p.until); };
/** What became of an append: `sign_in`, the server wants the sign-in confirmed first (an add only). */
/** An add that waits for the person: its session, and the device it adds, by the name that device gave itself. */
export type HeldAdd = { session: string; name: string; device: string; /** a command-line device's, under a one-time code (endCode) */ cli?: true };
type Appended = "done" | "stale" | "pending" | "refused" | "held" | "sign_in";
const SESSION_MS = 10 * 60_000;
const nKey = (account: string) => `N:${account}`;
const eKey = (account: string, session: string) => `E:${account}:${session}`;
/** The setups this browser began (key "O:" + account), kept from before their first message is sent, whatever becomes of
 * them, until well after the server has dropped them. */
type OwnTry = { session: string; created: number };
const oKey = (account: string) => `O:${account}`;
const OWN_MS = 24 * 60 * 60_000;
async function keepOwn(account: string, session: string): Promise<void> {
  const tx = await strictly("pending"), st = tx.objectStore("pending"), now = Date.now();
  const had = ((await req(st.get(oKey(account)))) as OwnTry[] | undefined) ?? [];
  st.put([...had.filter((x) => now - x.created < OWN_MS), { session, created: now }], oKey(account));
  await done(tx);
}

/** Move a pending record from phase `from` to `to` (compare-and-set, one transaction), or create it (from 0); a record
 * at another phase refuses, so a duplicate tab, a reload or a replayed message never advances a session twice. */
async function pendingStep<T extends { phase: number }>(key: string, from: number, next: T): Promise<void> {
  const tx = await strictly("pending");
  const s = tx.objectStore("pending");
  const cur = (await req(s.get(key))) as T | undefined;
  const at = cur?.phase ?? 0;
  if (at !== from || (cur && (cur as unknown as { session: string }).session !== (next as unknown as { session: string }).session)) {
    tx.abort();
    throw new EnrollError("stale", "this setup moved on in another tab or was reset; start again");
  }
  s.put(next, key);
  await done(tx);
}
async function pendingGet<T>(key: string): Promise<T | undefined> { return get<T>("pending", key); }
async function pendingPut(key: string, v: unknown): Promise<void> {
  const tx = (await open()).transaction("pending", "readwrite");
  tx.objectStore("pending").put(v, key);
  await done(tx);
}
async function pendingDelete(key: string): Promise<void> {
  const tx = (await open()).transaction("pending", "readwrite");
  tx.objectStore("pending").delete(key);
  await done(tx);
}
/** Delete N's record only if it is still session `session`'s and before phase 5 (compare-and-delete, one transaction):
 * a replaced or obsolete handle, a failed start or a stale-session clear never erases another session's record, nor a
 * commit-uncertain one. */
async function pendingDeleteSession(key: string, session: string): Promise<void> {
  const tx = (await open()).transaction("pending", "readwrite");
  const st = tx.objectStore("pending");
  const cur = (await req(st.get(key))) as PendingN | undefined;
  if (cur && cur.session === session && !cur.commit) st.delete(key);
  await done(tx);
}
/** The same commit-uncertain record: the session, its creation and its committed add (a Start over and a new setup
 * make another record, or none). */
const sameCommit = (a: PendingN | undefined, b: PendingN): boolean =>
  !!a?.commit && !!b.commit && a.session === b.session && a.created === b.created && a.commit.seq === b.commit.seq
  && a.commit.addHash === b.commit.addHash && a.commit.rec.id === b.commit.rec.id;
/** Delete N's record only if it is still `p` (compare-and-delete, one transaction): a reconciliation that started
 * before a Start over never erases the next setup's record. */
async function pendingDeleteIfSame(key: string, p: PendingN): Promise<void> {
  const tx = (await open()).transaction("pending", "readwrite");
  const st = tx.objectStore("pending");
  if (sameCommit((await req(st.get(key))) as PendingN | undefined, p)) st.delete(key);
  await done(tx);
}

const rawSign = (k: CryptoKey) => async (m: Uint8Array) => new Uint8Array(await crypto.subtle.sign("Ed25519", k, m as BufferSource));
const randomBytes = (n: number) => crypto.getRandomValues(new Uint8Array(n));

/** The new browser's side of an enrollment: made by DeviceKeys.enroll; the page drives its steps. */
export class NewDeviceEnrollment {
  #release: () => void;
  #nN: Uint8Array;
  #e: Phase2 | null = null;
  #view: State | null = null;
  #phase = 1;
  #code: string | null = null;
  #confirmed = false;
  private constructor(
    readonly session: string,
    readonly account: string,
    private readonly ctx: { aud: string; account: string },
    private readonly rec: DeviceRecord,
    private readonly priv: CryptoKey,
    readonly device: EnrollDevice,
    nN: Uint8Array,
    private readonly t: Transport,
    release: () => void,
  ) { this.#nN = nN; this.#release = release; }

  /** @internal (DeviceKeys.enroll) */
  static async start(name: string, expect: string, t: Transport): Promise<NewDeviceEnrollment> {
    const pin = await get<PinRecord>("pins", expect); // (before the chain, as in load)
    const c = await fetchChain(t, expect);
    if (c.entries.length === 0) throw new DeviceKeysError("no_chain", "this account has no end-to-end encryption yet: turn it on from another device, or here");
    if ((await deviceRow(c.account)) || (await triesOf(c.account)).length) {
      const state = await DeviceKeys.verify(e2eCore(), c.entries, { aud: c.aud, account: c.account }, pin ?? null, c.account);
      await settleTries(c.account, state);
      if (await deviceRow(c.account)) throw new DeviceKeysError("exists", "this browser already has a device for the account");
    }
    const old = await pendingGet<PendingN | null>(nKey(c.account));
    if (old === null) throw lost({ device: null, approval: true });
    if (old?.commit) throw new DeviceKeysError("enroll_pending", "finishing an earlier setup: reload, or choose Start over");
    if (old) {
      await pendingDeleteSession(nKey(c.account), old.session);
      giveUp(t, old.session);
    }
    const { rec, priv } = await newDevice(c.account, c.boxes);
    const device: EnrollDevice = { id: rec.id, name, kind: "browser", sign: b64(rec.signRaw), kem: b64(rec.kemRaw) };
    const nN = randomBytes(32);
    const session = newId();
    const release = await acquire(session);
    try {
      await keepOwn(c.account, session);
      await pendingStep<PendingN>(nKey(c.account), 0, { role: "N", session, phase: 1, created: Date.now() });
      await mailPost(t, session, 1, { v: 1, account: c.account, device, commit: await commitOf(device, nN) });
    } catch (e) {
      release();
      await pendingDeleteSession(nKey(c.account), session).catch(() => {});
      giveUp(t, session); // (it may be there all the same, its answer lost)
      throw e;
    }
    return new NewDeviceEnrollment(session, c.account, { aud: c.aud, account: c.account }, rec, priv, device, nN, t, release);
  }

  /** Wait for the other device (phase 2), check it is a current device of this account's chain (a tentative replay:
   * nothing is pinned, H1), reveal nN (phase 3), and return the six-digit code to show. */
  async code(o?: WaitOpts): Promise<string> {
    if (this.#phase !== 1) throw new EnrollError("stale", "the code was already shown");
    const E = e2eCore();
    const p2 = await mailWait(this.t, this.session, 2, o);
    const pin = await get<PinRecord>("pins", this.account); // (before the chain, as in load)
    const c = await fetchChain(this.t, this.account);
    if (pin?.forked) throw new DeviceKeysError("forked", "this device saw a forked key chain");
    if (!e2eFirstIsGenesis(c.entries[0] ?? "")) throw new DeviceKeysError("chain_unanchored", "a compacted key chain needs its anchor (recovery)");
    let view: State;
    try {
      view = (await E.replayFrom(c.entries.map((x) => new TextEncoder().encode(x)), this.ctx, { pin: pin ? { seq: pin.seq, hash: pin.hash, generation: pin.generation } : null })) as State;
    } catch (e) {
      // (probably a newer client's, but with no pin that can't be told from a chain the server made: its own words)
      if ((e as { code?: string })?.code === "unsupported_op") throw tooOld();
      throw new EnrollError("mismatch", "the account's key chain doesn't verify; start again");
    }
    const d = E.currentDevice(view, p2.device.id);
    const want = await fleetCore().keyId("ed25519", unb64(p2.device.sign));
    if (!d || d.signKey !== want) throw new EnrollError("mismatch", "the other device isn't one of this account's devices");
    // (E builds on the head it names, which must be this view's own head: a chain that moved means a new session)
    if (p2.head.seq !== view.seq || p2.head.hash !== view.head) throw new EnrollError("stale", "the key chain changed; start again");
    this.#e = p2;
    this.#view = view;
    await pendingStep<PendingN>(nKey(this.account), 1, { role: "N", session: this.session, phase: 3, created: Date.now() });
    await mailPost(this.t, this.session, 3, { v: 1, nN: b64(this.#nN) });
    this.#phase = 3;
    this.#code = await shortCode(this.session, this.device, p2.device, this.#nN, unb64(p2.nE));
    return this.#code;
  }

  /** The person confirmed, on THIS browser, that the code it shows matches the other device's (SEC A C1). Required
   * before approved(): a new browser has no pin yet, so a server could show it a chain and an approving device of its
   * own making; only the person's comparison on both screens catches that. `shown` is the code the page displayed. */
  confirmCode(shown: string): void {
    if (this.#phase !== 3 || this.#code === null) throw new EnrollError("stale", "show the code first");
    if (shown !== this.#code) throw new EnrollError("mismatch", "that isn't the code this browser showed");
    this.#confirmed = true;
  }

  /** Wait for the approval (phase 4: the add draft and the PoP challenge), check the draft is exactly this device's add
   * on the head E named, answer the challenge and countersign, record commit-uncertain, then post phase 5. */
  async approved(o?: WaitOpts): Promise<void> {
    if (this.#phase !== 3 || !this.#e || !this.#view) throw new EnrollError("stale", "show the code first");
    // (nothing durable, and no phase 5, before the person confirmed the code here: SEC A C1)
    if (!this.#confirmed) throw new EnrollError("unconfirmed", "confirm that both devices show the same code first");
    const E = e2eCore();
    const p4 = await mailWait(this.t, this.session, 4, o);
    if (o?.signal?.aborted) throw new EnrollError("cancelled", "setup was cancelled");
    const want = E.nextBody(this.#view, this.ctx, "add", { device: this.device, pop: null });
    const canon = fleetCore().canonText;
    if (canon(p4.draft) !== canon(want)) throw new EnrollError("mismatch", "the approval isn't for this browser; start again");
    const pre = await E.preEntryHash(p4.draft);
    const enc = fleetCore().unb64(p4.enc, 32);
    const mac = await E.respond(hpke, { publicRaw: this.rec.kemRaw, privateKey: this.priv }, enc, pre);
    const final = { ...p4.draft, pop: { enc: p4.enc, mac: b64(mac) } };
    const signer = E.deviceSigner(this.#e.device.id, { key: await fleetCore().keyId("ed25519", unb64(this.#e.device.sign)) });
    const cosig = await rawSign(this.rec.sign.privateKey)(E.signedBytes(E.CHAIN_TYPE, signer, final));
    // (a Cancel up to here is honoured: past this line nothing cancels, and the page is told so in the same tick)
    if (o?.signal?.aborted) throw new EnrollError("cancelled", "setup was cancelled");
    o?.onCommit?.();
    // (commit-uncertain, durably, BEFORE phase 5: from here E may append whatever happens to this page, H2)
    await pendingStep<PendingN>(nKey(this.account), 3, {
      role: "N", session: this.session, phase: 5, created: Date.now(),
      commit: { rec: this.rec, device: this.device, seq: this.#view.seq + 1, prev: this.#view.head, addHash: await addHashOf(final), aud: this.ctx.aud },
    });
    // (read back before the other device hears of it: once it does, it may add these keys)
    const there = await keptWell(this.account, nKey(this.account), this.rec).catch(() => "no" as const);
    if (there !== "yes") {
      if (there === "no") await this.#unkept();
      this.#phase = 0;
      this.#release();
      if (there === "gone") throw new EnrollError("stale", "this setup moved on in another tab or was reset; start again");
      throw notKept();
    }
    this.#phase = 5;
    // (a failed or lost post is deliberately not thrown: commit-uncertain is already recorded, so the outcome is decided
    //  only by finish()'s reconciliation, never by this call; throwing here would skip it)
    await mailPost(this.t, this.session, 5, { v: 1, mac: b64(mac), cosig: b64(cosig) }).catch(() => {});
  }

  /** This setup's record, which this browser didn't keep: gone, and no other's. */
  async #unkept(): Promise<void> {
    const key = nKey(this.account), tx = (await open()).transaction("pending", "readwrite"), st = tx.objectStore("pending");
    const cur = (await req(st.get(key))) as PendingN | null | undefined;
    if (cur === null || cur?.session === this.session) st.delete(key);
    await done(tx);
  }

  /** Cancel before phase 5: the keys and the session go. After phase 5 there is no cancel (Start over, below). */
  async cancel(): Promise<void> {
    if (this.#phase >= 5) throw new EnrollError("stale", "setup is finishing: it can't be cancelled now");
    if (this.#phase === 1) giveUp(this.t, this.session);
    this.#phase = 0;
    this.#nN.fill(0);
    await pendingDeleteSession(nKey(this.account), this.session);
    this.#release();
  }

  /** Wait until the add is on the chain (reconciling at h+1), then become the device. */
  async finish(o: WaitOpts = {}): Promise<DeviceKeys> {
    if (this.#phase !== 5) throw new EnrollError("stale", "the setup hasn't reached its last step");
    const until = (o.now ?? Date.now)() + (o.waitMs ?? SESSION_MS);
    try {
      for (;;) {
        const r = await reconcileN(this.account, this.t);
        if (r.state === "device") return r.keys;
        // (the record gone, or a device stored: another tab of this browser reconciled the add first, or a recovery begun
        //  here is in the chain, or the person chose Start over. This browser is then in, or the setup ended)
        if (r.state === "none") {
          const k = await DeviceKeys.load(this.account, this.t);
          if (k) return k;
          throw new EnrollError("stale", "this setup ended in another tab");
        }
        if (r.state === "lost") throw lost({ device: r.device, approval: true });
        if (r.state === "gone") throw new EnrollError("stale", "another change reached the key chain first; start again");
        if ((o.now ?? Date.now)() >= until) throw new DeviceKeysError("enroll_pending", "finishing setup: open Sagebrush on your other device");
        await new Promise((ok) => setTimeout(ok, o.pollMs ?? 1500));
      }
    } finally {
      this.#release();
    }
  }
}

/** Reconcile N's commit-uncertain record against the chain: our exact add at h+1 -> the device (pinned, stored, the
 * record cleared, in one step), or the record erased where the device was removed since; another entry at h+1 -> the record
 * erased; h+1 empty -> still pending. `lost`: its own key can't be read, so waiting won't finish it. `none`: there is no such record, or this browser has a device by now. */
async function reconcileN(account: string, t: Transport): Promise<{ state: "device"; keys: DeviceKeys } | { state: "gone" } | { state: "pending" } | { state: "none" } | { state: "lost"; device: string | null }> {
  const p = await getWhole<PendingN>("pending", nKey(account), (x) => x.commit?.rec);
  if (p === undefined) return { state: "none" };
  // (only a record with keys in it can come back as nothing)
  if (p === null) return { state: "lost", device: null };
  if (!p.commit) {
    // (before phase 5: a stale session is simply cleared, H2's pre-phase-5 rule; so is one whose page was reloaded or closed,
    //  and the account's browsers aren't asked about it any more)
    const over = await left(p.session);
    if (over && p.phase === 1) giveUp(t, p.session);
    if (over || Date.now() - p.created > SESSION_MS) await pendingDeleteSession(nKey(account), p.session);
    return { state: "none" };
  }
  const E = e2eCore();
  const pin = await get<PinRecord>("pins", account); // (before the chain, as in load)
  const c = await fetchChain(t, account);
  const { seq, prev, addHash, rec } = p.commit;
  // (its key first, by itself: with a good one, whatever doesn't open yet may later)
  if (!isRecord(rec)) return { state: "lost", device: null };
  const priv = await kemOf(account, rec), wait = priv ? { state: "pending" as const } : { state: "lost" as const, device: rec.id };
  const ctx = { aud: c.aud, account };
  // (every decision below is made on the chain verified from genesis under this browser's pin: a server's word never
  //  erases the record. A compacted chain (one that starts at a reset) can't be verified until recovery (M1b): it
  //  stays pending, and the person's Start over is the way out)
  if (c.entries.length === 0 || !e2eFirstIsGenesis(c.entries[0])) return wait;
  let state: State;
  try {
    state = (await E.replayFrom(c.entries.map((x) => new TextEncoder().encode(x)), ctx, { pin: pin ? { seq: pin.seq, hash: pin.hash, generation: pin.generation } : null })) as State;
  } catch (e) {
    // (it can't finish here before an update; the pending record stays, so it goes on after one)
    if ((e as { code?: string })?.code === "unsupported_op") throw tooOld(true);
    return wait;
  }
  // (position h+1 by the verified state's own positions, never by array index alone)
  if (state.seq < seq) return wait;
  // (nor on another chain than the one the add was made for)
  if (state.hashes[seq - 1 - state.base] !== prev) return wait;
  const at = c.entries[seq - state.base];
  const body = (JSON.parse(at) as { body: Record<string, unknown> }).body;
  if ((await addHashOf(body)) !== addHash) {
    // (a verified add that uses this browser's keys but isn't the body it countersigned: suspect, as a fork is)
    const dev = body.device as { sign?: unknown } | undefined;
    if (body.op === "add" && dev?.sign === b64(rec.signRaw)) throw new DeviceKeysError("chain_fork", "an unexpected add uses this browser's keys");
    await pendingDeleteIfSame(nKey(account), p);
    return { state: "gone" };
  }
  // (ours: our device current in the verified chain, then pinned with the device stored and the pending record
  //  cleared, in one transaction: the first durable pin, H1)
  const signer = await asKey(rec.signRaw, rawSign(rec.sign.privateKey));
  // (a recovery begun here before was stored after all: the code is then the one the person typed, or, from a page that made a new
  //  one each time, one that nobody was shown. Else whether the person has it isn't known here: the browser that approves doesn't say)
  const late = (await triesOf(account)).find((x) => x.code === state.recovery.signKey), known = late ? codeOf(late.code, late.saved) : {};
  const me = E.currentDevice(state, rec.id);
  if (!me && state.devices.get(rec.id)?.signKey === signer.key) {
    await pendingDeleteIfSame(nKey(account), p);
    return { state: "gone" };
  }
  if (!me || me.signKey !== signer.key) throw new DeviceKeysError("no_device", "this browser's add isn't current in the key chain");
  if (!priv) return wait;
  // (its wrapper must open before anything is stored: a device that can't read the current epoch isn't finished)
  const w = await t("GET", `${API}/wrapper?kind=device&id=${encodeURIComponent(rec.id)}`);
  if (w.status !== 200 || typeof w.json.wrapper !== "string") return { state: "pending" };
  const me2 = { kind: "device", id: rec.id, recipient: { publicRaw: rec.kemRaw, privateKey: priv } as Kem };
  let opened: { n: number; S: Uint8Array } | null = null;
  try { opened = await E.openWrapper({ hpke, state, ctx, bytes: new TextEncoder().encode(w.json.wrapper), me: me2, seen: () => false }); } catch { /* (not yet) */ }
  if (!opened || opened.n !== state.epoch.n) return { state: "pending" };
  opened.S.fill(0);
  const tx = (await open()).transaction(["devices", "pins", "pending"], "readwrite");
  const ds = tx.objectStore("devices"), ps = tx.objectStore("pins");
  // (the record must still be this one, read in the same transaction: a Start over while this reconciliation waited on
  //  the network wins, and the add stays an orphan device)
  if (!sameCommit((await req(tx.objectStore("pending").get(nKey(account)))) as PendingN | undefined, p)) { tx.abort(); return { state: "none" }; }
  if ((await req(ds.getKey(account))) !== undefined) { tx.abort(); return { state: "none" }; }
  const cur = (await req(ps.get(account))) as PinRecord | undefined;
  if (cur?.forked) { tx.abort(); throw new DeviceKeysError("forked", "this device saw a forked key chain"); }
  if (cur && cur.seq <= state.seq && !onChain(cur, state)) { tx.abort(); return { state: "pending" }; }
  const pinNext = E.pinOf(state) as Pin;
  ds.add({ ...rec, ...known } satisfies DeviceRecord, account);
  if (!cur || cur.seq < pinNext.seq) ps.put({ seq: pinNext.seq, hash: pinNext.hash, generation: pinNext.generation, ...(cur?.seen ? { seen: cur.seen } : {}) } satisfies PinRecord, account);
  tx.objectStore("pending").delete(nKey(account));
  await done(tx);
  return { state: "device", keys: DeviceKeys.adopt(account, ctx, { ...rec, ...known }, priv, signer, state, t) };
}

type Approver = {
  /** (a command-line device's) after this nothing more is sent (CLI_FINISH_MS) */
  until?: number;
  account: string; ctx: { aud: string; account: string }; t: Transport; id: string; signRaw: Uint8Array; signer: Signer;
  refresh: () => Promise<State>; secret: (n: number) => Promise<Uint8Array | null>;
  /** (a command-line device's exchange only: what its messages travel in) */
  env?: Envelope;
};

/** A one-time code for a command-line device, open at the server: made by DeviceKeys.inviteCli. The person pastes `code`
 * there; approval() waits for the device that used it, and then goes as a new browser's does. */
export class CliInvite {
  /** @internal */
  constructor(readonly code: string, /** End the code: endCode's answer */ readonly cancel: () => Promise<boolean>, private readonly session: string, private readonly a: Approver) {}
  approval(o?: WaitOpts): Promise<EnrollApproval> { return EnrollApproval.start(this.session, this.a, o); }
}

/** An existing device's side of an enrollment: made by DeviceKeys.approveEnrollment. */
export class EnrollApproval {
  #release: () => void;
  #nE = randomBytes(32);
  #phase = 2;
  #approvedAt = 0;
  #challenge: { draft: Record<string, unknown>; pre: Uint8Array; enc: Uint8Array; secret: Uint8Array } | null = null;
  private constructor(readonly session: string, readonly device: EnrollDevice, private readonly a: Approver, private state: State, private readonly commit: string, release: () => void) {
    this.#release = release;
  }

  /** @internal */
  static async start(session: string, a: Approver, o?: WaitOpts): Promise<EnrollApproval> {
    const release = await acquire(session);
    try {
      const p1 = await mailWait(a.t, session, 1, o, a.env);
      if (p1.account !== a.account) throw new EnrollError("mismatch", "that setup is for another account");
      const state = await a.refresh();
      if (state.devices.has(p1.device.id)) throw new EnrollError("mismatch", "that browser is already a device of this account");
      const ap = new EnrollApproval(session, p1.device, a, state, p1.commit, release);
      await pendingStep<PendingE>(eKey(a.account, session), 0, { role: "E", session, phase: 2, created: Date.now() });
      try {
        await mailPost(a.t, session, 2, { v: 1, device: { id: a.id, sign: b64(a.signRaw) }, head: { seq: state.seq, hash: state.head }, nE: b64(ap.#nE) }, a.env);
      } catch (e) {
        // (nothing was sent that anyone can act on: the record goes with the failed start)
        await pendingDelete(eKey(a.account, session)).catch(() => {});
        throw e;
      }
      return ap;
    } catch (e) {
      release();
      throw e;
    }
  }

  /** Wait for the new browser's reveal (phase 3), check it opens its commitment, and return the code to compare. */
  async code(o?: WaitOpts): Promise<string> {
    if (this.#phase !== 2) throw new EnrollError("stale", "the code was already shown");
    const p3 = await mailWait(this.a.t, this.session, 3, o, this.a.env);
    const nN = fleetCore().unb64(p3.nN, 32);
    if ((await commitOf(this.device, nN)) !== this.commit) throw new EnrollError("mismatch", "the new browser's setup doesn't check out; start again");
    this.#phase = 3;
    return shortCode(this.session, this.device, { id: this.a.id, sign: b64(this.a.signRaw) }, nN, this.#nE);
  }

  /** The person confirmed the codes match: send the add draft and the proof-of-possession challenge (phase 4). Their
   * approval is good for APPROVED_MS from here, the wait for the new browser's answer included. */
  async approve(): Promise<void> {
    if (this.#phase !== 3) throw new EnrollError("stale", "compare the codes first");
    this.#approvedAt = Date.now();
    const E = e2eCore();
    const now = await this.a.refresh();
    if (now.head !== this.state.head) throw new EnrollError("stale", "the key chain changed; start again");
    const draft = E.nextBody(this.state, this.a.ctx, "add", { device: this.device, pop: null });
    const pre = await E.preEntryHash(draft);
    const ch = await E.challenge(hpke, fleetCore().unb64(this.device.kem, 32), pre);
    this.#challenge = { draft, pre, enc: ch.enc, secret: ch.secret };
    await pendingStep<PendingE>(eKey(this.a.account, this.session), 2, { role: "E", session: this.session, phase: 4, created: Date.now() });
    await mailPost(this.a.t, this.session, 4, { v: 1, draft, enc: b64(ch.enc) }, this.a.env);
    this.#phase = 4;
  }

  /** Wait for the new browser's answer (phase 5), check it, sign the add, wrap the current epoch to it, store the exact
   * request, and append. Returns the new device's id once the add is on the chain. */
  async complete(o?: WaitOpts): Promise<{ device: string }> {
    if (this.#phase !== 4 || !this.#challenge) throw new EnrollError("stale", "approve first");
    const E = e2eCore();
    const F = fleetCore();
    const p5 = await mailWait(this.a.t, this.session, 5, o, this.a.env);
    if (o?.signal?.aborted) throw new EnrollError("cancelled", "setup was cancelled");
    const { draft, pre, enc, secret } = this.#challenge;
    this.#challenge = null;
    // (checkResponse consumes `secret`: it zeroes it whether the MAC matches or not)
    await E.checkResponse(secret, enc, pre, fleetCore().unb64(p5.mac, 32));
    const final = { ...draft, pop: { enc: b64(enc), mac: p5.mac } };
    const cosig = fleetCore().unb64(p5.cosig, 64);
    const entry = await E.sealEntry(E.deviceSigner(this.a.id, this.a.signer), final, this.a.signer, { device: { sign: async () => cosig } });
    // (the countersignature is checked here, against the new device's key in the body)
    const { state: next } = await E.applyChainEntry(this.state, entry, this.a.ctx);
    const n = this.state.epoch.n;
    const S = await this.a.secret(n);
    if (!S) throw new DeviceKeysError("no_epoch", "this device can't read the current epoch");
    const wrapper = new TextDecoder().decode(await E.wrapEpoch({ hpke, state: next, ctx: this.a.ctx, sender: { id: this.a.id, sign: this.a.signer }, recipient: { kind: "device", id: this.device.id }, n, S }));
    const text = new TextDecoder().decode(entry);
    const requestBytes = F.canonText({ entry: text, wrappers: [wrapper] });
    // (a Cancel up to here, through all the signing and wrapping above, is honoured: past this line nothing cancels, and
    //  the page is told so in the same tick)
    if (o?.signal?.aborted) throw new EnrollError("cancelled", "setup was cancelled");
    if (this.a.until !== undefined && Date.now() > this.a.until) throw new EnrollError("expired", "the code is about to end; start again");
    o?.onCommit?.();
    // (the exact request, durably, before the first append: every retry re-sends these bytes, SEC A H2)
    await pendingStep<PendingE>(eKey(this.a.account, this.session), 4, {
      role: "E", session: this.session, phase: 6, created: this.#approvedAt, ...(this.a.until !== undefined ? { until: this.a.until } : {}),
      pkg: { seq: this.state.seq + 1, entryHash: F.b64(await F.sha256(F.enc(text))), requestBytes },
    });
    this.#phase = 6;
    try {
      const r = await appendStored(this.a.account, this.session, this.a.t);
      if (r === "stale") throw new EnrollError("stale", "another change reached the key chain first; start again");
      if (r === "refused") throw new EnrollError("server", "the server refused the add; start again");
      if (r === "sign_in") throw new EnrollError("sign_in", "the add waits for a recent sign-in");
      if (r !== "done") throw new EnrollError("server", "the add couldn't be confirmed yet; it will be retried");
      return { device: this.device.id };
    } finally {
      this.#release();
    }
  }

  /** Abandon before the append (E posts nothing further). */
  async cancel(): Promise<void> {
    if (this.#phase >= 6) throw new EnrollError("stale", "the add was already sent");
    this.#challenge?.secret.fill(0);
    this.#challenge = null;
    await pendingDelete(eKey(this.a.account, this.session));
    this.#release();
  }
}

/** Send E's stored request, byte for byte, and reconcile: our exact entry at h+1 -> done (the server stores the entry
 * and its wrappers in one transaction); h+1 empty -> the same bytes again; another entry there -> stale. An approval
 * past its time isn't sent, only looked for, and dropped once the chain could be read. */
async function appendStored(account: string, session: string, t: Transport): Promise<Appended> {
  const key = eKey(account, session);
  const p = await pendingGet<PendingE>(key);
  if (!p?.pkg) return "stale";
  const { seq, entryHash, requestBytes } = p.pkg;
  const r = await appendBytes(t, account, seq, entryHash, requestBytes, () => approvedNow(p));
  if (r === "sign_in") {
    // (kept only if it is still there: a Don't add in another tab stays one)
    const tx = (await open()).transaction("pending", "readwrite"), st = tx.objectStore("pending");
    if (await req(st.get(key))) st.put({ ...p, pkg: { ...p.pkg, held: addedDevice(requestBytes).name } } satisfies PendingE, key);
    await done(tx);
  } else if (r !== "pending") await pendingDelete(key);
  return r;
}
/** The device a stored add request adds. */
const addedDevice = (requestBytes: string): { id: string; name: string } => {
  const d = (JSON.parse(JSON.parse(requestBytes).entry) as { body: { device: { id: string; name: string } } }).body.device;
  return { id: String(d.id), name: String(d.name) };
};
/** Finishing and dropping the same change, in this browser's tabs: one after the other, so neither decides while the other's
 * request is under way. */
async function oneAtATime<T>(session: string, f: () => Promise<T>): Promise<T> {
  const locks = (globalThis.navigator as { locks?: LockManager } | undefined)?.locks;
  return locks ? await locks.request(`sb-e2e-held:${session}`, f) : f();
}

/** What the chain holds at `seq`: our exact entry (done), another (stale), or none yet (empty); null when it can't be read. */
async function entryAt(t: Transport, account: string, seq: number, entryHash: string): Promise<"done" | "stale" | "empty" | null> {
  const c = await fetchChain(t, account).catch(() => null);
  if (!c) return null;
  // (by position: the stored chain's first entry is at its own seq, after a compaction too)
  const base = firstSeq(c.entries);
  const at = base === null ? undefined : c.entries[seq - base];
  if (at === undefined) return "empty";
  const F = fleetCore();
  return F.b64(await F.sha256(F.enc(at))) === entryHash ? "done" : "stale";
}

/** Send a chain append's exact request text, and decide its outcome from the chain: our exact entry at `seq` ->
 * done; another entry there -> stale; `seq` still empty -> the same bytes again, then pending; a definitive refusal
 * (a 4xx other than 409 and 429) with `seq` empty -> refused (these bytes will never be accepted). Refused for want of a
 * recent sign-in -> sign_in at once, and not sent again: the server asks for one only once `seq` is known to be empty.
 * `may` is asked right before each send: once it says no, nothing is sent, and `seq` empty -> stale. */
async function appendBytes(t: Transport, account: string, seq: number, entryHash: string, requestBytes: string, may: () => boolean = () => true): Promise<Appended> {
  for (let attempt = 0; attempt < 2; attempt++) {
    let status: number | null = null, held = false, silent = false;
    const send = may();
    if (send) try {
      const r = await t("POST", `${API}/chain`, requestBytes);
      status = r.status;
      if (status === 401 && r.json?.error === "fresh_auth_required") return "sign_in";
      held = status === 403 && r.json?.reason === "code_replaced";
      silent = status === 409 && r.json?.reason === "volume_keys";
    } catch { /* (decided from the chain) */ }
    if (status === 201) return "done";
    const at = await entryAt(t, account, seq, entryHash);
    if (at === null) continue;
    if (at !== "empty") return at;
    if (!send) return "stale";
    // (409 (stale), 429 and 5xx stay retryable; but the same entry never says more of the volumes' keys)
    if (silent) return "refused";
    if (status !== null && status >= 400 && status < 500 && status !== 409 && status !== 429) return held ? "held" : "refused";
  }
  return "pending";
}

/** "Start over" after phase 5 (the person's explicit action, never a timer): erase the commit-uncertain record and its
 * keys. If the other device's add lands later, it is an orphan device the person removes from the devices list. */
export async function startOverEnrollment(account: string): Promise<void> {
  await pendingDelete(nKey(account));
}

/** The seq of a stored chain's first entry (0 for genesis, a reset's own seq after a compaction), or null. */
function firstSeq(entries: string[]): number | null {
  try {
    const q = (JSON.parse(entries[0] ?? "") as { body?: { seq?: unknown } })?.body?.seq;
    return Number.isSafeInteger(q) ? (q as number) : null;
  } catch {
    return null;
  }
}
