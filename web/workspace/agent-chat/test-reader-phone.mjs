// ci: web-hosts.1 order=78 runner=bun chrome
// The list of turns on a phone (reader.ts), in headless Chrome: the component with the Agents page's own styles, over a made-up
// chat. At 320, 375, 390 and 430 px, and with larger text: a subject begins at the left edge and has the row's whole width, on up
// to two lines (three in large type); what's unread is seen without a column of its own; the star is 44 px and doesn't open the turn; the controls
// are one row, the rest of them in its menu; every row can be scrolled clear of the head and of the box below. On a phone and a
// computer: a turn is called by its time, never by a number, so that nothing said of it changes as earlier turns are loaded.
//   CHROME=google-chrome bun web/workspace/agent-chat/test-reader-phone.mjs   (SHOTS=a folder that is there: pictures)
import { createServer } from "node:http"; import { readFileSync, writeFileSync } from "node:fs"; import { join } from "node:path";
import { check } from "../../../host/test/kit.mjs";
import { devtoolsPort, launchChrome } from "../../test-port.mjs";
const { ok, done } = check("reader-phone"), here = import.meta.dirname, J = JSON.stringify, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), SHOTS = process.env.SHOTS;
// (READER: another reader.ts, for pictures of how it was)
const built = await Bun.build({ entrypoints: [process.env.READER ?? join(here, "reader.ts")], target: "browser", format: "esm" });
if (!built.success) throw new Error(built.logs.map(String).join("\n"));
const code = await built.outputs[0].text(), css = [...readFileSync(join(here, "..", "..", "agents", "index.html"), "utf8").matchAll(/<style[^>]*>([^]*?)<\/style>/g)].map((m) => m[1]).join("\n");

// ---- a made-up chat: [what the person wrote (null: the agent began by itself), subject, reply, priority, how long in s]
const TURNS = [
  ["Please compare the two drafts of the survey and say which questions changed.", "The two drafts differ in four questions; the second asks about travel twice", "Questions 3, 7, 8 and 12 changed.", "normal", 95],
  [null, "Nightly check: all 214 pages load, two pictures on the trip page are missing", "Every page answered within a second.", "low", 41],
  ["Order the seed catalogue by planting month", "Catalogue sorted by planting month", "It's in garden/catalogue.md, January first.", "normal", 12],
  [null, "Your library books are due on Thursday; I can renew three of the five, the other two are reserved by somebody else", "Shall I renew the three?", "high", 8],
  ["What does the third figure show?", "", "Rainfall at the four stations, with the mean of ten years as a dashed line.", "normal", 20],
  [null, "Reading list shortened to twelve titles, with a sentence on why each one stays", "I left out what the course already covers.", "normal", 133],
  ["Draw the floor plan again with the door on the north side", "Floor plan redrawn: the door is on the north side now and the desk fits beside it", "The plan is in plans/room-2.svg.", "normal", 305],
  [null, "", "Backup finished: 3.1 GB in 1,208 files, nothing left out.", "low", 62],
  ["Is the museum open on Monday?", "The museum is closed on Mondays; Tuesday from 10 to 6", "Tickets can be bought at the door.", "normal", 9],
  [null, "Draft of the letter to the landlord is ready for you to read before it goes out on Friday", "I kept it to one page.", "high", 77],
];
const thread = (n) => {
  const t0 = Date.now() - n * 600_000, entries = [];
  for (let i = 0; i < n; i++) {
    const [asked, subject, reply, priority, s] = TURNS[i % TURNS.length], at = t0 + i * 600_000;
    if (asked !== null) entries.push({ kind: "user", id: `u${i}`, text: asked, time: at - 500, mode: "send" });
    entries.push({ kind: "turn", turn_id: `t${i}`, agent: "claude", started: at, finished: at + s * 1000, outcome: "completed", state: "idle", parts: [{ kind: "message", item_id: `m${i}`, text: reply }], tools: {}, attention: {}, usage: { input_tokens: 20_000, output_tokens: 900 }, ...(subject || priority !== "normal" ? { meta: { subject, priority } } : {}) });
  }
  // (read but for the last three and one far up)
  return { id: "t", title: "t", entries, reader: { v: "turns", w: t0 + (n - 3) * 600_000 - 100_000, u: [`t${1}`, `u:u${0}`] } };
};
const main = `import { mountReader, turnTime } from "/reader.js"; window.turnTime = turnTime; window.opened = 0;
  window.make = (t, part) => { window.t = t; document.querySelector("#slot").replaceChildren(); for (const e of document.querySelectorAll("#reader-list, #reader-bar, #turn-go")) e.remove();
    const draw = () => { r.paint(); window.opened = r.openId(); }, r = window.r = mountReader({ slot: document.querySelector("#slot"), thread: () => window.t, before: () => (part ? async () => {} : null), save() {}, redraw: draw }); draw(); }; window.set = 1;`;
const site = createServer((q, a) => {
  if (q.url === "/reader.js" || q.url === "/main.js") { a.setHeader("content-type", "text/javascript"); return a.end(q.url === "/main.js" ? main : code); }
  a.setHeader("content-type", "text/html; charset=utf-8");
  a.end(`<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style><style>body { margin: 0; height: 100dvh; display: block; } main { height: 100dvh; display: flex; flex-direction: column; min-width: 0; } #box { flex: none; height: 52px; border-top: 1px solid var(--line); background: var(--card); } #slot { padding: 6px 12px; flex: none; }</style></head><body class="ui-next"><main><div id="slot"></div><div id="log"></div><div id="box"></div></main><script type="module" src="/main.js"></script></body></html>`);
});
const S = `http://127.0.0.1:${await new Promise((r) => site.listen(0, "127.0.0.1", () => r(site.address().port)))}/`;
async function browser(name, flags, run) {
  const { chrome: child, profile, close } = launchChrome(`sb-reader-${name}-`, ["--headless=new", "--no-sandbox", "--disable-gpu", "--no-first-run", "--hide-scrollbars", "--remote-debugging-port=0", ...flags, "about:blank"]);
  try {
    const found = await devtoolsPort(profile, undefined, { child }), port = typeof found === "object" ? found.port : found;
    const t = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((x) => x.type === "page"), ws = new WebSocket(t.webSocketDebuggerUrl);
    await new Promise((r, no) => { ws.onopen = r; ws.onerror = no; });
    let id = 0; const wait = new Map(); ws.onmessage = (m) => { const d = JSON.parse(m.data); wait.get(d.id)?.(d); wait.delete(d.id); };
    const send = (method, params = {}) => new Promise((r) => { wait.set(++id, r); ws.send(J({ id, method, params })); });
    const ev = async (expression) => { const r = (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result; if (r.exceptionDetails) throw new Error(J(r.exceptionDetails).slice(0, 500)); return r.result.value; };
    const until = async (x) => { for (let i = 0; i < 200; i++) { if (await ev(x).catch(() => false)) return true; await sleep(25); } return false; };
    const size = (w, h, phone) => Promise.all([send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: SHOTS ? 2 : 1, mobile: phone }), send("Emulation.setTouchEmulationEnabled", { enabled: phone })]);
    const tap = async (x, y) => { await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] }); await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await sleep(60); };
    const shot = async (n) => { if (SHOTS) writeFileSync(join(SHOTS, `${n}.png`), Buffer.from((await send("Page.captureScreenshot")).result.data, "base64")); };
    const go = async (w, h, phone, n = 40, part = false) => { await size(w, h, phone); await send("Page.navigate", { url: S }); await until("window.set === 1"); await ev(`(make(${J(part ? { ...thread(n), reader: { v: "turns", w: 1 } } : thread(n))}, ${part}), 1)`); await sleep(120); };
    await send("Page.enable");
    await run({ send, ev, until, size, tap, shot, go });
    ws.close();
  } finally { await close(); }
}
const MEASURE = `(() => { const L = document.querySelector("#reader-list").getBoundingClientRect(), H = document.querySelector(".rl-head").getBoundingClientRect();
  const rows = [...document.querySelectorAll(".rl-row")].map((r) => { const b = r.getBoundingClientRect(), s = r.querySelector(".rl-start"), q = s.getBoundingClientRect(), f = r.querySelector(".rl-foot").getBoundingClientRect(), x = r.querySelector(".rl-star").getBoundingClientRect(), g = document.createRange(); g.selectNodeContents(s.lastChild); const lines = [...g.getClientRects()], dot = r.querySelector(".rl-dot");
    return { id: r.dataset.id, k: +r.dataset.k, unread: r.classList.contains("unread"), left: q.left - b.left, right: b.right - q.right, one: Math.max(...lines.map((l) => l.right)) - b.left, top: b.top, bottom: b.bottom, high: b.height, text: s.textContent, cut: s.scrollHeight > s.clientHeight + 1, under: q.bottom <= f.top + 1, lines: Math.round((f.top - q.top) / parseFloat(getComputedStyle(s).lineHeight)), line: parseFloat(getComputedStyle(s).lineHeight) / parseFloat(getComputedStyle(s).fontSize), foot: f.bottom <= b.bottom, star: [x.width, x.height], dot: dot && [dot.getBoundingClientRect().width, getComputedStyle(dot).backgroundColor], bold: +getComputedStyle(s).fontWeight, words: r.innerText }; });
  return { rows, list: [L.top, L.bottom, L.width], head: [H.height, document.querySelector(".rl-head").scrollWidth - document.querySelector(".rl-head").clientWidth], over: document.documentElement.scrollWidth - innerWidth, body: document.querySelector("#box").getBoundingClientRect().top }; })()`;
const seen = (m) => m.rows.filter((r) => r.top >= m.list[0] + m.head[0] - 1 && r.bottom <= m.list[1] + 1);

try {
  for (const [name, flags, widths] of [["plain", [], [320, 375, 390, 430]], ["large", ["--blink-settings=minimumFontSize=21"], [320, 390]]]) await browser(name, flags, async (B) => {
    for (const w of widths) {
      const n = `${w}${name === "large" ? "-large" : ""}`;
      await B.go(w, 690, true); await B.shot(`list-${n}`);
      if (SHOTS) { await B.ev(`(document.documentElement.style.colorScheme = "dark", document.documentElement.dataset.theme = "dark", 1)`); await sleep(80); await B.shot(`list-${n}-dark`); await B.ev(`(document.documentElement.style.colorScheme = "light", document.documentElement.dataset.theme = "light", 1)`); await sleep(80); }
      if (process.env.READER) continue;
      let m = await B.ev(MEASURE);
      ok(m.rows.length > 5 && m.rows.every((r) => r.left <= 13 && r.right <= 13) && m.rows.some((r) => r.one > w * 0.85), `RP-wide-${n}: a subject begins at the left edge and has the row's whole width`, m.rows.slice(0, 3));
      ok(m.rows.every((r) => r.under && r.foot && r.line >= 1.3) && new Set(m.rows.map((r) => r.high)).size === 1, `RP-row-${n}: the lines have their height, the small one is under them, in the row`, m.rows.slice(0, 3));
      ok(!m.rows.some((r) => /The agent|On its own|tokens/.test(r.words)) && m.rows.some((r) => /You · /.test(r.words)), `RP-words-${n}: only what's different is said`, m.rows.map((r) => r.words).slice(0, 5));
      const un = m.rows.filter((r) => r.unread), rd = m.rows.filter((r) => !r.unread);
      ok(un.length === 3 && un.every((r) => r.dot?.[0] >= 7 && r.dot[1] !== "rgba(0, 0, 0, 0)" && r.bold >= 600) && rd.length && rd.every((r) => !r.dot && r.bold < 600), `RP-unread-${n}: an unread one has a dot and bold words, in the words' own place`, [un.length, un[0], rd[0]]);
      ok(m.rows.every((r) => r.star[0] >= 44 && r.star[1] >= 44), `RP-star-${n}: the star is 44 by 44`, m.rows[0].star);
      ok(m.head[0] <= (name === "large" ? 70 : 52) && m.head[1] <= 0 && m.over <= 0, `RP-head-${n}: one row of controls, nothing wider than the window`, [m.head, m.over]);
      if (name === "large") ok(m.rows.every((r) => r.lines === 3), `RP-three-${n}: large type: three lines for the subject`, m.rows[0]);
      await B.ev(`(document.querySelector(".rl-hi").click(), 1)`); await sleep(80); const h = await B.ev(`(() => { const r = (q) => document.querySelector(q).getBoundingClientRect(); return [document.querySelector(".rl-menu").textContent, r(".rl-menu").right <= innerWidth, r(".rl-unread").right <= r(".rl-menu").left, document.querySelector(".rl-head").scrollWidth <= innerWidth]; })()`);
      ok(h[0] === "High ⋯" && h[1] && h[2] && h[3], `RP-head-high-${n}: High only: its button says so, all in the window`, h); await B.shot(`high-${n}`); await B.ev(`(document.querySelector(".rl-hi").click(), 1)`); await sleep(80); m = await B.ev(MEASURE);
      const last = m.rows.at(-1); ok(last.k === 39 && last.bottom <= m.list[1] + 1 && m.list[1] <= m.body + 1, `RP-end-${n}: the newest one stands whole above the box below`, [last, m.list, m.body]);
      await B.ev(`(document.querySelector("#reader-list").scrollTop = 0, 1)`); await sleep(80); m = await B.ev(MEASURE);
      const first = m.rows[0]; ok(first.k === 0 && first.top >= m.list[0] + m.head[0] - 1, `RP-start-${n}: …and the first one under the head`, [first, m.list, m.head]); await B.shot(`list-top-${n}`);
      // (the star's corners, then the subject)
      const r = seen(m)[2], sel = (x) => `document.querySelector('.rl-row[data-id="${r.id}"] ${x}')`, edge = await B.ev(`(() => { const q = ${sel(".rl-star")}.getBoundingClientRect(); return [[q.left + 2, q.top + 2], [q.right - 2, q.bottom - 2]]; })()`), on = [];
      for (const [x, y] of edge) { await B.tap(x, y); on.push(await B.ev(`[${sel(".rl-star")}?.textContent, window.opened]`)); }
      ok(on[0][0] === "★" && on[1][0] === "☆" && !on[0][1] && !on[1][1], `RP-star-tap-${n}: pressed at its very corners it's starred and not, and the turn isn't opened`, on);
      await B.tap(w - 30, r.top + 12); ok((await B.ev("window.opened")) === r.id, `RP-open-${n}: pressed on the subject, at its end too: the turn opens`, await B.ev("window.opened"));
    }
    // ---- only the latest turns are here, and all are unread: the longest words the head has. Its menu stays whole, and opens
    for (const w of [320, 375, 390, 430]) for (const high of [false, true]) {
      await B.go(w, 690, true, 40, true); if (high) await B.ev(`(document.querySelector(".rl-hi").click(), 1)`); await sleep(80);
      const b = await B.ev(`(() => { const r = document.querySelector(".rl-menu").getBoundingClientRect(), u = document.querySelector(".rl-unread"), q = u.getBoundingClientRect(); return [r.left, r.right, r.width, r.top + r.height / 2, q.right, q.width, u.textContent]; })()`);
      if (w === 320) await B.shot(`latest-${w}-${name}${high ? "-high" : ""}`);
      await B.tap((b[0] + b[1]) / 2, b[3]); const open = await B.ev(`document.querySelector(".rl-rest").checkVisibility()`);
      ok(b[0] >= b[4] && b[1] <= w && b[2] >= 44 && b[5] >= 60 && /40 unread|8 unread/.test(b[6]) && open, `RP-latest-${w}-${name}${high ? "-high" : ""}: with the longest words beside it the menu is whole in the window, and opens`, [b, open]);
    }
    if (name !== "plain" || process.env.READER) return;
    // ---- the menu
    await B.go(390, 690, true); const mid = (q) => B.ev(`(() => { const r = document.querySelector(${J(q)}).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2, r.width, r.height]; })()`), open = () => B.ev(`document.querySelector(".rl-rest").checkVisibility()`);
    const no = await open(); let [x, y, bw, bh] = await mid(".rl-menu"); await B.tap(x, y); const yes = await open(), all = await B.ev(`[...document.querySelectorAll(".rl-rest > *")].map((e) => [e.textContent.trim(), e.getBoundingClientRect().height, e.getBoundingClientRect().right <= innerWidth])`); await B.shot("menu-390");
    ok(!no && yes && bw >= 44 && bh >= 44 && all.length === 3 && all.every(([, h, i]) => h >= 44 && i), "RP-menu: the rest of the controls is in its menu, each finger-high", { no, yes, all });
    await B.tap(60, 400); ok(!(await open()) && !(await B.ev("window.opened")), "RP-menu-away: a press beside it shuts it, and opens no turn");
    await B.tap(x, y); [x, y] = await mid(".rl-high"); await B.tap(x, y); await sleep(80); const hi = await B.ev(`[document.querySelectorAll(".rl-row").length, document.querySelector(".rl-menu").textContent]`);
    ok(hi[0] === 8 && /^High/.test(hi[1]) && !(await open()), "RP-menu-high: High only: those alone, and its button says so", hi);
    // ---- the keyboard comes and goes: the newest one stays whole above the box below; further up, the row at the top stays
    await B.go(390, 690, true); const ends = async () => { const m = await B.ev(MEASURE), l = m.rows.at(-1); return l.k === 39 && l.bottom <= m.list[1] + 1 && l.top >= m.list[0] + m.head[0] - 1; }, k0 = await ends(); await B.size(390, 330, true); await sleep(250); const k1 = await ends(); await B.shot("keyboard-390"); await B.size(390, 690, true); await sleep(250); const k2 = await ends();
    await B.ev(`(document.querySelector("#reader-list").scrollTop = 800, 1)`); await sleep(80); await B.size(390, 330, true); await sleep(250); const up = await B.ev(`document.querySelector("#reader-list").scrollTop`);
    ok(k0 && k1 && k2 && up === 800, "RP-keyboard: the keyboard comes and goes: the newest one stands whole above the box; further up, nothing moves", [k0, k1, k2, up]);
    // ---- drawn while something else stood in its place, then in sight
    await B.go(390, 690, true); await B.ev(`(document.querySelector("main").style.display = "none", make(${J(thread(40))}), 1)`); await sleep(80); await B.ev(`(document.querySelector("main").style.display = "", 1)`); await sleep(250);
    const late = await B.ev(MEASURE); ok(late.rows.at(-1)?.k === 39 && late.rows.every((r) => r.high > 70 && r.under) && await ends(), "RP-late: drawn out of sight, then shown: its rows have their height, at the newest one", late.rows.at(-1));
    // ---- turned on its side and back: the row at the top stays
    await B.go(390, 690, true); await B.ev(`(document.querySelector("#reader-list").scrollTop = 800, 1)`); await sleep(80); const top = async () => { const k = await B.ev(`(() => { const h = document.querySelector(".rl-head").getBoundingClientRect().bottom; return +[...document.querySelectorAll(".rl-row")].find((r) => r.getBoundingClientRect().bottom > h + 4).dataset.k; })()`); return k; };
    const a = await top(); await B.size(844, 390, true); await sleep(250); const b = await top(), other = await B.ev(`!!document.querySelector(".rl-main") && document.querySelector(".rl-row").offsetHeight`); await B.size(390, 690, true); await sleep(250); const c = await top();
    ok(Math.abs(a - b) <= 1 && Math.abs(a - c) <= 1 && other === 56, "RP-turned: the window turned and back: the list stands where it stood", [a, b, c, other]);
  });
  await browser("desk", [], async (B) => {
    // ---- an open turn is called by its time, and that stays as earlier turns are loaded; neither it nor the list has a number of a turn or of turns
    for (const [w, phone] of [[1280, false], [390, true]]) {
      const t40 = thread(40), all = { ...t40, reader: { ...t40.reader, u: [] } }, part = { ...all, entries: all.entries.filter((e) => +(e.id ?? e.turn_id).slice(1) >= 28) }, at = all.entries.find((e) => e.id === "u34").time;
      await B.go(w, 800, phone, 12, true); await B.ev(`(make(${J(part)}, true), 1)`); await sleep(150);
      const head = () => B.ev(`document.querySelector(".rl-head").textContent.replace("Open chats in Turns", "") + "|" + document.querySelector(".rl-before").innerText.replace(/\\s+/g, " ").trim()`), h0 = await head(); await B.shot(`times-list-${w}`);
      await B.ev(`(document.querySelector('.rl-row[data-id="u:u34"]').click(), 1)`); await sleep(100);
      const bar = () => B.ev(`(() => { const b = document.querySelector("#reader-bar"); return { shown: !b.hidden, said: b.querySelector(".rb-pos").textContent, all: b.innerText.replace(/\\s+/g, " "), turn: b.dataset.turn }; })()`), b0 = await bar(), want = await B.ev(`turnTime(${at})`); await B.shot(`times-open-${w}`);
      await B.ev(`(window.t = { ...${J(all)}, reader: window.t.reader }, r.paint(), 1)`); await sleep(100); const b1 = await bar();
      ok(b0.shown && b0.said === want && /\d:\d\d\s[AP]M$/.test(want) && b0.turn === "u:u34" && J(b0) === J(b1), `RP-time-${w}: an open turn's bar says when it was, the same once earlier turns are loaded`, { b0, b1, want });
      ok(!/\d+ turns?\b|[Ll]atest/.test(h0) && h0.endsWith("|Load earlier turns Load all"), `RP-time-list-${w}: the list doesn't count what is loaded; its button loads earlier turns`, h0);
    }
    const times = await B.ev(`(() => { const now = new Date(2027, 0, 2, 0, 20).getTime(), t = (...a) => turnTime(new Date(...a).getTime(), now).replace(/\\s/g, " "); return [t(2027, 0, 2, 0, 5), t(2027, 0, 1, 15, 10), t(2026, 11, 31, 22, 52), t(2026, 11, 30, 9, 1), turnTime(0, now)]; })()`);
    ok(J(times) === J(["12:05 AM", "Yesterday 3:10 PM", "Dec 31, 2026, 10:52 PM", "Dec 30, 2026, 9:01 AM", ""]), "RP-time-words: today's by the clock, yesterday's as such, an older one with its day, another year's with the year", times);
    for (const w of [1280, 700]) {
      await B.go(w, 800, false); await B.shot(`list-${w}`); if (process.env.READER) continue;
      const d = await B.ev(`(() => { const r = [...document.querySelectorAll(".rl-row")].at(-1), h = document.querySelector(".rl-head"); return { high: r.offsetHeight, parts: [...r.children].map((e) => e.className.split(" ")[0]).join(), menu: document.querySelector(".rl-menu").checkVisibility(), all: [".rl-allread", ".rl-high", ".rl-dflt"].every((q) => h.querySelector(q).checkVisibility()), cut: [...document.querySelectorAll(".rl-start")].filter((e) => e.scrollWidth > e.clientWidth).length }; })()`);
      ok(d.high === 56 && d.parts === "rl-dot,rl-main,rl-meta,rl-star" && !d.menu && d.all && (w < 1200 || !d.cut), `RP-computer-${w}: a computer's list: its rows and controls, nothing before the subject but the mark of an unread one${w > 1200 ? ", no subject cut off" : ""}`, d);
    }
  });
} catch (e) { ok(false, `it ran to its end: ${String(e?.stack ?? e).slice(0, 900)}`); }
site.close(); site.closeAllConnections?.();
done();
