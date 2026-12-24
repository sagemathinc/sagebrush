// ci: web-runner order=605 runner=bun
// requestBind (fleet-site-key.ts) in headless Chromium across two real origins: the site page and a stand-in for the
// keys page's /fleet/#bind (the signer origin), served with the headers that matter (COOP).
// - From a page with the fleet pages' COOP (same-origin-allow-popups) the popup keeps its opener: 'ready', the request
//   (exact keys, this browser's key, a fresh 32-byte request) and 'done' all arrive.
// - From a page with the notebook page's COOP (same-origin, cross-origin isolated) the popup is severed: requestBind
//   ends "closed". That's why the notebook sends its Allow to the fleet page (#allow) instead of opening the popup itself.
//   bun web/agents/fleet/test-site-bind.mjs
import { join } from "node:path";
import { browser } from "../a14-cases.mjs";

const here = new URL(".", import.meta.url).pathname;
let failures = 0;
const ok = (c, msg, detail) => { console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 600) : "")); if (!c) failures++; };
const built = await Bun.build({ entrypoints: [join(here, "test-site-bind-entry.ts")], target: "browser", format: "esm" });
if (!built.success) throw new Error("didn't build: " + built.logs.join("\n"));
const js = await built.outputs[0].text();
const FLEET = "a".repeat(25) + "a";
const page = `<!doctype html><script type="module">import "/sk.js";</script>`;
// (the site origin: /fleet-like with the fleet pages' COOP, /iso with the notebook page's)
const site = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (r) => {
  const p = new URL(r.url).pathname;
  if (p === "/sk.js") return new Response(js, { headers: { "content-type": "text/javascript", "cross-origin-resource-policy": "same-origin" } });
  const coop = p === "/iso" ? { "cross-origin-opener-policy": "same-origin", "cross-origin-embedder-policy": "require-corp" } : { "cross-origin-opener-policy": "same-origin-allow-popups" };
  return new Response(page, { headers: { "content-type": "text/html", ...coop } });
} });
const siteOrigin = `http://127.0.0.1:${site.port}`;
// (the stand-in signer: answers its opener at exactly the site origin, as the keys page's bind mode does, and checks
//  the request's shape; it says 'done' only for a well-formed request)
let mode = "done";
const signerPage = () => `<!doctype html><script>
  const site = ${JSON.stringify(siteOrigin)};
  addEventListener("message", (ev) => {
    if (ev.origin !== site || ev.source !== opener) return;
    const d = ev.data, keys = Object.keys(d || {}).sort().join();
    const b64 = (s) => typeof s === "string" && /^[A-Za-z0-9_-]{43}$/.test(s);
    const good = keys === "fleet,key,request,type" && d.type === "sagebrush.bind.request" && d.fleet === ${JSON.stringify(FLEET)} && b64(d.key) && b64(d.request);
    if (${JSON.stringify(mode)} === "close") return void close();
    if (${JSON.stringify(mode)} === "failed") return void opener.postMessage({ type: "sagebrush.bind.refused", reason: "failed" }, site);
    opener.postMessage(good ? { type: "sagebrush.bind.done", fleet: d.fleet, binding: "b".repeat(26), not_after_ms: Date.now() + 604800000 } : { type: "sagebrush.bind.refused", reason: "bad_shape" }, site);
  });
  opener && opener.postMessage({ type: "sagebrush.bind.ready" }, site);
</script>`;
const signer = Bun.serve({ port: 0, hostname: "localhost", fetch: () => new Response(signerPage(), { headers: { "content-type": "text/html", "cross-origin-opener-policy": "unsafe-none" } }) });
const signerOrigin = `http://localhost:${signer.port}`;

const B = await browser();
const open = async (path) => { const P = await B.tab(); await P.send("Page.navigate", { url: siteOrigin + path }); await P.until(`window.ready === true`, 15000); return P; };
const bind = (P) => P.ev(`sk.requestBind(${JSON.stringify(FLEET)}, { signerOrigin: ${JSON.stringify(signerOrigin)}, timeoutMs: 20000 })`, { userGesture: true }, 30000);
try {
  const P = await open("/fleet-like");
  const a = await bind(P);
  ok(a && a.done && a.done.binding === "b".repeat(26) && typeof a.request === "string" && a.request.length === 43, "SB-1: from a page with the fleet pages' COOP the popup keeps its opener: ready, the request (exact keys, this key, a fresh request) and done", a);
  const last = await P.ev(`sk.lastRequest(${JSON.stringify(FLEET)})`);
  ok(last === a.request, "SB-1: the request answered is this page's newest, kept with its key (what bindingFor then checks the chain for)", { last, got: a.request });
  ok(await P.ev(`opened.length === 1 && opened[0].win.closed === true`), "SB-1: the keys page's window is closed once it has answered");
  const b = await bind(P);
  ok(b?.request && b.request !== a.request, "SB-2: each attempt sends a fresh request", { a: a.request, b: b?.request });
  const names = await P.ev(`opened.map((o) => o.name)`);
  ok(names.length === 2 && names[0] !== names[1] && names.every((n) => n.startsWith("sagebrush-bind-")), "SB-2: each attempt opens a window of its own name (a reused one would only change a hash, and say nothing)", names);
  const Q = await open("/iso");
  const c = await bind(Q);
  ok(c && c.refused === "closed" && !("request" in c), "SB-3: from a cross-origin isolated page (the notebook page's COOP same-origin) the popup is severed: closed, nothing bound, and no request in the answer (none was sent)", c);
  mode = "failed";
  const d = await bind(P);
  ok(d && d.refused === "failed" && d.request === (await P.ev(`sk.lastRequest(${JSON.stringify(FLEET)})`)), "SB-4: refused after the request was sent: the answer names the request, for the caller to look for in the chain (#7870)", d);
  mode = "close";
  const e = await bind(P);
  ok(e && e.refused === "closed" && e.request === (await P.ev(`sk.lastRequest(${JSON.stringify(FLEET)})`)), "SB-4: the window closed after the request was sent: likewise", e);
} finally { B.close?.(); site.stop(true); signer.stop(true); }
console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
