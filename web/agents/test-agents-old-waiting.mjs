// ci: web-artifacts.1 order=53 runner=bun chrome
// A chat as the page before this one wrote it, with two messages waiting (their queue was in that page's memory alone):
// opened in this one, on the classic page and the next UI (?ui=next), connected and not, each says "Not sent" with Send and
// Remove. And the keyboard: after Send or Remove the focus is on the next waiting message's button, or in the message box,
// never on the page's body, nor on the buttons of a turn's question below; and Enter held down presses the one button
// only: it answers no question and sends no draft. The built page (SAGEBRUSH_AGENTS=1), served by web/serve.py.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-old-waiting.mjs
import { spawn } from "node:child_process";
import { join } from "node:path";
import { startServe } from "../test-port.mjs";
import { browser, fakeAgent, pair } from "./a14-cases.mjs";

const here = new URL(".", import.meta.url).pathname;
let failures = 0, server;
const ok = (c, msg, detail) => { console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 1200) : "")); if (!c) failures++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const site = `http://127.0.0.1:${await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port}`;

const chat = { id: "c1", title: "first", entries: [{ kind: "user", id: "u1", text: "first", mode: "sent", time: 1 }, { kind: "turn", turn_id: "T1", state: "running", parts: [], tools: {}, attention: {}, started: 2, agent: "Claude", answers: "u1" }, { kind: "user", id: "u2", text: "waiting one", mode: "queued", time: 3 }, { kind: "user", id: "u3", text: "waiting two", mode: "queued", time: 4 }], artifacts: [], applied_seq: 1, agent: true, agent_instance: "a".repeat(16), agent_seq: 1 };
/** Written as the next UI's store of that page did (the classic page: its one record in localStorage, below). */
const SEED = `(async () => { const db = await new Promise((r, j) => { const q = indexedDB.open("sagebrush-agents-chats", 1); q.onsuccess = () => r(q.result); q.onerror = () => j(q.error); });
  const tx = db.transaction("threads", "readwrite"); tx.objectStore("threads").put({ id: "c1", rev: 1, at: Date.now(), json: ${JSON.stringify(JSON.stringify(chat))} }); await new Promise((r) => (tx.oncomplete = r)); db.close(); return true; })()`;
const row = (text) => `[...document.querySelectorAll('#log .user')].find((u) => u.textContent.includes(${JSON.stringify(text)}))`;
const says = (P, text) => P.ev(`(() => { const u = ${row(text)}; return u ? [u.querySelector('.tag')?.textContent ?? "", ...[...u.querySelectorAll('.att-actions button')].map((b) => b.textContent)] : null; })()`);
const focus = (P) => P.ev(`(() => { const a = document.activeElement, u = a.closest('.user'); return u ? a.textContent + ": " + u.querySelector('.bubble').textContent.trim() : a === document.body ? "body" : a.closest('.cm-editor, textarea, [contenteditable]') ? "message box" : a.outerHTML.slice(0, 200); })()`);
const BOX = `document.querySelector('.composer').innerText`;
const key = async (P, text, button, repeats = 0, modifiers = 0) => {
  await P.ev(`([...${row(text)}.querySelectorAll('.att-actions button')].find((b) => b.textContent === ${JSON.stringify(button)}).focus(), true)`);
  const enter = (type, o = {}) => P.send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, modifiers, ...(type === "keyDown" ? { text: "\r" } : {}), ...o });
  await enter("keyDown");
  for (let i = 0; i < repeats; i++) { await sleep(60); await enter("keyDown", { autoRepeat: true }); }
  await enter("keyUp");
  await sleep(700);
};

for (const next of [false, true]) for (const [paired, held] of [[false, false], [true, false], [true, true]]) {
  // (without Chrome's back/forward cache: a page left here right after its load would stay in it, holding the agent's
  //  connection, or its database half made, and the next page would wait for it; that isn't what this test is about)
  const B = await browser({ args: ["--disable-features=BackForwardCache"] }), A = fakeAgent({ features: ["chat.resume"], log: "b".repeat(16) }), at = `${next ? "the next UI" : "the classic page"}, ${held ? "a turn asking, Enter held down" : paired ? "connected" : "not connected"}`;
  try {
    const P = await B.tab({ retry: paired }), url = `${site}/agents/${next ? "?ui=next&chat" : ""}`;
    await P.navigate(url);
    if (paired) await pair(P, A, site, "3600000", true);
    await sleep(1000);
    if (next) await P.ev(SEED);
    else await P.send("Page.addScriptToEvaluateOnNewDocument", { source: `if (location.protocol === "http:" && !sessionStorage.__kept) { sessionStorage.__kept = "1"; localStorage.setItem("sagebrush-agents-preview-v1", ${JSON.stringify(JSON.stringify({ threads: [chat], current: "c1" }))}); }` });
    await P.send("Page.navigate", { url: "about:blank" });
    await sleep(500);
    await P.navigate(url);
    if (next) {
      await P.until(`[...document.querySelectorAll('#threads .thread')].some((x) => x.textContent.includes('first'))`);
      await P.ev(`([...document.querySelectorAll('#threads .thread')].find((x) => x.textContent.includes('first')).click(), true)`);
    }
    if (paired) await P.until(`document.querySelector('#connect').textContent === 'Connected'`, 30_000);
    await P.until(`!!${row("waiting two")}`);
    await sleep(1000);
    const both = [await says(P, "waiting one"), await says(P, "waiting two")];
    ok(both.every((x) => /^Not sent/.test(x?.[0]) && x[1] === "Send" && x[2] === "Remove") && !A.messages().length, `${at}: each message that waited says it wasn't sent, with Send and Remove`, both);
    if (held) {
      let seq = 0;
      const event = (e) => A.page.send(JSON.stringify({ jsonrpc: "2.0", method: "turn.event", params: { conversation: "c1", turn_id: "T9", seq: ++seq, event: e } }));
      event({ type: "turn_started" });
      event({ type: "attention", id: "ask", kind: "permission", state: "open", title: "Run rm?", summary: "It asks." });
      await P.until(`[...document.querySelectorAll('#log .att-actions button')].some((b) => b.textContent === 'Deny')`);
      await P.ev(`(document.querySelector('.composer .cm-content, .composer textarea, .composer [contenteditable=true]').focus(), true)`);
      await P.send("Input.insertText", { text: "my draft" });
      const answered = () => A.notes.filter((m) => m.method === "chat.permission").map((m) => m.params);
      ok((await P.ev(BOX)).includes("my draft"), `${at}: a draft is in the message box`);
      await key(P, "waiting one", "Remove", 8);
      ok((await says(P, "waiting one")) === null && (await focus(P)) === "Remove: waiting two" && !answered().length, `${at}: Remove: gone, the focus on the next one's button, that one still there, no question answered`, { focus: await focus(P), answered: answered() });
      // (Shift+Enter, which presses a button too, and in the message box sends)
      const before = await P.ev(BOX);
      await key(P, "waiting two", "Remove", 8, 8);
      ok((await says(P, "waiting two")) === null && (await focus(P)) === "message box" && !answered().length, `${at}: the last one removed: the focus in the message box, no question answered`, { focus: await focus(P), answered: answered() });
      ok((await P.ev(BOX)) === before && before.includes("my draft") && !A.messages().length, `${at}: the draft is as it was, not sent`, { before, now: await P.ev(BOX), sent: A.messages() });
      ok(!P.errors.length, `${at}: nothing thrown`, P.errors);
      continue;
    }
    await key(P, "waiting one", "Remove");
    ok((await says(P, "waiting one")) === null && (await focus(P)) === "Remove: waiting two", `${at}: Remove, by the keyboard: gone, the focus on the next one's button`, await focus(P));
    await key(P, "waiting two", "Send");
    const sent = A.messages().map((m) => m.text), now = await says(P, "waiting two");
    if (paired) ok(sent.join() === "waiting two" && now?.length === 1 && now[0] === "" && (await focus(P)) === "message box", `${at}: Send: it goes, once, and the focus is in the message box`, { sent, now, focus: await focus(P) });
    else {
      ok(/^Queued for Claude/.test(now?.[0]) && (await focus(P)) === "Send: waiting two", `${at}: Send: it waits for its agent, by name, the focus still on its button`, { now, focus: await focus(P) });
      await key(P, "waiting two", "Remove");
      ok((await says(P, "waiting two")) === null && (await focus(P)) === "message box", `${at}: the last one removed: the focus in the message box`, await focus(P));
    }
    ok(!P.errors.length, `${at}: nothing thrown`, P.errors);
  } catch (e) {
    ok(false, `${at}: it ran to its end`, String(e?.stack ?? e).slice(0, 900));
  } finally { await B.close(); A.stop(); }
}
server.kill();
console.log(failures ? `${failures} failed` : "all passed");
process.exit(failures ? 1 : 0);
