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
import { inParts } from "./test-parts.mjs";
import { browser, fakeAgent, pair } from "./a14-cases.mjs";

const here = new URL(".", import.meta.url).pathname;
const mine = await inParts(import.meta.url, 7, 56);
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
const B = await browser({ plain: true, args: ["--disable-features=BackForwardCache"] });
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
  for (const [i, gap] of [0, 100, 1000, 2000, 2500, 3000, 3500, 5000].entries()) {
    if (!mine(i % 2)) continue;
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

  if (mine(0)) {
    // ---- nothing running: no chat is written
    await sleep(3000);
    const puts = async () => [await P.ev("window.__puts"), await Q.ev("window.__puts")];
    const n0 = await puts();
    await sleep(10_000);
    const n1 = await puts();
    ok(n0[0] > 0 && n0.join() === n1.join(), "both tabs connected, nothing running: no chat written in ten seconds", { before: n0, after: n1 });
  }
  // ---- lost for good; then closed: the other tab keeps the message, says for whom, and sends it only as the person says
  if (mine(2)) for (const how of ["lost", "closed"]) {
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
  if (mine(3) || mine(4) || mine(5) || mine(6)) {
    // (the first agent's tab is closed by now, as above)
    if (!mine(2)) await B.send("Target.closeTarget", { targetId: P.targetId });
// (without `text`, what's in the box: once the box has the keyboard, which it's without for a moment as another tab's
    //  words come into it, and then till the message is in the chat, so what is stored after it is asked after a real send)
    const note = async (T, text) => {
      let sent = text;
      if (text) await T.draft(text);
      else {
        await T.until(`!document.body.classList.contains("first") && !!document.activeElement?.closest("#editor")?.querySelector("textarea")`);
        // (all of the box, not only the paragraph being written)
        sent = await box(T);
        if (!sent) throw new Error("nothing in the box to send");
      }
      for (const type of ["keyDown", "keyUp"]) await T.send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, modifiers: 2 });
      await T.until(`[...document.querySelectorAll('.user')].some((u) => u.textContent.replace(/\\s+/g, "").includes(${JSON.stringify(sent.replace(/\s+/g, ""))}))`);
    };
    const goTo = async (T, id) => { await front(T); await T.until(`!!document.querySelector('#threads .thread[data-thread="${id}"]')`); await T.ev(`(document.querySelector('#threads .thread[data-thread="${id}"]').click(), true)`); await T.until(`document.querySelector("#threads .thread.on")?.dataset.thread === "${id}"`); await sleep(200); };
    const tab = async () => { const T = await B.tab(); await T.navigate(`${site}/agents/?ui=next&chat`); await T.until(`!!document.querySelector("#editor")`); return T; };
    const box = (T) => T.ev(`[...document.querySelectorAll("#editor .mb-block, #editor textarea")].map((e) => e.value ?? e.innerText).join(" ").replace(/\\s+/g, " ").trim()`), shows = async (T, want, ms = 8000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(50)) if ((await box(T)) === want) return true; return false; };
    const kept = (T) => T.ev(`localStorage.getItem("sagebrush-agents-drafts-v1") + (localStorage.getItem("sb-host-early-v1") ?? "")`);
    const again = async (T) => { await front(T); await T.send("Page.reload"); await sleep(300); await T.until(`document.readyState === "complete" && !!document.querySelector("#editor")`); };
    let S = await tab(), T;
    if (mine(3)) {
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
    }
    // (a second tab's words are kept by the rules of any draft)
    const MAX = 512 * 1024, TOTAL = 2 * MAX, EARLY = "sb-host-early-v1", beside = async () => JSON.parse(await S.ev(`localStorage.getItem("${EARLY}") ?? "[]"`)), stored = async () => JSON.parse(await S.ev(`localStorage.getItem("sagebrush-agents-drafts-v1") ?? "{}"`));
    const unkept = (T) => T.ev(`(() => { const n = document.querySelector('#draft-unkept'); return n?.checkVisibility() ? n.textContent : ''; })()`), size = async () => JSON.stringify(await stored()).length + JSON.stringify(await beside()).length;
    const shut = async (T) => { await B.send("Target.closeTarget", { targetId: T.targetId }); await until("the tab closed", async () => !(await B.send("Target.getTargets")).targetInfos.some((t) => t.targetId === T.targetId)); await sleep(500); };
    // (a long text reaches out of the window: its box is opened by a click on its block, not on a place; one paragraph after
    //  another taken out, so the text is all there is)
    const put = async (T, text) => { await front(T); await T.until(`!!document.querySelector("#editor textarea, #editor .mb-block")`); await T.ev(`(document.querySelector("#editor textarea") ?? (document.querySelector("#editor .mb-block").click(), 0), true)`); await T.until(`!!document.querySelector("#editor textarea")`); while (await T.ev(`(() => { const b = document.querySelector("#editor .mb-block"); if (!b) return false; b.click(); document.querySelector("#editor textarea").select(); return true; })()`)) await T.key("Backspace", { windowsVirtualKeyCode: 8 }); await T.ev(`(document.querySelector("#editor textarea").select(), true)`); if (text) await T.send("Input.insertText", { text }); else await T.key("Backspace", { windowsVirtualKeyCode: 8 }); };
    // (and stored, as the draft or beside another tab's, or said not to be: a long text takes a loaded computer seconds)
    const fill = async (T, text) => { await put(T, text); await sleep(500); if (text) await until("the text stored, or said not to be", async () => (await T.ev(`((id, text) => JSON.parse(localStorage.getItem("sagebrush-agents-drafts-v1") ?? "{}")[id] === text || JSON.parse(localStorage.getItem("${EARLY}") ?? "[]").some((e) => e.chat === id && e.text === text))(document.querySelector("#threads .thread.on")?.dataset.thread, ${JSON.stringify(text)})`)) || !!(await unkept(T))); };
    /** a new chat with a draft in the first tab, and in `n` others words of their own there */
    const inTabs = async (title, first, ...others) => { await front(S); await newChat(S); await note(S, title); await sleep(800); const id = await S.ev(`document.querySelector("#threads .thread.on").dataset.thread`), all = []; for (const _ of others) { const T = await tab(); await goTo(T, id); all.push(T); } await fill(S, first); for (const [i, T] of all.entries()) await fill(T, others[i]); return { id, all }; };
    /** another chat shown, and this one again, faster than a draft is written */
    const quick = async (T, id) => { await T.ev(`([...document.querySelectorAll("#threads .thread")].find((x) => x.dataset.thread !== ${JSON.stringify(id)}).click(), true)`); await sleep(40); await T.ev(`(document.querySelector('#threads .thread[data-thread="${id}"]').click(), true)`); };
    if (mine(3)) {
      const { id, all: [U] } = await inTabs("erased", "first", "two");
      await put(U, ""); await quick(U, id); await sleep(100);
      const now = await box(U); await sleep(600);
      ok(now === "" && !(await beside()).length, "one's own words erased, another chat shown and this one again at once: they don't come back", [now, await beside()]);
      await fill(U, "two"); await put(U, "two revised"); await quick(U, id); await sleep(700);
      ok(await box(U) === "two revised" && (await beside()).map((e) => e.text).join() === "two revised", "…nor beside what they were changed to", [await box(U), await beside()]);
      await shut(U); await again(S);
      ok(await shows(S, "first two revised") && !(await beside()).length, "…and both tabs' last words are in the draft then", await box(S));
    }
    if (mine(3)) {
      const { id, all: [U, V] } = await inTabs("merged", "first", "second", "third");
      await shut(U); await front(V); await V.ev(`([...document.querySelectorAll("#threads .thread")].find((x) => x.dataset.thread !== ${JSON.stringify(id)}).click(), true)`); await sleep(400); await goTo(V, id);
      const both = await shows(V, "third second");
      await V.draft(""); await note(V); await sleep(600); const gone = await box(V) === ""; await again(S);
      ok(both && gone && await shows(S, "first") && !(await beside()).length, "a closed tab's words taken into another's and sent there: only the first tab's come back", [both, await box(S), await beside()]);
      await shut(V);
    }
    if (mine(4)) {
      const n = Math.floor(MAX * 0.53), { all: [U] } = await inTabs("long", "a".repeat(n), "b".repeat(n));
      await shut(U); await again(S);
      const both = await S.until(`[...document.querySelectorAll("#editor .mb-block, #editor textarea")].map((e) => e.value ?? e.innerText).join("").includes("b")`).then(() => true, () => false), waits = (await beside()).length, told = await unkept(S);
      await S.draft(""); await note(S); await sleep(700); await again(S); await sleep(500);
      ok(told === "", "…which is not said to be gone after a reload, as both come back then", told);
      ok(both && waits === 1 && await box(S) === "" && !(await beside()).length, "two that are too long together: both are back, and once sent neither is", [both, waits, (await box(S)).length, (await beside()).length]);
    }
    if (mine(4)) {
      const { all: [U] } = await inTabs("grown", "first", "second");
      await fill(U, "second" + "x".repeat(MAX)); await shut(U); await again(S);
      ok(await shows(S, "first second"), "a second tab's words grown too long to be kept: the last copy that wasn't is", (await box(S)).slice(0, 80));
    }
    if (mine(5)) {
      const { id, all: [U] } = await inTabs("deleted", "first", "second");
      await shut(U); await front(S);
      await S.ev(`(window.confirm = () => true, document.querySelector('#threads .trow:has([data-thread="${id}"]) .thread-more').click(), [...document.querySelectorAll(".tmenu button")].find((b) => b.textContent === "Delete").click(), true)`); await sleep(500);
      await S.ev(`([...document.querySelectorAll("dialog[open] button")].find((b) => /^Delete/.test(b.textContent))?.click(), true)`); await S.until(`!document.querySelector('#threads [data-thread="${id}"]')`);
      await newChat(S); await fill(S, "another chat"); await sleep(400);
      ok(!(await beside()).length && !(id in (await stored())), "a deleted chat: neither tab's words stay", [await beside(), await stored()]);
      // (and don't hold the page: deleted in another tab as Home is shown here, over the chat they were just typed in)
      const D = await tab(); await front(S); await newChat(S); await put(S, "words of one that goes");
      const g = await S.ev(`document.querySelector("#threads .thread.on").dataset.thread`);
      await S.ev(`(document.querySelector("#brand").click(), true)`); await sleep(700); await front(D);
      await D.until(`!!document.querySelector('#threads [data-thread="${g}"]')`);
      await D.ev(`(window.confirm = () => true, document.querySelector('#threads .trow:has([data-thread="${g}"]) .thread-more').click(), [...document.querySelectorAll(".tmenu button")].find((b) => b.textContent === "Delete").click(), true)`);
      // (stored before the tab is closed: a deletion still waiting then is told to the next page that loads, not to one open)
      await D.until(`!document.querySelector('#threads [data-thread="${g}"]')`); await D.until(`window.__sbChatStore.read().then((r) => r.deleted.includes("${g}"))`);
      await shut(D); await front(S); await S.until(`!document.querySelector('#threads [data-thread="${g}"]')`);
      await S.ev(`(document.querySelector("#threads [data-thread]").click(), true)`); await sleep(500);
      ok((await S.ev(`dispatchEvent(new Event("beforeunload", { cancelable: true }))`)) === true, "a chat deleted with words in its box: the page can be left without a question", await stored());
    }
    if (mine(5)) {
      const { all: [U] } = await inTabs("a month", "first", "second");
      await shut(U); await S.ev(`(localStorage.setItem("${EARLY}", JSON.stringify(JSON.parse(localStorage.getItem("${EARLY}")).map((e) => ({ ...e, at: e.at - 31 * 86400000 })))), true)`); await again(S);
      ok(await shows(S, "first second"), "a month later a second tab's words are there still, as any draft is", await box(S));
    }
    if (mine(5)) {
      const { all: [U, V] } = await inTabs("in order", "first", "second", "third");
      for (const T of [V, U]) { await front(T); await T.navigate("about:blank").catch(() => {}); await sleep(400); }
      await again(S);
      ok(await shows(S, "first second third"), "in the order they were typed, whichever tab is closed first", await box(S));
      await shut(U); await shut(V);
    }
    if (mine(3)) {
      // (three chats' words that have no room together: the last one typed isn't kept, and stays in the page)
      const ids = [], len = (T) => T.ev(`[...document.querySelectorAll("#editor textarea, #editor .mb-block")].map((e) => e.value ?? e.innerText).join("").length`);
      for (const [w, n] of [["A log", 90000], ["B log", 80000], ["C log", 60000]]) { await newChat(S); await note(S, `chat of ${w}`); await sleep(600); ids.push(await S.ev(`document.querySelector("#threads .thread.on").dataset.thread`)); await fill(S, w.repeat(n)); await sleep(500); }
      const last = await unkept(S); await goTo(S, ids[0]);
      const first = [await len(S), await unkept(S)]; await goTo(S, ids[2]);
      const back = [await len(S), await unkept(S)], d = await stored();
      ok(/no more room.*isn't kept.*Send it, make it shorter, or clear an old draft.*loses it/.test(last) && first.join() === "450000," && back.join() === `300000,${last}` && d[ids[0]]?.length === 450000 && d[ids[1]]?.length === 400000 && !(ids[2] in d) && await size() <= TOTAL, "three long texts in three chats: the one there's no room for stays in its box, which says so and what to do; the stored ones stay", [last, first, back, await size()]);
      // (room again: it isn't written by itself, only as the person types there; then an earlier version is stored)
      await goTo(S, ids[1]); await put(S, ""); await sleep(600); const free = !(ids[2] in (await stored())); await goTo(S, ids[2]); const still = await unkept(S);
      await fill(S, "C log".repeat(60001)); await sleep(500); const now = [(await stored())[ids[2]]?.length, await unkept(S)];
      ok(free && still === last && now.join() === "300005,", "…with room again it's kept once it's typed in, not before, and that it isn't is no longer said", [free, still, now]);
      await fill(S, "C log".repeat(130000)); await sleep(500); const older = await unkept(S);
      ok(/too long to be kept.*Send it or make it shorter.*brings back only an older version/.test(older) && (await stored())[ids[2]]?.length === 300005, "…grown too long: its last version that had room stays, and it's said that a reload brings that one", older);
      for (const id of ids) { await goTo(S, id); await put(S, ""); await sleep(400); }
    }
    if (mine(5)) {
      const { all: [U, V] } = await inTabs("three long", "first " + "a".repeat(400000), "second " + "b".repeat(400000), "third " + "c".repeat(400000));
      ok(await size() <= TOTAL && await unkept(U) === "" && /no more room/.test(await unkept(V)), "three tabs' long texts in one chat: no more than there's room for is kept, and the third tab says so", [await size(), await unkept(U), await unkept(V)]);
      // (the second tab's words are in this box then too, and go with it)
      await shut(U); await shut(V); await again(S); await sleep(500); await put(S, ""); await sleep(500);
      ok(!(await beside()).length, "…and emptied once they're closed, none of them stays", (await beside()).map((e) => e.text.length));
    }
    if (mine(5)) {
      // (typed, and both pages left before their drafts' timer)
      const { all: [U, V] } = await inTabs("in order at once", "first", "", "");
      await put(U, "second"); await put(V, "third");
      await V.navigate("about:blank").catch(() => {}); await U.navigate("about:blank").catch(() => {}); await sleep(400);
      await again(S);
      ok(await shows(S, "first second third"), "…also with both left as soon as they're typed", await box(S));
      await shut(U); await shut(V); await front(S); await put(S, ""); await sleep(500);
    }
    if (mine(3)) {
      // (seven chats' drafts, and an eighth's in two tabs, which all have room once those two are one)
      const total = TOTAL, k = total / 524288;
      const { id, all: [U] } = await inTabs("in the room there is", "a".repeat(20000 * k), "b".repeat(1000));
      const ids = await S.ev(`[...document.querySelectorAll("#threads .thread")].map((x) => x.dataset.thread).filter((x) => x !== "${id}")`), seven = ids.slice(0, 7);
      const own = (await stored())[id];
      await S.ev(`(localStorage.setItem("sagebrush-agents-drafts-v1", JSON.stringify({ ...Object.fromEntries(${JSON.stringify(seven)}.map((x, i) => [x, String(i).repeat(${60000 * k} + i)])), "${id}": "a".repeat(${20000 * k}) })), true)`);
      // (put there past the page, so without what its tabs know each other's writes by: the other one sees it before it writes)
      await until("the drafts put there seen in the other tab", () => U.ev(`(JSON.parse(localStorage.getItem("sagebrush-agents-drafts-v1") ?? "{}")["${seven[6]}"] ?? "").length === ${60000 * k + 6}`));
      await fill(U, "b".repeat(45000 * k)); await shut(U); await again(S);
      await sleep(1500);
      const d = await stored(), now = JSON.stringify(d).length + JSON.stringify(await beside()).length;
      ok(seven.length === 7 && own.length === 20000 * k && seven.every((x, i) => d[x]?.length === 60000 * k + i) && d[id]?.length === 65000 * k + 2 && now <= total, "two tabs' words made one: no other chat's draft goes for the room they had apart", [seven.map((x) => d[x]?.length), d[id]?.length, now, total]);
      await S.ev(`(localStorage.setItem("sagebrush-agents-drafts-v1", "{}"), true)`); await front(S); await newChat(S); await sleep(500);
    }
    if (mine(3)) {
      // (a draft that has room, and another chat's in two tabs, whose two are one after a reload)
      await newChat(S); await note(S, "roomy"); await sleep(600); const a = await S.ev(`document.querySelector("#threads .thread.on").dataset.thread`); await fill(S, "A log".repeat(6000));
      const { id, all: [U] } = await inTabs("one of two", "B log".repeat(2000), "C log".repeat(102000));
      await shut(U); await again(S); await sleep(1500); await goTo(S, a);
      const n = (await box(S)).length, d = await stored();
      ok(n === 30000 && d[a]?.length === 30000 && d[id]?.length === 520002, "a long text of a closed tab joined to the draft: another chat's draft stays", [n, d[a]?.length, d[id]?.length]);
      for (const x of [a, id]) { await goTo(S, x); await put(S, ""); await sleep(400); }
    }
    if (mine(4) || mine(6)) {
      // (what's stored stays, whatever another tab types; and nothing that was changed or sent comes back)
      const chats = async (...titles) => { const l = []; for (const t of titles) { await front(S); await newChat(S); await note(S, t); await sleep(500); l.push(await S.ev(`document.querySelector("#threads .thread.on").dataset.thread`)); } return l; };
      const write = async (T, id, text) => { await goTo(T, id); await fill(T, text); for (const t = Date.now(); Date.now() - t < 30000 && ((await stored())[id] ?? "") !== text && !(await unkept(T)); ) await sleep(100); await sleep(200); }, len = (T) => T.ev(`[...document.querySelectorAll("#editor textarea, #editor .mb-block")].map((e) => e.value ?? e.innerText).join("").length`);
      const show = async (T, id) => { await goTo(T, id); await sleep(300); }, A = "A log".repeat(90000), B1 = "B log".repeat(80000), C = "C log".repeat(60000);
      const paras = (T) => T.ev(`document.querySelectorAll("#editor .mb > *").length`);
      for (const [i, how] of ["changed", "sent", "typed again", "left"].entries()) {
        if (!mine(4 + (i >> 1) * 2)) continue;
        const [a, b, c] = await chats(`first, ${how}`, `beside it, ${how}`, `and more, ${how}`);
        await write(S, a, how === "left" ? A : "keep this");
        const U = await tab(); await show(U, a);
        // (stored before the other tab types: two tabs' writes at the same moment are another matter)
        if (how !== "left") await write(U, a, "keep this\n\n" + A);
        await write(S, b, B1); await write(S, c, C);
        const full = [(await stored())[a]?.length, (await stored())[b]?.length, c in (await stored()), await unkept(U), /no more room/.test(await unkept(S))];
        const kept = JSON.stringify(full) === JSON.stringify([how === "left" ? 450000 : 450011, 400000, false, "", true]);
        if (how === "left") {
          // (the tab it was typed in loaded again, another draft cleared, and the tab that shows it goes to another chat and back)
          //  (the page asks first, as it has a text that isn't stored; the browser lets it once a person used it, a key, say)
          let asked = 0; const h = (m) => { if (m.sessionId === S.sessionId && m.method === "Page.javascriptDialogOpening") { asked++; void S.send("Page.handleJavaScriptDialog", { accept: true }); } };
          B.handlers.add(h); await front(S); await S.key("End", { windowsVirtualKeyCode: 35 }); await again(S); B.handlers.delete(h); await write(S, c, ""); await show(U, b); await show(U, a); const n = await len(U);
          await shut(U); await show(S, a);
          ok(kept && asked === 1 && n === 450000 && await len(S) === 450000, "a long draft two tabs show: the one it was typed in loaded again, it's in the other over a switch, and in both after", [full, asked, n, await len(S)]);
        } else {
          await show(S, a); const both = [await len(S), await paras(S)];
          if (how === "sent") { await S.ev(`((document.querySelector("#editor textarea") ?? (document.querySelector("#editor .mb-block").click(), document.querySelector("#editor textarea"))).focus(), true)`); await note(S, ""); await sleep(1500); }
          else await fill(S, how === "changed" ? "keep this" : "something else");
          await write(S, c, ""); await sleep(600); const d = await stored(); await again(S); await show(S, a);
          const s = await box(S); await show(U, b); await show(U, a); const u = await box(U), want = how === "sent" ? "" : how === "changed" ? "keep this" : "something else";
          ok(kept && both[0] >= 450009 && (d[a] ?? "") === want && s === want && u === want, `a draft another tab made long, ${how} in this one: the long one doesn't come back in either, with room again and loaded again`, [full, both, d[a]?.length, s.length, u.length]);
          await shut(U);
        }
        for (const x of [a, b, c]) await write(S, x, "");
      }
    }
    if (mine(6)) {
      // (a long text pasted, and the page then busy laying it out, for longer than the browser waits for a tab that's closed)
      const { all: [U] } = await inTabs("pasted", "first", "");
      await U.ev(`(addEventListener("input", () => setTimeout(() => { for (const t = Date.now(); Date.now() - t < 4000; ); }), { once: true }), true)`);
      await put(U, "pasted ".repeat(3000).trim()); await shut(U);
      const there = (await beside()).map((e) => e.text.length).join(); await again(S);
      ok(there === "20999" && await shows(S, "first " + "pasted ".repeat(3000).trim()), "a long text pasted, and the tab closed at once on a slow computer: it's kept", [there, (await box(S)).slice(0, 40)]);
      await put(S, ""); await sleep(600);
    }
    if (mine(6)) {
      // (the browser's own paste, over a text of the same length that differs from it in seven letters)
      const long = (x) => "pasted ".repeat(1500) + x + " pasted".repeat(1500), { all: [U] } = await inTabs("pasted over", "first", long("xxxxxxx"));
      await B.send("Browser.grantPermissions", { origin: site, permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"] });
      const all = await U.ev(`(async () => { await navigator.clipboard.writeText(${JSON.stringify(long("yyyyyyy"))}); const t = document.querySelector("#editor textarea"); t.focus(); t.select(); addEventListener("paste", () => { localStorage.setItem("test-pasted", "1"); setTimeout(() => { for (const t = Date.now(); Date.now() - t < 4000; ); }); }, { once: true }); return t.selectionEnd - t.selectionStart; })()`);
      // (the key is answered only once the page is done)
      void U.send("Input.dispatchKeyEvent", { type: "keyDown", key: "v", code: "KeyV", modifiers: 2, windowsVirtualKeyCode: 86, commands: ["paste"] }).catch(() => {});
      await until("the text pasted", () => S.ev(`localStorage.getItem("test-pasted") === "1"`)); await shut(U); await S.ev(`(localStorage.removeItem("test-pasted"), true)`);
      const there = (await beside()).map((e) => [e.text.length, e.text.slice(10500, 10507)]).join(); await again(S);
      ok(all === 21007 && there === "21007,yyyyyyy" && await shows(S, "first " + long("yyyyyyy")), "…also pasted over a text that is almost the same", [all, there, (await box(S)).length]);
      await put(S, ""); await sleep(600);
    }
    if (mine(6)) {
      // (nine chats' words of other pages, each near the limit)
      const ids = await S.ev(`[...document.querySelectorAll("#threads .thread")].map((x) => x.dataset.thread).filter((x) => x !== document.querySelector("#threads .thread.on").dataset.thread)`), total = TOTAL, each = Math.ceil(total / ids.length) - 100;
      await S.ev(`(localStorage.setItem("${EARLY}", JSON.stringify(${JSON.stringify(ids)}.map((chat, i) => ({ chat, page: "p" + i, of: "", at: Date.now(), text: String.fromCharCode(97 + i).repeat(${each} + i) })))), true)`);
      await fill(S, "own words ".repeat(300));
      const [d, e] = [JSON.stringify(await stored()), JSON.stringify(await beside())];
      ok(ids.length > 4 && d.length + e.length <= total && (await beside()).length === ids.length && !d.includes("own words") && /no more room/.test(await unkept(S)), "drafts and other tabs' words have one limit together: what's stored stays, and what's typed is said not to be kept", [ids.length, d.length, e.length, total, await unkept(S)]);
      await S.ev(`(localStorage.removeItem("${EARLY}"), true)`);
    }
    if (mine(3) || S.errors.length) ok(!S.errors.length && !T?.errors.length, "neither tab threw", [S.errors, T?.errors]);
  }
  if (mine(0) || P.errors.length || Q.errors.length) ok(!P.errors.length && !Q.errors.length, "no page threw", [P.errors, Q.errors]);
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
