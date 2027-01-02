// ci: web-hosts.1 order=77 runner=bun chrome
// What counts as read (../workspace/agent-chat/reader.ts), in headless Chrome: a turn whose end was on
// the screen, in the chat as in its Turns view, is read for good, after a reload and in another tab; one that ended while
// the person was further up, or away, stays unread till they come to its end; a running one isn't unread. In a chat of
// this browser and in one on a host. (The model apart from the page: agent-chat/test-reader.mjs.)
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-turns-read.mjs
//   SHOTS=<a folder that is there>: pictures of the chat's header, light and dark
import { rig, sleep, until } from "./projects-kit.mjs";

await rig("agents-turns-read", async (K) => {
  const { ok, P, B, H1, origin } = K;
  await P.send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await K.size(1400, 900);
  const BADGE = `(() => { const b = document.querySelector(".rd-toggle .rd-n"); return !b ? null : b.hidden ? 0 : parseInt(b.textContent); })()`;
  /** What the Turns button counts in a tab, once it's `n` (or as it is after a while); `stays`: it still is a moment later. */
  const counts = async (n, T = P, ms = 6000) => { try { await T.until(`${BADGE} === ${n}`, ms); } catch {} return T.ev(BADGE); };
  const stays = async (T = P) => { await sleep(700); return T.ev(BADGE); };
  const log = (f, T = P) => T.ev(`(() => { const L = document.querySelector("#log"); L.dispatchEvent(new WheelEvent("wheel")); ${f}; return true; })()`), top = `L.scrollTop = 0`, end = `L.scrollTop = L.scrollHeight`;
  const click = (sel, T = P) => T.ev(`(document.querySelector(${JSON.stringify(sel)}).click(), true)`), view = (v, T = P) => click(`.rd-toggle [data-view=${v}]`, T);
  const shown = (id, turns, T = P) => T.until(`document.querySelectorAll("#log .turn").length >= ${turns} && document.querySelector("#threads .thread.on")?.dataset.thread === ${JSON.stringify(id)}`, 20_000);
  /** the person looks elsewhere (their window is behind another), and comes back */
  const away = (on, T = P) => T.ev(`(document.hasFocus = ${on ? "() => false" : "Document.prototype.hasFocus"}, window.dispatchEvent(new Event(${on ? `"blur"` : `"focus"`})), true)`);

  // ---- this browser's own chats, kept from before: read up to `w`
  const at = Date.now() - 600_000, lines = (n, w) => Array.from({ length: n }, (_, i) => `${w} line ${i + 1}`).join("\n\n");
  const user = (id, text, t) => ({ kind: "user", id, text, mode: "sent", time: at + t }), turn = (id, text, t) => ({ kind: "turn", turn_id: id, state: "completed", outcome: "completed", parts: [{ kind: "message", id: `m${id}`, revision: 1, text, truncated: false }], tools: {}, attention: {}, started: at + t, finished: at + t + 5 });
  const chat = (id, title, entries, reader) => ({ id, title, named: true, applied_seq: 0, artifacts: [], entries, ...(reader ? { reader } : {}) }), READ = { v: "log", w: at + 1000 };
  const CHATS = [
    chat("short", "Two short ones", [user("a1", "begin", 0), turn("b1", lines(60, "old"), 10), user("a2", "one", 50_000), turn("b2", "first", 50_010), user("a3", "two", 60_000), turn("b3", "second", 60_010)], READ),
    chat("long", "Two long ones", [user("c1", "one", 50_000), turn("d1", lines(120, "long"), 50_010), user("c2", "two", 60_000), turn("d2", lines(120, "longer"), 60_010)], READ),
    chat("never", "Never in Turns", [user("e1", "one", 50_000), turn("f1", "fine", 50_010)]),
  ];
  await P.send("Page.navigate", { url: `${origin}/agents/no-such-page` });
  await P.until(`location.pathname === "/agents/no-such-page" && document.readyState === "complete"`);
  await P.ev(`(localStorage.setItem("sb-ui", "next"), localStorage.setItem("sb-hosts-preview", "1"), localStorage.setItem("sagebrush-agents-preview-v1", ${JSON.stringify(JSON.stringify({ current: "short", threads: CHATS }))}), true)`);
  const open = async (id, turns, T = P) => { await T.navigate(`${origin}/agents/?chat=${id}&n=${Math.random()}`); await shown(id, turns, T); };
  await open("short", 3);
  ok((await counts(0)) === 0, "TR-seen: two turns that ended a while ago, both on the screen in the chat: none is counted unread", await P.ev(BADGE));
  await sleep(800);
  await away(true); await open("long", 2); // (looked at below)
  await P.ev(`(document.hasFocus = () => false, true)`);
  await P.ev(`(document.querySelector('#threads .thread[data-thread="short"]').click(), true)`); await shown("short", 3); await view("turns");
  await P.until(`document.querySelectorAll("#reader-list .rl-row").length === 3`);
  ok((await P.ev(`document.querySelectorAll("#reader-list .rl-row.unread").length`)) === 0, "TR-both-views: loaded again: read in the Turns view too");
  await view("log");

  await open("long", 2);
  const bottom = await counts(1);
  ok(bottom === 1 && (await stays()) === 1, "TR-end-enough: a turn longer than the screen is read by its end; the one above it, whose end wasn't seen, isn't", bottom);
  await log(top);
  ok((await stays()) === 1, "TR-start-not: …nor by its beginning");
  /** the first turn's last line of words, put `y` pixels under the log's top (or, below 0, over its bottom) */
  const put = (y) => log(`const p = [...document.querySelectorAll("#log .turn")[0].querySelectorAll("p")].at(-1).getBoundingClientRect(), b = L.getBoundingClientRect(); L.scrollTop += ${y >= 0 ? `p.bottom - b.top - ${y}` : `p.bottom - b.bottom - ${y}`}`);
  await log(`L.scrollTop += document.querySelectorAll("#log .turn")[0].getBoundingClientRect().bottom - L.getBoundingClientRect().bottom - 28`);
  ok((await stays()) === 1, "TR-edge-below: …nor with its last line just under the edge", await P.ev(BADGE));
  await put(3);
  ok((await stays()) === 1, "TR-edge-above: …nor once that line has gone over the top, with what's under it in view", await P.ev(BADGE));
  await put(-20);
  ok((await counts(0)) === 0, "TR-come: gone to its end: read", await P.ev(BADGE));
  await P.ev(`(document.querySelector('#threads .thread[data-thread="never"]').click(), true)`); await shown("never", 1);
  ok((await stays()) === 0, "TR-never: a chat never read in Turns counts nothing");

  // ---- one on a host
  const id = K.chat(H1, "Relay tests");
  await K.pair(H1);
  let n = 0;
  const say = (text) => H1.chats.send(id, { id: `said-${++n}`, text }), ended = (k, T = P) => T.until(`[...document.querySelectorAll("#log .turn")].length >= ${k} && document.querySelector("#stop").hidden`, 20_000);
  await say(`begin ${lines(70, "first")}`);
  await open(id, 1); await ended(1);
  await view("turns"); await P.until(`document.querySelectorAll("#reader-list .rl-row").length === 1`); await view("log");
  await log(end);
  await say("slower and wait");
  await P.until(`!document.querySelector("#stop").hidden && document.querySelectorAll("#log .turn").length === 2`, 10_000);
  ok((await stays()) === 0 && await P.ev(`!document.querySelector("#stop").hidden`), "TR-running: a running turn isn't counted", await P.ev(BADGE));
  await ended(2);
  ok((await stays()) === 0, "TR-ends-in-view: it ends on the screen: read", await P.ev(BADGE));
  // (further up as one ends)
  await log(top); await say("third"); await ended(3);
  const up = await counts(1);
  ok(up === 1 && (await stays()) === 1, "TR-further-up: one that ends while the person is further up stays unread", up);
  if (process.env.SHOTS) for (const d of [false, true]) { await K.dark(d); await K.shot(`turns-unread-${d ? "dark" : "light"}`); }
  // (another tab with the same chat, its person not there)
  const Q = await B.tab();
  await Q.navigate(`${origin}/agents/?chat=${id}`); await Q.ev(`(document.hasFocus = () => false, true)`); await shown(id, 3, Q);
  await sleep(500);
  const there = await counts(1, Q);
  await log(end);
  ok((await counts(0)) === 0, "TR-host-come: …till they come to it", await P.ev(BADGE));
  if (process.env.SHOTS) for (const d of [false, true]) { await K.dark(d); await K.shot(`turns-read-${d ? "dark" : "light"}`); }
  ok((await counts(0, Q)) === 0, "TR-tabs: read in the other tab too, where nobody looked", { there, now: await Q.ev(BADGE) });
  await open(id, 3); await P.ev(`(document.hasFocus = () => false, true)`);
  await view("turns"); await P.until(`document.querySelectorAll("#reader-list .rl-row").length === 3`);
  ok((await P.ev(`document.querySelectorAll("#reader-list .rl-row.unread").length`)) === 0, "TR-reload: …and after a reload");
  await view("log");
  // (the window behind another as one ends, at the chat's end)
  await log(end); await say("fourth"); await ended(4);
  const behind = await counts(1);
  ok(behind === 1 && (await stays()) === 1, "TR-away: one that ends on the screen of a window that isn't in front stays unread", behind);
  await away(false);
  ok((await counts(0)) === 0, "TR-back: …till the person is back", await P.ev(BADGE));

  // ---- in the Turns view, a turn open as it ends
  await view("turns"); await P.until(`document.querySelectorAll("#reader-list .rl-row").length === 4`);
  await say(`slow ${lines(70, "fifth")}`);
  await P.until(`document.querySelectorAll("#reader-list .rl-row").length === 5`, 10_000);
  await click("#reader-list .rl-row[data-k='4']"); await P.until(`document.body.classList.contains("reader-item")`);
  await log(top); await ended(1);
  const open1 = await counts(1);
  ok(open1 === 1 && (await stays()) === 1, "TR-open-up: a turn open in the Turns view that ends out of sight is unread", open1);
  await log(end);
  ok((await counts(0)) === 0, "TR-open-end: …till its end is seen", await P.ev(BADGE));
  // (a turn open there, the person further up; it ends while Home is shown in its place)
  await say(`slow ${lines(70, "sixth")}`);
  await view("turns"); await click("#reader-bar .rb-back"); await P.until(`document.querySelectorAll("#reader-list .rl-row").length === 6`, 10_000);
  await click("#reader-list .rl-row[data-k='5']"); await P.until(`document.body.classList.contains("reader-item")`);
  await log(top); await click("#brand"); await P.until(`document.body.classList.contains("file-main")`);
  const over = await until(() => H1.chats.list().find((c) => c.id === id) && !H1.chats.list().find((c) => c.id === id).running, 20_000);
  await sleep(1500);
  await click(`#threads .thread[data-thread="${id}"]`); await P.until(`!document.body.classList.contains("file-main")`); await log(top);
  const home = await stays();
  ok(over && home === 1 && await P.ev(`document.body.classList.contains("reader-item")`), "TR-home: one that ended while Home was in its place is unread when it's back, its end out of sight", { over, home });
  await log(end);
  ok((await counts(0)) === 0, "TR-home-end: …till its end is seen", await P.ev(BADGE));
  // (a message sent from here; the tab is hidden before it's in the chat, and shown again in a window that isn't in front, its
  //  turn over by then)
  await click("#reader-bar .rb-back"); await P.until(`document.body.classList.contains("reader-list")`);
  await P.ev(`(document.querySelector("#editor .mb-block")?.click(), document.querySelector("#editor textarea")?.focus(), true)`);
  await P.send("Input.insertText", { text: "seventh" }); await sleep(300);
  await P.ev(`(document.hasFocus = () => false, Object.defineProperty(document, "hidden", { configurable: true, get: () => true }), document.querySelector("#send").click(), true)`);
  await ended(1); await sleep(700);
  const isOpen = await P.ev(`document.body.classList.contains("reader-item") && /seventh/.test(document.querySelector("#log").textContent)`);
  await P.ev(`(delete document.hidden, document.dispatchEvent(new Event("visibilitychange")), true)`);
  const back = await stays();
  ok(isOpen && back === 1, "TR-sent-hidden: a sent message's turn, opened by itself and over while the tab was hidden, is unread when it's shown without the focus", { isOpen, back });
  await away(false); await log(end);
  ok((await counts(0)) === 0, "TR-sent-back: …till the person is back", await P.ev(BADGE));
  // (marked unread: the person's word, which seeing it doesn't take back)
  await click("#reader-bar .rb-mark"); await view("log"); await log(end);
  ok((await stays()) === 1, "TR-marked: one marked unread stays so in the chat, though it's on the screen", await P.ev(BADGE));
  await view("turns"); await click("#reader-list .rl-allread");
  ok((await counts(0)) === 0, "TR-all: Mark all read: none");
});
