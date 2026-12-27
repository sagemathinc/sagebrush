// ci: web-artifacts.1 order=100 runner=bun chrome
// A long chat on a host opened in a browser that has nothing of it (page/host-past.ts, `endFirst`), in headless Chromium
// against the assembled host over a real relay, with chats of thousands of events made on its disk beforehand
// (host/test/synth-chats.mjs): its end is there after one question to the host, and nothing more of it is read until the
// person goes there: scrolling up brings a piece at a time, nothing in view moving; what came stays in this browser; and
// what other chats' agents do isn't sent here. The rows count questions and bytes, never milliseconds. TABLE=1: how long it takes over six networks, instead.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-open.mjs
import { join } from "node:path";
import { VerbTable } from "../../host/src/verbs.ts";
import { chatId, synthChat, turnEvents, workTurn } from "../../host/test/synth-chats.mjs";
import { hostPage, sleep } from "./host-page-kit.mjs";

const TABLE = !!process.env.TABLE;
/** a chat of 72 turns: about 3,500 events and 8 MB */
const TURNS = 72, BIG = (n) => chatId(100 + n), SMALL = chatId(99), HEAVY = chatId(98), /** its turns, whose tools print half a megabyte each */ HEAVIES = 16, WORDS = chatId(97), /** its turns, one every two minutes till now */ LATELY = 60, WORDY = chatId(96), /** few turns with very long messages: kept in this browser as it's drawn, without its events */ WORDIES = 10, COUNT = TABLE ? 1 : 12;
// (every call the host gets; `at` one of them: held, refused or changed before the host sees it)
const calls = [], answers = [], at = {}, call0 = VerbTable.prototype.call;
VerbTable.prototype.call = async function (name, raw, ctx) { calls.push([name, raw]); const r = (await at[name]?.(raw)) ?? (await call0.call(this, name, raw, ctx)); if (name === "chat.events") answers.push([raw, r]); return r; };
const asked = (chat, from = 0) => calls.slice(from).filter(([n, p]) => n === "chat.events" && p.conversation === chat).map(([, p]) => p);

await hostPage("agents-host-open", { ms: 25 }, async (K) => {
  const { ok, ev, until, seen, go, press } = K;
  const dir = join(K.home, ".lab-box", "chats");
  for (let n = 1; n <= COUNT; n++) synthChat(dir, { id: BIG(n), title: `Long ${n}`, turns: TURNS, at: Date.now() - n * 86_400_000, events: (i) => workTurn(i, { body: 4300, file: i === 3 ? "plan.md" : undefined }) });
  synthChat(dir, { id: SMALL, title: "Short", turns: 2, at: Date.now() - 40 * 86_400_000, events: (i) => turnEvents(i) });
  if (!TABLE) synthChat(dir, { id: HEAVY, title: "Heavy", turns: HEAVIES, at: Date.now() - 39 * 86_400_000, events: (i) => workTurn(i, { body: 26_000 }) });
  // (its last turn's last tool printed nothing; one a few turns back printed a word nobody else says, after a page of others)
  if (!TABLE) synthChat(dir, { id: WORDS, title: "Lately", turns: LATELY, at: Date.now() - (LATELY - 1) * 120_000 - 30_000, step: 120_000, events: (i) => workTurn(i, { body: 4300 }).map(([m, p]) => { const e = p.event; return e?.type !== "tool_call_finished" ? [m, p] : e.call === `c${LATELY}_19` ? [m, { ...p, event: { ...e, body: "" } }] : e.call === `c${LATELY - 5}_3` ? [m, { ...p, event: { ...e, body: `${e.body.slice(0, 1500)}\nquokka\n${e.body.slice(1500)}` } }] : [m, p]; }) });
  if (!TABLE) synthChat(dir, { id: WORDY, title: "Wordy", turns: WORDIES, at: Date.now() - 38 * 86_400_000, events: (i) => [...Array.from({ length: 7 }, (_, j) => ["chat.message", { id: `long${i}-${j}`, author: "person", text: "some text ".repeat(6100) }]), ...workTurn(i, { body: 4300 }).map(([m, p]) => (p.event?.type === "tool_call_finished" && p.event.call === "c5_3" ? [m, { ...p, event: { ...p.event, body: `${p.event.body.slice(0, 1500)}\nwombat\n${p.event.body.slice(1500)}` } }] : [m, p]))] });
  const H = K.host("lab box", { origins: [] }), last = (id) => H.chats.get(id).last;

  const row = (id) => `document.querySelector('#threads .thread[data-thread="${id}"]')`;
  const LAST = `[...document.querySelectorAll("#log .msg")].some((m) => m.textContent.startsWith("Answer ${TURNS}:"))`;
  const FIRST = `[...document.querySelectorAll("#log .user")].some((m) => m.textContent.includes("Question 1:"))`;
  const part = () => ev(`(() => { const p = window.__sbFind.part?.(); return p ? { from: p.from, files: p.files } : null; })()`), whole = `true`;
  const atEnd = `(() => { const l = document.querySelector("#log"); return l.scrollHeight - l.scrollTop - l.clientHeight < 5; })()`;
  let loads = 0;
  /** the page anew, on the short chat, its host reached and the list here */
  const fresh = async () => { await go(`${K.origin}/agents/?speed=${100 + ++loads}&chat=${SMALL}`); await until(`document.querySelector("#threads .thost .conn")?.classList.contains("on") && !!${row(BIG(1))} && /Answer 2:/.test(document.querySelector("#log").textContent)`); await sleep(400); };
  /** nothing of any chat is kept in this browser */
  const forget = async () => { await go(`${K.origin}/agents/?speed=${100 + ++loads}&setup=1`); await ev(`new Promise((r) => { const q = indexedDB.deleteDatabase("sagebrush-host-chats-v1"); q.onsuccess = q.onerror = q.onblocked = () => r(true); })`); await fresh(); };

  ok("HO-pair", await K.pair(H), "paired");

  if (TABLE) {
    const id = BIG(1), RUNS = Number(process.env.RUNS ?? 3);
    console.log(`the chat: ${last(id)} events, ${(H.chats.get(id).after(0, 1e6).reduce((n, e) => n + JSON.stringify(e).length, 0) / 1e6).toFixed(1)} MB`);
    const mid = (l) => l.sort((a, b) => a - b)[l.length >> 1];
    /** the click, then the first words and the whole chat: when, and how many bytes came by then */
    const time = async () => {
      const log = [];
      const t = setInterval(() => log.push([Date.now(), K.far.down]), 4), had = K.far.down, from = calls.length;
      const r = await ev(`new Promise((ok) => {
        const t0 = Date.now(), r = { n: 0 }, long = []; const o = new PerformanceObserver((l) => long.push(...l.getEntries().map((e) => Math.round(e.duration)))); o.observe({ type: "longtask" });
        const look = () => {
          if (!r.first && ${LAST}) r.first = Date.now();
          if (r.first && ++r.n > 40) { r.whole = Date.now(); setTimeout(() => { o.disconnect(); ok({ t0, ...r, long: Math.max(0, ...long) }); }, 300); return; }
          if (Date.now() - t0 > ${Number(process.env.WAIT ?? 300) * 1000}) return ok({ t0 });
          requestAnimationFrame(look);
        };
        ${row(id)}.click(); requestAnimationFrame(look);
      })`);
      clearInterval(t);
      const by = (w) => (log.findLast(([x]) => x <= w)?.[1] ?? had) - had;
      return { first: r.first - r.t0, whole: r.whole - r.t0, firstBytes: by(r.first), wholeBytes: by(r.whole), asks: asked(id, from).length, long: r.long };
    };
    for (const [rtt, mbit] of (process.env.NETS ?? "20:50,20:5,60:50,60:5,200:50,200:5,400:0.4").split(",").map((x) => x.split(":").map(Number))) {
      const got = { new: [], second: [] };
      for (let k = 0; k < RUNS; k++) {
        K.far.ms = 1; K.far.rate = 0;
        await forget();
        K.far.ms = rtt / 2; K.far.rate = (mbit * 1e6) / 8;
        await sleep(2500);
        got.new.push(await time());
        await sleep(1500);
        K.far.ms = 1; K.far.rate = 0;
        await fresh();
        K.far.ms = rtt / 2; K.far.rate = (mbit * 1e6) / 8;
        await sleep(2500);
        got.second.push(await time());
      }
      for (const [w, l] of Object.entries(got)) console.log(`ROW ${rtt} ms ${mbit} Mbit ${w}: first ${mid(l.map((x) => x.first))} ms ${(mid(l.map((x) => x.firstBytes)) / 1000).toFixed(0)} kB, whole ${mid(l.map((x) => x.whole))} ms ${(mid(l.map((x) => x.wholeBytes)) / 1000).toFixed(0)} kB, asks ${mid(l.map((x) => x.asks))}, longest block ${mid(l.map((x) => x.long))} ms`);
    }
    return;
  }


  const pick = async (id) => { await until(`!!${row(id)}`); await press(row(id)); };
  /** the chat gone to, at its end */
  const show = async (id) => { const n = calls.length; await pick(id); await until(LAST, 8000); return n; };
  /** nothing more asked for a while */
  const quiet = async (ms = 700) => { for (let n = -1; n !== calls.length; ) { n = calls.length; await sleep(ms); } };
  /** what's in view of the log's messages, and where */
  const places = () => ev(`(() => { const l = document.querySelector("#log").getBoundingClientRect(); return [...document.querySelectorAll("#log .msg, #log .user, #log details.tool > summary")].filter((m) => m.checkVisibility({ contentVisibilityAuto: true })).map((m) => [(m.closest("details")?.dataset.k ?? "") + m.textContent.slice(0, 40), m.getBoundingClientRect()]).filter(([, r]) => r.height && r.bottom > l.top && r.top < l.bottom).map(([t, r]) => [t, Math.round(r.top)]); })()`);
  const off = (a, b) => { const m = new Map(b); return a.filter(([t, y]) => !(Math.abs((m.get(t) ?? 1e9) - y) <= 1)).map(([t, y]) => [t, y, m.get(t)]); }, stayed = (a, b) => a.length > 0 && !off(a, b).length;
  const kept = (id) => ev(`(async () => { const db = await new Promise((r) => { const q = indexedDB.open("sagebrush-host-chats-v1"); q.onsuccess = () => r(q.result); }); try { return (await new Promise((r) => { const q = db.transaction("chats").objectStore("chats").getAll(); q.onsuccess = () => r(q.result); q.onerror = () => r([]); })).filter((x) => x.chat === "${id}").map((x) => ({ last: x.last, part: x.part && { from: x.part.from, last: x.part.last } })); } catch { return []; } finally { db.close(); } })()`);
  const users = (t) => ev(`[...document.querySelectorAll("#log .user .bubble")].filter((b) => b.textContent.includes(${JSON.stringify(t)})).length`);
  const wheel = async (dy) => { const [x, y] = await ev(`(() => { const r = document.querySelector("#log").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`); await K.send("Input.dispatchMouseEvent", { type: "mouseWheel", x, y, deltaX: 0, deltaY: dy }); await sleep(400); };
  const top = () => ev(`(document.querySelector("#log").scrollTop = 0, true)`), until1 = async (f, ms = 5000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(30)) if (await f()) return true; return false; };
  /** the questions drawn (their numbers), in order */
  const questions = () => ev(`[...document.querySelectorAll("#log .user")].map((u) => Number(/Question (\\d+):/.exec(u.textContent)?.[1])).filter(Boolean)`), inRow = (l) => l.every((n, i) => !i || n === l[i - 1] + 1);
  await fresh();
  // (with the browser's own scroll anchoring off, as Safari has none)
  const noAnchor = () => ev(`(document.head.append(Object.assign(document.createElement("style"), { textContent: "#log { overflow-anchor: none }" })), true)`);
  await noAnchor();

  // ---- the end: one question; then no more than fills a screen or so ahead
  {
    const id = BIG(1), down = K.far.down, n = await show(id), got = calls.slice(n).filter(([, p]) => p?.conversation === id), first = K.far.down - down;
    ok("HO-one-trip", got[0]?.[0] === "chat.events" && !!got[0][1].end && got.filter(([c]) => c === "chat.events").length <= 2, "a chat this browser has nothing of: its end is the first thing asked for, in one question", got.map(([c, p]) => [c, p.after, p.max, p.bytes]));
    ok("HO-bytes", first > 5000 && first < 200_000, "…its last words are there after some tens of kilobytes, of seven million", { first });
    await quiet();
    const all = K.far.down - down, asks = asked(id, n), p = await part();
    ok("HO-only-end", all < 500_000 && !!p && p.from >= last(id) - 1000 && !(await ev(FIRST)) && asks.length <= 3 && asks.slice(1).every((x) => x.before && x.bytes <= 60_000), "…and once about a screen ahead of it is there, nothing more is read by itself", { all, p, asks });
    ok("HO-end", (await ev(atEnd)) && !(await ev(`document.querySelector("#past-above span")?.getClientRects().length > 0 || document.querySelector("#past-jump button")?.getClientRects().length > 0`)), "…scrolled to its end, with nothing over it");
    ok("HO-files", (await ev(`document.querySelector("#arts-top")?.textContent`)) === "☰ Artifacts (1)" && !(await ev(`document.body.classList.contains("has-artifact")`)), "…a file its agent made long before is among its artifacts, and doesn't open itself", await ev(`[document.querySelector("#arts-top")?.textContent, document.body.className]`));
    // ---- further up: with words in the box, a tool's row opened, words selected
    await wheel(-300);
    await ev(`(() => { const l = document.querySelector("#log").getBoundingClientRect(), d = [...document.querySelectorAll("#log details.tool, #log details.steps")].filter((x) => !x.parentElement.closest("details:not([open])")).find((x) => { const r = x.getBoundingClientRect(); return r.top > l.top + 20 && r.bottom < l.bottom - 20; }); window.__row = d?.dataset.k; if (d) d.querySelector("summary").click(); return true; })()`);
    if (!(await ev(`!!document.querySelector("#editor textarea")`))) { const [x, y] = await ev(`(() => { const r = document.querySelector("#editor .mb-block").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`); for (const type of ["mousePressed", "mouseReleased"]) await K.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 }); await until(`!!document.querySelector("#editor textarea")`, 5000); }
    await K.send("Input.insertText", { text: "half a thought" });
    await ev(`(document.querySelector("#editor textarea").setSelectionRange(5, 7), true)`);
    const box = () => ev(`(() => { const t = document.querySelector("#editor textarea"); return JSON.stringify([document.activeElement === t, t?.value, t?.selectionStart, t?.selectionEnd]); })()`), rowOpen = `[...document.querySelectorAll("#log details")].find((d) => d.dataset.k === window.__row)?.open`;
    await quiet(400);
    // (the next piece held back at the host till all of that has been looked at)
    let go1; const held = new Promise((r) => (go1 = r));
    at["chat.events"] = (x) => (x.before ? held.then(() => undefined) : undefined);
    const p0 = await part(), b0 = await box(), r0 = await ev(`[window.__row, ${rowOpen}]`);
    await top();
    const says = await seen(`/^Loading earlier messages/.test(document.querySelector("#past-above")?.textContent) && document.querySelector("#past-above span").getClientRects().length === 1`, 3000), x0 = await places();
    delete at["chat.events"]; go1();
    const more = await until1(async () => ((await part())?.from ?? 0) < p0.from);
    await sleep(300);
    const x1 = await places();
    ok("HO-up", says && more && stayed(x0, x1), "scrolled to the top of what's here: it says more is on its way, and that comes above, nothing in view moving", { says, more, off: off(x0, x1), p0, p: await part() });
    ok("HO-row", r0[0] && r0[1] === true && (await ev(rowOpen)) === true, "…a tool's row they opened stays open", r0);
    ok("HO-box", b0 === (await box()) && /half a thought/.test(b0), "…and so do the words in the box, the caret and what's selected in it", { b0, b1: await box() });
    await ev(`(() => { const l = document.querySelector("#log").getBoundingClientRect(), m = [...document.querySelectorAll("#log .msg")].find((x) => x.getBoundingClientRect().top > l.top), t = document.createTreeWalker(m, NodeFilter.SHOW_TEXT).nextNode(); getSelection().setBaseAndExtent(t, 0, t, 6); return true; })()`);
    const s0 = await ev(`getSelection().toString()`), p2 = await part();
    await top();
    const more2 = await until1(async () => ((await part())?.from ?? 0) < p2.from);
    ok("HO-selected", s0.length === 6 && more2 && (await ev(`getSelection().toString()`)) === s0, "…words selected in it too", { s0, now: await ev(`getSelection().toString()`) });
    await ev(`(getSelection().removeAllRanges(), (() => { const t = document.querySelector("#editor textarea"); t.value = ""; t.dispatchEvent(new Event("input", { bubbles: true })); })(), true)`);
    await quiet(400);
    // ---- kept as it is: a second opening asks for what's new
    const p3 = await part(), k = await until1(async () => { const [x] = await kept(id); return x?.part?.from === p3.from && x.part.last === last(id) && x.last === undefined; }, 8000);
    ok("HO-kept", k, "what's here of it is kept in this browser, as a part", { p3, k: await kept(id) });
    await ev(`(document.querySelector("#log").scrollTop = 1e9, true)`); await sleep(400);
    await fresh();
    const d2 = K.far.down, n2 = await show(id);
    await quiet();
    ok("HO-again", asked(id, n2).every((x) => x.after === last(id)) && asked(id, n2).length <= 2 && K.far.down - d2 < 20_000 && (await part())?.from === p3.from, "opened again later: at once from what's kept, and only what's new is asked for", { bytes: K.far.down - d2, asks: asked(id, n2), p3, p: await part() });
    // ---- all the way up
    await noAnchor();
    let bad = null;
    for (let t = Date.now(); (await part()) && Date.now() - t < 60_000; ) { await top(); const x = await places(), f = (await part())?.from; await until1(async () => ((await part())?.from ?? 0) < f, 5000); await sleep(60); const y = await places(); // (a tool's row may go into a row of steps with those before it)
      if (off(x.filter(([t]) => !t.startsWith("tool:")), y).length) bad ??= { off: off(x, y), f }; }
    await top(); await seen(FIRST, 10000);
    await seen(`document.querySelectorAll("#log .user").length >= ${TURNS}`, 20000);
    const q = await questions();
    ok("HO-top", (await part()) === null && q.length === TURNS && q[0] === 1 && inRow(q), "scrolled all the way up: to its first message, each there once, in order", { n: q.length, p: await part() });
    ok("HO-top-still", !bad, "…nothing in view moving on the way", bad);
    ok("HO-kept-whole", await until1(async () => { const [x] = await kept(id); return x?.last === last(id) && !x.part?.from; }, 8000), "…and then it's kept as the whole chat", await kept(id));
  }

  // ---- left, and come back to; what goes on in it meanwhile, and in others
  {
    const id = BIG(2), n0 = await show(id);
    await wheel(-3000); await quiet();
    const p = await part();
    await pick(SMALL); await until(`/Answer 2:/.test(document.querySelector("#log").textContent)`); await quiet(400);
    const down = K.far.down, n = calls.length;
    for (let i = 0; i < 40; i++) H.chats.get(id).append("turn.event", { turn_id: "x1", agent: "claude", event: { type: "text_delta", message: "mx", revision: 1, text: `word ${i} ${"y".repeat(5000)}` } });
    await sleep(1000);
    ok("HO-others", K.far.down - down < 20_000 && !asked(id, n).length, "what an agent does in a chat that isn't shown isn't sent here", { bytes: K.far.down - down, n0 });
    const n2 = await show(id).catch(() => calls.length);
    await until1(() => asked(id, n2).length > 0);
    await quiet(400);
    const l = asked(id, n2);
    ok("HO-back", l[0]?.after === last(id) - 40 || l[0]?.after >= p.from, "come back to: read on from where it was", { l, p });
  }

  // ---- what happens in it while only its end is here: a message, its answer, a turn stopped and steered, a question
  {
    const id = BIG(3);
    await show(id);
    await K.say("hello in the middle");
    ok("HO-send", (await seen(`/stub reply to: hello in the middle/.test(document.querySelector("#log").textContent) && ${atEnd}`, 10000)) && (await users("hello in the middle")) === 1 && !!(await part()), "a message sent where only the end is here: it goes, once, and its answer comes", { n: await users("hello in the middle"), p: await part() });
    await K.say("slower and slower");
    const runs = await seen(`document.querySelector("#stop")?.getClientRects().length === 1`, 5000);
    await sleep(300);
    await K.say("also this");
    await until1(() => calls.some(([c, p]) => c === "chat.send" && /also this/.test(p.text)));
    const steer = calls.findLast(([c, p]) => c === "chat.send" && /also this/.test(p.text))?.[1], turn = H.chats.get(id).after(0, 1e6).findLast((e) => e.method === "turn.event" && e.params.event.type === "turn_started")?.params.turn_id;
    ok("HO-steer", runs && !!steer?.steer && (await users("also this")) === 1, "…a word to the turn that runs goes to that turn", { steer, turn });
    const n = calls.length;
    await press(`document.querySelector("#stop")`);
    await until1(() => calls.slice(n).some(([c]) => c === "chat.interrupt"));
    const stop = calls.slice(n).find(([c]) => c === "chat.interrupt")?.[1];
    ok("HO-stop", !!turn && stop?.conversation === id && stop.turn === turn, "…Stop names the turn that's shown", { stop, turn });
    await seen(`!(document.querySelector("#stop")?.getClientRects().length)`, 8000);
    await H.tools.call(id, "ask_person", { question: "Which colour?" });
    ok("HO-question", await seen(`/Which colour\\?/.test(document.querySelector("main").innerText)`, 5000), "…a question its agent asks is shown");
    // (find goes through all of it, at its host)
    const find = async (words) => { await ev(`(document.activeElement?.blur(), true)`); await K.send("Input.dispatchKeyEvent", { type: "keyDown", key: "f", code: "KeyF", windowsVirtualKeyCode: 70, modifiers: 2 }); await until(`!!document.querySelector(".sb-find input")?.getClientRects().length`, 5000); await ev(`(() => { const i = document.querySelector(".sb-find input"); i.value = ${JSON.stringify(words)}; i.dispatchEvent(new Event("input")); return true; })()`); }, count = `document.querySelector(".sb-find-count").textContent`;
    const d3 = K.far.down;
    await find("Answer 5:");
    let found = false;
    // (its host's index may still be reading the chats made here: "1 of 1+" till then)
    for (const t = Date.now(); !found && Date.now() - t < 40_000; ) { found = await seen(`window.__sbFind.state().current?.entry === "t5" && ${count} === "1 of 1"`, 3000); if (!found) { await find("Answer 5"); await find("Answer 5:"); } }
    ok("HO-find", found && K.far.down - d3 < 3_000_000, "find in it: words far above, found by its host and shown with what's around them", { count: await ev(count), bytes: K.far.down - d3, s: await ev(`window.__sbFind.state()`) });
    at["chat.search"] = () => ({ error: { code: -32601, message: "no such method" } });
    await find("Answer 7");
    ok("HO-find-here", await seen(`/the part this browser has/.test(${count})`, 5000), "…a host that can't search: it says that only the part here was searched", await ev(count));
    delete at["chat.search"];
    for (const type of ["keyDown", "keyUp"]) await K.send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  }

  // ---- the Turns view: what it lists, and the rest as it's asked for
  {
    const id = BIG(4), n = await show(id);
    await quiet();
    await press(`document.querySelector(".rd-toggle [data-view=turns]")`);
    const count = `document.querySelector("#reader-list .rl-count").textContent`, says = await ev(`[${count}, document.querySelector(".rl-before").innerText]`), asks = asked(id, n).length;
    await quiet(400);
    ok("HO-turns", /^Latest \d+ turns?$/.test(says[0]) && /Earlier turns aren't loaded/.test(says[1]) && asked(id, n).length === asks, "the Turns view lists the turns that are here, and says so", { says, asks: asked(id, n).length - asks });
    await press(`document.querySelector(".rl-all")`);
    ok("HO-turns-all", (await seen(`${count} === "${TURNS} turns" && document.querySelector(".rl-before").hidden`, 20000)) && !(await part()), "…Load all: all of them", await ev(count));
    await press(`document.querySelector(".rd-toggle [data-view=log]")`);
  }

  // ---- a chat of few long turns, over a slow way: its tools' rows are closed, so a megabyte is a line or two
  {
    // (at a host from before `brief`: with what tools gave, it's eight megabytes)
    at["chat.events"] = (p) => { delete p.brief; };
    await fresh(); await pick(HEAVY); await until(`[...document.querySelectorAll("#log .msg")].some((m) => m.textContent.startsWith("Answer ${HEAVIES}:"))`, 8000); await quiet();
    const p0 = await part(), n0 = calls.length, room = () => ev(`(() => { const l = document.querySelector("#log"); return [l.scrollTop, l.clientHeight, l.scrollHeight].map(Math.round); })()`);
    K.far.ms = 350;
    // (up to within a screen of what isn't here, once)
    await ev(`(document.querySelector("#log").scrollTop = 0, true)`); await sleep(100);
    const t0 = Date.now(), ahead = await until1(async () => { const [y, h] = await room(); return y >= 3 * Math.max(1000, h) || !(await part()); }, 30_000), ms = Date.now() - t0, asks = asked(HEAVY, n0);
    ok("HO-ahead", p0?.from > 0 && ahead && asks.length <= 9 && asks.slice(1).some((x) => x.bytes > 60_000), "scrolled up once: three screens above are there, in larger pieces, not a line at a time", { ms, asks: asks.map((x) => x.bytes), room: await room(), p: await part() });
    // to the first message: only what's there
    await ev(`(document.querySelector("#log").scrollTop = 1e9, true)`);
    if (await part()) {
      await quiet(1500);
      const n1 = calls.length, d1 = K.far.down;
      await press(`document.querySelector("#to-start")`);
      const there = await seen(`(() => { const l = document.querySelector("#log"), u = l.querySelector(".user"), r = u?.getBoundingClientRect(), b = l.getBoundingClientRect(); return l.scrollTop < 1 && /Question 1:/.test(u?.textContent) && r.top >= b.top && r.top < b.bottom; })()`, 8000), bytes = K.far.down - d1, l = asked(HEAVY, n1);
      ok("HO-start", there && l[0]?.after === 0 && l.length <= 4 && bytes < 1_500_000, "the button to the first message: it's there after one question, and not all that is between", { there, bytes, l });
      ok("HO-start-back", (await press(`document.querySelector("#past-jump button")`), await seen(`${atEnd} && [...document.querySelectorAll("#log .msg")].some((m) => m.textContent.startsWith("Answer ${HEAVIES}:"))`, 8000)), "…and Jump to latest goes back");
      await quiet(1500);
    } else ok("HO-start", false, "all of it was here already: nothing to go to");
    const n2 = calls.length, left = (await part())?.from ?? 0;
    await press(`document.querySelector(".rd-toggle [data-view=turns]")`);
    const t2 = Date.now();
    await press(`document.querySelector(".rl-all")`);
    const all = await seen(`document.querySelector("#reader-list .rl-count").textContent === "${HEAVIES} turns" && document.querySelector(".rl-before").hidden`, 60_000), l2 = asked(HEAVY, n2);
    ok("HO-all-few", left > 0 && all && l2.length <= 16, "Load all over a slow way: a few large pieces", { ms: Date.now() - t2, left, asks: l2.map((x) => x.bytes) });
    await press(`document.querySelector(".rd-toggle [data-view=log]")`);
    K.far.ms = 25; delete at["chat.events"];
  }

  // ---- its host's list slow to come: a chat opened by its address is there before it, one this browser knows and one it doesn't
  {
    const id = BIG(7), byAddress = async (w) => {
      let go2; const held = new Promise((r) => (go2 = r)), n = calls.length;
      at["chat.list"] = () => held.then(() => undefined);
      await go(`${K.origin}/agents/?speed=${100 + ++loads}&chat=${id}`);
      const here = await seen(LAST, 8000), l = asked(id, n), name = () => ev(`document.querySelector("#threads .thread.on")?.textContent + " / " + document.title`), n0 = await name(), listed = calls.slice(n).some(([c]) => c === "chat.list");
      delete at["chat.list"]; go2();
      const named = await seen(`/Long 7/.test(document.querySelector("#threads .thread.on")?.textContent)`, 8000);
      await quiet(400);
      ok(w === "new" ? "HO-list-new" : "HO-list", here && listed && l[0]?.end && named && (await ev(LAST)) && !!(await part()) && (await ev(`new URLSearchParams(location.search).get("chat")`)) === id, w === "new" ? "…also where this browser has never heard of the chat" : "opened by its address, the host's list slow to come: the chat's end is there before the list, which adds its name", { here, listed, l, named, n0, now: await name(), p: await part() });
    };
    await forget();
    await byAddress("known");
    await forget();
    await ev(`(() => { for (const k of Object.keys(localStorage)) if (localStorage[k].includes("${id}")) localStorage.removeItem(k); return true; })()`);
    await byAddress("new");
  }

  // ---- a new chat: what its first turn does comes as it does it
  {
    const n = calls.length;
    await K.press(`document.querySelector('#threads .thost[data-key^="host:"] .tnew-host')`);
    await until(`/^host-/.test(document.querySelector("#threads .thread.on")?.dataset.thread ?? "")`, 5000);
    await K.say("tool new.txt");
    const opens = await seen(`/written by the stub: new\\.txt/.test(document.querySelector("#artifacts")?.innerText ?? "")`, 10_000);
    const l = calls.slice(n), sent = l.findIndex(([c]) => c === "chat.send"), id = l[sent]?.[1].conversation, told = l.findLastIndex(([c], i) => c === "chat.follow" && i < sent);
    ok("HO-new", opens && l[told]?.[1].conversations.includes(id), "a new chat's events are asked for before its first message goes, and the file its agent makes opens beside it", { opens, l: l.map(([c, p]) => [c, p?.conversations]) });
  }

  // ---- what the person sent long before the chat's end, and still waits for the turn that runs: seen as the chat opens
  {
    const id = BIG(9), L = H.chats.get(id);
    await forget();
    H.chats.send(id, { id: "hw0", text: "steady 1000 60 word" }); H.chats.send(id, { id: "hw1", text: "and then feed the cat" });
    await until1(() => H.chats.list().find((c) => c.id === id).turn);
    const turn = H.chats.list().find((c) => c.id === id).turn;
    L.append("turn.event", { conversation: id, turn_id: turn, agent: "claude", event: { type: "message_revised", message: "mw", revision: 1 } });
    for (let i = 0; i < 700; i++) L.append("turn.event", { conversation: id, turn_id: turn, agent: "claude", event: { type: "text_delta", message: "mw", revision: 1, text: `some words ${i} ${"q".repeat(300)} ` } });
    await ev(`(${row(id)}.click(), true)`);
    const mine = `[...document.querySelectorAll("#log .user")].find((m) => m.textContent.includes("feed the cat"))`;
    const seenIt = await seen(`(() => { const m = ${mine}, b = document.querySelector("#log").getBoundingClientRect(), r = m?.getBoundingClientRect(); return !!r?.height && r.bottom > b.top && r.top < b.bottom; })()`, 8000), says = await ev(`${mine}?.innerText`), p = await part();
    ok("HO-waits", seenIt && p?.from > 200 && (await users("feed the cat")) === 1, "a message sent long before a chat's end, which still waits: in sight as the chat opens", { says, p, n: await users("feed the cat") });
    // ---- what is copied is whole: of a turn, and of the chat; what isn't here of it is asked for
    const clip = `(() => { window.__clip = []; navigator.clipboard.writeText = async (t) => void __clip.push(t); navigator.clipboard.write = async ([x]) => void __clip.push(await (await x.getType("text/plain")).text()); return true; })()`;
    await ev(clip);
    H.chats.interrupt(id); await until1(() => !H.chats.isRunning(id), 10000); await quiet();
    const cut = await part();
    await ev(`([...document.querySelectorAll("#log .turn")].at(-1).querySelector(":scope > .copy-msg").click(), true)`);
    await seen(`__clip.length === 1`, 15000);
    const one = (await ev(`__clip[0]`)) ?? "", words = [...one.matchAll(/some words (\d+) /g)].map((m) => Number(m[1]));
    ok("HO-copy-turn", cut?.from > 0 && words.length === 700 && words.every((n, i) => n === i), "a turn whose beginning isn't here, copied: all of it", { cut, n: words.length, first: words[0], size: one.length, one: one.slice(0, 200) });
    await forget(); await ev(clip);
    const id2 = BIG(8); await ev(`(${row(id2)}.click(), true)`); await until(LAST, 8000); await quiet();
    const p2 = await part(), n2 = calls.length;
    await ev(`(document.querySelector("#copychat").click(), true)`);
    await seen(`__clip.length === 1`, 30000);
    const all = (await ev(`__clip[0]`)) ?? "";
    ok("HO-copy-chat", p2?.from > 0 && Array.from({ length: TURNS }, (_, i) => i + 1).every((n) => all.includes(`Question ${n}:`) && all.includes(`Answer ${n}:`)) && (await seen(`document.querySelector("#toast").textContent === "Copied the chat"`, 3000)), "a chat of which only the end is here, copied: all of it", { p2, size: all.length, asks: calls.length - n2 });
    // (…its host away: nothing is copied as if it were whole)
    await forget(); await ev(clip);
    const id3 = BIG(7); await ev(`(${row(id3)}.click(), true)`); await until(LAST, 8000); await quiet();
    K.far.hold(true); K.far.cut(); await sleep(500);
    await ev(`(document.querySelector("#copychat").click(), true)`);
    const said = await seen(`document.querySelector("#toast").textContent === "Not copied: the beginning couldn't be loaded."`, 40000);
    ok("HO-copy-away", said && (await ev(`__clip.length`)) === 0, "…and with its host away: nothing, which is said", { said: await ev(`document.querySelector("#toast").textContent`), n: await ev(`__clip.length`) });
    K.far.hold(false);
    await seen(`document.querySelector("#threads .thost .conn")?.classList.contains("on")`, 30000);
  }

  // ---- the connection breaks; a host from before this one
  {
    const id = BIG(5), n = await show(id);
    await quiet();
    K.far.cut();
    await sleep(200);
    ok("HO-broken", (await ev(LAST)) && (await seen(`document.querySelector("#threads .thost .conn")?.classList.contains("on")`, 20000)) && (await until1(async () => asked(id, n).at(-1).after === last(id), 10000)) && !!(await part()), "the connection breaks: what's here stays, and what's new is asked for once it's back", asked(id, n));
    await fresh();
    const old = () => ({ error: { code: -32601, message: "no such method" } });
    at["chat.events"] = (p) => { delete p.end; delete p.before; delete p.bytes; delete p.waiting; delete p.brief; }; at["chat.follow"] = at["chat.files"] = old;
    await fresh();
    const id2 = BIG(6), n2 = await show(id2);
    await quiet();
    const p0 = await part();
    await top();
    ok("HO-old-host", !!p0 && asked(id2, n2)[0].after === last(id2) - 200 && (await until1(async () => ((await part())?.from ?? 0) < p0.from)), "an older host: the end first there too, and more as they scroll", { p0, asks: asked(id2, n2) });
    // (…which doesn't say which messages wait, but how many: read back till they're here)
    const id3 = BIG(10), L = H.chats.get(id3);
    H.chats.send(id3, { id: "ow0", text: "steady 1000 60 word" }); H.chats.send(id3, { id: "ow1", text: "and then feed the dog" });
    await until1(() => H.chats.list().find((c) => c.id === id3).turn);
    const turn = H.chats.list().find((c) => c.id === id3).turn;
    L.append("turn.event", { conversation: id3, turn_id: turn, agent: "claude", event: { type: "message_revised", message: "ow", revision: 1 } });
    for (let i = 0; i < 700; i++) L.append("turn.event", { conversation: id3, turn_id: turn, agent: "claude", event: { type: "text_delta", message: "ow", revision: 1, text: `some words ${i} ${"q".repeat(300)} ` } });
    await fresh(); await ev(`(${row(id3)}.click(), true)`);
    ok("HO-old-waits", (await seen(`[...document.querySelectorAll("#log .user")].some((m) => m.textContent.includes("feed the dog"))`, 15000)) && (await part())?.from > 0, "…and a message that waits there since long before the chat's end: it's here", { p: await part(), n: await users("feed the dog") });
    H.chats.interrupt(id3);
    delete at["chat.events"]; delete at["chat.follow"]; delete at["chat.files"];
  }

  // ---- opened: what was said in the last hour, all of it; what tools were given and gave only as a row of theirs is opened
  {
    const id = WORDS, n = calls.length, a0 = answers.length, down = K.far.down, LASTW = `[...document.querySelectorAll("#log .msg")].some((m) => m.textContent.startsWith("Answer ${LATELY}:"))`;
    const bodies = () => calls.slice(n).filter(([c]) => c === "chat.body").length;
    await pick(id); await until(LASTW, 8000); await quiet();
    const q = await questions(), bytes = K.far.down - down;
    ok("HO-lately", q.length >= 29 && q.length < 50 && q.at(-1) === LATELY && inRow(q) && (await ev(atEnd)) && bytes < 900_000, "a chat opened: the last hour's messages are all there without scrolling, and not the whole chat", { q: [q[0], q.at(-1)], bytes, asks: asked(id, n).length });
    const events = answers.slice(a0).flatMap(([, r]) => (r.result ?? r).events ?? []).map((e) => e.params.event ?? {});
    ok("HO-words", events.length > 1000 && !events.some((e) => (e.body?.length ?? 0) > 200 || (e.input?.length ?? 0) > 200) && events.some((e) => e.body_left > 200) && !bodies(), "…its words, and of what its tools gave only how much it is", { n: events.length, long: events.find((e) => (e.body?.length ?? 0) > 200) });
    /** opens the tool's row of this call, and the line of steps it's in */
    const tool = (call) => `[...document.querySelectorAll("#log details.tool")].find((d) => d.dataset.k === "tool:${call}")`;
    const open = (call) => ev(`(() => { const d = ${tool(call)}, up = d?.parentElement.closest("details"); if (!d) return false; if (up && !up.open) up.querySelector("summary").click(); d.scrollIntoView({ block: "center" }); d.querySelector("summary").click(); return true; })()`);
    const all = (call) => H.chats.get(id).after(0, 1e6).find((e) => e.params.event?.type === "tool_call_finished" && e.params.event.call === call).params.event.body, says = (call) => ev(`${tool(call)}?.querySelector("pre.out")?.textContent ?? ${tool(call)}?.innerText ?? null`);
    const one = `c${LATELY}_4`; await open(one);
    const came = await until1(async () => (await says(one)) === all(one));
    ok("HO-body", came && bodies() === 1 && (await ev(`${tool(one)}.open`)), "a tool's row opened: all that it gave, for one question", { n: bodies(), says: (await says(one))?.slice(0, 100), size: all(one).length });
    await ev(`(${tool(one)}.querySelector("summary").click(), true)`); await sleep(100); await ev(`(${tool(one)}.querySelector("summary").click(), true)`); await quiet(400);
    ok("HO-body-once", bodies() === 1 && (await says(one)) === all(one), "…closed and opened again: it's here", { n: bodies() });
    const none = `c${LATELY}_19`; await open(none); await quiet(400);
    ok("HO-body-none", bodies() === 1 && !(await ev(`!!${tool(none)}.querySelector(".left-out")`)), "…a tool that printed nothing: nothing is asked for, or said to be on its way", { n: bodies(), says: await says(none) });
    // (what a row brought is in what's kept in this browser)
    await sleep(1500); await fresh(); await pick(id); await until(LASTW, 8000); await quiet();
    const b1 = bodies(); await open(one); await quiet(400);
    ok("HO-body-kept", bodies() === b1 && (await says(one)) === all(one), "…and in the page loaded anew it's there without asking", { n: [b1, bodies()] });
    // (its host away as a row is opened)
    const two = `c${LATELY}_5`;
    K.far.hold(true); K.far.cut(); await sleep(300); await open(two);
    const no = await seen(`/^This isn't in this browser, and couldn't be loaded: /.test(${tool(two)}?.querySelector(".left-out")?.textContent)`, 40_000), said = await says(two);
    K.far.hold(false); await seen(`document.querySelector("#threads .thost .conn")?.classList.contains("on")`, 30_000);
    ok("HO-body-away", no && (await until1(async () => (await says(two)) === all(two), 10_000)), "…with its host away it says so in the row; once the host is back it's there", { no, said, now: (await says(two))?.slice(0, 100) });
    // (find goes into what isn't here)
    await ev(`(document.activeElement?.blur(), true)`); await K.send("Input.dispatchKeyEvent", { type: "keyDown", key: "f", code: "KeyF", windowsVirtualKeyCode: 70, modifiers: 2 }); await until(`!!document.querySelector(".sb-find input")?.getClientRects().length`, 5000);
    const cnt = `document.querySelector(".sb-find-count").textContent`; let fnd = false;
    // (its host's index may still be reading the chats made here)
    for (let t = Date.now(); !fnd && Date.now() - t < 30_000; await sleep(500)) { await ev(`(() => { const i = document.querySelector(".sb-find input"); i.value = "quokk"; i.dispatchEvent(new Event("input")); i.value = "quokka"; i.dispatchEvent(new Event("input")); return true; })()`); fnd = await seen(`${cnt} === "1 of 1"`, 3000); }
    ok("HO-find-left", fnd && (await seen(`(() => { const d = ${tool(`c${LATELY - 5}_3`)}, r = d?.getBoundingClientRect(); return !!d?.open && /quokka/.test(d.querySelector("pre.out")?.textContent) && r.bottom > 0 && r.top < innerHeight; })()`, 8000)), "find goes through what tools gave too: the row with the word opens, all of it there", { count: await ev(cnt), says: (await says(`c${LATELY - 5}_3`))?.slice(0, 80) });
    for (const type of ["keyDown", "keyUp"]) await K.send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  }

  // ---- …also in a chat kept here as it's drawn, without its events
  {
    const id = WORDY, END = `[...document.querySelectorAll("#log .msg")].some((m) => m.textContent.startsWith("Answer ${WORDIES}:"))`;
    await pick(id); await until(END, 8000); await quiet();
    await press(`document.querySelector(".rd-toggle [data-view=turns]")`); if (await ev(`!!document.querySelector(".rl-all")?.getClientRects().length`)) await press(`document.querySelector(".rl-all")`);
    await until1(async () => (await part()) === null, 20_000); await press(`document.querySelector(".rd-toggle [data-view=log]")`);
    const only = await until1(async () => { const [x] = await kept(id); return x?.last === last(id) && !x.part; }, 10_000);
    await fresh(); await pick(id); await until(END, 8000); await quiet();
    await ev(`(document.activeElement?.blur(), true)`); await K.send("Input.dispatchKeyEvent", { type: "keyDown", key: "f", code: "KeyF", windowsVirtualKeyCode: 70, modifiers: 2 }); await until(`!!document.querySelector(".sb-find input")?.getClientRects().length`, 5000);
    const row = `[...document.querySelectorAll("#log details.tool")].find((d) => d.dataset.k === "tool:c5_3")`; let there = false;
    for (let t = Date.now(); !there && Date.now() - t < 30_000; await sleep(500)) { await ev(`(() => { const i = document.querySelector(".sb-find input"); i.value = "womba"; i.dispatchEvent(new Event("input")); i.value = "wombat"; i.dispatchEvent(new Event("input")); return true; })()`); there = await seen(`document.querySelector(".sb-find-count").textContent === "1 of 1" && !!${row}?.open && /wombat/.test(${row}.querySelector("pre.out")?.textContent)`, 3000); }
    ok("HO-find-thread", only && there, "…also in a long chat that's kept here only as it's drawn", { only, count: await ev(`document.querySelector(".sb-find-count").textContent`), kept: await kept(id) });
    for (const type of ["keyDown", "keyUp"]) await K.send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  }

  // ---- far behind on a chat that's here: its end; while the person reads further up in it: that stays
  const add = async (id, a, b) => { const L = H.chats.get(id); for (let i = a; i <= b; i++) for (const [m, p] of workTurn(i, { body: 400 })) L.append(m, { ...p, conversation: id }); H.chats.send(id, { id: `behind${a}`, text: `one from elsewhere ${a}` }); await until1(() => !H.chats.isRunning(id), 10000); await sleep(200); };
  // (…what came since is read on, and nothing that's there goes)
  {
    const id = BIG(11);
    await show(id); await quiet(); await pick(SMALL); await sleep(300); await fresh(); await add(id, TURNS + 1, TURNS + 20);
    const n = calls.length, had = last(id) - 1000;
    await ev(`(() => { window.__drawn = []; const look = () => { const l = [...document.querySelectorAll("#log .user")]; if (l.some((u) => /Question ${TURNS}:/.test(u.textContent))) window.__drawn.push(l.length); else if (window.__drawn.length) window.__drawn.push(0); window.__looks = requestAnimationFrame(look); }; look(); return true; })()`);
    await pick(id);
    const o = await seen(`/one from elsewhere ${TURNS + 1}/.test(document.querySelector("#log").textContent) && ${atEnd}`, 10_000); await quiet();
    const d = await ev(`(cancelAnimationFrame(window.__looks), window.__drawn)`), q = await questions();
    ok("HO-behind-stays", o && d.length > 0 && d.every((x, i) => !i || x >= d[i - 1]) && inRow(q) && q.includes(TURNS) && q.at(-1) === TURNS + 20 && asked(id, n).every((p) => !p.end || p.before || p.after < had), "a day behind on a chat that's kept here: what was there stays there all along, and what came since is put after it", { d: d.filter((x, i) => x !== d[i - 1]), q: [q[0], q.at(-1)], asks: asked(id, n) });
    await wheel(-2500); await quiet();
    const x0 = await places();
    K.far.hold(true); K.far.cut(); await sleep(200); await add(id, TURNS + 21, TURNS + 40); K.far.hold(false);
    await seen(`document.querySelector("#threads .thost .conn")?.classList.contains("on") && /one from elsewhere ${TURNS + 21}/.test(document.querySelector("#log").textContent)`, 30000); await quiet();
    const x1 = await places();
    ok("HO-behind-reading", stayed(x0, x1) && /one from elsewhere/.test(await ev(`document.querySelector("#log").textContent`)), "…while they were reading further up in it: that stays in sight", { off: off(x0, x1) });
  }
  // (a host from before that leaves nothing out: only the end)
  at["chat.events"] = (p) => { delete p.brief; };
  {
    const id = BIG(1);
    // (left at its end)
    await pick(id); await until(LAST, 8000); await ev(`(document.querySelector("#log").scrollTop = 1e9, true)`); await sleep(500); await pick(SMALL); await sleep(300);
    await fresh(); await add(id, TURNS + 1, TURNS + 20);
    const before = last(id), n = calls.length;
    await pick(id);
    const o = await seen(`/one from elsewhere ${TURNS + 1}/.test(document.querySelector("#log").textContent) && ${atEnd}`, 8000);
    await quiet();
    ok("HO-behind", o && !!(await part()) && asked(id, n).every((p) => p.end) && inRow(await questions()), "far behind on a chat that's kept here: its end, and not all that came since", { asks: asked(id, n), p: await part(), before });
    await noAnchor();
    await wheel(-2500); await quiet();
    const x0 = await places();
    K.far.hold(true); K.far.cut(); await sleep(200);
    await add(id, TURNS + 21, TURNS + 40);
    K.far.hold(false);
    await seen(`document.querySelector("#threads .thost .conn")?.classList.contains("on")`, 30000); await quiet();
    const x1 = await places();
    ok("HO-reading", stayed(x0, x1) && (await ev(`document.querySelector("#past-jump button")?.getClientRects().length === 1`)), "…while they were reading further up in it: that stays in sight, with a way to the latest", { off: off(x0, x1), past: await ev(`window.__sbFind.past()`) });
    await press(`document.querySelector("#past-jump button")`);
    ok("HO-reading-latest", await seen(`/one from elsewhere ${TURNS + 21}/.test(document.querySelector("#log").textContent) && ${atEnd} && window.__sbFind.past() === null`, 8000), "…which goes there");
  }
});
