// ci: web-artifacts-files.1 order=20 runner=bun chrome
// The agents page's resizable columns (William A1 + A10; the layout plan r3, PR 2): the chat list and the artifact
// pane are dragged or moved with the keys, clamped so the chat keeps 420 px and the pane 320, re-clamped on a resize
// and when the pane opens, kept in localStorage only in a valid shape, and left alone by the narrow overlay and full
// screen. Copy chat and a message's Copy put Markdown on the clipboard (C-copy-*). Switching between Files and Agents
// moves no edge (#1808, M-*): the chat list is the files panel's width, its header row theirs, the top bar the files'
// header's height, no banner above; the status's popover says what the banner said.
// The scripted agent (no pairing) opens a code artifact ("plot a Fourier series"); notebooks are
// test-agents-artifacts.mjs's (A10 there: opening a notebook leaves the pane width as it was).
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-layout.mjs
// Each case prints its id first ("ok   L2-side-179: ..."), so a run's FAIL set is the ids of its FAIL lines.
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { notYet } from "../test-deadline.mjs";
import { devtoolsPort, pageError, startServe } from "../test-port.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const KEY = "sb-agents-layout-v1";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => {
  checks++;
  if (!cond) fails++;
  console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 400) : ""}`);
};

let server;
const port = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const origin = `http://127.0.0.1:${port}`;
const profile = mkdtempSync(join(tmpdir(), "sb-agents-layout-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
let code = 1;
try {
  const cdpPort = await devtoolsPort(profile, undefined, { child: chrome });
  let targets;
  for (let i = 0; i < 300 && !targets; i++) targets = await fetch(`http://127.0.0.1:${cdpPort}/json`).then((r) => r.json(), () => sleep(100).then(() => undefined));
  const cdp = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => (cdp.onopen = r));
  let n = 0;
  const waiting = new Map();
  let exceptions = [];
  let fetchAnswer = null, fetchAsked = 0;
  cdp.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) (waiting.get(m.id)(m.result ?? m.error), waiting.delete(m.id));
    else if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    // (the account's endpoint, answered by the test while a case sets fetchAnswer: {responseCode, body}; null: 404)
    else if (m.method === "Fetch.requestPaused") {
      fetchAsked++;
      const a = fetchAnswer ?? { responseCode: 404, body: "" };
      cdp.send(JSON.stringify({ id: ++n, method: "Fetch.fulfillRequest", params: { requestId: m.params.requestId, responseCode: a.responseCode, responseHeaders: [{ name: "content-type", value: "application/json" }], body: Buffer.from(a.body).toString("base64") } }));
    }
  };
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw pageError(r.exceptionDetails, expression); return r.result?.value; };
  const until = async (expr, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(50); } throw new Error("timeout: " + expr); };
  const size = (width, height = 900) => send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
  await send("Runtime.enable");
  await send("Page.enable");

  /** A fresh page at `width`: chats and the stored layout cleared, then `stored` (a raw string) put back if given. */
  // (speed: the scripted preview's pace; 20 by default, so its replies are over at once; a case that needs a turn still
  //  running when it looks gives a slower one)
  const fresh = async (width, { stored = null, query = "", speed = 20, ui = null } = {}) => {
    await size(width);
    // (the old page's layout, but where a case names the new one)
    const url = `${origin}/agents/?speed=${speed}${/[?&](ui|new-page)\b/.test(query) ? query.replace("&new-page", "") : query + "&ui=old"}`;
    await send("Page.navigate", { url });
    await until(`location.origin === ${JSON.stringify(origin)} && document.readyState === 'complete'`);
    await ev(`(() => { localStorage.clear(); ${ui ? `localStorage.setItem("sb-ui", ${JSON.stringify(ui)});` : ""} ${stored == null ? "" : `localStorage.setItem(${JSON.stringify(KEY)}, ${JSON.stringify(stored)});`} })()`);
    exceptions = [];
    await send("Page.navigate", { url });
    await sleep(300);
    // (the page loaded with its editor, as before, AND either the layout mounted (its separators wired and valued: apply()
    // writes aria-valuenow only after mountLayout wires them) OR a page exception since this navigate (a mount that throws
    // never values the separators; the case's own checks must then fail it, not this wait); 20 s)
    const loaded = `document.readyState === 'complete' && !!document.querySelector('#editor .mb')`;
    const mounted = `document.getElementById('sep-side').hasAttribute('aria-valuenow')`;
    for (const t = Date.now(); ; await sleep(50)) {
      if ((await ev(loaded).catch(() => false)) && (exceptions.length > 0 || (await ev(mounted).catch(() => false)))) break;
      if (Date.now() - t > 20000) throw new Error("timeout: the page's load with the layout's mount (or a page exception) at " + url);
    }
    await sleep(300);
  };
  /** The scripted agent's turn that opens a code artifact (through the page's own artifact path, renderArtifacts). */
  const openPane = async () => {
    if (!(await ev(`!!document.querySelector('#editor textarea')`))) {
      const [x, y] = await ev(`(() => { const r = document.querySelector('#editor .mb-block').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
      for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
    }
    await until(`!!document.querySelector('#editor textarea')`);
    await ev(`document.querySelector('#editor textarea').focus()`);
    await send("Input.insertText", { text: "plot a Fourier series" });
    for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", modifiers: 8, windowsVirtualKeyCode: 13 });
    await until(`!!document.querySelector('#artifacts [data-tab]') && document.querySelector('#stop').hidden`, 30000);
    await sleep(300);
  };
  const w = () => ev(`(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(); return { side: r('nav.side').width, sideRight: r('nav.side').right, chat: r('main').width, pane: r('#artifacts').width, vw: innerWidth }; })()`);
  const aria = (id) => ev(`(() => { const e = document.getElementById('${id}'); return { now: e.getAttribute('aria-valuenow'), min: e.getAttribute('aria-valuemin'), max: e.getAttribute('aria-valuemax') }; })()`);
  const sepX = (id) => ev(`(() => { const r = document.getElementById('${id}').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
  /** A drag of a separator: pressed at its middle, moved to x in one jump (off the handle: pointer capture), released. */
  const drag = async (id, x) => {
    const [x0, y] = await sepX(id);
    await send("Input.dispatchMouseEvent", { type: "mousePressed", x: x0, y, button: "left", buttons: 1, clickCount: 1 });
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "left", buttons: 1 });
    await sleep(100);
    await send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", buttons: 0, clickCount: 1 });
    await sleep(200);
  };
  const key = async (k) => { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: k, code: k }); await sleep(80); };
  const near = (a, b) => Math.abs(a - b) < 1;

  // ---- the sidebar's clamps (1600 px, no pane: 200-640, the files panel's)
  for (const [id, x, want] of [["L2-side-199", 199, 200], ["L2-side-200", 200, 200], ["L2-side-640", 640, 640], ["L2-side-641", 641, 640]]) {
    await fresh(1600);
    await drag("sep-side", x);
    const m = await w();
    ok(id, near(m.side, want), `the chat list dragged to ${x} px is ${want} px wide`, m);
  }

  // ---- the sidebar's two headings keep their height and spacing whichever sections are open (William, Dec 20: with
  //  Agents folded and a long Files list open, the headings were drawn into each other; "the distance should be the same
  //  with files opened or closed"): at a desktop and a phone width, a long list in Files
  for (const width of [1600, 390]) {
    await fresh(width, { query: "&ui=next" });
    if (width < 700) await ev(`(document.body.classList.add('nav-open'), true)`);
    await ev(`(() => { const d = document.createElement('div'); d.id = 'tall-files'; d.style.height = '4000px'; d.style.flex = 'none'; document.getElementById('side-files-body').append(d); return true; })()`);
    const set = (id, open) => ev(`(() => { const s = document.getElementById('${id}'); if (s.classList.contains('open') !== ${open}) s.querySelector('.sec-h').click(); return s.classList.contains('open'); })()`);
    const geo = () => ev(`(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(); const a = r('#side-agents .sec-hrow'), f = r('#side-files .sec-hrow'), i = [...document.querySelectorAll('#side-agents .sec-hrow button, #side-files .sec-hrow button')].map((b) => b.getBoundingClientRect()); const hit = i.some((p, k) => i.some((q, j) => j > k && p.width && q.width && p.left < q.right - 0.5 && q.left < p.right - 0.5 && p.top < q.bottom - 0.5 && q.top < p.bottom - 0.5)); return { aH: a.height, fH: f.height, gap: f.top - a.bottom, overlap: hit }; })()`);
    const seen = {};
    for (const [ao, fo] of [[true, true], [true, false], [false, true], [false, false]]) {
      await set("side-agents", ao);
      await set("side-files", fo);
      await sleep(150);
      seen[`${ao ? "A" : "a"}${fo ? "F" : "f"}`] = await geo();
    }
    const all = Object.values(seen);
    ok(`S-heads-${width}-height`, all.every((g) => g.aH >= 20 && near(g.aH, all[0].aH) && near(g.fH, all[0].fH)), `at ${width} px the two headings keep their height whichever sections are open`, seen);
    ok(`S-heads-${width}-overlap`, all.every((g) => !g.overlap && g.gap >= 0), `at ${width} px the headings never overlap`, seen);
    ok(`S-heads-${width}-same-gap`, near(seen.af.gap, seen.aF.gap), `at ${width} px with Agents folded, the gap between Agents and Files is the same with Files open or folded`, { open: seen.aF.gap, folded: seen.af.gap });
  }

  // ---- the chat list over a narrow window: closed, nothing in it takes the keyboard or is read out (a touch screen's
  //  always shown ⋯ neither); opened, all of it does; closed with the keyboard in it, that's on the button that opens it
  for (const [ui, width] of [["next&chat", 390], ["next&chat", 640], ["classic", 390]]) {
    await fresh(width, { query: `&ui=${ui}` });
    // (each button and field in the list that takes the focus)
    const takes = () => ev(`(() => { const was = document.activeElement, l = [...document.querySelectorAll('nav.side :is(button, input, a[href], [tabindex="0"])')].filter((e) => (e.focus(), document.activeElement === e)).map((e) => e.id || e.className || e.textContent.slice(0, 20)); was?.focus?.(); return l; })()`);
    const read = async () => (await send("Accessibility.queryAXTree", { objectId: (await send("Runtime.evaluate", { expression: `document.querySelector("nav.side")` })).result.objectId, role: "button" })).nodes.filter((x) => !x.ignored && x.role?.value === "button" && /New chat|^More for/.test(x.name?.value ?? "")).length;
    await ev(`(document.activeElement?.blur(), true)`);
    const shut = await takes(), shutRead = await read();
    const more = await ev(`document.querySelector("#chat-more")?.checkVisibility() ?? null`);
    ok(`S-more-${ui.slice(0, 7)}-${width}`, more === (ui !== "classic" && width <= 480), `at ${width} px the header's “…” is there only on a phone's new page`, more);
    await ev(`(document.querySelector("#menu").focus(), document.querySelector("#menu").click(), true)`);
    await sleep(400);
    const open = await takes(), openRead = await read(), x = await ev(`document.querySelector("nav.side").getBoundingClientRect().x`);
    await ev(`(document.querySelector("#sidetoggle").focus(), document.querySelector("#sidetoggle").click(), true)`);
    await sleep(400);
    const on = await ev(`document.activeElement.id`), again = await takes();
    ok(`S-shut-${ui.slice(0, 7)}-${width}`, shut.length === 0 && shutRead === 0 && again.length === 0, `at ${width} px the closed chat list takes no keyboard and isn't read out`, { shut, shutRead, again });
    ok(`S-open-${ui.slice(0, 7)}-${width}`, open.length > 4 && openRead >= 2 && x === 0 && on === "menu", "…opened, all of it is there; closed again from in it, the focus is on the button that opens it", { open, openRead, x, on });
  }

  // ---- closed by Ctrl+B, by a narrower window, while it slides, or by a file that covers the page: the keyboard is never
  //  left in it, nor on what can't be seen
  {
    const key = async (k, vk, modifiers = 0) => { for (const type of ["rawKeyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: k, code: vk === 66 ? "KeyB" : k, windowsVirtualKeyCode: vk, modifiers }); };
    const on = () => ev(`(() => { const e = document.activeElement; return e.closest("nav.side") ? "in the list: " + (e.id || e.className) : e.id || e.tagName; })()`), openNow = () => ev(`document.body.classList.contains("nav-open")`);
    // (the page has the person's focus, as a window in front does)
    await send("Emulation.setFocusEmulationEnabled", { enabled: true });
    await fresh(390, { query: "&ui=next&chat" });
    await ev(`(document.querySelector("#menu").focus(), true)`);
    await key("b", 66, 2); await sleep(250);
    const o1 = [await openNow(), await on()];
    await ev(`(document.querySelector("#new").focus(), true)`); await key("b", 66, 2); await sleep(250);
    ok("S-key-ctrl-b", o1[0] && /^in the list/.test(o1[1]) && !(await openNow()) && (await on()) === "menu", "Ctrl+B opens the narrow window's list, the keyboard in it, and closes it, the keyboard back where it was", { o1, on: await on() });
    await ev(`(document.querySelector("#menu").focus(), document.querySelector("#menu").click(), true)`); await sleep(250);
    await ev(`(document.querySelector("#sidetoggle").focus(), document.querySelector("#sidetoggle").click(), true)`); await sleep(60);
    await key("Tab", 9, 8);
    const mid = await on(); await sleep(400);
    ok("S-key-sliding", !/^in the list/.test(mid) && !/^in the list/.test(await on()), "Shift+Tab as it slides out: not into it", { mid, after: await on() });
    await fresh(901, { query: "&ui=next&chat" });
    await ev(`(document.querySelector("#new").focus(), true)`);
    await send("Emulation.setDeviceMetricsOverride", { width: 900, height: 900, deviceScaleFactor: 1, mobile: false }); await sleep(500);
    ok("S-key-resize", (await on()) === "menu", "a window made narrower, the list gone: the keyboard on the button that opens it", await on());
    // (a file that covers the page, opened from the list: the pane of one opened before, put away and shown again)
    await fresh(1400, { query: "&ui=next&chat" });
    await openPane();
    await ev(`(document.body.classList.remove("has-artifact"), true)`);
    await size(390); await sleep(300);
    await ev(`(document.querySelector("#menu").focus(), document.querySelector("#menu").click(), document.querySelector("#new").focus(), true)`); await sleep(250);
    await ev(`(document.body.classList.remove("nav-open"), document.body.classList.add("has-artifact"), true)`); await sleep(400);
    const under = await ev(`(() => { const e = document.activeElement, b = e.getBoundingClientRect(), t = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2); return [e.id || e.className || e.tagName, !!e.closest("#artifacts"), !!t && (e.contains(t) || t.contains(e))]; })()`);
    ok("S-key-under-file", under[1] && under[2], "a file over the whole window: the keyboard in it, not on what it covers", under);
    await send("Emulation.setFocusEmulationEnabled", { enabled: false });
  }

  // ---- the chat's scrollbar beside an open pane is the chat's, not the divider's (William, Dec 20: "if you click to drag
  //  the scrollbar you also switch to the move the divider mode"): the separator lies over the pane's side of the
  //  border, so a press on the chat's right edge reaches the chat's scroller, and a drag there scrolls it
  {
    // (a chat shown, not Home, which the next UI opens on (N1, page/home.ts): ?chat, the current chat)
    await fresh(1600, { query: "&ui=next&chat" });
    // (the pane shown as the page shows it, its body class: the scripted agent's artifact path isn't what's tested here)
    await ev(`(document.body.classList.add('has-artifact'), true)`);
    await sleep(200);
    const sc = `(() => { let e = document.getElementById('log'); while (e && !(e.scrollHeight > e.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(e).overflowY))) e = e.parentElement; return e; })()`;
    await ev(`(() => { const d = document.createElement('div'); d.id = 'tall-filler'; d.style.height = '4000px'; document.getElementById('log').append(d); return true; })()`);
    // (from its top: a chat just opened is held at its end till the person moves)
    await ev(`(() => { const l = document.getElementById('log'); l.dispatchEvent(new WheelEvent('wheel')); l.scrollTop = 0; return true; })()`);
    await sleep(200);
    const g = await ev(`(() => { const e = ${sc}; if (!e) return null; const r = e.getBoundingClientRect(), s = document.getElementById('sep-pane').getBoundingClientRect(); return { right: r.right, y: r.y + 120, bar: e.offsetWidth - e.clientWidth - parseFloat(getComputedStyle(e).borderLeftWidth) - parseFloat(getComputedStyle(e).borderRightWidth), sepLeft: s.left, sepRight: s.right, top: e.scrollTop }; })()`);
    ok("S-sep-scroll-geometry", g && g.sepLeft >= g.right - 2.5 && g.sepRight - g.sepLeft >= 14, "the pane's separator starts at the chat's right edge (2 px over it) and is still 16 px to grab", g);
    if (g) {
      const hit = await ev(`(() => { const t = document.elementFromPoint(${g.right - 5}, ${g.y}); return { sep: !!t?.closest('.sep'), inChat: !!t && !!(${sc})?.contains(t) || t === ${sc} }; })()`);
      ok("S-sep-scroll-hit", !hit.sep && hit.inChat, "a press 5 px inside the chat's right edge reaches the chat, not the separator", hit);
      const before = await w();
      const x = g.right - Math.max(3, Math.min(6, g.bar / 2));
      await send("Input.dispatchMouseEvent", { type: "mousePressed", x, y: g.y, button: "left", buttons: 1, clickCount: 1 });
      for (const dy of [60, 120, 200]) { await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y: g.y + dy, button: "left", buttons: 1 }); await sleep(40); }
      await send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y: g.y + 200, button: "left", buttons: 0, clickCount: 1 });
      await sleep(200);
      const after = await w(), top = await ev(`(${sc})?.scrollTop ?? 0`), dragging = await ev(`document.body.classList.contains('sb-dragging')`);
      ok("S-sep-scroll-drag", near(after.pane, before.pane) && !dragging && (g.bar > 0 ? top > g.top : true), `a drag on the chat's scrollbar ${g.bar > 0 ? "scrolls the chat" : "(overlay scrollbars here: nothing to drag)"} and leaves the pane's width`, { before: before.pane, after: after.pane, top, was: g.top, bar: g.bar });
      // (and the separator still resizes, grabbed anywhere on it)
      const s0 = await w();
      const [sx, sy] = await sepX("sep-pane");
      await send("Input.dispatchMouseEvent", { type: "mousePressed", x: sx, y: sy, button: "left", buttons: 1, clickCount: 1 });
      await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: sx - 80, y: sy, button: "left", buttons: 1 });
      await sleep(100);
      await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: sx - 80, y: sy, button: "left", buttons: 0, clickCount: 1 });
      await sleep(200);
      const s1 = await w();
      ok("S-sep-still-drags", s1.pane > s0.pane + 60, "the separator, grabbed at its middle, still widens the pane", { before: s0.pane, after: s1.pane });
    }
  }

  // ---- the account at the sidebar's foot (William, Dec 19): hidden where the site has no accounts (this test server
  //  answers 404); "Sign in" when signed out; the initial, its menu opening upward inside the window, when signed in
  {
    const account = async (answer, query = "&ui=next") => {
      await send("Fetch.enable", { patterns: [{ urlPattern: "*/api/share/me*" }] });
      fetchAnswer = answer;
      fetchAsked = 0;
      await fresh(1600, { query });
      await sleep(300);
      const r = await ev(`(() => { const s = document.getElementById('acctslot'), n = document.querySelector('nav.side').getBoundingClientRect(), r = s.getBoundingClientRect(), a = s.querySelector('a.sbacct-in'), ar = a?.getBoundingClientRect(); return { hidden: s.hidden, text: s.textContent.trim(), inNav: r.left >= n.left - 0.5 && r.right <= n.right + 0.5, atFoot: n.bottom - r.bottom < 24, wide: ar ? Math.round(ar.width) : 0, slotW: Math.round(r.width), bg: a ? getComputedStyle(a).backgroundColor : null, centred: a ? getComputedStyle(a).justifyContent : null }; })()`);
      fetchAnswer = null;
      await send("Fetch.disable");
      return r;
    };
    const none = await account(null);
    ok("S-acct-none", none.hidden, "the account is hidden where the site answers nothing usable (no accounts)", none);
    const out = await account({ responseCode: 401, body: "" });
    ok("S-acct-out", !out.hidden && /Sign in/.test(out.text) && out.inNav && out.atFoot, "signed out: Sign in, at the sidebar's foot", out);
    // (N1b: as the prototype draws it, a button across the sidebar's foot in the page's accent, its words centred)
    ok("S-acct-out-wide", out.wide > 200 && Math.abs(out.wide - out.slotW) <= 1 && out.bg === "rgb(194, 65, 12)" && out.centred === "center", "signed out: Sign in across the sidebar's foot, in the accent, as the prototype's", out);
    // (the page left signed in: its menu, opened, is above the button and inside the window)
    await send("Fetch.enable", { patterns: [{ urlPattern: "*/api/share/me*" }] });
    fetchAnswer = { responseCode: 200, body: JSON.stringify({ name: "Ada Lovelace", email: "ada@example.org", account_id: "a1" }) };
    await fresh(1600, { query: "&ui=next" });
    await until(`!!document.querySelector('#acctslot .sbacct-btn')`, 5000);
    fetchAnswer = null;
    await send("Fetch.disable");
    const m = await ev(`(() => { const b = document.querySelector('#acctslot .sbacct-btn'); b.click(); const menu = document.querySelector('#acctslot .sbacct-menu'), mr = menu.getBoundingClientRect(), br = b.getBoundingClientRect(); return { initial: b.querySelector('.sbacct-av')?.textContent, name: b.querySelector('.sbacct-nm')?.textContent, open: !menu.hidden, above: mr.bottom <= br.top + 0.5, inside: mr.top >= 0 && mr.left >= 0 && mr.right <= innerWidth && mr.bottom <= innerHeight }; })()`);
    ok("S-acct-in-menu", m.initial === "A" && m.name === "Ada Lovelace" && m.open && m.above && m.inside, "signed in: the initial and the name, and its menu opens upward, inside the window", m);
    await ev(`document.querySelector('#acctslot .sbacct-btn').click()`);
    await ev(`(() => {
      const stamp = document.getElementById('sbversion');
      stamp.hidden = false;
      stamp.textContent = 'Sagebrush v1.2.3';
      const split = document.getElementById('side-split');
      for (let i = 0; i < 40; i++) split.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    })()`);
    await size(1600, 800);
    const files = await ev(`(() => {
      const section = document.getElementById('side-files');
      const h = section.querySelector('.sec-h').getBoundingClientRect();
      const r = section.getBoundingClientRect();
      return { height: r.height, heading: h.height, gap: document.getElementById('sbversion').getBoundingClientRect().top - h.bottom,
        x: h.left + 15, y: h.top + h.height / 2 };
    })()`);
    for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: files.x, y: files.y, button: "left", clickCount: 1 });
    ok("S-files-foot", files.height >= files.heading && files.gap >= 0 && await ev(`!document.querySelector('#side-files.open')`), "after shortening the window at maximum split, Files stays clear of the footer and folds on click", files);

    // Sign out and Sign in while the text editor's debounce is pending. Read the file anew after leaving.
    for (const action of ["out", "in"]) {
      if (action === "in") await account({ responseCode: 401, body: "" });
      const name = `sign-${action}.txt`;
      const row = `[...document.querySelectorAll('#side-files-body .ft-row')].find((r) => r.dataset.place === 'browser' && r.dataset.path === '/${name}') ?? null`;
      await ev(`(() => {
        if (!document.querySelector('#side-files.open')) document.querySelector('#side-files .sec-h').click();
        const dataTransfer = new DataTransfer();
        dataTransfer.items.add(new File(['old'], '${name}', { type: 'text/plain' }));
        const place = [...document.querySelectorAll('#side-files-body .ft-row.ft-place')].find((r) => r.dataset.place === 'browser');
        for (const type of ['dragenter', 'dragover', 'drop']) place.dispatchEvent(new DragEvent(type, { dataTransfer, bubbles: true, cancelable: true }));
      })()`);
      await until(`(${row}) !== null`);
      await ev(`(${row}).click()`);
      // (this file's own, shown: the tab of the round before may be back, hidden or closing, with an editor and an Edit of
      //  its own: the page left keeps its tabs as it goes, after `fresh` has emptied the storage)
      const mine = (sel) => `(document.querySelector('#artifacts [data-tab].on')?.dataset.tab !== '/${name}' ? [] : [...document.querySelectorAll('#artifacts ${sel}')].filter((n) => n.getClientRects().length && !n.closest('[inert]')))`;
      const edit = `${mine(".mode-toggle")}.find((b) => b.textContent.includes('Edit'))`;
      // (Edit comes once the file is read; Copy address and Reload, buttons of the same class, are there before it)
      await until(`!!${edit}`);
      await send("Fetch.enable", { patterns: [{ urlPattern: "*/auth/*" }] });
      fetchAnswer = { responseCode: 200, body: "{}" };
      fetchAsked = 0;
      // (looked for and pressed in one step, till the editor is open: the pane may be drawn again in between)
      const field = `${mine(".code-edit")}.find((f) => f.getAttribute('aria-label') === '/${name}')`;
      await until(`(() => { if (!${field}) ${edit}?.click(); return !!${field}; })()`);
      const saving = await ev(`(() => {
        const field = ${field};
        field.value = 'edited';
        field.dispatchEvent(new Event('input'));
        window.leaving = true;
        const pending = document.getElementById('artifacts').innerText.includes('Saving…');
        if ('${action}' === 'in') document.querySelector('#acctslot a').click();
        else {
          document.querySelector('#acctslot .sbacct-btn').click();
          [...document.querySelectorAll('#acctslot [role=menuitem]')].find(b => b.textContent === 'Sign out').click();
          document.querySelector('dialog.sbacct-ask .sbacct-foot button:last-child').click();
        }
        return pending;
      })()`);
      await until(`!window.leaving && document.readyState === 'complete'`);
      await send("Fetch.disable");
      fetchAnswer = null;
      await fresh(1600, { query: "&ui=next" });
      await until(`(${row}) !== null`);
      await ev(`(${row}).click()`);
      // (the view is there a moment before the file's text is)
      await until(`!!${mine(".code-view")}[0]?.textContent`).catch(notYet);
      const text = await ev(`${mine(".code-view")}[0]?.textContent`);
      ok(`S-sign-${action}-save`, saving && fetchAsked > 0 && text === "edited", `Sign ${action} keeps an edit made just before leaving`, { saving, fetchAsked, text });
    }

    // "Sign out everywhere…", which can stay on the page after all: refused by the server, then Cancel. The open file is
    // there again, beside a chat and in Home (the dialog's own cases: web/cloud/sync/test-sign-out-everywhere-page.mjs)
    for (const place of ["chat", "home"]) {
      await send("Fetch.enable", { patterns: [{ urlPattern: "*/api/share/me*" }, { urlPattern: "*/api/sync/v1/e2e/chain*" }, { urlPattern: "*/auth/logout-everywhere*" }] });
      fetchAnswer = { responseCode: 200, body: JSON.stringify({ name: "Ada Lovelace", email: "ada@example.org", account_id: "a1", sign_out_everywhere: true, delete_account: true }) };
      await fresh(1600, { query: "&ui=next" + (place === "home" ? "&home" : "&new") });
      await until(`!!document.querySelector('#acctslot .sbacct-btn')`, 5000);
      fetchAnswer = null; // (no key chain, and the sign-out refused: 404 for both)
      const row = `[...document.querySelectorAll('#side-files-body .ft-row')].find((r) => r.dataset.place === 'browser' && r.dataset.path === '/sign-in.txt') ?? null`;
      await ev(`(document.querySelector('#side-files.open') || document.querySelector('#side-files .sec-h').click(), true)`);
      await until(`(${row}) !== null`);
      await ev(`(${row}).click()`);
      const shown = `(() => { const v = document.querySelector('#artifacts .code-view'); return v && v.getClientRects().length ? v.textContent : null; })()`;
      await until(`!!${shown}`);
      const whole = await ev(shown);
      const where = `({ home: document.body.classList.contains('file-main'), url: location.search })`, before = await ev(where), steps = await ev(`history.length`);
      await ev(`(document.querySelector('#acctslot .sbacct-btn').click(), [...document.querySelectorAll('#acctslot [role=menuitem]')].find((b) => b.textContent === 'Sign out everywhere…').click(), true)`);
      const main = `[...document.querySelectorAll('dialog.sbacct-dlg[open] button')].find((b) => b.textContent === 'Sign out everywhere' && !b.disabled)`;
      await until(`!!${main} && !document.querySelector('dialog.sbacct-dlg').innerText.includes('Checking')`);
      await ev(main + ".click()");
      await until(`document.querySelector('dialog.sbacct-dlg')?.innerText.includes("didn't finish")`);
      await ev(`[...document.querySelectorAll('dialog.sbacct-dlg button')].find((b) => b.textContent === 'Cancel').click()`);
      await sleep(500);
      const text = await ev(shown), after = await ev(where), more = (await ev(`history.length`)) - steps;
      await send("Fetch.disable");
      // (the page has the account's deletion, last in the menu; its dialog's own cases: test-agents-delete-account.mjs)
      const items = await ev(`[...document.querySelectorAll('#acctslot [role=menuitem]')].map((b) => b.textContent)`);
      ok(`S-delete-${place}`, items.at(-1) === "Delete account…", `Delete account… is last in the account's menu (${place})`, items);
      ok(`S-everywhere-${place}`, text === whole && before.home === (place === "home") && JSON.stringify(after) === JSON.stringify(before) && more === 0, `Sign out everywhere, refused: the open file is still shown (${place})`, { whole, text, before, after, more });
    }
  }

  // ---- which page (page/ui-flag.ts): the new one by default; ?ui=old the one before it, exactly as it was, remembered in
  //  this browser; ?ui=next the new one again (test-agents-ui-switch.mjs has the rest of it)
  {
    // (the old page: the separators as before (24 px, centred on the border), the heading not in a box of its own,
    //  no account at the foot even when the site says signed out)
    await send("Fetch.enable", { patterns: [{ urlPattern: "*/api/share/me*" }] });
    fetchAnswer = { responseCode: 401, body: "" };
    fetchAsked = 0;
    await fresh(1600);
    await sleep(300);
    const c = await ev(`(() => { const s = document.getElementById('sep-side').getBoundingClientRect(), n = document.querySelector('nav.side').getBoundingClientRect(); return { next: document.body.classList.contains('ui-next'), sepW: s.width, sepMid: s.left + s.width / 2 - n.right, row: getComputedStyle(document.querySelector('#side-agents .sec-hrow')).display, acct: document.getElementById('acctslot').hidden && !document.getElementById('acctslot').childElementCount }; })()`);
    fetchAnswer = null;
    await send("Fetch.disable");
    ok("U-old-as-it-was", !c.next && near(c.sepW, 24) && Math.abs(c.sepMid) < 1.5 && c.row === "contents" && c.acct, "the old page: the separators as before, the headings unboxed, no account at the foot (its slot hidden and empty, though signed out)", c);
    // (remembered without it)
    const at = async (q) => { await send("Page.navigate", { url: `${origin}/agents/?speed=20${q}` }); await sleep(800); await until(`document.readyState === 'complete'`); return ev(`({ next: document.body.classList.contains('ui-next'), stored: localStorage.getItem('sb-ui') })`); };
    const kept = await at("");
    ok("U-old-remembered", !kept.next && kept.stored === "classic", "?ui=old asks for the old page, and it stays without it", kept);
    // (?ui=next: the new one again, the choice forgotten; and so without it)
    const back = await at("&ui=next"), still = await at("");
    ok("U-next-again", back.next && back.stored === null && still.next, "?ui=next goes back to the new page, for good", [back, still]);
    // (nobody asked for anything: the new page)
    await fresh(1600, { query: "&new-page" });
    const d = await ev(`({ next: document.body.classList.contains('ui-next'), stored: localStorage.getItem('sb-ui') })`);
    ok("U-new-default", d.next && d.stored === null, "by default the new page", d);
  }

  // ---- the chat keeps 420 px; the pane keeps 320 (1600 px, a code artifact open)
  await fresh(1600);
  await openPane();
  await drag("sep-pane", 1600 - 931);
  {
    const m = await w();
    ok("L2-chat-419", near(m.chat, 420), "a pane drag that would leave the chat 419 px leaves it 420", m);
  }
  {
    // (O-2: the chat at its 420 px minimum: the header's name, help link and Connect button on one line, the name cut
    //  rather than pushing the buttons out of the header)
    const h = await ev(`(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(), top = r('.top'), who = r('#who'), how = r('#howto'), con = r('#connect');
      return { chat: r('main').width, whoTop: who.top, howTop: how.top, conTop: con.top, whoRight: who.right, howLeft: how.left, conRight: con.right, topRight: top.right, topH: top.height, conH: con.height }; })()`);
    const al = await ev(`(() => { const t = document.querySelector('.top'), cs = getComputedStyle(t), g = document.querySelector('.top .top-actions').getBoundingClientRect(), r = t.getBoundingClientRect(); return { gap: (r.right - parseFloat(cs.paddingRight)) - g.right }; })()`);
    ok("L2-header-actions-right", Math.abs(al.gap) < 1.5, "with the chat at 420 px the header's actions keep to its right edge (#1793)", al);
    // (and room to spare on that line: another browser's or system's font draws the same words a few px wider; CI's
    //  google-chrome left 6 px less than local chromium (18 against 24), and before the narrow header's spacing the line
    //  had 7 px locally and wrapped in the merge queue)
    const sp = await ev(`(() => { const t = document.querySelector('.top'), who = document.querySelector('#who').getBoundingClientRect(), g = document.querySelector('.top .top-actions'), kids = [...g.children].filter((b) => !b.hidden).map((b) => b.getBoundingClientRect());
      const need = kids.reduce((s, k) => s + k.width, 0) + parseFloat(getComputedStyle(g).columnGap) * (kids.length - 1);
      return { spare: (t.getBoundingClientRect().right - parseFloat(getComputedStyle(t).paddingRight)) - need - parseFloat(getComputedStyle(t).columnGap) - who.right, need, kids: kids.length }; })()`);
    ok("L2-header-spare", sp.kids === 2 && sp.spare >= 12, "with the chat at 420 px and both actions shown, the header's line has at least 12 px to spare (for wider fonts)", sp);
    ok("L2-header-one-line", near(h.chat, 420) && Math.abs(h.conTop - h.howTop) < 2 && Math.abs(h.conTop - h.whoTop) < 6 && h.topH < 2 * h.conH && h.whoRight <= h.howLeft + 1 && h.conRight <= h.topRight + 1, "with the chat at 420 px the header is one line: the name gives way, the buttons stay in the header", h);
    // (board's B-O2-1: "on your computer" either whole or visually hidden, never cut to a letter; the name itself whole,
    //  its own characters measured, not the space after it)
    const l = await ev(`(() => { const who = document.querySelector('#who'), sm = who.querySelector('small'), w = who.getBoundingClientRect(), s = sm.getBoundingClientRect(), cs = getComputedStyle(sm);
      const name = [...who.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim()), rg = document.createRange(), t = name.textContent, i0 = t.length - t.trimStart().length; rg.setStart(name, i0); rg.setEnd(name, i0 + t.trim().length); const nr = rg.getBoundingClientRect();
      return { name: name.textContent.trim(), nameRight: nr.right, whoRight: w.right, smallRight: s.right, smallW: s.width, clip: cs.clipPath, display: cs.display, visibility: cs.visibility, smallText: sm.textContent }; })()`);
    const whole = l.smallW > 1 && l.smallRight <= l.whoRight + 0.5, hidden = l.smallW <= 1 && l.clip !== "none" && l.display !== "none" && l.visibility === "visible";
    const cv = await ev(`(() => { const w = document.querySelector('#who'), a = getComputedStyle(w, '::after'), r = w.getBoundingClientRect(), top = document.querySelector('.top').getBoundingClientRect();
      return { content: a.content, pos: a.position, right: a.right, pad: getComputedStyle(w).paddingRight, whoRight: r.right, howLeft: document.querySelector('#howto').getBoundingClientRect().left, topRight: top.right }; })()`);
    ok("M-chevron-narrow", cv.content === '""' && cv.pos === "absolute" && parseFloat(cv.right) + 5 < parseFloat(cv.pad) && cv.whoRight <= cv.howLeft + 1 && cv.whoRight <= cv.topRight, "with the chat at 420 px the status's chevron is still drawn, in the status's own right padding, before the next button", cv);
    ok("L2-header-label", (whole || hidden) && l.nameRight <= l.whoRight + 0.5 && l.smallText.trim() !== "", "with the chat at 420 px the agent's name is whole, and the where-it-runs label is either whole or visually hidden (still read by screen readers), never cut", l);
  }
  {
    // (#1793: all four of the header's actions shown (Use your own Claude, Review changes, Delegate, Connected) with the
    //  chat at its 420 px minimum: they wrap within the header, and none is drawn past the chat over the pane's tabs)
    const h4 = await ev(`(() => {
      document.querySelector('#howto').hidden = false;
      document.querySelector('#review').hidden = false;
      const con = document.querySelector('#connect'); con.hidden = false; con.textContent = 'Connected';
      let sw = document.querySelector('#delegate-switch');
      if (!sw) { sw = Object.assign(document.createElement('button'), { id: 'delegate-switch', className: 'link', type: 'button' }); con.before(sw); }
      sw.hidden = false; sw.textContent = 'Tasks: on';
      const r = (e) => e.getBoundingClientRect(), main = r(document.querySelector('main')), pane = r(document.querySelector('#artifacts'));
      const btns = ['#howto', '#review', '#delegate-switch', '#connect'].map((s) => { const b = r(document.querySelector(s)); return { s, left: b.left, right: b.right, top: b.top, bottom: b.bottom, w: b.width, h: b.height }; });
      return { mainRight: main.right, paneLeft: pane.left, btns };
    })()`);
    const apart = (a, b) => a.right <= b.left + 0.5 || b.right <= a.left + 0.5 || a.bottom <= b.top + 0.5 || b.bottom <= a.top + 0.5;
    const noOverlap = h4.btns.every((a, i) => h4.btns.every((b, j) => i === j || apart(a, b)));
    ok("L2-header-actions-fit", h4.btns.every((b) => b.w > 0 && b.h > 0 && b.right <= h4.mainRight + 0.5 && b.right <= h4.paneLeft + 0.5 && b.left >= 0) && noOverlap, "with the chat at 420 px and all four header actions shown (each drawn), none runs past the chat over the pane's tabs, and none overlaps another (#1793)", h4);
    await ev(`(() => { document.querySelector('#review').hidden = true; const con = document.querySelector('#connect'); con.hidden = true; const sw = document.querySelector('#delegate-switch'); if (sw) sw.hidden = true; return true; })()`);
  }
  for (const [id, pane] of [["L2-pane-319", 319], ["L2-pane-320", 320]]) {
    await drag("sep-pane", 1600 - pane);
    const m = await w();
    ok(id, near(m.pane, 320), `the pane dragged to ${pane} px is 320 px wide`, m);
  }

  // ---- too narrow for 200 + 420 + 320 beside an open pane: the chat list collapses (910 px)
  await fresh(910);
  await openPane();
  {
    const m = await w();
    ok("L2-narrow-collapse", m.sideRight <= 0 && m.chat >= 419.5, "at 910 px with a pane open the chat list collapses and the chat keeps 420 px", m);
  }

  // ---- the keys, and the separator's values
  await fresh(1600);
  await ev(`document.getElementById('sep-side').focus()`);
  {
    await key("ArrowRight");
    const a = await w(), aa = await aria("sep-side");
    await key("ArrowLeft");
    const b = await w(), ba = await aria("sep-side");
    ok("L2-key-arrows", near(a.side, 288) && aa.now === "288" && near(b.side, 272) && ba.now === "272", "the arrows move the chat list's edge 16 px, and aria-valuenow follows", { a, aa, b, ba });
    await key("Home");
    const h = await w(), ha = await aria("sep-side");
    await key("End");
    const e = await w(), ea = await aria("sep-side");
    ok("L2-key-home-end", near(h.side, 200) && ha.now === "200" && near(e.side, 640) && ea.now === "640", "Home and End take the chat list to 200 and 640 px", { h, ha, e, ea });
  }
  await fresh(1600);
  await openPane();
  await size(1100);
  await sleep(400);
  {
    const m = await w(), ap = await aria("sep-pane"), as = await aria("sep-side");
    ok("L2-aria-resize", ap.min === "320" && ap.max === String(Math.round(1100 - m.side - 420)) && ap.now === String(Math.round(m.pane)) && as.max === "360" && as.now === String(Math.round(m.side)), "after a resize from 1600 to 1100 px the separators' valuemin/max/now are current", { m, ap, as });
  }
  await fresh(1000);
  await openPane();
  {
    const m = await w(), ap = await aria("sep-pane");
    ok("L2-aria-clamped", near(m.pane, 320) && ap.now === "320" && m.chat >= 419.5, "the default pane re-clamped to keep the chat at 420 px: aria-valuenow is the width shown (320)", { m, ap });
  }

  // ---- pointer capture: a drag that ends far from the handle
  await fresh(1600);
  await drag("sep-side", 400);
  {
    const m = await w();
    ok("L2-capture", near(m.side, 400), "a drag ending off the handle (400 px) still moves and ends", m);
  }

  // ---- 900 and 901 px: no separators in the narrow overlay
  await fresh(900);
  {
    const a = await ev(`[getComputedStyle(document.getElementById('sep-side')).display, document.querySelector('nav.side').getBoundingClientRect().right]`);
    await size(901);
    await sleep(300);
    const b = await ev(`getComputedStyle(document.getElementById('sep-side')).display`);
    ok("L2-900-901", a[0] === "none" && a[1] <= 0 && b === "block", "the separators are hidden at 900 px (the overlay unchanged) and shown at 901", { a, b });
  }

  // ---- the pane's default, min(46vw, 760px)
  for (const [id, vw, want] of [["L2-default-below", 1400, 0.46 * 1400], ["L2-default-above", 1800, 760]]) {
    await fresh(vw);
    await openPane();
    const m = await w();
    ok(id, near(m.pane, want), `at ${vw} px the pane opens ${Math.round(want)} px wide`, m);
  }

  // ---- the stored layout: only exactly {side, pane}, finite numbers in 0..4096; anything else -> the defaults
  for (const [id, raw] of [
    ["L2-shape-nan", '{"side":1e999,"pane":500}'],
    ["L2-shape-string", '{"side":"300","pane":500}'],
    ["L2-shape-negative", '{"side":-5,"pane":500}'],
    ["L2-shape-huge", '{"side":300,"pane":99999}'],
    ["L2-shape-missing", '{"side":300}'],
    ["L2-shape-nonobject", "[300,500]"],
    ["L2-shape-notjson", "{side:300"],
    ["L2-shape-extrakey", '{"side":300,"pane":500,"x":1}'],
  ]) {
    await fresh(1600, { stored: raw });
    await openPane();
    const m = await w();
    ok(id, near(m.side, 272) && near(m.pane, 736) && exceptions.length === 0, `stored ${raw}: the defaults (272, 736 px), no page exception`, { m, exceptions });
  }
  // (storage that throws for this key: the page mounts and the drag works)
  {
    const s = await send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { const g = Storage.prototype.getItem, p = Storage.prototype.setItem; Storage.prototype.getItem = function (k) { if (k === ${JSON.stringify(KEY)}) throw new Error("storage off"); return g.call(this, k); }; Storage.prototype.setItem = function (k, v) { if (k === ${JSON.stringify(KEY)}) throw new Error("storage off"); return p.call(this, k, v); }; })()` });
    await fresh(1600);
    await drag("sep-side", 300);
    const m = await w();
    ok("L2-storage-fail", near(m.side, 300) && exceptions.length === 0, "with localStorage throwing for the layout key, the page mounts and the drag works", { m, exceptions });
    await send("Page.removeScriptToEvaluateOnNewDocument", { identifier: s.identifier });
  }

  // ---- the narrow overlay and full screen ignore the stored widths
  await fresh(800, { stored: '{"side":400,"pane":500}' });
  await openPane();
  {
    const m = await w();
    ok("L2-overlay-800", near(m.pane, 800) && m.sideRight <= 0, "at 800 px the pane covers the page and the chat list is the overlay's, whatever is stored", m);
  }
  await fresh(1600, { stored: '{"side":400,"pane":500}' });
  await openPane();
  await ev(`document.querySelector('#full').click()`);
  await sleep(300);
  {
    const m = await w();
    ok("L2-fullscreen", near(m.pane, 1600), "in full screen the pane covers the page, whatever is stored", m);
  }

  // ---- re-clamping: on a resize, and when the agent opens the pane
  await fresh(1600, { stored: '{"side":300,"pane":700}' });
  await openPane();
  await size(1100);
  await sleep(400);
  {
    const m = await w();
    ok("L2-resize-reclamp", near(m.pane, 380) && m.chat >= 419.5, "stored 300/700 at 1600 px, resized to 1100: the pane 380 px, the chat 420", m);
  }
  await fresh(1000, { stored: '{"side":480,"pane":460}' });
  await openPane();
  {
    const m = await w();
    ok("L2-agent-open-1000", m.chat >= 419.5, "at 1000 px (480 px chat list stored), the pane the agent opens leaves the chat 420 px", m);
  }

  // ---- one layout update per animation frame; one write per drag
  await fresh(1600, { query: "&layout-test" });
  {
    await ev(`(window.__fr = [], window.__sbLayout.setFrame((cb) => window.__fr.push(cb)))`);
    const [x0, y] = await sepX("sep-side");
    const a0 = await ev(`window.__sbLayout.stats.applies`);
    await send("Input.dispatchMouseEvent", { type: "mousePressed", x: x0, y, button: "left", buttons: 1, clickCount: 1 });
    for (let i = 0; i < 50; i++) await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 260 + i, y, button: "left", buttons: 1 });
    const a1 = await ev(`window.__sbLayout.stats.applies`);
    await ev(`window.__fr.splice(0).forEach((f) => f())`);
    const a2 = await ev(`window.__sbLayout.stats.applies`);
    const m = await w();
    await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: 309, y, button: "left", buttons: 0, clickCount: 1 });
    ok("L2-apply-drag", a1 - a0 === 0 && a2 - a0 === 1 && near(m.side, 309), "50 pointer moves before the frame: no layout update, then exactly one, at the 50th position", { a0, a1, a2, side: m.side });
    const r0 = await ev(`window.__sbLayout.stats.applies`);
    await ev(`(() => { for (let i = 0; i < 50; i++) dispatchEvent(new Event('resize')); })()`);
    const r1 = await ev(`window.__sbLayout.stats.applies`);
    await ev(`window.__fr.splice(0).forEach((f) => f())`);
    const r2 = await ev(`window.__sbLayout.stats.applies`);
    ok("L2-apply-resize", r1 - r0 === 0 && r2 - r0 === 1, "50 resize events before the frame: no layout update, then exactly one", { r0, r1, r2 });
  }
  await fresh(1600, { query: "&layout-test" });
  {
    const [x0, y] = await sepX("sep-side");
    const w0 = await ev(`window.__sbLayout.stats.writes`);
    // (moves off the handle from the first, 300 to 398 px: pointer capture carries them, and the release)
    await send("Input.dispatchMouseEvent", { type: "mousePressed", x: x0, y, button: "left", buttons: 1, clickCount: 1 });
    for (let i = 0; i < 50; i++) await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 300 + 2 * i, y, button: "left", buttons: 1 });
    await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: 398, y, button: "left", buttons: 0, clickCount: 1 });
    await sleep(200);
    const w1 = await ev(`window.__sbLayout.stats.writes`);
    ok("L2-write-count", w1 - w0 === 1, "one drag of 50 moves writes the stored layout once", { w0, w1 });
  }
  {
    // Copy (decided Nov 19 2026): the header's Copy chat puts the whole chat on the clipboard as Markdown, and a
    // message's Copy that message; the button is there only once the chat has something in it
    await fresh(1400);
    ok("C-copy-empty", await ev(`document.querySelector('#log-tools').hidden`), "an empty chat: no Copy chat");
    await openPane();
    await ev(`(() => { window.__clip = []; navigator.clipboard.writeText = (t) => (window.__clip.push(t), Promise.resolve()); return true; })()`);
    ok("C-copy-shown", await ev(`!document.querySelector('#log-tools').hidden && !!document.querySelector('#copychat').offsetParent`), "with a turn in it: Copy chat is offered");
    await ev(`(document.querySelector('#copychat').click(), true)`);
    await until(`window.__clip.length === 1`);
    const all = await ev(`window.__clip[0]`);
    ok("C-copy-chat", /^# /.test(all) && all.includes("**You:**\n\nplot a Fourier series") && /\*\*Claude:\*\*/.test(all) && /\n- `[^`]+`/.test(all) && /\n- file: /.test(all), "Copy chat: the title, what the person wrote, the agent's turn with a line per tool call and its file", all.slice(0, 600));
    await ev(`(document.querySelector('#log .user .copy-msg').click(), true)`);
    await until(`window.__clip.length === 2`);
    ok("C-copy-message", (await ev(`window.__clip[1]`)) === "**You:**\n\nplot a Fourier series", "a message's Copy: that message", await ev(`window.__clip[1]`));
    await ev(`(document.querySelector('#log .turn .copy-msg').click(), true)`);
    await until(`window.__clip.length === 3`);
    const t = await ev(`window.__clip[2]`);
    ok("C-copy-turn", /^\*\*Claude:\*\*/.test(t) && !t.includes("plot a Fourier series\n\n**Claude") && t.length > 20, "a turn's Copy: the agent's turn only", t.slice(0, 300));
    ok("C-copy-quiet", exceptions.length === 0, "no page errors", exceptions);
  }
  // (Files…, at the foot of the chat list: big, visible in the chat view, and it opens the notebook page with its file
  //  browser shown, even where this browser had hidden it)
  await fresh(1600);
  {
    const b = await ev(`(() => { const b = document.getElementById('files-big'), r = b?.getBoundingClientRect(), nav = document.querySelector('nav.side').getBoundingClientRect(); return b && { text: b.textContent.trim(), w: r.width, h: r.height, fromBottom: nav.bottom - r.bottom, inNav: !!b.closest('nav.side'), shown: r.width > 0 && getComputedStyle(b).visibility === 'visible', font: parseFloat(getComputedStyle(b).fontSize) }; })()`);
    // (William, Dec 14: the sidebar has two sections, Agents and Files, rather than a Files… button to another page)
    const secs = await ev(`[...document.querySelectorAll('nav.side .side-sec .sec-h')].map((h) => h.textContent)`);
    ok("L2-files-section", JSON.stringify(secs) === JSON.stringify(["Agents", "Files"]) && b && !b.shown, "the sidebar's two sections, Agents and Files (no Files… button)", { secs, b });
    await ev(`localStorage.setItem("sagebrush-files-sidebar", "0")`);
    await ev(`document.getElementById('files-big').click()`);
    await until(`location.pathname === "/" && document.readyState === "complete"`);
    await until(`!document.getElementById('wssidebar').hidden`, 30000).catch(() => {});
    const side = await ev(`({ path: location.pathname, shown: !document.getElementById('wssidebar').hidden, pref: localStorage.getItem("sagebrush-files-sidebar") })`);
    ok("L2-files-button-opens", side.path === "/" && side.shown && side.pref === "1", "Files… opens the notebook page with its file browser shown (though it had been hidden)", side);
  }
  // ---- while a turn runs, the composer's primary action queues: Shift+Enter and the primary button never interrupt the
  //  agent; only Send now (and Stop) do. The scripted agent slowed down, so its turn is still running meanwhile
  {
    await fresh(1600);
    await send("Page.navigate", { url: `${origin}/agents/?speed=0.05` });
    await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb')`);
    await sleep(300);
    const type = async (text) => {
      if (!(await ev(`!!document.querySelector('#editor textarea')`))) {
        const [x, y] = await ev(`(() => { const r = document.querySelector('#editor .mb-block').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
        for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
      }
      await until(`!!document.querySelector('#editor textarea')`);
      await ev(`document.querySelector('#editor textarea').focus()`);
      await send("Input.insertText", { text });
    };
    const shiftEnter = async () => { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", modifiers: 8, windowsVirtualKeyCode: 13 }); };
    const state = () => ev(`(() => { const q = (s) => document.querySelector(s); return { running: !q('#stop').hidden, primary: q('#send').textContent, keys: q('#keys').textContent, now: !q('#send-now').hidden && q('#send-now').textContent, queued: q('#queued').textContent, interrupted: [...document.querySelectorAll('.status')].filter((x) => x.textContent === 'Interrupted').length, users: [...document.querySelectorAll('.user')].map((u) => u.className) }; })()`);
    const idle = await state();
    ok("Q1-idle", idle.primary === "Send" && idle.keys === "send" && idle.now === false && !idle.running, "with no turn running: Send, Shift+Enter sends, no Send now", idle);
    // (#1806: the keys aren't said three times: no sidebar line, a plain placeholder, and the row under the prompt only
    //  once there's text; Send's tooltip says its key)
    const keysOf = () => ev(`(() => { const ph = [...document.querySelectorAll('#editor [data-placeholder], #editor textarea')].map((e) => e.dataset?.placeholder || e.placeholder || '').filter(Boolean); return { hint: document.querySelector('.composer .hint')?.checkVisibility?.() ? 'visible' : 'hidden', menu: !document.querySelector('#send-menu').hidden, side: document.querySelector('nav.side').innerText, ph, sendTitle: document.querySelector('#send').title }; })()`);
    const k0 = await keysOf();
    ok("K1-empty", k0.hint === "hidden" && !/Shift\+Enter/.test(k0.side) && k0.ph.length > 0 && k0.ph.every((p) => /^Message .+…$/.test(p) && !/Enter/.test(p)) && /Shift\+Enter/.test(k0.sendTitle), "with nothing typed: no keys under the prompt, none in the chat list, the placeholder plain; Send's tooltip says Shift+Enter (#1806)", k0);
    await type("plot a Fourier series");
    const k1 = await keysOf();
    // (the keys are in the send mode's menu, as chat apps keep them: typing doesn't show them; opening the menu does)
    ok("K1-typed", k1.hint === "hidden" && !k1.menu, "with text typed the composer stays uncluttered: the keys aren't under the prompt", k1);
    await ev(`document.querySelector('#send-mode').click(), true`);
    const km = await keysOf();
    ok("K1-menu", km.menu && /Shift\+Enter[\s\S]*Ctrl\+Enter/.test(await ev(`document.querySelector('#send-menu').innerText`)), "the send mode's menu: each way to send with its key and what it does (C1)", km);
    await ev(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })), true`);
    await shiftEnter();
    await until(`!document.querySelector('#stop').hidden`, 10000);
    await until(`getComputedStyle(document.querySelector('.composer .hint')).visibility === 'hidden'`, 3000).catch(() => {});
    ok("K1-sent", (await keysOf()).hint === "hidden", "after a send clears the prompt, the keys row goes again (#1806)", await keysOf());
    const run0 = await state();
    // (William, Dec 15: "make 'send now' the default, not 'queue'": with an agent that can't be steered, the primary
    //  action during a turn is Send now (it stops the turn and sends); Queue is the menu's other row)
    ok("Q2-running", run0.primary === "Send now" && run0.keys === "send now" && /^Queue/.test(run0.now || ""), "while a turn runs: the primary button is Send now, Shift+Enter sends now, Queue beside it", run0);
    await type("and a square wave too");
    await ev(`document.querySelector('#send-now').click()`);
    await sleep(300);
    const run1 = await state();
    ok("Q3-queue", run1.running && run1.interrupted === 0 && run1.queued === "1 queued" && /queued/.test(run1.users.at(-1) ?? ""), "the menu's Queue during a turn queues the message: the turn goes on, 1 queued", run1);
    await type("label the axes");
    await ev(`document.querySelector('#send-now').click()`);
    await sleep(300);
    const run2 = await state();
    ok("Q4-queue-again", run2.running && run2.interrupted === 0 && run2.queued === "2 queued", "Queue again: the turn goes on, 2 queued", run2);
    await type("stop and do this instead");
    await shiftEnter();
    const stopped = await until(`[...document.querySelectorAll('.status')].some((x) => x.textContent === 'Interrupted')`, 10000).then(() => true, () => false);
    ok("Q5-send-now", stopped, "Shift+Enter (the primary, Send now) interrupts the turn and sends", await state());
  }
  // ---- Files <-> Agents (#1808): nothing moves. The same edge, header row, top bar height and wordmark in both modes,
  //      switched by the switch itself, there and back; no banner above the Agents page
  {
    const FW = "sagebrush-files-width";
    const filesShown = `!!document.querySelector('#wssidebar:not([hidden]) .sbfiles .fh .sb-mode') && !!document.querySelector('header .title')`;
    const agentsShown = `document.readyState === 'complete' && !!document.querySelector('#editor .mb') && document.getElementById('sep-side').hasAttribute('aria-valuenow')`;
    const r = (s) => `(() => { const b = document.querySelector(${JSON.stringify(s)})?.getBoundingClientRect(); return b ? [b.left, b.top, b.width, b.height].map(Math.round) : null; })()`;
    const filesRects = async () => ({ edge: (await ev(r("#wssidebar")))?.[2], sw: await ev(r("#wssidebar .sb-mode")), toggle: await ev(r(".sb-files-toggle")), label: await ev(r(".sbfiles .fh > b")), top: (await ev(r("header")))?.[3], word: (await ev(r("header .title")))?.[0] });
    const agentsRects = async () => ({ edge: (await ev(r("nav.side")))?.[2], sw: await ev(r("nav.side .sb-mode")), toggle: await ev(r("#sidetoggle")), label: await ev(r("nav.side .brand-name")), top: (await ev(r(".top")))?.[3], word: (await ev(r(".top .wordmark")))?.[0], sideTop: (await ev(r("nav.side")))?.[1], banner: await ev(`!!document.querySelector('#banner, .banner')`) });
    const same = (f, a) => f.edge === a.edge && JSON.stringify(f.sw) === JSON.stringify(a.sw) && JSON.stringify(f.toggle) === JSON.stringify(a.toggle) && Math.abs(f.label[0] - a.label[0]) <= 1 && Math.abs((f.label[1] + f.label[3] / 2) - (a.label[1] + a.label[3] / 2)) <= 1 && f.top === a.top && f.word === a.word;
    await fresh(1400);
    await ev(`(localStorage.setItem("sagebrush-files-sidebar", "1"), true)`);
    await send("Page.navigate", { url: `${origin}/` });
    await until(filesShown, 60000);
    await sleep(500);
    const f0 = await filesRects();
    await ev(`(document.querySelector('#wssidebar .sb-mode [data-mode="agents"]').click(), true)`);
    await until(`location.pathname === '/agents/'`, 20000);
    await until(agentsShown, 30000);
    await sleep(500);
    const a = await agentsRects();
    ok("M-files-to-agents", same(f0, a) && a.edge === 272 && a.sideTop === 0 && !a.banner, "Files -> Agents by the switch: the panel's edge (272 px), the switch, the toggle, the panel's name, the top bar's height and the wordmark stay where they were; no banner", { f0, a });
    await ev(`(document.querySelector('nav.side .sb-mode [data-mode="files"]').click(), true)`);
    await until(`location.pathname === '/'`, 20000);
    await until(filesShown, 60000);
    await sleep(500);
    const f1 = await filesRects();
    ok("M-agents-to-files", JSON.stringify(f1) === JSON.stringify(f0), "and Agents -> Files puts the files back exactly as they were", { f0, f1 });

    // (one width for both: a drag of the chat list's edge is the files' width; the files' width is the chat list's)
    await fresh(1400);
    await drag("sep-side", 360);
    const kept = await ev(`localStorage.getItem(${JSON.stringify(FW)})`);
    await ev(`(localStorage.setItem("sagebrush-files-sidebar", "1"), true)`);
    await send("Page.navigate", { url: `${origin}/` });
    await until(filesShown, 60000);
    await sleep(500);
    const fw = (await ev(r("#wssidebar")))?.[2];
    ok("M-width-to-files", kept === "360" && fw === 360, "the chat list dragged to 360 px: the files open 360 px wide", { kept, fw });
    await ev(`(localStorage.setItem(${JSON.stringify(FW)}, "300"), true)`);
    await send("Page.navigate", { url: `${origin}/agents/` });
    await until(agentsShown, 30000);
    await sleep(300);
    const aw = (await ev(r("nav.side")))?.[2];
    ok("M-width-from-files", aw === 300, "the files' width (300 px) is the chat list's", { aw });
    // (a width this page kept before they shared one, and none for the files yet: it stays, and becomes the files')
    await fresh(1400, { stored: '{"side":330,"pane":600}' });
    const mig = { side: (await ev(r("nav.side")))?.[2], files: await ev(`localStorage.getItem(${JSON.stringify(FW)})`) };
    ok("M-width-migrated", mig.side === 330 && mig.files === "330", "a chat list width kept before (330 px) stays, and the files take it", mig);
    // (and only once: with the files' width gone again, this page's older width never comes back)
    await ev(`(localStorage.removeItem(${JSON.stringify(FW)}), true)`);
    await send("Page.navigate", { url: `${origin}/agents/?speed=20` });
    await until(agentsShown, 30000);
    await sleep(300);
    const once = { side: (await ev(r("nav.side")))?.[2], files: await ev(`localStorage.getItem(${JSON.stringify(FW)})`) };
    ok("M-width-migrated-once", once.side === 272 && once.files === null, "migrated once: with no files' width later, the chat list is the default (272 px), and nothing is written back", once);
    // (the files' own reset, a double-click on their edge, holds on the Agents page and back (Codex review of #1953):
    //  Agents dragged to 360, then the reset in Files, then Agents, then Files: 272 in both, never 360 again)
    await fresh(1400);
    await drag("sep-side", 360);
    await ev(`(localStorage.setItem("sagebrush-files-sidebar", "1"), true)`);
    await send("Page.navigate", { url: `${origin}/` });
    await until(filesShown, 60000);
    await sleep(500);
    const before = (await ev(r("#wssidebar")))?.[2];
    await ev(`(document.querySelector('#wssidebar [aria-label="Resize the files panel"]').dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true })), true)`);
    await sleep(300);
    const reset = { w: (await ev(r("#wssidebar")))?.[2], key: await ev(`localStorage.getItem(${JSON.stringify(FW)})`) };
    await send("Page.navigate", { url: `${origin}/agents/` });
    await until(agentsShown, 30000);
    await sleep(300);
    const agentsAfter = { side: (await ev(r("nav.side")))?.[2], key: await ev(`localStorage.getItem(${JSON.stringify(FW)})`) };
    await send("Page.navigate", { url: `${origin}/` });
    await until(filesShown, 60000);
    await sleep(500);
    const filesAfter = (await ev(r("#wssidebar")))?.[2];
    ok("M-width-reset-holds", before === 360 && reset.w === 272 && reset.key === null && agentsAfter.side === 272 && agentsAfter.key === null && filesAfter === 272, "the files' double-click reset holds: Agents 360, reset in Files to 272, then Agents and Files are both 272, the old 360 never back", { before, reset, agentsAfter, filesAfter });

    // (the status's popover: what the banner said; the status opens it, Escape and a click elsewhere close it)
    await fresh(1400);
    const pop = () => ev(`(() => { const w = document.querySelector('#who'), i = document.querySelector('#who-info'); return { shown: !i.hidden && i.getBoundingClientRect().height > 0, expanded: w.getAttribute('aria-expanded'), text: i.textContent, focus: document.activeElement === w, below: i.getBoundingClientRect().top >= document.querySelector('.top').getBoundingClientRect().bottom }; })()`);
    const p0 = await pop();
    await ev(`(document.querySelector('#who').click(), true)`);
    const p1 = await pop();
    ok("M-popover-open", !p0.shown && p0.expanded === "false" && p1.shown && p1.expanded === "true" && p1.below && /scripted/.test(p1.text) && p1.text.endsWith("Chats are kept in this browser only."), "the status opens its popover, under the top bar: the scripted preview, and where the chats are kept", { p0, p1 });
    // (the chevron: always there, pointing down at rest and up while open, and still there when the status's children
    //  are replaced, as whoText replaces them)
    const chev = () => ev(`(() => { const a = getComputedStyle(document.querySelector('#who'), '::after'); return { content: a.content, w: a.width, border: a.borderRightWidth, transform: a.transform }; })()`);
    const cOpen = await chev();
    ok("M-chevron", p1.shown && cOpen.content === '""' && cOpen.w === "5px" && parseFloat(cOpen.border) > 0, "the status shows a small chevron (a pseudo-element, no text)", cOpen);
    await key("Escape");
    const cRest = await chev();
    await ev(`(document.querySelector('#who').replaceChildren(document.createTextNode('Claude on laptop')), true)`);
    const cNew = await chev();
    ok("M-chevron-states", cRest.content === '""' && cRest.transform !== cOpen.transform && cNew.content === '""' && cNew.transform === cRest.transform, "it points another way while the popover is open, and stays when the status's text is replaced", { cOpen, cRest, cNew });
    const p2 = await pop();
    ok("M-popover-escape", !p2.shown && p2.expanded === "false" && p2.focus, "Escape closes it, back to the status", p2);
    await ev(`(document.querySelector('#who').click(), true)`);
    const [lx, ly] = await ev(`(() => { const b = document.querySelector('#log').getBoundingClientRect(); return [b.left + b.width / 2, b.bottom - 40]; })()`);
    for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: lx, y: ly, button: "left", buttons: type === "mousePressed" ? 1 : 0, clickCount: 1 });
    await sleep(100);
    const p3 = await pop();
    ok("M-popover-away", !p3.shown && p3.expanded === "false", "a click elsewhere closes it", p3);

    // (it stays inside the window and the top bar: on a phone, after a resize while open, and beside a pane with the chat
    //  at its 420 px; where it fits, right under the status, the control)
    const place = () => ev(`(() => { const i = document.querySelector('#who-info').getBoundingClientRect(), w = document.querySelector('#who').getBoundingClientRect(), t = document.querySelector('.top').getBoundingClientRect();
      return { left: Math.round(i.left), right: Math.round(i.right), whoLeft: Math.round(w.left), topLeft: Math.round(t.left), topRight: Math.round(t.right), vw: innerWidth, scroll: document.documentElement.scrollWidth, shown: !document.querySelector('#who-info').hidden }; })()`);
    const inside = (q) => q.shown && q.left >= q.topLeft && q.right <= q.topRight && q.right <= q.vw && q.scroll <= q.vw;
    await ev(`(document.querySelector('#who').click(), true)`);
    const wide = await place();
    ok("M-popover-fits", inside(wide) && wide.left === wide.whoLeft, "at 1400 px it opens right under the status (the control)", wide);
    await size(390);
    await sleep(400);
    const resized = await place();
    ok("M-popover-resize", inside(resized), "resized to 390 px while open: still inside the window, no sideways scroll", resized);
    await fresh(390);
    await ev(`(document.querySelector('#who').click(), true)`);
    const phone = await place();
    ok("M-popover-390", inside(phone), "opened at 390 px: inside the window, no sideways scroll", phone);
    await fresh(1600);
    await openPane();
    await drag("sep-pane", 1600 - 931);
    await ev(`(document.querySelector('#who').click(), true)`);
    const tight = await place();
    ok("M-popover-tight", inside(tight) && (await w()).chat < 421, "beside a pane, the chat at 420 px: inside the top bar", tight);
  }
  // ---- deleting the only chat (#16907's narrow): no page error, a fresh empty chat in its place, and the deleted one
  //      stays gone after a reload; with a note alone in it, as with a message
  {
    await fresh(1400);
    await ev(`(() => { const r = document.querySelector('#editor').getBoundingClientRect(); return [r.x + 30, r.y + 20]; })()`).then(async ([x, y]) => { for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 }); });
    await send("Input.insertText", { text: "a note to delete" });
    for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", modifiers: 2, windowsVirtualKeyCode: 13 });
    await until(`[...document.querySelectorAll('.user')].some((u) => /a note to delete/.test(u.textContent))`, 5000).catch(() => {});
    const before = await ev(`document.querySelectorAll('#threads .thread').length`);
    exceptions = [];
    await ev(`(window.confirm = () => true, document.querySelector('#threads .thread-more').click(), true)`);
    await until(`[...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Delete')`, 3000);
    await ev(`([...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Delete').click(), true)`);
    await sleep(500);
    const after = await ev(`({ threads: document.querySelectorAll('#threads .thread').length, note: [...document.querySelectorAll('.user')].some((u) => /a note to delete/.test(u.textContent)), title: document.querySelector('#threads .thread')?.textContent.trim() })`);
    ok("D-delete-only", before === 1 && after.threads === 1 && !after.note && exceptions.length === 0, "deleting the only chat (a note alone in it): no page error, one fresh empty chat in its place", { before, after, exceptions });
    await send("Page.reload");
    await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb')`, 20000);
    await sleep(500);
    const reloaded = await ev(`({ threads: document.querySelectorAll('#threads .thread').length, note: [...document.querySelectorAll('.user')].some((u) => /a note to delete/.test(u.textContent)) })`);
    ok("D-delete-only-reload", reloaded.threads === 1 && !reloaded.note, "…and after a reload the deleted chat stays gone", reloaded);
  }
  // ---- New chat from the Files page's Agents section (?new) on a first visit (empty storage): the page's own fresh chat is
  //      the new one, never a second empty chat beside it (#16907's narrow, round 2)
  {
    await fresh(1400, { query: "&new" });
    await until(`!!document.querySelector('#editor .mb')`, 20000).catch(() => {});
    await sleep(500);
    const first = await ev(`({ threads: document.querySelectorAll('#threads .thread').length, stored: (JSON.parse(localStorage.getItem('sagebrush-agents-preview-v1') ?? '{}').threads ?? []).length, plain: location.search.includes('new') === false })`);
    await send("Page.reload");
    await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb')`, 20000).catch(() => {});
    await sleep(500);
    const again = await ev(`document.querySelectorAll('#threads .thread').length`);
    ok("N-new-first", first.threads === 1 && first.stored <= 1 && first.plain && again === 1 && exceptions.length === 0, "?new on a first visit: one chat (shown, stored, and after a reload), the address made plain", { first, again, exceptions });
  }
  // ---- #16907's narrow: Escape that closes the send menu doesn't stop the running turn; renaming a chat while a reply
  //      streams keeps the typing until Enter. (The scripted reply at its own pace, seconds long: at speed 20 it could
  //      end before the checks looked, #18026.)
  {
    await fresh(1400, { speed: 1 });
    const at = await ev(`(() => { const r = document.querySelector('#editor').getBoundingClientRect(); return [r.x + 30, r.y + 20]; })()`);
    for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: at[0], y: at[1], button: "left", clickCount: 1 });
    await send("Input.insertText", { text: "plot a Fourier series" });
    for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", modifiers: 8, windowsVirtualKeyCode: 13 });
    await until(`!document.querySelector('#stop').hidden`, 10000);
    await ev(`(document.querySelector('#send-mode').click(), true)`);
    await until(`!document.querySelector('#send-menu').hidden`, 3000);
    for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await sleep(400);
    const esc = await ev(`({ menu: !document.querySelector('#send-menu').hidden, running: !document.querySelector('#stop').hidden, interrupted: [...document.querySelectorAll('.status')].some((x) => x.textContent === 'Interrupted') })`);
    ok("E-escape-menu", !esc.menu && esc.running && !esc.interrupted, "Escape closes the send menu and the turn goes on (not interrupted)", esc);
    // (a real click on the chat's ⋯ while the reply streams: a press, the reply advancing, the release 80 ms later at the
    //  same place; a redraw between them would take the button away and no click would happen, #18052)
    {
      const at = await ev(`(() => { const r = document.querySelector('#threads .thread-more').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
      const before = await ev(`(document.querySelector('#log')?.innerText ?? '').length`);
      await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: at[0], y: at[1] });
      await send("Input.dispatchMouseEvent", { type: "mousePressed", x: at[0], y: at[1], button: "left", clickCount: 1 });
      await sleep(80);
      await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: at[0], y: at[1], button: "left", clickCount: 1 });
      await until(`!!document.querySelector('.tmenu')`, 2000).catch(() => {});
      const real = await ev(`({ menu: !!document.querySelector('.tmenu'), rename: [...document.querySelectorAll('.tmenu button')].some((b) => b.textContent === 'Rename'), running: !document.querySelector('#stop').hidden, grew: (document.querySelector('#log')?.innerText ?? '').length - ${before} })`);
      ok("M-more-real-click", real.menu && real.rename && real.running && real.grew > 0, "a real press and release on ⋯ while the reply streams (and advances): the menu opens, with Rename", real);
      await ev(`(document.querySelector('.tmenu')?.remove(), true)`);
    }
    // (rename while the reply streams: the input stays, with what was typed, until Enter)
    await ev(`(document.querySelector('#threads .thread-more').click(), true)`);
    await until(`[...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Rename')`, 3000);
    await ev(`([...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Rename').click(), true)`);
    await until(`!!document.querySelector('#threads input.trename')`, 3000);
    await ev(`(() => { const i = document.querySelector('#threads input.trename'); i.value = 'Half typ'; return true; })()`);
    await sleep(1500);
    const mid = await ev(`({ input: !!document.querySelector('#threads input.trename'), value: document.querySelector('#threads input.trename')?.value ?? null, running: !document.querySelector('#stop').hidden })`);
    ok("R-rename-streaming", mid.input && mid.value === "Half typ", "renaming while a reply streams: the input stays, with what was typed", mid);
    await ev(`(() => { const i = document.querySelector('#threads input.trename'); i.value = 'Fourier chat'; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); return true; })()`);
    await sleep(300);
    const named = await ev(`({ input: !!document.querySelector('#threads input.trename'), titles: [...document.querySelectorAll('#threads .thread')].map((b) => b.textContent.trim()) })`);
    ok("R-rename-enter", !named.input && named.titles.includes("Fourier chat"), "…and Enter commits the whole name", named);
    // (and the turn Escape left alone ends as it would have: done, never Interrupted)
    await until(`document.querySelector('#stop').hidden`, 30000).catch(() => {});
    const end = await ev(`({ running: !document.querySelector('#stop').hidden, interrupted: [...document.querySelectorAll('.status')].some((x) => x.textContent === 'Interrupted') })`);
    ok("E-escape-menu-end", !end.running && !end.interrupted, "…and that turn ends as it would have, never Interrupted", end);
    // (Rename from a menu whose row has been drawn again since it opened, #18026: a second reply, the menu opened while it
    //  runs, then its end, which draws the list again (the chat isn't working any more): the row the menu was opened
    //  from is gone by the click, and the rename is still the chat's)
    {
      const e2 = await ev(`(() => { const r = document.querySelector('#editor').getBoundingClientRect(); return [r.x + 30, r.y + 20]; })()`);
      for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: e2[0], y: e2[1], button: "left", clickCount: 1 });
    }
    await send("Input.insertText", { text: "plot a Fourier series" });
    for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", modifiers: 8, windowsVirtualKeyCode: 13 });
    await until(`!document.querySelector('#stop').hidden`, 10000);
    await ev(`(window.__menuRow = document.querySelector('#threads .thread'), document.querySelector('#threads .thread-more').click(), true)`);
    await until(`!!document.querySelector('.tmenu')`, 3000);
    const opened = await ev(`!document.querySelector('#stop').hidden && window.__menuRow.isConnected`);
    await until(`document.querySelector('#stop').hidden`, 30000).catch(() => {});
    await until(`!window.__menuRow.isConnected`, 3000).catch(() => {});
    const detached = opened && (await ev(`!window.__menuRow.isConnected && !!document.querySelector('.tmenu')`));
    await ev(`([...document.querySelectorAll('.tmenu button')].find((b) => b.textContent === 'Rename')?.click(), true)`);
    await until(`!!document.querySelector('#threads input.trename')`, 3000).catch(() => {});
    const re = await ev(`({ input: !!document.querySelector('#threads input.trename'), value: document.querySelector('#threads input.trename')?.value ?? null })`);
    ok("R-rename-detached-row", detached && re.input && re.value === "Fourier chat", "Rename from a menu whose row was drawn again since it opened: the chat's name, in place to edit", { detached, ...re });
    await ev(`(() => { const i = document.querySelector('#threads input.trename'); i?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return true; })()`);
    await sleep(200);
    const back = await ev(`({ input: !!document.querySelector('#threads input.trename'), titles: [...document.querySelectorAll('#threads .thread')].map((b) => b.textContent.trim()) })`);
    ok("R-rename-escape", !back.input && back.titles.includes("Fourier chat"), "…and Escape leaves it as it was, the list drawn again", back);
    // (an artifact opening while ⋯ is pressed, at 960 px, where an open pane narrows the chat list: the press still makes
    //  its click, and the artifact opens on the release, #18052 (Codex on #18098))
    {
      await size(960);
      await sleep(300);
      await ev(`(document.querySelector('#artifacts #close')?.click(), true)`);
      await until(`!document.body.classList.contains('has-artifact')`, 3000).catch(() => {});
      const at = await ev(`(() => { const r = document.querySelector('#threads .thread-more').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
      const w0 = await ev(`Math.round(document.querySelector('nav.side').getBoundingClientRect().width)`);
      await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: at[0], y: at[1] });
      await send("Input.dispatchMouseEvent", { type: "mousePressed", x: at[0], y: at[1], button: "left", clickCount: 1 });
      await ev(`(document.querySelector('#log .artifact-card').click(), true)`);
      await sleep(80);
      await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: at[0], y: at[1], button: "left", clickCount: 1 });
      await until(`!!document.querySelector('.tmenu')`, 2000).catch(() => {});
      await until(`document.body.classList.contains('has-artifact')`, 2000).catch(() => {});
      const mid = await ev(`({ menu: !!document.querySelector('.tmenu'), items: [...document.querySelectorAll('.tmenu button')].map((b) => b.textContent), pane: document.body.classList.contains('has-artifact') })`);
      ok("M-more-pane-opening", mid.menu && mid.items.includes("Rename") && mid.pane, "⋯ pressed as an artifact opens (960 px, the pane narrows the list): the menu opens, and the artifact on the release", { w0, ...mid });
      await ev(`(document.querySelector('.tmenu')?.remove(), true)`);
      // (a press that never gets its release holds nothing (Codex on #18098): a right-click on ⋯ whose menu is
      //  dismissed with Escape, then an artifact opened: the pane opens)
      const closePane = async () => { await ev(`(document.querySelector('#artifacts #close')?.click(), true)`); await until(`!document.body.classList.contains('has-artifact')`, 3000).catch(() => {}); };
      await closePane();
      await send("Input.dispatchMouseEvent", { type: "mousePressed", x: at[0], y: at[1], button: "right", clickCount: 1 });
      for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
      await ev(`(document.querySelector('#log .artifact-card').click(), true)`);
      const right = await until(`document.body.classList.contains('has-artifact')`, 2000).then(() => true, () => false);
      ok("M-more-right-click", right, "a right-click on ⋯ never released (its menu dismissed), then an artifact opened: the pane opens");
      await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: at[0], y: at[1], button: "right", clickCount: 1 });
      // (the left button held on ⋯ and let go in another tab: the window's blur ends the hold; an artifact opened then: the pane opens)
      await closePane();
      await send("Input.dispatchMouseEvent", { type: "mousePressed", x: at[0], y: at[1], button: "left", clickCount: 1 });
      await ev(`(window.dispatchEvent(new Event('blur')), true)`);
      await ev(`(document.querySelector('#log .artifact-card').click(), true)`);
      const away = await until(`document.body.classList.contains('has-artifact')`, 2000).then(() => true, () => false);
      ok("M-more-left-away", away, "⋯ held and the window left (blur) before the release, then an artifact opened: the pane opens");
      await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: 5, y: 5, button: "left", clickCount: 1 });
      await ev(`(document.querySelector('.tmenu')?.remove(), true)`);
    }
  }
  // ---- the pane ends at the window's right edge, however many files are open in it and however long their lines are
  {
    const J = JSON.stringify, wide = "1234567890 + ".repeat(60) + "1";
    const FILES = {
      "/a notebook about the primes.ipynb": J({ nbformat: 4, nbformat_minor: 5, metadata: {}, cells: [{ cell_type: "code", id: "a", metadata: {}, outputs: [], execution_count: null, source: wide }] }),
      "/a paper about the primes.tex": "\\documentclass{article}\n\\begin{document}\nHello $x^2$\n\\end{document}\n",
      "/a picture of the curve.svg": '<svg xmlns="http://www.w3.org/2000/svg" width="2600" height="400"><rect width="2600" height="400" fill="teal"/></svg>',
      "/a program for the curve.py": wide + "\n",
    };
    for (const [place, query] of [["home", "&ui=next&home"], ["chat", "&ui=next&chat"]]) for (const width of [1280, 1500]) {
      await fresh(width, { query });
      await until(`!!window.__pageFiles?.w`);
      const at = [];
      for (const [f, text] of Object.entries(FILES)) {
        const row = `document.querySelector('#side-files-body [data-path=${J(f)}]')`, tab = `document.querySelector("#artifacts .tab.on")`;
        await ev(`window.__pageFiles.w.stat(${J(f)}).catch(() => null).then((there) => there ?? window.__pageFiles.w.putFile(${J(f)}, new TextEncoder().encode(${J(text)}))).then(() => true)`);
        await until(`!!${row}`);
        await ev(`(${row}.click(), true)`);
        await until(`${tab}?.dataset.tab.endsWith(${J(f)})`);
        await ev(`(${tab}.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })), true)`); // (its tab kept beside the next one's)
        await until(`(document.querySelector("#artifacts .pane-host:not([hidden]) .file-body")?.childElementCount ?? 0) > 0`);
        await sleep(300);
        at.push(await ev(`(() => { const b = document.querySelector("#artifacts").getBoundingClientRect(); return { tabs: document.querySelectorAll("#artifacts .tab").length, left: Math.round(b.left), right: Math.round(b.right), page: document.documentElement.scrollWidth }; })()`));
      }
      ok(`L2-in-window-${place}-${width}`, at.every((m, i) => m.tabs > i && m.left < width - 300 && near(m.right, width) && m.page <= width), `${place === "home" ? "with no chat beside it" : "beside a chat"}, at ${width} px: a notebook, a .tex, a picture and a program with a long line opened one after another, the pane ends at the window's right edge after each`, at);
    }
  }
  console.log(`${checks - fails}/${checks} passed${fails ? "" : ", all passed"}`);
  code = fails ? 1 : 0;
} finally {
  chrome.kill("SIGKILL");
  server?.kill("SIGKILL");
  await sleep(200);
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
process.exit(code);
