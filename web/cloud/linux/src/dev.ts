// Linux in a tab has its own origin. Only the allow-listed bucket reads need a session.
import { ASSETS, serveAsset, type R2Bucket } from "./assets.ts";
import { CLIENT } from "./linux-client.gen.ts";
import { FRAME_CLIENT } from "./frame-client.gen.ts";
import { appOrigin, FRAME_CSS, frameHeaders, framePage } from "./frame.ts";
import { CSS, PAGE, pageHeaders } from "./page.ts";
import { plain } from "./response.ts";
import { hasCookie, session } from "./session.ts";

interface Env {
  LINUX_ASSETS: R2Bucket;
  LINUX_ASSET_HMAC?: string;
  /** the app origin that may frame /linux/frame (exactly one origin) */
  APP_ORIGIN?: string;
}

async function route(req: Request, env: Env): Promise<Response> {
  const path = new URL(req.url).pathname;
  if (path === "/linux/session") return session(req, env.LINUX_ASSET_HMAC);
  const head = req.method === "HEAD";
  if (!head && req.method !== "GET") return plain(405, "GET or HEAD only\n", { allow: "GET, HEAD" });
  if (path === "/linux") return new Response(null, { status: 308, headers: { location: "/linux/" } });
  if (path === "/linux/") return new Response(PAGE, { headers: { "content-type": "text/html; charset=utf-8", ...pageHeaders("'none'") } });
  if (path === "/linux/app.js") return new Response(CLIENT, { headers: { "content-type": "text/javascript; charset=utf-8" } });
  if (path === "/linux/app.css") return new Response(CSS, { headers: { "content-type": "text/css; charset=utf-8" } });
  // (the Agents page's frame: only with an exact app origin configured; closed without one)
  if (path === "/linux/frame") {
    const app = appOrigin(env.APP_ORIGIN);
    if (!app) return plain(503, "unavailable\n");
    return new Response(framePage(app), { headers: { "content-type": "text/html; charset=utf-8", ...frameHeaders(app) } });
  }
  if (path === "/linux/frame.js") return new Response(FRAME_CLIENT, { headers: { "content-type": "text/javascript; charset=utf-8" } });
  if (path === "/linux/frame.css") return new Response(FRAME_CSS, { headers: { "content-type": "text/css; charset=utf-8" } });
  if (path.startsWith("/linux/assets/")) {
    const asset = path.slice("/linux/assets/".length);
    if (Object.hasOwn(ASSETS, asset)) {
      if (!await hasCookie(req, env.LINUX_ASSET_HMAC)) return plain(401, "Linux session required\n");
      return serveAsset(req, env.LINUX_ASSETS, asset, head);
    }
  }
  return plain(404, "not found\n");
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const res = await route(req, env).catch(() => plain(502, "unavailable\n"));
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
};
