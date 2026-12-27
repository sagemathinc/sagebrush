// ci: none (imported by the suites of projects in the chat list, not one itself)
// The Agents page in headless Chrome with two assembled hosts paired, lite and big-server, for the suites about projects
// and about where an agent runs: the list as text, its menus, a project made, agents put in it, and a real drag with the mouse.
//   SHOTS=<a folder that is there>: pictures
import { spawn } from "node:child_process";
import { chmodSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startHost } from "../../host/src/main.ts";
import { joinText, relayOrigin, unb64u, verifySig, idOf as relayId } from "../../host/src/relay/wire.ts";
import { projectsOf } from "../../host/src/global/projects.ts";
import { check, tempHome, until } from "../../host/test/kit.mjs";
import { relayAt } from "../../host/test/outside-kit.mjs";
import { startServe } from "../test-port.mjs";
import { browser } from "./a14-cases.mjs";

const here = dirname(fileURLToPath(import.meta.url)), STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname, js = JSON.stringify;
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export { until };

/** `run(K)`, then everything is stopped. `relay`: the site has a relay of its own under /relay, as the hosted one, which the
 *  hosts are at and which takes keys (K.keys); K.asks: every address and body the site was sent. */
export async function rig(suite, run, { relay: withRelay = false } = {}) {
  const { ok, done } = check(suite);
  let dist, who = "acct-1", relay = null;
  const asks = [], keys = new Map();
  /** (as web/cloud/hostrelay/server.ts, whose own suites are test-hostrelay-keys.mjs) */
  const relayKeys = async (r, u) => {
    const say = (status, o) => Response.json(o, { status });
    if (!who) return say(401, { error: "not signed in" });
    if (r.method === "GET") return say(200, { account: who, keys: [...keys.values()] });
    const b = JSON.parse(await r.text());
    if (u.pathname.endsWith("/remove")) { if (keys.delete(b.id)) relay.noKey(b.id); return say(200, { ok: true }); }
    if (b.account !== who) return say(409, { error: "other account" });
    const pub = unb64u(b.pub, 32);
    if (!pub || !b.label || !verifySig(pub, joinText(relayOrigin(u.origin), b.until), b.sig)) return say(400, { error: "bad signature" });
    if (b.until <= Date.now()) return say(410, { error: "this link is too old" });
    const id = relayId(pub);
    if (keys.get(id)?.taken) return say(409, { error: "taken" });
    if (!keys.has(id)) relay.letKey(id);
    keys.set(id, { id, label: b.label, created: Math.floor(Date.now() / 1000), last_used: null });
    return say(200, { id });
  };
  /** A socket at the site's relay, passed on: a page's has the person's session, which the hosted relay goes by. */
  const websocket = {
    open(ws) {
      const up = (ws.data.up = new WebSocket(`${relay.url}${ws.data.path}`, { headers: { origin: ws.data.origin } }));
      up.binaryType = "arraybuffer";
      up.onopen = () => { for (const m of ws.data.early.splice(0)) up.send(m); };
      up.onmessage = (e) => ws.send(e.data);
      up.onclose = (e) => ws.close(e.code >= 3000 ? e.code : 1000, e.reason);
      up.onerror = () => {};
    },
    message(ws, m) {
      const d = ws.data;
      if (d.first && typeof m === "string") { const q = JSON.parse(m); if (d.page && who && q.t === "connect" && !q.token && !q.pub) m = js({ ...q, token: relay.token }); }
      d.first = false;
      if (d.up.readyState === 1) d.up.send(m); else d.early.push(m);
    },
    close(ws) { ws.data.up.close(); },
  };
  const port = await startServe(() => (dist = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
  const site = Bun.serve({ port: 0, hostname: "127.0.0.1", idleTimeout: 60, websocket, fetch: async (r, server) => {
    const u = new URL(r.url);
    if (withRelay) asks.push(`${r.method} ${r.url} ${r.headers.get("referer") ?? ""} ${r.method === "POST" ? await r.clone().text() : ""}`);
    if (relay && u.pathname.startsWith("/relay/")) return server.upgrade(r, { data: { path: u.pathname + u.search, early: [], first: true, page: !!r.headers.get("sec-fetch-site") || !!r.headers.get("origin"), origin: `http://${u.host}` } }) ? undefined : new Response("", { status: 426 });
    if (relay && u.pathname.startsWith("/api/relay/v1/keys")) return relayKeys(r, u);
    // (a sign-in that is over at once)
    if (withRelay && u.pathname === "/auth/login") { who ??= "acct-1"; return new Response("", { status: 302, headers: { location: u.searchParams.get("return") ?? "/" } }); }
    if (u.pathname === "/api/share/me") return !who ? new Response("", { status: 401 }) : Response.json({ account_id: who, name: "Ada", email: "ada@example.com", usage: 0, limits: null });
    const a = await fetch(`http://127.0.0.1:${port}${u.pathname}${u.search}`), headers = new Headers(a.headers);
    for (const h of ["content-encoding", "content-length", "transfer-encoding"]) headers.delete(h);
    return new Response(a.body, { status: a.status, headers });
  } });
  const origin = `http://127.0.0.1:${site.port}`, home = tempHome(`sb-${suite}-`);
  chmodSync(join(STUBS, "claude"), 0o755);
  process.env.STUB_LOG = join(home, "stub.log");
  const start = (name, port = 0) => startHost({ dir: join(home, name), name, home, work: join(home, `${name}-w`), port, origins: [origin], site: origin, ...(relay ? { relay: { url: `ws://127.0.0.1:${site.port}/relay`, token: relay.token } } : {}), given: { claude: join(STUBS, "claude"), codex: null }, log: () => {} });
  if (withRelay) relay = await relayAt(home, origin);
  const H1 = start("lite"), H2 = start("big-server"), stopped = new Set(), B = await browser();
  try {
    /** Everything done in one browser: this one's page is P. */
    const kitOf = async (P) => {
    const seen = async (expr, ms = 10_000) => { try { await P.until(expr, ms); return true; } catch { return false; } };
    B.handlers.add((m) => { if (m.sessionId === P.sessionId && m.method === "Page.javascriptDialogOpening") void P.send("Page.handleJavaScriptDialog", { accept: true }); });
    const K = {
      ok, P, B, H1, H2, origin, seen, start, home, asks, keys,
      idOf: (H) => H.transport.keys.id,
      stop: async (H) => { stopped.add(H); await H.stop(); },
      names: (H) => [...projectsOf(H.global.all()).values()],
      chat: (H, title) => H.chats.create("claude", title).id,
      shot: async (name) => { if (process.env.SHOTS) { await sleep(250); writeFileSync(join(process.env.SHOTS, `${name}.png`), Buffer.from((await P.send("Page.captureScreenshot", { format: "png" })).data, "base64")); } },
      /** somebody else signed in in another tab: the page hasn't heard */
      as(id) { who = id; },
      /** the site says from now on that `id` is signed in here (null: nobody), and the page is looked at again */
      async signed(id) { who = id; await sleep(5100); await P.ev(`(window.dispatchEvent(new Event("focus")), true)`); },
      dark: (on) => P.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: on ? "dark" : "light" }] }),
      size: (width, height, mobile = false) => P.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: mobile ? 2 : 1, mobile }),
      async pair(H) {
        const q = new URLSearchParams(String(H.transport.pairing().query)); q.delete("relay");
        await P.navigate(`${origin}/agents/?speed=20&n=${Math.random()}#${q}`);
        await P.until(`!!document.querySelector("dialog[open] .sb-yes")`);
        await P.ev(`(document.querySelector("dialog[open] .sb-yes").click(), true)`);
        await P.until(`!!document.querySelector('#threads .thost[data-key="host:${H.transport.keys.id}"] .conn.on')`, 20_000);
      },
      async open(n = Math.random()) { await P.navigate(`${origin}/agents/?speed=20&n=${n}`); await P.until(`document.querySelectorAll("#threads .thost-name").length >= 3 && document.querySelectorAll("#threads .conn.on").length === ${2 - stopped.size}`, 20_000); },
      press: (sel) => P.ev(`(document.querySelector(${js(sel)}).click(), true)`),
      row: (id) => `#threads .thread[data-thread="${id}"]`,
      sec: (key) => `#threads .thost[data-key="${/^pj-/.test(key) ? "project:" : ""}${key}"]`,
      menu: ".tmenu button, .new-menu button",
      async item(label) { await P.until(`[...document.querySelectorAll("${K.menu}")].some((b) => b.textContent.startsWith(${js(label)}))`); await P.ev(`([...document.querySelectorAll("${K.menu}")].find((b) => b.textContent.startsWith(${js(label)})).click(), true)`); },
      /** The list: each section's name, and its chats. */
      LIST: `(() => { const out = []; for (const e of document.querySelectorAll("#threads > *")) { if (e.matches(".thost")) out.push([e.querySelector(".thost-name").textContent]); else if (e.matches(".trow")) (out.at(-1) ?? (out.push(["-"]), out.at(-1))).push(e.querySelector(".tname").textContent); } return out; })()`,
      list: () => P.ev(K.LIST),
      /** whether a section (by its name) has exactly these chats, in any order */
      has: (name, chats, ms) => seen(`${js([...chats].sort().join())} === (${K.LIST}.find((s) => s[0] === ${js(name)}) ?? ["", "no such section"]).slice(1).sort().join()`, ms),
      said: () => P.ev(`(() => { const t = document.querySelector("#toast"); return t && !t.hidden ? t.innerText : ""; })()`),
      /** a project made in the page: its id */
      async project(name) {
        await K.press("#new"); await K.item("New project…");
        await P.until(`!!document.querySelector("dialog.project-dlg[open] input")`);
        await P.ev(`(() => { const d = document.querySelector("dialog.project-dlg[open]"), i = d.querySelector("input"); i.value = ${js(name)}; i.dispatchEvent(new Event("input")); d.querySelector(".row .primary").click(); return true; })()`);
        await P.until(`!document.querySelector("dialog.project-dlg[open]")`);
        return until(() => K.names(H1).find((p) => p.name === name)?.id && K.names(H2).find((p) => p.name === name)?.id);
      },
      /** the middle of an element, in the window */
      at: (sel, block = "nearest") => P.ev(`(() => { const e = document.querySelector(${js(sel)}); e.scrollIntoView({ block: ${js(block)} }); const r = e.getBoundingClientRect(); return { x: Math.round(r.left + Math.min(r.width / 2, 60)), y: Math.round(r.top + r.height / 2) }; })()`),
      mouse: (type, p, more = {}) => P.send("Input.dispatchMouseEvent", { type, x: p.x, y: p.y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1, ...more }),
      /** A real drag from `sel` with the mouse: pressed and moved. */
      async drag(sel) {
        const from = await K.at(sel);
        await K.mouse("mousePressed", from); await K.mouse("mouseMoved", { x: from.x + 4, y: from.y + 4 }); await K.mouse("mouseMoved", { x: from.x + 12, y: from.y + 8 });
        if (!(await P.ev(`!!document.querySelector("#threads .trow.dragging")`))) { await K.mouse("mouseReleased", from); throw new Error(`no drag began at ${sel}`); }
        let last = from;
        return {
          /** (a row is brought to the list's middle, for near its edges the list scrolls) */
          async over(p) { last = typeof p === "string" ? await K.at(p, "center") : p; await K.mouse("mouseMoved", last); return last; },
          wheel: (deltaY) => P.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: last.x, y: last.y, deltaX: 0, deltaY, buttons: 1 }),
          drop: () => K.mouse("mouseReleased", last),
          async shot(name) { if (process.env.SHOTS) await K.shot(name); },
          /** Escape, the button still down */
          async escape() { for (const type of ["rawKeyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }); },
          async cancel() { await this.escape(); await K.mouse("mouseReleased", last); },
        };
      },
      /** …and of what the browser drags itself (a file's row, a place's, a section's): its own drag begins, and its events are given on. */
      async dragged(sel) {
        await P.send("Input.setInterceptDrags", { enabled: true });
        const from = await K.at(sel), begun = new Promise((r) => { const f = (m) => { if (m.sessionId === P.sessionId && m.method === "Input.dragIntercepted") { B.handlers.delete(f); r(m.params.data); } }; B.handlers.add(f); setTimeout(() => { B.handlers.delete(f); r(null); }, 5000); });
        await K.mouse("mousePressed", from); await K.mouse("mouseMoved", { x: from.x + 4, y: from.y + 4 }); await K.mouse("mouseMoved", { x: from.x + 12, y: from.y + 8 });
        const data = await begun;
        if (!data) throw new Error(`no drag began at ${sel}`);
        let last = from, first = true;
        const to = async (type, p) => { last = p; await P.send("Input.dispatchDragEvent", { type, x: p.x, y: p.y, data }); };
        return {
          /** (twice: the browser tells the page of the first one over another element as dragenter only. A row is brought to
           *  the list's middle, for near its edges the list scrolls) */
          async over(p) { const q = typeof p === "string" ? await K.at(p, "center") : p; if (first) { first = false; await to("dragEnter", q); } await to("dragOver", q); await to("dragOver", q); return q; },
          async drop() { await to("drop", last); await K.mouse("mouseReleased", last); await P.send("Input.setInterceptDrags", { enabled: false }); },
          /** (a picture taken ends the drag's own state in the browser: pointed there anew) */
          async shot(name) { if (process.env.SHOTS) { await K.shot(name); await to("dragEnter", last); await to("dragOver", last); await to("dragOver", last); } },
          /** as Escape does */
          async cancel() { await to("dragCancel", last); await K.mouse("mouseReleased", last); await P.send("Input.setInterceptDrags", { enabled: false }); },
        };
      },
    };
    await P.navigate(`${origin}/agents/?speed=20&setup=1`);
    await P.ev(`(localStorage.clear(), localStorage.setItem("sb-ui", "next"), localStorage.setItem("sb-hosts-preview", "1"), true)`);
    pages.push(P);
    return K;
    };
    const pages = [], K = await kitOf(await B.tab());
    /** Another browser of the same person's: nothing in it yet. */
    K.another = async () => { const { browserContextId } = await B.send("Target.createBrowserContext"); return kitOf(await B.attach((await B.send("Target.createTarget", { url: "about:blank", browserContextId, width: 1280, height: 900 })).targetId)); };
    await run(K);
    ok(pages.every((P) => !P.errors.length), "no error on the page", pages.map((P) => P.errors));
  } catch (e) { ok(false, `it ran to its end: ${e.stack}`); }
  await B.close();
  for (const H of [H1, H2]) if (!stopped.has(H)) H.stop();
  site.stop(true); dist.kill();
  done();
}
