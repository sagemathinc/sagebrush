// ci: web-hosts.1 order=75 runner=bun chrome
// The chat list on a phone, with 41 chats of one project on two computers: each agent's whole @name, at least 8 rows at
// once, each 44 px to a finger, and none that moves as an agent begins or ends; the list nearly as wide as the phone, the
// files folded till they're opened. Beside a mouse, in a list made narrow, the @name is the last to be cut.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-phone-list.mjs
//   SHOTS=<a folder that is there>: pictures (ONLY_SHOTS=1: nothing else)
import { MOUSE, rig, sleep } from "./projects-kit.mjs";

const WORK = ["next: the repair of what a draft keeps, then the release", "new: reading the changes to the relay and its tests", "tests of everything that runs on a rented machine", "notes on the board's own page, and what is left of it"];
await rig("agents-phone-list", async (K) => {
  const { ok, P, H1, H2, origin } = K, js = JSON.stringify, only = !!process.env.ONLY_SHOTS;
  await K.pair(H1); await K.pair(H2); await K.open();
  const S = await K.project("Sagebrush"), long = "the-agent-with-the-longest-name-there-is", all = [];
  const add = (H, title, handle) => { const id = K.chat(H, title); H.messages.setAgent(id, { ...(handle ? { handle } : {}), tags: [S] }); all.push(id); return id; };
  for (let i = 1; i <= 24; i++) add(H2, WORK[i % WORK.length], `claude-${i}`);
  for (const [i, name] of ["agents-ui", "fleet", "queue", "hands", "reader", "runs", "host", "board", "docs", "latex", "plots", "sync", "phone", "shares", "search"].entries()) add(H1, WORK[i % WORK.length], name);
  add(H1, "The one with a long name, and a title that is long as well", long);
  const same = add(H1, "claude", "claude");
  ok(all.length === 41 && long.length === 40, "41 chats, one with the longest name there may be");
  const open = async (w, h) => {
    await K.size(w, h, true); await P.send("Emulation.setTouchEmulationEnabled", { enabled: true });
    await P.navigate(`${origin}/agents/?chat=${all[3]}&n=${Math.random()}`);
    await P.until(`document.querySelectorAll("#threads .trow .thread[data-thread]").length >= 41 && document.querySelectorAll("#threads .tplace").length >= 40`, 30_000);
    await P.ev(`(document.body.classList.contains("nav-open") || document.querySelector("#menu").click(), true)`); await sleep(500);
  };
  /** What the list is: its rows, which of them are in sight whole, and of each name whether it's whole. */
  const LOOK = `(() => {
    const side = document.querySelector("nav.side"), nav = side.getBoundingClientRect(), box = (e) => { const r = e.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }; };
    const inside = (e) => { const g = document.createRange(); g.selectNodeContents(e); const a = e.closest(".thread").getBoundingClientRect(); const c = e.getBoundingClientRect(); return c.width > 20 && c.height > 10 && e.scrollWidth <= e.clientWidth + 1 && [...g.getClientRects()].every((r) => r.left >= c.left - 1 && r.right <= c.right + 1 && r.top >= a.top && r.bottom <= a.bottom); };
    const rows = [...document.querySelectorAll("#threads .trow")], seen = (r) => { const b = r.getBoundingClientRect(), x = b.left + 14; return r.contains(document.elementFromPoint(x, b.top + 2)) && r.contains(document.elementFromPoint(x, b.bottom - 2)); };
    return { nav: Math.round(nav.width), left: Math.round(innerWidth - nav.right), over: rows.filter((r) => r.scrollWidth > r.clientWidth + 1 || r.getBoundingClientRect().right > nav.right).length,
      cut: rows.flatMap((r) => { const t = r.querySelector(".tas"); return t && !inside(t) ? [t.textContent] : []; }), names: rows.filter((r) => r.querySelector(".tas")).length,
      seen: rows.filter(seen).length, low: rows.filter((r) => r.getBoundingClientRect().height < 44 || r.querySelector(".thread-more").getBoundingClientRect().height < 40).length, tops: rows.map((r) => [r.querySelector(".thread").dataset.thread, Math.round(r.offsetTop), Math.round(r.offsetHeight)]),
      out: [...side.querySelectorAll("button, a")].filter((b) => b.checkVisibility({ visibilityProperty: true }) && b.getClientRects().length && (b.getBoundingClientRect().right > nav.right + 1 || b.getBoundingClientRect().left < nav.left)).map((b) => b.id || b.className),
      places: [...document.querySelectorAll("#side-places > button")].filter((b) => b.checkVisibility()).map(box), files: document.querySelector("#side-files").classList.contains("open"), said: document.querySelector("#side-files .sec-h").getAttribute("aria-expanded") };
  })()`;
  for (const [w, h] of [[360, 710], [390, 715], [402, 711]]) for (const dark of [false, true]) {
    await K.dark(dark); await open(w, h); await K.shot(`phone-list-${w}${dark ? "-dark" : ""}`);
    if (only) continue;
    const a = await P.ev(LOOK);
    ok(a.names >= 40 && !a.cut.length && !a.over, `PL-names-${w}${dark ? "-dark" : ""}: every @name is whole, and no row is wider than the list`, [a.names, a.cut, a.over]);
    ok(a.seen >= 8 && !a.low, `PL-rows-${w}${dark ? "-dark" : ""}: at least 8 rows at once, each 44 px high`, [a.seen, a.low]);
    ok(a.left >= 40 && a.left <= 48, `PL-wide-${w}${dark ? "-dark" : ""}: as wide as the phone but for a strip to press`, [a.nav, a.left]);
    ok(a.places.length === 3 && new Set(a.places.map((b) => b.y)).size === 1 && a.places.every((b) => b.h >= 40 && b.w >= 44), `PL-places-${w}${dark ? "-dark" : ""}: the board, the memory and the bookmarks in one line`, a.places);
    ok(!a.files && a.said === "false", `PL-files-${w}${dark ? "-dark" : ""}: the files are folded`, [a.files, a.said]);
  }
  await K.dark(false);
  // (letters made larger, as Safari does it: the same phone, fewer px)
  for (const [w, h] of [[320, 568], [268, 474], [223, 395]]) {
    await open(w, h); await K.shot(`phone-list-${w}`);
    if (only) continue;
    const a = await P.ev(LOOK);
    ok(a.names >= 40 && !a.cut.length && !a.over && !a.low && a.left >= 40 && !a.out.length, `PL-small-${w}: in a window of ${w} px every @name is whole too, and nothing runs out of the list`, [a.out, a.names, a.cut, a.over, a.low, a.left]);
  }
  if (only) return;
  // (another font's letters, wider than this computer's: the same, whichever fonts are installed)
  const LETTERS = `(document.head.append(Object.assign(document.createElement("style"), { textContent: "nav.side * { letter-spacing: .2em !important; }" })), true)`, wide = [];
  for (const [w, h] of [[402, 711], [390, 715], [320, 568], [268, 474], [223, 395]]) { await open(w, h); await P.ev(LETTERS); await sleep(200); const a = await P.ev(LOOK); if (a.names < 40 || a.cut.length || a.over || a.low || a.out.length) wide.push([w, a.names, a.cut, a.over, a.low, a.out]); }
  ok(!wide.length, "PL-letters: with wider letters too every @name is whole on a phone, and nothing runs out of the list", wide);
  await open(402, 711);
  const bare = await P.ev(`(() => { const r = document.querySelector('${K.row(same)}'); return [r.querySelector(".tas")?.textContent ?? "", r.querySelector(".tname").textContent, r.getBoundingClientRect().height]; })()`);
  ok(bare[0] === "" && bare[1] === "claude" && bare[2] >= 44, "PL-title: one whose title is its name says it once, in a row as high as the others", bare);
  // ---- an agent begins, and ends: its dot comes and goes, and no row moves
  const was = await P.ev(LOOK), runs = all[20], dot = `!!document.querySelector('${K.row(runs)} .dot')`;
  H2.chats.send(runs, { id: "said-1", text: "slower hello" });
  H1.chats.send(all[39], { id: "said-2", text: "slower hello" }); H1.chats.send(all[24], { id: "said-3", text: "do:limit" }); H1.chats.send(all[25], { id: "said-4", text: "do:filter" });
  const began = await K.seen(dot); await sleep(600); const now = await P.ev(LOOK), ended = await K.seen(`!(${dot})`, 20_000);
  await sleep(500);
  const then = await P.ev(LOOK), first = `document.querySelector("#threads .trow .thread").dataset.thread`;
  ok(began && ended && js(was.tops) === js(now.tops) && js(now.tops) === js(then.tops), "PL-still: no row is higher, or elsewhere, as an agent begins or ends while the list is open", [began, ended]);
  for (const w of [360, 390]) for (const dark of [false, true]) {
    await K.dark(dark); await K.size(w, 710, true); await sleep(300);
    await P.ev(`(document.querySelector('${K.row(all[39])}').scrollIntoView({ block: "center" }), true)`); await K.shot(`phone-list-signs-${w}${dark ? "-dark" : ""}`);
    const a = await P.ev(LOOK), signs = await P.ev(`[...document.querySelectorAll("#threads :is(.tnew, .tstop, .tagain, .tstopped)")].length`);
    ok(a.names >= 40 && !a.cut.length && !a.over && !a.low && signs >= 3, `PL-signs-${w}${dark ? "-dark" : ""}: beside what a turn's end puts on a row, every @name is whole`, [a.cut, a.over, a.low, signs]);
  }
  await K.dark(false); await K.size(402, 711, true);
  // ---- each sign that may come to a row, put on it as sidebar.ts does: the @name stays whole, and where it is, and the row as high
  const SIGN = (id, cls, text, front) => `(() => { const r = document.querySelector('${K.row(id)}'), t = r.querySelector(".tas"), g = document.createRange(), had = r.querySelector(".tplace"), at = () => { g.selectNodeContents(t); const a = g.getBoundingClientRect(), b = r.getBoundingClientRect(); return [a.width > 20, ...[a.left - b.left, a.top - b.top, a.width, a.height, b.height].map(Math.round)].join(); };
    const before = at(), e = Object.assign(document.createElement(${front} ? "span" : "small"), { className: ${js(cls)}, textContent: ${js(text)} });
    if (${front}) r.prepend(e); else { had?.remove(); r.querySelector(".tend").before(e); }
    const after = at(); e.remove(); if (had && !had.isConnected) r.querySelector(".tend").before(had); return [before, after]; })()`;
  const moved = [];
  for (const w of [223, 268, 320, 360, 390, 402]) { await K.size(w, 710, true); await sleep(200); for (const id of [all[4], all[24], all[39]]) for (const [cls, text, front] of [["twait", "?", 1], ["twait tstop", "!", 1], ["tplace tagain", "goes on at 12:30 PM", 0], ["tplace tstopped", "stopped by its limit", 0]]) { const [b, a] = await P.ev(SIGN(id, cls, text, front)); if (a !== b || !a.startsWith("true")) moved.push([w, cls, b, a]); } }
  ok(!moved.length, "PL-marks: a question, a stop or when it goes on: the @name is whole and where it was, the row as high", moved);
  await K.size(402, 711, true);
  await P.ev(`(document.querySelector("#sidetoggle").click(), true)`);
  ok(await K.seen(`${js([runs, all[39]])}.includes(${first})`), "PL-order: once it's shut, the latest is at the top again");
  // ---- a question and a stop on one row, as sidebar.ts puts them: the ? alone, the stop in words, and nothing moves
  const both = [];
  for (const w of [223, 320, 402]) {
    await K.size(w, 711, true); await sleep(200);
    both.push(await P.ev(`(() => { const r = document.querySelector('${K.row(all[4])}'), t = r.querySelector(".tas"), had = r.querySelector(".tplace"), g = document.createRange(), at = () => { g.selectNodeContents(t); const a = g.getBoundingClientRect(), b = r.getBoundingClientRect(); return [a.left - b.left, a.top - b.top, a.width, a.height, b.height].map(Math.round).join(); };
      const make = (tag, className, textContent) => Object.assign(document.createElement(tag), { className, textContent }), was = at(), ask = make("span", "twait", "?"), stop = make("span", "twait tstop", "!"), said = make("small", "tplace tstopped", "stopped by its limit");
      r.prepend(ask); r.prepend(stop); had?.remove(); r.querySelector(".tend").before(said);
      const out = [ask.getClientRects().length, stop.getClientRects().length, said.getBoundingClientRect().width > 20, was === at()]; for (const e of [ask, stop, said]) e.remove(); if (had) r.querySelector(".tend").before(had); return out; })()`));
  }
  ok(both.every((b) => b.join() === "1,0,true,true"), "PL-both: a question and a stop on one row: the question's sign alone, the stop in words, the @name where it was", both);
  await K.size(402, 711, true);
  // ---- an agent asks: who (the chat's title, cut short, and the whole @name), before what may be cut; the arrow whole
  await H2.tools.call(all[11], "ask_person", { questions: [{ question: "Which branch should this go to?" }] });
  await open(402, 711); await K.seen(`!!document.querySelector("#threads .asks-row")`);
  const asks = await P.ev(`(() => { const s = document.querySelector("#threads .asks-row small"), c = document.querySelector("#threads .asks-h .tcaret"), g = document.createRange(); g.selectNodeContents(c); const left = Math.round(g.getBoundingClientRect().left - document.querySelector("#threads").getBoundingClientRect().left), w = s.querySelector(".asks-who").getBoundingClientRect(); return [s.textContent, left, w.width > 20 && w.right <= s.getBoundingClientRect().right + 1]; })()`);
  await P.ev(`(document.querySelector("#threads .asks-row").scrollIntoView({ block: "center" }), true)`); await K.shot("phone-list-asks");
  ok(/^[^·(]+ \(@claude-12\) · big-server · /.test(asks[0]) && asks[1] >= 0 && asks[2], "PL-asks: what waits says who asks first, its @name whole and in sight, and its arrow is whole", asks);
  // ---- found by its @name: the one called just that first, its name whole
  const find = async (words) => { await P.ev(`(() => { const i = document.querySelector(".sb-cs input"); i.value = ${js(words)}; i.dispatchEvent(new Event("input")); return true; })()`); await sleep(1200); return P.ev(`[...document.querySelectorAll(".sb-cs-group")].map((g) => { const b = g.querySelector(".sb-cs-ghead b"), h = g.querySelector(".sb-cs-ghead").getBoundingClientRect(), r = b?.getBoundingClientRect(); return [g.dataset.chat, b?.textContent ?? "", !!r && b.scrollWidth <= b.clientWidth + 1 && r.right <= h.right && r.width > 20]; })`); };
  await P.ev(`(document.querySelector(".sb-cs-btn").click(), true)`);
  const one = await find("claude-1"); await K.shot("phone-list-search");
  ok(one[0]?.[0] === all[0] && one.slice(1, 11).map((x) => x[1]).join() === Array.from({ length: 10 }, (_, i) => `@claude-${10 + i}`).join() && one.slice(0, 11).every((x) => x[2]), "PL-find: by its @name, the one called just that first, then those that begin so, each name whole", one.slice(0, 12));
  const far = await find("@the-agent"), none = await find("@nobody-here");
  ok(far.length === 1 && far[0][0] === all[39] && far[0][2] && !none.length, "PL-find-at: with its @ too, the longest name whole, and none that isn't there", [far, none]);
  await find("@claude-22"); await P.ev(`(document.querySelector(".sb-cs-hit").click(), true)`);
  ok(await K.seen(`document.querySelector("#threads .thread.on")?.dataset.thread === ${js(all[21])}`), "PL-find-open: pressed, its chat is shown");
  // ---- a strip beside the list shuts it; the files stay as the person leaves them
  await P.ev(`(document.querySelector("#side-files .sec-h").click(), true)`); await open(402, 711);
  const opened = await P.ev(LOOK); await K.shot("phone-list-files");
  ok(opened.files && !opened.cut.length, "PL-files-open: opened by the person, they're open the next time too", opened.files);
  await P.ev(`(document.querySelector("#side-files .sec-h").click(), true)`); await open(402, 711);
  ok(!(await P.ev(LOOK)).files, "PL-files-shut: and folded again, folded");
  for (const type of ["mousePressed", "mouseReleased"]) await K.mouse(type, { x: 385, y: 400 });
  ok(await K.seen(`!document.body.classList.contains("nav-open")`), "PL-strip: a press on the strip shuts the list");
  // ---- beside a mouse: as it was, one line; in a narrow list the title and the place give way before the name
  await P.send("Emulation.setTouchEmulationEnabled", { enabled: false });
  await P.ev(`(localStorage.removeItem("sb-side-side-files"), localStorage.setItem("sagebrush-files-width", "272"), true)`);
  await K.size(1280, 900); await P.navigate(`${origin}/agents/?chat=${all[3]}&n=${Math.random()}`);
  await P.until(`document.querySelectorAll("#threads .tplace").length >= 40`, 30_000); await sleep(500); await K.shot("phone-list-wide");
  const DESK = `(() => { const l = [...document.querySelectorAll("#threads .tas")].filter((e) => /^@claude-\\d/.test(e.textContent)); return { n: l.length, cut: l.filter((e) => e.scrollWidth > e.clientWidth).length, high: Math.max(...[...document.querySelectorAll("#threads .trow")].map((r) => r.offsetHeight)), files: document.querySelector("#side-files").classList.contains("open") }; })()`;
  const d = await P.ev(DESK);
  ok(d.n === 24 && !d.cut && d.high < 44 && d.files, "PL-mouse: beside a mouse each is one line with its whole name, and the files are open", d);
  // (how much narrower a name is than its text, in fractions of a px: any at all can end it in "…")
  const SHORT = `Math.max(...[...document.querySelectorAll("#threads .tas")].filter((e) => /^@claude-\\d/.test(e.textContent)).map((e) => { const g = document.createRange(); g.selectNodeContents(e); return g.getBoundingClientRect().width - e.getBoundingClientRect().width; }))`;
  await P.ev(LETTERS); const wider = [];
  for (const w of [901, 1280]) { await K.size(w, 900); await sleep(300); const x = await P.ev(DESK), l = await P.ev(LOOK), short = await P.ev(SHORT); if (x.n !== 24 || x.cut || short > .005 || x.high >= 44 || l.out.length) wider.push([w, x, short, l.out]); }
  ok(!wider.length, "PL-letters-mouse: …and beside a mouse", wider);
  await P.ev(`(document.head.lastElementChild.remove(), true)`);
  // (when it goes on: whole there, as it was)
  const when = await P.ev(`(() => { const r = document.querySelector('${K.row(all[4])}'), e = Object.assign(document.createElement("small"), { className: "tplace tagain", textContent: "goes on at 12:30 PM" }); r.querySelector(".tplace").remove(); r.querySelector(".tend").before(e); return [e.scrollWidth, e.clientWidth]; })()`);
  ok(when[1] > 60 && when[0] <= when[1], "PL-when: when an agent goes on by itself isn't cut beside a mouse", when);
}, MOUSE);
