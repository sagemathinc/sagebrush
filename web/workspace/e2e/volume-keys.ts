// This device's keys of storage volumes, over the sync server: volume-wrap.ts's opening and storing, with the epoch
// taken from this device's own verified key chain (device-keys.ts), read afresh each time, and the first key seen kept in
// this browser (volume-seen.ts). The Cloud drive's interfaces, §7.
//
// - Which epoch is current is never the server's word: it is what the chain's signatures say, under this device's pin.
// - Opening writes nothing to the server. A key sealed only for an epoch that is over is `current: false`: the caller
//   stores it again, which needs a sign-in confirmed recently, so it is the caller's moment to choose.
// - Every failure throws. None of them means "this volume is empty".
import { behindOf, type Behind, DeviceKeysError, sameOrigin, type DeviceKeys, type EpochReader, type Transport } from "./device-keys.ts";
import { VOLUME_KEY, openVolumeKey, storeVolumeKey, volumeKeyCommitment, volumeKeyPut, VolumeKeyError, type FirstSeen, type VolumeKeyRow, type VolumeKeyServer } from "./volume-wrap.ts";
import { firstSeen } from "./volume-seen.ts";
import type { EpochKeys } from "./keys.ts";
import { EPOCH_ID, HOST_VOLUME_ID, KEYED_VOLUME_ID, VOLUME_ID, VOLUME_KEY_GENERATION, keyNumberOf } from "./volume-key.mjs";

const API = "/api/sync/v1/e2e/volume-key";
/** reads of the chain before giving up on one that keeps moving */
const TRIES = 3;

/** The chain moved between this device's read of it and the server's check: read it again. */
class Moved extends Error {}
const MOVED = new Set<unknown>(["epoch_over", "chain_fork"]);

const failed = (r: { status: number; json: Record<string, unknown> }, what: string): never => {
  throw new DeviceKeysError(typeof r.json.error === "string" ? r.json.error : "server", `${what} (${r.status}${typeof r.json.message === "string" ? `: ${r.json.message}` : ""})`);
};
const isRow = (r: unknown): r is VolumeKeyRow => {
  const x = r as Record<string, unknown> | null;
  return typeof x === "object" && x !== null && typeof x.key_gen === "number" && typeof x.alg === "number" && [x.recipient_kind, x.recipient_id, x.commitment, x.sealed].every((s) => typeof s === "string");
};

/** The epochs that the volume's key `number` is sealed for. */
const epochsOf = (rows: readonly VolumeKeyRow[], number: number): number[] =>
  rows.filter((r) => r.key_gen === number && r.recipient_kind === "account-epoch" && EPOCH_ID.test(r.recipient_id)).map((r) => Number(r.recipient_id));

/** The number of the last key stored for the volume, by the server's word: what it is sealed for is checked as it's opened. */
const last = (rows: readonly VolumeKeyRow[]): number => rows.reduce((n, r) => Math.max(n, r.key_gen), VOLUME_KEY_GENERATION);

/** Runs `f` with only so long for it: then this fails, and `over` says to what is still under way that nobody waits for it. */
export type Limit = <T>(f: (over: () => boolean, ms: number) => Promise<T>) => Promise<T>;
export const unlimited: Limit = (f) => f(() => false, Infinity);
/** …as long as `left` says as it begins; `gone`: it wasn't enough. */
const limited = (left: () => number, gone = () => {}): Limit => async (f) => {
  const ms = left(), late = () => new DeviceKeysError("server", "it didn't answer in time");
  if (ms <= 0) throw late();
  let timer: ReturnType<typeof setTimeout> | undefined, over = false;
  try {
    return await Promise.race([f(() => over, ms), new Promise<never>((_, no) => { timer = setTimeout(() => { over = true; gone(); no(late()); }, ms); })]);
  } finally { clearTimeout(timer); }
};
/** `t` and `keys` under it. An answer that comes later is nobody's any more. */
const within = (limit: Limit, keys: EpochReader, t: Transport): [EpochReader, Transport] => {
  const by: Transport = (method, path, body, ms) => limit((_, most) => t(method, path, body, Math.min(most, ms ?? Infinity)));
  return [{ account: keys.account, device: { id: keys.device.id, sign: (b) => limit(() => keys.device.sign(b)) }, heldSince: keys.heldSince, chain: (refresh) => limit(() => keys.chain(refresh, by)), chainAsPinned: () => limit(() => keys.chainAsPinned()), epochKeys: (n) => limit(() => keys.epochKeys(n)) }, by];
};

export class VolumeKeys {
  readonly #keys: EpochReader;
  readonly #seen: FirstSeen;
  readonly #server: VolumeKeyServer;
  readonly #kind: RegExp;

  /** `kind`: whose keys these are, those of volumes the person's browsers write to (VOLUME_ID) or of hosts' copies
   *  (HOST_VOLUME_ID). Which volume is asked for is often the server's word, so one of the other kind is refused.
   *  `limit`: for each reading and writing of this browser's own record of the keys, which another tab can hold. */
  constructor(keys: EpochReader, t: Transport = sameOrigin, kind: RegExp = VOLUME_ID, limit: Limit = unlimited) {
    this.#keys = keys;
    this.#kind = kind;
    const seen = firstSeen(keys.account);
    this.#seen = {
      get: (vid, number) => limit(() => seen.get(vid, number)),
      keep: (vid, commitment, number) => limit((over) => seen.keep(vid, commitment, number, () => !over())),
      replace: (vid, was, commitment, number) => limit((over) => seen.replace!(vid, was, commitment, number, () => !over())),
    };
    this.#server = {
      put: async (vid, body) => {
        const r = await t("PUT", `${API}/${vid}`, body);
        if (r.status === 200 || r.status === 201) return "stored";
        if (r.status === 409 && (r.json.reason === "key_exists" || r.json.reason === "commit_mismatch")) return "exists";
        if (r.status === 409 && MOVED.has(r.json.reason)) throw new Moved();
        return failed(r, "this volume's key couldn't be stored");
      },
      async rows(vid) {
        const r = await t("GET", `${API}/${vid}`);
        if (r.status !== 200) failed(r, "this volume's key couldn't be read");
        const { vid: of, keys: rows } = r.json;
        if (of !== vid || !Array.isArray(rows) || !rows.every(isRow)) throw new DeviceKeysError("server", "the answer for this volume's key isn't one");
        return rows;
      },
    };
  }

  /**
   * The volume's key `number` (the last one stored when that isn't said), and its commitment, `print`. `sealed`: the row it came out of, as the server gave it. `current`: it is sealed for the
   * current epoch; when not, `store(vid, mk, number)` seals it so, and until a device does, one that has never opened this
   * volume can't. The caller clears `mk` when done.
   */
  async open(vid: string, one?: number): Promise<{ mk: Uint8Array; current: boolean; number: number; print: string; sealed: string }> {
    this.#own(vid);
    return this.#onChain(async (currentEpoch, generation) => {
      const rows = await this.#server.rows(vid), number = one ?? last(rows);
      // (the newest epoch it is sealed for: this device may have been away for several)
      const sealed = epochsOf(rows, number);
      const epoch = sealed.length ? Math.max(...sealed) : currentEpoch;
      if (epoch > currentEpoch) throw new Moved();
      const keys = await this.#keys.epochKeys(epoch);
      if (!keys) {
        if (epoch === currentEpoch) throw new DeviceKeysError("no_epoch", "this device can't read the current epoch");
        throw new VolumeKeyError("no_row_for_epoch", "This volume isn't sealed for an epoch this device can read. A device that has opened it before must do that.");
      }
      const mk = await openVolumeKey({ keys, currentEpoch, vid, rows, number, seen: this.#seenOn(currentEpoch, generation), heldSince: this.#keys.heldSince });
      return { mk, current: epoch === currentEpoch, number, print: rows.find((r) => r.key_gen === number)!.commitment, sealed: rows.find((r) => r.key_gen === number && r.recipient_kind === "account-epoch" && r.recipient_id === String(epoch))!.sealed };
    });
  }

  /** The number of the key that what is written now is to be under, by the chain read afresh. */
  async needed(): Promise<number> { return keyNumberOf((await this.#keys.chain(true)).currentEpoch); }

  /**
   * The volume's key `number`, the current epoch's (`needed`), made and stored if no device has yet. The keys before it are to be
   * sealed for that epoch first (`sealAgain`): once it is stored, nothing says of them that they aren't. So where the epoch ends
   * meanwhile it is null, and none is stored: whoever asked begins again. A stored one that doesn't open is an error, and no
   * other is made in its place: the next epoch's is. `fresh_auth_required` as with `store`.
   */
  async make(vid: string, number: number): Promise<{ mk: Uint8Array; number: number; print: string } | null> {
    this.#own(vid);
    if ((await this.needed()) !== number) return null;
    const made = crypto.getRandomValues(new Uint8Array(VOLUME_KEY));
    try {
      const there = (await this.#server.rows(vid)).some((r) => r.key_gen === number);
      const mk = there ? (await this.open(vid, number)).mk : await this.store(vid, made, number);
      if ((await this.needed()) === number) return { mk, number, print: await volumeKeyCommitment(this.#keys.account, vid, mk, number) };
      mk.fill(0);
      return null;
    } catch (e) {
      if ((await this.needed().catch(() => number)) === number) throw e;
      return null;
    } finally { made.fill(0); }
  }

  /** The numbers of the volume's stored keys, the last first. */
  async numbers(vid: string): Promise<number[]> {
    this.#own(vid);
    return [...new Set((await this.#server.rows(vid)).map((r) => r.key_gen))].sort((a, b) => b - a);
  }

  /** The numbers of those that aren't stored for that epoch, by the server's word. */
  async behind(vid: string, epoch: number): Promise<number[]> {
    this.#own(vid);
    const rows = await this.#server.rows(vid);
    return [...new Set(rows.map((r) => r.key_gen))].filter((n) => !epochsOf(rows, n).includes(epoch));
  }

  /**
   * Whether the older keys that a volume names, in a snapshot opened with its key `under`, are those this browser has seen,
   * where it has seen any: throws if one isn't. Where `under` is the key that the account's chain asks for now, the volume is
   * right and this browser was given another key once: `earlier_other`, whose `accept` takes the volume's. Before that,
   * whoever asks forgets what was agreed under the other one (VolumeSync.beginAnew).
   */
  async known(vid: string, older: readonly { number: number; print: string }[], under: number): Promise<void> {
    this.#own(vid);
    const others: { number: number; print: string; first: string }[] = [];
    for (const { number, print } of older) {
      const first = await this.#seen.get(vid, number);
      if (first !== null && first !== print) others.push({ number, print, first });
    }
    if (!others.length) return;
    if (others.some((o) => o.number >= under) || under !== (await this.needed())) throw new VolumeKeyError("other_commitment", "An earlier key of this volume isn't the one this device saw first.");
    throw Object.assign(new VolumeKeyError("earlier_other", "This browser had another key for My files than the account's other browsers. Reload this page"), {
      accept: async () => { for (const o of others) await this.#seen.replace!(vid, o.first, o.print, o.number); },
    });
  }

  /**
   * The key of a volume that `open` refuses here with `older_epoch_unseen`: a removal wasn't finished, and this browser never
   * opened the volume. Whoever was removed has that epoch's keys too, so what is found with this key may be theirs: it is for
   * looking and copying, by the person's word, and never for writing. Nothing is kept as seen, so `open` goes on refusing until
   * a browser that has opened the volume finishes the removal. `finished` (the error's code): one has; `open` it.
   */
  async openOlder(vid: string, one?: number): Promise<{ mk: Uint8Array; number: number; print: string }> {
    this.#own(vid);
    return this.#onChain(async (currentEpoch) => {
      const rows = await this.#server.rows(vid), number = one ?? last(rows);
      const sealed = epochsOf(rows, number);
      const epoch = sealed.length ? Math.max(...sealed) : NaN;
      if (epoch > currentEpoch) throw new Moved();
      if (epoch === currentEpoch) throw new DeviceKeysError("finished", "this volume is sealed for the current epoch");
      const keys = Number.isNaN(epoch) ? null : await this.#keys.epochKeys(epoch);
      if (!keys) throw new VolumeKeyError("no_row_for_epoch", "This volume isn't sealed for an epoch this device can read.");
      // (by that key's rows alone: a later one's are of epochs after the one it is opened for)
      const mk = await openVolumeKey({ keys, currentEpoch: epoch, vid, rows: rows.filter((r) => r.key_gen === number), number, seen: { get: (v, n) => this.#seen.get(v, n), keep: async (_, commitment) => commitment } });
      return { mk, number, print: rows.find((r) => r.key_gen === number)!.commitment };
    });
  }

  /**
   * Store `mk` for the current epoch: at the volume's creation, before anything is written to it, and again when `open`
   * says it isn't current. Answers with the volume's key as stored, which is another device's if that one was first: only
   * that key may be written with. `fresh_auth_required` (the error's code): sign in again first.
   */
  async store(vid: string, mk: Uint8Array, number = VOLUME_KEY_GENERATION): Promise<Uint8Array> {
    this.#own(vid);
    // (copied before anything is awaited: a caller that clears its key meanwhile would have a key of zeros stored, for good. Not
    // slice(): a Node Buffer's shares its memory)
    if (!(mk instanceof Uint8Array)) throw new VolumeKeyError("bad_input", "a volume key is a Uint8Array");
    const own = new Uint8Array(mk);
    // (once a PUT went out, this device had seen no other key for the volume)
    let sent = false;
    const server: VolumeKeyServer = { put: (v, body) => { sent = true; return this.#server.put(v, body); }, rows: (v) => this.#server.rows(v) };
    try {
      return await this.#onChain(async (epoch, chainGeneration) => {
        const keys = await this.#keys.epochKeys(epoch);
        if (!keys) throw new DeviceKeysError("no_epoch", "this device can't read the current epoch");
        const seen = this.#seenOn(epoch, chainGeneration);
        try {
          return await storeVolumeKey({ keys, vid, mk: own, number, seen, chainGeneration, signer: this.#keys.device, server });
        } catch (e) {
          // (another key was stored first, and opened in this browser, between two tries: that one is the volume's)
          if (!sent || !(e instanceof VolumeKeyError) || e.why !== "other_commitment") throw e;
          return openVolumeKey({ keys, currentEpoch: epoch, vid, rows: await server.rows(vid), number, seen });
        }
      });
    } finally { own.fill(0); }
  }

  #own(vid: string) { if (typeof vid !== "string" || !this.#kind.test(vid)) throw new VolumeKeyError("bad_input", "not the name of such a volume"); }

  /**
   * The first keys seen, for an answer that began under this chain. Keeping one is the last step before a key is given
   * back, so the chain is read afresh there: were the epoch over by then, a key of it would be taken as the current
   * epoch's, and kept by a browser that may not take it. Then the stored pin, which another tab may have moved while that
   * read's answer was on its way; and once more after the write, for what is said of the key. (The pin is in another
   * database, so no transaction holds both: an epoch that ends within the write ends after the key was accepted.)
   */
  #seenOn(epoch: number, generation: string): FirstSeen {
    return {
      get: (vid, number) => this.#seen.get(vid, number),
      keep: async (vid, commitment, number) => {
        const over = async () => { const c = await this.#keys.chainAsPinned(); return !c || c.currentEpoch !== epoch || c.generation !== generation; };
        if (await this.#moved(epoch, generation) || await over()) throw new Moved();
        const kept = await this.#seen.keep(vid, commitment, number);
        if (await over()) throw new Moved();
        return kept;
      },
    };
  }

  /** Whether the chain, read afresh, is at another epoch or generation. */
  async #moved(epoch: number, generation: string): Promise<boolean> {
    const c = await this.#keys.chain(true);
    return c.currentEpoch !== epoch || c.generation !== generation;
  }
  /** `f` under the chain read afresh, and once more if the chain moved under it: an answer that no longer fits what `f`
   *  began with (a wrapper of the next epoch, rows this epoch's keys don't open) fails in as many ways as there are
   *  checks, so after any failure the chain is asked, not the error. */
  async #onChain<T>(f: (currentEpoch: number, generation: string) => Promise<T>): Promise<T> {
    for (let i = 0; i < TRIES; i++) {
      const c = await this.#keys.chain(true);
      try { return await f(c.currentEpoch, c.generation); } catch (e) {
        if (e instanceof Moved) continue;
        // (a chain that can't be read now says nothing: the failure is the answer)
        if (!(await this.#moved(c.currentEpoch, c.generation).catch(() => false))) throw e;
      }
    }
    throw new DeviceKeysError("stale", "the key chain kept changing; try again");
  }
}

const codeOf = (e: unknown) => (e as { code?: unknown } | null)?.code, whyOf = (e: unknown) => (e as { why?: unknown } | null)?.why;
export const wantsSignIn = (e: unknown) => codeOf(e) === "sign_in" || codeOf(e) === "fresh_auth_required";
/** a volume deleted meanwhile; and one whose key no browser can open */
const GONE = new Set<unknown>(["deleted", "missing"]), NEVER = new Set<unknown>(["wont_open", "wrong_key"]);

/** `key_gen`: the number of the volume's last key, which `epoch` is of; none said: it has its first alone. `unsealed`: those of
 *  its keys that aren't sealed for the epoch there is; an earlier server doesn't say. */
type Listed = { vid: string; epoch: number; key_gen?: number; unsealed?: number[] };
/** The account's volumes with a key in its chain, and the newest epoch each is sealed for, by the server's word: one that
 *  leaves a volume out only keeps it from being sealed again. */
async function sealedVolumes(t: Transport): Promise<Listed[]> {
  const r = await t("GET", API);
  // (a site without storage volumes)
  if (r.status === 404) return [];
  if (r.status !== 200 || !Array.isArray(r.json.volumes)) return failed(r, "the volumes' keys couldn't be listed");
  return (r.json.volumes as Listed[]).filter((v) => typeof v?.vid === "string" && KEYED_VOLUME_ID.test(v.vid) && Number.isSafeInteger(v.epoch));
}

/** The keys of whichever kind of volume `vid` is. */
const keysOf = (keys: EpochReader, t: Transport, limit?: Limit) => { const own = new VolumeKeys(keys, t, VOLUME_ID, limit), hosts = new VolumeKeys(keys, t, HOST_VOLUME_ID, limit); return (vid: string) => (HOST_VOLUME_ID.test(vid) ? hosts : own); };

/** Whether a volume didn't open because a removal wasn't finished: a browser that has opened it before must do that. */
export const waitsForRemoval = (e: unknown): boolean => e instanceof VolumeKeyError && (e.why === "older_epoch_unseen" || e.why === "no_row_for_epoch");

/** Every key of every one of the account's volumes opened once (a recovery, before it changes anything): this browser knows them
 *  from then on. Throws if one doesn't open, but for one that no browser can open, where another does, and for a host's copy that
 *  waits for a removal: that one is said by itself.
 *  `leave`: nor for another that does (the person was told that it opens to look and copy only, until a browser that has opened
 *  it finishes that). */
export async function openAll(keys: EpochReader, t: Transport = sameOrigin, leave = false): Promise<void> {
  const volumes = keysOf(keys, t);
  for (const { vid, key_gen = VOLUME_KEY_GENERATION } of await sealedVolumes(t)) {
    const its = volumes(vid);
    if (key_gen > VOLUME_KEY_GENERATION && !HOST_VOLUME_ID.test(vid)) { await meet(its, vid, undefined, leave); continue; }
    try { (await its.open(vid)).mk.fill(0); } catch (e) { if (!(leave || HOST_VOLUME_ID.test(vid)) || !waitsForRemoval(e)) throw e; }
  }
}
/** Each stored key of the volume opened, the last first, where it is `wanted`. One that no browser can open is passed over, if
 *  another is there; what can't be read now is an error, and so is one that waits for a removal, unless `leave`. */
async function meet(its: VolumeKeys, vid: string, wanted: (n: number) => Promise<boolean> = async () => true, leave = true): Promise<void> {
  let never: unknown = null, some = false;
  for (const n of await its.numbers(vid)) try { if (await wanted(n)) (await its.open(vid, n)).mk.fill(0); some = true; } catch (e) {
    if (NEVER.has(whyOf(e))) { never ??= e; continue; }
    if (!waitsForRemoval(e)) throw e;
    // (sealed for an epoch that is over, and not seen here: is it one that nobody can open?)
    const dead = !leave && (await its.openOlder(vid, n).then((o) => { o.mk.fill(0); return false; }, (x) => NEVER.has(whyOf(x))));
    if (dead) never ??= e;
    else if (leave) some = true; else throw e;
  }
  if (!some && never) throw never;
}

/**
 * A browser, or another device, removed: the one way for the page to do it. The volumes' keys go with the entry, each opened right
 * before it (`sealedForNext`, in DeviceKeys.removeDevice): once the epoch is over, a key never seen here may be the removed one's
 * own. Where one can't go with it now, nothing is changed (`keys_left`), but `anyway`; `sealAgain` says then what is left.
 */
export async function removeBrowser(keys: Pick<DeviceKeys, "removeDevice">, id: string, o: { anyway?: boolean; tell?: boolean } = {}): Promise<void> {
  await keys.removeDevice(id, o);
}

/** Whether each new epoch gives the person's own volumes a new key, for what is saved from then on. Off: they keep the one they
 *  have, sealed for each epoch. (On at a site once, its server can go back to a version from before later keys only with this
 *  off again AND no volume's HEAD naming a key (`key_gen`). Else only forward: that version would commit without the number.)
 *  By which a key is found: the one HEAD is under, and any after it, by the rows stored for the account, which each epoch seals
 *  again (`sealAgain`), key 1's too for as long as HEAD is under it; those before it by the list in the volume that the newest
 *  snapshot names (cloud-core.ts Repo.turn). What is written goes by the chain's number alone (`needed`), never by HEAD's.
 *  Before it goes on:
 *  - only a snapshot that the store no longer has ends the walk back that makes the list. One that comes damaged stops the turn,
 *    and nothing goes up until it is read whole. One that stays damaged needs a person's word: that question has to be there.
 *  - at "Remove", the page says that it is My files whose later saves the removed browser can't read: the folders saved from
 *    computers keep the key they have.
 *  - never at a self-hosted site: one that is put back from an older copy stands at an earlier epoch, and gives the same
 *    numbers to other keys, which every browser that saw the first ones refuses. */
export const TURNS = { on: false };

/** A volume's key as it goes with the entry that begins the epoch it is sealed for. */
export type CarriedKey = { vid: string } & Awaited<ReturnType<typeof volumeKeyPut>>;
/** as many as the server takes with one entry; how many are opened at a time; and how long that may keep a removal waiting, whatever
 *  is still open then: twice as long at the next try where it wasn't enough, up to eight times. A try to finish one waits as long for
 *  any one answer. */
export const CARRIED = { most: 256, atOnce: 8, ms: 15_000 };
/** before what failed is asked once more, in ms */
const AGAIN = 300;
/** The volumes' keys, sealed for the epoch that `to.keys` is of, which an entry about to be sent begins. `left`: the volumes whose key
 *  should go with it and can't now (it didn't come, or not in time), `over` those past the most that go with one entry: sent without
 *  one, that volume could be written by this browser alone until it finished. `never`: those that no new browser could write as it is (one this
 *  browser never opened, which waits for another; one whose key doesn't open): the entry changes nothing for them. `error`: the last
 *  reason. Throws if the volumes can't be listed. `once`: waits no longer than the first time (what doesn't come is
 *  left behind by the person's word). A volume's keys go all together or not at all: one that fails holds the others of it back. */
export async function sealedForNext(keys: EpochReader, t: Transport, to: { keys: EpochKeys; chainGeneration: string; signer: DeviceKeys["device"] }, once = false): Promise<{ keys: CarriedKey[]; left: string[]; over: string[]; never: string[]; error?: unknown }> {
  const out: CarriedKey[] = [], never: string[] = [], ms = CARRIED.ms * (once ? 1 : slow), until = Date.now() + ms, left = () => until - Date.now(), limit = limited(left);
  const [reader, by] = within(limit, keys, t), volumes = keysOf(reader, by, limit), seen = firstSeen(keys.account);
  // (one that got no answer is asked once more, while there is time)
  const twice = async <T>(f: () => Promise<T>): Promise<T> => {
    try { return await f(); } catch (e) {
      if (left() <= AGAIN || wantsSignIn(e) || waitsForRemoval(e) || NEVER.has(whyOf(e)) || GONE.has(codeOf(e))) throw e;
      await new Promise((r) => setTimeout(r, AGAIN));
      return f();
    }
  };
  const over: string[] = [];
  let every: string[] | null = null, error: unknown;
  const all = async () => {
    // (My files' own first, so that neither bound is ever met by a computer's folders before it)
    const known = (every = (await twice(() => sealedVolumes(by))).map((v) => v.vid)), hosts = (vid: string) => HOST_VOLUME_ID.test(vid);
    const next = [...known.filter((vid) => !hosts(vid)), ...known.filter(hosts)];
    over.push(...next.splice(CARRIED.most));
    await Promise.all(Array.from({ length: CARRIED.atOnce }, async () => {
      for (let vid: string | undefined; left() > 0 && (vid = next.shift()); ) {
        const its: CarriedKey[] = [], of = vid, by = volumes(of);
        let whole = true, gone = false, shut = false;
        // (one that never opens here holds none of the others back: `waiting` finds it by itself. After any other failure they are
        //  opened all the same: this browser knows them from then on, and can seal them after it)
        const no = (e: unknown) => {
          if (GONE.has(codeOf(e))) gone = true;
          else if (waitsForRemoval(e) || NEVER.has(whyOf(e))) shut = true;
          else { whole = false; error = e; }
        };
        for (const n of hosts(of) ? [undefined] : await twice(() => by.numbers(of)).catch((e) => { no(e); return []; })) try {
          const { mk, number } = await twice(() => by.open(of, n));
          try { its.push({ vid: of, ...(await volumeKeyPut({ ...to, vid: of, mk, number, seen })) }); } finally { mk.fill(0); }
        } catch (e) { no(e); }
        // (deleted meanwhile: nothing to seal)
        if (gone) every = every!.filter((x) => x !== of);
        else if (!whole) continue;
        else if (!its.length) { if (shut) never.push(of); }
        // (all that open here or none: at once, so that no copy taken meanwhile has only some)
        else if (out.length + its.length <= CARRIED.most) out.push(...its); else over.push(of);
      }
    }));
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  let late = false;
  try { await Promise.race([all(), new Promise<void>((ok) => { timer = setTimeout(() => { late = true; ok(); }, ms); })]); } catch (e) { error = e; } finally { clearTimeout(timer); }
  if (!once) slow = late || left() <= 0 ? Math.min(8, slow * 2) : 1;
  if (!every) throw error ?? new DeviceKeysError("server", "it didn't answer in time");
  // (copies: one that is ready later goes nowhere)
  const has = new Set([...out.map((k) => k.vid), ...never, ...over]);
  return { keys: [...out], left: every.filter((vid) => !has.has(vid)), over: [...over], never: [...never], error };
}
/** How many times CARRIED.ms the next one waits. */
let slow = 1;

type Sealer = EpochReader & Partial<Pick<DeviceKeys, "codeUnfinished" | "ofCode" | "finishCode" | "beganBy">>;
/** Which key the volume's files are under now, and the older ones that its list has. Cloud's number for it only says where to look: it
 *  is given once HEAD's snapshot was opened here with that very key, and names it (my-files-keys.ts); else this throws. */
export type KeyInUse = (vid: string) => Promise<{ number: number; before: readonly { number: number; print: string }[] }>;
const notLooked: KeyInUse = async () => { throw new Error("one of the keys of My files was never opened here. My files itself finishes this"); };
/**
 * The volume's stored keys that open here, the last first; `mk` is the caller's to clear. One that no browser can open is passed
 * over: nothing was ever written under it. So is one that this browser never opened and the epoch it is sealed for is over,
 * where another is the one that the files are under (`used`, asked only then): those before that one are in the volume's own
 * list, each with its print, and one that the list doesn't have, or that comes after, has nothing of these files under it. It
 * stays as it is stored, and a browser that has opened it still finds it unfinished (`waiting`) and seals it. The one that
 * the files are under is never passed over (`older_epoch_unseen`): a browser that has opened it must do this.
 */
async function opened(its: VolumeKeys, vid: string, used: KeyInUse): Promise<{ mk: Uint8Array; current: boolean; number: number }[]> {
  const got: { mk: Uint8Array; current: boolean; number: number }[] = [], unseen = new Map<number, { e: unknown; print?: string }>();
  let never: unknown = null;
  try {
    for (const n of HOST_VOLUME_ID.test(vid) ? [undefined] : await its.numbers(vid)) try { got.push(await its.open(vid, n)); } catch (e) {
      if (NEVER.has(whyOf(e))) { never = e; continue; }
      if (n === undefined || !waitsForRemoval(e)) throw e;
      // (of an epoch that is over, not seen here: whether any browser could open it is asked before one is waited for)
      const is = await its.openOlder(vid, n).then((o) => { o.mk.fill(0); return { e, print: o.print }; }, (x) => (NEVER.has(whyOf(x)) ? null : { e }));
      if (is) unseen.set(n, is); else never = e;
    }
    if (!got.length) throw unseen.size ? [...unseen.values()][0].e : never ?? new VolumeKeyError("no_row_for_epoch", "This volume has no key.");
    if (unseen.size) {
      const { number, before } = await used(vid), its = unseen.get(number);
      if (its) throw its.e;
      for (const b of before) if (unseen.has(b.number) && unseen.get(b.number)!.print !== b.print) throw new VolumeKeyError("other_commitment", "An earlier key of this volume isn't the one that is stored.");
    }
    return got;
  } catch (e) { for (const k of got) k.mk.fill(0); throw e; }
}
/** The volumes whose key isn't sealed for the current epoch: a removal or a recovery that isn't finished; and all of them
 *  while a replaced recovery code's epoch hasn't begun. Read from the chain and the stored rows alone, so any of the
 *  account's devices sees it, whenever it looks. `turns`: and those of the person's own that have no key of the current
 *  epoch's yet (a host's copy keeps the one it has). */
export async function unfinished(keys: Sealer, t: Transport = sameOrigin, turns = TURNS.on, used: KeyInUse = notLooked): Promise<string[]> {
  return (await waiting(keys, t, turns, used)).map((v) => v.vid);
}
async function waiting(keys: Sealer, t: Transport, turns: boolean, used: KeyInUse, reader: EpochReader = keys, limit?: Limit): Promise<Listed[]> {
  const { currentEpoch } = await reader.chain(true);
  const due = (v: Listed) => turns && !HOST_VOLUME_ID.test(v.vid) && (v.key_gen ?? VOLUME_KEY_GENERATION) < keyNumberOf(currentEpoch);
  // (the list has the last key alone. That one is stored after those before it have been sealed, but that is another browser's
  //  doing: so each volume with later keys is asked for any that isn't, and those are its business that this browser can seal,
  //  or that one has to: not those that `opened` passes over)
  const other = async (v: Listed) => {
    if ((v.key_gen ?? VOLUME_KEY_GENERATION) === VOLUME_KEY_GENERATION || HOST_VOLUME_ID.test(v.vid) || !(Array.isArray(v.unsealed) ? v.unsealed : await own.behind(v.vid, currentEpoch)).length) return false;
    try {
      const got = await opened(own, v.vid, used);
      for (const k of got) k.mk.fill(0);
      return got.some((k) => !k.current);
    } catch { return true; }
  };
  const all = await sealedVolumes(t), out: Listed[] = [], own = new VolumeKeys(reader, t, VOLUME_ID, limit);
  for (const v of all) {
    if (keys.codeUnfinished || v.epoch < currentEpoch || due(v) || (await other(v))) out.push(v);
  }
  return out;
}
/** Why a volume's key isn't sealed again yet. */
export type Waits = "sign_in" | "unseen" | "failed";
export type CopyWaits = { vid: string; why: Waits };
/** What `sealAgain` came to. `left`: how many of My files' own still aren't sealed, `why` the last wasn't; `copies`: the hosts' saved copies that aren't,
 *  each by itself; `behind`: what that comes to; `keep`: the browser that left the first of them behind, if it's still one of the
 *  account's: until it's finished that one has to stay. One whose key doesn't open in any browser isn't counted: nothing finishes it. */
export type Sealed = { left: number; behind?: Behind; keep?: ReturnType<DeviceKeys["beganBy"]>; why?: Waits; error?: unknown; copies?: CopyWaits[] };

/** How many times CARRIED.ms the next try to finish waits for one answer. */
let patience = 1;
/**
 * Finish what `unfinished` lists: each volume's key, opened from the epoch it is sealed for, stored for the current one.
 * A replaced recovery code's epoch is begun first, but only once each key has opened here, so that this browser can seal it.
 * To call after every removal, recovery and new recovery code, and whenever a device finds one unfinished. `left`: how many still aren't, and
 * `why` the last wasn't: `sign_in` (confirm the sign-in), `unseen` (this browser never opened the volume: one that has
 * must do it), or `failed` (try again). `copies`: the same of the hosts' saved copies, each by itself: My files are whole
 * without them, and a host itself may finish its own (hostlink/copy-keys.ts seal).
 * `turns`: the epoch's own key is made too, once those before it are sealed for it: what is in the volume is read with them.
 * It ends, also where an answer never comes, the site's or this browser's own store's: that one is given up, and what is left has
 * as long again, all together. What was stored stays, so the next try goes on from there; it waits twice as long for an answer
 * (a line that is only slow), up to eight times.
 */
export async function sealAgain(keys: Sealer, t0: Transport = sameOrigin, turns = TURNS.on, used0: KeyInUse = notLooked): Promise<Sealed> {
  const ms = CARRIED.ms * patience, before = patience;
  let end = Infinity, todo: Listed[];
  const limit = limited(() => Math.min(ms, end - Date.now()), () => { end = Math.min(end, Date.now() + ms); patience = Math.min(8, before * 2); });
  const [reader, t] = within(limit, keys, t0), used: KeyInUse = (vid) => limit(() => used0(vid));
  try { todo = await waiting(keys, t, turns, used, reader, limit); } catch (error) { return { left: 1, why: "failed", error }; }
  const volumes = keysOf(reader, t, limit), out: Sealed = { left: 0 };
  const why = (e: object): Waits => (wantsSignIn(e) ? "sign_in" : waitsForRemoval(e) ? "unseen" : "failed");
  if (keys.codeUnfinished) {
    const own = todo.map((v) => v.vid).filter((v) => !HOST_VOLUME_ID.test(v));
    try {
      for (const vid of own) try { for (const k of await opened(volumes(vid), vid, used)) k.mk.fill(0); } catch (e) { if (!NEVER.has(whyOf(e)) && !GONE.has(codeOf(e))) throw e; }
      // (the hosts' copies as with a removal: the entry brings those that open, and one that waits for another browser doesn't hold it up)
      await keys.finishCode!(t, limit);
    } catch (error) { return { left: Math.max(1, own.length), behind: behindOf(todo.map((v) => v.vid)), why: why(error as object), error }; }
  }
  for (const { vid, epoch } of todo) {
    let got: Awaited<ReturnType<typeof opened>> = [];
    try {
      const its = volumes(vid), own = !HOST_VOLUME_ID.test(vid);
      for (let i = 0, done = false; !done; i++) {
        if (i === TRIES) throw new DeviceKeysError("stale", "the key chain kept changing; try again");
        const number = own ? await its.needed() : 0;
        got = await opened(its, vid, used);
        // (the last is sealed after those before it, and a new one is made after them all, each for the one epoch: the server's list
        //  has the last alone, so with that one done nobody would look for the others. From the first again if an epoch began
        //  meanwhile)
        for (let k; (k = got.pop()); ) try { if (!k.current) (await its.store(vid, k.mk, k.number)).fill(0); } finally { k.mk.fill(0); }
        if (turns && own) { const next = await its.make(vid, number); next?.mk.fill(0); done = !!next; }
        else done = !own || (await its.needed()) === number;
      }
    } catch (error) {
      // (deleted meanwhile: nothing to seal)
      if (GONE.has(codeOf(error))) continue;
      if (NEVER.has(whyOf(error))) { console.warn("volumes: a key that doesn't open", vid); continue; }
      out.keep ??= keys.beganBy?.(epoch + 1) ?? null;
      const w = why(error as object);
      out.error = error;
      if (HOST_VOLUME_ID.test(vid)) { (out.copies ??= []).push({ vid, why: w }); continue; }
      out.left++;
      out.why = w;
    } finally { for (const k of got) k.mk.fill(0); }
  }
  if (end === Infinity) patience = 1;
  if (out.left || out.copies) out.behind = { own: out.left > 0, folders: out.copies?.length ?? 0 };
  return out;
}
