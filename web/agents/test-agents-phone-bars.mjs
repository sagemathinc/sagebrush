// ci: web-hosts.1 order=75 runner=bun chrome
// A phone's chat has the screen: one row of header, one line of message box, the rest of both a touch away (page/phone-bars.ts),
// upright, on its side and over the keyboard, in headless Chrome with a finger.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-phone-bars.mjs
//   SHOTS=<a folder that is there>: pictures
import { rig, sleep } from "./projects-kit.mjs";

await rig("agents-phone-bars", async (K) => {
  const { ok, P, H1, origin, seen } = K, js = JSON.stringify;
  const chat = K.chat(H1, "Elliptic curves of rank two, and their L-functions"), other = K.chat(H1, "Another one");
  let n = 0;
  const say = async (id, text) => { const was = H1.chats.get(id)?.last ?? 0; H1.chats.send(id, { id: `said-${++n}`, text }); for (let i = 0; i < 200 && !((H1.chats.get(id)?.last ?? 0) > was && !H1.chats.isRunning(id)); i++) await sleep(50); };
  for (let i = 0; i < 6; i++) await say(chat, `echo ${"What was found so far, in a few words. ".repeat(4)}`);
  await say(chat, "tool one.md"); await say(other, "hello");
  await P.send("Page.navigate", { url: `${origin}/agents/no-such-page` });
  await P.until(`location.pathname === "/agents/no-such-page" && document.readyState === "complete"`);
  await P.ev(`(localStorage.setItem("sb-ui", "next"), localStorage.setItem("sb-hosts-preview", "1"), true)`);
  await K.pair(H1);
  const load = async (id = chat) => { await P.navigate(`${origin}/agents/?chat=${id}&n=${Math.random()}`); await P.until(`document.querySelector("#threads .thread.on")?.dataset.thread === ${js(id)}`, 20_000); await sleep(1000); };
  const touch = (type, touchPoints) => P.send("Input.dispatchTouchEvent", { type, touchPoints });
  const at = (sel) => P.ev(`(() => { const r = document.querySelector(${js(sel)}).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  const tapAt = async (p) => { await touch("touchStart", [p]); await touch("touchEnd", []); };
  const tap = async (sel) => { await tapAt(await at(sel)); await sleep(350); };
  const swipe = async (dy) => { let y = 200; await touch("touchStart", [{ x: 150, y }]); for (let i = 0; i < 10; i++) { y += dy / 10; await touch("touchMove", [{ x: 150, y }]); await sleep(16); } await touch("touchEnd", []); await sleep(500); };
  const blur = async () => { await P.ev("(document.activeElement?.blur?.(), true)"); await sleep(350); };
  const type = async (text) => { await P.send("Input.insertText", { text }); await sleep(250); };
  const AWAY = `document.querySelector("main > .top").getBoundingClientRect().bottom <= 0`;
  const M = async () => P.ev(`(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(), h = r("main > .top"), l = r("#log"), c = r(".composer-wrap"), log = document.querySelector("#log"); return { h: innerHeight, head: Math.max(0, Math.round(h.bottom - Math.max(0, h.top))), box: Math.round(c.height), low: Math.round(c.bottom), chat: Math.round(l.bottom - Math.max(l.top, h.bottom)), under: Math.round(log.scrollHeight - log.scrollTop - log.clientHeight), wide: document.documentElement.scrollWidth - innerWidth, over: ((o, m) => o.width && m.width && o.right > m.left && o.top < m.bottom && o.bottom > m.top ? Math.round(o.right - m.left) : 0)(r("#agent-opts"), r("#send-mode")) }; })()`);

  // ---- a wide window is as it was
  await K.size(1280, 900); await load();
  const wide = await P.ev(`(() => { const s = (q) => document.querySelector(q)?.getClientRects().length > 0; return { more: s("#top-more"), find0: s("#who"), find: s(".sb-find-btn"), opts: s("#agent-opts"), focus: !!document.activeElement.closest("#editor"), h: document.querySelector("main > .top").nextElementSibling && getComputedStyle(document.querySelector("main > .top")).marginBottom }; })()`);
  ok(!wide.more && wide.find && wide.opts && wide.focus && wide.h === "0px", `PB-wide: a wide window has its header, its options and the cursor in its box  ${js(wide)}`);
  await P.send("Emulation.setTouchEmulationEnabled", { enabled: true });

  // ---- at rest, and over the keyboard
  for (const [w, h, kb] of [[390, 844, 390], [390, 664, 335], [375, 553, 260], [320, 568, 230], [844, 390, 190]]) {
    await K.size(w, h, true); await load();
    const a = await M(); await K.shot(`bars-${w}x${h}`);
    // (on its side the header is 11 % of the height by itself: it's away while one reads on)
    await swipe(120); await swipe(-60); const b = await M();
    ok(a.head <= 44 && a.head > 0 && a.box <= 52 && a.low === h && a.wide <= 0 && b.head === 0 && b.chat / h >= .8 && (h < 400 || a.chat / h >= .8), `PB-rest-${w}x${h}: one row, one line, the rest is the chat's, and the header goes as one reads on  ${js([a, b])}`);
    await swipe(40); const c = await M();
    ok(c.head === a.head, `PB-back-${w}x${h}: …and is back at the first move up  ${js(c)}`);
    await swipe(-60); const mid = await M(); for (let i = 0; i < 12 && (await M()).under > 1; i++) await swipe(-150);
    const z = await M(); ok(mid.head === 0 && z.under <= 1 && z.head === a.head, `PB-last-${w}x${h}: read down to the last line, it's there again  ${js([mid, z])}`);
    await tap("#editor"); await K.size(w, kb, true); await sleep(400); await seen(AWAY, 3000);
    const d = await M(); await K.shot(`bars-${w}x${h}-keyboard`);
    ok(d.head === 0 && d.box <= 100 && d.low === kb && d.chat / kb >= .5 && d.under <= 1 && !d.over, `PB-keys-${w}x${h}: over the keyboard: no header, the box with its options, none over another, half the room or more still the chat's, at its end  ${js(d)}`);
    await blur(); await K.size(w, h, true); await sleep(400);
    const e = await M();
    ok(e.box <= 52 && e.under <= 1, `PB-end-${w}x${h}: left again: one line, and the chat at its end still  ${js(e)}`);
  }

  // ---- what's typed
  await K.size(390, 844, true); await load();
  const WORDS = "First line of it\nand a second one, longer than the box is wide, so that it takes two rows of its own";
  ok(await P.ev(`!document.activeElement.closest("#editor")`), "PB-start: the page opens without the cursor in the box");
  await tap("#editor"); await type(WORDS); const open = await M(); await blur();
  const left = await P.ev(`(() => { const e = document.querySelector("#editor"), r = e.getBoundingClientRect(); return { h: Math.round(r.height), text: e.innerText.trim().split("\\n")[0] }; })()`), folded = await M(); await K.shot("bars-words");
  ok(open.box > 100 && folded.box <= 52 && left.h <= 30 && /^First line/.test(left.text), `PB-words: words left in the box: one line, how they begin  ${js([open, folded, left])}`);
  await tap("#editor"); const again = await M();
  ok(again.box === open.box, `PB-words-back: …all there at a touch  ${js(again)}`);
  await blur(); await tap("#send");
  ok(await seen(`[...document.querySelectorAll("#log .user")].at(-1)?.innerText.includes("rows of its own")`) && (H1.chats.get(chat), true), "PB-words-send: …and Send at rest sends all of them");
  await seen(`document.querySelector("#stop").hidden`);
  await tap("#editor"); await K.size(390, 390, true); await sleep(400); await type("sent at the first tap");
  await tapAt(await at("#send"));
  ok(await seen(`[...document.querySelectorAll("#log .user")].at(-1)?.innerText.includes("sent at the first tap")`, 4000), "PB-first-tap: with the keyboard up, one tap on Send sends");
  await seen(`document.querySelector("#stop").hidden`); await sleep(400);

  // (something wider than the screen for a moment, just as a keyboard makes the window lower: innerWidth grows with it)
  await K.size(390, 844, true); await load(); await tap("#editor"); await P.ev(`(Object.defineProperty(window, "innerWidth", { value: 520, configurable: true, writable: true }), true)`); await K.size(390, 390, true);
  ok(await seen(AWAY, 2000), "PB-keys-wide: something is wider than the screen for a moment as the keyboard comes: the header goes all the same");
  await blur(); await K.size(390, 844, true); await load();

  // ---- an iPhone's keyboard lies over the page, which is as tall as before: only visualViewport says so
  await blur(); const over = await P.send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { const v = new EventTarget(); let h = 0, big = 1; Object.defineProperties(v, { height: { get: () => h || innerHeight }, width: { get: () => innerWidth }, scale: { get: () => big }, offsetTop: { get: () => 0 }, offsetLeft: { get: () => 0 }, pageTop: { get: () => scrollY } }); Object.defineProperty(window, "visualViewport", { value: v, configurable: true }); window.__keys = (x, s = 1) => { h = x; big = s; v.dispatchEvent(new Event("resize")); }; })()` });
  for (const [w, h, kb] of [[390, 664, 335], [339, 577, 291], [223, 379, 192], [844, 390, 190]]) {
    await K.size(w, h, true); await load(); await P.ev(`(document.querySelector("#log").scrollTop = 1e9, true)`); await tap("#editor"); await P.ev(`(__keys(${kb}), true)`); await sleep(400);
    const u = await M(); await P.ev(`(__keys(0), true)`); await blur(); const v = await M();
    ok(u.h === h && u.low === kb && u.head === 0 && u.box <= 140 && u.chat >= kb - 145 && u.under <= 1 && v.low === h && v.box <= 52 && v.head > 0, `PB-over-${w}x${h}: a keyboard that lies over the page: Send and what's typed are above it, and all is back as it goes  ${js([u, v])}`);
  }
  // (enlarged with two fingers over the keyboard, which is then put away)
  await K.size(390, 664, true); await load(); await tap("#editor"); await P.ev(`(__keys(335), true)`); await sleep(300); await P.ev(`(__keys(168, 2), true)`); await sleep(300);
  const pinched = await M(); await blur(); await P.ev(`(__keys(332, 2), true)`); await sleep(300); const whole = await M();
  ok(pinched.low === 335 && whole.low === 664 && whole.box <= 52, `PB-pinch: enlarged, and the keyboard put away: the page has its whole height again  ${js([pinched, whole])}`);
  await P.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: over.identifier }); await load();

  // ---- a turn runs
  await blur(); await K.size(390, 844, true); await sleep(300); await tap("#editor"); await type("slow answer please");
  const p = await at("#send"); await tapAt(p); await sleep(120); await tapAt(p);
  const runs = await seen(`!document.querySelector("#stop").hidden`, 4000);
  const beside = await P.ev(`(() => { const s = document.querySelector("#stop").getBoundingClientRect(), g = document.querySelector("#send").getBoundingClientRect(); return { stop: [s.width, s.height], send: [g.width, g.height], left: s.right <= g.left + 1, asks: !!document.querySelector(".stop-confirm, dialog[open]"), moved: Math.round(Math.hypot(g.left + g.width / 2 - ${p.x}, g.top + g.height / 2 - ${p.y})), label: document.querySelector("#stop").textContent }; })()`); await K.shot("bars-running");
  ok(runs && beside.left && beside.stop.every((x) => x >= 44) && beside.send.every((x) => x >= 44) && !beside.asks && beside.moved <= 2 && beside.label === "Stop", `PB-stop: a double tap on Send stops nothing and opens nothing, Send stays under the finger; Stop has its own place, left of Send  ${js(beside)}`);
  await seen(`document.querySelector("#stop").hidden`);

  // ---- the menu
  const items = async () => { await tap("#top-more"); await seen(`!!document.querySelector(".top-menu")`, 3000); return P.ev(`[...document.querySelectorAll(".top-menu [role=menuitem]")].map((b) => b.textContent)`); };
  const pick = async (re) => { await items(); await P.ev(`([...document.querySelectorAll(".top-menu [role=menuitem]")].find((b) => ${re}.test(b.textContent)).click(), true)`); await sleep(500); };
  const all = await items(); await K.shot("bars-menu");
  ok(/^Show turns,(.*,)?Artifacts \(\d+\),Find in this chat,Bookmark this chat,(.*,)?Close chat$/.test(all.join(",")) && (await P.ev(`[...document.querySelectorAll(".top-menu button")].every((b) => b.getBoundingClientRect().height >= 44)`)), `PB-menu: what left the header is in its menu  ${js(all)}`);
  await tapAt({ x: 60, y: 500 }); await sleep(300);
  ok(await P.ev(`!document.querySelector(".top-menu") && document.querySelector("#top-more").getAttribute("aria-expanded") === "false"`), "PB-menu-shut: a tap elsewhere closes it");
  await pick(/^Show turns/); const turns = await items(); await tapAt({ x: 60, y: 500 }); await sleep(200);
  ok(turns[0] === "Show chat", `PB-turns: the turns, and the way back  ${js(turns)}`);
  await pick(/^Show chat/); await pick(/^Find/);
  const find = await P.ev(`(() => { const f = document.querySelector(".sb-find").getBoundingClientRect(), h = document.querySelector("main > .top").getBoundingClientRect(); return { focus: document.activeElement.ariaLabel, under: f.top >= h.bottom - 1, head: h.top }; })()`); await K.size(390, 390, true); await sleep(400);
  const findKeys = await P.ev(`document.querySelector("main > .top").getBoundingClientRect().top`); await K.shot("bars-find");
  ok(find.focus === "Find in this chat" && find.under && find.head === 0 && findKeys === 0, `PB-find: Find has its row under the header, with the keyboard up too  ${js([find, findKeys])}`);
  await P.ev(`(document.querySelector('.sb-find [aria-label="Close find"]').click(), true)`); await blur(); await K.size(390, 844, true); await sleep(300);
  await pick(/^Bookmark/); await seen(`document.querySelector("main > .top .mark-b")?.getAttribute("aria-pressed") === "true"`, 5000); const marked = await items(); await tapAt({ x: 60, y: 500 }); await sleep(200);
  ok(marked.includes("Remove the bookmark"), `PB-mark: the chat is bookmarked from there  ${js(marked)}`);
  await pick(/^Artifacts/);
  ok(await seen(`!!document.querySelector("dialog[open]")`, 3000), "PB-arts: …and its artifacts open"); await P.ev(`(document.querySelector("dialog[open]")?.close(), true)`);
  await pick(/^Close chat/);
  ok(await seen(`document.body.classList.contains("home-empty") || document.body.classList.contains("file-main")`, 5000), "PB-close: …and Close chat closes it");

  // ---- Turns, one turn shown by itself; and Safari's zoom, one step up (115 %) and four (175 %): a smaller window
  await K.size(390, 664, true); await load(); await pick(/^Show turns/); await P.ev(`(document.querySelector("#reader-list .rl-row").click(), true)`); await sleep(600);
  for (const [w, h] of [[390, 664], [339, 577], [320, 568], [223, 379]]) {
    await K.size(w, h, true); await P.ev(`(document.querySelector("#log").scrollTop = 0, true)`); await sleep(400); await K.shot(`bars-turn-${w}`);
    const t = await P.ev(`(() => { const vis = (e) => e && e.getClientRects().length && getComputedStyle(e).visibility === "visible", log = document.querySelector("#log"), all = ["#menu", "#reader-bar .rb-back", "#reader-bar .rb-prev", "#reader-bar .rb-next", "#top-more"].map((s) => document.querySelector(s)); return { seen: all.every((e) => { const r = e.getBoundingClientRect(); return vis(e) && r.width >= 43 && r.height >= 44 && r.bottom <= 45 && e.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); }), name: vis(document.querySelector("#who")), pos: document.querySelector("#reader-bar .rb-pos").textContent, over: log.scrollWidth - log.clientWidth, chat: Math.round(document.querySelector(".composer-wrap").getBoundingClientRect().top - document.querySelector("main > .top").getBoundingClientRect().bottom) }; })()`);
    ok(t.seen && !t.name && /^Turn \d+ of \d+$/.test(t.pos) && t.over <= 0 && t.chat / h >= .74, `PB-turn-${w}: one turn: the way back and the arrows in the header's one row, nothing wider than the screen  ${js(t)}`);
  }
  await K.size(390, 664, true); await sleep(300);
  const its = await items(); await tapAt({ x: 60, y: 500 }); await sleep(200);
  ok(["Star this turn", "Mark this turn unread", "Show chat", "New chat"].every((x) => its.includes(x)), `PB-turn-menu: the rest of the turn's bar is in the menu  ${js(its)}`);
  await tap("#reader-bar .rb-back"); const listed = await P.ev(`document.body.classList.contains("reader-list")`); await pick(/^Show chat/);
  ok(listed && await P.ev(`getComputedStyle(document.querySelector("#who")).visibility === "visible"`), "PB-turn-back: …the way back leads to the list, and the chat has its name again");

  // ---- its agent isn't signed in there: in sight at rest, on the smallest phone
  await K.size(320, 568, true);
  const facts = H1.accounts.now; H1.accounts.now = (...a) => { const out = (l) => l.map((x) => ({ ...x, accounts: x.accounts.map((c) => ({ ...c, signedIn: false })) })), l = facts.apply(H1.accounts, a); return l.then ? l.then(out) : out(l); };
  H1.transport.notify("accounts.changed", {}); await load();
  const warned = await seen(`(() => { const e = document.querySelector("#agent-opts .om-l-warn"), r = e?.getBoundingClientRect(); return !!r && r.height > 0 && r.right <= innerWidth && r.bottom <= innerHeight && e.textContent === "not signed in"; })()`, 8000), w0 = await M(); await K.shot("bars-signed-out");
  await tap("#editor"); await K.size(320, 260, true); await sleep(400);
  const w1 = await P.ev(`(() => { const e = document.querySelector("#agent-opts .om-l-warn").getBoundingClientRect(), s = document.querySelector("#send").getBoundingClientRect(); return { seen: e.right <= innerWidth && e.bottom <= innerHeight && e.height > 0, over: e.right > s.left && e.bottom > s.top && e.top < s.bottom }; })()`); await K.shot("bars-signed-out-keyboard"); await blur();
  ok(warned && w0.low === 568 && w0.wide <= 0 && w1.seen && !w1.over, `PB-signed-out: said at rest and over the keyboard, at 320  ${js([w0, w1])}`);
  H1.accounts.now = facts; H1.transport.notify("accounts.changed", {});

  // ---- its computer is away: said at rest too
  await K.size(320, 568, true); await load(); await H1.stop();
  const off = await seen(`(() => { const e = document.querySelector("#host-off"), r = e.getBoundingClientRect(); return !e.hidden && r.height > 0 && r.bottom <= innerHeight && /^Not connected/.test(e.textContent); })()`, 20_000), o = await M(); await K.shot("bars-off");
  ok(off && o.low === 568 && o.wide <= 0, `PB-off: the computer is away: said above the line, in sight at rest  ${js(o)}`);
});
