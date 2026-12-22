// ci: web-runner order=610 runner=bun chrome
// The page's side of P1 in headless Chromium, with real WebCrypto and IndexedDB: this browser's device key kept
// non-extractable across loads (exportKey of its private half fails, and no fallback), the Agents page's pairing link
// taken out of the address bar at once with the person asked first and told where a link may come from, a link with
// its pairing in the query refused, and pairing from the page through the relay program to a real host.
//   CHROME=google-chrome bun web/workspace/hostlink/test-hostlink-page.mjs
import { connect as tcp, createServer } from "node:net";
import { join } from "node:path";
import { browser } from "../../agents/a14-cases.mjs";
import { pairingUrl } from "../../../host/src/link/pair-link.ts";
import { startTransport } from "../../../host/src/transport.ts";
import { VerbTable } from "../../../host/src/verbs.ts";
import { check, cleanup, freePort, spawnTracked, tempHome, until } from "../../../host/test/kit.mjs";

const here = new URL(".", import.meta.url).pathname;
const { ok, done } = check("hostlink-page");
const entry = join(here, "test-hostlink-page-entry.ts");
const built = await Bun.build({ entrypoints: [entry], target: "browser", format: "esm", define: { __SB_RELAYS__: "[]" } });
if (!built.success) throw new Error("the test entry didn't build: " + built.logs.join("\n"));
const js = await built.outputs[0].text();
const html = `<!doctype html><html><head></head><body><div class="top"><span class="top-actions"></span></div><div id="toast" hidden></div><script type="module" src="/entry.js"></script></body></html>`;
// (the site's account answer, and what the page dials at the site's own origin: self-hosted sites, S- below)
let meAnswer = async () => new Response("not found", { status: 404 });
const asked = [], dialed = [];
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (r) => new URL(r.url).pathname === "/api/share/me" ? (asked.push(r.url), meAnswer()) : r.headers.get("upgrade") ? (dialed.push(r.url), new Response("no", { status: 503 })) : new URL(r.url).pathname === "/entry.js" ? new Response(js, { headers: { "content-type": "text/javascript" } }) : new Response(html, { headers: { "content-type": "text/html" } }) });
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
    ok((await P.ev(`JSON.stringify(Object.keys(localStorage)).includes("x25519") || JSON.stringify(Object.values(localStorage)).length > 4000`)) === false, "K-4: nothing of the key in localStorage");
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
      // (a browser new to the host: its own key, so a pairing would show there)
      await T.ev(`new Promise((r, no) => { localStorage.clear(); const d = indexedDB.deleteDatabase("sagebrush-host-device-v1"); d.onsuccess = r; d.onerror = d.onblocked = no; }).then(() => { ${DLG}.querySelector(".sb-yes").click(); })`);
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
    ok(/only use a pairing link from your host's own terminal or panel/i.test(d.text) && /never use one that someone sent you/i.test(d.text), "P-3: the dialog says a pairing link comes only from the host's own terminal or panel", d.text);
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
    ok(P.errors.length === 0, "C9: no exceptions on the page through pairing and Forget", P.errors);
  }
  // ---- a self-hosted site's own relay: only when the site says so, and the link out of the address bar meanwhile
  {
    const { query, code } = H.pairing();
    const link = (relay) => { const q = new URLSearchParams(query); q.set("relay", relay); return `${site}/agents/#${q}`; };
    const own = `${site.replace("http:", "ws:")}/relay`;
    const says = (body) => async () => new Response(JSON.stringify(body), { headers: { "content-type": "application/json", "cache-control": "no-store" } });
    const open = async (relay) => { const P = await B.tab(); await go(P, link(relay)); await P.until(`!!document.querySelector("dialog.sb-hosts-dlg[open]")`, 5000); return P; };
    const press = (P) => P.ev(`document.querySelector("dialog.sb-hosts-dlg[open] .sb-yes").click()`);
    const back = (P) => seen(P, `document.querySelector("dialog.sb-hosts-dlg[open] .sb-yes").textContent === "Try again"`, 10_000);
    let release;
    const gate = new Promise((r) => { release = r; });
    meAnswer = async () => { await gate; return says({ account_id: "a", relay: "self" })(); };
    const P = await open(own);
    await press(P);
    ok(await until(() => asked.length === 1, 5000), "S-1: a link naming the site's own relay: the site is asked whether it serves one");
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
      await until(() => asked.length === 1, 5000);
      ok(await back(P) && asked.length === 1 && dialed.length === 0, `S-6: asked again, and the site answers with ${what}: its own origin is refused, nothing dialed`, { asked, dialed });
    }
    meAnswer = says({ relay: "self" }); dialed.length = 0; asked.length = 0;
    for (const r of [own + "2", site.replace("http:", "ws:"), "wss://evil.example/relay"]) {
      const T = await open(r);
      await press(T);
      ok(await back(T) && dialed.length === 0 && asked.length === 0, `S-7: another relay (${r.replace(/:\d+/, "")}) is refused, whatever the site says`, { dialed, asked });
    }
  }
} finally {
  await B.close();
  server.stop(true);
  pub.stop(true);
  L.stop();
  H.stop();
  relay.kill();
  cleanup();
}
done();
