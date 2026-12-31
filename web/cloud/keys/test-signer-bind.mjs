// ci: web-runner order=354 runner=bun chrome
// The signer page's bind mode (web/cloud/keys/page/, /fleet/#bind; the Dec 12 path, piece 7, PR 4; the security
// review's B1, B3, B4, B8), end to end in headless Chromium under the real names: the signer at
// https://keys-dev.sagebrush.space, the site's hosts page at https://dev.sagebrush.space, and a stranger at
// https://evil.test, each served here over TLS (a certificate made for the run, Chromium's host-resolver rules mapping
// the names to this server), so every origin the page compares is exactly the one it compares in production.
// A stand-in for the signer's API verifies each chain entry with the fleet core.
//   - the site opens /fleet/#bind, gets "ready", sends its key and request; the person sees the site, the fleet, the
//     key's fingerprint and the expiry, and clicks Allow: one bind entry the core applies (channel-sign, 7 days), and
//     "done" with the binding id, to the site only; a rebind supersedes the first binding.
//   - ignored, never shown: a request from another origin, from another window of the site's own origin, for
//     another fleet, or of the wrong shape; refused: a key that isn't one; "Don't allow" sends nothing to the server.
//   CHROME=chromium bun web/cloud/keys/test-signer-bind.mjs
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devtoolsPort } from "../../test-port.mjs";
import { PAGE_CSS, PAGE_HTML, PAGE_JS } from "./page.gen.ts";
import { PAGE_CSP } from "./keys.ts";

let failures = 0;
const ok = (c, msg, detail) => { console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 500) : "")); if (!c) failures++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const td = new TextDecoder();

const core = await import("../../workspace/fleet/core/index.mjs");
const fleetSchema = (await import("../../workspace/fleet/fleet.schema.json", { with: { type: "json" } })).default;
const reasons = (await import("../../workspace/fleet/reasons.json", { with: { type: "json" } })).default;
core.useCrypto(core.webCrypto());
core.useSchemas((n) => ({ "fleet.schema.json": fleetSchema, "reasons.json": reasons })[n]);
const AUD = "https://dev.sagebrush.space", ACCOUNT = "acct-bind-1";
const SIGNER = "https://keys-dev.sagebrush.space", SITE = "https://dev.sagebrush.space", EVIL = "https://evil.test";

// ---- a certificate for the three names, for this run only
const dir = mkdtempSync(join(tmpdir(), "sb-signer-bind-"));
execFileSync("openssl", ["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:P-256", "-nodes", "-keyout", join(dir, "k.pem"), "-out", join(dir, "c.pem"), "-days", "1",
  "-subj", "/CN=keys-dev.sagebrush.space", "-addext", "subjectAltName=DNS:keys-dev.sagebrush.space,DNS:dev.sagebrush.space,DNS:evil.test"], { stdio: "ignore" });

// ---- the signer's stand-in API, and the two other origins' pages
// (a sign-in time stays put between reads, as the service's does: signedInAt, or reauthAt once the test signs in again)
const S = { fleet: null, chain: [], state: null, requests: [], reauthAge: 1000, signedInAt: Date.now() };
const json = (status, v) => new Response(JSON.stringify(v), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
// (the site's hosts page, as a stand-in for fleet2's: opens the signer, keeps what it hears, sends what the test asks)
const OPENER = `<!doctype html><script>
window.heard = [];
window.addEventListener("message", (e) => { if (e.origin === ${JSON.stringify(SIGNER)}) window.heard.push(e.data); });
window.openSigner = () => { window.w = window.open(${JSON.stringify(SIGNER + "/fleet/#bind")}, "signer"); return true; };
window.newKey = async () => { const k = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]); const raw = new Uint8Array(await crypto.subtle.exportKey("raw", k.publicKey));
  const b64 = (u) => btoa(String.fromCharCode(...u)).replace(/\\+/g, "-").replace(/\\//g, "_").replace(/=+$/, ""); return { key: b64(raw), request: b64(crypto.getRandomValues(new Uint8Array(32))) }; };
window.send = (m) => { window.w.postMessage(m, ${JSON.stringify(SIGNER)}); return true; };
</script><body></body>`;
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", tls: { cert: readFileSync(join(dir, "c.pem"), "utf8"), key: readFileSync(join(dir, "k.pem"), "utf8") }, async fetch(req) {
  const url = new URL(req.url), host = req.headers.get("host") ?? "";
  if (host.startsWith("dev.sagebrush.space") || host.startsWith("evil.test")) return new Response(OPENER, { headers: { "content-type": "text/html", "cache-control": "no-store" } });
  const body = req.method === "POST" ? new Uint8Array(await req.arrayBuffer()) : null;
  S.requests.push({ method: req.method, url: url.pathname, body: body ? td.decode(body) : "" });
  const page = { "/fleet/": [PAGE_HTML, "text/html; charset=utf-8"], "/fleet/fleet.js": [PAGE_JS, "text/javascript"], "/fleet/fleet.css": [PAGE_CSS, "text/css"] }[url.pathname];
  if (page) return new Response(page[0], { headers: { "content-security-policy": PAGE_CSP, "x-frame-options": "DENY", "cache-control": "no-store", "content-type": page[1] } });
  if (url.pathname === "/blank") return new Response("<!doctype html>", { headers: { "content-type": "text/html" } });
  switch (url.pathname) {
    case "/api/fleet/v1/session": if (S.sessionFailOnce) { S.sessionFailOnce = false; return json(503, {}); } if (S.signedOut) return json(401, { error: "unauthenticated" }); return json(200, { account: S.account ?? ACCOUNT, reauth_ms: S.reauthAt ?? (S.reauthAge > 60_000 ? Date.now() - S.reauthAge : S.signedInAt), now_ms: Date.now(), fresh_ms: 5 * 60_000 });
    case "/api/fleet/v1/fleet": return S.fleet ? json(200, { fleet: S.fleet, aud: AUD }) : json(404, { error: "no_fleet" });
    case "/api/fleet/v1/chain": {
      if (req.method === "GET") {
        S.reads = (S.reads ?? 0) + 1;
        if (S.sent && (S.chainDown || S.reads > (S.downAfter || Infinity))) return json(503, {});
        // (S.downReads: so many reads after the POST fail)
        if (S.sent && S.downReads > 0) { S.downReads--; return json(503, {}); }
        const after = url.searchParams.has("after") ? Number(url.searchParams.get("after")) : -1;
        // (S.lateReads: so many reads after the POST don't show its entry yet)
        const held = S.sent && S.lateReads > 0 ? (S.lateReads--, S.chain.slice(0, S.sent)) : S.chain;
        return new Response(core.chainPageBody({ head: held.length - 1, entries: held.map((bytes, seq) => ({ seq, bytes })).filter((r) => r.seq > after) }, after), { headers: { "content-type": "application/json" } });
      }
      const fleet = core.parseCanonical(body)?.body?.fleet;
      // (S.answer: what this POST answers in place of its own answer, once; S.keep: whether its entry is kept first)
      if (S.answer) {
        const answer = S.answer;
        S.answer = null; S.sent = S.chain.length; S.reads = 0;
        if (S.keep) { S.state = (await core.applyChainEntry(S.state, body, { aud: AUD, fleet })).state; S.chain.push(td.decode(body)); }
        await S.before?.();
        return answer();
      }
      try {
        S.state = (await core.applyChainEntry(S.state, body, { aud: AUD, fleet })).state;
        S.chain.push(td.decode(body)); S.fleet ??= fleet;
        return json(200, { seq: S.state.seq });
      } catch (e) { return json(400, { error: e?.code ?? "bad_form" }); }
    }
  }
  return new Response("", { status: 404 });
} });

const profile = mkdtempSync(join(tmpdir(), "sb-signer-bind-chrome-"));
const rules = ["keys-dev.sagebrush.space", "dev.sagebrush.space", "evil.test"].map((h) => `MAP ${h} 127.0.0.1:${server.port}`).join(", ");
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--disable-popup-blocking", "--remote-debugging-port=0", `--user-data-dir=${profile}`,
  `--host-resolver-rules=${rules}`, "--ignore-certificate-errors", "about:blank"], { stdio: "ignore" });
const cdp = await devtoolsPort(profile, undefined, { child: chrome });

/** A DevTools session on a target (a tab we made, or the popup a page opened). */
async function attach(t) {
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let n = 0; const waiting = new Map();
  const P = { loads: 0, id: t.id };
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); } else if (m.method === "Page.loadEventFired") P.loads++; };
  P.send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
  await P.send("Page.enable"); await P.send("Runtime.enable");
  P.ev = async (expression) => { const r = await P.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r?.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r?.result?.value; };
  P.until = async (expr, ms = 15000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await P.ev(expr).catch(() => false)) return; await sleep(100); } const st = await P.ev(`document.getElementById("status")?.textContent ?? document.title`).catch(() => "?"); throw new Error(`timeout: ${expr} (${st})`); };
  P.go = async (url) => { const k = P.loads; await P.send("Page.navigate", { url }); for (const t0 = Date.now(); P.loads === k && Date.now() - t0 < 15000; ) await sleep(50); };
  P.click = (text) => P.ev(`(() => { const b = [...document.querySelectorAll("button")].find((x) => x.textContent === ${JSON.stringify(text)} && !x.disabled); if (!b) return false; b.click(); return true; })()`);
  P.close = () => fetch(`http://127.0.0.1:${cdp}/json/close/${t.id}`).catch(() => {});
  return P;
}
const tab = async (url) => { const t = await (await fetch(`http://127.0.0.1:${cdp}/json/new?about:blank`, { method: "PUT" })).json(); const P = await attach(t); if (url) await P.go(url); return P; };
/** The signer popup a page opened (its target, attached). */
async function popup(not) {
  for (const t0 = Date.now(); Date.now() - t0 < 15000; await sleep(100)) {
    const t = (await (await fetch(`http://127.0.0.1:${cdp}/json/list`)).json()).find((x) => x.type === "page" && x.url.startsWith(SIGNER + "/fleet/") && x.id !== not);
    if (t) return attach(t);
  }
  throw new Error("no signer popup");
}
const closePopups = async () => { for (const t of (await (await fetch(`http://127.0.0.1:${cdp}/json/list`)).json()).filter((x) => x.url.startsWith(SIGNER))) await fetch(`http://127.0.0.1:${cdp}/json/close/${t.id}`).catch(() => {}); await sleep(300); };
const chainPosts = () => S.requests.filter((r) => r.method === "POST" && r.url === "/api/fleet/v1/chain").length;

try {
  // ---- a fleet, created on the signer page (the create flow, as the person does it)
  const C = await tab(`${SIGNER}/fleet/`);
  await C.until(`[...document.querySelectorAll("button")].some((b) => b.textContent === "Create my fleet")`);
  await C.click("Create my fleet");
  await C.until(`!!document.querySelector(".recovery")`);
  await C.close();
  const fleet = S.fleet;
  ok(!!fleet && S.chain.length === 1, "setup: a fleet created on the signer page");

  // ---- the site binds its key: ready, request, the Allow screen, Allow, done
  const W = await tab(`${SITE}/`);
  await W.ev(`openSigner()`);
  const P1 = await popup();
  await W.until(`heard.some((m) => m.type === "sagebrush.bind.ready")`);
  const k1 = await W.ev(`newKey()`);
  await W.ev(`send(${JSON.stringify({ type: "sagebrush.bind.request", fleet, ...k1 })})`);
  await P1.until(`[...document.querySelectorAll("button")].some((b) => b.textContent === "Allow")`);
  const screen = await P1.ev(`document.getElementById("app").textContent`);
  const fp = core.showFingerprint(await core.sha256(core.unb64(k1.key, 32)));
  ok(screen.includes(SITE) && screen.includes(fleet) && screen.includes("Key fingerprint: " + fp) && /Until: /.test(screen) && chainPosts() === 1, "B-7/B3: the Allow screen names the site's origin, the fleet, the key's fingerprint and the expiry; nothing is sent before the click", screen.slice(0, 300));
  await P1.click("Allow");
  await W.until(`heard.some((m) => m.type === "sagebrush.bind.done")`);
  const done = (await W.ev(`heard`)).find((m) => m.type === "sagebrush.bind.done");
  const b1 = S.state.bindings.get(done.binding);
  const entry = core.parseCanonical(core.enc(S.chain[1])).body;
  ok(b1 && b1.seq_ended === null && entry.op === "bind" && entry.bound.length === 1 && entry.bound[0].purpose === "channel-sign" && entry.bound[0].key === k1.key && entry.request === k1.request && done.fleet === fleet && done.not_after_ms === entry.not_after_ms && entry.not_after_ms - entry.at_ms === 7 * 24 * 60 * 60_000, "B-8: Allow: one bind entry the core applies (channel-sign, the site's key and request, 7 days), and 'done' with its id to the site", { done, entry: entry && { op: entry.op, bound: entry.bound } });
  // ---- a rebind supersedes the first binding
  await closePopups();
  await W.ev(`(heard.length = 0, openSigner())`);
  const P2 = await popup();
  await W.until(`heard.some((m) => m.type === "sagebrush.bind.ready")`);
  const k2 = await W.ev(`newKey()`);
  await W.ev(`send(${JSON.stringify({ type: "sagebrush.bind.request", fleet, ...k2 })})`);
  await P2.until(`[...document.querySelectorAll("button")].some((b) => b.textContent === "Allow")`);
  await P2.click("Allow");
  await W.until(`heard.some((m) => m.type === "sagebrush.bind.done")`);
  const done2 = (await W.ev(`heard`)).find((m) => m.type === "sagebrush.bind.done");
  ok(S.state.bindings.get(done.binding)?.seq_ended === 2 && S.state.bindings.get(done2.binding)?.seq_ended === null, "B-9: a rebind supersedes this device's live binding in the same entry (one binding per browser)");
  // ---- ignored: another origin, another window of the site's origin, another fleet, the wrong shape
  const ignoredCase = async (what, act) => {
    await closePopups();
    await W.ev(`(heard.length = 0, openSigner())`);
    const P = await popup();
    await W.until(`heard.some((m) => m.type === "sagebrush.bind.ready")`);
    const before = chainPosts();
    await act(P);
    await sleep(1200);
    const st = { buttons: await P.ev(`[...document.querySelectorAll("button")].map((b) => b.textContent)`), text: await P.ev(`document.getElementById("app").textContent`) };
    ok(st.buttons.length === 0 && /Waiting for your computers page/.test(st.text) && chainPosts() === before, `B-10/B1: ${what}: ignored, nothing shown, nothing sent`, st);
    return P;
  };
  const kx = await W.ev(`newKey()`);
  // (a stranger's page that opened the signer itself: the signer's opener is the stranger, so only the ORIGIN check
  //  stands between its request and the Allow screen; the stranger's own popup is the one checked)
  {
    await closePopups();
    const E = await tab(`${EVIL}/`);
    await E.ev(`(window.w = window.open(${JSON.stringify(SIGNER + "/fleet/#bind")}, "signer"), true)`);
    const PE = await popup();
    await PE.until(`/Waiting for your computers page/.test(document.getElementById("app").textContent)`);
    const before = chainPosts();
    await E.ev(`send(${JSON.stringify({ type: "sagebrush.bind.request", fleet, ...kx })})`);
    await sleep(1200);
    const st = { buttons: await PE.ev(`[...document.querySelectorAll("button")].map((b) => b.textContent)`), text: await PE.ev(`document.getElementById("app").textContent`) };
    ok(st.buttons.length === 0 && /Waiting for your computers page/.test(st.text) && chainPosts() === before, "B-10/B1: a request from another origin (a stranger that opened the signer itself): ignored, nothing shown, nothing sent", st);
    await E.close();
  }
  // (another window of the site's own origin: an iframe in the site page posting to the signer's window: same origin,
  //  another source, so only the SOURCE check stands between it and the Allow screen)
  await ignoredCase("a request from another window of the site's own origin (an iframe, not the opener)", () => W.ev(`new Promise((ok) => {
    const f = document.createElement("iframe"); f.srcdoc = "<p>frame</p>";
    f.onload = () => { f.contentWindow.eval("parent.w.postMessage(" + JSON.stringify(${JSON.stringify({ type: "sagebrush.bind.request", fleet, ...kx })}) + ", " + JSON.stringify(${JSON.stringify(SIGNER)}) + ")"); ok(true); };
    document.body.append(f);
  })`));
  await ignoredCase("a request for another fleet", () => W.ev(`send(${JSON.stringify({ type: "sagebrush.bind.request", fleet: "a".repeat(26), ...kx })})`));
  await ignoredCase("a request with an extra field", () => W.ev(`send(${JSON.stringify({ type: "sagebrush.bind.request", fleet, ...kx, purpose: "e2e-sign" })})`));
  await ignoredCase("a request of another type", () => W.ev(`send(${JSON.stringify({ type: "sagebrush.bind.other", fleet, ...kx })})`));
  // ---- refused: a key that isn't one (and a request of the wrong length): "refused" to the site, nothing sent
  for (const [what, bad] of [["a 31-byte key", { key: core.b64(new Uint8Array(31).fill(3)), request: kx.request }], ["a 31-byte request", { key: kx.key, request: core.b64(new Uint8Array(31).fill(3)) }]]) {
    await closePopups();
    await W.ev(`(heard.length = 0, openSigner())`);
    await popup();
    await W.until(`heard.some((m) => m.type === "sagebrush.bind.ready")`);
    const before = chainPosts();
    await W.ev(`send(${JSON.stringify({ type: "sagebrush.bind.request", fleet, ...bad })})`);
    await W.until(`heard.some((m) => m.type === "sagebrush.bind.refused")`);
    ok(chainPosts() === before, `B-11/B8: ${what}: refused to the site, nothing sent`);
  }
  // (an Allow screen for a new key, opened by the site)
  const openAllow = async () => {
    await closePopups();
    await W.ev(`(heard.length = 0, openSigner())`);
    const Q = await popup();
    await W.until(`heard.some((m) => m.type === "sagebrush.bind.ready")`);
    await W.ev(`send(${JSON.stringify({ type: "sagebrush.bind.request", fleet, ...(await W.ev(`newKey()`)) })})`);
    await Q.until(`[...document.querySelectorAll("button")].some((b) => b.textContent === "Allow")`);
    return Q;
  };
  const untilText = (Q) => Q.ev(`[...document.querySelectorAll("#app p")].find((p) => p.textContent.startsWith("Until: "))?.textContent`);
  const doneMatchesShown = async (Q) => {
    const d = (await W.ev(`heard`)).find((m) => m.type === "sagebrush.bind.done");
    const e = core.parseCanonical(core.enc(S.chain[S.chain.length - 1])).body;
    const end = Number(await Q.ev(`[...document.querySelectorAll("#app p")].find((p) => p.textContent.startsWith("Until: "))?.dataset.end`));
    return !!d && d.not_after_ms === e.not_after_ms && d.not_after_ms === end && (await Q.ev(`"Until: " + new Date(${d.not_after_ms}).toLocaleString()`)) === (await untilText(Q));
  };
  // ---- the Codex review, #2 and #1: the sign-in runs out while the Allow screen is open: Allow signs nothing and
  // offers a sign-in in a new tab (this window keeps the request); after it, the end is shown anew, then Allow binds
  {
    const Q = await openAllow();
    const before = chainPosts();
    S.reauthAge = 10 * 60_000;
    await Q.click("Allow");
    await Q.until(`/Sign in again first/.test(document.getElementById("status").textContent)`);
    const link = await Q.ev(`(() => { const a = [...document.querySelectorAll("#app a")].find((x) => /Sign in again/.test(x.textContent)); return a && !a.closest("[hidden]") ? { href: a.getAttribute("href"), target: a.target, rel: a.rel } : null; })()`);
    ok(chainPosts() === before && link?.href === "/auth/login?return=%2Ffleet%2F&reauth=1" && link.target === "_blank" && /noopener/.test(link.rel) && (await Q.ev(`[...document.querySelectorAll("button")].some((b) => b.textContent === "Allow" && !b.disabled)`)), "B-14/#2,#1: a sign-in that ran out on the Allow screen: nothing signed or sent; Sign in again opens a new tab back to /fleet/; Allow stays", link);
    await sleep(50); S.reauthAt = Date.now(); S.reauthAge = 1000; // (signed in again, in that tab, after the end was shown)
    await Q.click("Allow");
    await Q.until(`/end time was updated/.test(document.getElementById("status").textContent)`);
    const mid = chainPosts();
    await Q.click("Allow");
    await W.until(`heard.some((m) => m.type === "sagebrush.bind.done")`);
    S.reauthAt = undefined;
    ok(mid === before && chainPosts() === before + 1 && (await doneMatchesShown(Q)), "B-14/#1: after signing in again, the end is shown anew first; the next Allow binds, ending exactly when shown");
  }
  // ---- #3: two minutes between the Allow screen and the click: the end is shown anew, nothing signed; then the binding
  // ends exactly when shown
  {
    const Q = await openAllow();
    const before = chainPosts(), first = await untilText(Q);
    await Q.ev(`(() => { const d = Date.now.bind(Date); Date.now = () => d() + 120_000; return true; })()`);
    await Q.click("Allow");
    await Q.until(`/end time was updated/.test(document.getElementById("status").textContent)`);
    const second = await untilText(Q);
    ok(chainPosts() === before && second !== first, "B-15/#3: a click two minutes after the end was shown: the end is shown anew, nothing signed", { first, second });
    await Q.click("Allow");
    await W.until(`heard.some((m) => m.type === "sagebrush.bind.done")`);
    ok(await doneMatchesShown(Q), "B-15/#3: the binding's not_after (signed and in 'done') is exactly the end shown");
  }
  // ---- the Codex review's final round: this browser's clock 280 s behind the service's (inside the 300 s skew it
  // accepts): signing in again on the Allow screen still ends in a binding, never a loop of "updated"
  {
    await closePopups();
    await W.ev(`(heard.length = 0, openSigner())`);
    const Q = await popup();
    await W.until(`heard.some((m) => m.type === "sagebrush.bind.ready")`);
    await Q.ev(`(() => { const d = Date.now.bind(Date); Date.now = () => d() - 280_000; return true; })()`);
    await W.ev(`send(${JSON.stringify({ type: "sagebrush.bind.request", fleet, ...(await W.ev(`newKey()`)) })})`);
    await Q.until(`[...document.querySelectorAll("button")].some((b) => b.textContent === "Allow")`);
    const before = chainPosts();
    S.reauthAge = 10 * 60_000;
    await Q.click("Allow");
    await Q.until(`/Sign in again first/.test(document.getElementById("status").textContent)`);
    S.reauthAt = Date.now(); S.reauthAge = 1000; // (signed in again, in another tab)
    await Q.click("Allow");
    await Q.until(`/end time was updated/.test(document.getElementById("status").textContent)`);
    await Q.click("Allow");
    await W.until(`heard.some((m) => m.type === "sagebrush.bind.done")`, 10000);
    S.reauthAt = undefined;
    ok(chainPosts() === before + 1 && (await doneMatchesShown(Q)), "B-16: a browser clock 280 s behind the service's: after signing in again, the end is shown anew once, then Allow binds (no loop)");
  }
  // ---- #6802: signed in with another account between the Allow screen and the click: nothing signed or sent, and the
  // site hears "refused"
  {
    const Q = await openAllow();
    const before = chainPosts();
    S.account = "acct-test-2";
    await Q.ev(`(() => { if (!window.__signCount) { const o = SubtleCrypto.prototype.sign; window.__signs = 0; SubtleCrypto.prototype.sign = function (...a) { window.__signs++; return o.apply(this, a); }; window.__signCount = true; } window.__signs = 0; return true; })()`);
    await Q.click("Allow");
    await W.until(`heard.some((m) => m.type === "sagebrush.bind.refused")`);
    const r = (await W.ev(`heard`)).find((m) => m.type === "sagebrush.bind.refused");
    ok(chainPosts() === before && (await Q.ev(`window.__signs`)) === 0 && r?.reason === "failed" && /no longer signed in/.test(await Q.ev(`document.getElementById("status").textContent`)), "B-18/#6802: another account at the Allow click: nothing signed (no signing call) or sent; the site hears refused", { r });
    S.account = undefined;
  }
  // ---- B-19/#7870: the answer to the binding's POST is lost, or isn't one. Kept by the server or not, only the fleet's
  // chain says: "Not allowed" is said for a refusal alone
  {
    const statusText = (Q) => Q.ev(`document.getElementById("status").textContent`);
    const gone = () => json(503, {}), fork = () => json(409, { error: "chain_fork" }), no = () => json(403, { error: "device_tier" }), moved = () => json(409, { error: "session_changed" });
    const allowed = /^Allowed\./, unconfirmed = /^Not confirmed: .*doesn't show it so far\. Reload your computers page/, unread = /^Not confirmed: .*couldn't be checked \(.*503.*\)\. Reload your computers page/;
    for (const [what, set, says, reads] of [
      ["kept, then a 503", { answer: gone, keep: true }, allowed, 1],
      ["kept, then a 409 (the entry sent twice)", { answer: fork, keep: true }, allowed, 1],
      ["kept, and on the chain only at the second read", { answer: gone, keep: true, lateReads: 1 }, allowed, 2],
      ["kept, then a 503, and the chain can't be read", { answer: gone, keep: true, chainDown: true }, unread, 2],
      ["kept, a 409, and the one chain read that succeeds is stale", { answer: fork, keep: true, downReads: 1, lateReads: 1 }, unconfirmed, 2],
      ["kept, a 409, and only the stale read comes first", { answer: fork, keep: true, lateReads: 1, downAfter: 1 }, unread, 2],
      ["not kept, a 503", { answer: gone, keep: false }, unconfirmed, 2],
      ["not kept, a 409", { answer: fork, keep: false }, /^Not allowed: the server refused \(chain_fork\)\.$/, 2],
      ["not kept, another sign-in", { answer: moved, keep: false, chainDown: true }, /^Not allowed: the server refused \(session_changed\)\.$/, 1],
      ["not kept, a refusal", { answer: no, keep: false }, /^Not allowed: the server refused \(device_tier\)\.$/, 1],
    ]) {
      const Q = await openAllow();
      const before = chainPosts();
      Object.assign(S, { lateReads: 0, downReads: 0, downAfter: 0, chainDown: false, ...set });
      await Q.click("Allow");
      await W.until(`heard.some((m) => m.type === "sagebrush.bind.done" || m.type === "sagebrush.bind.refused")`);
      const m = (await W.ev(`heard`)).at(-1), text = await statusText(Q), n = S.reads;
      Object.assign(S, { sent: 0, lateReads: 0, downReads: 0, downAfter: 0, chainDown: false });
      const e = core.parseCanonical(core.enc(S.chain[S.chain.length - 1])).body;
      ok(says.test(text) && chainPosts() === before + 1 && n === reads && (says === allowed ? m.type === "sagebrush.bind.done" && m.binding === e.binding : m.type === "sagebrush.bind.refused" && m.reason === "failed"),
        `B-19/#7870: ${what}: ${says === allowed ? "Allowed, 'done' to the site" : says.source.startsWith("^Not allowed") ? "Not allowed" : "Not confirmed, never Not allowed"}`, { text, m, n });
    }
    // (two Allow windows for the same browser key: the second's binding, made while the first still waits for its answer,
    //  replaces the first's. The first was allowed: never "Not allowed", nor "doesn't show it")
    for (const [what, answer] of [["409", fork], ["503", gone]]) {
      const key = await W.ev(`newKey()`), again = { key: key.key, request: (await W.ev(`newKey()`)).request };
      const V = await tab(`${SITE}/`);
      const open2 = async (T, k, not) => {
        await T.ev(`(heard.length = 0, openSigner())`);
        const Q = await popup(not);
        await T.until(`heard.some((m) => m.type === "sagebrush.bind.ready")`);
        await T.ev(`send(${JSON.stringify({ type: "sagebrush.bind.request", fleet, ...k })})`);
        await Q.until(`[...document.querySelectorAll("button")].some((b) => b.textContent === "Allow")`);
        return Q;
      };
      await closePopups();
      const Q1 = await open2(W, key);
      let second = null;
      S.before = async () => {
        S.before = null; S.sent = 0;
        const Q2 = await open2(V, again, Q1.id);
        await Q2.click("Allow");
        await V.until(`heard.some((m) => m.type === "sagebrush.bind.done")`);
        second = await statusText(Q2);
      };
      Object.assign(S, { answer, keep: true });
      await Q1.click("Allow");
      await W.until(`heard.some((m) => m.type === "sagebrush.bind.done" || m.type === "sagebrush.bind.refused")`);
      const text = await statusText(Q1), m = (await W.ev(`heard`)).at(-1);
      S.sent = 0;
      ok(/^Allowed, but your fleet has replaced or ended this permission since\./.test(text) && m.type === "sagebrush.bind.done" && allowed.test(second ?? ""), `B-19/#7870: kept, replaced from a second window, then a ${what}: Allowed, and replaced since`, { text, m, second });
      await V.close();
    }
    // (no answer at all: the connection fails once the entry is with the server)
    const Q = await openAllow();
    const before = chainPosts();
    await Q.ev(`(() => { const f = window.fetch; window.fetch = async (u, o) => { const r = await f(u, o); if (o?.method === "POST") { window.fetch = f; throw new TypeError("Failed to fetch"); } return r; }; return true; })()`);
    await Q.click("Allow");
    await W.until(`heard.some((m) => m.type === "sagebrush.bind.done" || m.type === "sagebrush.bind.refused")`);
    const text = await statusText(Q), m = (await W.ev(`heard`)).at(-1);
    ok(allowed.test(text) && m.type === "sagebrush.bind.done" && chainPosts() === before + 1, "B-19/#7870: kept, and the connection fails: Allowed, 'done' to the site", { text, m });
  }
  // ---- "Don't allow": refused, nothing sent
  await closePopups();
  await W.ev(`(heard.length = 0, openSigner())`);
  const P3 = await popup();
  await W.until(`heard.some((m) => m.type === "sagebrush.bind.ready")`);
  const before = chainPosts();
  await W.ev(`send(${JSON.stringify({ type: "sagebrush.bind.request", fleet, ...(await W.ev(`newKey()`)) })})`);
  await P3.until(`[...document.querySelectorAll("button")].some((b) => b.textContent === "Don't allow")`);
  await P3.click("Don't allow");
  await W.until(`heard.some((m) => m.type === "sagebrush.bind.refused")`);
  ok(chainPosts() === before && (await W.ev(`heard`)).find((m) => m.type === "sagebrush.bind.refused")?.reason === "declined", "B-12: Don't allow: 'refused' (declined) to the site, nothing sent");
  // ---- B-17: not signed in at all when the hosts page opens #bind (the Dec 9 rehearsal: a sign-in in the popup itself
  //  landed on the plain page, its pair form, and the hosts page saw the window close). The sign-in goes in a tab of
  //  its own: this window keeps #bind and its opener, shows no pair form, and after "I've signed in: continue" the bind
  //  goes through as ever
  {
    await closePopups();
    S.signedOut = true;
    await W.ev(`(heard.length = 0, openSigner())`);
    const P4 = await popup();
    await P4.until(`[...document.querySelectorAll("a")].some((a) => a.textContent === "Sign in (opens a new tab)")`);
    const link = await P4.ev(`(() => { const a = [...document.querySelectorAll("a")].find((x) => x.textContent === "Sign in (opens a new tab)"); return { href: a.getAttribute("href"), target: a.target, rel: a.rel }; })()`);
    const kept = await P4.ev(`location.hash === "#bind" && !!window.opener && !document.getElementById("app").textContent.includes("Pair a machine")`);
    ok(link.target === "_blank" && /noopener/.test(link.rel) && link.href.startsWith("/auth/login?") && kept && (await W.ev(`heard.length`)) === 0,
      "B-17: #bind, not signed in: the sign-in opens in a new tab; this window keeps #bind and its opener, shows no pair form, says nothing to the site yet", { link, kept });
    S.signedOut = false;
    S.reauthAt = Date.now();
    // (Codex #7869 round 1: one transient 503 on Continue; the button comes back, and Continue works in this window)
    S.sessionFailOnce = true;
    await P4.click("I've signed in: continue");
    await P4.until(`[...document.querySelectorAll("button")].some((b) => b.textContent === "I've signed in: continue" && !b.disabled)`);
    ok((await W.ev(`heard.length`)) === 0 && (await P4.ev(`location.hash === "#bind" && !!window.opener`)), "B-17: a transient 503 on Continue: Continue is enabled again in the same window, which keeps #bind and its opener");
    await P4.click("I've signed in: continue");
    await W.until(`heard.some((m) => m.type === "sagebrush.bind.ready")`);
    const before = chainPosts();
    await W.ev(`send(${JSON.stringify({ type: "sagebrush.bind.request", fleet, ...(await W.ev(`newKey()`)) })})`);
    await P4.until(`[...document.querySelectorAll("button")].some((b) => b.textContent === "Allow")`);
    await P4.click("Allow");
    await W.until(`heard.some((m) => m.type === "sagebrush.bind.done")`);
    ok(chainPosts() === before + 1, "B-17: after signing in and Continue, the same window binds: 'done' to the site, one entry");
  }
  // ---- the "ready" goes only to the site's origin: a stranger that opened the signer hears nothing
  {
    await closePopups();
    const E = await tab(`${EVIL}/`);
    await E.ev(`(window.w = window.open(${JSON.stringify(SIGNER + "/fleet/#bind")}, "signer"), true)`);
    await popup();
    await sleep(1500);
    ok((await E.ev(`heard.length`)) === 0, "B-13/B1: a stranger that opens the signer hears nothing from it (every message's targetOrigin is the site's)");
  }
} catch (e) {
  ok(false, "the test ran to its end: " + (e?.stack ?? e));
} finally {
  chrome.kill("SIGKILL");
  await sleep(200);
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); rmSync(dir, { recursive: true, force: true });
  server.stop(true);
}
console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
