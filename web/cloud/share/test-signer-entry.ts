// The site Worker that web/cloud/share/test-signer-sessions.mjs and web/cloud/fleet/test-fleet-signer.mjs run in
// Miniflare: the site's own SignerGate (../keys/signer-gate.ts), exported by name as the site's entries export it, and a
// public fetch as the site's (../site/src/index.ts): the share API, then the fleet with the site's own session. The tests'
// seams (/__scheduled, /__disable, /__drain) are on the public fetch only; SignerGate is the site's, unchanged. Its
// public fetch is the share and fleet handlers alone, without index.ts's first refusal of the signed writes: the rows
// for that refusal run the real index.ts (signer-harness.mjs siteBundle), and this entry is their control.
import { disableAccount, drainRevokes, handleShare, scheduled, type ShareEnv } from "./server.ts";
import { handleFleet, type FleetEnv } from "../fleet/server.ts";
import { shareSession } from "../fleet/person.ts";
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
    if (u.pathname.startsWith("/__signer-direct/")) {
      const origin = (env as { SIGNER_ORIGIN?: string }).SIGNER_ORIGIN!;
      const at = new Request(origin + u.pathname.slice("/__signer-direct".length) + u.search, req);
      return (await handleShare(at, env as ShareEnv, ctx, { signer: true, origin })) ?? new Response("not the API", { status: 404 });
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
