// ci: web-runner-sync.1 order=21 runner=bun chrome
// Two tabs of one browser on the next UI (?ui=next), each paired with an agent of its own (two stand-ins of a14-cases.mjs,
// each keeping a log), over the chats they share. A message queued for the first agent goes to that one alone, once,
// however long it is lost; with it lost for good or its tab closed, the other tab says for whom the message waits, and
// sends it only when the person presses its Send; Remove takes it out of both. And with nothing running, neither tab writes
// a chat in ten seconds. The built page (SAGEBRUSH_AGENTS=1), served by web/serve.py.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-two-tabs.mjs
import { spawn } from "node:child_process";
import { join } from "node:path";
import { startServe } from "../test-port.mjs";
import { browser, fakeAgent, pair } from "./a14-cases.mjs";

const here = new URL(".", import.meta.url).pathname;
let failures = 0;
const ok = (c, msg, detail) => { console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 1200) : "")); if (!c) failures++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, f, ms = 30_000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(25)) if (await f()) return; throw new Error("never: " + what); };

let server;
const site = `http://127.0.0.1:${await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port}`;
/** An agent that keeps its log: a message begins a turn, which goes on until the test ends it (end). */
const agent = (name, run) => {
  const A = fakeAgent({ name, features: ["chat.resume"], log: run }), log = [];
  const of = new Map(); // (each turn's message)
  let seq = 0, n = 0, out = () => {};
  A.got = [];
  A.turns = new Map(); // (by conversation)
  const put = (method, params) => { const e = { seq: ++seq, method, params }; log.push(e); return e; };
  const say = (conversation, turn_id, event) => { const e = put("turn.event", { conversation, turn_id, ...(of.has(turn_id) ? { in_reply_to: of.get(turn_id) } : {}), event }); try { out("turn.event", { ...e.params, seq: e.seq }); } catch {} };
  A.end = (text) => { const C = A.got.find((m) => m.text === text).conversation, id = A.turns.get(C); A.turns.delete(C); say(C, id, { type: "turn_finished", outcome: "completed" }); };
  A.texts = () => A.got.map((m) => m.text);
  A.script = (m, send) => {
    out = send;
    const p = m.params;
    if (m.method === "chat.resume") {
      const same = !p.instance || p.instance === run, events = log.filter((e) => e.params.conversation === p.conversation && (!same || e.seq > p.after));
      send("chat.replay", { conversation: p.conversation, instance: run, last: events.at(-1)?.seq ?? 0, ...(same ? {} : { reset: true }), running: A.turns.has(p.conversation) ? [A.turns.get(p.conversation)] : [], events, done: true });
    }
    if (m.method === "chat.message") {
      A.got.push(p);
      put("chat.message", p);
      const id = `${run[0]}-T${++n}`;
      A.turns.set(p.conversation, id);
      of.set(id, p.id);
      say(p.conversation, id, { type: "turn_started" });
      say(p.conversation, id, { type: "text_delta", message: "m", revision: 0, text: "answer to " + p.text });
    }
  };
  return A;
};
const WRITES = `(() => { const p = IDBObjectStore.prototype.put; window.__puts = 0; IDBObjectStore.prototype.put = function (...a) { if (a[0] && typeof a[0].json === "string") window.__puts++; return p.apply(this, a); }; })()`;
const open = async (B, A, retry = true) => {
  const P = await B.tab({ retry });
  await P.send("Page.addScriptToEvaluateOnNewDocument", { source: WRITES });
  await P.navigate(`${site}/agents/?ui=next&chat`);
  await pair(P, A, site);
  await P.ev(`(document.querySelector('#home [data-home=chat]')?.offsetParent && document.querySelector('#home [data-home=chat]').click(), true)`);
  return P;
};
const front = (P) => P.send("Page.bringToFront");
const send = async (P, text) => { await P.draft(text); await P.ev(`(document.querySelector('#send').click(), true)`); };
/** Queue, by the composer's key (Alt+Enter). */
const queue = async (P, text) => {
  await P.draft(text);
  for (const type of ["keyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, modifiers: 1, ...(type === "keyDown" ? { text: "\r" } : {}) });
  await P.until(`[...document.querySelectorAll('.user')].some((u) => u.textContent.includes(${JSON.stringify(text)}) && /Queued/.test(u.textContent))`);
};
const row = (text) => `[...document.querySelectorAll('.user')].find((u) => u.textContent.includes(${JSON.stringify(text)}))`;
/** Shows the chat with this message in the tab (its list names a chat by its first message). */
const show = async (P, title, text) => {
  await front(P);
  await P.ev(`([...document.querySelectorAll('#threads .thread')].find((x) => x.textContent.includes(${JSON.stringify(title)}))?.click(), true)`);
  await P.until(`!!${row(text)}`);
};
const press = (P, text, button) => P.ev(`(() => { const b = [...${row(text)}.querySelectorAll('button')].find((b) => b.textContent === ${JSON.stringify(button)}); b?.click(); return !!b; })()`);
const newChat = (P) => P.ev(`(document.querySelector('#new').click(), true)`);

const C1 = agent("Claude", "1".repeat(16)), C2 = agent("Other agent", "2".repeat(16));
// (without Chrome's back/forward cache, as test-agents-old-waiting.mjs)
const B = await browser({ args: ["--disable-features=BackForwardCache"] });
try {
  let P = await open(B, C1);
  await send(P, "first");
  await until("the first message", () => C1.texts().includes("first"));
  C1.end("first");
  await sleep(1000);
  const Q = await open(B, C2);
  await newChat(Q);
  await sleep(500);

  // ---- lost, and back: at once, while the other tab hasn't looked yet, as it looks, and long after
  for (const gap of [0, 100, 1000, 2000, 2500, 3000, 3500, 5000]) {
    const m1 = `job ${gap}`, m2 = `secret ${gap} for Claude`;
    await front(P);
    await newChat(P);
    await send(P, m1);
    await until(m1, () => C1.texts().includes(m1));
    await queue(P, m2);
    await sleep(gap % 1000 ? 100 : 700);
    C1.stop();
    // (its turn ends meanwhile)
    await sleep(gap / 2);
    C1.end(m1);
    await sleep(gap / 2);
    C1.restart();
    await until(`${m2} at its agent`, () => C1.texts().includes(m2), 60_000);
    await sleep(1500);
    ok(C1.texts().filter((x) => x === m2).length === 1 && !C2.got.length, `its agent lost for ${gap} ms: the queued message goes to it, once, and not to the other tab's`, { claude: C1.texts(), other: C2.texts() });
    C1.end(m2);
    await sleep(500);
  }

  // ---- nothing running: no chat is written
  await sleep(3000);
  const puts = async () => [await P.ev("window.__puts"), await Q.ev("window.__puts")];
  const n0 = await puts();
  await sleep(10_000);
  const n1 = await puts();
  ok(n0[0] > 0 && n0.join() === n1.join(), "both tabs connected, nothing running: no chat written in ten seconds", { before: n0, after: n1 });

  // ---- lost for good; then closed: the other tab keeps the message, says for whom, and sends it only as the person says
  for (const how of ["lost", "closed"]) {
    const m1 = `job ${how}`, m2 = `secret ${how} for Claude`, m3 = `also ${how} for Claude`;
    await front(P);
    await newChat(P);
    await send(P, m1);
    await until(m1, () => C1.texts().includes(m1));
    await queue(P, m2);
    await queue(P, m3);
    await sleep(1500);
    if (how === "lost") C1.stop(); else await B.send("Target.closeTarget", { targetId: P.targetId });
    await sleep(7000);
    ok(!C2.got.some((m) => /for Claude/.test(m.text) && m.text.includes(how)), `the first agent ${how}: nothing queued for it is sent to the other`, C2.texts());
    await show(Q, m1, m2);
    // (a tab gone without a word is said to be at work for a while: a closed one says that it goes)
    await Q.until(`[...${row(m2)}.querySelectorAll('.att-actions button')].length === 2`, 20_000);
    const says = await Q.ev(`[${row(m2)}.textContent, ...[...${row(m2)}.querySelectorAll('.att-actions button')].map((b) => b.textContent)]`);
    ok(/Queued for Claude/.test(says[0]) && says[1] === "Send to Other agent" && says[2] === "Remove", "…the tab says for whom it waits, with Send and Remove", says);
    ok(await press(Q, m3, "Remove"), "Remove pressed");
    await Q.until(`!${row(m3)}`);
    ok(await press(Q, m2, "Send to Other agent"), "Send pressed");
    await until("the message at the other agent", () => C2.texts().includes(m2));
    await sleep(1000);
    ok(C2.texts().filter((x) => x === m2).length === 1 && !C2.texts().includes(m3) && (await Q.ev(`!/Queued|Not sent/.test(${row(m2)}.textContent)`)), "…the person's Send sends it, once; the one removed is gone", C2.texts());
    C2.end(m2);
    C1.end(m1);
    if (how === "lost") {
      C1.restart();
      await front(P);
      await P.until(`document.querySelector('#connect').textContent === 'Connected'`, 60_000);
      await sleep(3000);
      ok(!C1.texts().includes(m2) && !C1.texts().includes(m3) && (await P.ev(`!${row(m3)} && !/Queued|Not sent/.test(${row(m2)}.textContent)`)), "its own agent back: neither goes there too, and that tab shows the same", C1.texts());
    }
  }
  // ---- one chat in two tabs, words typed in both: none of them is lost
  // (no agent in these tabs, so a note is what goes: the box is emptied as by any message)
  {
    const note = async (T, text) => { if (text) await T.draft(text); for (const type of ["keyDown", "keyUp"]) await T.send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, modifiers: 2 }); if (text) await T.until(`!!${row(text)}`); };
    const goTo = async (T, id) => { await front(T); await T.until(`!!document.querySelector('#threads .thread[data-thread="${id}"]')`); await T.ev(`(document.querySelector('#threads .thread[data-thread="${id}"]').click(), true)`); await T.until(`document.querySelector("#threads .thread.on")?.dataset.thread === "${id}"`); await sleep(200); };
    const tab = async () => { const T = await B.tab(); await T.navigate(`${site}/agents/?ui=next&chat`); await T.until(`!!document.querySelector("#editor")`); return T; };
    const box = (T) => T.ev(`[...document.querySelectorAll("#editor .mb-block, #editor textarea")].map((e) => e.value ?? e.innerText).join(" ").replace(/\\s+/g, " ").trim()`), shows = async (T, want, ms = 8000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(50)) if ((await box(T)) === want) return true; return false; };
    const kept = (T) => T.ev(`localStorage.getItem("sagebrush-agents-drafts-v1") + (localStorage.getItem("sb-host-early-v1") ?? "")`);
    const again = async (T) => { await front(T); await T.send("Page.reload"); await sleep(300); await T.until(`document.readyState === "complete" && !!document.querySelector("#editor")`); };
    let S = await tab(), T;
    await front(S); await newChat(S); await note(S, "shared chat"); await sleep(1000);
    const chat = await S.ev(`document.querySelector("#threads .thread.on").dataset.thread`);
    T = await tab(); await goTo(T, chat);
    await front(S); await S.draft("a careful draft"); await sleep(600);
    await front(T); await note(T, "a quick one"); await sleep(600);
    const after = await kept(T);
    await again(S);
    ok(after.includes("a careful draft") && await shows(S, "a careful draft"), "a message sent in another tab, where the draft was never shown: the draft stays, back after a reload", [after, await box(S)]);
    ok(await box(T) === "", "…and the other tab's box is empty after it");
    // (typed in both; the second closed, its words come below the first's)
    await front(T); await T.draft("typed in the other"); await sleep(600);
    const two = await kept(T);
    await again(S);
    ok(two.includes("a careful draft") && two.includes("typed in the other") && await shows(S, "a careful draft") && await box(T) === "typed in the other", "typed in both tabs: both are kept, each shows its own", [two, await box(S), await box(T)]);
    await front(T); await newChat(T); await sleep(300); await goTo(T, chat);
    ok(await box(T) === "typed in the other", "…also after another chat was shown there", await box(T));
    await again(T);
    ok(await shows(T, "a careful draft typed in the other"), "…that one loaded again: its words below the draft", await box(T));
    // (sent where both are: gone in the storage; the first tab's own words sent: nothing comes back)
    await note(T); await sleep(600);
    const sent = await kept(T);
    await again(T);
    ok(!/careful|typed in the other/.test(sent) && await shows(T, ""), "sent there: neither comes back", [sent, await box(T)]);
    await front(S); await S.draft("own words, sent"); await sleep(600); await note(S); await sleep(600);
    ok(!/own words/.test(await kept(S)), "a draft of a tab's own is gone once it's sent");
    // (the tab whose draft is stored gone, what's typed in the other is the draft then)
    await S.draft("first"); await sleep(600); await front(T); await T.draft("second"); await sleep(600);
    await front(S); await note(S, "first"); await sleep(600);
    await B.send("Target.closeTarget", { targetId: T.targetId }); await sleep(600);
    await again(S);
    ok(await shows(S, "second"), "the first sent and the second tab closed: its words are the chat's draft", [await kept(S), await box(S)]);
    // (a second tab's words are kept by the rules of any draft)
    const MAX = 512 * 1024, TOTAL = 2 * MAX, EARLY = "sb-host-early-v1", beside = async () => JSON.parse(await S.ev(`localStorage.getItem("${EARLY}") ?? "[]"`)), stored = async () => JSON.parse(await S.ev(`localStorage.getItem("sagebrush-agents-drafts-v1") ?? "{}"`));
    const unkept = (T) => T.ev(`(() => { const n = document.querySelector('#draft-unkept'); return n?.checkVisibility() ? n.textContent : ''; })()`), size = async () => JSON.stringify(await stored()).length + JSON.stringify(await beside()).length;
    const shut = async (T) => { await B.send("Target.closeTarget", { targetId: T.targetId }); await sleep(500); };
    // (a long text reaches out of the window: its box is opened by a click on its block, not on a place)
    const put = async (T, text) => { await front(T); await T.until(`!!document.querySelector("#editor textarea, #editor .mb-block")`); await T.ev(`(document.querySelector("#editor textarea") ?? (document.querySelector("#editor .mb-block").click(), 0), true)`); await T.until(`!!document.querySelector("#editor textarea")`); await T.ev(`(document.querySelector("#editor textarea").select(), true)`); if (text) await T.send("Input.insertText", { text }); else await T.key("Backspace", { windowsVirtualKeyCode: 8 }); };
    const fill = async (T, text) => { await put(T, text); await sleep(500); };
    /** a new chat with a draft in the first tab, and in `n` others words of their own there */
    const inTabs = async (title, first, ...others) => { await front(S); await newChat(S); await note(S, title); await sleep(800); const id = await S.ev(`document.querySelector("#threads .thread.on").dataset.thread`), all = []; for (const _ of others) { const T = await tab(); await goTo(T, id); all.push(T); } await fill(S, first); for (const [i, T] of all.entries()) await fill(T, others[i]); return { id, all }; };
    /** another chat shown, and this one again, faster than a draft is written */
    const quick = async (T, id) => { await T.ev(`([...document.querySelectorAll("#threads .thread")].find((x) => x.dataset.thread !== ${JSON.stringify(id)}).click(), true)`); await sleep(40); await T.ev(`(document.querySelector('#threads .thread[data-thread="${id}"]').click(), true)`); };
    {
      const { id, all: [U] } = await inTabs("erased", "first", "two");
      await put(U, ""); await quick(U, id); await sleep(100);
      const now = await box(U); await sleep(600);
      ok(now === "" && !(await beside()).length, "one's own words erased, another chat shown and this one again at once: they don't come back", [now, await beside()]);
      await fill(U, "two"); await put(U, "two revised"); await quick(U, id); await sleep(700);
      ok(await box(U) === "two revised" && (await beside()).map((e) => e.text).join() === "two revised", "…nor beside what they were changed to", [await box(U), await beside()]);
      await shut(U); await again(S);
      ok(await shows(S, "first two revised") && !(await beside()).length, "…and both tabs' last words are in the draft then", await box(S));
    }
    {
      const { id, all: [U, V] } = await inTabs("merged", "first", "second", "third");
      await shut(U); await front(V); await V.ev(`([...document.querySelectorAll("#threads .thread")].find((x) => x.dataset.thread !== ${JSON.stringify(id)}).click(), true)`); await sleep(400); await goTo(V, id);
      const both = await shows(V, "third second");
      await V.draft(""); await note(V); await sleep(600); const gone = await box(V) === ""; await again(S);
      ok(both && gone && await shows(S, "first") && !(await beside()).length, "a closed tab's words taken into another's and sent there: only the first tab's come back", [both, await box(S), await beside()]);
      await shut(V);
    }
    {
      const n = Math.floor(MAX * 0.53), { all: [U] } = await inTabs("long", "a".repeat(n), "b".repeat(n));
      await shut(U); await again(S);
      const both = await S.until(`[...document.querySelectorAll("#editor .mb-block, #editor textarea")].map((e) => e.value ?? e.innerText).join("").includes("b")`).then(() => true, () => false), waits = (await beside()).length, told = await unkept(S);
      await S.draft(""); await note(S); await sleep(700); await again(S); await sleep(500);
      ok(told === "", "…which is not said to be gone after a reload, as both come back then", told);
      ok(both && waits === 1 && await box(S) === "" && !(await beside()).length, "two that are too long together: both are back, and once sent neither is", [both, waits, (await box(S)).length, (await beside()).length]);
    }
    {
      const { all: [U] } = await inTabs("grown", "first", "second");
      await fill(U, "second" + "x".repeat(MAX)); await shut(U); await again(S);
      ok(await shows(S, "first second"), "a second tab's words grown too long to be kept: the last copy that wasn't is", (await box(S)).slice(0, 80));
    }
    {
      const { id, all: [U] } = await inTabs("deleted", "first", "second");
      await shut(U); await front(S);
      await S.ev(`(window.confirm = () => true, document.querySelector('#threads .trow:has([data-thread="${id}"]) .thread-more').click(), [...document.querySelectorAll(".tmenu button")].find((b) => b.textContent === "Delete").click(), true)`); await sleep(500);
      await S.ev(`([...document.querySelectorAll("dialog[open] button")].find((b) => /^Delete/.test(b.textContent))?.click(), true)`); await S.until(`!document.querySelector('#threads [data-thread="${id}"]')`);
      await newChat(S); await fill(S, "another chat"); await sleep(400);
      ok(!(await beside()).length && !(id in (await stored())), "a deleted chat: neither tab's words stay", [await beside(), await stored()]);
    }
    {
      const { all: [U] } = await inTabs("a month", "first", "second");
      await shut(U); await S.ev(`(localStorage.setItem("${EARLY}", JSON.stringify(JSON.parse(localStorage.getItem("${EARLY}")).map((e) => ({ ...e, at: e.at - 31 * 86400000 })))), true)`); await again(S);
      ok(await shows(S, "first second"), "a month later a second tab's words are there still, as any draft is", await box(S));
    }
    {
      const { all: [U, V] } = await inTabs("in order", "first", "second", "third");
      for (const T of [V, U]) { await front(T); await T.navigate("about:blank").catch(() => {}); await sleep(400); }
      await again(S);
      ok(await shows(S, "first second third"), "in the order they were typed, whichever tab is closed first", await box(S));
      await shut(U); await shut(V);
    }
    {
      // (three chats' words that have no room together: the longest isn't kept, and stays in the page)
      const ids = [];
      for (const [w, n] of [["A log", 90000], ["B log", 80000], ["C log", 60000]]) { await newChat(S); await note(S, `chat of ${w}`); await sleep(600); ids.push(await S.ev(`document.querySelector("#threads .thread.on").dataset.thread`)); await fill(S, w.repeat(n)); await sleep(500); }
      const last = await unkept(S); await goTo(S, ids[0]);
      const back = await S.ev(`[...document.querySelectorAll("#editor textarea, #editor .mb-block")].map((e) => e.value ?? e.innerText).join("").length`), says = await unkept(S);
      ok(back >= 450000 && last === "" && /no more room/.test(says) && await size() <= TOTAL, "three long texts in three chats: the one there's no room for stays in its box, and that it isn't kept is said there", [back, last, says, await size()]);
      for (const id of ids) { await goTo(S, id); await put(S, ""); await sleep(400); }
    }
    {
      const { all: [U, V] } = await inTabs("three long", "first " + "a".repeat(400000), "second " + "b".repeat(400000), "third " + "c".repeat(400000));
      ok(await size() <= TOTAL && await unkept(U) === "" && /no more room/.test(await unkept(V)), "three tabs' long texts in one chat: no more than there's room for is kept, and the third tab says so", [await size(), await unkept(U), await unkept(V)]);
      await shut(U); await shut(V); await front(S); await put(S, ""); await sleep(500);
    }
    {
      // (typed, and both pages left before their drafts' timer)
      const { all: [U, V] } = await inTabs("in order at once", "first", "", "");
      await put(U, "second"); await put(V, "third");
      await V.navigate("about:blank").catch(() => {}); await U.navigate("about:blank").catch(() => {}); await sleep(400);
      await again(S);
      ok(await shows(S, "first second third"), "…also with both left as soon as they're typed", await box(S));
      await shut(U); await shut(V); await front(S); await put(S, ""); await sleep(500);
    }
    {
      // (seven chats' drafts, and an eighth's in two tabs, which all have room once those two are one)
      const total = TOTAL, k = total / 524288;
      const { id, all: [U] } = await inTabs("in the room there is", "a".repeat(20000 * k), "b".repeat(1000));
      const ids = await S.ev(`[...document.querySelectorAll("#threads .thread")].map((x) => x.dataset.thread).filter((x) => x !== "${id}")`), seven = ids.slice(0, 7);
      const own = (await stored())[id];
      await S.ev(`(localStorage.setItem("sagebrush-agents-drafts-v1", JSON.stringify({ ...Object.fromEntries(${JSON.stringify(seven)}.map((x, i) => [x, String(i).repeat(${60000 * k} + i)])), "${id}": "a".repeat(${20000 * k}) })), true)`);
      await fill(U, "b".repeat(45000 * k)); await shut(U); await again(S);
      await sleep(1500);
      const d = await stored(), now = JSON.stringify(d).length + JSON.stringify(await beside()).length;
      ok(seven.length === 7 && own.length === 20000 * k && seven.every((x, i) => d[x]?.length === 60000 * k + i) && d[id]?.length === 65000 * k + 2 && now <= total, "two tabs' words made one: no other chat's draft goes for the room they had apart", [seven.map((x) => d[x]?.length), d[id]?.length, now, total]);
      await S.ev(`(localStorage.setItem("sagebrush-agents-drafts-v1", "{}"), true)`); await front(S); await newChat(S); await sleep(500);
    }
    {
      // (a draft that has room, and another chat's in two tabs, whose two are one after a reload)
      await newChat(S); await note(S, "roomy"); await sleep(600); const a = await S.ev(`document.querySelector("#threads .thread.on").dataset.thread`); await fill(S, "A log".repeat(6000));
      const { id, all: [U] } = await inTabs("one of two", "B log".repeat(2000), "C log".repeat(102000));
      await shut(U); await again(S); await sleep(1500); await goTo(S, a);
      const n = (await box(S)).length, d = await stored();
      ok(n === 30000 && d[a]?.length === 30000 && d[id]?.length === 520002, "a long text of a closed tab joined to the draft: another chat's draft stays", [n, d[a]?.length, d[id]?.length]);
      for (const x of [a, id]) { await goTo(S, x); await put(S, ""); await sleep(400); }
    }
    {
      // (another tab has no room for what was typed here: it stays here, and is said not to be kept)
      const long = "A log".repeat(90000), len = (T) => T.ev(`[...document.querySelectorAll("#editor textarea, #editor .mb-block")].map((e) => e.value ?? e.innerText).join("").length`);
      await newChat(S); await note(S, "typed here"); await sleep(600); const a = await S.ev(`document.querySelector("#threads .thread.on").dataset.thread`); await fill(S, long); await sleep(500);
      const { id, all: [U] } = await inTabs("in the other tab", "B log".repeat(80000), "C log".repeat(60000));
      await sleep(500); const out = !((await stored())[a]);
      await goTo(S, a); const back = await len(S), says = await unkept(S);
      ok(out && back === 450000 && /no more room/.test(says), "a long text another tab had no room for stays in the tab it was typed in, which says that it isn't kept", [out, back, says]);
      // (once there's room it's kept again; sent in the other tab, it's gone in both)
      await goTo(U, id); await put(U, ""); await sleep(500); await goTo(S, id); await put(S, ""); await sleep(600);
      const again1 = (await stored())[a]?.length;
      await goTo(U, a); const there = await len(U); await put(U, ""); await note(U, "sent there"); await sleep(600);
      await goTo(S, a); const s1 = await box(S);
      ok(again1 === 450000 && there === 450000 && s1 === "" && await unkept(S) === "", "…with room again it's kept; and sent in the other tab, it doesn't come back in this one", [again1, there, s1.slice(0, 40), await unkept(S)]);
      // (in the box as it goes; then its chat deleted in the other tab)
      await newChat(S); await note(S, "a third"); await sleep(600); const c = await S.ev(`document.querySelector("#threads .thread.on").dataset.thread`); await fill(S, "E log".repeat(24000)); await goTo(S, a);
      await fill(S, long); await sleep(500);
      await goTo(U, id); await fill(U, "D log".repeat(100000)); await sleep(700);
      const out2 = !((await stored())[a]), says2 = await unkept(S); await goTo(S, id); await sleep(300); await goTo(S, a);
      ok(out2 && /no more room/.test(says2) && await len(S) === 450000, "…one in the box as it goes: said at once, and there after another chat", [out2, says2, await len(S)]);
      await goTo(S, id); await front(U);
      await U.ev(`(window.confirm = () => true, document.querySelector('#threads .trow:has([data-thread="${a}"]) .thread-more').click(), [...document.querySelectorAll(".tmenu button")].find((b) => b.textContent === "Delete").click(), true)`); await sleep(500);
      await U.ev(`([...document.querySelectorAll("dialog[open] button")].find((b) => /^Delete/.test(b.textContent))?.click(), true)`); await S.until(`!document.querySelector('#threads [data-thread="${a}"]')`);
      await goTo(U, id); await put(U, ""); await sleep(600); await fill(S, "short"); await sleep(300); const d = await stored(); await again(S); await sleep(800);
      ok(!(a in d) && !(a in (await stored())) && await S.ev(`!document.querySelector('#threads [data-thread="${a}"]')`), "…and its chat deleted in the other tab: neither comes back", Object.keys(d));
      await shut(U); for (const x of [id, c]) { await goTo(S, x); await put(S, ""); await sleep(500); }
    }
    {
      // (a tab that only shows a draft another tab has no room for: it never writes it, whatever is typed or sent later)
      const chats = async (...titles) => { const l = []; for (const t of titles) { await front(S); await newChat(S); await note(S, t); await sleep(500); l.push(await S.ev(`document.querySelector("#threads .thread.on").dataset.thread`)); } return l; };
      const write = async (id, text) => { await goTo(S, id); await fill(S, text); await sleep(400); }, len = async (T) => (await box(T)).length;
      const show = async (T, id) => { await goTo(T, id); await sleep(300); };
      for (const how of ["shortened", "sent"]) {
        const [a, b, c] = await chats(`only shown, ${how}`, `beside it, ${how}`, `and more, ${how}`);
        await write(a, "keep this" + "A log".repeat(90000));
        const U = await tab(); await show(U, a); const saw = await len(U);
        await write(b, "B log".repeat(80000)); await write(c, "C log".repeat(60000));
        const out = !(a in (await stored()));
        if (how === "shortened") await show(U, b);
        await write(c, "");
        if (how === "shortened") {
          await write(a, "keep this"); await again(U); await again(S); await show(S, a); await show(U, a);
          ok(saw === 450009 && out && await box(S) === "keep this" && await box(U) === "keep this" && (await stored())[a] === "keep this", "a long draft another tab showed, shortened where it was typed: both loaded again, it stays short", [saw, out, await len(S), await len(U)]);
        } else {
          await show(S, a);
          await S.ev(`((document.querySelector("#editor textarea") ?? (document.querySelector("#editor .mb-block").click(), document.querySelector("#editor textarea"))).focus(), true)`);
          await note(S, ""); await sleep(1500); const went = await len(S) === 0;
          const line = await unkept(U);
          ok(line === "", "…sent: a tab that shows it still doesn't say there's no room for it", line);
          await show(U, b); await show(U, a); const back = await len(U); await again(U); await show(U, a);
          ok(saw === 450009 && out && went && back === 0 && await len(U) === 0 && !(a in (await stored())), "…and it doesn't come back there, nor after a reload", [saw, out, went, back, await len(U)]);
        }
        await shut(U); for (const x of [a, b, c]) await write(x, "");
      }
    }
    {
      // (nine chats' words of other pages, each near the limit)
      const ids = await S.ev(`[...document.querySelectorAll("#threads .thread")].map((x) => x.dataset.thread).filter((x) => x !== document.querySelector("#threads .thread.on").dataset.thread)`), total = TOTAL, each = Math.ceil(total / ids.length) - 100;
      await S.ev(`(localStorage.setItem("${EARLY}", JSON.stringify(${JSON.stringify(ids)}.map((chat, i) => ({ chat, page: "p" + i, of: "", at: Date.now(), text: String.fromCharCode(97 + i).repeat(${each} + i) })))), true)`);
      await fill(S, "own words ".repeat(300));
      const [d, e] = [JSON.stringify(await stored()), JSON.stringify(await beside())];
      ok(ids.length > 4 && d.length + e.length <= total && (await beside()).length === ids.length - 1 && d.includes("own words"), "drafts and other tabs' words have one limit together: the longest goes", [ids.length, d.length, e.length, total]);
      await S.ev(`(localStorage.removeItem("${EARLY}"), true)`);
    }
    ok(!S.errors.length && !T.errors.length, "neither tab threw", [S.errors, T.errors]);
  }
  ok(!P.errors.length && !Q.errors.length, "no page threw", [P.errors, Q.errors]);
} catch (e) {
  ok(false, "it ran to its end", String(e?.stack ?? e).slice(0, 900));
} finally {
  await B.close();
  C1.stop();
  C2.stop();
  server.kill();
}
console.log(failures ? `${failures} failed` : "all passed");
process.exit(failures ? 1 : 0);
