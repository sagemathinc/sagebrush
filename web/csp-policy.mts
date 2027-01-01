// The site's Content-Security-Policy, for every HTML page: a second line of
// defense (design/security.md).  Were something ever to slip markup past
// web/safe-html.ts and the other checks, no script it brought could run:
// scripts only from this site, and a page's own inline scripts by their
// hashes, and no other site's (security audit G-2: no analytics beacon); no
// plugins, no <base>, no forms.  (Images and fetches may
// come from elsewhere: Markdown's images, ?doc= boards.  The Python worker,
// which compiles to JavaScript, has its own response and so its own policy:
// none.)  Static pages get it from _headers (web/csp.ts writes them); the
// atlas's pages (not served now) from web/atlas/server.ts.
// Framing (security audit G-1): a page may be framed by this site's own pages
// only, and the agents page (frameAncestors 'none') by none at all, so no
// other site can show it in a frame and steer its clicks (its Allow, and
// "Remember this agent").  The pages made to be embedded have policies of
// their own: framePolicy below, and the cloud's LTI pages.
import { LINUX_ORIGINS } from "./linux-origins.mts";

/**
 * The secure WebSocket origins a page may open a machine's channel to (Dec 12 GPU path): a machine's ways in are
 * host-signed wss URLs, verified against the host's certificate before use, and the channel is Noise to the host key
 * pinned in this browser's own verified chain. Only the pages that open a machine get them: the notebook page (its
 * kernel and Files) and the fleet pages (/agents/*, the terminal). RunPod's HTTPS proxy, and Cloudflare quick tunnels
 * (the demo and Plan B way in). Every other page's connect-src is pagePolicy's, without any wss: source.
 */
export const MACHINE_WAYS = Object.freeze(["wss://*.proxy.runpod.net", "wss://*.trycloudflare.com"]);
/**
 * The Linux origins the Agents page may frame: /linux/frame there runs Claude and Codex in the browser in Linux in a tab
 * (launch gate O1, #16718: never on the app origin; web/agents/page/linux-frame.ts, web/workspace/linux-origin.ts).
 * Exact origins, never a pattern. One build serves DEV and PROD, so each one's /agents/ policy names both; a page makes
 * the frame of its own deployment's only (linux-origin.ts), and each frame's own frame-ancestors admits only its own app
 * origin, so it can't render under the other.
 */
export const LINUX_FRAME_ORIGINS = Object.freeze([LINUX_ORIGINS.dev.linux, LINUX_ORIGINS.prod.linux]);
export function machinePagePolicy(scriptHashes: string[] = [], frameAncestors: "'self'" | "'none'" = "'self'"): string {
  return pagePolicy(scriptHashes, frameAncestors).replace(/(^|; )connect-src ([^;]*)/, (_m, at: string, sources: string) => `${at}connect-src ${sources} ${MACHINE_WAYS.join(" ")}`);
}

/**
 * The relays the Agents page may reach the person's hosts through (P1, host/src/relay): exact wss: origins only, no
 * wildcard, from the build's SAGEBRUSH_RELAY_ORIGINS (comma-separated; a self-hosted site names its own relay). The
 * page refuses a pairing link naming any other remote relay (web/workspace/hostlink/pair-url.ts allowedRelay, given
 * the same list as __SB_RELAYS__); a relay on this computer's loopback (ws://127.0.0.1) is allowed as the policy
 * already allows loopback.
 */
export function relayOriginsFrom(v: string | undefined): string[] {
  const out: string[] = [];
  for (const raw of (v ?? "").split(",").map((x) => x.trim()).filter(Boolean)) {
    let u: URL;
    try { u = new URL(raw); } catch { throw new Error(`SAGEBRUSH_RELAY_ORIGINS: ${raw} isn't a URL`); }
    if (u.protocol !== "wss:" || u.origin !== raw.replace(/\/$/, "") || /\*/.test(raw)) throw new Error(`SAGEBRUSH_RELAY_ORIGINS: ${raw} isn't an exact wss: origin`);
    if (!out.includes(u.origin)) out.push(u.origin);
  }
  return out;
}
export const RELAY_ORIGINS: readonly string[] = Object.freeze(relayOriginsFrom(typeof process === "undefined" ? undefined : process.env.SAGEBRUSH_RELAY_ORIGINS));
/**
 * The site hosts whose Agents page may use the relay on its own origin (the hosted relay, web/cloud/hostrelay, mounted
 * on the site under /relay: wss://<host>/relay). Host names, matched exactly against the page's own location when it
 * runs (pair-url.ts pageRelays), from the build's SAGEBRUSH_RELAY_SELF_HOSTS (comma-separated; set it empty for none),
 * by default DEV's host and production's. It is a list of hosts and not a per-mode build constant because one build
 * serves DEV and is then promoted to production byte for byte (web/cloud/deploy/build-release.sh, cloud-prod.yml). Each
 * page allows only the relay on its own origin: DEV's never production's, nor the other way round. The policy needs
 * nothing added: the page's own origin as wss: is 'self' in connect-src (CSP Level 3).
 */
export const DEFAULT_RELAY_SELF_HOSTS = "dev.sagebrush.space,sagebrush.space";
export function relaySelfHostsFrom(v: string | undefined): string[] {
  const out: string[] = [];
  for (const raw of (v ?? DEFAULT_RELAY_SELF_HOSTS).split(",").map((x) => x.trim()).filter(Boolean)) {
    if (!/^(?=.{1,253}$)[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/.test(raw)) throw new Error(`SAGEBRUSH_RELAY_SELF_HOSTS: ${raw} isn't a host name (lower case, no scheme, port or wildcard)`);
    if (!out.includes(raw)) out.push(raw);
  }
  return out;
}
export const RELAY_SELF_HOSTS: readonly string[] = Object.freeze(relaySelfHostsFrom(typeof process === "undefined" ? undefined : process.env.SAGEBRUSH_RELAY_SELF_HOSTS));
/**
 * The Agents page's policy (/agents/*): the machine pages' policy, framed by no page, which may frame the Linux origins,
 * plus the relays' exact origins.
 */
export function agentsPagePolicy(scriptHashes: string[] = [], relays: readonly string[] = RELAY_ORIGINS): string {
  const p = machinePagePolicy(scriptHashes, "'none'").replace(/(^|; )frame-src 'self'(?=;|$)/, (_m, at: string) => `${at}frame-src 'self' ${LINUX_FRAME_ORIGINS.join(" ")}`);
  return relays.length ? p.replace(/(^|; )connect-src ([^;]*)/, (_m, at: string, sources: string) => `${at}connect-src ${sources} ${relays.join(" ")}`) : p;
}

export function pagePolicy(scriptHashes: string[] = [], frameAncestors: "'self'" | "'none'" = "'self'"): string {
  return [
    "default-src 'self'",
    ["script-src 'self' 'wasm-unsafe-eval'", ...scriptHashes].join(" "),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https: http:",
    "font-src 'self' data:",
    // (and the agent pairing's socket to sagebrush-mcp on this computer, design/workspace-agent-protocol.md §2: the
    // loopback addresses only; `http:` doesn't admit ws:, so without these Chrome refuses the connection)
    "connect-src 'self' data: blob: https: http: ws://127.0.0.1:* ws://localhost:*",
    "worker-src 'self' blob:",
    "media-src 'self' data: blob:",
    "frame-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "manifest-src 'self'",
    `frame-ancestors ${frameAncestors}`,
  ].join("; ");
}

// The desktop app's pages (app/src-tauri/tauri.conf.json "csp": Tauri sends it with each of the app's pages, adding
// the page's inline scripts' hashes, app/src-tauri/src/lib.rs serve_page): the site's page policy, and Tauri's IPC,
// which a page of the app reaches by a request to ipc://localhost (macOS, Linux) or http://ipc.localhost (Windows):
// connect-src ipc: and that origin (http: already admits it; named, so it holds were http: ever narrowed).
// web/test-app-frontend.mjs checks the conf holds exactly this.
export function appPolicy(): string {
  // (the notebook page's policy, as "/" has it: the machines' ways in too, since the app's notebook opens them alike)
  return machinePagePolicy().replace(/(^|; )connect-src ([^;]*)/, (_m, at: string, sources: string) => `${at}connect-src ${sources} ipc: http://ipc.localhost`);
}

// A space in 3D (/space/, web/space): the page's policy, narrowed. It reads and shows this site's files (the viewer,
// its chunks, the engine's worker and modules, a space and a file's text), and one other place: a file's text of
// Sagebrush's own repository, under https://raw.githubusercontent.com/sagemathinc/sagebrush/ (a path, which holds
// because no redirect is followed; web/space/src/read.ts pinnedRaw narrows it further, to the build's own commit).
// No https: in connect-src or img-src beyond that path, and
// no loopback socket (no agent pairing on this page).
export function spacePolicy(scriptHashes: string[] = []): string {
  return pagePolicy(scriptHashes)
    .replace("img-src 'self' data: blob: https: http:", "img-src 'self' data: blob:")
    .replace("connect-src 'self' data: blob: https: http: ws://127.0.0.1:* ws://localhost:*", "connect-src 'self' data: blob: https://raw.githubusercontent.com/sagemathinc/sagebrush/");
}

// A public GitHub repository's notebook or folder page (/gh/..., web/gh): the
// shared-collection page's policy (as given: production's, or a preview's),
// its fetches to the three hosts the page reads GitHub from (the API, raw
// files, jsDelivr's listing when the API is limited: web/gh/source.ts), by
// exact origin, and to no other site (no https: or http:). A policy without
// connect-src is kept as it is: what default-src allows, nothing added.
export const GITHUB_CONNECT = ["https://api.github.com", "https://raw.githubusercontent.com", "https://data.jsdelivr.com"];
export function ghPolicy(policy: string): string {
  return policy.split(";").map((d) => d.trim()).filter(Boolean).map((d) => {
    const [name, ...sources] = d.split(/\s+/);
    return name === "connect-src" ? [name, ...sources.filter((s) => s !== "https:" && s !== "http:"), ...GITHUB_CONNECT].join(" ") : d;
  }).join("; ");
}

// The examples gallery's static pages (/examples/, web/build-examples.ts): data, never code. A page is HTML, its
// pictures data: URLs, and KaTeX's stylesheet and fonts from this site; no script-src, so default-src 'none' refuses
// every script (its JSON-LD is a data block, never run), and the early-alpha notice is static markup. Sandboxed by
// the policy itself: an opaque origin, opened by itself or framed, so the site's storage and cookies are never its;
// no popups or forms. Its one allow- token, allow-downloads, is the page's Download (ZIP) link, which Chrome
// otherwise refuses ("Download is disallowed"); no other example route has one.
// 'self' is still the site in a sandboxed page (Chrome loads KaTeX by it there: web/examples/test-examples-preview.mjs);
// a source with a path needs a host, which would tie the policy to one (web/dist is served from others). KaTeX's
// fonts are fetched with CORS from origin null: web/_headers gives /katex/* Access-Control-Allow-Origin.
const EXAMPLES_DATA = ["default-src 'none'", "img-src data:", "style-src 'unsafe-inline' 'self'", "font-src data: 'self'"];
export function examplesPolicy(): string {
  return ["sandbox allow-downloads", ...EXAMPLES_DATA, "frame-ancestors 'self'", "base-uri 'none'", "form-action 'none'"].join("; ");
}
// The gallery's other files (its catalog, an example's files.json and ZIP), where no rule of a page reaches them:
// never a document, so nothing at all.
export function examplesFilePolicy(): string {
  return "sandbox; default-src 'none'";
}
// A LaTeX document's page (/examples/latex/<slug>/): the same, but not sandboxed, as it frames its rendered document
// (preview.html, in an <iframe sandbox=""> and sandboxed by examplesPolicy too), which allows only a frame of the site
// (frame-ancestors 'self': an opaque-origin parent is refused). Still no script-src: nothing runs at the site's origin.
export function examplesDocumentPolicy(): string {
  return [...EXAMPLES_DATA, "frame-src 'self'", "frame-ancestors 'self'", "base-uri 'none'", "form-action 'none'"].join("; ");
}

// The X-Frame-Options a policy's frame-ancestors means, for browsers without
// frame-ancestors: DENY for 'none', SAMEORIGIN for 'self', and none for any
// other (the embeddable frame's *), whose header would forbid what it allows.
export function frameOptions(policy: string): string | null {
  const fa = /(?:^|;)\s*frame-ancestors\s+([^;]*?)\s*(?:;|$)/.exec(policy)?.[1];
  return fa === "'none'" ? "DENY" : fa === "'self'" ? "SAMEORIGIN" : null;
}

// The shell worker's (web/shell/worker-boot.js; plan-bash-shell r3 §6): a
// dedicated worker gets the policy of its own script's response, so this one
// is the shell's, not the page's.  Its scripts: the bootstrap, from this
// site, and the shell's module, which the bootstrap imports from a blob: URL
// made of bytes the page checked against their package set's pins.  No eval
// (the module needs none: a test runs every command under this policy), no
// network of any kind, no further workers, no forms.
export function shellWorkerPolicy(): string {
  return [
    "default-src 'none'",
    "script-src 'self' blob:",
    "connect-src 'none'",
    "worker-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");
}

// The runner's (web/runner/index.html; design/runner.md): Python's
// interpreter in an opaque-origin sandboxed frame, whose worker (a blob:, or
// in WebKit, which refuses a blob: one there, a data:) inherits this policy.  It may run compiled Python (eval) and WebAssembly;
// it has no network at all (the page fetches what it needs and hands it over),
// no frames, no forms.
// The fallback runtimes' page (web/fallback/index.html; prototype, Dec 11 2026): standard CPython (Pyodide) and GNU R
// (webR) in a frame sandboxed with allow-scripts only (an opaque origin, by this policy's sandbox too). Its scripts only from the two pinned version
// directories (and blob: URLs of bytes it has checked against pinned hashes), its own inline script by hash; it
// connects only to those directories and webR's binary package repository, and loads Octave's side modules from blob URLs.
export const FALLBACK_SOURCES = Object.freeze(["https://cdn.jsdelivr.net/pyodide/v314.0.8/full/", "https://webr.r-wasm.org/v0.6.1/"]);
export const WEBR_PACKAGE_REPO = "https://repo.r-wasm.org/";
export function fallbackPolicy(scriptHashes: string[] = []): string {
  return [
    "default-src 'none'",
    ["script-src 'unsafe-eval' 'wasm-unsafe-eval' blob:", ...FALLBACK_SOURCES, ...scriptHashes].join(" "),
    ["worker-src blob:", ...FALLBACK_SOURCES].join(" "),
    ["connect-src blob:", ...FALLBACK_SOURCES, WEBR_PACKAGE_REPO].join(" "),
    "img-src blob: data:",
    "base-uri 'none'",
    "form-action 'none'",
    // (the opaque origin by the policy itself, not only by the frame's attribute: opened by itself, or framed without
    //  the attribute, it still never runs at the site's origin)
    "sandbox allow-scripts",
    "frame-ancestors 'self'",
  ].join("; ");
}

export function runnerPolicy(scriptHashes: string[] = []): string {
  return [
    "default-src 'none'",
    ["script-src 'unsafe-eval' 'wasm-unsafe-eval' blob:", ...scriptHashes].join(" "),
    "worker-src blob: data:",
    "connect-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'self'",
  ].join("; ");
}

// The isolated output renderer's (web/output-shell; OUT-ISO plan r3): a notebook's
// rich output in a frame sandboxed with allow-scripts only.  Only its own script and
// style run, by their hashes; the sanitized output's style attributes are kept
// (style-src-attr), never a style element or sheet it brings.  No network at all:
// no fetch, worker, frame, object, form or base; pictures and fonts only as data: or
// blob: (what the host admitted and sent).  Hosted, it also names the pages that may
// show it (frame-ancestors, a header only: `ancestors`); as a srcdoc this policy is
// in a meta tag, and the parent's policy applies too.
export function outputShellPolicy(scriptHashes: string[], styleHashes: string[], ancestors: string[] = []): string {
  return [
    "default-src 'none'",
    ["script-src", ...scriptHashes].join(" "),
    ["style-src", ...styleHashes].join(" "),
    "style-src-attr 'unsafe-inline'",
    "img-src data: blob:",
    "font-src data: blob:",
    "connect-src 'none'",
    "worker-src 'none'",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    ...(ancestors.length ? [["frame-ancestors", ...ancestors].join(" ")] : []),
  ].join("; ");
}

/** The text of each inline script a page runs, as the browser reads it (a line ending is a newline, a NUL is U+FFFD);
 * data blocks, such as JSON-LD, never run. */
export function inlineScripts(html: string): string[] {
  const out: string[] = [];
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if (/\bsrc\s*=/i.test(m[1])) continue;
    const type = /\btype\s*=\s*["']?([^"'\s>]+)/i.exec(m[1])?.[1].toLowerCase();
    if (type && !["module", "text/javascript", "application/javascript"].includes(type)) continue;
    out.push(m[2].replace(/\r\n?/g, "\n").replace(/\0/g, "\uFFFD"));
  }
  return out;
}

// A board downloaded as one HTML file (web/board/export.ts), which states its policy itself, in a <meta>: everything
// is in the file, so no source is 'self'.  Its scripts are its own inline ones and the runner's files-mode frame's (a
// srcdoc, which inherits this policy), by their hashes, and the modules and workers it makes from its parts (blob:);
// Python is compiled to JavaScript and WebAssembly (eval).  Styles are inline (KaTeX's, the board's), fonts and
// pictures data: or blob:.  `sites`: where its engine is fetched from; `pictures`: the sites its board's pictures are at.
export function boardFilePolicy(scriptHashes: string[], sites: string[] = [], pictures: string[] = []): string {
  return [
    "default-src 'none'",
    ["script-src blob: 'unsafe-eval' 'wasm-unsafe-eval'", ...scriptHashes].join(" "),
    "style-src 'unsafe-inline'",
    ["img-src data: blob:", ...pictures].join(" "),
    "font-src data:",
    ["connect-src blob:", ...sites].join(" "),
    "worker-src blob:",
    "media-src data: blob:",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");
}
/** The origins of `urls` that a policy can name, each once, in order: http(s), the host letters, digits, "." and "-", all
 * that a policy's host may have (an address with "_" or "~" in its host, or an IPv6 one, no browser takes there). A "." at
 * the host's end is part of its name (Chrome and Safari take it, Firefox doesn't). */
export function policyOrigins(urls: Iterable<string>): string[] {
  const out = new Set<string>();
  for (const url of urls) {
    let u: URL;
    try { u = new URL(url); } catch { continue; }
    if (/^https?:$/.test(u.protocol) && /^[a-z0-9-]+(\.[a-z0-9-]+)*\.?$/.test(u.hostname)) out.add(u.origin);
  }
  return [...out].sort();
}

// The frame a person's own .html file is shown in (/page-frame/, web/page-frame/index.html): the file is in a frame of its
// own inside it, which inherits this. No address at all, neither to nor from; what it draws with is in the file (inline,
// data:, blob:). 'unsafe-inline' is the file's, whose scripts run only where the inner frame's sandbox lets them. base-uri
// about: alone, for links to a place in the file itself. A script could still send something
// out, so it waits for the person (web/agents/page/html-page.ts). The page has the same as a meta tag, and doesn't show a file without.
const PAGE_FRAME = [
  "default-src 'none'", "script-src 'unsafe-inline' 'unsafe-eval' data: blob:", "style-src 'unsafe-inline' data:", "img-src data: blob:", "font-src data: blob:", "media-src data: blob:",
  "worker-src blob:", "connect-src 'none'", "frame-src 'none'", "object-src 'none'", "manifest-src 'none'", "form-action 'none'", "base-uri about:", "webrtc 'block'",
];
export const pageFrameMeta = (): string => PAGE_FRAME.join("; ");
export const pageFramePolicy = (): string => [...PAGE_FRAME, "sandbox allow-scripts", "frame-ancestors 'self'"].join("; ");

// The frame other sites show a board in (/frame/board/; design/frame.md): a
// downloaded board's page, served by this site, sandboxed without
// allow-same-origin, so that it has an opaque origin however a page embeds
// it (with the iframe's sandbox attribute or without): a board another site
// posts to it can never run as this site, nor reach its storage.  That, not
// this policy, is what keeps others' code from the site.  Its scripts are
// what a downloaded file runs: its own inline ones by their hashes, the
// engine's and KaTeX's modules from blob: URLs, and the runner's files-mode
// frame (a srcdoc, which inherits this policy) with its one inline script by
// its hash (`runnerScriptHash`), whose interpreter compiles Python to
// JavaScript (eval).  Popups (its links) open unsandboxed; downloads
// (Download as HTML) are allowed.  Any page may show it.
export function framePolicy(scriptHashes: string[] = [], runnerScriptHash = ""): string {
  return [
    "default-src 'self'",
    ["script-src 'self' 'unsafe-eval' 'wasm-unsafe-eval' blob:", ...scriptHashes, runnerScriptHash].filter(Boolean).join(" "),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https: http:",
    "font-src 'self' data:",
    "connect-src 'self' data: blob: https: http:",
    "worker-src 'self' blob:",
    "media-src 'self' data: blob:",
    "frame-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox allow-downloads",
    "frame-ancestors *",
  ].join("; ");
}
