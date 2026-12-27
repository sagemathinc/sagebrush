// The verb of a direct connection (link/direct.ts), only on a host that takes them (hello's `direct` says so):
//   link.offer {ufrag, pwd, fingerprint, candidates: [{ip, port, priority, type}]}  -> the same, this host's part
//       from a paired browser, over the relay: it can then open a data channel to this host, over which it connects as over
//       any other way in, with the same device key. Refused: NOT_ALLOWED with data {reason}: limit (too many, or too many
//       open) or failed.
import { ERR } from "../protocol.ts";
import { DirectError, type Direct } from "../link/direct.ts";
import { readSide } from "../link/direct-offer.ts";
import { VerbError, type VerbTable } from "../verbs.ts";

export function registerLinkVerbs(t: VerbTable, direct: Direct) {
  t.register({
    name: "link.offer", peers: ["browser"],
    params: (raw) => { try { return readSide(raw); } catch (e) { throw new VerbError(ERR.BAD_PARAMS, (e as Error).message); } },
    handler: async (side, ctx) => {
      const c = ctx.conn;
      if (!c?.paired || !c.id || !c.onClose || c.via !== "relay") throw new VerbError(ERR.NOT_ALLOWED, "a direct connection is offered over the relay, by a paired browser");
      try { return await direct.offer({ id: c.id, key: c.key, onClose: (f) => c.onClose!(f) }, side); }
      catch (e) { if (e instanceof DirectError) throw new VerbError(ERR.NOT_ALLOWED, e.message, { reason: e.reason }); throw e; }
    },
  });
}
