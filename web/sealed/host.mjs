// What the host of the sealed outputs' frame answers (web/sealed/index.html, web/notebook/sealed-outputs.js; issue #28317).
// It serves that one page and nothing else: no cookie, no other file, a bare 404 for any other path. Which policy the page
// comes with is decided here, from what the browser says of itself with its request:
//   /            outputs run as they are, and may reach no address but this page's own, by any way the browser has
//                (Connection-Allowlist beside the policy, which doesn't close every way);
//   /?from=a,b   the same, and files from the named https hosts, which the person allowed;
//   /still       nothing runs but the page's own script.
// A browser that isn't on the list, or that says it oddly, always gets the last. The page tries besides, before anything of an
// output is there, whether the browser does keep to the list, and runs nothing where it doesn't.

/** The brands tried, each from the version that keeps to the list; on a computer, not on a phone */
export const TRIED = Object.freeze({ "Google Chrome": 152, "Microsoft Edge": 152 });
const SYSTEMS = new Set(["Linux", "macOS", "Windows", "Chrome OS"]);
export const HOSTS_MAX = 12;
export const HOST = /^(?=.{1,253}$)[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/;

/** Whether the request's own headers name a browser that was tried. Chrome's own brand names stand beside a made-up one */
export function triedBrowser(headers, tried = TRIED) {
  const brands = [...(headers.get("sec-ch-ua") ?? "").matchAll(/"([^"]*)";v="(\d{1,4})"/g)];
  return headers.get("sec-ch-ua-mobile") === "?0" && SYSTEMS.has((headers.get("sec-ch-ua-platform") ?? "").replace(/^"|"$/g, ""))
    && brands.length > 0 && brands.length <= 4 && brands.some(([, b, v]) => Object.hasOwn(tried, b) && Number(v) >= tried[b])
    // (one that is built on Chromium and says its own name beside Chrome's is another browser)
    && brands.every(([, b]) => Object.hasOwn(tried, b) || b === "Chromium" || /\bbrand\b|[^\w\s]/i.test(b));
}

/** The page's policy. `from`: https hosts; `ancestors`: the pages that may show it; `hash`: its own script's */
export function sealedPolicy(kind, { from = [], ancestors = ["'self'"], hash }) {
  const at = from.map((h) => ` https://${h}`).join(""), runs = kind !== "still";
  return [
    "default-src 'none'", runs ? `script-src 'unsafe-inline' 'unsafe-eval' data: blob:${at}` : `script-src ${hash}`,
    `style-src 'unsafe-inline' data:${at}`, `img-src data: blob:${at}`, `font-src data: blob:${at}`, `media-src data: blob:${at}`,
    `connect-src ${at.trim() || "'none'"}`, "worker-src 'none'", "frame-src 'none'", "object-src 'none'", "manifest-src 'none'", "form-action 'none'", "base-uri 'none'", "webrtc 'block'",
    "sandbox allow-scripts", `frame-ancestors ${ancestors.join(" ")}`,
  ].join("; ");
}
/** `html`: the page. `hash`: its one script's, as a policy names it ('sha256-...'; counted where the page is built: this module is in a Worker too). `ancestors`: the app's origins. `scripts`: false turns outputs' scripts off for everybody, at once. */
export function sealedResponse(request, { html, hash, ancestors, scripts = true, tried = TRIED }) {
  if (!/^'sha256-[A-Za-z0-9+/]{43}='$/.test(hash)) throw new Error("the page's script has no hash");
  const u = new URL(request.url), names = u.searchParams.get("from");
  if ((request.method !== "GET" && request.method !== "HEAD") || (u.pathname !== "/" && u.pathname !== "/still") || [...u.searchParams.keys()].some((k) => k !== "from")) return new Response(null, { status: 404 });
  const from = names === null ? [] : names.split(",");
  if (from.length > HOSTS_MAX || from.some((h) => !HOST.test(h))) return new Response(null, { status: 404 });
  const runs = scripts && u.pathname === "/" && triedBrowser(request.headers, tried), kind = runs ? (from.length ? "allowed" : "sealed") : "still";
  return new Response(request.method === "HEAD" ? null : html, { headers: {
    "Content-Type": "text/html; charset=utf-8", "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store, no-transform", Vary: "Sec-CH-UA, Sec-CH-UA-Mobile, Sec-CH-UA-Platform",
    "Content-Security-Policy": sealedPolicy(kind, { from: kind === "allowed" ? from : [], ancestors, hash }),
    "Connection-Allowlist": kind === "allowed" ? `(response-origin ${from.map((h) => `"https://${h}/*"`).join(" ")})` : "(response-origin)",
    "Referrer-Policy": "no-referrer", "X-DNS-Prefetch-Control": "off", "Cross-Origin-Resource-Policy": "cross-origin",
    "Cross-Origin-Embedder-Policy": kind === "allowed" ? "credentialless" : "require-corp", "Document-Isolation-Policy": kind === "allowed" ? "isolate-and-credentialless" : "isolate-and-require-corp",
  } });
}
