// The site Worker that web/cloud/share/test-signer-sessions.mjs and web/cloud/fleet/test-fleet-signer.mjs run in
// Miniflare: the site's own SignerGate (../keys/signer-gate.ts), exported by name as the site's entries export it, and a
// public fetch as the site's (../site/src/index.ts): the share API, then the fleet with the site's own session. The tests'
// seams (/__scheduled, /__disable, /__drain) are on the public fetch only; SignerGate is the site's, unchanged. Its
// public fetch is the share and fleet handlers alone, without index.ts's first refusal of the signed writes: the rows
// for that refusal run the real index.ts (signer-harness.mjs siteBundle), and this entry is their control.
import { disableAccount, drainRevokes, handleShare, scheduled, type ShareEnv } from "./server.ts";
import { handleFleet, type FleetEnv } from "../fleet/server.ts";
import { shareSession } from "../fleet/person.ts";
import { mintSignerContext, type SignerContext } from "./signer.ts";
export { SignerGate } from "../keys/signer-gate.ts";

export default {
  async fetch(req: Request, env: FleetEnv, ctx: { waitUntil(p: Promise<unknown>): void }) {
    const u = new URL(req.url);
    if (u.pathname === "/__scheduled" && req.method === "POST") {
      await scheduled(env as ShareEnv);
      return Response.json({ ok: true });
    }
    if (u.pathname === "/__disable" && req.method === "POST") {
      await disableAccount(env as ShareEnv, ((await req.json()) as { account: string }).account);
      return Response.json({ ok: true });
    }
    if (u.pathname === "/__drain" && req.method === "POST") return Response.json(await drainRevokes(env as ShareEnv, 100));
    // (tests only: the share API's signer routes called DIRECTLY with a signer context, past SignerGate's table and its
    // Origin check, at SIGNER_ORIGIN + the rest of the path: what share's own checks hold without SignerGate's)
    // (tests only: the share and fleet handlers given a FORGED context, each made as a census bypass would make it, or
    // the real minted one: /__forged/<kind>/<path>, at SIGNER_ORIGIN. Only a minted context may open the signer's
    // branch; every forged one must be the public path)
    if (u.pathname.startsWith("/__forged/")) {
      const [, , kind, ...rest] = u.pathname.split("/");
      const o = (env as { SIGNER_ORIGIN?: string }).SIGNER_ORIGIN!;
      const real = mintSignerContext(o);
      class Forged { signer = true as const; origin = o; }
      const made: unknown = (() => {
        if (kind === "p10") { const s: Record<string, unknown> = { origin: o }; s.signer = true; return s; }
        if (kind === "p12") { const s: Record<string, unknown> = { origin: o }; s["signer"] = true; return s; }
        if (kind === "p13") { const s: Record<string, unknown> = {}; s.signer = true; s.origin = o; return s; }
        if (kind === "p14") return new Forged();
        if (kind === "json") return JSON.parse(JSON.stringify({ signer: true, origin: o }));
        if (kind === "copy") return Object.freeze({ ...real });
        if (kind === "minted") return real;
        return null;
      })();
      const sc = made as SignerContext;
      const at = new Request(o + "/" + rest.join("/") + u.search, req);
      if (at.url.startsWith(o + "/auth/")) return (await handleShare(at, env as ShareEnv, ctx, sc)) ?? new Response("not the API", { status: 404 });
      return (await handleFleet(at, env, {}, shareSession(env, ctx, sc))) ?? new Response("not the API", { status: 404 });
    }
    if (u.pathname.startsWith("/__signer-direct/")) {
      const origin = (env as { SIGNER_ORIGIN?: string }).SIGNER_ORIGIN!;
      const at = new Request(origin + u.pathname.slice("/__signer-direct".length) + u.search, req);
      return (await handleShare(at, env as ShareEnv, ctx, mintSignerContext(origin))) ?? new Response("not the API", { status: 404 });
    }
    const shared = await handleShare(req, env as ShareEnv, ctx);
    if (shared) return shared;
    if (u.pathname.startsWith("/api/fleet/v1/") && env.FLEET_DB) {
      const fleet = await handleFleet(req, env, {}, shareSession(env, ctx));
      if (fleet) return fleet;
    }
    return new Response("not the API", { status: 404 });
  },
};
