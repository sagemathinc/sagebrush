// What both deployments of the Linux origin serve: /linux/frame (the Agents page's frame) with its script and styles, the
// session (the site's pass for a cookie), and the listed files, to that cookie only. ./prod.ts is this and nothing more;
// ./dev.ts adds the standalone /linux/ page. Without an exact app origin and an exact relay in the settings, all of it is
// closed (503): no page, script, session or file.
import { serveAsset, type AssetList, type R2Bucket } from "./assets.ts";
import { FRAME_CLIENT } from "./frame-client.gen.ts";
import { appOrigin, FRAME_CSS, frameHeaders, framePage, relayOrigin } from "./frame.ts";
import { plain } from "./response.ts";
import { hasCookie, session } from "./session.ts";

export interface Env {
  LINUX_ASSETS: R2Bucket;
  LINUX_ASSET_HMAC?: string;
  /** the app origin that may frame /linux/frame (exactly one origin) */
  APP_ORIGIN?: string;
  /** the relay the pages may connect to (exactly one origin) */
  RELAY_ORIGIN?: string;
  /** "1": that relay takes its token in the address */
  RELAY_BY_QUERY?: string;
  /** "1": that relay reaches package servers too */
  RELAY_INSTALLS?: string;
}
/** Another page of a deployment's own, for a GET or HEAD: its answer, or null. */
type More = (path: string, relay: string) => Response | null;

async function route(req: Request, env: Env, assets: AssetList, more: More): Promise<Response> {
  const app = appOrigin(env.APP_ORIGIN), relay = relayOrigin(env.RELAY_ORIGIN);
  if (!app || !relay) return plain(503, "unavailable\n");
  const path = new URL(req.url).pathname;
  if (path === "/linux/session") return session(req, env.LINUX_ASSET_HMAC);
  const head = req.method === "HEAD";
  if (!head && req.method !== "GET") return plain(405, "GET or HEAD only\n", { allow: "GET, HEAD" });
  if (path === "/linux/frame") {
    return new Response(framePage(app, relay, { byQuery: env.RELAY_BY_QUERY === "1", installs: env.RELAY_INSTALLS === "1" }), { headers: { "content-type": "text/html; charset=utf-8", ...frameHeaders(app, relay) } });
  }
  if (path === "/linux/frame.js") return new Response(FRAME_CLIENT, { headers: { "content-type": "text/javascript; charset=utf-8" } });
  if (path === "/linux/frame.css") return new Response(FRAME_CSS, { headers: { "content-type": "text/css; charset=utf-8" } });
  if (path.startsWith("/linux/assets/")) {
    const asset = path.slice("/linux/assets/".length);
    if (Object.hasOwn(assets, asset)) {
      if (!await hasCookie(req, env.LINUX_ASSET_HMAC)) return plain(401, "Linux session required\n");
      return serveAsset(req, env.LINUX_ASSETS, asset, head);
    }
  }
  return more(path, relay) ?? plain(404, "not found\n");
}

/** A deployment's Worker: the frame's routes over `assets`, and `more`. */
export const linuxOrigin = (assets: AssetList, more: More = () => null) => ({
  async fetch(req: Request, env: Env): Promise<Response> {
    const res = await route(req, env, assets, more).catch(() => plain(502, "unavailable\n"));
    if (!res.headers.has("cache-control")) res.headers.set("cache-control", "no-store");
    res.headers.set("cross-origin-opener-policy", "same-origin");
    res.headers.set("cross-origin-embedder-policy", "require-corp");
    // (same-origin for everything but the frame's own page, which its route sets to same-site for the app to embed it)
    if (!res.headers.has("cross-origin-resource-policy")) res.headers.set("cross-origin-resource-policy", "same-origin");
    res.headers.set("x-content-type-options", "nosniff");
    res.headers.set("referrer-policy", "no-referrer");
    res.headers.set("x-robots-tag", "noindex, nofollow");
    return req.method === "HEAD" ? new Response(null, res) : res;
  },
});
