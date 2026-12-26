// What opens the saved copies of the account's hosts' folders (host/docs/drive.md), kept under the account's key chain as
// My files' key is (e2e/volume-keys.ts, e2e/host-secret.ts), in an account that has one. A browser that was given it by
// the host seals it; each of the account's browsers, and one that comes in with the recovery code, opens it, without the
// host. The site keeps the sealed rows and can't open them.
//
// - Only for a browser that is one of the account's now, and once it's said which others stay (e2e/others-stay.ts).
// - Whether a copy is that host's is in what is sealed, not the site's word; and the first one seen for a volume stays.
// - Sealing needs a sign-in confirmed lately (the site's rule for keys): "sign_in" says so, and nothing is asked here.
// - An account without a key chain: "none", and nothing is sent.
import { accountHash } from "../../sync-protocol/protocol";
import { e2eAccountOf } from "../e2e-here";
import { othersUnsaid } from "../e2e/others-stay";

type Chunk = Pick<typeof import("../e2e-start"), "DeviceKeys" | "VolumeKeys" | "HOST_VOLUME_ID" | "hostSecret" | "openHostSecret">;
/** "none": no key chain, or this browser isn't one of its; "other": something else is sealed for that copy, for good. */
export type Sealed = "none" | "sealed" | "sign_in" | "other" | "failed";
const codeOf = (e: unknown) => (e as { code?: string } | null)?.code, whyOf = (e: unknown) => (e as { why?: string } | null)?.why;
/** why this browser has no keys of the account's: nothing to try again */
const NONE = new Set(["no_device", "enroll_pending", "no_chain", "forked", "chain_fork", "chain_reset", "chain_unanchored", "unsupported_op"]);

export function copyKeys(o: { account: string; chunk: () => Promise<Chunk>; undecided?: (id: string) => Promise<boolean> }) {
  /** the account's keys here; null: none */
  async function keys() {
    const id = e2eAccountOf(await accountHash(o.account)), m = await o.chunk();
    let d: Awaited<ReturnType<Chunk["DeviceKeys"]["load"]>>;
    try { d = await m.DeviceKeys.load(id); } catch (e) {
      const status = (e as { status?: number }).status;
      if (NONE.has(codeOf(e) ?? "") || status === 404 || status === 403) return null;
      throw e;
    }
    // (looked for once the keys are there: the mark is older than they are)
    if (!d || (await (o.undecided ?? othersUnsaid)(id))) return null;
    return { m, v: new m.VolumeKeys(d, undefined, m.HOST_VOLUME_ID) };
  }
  return {
    /** The copy's password; null: this browser has no keys, or none is sealed for it. Throws when that can't be said, and
     *  for one that isn't this host's. */
    async open(host: string, volume: string): Promise<string | null> {
      const k = await keys();
      if (!k || !k.m.HOST_VOLUME_ID.test(volume)) return null;
      let got: { mk: Uint8Array; current: boolean };
      try { got = await k.v.open(volume); } catch (e) { if (whyOf(e) === "no_row_for_epoch") return null; throw e; }
      try {
        const password = k.m.openHostSecret(got.mk, host);
        // (a removal's or a recovery's last step, for this one)
        if (!got.current) void k.v.store(volume, got.mk).then((x) => x.fill(0), () => {});
        return password;
      } finally { got.mk.fill(0); }
    },
    /** `password` as the host gave it, sealed for the account's browsers and the recovery code, if it isn't yet. */
    async seal(host: string, volume: string, password: string): Promise<Sealed> {
      let mine: Uint8Array | null = null, there: Uint8Array | null = null;
      try {
        const k = await keys();
        if (!k || !k.m.HOST_VOLUME_ID.test(volume)) return "none";
        mine = k.m.hostSecret(password, host);
        const same = (x: Uint8Array) => x.every((b, i) => b === mine![i]);
        try {
          const got = await k.v.open(volume);
          there = got.mk;
          if (!same(there)) return "other";
          if (got.current) return "sealed";
        } catch (e) {
          // (not there yet, or only for an epoch that is over and never opened here: the host's own word is as good)
          if (whyOf(e) !== "no_row_for_epoch" && whyOf(e) !== "older_epoch_unseen") throw e;
        }
        there?.fill(0);
        there = await k.v.store(volume, mine);
        return same(there) ? "sealed" : "other";
      } catch (e) {
        if (codeOf(e) === "fresh_auth_required") return "sign_in";
        if (whyOf(e) === "other_commitment") return "other";
        console.warn("saved in Cloud: keys", e);
        return "failed";
      } finally { mine?.fill(0); there?.fill(0); }
    },
  };
}
export type CopyKeys = ReturnType<typeof copyKeys>;
