// SignerGate: the site Worker's entrypoint for the signer origin (signer-session-gate-d1.md §1-§3, §7, §8, §9). It is
// part of the SITE's bundle, not the keys Worker's: web/cloud/site/src/index.ts re-exports it, and both site entries
// (prod.ts, dev.ts) export it from there as a named WorkerEntrypoint. It lives here, beside the keys Worker and the route
// table they share (./allow.ts), so that everything deciding what the signer origin can reach is in one reviewed place.
// The keys Worker (./keys.ts) never imports it. Only ./cloudflare.config.ts binds it, as the keys Worker's SITE service
// binding, which can't be reached from the internet (web/cloud/keys/test-signer-gate-census.mjs).
//
// A call proves only that some Worker in this account binds it (G1), so it grants nothing: it runs the site's own share
// and fleet handlers, unchanged, under the signer context, which only narrows them (a 'signer' session from the
// __Host-sb_signer cookie and nothing else; the signed fleet writes open only there). Before any handler runs:
//   - the route must be in the one shared table (./allow.ts; G2, H1, H3): method, path and query exact;
//   - every POST, the sign-out included, must carry Origin === SIGNER_ORIGIN exactly and Sec-Fetch-Site: same-origin
//     (G3: the signer and the app are the same site, so SameSite isn't the boundary), else 403 origin, its body unread;
//   - a POST body over the table's bound is 413;
//   - the handlers see the request at SIGNER_ORIGIN, never at the URL or Host it came with (G4).
// The signer context is made in SignerGate's fetch and nowhere else: the site's public fetch never has one. The share
// side's signer pieces (its cookies, kind sets, sign-in context and /auth routes, and the Origin check) are
// web/cloud/share/signer.ts's.
import { WorkerEntrypoint } from "cloudflare:workers";
import { SIGNER_BODY_MAX, signerRoute } from "./allow.ts";
import { handleShare, type Ctx } from "../share/server.ts";
import { mintSignerContext, signerOriginOk, type SignerContext } from "../share/signer.ts";
import { handleFleet, type FleetEnv } from "../fleet/server.ts";
import { shareSession } from "../fleet/person.ts";

export interface SignerEnv extends FleetEnv {
  /** the signer origin, the keys Worker's KEYS_ORIGIN (the site's cloudflare.config.ts); unset, or not exactly an https
   * origin, SignerGate answers 404 to everything */
  SIGNER_ORIGIN?: string;
}

const answer = (status: number, error: string) =>
  new Response(JSON.stringify({ error }), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } });

/** An https origin exactly as the URL parser writes it (no path, no trailing slash, no credentials). */
const isOrigin = (o: string) => {
  try {
    const u = new URL(o);
    return u.protocol === "https:" && u.origin === o;
  } catch {
    return false;
  }
};

async function gate(request: Request, env: SignerEnv, ctx: Ctx, signer: SignerContext): Promise<Response> {
  const url = new URL(request.url);
  if (!signerRoute(request.method, url)) return answer(404, "not found");
  if (request.method === "POST") {
    // (G3, before the body is read: exactly this origin, and the browser's word that the request is same-origin)
    if (!signerOriginOk(request, signer)) return answer(403, "origin");
    const cl = request.headers.get("content-length");
    if (cl !== null && !(/^[0-9]{1,12}$/.test(cl) && Number(cl) <= SIGNER_BODY_MAX)) return answer(413, "limit");
  }
  // (G4: the request as the handlers see it is at SIGNER_ORIGIN, its path and query as matched; its method, headers and
  // body as they came)
  const req = new Request(signer.origin + url.pathname + url.search, request);
  if (url.pathname.startsWith("/auth/")) return (await handleShare(req, env, ctx, signer)) ?? answer(404, "not found");
  // (the fleet, as on the public path: inert, 404, until its D1 is bound)
  if (!env.FLEET_DB) return answer(404, "not found");
  return (await handleFleet(req, env, {}, shareSession(env, ctx, signer))) ?? answer(404, "not found");
}

export class SignerGate extends WorkerEntrypoint<SignerEnv> {
  async fetch(request: Request): Promise<Response> {
    const origin = this.env.SIGNER_ORIGIN;
    if (!origin || !isOrigin(origin)) return answer(404, "not found");
    // (the signer context: minted here, from the binding, and only here; only a minted one counts anywhere)
    const signer: SignerContext = mintSignerContext(origin);
    return gate(request, this.env, this.ctx, signer);
  }
}
