// ci: web-runner order=610 runner=bun chrome
// The page's side of P1 in headless Chromium, with real WebCrypto and IndexedDB: this browser's device key kept
// non-extractable across loads (exportKey of its private half fails, and no fallback), the Agents page's pairing link
// taken out of the address bar at once with the person asked first and told where a link may come from, a link with
// its pairing in the query refused, and pairing from the page through the relay program to a real host. Signing out
// (the account menu's Sign out) forgets this browser's hosts: the records, the device key and every open host link, in
// this tab and the site's others; signed in again, no hosts, and the old record can't reach the host. Pairings and
// connections under way at a sign-out stop there: no socket, no new key, no dialog left to press; and two tabs' first
// pairings at once aren't a sign-out.
//   CHROME=google-chrome bun web/workspace/hostlink/test-hostlink-page.mjs
import { connect as tcp, createServer } from "node:net";
import { join } from "node:path";
import { browser } from "../../agents/a14-cases.mjs";
import { agentsPagePolicy } from "../../csp-policy.mts";
import { pairingUrl } from "../../../host/src/link/pair-link.ts";
import { startTransport } from "../../../host/src/transport.ts";
import { VerbTable } from "../../../host/src/verbs.ts";
import { check, cleanup, freePort, spawnTracked, tempHome, until } from "../../../host/test/kit.mjs";

const here = new URL(".", import.meta.url).pathname;
const { ok, done } = check("hostlink-page");
const entry = join(here, "test-hostlink-page-entry.ts");
const page = async (...release) => {
  const built = await Bun.build({ entrypoints: [entry], target: "browser", format: "esm", define: { __SB_RELAYS__: "[]", __SB_HOST_RELEASE__: JSON.stringify(["elsewhere.example=https://get.example/no", ...release]) } });
  if (!built.success) throw new Error("the test entry didn't build: " + built.logs.join("\n"));
  return built.outputs[0].text();
};
// (the site has the hosts' installer; `installer` false: it has none, another one does)
const js = await page("/agent-host"), bare = await page();
let installer = true;
// (the chunk with the dialog of Sign out everywhere)
const e2eChunk = async () => { const b = await Bun.build({ entrypoints: [join(here, "..", "e2e-start.ts")], target: "browser", format: "esm" }); if (!b.success) throw new Error(b.logs.join("\n")); return b.outputs[0].text(); };
const html = `<!doctype html><html><head></head><body><div class="top"><span class="top-actions"></span><span id="acct"></span></div><div id="side-files"><div class="sec-hrow"></div></div><div id="home"><div class="start"><button id="sb-hosts-home" type="button" hidden>Add a host</button></div></div><div id="toast" hidden></div><script type="module" src="/entry.js"></script></body></html>`;
// (the site's account: signed in or out, and its sign-out, as the account menu (../account.ts) asks them)
// (`meAnswer`: the site's own answer about itself instead, and what the page dials at its origin: self-hosted sites, S- below)
let meAnswer = null;
const asked = [], dialed = [];
let signedIn = false, acct = "acct-1", logouts = 0, logoutFails = false, everywhere = null;
// (a sign-out on its way: `logoutWait` held, the site hasn't done it yet; `logoutLate` held, it has, and hasn't said so)
let logoutWait = null, logoutLate = null, failLate = false; // (`failLate`: it fails, once it's let go)
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: async (r) => {
  const path = new URL(r.url).pathname;
  if (path === "/entry.js") return new Response(installer ? js : bare, { headers: { "content-type": "text/javascript" } });
  if (r.headers.get("upgrade")) { dialed.push(r.url); return new Response("no", { status: 503 }); }
  if (path === "/api/share/me") asked.push(r.url);
  if (path === "/api/share/me" && meAnswer) return meAnswer();
  if (path === "/api/share/me") return signedIn ? Response.json({ account_id: acct, name: "Ada", email: "ada@example.com", usage: 0, limits: null, ...(everywhere ? { sign_out_everywhere: true } : {}) }) : new Response("{}", { status: 401 });
  if (path === "/sagebrush-e2e.js" && everywhere) return new Response(await e2eChunk(), { headers: { "content-type": "text/javascript" } });
  if (path === "/api/sync/v1/e2e/chain") return new Response("{}", { status: 404 });
  if (path === "/auth/logout-everywhere" && everywhere) { everywhere.push(r.method); signedIn = false; return Response.json({}); }
  if (path === "/auth/logout" && r.method === "POST") { logouts++; if (logoutFails) return new Response("no", { status: 503 }); const w = logoutWait, late = logoutLate; await w; if (failLate) return new Response("no", { status: 503 }); signedIn = false; await late; return Response.json({}); }
  return new Response(html, { headers: { "content-type": "text/html" } });
} });
const site = `http://127.0.0.1:${server.port}`;

// (a relay program, open: the page's sign-in token for a hosted relay comes with that relay; a host linked to it)
const home = tempHome();
const rport = await freePort();
const front = `ws://127.0.0.1:${rport}`;
const out = [];
const relay = spawnTracked(process.execPath, [new URL("../../../host/src/relay/main.ts", import.meta.url).pathname, "--port", String(rport), "--origin", front, "--open"], { stdio: ["ignore", "pipe", "pipe"] });
relay.stdout.on("data", (b) => out.push(String(b)));
relay.stderr.on("data", (b) => out.push(String(b)));
ok(await until(() => out.join("").includes("listening"), 10_000), "the relay program starts", out.join(""));
const H = startTransport({ stateDir: join(home, "state"), verbs: new VerbTable(), host: { name: "lab box" }, relay: { url: front }, log: () => {} });
ok(await until(() => H.link.up, 10_000), "the host registers at the relay");

// (a second host, for two pairings at once)
const H2 = startTransport({ stateDir: join(home, "state2"), verbs: new VerbTable(), host: { name: "box two" }, relay: { url: front }, log: () => {} });
ok(await until(() => H2.link.up, 10_000), "a second host registers at the relay");

// (the same page as a public site has it: Chrome takes this server's address for a public one, so it guards the way to
//  this device; a host on this device only)
const pub = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (r) => fetch(site + new URL(r.url).pathname) });
const pubSite = `http://page.test:${pub.port}`;
const L = startTransport({ stateDir: join(home, "local"), verbs: new VerbTable(), host: { name: "desk box" }, loopback: { port: await freePort(), origins: [pubSite] }, log: () => {} });

const B = await browser({ args: [`--ip-address-space-overrides=127.0.0.1:${pub.port}=public`, "--host-resolver-rules=MAP page.test 127.0.0.1", `--unsafely-treat-insecure-origin-as-secure=${pubSite}`] });
const settle = async (P, before) => { for (const t = Date.now(); P.loads === before && Date.now() - t < 10000; ) await new Promise((r) => setTimeout(r, 50)); await P.until(`window.ready === true`, 10000); };
const go = async (P, url) => { const n = P.loads; await P.send("Page.navigate", { url }); await settle(P, n); };
// (until resolves to the time it took, 0 when at once, and throws on timeout: as a yes or no)
const seen = async (P, expr, ms) => { try { await P.until(expr, ms); return true; } catch { return false; } };
const err = (P, expr) => P.ev(`(async () => { try { await (${expr}); return null; } catch (e) { return String(e?.message ?? e); } })()`);
try {
  // ---- the device key, in IndexedDB
  {
    const P = await B.tab(); await go(P, site + "/");
    const a = await P.ev(`t.deviceKey().then((d) => [...d.publicRaw].join(","))`);
    const kept = await P.ev(`t.kept()`);
    ok(kept?.extractable === false && kept.alg === "X25519", "K-1: the device key is WebCrypto X25519, non-extractable, kept in IndexedDB", kept);
    ok(/./.test(await err(P, `t.kept().then(() => t.exportPrivate("pkcs8"))`) ?? "") && /./.test(await err(P, `t.exportPrivate("jwk")`) ?? "") && /./.test(await err(P, `t.exportPrivate("raw")`) ?? ""), "K-2: exportKey of its private half fails (pkcs8, jwk, raw)");
    await go(P, site + "/");
    ok((await P.ev(`t.deviceKey().then((d) => [...d.publicRaw].join(","))`)) === a && a.split(",").length === 32, "K-3: the same key after a reload");
    // (the room signed-in.ts keeps is left out of the count by its name, and is spaces only)
    const stored = await P.ev(`(() => { const { "sagebrush-signed-in-room": room = "", ...rest } = { ...localStorage }; return { room: /^ *$/.test(room), named: JSON.stringify(Object.keys(localStorage)).includes("x25519"), size: JSON.stringify(Object.values(rest)).length }; })()`);
    ok(stored.room && !stored.named && stored.size <= 4000, "K-4: nothing of the key in localStorage", stored);
    const noFallback = await P.ev(`t.withoutX25519()`);
    ok(/can't hold a Sagebrush device key/.test(noFallback?.message ?? "") && noFallback.kept === false, "K-5: without WebCrypto X25519, a plain failure and no key kept", noFallback);
  }
  // ---- a link with the pairing in its query: refused, and taken out of the address bar
  {
    const P = await B.tab();
    await go(P, `${site}/agents/?host=abcdefghijklmnopqrstuvwxyz&key=${"A".repeat(43)}&pair=ABCDEFGHIJKLMNOPQRSTUVWXYZ&relay=${encodeURIComponent(front)}`);
    ok(await seen(P, `!!document.querySelector("dialog.sb-hosts-dlg[open]")`, 5000), "L-1: a link with its pairing in the query: a dialog");
    const d = await P.ev(`({ text: document.querySelector("dialog.sb-hosts-dlg").textContent, href: location.href })`);
    ok(/can't be used/.test(d.text) && /servers can log/.test(d.text) && !/pair=|key=|host=/.test(d.href), "L-1: …saying it can't be used, and why; the fields gone from the address bar", d);
    ok((await P.ev(`JSON.stringify(t.pairLink())`)) === "null", "C1: …and the agent link's reader (the older Connect dialog's) takes nothing from it: no code to fill in");
  }
  // ---- a pairing link opened in a tab already on the page (only the fragment changes)
  {
    const P = await B.tab();
    await go(P, `${site}/agents/`);
    const { query, code } = H.pairing();
    await P.ev(`location.hash = ${JSON.stringify(query)}`);
    ok(await seen(P, `!!document.querySelector("dialog.sb-hosts-dlg[open]")`, 5000), "C2: a pairing link opened in a tab already on the page: the person is asked");
    const href = await P.ev(`location.href`);
    ok(!href.includes(code) && !/pair=|key=/.test(href), "C2: …and the code is out of the address bar", href);
    await P.ev(`document.querySelector("dialog.sb-hosts-dlg[open] .sb-no").click()`);
  }
  // ---- a host on this device: the browser's permission for it (Local Network Access)
  {
    const DLG = `document.querySelector("dialog.sb-hosts-dlg[open]")`;
    const permit = (setting) => B.send("Browser.setPermission", { origin: pubSite, permission: { name: "loopback-network" }, setting });
    const open = async (query, at = pubSite) => { const P = await B.tab(); await go(P, `${at}/agents/#${query}`); await P.until(`!!${DLG}`, 5000); return P; };
    const press = async (P) => { await P.ev(`${DLG}.querySelector(".sb-yes").click()`); await P.until(`!${DLG} || ${DLG}.querySelector(".sb-yes").textContent === "Try again"`, 10_000); return P.ev(`${DLG}?.querySelector(".sb-hosts-msg").textContent ?? "paired"`); };
    const note = (P) => P.ev(`${DLG}.querySelector(".sb-hosts-ask")?.textContent ?? ""`);
    const { query, code } = L.pairing();
    const P = await open(query);
    const d = await P.ev(`(() => { const d = ${DLG}, bold = [...d.querySelectorAll("b")]; return { bold: bold.map((b) => b.textContent), after: !!(bold[0].compareDocumentPosition(d.querySelector(".sb-hosts-ask")) & 4) }; })()`);
    ok(/^Your browser may ask .*Choose Allow/.test(await note(P)), "N-1: a link to this device: told, before Pair, that the browser may ask", await note(P));
    ok(d.bold.length === 1 && /^Only use a pairing link/.test(d.bold[0]) && d.after, "N-2: the warning about links stays first and the only bold text", d);
    const kept = await P.ev(`JSON.stringify([{ ...localStorage }, { ...sessionStorage }, history.state, location.href, document.documentElement.outerHTML])`);
    ok(!kept.includes(code) && L.sessions.list().devices.length === 0, "N-3: the code is nowhere in the page, its address or its storage, and nothing is dialed yet");
    // (headless Chrome answers its own question with a lasting no, so each answer is set here, and one browser that
    //  doesn't know the permission's name, as others may not)
    await permit("denied");
    await P.ev(`(window.realQuery = navigator.permissions.query, navigator.permissions.query = () => { throw new TypeError("unknown name"); }, true)`);
    const unsaid = await press(P);
    ok(/^The host couldn't be reached\./.test(unsaid) && /may not be running, it may not accept this site, or your browser may not be letting/.test(unsaid) && !/is blocking/.test(unsaid), "N-4: a browser that can't say why: couldn't be reached, and what it may be", unsaid);
    await P.ev(`(navigator.permissions.query = window.realQuery, true)`);
    const denied = await press(P);
    ok(/is blocking this site/.test(denied) && /Apps on device/.test(denied) && L.sessions.list().devices.length === 0, "N-5: denied in Chrome: the page says it's blocked and where to allow it", denied);
    await permit("granted");
    const yes = await press(P);
    ok(yes === "paired" && L.sessions.list().devices.length === 1, "N-6: allowed, then Try again: paired, with no reload", yes);
    await permit("denied");
    await P.ev(`localStorage.setItem("sb-hosts-preview", "1"); window.hooksRun(); document.getElementById("sb-hosts-btn").click(); ${DLG}.querySelector(".sb-forget").click()`);
    ok(await seen(P, `/Your browser is blocking this site/.test(document.getElementById("toast").textContent)`, 10_000), "N-7: Forget while it's denied: says the browser is blocking it", await P.ev(`document.getElementById("toast").textContent`));
    ok((await note(await open(H.pairing().query, site))) === "" && (await note(await open(query, site))) === "", "N-8: on a page served from this device: nothing, as Chrome never asks there");
    const q = new URLSearchParams(query); q.set("relay", "wss://relay.example");
    const both = await note(await open(q));
    q.delete("port");
    ok(/^If the relay can't be reached/.test(both) && (await note(await open(q))) === "", "N-9: a remote relay and this device: only if the relay can't be reached; a remote relay only: nothing", both);
    ok(P.errors.length === 0, "N-10: no exceptions on the page", P.errors);

    // (stopping: a way to the host that takes the connection and holds what the host answers, or everything)
    await permit("granted");
    let hold = "all", asked = 0, release = () => {};
    const socks = new Set();
    const gate = createServer((c) => {
      const up = tcp(L.loopbackPort, "127.0.0.1"); let n = 0; const late = [];
      socks.add(c); c.on("close", () => { socks.delete(c); up.destroy(); }); c.on("error", () => {}); up.on("error", () => {}); up.on("close", () => c.destroy());
      release = () => { hold = "none"; for (const b of late.splice(0)) c.write(b); };
      c.on("data", (b) => { asked++; if (hold === "all") return; if (++n === 3 && hold === "hello") hold = "answers"; up.write(b); });
      up.on("data", (b) => (hold === "answers" ? late.push(b) : c.write(b)));
    });
    await new Promise((r) => gate.listen(0, "127.0.0.1", r));
    const gated = () => { const q = new URLSearchParams(L.pairing().query); q.set("port", String(gate.address().port)); return q; };
    const devices = () => L.sessions.list().devices.length;
    const n0 = devices();
    const busy = async (how) => { hold = how; asked = 0; const T = await open(gated());
      // (a browser new to the host: its own key, so a pairing would show there. The tab before may have the old one's
      //  database open for a moment more: the deletion waits for that)
      await T.ev(`new Promise((r, no) => { localStorage.clear(); const d = indexedDB.deleteDatabase("sagebrush-host-device-v1"); d.onsuccess = r; d.onerror = no; }).then(() => { ${DLG}.querySelector(".sb-yes").click(); })`);
      await until(() => asked > 0, 5000); return T; };
    for (const [n, how, stop] of [["N-11", "Cancel", (T) => T.ev(`${DLG}.querySelector(".sb-no").click()`)], ["N-12", "Escape", (T) => T.key("Escape")]]) {
      const T = await busy("all");
      await stop(T);
      const closed = await seen(T, `!document.querySelector("dialog.sb-hosts-dlg")`, 3000);
      ok(closed && await until(() => socks.size === 0, 3000) && devices() === n0 && (await T.ev(`localStorage.getItem("sb-hosts-v1")`)) === null, `${n}: ${how} while waiting: the dialog goes, its socket is closed, nothing is paired`, { closed, socks: socks.size });
    }
    // (Chrome holds a dialog's close event back while its tab is hidden: here it never comes, and the host answers right after)
    for (const [n, how, stop] of [["N-16", "Cancel", (T) => T.ev(`${DLG}.querySelector(".sb-no").click()`)], ["N-17", "Escape", (T) => T.key("Escape")]]) {
      const T = await busy("all");
      await T.ev(`addEventListener("close", (e) => e.stopImmediatePropagation(), true)`);
      await stop(T);
      ok(await until(() => socks.size === 0, 3000) && devices() === n0 && (await T.ev(`localStorage.getItem("sb-hosts-v1")`)) === null, `${n}: ${how}, with the dialog's close event held back: the connection is stopped at once all the same`, { socks: socks.size });
    }
    const T = await busy("hello");
    ok(await until(() => hold === "answers", 5000) && await until(() => devices() === n0 + 1, 5000), "C7: the code is sent, and the host's answer is on its way");
    ok(await T.ev(`${DLG}.querySelector(".sb-no").disabled`), "C7: …from then on Cancel can't be pressed (the pairing is under way at the host)");
    for (let i = 0; i < 3; i++) { await T.key("Escape"); await new Promise((r) => setTimeout(r, 150)); }
    ok(await T.ev(`!!${DLG} && ${DLG}.querySelector(".sb-yes").textContent === "Pairing…"`), "N-13: …and Escape, pressed again and again, doesn't leave it running out of sight");
    release();
    ok(await seen(T, `!document.querySelector("dialog.sb-hosts-dlg") && /Paired with/.test(document.getElementById("toast").textContent)`, 5000) && await T.ev(`!!localStorage.getItem("sb-hosts-v1")`), "N-14: …it ends as it should: paired, the dialog gone, and said");
    ok(T.errors.length === 0, "N-15: no exceptions on the page", T.errors);
    gate.close();

    // (the browser's question, closed with Escape. Headless Chrome shows none, so what a page sees of it is played here as
    //  a window's Chrome 157 does it: the focus goes, the socket closes with it still "prompt", the focus is back)
    const q2 = new URLSearchParams(L.pairing().query); q2.set("relay", "ws://127.0.0.1:9");
    const E = await open(q2), n2 = devices();
    await E.ev(`(() => { let has = true; window.opened = []; document.hasFocus = () => has; navigator.permissions.query = async () => ({ state: "prompt" });
      window.WebSocket = class { constructor(u) { opened.push(u); this.readyState = 0; setTimeout(() => { has = false; dispatchEvent(new Event("blur")); }, 20); setTimeout(() => { this.readyState = 3; this.onclose({ code: 1006, reason: "" }); has = true; }, 300); } close() {} }; })()`);
    const shut = await press(E), dials = await E.ev(`window.opened.map((u) => new URL(u).port)`);
    ok(/closed without an answer/.test(shut) && dials.join() === "9" && devices() === n2, "N-18: the browser's question closed with Escape: the pairing stops there and says so, no other way is dialed, and the question doesn't come again", { shut, dials });
  }
  // ---- a relay at an IPv6 address, under the page's real policy: Chrome reaches one on the page's own origin alone
  {
    const serve = (hostname, headers = {}) => Bun.serve({ port: 0, hostname, fetch: (r, s) => (s.upgrade(r) ? undefined : new URL(r.url).pathname === "/entry.js" ? new Response(js, { headers: { "content-type": "text/javascript" } }) : new URL(r.url).pathname.startsWith("/api/") ? new Response("{}", { status: 401 }) : new Response(html, { headers: { "content-type": "text/html", ...headers } })), websocket: { message() {} } });
    let six = null; try { six = serve("::1", { "content-security-policy": agentsPagePolicy() }); } catch { console.log("skip C-1, C-2: this computer has no ::1"); }
    if (six) {
      const far = serve("::1"), at = `http://[::1]:${six.port}`, q = new URLSearchParams(H.pairing().query);
      q.set("relay", `ws://[::1]:${far.port}`); q.delete("port");
      const P = await B.tab(); await go(P, `${at}/agents/#${q}`);
      const opens = (u) => P.ev(`new Promise((r) => { const w = new WebSocket(${JSON.stringify(u)}); w.onopen = () => { w.close(); r(true); }; w.onerror = () => r(false); })`);
      const got = [await opens(`ws://[::1]:${far.port}`), await opens(`ws://localhost:${far.port}`), await opens(`ws://[::1]:${six.port}/relay`)];
      ok(got.join() === "false,true,true", "C-1: under the page's policy no socket opens to another port at [::1]; one by the name localhost does, and one to the page's own origin", got);
      const said = await P.ev(`document.querySelector("dialog.sb-hosts-dlg[open]")?.textContent ?? ""`);
      ok(/can't be used/.test(said) && /IPv6 address/.test(said) && /localhost/.test(said), "C-2: …so a link naming such a relay says at once that it can't be used, and what to do", said);
      far.stop(true); six.stop(true);
    }
  }
  // ---- pairing from the page: asked first, told where a link may come from
  {
    const P = await B.tab();
    const { query, code } = H.pairing();
    const link = pairingUrl(site, query);
    await go(P, link);
    ok(await seen(P, `!!document.querySelector("dialog.sb-hosts-dlg[open]")`, 5000), "P-1: a pairing link: the person is asked first");
    const d = await P.ev(`({ text: document.querySelector("dialog.sb-hosts-dlg").textContent, href: location.href, kept: localStorage.getItem("sb-hosts-v1") })`);
    ok(!d.href.includes(code) && !/pair=|key=/.test(d.href), "P-2: the code left the address bar before anything else (as the page loaded)", d.href);
    ok(/only use a pairing link from your host's own terminal or panel/i.test(d.text) && /one that someone sent you would give them your browser/i.test(d.text), "P-3: the dialog says a pairing link comes only from the host's own terminal or panel", d.text);
    ok(d.kept === null, "P-4: nothing paired before the person says so");
    await P.ev(`document.querySelector("dialog.sb-hosts-dlg .sb-yes").click()`);
    ok(await seen(P, `!!localStorage.getItem("sb-hosts-v1")`, 10_000), "P-5: Pair: the page pairs through the relay with the host's code");
    const rec = await P.ev(`JSON.parse(localStorage.getItem("sb-hosts-v1"))[0]`);
    ok(rec?.name === "lab box" && rec.id === H.keys.id && rec.relay === front && !JSON.stringify(rec).includes(code), "P-6: the host kept by its name, its pinned key and relay, no code or secret", rec);
    const listed = H.sessions.list().devices;
    ok(listed.length === 1 && listed[0].kind === "browser" && /on Linux|Chrome/.test(listed[0].name), "P-7: the host lists one browser device, by a name the person can tell apart", listed);
    await P.ev(`localStorage.setItem("sb-hosts-preview", "1"); window.hooksRun()`);
    await P.ev(`document.getElementById("sb-hosts-btn").click()`);
    ok(await seen(P, `[...document.querySelectorAll("dialog.sb-hosts-dlg[open] .arts-item")].some((x) => /lab box/.test(x.textContent))`, 5000), "P-8: with the preview on, Hosts lists the host");
    await P.ev(`document.querySelector("dialog.sb-hosts-dlg[open] .sb-forget").click()`);
    ok(await seen(P, `JSON.parse(localStorage.getItem("sb-hosts-v1") ?? "[]").length === 0`, 10_000) && await until(() => H.sessions.list().devices.length === 0, 5000), "P-9: Forget: the host drops this browser's key, and the page forgets the host");
    ok(await seen(P, `!document.querySelector("dialog.sb-hosts-dlg[open] .arts-item")`, 5000), "C9: …and the list shows it gone");
    // (as the question before Forget promises: a new link pairs the same browser again, with nothing said about it)
    const again = async () => {
      await go(P, `${site}/agents/`); await go(P, pairingUrl(site, H.pairing().query)); await seen(P, `!!document.querySelector("dialog.sb-hosts-dlg[open] .sb-yes")`, 5000);
      await P.ev(`document.querySelector("dialog.sb-hosts-dlg[open] .sb-yes").click()`);
      await seen(P, `!document.querySelector("dialog.sb-hosts-dlg") || !!document.querySelector("dialog.sb-hosts-dlg .sb-hosts-msg").textContent`, 10_000);
      return P.ev(`({ open: document.querySelector("dialog.sb-hosts-dlg")?.textContent ?? null, toast: document.getElementById("toast").textContent, n: h.records().length })`);
    };
    const re = await again(), now = H.sessions.list().devices;
    ok(re.open === null && re.n === 1 && /^Paired with lab box/.test(re.toast) && !/removed|new key/.test(re.toast) && now.length === 1 && now[0].key !== listed[0].key, "P-10: forgotten, then a new link: the same browser pairs again, with a new key, and nothing is said about it", { re, now });
    // (removed there by another browser of theirs, its record still here)
    const other = "B".repeat(42) + "E"; H.sessions.hello(other, { code: H.pairing().code, kind: "browser" });
    H.sessions.remove(other, now[0].key);
    const failed = await P.ev(`h.open()`), back = await again(), ends = H.sessions.list().devices.map((x) => x.key);
    ok(/removed from this host.*new link/.test(failed.failed ?? "") && back.open === null && back.n === 1 && ends.length === 2 && !ends.includes(now[0].key) && (await P.ev(`h.open()`))?.open, "P-11: removed on the host from another browser: it's told to use a new link, which pairs it, with a new key", { failed, back });
    ok([listed[0].key, now[0].key].every((k) => H.sessions.hello(k, { code: H.pairing().code, kind: "browser" }).reason === "removed"), "P-12: …the keys it had stay refused, with a good code too");
    H.sessions.remove(other, ends.find((k) => k !== other)); H.sessions.remove(other, other);
    await P.ev(`h.forget()`);
    ok(P.errors.length === 0, "C9: no exceptions on the page through pairing and Forget", P.errors);
  }
  // ---- the way in: where the site has the installer, or with the switch; none elsewhere; the dialog says how to add a host
  {
    const P = await B.tab();
    const LINE = `curl -fsSL ${site}/agent-host/install.sh | sh -s ${site}/agent-host --site ${site} --origin ${site}`;
    const ways = () => P.ev(`(window.hooksRun(), window.hooksRun(), Object.fromEntries([["header", ".top .top-actions"], ["files", "#side-files .sec-hrow"], ["home", "#home .start"]].map(([k, q]) => [k, [...document.querySelectorAll(q + " button:not([hidden])")].map((b) => b.textContent).join("/")])))`);
    await go(P, `${site}/agents/?ui=next`);
    await P.ev(`localStorage.removeItem("sb-hosts-preview")`);
    const here = await ways();
    ok(here.files === "+ Host" && here.home === "Add a host", "W-0: a site with the installer: a way in, with nothing switched on", here);
    installer = false;
    await go(P, `${site}/agents/?ui=next`);
    const off = await ways();
    ok(Object.values(off).every((x) => x === ""), "W-1: a site without it: no way in", off);
    installer = true;
    await go(P, `${site}/agents/?ui=next`);
    await P.ev(`localStorage.setItem("sb-hosts-preview", "1")`);
    const next = await ways();
    ok(next.files === "+ Host" && next.home === "Add a host" && next.header === "", "W-2: the switch on, the next UI: beside the Files heading and on Home, each once, none in its hidden header", next);
    for (const id of ["sb-hosts-btn", "sb-hosts-home"]) {
      await P.ev(`document.getElementById(${JSON.stringify(id)}).click()`);
      await seen(P, `!!document.querySelector("dialog.sb-hosts-dlg[open] .sb-hosts-cmd") && !document.querySelector("dialog.sb-hosts-dlg[open] .sb-hosts-wait")`, 5000);
      const d = await P.ev(`(() => { const d = document.querySelector("dialog.sb-hosts-dlg[open]"); return d && { h: d.querySelector("h3").textContent, cmd: d.querySelector(".sb-hosts-cmd code").textContent, text: d.textContent }; })()`);
      ok(d?.h === "Add a host" && d.cmd === LINE && /pairing link/.test(d.text) && /same machine/.test(d.text) && /current pair/.test(d.text) && !/computer/.test(d.text), `W-3: ${id} opens the dialog: the line that installs a host of this page's, that its link pairs, and how to get one from a host there is already`, d);
      await P.ev(`document.querySelector("dialog.sb-hosts-dlg[open] .sb-close").click()`);
    }
    await P.ev(`document.getElementById("sb-hosts-btn").click()`);
    // (the line itself, not the unseen one that keeps its room while the site is asked)
    await seen(P, `!!document.querySelector("dialog[open] .sb-copy") && !document.querySelector("dialog[open] .sb-hosts-wait")`, 5000);
    const reach = await P.ev(`(() => { const a = document.querySelector("dialog[open] .sb-hosts-reach"), b = document.querySelector("dialog[open] .sb-hosts-cmd"); return { t: a.innerText, before: a.getBoundingClientRect().bottom <= b.getBoundingClientRect().top, lines: a.innerText.split("\\n").length }; })()`);
    ok(/^Agents run as you there: they can read and change your files\.\s+They don't ask first, unless you choose another mode in a chat\.$/.test(reach.t) && reach.before && reach.lines === 2, "W-9: before the line to copy: what the agents of a host it installs can reach", reach);
    const copied = await P.ev(`(async () => { let got = null; Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (t) => { got = t; } } }); const b = document.querySelector("dialog[open] .sb-copy"); await b.onclick(); return { got, says: b.textContent }; })()`);
    ok(copied.got === LINE && copied.says === "Copied", "W-4: Copy: the command on the clipboard, said", copied);
    const refused = await P.ev(`(async () => { Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined }); const b = document.querySelector("dialog[open] .sb-copy"); await b.onclick(); return { sel: String(getSelection()), says: b.textContent }; })()`);
    ok(refused.sel.trim() === LINE && /Selected/.test(refused.says), "W-5: …no clipboard: the command selected, said", refused);
    await go(P, `${site}/agents/?ui=classic`);
    const classic = await ways();
    ok(classic.header === "Hosts" && classic.files === "" && classic.home === "", "W-6: the classic UI: Hosts in the header, as before", classic);
    // (a self-hosted site that serves its own relay: the host is to come through it)
    meAnswer = () => Response.json({ relay: "self" }, { headers: { "cache-control": "no-store" } });
    await P.ev(`document.getElementById("sb-hosts-btn").click()`);
    await seen(P, `!!document.querySelector("dialog[open] .sb-hosts-cmd") && !document.querySelector("dialog[open] .sb-hosts-wait")`, 5000);
    const own = await P.ev(`document.querySelector("dialog[open] .sb-hosts-add").textContent`);
    // (closed, as at S-0 below)
    await P.ev(`document.querySelector("dialog.sb-hosts-dlg[open] .sb-close").click()`);
    meAnswer = null;
    ok(own.includes(`--relay ${site.replace("http", "ws")}/relay --site ${site} `) && /Put your relay token in SB_RELAY_TOKEN there first/.test(own) && !/read -rs/.test(own), "W-8: a site with its own relay: the line names it (this one's token route gives no list: where a token goes is said, ../../agents/test-agents-relay-tokens.mjs)", own);
    await P.ev(`localStorage.removeItem("sb-ui")`);
    ok(P.errors.length === 0, "W-7: no exceptions", P.errors);
  }
  // ---- signing out forgets this browser's hosts, in every tab
  {
    signedIn = true;
    const A = await B.tab();
    await go(A, pairingUrl(site, H.pairing().query));
    ok(await seen(A, `!!document.querySelector("dialog.sb-hosts-dlg[open] .sb-yes")`, 5000), "S-0: signed in, a pairing link: the person is asked");
    await A.ev(`document.querySelector("dialog.sb-hosts-dlg[open] .sb-yes").click()`);
    ok(await seen(A, `h.records().length === 1`, 10_000), "S-0: …and pairs with the host", await A.ev(`document.querySelector("dialog.sb-hosts-dlg .sb-hosts-msg")?.textContent`));
    const old = await A.ev(`h.records()[0]`), key = await A.ev(`h.publicKey()`);
    const before = H.sessions.list().devices.length;
    // (a second tab of the site, with a link to the host open and its Hosts list showing)
    const T = await B.tab(); await go(T, site + "/agents/");
    ok((await A.ev(`h.open()`))?.open === 1 && (await T.ev(`h.open()`))?.open === 1, "S-0: a link to the host open in this tab and in a second tab");
    await T.ev(`localStorage.setItem("sb-hosts-preview", "1"); window.hooksRun(); document.getElementById("sb-hosts-btn").click()`);
    ok(await seen(T, `[...document.querySelectorAll("dialog.sb-hosts-dlg[open] .arts-item")].some((x) => /lab box/.test(x.textContent))`, 5000), "S-0: …whose Hosts list shows it");
    // (the records alone gone from the storage and back, as another tab's change of them, with no word of a sign-out)
    const recs = await A.ev(`localStorage.getItem("sb-hosts-v1")`);
    await A.ev(`localStorage.removeItem("sb-hosts-v1")`);
    ok(await seen(T, `/^Add a host/.test(document.querySelector("dialog.sb-hosts-dlg[open]")?.textContent ?? "")`, 5000), "S-0: …and follows the records: gone in another tab, gone from the list");
    await A.ev(`localStorage.setItem("sb-hosts-v1", ${JSON.stringify(recs)})`);
    ok(await seen(T, `/lab box/.test(document.querySelector("dialog.sb-hosts-dlg[open] .arts-item")?.textContent ?? "")`, 5000), "S-0: …and back");
    // (other hosts come and go in the other tab, with a Forget under way here (its key's look-up unanswered), and the focus)
    {
      const rec = (id, name) => JSON.stringify({ id, name, key: "A".repeat(43), port: 9, paired: 1 }), two = H2.keys.id, three = two.slice(0, -1) + (two.endsWith("a") ? "b" : "a");
      const inT = async (n) => seen(T, `h.records().length === ${n}`, 5000);
      await A.ev(`h.plant(${rec(two, "box two")})`); await inT(2);
      await T.ev(`(() => { document.querySelector("dialog.sb-hosts-dlg[open] .sb-close").click(); document.getElementById("sb-hosts-btn").click(); })()`);
      ok(await seen(T, `document.querySelectorAll("dialog.sb-hosts-dlg[open] .arts-item").length === 2`, 5000), "S-0: opened again: both hosts");
      const before = await T.ev(`(() => {
        const row = (n) => [...document.querySelectorAll("dialog.sb-hosts-dlg[open] .arts-item")].find((x) => x.textContent.includes(n));
        window.rows = { lab: row("lab box"), two: row("box two") };
        const real = indexedDB.open; indexedDB.open = () => ({});
        rows.two.querySelector(".sb-forget").click();
        rows.lab.querySelector(".sb-chats").focus();
        return new Promise((r) => setTimeout(() => { indexedDB.open = real; r({ says: rows.two.querySelector(".sb-forget").textContent, told: h.told() }); }, 500));
      })()`);
      let came = 0;
      for (let i = 0; i < 5; i++) { await A.ev(`h.plant(${rec(three, "box three")})`); if (await inT(3)) came++; await A.ev(`h.unplant(${JSON.stringify(three)})`); if (await inT(2)) came++; }
      await new Promise((r) => setTimeout(r, 200));
      const now = await T.ev(`(() => { const f = rows.two.querySelector(".sb-forget"); return { forget: [rows.two.isConnected, f.disabled, f.textContent].join(), told: h.told(), focus: rows.lab.isConnected && document.activeElement === rows.lab.querySelector(".sb-chats") }; })()`);
      ok(came === 10 && before.says === "Forgetting…" && now.forget === "true,true,Forgetting…", "S-0: another host comes and goes five times in the other tab: a Forget under way here stays so", { came, before, now });
      ok(/^[1-9]/.test(before.told) && now.told === before.told, "S-0: …each host's version line is still the one there was", { before, now });
      ok(now.focus, "S-0: …and the focus stays where it was", now);
      await A.ev(`h.unplant(${JSON.stringify(two)})`);
      ok(await seen(T, `!rows.two.isConnected && rows.lab.isConnected`, 5000), "S-0: a host forgotten in the other tab goes from the list, alone");
    }
    // (Sign out, from the account menu)
    ok(await seen(A, `!!document.querySelector(".sbacct-btn")`, 5000), "S-1: the account menu, signed in");
    const n = A.loads;
    await A.ev(`(() => { document.querySelector(".sbacct-btn").click(); [...document.querySelectorAll(".sbacct-menu [role=menuitem]")].find((b) => b.textContent === "Sign out").click(); document.querySelector("dialog.sbacct-ask .sbacct-foot button:last-child").click(); })()`);
    await settle(A, n);
    ok(logouts === 1 && A.loads > n, "S-1: Sign out asks the server to sign out, and the page reloads", { logouts });
    const after = await A.ev(`(async () => ({ kept: localStorage.getItem("sb-hosts-v1"), records: h.records().length, db: await h.hasDeviceDb() }))()`);
    ok(after.kept === null && after.records === 0 && after.db === false, "S-2: signed out, this browser keeps no host records (no pinned host keys) and no device key", after);
    // (the second tab: its link closed, its list emptied, by the sign-out in the first)
    ok(await seen(T, `h.ended()[0]?.reason === "signed out"`, 5000), "S-3: the second tab's open link to the host is closed", await T.ev(`h.ended()`));
    ok(await seen(T, `!document.querySelector("dialog.sb-hosts-dlg[open] .arts-item") && /^Add a host/.test(document.querySelector("dialog.sb-hosts-dlg[open]")?.textContent ?? "")`, 5000), "S-3: …and its Hosts list shows no hosts", await T.ev(`document.querySelector("dialog.sb-hosts-dlg[open]")?.textContent`));
    ok((await T.ev(`h.records().length`)) === 0, "S-3: …and it finds no records either");
    // (a tab that hears of the sign-out before its own view of the storage has it: its list is drawn from the old view, and
    //  again once the storage says so)
    const late = await T.ev(`(async () => {
      h.plant(${JSON.stringify({ id: H2.keys.id, name: "box two", key: "A".repeat(43), port: 9, paired: 1 })});
      const kept = localStorage.getItem("sb-hosts-v1"), real = Storage.prototype.getItem, d = document.querySelector("dialog.sb-hosts-dlg[open]");
      const settled = async () => { for (let i = 0; i < 100 && /Looking/.test(d.textContent); i++) await new Promise((r) => setTimeout(r, 50)); return /^Add a host/.test(d.textContent) ? "none" : d.querySelector(".sb-hosts-list").textContent; };
      localStorage.removeItem("sb-hosts-v1");
      Storage.prototype.getItem = function (k) { return k === "sb-hosts-v1" ? kept : real.call(this, k); };
      try { o.hear(); await settled(); } finally { Storage.prototype.getItem = real; }
      const old = await settled();
      window.dispatchEvent(new StorageEvent("storage", { key: "sb-hosts-v1", oldValue: kept, newValue: null }));
      return { old, now: await settled() };
    })()`);
    ok(late.old !== "none" && late.now === "none", "S-3: …also when it hears of the sign-out before its storage has changed", late);
    // (signed in again: no hosts)
    signedIn = true;
    const m = A.loads; await A.send("Page.reload", {}); await settle(A, m);
    ok(await seen(A, `!!document.querySelector(".sbacct-btn")`, 5000), "S-4: signed in again");
    await A.ev(`localStorage.setItem("sb-hosts-preview", "1"); window.hooksRun(); document.getElementById("sb-hosts-btn").click()`);
    ok(await seen(A, `/^Add a host/.test(document.querySelector("dialog.sb-hosts-dlg[open]")?.textContent ?? "")`, 5000) && (await A.ev(`h.records().length`)) === 0, "S-4: …and the Hosts list shows no hosts");
    // (even with the old record put back, as someone who copied it might: this browser's key is a new one, and the
    //  host refuses it)
    ok((await A.ev(`h.plant(${JSON.stringify(old)})`)) === true, "S-5: the old record put back by hand");
    const again = await A.ev(`h.open()`);
    ok(again?.failed && (await A.ev(`h.publicKey()`)) !== key && H.sessions.list().devices.length === before - 1, "S-5: …can't reach the host: this browser's device key is new, and the host doesn't know it", again);
    await A.ev(`h.forget()`);
    ok(A.errors.length === 0 && T.errors.length === 0, "S-6: no exceptions in either tab through the sign-out", [A.errors, T.errors]);
  }
  const signOut = (P) => P.ev(`(() => { document.querySelector(".sbacct-btn").click(); [...document.querySelectorAll(".sbacct-menu [role=menuitem]")].find((b) => b.textContent === "Sign out").click(); document.querySelector("dialog.sbacct-ask .sbacct-foot button:last-child").click(); })()`);
  // ---- a sign-in that ends by itself, and then somebody else signs in here (ownerSeen)
  {
    const YES = `document.querySelector("dialog.sb-hosts-dlg[open] .sb-yes")`, owner = (P) => P.ev(`localStorage.getItem("sb-hosts-owner")`);
    const reload = async (P) => { const n = P.loads; await P.send("Page.reload", {}); await settle(P, n); };
    const list = async (P) => { await P.ev(`localStorage.setItem("sb-hosts-preview", "1"); window.hooksRun(); document.getElementById("sb-hosts-btn").click()`); };
    signedIn = true; acct = "acct-1";
    const A = await B.tab(); await go(A, pairingUrl(site, H.pairing().query));
    await seen(A, `!!${YES}`, 5000); await A.ev(`${YES}.click()`);
    ok(await seen(A, `h.records().length === 1`, 10_000) && (await owner(A)) === "acct-1", "E-1: signed in and paired: this browser keeps whose hosts these are", await owner(A));
    const key = await A.ev(`h.publicKey()`), same = async (what) => {
      await reload(A); await new Promise((r) => setTimeout(r, 300));
      const r = await A.ev(`(async () => ({ n: h.records().length, key: (await h.publicKey()) === ${JSON.stringify(key)}, epoch: h.epoch() }))()`);
      ok(r.n === 1 && r.key && r.epoch === 0 && (await owner(A)) === "acct-1", `E-1: ${what}: the hosts stay`, r);
    };
    signedIn = false; await same("the sign-in ended by itself");
    meAnswer = () => new Response("no", { status: 503 }); await same("the site gives no answer");
    meAnswer = null; signedIn = true; await same("the same person signed in again");
    // (somebody else: this tab still open, its link to the host too)
    ok((await A.ev(`h.open()`))?.open === 1, "E-2: a link to the host open in the first person's tab");
    acct = "acct-2";
    let held = true;
    const asks = [], answer = () => { held = false; asks.splice(0).forEach((f) => f()); }; meAnswer = async () => { if (held) await new Promise((r) => { asks.push(r); }); // (whose hosts, and the site's relay; and what's asked once that is known)
      return Response.json({ account_id: acct, name: "Bob", email: "bob@example.com", usage: 0, limits: null }); };
    const T = await B.tab(), were = H.sessions.list().devices.map((d) => d.key), n0 = were.length; await go(T, pairingUrl(site, H.pairing().query));
    ok(await seen(T, `!!${YES}`, 5000), "E-2: somebody else opens their own pairing link here, the site's answer on its way: asked");
    await T.ev(`${YES}.click()`);
    await list(T);
    await new Promise((r) => setTimeout(r, 500));
    const wait = await T.ev(`({ lists: [...document.querySelectorAll("dialog.sb-hosts-dlg .sb-hosts-list")].map((x) => x.textContent).join(), items: document.querySelectorAll("dialog.sb-hosts-dlg .arts-item").length })`);
    ok(/Looking/.test(wait.lists) && wait.items === 0 && H.sessions.list().devices.length === n0, "E-2: …until it comes, no host is shown and nothing is paired", wait);
    answer(); meAnswer = null; // (asked once more before anything goes: answered at once)
    ok(await seen(T, `h.records().length === 1`, 10_000) && await until(() => { const l = H.sessions.list().devices; return l.length === n0 && l.some((d) => !were.includes(d.key)); }, 5000) && (await T.ev(`h.publicKey()`)) !== key, "E-2: …then the first person's hosts and key are gone, and the new person's pairing goes on, with a key of its own", await T.ev(`document.querySelector("dialog.sb-hosts-dlg .sb-hosts-msg")?.textContent`));
    ok(await seen(A, `h.ended()[0]?.reason === "signed out"`, 5000), "E-2: …and the first person's open link is closed in their tab", await A.ev(`h.ended()`));
    ok(await seen(T, `localStorage.getItem("sb-hosts-owner") === "acct-2"`, 5000), "E-2: …the hosts here are the second person's now", await owner(T));
    ok(await seen(T, `document.querySelectorAll("dialog.sb-hosts-dlg[open] .arts-item").length <= 1`, 5000) && T.errors.length === 0, "E-2: no exceptions", T.errors);
    meAnswer = null;
    await reload(T); await new Promise((r) => setTimeout(r, 300));
    ok((await T.ev(`h.records().length`)) === 1 && (await T.ev(`h.epoch()`)) === 0, "E-3: loaded again: they stay");
    // (paired before this browser kept whose they are)
    await T.ev(`localStorage.removeItem("sb-hosts-owner")`); await reload(T);
    ok(await seen(T, `localStorage.getItem("sb-hosts-owner") === "acct-2"`, 5000) && (await T.ev(`h.records().length`)) === 1, "E-4: hosts from before this: the account's that is signed in");
    // (a page closed while the key was being deleted: the next one starts over)
    await T.ev(`localStorage.setItem("sb-hosts-owner", "acct-1")`); await reload(T);
    ok(await seen(T, `h.records().length === 0 && localStorage.getItem("sb-hosts-owner") === "acct-2"`, 5000) && (await T.ev(`h.hasDeviceDb()`)) === false, "E-5: another person's: forgotten as the page loads, the key too");
    const slow = await T.ev(`h.seen("acct-3")`);
    ok(slow.join() === "unsure,acct-2,0", "E-5: …and they're the new person's only once the key is known to be gone", slow);
    // (as a sign-out is over: the site says so, and no question about before it is on its way in either tab)
    signedIn = false;
    ok(await seen(A, `!h.asking()`, 10_000) && await seen(T, `!h.asking()`, 10_000), "E-6: no question on its way");
    await T.ev(`h.forget()`);
    ok((await owner(T)) === null, "E-6: a sign-out forgets whose they were too", await owner(T));
    // (each answer says who was signed in as it was asked for; the first `n` of them held back until let go)
    const holds = (n) => { const free = []; meAnswer = async () => { const id = acct, inn = signedIn; if (free.length < n) await new Promise((r) => { free.push(r); }); return inn ? Response.json({ account_id: id, name: id, email: "", usage: 0, limits: null }) : new Response("{}", { status: 401 }); }; return free; };
    const pairIn = async (P) => { await P.ev(`location.hash = ${JSON.stringify(H.pairing().query)}`); await seen(P, `!!${YES}`, 5000); await P.ev(`${YES}.click()`); return seen(P, `h.records().length === 1`, 10_000); };
    // (the tabs of the parts before go first: one with its hosts shown asks the site again at a sign-out, and on a slow
    //  machine its answer would come after `own` is set here, and make the hosts the signed-in person's)
    const alone = async (P) => {
      const others = async () => (await B.send("Target.getTargets")).targetInfos.filter((t) => t.type === "page" && t.targetId !== P.targetId);
      for (const t of await others()) await B.send("Target.closeTarget", { targetId: t.targetId });
      if (!(await until(async () => (await others()).length === 0, 10_000))) throw new Error("the tabs of the parts before don't close");
    };
    // (its own question answered first: asked again after the forgetting, it would come after `own` too)
    const fresh = async (own) => { meAnswer = null; const P = await B.tab(); await alone(P); await go(P, site + "/agents/"); await P.until(`!h.asking()`, 10_000); await P.ev(`h.forget()`); await P.ev(`h.resetKey()`); if (own) await P.ev(`localStorage.setItem("sb-hosts-owner", "${own}")`); return P; };
    // (a late answer, after somebody else signed in and paired in another tab; and after a sign-out)
    {
      const C = await fresh("acct-1");
      acct = "acct-2"; signedIn = true; const free = holds(1);
      const L = await B.tab(); await go(L, site + "/agents/"); await until(() => free.length === 1, 5000);
      acct = "acct-3"; await reload(C);
      ok(await seen(C, `localStorage.getItem("sb-hosts-owner") === "acct-3"`, 5000) && await pairIn(C), "E-7: a third person signs in and pairs while an answer about the second is on its way", await owner(C));
      const k = await C.ev(`h.publicKey()`);
      free[0](); await new Promise((r) => setTimeout(r, 1500));
      ok((await owner(C)) === "acct-3" && (await C.ev(`h.records().length`)) === 1 && (await C.ev(`h.publicKey()`)) === k, "E-7: …which changes nothing when it comes: their host and key stay", await owner(C));
      const late = holds(1), n = L.loads; await L.send("Page.reload", {}); await settle(L, n); await until(() => late.length === 1, 5000);
      signedIn = false; await C.ev(`h.forget()`); late[0](); await new Promise((r) => setTimeout(r, 1000));
      ok((await owner(C)) === null, "E-7: …nor, after a sign-out, brings back whose the hosts were", await owner(C));
    }
    // (Sign out, and the site still says who is signed in until it has done it: what it said so late goes too)
    {
      const TOAST = `document.getElementById("toast").textContent`, wait = () => { let go; const p = new Promise((r) => { go = r; }); return [p, () => { logoutWait = logoutLate = null; go(); }]; };
      const begin = async (boxed = true) => { const P = await fresh(); acct = "acct-1"; signedIn = true; await reload(P); await seen(P, `localStorage.getItem("sb-hosts-owner") === "acct-1" && !h.asking() && !!document.querySelector(".sbacct-btn")`, 10_000); return P; };
      const leave = async (P) => { const n = P.loads, l = logouts; await signOut(P); await until(() => logouts === l + 1, 5000); return () => settle(P, n); };
      {
        const P = await begin(); await P.ev(`location.hash = ${JSON.stringify(H.pairing().query)}`); await seen(P, `!!${YES}`, 5000);
        const free = holds(1); await P.ev(`${YES}.click()`); await until(() => free.length === 1, 5000);
        await P.ev(`document.querySelector("dialog.sb-hosts-dlg[open] .sb-no").click()`);
        const [p, done] = wait(); logoutWait = p; const left = await leave(P);
        const gone = await owner(P); ok(await seen(P, `JSON.parse(localStorage.getItem("sb-hosts-leaving"))?.gone === true`, 5000), "E-15: a sign-out begun: kept, and that what it deletes is gone", await P.ev(`localStorage.getItem("sb-hosts-leaving")`)); free[0]();
        ok(gone === null && await seen(P, `localStorage.getItem("sb-hosts-owner") === "acct-1"`, 5000), "E-15: Sign out with a question on its way: asked again, the site still says who is signed in", { gone, now: await owner(P) });
        done(); await left(); await seen(P, `!!document.querySelector(".sbacct-in") && !h.asking()`, 5000);
        ok((await owner(P)) === null, "E-15: …and once it has signed them out, whose the hosts were is gone", await owner(P));
      }
      // (a second tab opened meanwhile: its answer came before the site was done, or is still on its way then)
      for (const [n, late, what] of [[1, false, "answered before the site was done"], [2, true, "answered after, of before"]]) {
        const P = await begin(), [p, done] = wait(); logoutWait = p; const left = await leave(P);
        const free = holds(late ? 1 : 0), T = await B.tab(); await go(T, site + "/agents/");
        const asked = late ? await until(() => free.length === 1, 5000) : await seen(T, `localStorage.getItem("sb-hosts-owner") === "acct-1" && !h.asking()`, 5000);
        done(); await left(); await seen(P, `!!document.querySelector(".sbacct-in") && !h.asking()`, 5000);
        free[0]?.(); const quiet = await seen(T, `!h.asking()`, 5000); await new Promise((r) => setTimeout(r, 300));
        ok(asked && quiet && (await owner(P)) === null && (await owner(T)) === null, `E-16.${n}: a second tab opened as the first signs out, ${what}: whose the hosts were isn't kept`, { asked, quiet, owner: await owner(T) });
        ok(P.errors.length === 0 && T.errors.length === 0, `E-16.${n}: no exceptions`, [P.errors, T.errors]);
      }
      // (…and one that has closed again by then)
      {
        const P = await begin(), [p, done] = wait(); logoutWait = p; const left = await leave(P);
        const T = await B.tab(); await go(T, site + "/agents/"); const kept = await seen(T, `localStorage.getItem("sb-hosts-owner") === "acct-1" && !h.asking()`, 5000);
        await alone(P); done(); await left(); await seen(P, `!!document.querySelector(".sbacct-in") && !h.asking()`, 5000);
        ok(kept && (await owner(P)) === null, "E-16.3: …nor what a tab closed since had kept", { kept, owner: await owner(P) });
      }
      // (the site has signed them out and its word of it is late: the next person's own host, key and link, by then, stay)
      {
        const P = await begin(), [p, done] = wait(); logoutLate = p; const left = await leave(P); await until(() => !signedIn, 5000);
        acct = "acct-2"; signedIn = true;
        const N = await B.tab(); await go(N, site + "/agents/"); const paired = await pairIn(N), k = await N.ev(`h.publicKey()`), e = await N.ev(`h.epoch()`);
        const N2 = await B.tab(); await go(N2, pairingUrl(site, H2.pairing().query)); const had = await seen(N2, `!!${YES} && !h.asking()`, 5000);
        // (not even for a moment: the first tab, loaded again, would put it back)
        await N.ev(`(window.lost = 0, window.addEventListener("storage", (e) => { if (e.key === "sb-hosts-owner") window.lost++; }), true)`);
        done(); await left(); await new Promise((r) => setTimeout(r, 1500));
        const now = { lost: await N.ev(`window.lost`), owner: await owner(N), hosts: await N.ev(`h.records().length`), key: (await N.ev(`h.publicKey()`)) === k, epoch: (await N.ev(`h.epoch()`)) - e, link: await N2.ev(`!!${YES}`), said: await N2.ev(TOAST) };
        ok(paired && had && now.owner === "acct-2" && now.hosts === 1 && now.key && now.epoch === 0 && now.link && now.said === "" && now.lost === 0, "E-17: a new person signed in and paired before the sign-out's answer came: nothing of theirs goes", now);
      }
      // (a pairing link open in another tab: said once that it was stopped)
      {
        const P = await begin(), T = await B.tab(); await go(T, pairingUrl(site, H.pairing().query)); const had = await seen(T, `!!${YES} && !h.asking()`, 5000);
        const [p, done] = wait(); logoutWait = p; const left = await leave(P);
        const said = await seen(T, `/Sign out was chosen/.test(${TOAST})`, 5000); await T.ev(`(${TOAST} = "", true)`);
        const e = await T.ev(`h.epoch()`);
        done(); await left(); await new Promise((r) => setTimeout(r, 500));
        ok(had && said && (await T.ev(TOAST)) === "" && (await T.ev(`h.epoch()`)) === e, "E-18: a pairing link open in another tab: stopped, and said, once", { had, said, now: await T.ev(TOAST) });
      }
      // (the site couldn't sign them out)
      {
        const P = await begin(); logoutFails = true; const left = await leave(P); await left(); logoutFails = false;
        ok(await seen(P, `localStorage.getItem("sb-hosts-owner") === "acct-1"`, 5000), "E-19: the sign-out fails: still signed in, the hosts here are theirs again", await owner(P));
      }
      // (another tab's word that the sign-out is done, heard just after this one kept whose the hosts are)
      {
        const t0 = Date.now(), P = await begin(), e = await P.ev(`h.epoch()`);
        const hear = async (from, n, id) => { await P.ev(`(window.dispatchEvent(new StorageEvent("storage", { key: "sb-hosts-forget", newValue: "out ${from} ${n} ${id}" })), true)`); return `${await owner(P)} ${(await P.ev(`h.epoch()`)) - e}`; };
        const got = [await hear(t0, "a", "acct-2"), await hear(Date.now() + 1000, "b", "acct-1"), await hear(t0, "c", "acct-1"), await hear(t0, "c", "acct-1")];
        ok(got.join() === "acct-1 0,acct-1 0,null 1,null 1", "E-20: heard that a sign-out is done: this tab takes back what it kept of that person since it began; not somebody else's, nor what it kept before", got);
        // (each word comes twice, and the second time of one may come after the first of the next)
        const e2 = await P.ev(`h.epoch()`), twice = await P.ev(`(() => { for (const w of ["forget 9-a", "out ${t0} d acct-9", "forget 9-a", "out ${t0} d acct-9"]) window.dispatchEvent(new StorageEvent("storage", { key: "sb-hosts-forget", newValue: w })); return h.epoch(); })()`);
        ok(twice - e2 === 1, "E-20: …a sign-out and its end, each heard twice, in turn: one sign-out", twice - e2);
        // (heard in the moment between keeping whose they are and going on)
        const between = await P.ev(`(async () => { const real = navigator.locks.request.bind(navigator.locks); let n = 0; navigator.locks.request = async (...a) => { const r = await real(...a); if (!n++) window.dispatchEvent(new StorageEvent("storage", { key: "sb-hosts-forget", newValue: "out ${t0} e acct-1" })); return r; }; try { return [...(await h.seen("acct-1")), n]; } finally { delete navigator.locks.request; } })()`);
        ok(between.join() === "in,acct-1,0,2", "E-20: …heard as this tab has just kept whose they are: the site is asked again", between);
      }
      // (what a sign-out takes is by what the site says once it has answered, not by whose it was: the same person may have
      //  signed in again, or somebody paired while signed out. `T`: a second tab, opened while the first signs out)
      const here = async (P) => ({ owner: await owner(P), hosts: await P.ev(`h.records().length`), key: await P.ev(`t.kept().then((k) => !!k)`), begun: await P.ev(`localStorage.getItem("sb-hosts-leaving")`) });
      const is = (x, own, n) => x.owner === own && x.hosts === n && x.key === (n > 0) && x.begun === null;
      const second = async () => { const T = await B.tab(); await go(T, site + "/agents/"); return T; };
      const theirs = (T) => seen(T, `localStorage.getItem("sb-hosts-owner") === "acct-1" && !h.asking()`, 5000);
      // (a page whose databases' deletions wait for letGo())
      const HELD = `{ const real = indexedDB.deleteDatabase.bind(indexedDB), q = []; let hold = true; indexedDB.deleteDatabase = (n) => { if (!hold) return real(n); const r = {}; q.push(() => { const o = real(n); o.onsuccess = () => r.onsuccess?.(); o.onerror = () => r.onerror?.(); }); return r; }; window.holds = () => q.length; window.letGo = () => { hold = false; for (const f of q.splice(0)) f(); return true; }; }`;
      const over = async (P, left) => { await left(); await seen(P, `!h.asking()`, 5000); await new Promise((r) => setTimeout(r, 1500)); };
      {
        const P = await begin(), [p, done] = wait(); logoutLate = p; const left = await leave(P); await until(() => !signedIn, 5000);
        signedIn = true; const T = await second(), paired = (await theirs(T)) && (await pairIn(T)), k = await T.ev(`h.publicKey()`);
        done(); await over(P, left); const now = await here(T);
        ok(paired && is(now, "acct-1", 1) && (await T.ev(`h.publicKey()`)) === k, "E-21: signed in again as the same person, and paired, before the sign-out's answer came: the host and its key stay", now);
      }
      {
        const P = await begin(), [p, done] = wait(), [q, sent] = wait(); logoutWait = p; logoutLate = q; const left = await leave(P);
        const T = await second(), had = await theirs(T); done(); await until(() => !signedIn, 5000);
        const paired = await pairIn(T), k = await T.ev(`h.publicKey()`);
        sent(); await over(P, left); const now = await here(T);
        ok(had && paired && is(now, null, 1) && (await T.ev(`h.publicKey()`)) === k, "E-22: paired while signed out, before the sign-out's answer came, in a tab that knew who was signed in: nobody's yet, and it stays", now);
      }
      {
        const P = await begin(), [p, done] = wait(); logoutWait = p; const left = await leave(P);
        const T = await second(), paired = (await theirs(T)) && (await pairIn(T)); failLate = true; done(); await over(P, left); failLate = false;
        const now = await here(T);
        ok(paired && signedIn && is(now, "acct-1", 1), "E-23: the sign-out fails: what was paired meanwhile stays", now);
      }
      {
        const P = await begin(); await P.ev(`h.plant(${JSON.stringify({ id: H2.keys.id, name: "box two", key: "A".repeat(43), port: 9, paired: 1 })})`);
        // (the account changes, and the last one's key takes its time to go)
        acct = "acct-2"; const n = P.loads; await P.send("Page.addScriptToEvaluateOnNewDocument", { source: HELD });
        await P.send("Page.reload", {}); await settle(P, n); await seen(P, `!!document.querySelector(".sbacct-btn")`, 5000);
        const was = await owner(P), [p, done] = wait(); logoutWait = p; const left = await leave(P);
        await P.ev(`letGo()`); const changed = await seen(P, `localStorage.getItem("sb-hosts-owner") === "acct-2"`, 10_000);
        const m = P.loads; done(); await until(() => P.loads > m, 15_000); await P.ev(`letGo()`); await over(P, left); const now = await here(P);
        ok(was === "acct-1" && changed && is(now, null, 0), "E-24: signed out as the account was changing: whose the hosts were is gone, the new one's too", { was, changed, now });
      }
      {
        const P = await begin(), T = await second(); await theirs(T); await seen(T, `!!document.querySelector(".sbacct-btn")`, 5000);
        const [p, fail] = wait(); logoutWait = p; failLate = true; const leftP = await leave(P);
        const [q, done] = wait(); logoutWait = q; const first = await leave(T);
        fail(); await leftP(); const back = await theirs(P);
        failLate = false; done(); await over(T, first); const now = await here(P);
        ok(back && !signedIn && is(now, null, 0), "E-25: two tabs sign out, the first fails and the second doesn't: whose the hosts were is gone", { back, now });
      }
      // (paired meanwhile in a tab that has closed since; then also with the tab that signed out closed, before the answer)
      for (const [n, gone] of [[1, false], [2, true]]) {
        const P = await begin(), [p, done] = wait(); logoutWait = p; const left = await leave(P);
        const T = await second(), paired = (await theirs(T)) && (await pairIn(T)); let Q = P;
        if (gone) { Q = await B.tab(); await alone(Q); done(); await until(() => !signedIn, 5000); await go(Q, site + "/agents/"); await over(Q, async () => {}); }
        else { await alone(P); done(); await over(P, left); }
        const now = await here(Q);
        ok(paired && is(now, null, 0), `E-26.${n}: paired as the sign-out was under way, ${gone ? "and every tab closed by its end: the next page finishes it" : "in a tab closed since"}: the host, its key and whose it was are gone`, now);
      }
      // (…and with the keys' deletion not answered: not over, and the next page goes on)
      {
        const P = await begin(), [p, done] = wait(); logoutWait = p; const left = await leave(P);
        const T = await second(), paired = (await theirs(T)) && (await pairIn(T)); await alone(P); await P.ev(`o.stall()`);
        const n = P.loads; done(); await until(() => P.loads > n, 20_000); await over(P, left); const now = await here(P);
        ok(paired && is(now, null, 0), "E-26.3: …the key's deletion unanswered as the sign-out ends: the page after it finishes", now);
      }
      // (begun by a tab that has closed, and the same person is signed in: under way a while, then taken to have failed, so
      //  their sign-in ending by itself later takes nothing)
      {
        const P = await begin(); await pairIn(P); const begun = (ago) => P.ev(`localStorage.setItem("sb-hosts-leaving", JSON.stringify({ at: Date.now() - ${ago}, of: "acct-1" }))`);
        const look = async () => { await reload(P); await over(P, async () => {}); return here(P); };
        await begun(0); const young = await look(); await begun(61_000); const old = await look(); signedIn = false; const out = await look();
        ok(!!young.begun && young.hosts === 1 && is(old, "acct-1", 1) && is(out, "acct-1", 1), "E-27: a sign-out begun that nothing came of, the same person signed in: over after a minute, and signed out later by itself, their hosts stay", { young, old, out });
      }
      // (…and paired before the site had said who is signed in, so with no owner kept; then it's somebody else)
      {
        const P = await begin(); await pairIn(P); await P.ev(`localStorage.removeItem("sb-hosts-owner"); localStorage.setItem("sb-hosts-leaving", JSON.stringify({ at: Date.now(), of: "acct-1" }))`);
        acct = "acct-2"; await reload(P); await over(P, async () => {}); const now = await here(P);
        ok(is(now, "acct-2", 0), "E-28: a sign-out begun, and somebody else signed in: what was paired since goes, though nobody was kept as its owner", now);
      }
      // (a host written by a tab that hadn't heard yet, as the keys are going)
      {
        const P = await begin(), T = await second(); await theirs(T); signedIn = false;
        await P.ev(`localStorage.setItem("sb-hosts-leaving", JSON.stringify({ at: Date.now(), of: "acct-1" }))`);
        const n = P.loads; await P.send("Page.addScriptToEvaluateOnNewDocument", { source: HELD }); await P.send("Page.reload", {}); await settle(P, n);
        const held = await seen(P, `holds() > 0`, 5000); await T.ev(`h.plant(${JSON.stringify({ id: H2.keys.id, name: "box two", key: "A".repeat(43), port: 9, paired: 1 })})`);
        await P.ev(`letGo()`); await over(P, async () => {}); const now = await here(P);
        ok(held && is(now, null, 0), "E-29: a host written while the keys are being deleted: it goes too", now);
      }
      // (a tab that was asleep hears of an old sign-out: the same person has signed in again since)
      {
        const P = await begin(), t = Date.now(), now = await P.ev(`(window.dispatchEvent(new StorageEvent("storage", { key: "sb-hosts-forget", newValue: "out ${t - 60_000} ${t - 30_000}-x acct-1" })), localStorage.getItem("sb-hosts-owner"))`);
        ok(now === "acct-1", "E-30: an old sign-out heard late: whose the hosts are now stays", now);
      }
      signedIn = true;
    }
    // (two tabs of the new person: the second one's answer comes first, Pair pressed in the first.
    //  The last person's own tab may ask in between, and be the one that waits: the new host is there already then)
    {
      const P0 = await fresh("acct-1"); await P0.ev(`h.plant(${JSON.stringify({ id: H2.keys.id, name: "box two", key: "A".repeat(43), port: 9, paired: 1 })})`);
      const X = await B.tab(); acct = "acct-1"; signedIn = true; await go(X, pairingUrl(site, H2.pairing().query)); await seen(X, `!!${YES}`, 5000); await new Promise((r) => setTimeout(r, 500));
      acct = "acct-2"; const free = holds(1);
      const T1 = await B.tab(); await go(T1, pairingUrl(site, H.pairing().query)); await until(() => free.length === 1, 5000);
      await seen(T1, `!!${YES}`, 5000); await T1.ev(`${YES}.click()`);
      const T2 = await B.tab(); await go(T2, site + "/agents/");
      ok(await seen(T2, `localStorage.getItem("sb-hosts-owner") === "acct-2" && !h.records().some((r) => r.name === "box two")`, 5000), "E-8: a new person's second tab hears first who they are, and the last one's hosts go");
      ok(await seen(X, `!document.querySelector("dialog.sb-hosts-dlg")`, 5000), "E-8: …the last person's own pairing link, left open in a tab, goes too");
      await new Promise((r) => setTimeout(r, 300)); free[0]();
      ok(await seen(T1, `h.records().length === 1 && h.records()[0].name === "lab box"`, 10_000), "E-8: …and the pairing under way in their first tab goes on", await T1.ev(`document.querySelector("dialog.sb-hosts-dlg .sb-hosts-msg")?.textContent ?? document.getElementById("toast").textContent`));
      await new Promise((r) => setTimeout(r, 1300));
      ok((await T1.ev(`h.records().length`)) === 1 && [T1, T2, X].every((t) => t.errors.length === 0), "E-8: …and stays; no exceptions", [T1.errors, T2.errors, X.errors]);
    }
    // (paired while signed out, with none kept: the next account's to sign in)
    {
      const P = await fresh("acct-1"); signedIn = false; await P.ev(`h.publicKey()`); await reload(P);
      ok(await pairIn(P) && (await owner(P)) === null, "E-9: paired while signed out, none of the last person's hosts left: nobody's yet", await owner(P));
      const k = await P.ev(`h.publicKey()`);
      signedIn = true; acct = "acct-2"; await reload(P);
      ok(await seen(P, `localStorage.getItem("sb-hosts-owner") === "acct-2"`, 5000) && (await P.ev(`h.records().length`)) === 1 && (await P.ev(`h.publicKey()`)) === k, "E-9: …and the first account's seen signed in after", await owner(P));
    }
    // (what they wrote for all their agents: only what no host has stays, for them alone)
    {
      const DB = "sagebrush-global-v1", ROWS = [{ id: "a", rec: {}, got: 1 }, { id: "b", rec: {}, got: 1, there: true }, { id: "c", rec: {}, got: 1, from: "h" }];
      const put = (P, rows) => P.ev(`new Promise((r, no) => { const q = indexedDB.open("${DB}", 1); q.onupgradeneeded = () => { q.result.createObjectStore("records", { keyPath: "id" }); q.result.createObjectStore("meta"); }; q.onerror = no; q.onsuccess = () => { const t = q.result.transaction(["records", "meta"], "readwrite"); for (const x of ${JSON.stringify(rows)}) t.objectStore("records").put(x); t.objectStore("meta").put({ x: 1 }, "told"); t.oncomplete = () => { q.result.close(); r(true); }; }; })`);
      const has = (P) => P.ev(`(async () => { if (!(await indexedDB.databases()).some((d) => d.name === "${DB}")) return "gone"; return new Promise((r) => { const q = indexedDB.open("${DB}"); q.onsuccess = () => { const t = q.result.transaction(["records", "meta"]), k = t.objectStore("records").getAllKeys(), m = t.objectStore("meta").getAllKeys(); t.oncomplete = () => { q.result.close(); r([...k.result, ...m.result].join()); }; }; }); })()`);
      const mark = (P) => P.ev(`localStorage.getItem("sb-global-whose")`), ranOut = async (rows) => { const P = await fresh("acct-1"); signedIn = false; await reload(P); await put(P, rows); return P; };
      const P = await ranOut(ROWS), paired = await pairIn(P);
      ok(paired && (await owner(P)) === null && (await has(P)) === "a" && (await mark(P)) === "of:acct-1", "E-9a: …a sign-in that has run out, then a first host paired: what no host has stays, for that account; what a host has or gave goes", [await has(P), await mark(P)]);
      signedIn = true; acct = "acct-1"; await reload(P);
      ok(await seen(P, `localStorage.getItem("sb-hosts-owner") === "acct-1"`, 5000) && (await has(P)) === "a" && (await mark(P)) === "of:acct-1", "E-9b: …that account signed in again: it's still there, for the page to open", [await has(P), await mark(P)]);
      // (…also where the site names another account first, and that one once more, or nothing, as it's asked again)
      const says = (...l) => { meAnswer = async () => { const id = l.length > 1 ? l.shift() : l[0]; return id ? Response.json({ account_id: id, name: id, email: "", usage: 0, limits: null }) : new Response("no", { status: 503 }); }; };
      await P.ev(`h.forget()`); await P.ev(`(localStorage.removeItem("sb-global-whose"), true)`);
      for (const [then, what] of [["acct-1", "and then that one"], [null, "and then nothing"]]) {
        const O = await ranOut(ROWS), in1 = await pairIn(O); says("acct-2", then); await reload(O); await O.until(`!h.asking()`, 15_000);
        const now = [in1, await has(O), await mark(O), await O.ev(`h.records().length`)];
        says("acct-1"); await reload(O); await seen(O, `localStorage.getItem("sb-hosts-owner") === "acct-1"`, 5000);
        ok(now.join() === "true,a,of:acct-1,1" && (await O.ev(`h.records().length`)) === 1 && (await has(O)) === "a", `E-9b: …the site names another account ${what}: the note and the pairing stay`, [now, await O.ev(`h.records().length`), await has(O)]);
        await O.ev(`h.forget()`); await O.ev(`(localStorage.removeItem("sb-global-whose"), true)`); meAnswer = null;
      }
      // (asked as Pair is pressed: whose the hosts here are)
      for (const out of [false, true]) {
        const O = await fresh(); signedIn = true; acct = "acct-1"; await reload(O); await pairIn(O);
        if (out) { signedIn = false; await reload(O); }
        await O.ev(`location.hash = ${JSON.stringify(H2.pairing().query)}`); await seen(O, `!!${YES}`, 5000); await O.until(`!h.asking()`, 10_000);
        const text = `document.querySelector("dialog.sb-hosts-dlg .sb-hosts-msg")?.textContent ?? ""`;
        says("acct-2", null); await O.ev(`${YES}.click()`);
        const told = await seen(O, `/no clear answer about who is signed in/.test(${text})`, 10_000);
        ok(told && (await O.ev(`h.records().length`)) === 1 && (await owner(O)) === "acct-1", `E-9b: ${out ? "signed out, " : ""}Pair is pressed, and the site names another account and then nothing: it isn't paired, the page says so, and the host there stays`, [await O.ev(text), await O.ev(`h.records().length`), await owner(O)]);
        says("acct-2", "acct-1"); await O.ev(`${YES}?.click()`);
        ok(await seen(O, `h.records().length === 2`, 10_000) && (await owner(O)) === "acct-1", "E-9b: …pressed again, it names another one and then that person: both are theirs", [await O.ev(text), await O.ev(`h.records().length`), await owner(O)]);
        meAnswer = null; await O.ev(`h.forget()`);
      }
      // (the clock is set back while it isn't certain: the next answer ends it, though it was asked for "before")
      {
        const D = "sagebrush-signed-in-doubt", O = await fresh(); signedIn = true; acct = "acct-1"; await reload(O); await pairIn(O);
        says("acct-2", null); await reload(O); await O.until(`!h.asking()`, 15_000);
        const was = await O.ev(`(() => { const d = JSON.parse(localStorage.getItem("${D}")); if (!d) return null; localStorage.setItem("${D}", JSON.stringify({ ...d, asked: Date.now() + 3600e3 })); return d.id; })()`);
        says("acct-1"); await reload(O);
        ok(was === "acct-2" && await seen(O, `localStorage.getItem("${D}") === null`, 10_000) && (await O.ev(`h.records().length`)) === 1, "E-9b: …the clock is set back while that isn't certain: the next answer settles it", [was, await O.ev(`localStorage.getItem("${D}")`), await O.ev(`h.records().length`)]);
        meAnswer = null; await O.ev(`h.forget()`);
      }
      const Q = await ranOut(ROWS); await pairIn(Q); const had = await has(Q); signedIn = true; acct = "acct-2"; await reload(Q);
      ok(had === "a" && await seen(Q, `localStorage.getItem("sb-hosts-owner") === "acct-2"`, 5000) && (await has(Q)) === "gone" && !(await mark(Q))?.startsWith("of:"), "E-9c: …another account signed in: it's gone from this browser", [had, await has(Q), await mark(Q)]);
      await Q.ev(`h.forget()`); await Q.ev(`(localStorage.removeItem("sb-global-whose"), true)`);
      const R = await ranOut(ROWS.slice(1)); await pairIn(R);
      ok((await has(R)) === "gone" && (await mark(R)) === null, "E-9d: …hosts have all of it: it goes, and nothing waits", [await has(R), await mark(R)]);
      await R.ev(`h.forget()`); acct = "acct-1";
      // (a sign-out whose answer was lost: what was written after it, signed out, is for whoever signs in next to say)
      for (const [n, gone, owner1, stays] of [["f", true, null, true], ["g", false, null, false], ["h", true, "acct-1", false]]) {
        const S = await fresh(); signedIn = false; await put(S, ROWS);
        await S.ev(`(localStorage.setItem("sb-hosts-leaving", JSON.stringify({ at: Date.now(), of: "acct-1"${gone ? ", gone: true" : ""} })), ${owner1 ? `localStorage.setItem("sb-hosts-owner", "${owner1}")` : `localStorage.removeItem("sb-hosts-owner")`}, true)`);
        await reload(S); const over1 = await seen(S, `localStorage.getItem("sb-hosts-leaving") === null`, 10_000), left = await has(S);
        signedIn = true; acct = "acct-2"; await reload(S); await seen(S, `localStorage.getItem("sb-hosts-owner") === "acct-2"`, 5000);
        ok(over1 && left === (stays ? "a" : "gone") && (await has(S)) === left && (!stays || (await mark(S)) === "1"), `E-9${n}: a sign-out whose answer was lost, ${gone ? "its deletion done" : "its deletion not known to be done"}${owner1 ? ", then the same person seen signed in" : ""}, then notes written: ${stays ? "they stay, and the next one to sign in is asked" : "they go"}`, [over1, left, await has(S), await mark(S)]);
        await S.ev(`h.forget()`); await S.ev(`(localStorage.removeItem("sb-global-whose"), true)`); acct = "acct-1";
      }
    }
    // (the same, in a page open since before the sign-in ended, and a second link open in another tab)
    {
      const P = await fresh("acct-1"); acct = "acct-1"; signedIn = true; await P.ev(`h.publicKey()`); await reload(P);
      ok(await seen(P, `!!document.querySelector(".sbacct-btn")`, 5000), "E-11: signed in, no host paired");
      signedIn = false; const Q = await B.tab(); await go(Q, pairingUrl(site, H2.pairing().query)); await seen(Q, `!!${YES}`, 5000);
      ok(await pairIn(P) && (await owner(P)) === null, "E-11: …the sign-in ends, and a host is paired in the page still open: nobody's yet", await owner(P));
      const k = await P.ev(`h.publicKey()`); await Q.ev(`${YES}?.click()`);
      ok(await seen(Q, `h.records().length === 2`, 10_000), "E-11: …the second link's dialog is still there, and pairs too", await Q.ev(`document.getElementById("toast").textContent`));
      signedIn = true; acct = "acct-2"; await reload(Q);
      ok(await seen(Q, `localStorage.getItem("sb-hosts-owner") === "acct-2"`, 5000) && (await Q.ev(`h.records().length`)) === 2 && (await Q.ev(`h.publicKey()`)) === k, "E-11: …both are the first account's seen signed in after", await owner(Q));
      // (and somebody else signed in while a link of this person's is open in a page of theirs)
      await P.ev(`h.forget()`); acct = "acct-1"; await reload(P); await seen(P, `localStorage.getItem("sb-hosts-owner") === "acct-1"`, 5000);
      await P.ev(`location.hash = ${JSON.stringify(H.pairing().query)}`); await seen(P, `!!${YES}`, 5000);
      acct = "acct-2"; const n1 = H.sessions.list().devices.length; await P.ev(`${YES}.click()`);
      ok(await seen(P, `!document.querySelector("dialog.sb-hosts-dlg[open]")`, 5000) && (await P.ev(`h.records().length`)) === 0 && H.sessions.list().devices.length === n1, "E-12: somebody else is signed in by the time Pair is pressed: the link isn't theirs, and goes", await P.ev(`document.querySelector("dialog.sb-hosts-dlg .sb-hosts-msg")?.textContent`));
    }
    // (the old key's database in use in another tab: not the new person's until it's really gone)
    {
      const K = await fresh("acct-1"); acct = "acct-1"; await K.ev(`h.publicKey()`); await K.ev(`h.hold()`);
      acct = "acct-2"; const P = await B.tab(); await go(P, pairingUrl(site, H.pairing().query)); await seen(P, `!!${YES}`, 5000); await P.ev(`${YES}.click()`);
      ok(await seen(P, `/couldn't make sure whose/.test(document.querySelector("dialog.sb-hosts-dlg[open] .sb-hosts-msg")?.textContent ?? "")`, 20_000) && (await owner(P)) === "acct-1", "E-10: the last person's key can't be deleted yet: nothing is paired, and the hosts aren't the new person's", await owner(P));
      // (another tab says the same account is signed in now, as this one has stopped asking for the moment: no sign-out)
      const tells = (word) => K.ev(`(new BroadcastChannel("sagebrush-hosts-forget").postMessage(${JSON.stringify(word)}), true)`);
      await P.ev(`(document.getElementById("toast").textContent = "", true)`); await tells("other 1-0.1 acct-2");
      ok(!(await until(() => P.ev(`!${YES}`), 1000)) && (await P.ev(`document.getElementById("toast").textContent`)) === "", "E-10: …another tab of the new person's says so too: their link stays", await P.ev(`document.getElementById("toast").textContent`));
      await K.ev(`h.release()`); await P.ev(`${YES}.click()`);
      ok(await seen(P, `h.records().length === 1 && localStorage.getItem("sb-hosts-owner") === "acct-2"`, 10_000), "E-10: …tried again once it can: they are, and it's paired", await P.ev(`document.querySelector("dialog.sb-hosts-dlg .sb-hosts-msg")?.textContent`));
      await P.ev(`h.forget()`);
      // (…but a third person's name, or a sign-out, takes a link of the person's before)
      await K.ev(`h.resetKey()`); await K.ev(`localStorage.setItem("sb-hosts-owner", "acct-1")`); await K.ev(`h.publicKey()`);
      for (const [n, word, what] of [[2, "other 2-0.2 acct-3", "somebody else is signed in now"], [3, "forget 3-0.3", "a sign-out"]]) {
        await K.ev(`h.hold()`); const T = await B.tab(); await go(T, pairingUrl(site, H.pairing().query)); await seen(T, `!!${YES}`, 5000); await T.ev(`${YES}.click()`);
        const had = await seen(T, `/couldn't make sure whose/.test(document.querySelector("dialog.sb-hosts-dlg[open] .sb-hosts-msg")?.textContent ?? "")`, 20_000);
        const state = () => T.ev(`({ message: document.querySelector("dialog.sb-hosts-dlg .sb-hosts-msg")?.textContent ?? null, toast: document.getElementById("toast").textContent, owner: localStorage.getItem("sb-hosts-owner"), hosts: h.records().length })`);
        const before = await state(); await tells(word);
        const gone = await seen(T, `!document.querySelector("dialog.sb-hosts-dlg")`, 10_000);
        ok(had && gone, `E-10: …told there ${n === 2 ? "that " : "was "}${what}: the link goes`, { had, before, gone, after: await state() });
        await K.ev(`h.release()`);
      }
    }
    // (a link kept so, "Try again" shown, is still that person's alone: somebody else signed in by the time it's pressed)
    {
      const UNSETTLED = `/couldn't make sure whose/.test(document.querySelector("dialog.sb-hosts-dlg[open] .sb-hosts-msg")?.textContent ?? "")`;
      const kept = async (query) => {
        const K = await fresh("acct-1"); signedIn = true; acct = "acct-2"; await K.ev(`h.publicKey()`); await K.ev(`h.hold()`);
        const P = await B.tab(); await go(P, pairingUrl(site, query)); await seen(P, `!!${YES}`, 5000); await P.ev(`${YES}.click()`);
        const had = await seen(P, UNSETTLED, 20_000); await K.ev(`h.release()`);
        return { P, had };
      };
      // (`theirs`: another tab of the second person's makes the hosts theirs first; `says`: the third person's own tab
      //  comes up while this one asks; `none`: and the site has no answer for this one)
      for (const [n, theirs, says, none, what] of [[1, true, false, false, "after another tab of the person's own"], [2, true, true, false, "…heard from that one's tab as the site is asked"], [3, false, true, false, "with no tab of the person's own between"], [4, false, true, true, "…the site not answering this tab"]]) {
        const { P, had } = await kept(H.pairing().query), n0 = H.sessions.list().devices.length;
        if (theirs) { const T = await B.tab(); await go(T, site + "/agents/"); await seen(T, `localStorage.getItem("sb-hosts-owner") === "acct-2"`, 5000); await new Promise((r) => setTimeout(r, 300)); }
        const open = await P.ev(`!!${YES}`);
        acct = "acct-3";
        if (!says) await P.ev(`${YES}.click()`);
        else {
          let free = null;
          meAnswer = async () => { const id = acct; if (!free) { await new Promise((r) => { free = r; }); if (none) return new Response("no", { status: 503 }); } return Response.json({ account_id: id, name: id, email: "", usage: 0, limits: null }); };
          await P.ev(`${YES}.click()`); await until(() => !!free, 5000);
          const C = await B.tab(); await go(C, site + "/agents/"); await seen(C, `localStorage.getItem("sb-hosts-owner") === "acct-3"`, 5000); await new Promise((r) => setTimeout(r, 300));
          free();
        }
        const gone = await seen(P, `!document.querySelector("dialog.sb-hosts-dlg")`, 8000); await new Promise((r) => setTimeout(r, 300)); meAnswer = null;
        ok(had && open && gone && (await P.ev(`h.records().length`)) === 0 && H.sessions.list().devices.length === n0, `E-13.${n}: a kept link, and somebody else signed in, ${what}: it goes, and nothing is paired`, { had, open, gone, devices: H.sessions.list().devices.length - n0, records: await P.ev(`h.records().length`) });
      }
      // (the person's own tab heard while the site is asked whether it serves the link's relay: the pairing goes on)
      const q = new URLSearchParams(H.pairing().query); q.set("relay", `${site.replace("http:", "ws:")}/relay`);
      const { P, had } = await kept(String(q)); let free = null, at = 0; dialed.length = 0;
      const mine = () => new Response(JSON.stringify({ account_id: "acct-2", name: "Ada", email: "", usage: 0, limits: null, relay: "self" }), { headers: { "content-type": "application/json", "cache-control": "no-store" } });
      meAnswer = async () => { const i = at++; if (i === 0) return new Response("no", { status: 503 }); if (i === 1) await new Promise((r) => { free = r; }); return mine(); };
      await P.ev(`${YES}.click()`); const waits = await until(() => !!free, 5000);
      const T = await B.tab(); await go(T, site + "/agents/"); await seen(T, `localStorage.getItem("sb-hosts-owner") === "acct-2"`, 5000); await new Promise((r) => setTimeout(r, 300));
      free?.();
      ok(had && waits && await seen(P, `${YES} && !${YES}.disabled && ${YES}.textContent === "Try again"`, 15_000) && dialed.length > 0, "E-14: a kept link, and another tab of the person's own heard as the site is asked for its relay: the relay is dialed, and Pair can be pressed again", { had, waits, dialed: dialed.length, yes: await P.ev(`${YES}?.textContent`) });
      meAnswer = null; dialed.length = 0; asked.length = 0; await P.ev(`h.forget()`);
    }
    meAnswer = null; acct = "acct-1"; signedIn = false;
  }
  // ---- forgetHosts in a tab: its own open links closed; nothing paired, or twice: safe
  {
    const P = await B.tab(); await go(P, site + "/agents/");
    const { query } = H.pairing();
    const paired = await P.ev(`(async () => { location.hash = ${JSON.stringify(query)}; for (let i = 0; i < 100 && !document.querySelector("dialog.sb-hosts-dlg[open] .sb-yes"); i++) await new Promise((r) => setTimeout(r, 50)); document.querySelector("dialog.sb-hosts-dlg[open] .sb-yes").click(); for (let i = 0; i < 200 && !h.records().length; i++) await new Promise((r) => setTimeout(r, 50)); return h.records().length; })()`);
    ok(paired === 1 && (await P.ev(`h.open()`))?.open === 1, "F-1: paired again, a link open in this tab");
    const e0 = await P.ev(`h.epoch()`);
    const files = await P.ev(`o.renamedInChats()`);
    ok(files.paths.join() === "/proj/new.txt,/proj/b.txt" && files.after.join() === files.before.join(), "F-1: a file renamed: a kept chat that has it open has its new name, as recent as it was", files);
    const once = await P.ev(`o.movedAtOnce()`);
    ok(once.both === "/sub/a.ipynb,/sub/b.ipynb", "F-1: two files of a kept chat moved at once, in two tabs: both have their new names", once);
    ok(once.dropped === null && once.last === 2, "F-1: a chat taken out, or kept anew, while a file's new name is put in its copy: it stays out, and the newer copy stays", once);
    // (what the Agents page keeps of the hosts' chats: chat-cache.ts, agents/page/host-agents.ts)
    const kept = () => P.ev(`(async () => ({ dbs: (await indexedDB.databases()).map((d) => d.name).filter((n) => n === "sagebrush-host-chats-v1" || n === "sagebrush-host-copies-v1" || n === "sagebrush-place-files-v1"), keys: [...Object.keys(localStorage), ...Object.keys(sessionStorage)].filter((k) => /^sb-host-(chat|draft|early|new|reader|terms)/.test(k)) }))()`);
    await P.ev(`(async () => { for (const k of ["lists", "pins", "choice"]) localStorage.setItem("sb-host-chat-" + k + "-v1", "{}"); sessionStorage.setItem("sb-host-draft-v1", "{}"); sessionStorage.setItem("sb-host-terms-v1", "[]"); localStorage.setItem("sb-host-early-v1", "[]"); localStorage.setItem("sb-host-new-v1", "[]"); localStorage.setItem("sb-host-reader-v1", "[]"); for (const n of ["sagebrush-host-chats-v1", "sagebrush-host-copies-v1", "sagebrush-place-files-v1"]) await new Promise((r) => { const q = indexedDB.open(n, 1); q.onsuccess = () => { q.result.close(); r(); }; }); })()`);
    const k0 = await kept();
    await P.ev(`h.forget()`);
    const k1 = await kept();
    ok(k0.dbs.length === 3 && k0.keys.length === 8 && !k1.dbs.length && !k1.keys.length, "F-1: forgetHosts forgets this browser's copies of the hosts' chats and files, what opens their folders saved in Cloud, their lists, pins, choices and new ones, what was typed before it was known whose they are, and which terminals this tab had there", { k0, k1 });
    const r = await P.ev(`(async () => ({ ended: h.ended(), records: h.records().length, kept: localStorage.getItem("sb-hosts-v1"), db: await h.hasDeviceDb(), epoch: h.epoch() }))()`);
    ok(r.ended[0]?.reason === "signed out" && r.records === 0 && r.kept === null && r.db === false && r.epoch > e0, "F-1: forgetHosts closes this tab's own link, and forgets the records and the device key", r);
    const C = (generation, more) => ({ volume: "v1", password: "p1", folder: "/w", home: "/", generation, ...more });
    const seen2 = await P.ev(`h.copies(${JSON.stringify(C(3))}, ${JSON.stringify([C(2), C(5), C(9, { volume: "v2" }), C(9, { password: "p2" }), C(5, { at: 70 }), C(6, { at: 60 })])}, ${JSON.stringify([C(7), C(1, { volume: "v2", password: "p2" })])})`);
    ok(seen2.out.map((a) => a && a.volume + a.password + a.generation + (a.at ? "@" + a.at : "")).join() === "v1p13,v1p15,v1p15,v1p15,v1p15@70,v1p16@70," && seen2.kept === 40, "F-1: a version seen of a host's saved copy is kept if it's newer, for that copy only, and never over another copy the host tells of meanwhile", seen2);
    const twice = await P.ev(`(async () => { try { await h.forget(); await h.forget(); return { ok: true, records: h.records().length, db: await h.hasDeviceDb() }; } catch (e) { return { ok: false, e: String(e) }; } })()`);
    ok(twice.ok && twice.records === 0 && twice.db === false && P.errors.length === 0, "F-2: with nothing paired, and called again: nothing thrown, nothing left", twice);
  }
  // ---- two tabs, each pairing a first host at once: neither is a sign-out
  {
    const A = await B.tab(); await go(A, site + "/agents/"); await A.ev(`h.forget()`);
    const T = await B.tab(); await go(T, site + "/agents/");
    const e0 = await A.ev(`h.epoch()`);
    await A.ev(`o.pair("one", ${JSON.stringify(pairingUrl(site, H.pairing().query))}, true)`);
    await T.ev(`o.pair("two", ${JSON.stringify(pairingUrl(site, H2.pairing().query))}, false)`);
    ok(await seen(T, `o.result("two")?.ok === true`, 10_000), "T-1: a first pairing held in one tab, another host paired in a second", await T.ev(`o.result("two")`));
    // (what the second tab stored has reached the first, and so has any word of a sign-out)
    ok(await seen(A, `h.records().length === 1`, 5000), "T-1: …which the first tab sees");
    await A.ev(`o.free()`);
    ok(await seen(A, `o.result("one") !== null`, 10_000) && (await A.ev(`o.result("one").ok`)) === true, "T-1: …and the first pairing finishes too: nobody signed out", await A.ev(`o.result("one")`));
    const both = [await A.ev(`h.records().length`), await seen(T, `h.records().length === 2`, 5000), (await A.ev(`h.epoch()`)) === e0];
    ok(both[0] === 2 && both[1] && both[2], "T-1: both hosts kept, and no sign-out heard", both);
    // (the records gone from the storage isn't itself a sign-out)
    const kept = await T.ev(`localStorage.getItem("sb-hosts-v1")`);
    await T.ev(`localStorage.removeItem("sb-hosts-v1")`);
    ok(await seen(A, `h.records().length === 0`, 5000), "T-1: the records taken out of the storage by hand");
    await new Promise((r) => setTimeout(r, 200));
    ok((await A.ev(`h.epoch()`)) === e0, "T-1: …isn't heard as a sign-out");
    await T.ev(`localStorage.setItem("sb-hosts-v1", ${JSON.stringify(kept)})`);
    ok(await seen(A, `h.records().length === 2`, 5000), "T-1: …and they're put back");
    // (another tab's sign-out heard after this tab's writes, as when they land just after it forgot: they're taken back)
    await T.ev(`o.hear()`);
    ok(await seen(T, `h.records().length === 1 && h.records()[0].name === "lab box"`, 5000), "T-2: a sign-out heard late: the record this tab wrote goes, and no other tab's", await T.ev(`h.records()`));
    await A.ev(`o.hear()`);
    ok(await seen(A, `h.records().length === 0`, 5000), "T-2: …and the first tab's own");
    const e3 = await T.ev(`h.epoch()`); await A.ev(`h.forget()`); await seen(T, `h.epoch() > ${e3}`, 5000);
    await T.ev(`o.pair("three", ${JSON.stringify(pairingUrl(site, H2.pairing().query))}, false)`);
    ok(await seen(T, `o.result("three")?.ok === true`, 10_000) && (await T.ev(`h.hasDeviceDb()`)) === true, "T-3: a first pairing makes a device key", await T.ev(`o.result("three")`));
    await T.ev(`o.hear()`);
    ok(await seen(T, `t.kept().then((k) => k === null && h.records().length === 0)`, 5000), "T-3: …which goes with its record when a sign-out is heard late");
    // (a tab that made a key, asleep through another tab's sign-out and awake again as a new host is being paired there)
    await A.ev(`h.forget()`);
    await T.ev(`o.pair("old", ${JSON.stringify(pairingUrl(site, H2.pairing().query))}, false)`);
    ok(await seen(T, `o.result("old")?.ok === true`, 10_000), "T-5: a tab makes the device key", await T.ev(`o.result("old")`));
    const eT = await T.ev(`h.epoch()`);
    await A.ev(`h.forget()`);
    await A.ev(`o.pair("new", ${JSON.stringify(pairingUrl(site, H.pairing().query))}, true)`);
    ok(await seen(T, `h.epoch() > ${eT}`, 5000) && await seen(A, `t.kept().then((k) => k !== null)`, 900), "T-5: signed out in another, where a new pairing has its key and waits for its relay");
    await new Promise((r) => setTimeout(r, 1500)); // (past the moment the first tab takes back what it wrote)
    await A.ev(`o.free()`);
    ok(await seen(A, `o.result("new")?.ok === true && h.records().length === 1`, 10_000) && (await A.ev(`h.open()`))?.open >= 1, "T-5: the new pairing keeps its key, and the host is reached with it", await A.ev(`h.open()`));
    ok(A.errors.length === 0 && T.errors.length === 0, "T-3, T-5: no exceptions in either tab", [A.errors, T.errors]);
  }
  // ---- a tab that has no BroadcastChannel hears a sign-out too, with nothing paired to see removed
  {
    const T = await B.tab();
    await T.send("Page.addScriptToEvaluateOnNewDocument", { source: "delete window.BroadcastChannel;" });
    await go(T, site + "/agents/");
    const A = await B.tab(); await go(A, site + "/agents/");
    await A.ev(`localStorage.removeItem("sb-hosts-v1")`);
    ok(await seen(T, `localStorage.getItem("sb-hosts-v1") === null`, 5000), "T-4: nothing paired");
    await new Promise((r) => setTimeout(r, 200));
    const e0 = await T.ev(`h.epoch()`);
    ok((await T.ev(`typeof BroadcastChannel`)) === "undefined", "T-4: …and a tab without BroadcastChannel");
    await A.ev(`h.forget()`);
    ok(await seen(T, `h.epoch() > ${e0}`, 5000), "T-4: …hears a sign-out from the storage");
    // (a word that comes twice, by the channel and by the storage, is one sign-out; the next word another)
    const e1 = await A.ev(`h.epoch()`), hear = (w) => A.ev(`(window.dispatchEvent(new StorageEvent("storage", { key: "sb-hosts-forget", newValue: ${JSON.stringify(w)} })), h.epoch())`);
    const said = [await hear("forget 1-a"), await hear("forget 1-a"), await hear("forget 1-b")].map((e) => e - e1);
    ok(said.join() === "1,1,2", "T-4: …a sign-out heard twice is heard once", said);
    ok((await A.ev(`Object.keys(localStorage).filter((k) => /^sb-hosts/.test(k) && k !== "sb-hosts-preview").length`)) === 0, "T-4: …which leaves nothing there", await A.ev(`Object.keys(localStorage)`));
  }
  // ---- Sign out with a note or a post for all the person's agents that no host has (sign-out.ts, clear): said where
  //  it's asked whether to sign out, and put away for that account alone, or deleted if they say so there
  {
    // (the pages the rows before left open would settle a sign-out themselves, at a moment of their own)
    for (const t of (await B.send("Target.getTargets")).targetInfos) if (t.type === "page" && t.url.startsWith(site)) await B.send("Target.closeTarget", { targetId: t.targetId });
    signedIn = true; logoutFails = false;
    const A = await B.tab(); await go(A, site + "/agents/"); await seen(A, `!!document.querySelector(".sbacct-btn")`, 5000);
    const dbs = () => A.ev(`indexedDB.databases().then((l) => l.some((d) => d.name === "sagebrush-global-v1"))`);
    const put = (rows) => A.ev(`new Promise((r) => { const q = indexedDB.open("sagebrush-global-v1", 1); q.onupgradeneeded = () => { q.result.createObjectStore("records", { keyPath: "id" }); q.result.createObjectStore("meta"); }; q.onsuccess = () => { const t = q.result.transaction("records", "readwrite"), s = t.objectStore("records"); s.clear(); for (const x of ${JSON.stringify(rows)}) s.put(x); t.oncomplete = () => { q.result.close(); r(true); }; }; })`);
    // (put away: "account id", in order)
    const away = () => A.ev(`new Promise((r) => { const q = indexedDB.open("sagebrush-global-away-v1", 1); q.onupgradeneeded = () => q.result.createObjectStore("rows", { keyPath: ["of", "id"] }); q.onsuccess = () => { const c = q.result.transaction("rows").objectStore("rows").getAll(); c.onsuccess = () => { q.result.close(); r(c.result.filter((x) => x.id).map((x) => x.of + " " + x.id + (x.row.rec ? "" : " empty")).join()); }; }; })`);
    const BOX = `document.querySelector("dialog[open] .sbacct-tick input")`, SAYS = `document.querySelector("dialog[open]").textContent`;
    // (the menu's Sign out, and its dialog there)
    const begin = async (boxed = true) => { await A.ev(`(document.querySelector(".sbacct-btn").click(), [...document.querySelectorAll(".sbacct-menu button")].find((b) => b.textContent === "Sign out").click(), true)`); return seen(A, boxed ? `!!${BOX}` : `!!document.querySelector("dialog[open].sbacct-ask")`, 8000); };
    const press = (t) => A.ev(`([...document.querySelectorAll("dialog[open] .sbacct-foot button")].find((b) => b.textContent === ${JSON.stringify(t)}).click(), true)`);
    const asIn = async (id) => { signedIn = true; acct = id; const m = A.loads; await A.send("Page.reload", {}); await settle(A, m); await A.until(`window.ready === true && !h.asking()`, 10_000); await seen(A, `!!document.querySelector(".sbacct-btn")`, 5000); await A.ev(`h.seen("${id}", true)`); await A.ev(`h.answered()`); await A.ev(`(window.confirm = () => { sessionStorage.setItem("asked-out", "1"); return false; }, true)`); };
    const mine = [{ id: "a", rec: {}, got: 1 }, { id: "b", rec: {}, got: 1, there: true }];
    await A.ev(`new Promise((r) => { const q = indexedDB.deleteDatabase("sagebrush-global-away-v1"); q.onsuccess = q.onerror = () => r(true); })`);
    await asIn("acct-1"); await put(mine);
    const l0 = logouts, n0 = A.loads; await begin();
    const g1 = [await A.ev(`${BOX}?.checked`), await A.ev(SAYS)]; await press("Cancel"); await new Promise((r) => setTimeout(r, 300));
    ok(g1[0] === false && /only in this browser go off the page until you sign in here again, but stay on this computer/.test(g1[1]) && logouts === l0 && A.loads === n0 && await dbs() && !(await away()), "G-1: something no host has: said, with a box that isn't ticked, and Cancel leaves all as it is", [g1, logouts - l0, A.loads - n0, await dbs(), await away()]);
    await begin(); await press("Sign out"); await settle(A, n0);
    ok(logouts === l0 + 1 && !(await dbs()) && (await away()) === "acct-1 a", "G-1: …Sign out: off the page, and what no host has is put away for that account", [logouts - l0, await dbs(), await away()]);
    ok(!(await A.ev(`sessionStorage.getItem("asked-out")`)), "G-1: …with no question of the browser's own");
    // (ticked in one sign-out that is cancelled: the next starts anew. Then ticked and signed out: gone, but not another account's)
    await asIn("acct-9"); await put(mine); await begin(); await A.ev(`(${BOX}.click(), true)`); await press("Cancel"); await begin();
    const anew = await A.ev(`${BOX}?.checked`); await A.ev(`(${BOX}.click(), true)`); const n1 = A.loads; await press("Sign out"); await settle(A, n1);
    ok(anew === false && !(await dbs()) && (await away()) === "acct-1 a", "G-1: …ticked: deleted, and what is put away for another account isn't", [anew, await dbs(), await away()]);
    // (what couldn't be put away stays in the copy, shut for all but its account, and is put away the next time)
    await asIn("acct-9"); await put(mine); await A.ev(`(() => { const open = IDBFactory.prototype.open; IDBFactory.prototype.open = function (n, v) { if (n === "sagebrush-global-away-v1") throw new DOMException("no room", "QuotaExceededError"); return open.call(this, n, v); }; return true; })()`);
    signedIn = false; await A.ev(`h.forget()`); const held = [await dbs(), await A.ev(`localStorage.getItem("sb-global-whose")`)];
    const nx = A.loads; await A.send("Page.reload", {}); await settle(A, nx); await A.until(`window.ready === true && !h.asking()`, 10_000);
    await A.ev(`h.seen("acct-8", true)`); const shut = await A.ev(`new Promise((r) => { const q = indexedDB.open("sagebrush-global-v1"); q.onsuccess = () => { const c = q.result.transaction("records").objectStore("records").count(); c.onsuccess = () => { q.result.close(); r(c.result); }; }; })`); await A.ev(`h.asideAway()`); const after = [await dbs(), await away()];
    ok(held[0] && shut === 0 && after.join() === "false,acct-1 a,acct-9 a", "G-1: …no room to put it away: it stays, out of the records, and is put away, that account's, as the next one's page looks", [held, shut, after]);
    await A.ev(`new Promise((r) => { const q = indexedDB.deleteDatabase("sagebrush-global-away-v1"); q.onsuccess = q.onerror = () => r(true); })`);
    for (const [n, rows, what] of [[2, [{ id: "b", rec: {}, got: 1, there: true }, { id: "c", rec: {}, got: 1, from: "h" }], "a host has it all"], [3, null, "nothing was ever kept"]]) {
      await asIn("acct-1");
      if (rows) await put(rows);
      await A.ev(`(window.confirm = () => { sessionStorage.setItem("asked-out", "1"); return false; }, true)`);
      const l1 = logouts, k = A.loads; await begin(false); await new Promise((r) => setTimeout(r, 500)); const box = await A.ev(`!!${BOX}`); await press("Sign out"); const out = await until(() => logouts === l1 + 1, 5000); if (out) await settle(A, k);
      ok(out && !box && !(await A.ev(`sessionStorage.getItem("asked-out")`)) && !(await dbs()), `G-${n}: ${what}: nothing said of it`, [out, box, await A.ev(`sessionStorage.getItem("asked-out")`), await dbs()]);
    }
    // (the browser's answer doesn't come, or it can't read what it has: it isn't known, so the same is said)
    for (const [n, how] of [[5, "late"], [6, "fails"]]) {
      signedIn = true; const m = A.loads; await A.send("Page.reload", {}); await settle(A, m); await seen(A, `!!document.querySelector(".sbacct-btn")`, 5000);
      await put([{ id: "a", rec: {}, got: 1 }]); await A.ev(`o.reading("${how}")`);
      const l1 = logouts, k = A.loads; await begin(); const box = await A.ev(`${BOX}?.checked`); await press("Cancel"); await new Promise((r) => setTimeout(r, 400));
      ok(box === false && logouts === l1 && A.loads === k && await dbs(), `G-${n}: what's in the browser ${how === "late" ? "is read too late" : "can't be read"}: said, and Cancel leaves all as it is`, [box, logouts - l1, A.loads - k]);
      await begin(); await press("Sign out"); await settle(A, k);
      ok(logouts === l1 + 1, `G-${n}: …Sign out signs out`);
      await A.until(`window.ready === true && !h.asking()`, 15_000);
      ok((await A.ev(`o.tables()`)) !== null || /a$/.test(await away()), `G-${n}: …and it's in this browser still`, [await A.ev(`o.tables()`), await away()]);
    }
    // (written while nobody was signed in: as the first account is seen here it's marked, and only an answer settles it)
    {
      // (a page asks by itself who is signed in: its answer read, so that it changes nothing in the middle of what follows)
      const itsOwn = () => A.until(`window.ready === true && !h.asking()`, 10_000);
      signedIn = false; const m = A.loads; await A.send("Page.reload", {}); await settle(A, m); await itsOwn();
      await A.ev(`h.forget()`); await put([{ id: "a", rec: {}, got: 1 }]);
      const mark = () => A.ev(`localStorage.getItem("sb-global-whose")`), was = await mark(), one = await A.ev(`h.seen("acct-1")`), first = [await mark(), await dbs()];
      const two = await A.ev(`h.seen("acct-2", true)`), then = [await mark(), await dbs()];
      ok(was === null && one[0] === "in" && first.join() === "1,true" && two[0] === "in" && two[1] === "acct-2" && then.join() === "1,true", "G-7: an account seen with none known before: what was written here till then waits for the person's word, also as another account comes", [was, one, first, two, then]);
      await A.ev(`h.answered()`); const kept = await A.ev(`h.seen("acct-2", true)`), here = [await mark(), await dbs()];
      const three = await A.ev(`h.seen("acct-3", true)`);
      ok(kept[0] === "in" && here.join() === ",true" && three[0] === "in" && !(await dbs()) && /acct-2 a$/.test(await away()), "G-7: …answered: it's that account's, and is put away for it as another one signs in", [kept, here, three, await away()]);
      await A.ev(`h.forget()`); await put([{ id: "a", rec: {}, got: 1 }]); await A.ev(`h.seen("acct-4")`); await A.ev(`h.forget()`);
      const st = [await mark(), await dbs(), await away()], five = await A.ev(`h.seen("acct-5", true)`), st5 = [await mark(), await dbs()];
      ok(/^,true,.*acct-2 a$/.test(st.join()) && five[0] === "in" && st5.join() === "1,true", "G-7: …signed out before they answered: it stays, nobody's, and the next one to sign in is asked", [st, five, st5]);
      // (…and a page closed as that sign-out began, or one of notes that are theirs)
      for (const [copy, want] of [["", "1,true,"], ["acct-5", ",false,acct-5 a"]]) {
        await A.ev(`h.forget()`); await A.ev(`new Promise((r) => { const q = indexedDB.deleteDatabase("sagebrush-global-away-v1"); q.onsuccess = q.onerror = () => r(true); })`);
        await A.ev(`(localStorage.setItem("sb-hosts-leaving", JSON.stringify({ at: Date.now(), of: "acct-5", copy: "${copy}" })), true)`); await put([{ id: "a", rec: {}, got: 1 }]);
        const got = await A.ev(`h.seen("acct-6", true)`), now = [(await mark()) ?? "", await dbs(), await away()].join();
        ok(got[0] === "in" && now === want, `G-7: …a sign-out cut off as it began, the notes ${copy ? "that account's: put away for it" : "nobody's yet: the next one is asked"}`, [got, now]);
      }
      await A.ev(`h.answered()`); await A.ev(`h.forget()`);
      // (no room for the mark, though there's some for the owner's id)
      const full = () => A.ev(`(() => { const set = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k === "sb-global-whose") throw new DOMException("full", "QuotaExceededError"); return set.call(this, k, v); }; return true; })()`);
      const state = async () => [await A.ev(`h.waits()`), await mark(), await A.ev(`localStorage.getItem("sb-hosts-owner")`), await dbs()].join();
      await put([{ id: "a", rec: {}, got: 1 }]); await full();
      const in1 = await A.ev(`h.seen("acct-5")`), s1 = await state(), in2 = await A.ev(`h.seen("acct-5")`), s2 = await state();
      const m2 = A.loads; await A.send("Page.reload", {}); await settle(A, m2); await itsOwn();
      await A.ev(`h.seen("acct-5")`); const s3 = await state();
      ok(in1[0] === "in" && in2[0] === "in" && s1 === "true,,,true" && s2 === s1 && s3 === "true,1,acct-5,true", "G-8: no room to mark it: it waits all the same, and the next page marks it", [in1, s1, in2, s2, s3]);
      await A.ev(`h.forget()`); await put([{ id: "a", rec: {}, got: 1 }]); await full(); await A.ev(`h.seen("acct-5")`); await A.ev(`h.answered()`);
      const s4 = await state(); await A.ev(`h.seen("acct-5")`); const s5 = await state();
      ok(s4 === "false,,,true" && s5 === "false,,acct-5,true", "G-8: …answered in that page: not asked again there, and it's theirs", [s4, s5]);
      await A.ev(`h.forget()`); await A.ev(`h.seen("acct-6")`); const s6 = await state();
      ok(s6.startsWith("true,,"), "G-8: …after a sign-out the next account is asked", s6);
      await A.ev(`h.forget()`);
      // (written signed out, after a sign-out's own deletion and before its answer was heard: whoever is seen next is asked)
      // (…and the page itself asks who is signed in, a second after it is loaded or 1.5 s after a sign-out: that done first, for its
      //  answer would settle what follows, rightly, in the middle of it)
      const forgotten = async () => { await A.ev(`h.forget()`); await new Promise((r) => setTimeout(r, 1700)); await itsOwn(); };
      const lost = async () => { await forgotten(); await A.ev(`(localStorage.setItem("sb-hosts-leaving", JSON.stringify({ at: Date.now(), of: "acct-1", gone: true })), true)`); await put([{ id: "a", rec: {}, got: 1 }, { id: "b", rec: {}, got: 1, there: true }]); };
      const ids = () => A.ev(`new Promise((r) => { setTimeout(r, 5000, "no answer: its deletion waits, maybe"); const q = indexedDB.open("sagebrush-global-v1", 1); q.onupgradeneeded = () => { q.transaction.abort(); }; q.onerror = () => r(""); q.onsuccess = () => { const c = q.result.transaction("records").objectStore("records").getAllKeys(); c.onsuccess = () => { q.result.close(); r(c.result.join(" ")); }; }; })`);
      const rows = async () => { const l = await ids(); return l.startsWith("no answer") ? l : l.split(" ").filter(Boolean).length; };
      // (with room for the mark again)
      const m9 = A.loads; await A.send("Page.reload", {}); await settle(A, m9); await itsOwn();
      for (const who of ["acct-1", "acct-2"]) {
        await lost(); const got = await A.ev(`h.seen("${who}", true)`), now = [await mark(), await ids()];
        ok(got[0] === "in" && got[1] === who && now.join() === "1,a", `G-9: written after a sign-out whose answer was lost, then ${who === "acct-1" ? "the same account" : "another one"} is signed in: it stays and waits for their word, and what a host has goes`, [got, now]);
      }
      for (const who of [null, "acct-2"]) {
        await lost(); await A.ev(`o.reading("late") && o.still()`);
        await A.ev(`(window.got = null, h.seen(${JSON.stringify(who)}, true).then((r) => { window.got = r; }), true)`);
        // (asked, and no answer: it waits for 3 s of the page's own clock, no less and no more)
        const asked = await seen(A, `o.waiting() === 1`, 5000); await A.ev(`o.pass(2999)`); await new Promise((r) => setTimeout(r, 300)); const early = await A.ev(`window.got`);
        await A.ev(`o.pass(1)`); await seen(A, `window.got !== null`, 5000); const got = await A.ev(`window.got`), n = await ids();
        ok(asked && early === null && got?.[0] === "unsure", `G-9: …it waits 3 s for the browser to say what it has, ${who ? "somebody signed in" : "nobody signed in"}`, [asked, early, got]);
        // (…and its answer, once it comes, isn't acted on any more)
        const read = await A.ev(`o.readNow()`); await new Promise((r) => setTimeout(r, 300)); const then = await ids();
        ok(got?.[0] === "unsure" && n === "a b" && read > 0 && then === "a b", `G-9: …and where the browser takes more than 3 s to say what it has, ${who ? "somebody signed in" : "nobody signed in"}: nothing is deleted, it's asked again`, [got, n, read, then, await A.ev(`o.gone()`)]);
        const m10 = A.loads; await A.send("Page.reload", {}); await settle(A, m10); await itsOwn();
      }
      // (another tab writes to the copy, or deletes it, after this page has looked at it)
      const clean = async () => { const n = A.loads; await A.send("Page.reload", {}); await settle(A, n); await A.until(`window.ready === true && !h.asking()`, 10_000); };
      const left = async (rows) => { await forgotten(); await A.ev(`(localStorage.setItem("sb-hosts-leaving", JSON.stringify({ at: Date.now(), of: "acct-1", gone: true })), true)`); if (rows) await put(rows); };
      for (const who of [null, "acct-1", "acct-2"]) {
        await clean(); await left([{ id: "b", rec: {}, got: 1, there: true }]); await A.ev(`o.between("writes")`);
        const got = await A.ev(`h.seen(${JSON.stringify(who)}, true)`), n = await rows(), m = await mark();
        ok(got[0] === (who ? "in" : "out") && n === 1 && m === (who ? "1" : null), `G-10: a note written as that is settled, ${who ? `${who} signed in` : "nobody signed in"}: it stays${who ? " and waits for their word" : ""}`, [got, n, m]);
        // (they don't say, and are signed out by the site; then somebody signs in)
        const out = await A.ev(`h.seen(null, true)`), n1 = await rows(), next = await A.ev(`h.seen("acct-3", true)`), n2 = await rows(), m2 = await mark();
        ok(out[0] === "out" && n1 === 1 && next[0] === "in" && n2 === 1 && m2 === "1", "G-10: …nobody says whose it is, nobody is signed in, and then another one is: it's there still, and waits for their word", [out, n1, next, n2, m2]);
      }
      // (written while what a host has is being taken out: behind that, with nothing of nobody's there before)
      for (const who of ["acct-1", "acct-2"]) {
        await clean(); await left(Array.from({ length: 500 }, (_, i) => ({ id: `b${i}`, rec: {}, got: 1, there: true }))); await A.ev(`o.behind()`);
        const got = await A.ev(`h.seen("${who}", true)`), m = await mark(); let n = 0; for (let i = 0; i < 60 && (n = await rows()) !== 1; i++) await new Promise((r) => setTimeout(r, 50));
        const next = await A.ev(`h.seen("acct-3", true)`), n1 = await rows();
        ok(got[0] === "in" && m === "1" && n === 1 && next[0] === "in" && n1 === 1, `G-10: …written behind what is taken out then, ${who} signed in: it waits for their word, also as another one signs in`, [got, m, n, next, n1]);
      }
      for (const who of ["acct-1", "acct-2"]) {
        await clean(); await left([{ id: "w", rec: { kind: "host", data: { linked: true } }, got: 1 }, { id: "a", rec: {}, got: 1 }]);
        const got = await A.ev(`h.seen("${who}", true)`), n = await rows();
        ok(got[0] === "in" && n === 1, `G-10: …what the page itself said of the last hosts isn't kept with the notes, ${who} signed in`, [got, n]);
      }
      for (const who of [null, "acct-1"]) {
        await clean(); await left([{ id: "a", rec: {}, got: 1 }]); await A.ev(`o.between("deletes")`);
        const got = await A.ev(`h.seen(${JSON.stringify(who)}, true)`), t = await A.ev(`o.tables()`);
        ok(got[0] === (who ? "in" : "out") && t !== "", `G-11: the copy deleted by another tab as that is settled, ${who ? "somebody signed in" : "nobody signed in"}: none without its tables is left`, [got, t]);
      }
      for (const who of [null, "acct-1"]) {
        await clean(); await left(null); const was = await A.ev(`o.tables(true)`);
        const got = await A.ev(`h.seen(${JSON.stringify(who)}, true)`), t = await A.ev(`o.tables()`);
        ok(was === "" && got[0] === (who ? "in" : "out") && t !== "", `G-11: …one left so before, ${who ? "somebody signed in" : "nobody signed in"}: it's settled, and that one goes`, [was, got, t]);
      }
      await clean(); await A.ev(`h.forget()`);
      signedIn = true;
    }
    // (the page that signs out stands still in the middle; another page sees to the rest, and something new is written: that stays)
    for (const [who, erase] of [[null, false], ["acct-1", false], [null, true]]) {
      await A.ev(`new Promise((r) => { const q = indexedDB.deleteDatabase("sagebrush-global-away-v1"); q.onsuccess = q.onerror = () => r(true); })`);
      await asIn("acct-1"); await put(mine); await begin(); if (erase) await A.ev(`(${BOX}.click(), true)`);
      await A.ev(`(() => { const p = IDBTransaction.prototype, old = Object.getOwnPropertyDescriptor(p, "oncomplete"); Object.defineProperty(p, "oncomplete", { ...old, set(f) { if (this.db.name !== "sagebrush-global-away-v1" || this.mode !== "readwrite") return old.set.call(this, f); Object.defineProperty(p, "oncomplete", old); old.set.call(this, (e) => { window.goOn = () => f.call(this, e); }); } }); return true; })()`);
      const n = A.loads; await press("Sign out"); await seen(A, `!!window.goOn`, 10_000); await until(() => !signedIn, 5000);
      if (who) signedIn = true;
      const T = await B.tab(); await go(T, site + "/agents/"); await T.until(`window.ready === true && !h.asking()`, 10_000); await T.ev(`h.seen(${JSON.stringify(who)}, true)`);
      await T.ev(`new Promise((r) => { const q = indexedDB.open("sagebrush-global-v1", 1); q.onupgradeneeded = () => { q.result.createObjectStore("records", { keyPath: "id" }); q.result.createObjectStore("meta"); }; q.onsuccess = () => { const t = q.result.transaction("records", "readwrite"); t.objectStore("records").put({ id: "new", rec: {}, got: 2 }); t.oncomplete = () => { q.result.close(); r(true); }; }; })`);
      const has = () => T.ev(`new Promise((r) => { const q = indexedDB.open("sagebrush-global-v1"); q.onupgradeneeded = () => q.transaction.abort(); q.onerror = () => r("no copy"); q.onsuccess = () => { const c = q.result.transaction("records").objectStore("records").getAllKeys(); c.onsuccess = () => { q.result.close(); r(c.result.join()); }; }; })`);
      const was = await has(); await A.ev(`(window.goOn?.(), true)`); await settle(A, n); const now = [await has(), await away()];
      ok(was === "new" && now[0] === "new" && now[1] === (erase ? "" : "acct-1 a"), `G-13: written ${who ? "by the same account, signed in again," : "signed out"} as the page that signed out${erase ? ", deleting it all," : ""} still stands in the middle of that: it stays`, [was, now]);
      await B.send("Target.closeTarget", { targetId: T.targetId ?? T.id }).catch(() => {});
    }
    // (…or as it was about to delete what is put away: signed in again meanwhile, and out, keeping it)
    {
      await asIn("acct-1"); await put(mine); await begin(); await A.ev(`(${BOX}.click(), true)`);
      await A.ev(`(() => { const open = IDBFactory.prototype.open; IDBFactory.prototype.open = function (n, v) { const q = open.call(this, n, v); if (n !== "sagebrush-global-away-v1") return q; IDBFactory.prototype.open = open; let on; Object.defineProperty(q, "onsuccess", { set(f) { on = f; } }); q.addEventListener("success", (e) => { window.goOn = () => on.call(q, e); }); return q; }; return true; })()`);
      const n = A.loads; await press("Sign out"); await seen(A, `!!window.goOn`, 10_000); await until(() => !signedIn, 5000);
      const T = await B.tab(); await go(T, site + "/agents/"); await T.until(`window.ready === true && !h.asking()`, 10_000); await T.ev(`h.seen(null, true)`); signedIn = true; await T.ev(`h.seen("acct-1", true)`); await T.ev(`h.answered()`);
      await T.ev(`new Promise((r) => { const q = indexedDB.open("sagebrush-global-v1", 1); q.onupgradeneeded = () => { q.result.createObjectStore("records", { keyPath: "id" }); q.result.createObjectStore("meta"); }; q.onsuccess = () => { const t = q.result.transaction("records", "readwrite"); t.objectStore("records").put({ id: "new", rec: {}, got: 2 }); t.oncomplete = () => { q.result.close(); r(true); }; }; })`);
      signedIn = false; await T.ev(`h.forget()`); const was = await away(); await A.ev(`(window.goOn?.(), true)`); await settle(A, n); const now = await away();
      ok(was === "acct-1 new" && now === was, "G-13: …signed in again meanwhile, and out again, keeping it: what that one put away stays", [was, now]);
    }
    // (…or as it was about to put away what it had set aside: done for it meanwhile, had back, and deleted at the next sign-out)
    {
      await asIn("acct-1"); await put(mine); await begin();
      await A.ev(`(() => { const open = IDBFactory.prototype.open; IDBFactory.prototype.open = function (n, v) { const q = open.call(this, n, v); if (n !== "sagebrush-global-away-v1") return q; IDBFactory.prototype.open = open; let on; Object.defineProperty(q, "onsuccess", { set(f) { on = f; } }); q.addEventListener("success", (e) => { window.goOn = () => on.call(q, e); }); return q; }; return true; })()`);
      const n = A.loads; await press("Sign out"); await seen(A, `!!window.goOn`, 10_000); await until(() => !signedIn, 5000);
      const T = await B.tab(); await go(T, site + "/agents/"); await T.until(`window.ready === true && !h.asking()`, 10_000); await T.ev(`h.seen(null, true)`); await T.ev(`h.asideAway()`); const there = await away();
      signedIn = true; await T.ev(`h.seen("acct-1", true)`); await T.ev(`h.answered()`); await T.ev(`h.eraseAway("acct-1")`);
      signedIn = false; await T.ev(`h.forget()`); const was = await away(); await A.ev(`(window.goOn?.(), true)`); await settle(A, n); const now = await away();
      ok(/^acct-1 a(,|$)/.test(there) && was === "" && now === "", "G-14: put away by another page meanwhile, and deleted since: a page that comes to it late doesn't bring it back", [there, was, now]);
      await B.send("Target.closeTarget", { targetId: T.targetId ?? T.id }).catch(() => {});
    }
    const twice = await A.ev(`h.awayTwice()`);
    ok(twice.join() === "1,0", "G-12: put away again by a sign-out in another tab, as this one has it back: what that one put away stays", twice);
    // (Sign out everywhere: said in its dialog, and put away too)
    await A.ev(`new Promise((r) => { const q = indexedDB.deleteDatabase("sagebrush-global-away-v1"); q.onsuccess = q.onerror = () => r(true); })`);
    everywhere = []; await asIn("acct-1"); const e1 = A.loads;
    await put([{ id: "a", rec: {}, got: 1 }]);
    await A.ev(`(() => { document.querySelector(".sbacct-btn").click(); [...document.querySelectorAll(".sbacct-menu [role=menuitem]")].find((b) => b.textContent === "Sign out everywhere…").click(); })()`);
    const main = `[...document.querySelectorAll(".sbacct-dlg .sbacct-foot button")].find((b) => b.textContent === "Sign out everywhere" && !b.disabled)`, opened = await seen(A, `!!${main}`, 10_000), says = opened && await A.ev(SAYS);
    await A.ev(`(${main}?.click(), true)`); await settle(A, e1);
    ok(opened && /only in this browser: they go off the page until you sign in here again/.test(says) && everywhere.join() === "POST" && !(await dbs()) && (await away()) === "acct-1 a" && !(await A.ev(`sessionStorage.getItem("asked-out")`)), "G-4: Sign out everywhere: said in its dialog, and put away for that account", [says, everywhere, await dbs(), await away()]);
    everywhere = null;
    ok(A.errors.length === 0, "G-3: no exceptions", A.errors);
  }
  // ---- Sign out where the browser never answers a deletion: the server is asked all the same
  {
    signedIn = true; logoutFails = false;
    const A = await B.tab(); await go(A, site + "/agents/"); await A.ev(`h.forget()`);
    await A.ev(`o.pair("a", ${JSON.stringify(pairingUrl(site, H.pairing().query))}, false)`);
    ok(await seen(A, `o.result("a")?.ok === true`, 10_000) && (await A.ev(`h.open()`))?.open === 1 && await seen(A, `!!document.querySelector(".sbacct-btn")`, 5000), "W-1: signed in, a host paired, a link to it open", await A.ev(`o.result("a")`));
    const n = A.loads, l0 = logouts;
    await A.ev(`o.stall()`); await signOut(A);
    ok(await until(() => logouts === l0 + 1, 2000), "W-1: Sign out asks the server at once, though a deletion gets no answer");
    ok(await until(() => A.loads > n, 12_000), "W-1: …and the page reloads");
    await A.until(`window.ready === true`, 10_000);
    ok((await A.ev(`sessionStorage.getItem("asked")`)) === JSON.stringify({ records: 0, ended: ["signed out"] }), "W-1: …the host records and the open link gone before the server was asked", await A.ev(`sessionStorage.getItem("asked")`));
    await A.ev(`h.forget()`);
  }
  // ---- a sign-out while a connection or a first pairing is getting ready
  {
    const P = await B.tab(); await go(P, site + "/agents/");
    await P.ev(`h.publicKey()`);
    const rec = { id: H.keys.id, name: "lab box", key: new URLSearchParams(H.pairing().query).get("key"), port: 9, paired: 1 };
    const c = await P.ev(`o.openThenForget(${JSON.stringify(rec)})`);
    ok(c.sockets === 0 && c.result.failed === "signed out", "O-1: a sign-out while a connection looks up this browser's key: no socket opened", c);
    const link = pairingUrl(site, H.pairing().query);
    // (a database looked in again after the sign-out deleted it isn't made anew by that look)
    for (const [when, how] of [[0, "at once"], ["making", "as the device key is being made"], ["look 1", "as a key is first looked for"], ["look 2", "as the new one is being kept"], ["look 3", "just after it was kept"]]) {
      const r = await P.ev(`o.pairThenForget(${JSON.stringify(link)}, ${JSON.stringify(when)})`);
      ok(r.result.ok === false && /Signed out while pairing/.test(r.result.message) && r.records === 0 && r.db === false, `O-2: a browser's first pairing, signed out ${how}: no device key made, no record`, r);
    }
    const left = [];
    for (let ms = 1; ms <= 12; ms++) { const r = await P.ev(`o.pairThenForget(${JSON.stringify(link)}, ${ms})`); if (r.records || r.db) left.push({ ms, ...r }); }
    ok(left.length === 0, "O-2: …nor signed out 1 to 12 ms in, wherever that falls", left);
    ok(P.errors.length === 0, "O-2: no exceptions", P.errors);
  }
  // ---- one host forgotten: "Forgot" is said once the copies of its chats are gone, or says when they go
  {
    const P = await B.tab(); await go(P, site + "/agents/"); await P.ev(`h.forget()`);
    const one = { id: H.keys.id, name: "lab box", key: "A".repeat(43), port: 9, paired: 1 }, two = { ...one, id: H2.keys.id, name: "box two" };
    for (const [other, with_] of [[null, "the only host"], [two, "another host stays"]]) {
      const args = `${JSON.stringify(one)}, ${JSON.stringify(other)}`, stays = other ? two.id : "";
      const r = await P.ev(`o.forgetOne(${args}, 700)`);
      ok(r.told && /^Forgot lab box here\./.test(r.said) && !/copies/.test(r.said) && r.left.join() === stays, `P-10: Forget (${with_}), the copies' database slow to answer: said, and the copies are gone`, r);
      ok(r.first?.answered && r.first.at >= 700, `P-10: …(${with_}) and nothing said before it answered`, r);
      await P.ev(`h.forget()`);
      const n = await P.ev(`o.forgetOne(${args}, null)`);
      ok(n.told && /^Forgot lab box here\..* The copies of its chats here go when the Agents page is next opened\.( Your other hosts may still work with it: .*)?$/.test(n.said) && / Your other hosts may still/.test(n.said) === !other && n.left.includes(one.id) && n.first?.at >= 2900, `P-10: …(${with_}) without an answer: said all the same, after 3 s, and when they go`, n);
      // (the other hosts: this page has no copy of their records to say it in. The second time round it's the classic UI, which has none ever)
      // (and so they do, in the classic UI; in the next one the hosts' own page sees to it (test-host-chats))
      await go(P, site + "/agents/?ui=classic");
      ok(await until(async () => (await P.ev(`o.copies()`)).join() === stays, 5000), `P-10: …(${with_}) the classic page opened next: they're gone, and only they`, await P.ev(`o.copies()`));
      await P.ev(`h.forget()`);
      const out = await P.ev(`o.forgetOne(${args}, 700, true)`);
      ok(out.told === false && out.said === "" && out.first === null, `P-10: …(${with_}) another tab's sign-out heard while the copies are deleted: nothing said of that host`, out);
      await P.ev(`h.forget()`);
    }
    const slow = await P.ev(`o.known("slow", 300)`), fails = await P.ev(`o.known("fails")`), held = await P.ev(`o.known("held", 300)`);
    ok(slow.known === true && slow.gone, "P-10: a copy slow to be deleted: waited for", slow);
    ok(fails.known === false, "P-10: one that can't be deleted isn't said to be gone", fails);
    ok(held.known === true && held.gone, "P-10: the copies' database in use in another tab for a moment: waited for", held);
    ok(P.errors.length === 0, "P-10: no exceptions", P.errors);
  }
  // ---- another tab's sign-out heard only as this tab writes a key or a chat's copy, the deletion done before: taken back
  {
    const P = await B.tab(); await go(P, site + "/agents/"); await P.ev(`h.forget()`);
    const key = await P.ev(`o.lateWrite("key", "write")`);
    ok(key.heard === 1 && key.before === true && key.after.join() === "false", "O-3: a device key whose write is under way as another tab's sign-out is heard: gone a second later", key);
    await P.ev(`h.forget()`);
    const chat = await P.ev(`o.lateWrite("chat", "write")`);
    ok(chat.heard === 1 && chat.before === false && chat.after.join() === "false", "O-3: …and the copy of a host's chat: gone at once", chat);
    await P.ev(`h.forget()`);
    const early = await P.ev(`o.lateWrite("chat", "open")`);
    ok(early.heard === 1 && early.before === false && early.after.join() === "false", "O-3: …heard while the copies' database is being opened: no copy written", early);
    await P.ev(`h.forget()`); await P.ev(`h.plant(${JSON.stringify({ id: H2.keys.id, name: "box two", key: "A".repeat(43), port: 9, paired: 1 })})`);
    const anew = await P.ev(`o.lateWrite("chat", "write", ["since"])`);
    ok(anew.before === false && anew.after.join() === "false,true", "O-3: …a host remembered by then: only what was written before the sign-out was heard goes", anew);
    // (a host remembered by then, in each of these, so the copies go one by one)
    const again = async (X) => { await X.ev(`h.forget()`); await X.ev(`h.plant(${JSON.stringify({ id: H2.keys.id, name: "box two", key: "A".repeat(43), port: 9, paired: 1 })})`); };
    await again(P); const same = await P.ev(`o.lateChat("same")`);
    ok(same.heard && same.last === 3, "O-4: a chat kept again right after the sign-out was heard, in the same millisecond: that copy stays", same);
    await again(P); const between = await P.ev(`o.lateChat("between")`);
    ok(between.looked && between.last === 3, "O-4: …kept again while the copies to take back are being looked up: it stays", between);
    await again(P); const fails = await P.ev(`o.lateChat("fails")`);
    ok(fails.heard && fails.last === null, "O-4: a copy whose replacement couldn't be written, then the sign-out heard: gone", fails);
    await again(P); const gone = await P.ev(`o.lateLeave()`);
    ok(gone.heard && gone.was === 1 && gone.left === null, "O-4: a chat first kept as the page goes, then the sign-out heard: gone", gone);
    await again(P);
    const X = await B.tab(); await go(X, site + "/agents/"); const closed = await X.ev(`o.lateChat("closed")`);
    await new Promise((r) => setTimeout(r, 100)); await B.send("Target.closeTarget", { targetId: X.targetId }); await new Promise((r) => setTimeout(r, 1500));
    const left = await P.ev(`o.chatLast()`);
    ok(closed.heard && left === null, "O-4: …the tab that wrote it closed 100 ms after it heard: gone", { closed, left });
    await P.ev(`h.forget()`);
    ok(P.errors.length === 0, "O-3, O-4: no exceptions", P.errors);
  }
  // ---- pairing dialogs open at a sign-out in another tab: gone, whether asked about or under way
  for (const fails of [false, true]) {
    const say = fails ? "D-2 (the server's sign-out fails)" : "D-1";
    signedIn = true; logoutFails = fails;
    const n0 = H.sessions.list().devices.length;
    const A = await B.tab(); await go(A, site + "/agents/");
    ok(await seen(A, `!!document.querySelector(".sbacct-btn")`, 5000), `${say}: signed in`);
    await A.ev(`h.forget()`); await A.ev(`h.plant(${JSON.stringify({ id: H2.keys.id, name: "box two", key: "A".repeat(43), port: 9, paired: 1 })})`);
    const T = await B.tab(); await go(T, pairingUrl(site, H.pairing().query));
    const U = await B.tab(); await go(U, pairingUrl(site, H.pairing().query));
    const asks = `!!document.querySelector("dialog.sb-hosts-dlg[open] .sb-yes")`;
    ok(await seen(T, asks, 5000) && await seen(U, asks, 5000), `${say}: two other tabs each ask about a pairing link`);
    await U.ev(`(() => { o.holdRelay(); document.querySelector("dialog.sb-hosts-dlg .sb-yes").click(); })()`);
    const n = A.loads, l0 = logouts;
    await signOut(A); await settle(A, n);
    ok(logouts === l0 + 1, `${say}: signed out in the first tab`);
    ok(await seen(T, `!document.querySelector("dialog.sb-hosts-dlg")`, 5000), `${say}: the untouched dialog is gone, its link with it`);
    ok(await seen(U, `!document.querySelector("dialog.sb-hosts-dlg")`, 5000), `${say}: …and the one under way`);
    ok(/Sign out was chosen/.test(await U.ev(`document.getElementById("toast").textContent`)), `${say}: …saying why`, await U.ev(`document.getElementById("toast").textContent`));
    // (a key whose write fell just after the sign-out is taken back a second later; a database left behind empty holds nothing)
    await U.ev(`o.free()`); await new Promise((r) => setTimeout(r, 1500));
    const left = await U.ev(`(async () => ({ dialogs: document.querySelectorAll("dialog").length, records: h.records().length, key: await t.kept() }))()`);
    ok(left.dialogs === 0 && left.records === 0 && left.key === null && H.sessions.list().devices.length === n0, `${say}: …with nothing to try again, no record, no key, and the host never given the code`, left);
    // (what the first tab shows after its reload is what is so: the account as the server has it, and no hosts)
    const who = fails ? ".sbacct-btn" : ".sbacct-in";
    ok(await seen(A, `!!document.querySelector("${who}")`, 5000), `${say}: the page shows the account ${fails ? "still signed in" : "signed out"}`);
    await A.ev(`localStorage.setItem("sb-hosts-preview", "1"); window.hooksRun(); document.getElementById("sb-hosts-btn").click()`);
    ok(await seen(A, `/^Add a host/.test(document.querySelector("dialog.sb-hosts-dlg[open]")?.textContent ?? "")`, 5000) && (await A.ev(`localStorage.getItem("sb-hosts-v1")`)) === null && (await A.ev(`t.kept()`)) === null, `${say}: …and no hosts, every record and the key gone`);
    // (closed: an open one asks the site anew when another tab says who is signed in, a closed one never, and S-0 below
    //  counts what is asked)
    await A.ev(`document.querySelector("dialog.sb-hosts-dlg[open] .sb-close").click()`);
    ok([A, T, U].every((x) => x.errors.length === 0), `${say}: no exceptions in any tab`, [A.errors, T.errors, U.errors]);
  }
  // (a pairing the person cancelled, the dialog's close event still to come, as in a tab in the background: a sign-out
  //  says nothing of it; nor after)
  {
    const P = await B.tab(); await go(P, pairingUrl(site, H.pairing().query));
    await P.until(`!!document.querySelector("dialog.sb-hosts-dlg[open] .sb-no")`, 5000);
    const said = await P.ev(`(async () => { const t = document.getElementById("toast"); t.textContent = ""; document.querySelector("dialog.sb-hosts-dlg .sb-no").click(); dispatchEvent(new Event("sb-hosts-forgotten")); const a = t.textContent; await new Promise((r) => setTimeout(r, 300)); dispatchEvent(new Event("sb-hosts-forgotten")); return [a, t.textContent, document.querySelectorAll("dialog").length]; })()`);
    ok(said.join() === ",,0", "D-3: cancelled, then a sign-out, before the dialog's close event and after: nothing said of that pairing", said);
  }
  // ---- a self-hosted site's own relay: only when the site says so, and the link out of the address bar meanwhile
  {
    const { query, code } = H.pairing();
    const link = (relay) => { const q = new URLSearchParams(query); q.set("relay", relay); return `${site}/agents/#${q}`; };
    // (the tabs of before are closed: each asks who is signed in, too)
    const closeAll = async () => { for (const t of (await B.send("Target.getTargets")).targetInfos) if (t.type === "page" && t.url.startsWith(site)) await B.send("Target.closeTarget", { targetId: t.targetId }); };
    await closeAll();
    const own = `${site.replace("http:", "ws:")}/relay`;
    const says = (body) => async () => new Response(JSON.stringify(body), { headers: { "content-type": "application/json", "cache-control": "no-store" } });
    // (the page's account menu asks the site once as the page opens: not counted. Pair takes the answer of a question
    //  that's still open rather than ask again, so what's counted after this starts once the page has read that one)
    const open = async (relay, read = true) => { asked.length = 0; const P = await B.tab(); await go(P, link(relay)); await P.until(`!!document.querySelector("dialog.sb-hosts-dlg[open]")`, 5000); await until(() => asked.length > 0, 5000); if (read) { await P.until(`!h.asking()`, 5000); asked.length = 0; } return P; };
    const press = (P) => P.ev(`document.querySelector("dialog.sb-hosts-dlg[open] .sb-yes").click()`);
    const back = (P) => seen(P, `document.querySelector("dialog.sb-hosts-dlg[open] .sb-yes").textContent === "Try again"`, 10_000);
    // (Pair while the page's own first question is open: one answer for who is signed in, and what it says of a relay is
    //  never taken for the answer to the question about the relay)
    {
      // (this account is signed in here already: a new one's first answer is asked for twice)
      meAnswer = says({ account_id: "a", relay: "self" }); await open(own);
      const open1 = [];
      meAnswer = async () => { await new Promise((r) => open1.push(r)); return says({ account_id: "a", relay: "self" })(); };
      const P = await open(own, false);
      await press(P);
      ok(asked.length === 1 && !(await until(() => asked.length > 1 || dialed.length > 0, 500)), "S-0: Pair while the page still asks who is signed in: that answer is waited for, not asked for twice", { asked, dialed });
      open1[0]();
      ok(await until(() => asked.length === 2, 5000) && !(await until(() => dialed.length > 0, 500)), "S-0: …then the site is asked about its relay, and nothing is dialed before that answer", { asked, dialed });
      open1[1]();
      ok(await until(() => dialed.length > 0, 5000), "S-0: …the yes: the page dials", dialed);
      await back(P);
      dialed.length = 0;
    }
    let release;
    const gate = new Promise((r) => { release = r; });
    // (as the page opens, and first when Pair is pressed: who is signed in, answered at once; the next is for the relay)
    let quick = 2;
    meAnswer = async () => { if (quick-- <= 0) await gate; return says({ account_id: "a", relay: "self" })(); };
    const P = await open(own);
    await press(P);
    ok(await until(() => asked.length === 2, 5000), "S-1: a link naming the site's own relay: the site is asked whether it serves one");
    const w = await P.ev(`({ href: location.href, all: JSON.stringify([{ ...localStorage }, { ...sessionStorage }, history.state, document.cookie]), yes: document.querySelector("dialog.sb-hosts-dlg[open] .sb-yes").textContent })`);
    ok(!w.href.includes(code) && !/pair=|key=/.test(w.href) && !w.all.includes(code), "S-2: while the answer is on its way, the code is neither in the address bar nor stored", w);
    ok(w.yes === "Pairing…" && dialed.length === 0, "S-3: …no answer yet isn't a no, and nothing is dialed", { w, dialed });
    release();
    ok(await until(() => dialed.length > 0, 5000) && dialed.every((u) => u.startsWith(`${site}/relay/v1/connect?host=`)), "S-4: the late yes: the page dials its own origin plus /relay", dialed);
    await back(P);
    ok(!(await P.ev(`JSON.stringify([{ ...localStorage }, { ...sessionStorage }])`)).includes("self"), "S-5: the site's answer isn't kept in the browser");
    for (const [what, a] of [["no field", says({ account_id: "a" })], ["another value", says({ relay: "wss://evil.example" })], ["an HTML page", async () => new Response("<h1>hi</h1>", { headers: { "content-type": "text/html", "cache-control": "no-store" } })], ["an error", async () => new Response("no", { status: 500 })]]) {
      meAnswer = a; dialed.length = 0; asked.length = 0;
      await press(P);
      await until(() => asked.length === 2, 5000);
      ok(await back(P) && asked.length === 2 && dialed.length === 0, `S-6: asked again, and the site answers with ${what}: its own origin is refused, nothing dialed`, { asked, dialed });
    }
    meAnswer = says({ relay: "self" }); dialed.length = 0; asked.length = 0;
    for (const r of [own + "2", site.replace("http:", "ws:"), "wss://evil.example/relay"]) {
      const T = await open(r);
      await press(T);
      ok(await back(T) && dialed.length === 0 && asked.length === 1, `S-7: another relay (${r.replace(/:\d+/, "")}) is refused, whatever the site says`, { dialed, asked });
    }
    // (signed out: the relay would turn this browser away)
    {
      let who = 401;
      meAnswer = async () => (who === 401 ? new Response("{}", { status: 401 }) : says({ account_id: "a", relay: "self" })());
      const T = await open(own), msg = `document.querySelector("dialog.sb-hosts-dlg[open] .sb-hosts-msg")`;
      dialed.length = 0;
      const said = await seen(T, `/not signed in/.test(${msg}.textContent)`, 5000), link = await T.ev(`(() => { const a = ${msg}.querySelector("a"); return a && [a.textContent, a.getAttribute("href"), a.target]; })()`);
      ok(said && link?.join() === "Sign in,/auth/login?return=%2Fagents%2F,_blank", "S-8: signed out, a link through the site's own relay: it says to sign in, before Pair, and the sign-in isn't told the link", link);
      await press(T);
      ok(await back(T) && await T.ev(`/not signed in/.test(${msg}.textContent)`) && dialed.length === 0, "S-8: …Pair all the same says so again, and dials nothing", dialed);
      who = 200;
      await press(T);
      ok(await until(() => dialed.length > 0, 5000), "S-8: …signed in meanwhile, in another tab: Pair goes on with the same link", dialed);
      await back(T); dialed.length = 0;
      who = 401;
      const O = await open("wss://relay.elsewhere.example");
      ok(!(await seen(O, `/not signed in/.test(${msg}.textContent)`, 700)), "S-8: a link through another relay says nothing of signing in here");
      // (no pairing code in it: signing in wouldn't help)
      { const q = new URLSearchParams(query); q.delete("pair"); q.set("relay", own); const N = await B.tab(); await go(N, `${site}/agents/#${q}`); await N.until(`!!${msg}`, 5000); await new Promise((r) => setTimeout(r, 500)); const first = await N.ev(`${msg}.textContent`); await press(N);
        ok(await back(N) && first === "" && /no pairing code/.test(await N.ev(`${msg}.textContent`)), "S-8: a link without a code: that's what is said, signed out too", [first, await N.ev(`${msg}.textContent`)]); }
      // (the page open for long: signed in as it loaded, not when a link is opened in it; signed in again in another tab, and back)
      who = 200;
      const L1 = await B.tab(); await go(L1, `${site}/agents/`); await L1.until(`!h.asking()`, 5000); who = 401;
      const q1 = new URLSearchParams(query); q1.set("relay", own);
      await L1.ev(`(location.hash = ${JSON.stringify("#" + q1)}, true)`);
      const late = await seen(L1, `/not signed in/.test(${msg}?.textContent)`, 5000);
      who = 200; await L1.ev(`(dispatchEvent(new Event("focus")), true)`);
      ok(late && await seen(L1, `${msg}.textContent === ""`, 5000), "S-8: the session ended while the page was open: said too; signed in elsewhere and back, it's no longer said", [late, await L1.ev(`${msg}?.textContent`)]);
      // (the owner before not settled, another tab holding the browser's database: the sign-in is still what's said)
      { const H0 = await B.tab(); await go(H0, `${site}/agents/`); await H0.ev(`(async () => { await t.deviceKey(); window.held = await new Promise((r, no) => { const q = indexedDB.open("sagebrush-host-device-v1"); q.onsuccess = () => r(q.result); q.onerror = no; }); held.onversionchange = () => {}; localStorage.setItem("sb-hosts-owner", localStorage.getItem("sb-hosts-owner") ?? "acct-gone"); return true; })()`);
        who = 401; const O2 = await open(own); dialed.length = 0; await press(O2);
        ok(await back(O2) && await O2.ev(`/not signed in/.test(${msg}.textContent) && !!${msg}.querySelector("a")`) && dialed.length === 0, "S-8: …Pair while another tab holds this browser's key: to sign in is still what's said", await O2.ev(`${msg}.textContent`));
        await H0.ev(`(held.close(), true)`); }
      meAnswer = null;
    }
    // (Pair on such a link, and while the site is asked: a sign-out in another tab, or Cancel)
    for (const how of ["a sign-out in another tab", "Cancel"]) {
      await closeAll();
      const A = await B.tab(); await go(A, site + "/agents/"); await A.ev(`h.forget()`);
      // (what it asks after that, 1.5 s later, isn't counted here)
      await new Promise((r) => setTimeout(r, 1700)); await A.until(`!h.asking()`, 5000);
      meAnswer = says({ relay: "self" });
      const T = await open(own);
      let go2, first = true; meAnswer = async () => { if (first) { first = false; return says({ relay: "self" })(); } await new Promise((r) => { go2 = r; }); return says({ relay: "self" })(); };
      dialed.length = 0;
      await press(T);
      ok(await until(() => asked.length === 2 && go2, 5000), `S-9: Pair by the site's own relay, the site asked (${how})`);
      await (how === "Cancel" ? T.ev(`document.querySelector("dialog.sb-hosts-dlg[open] .sb-no").click()`) : A.ev(`h.forget()`));
      await seen(T, `!document.querySelector("dialog.sb-hosts-dlg")`, 5000);
      go2(); await new Promise((r) => setTimeout(r, 1500));
      const left = async () => T.ev(`(async () => ({ key: (await h.hasDeviceDb()) ? await t.kept() : null, records: h.records().length, dialogs: document.querySelectorAll("dialog").length }))()`);
      const a = await left(); meAnswer = null;
      const m = T.loads; await T.send("Page.reload", {}); await settle(T, m);
      const b = await left();
      ok(dialed.length === 0 && [a, b].every((x) => x.key === null && x.records === 0 && x.dialogs === 0) && T.errors.length === 0, `S-9: …${how}: nothing dialed, and no key or record, then or after a reload`, { a, b, dialed });
    }
    meAnswer = says({ relay: "self" });
    // (Forget on a host reached by the site's own relay, and a sign-out while the site is asked)
    {
      const T = await B.tab(); await go(T, site + "/agents/");
      await T.ev(`localStorage.removeItem("sb-hosts-owner")`); // (nobody's: an account's are hidden while signed out)
      const p = new URLSearchParams(query);
      ok(await T.ev(`h.plant(${JSON.stringify({ id: p.get("host"), key: p.get("key"), name: "own", relay: own, paired: 1 })})`), "S-8: a host remembered by the site's own relay");
      let let_; meAnswer = async () => { await new Promise((r) => { let_ = r; }); return says({ relay: "self" })(); };
      await T.ev(`localStorage.setItem("sb-hosts-preview", "1"); window.hooksRun(); document.getElementById("sb-hosts-btn").click()`);
      asked.length = 0; dialed.length = 0;
      await T.ev(`document.querySelector("dialog.sb-hosts-dlg[open] .sb-forget").click()`);
      await until(() => asked.length === 1 && let_, 5000);
      await T.ev(`h.forget()`); let_(); await new Promise((r) => setTimeout(r, 500));
      ok(dialed.length === 0 && !(await T.ev(`h.hasDeviceDb()`)) && (await T.ev(`h.records().length`)) === 0, "S-8: …Forget, then a sign-out while the site is asked: nothing dialed, no device key made", dialed);
    }
  }
} finally {
  await B.close();
  server.stop(true);
  pub.stop(true);
  L.stop();
  H.stop(); H2.stop();
  relay.kill();
  cleanup();
}
done();
