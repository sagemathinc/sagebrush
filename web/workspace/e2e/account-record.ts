// The account's own record, on a device of the account (account-record.mjs has its form and the signed bytes): read,
// checked and opened; written again as the next version; and the last version this browser took kept, still sealed.
//
// What a browser takes, whatever the server says:
//   - only a version signed by a browser or an app of the account, by this browser's own verified key chain: one that was
//     the account's at the point of the chain the version names, and still is. The last version of a browser removed since
//     isn't read: what counts is the last one kept here before it;
//   - none older than the one it took last, nor another of the same version;
//   - none written before this browser was one of the account's: the browser that let it in writes one right after, and
//     until then this one waits. So a new browser isn't started on an old version. (After a recovery there may be nobody to
//     write one: `orOlder` takes it all the same, and the caller says that it may be old.)
// Each of these is a RecordError, or `usable: false` with why. None of them ever means "the record is empty".
//
// The version kept is the one whose data the caller has taken over (`took`), so that next time it can tell what changed
// there from what changed here, also when its page closed in the middle.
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

export type RecordWhy = "older" | "another" | "bad_form" | "not_ours" | "wont_open" | "too_large" | "busy" | "waiting";
export class RecordError extends Error {
  constructor(readonly why: RecordWhy, message: string) { super(message); this.name = "RecordError"; }
}
const no = (why: RecordWhy, message: string): never => { throw new RecordError(why, message); };

/** A version as the server keeps it and gives it. */
export type RecordRow = Readonly<{ version: number; prev: string; hash: string; generation: string; head: string; epoch: number; signer: string; sig: string; sealed: string }>;
/** The version this browser took last, per account. */
export interface KeptRecord {
  get(account: string): Promise<RecordRow | null>;
  /** Keep `row`, unless a newer one is kept by now (another tab's). */
  put(account: string, row: RecordRow): Promise<void>;
}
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
      /** none: the server has none, or one from before the key chain was begun anew. removed: its writer was removed since. waiting: none since this browser came in */
      why: "none" | "removed" | "waiting" }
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

  async #read(o: { orOlder?: boolean }): Promise<{ read: RecordRead; view: ChainView; row: RecordRow | null; kept: RecordRow | null }> {
    // (what is kept, then the record, then the chain: a chain read before the record might not know who wrote it)
    const kept = await this.#kept.get(this.#keys.account), row = await this.#row(kept), view = await this.#keys.chain(true), base = await this.#base(kept, view);
    if (!row) return { read: { usable: false, why: "none", base }, view, row, kept };
    if (kept && row.version < kept.version) no("older", "the server gave an older version of the account's record than this browser has seen");
    if (kept && row.version === kept.version && row.hash !== kept.hash) no("another", "the server gave another version of the account's record than this browser has seen");
    // (from before the key chain was begun anew: nobody who could write it then is the account's now)
    if (row.generation !== view.generation) return { read: { usable: false, why: "none", base }, view, row, kept };
    const writer = await this.#writer(view, row);
    if (writer === "removed") return { read: { usable: false, why: "removed", base }, view, row, kept };
    const me = view.device(this.#keys.device.id), at = view.position(row.head);
    const old = !kept && (!me || at === null || at < me.added);
    if (old && !o.orOlder) return { read: { usable: false, why: "waiting", base }, view, row, kept };
    const data = await this.#open(row);
    return {
      read: { usable: true, data, base, version: row.version, signer: row.signer, next: !!kept && row.version === kept.version + 1 && row.prev === kept.hash, current: row.epoch === view.currentEpoch, old, at: at ?? -1, took: () => this.#kept.put(this.#keys.account, row) },
      view, row, kept,
    };
  }
  async read(o: { orOlder?: boolean } = {}): Promise<RecordRead> { return (await this.#read(o)).read; }

  /**
   * Write the record: `make` is given what is there, and answers with the data to write, or null to leave it. Another
   * browser's write that came first is read, and `make` asked again. What was written is this browser's last taken. Refused
   * while this browser waits for its first version (`waiting`), unless `orOlder`.
   */
  async write(make: (r: RecordRead) => Uint8Array | null | Promise<Uint8Array | null>, o: { orOlder?: boolean } = {}): Promise<boolean> {
    for (let i = 0; i < TRIES; i++) {
      const { read, view, row, kept } = await this.#read(o);
      // (nothing here to write in its place: what a removed browser wrote last isn't read, and is no reason to begin anew)
      if (read.usable === false && (read.why === "waiting" || (read.why === "removed" && !read.base && !o.orOlder))) no("waiting", "this browser waits for another of yours to write the account's record");
      const data = await make(read);
      if (data === null) return false;
      const before = row ?? kept, version = (before?.version ?? 0) + 1, prev = before?.hash ?? "";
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
      if (r.status === 200 || r.status === 201) { await this.#kept.put(this.#keys.account, next); return true; }
      if (r.status === 409 && (r.json.reason === "record_moved" || r.json.reason === "chain_fork")) continue;
      throw new DeviceKeysError(typeof r.json.error === "string" ? r.json.error : "server", `the account's record couldn't be written (${r.status}${typeof r.json.message === "string" ? `: ${r.json.message}` : ""})`, r.status);
    }
    return no("busy", "your other browsers are changing the account's record right now; it is tried again");
  }
}

// ---- the version taken last, in this origin's IndexedDB, sealed as the server has it: nothing in it can be read without
//      this browser's own keys
const DB = "sagebrush-account-record-v1", STORE = "taken";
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
export const keptRecord: KeptRecord = {
  async get(account) {
    const v = await inStore("readonly", (s) => asked(s.get(account)));
    if (v === undefined) return null;
    // (one that can't be read is no reason to take whatever the server gives)
    if (!isRow(v)) throw new Error("This browser's copy of the account's record can't be read.");
    return v;
  },
  put: (account, row) => inStore("readwrite", async (s) => { const had = (await asked(s.get(account))) as RecordRow | undefined; if (!had || had.version < row.version) s.put(row, account); }),
};
/** Forget it: this browser isn't one of the account's any more. */
export const forgetRecord = (account: string): Promise<void> => inStore("readwrite", async (s) => { s.delete(account); });
