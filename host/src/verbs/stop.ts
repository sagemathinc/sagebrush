// "Stop everything" at this host, for the person's browsers (link/stop.ts, link/stopping.ts): press it, come back after it, and
// have everything go on. Never an agent's: no tool calls these. While it's stopped only one that was let in reaches them,
// but for host.resume and host.stopState (transport.ts).
import { ERR } from "../protocol.ts";
import type { Stopping } from "../link/stopping.ts";
import { type CallContext, obj, VerbError, type VerbTable } from "../verbs.ts";

export function registerStopVerbs(t: VerbTable, o: { stopping: Stopping; /** who a browser is, by this host's own record */ identity: (key: string) => string | undefined }) {
  const S = o.stopping, by = (ctx: CallContext) => { if (!ctx.conn) throw new VerbError(ERR.NOT_ALLOWED, "this is a browser's"); return ctx.conn.key; };
  const none = (raw: unknown) => (obj(raw ?? {}), {});
  t.register({ name: "host.stop", params: none, handler: async (_p, ctx) => { const key = by(ctx); await S.stop(key); return S.view(key); } });
  t.register({
    name: "host.resume",
    params: (raw) => { const { n } = obj(raw); if (!Number.isSafeInteger(n) || (n as number) < 1) throw new VerbError(ERR.BAD_PARAMS, "n: the number of the stop"); return { n: n as number }; },
    handler: async (p, ctx) => { const key = by(ctx), r = await S.stops.resume({ key, identity: o.identity(key) }, p.n); return "in" in r ? { ...r, state: S.view(key) } : r; },
  });
  t.register({
    name: "host.startAgain", params: none,
    handler: async (_p, ctx) => {
      const key = by(ctx);
      if (!S.startAgain(key)) throw new VerbError(ERR.NOT_ALLOWED, S.paused ? "this browser has to sign in again first" : "nothing is stopped here", { reason: S.paused ? "stopped" : "going" });
      await S.settled();
      return S.view(key);
    },
  });
  t.register({ name: "host.stopState", params: none, handler: (_p, ctx) => S.view(by(ctx)) });
}
