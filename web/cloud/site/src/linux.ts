// /linux/, DEV only (./dev.ts): Linux in a browser tab (unkernel, Debian), whose network is the DEV relay (./relay-token.ts
// RELAY), for the same people as the relay's tokens: a signed-in session with a verified address at RELAY_EMAIL_DOMAIN
// (relayAccess). The Worker answers it itself (these aren't static assets, which are served before the Worker runs), so
// the page has its own policy: core's page policy (../../csp-policy.mts), framed by nobody, with exactly the relay's
// origin added to connect-src (#197). The site's other pages keep theirs, without it.
//   /linux/            the page
//   /linux/app.js      its script (./linux-client.js, as a string in ./linux-client.gen.ts: node web/cloud/site/gen-linux-client.mjs),
//                      from this origin: the policy admits no inline script
//   /linux/assets/...  the kernel and SDK (npm unkernel, unmodified, with its licenses: the kernel is GPL-2.0, loaded as
//                      a separate, unmodified component), xterm (MIT) and the Debian image, from the private R2 bucket
//                      LINUX_ASSETS, by the allow list below (exact versioned or content-hashed names), with Range: the
//                      image is read lazily
// Each needs the gate; anything else under /linux/ is a 404. Without LINUX_ASSETS (production) there's no route.
// The bucket's keys are the paths with "/" as "--" (the cf CLI percent-encodes "/" in a key).

import type { Ctx } from "../../share/server.ts";
import { pagePolicy } from "../../../csp-policy.mts";
import { RELAY, relayAccess, type EmailOf, type RelayTokenEnv, type SessionOf } from "./relay-token.ts";
import { CLIENT } from "./linux-client.gen.ts";

interface R2Obj { size: number; httpEtag: string; range?: { offset?: number; length?: number }; body?: ReadableStream }
interface R2Bucket {
  head(key: string): Promise<R2Obj | null>;
  get(key: string, opts?: { range?: { offset: number; length?: number } | { suffix: number } }): Promise<R2Obj | null>;
}
export interface LinuxEnv extends RelayTokenEnv {
  /** the private bucket sagebrush-linux-dev (DEV only) */
  LINUX_ASSETS?: R2Bucket;
}

const UK = "unkernel-0.2.0-261123-8f039c5";
const JS = "text/javascript; charset=utf-8", TXT = "text/plain; charset=utf-8";
/** What /linux/assets/ serves: path -> type, size, sha256 (the bytes uploaded; the Worker checks the size). */
export const ASSETS: Record<string, { type: string; size: number; sha256: string }> = {
  [`${UK}/web.mjs`]: { type: JS, size: 358213, sha256: "35402c8fc2c61664025d80f3d8aed0161cdb696851387341a71968398d9f2535" },
  [`${UK}/_chunks/core.mjs`]: { type: JS, size: 475147, sha256: "ff385fd01d92c1a6038ac41f8e56842abbe24207904a2cc0a71fda4258c8a9b7" },
  [`${UK}/unkernel.wasm`]: { type: "application/wasm", size: 11383241, sha256: "e6c748fc99516b98997122d92781bf95c13956b76f87e8011e2d714cad0247aa" },
  [`${UK}/LICENSE`]: { type: TXT, size: 18002, sha256: "231f7edcc7352d7734a96eef0b8030f77982678c516876fcb81e25b32d68564c" },
  [`${UK}/LICENSE-MIT`]: { type: TXT, size: 1083, sha256: "e2aa219a64c76b5bd06d177c4229a95edfff44a0276af9eb4b4b8e20c613e05e" },
  [`${UK}/distros.json`]: { type: "application/json", size: 470, sha256: "93dff645db9796f3f1303d4d09cec15cf8e6e58e4732a02d41f15e96ad389e64" },
  "debian-13.7-08e8344aae97.erofs": { type: "application/octet-stream", size: 72749056, sha256: "08e8344aae97cfa8b31226da553fe409e39592790d8ac5ddb9928f4530251587" },
  // (the agent layer for Claude in this browser: Node and sagebrush-agent, no Anthropic package; built by
  //  ../agent-layer/build-agent-layer.sh, reproducibly, its sha256 and size as ../agent-layer/expected.json says)
  "agent-layer-c25881de02135642.ext4": { type: "application/octet-stream", size: 268435456, sha256: "c25881de02135642888ba68e1dc5e17a66ca230bcca402b2cf1f7fcf251f779d" },
  "xterm-6.0.0/xterm.mjs": { type: JS, size: 344970, sha256: "b336ec65a086c056d4804b3d4c2347da5663d3f23c3f25be866467bd8857ad59" },
  "xterm-6.0.0/xterm.css": { type: "text/css; charset=utf-8", size: 7112, sha256: "854a7c0fb70e8b1a083c16797ab827299fb18744f5ad34f227b48337e33293c6" },
  "xterm-6.0.0/LICENSE": { type: TXT, size: 1261, sha256: "b569f629d00f2626a8100df2a1798210535621e42164dfd426a6fe5aac7b0ccd" },
};
export const keyOf = (path: string) => path.replace(/\//g, "--");

/** The page's policy: core's page policy, framed by nobody, with exactly the relay's origin added to connect-src. */
export function linuxPolicy(): string {
  return pagePolicy([], "'none'").split("; ").map((d) => (d.startsWith("connect-src ") ? `${d} ${RELAY}` : d)).join("; ");
}

// (every answer: cross-origin isolated, as the kernel's shared memory needs, never sniffed, never indexed)
const BASE = { "cross-origin-opener-policy": "same-origin", "cross-origin-embedder-policy": "require-corp", "cross-origin-resource-policy": "same-origin", "x-content-type-options": "nosniff", "x-robots-tag": "noindex, nofollow" };
const plain = (status: number, text: string, extra: Record<string, string> = {}) => new Response(text, { status, headers: { ...BASE, "content-type": TXT, "cache-control": "no-store", ...extra } });

const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Linux in a tab · DEV</title>
<link rel="stylesheet" href="/linux/assets/xterm-6.0.0/xterm.css">
<style>
body { margin: 0; font: 15px/1.4 system-ui, sans-serif; background: #111; color: #ddd; }
header { padding: 10px 14px; } header h1 { font-size: 17px; margin: 0 0 4px; } header p { margin: 2px 0; color: #aaa; }
button { font: inherit; padding: 5px 12px; margin: 6px 6px 0 0; } code { color: #9cf; }
#status { margin: 6px 0 0; color: #fc6; } #check { white-space: pre-wrap; color: #9c9; margin: 4px 0 0; }
#term { height: calc(100vh - 190px); margin: 0 8px; }
</style></head>
<body>
<header>
<h1>Linux in a tab · DEV</h1>
<p>Debian running in this tab (unkernel). Its network goes through Sagebrush's relay, to package and model hosts only: Debian, PyPI, npm, nodejs.org, GitHub, Anthropic and OpenAI. Other sites are refused.</p>
<p>Try <code>git clone https://github.com/…</code> or <code>pip install …</code>. Your files and what you install are kept in this browser, on this computer, between visits.</p>
<button id="start">Start Linux</button><button id="check-relay">Check the relay</button><button id="erase">Erase my Linux disk</button>
<div id="status"></div><div id="check"></div>
</header>
<div id="term"></div>
<script type="module" src="/linux/app.js"></script>
</body></html>
`;

/**
 * The route, or null where it doesn't exist (another path, or LINUX_ASSETS or the relay's settings unset).
 * `deps` is relayAccess's: the tests pass their own session and email.
 */
export async function handleLinux(req: Request, env: LinuxEnv, ctx?: Ctx, deps: { sessionOf?: SessionOf; emailOf?: EmailOf } = {}): Promise<Response | null> {
  const url = new URL(req.url);
  if (url.pathname !== "/linux" && !url.pathname.startsWith("/linux/")) return null;
  if (!env.LINUX_ASSETS || !env.RELAY_HMAC || !env.RELAY_EMAIL_DOMAIN) return null;
  if (req.method !== "GET" && req.method !== "HEAD") return plain(405, "GET or HEAD only\n", { allow: "GET, HEAD" });
  if (url.pathname === "/linux") return new Response(null, { status: 308, headers: { ...BASE, location: "/linux/" } });
  const asset = url.pathname.startsWith("/linux/assets/") ? url.pathname.slice("/linux/assets/".length) : null;
  if (url.pathname !== "/linux/" && url.pathname !== "/linux/app.js" && !(asset !== null && Object.hasOwn(ASSETS, asset))) return plain(404, "not found\n");
  const who = await relayAccess(req, env, ctx, deps);
  if (who === 401) return plain(401, "Sign in on https://dev.sagebrush.space first (a verified @sagemath.com address), then reload this page.\n");
  if (typeof who === "number") return plain(who, who === 403 ? "This account may not use Linux in a tab (a verified @sagemath.com sign-in only).\n" : "Not available.\n");
  const head = req.method === "HEAD";
  if (url.pathname === "/linux/") return new Response(head ? null : PAGE, { headers: { ...BASE, "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "content-security-policy": linuxPolicy(), "x-frame-options": "DENY" } });
  if (url.pathname === "/linux/app.js") return new Response(head ? null : CLIENT, { headers: { ...BASE, "content-type": JS, "cache-control": "no-store" } });
  return serveAsset(req, env.LINUX_ASSETS, asset!, head);
}

/** One allow-listed asset from the bucket: all of it, or one range (bytes=a-b, a- or -n; nothing else). */
async function serveAsset(req: Request, bucket: R2Bucket, path: string, head: boolean): Promise<Response> {
  const want = ASSETS[path];
  const headers: Record<string, string> = { ...BASE, "content-type": want.type, "accept-ranges": "bytes", "cache-control": "private, max-age=31536000, immutable" };
  const meta = await bucket.head(keyOf(path));
  // (the bucket's object must be the one listed: a missing or different-sized one is never served)
  if (!meta || meta.size !== want.size) return plain(502, "asset unavailable\n");
  headers.etag = meta.httpEtag;
  const size = meta.size, rh = req.headers.get("range");
  if (rh === null) {
    if (head) return new Response(null, { headers: { ...headers, "content-length": String(size) } });
    const obj = await bucket.get(keyOf(path));
    if (!obj?.body) return plain(502, "asset unavailable\n");
    return new Response(obj.body, { headers: { ...headers, "content-length": String(size) } });
  }
  const m = /^bytes=(\d*)-(\d*)$/.exec(rh.trim());
  let start: number, end: number;
  if (!m || (m[1] === "" && m[2] === "")) return plain(416, "one range only: bytes=a-b, a- or -n\n", { "content-range": `bytes */${size}` });
  if (m[1] === "") {
    const n = Number(m[2]);
    if (n === 0) return plain(416, "an empty range\n", { "content-range": `bytes */${size}` });
    start = Math.max(0, size - n); end = size - 1;
  } else {
    start = Number(m[1]); end = m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1);
    if (start >= size || end < start) return plain(416, "out of range\n", { "content-range": `bytes */${size}` });
  }
  const length = end - start + 1;
  const range = { ...headers, "content-range": `bytes ${start}-${end}/${size}`, "content-length": String(length) };
  if (head) return new Response(null, { status: 206, headers: range });
  const obj = await bucket.get(keyOf(path), { range: { offset: start, length } });
  if (!obj?.body) return plain(502, "asset unavailable\n");
  return new Response(obj.body, { status: 206, headers: range });
}
