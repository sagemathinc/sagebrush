// ci: web-runner order=167 runner=bun chrome
// "Chat here" on the Agents page, end to end in headless Chromium: the built page (dist/agents,
// SAGEBRUSH_AGENTS=1), served with the site's own headers (web/dist/_headers: its CSP's connect-src 'self' is what lets
// the page reach the relay's agent leg on its own origin) by a server that also plays the relay and a runner on one
// of your computers: GET /api/remote/v1/peers, and the agent page leg, a WebSocket that answers the hello, says
// agent.ready, takes the grant, answers a chat message with a turn, and answers {"unpair":true} as the runner does
// (agent.ended "The agent stopped…", then the close). Board's words are checked word for word:
//   - the Connect dialog's computers: the heading, a row with Chat here; none set up; the listing failed;
//   - two computers of one name told apart (when each last connected, when it was set up, its id's start), and
//     Remove…: asked in the row, Keep leaves it, Remove is the site's revoke (POST /api/remote/v1/revoke) and the row
//     goes, a failure says why and keeps it, the last one gone says none is set up;
//   - the header while it connects and once allowed; Remember hidden; the Disconnect button's title;
//   - Disconnect: grant.changed {} then {"unpair":true}, and only the page's own line after it;
//   - a leg lost, and a refused hello in the runner's words;
//   - after Disconnect and a reload, nothing of the runner's pairing in localStorage, sessionStorage or IndexedDB.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-chat-here.mjs
import { readFileSync, existsSync, statSync } from "node:fs";
import { join, normalize } from "node:path";
import { TestTimeout, waitFor } from "../test-deadline.mjs";
import { devtoolsPort, devtoolsTargets, launchChrome } from "../test-port.mjs";
import { BAR_CLEAR } from "../workspace/agent-bar-check.mjs";

const here = new URL(".", import.meta.url).pathname;
const dist = join(here, "..", "dist");
let failures = 0;
const ok = (c, msg, detail) => { console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 600) : "")); if (!c) failures++; };
if (!existsSync(join(dist, "agents", "agents.js"))) { console.error("no web/dist/agents: SAGEBRUSH_AGENTS=1 bun web/build.ts first"); process.exit(1); }

// ---- the site's headers, as web/serve.py applies them
const rules = [];
{
  let cur = null;
  for (const line of readFileSync(join(dist, "_headers"), "utf8").split("\n")) {
    if (!line.trim() || line.startsWith("#")) continue;
    if (!/^\s/.test(line)) { cur = { pattern: line.trim(), headers: [] }; rules.push(cur); continue; }
    const i = line.indexOf(":");
    cur?.headers.push([line.slice(0, i).trim(), line.slice(i + 1).trim()]);
  }
}
const headersFor = (path) => {
  const h = new Headers();
  for (const r of rules) {
    const m = r.pattern.endsWith("*") ? path.startsWith(r.pattern.slice(0, -1)) : path === r.pattern;
    if (m) for (const [k, v] of r.headers) h.set(k, v);
  }
  return h;
};
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".wasm": "application/wasm", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png" };

// ---- the relay and the runner
const R = { mode: "ok", peers: [{ kind: "runner", remote_id: "rid-laptop-01", name: "laptop" }], available: true, peersStatus: 200, legs: [], got: [], revoked: [], revokeStatus: 200 };
const TOKEN = "TOKEN_" + "t".repeat(40), NONCE = "NONCE_n0nce";
const rpc = (ws, method, params) => ws.send(JSON.stringify({ jsonrpc: "2.0", method, params }));
const server = Bun.serve({
  port: 0, hostname: "127.0.0.1",
  fetch(req, srv) {
    const url = new URL(req.url);
    if (url.pathname === "/api/remote/v1/peers") {
      if (R.peersStatus !== 200) return new Response("no", { status: R.peersStatus });
      return Response.json({ peers: R.peers, available: R.available });
    }
    if (url.pathname === "/api/remote/v1/revoke") {
      return req.text().then((t) => {
        if (req.method !== "POST" || req.headers.get("origin") !== url.origin) return new Response("no", { status: 403 });
        if (R.revokeStatus !== 200) return new Response("{}", { status: R.revokeStatus });
        const id = JSON.parse(t).remote_id;
        R.revoked.push(id);
        R.peers = R.peers.filter((p) => p.remote_id !== id);
        return Response.json({ ok: true });
      });
    }
    if (url.pathname === "/api/remote/v1/page") {
      if (url.searchParams.get("chan") !== "agent" || url.searchParams.get("remote") !== "rid-laptop-01") return new Response("no", { status: 400 });
      R.upgrades = (R.upgrades ?? 0) + 1;
      // (the relay's answer while the computer's runner isn't connected: relay.ts's 503, before any WebSocket)
      if (R.offline > 0) { R.offline--; return new Response("the remote isn't connected", { status: 503 }); }
      return srv.upgrade(req, { data: { helloed: false, msgs: [] } }) ? undefined : new Response("no", { status: 400 });
    }
    let p = normalize(decodeURIComponent(url.pathname));
    if (p.endsWith("/")) p += "index.html";
    const f = join(dist, p);
    if (!f.startsWith(dist) || !existsSync(f) || statSync(f).isDirectory()) return new Response("not found", { status: 404 });
    const h = headersFor(url.pathname);
    h.set("content-type", types[p.slice(p.lastIndexOf("."))] ?? "application/octet-stream");
    return new Response(Bun.file(f), { headers: h });
  },
  websocket: {
    open(ws) { R.legs.push(ws); },
    close(ws) { ws.data.closed = true; },
    message(ws, text) {
      if (text === '{"relay":"ping"}') return ws.send('{"relay":"pong"}');
      const env = JSON.parse(text);
      const m = JSON.parse(env.m);
      if (!ws.data.helloed) {
        ws.data.helloed = true;
        ws.data.hello = m.params;
        if (R.mode === "mute") return;
        if (R.mode === "refuse") { ws.send(JSON.stringify({ jsonrpc: "2.0", id: m.id, error: { code: -32000, message: R.refusal, data: { code: "refused", message: R.refusal } } })); return ws.close(1000); }
        ws.send(JSON.stringify({ jsonrpc: "2.0", id: m.id, result: { protocol: 1, purpose: "agent", via: "relay", token: TOKEN, nonce: NONCE, maxFrameBytes: 4 * 1024 * 1024 - 4096, limits: { frame: 4 * 1024 * 1024 - 2048 }, gen: 3, incarnation: "0123456789abcdef", remote_id: "rid-laptop-01", channels: ["agent"], resumed: false } }));
        rpc(ws, "agent.ready", { agent: { name: "Claude", client: "claude-agent-sdk", version: "0.4.0" }, features: ["notebook.edit", "permission.digest", "delegate.1"], child: "child-laptop-1" });
        return;
      }
      ws.data.msgs.push(m);
      R.got.push(m);
      if (m.method === "chat.message") {
        const { conversation, id } = m.params, turn_id = "turn-" + id;
        const ev = (event) => rpc(ws, "turn.event", { conversation, turn_id, in_reply_to: id, event });
        ev({ type: "turn_started" });
        ev({ type: "message_revised", message: turn_id + ":1", revision: 1 });
        ev({ type: "text_delta", message: turn_id + ":1", revision: 1, text: "hello from laptop" });
        ev({ type: "turn_finished", outcome: "completed" });
      }
      if (m.method === "grant.changed" && m.params?.folders && R.mode === "drop") setTimeout(() => ws.close(1001), 300);
      if (m.unpair === true) {
        // (as the runner answers an unpair: its agent.ended, then the page's close)
        rpc(ws, "agent.ended", { text: "The agent stopped. Connect again to restart it." });
        setTimeout(() => ws.close(1000), 50);
      }
    },
  },
});
const site = `http://127.0.0.1:${server.port}`;

// The bar reflects the local pairing. The leg may still be signing and sending its messages.
async function received(leg, from, step, ready) {
  const messages = () => leg.data.msgs.slice(from);
  try {
    await waitFor("Chat here", step, () => ready(messages()), 5000);
  } catch (e) {
    throw new Error(`${e.message}. Received ${JSON.stringify(messages())}, closed=${!!leg.data.closed}`);
  }
  return messages();
}

// ---- Chromium
const cdp = Number(process.env.CDP_PORT || 0);
const { chrome, profile, close } = launchChrome("sb-chat-here-", ["--headless", "--no-sandbox", `--remote-debugging-port=${cdp}`, "about:blank"]);
try {
  const targets = await devtoolsTargets(cdp || await devtoolsPort(profile, undefined, { child: chrome }));
  const sock = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => (sock.onopen = r));
  let n = 0, loads = 0;
  const waiting = new Map();
  const violations = [];
  sock.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.method === "Page.loadEventFired") loads++;
    if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); }
    if (m.method === "Runtime.consoleAPICalled" || m.method === "Log.entryAdded") { const t = JSON.stringify(m.params); if (/Content Security Policy|Refused to connect/.test(t)) violations.push(t.slice(0, 300)); }
  };
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); sock.send(JSON.stringify({ id, method, params })); });
  const ev = async (expr) => { const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 400)); return r.result?.result?.value; };
  // (a poll that keeps its deadline: each evaluation races what is left of it (test-deadline.mjs waitFor), so one still
  // pending at the deadline doesn't stretch the wait (#16192: a 15 s poll passed after 16 s); false at the deadline, an
  // evaluation that throws counts as false, any other failure throws)
  const until = (expr, ms = 15000) => waitFor("Chat here until", expr, () => ev(expr).catch(() => false), ms).then(() => true, (e) => { if (e instanceof TestTimeout) return false; throw e; });
  await send("Runtime.enable");
  await send("Log.enable");
  await send("Page.enable");
  // On reload the previous document already satisfies the readiness check.
  const open = async (reload = false) => {
    const before = loads;
    if (reload) await send("Page.reload");
    else await send("Page.navigate", { url: site + "/agents/?ui=old" });
    await waitFor("Chat here", reload ? "reload" : "navigation", () => loads > before);
    return until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb') && !document.querySelector('#connect').hidden`, 30000);
  };
  const text = (sel) => ev(`document.querySelector(${JSON.stringify(sel)})?.textContent ?? null`);
  const dialogText = () => ev(`[...document.querySelectorAll('.sbag-dlg')].at(-1)?.textContent ?? ''`);
  const bar = () => ev(`({ alert: document.querySelector('#conn-alert').textContent, status: document.querySelector('#conn-status').textContent })`);
  const chatHere = async () => {
    await ev(`document.querySelector('#connect').click()`);
    if (!(await until(`[...document.querySelectorAll('.sbag-dlg .runner button')].some((b) => b.textContent === 'Chat here')`))) return false;
    await ev(`[...document.querySelectorAll('.sbag-dlg .runner button')].find((b) => b.textContent === 'Chat here').click()`);
    return true;
  };

  ok(await open(), "the Agents page opens");
  // (the Connect dialog: your computers, in their reviewed words)
  await ev(`document.querySelector('#connect').click()`);
  ok(await until(`[...document.querySelectorAll('.sbag-dlg .runner')].length === 1`), "the Connect dialog lists your computers");
  const d = await dialogText();
  ok(d.includes("Or chat with an agent on one of your computers:") && d.includes("laptop") && d.includes("Chat here"), "…under \"Or chat with an agent on one of your computers:\", a row: laptop, Chat here", d);
  ok(d.includes("Link") && !d.includes("Port"), "…with the link field still there, for the agent on this computer (its one field: the link it gives)", d);
  await ev(`[...document.querySelectorAll('.sbag-dlg button')].find((b) => b.textContent === 'Cancel').click()`);

  // Chat here: connecting, then the grant dialog (no Remember), then the agent on laptop
  await ev(`(() => { window.__whoSeen = []; new MutationObserver(() => window.__whoSeen.push(document.querySelector('#who').textContent)).observe(document.querySelector('#who'), { childList: true, subtree: true, characterData: true }); return true; })()`);
  ok(await chatHere(), "Chat here");
  ok(await until(`[...document.querySelectorAll('.sbag-dlg button')].some((b) => b.textContent === 'Allow')`), "…then the grant dialog");
  // (while it waits for Allow: the header and its popover say the same, waiting for the dialog, never "isn't connected")
  const askAllow = { who: await text("#who"), info: await text("#who-info") };
  ok(/waiting: allow it in the dialog/.test(askAllow.who) && /is waiting for you to allow it in the dialog/.test(askAllow.info) && !/isn't connected/.test(askAllow.info), "…while it's open, the header and its popover both say it waits for Allow in the dialog", askAllow);
  ok(await ev(`window.__whoSeen.some((t) => t.includes('Connecting to laptop…'))`), "the header said \"Connecting to laptop…\" meanwhile", await ev(`window.__whoSeen`));
  const leg = R.legs.at(-1);
  ok(leg.data.hello?.fresh === true && leg.data.hello?.purpose === "agent" && !("remember" in leg.data.hello) && !("resume" in leg.data.hello), "the hello asks a fresh agent and remembers nothing", leg.data.hello);
  ok(!(await ev(`[...document.querySelectorAll('.sbag-dlg label')].some((l) => l.textContent.startsWith('Remember'))`)), "Remember this agent isn't offered for a computer's agent");
  // (an agent over the relay that says delegate.1 even so: tasks aren't asked for, and can't be granted, over a relay.
  //  The relay drops delegate.1 from agent.ready (agent-relay.ts), so the Allow dialog's own !link guard is a second one
  //  behind it, which these rows can't reach on their own; they pin what the person sees)
  ok(!(await ev(`[...document.querySelectorAll('.sbag-dlg label')].some((l) => l.textContent === 'Tasks')`)), "over the relay, even for an agent that offers delegate.1: the Allow dialog doesn't ask for tasks");
  await ev(`[...document.querySelectorAll('.sbag-dlg button')].find((b) => b.textContent === 'Allow').click()`);
  ok(await until(`document.querySelector('#who').textContent.includes('Claude') && document.querySelector('#who').textContent.includes('on laptop')`), "allowed: \"Claude on laptop\"", await text("#who"));
  ok(await until(`document.querySelector('#delegate-switch')?.textContent === 'Tasks: unavailable' && !!document.querySelector('#delegate-switch').offsetParent`, 5000) && !leg.data.msgs.some((m) => m.method === "grant.changed" && m.params?.delegate), "…the header says Tasks: unavailable, and no grant to it has delegate");
  await ev(`document.querySelector('#delegate-switch').click()`);
  ok(/Tasks need the agent running on this computer, connected directly/.test(await ev(`[...document.querySelectorAll('dialog[open]')].pop()?.textContent ?? ''`)), "…pressed, it says why: over a relay, tasks need the agent on this computer");
  await ev(`[...document.querySelectorAll('dialog[open] button')].find((b) => b.textContent === 'OK')?.click()`);
  ok((await text("#connect")) === "Connected", "the button stays Connected");
  const allowed = await received(leg, 0, "Allow: page.features and grant.changed", (msgs) =>
    msgs.some((m) => m.method === "page.features") && msgs.some((m) => m.method === "grant.changed"));
  ok(allowed.some((m) => m.method === "grant.changed" && m.params?.folders) && allowed.some((m) => m.method === "page.features" && m.params?.features?.includes("permission.digest")),
    "the grant is told to the agent, and permission.digest among the page's features", allowed);
  ok(violations.length === 0, "no Content Security Policy refusal: connect-src 'self' covers the page's own wss origin", violations);
  ok(await until(`${BAR_CLEAR} === true`, 5000), "the Agents page: the agent's bar is in its own row, over nothing the person types in or reads", await ev(BAR_CLEAR).catch((e) => String(e)));
  // (A1, #1546: the agent's access is an icon at the start of the composer's footer row, not a box above it; its words
  //  are its title and stay for a screen reader; a click opens the same menu, above it, inside the window)
  const foot = await ev(`(() => {
    const b = document.querySelector('.sbag-bar'), chip = b?.querySelector('button.chip'), r = chip?.getBoundingClientRect();
    const words = chip?.querySelector('.words'), ico = chip?.querySelector('.ico');
    return { inRow: !!b?.parentElement?.matches('.composer .row > [data-sbag-footer]'), first: b?.parentElement === document.querySelector('.composer .row').firstElementChild,
      w: Math.round(r?.width ?? 0), h: Math.round(r?.height ?? 0), ico: !!ico && ico.getBoundingClientRect().width === 16 && getComputedStyle(ico).maskImage.startsWith('url('),
      wordsW: Math.round(words?.getBoundingClientRect().width ?? -1), words: words?.textContent ?? '', title: chip?.title ?? '',
      above: (() => { const f = document.querySelector('.composer-wrap > [data-sbag-slot]'); return !!f && f.childElementCount === 0 && f.getBoundingClientRect().height === 0; })() };
  })()`);
  ok(foot.inRow && foot.first && foot.above && foot.ico && foot.w <= 32 && foot.h <= 28 && foot.wordsW <= 1 && /^Claude · /.test(foot.words) && /^Claude on laptop: /.test(foot.title), "A1: the agent's access is a small icon at the start of the composer's footer row (the row above the composer empty, of no height); its words kept for a screen reader and as its title", foot);
  await ev(`document.querySelector('.sbag-bar button.chip').click()`);
  await until(`document.querySelector('.sbag-bar').classList.contains('open')`, 3000);
  const menu = await ev(`(() => { const m = document.querySelector('.sbag-bar .menu').getBoundingClientRect(), c = document.querySelector('.sbag-bar button.chip').getBoundingClientRect();
    return { items: [...document.querySelectorAll('.sbag-bar .menu [role=menuitem]')].map((b) => b.textContent), full: document.querySelector('.sbag-bar .menu .full').textContent,
      above: m.bottom <= c.top, inside: m.left >= 0 && m.right <= innerWidth && m.top >= 0 && m.bottom <= innerHeight, focus: document.activeElement?.textContent }; })()`);
  ok(menu.items.includes("Disconnect") && /^Claude on laptop: /.test(menu.full) && menu.above && menu.inside && menu.focus === menu.items[0], "A1: a click on the icon opens its menu above it, inside the window: the whole access sentence and its controls, the first focused", menu);
  if (process.env.SHOTS) { const r = await send("Page.captureScreenshot", { format: "png" }); (await import("node:fs")).writeFileSync(process.env.SHOTS + "/a1-menu.png", Buffer.from(r.result.data, "base64")); }
  await ev(`document.querySelector('.sbag-bar .menu [role=menuitem]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
  ok(await until(`!document.querySelector('.sbag-bar').classList.contains('open') && document.activeElement === document.querySelector('.sbag-bar button.chip')`, 3000), "A1: Escape closes it, back on the icon");
  if (process.env.SHOTS) { const r = await send("Page.captureScreenshot", { format: "png" }); (await import("node:fs")).writeFileSync(process.env.SHOTS + "/a1-footer.png", Buffer.from(r.result.data, "base64")); }
  // (by keyboard: ArrowDown on the icon opens the menu on its first control; Escape closes it back on the icon)
  await ev(`(() => { const c = document.querySelector('.sbag-bar button.chip'); c.focus(); c.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })); return true; })()`);
  const kb = await until(`document.querySelector('.sbag-bar').classList.contains('open') && document.activeElement?.getAttribute('role') === 'menuitem'`, 3000);
  await ev(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
  ok(kb && await until(`!document.querySelector('.sbag-bar').classList.contains('open')`, 3000), "A1: by keyboard too: ArrowDown on the icon opens its menu on the first control, Escape closes it");
  // (a phone's width: the icon stays in the row, inside the composer, and Send stays in view)
  const width = await ev("innerWidth");
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 800, deviceScaleFactor: 1, mobile: true });
  ok(await until("innerWidth === 390"), "A1: the phone viewport takes effect", await ev("innerWidth"));
  // (at this width the side list is a drawer, slid off to the left by a .15 s transform transition: measured before the
  //  slide ends, its Files foot (Trash) still sits where it was, over the composer's row, which no one sees once the
  //  transition has run; so wait for the drawer to be off screen, as a person sees it)
  ok(await until("document.querySelector('nav.side').getBoundingClientRect().right <= 0", 3000), "A1: at a phone's width the closed side list has slid off screen", await ev("(() => { const r = document.querySelector('nav.side').getBoundingClientRect(); return [r.left, r.right]; })()"));
  const phone = await ev(`(() => { const c = document.querySelector('.composer').getBoundingClientRect(), i = document.querySelector('.sbag-bar button.chip').getBoundingClientRect(), s = document.querySelector('#send').getBoundingClientRect();
    return { icon: i.width > 0 && i.left >= c.left && i.right <= c.right, send: s.width > 0 && s.right <= innerWidth && s.left >= 0 }; })()`);
  // Switching to the phone layout slides the sidebar off screen. Check overlap after it settles.
  await until(`document.querySelector('nav.side').getBoundingClientRect().right <= 0`, 5000);
  const clear = await ev(BAR_CLEAR);
  ok(phone.icon && phone.send && clear === true, "A1: at a phone's width the icon stays inside the composer's row, over nothing the person types in, and Send stays in view", { phone, clear });
  await send("Emulation.clearDeviceMetricsOverride");
  ok(await until(`innerWidth === ${width}`), "A1: the original viewport returns", await ev("innerWidth"));
  const title = await ev(`[...document.querySelectorAll('.sbag-bar button')].find((b) => b.textContent === 'Disconnect')?.title ?? null`);
  ok(title === "Disconnect and stop the agent on laptop", "the bar's Disconnect: \"Disconnect and stop the agent on laptop\"", title);

  // a chat turn through the leg
  await ev(`document.querySelector('#new').click()`);
  // (the example buttons must all be shown: every [data-try], by checkVisibility with visibility and opacity, as a
  // hidden one would still take a programmatic click below (#16369); offsetParent alone misses visibility:hidden)
  const TRIES_SHOWN = "(() => { const b = [...document.querySelectorAll('[data-try]')]; return b.length > 0 && b.every((x) => x.checkVisibility({ visibilityProperty: true, opacityProperty: true })); })()";
  ok(await until(TRIES_SHOWN), "a new chat shows its example buttons, every one", await ev(`[...document.querySelectorAll('[data-try]')].map((x) => x.checkVisibility({ visibilityProperty: true, opacityProperty: true }))`).catch((e) => String(e)));
  await ev(`document.querySelector('[data-try]').click()`);
  ok(await until(`document.body.innerText.includes('hello from laptop')`), "a message goes to the agent on laptop, and its turn comes back");

  // Disconnect: the drain's order, then only the page's own line (never the runner's "The agent stopped")
  const before = leg.data.msgs.length;
  await ev(`[...document.querySelectorAll('.sbag-bar button')].find((b) => b.textContent === 'Disconnect').click()`);
  ok(await until(`document.querySelector('#conn-status').textContent.length > 0`), "Disconnect: the bar says so");
  // Wait through the close so the comparison also catches trailing messages and the runner has answered.
  const after = await received(leg, before, "Disconnect: grant.changed {}, then unpair and close", (msgs) => msgs.length >= 2 && leg.data.closed);
  ok(JSON.stringify(after) === JSON.stringify([{ jsonrpc: "2.0", method: "grant.changed", params: {} }, { unpair: true }]), "…grant.changed {}, then {\"unpair\":true}", after);
  const b1 = await bar();
  ok(b1.status === "Disconnected. The agent on laptop may keep running for up to 5 minutes." && !b1.alert && !(await ev(`document.body.innerText.includes('The agent stopped')`)), "…only \"Disconnected. The agent on laptop may keep running for up to 5 minutes.\" (the runner's agent.ended isn't shown)", b1);

  // after Disconnect and a reload: nothing of the runner's pairing kept in any store
  // (Connect shown: the workspace open and the pairing's Connect wired, as open() waits for; the composer alone comes
  //  first, and under load a Chat here's click on Connect before that did nothing)
  ok(await open(true), "after Disconnect: the Agents page reloads");
  const stores = await ev(`(async () => {
    const out = { local: JSON.stringify({ ...localStorage }), session: JSON.stringify({ ...sessionStorage }), idb: "" };
    for (const { name } of await indexedDB.databases()) {
      const db = await new Promise((ok, no) => { const r = indexedDB.open(name); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
      for (const s of db.objectStoreNames) {
        const all = await new Promise((ok) => { const r = db.transaction(s).objectStore(s).getAll(); r.onsuccess = () => ok(r.result); r.onerror = () => ok([]); });
        out.idb += JSON.stringify(all, (k, v) => (v instanceof Blob || ArrayBuffer.isView(v) ? "(bytes)" : v));
      }
      db.close();
    }
    return out;
  })()`);
  const all = stores.local + stores.session + stores.idb;
  ok(!all.includes(TOKEN) && !all.includes(NONCE) && !all.includes("child-laptop-1") && !all.includes("rid-laptop-01") && !stores.session.includes("sb-agent-reload"), "after Disconnect and a reload: no token, nonce, agent child, computer or reload record in localStorage, sessionStorage or IndexedDB", { local: stores.local.length, session: stores.session.slice(0, 200), idb: stores.idb.length });
  ok(!/"grant":\{[^}]*"folders"/.test(stores.idb.replace(/\s/g, "")) || !stores.idb.includes("laptop"), "…and no grant kept for it");

  // a leg lost: the lost line, with how to connect again
  R.mode = "drop";
  ok(await chatHere(), "Chat here again");
  ok(await until(`[...document.querySelectorAll('.sbag-dlg button')].some((b) => b.textContent === 'Allow')`), "…its grant dialog");
  await ev(`[...document.querySelectorAll('.sbag-dlg button')].find((b) => b.textContent === 'Allow').click()`);
  ok(await until(`document.querySelector('#conn-alert').textContent.startsWith('Not connected to laptop')`), "the leg lost: the bar's alert", await bar());
  const b2 = await bar();
  ok(/^Not connected to laptop(: .+)?\. Choose Chat here to connect again\.$/.test(b2.alert), "…\"Not connected to laptop[: why]. Choose Chat here to connect again.\"", b2);

  // a refused hello: the runner's words, as they are
  R.mode = "refuse";
  R.refusal = "The agent is already open in another page or tab. Close it there, then connect again here.";
  ok(await chatHere(), "Chat here, while another tab holds the agent");
  ok(await until(`document.querySelector('#conn-alert').textContent === ${JSON.stringify(R.refusal)}`), "the runner's refusal, in its own words", await bar());

  // the computer's runner not connected yet (the relay refuses the leg's upgrade, 503, as it does until the runner's
  // own leg is up; the browser sees only a close): Chat here waits for it, tries again, and connects once it's up
  R.mode = "ok";
  R.offline = 2;
  R.upgrades = 0;
  await ev(`(() => { window.__whoSeen = []; new MutationObserver(() => window.__whoSeen.push(document.querySelector('#who').textContent)).observe(document.querySelector('#who'), { childList: true, subtree: true, characterData: true }); return true; })()`);
  ok(await chatHere(), "Chat here while the computer's runner isn't connected yet");
  ok(await until(`window.__whoSeen.some((t) => t.includes('Waiting for laptop to connect…'))`, 15000), "…the header says \"Waiting for laptop to connect…\"", await ev(`window.__whoSeen`));
  ok(await until(`[...document.querySelectorAll('.sbag-dlg button')].some((b) => b.textContent === 'Allow')`, 20000), "…and once its runner is up, the grant dialog");
  ok(R.offline === 0 && R.upgrades === 3, `…after two refused upgrades and a third taken (${R.upgrades})`);
  ok(!(await ev(`document.querySelector('#conn-alert').textContent`)), "…with no alert while it waited");
  await ev(`[...document.querySelectorAll('.sbag-dlg button')].find((b) => b.textContent === 'Allow').click()`);
  ok(await until(`document.querySelector('#who').textContent.includes('on laptop')`), "allowed: the agent on laptop");
  await ev(`[...document.querySelectorAll('.sbag-bar button')].find((b) => b.textContent === 'Disconnect').click()`);
  await until(`document.querySelector('#conn-status').textContent.length > 0`);

  // a runner that never comes: what to run there, on a line of its own
  R.offline = 1e6;
  ok(await chatHere(), "Chat here, the computer's runner off");
  const cmd = `document.querySelector('#conn-cmd')`;
  ok(await until(`/^Couldn't connect to laptop\\. If its runner is off/.test(document.querySelector('#conn-alert').textContent)`, 60000) && await ev(`${cmd}.querySelector('code')?.textContent === 'sagebrush remote --serve-agents' && ${cmd}.querySelector('button')?.textContent === 'Copy' && ${cmd}.getBoundingClientRect().top >= document.querySelector('#conn-alert').getBoundingClientRect().bottom`), "…said, with the command that starts it under it, and Copy", [await bar(), await ev(`${cmd}?.innerText`)]);
  R.offline = 0;

  // into the browser's back/forward cache (the two events, on a page that isn't frozen): the leg ends as when a page is
  // left, with no Disconnect sent (the agent there is not stopped), whatever its state; the return is not connected
  {
    const hide = `(window.__old = true, dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })), true)`;
    const back = async () => { await ev(`(dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })), true)`); return until(`!window.__old && document.readyState === 'complete' && !!document.querySelector('#editor .mb') && !document.querySelector('#connect').hidden && document.querySelector('#connect').textContent === 'Connect Claude'`, 30000); };
    const closed = (leg) => waitFor("Chat here", "the cached page's leg closed", () => leg.data.closed === true, 5000).then(() => true, () => false);
    const allowShown = `[...document.querySelectorAll('.sbag-dlg button')].some((b) => b.textContent === 'Allow')`;
    ok(await chatHere() && await until(allowShown), "Chat here again, then the cache");
    await ev(`[...document.querySelectorAll('.sbag-dlg button')].find((b) => b.textContent === 'Allow').click()`);
    ok(await until(`document.querySelector('#connect').textContent === 'Connected'`), "…connected");
    const leg = R.legs.at(-1);
    await received(leg, 0, "the grant", (msgs) => msgs.some((m) => m.params?.folders));
    await ev(hide);
    ok(await closed(leg) && !leg.data.msgs.some((m) => m.unpair || (m.method === "grant.changed" && !m.params?.folders)), "cached: the leg closed, neither a revoke nor an unpair sent", leg.data.msgs.slice(-2));
    ok(await back(), "…back: the page loads afresh, not connected");
    R.mode = "mute";
    const n0 = R.legs.length;
    ok(await chatHere(), "Chat here, its hello not answered");
    await waitFor("Chat here", "the leg's hello", () => R.legs.length > n0 && R.legs.at(-1).data.helloed, 10000);
    await ev(hide);
    ok(await closed(R.legs.at(-1)), "cached while connecting: that leg closed too");
    R.mode = "ok";
    ok(await back(), "…back: not connected");
    R.offline = 1;
    const u0 = R.upgrades;
    ok(await chatHere(), "Chat here, the computer's runner not connected yet");
    ok(await until(`document.querySelector('#who').textContent.includes('Waiting for laptop to connect…')`), "…waiting for it");
    await ev(hide);
    await new Promise((r) => setTimeout(r, 4500));
    ok(R.upgrades === u0 + 1, "cached while it waits: not tried again", R.upgrades - u0);
    ok(!(await ev(`document.querySelector('#conn-alert').textContent`)), "…and no loss said, once its wait has run out", await bar());
    ok(await back(), "…back: not connected");
  }

  // two computers of one name, and Remove…
  {
    const NOW = Date.now();
    const day = (sec) => new Date(sec * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
    R.peers = [
      { kind: "runner", remote_id: "ridAAA-lite-1", name: "lite", created: 1793000000, agents: ["claude"], agents_at: NOW - 3 * 86400_000 - 60_000 },
      { kind: "runner", remote_id: "ridBBB-lite-2", name: "lite", created: 1794500000, agents: ["claude"], agents_at: NOW - 125_000 },
      { kind: "runner", remote_id: "rid-spectre-1", name: "spectre", created: 1794500000 },
    ];
    R.revoked = [];
    const DLG = "[...document.querySelectorAll('.sbag-dlg')].at(-1)";
    const rows = () => ev(`[...${DLG}.querySelectorAll('.runner:not(.remove-ask)')].map((r) => r.querySelector('.who').innerText.replace(/\\s+/g, ' ').trim())`);
    const press = (sel, label) => ev(`(() => { const b = [...${DLG}.querySelectorAll(${JSON.stringify(sel)})].find((b) => b.textContent === ${JSON.stringify(label)}); if (!b) return false; b.click(); return true; })()`);
    const removeRow = (i) => ev(`(() => { const r = [...${DLG}.querySelectorAll('.runner:not(.remove-ask)')][${i}]; const b = [...r.querySelectorAll('button')].find((b) => b.textContent === 'Remove…'); b.click(); return b.title; })()`);
    await ev(`document.querySelector('#connect').click()`);
    ok(await until(`${DLG}.querySelectorAll('.runner').length === 3`), "three computers: two named lite, one spectre");
    const r0 = await rows();
    ok(r0[0] === `lite connected 3 days ago · added ${day(1793000000)} · id ridAAA` && r0[1] === `lite connected 2 min ago · added ${day(1794500000)} · id ridBBB` && r0[2] === `spectre added ${day(1794500000)}`,
      "each says when it last connected and when it was set up; the two named lite also show their ids' start", r0);
    const title = await removeRow(0);
    ok(title === "Remove lite from your computers", "Remove…'s title", title);
    ok(await until(`${DLG}.querySelector('.remove-ask')?.textContent.startsWith("Remove lite? It can't connect again until you run sagebrush remote login on it.")`), "Remove…: asked in the row");
    ok(await press(".remove-ask button", "Keep") && (await rows()).length === 3 && !(await ev(`!!${DLG}.querySelector('.remove-ask')`)) && R.revoked.length === 0, "Keep: nothing removed, the row as it was", R.revoked);
    await removeRow(0);
    await until(`!!${DLG}.querySelector('.remove-ask')`);
    await press(".remove-ask button", "Remove");
    ok(await until(`${DLG}.querySelectorAll('.runner').length === 2`), "Remove: the row goes");
    ok(JSON.stringify(R.revoked) === '["ridAAA-lite-1"]' && (await rows())[0].startsWith("lite connected 2 min ago"), "…the site's revoke, for that computer only (the other lite stays)", { revoked: R.revoked, rows: await rows() });
    // (a failure: its reason, and the row kept)
    R.revokeStatus = 503;
    await removeRow(1);
    await until(`!!${DLG}.querySelector('.remove-ask')`);
    await press(".remove-ask button", "Remove");
    ok(await until(`${DLG}.querySelector('.runners [role=status]').textContent === "Couldn't remove spectre: the site couldn't remove it just now: try again"`), "a failure: \"Couldn't remove spectre: …try again\"");
    ok((await rows()).length === 2 && R.revoked.length === 1 && !(await ev(`!!${DLG}.querySelector('.remove-ask')`)), "…the row kept, with its buttons");
    // (the last ones removed: none set up)
    R.revokeStatus = 200;
    for (let i = 0; i < 2; i++) {
      await removeRow(0);
      await until(`!!${DLG}.querySelector('.remove-ask')`);
      await press(".remove-ask button", "Remove");
      await until(`${DLG}.querySelectorAll('.runner').length === ${1 - i}`);
    }
    ok(await until(`${DLG}.querySelector('.runners [role=status]').textContent === "None of your computers is set up for this. On one, run: sagebrush remote login"`) && R.revoked.length === 3, "the last one removed: none set up", R.revoked);
    await ev(`[...document.querySelectorAll('.sbag-dlg button')].find((b) => b.textContent === 'Cancel').click()`);
  }

  // none set up; the listing failed
  R.mode = "ok";
  R.peers = [];
  await ev(`document.querySelector('#connect').click()`);
  ok(await until(`([...document.querySelectorAll('.sbag-dlg')].at(-1)?.textContent ?? '').includes('None of your computers is set up for this. On one, run: sagebrush remote login')`), "none set up: \"None of your computers is set up for this. On one, run: sagebrush remote login\"");
  await ev(`[...document.querySelectorAll('.sbag-dlg button')].find((b) => b.textContent === 'Cancel').click()`);
  // an account the site doesn't let connect a computer: the sentence alone, no command, even with computers listed
  R.peers = [{ kind: "runner", remote_id: "rid-laptop-01", name: "laptop" }];
  R.available = false;
  await ev(`document.querySelector('#connect').click()`);
  ok(await until(`([...document.querySelectorAll('.sbag-dlg')].at(-1)?.textContent ?? '').includes("Connecting a computer isn't enabled for your account yet.")`), "not enabled: \"Connecting a computer isn't enabled for your account yet.\"");
  ok(await ev(`(() => { const d = [...document.querySelectorAll('.sbag-dlg')].at(-1); return !d.textContent.includes('sagebrush remote login') && ![...d.querySelectorAll('button')].some((b) => b.textContent === 'Chat here'); })()`), "…no command, and no Chat here");
  await ev(`[...document.querySelectorAll('.sbag-dlg button')].find((b) => b.textContent === 'Cancel').click()`);
  // (not enabled and no computers, a new account's usual case; and an answer without `available`: both the sentence,
  // never the hint's command)
  for (const [what, available] of [["not enabled, no computers", false], ["no `available` in the answer", undefined]]) {
    R.peers = [];
    R.available = available;
    await ev(`document.querySelector('#connect').click()`);
    ok(await until(`([...document.querySelectorAll('.sbag-dlg')].at(-1)?.textContent ?? '').includes("Connecting a computer isn't enabled for your account yet.")`), `${what}: the not-enabled sentence`);
    ok(await ev(`!([...document.querySelectorAll('.sbag-dlg')].at(-1)?.textContent ?? '').includes('sagebrush remote login')`), `${what}: no command`);
    await ev(`[...document.querySelectorAll('.sbag-dlg button')].find((b) => b.textContent === 'Cancel').click()`);
  }
  R.available = true;
  R.peers = [];
  // signed out (401 or 403): the reason, and the site's sign-in, back to this page (its query too)
  await ev(`history.replaceState(null, "", location.pathname + "?from=a b&x=1")`);
  for (const status of [401, 403]) {
    R.peersStatus = status;
    await ev(`document.querySelector('#connect').click()`);
    ok(await until(`([...document.querySelectorAll('.sbag-dlg')].at(-1)?.textContent ?? '').includes('Your computers: sign in to see them')`), `${status}: "Your computers: sign in to see them"`);
    const signIn = await ev(`(() => { const a = [...document.querySelectorAll('.sbag-dlg')].at(-1)?.querySelector('a.sign-in'); return a ? { text: a.textContent, href: a.getAttribute('href') } : null; })()`);
    const back = await ev(`location.pathname + location.search`);
    ok(back.includes("?from=") && signIn?.text === "Sign in" && signIn?.href === "/auth/login?return=" + encodeURIComponent(back), `${status}: a "Sign in" link to the site's sign-in, back to this page and its query`, { signIn, back });
    await ev(`[...document.querySelectorAll('.sbag-dlg button')].find((b) => b.textContent === 'Cancel').click()`);
  }
  // (a site without computers at all, a local one (404): no section, nothing about computers; the link field still there)
  R.peersStatus = 404;
  await ev(`document.querySelector('#connect').click()`);
  ok(await until(`[...document.querySelectorAll('.sbag-dlg button')].some((b) => b.textContent === 'Connect' && b.offsetParent) && !document.querySelector('.sbag-dlg .runners')`), "404: the computers section is removed", await dialogText());
  const d404 = await ev(`[...document.querySelectorAll('.sbag-dlg')].at(-1)?.textContent ?? ''`);
  ok(!/computers/i.test(d404) && /Link/.test(d404), "404 (a site without computers): no \"Your computers\" section at all, the link field still there", d404);
  await ev(`[...document.querySelectorAll('.sbag-dlg button')].find((b) => b.textContent === 'Cancel').click()`);
  R.peersStatus = 500;
  await ev(`document.querySelector('#connect').click()`);
  ok(await until(`([...document.querySelectorAll('.sbag-dlg')].at(-1)?.textContent ?? '').includes("Your computers: this site can't list your computers (HTTP 500)")`), "another failure: its reason");
  ok(await ev(`!([...document.querySelectorAll('.sbag-dlg')].at(-1)?.querySelector('a.sign-in'))`), "…and no sign-in link");
} finally {
  server.stop(true);
  await close();
}
console.log(failures ? `test-agents-chat-here: ${failures} failed` : "test-agents-chat-here: all passed");
process.exit(failures ? 1 : 0);
