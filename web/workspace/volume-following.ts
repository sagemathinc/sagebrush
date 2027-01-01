// A volume's repository that goes on when the volume's key changes (cloud-core.ts Repo; e2e/volume-keys.ts has the keys).
//
// - Read: HEAD says which key it is under. Where that isn't the one this repository was opened with, it is opened anew by the
//   one HEAD names. One that this browser can't open is an error, and nothing is taken for missing.
// - Written: only under the key that the account's own chain asks for (`needed`). A volume under an earlier one takes that key
//   with the next save, once some browser of the account has made it. Until then KeyWaits: what was changed stays here.
import type { Bytes, HeadKey, KeyPrint, Repo } from "./cloud-core";

/** Nothing may be saved until the account's change of keys is finished. `why`: what that waits for (my-files-keys.ts Unfinished);
 *  `ofCode`: the recovery code was replaced, not a browser removed. The words go in the status line. */
export class KeyWaits extends Error {
  readonly code = "key_waits";
  constructor(readonly why: "sign_in" | "unseen" | "failed", ofCode = false) {
    super(`not in Cloud yet: ${why === "failed" ? `${ofCode ? "replacing your recovery code" : "removing a browser"} isn't finished, and is tried again by itself`
      : `${why === "sign_in" ? "sign in again" : "open Sagebrush in a browser that has used My files"} to finish ${ofCode ? "replacing your recovery code" : "removing a browser"}`}`);
    this.name = "KeyWaits";
  }
}

/** The day since when changes have waited so, once that is more than a day: "Dec 29". */
export const longWait = (since: number, now = Date.now()): string | null =>
  now - since < 86_400_000 ? null : new Date(since).toLocaleDateString("en-US", { month: "short", day: "numeric" });

export type Following = {
  /** whether the account's epochs give the volume new keys here (e2e/volume-keys.ts TURNS) */
  turns?: boolean;
  /** the volume opened by its key of that number */
  open(number: number): Promise<Repo>;
  /** the number of the key to write under now; null: whichever the volume has */
  needed(): Promise<number | null>;
  /** that key, to be cleared by who asks; KeyWaits: there is none yet */
  key(number: number): Promise<KeyPrint & { key: Bytes }>;
  /** what the volume's key `number` is known by */
  print(number: number): Promise<string>;
};

export function following(first: Repo, o: Following): Repo {
  let now = first;
  const at = () => now.key ?? 1;
  return {
    get key() { return at(); },
    turns: o.turns === true,
    async loadIndex(ids, fetch, head?: HeadKey) {
      const there = head?.key_gen ?? 1;
      if (head && there !== at()) now = await o.open(there);
      return now.loadIndex(ids, fetch, head);
    },
    async toWrite(newest, fetch) {
      const need = await o.needed();
      if (need === null || need <= at()) return false;
      const next = await o.key(need);
      try { await now.turn!(next, await o.print(at()), newest, fetch); } finally { next.key.fill(0); }
      return true;
    },
    async overtaken() {
      const need = await o.needed();
      return need !== null && need > at();
    },
    mergeIndex: (...a) => now.mergeIndex(...a),
    snapshot: (...a) => now.snapshot(...a),
    list: (...a) => now.list(...a),
    read: (...a) => now.read(...a),
    holds: (...a) => now.holds(...a),
    packs: (...a) => now.packs(...a),
    diff: (...a) => now.diff(...a),
    edit: (...a) => now.edit(...a),
  };
}
