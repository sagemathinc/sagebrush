// The account's own record, on a device of the account (account-record.mjs has its form and the signed bytes): read,
// checked and opened; written again as the next version; and the last version this browser took kept, still sealed.
//
// What a browser takes, whatever the server says:
//   - only a version signed by a browser or an app of the account, by this browser's own verified key chain: one that was
//     the account's at the point of the chain the version names, and still is. The last version of a browser removed since
//     isn't read: what counts is the last one kept here before it;
//   - none older than the newest it has seen, nor another of the same version. It may write in the place of such a one, what
//     it has itself and what is there together, above both: a server whose store is from earlier goes on from there;
//   - none written before this browser was one of the account's: the browser that let it in writes one right after, and
//     until then this one waits. So a new browser isn't started on an old version. (After a recovery there may be nobody to
//     write one: `orOlder` takes it all the same, and the caller says that it may be old.)
// Each of these is a RecordError, or `usable: false` with why. None of them ever means "the record is empty".
//
// The version kept is the one whose data the caller has taken over (`took`), one that it wrote itself too, so that next time
// it can tell what changed there from what changed here, also when its page closed in the middle. It's this device's: one
// that is enrolled anew in the same browser begins without.
import { ACCOUNT_RECORD_AAD, accountRecordHash, accountRecordMessage, RECORD_KINDS, RECORD_MAX, RECORD_OVERHEAD, RECORD_SIZES, RECORD_WRAP } from "./account-record.mjs";
import { b64, canonText, random, unb64, verifyStrict } from "./core/sealed-prims.mjs";
import { utf8 } from "./bytes.ts";
import { fleetCore } from "../fleet/install.ts";
import { mintedEpoch, type EpochKeys } from "./keys.ts";
import { unwrapKey, wrapKey, type WrapContext } from "../../../host/src/protocol.ts";
import type { ChainView } from "../sync-seal.ts";
import { DeviceKeysError, sameOrigin, type EpochReader, type Transport } from "./device-keys.ts";

const API = "/api/sync/v1/e2e/record";
/** a write is tried again this often when another browser's came first, or the key chain moved */
const TRIES = 6;

export type RecordWhy = "bad_form" | "not_ours" | "wont_open" | "too_large" | "busy" | "waiting";
export class RecordError extends Error {
  constructor(readonly why: RecordWhy, message: string) { super(message); this.name = "RecordError"; }
}
const no = (why: RecordWhy, message: string): never => { throw new RecordError(why, message); };

/** A version as the server keeps it and gives it. */
export type RecordRow = Readonly<{ version: number; prev: string; hash: string; generation: string; head: string; epoch: number; signer: string; sig: string; sealed: string }>;
type Seen = Pick<RecordRow, "version" | "hash">;
/** What this browser keeps of an account's record, for the `device` it was: the version it took last, and the newest one it
 *  has seen, with the hashes of those it saw before. */
export type Kept = { device: string; row: RecordRow | null; seen: Seen; past: string[] };
export interface KeptRecord {
  get(account: string): Promise<Kept | null>;
  /** `version` was seen. */
  see(account: string, device: string, version: Seen): Promise<void>;
  /** `row` was taken over, unless a newer one is by now (another tab's). */
  take(account: string, device: string, row: RecordRow): Promise<void>;
}
/** After a write: the caller has here what it wrote. */
export type Wrote = { took(): Promise<void> };
export type RecordRead = {
  /** the data of the version this browser took last; null: none yet */
  base: Uint8Array | null;
} & (
  | { usable: true; data: Uint8Array; version: number; signer: string;
      /** the version right after the one taken last, so that all that is new in it is its signer's */
      next: boolean;
      /** sealed for the epoch the key chain is at; when not, a browser writes it again, so that every current one can read it */
      current: boolean;
      /** written before this browser was one of the account's (`orOlder`) */
      old: boolean;
      /** where the key chain stood when it was written: a device added after that has none written since it came in */
      at: number;
      /** its data is taken over here */
      took(): Promise<void> }
  | { usable: false;
      /** none: the server has none, or one from before the key chain was begun anew. waiting: none since this browser came in */
      why: "none" | "waiting" }
  | { usable: false;
      /** its writer was removed since. Not to be taken: the person may be asked about what is only there */
      why: "removed";
      version: number;
      /** its data; null: it doesn't open here */
      there: Uint8Array | null }
  | { usable: false;
      /** older: it isn't after the newest version this browser has seen. Not to be taken; only to be written over */
      why: "older";
      /** its data, for a write to keep what is only there; null: this browser had that version, or its writer was removed */
      there: Uint8Array | null }
);

const HASH = /^[A-Za-z0-9_-]{43}$/, ID = /^[a-z2-7]{26}$/;
const isRow = (x: unknown): x is RecordRow => {
  const r = x as Record<string, unknown> | null;
  return typeof r === "object" && r !== null && Number.isSafeInteger(r.version) && (r.version as number) >= 1 && Number.isSafeInteger(r.epoch) && (r.epoch as number) >= 0
    && typeof r.prev === "string" && (r.version === 1 ? r.prev === "" : HASH.test(r.prev)) && typeof r.hash === "string" && HASH.test(r.hash) && typeof r.head === "string" && HASH.test(r.head)
    && typeof r.generation === "string" && typeof r.signer === "string" && ID.test(r.signer) && typeof r.sig === "string" && typeof r.sealed === "string";
};

const context = (account: string, epoch: number): WrapContext => ({
  purpose: "account-record", version: 1, account, key: { kind: "record", id: "account", generation: 1 }, recipient: { kind: "account-epoch", id: String(epoch) },
});
const aad = (account: string, generation: string, epoch: number, version: number) => utf8(ACCOUNT_RECORD_AAD + canonText({ account, generation, epoch, version }));

/** `data`, padded and sealed for one version. */
export async function sealRecord(keys: EpochKeys, generation: string, version: number, data: Uint8Array): Promise<Uint8Array> {
  const { account, n } = mintedEpoch(keys), size = RECORD_SIZES.find((s: number) => data.length + RECORD_OVERHEAD <= s);
  if (!size) return no("too_large", `the account's record holds at most ${RECORD_MAX} bytes`);
  const plain = new Uint8Array(size - RECORD_WRAP - 12 - 16), k = random(32);
  new DataView(plain.buffer).setUint32(0, data.length);
  plain.set(data, 4);
  try {
    const wrapped = await wrapKey(keys.wrap, context(account, n), k), iv = random(12);
    const key = await crypto.subtle.importKey("raw", k as BufferSource, "AES-GCM", false, ["encrypt"]);
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: iv as BufferSource, additionalData: aad(account, generation, n, version) as BufferSource }, key, plain));
    const out = new Uint8Array(size);
    out.set(wrapped); out.set(iv, RECORD_WRAP); out.set(ct, RECORD_WRAP + 12);
    return out;
  } finally { k.fill(0); plain.fill(0); }
}
/** The data of one version, or a refusal: another account's, epoch's or version's bytes don't open. */
export async function openRecord(keys: EpochKeys, generation: string, version: number, sealed: Uint8Array): Promise<Uint8Array> {
  const { account, n } = mintedEpoch(keys);
  let plain: Uint8Array;
  try {
    const k = await unwrapKey(keys.wrap, context(account, n), sealed.slice(0, RECORD_WRAP));
    try {
      const key = await crypto.subtle.importKey("raw", k as BufferSource, "AES-GCM", false, ["decrypt"]);
      plain = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: sealed.slice(RECORD_WRAP, RECORD_WRAP + 12) as BufferSource, additionalData: aad(account, generation, n, version) as BufferSource }, key, sealed.slice(RECORD_WRAP + 12) as BufferSource));
    } finally { k.fill(0); }
  } catch { return no("wont_open", "the account's record doesn't open for this account and version"); }
  const len = new DataView(plain.buffer).getUint32(0);
  if (len > plain.length - 4) return no("wont_open", "the account's record isn't whole");
  return plain.slice(4, 4 + len);
}

export class AccountRecord {
  readonly #keys: EpochReader;
  readonly #aud: string;
  readonly #kept: KeptRecord;
  readonly #t: Transport;
  /** `aud`: the site the key chain is for */
  constructor(keys: EpochReader, aud: string, kept: KeptRecord, t: Transport = sameOrigin) { this.#keys = keys; this.#aud = aud; this.#kept = kept; this.#t = t; }

  async #open(row: RecordRow): Promise<Uint8Array> {
    const keys = await this.#keys.epochKeys(row.epoch);
    if (!keys) throw new DeviceKeysError("no_epoch", "this device can't read the epoch the account's record is sealed for");
    return openRecord(keys, row.generation, row.version, unb64(row.sealed));
  }
  /** What the version taken last says. (It was checked when it was taken; and it stays this browser's own even when whoever
   *  wrote it is removed, or the chain it was written under is over.) */
  async #base(kept: RecordRow | null, view: ChainView): Promise<Uint8Array | null> {
    if (!kept) return null;
    try { return await this.#open(kept); }
    // (a key chain begun anew: this browser may have no way back to what was sealed under the one before)
    catch (e) { if (kept.generation !== view.generation) return null; throw e; }
  }

  async #row(kept: RecordRow | null): Promise<RecordRow | null> {
    const r = await this.#t("GET", kept ? `${API}?seen=${kept.hash}` : API);
    if (r.status !== 200) throw new DeviceKeysError(typeof r.json.error === "string" ? r.json.error : "server", `the account's record couldn't be read (${r.status})`, r.status);
    if (r.json.record === null) return null;
    // (still the version this browser has: said without its bytes)
    const same = r.json.record as { hash?: unknown; sealed?: unknown } | undefined;
    if (kept && same?.hash === kept.hash && same.sealed === undefined) return kept;
    if (!isRow(r.json.record)) return no("bad_form", "the answer for the account's record isn't one");
    return r.json.record;
  }

  /** Who wrote `row`, by the verified chain: current still, or removed since; anything else is refused. */
  async #writer(view: ChainView, row: RecordRow): Promise<"current" | "removed"> {
    let sealed: Uint8Array, sig: Uint8Array;
    try { sealed = unb64(row.sealed); sig = unb64(row.sig, 64); } catch { return no("bad_form", "the account's record isn't base64url"); }
    if (!RECORD_SIZES.includes(sealed.length)) no("bad_form", "the account's record has a size none has");
    const key = view.signerAt(row.head, row.signer), d = view.device(row.signer);
    if (!key || !d || !RECORD_KINDS.includes(d.kind ?? "") || view.epochAt(row.head) !== row.epoch) return no("not_ours", "the account's record isn't signed by one of its browsers");
    fleetCore();
    const msg = await accountRecordMessage({ aud: this.#aud, account: this.#keys.account, generation: row.generation, head: row.head, epoch: row.epoch, version: row.version, prev: row.prev, sealed, signer: row.signer });
    if (await accountRecordHash(msg) !== row.hash || !(await verifyStrict(key, msg, sig))) no("not_ours", "the account's record isn't signed by one of its browsers");
    return d.removed === null ? "current" : "removed";
  }

  /** What this device keeps; of one that this browser was before, nothing. */
  async #mine(): Promise<Kept | null> { const k = await this.#kept.get(this.#keys.account); return k?.device === this.#keys.device.id ? k : null; }

  async #read(o: { orOlder?: boolean }): Promise<{ read: RecordRead; view: ChainView; row: RecordRow | null; seen: Seen | null }> {
    const { account, device: { id } } = this.#keys;
    // (what is kept, then the record, then the chain: a chain read before the record might not know who wrote it)
    let mine = await this.#mine(), row = await this.#row(mine?.row ?? null);
    // (an answer that was long on its way: this browser has seen a newer version meanwhile, so it's asked for again)
    for (let i = 0; i < TRIES; i++) {
      const now = await this.#mine(), late = (now?.seen.version ?? 0) > (mine?.seen.version ?? 0) && (row?.version ?? 0) < now!.seen.version;
      mine = now;
      if (!late) break;
      row = await this.#row(mine?.row ?? null);
    }
    const view = await this.#keys.chain(true), kept = mine?.row ?? null, seen = mine?.seen ?? null, base = await this.#base(kept, view);
    if (!row) return { read: { usable: false, why: "none", base }, view, row, seen };
    // (from before the key chain was begun anew: nobody who could write it then is the account's now)
    if (row.generation !== view.generation) return { read: { usable: false, why: "none", base }, view, row, seen };
    const writer = await this.#writer(view, row);
    if (seen && (row.version < seen.version || (row.version === seen.version && row.hash !== seen.hash)))
      return { read: { usable: false, why: "older", base, there: writer === "removed" || mine!.past.includes(row.hash) ? null : await this.#open(row) }, view, row, seen };
    if (writer === "removed") return { read: { usable: false, why: "removed", version: row.version, base, there: await this.#open(row).catch((e) => { if (e instanceof RecordError || e?.code === "no_epoch") return null; throw e; }) }, view, row, seen };
    const me = view.device(id), at = view.position(row.head);
    const old = !kept && (!me || at === null || at < me.added);
    if (old && !o.orOlder) return { read: { usable: false, why: "waiting", base }, view, row, seen };
    const data = await this.#open(row), its = row;
    await this.#kept.see(account, id, its);
    return {
      read: { usable: true, data, base, version: row.version, signer: row.signer, next: !!kept && row.version === kept.version + 1 && row.prev === kept.hash, current: row.epoch === view.currentEpoch, old, at: at ?? -1, took: () => this.#kept.take(account, id, its) },
      view, row, seen,
    };
  }
  async read(o: { orOlder?: boolean } = {}): Promise<RecordRead> { return (await this.#read(o)).read; }

  /**
   * Write the record: `make` is given what is there, and answers with the data to write, or null to leave it. Another
   * browser's write that came first is read, and `make` asked again. False: left. Once the caller has here what it wrote, it
   * says so (`took`), and that is this browser's last taken: till then what it took before is, so that after a page closed in
   * between nothing of another browser's in the version written looks as if it had been taken out here. Refused while this
   * browser waits for its first version (`waiting`), unless `orOlder`.
   */
  async write(make: (r: RecordRead) => Uint8Array | null | Promise<Uint8Array | null>, o: { orOlder?: boolean } = {}): Promise<false | Wrote> {
    const { account, device } = this.#keys;
    for (let i = 0; i < TRIES; i++) {
      const { read, view, row, seen } = await this.#read(o);
      // (nothing here to write in its place: what a removed browser wrote last isn't read, and is no reason to begin anew)
      if (read.usable === false && (read.why === "waiting" || (read.why === "removed" && !read.base && !o.orOlder))) no("waiting", "this browser waits for another of yours to write the account's record");
      const data = await make(read);
      if (data === null) return false;
      // (after the one that is there, and above whatever this browser has seen)
      const version = Math.max(row?.version ?? 0, seen?.version ?? 0) + 1, prev = (row ?? seen)?.hash ?? "";
      const keys = await this.#keys.epochKeys(view.currentEpoch);
      if (!keys) throw new DeviceKeysError("no_epoch", "this device can't read the current epoch");
      const sealed = await sealRecord(keys, view.generation, version, data);
      const msg = await accountRecordMessage({ aud: this.#aud, account: this.#keys.account, generation: view.generation, head: view.head, epoch: view.currentEpoch, version, prev, sealed, signer: this.#keys.device.id });
      const next: RecordRow = { version, prev, hash: await accountRecordHash(msg), generation: view.generation, head: view.head, epoch: view.currentEpoch, signer: this.#keys.device.id, sig: b64(await this.#keys.device.sign(msg)), sealed: b64(sealed) };
      const { hash: _h, generation: _g, ...body } = next;
      const send = () => this.#t("PUT", API, body);
      // (an answer that was lost: the very same again is answered as stored)
      let r: Awaited<ReturnType<Transport>>;
      try { r = await send(); } catch { r = await send(); }
      if (r.status === 200 || r.status === 201) { await this.#kept.see(account, device.id, next); return { took: () => this.#kept.take(account, device.id, next) }; }
      if (r.status === 409 && (r.json.reason === "record_moved" || r.json.reason === "chain_fork")) continue;
      throw new DeviceKeysError(typeof r.json.error === "string" ? r.json.error : "server", `the account's record couldn't be written (${r.status}${typeof r.json.message === "string" ? `: ${r.json.message}` : ""})`, r.status);
    }
    return no("busy", "your other browsers are changing the account's record right now; it is tried again");
  }
}

// ---- the version taken last, in this origin's IndexedDB, sealed as the server has it: nothing in it can be read without
//      this browser's own keys
const DB = "sagebrush-account-record-v1", STORE = "taken", /** hashes of versions seen before */ PAST = 64;
async function inStore<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => Promise<T>): Promise<T> {
  const db = await new Promise<IDBDatabase>((ok, bad) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore(STORE); };
    r.onsuccess = () => ok(r.result); r.onerror = () => bad(r.error);
  });
  try {
    const tx = db.transaction(STORE, mode), end = new Promise<void>((ok, bad) => { tx.oncomplete = () => ok(); tx.onabort = () => bad(tx.error ?? new Error("aborted")); });
    const [v] = await Promise.all([f(tx.objectStore(STORE)), end]);
    return v;
  } finally { db.close(); }
}
const asked = <T>(r: IDBRequest<T>) => new Promise<T>((ok, bad) => { r.onsuccess = () => ok(r.result); r.onerror = () => bad(r.error); });
const isKept = (x: unknown): x is Kept => {
  const k = x as Partial<Kept> | null;
  return typeof k === "object" && k !== null && typeof k.device === "string" && (k.row === null || isRow(k.row)) && Number.isSafeInteger(k.seen?.version) && HASH.test(k.seen!.hash) && Array.isArray(k.past);
};
/** `k` once `v` was seen too; the newest one stays. */
const saw = (k: Kept | null, device: string, { version, hash }: Seen): Kept => (!k ? { device, row: null, seen: { version, hash }, past: [hash] }
  : { ...k, seen: k.seen.version < version ? { version, hash } : k.seen, past: k.past.includes(hash) ? k.past : [...k.past, hash].slice(-PAST) });
/** What is kept, changed in one go; of another device that this browser was, nothing stays. */
const change = (account: string, device: string, f: (k: Kept | null) => Kept): Promise<void> => inStore("readwrite", async (s) => {
  const had: unknown = await asked(s.get(account)), k = isKept(had) && had.device === device ? had : null, now = f(k);
  if (JSON.stringify(now) !== JSON.stringify(k)) s.put(now, account);
});
export const keptRecord: KeptRecord = {
  async get(account) {
    const v = await inStore("readonly", (s) => asked(s.get(account)));
    // (a row alone, as it was kept at first, doesn't say for which device: this browser begins without)
    if (v === undefined || isRow(v)) return null;
    // (one that can't be read is no reason to take whatever the server gives)
    if (!isKept(v)) throw new Error("This browser's copy of the account's record can't be read.");
    return v;
  },
  see: (account, device, v) => change(account, device, (k) => saw(k, device, v)),
  take: (account, device, row) => change(account, device, (k) => { const now = saw(k, device, row); return k?.row && k.row.version >= row.version ? now : { ...now, row }; }),
};
/** Forget it: this browser isn't one of the account's any more. */
export const forgetRecord = (account: string): Promise<void> => inStore("readwrite", async (s) => { s.delete(account); });
