// ci: web-artifacts.1 order=48 runner=bun chrome
// The next UI's places (?ui=next, page/home.ts) while a paired agent's turn runs: the person goes Home, the connection is
// lost and made again, and the agent's log comes back in two parts with a live event between them. Home stays as it is
// (its place, its tabs, the address) while the chat gets the text, each part once and in the log's order, and the
// artifact as the chat's own; the chat, opened again, shows them and its turn running, to its end. The built page
// (SAGEBRUSH_AGENTS=1), served by web/serve.py; the agent is the stand-in of a14-cases.mjs, its chats scripted here.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-replay-places.mjs
import { spawn } from "node:child_process";
import { join } from "node:path";
import { startServe } from "../test-port.mjs";
import { browser, fakeAgent, pair } from "./a14-cases.mjs";

const here = new URL(".", import.meta.url).pathname;
let failures = 0;
const ok = (c, msg, detail) => { console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 900) : "")); if (!c) failures++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const RUN = "cccccccccccccccc", TURN = "t-places";

let server;
const site = `http://127.0.0.1:${await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port}`;
const A = fakeAgent({ features: ["chat.resume"], log: RUN });
const got = [];
let send = null;
A.script = (m, out) => { send = out; got.push(m); };
/** The n-th message of this method the page has sent (bounded). */
const heard = async (method, n = 1) => {
  for (const t = Date.now(); Date.now() - t < 20000; await sleep(25)) { const ms = got.filter((m) => m.method === method); if (ms.length >= n) return ms[n - 1].params; }
  throw new Error(`the page never sent ${method} (${n})`);
};
// (without Chrome's back/forward cache, as test-agents-old-waiting.mjs)
const B = await browser({ plain: true, args: ["--disable-features=BackForwardCache"] });
try {
  const P = await B.tab();
  await P.navigate(`${site}/agents/?ui=next&chat`);
  await pair(P, A, site);
  await P.ev(`(document.querySelector('#home [data-home=chat]')?.offsetParent && document.querySelector('#home [data-home=chat]').click(), true)`);
  await P.until(`!document.body.classList.contains('file-main')`);
  await P.draft("a long job");
  await P.ev(`(document.querySelector('#send').click(), true)`);
  const { conversation, id } = await heard("chat.message");
  const event = (seq, e) => ({ seq, method: "turn.event", params: { conversation, turn_id: TURN, event: e } });
  const live = (seq, e) => send("turn.event", { ...event(seq, e).params, seq });
  const text = (t) => ({ type: "text_delta", message: "m", revision: 0, text: t });
  live(2, { type: "turn_started" });
  live(3, text("one "));
  await P.until(`document.querySelector('.turn')?.textContent.includes('one') && !document.querySelector('#stop').hidden`);

  // ---- Home, then the connection lost and made again
  await P.ev(`(document.querySelector('#chat-close').click(), true)`);
  await P.until(`document.body.classList.contains('file-main')`);
  const place = () => P.ev(`({ home: document.body.classList.contains('file-main'), search: location.search, tabs: [...document.querySelectorAll('#artifacts [data-tab]')].map((t) => t.dataset.tab), pane: document.body.classList.contains('has-artifact') })`);
  const chat = () => P.ev(`(async () => { await window.__sbChatStore.flush(); const s = await window.__sbChatStore.read(); const t = s.threads.find((t) => t.id === ${JSON.stringify(conversation)}), r = t?.entries.find((e) => e.turn_id === ${JSON.stringify(TURN)}); return t && { text: r?.parts.filter((p) => p.kind === "message").map((p) => p.text).join("|"), outcome: r?.outcome ?? null, arts: t.artifacts.map((a) => a.id), users: t.entries.filter((e) => e.kind === "user").length, seq: t.agent_seq, gap: t.agent_gap ?? null }; })()`);
  const before = await place();
  ok(before.home && !before.pane && /^\?home/.test(before.search), "Home while the chat's turn runs", before);
  await A.kick();
  await P.until(`/^Reconnect/.test(document.querySelector('#conn-act').textContent.trim())`);
  await P.ev(`(document.querySelector('#conn-act').click(), true)`);
  const asked = await heard("chat.resume");
  ok(asked.conversation === conversation && asked.after === 3 && asked.instance === RUN, "connected again, the page asks for the log after what it has, from Home", asked);
  const art = { type: "artifact", id: "plan", kind: "markdown", title: "The plan", body: "# The plan" };
  send("chat.replay", { conversation, instance: RUN, last: 6, running: [TURN], done: false, events: [event(4, text("two ")), event(5, art)] });
  live(7, text("four"));
  await sleep(500);
  const mid = await place();
  ok(JSON.stringify(mid) === JSON.stringify(before), "the log's first part, with an artifact, and a live event: Home is as it was", mid);
  send("chat.replay", { conversation, instance: RUN, last: 6, running: [TURN], done: true, events: [event(6, text("three "))] });
  await sleep(800);
  const after = await place(), c = await chat();
  ok(JSON.stringify(after) === JSON.stringify(before), "…and its last part: Home still, no tab of the chat's in it", after);
  ok(c?.text === "one two three four" && c.outcome === null && c.arts.join() === "plan" && c.users === 1 && c.seq === 7 && c.gap === null, "the chat has the text in the log's order, each part once, its artifact, and its turn still running", c);

  // ---- the chat again
  await P.ev(`(document.querySelector('#threads .thread').click(), true)`);
  await P.until(`!document.body.classList.contains('file-main')`);
  const shown = await P.ev(`({ text: document.querySelector('.turn')?.textContent ?? '', stop: !document.querySelector('#stop').hidden, users: document.querySelectorAll('.user').length })`);
  ok(shown.text.includes("one two three four") && shown.text.includes("The plan") && shown.stop && shown.users === 1, "the chat, opened again: the whole answer, its artifact, Stop shown", shown);
  live(8, { type: "turn_finished", outcome: "completed" });
  await P.until(`document.querySelector('#stop').hidden`);
  const end = await chat();
  ok(end.outcome === "completed" && end.text === "one two three four" && got.filter((m) => m.method === "chat.message").length === 1 && got.find((m) => m.method === "chat.message").params.id === id, "…and it ends as the agent says, the message sent once", end);
  ok(P.errors.length === 0, "no page errors", P.errors);
} catch (e) {
  ok(false, "the test ran to its end: " + (e?.stack ?? e));
} finally {
  await B.close();
  A.stop();
  server.kill();
}
console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
