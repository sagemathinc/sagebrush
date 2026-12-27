// ci: web-artifacts.1 order=50 runner=bun chrome
// A permission prompt nobody answered, on the Agents page, with the scripted demo agent: a turn stopped meanwhile leaves
// it as "No answer" (never "Denied"), and another tab showing the chat says where to answer it; the same with a paired agent's.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-no-answer.mjs
import { spawn } from "node:child_process";
import { join } from "node:path";
import { startServe } from "../test-port.mjs";
import { browser, fakeAgent, pair } from "./a14-cases.mjs";

const here = new URL(".", import.meta.url).pathname;
let failures = 0;
const ok = (c, msg, detail) => { console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 800) : "")); if (!c) failures++; };

let server;
const sitePort = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const site = `http://127.0.0.1:${sitePort}`, url = `${site}/agents/?ui=next&speed=20&chat`;
const B = await browser({ plain: true });
const click = (P, sel) => P.ev(`(document.querySelector(${JSON.stringify(sel)}).click(), true)`);
/** The chat's cards: the buttons of each, or what it says instead of them. */
const cards = (P) => P.ev(`[...document.querySelectorAll('#log .attention')].map((a) => [...a.querySelectorAll('.att-actions button')].map((b) => b.textContent).join('/') || a.querySelector('.att-state')?.textContent)`);
// (a tab in the background draws nothing)
const until = async (P, want) => { await P.send("Page.bringToFront"); const at = `JSON.stringify([...document.querySelectorAll('#log .attention')].map((a) => [...a.querySelectorAll('.att-actions button')].map((b) => b.textContent).join('/') || a.querySelector('.att-state')?.textContent)) === ${JSON.stringify(JSON.stringify(want))}`; await P.until(at, 15000).catch(() => {}); return JSON.stringify(await cards(P)) === JSON.stringify(want); };
const ask = async (P) => { await P.draft("Please fix the failing tests in src/stats.py"); await click(P, "#send"); };
const ended = async (P) => { await P.send("Page.bringToFront"); await P.until(`document.querySelector('#stop').hidden`, 30000); };
try {
  const P = await B.tab();
  await P.navigate(url);
  await P.ev(`(localStorage.clear(), true)`);
  await P.navigate(url);
  await ask(P);
  ok(await until(P, ["Allow/Deny"]), "the tab where the turn runs asks", await cards(P));

  await new Promise((r) => setTimeout(r, 1000)); // (the chat is kept a moment after a change)
  const Q = await B.tab();
  await Q.navigate(await P.ev(`location.href`));
  ok(await until(Q, ["Answer it in the tab where this runs"]), "another tab with that chat says where to answer, and has no buttons that do nothing", await cards(Q));
  await P.ev(`([...document.querySelectorAll('#log .attention button')].find((b) => b.textContent === 'Allow').click(), true)`);
  ok((await until(P, ["Allowed"])) && (await until(Q, ["Allowed"])), "…allowed there, both say so", [await cards(P), await cards(Q)]);
  await ended(P);

  await ask(P);
  await until(P, ["Allowed", "Allow/Deny"]);
  await click(P, "#stop");
  await ended(P);
  ok((await until(P, ["Allowed", "No answer"])) && (await until(Q, ["Allowed", "No answer"])), "Stop while it asks: No answer, in both", [await cards(P), await cards(Q)]);

  await ask(P);
  await until(P, ["Allowed", "No answer", "Allow/Deny"]);
  await P.ev(`([...document.querySelectorAll('#log .attention button')].find((b) => b.textContent === 'Deny').click(), true)`);
  ok(await until(P, ["Allowed", "No answer", "Denied"]), "Deny: Denied", await cards(P));
  await ended(P);
  await P.navigate(url);
  ok(await until(P, ["Allowed", "No answer", "Denied"]), "…and after a reload the same", await cards(P));
  ok(!P.errors.length && !Q.errors.length, "no page errors", [P.errors, Q.errors]);

  // ---- a paired agent's: answered in the tab that is connected to it
  const A = fakeAgent({ name: "Claude", features: ["chat.resume"], log: "run-1" }), notes = () => A.notes.filter((m) => m.method === "chat.permission").map((m) => [m.params.request_id, m.params.behavior]);
  let seq = 0, asker = null;
  A.script = (m, send) => {
    if (m.method === "chat.message") asker = m.params;
    const p = m.params, say = (event) => send("turn.event", { conversation: asker.conversation, turn_id: "T1", in_reply_to: asker.id, seq: ++seq, event });
    if (m.method === "chat.resume") send("chat.replay", { conversation: p.conversation, instance: "run-1", last: 0, running: [], events: [], more: false });
    if (m.method === "chat.message") { say({ type: "turn_started" }); say({ type: "attention", id: "ask-1", kind: "permission", state: "open", title: "Run rm?", summary: "It asks." }); }
    // (as a real agent: the answer said back, and the turn goes on to its end)
    if (m.method === "chat.permission") { say({ type: "attention", id: "ask-1", kind: "permission", state: "denied", title: "Run rm?", summary: "It asks." }); say({ type: "turn_completed" }); }
  };
  const last = async (P, want) => { await P.send("Page.bringToFront"); for (let i = 0; i < 150 && (await cards(P)).at(-1) !== want; i++) await new Promise((r) => setTimeout(r, 100)); return (await cards(P)).at(-1) === want; };
  const X = await B.tab({ retry: true });
  await X.navigate(url);
  await pair(X, A, site);
  await X.draft("hello agent");
  await click(X, "#send");
  await X.until(`document.querySelectorAll('#log .att-actions button').length > 0`, 15000);
  const asked = await cards(X);
  await new Promise((r) => setTimeout(r, 1500));
  const Y = await B.tab();
  await Y.navigate(await X.ev(`location.href`));
  ok(/Deny/.test(asked.at(-1)) && (await last(Y, "Answer it in the tab where this runs")), "a paired agent's prompt: another tab says where to answer, without buttons", { asked, there: await cards(Y), log: await Y.ev(`document.querySelector('#log').innerText.slice(0, 300)`) });
  await X.send("Page.bringToFront");
  await X.ev(`([...document.querySelectorAll('#log .attention button')].find((b) => b.textContent === 'Deny').click(), true)`);
  ok((await last(X, "Denied")) && (await last(Y, "Denied")) && JSON.stringify(notes()) === '[["ask-1","deny"]]', "…answered in its own tab: the agent has it once, and both tabs say so", { x: await cards(X), y: await cards(Y), notes: notes() });
  ok(!X.errors.length && !Y.errors.length, "…no page errors", [X.errors, Y.errors]);
} catch (e) { ok(false, "the test ran to its end: " + e); } finally { await B.close(); server.kill(); }
if (failures) { console.log(`FAIL: ${failures}`); process.exit(1); }
console.log("ok: prompts nobody answered");
process.exit(0); // (the stand-in agent still listens)
