// This device's copies of the student's pod backup keys (design: plans/pod-e2e-backup.md, Key custody; B2). Storage
// only: the offer's checks against the pinned chain, the repo.key release and its signed statement come from the fleet
// core once its `repo` op and envelope types exist; nothing here verifies or sends.
//
// - A repo key: the 32 random bytes of a project's rustic password, made by the student's first pod. Kept here per
//   (fleet, project, machine) (William, Dec 2 9:50 AM: the unit is the machine) with its binding (repo_id, key_fp), as AES-GCM ciphertext under this device's wrapping key: a
//   WebCrypto AES-GCM key made with `extractable: false` and kept as its CryptoKey in this origin's IndexedDB, one per
//   fleet. The binding is the ciphertext's associated data, so a record whose repo_id or key_fp was changed in storage
//   doesn't decrypt: the key is never released under another binding.
// - B2: a stored key is never replaced. The same key and binding again is "same"; anything else for that machine is
//   refused (the page shows it: "a machine offered a different key for this project"). Only forgetRepoKeys, with the
//   fleet's device reset, removes them.
// - N1: this origin's script can use the wrapping key, so host content must never run here (sagebrush#3539).

const DB = "sagebrush-repo-keys-v1";
const FLEET_ID = /^[a-z2-7]{25}[aeimquy4]$/;
/** A project or machine id, the core's REPO_ID_PART (chain.mjs): 1-64 of [A-Za-z0-9_-], so no "/" or "\n" can make
 *  two slots or two bindings alike. */
const PART = /^[A-Za-z0-9_-]{1,64}$/;
/** A repo id: rustic's, 64 lowercase hex characters (the chain's `repo` op, fleet.schema.json). */
const ID = /^[0-9a-f]{64}$/;
/** key_fp: a base64url SHA-256 (43 characters, the last carrying 4 bits and 2 zero pad bits). */
const FP = /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/;

export type RepoBinding = { repo_id: string; key_fp: string };
type KeyRecord = RepoBinding & { iv: Uint8Array<ArrayBuffer>; ct: Uint8Array<ArrayBuffer>; wrap: string; stored: number };
/** A fleet's wrapping key and its random id: a record names the id it was made under, so one written after a reset
 *  (forgetRepoKeys) under a key that's gone is never kept. */
type WrapRecord = { key: CryptoKey; id: string };

const req = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const done = (tx: IDBTransaction) => new Promise<void>((ok, no) => { tx.oncomplete = () => ok(); tx.onerror = () => no(tx.error); tx.onabort = () => no(tx.error ?? new Error("aborted")); });
let db: Promise<IDBDatabase> | undefined;
function open(): Promise<IDBDatabase> {
  return (db ??= new Promise((ok, no) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { for (const s of ["wrap", "keys"]) r.result.createObjectStore(s); };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  }));
}
const slot = (fleet: string, project: string, machine: string) => `${fleet}/${project}/${machine}`;
const aad = (fleet: string, project: string, machine: string, b: RepoBinding) =>
  new TextEncoder().encode(`sagebrush.repo-key.v1\n${fleet}\n${project}\n${machine}\n${b.repo_id}\n${b.key_fp}`);
function check(fleet: string, project: string, machine: string, b?: RepoBinding) {
  if (typeof fleet !== "string" || !FLEET_ID.test(fleet)) throw new Error("not a fleet id");
  if (typeof project !== "string" || !PART.test(project)) throw new Error("not a project id");
  if (typeof machine !== "string" || !PART.test(machine)) throw new Error("not a machine id");
  if (b && (typeof b.repo_id !== "string" || !ID.test(b.repo_id) || typeof b.key_fp !== "string" || !FP.test(b.key_fp))) throw new Error("not a repo binding");
}

/** This device's wrapping key for `fleet`, made (non-extractable) the first time. */
async function wrapKey(fleet: string): Promise<WrapRecord> {
  const d = await open();
  const have = (await req(d.transaction("wrap").objectStore("wrap").get(fleet))) as WrapRecord | undefined;
  if (have) return have;
  const made: WrapRecord = {
    key: await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]),
    id: [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join(""),
  };
  const tx = d.transaction("wrap", "readwrite");
  const s = tx.objectStore("wrap");
  // (another tab may have made one meanwhile: the first one stored is the one kept)
  const raced = (await req(s.get(fleet))) as WrapRecord | undefined;
  if (!raced) s.put(made, fleet);
  await done(tx);
  return raced ?? made;
}
const sameKey = (have: RepoBinding & { key: Uint8Array }, binding: RepoBinding, key: Uint8Array) =>
  have.repo_id === binding.repo_id && have.key_fp === binding.key_fp && have.key.every((x, i) => x === key[i]);

/**
 * Keep `key` (32 bytes) for (fleet, project, machine) with its binding. "stored" the first time; "same" when this device already
 * holds this very key and binding; refused (an Error "different") when it holds anything else for the machine: a stored
 * key is never replaced. The caller's bytes are not kept (it may wipe them after).
 */
export async function storeRepoKey(fleet: string, project: string, machine: string, binding: RepoBinding, key: Uint8Array): Promise<"stored" | "same"> {
  check(fleet, project, machine, binding);
  if (!(key instanceof Uint8Array) || key.length !== 32) throw new Error("a repo key is 32 bytes");
  const held = async (): Promise<"same" | null> => {
    const have = await repoKey(fleet, project, machine);
    if (!have) return null;
    const same = sameKey(have, binding, key);
    have.key.fill(0);
    if (same) return "same";
    throw new Error("different");
  };
  if (await held()) return "same";
  const w = await wrapKey(fleet);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plain = Uint8Array.from(key); // (an ArrayBuffer-backed copy for WebCrypto, wiped once encrypted)
  let ct: Uint8Array<ArrayBuffer>;
  try { ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad(fleet, project, machine, binding) }, w.key, plain)); }
  finally { plain.fill(0); }
  // (written only if, in this same transaction, the slot is still empty and the fleet's wrapping key is still the one
  //  it was encrypted under: a reset meanwhile refuses the store, and nothing unreadable is kept)
  const d = await open();
  const tx = d.transaction(["wrap", "keys"], "readwrite");
  const s = tx.objectStore("keys");
  const [occupied, current] = await Promise.all([req(s.get(slot(fleet, project, machine))), req(tx.objectStore("wrap").get(fleet)) as Promise<WrapRecord | undefined>]);
  const reset = () => new Error("this device's keys were reset meanwhile: store it again");
  // (the reset check first: a slot refilled after a reset, by another call or tab, must not answer for this store)
  if (current?.id !== w.id) { tx.abort(); throw reset(); }
  if (occupied) {
    tx.abort();
    // (stored meanwhile: decided from the record this transaction read, under the wrapping key it checked, never from a
    //  later read a reset and refill may have changed; a record under another wrapping key is a reset's leftover)
    const r = occupied as KeyRecord;
    if (r.wrap !== w.id) throw reset();
    const have = await openRecord(fleet, project, machine, r, w);
    const same = sameKey(have, binding, key);
    have.key.fill(0);
    // (and a reset after that transaction, refilled or not, is still this call's reset: the wrapping key and the record
    //  must be the very ones it read)
    const t2 = d.transaction(["wrap", "keys"]);
    const [now, nowWrap] = await Promise.all([req(t2.objectStore("keys").get(slot(fleet, project, machine))) as Promise<KeyRecord | undefined>, req(t2.objectStore("wrap").get(fleet)) as Promise<WrapRecord | undefined>]);
    if (nowWrap?.id !== w.id || !now || now.wrap !== r.wrap || !now.iv.every((x, i) => x === r.iv[i])) throw reset();
    if (same) return "same";
    throw new Error("different");
  }
  s.put({ repo_id: binding.repo_id, key_fp: binding.key_fp, iv, ct, wrap: w.id, stored: Date.now() } satisfies KeyRecord, slot(fleet, project, machine));
  await done(tx);
  return "stored";
}

/** The binding this device holds for (fleet, project, machine), without the key; null if none. */
export async function repoBinding(fleet: string, project: string, machine: string): Promise<RepoBinding | null> {
  check(fleet, project, machine);
  const r = (await req((await open()).transaction("keys").objectStore("keys").get(slot(fleet, project, machine)))) as KeyRecord | undefined;
  return r ? { repo_id: r.repo_id, key_fp: r.key_fp } : null;
}

/**
 * The key and binding this device holds for (fleet, project, machine), decrypted; null if none. A record that doesn't decrypt
 * under its own binding (changed in storage) is an Error, never a key. The caller wipes `key` after use.
 */
export async function repoKey(fleet: string, project: string, machine: string): Promise<(RepoBinding & { key: Uint8Array }) | null> {
  check(fleet, project, machine);
  const d = await open();
  const r = (await req(d.transaction("keys").objectStore("keys").get(slot(fleet, project, machine)))) as KeyRecord | undefined;
  if (!r) return null;
  const w = (await req(d.transaction("wrap").objectStore("wrap").get(fleet))) as WrapRecord | undefined;
  if (!w || w.id !== r.wrap) throw new Error("this device's wrapping key is gone");
  return openRecord(fleet, project, machine, r, w);
}

async function openRecord(fleet: string, project: string, machine: string, r: KeyRecord, w: WrapRecord): Promise<RepoBinding & { key: Uint8Array }> {
  let key: Uint8Array;
  try {
    key = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: r.iv, additionalData: aad(fleet, project, machine, r) }, w.key, r.ct));
  } catch { throw new Error("a stored repo key doesn't open under its binding"); }
  return { repo_id: r.repo_id, key_fp: r.key_fp, key };
}

/** Remove every repo key and the wrapping key for `fleet` (with resetDevice: the device becomes a new device). */
export async function forgetRepoKeys(fleet: string): Promise<void> {
  if (typeof fleet !== "string" || !FLEET_ID.test(fleet)) throw new Error("not a fleet id");
  const d = await open();
  const tx = d.transaction(["wrap", "keys"], "readwrite");
  tx.objectStore("wrap").delete(fleet);
  const keys = tx.objectStore("keys");
  for (const k of (await req(keys.getAllKeys())) as string[]) if (k.startsWith(fleet + "/")) keys.delete(k);
  await done(tx);
}
