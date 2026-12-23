// This device's keys of storage volumes, over the sync server: volume-wrap.ts's opening and storing, with the epoch
// taken from this device's own verified key chain (device-keys.ts), read afresh each time, and the first key seen kept in
// this browser (volume-seen.ts). The Cloud drive's interfaces, §7.
//
// - Which epoch is current is never the server's word: it is what the chain's signatures say, under this device's pin.
// - Opening writes nothing to the server. A key sealed only for an epoch that is over is `current: false`: the caller
//   stores it again, which needs a sign-in confirmed recently, so it is the caller's moment to choose.
// - Every failure throws. None of them means "this volume is empty".
import { DeviceKeysError, sameOrigin, type DeviceKeys, type Transport } from "./device-keys.ts";
import { openVolumeKey, storeVolumeKey, VolumeKeyError, type FirstSeen, type VolumeKeyRow, type VolumeKeyServer } from "./volume-wrap.ts";
import { firstSeen } from "./volume-seen.ts";
import { EPOCH_ID } from "./volume-key.mjs";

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

export class VolumeKeys {
  readonly #keys: DeviceKeys;
  readonly #seen: FirstSeen;
  readonly #server: VolumeKeyServer;

  constructor(keys: DeviceKeys, t: Transport = sameOrigin) {
    this.#keys = keys;
    this.#seen = firstSeen(keys.account);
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
   * The volume's key. `current`: it is sealed for the current epoch; when not, `store(vid, mk)` seals it so, and until a
   * device does, one that has never opened this volume can't. The caller clears `mk` when done.
   */
  async open(vid: string): Promise<{ mk: Uint8Array; current: boolean }> {
    return this.#onChain(async (currentEpoch, generation) => {
      const rows = await this.#server.rows(vid);
      // (the newest epoch it is sealed for: this device may have been away for several)
      const sealed = rows.filter((r) => r.recipient_kind === "account-epoch" && EPOCH_ID.test(r.recipient_id)).map((r) => Number(r.recipient_id));
      const epoch = sealed.length ? Math.max(...sealed) : currentEpoch;
      if (epoch > currentEpoch) throw new Moved();
      const keys = await this.#keys.epochKeys(epoch);
      if (!keys) {
        if (epoch === currentEpoch) throw new DeviceKeysError("no_epoch", "this device can't read the current epoch");
        throw new VolumeKeyError("no_row_for_epoch", "This volume isn't sealed for an epoch this device can read. A device that has opened it before must do that.");
      }
      const mk = await openVolumeKey({ keys, currentEpoch, vid, rows, seen: this.#seenOn(currentEpoch, generation) });
      return { mk, current: epoch === currentEpoch };
    });
  }

  /**
   * Store `mk` for the current epoch: at the volume's creation, before anything is written to it, and again when `open`
   * says it isn't current. Answers with the volume's key as stored, which is another device's if that one was first: only
   * that key may be written with. `fresh_auth_required` (the error's code): sign in again first.
   */
  async store(vid: string, mk: Uint8Array): Promise<Uint8Array> {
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
          return await storeVolumeKey({ keys, vid, mk: own, seen, chainGeneration, signer: this.#keys.device, server });
        } catch (e) {
          // (another key was stored first, and opened in this browser, between two tries: that one is the volume's)
          if (!sent || !(e instanceof VolumeKeyError) || e.why !== "other_commitment") throw e;
          return openVolumeKey({ keys, currentEpoch: epoch, vid, rows: await server.rows(vid), seen });
        }
      });
    } finally { own.fill(0); }
  }

  /**
   * The first keys seen, for an answer that began under this chain. Keeping one is the last step before a key is given
   * back, so the chain is read afresh there: were the epoch over by then, a key of it would be taken as the current
   * epoch's, and kept by a browser that may not take it. Then the stored pin, which another tab may have moved while that
   * read's answer was on its way; and once more after the write, for what is said of the key. (The pin is in another
   * database, so no transaction holds both: an epoch that ends within the write ends after the key was accepted.)
   */
  #seenOn(epoch: number, generation: string): FirstSeen {
    return {
      get: (vid) => this.#seen.get(vid),
      keep: async (vid, commitment) => {
        const over = async () => { const c = await this.#keys.chainAsPinned(); return !c || c.currentEpoch !== epoch || c.generation !== generation; };
        if (await this.#moved(epoch, generation) || await over()) throw new Moved();
        const kept = await this.#seen.keep(vid, commitment);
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
