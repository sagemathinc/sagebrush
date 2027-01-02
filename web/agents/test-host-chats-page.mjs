// ci: web-runner order=612 runner=bun chrome
// A host's chats in the Agents page (page/host-chats.ts), in headless Chromium against the assembled host
// (host/src/main.ts) with the stand-in agents: pairing over loopback from the host's link, then the host's chats
// window: a new chat, a message and its reply drawn as the page draws every chat, Stop and the steer switch while a
// turn runs, a message queued behind a running turn, the model menu (the host's choices), what the agent asked the
// person (ask_person) and its answer, and the chat list per host.
//   CHROME=google-chrome bun web/agents/test-host-chats-page.mjs
import "../own-home.mjs";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { browser } from "./a14-cases.mjs";
import { pairingUrl } from "../../host/src/link/pair-link.ts";
import { Beats } from "../../host/src/beat.ts";
import { chatId, synthChat } from "../../host/test/synth-chats.mjs";
import { startHost } from "../../host/test/host-yes.mjs";
import { VerbTable } from "../../host/src/verbs.ts";
import { check, tempHome, until } from "../../host/test/kit.mjs";

const here = new URL(".", import.meta.url).pathname;
const { ok, done } = check("host-chats-page");
const built = await Bun.build({ entrypoints: [join(here, "test-host-chats-page-entry.ts")], target: "browser", format: "esm", define: { __SB_RELAYS__: "[]" } });
if (!built.success) throw new Error("the test entry didn't build: " + built.logs.join("\n"));
const js = await built.outputs[0].text();
const html = `<!doctype html><html><head><link rel="stylesheet" href="/page.css"></head><body><div class="top"><span class="top-actions"></span></div><div id="toast" hidden></div><script>window.said = []; new MutationObserver(() => { const t = document.querySelector("#toast").textContent; if (t) said.push(t); }).observe(document.querySelector("#toast"), { childList: true });</script><script type="module" src="/entry.js"></script></body></html>`;
// (the page's own styles, so the window is laid out as it is on the page)
const page = await Bun.file(join(here, "index.html")).text();
const css = [...page.matchAll(/<style>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join("\n");
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (r) => { const p = new URL(r.url).pathname; return p === "/entry.js" ? new Response(js, { headers: { "content-type": "text/javascript" } }) : p === "/page.css" ? new Response(css, { headers: { "content-type": "text/css" } }) : new Response(html, { headers: { "content-type": "text/html" } }); } });
const site = `http://127.0.0.1:${server.port}`;

const home = tempHome();
const STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
const hostLog = [];
const hostOpts = { dir: join(home, "state"), name: "lab box", work: join(home, "work"), origins: [site], site, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: (x) => { hostLog.push(String(x)); } };
let H = startHost({ ...hostOpts, port: 0 });

const B = await browser();
const seen = async (P, expr, ms = 10_000) => { try { await P.until(expr, ms); return true; } catch { return false; } };
const click = (P, sel) => P.ev(`(document.querySelector(${JSON.stringify(sel)}).click(), true)`);
const type = (P, text) => P.ev(`(() => { const f = document.querySelector(".hc-text"); f.value = ${JSON.stringify(text)}; document.querySelector(".hc-compose").requestSubmit(); return true; })()`);
/** No turn runs: the host's own word first, then the window's (its Stop follows the host's list, which is told a little after). */
const idle = async (P, ms = 10_000) => { const t = Date.now(); return (await until(() => H.chats.list().every((c) => !c.running), ms)) && (await seen(P, `document.querySelector(".hc-stop").hidden`, Math.max(1, ms - (Date.now() - t)))); };
/** What the agent was given, turn by turn, and how often a message was in it. */
const given = () => { const f = `${process.env.STUB_LOG}.told`; return existsSync(f) ? readFileSync(f, "utf8").trim().split("\n").filter(Boolean).map((x) => JSON.parse(x).text) : []; };
const times = (text) => given().flatMap((x) => x.split("\n\n")).filter((x) => x === text).length;
/** What a message that didn't run as expected left, on both sides: the window (its last lines, the message box, the notices it
 *  gave), the host's list and queue, the chat's log there, what its agent was given, and what the host logged since `from`. */
const tells = async (P, from) => {
  const say = (what, x) => console.log(`     ${what}: ${typeof x === "string" ? x : JSON.stringify(x)}`), tail = (f, n) => (existsSync(f) ? readFileSync(f, "utf8").trim().split("\n").slice(-n) : []);
  say("window", await P.ev(`(() => { const q = (s) => document.querySelector(s); return { lines: q(".hc-log").innerText.trim().split(/\\n+/).slice(-14), box: q(".hc-text").value, steer: q(".hc-steer").checked, stop: !q(".hc-stop").hidden, state: q(".hc-state").textContent, notices: window.said }; })()`).catch((e) => String(e)));
  for (const c of H.chats.list()) {
    say("host", { id: c.id, running: c.running, turn: c.turn, queued: c.queued, waiting: H.chats.waitingIds(c.id) });
    const dir = join(hostOpts.dir, "chats", c.id), chunks = join(dir, "chunks");
    const log = [...(existsSync(chunks) ? readdirSync(chunks).sort().slice(-3) : []).flatMap((f) => tail(join(chunks, f), 30)), ...tail(join(dir, "live.jsonl"), 30)].filter(Boolean).slice(-30);
    for (const x of log) say("log", x.slice(0, 260));
  }
  for (const x of tail(`${process.env.STUB_LOG}.told`, 5)) say("agent was given", x.slice(0, 260));
  for (const x of hostLog.slice(from).slice(-12)) say("host's own log", x.slice(0, 260));
};
try {
  const P = await B.tab();
  const n = P.loads;
  await P.send("Page.navigate", { url: site + "/" });
  for (const t = Date.now(); P.loads === n && Date.now() - t < 10_000; ) await new Promise((r) => setTimeout(r, 50));
  await P.until(`window.ready === true`, 10_000);
  const { query } = H.transport.pairing();
  const paired = await P.ev(`t.pair(${JSON.stringify(pairingUrl(site, query))})`);
  ok(paired?.id === H.transport.keys.id, "the page pairs with the host over loopback, from its link", paired);

  // (from the Hosts list: the host's row has Chats)
  await P.ev(`(t.hosts(), true)`);
  ok(await seen(P, `!!document.querySelector(".sb-hosts-list .sb-chats")`, 5000), "H-1: the Hosts list: the paired host, with Chats");
  await click(P, ".sb-hosts-list .sb-chats");
  ok(await seen(P, `!!document.querySelector("dialog.sb-hostchats[open]") && /Chats on lab box/.test(document.querySelector(".sb-hostchats h3").textContent)`), "C-1: the host's chats window opens, named for the host");
  ok(await seen(P, `/No chats on lab box yet/.test(document.querySelector(".hc-list").textContent) && document.querySelector(".hc-state").textContent === ""`), "C-2: connected, no chats yet");

  await click(P, ".hc-create");
  ok(await seen(P, `document.querySelectorAll(".hc-item").length === 1 && document.querySelector(".hc-item.on") !== null && !document.querySelector(".hc-compose").hidden`), "C-3: New chat: in the list, shown, with a composer");
  await type(P, "hello host");
  ok(await seen(P, `/stub reply to: hello host/.test(document.querySelector(".hc-log").textContent)`, 15_000), "C-4: a message and the agent's reply, in the chat");
  ok(await seen(P, `/hello host/.test(document.querySelector(".hc-log").textContent) && document.querySelector(".hc-text").value === ""`), "C-5: the person's message is shown, and the composer cleared");
  ok(await P.ev(`!document.querySelector(".hc-log .demo:not(.live)") && /Claude Code/.test(document.querySelector(".hc-log .turn")?.textContent ?? "")`), "C-6: the turn is the host's Claude Code, never labelled a demo");
  // ---- a document the agent wrote: its card opens it
  await type(P, "tool probe.md");
  ok(await seen(P, `!!document.querySelector(".hc-log .artifact-card")`, 15_000), "(the agent writes probe.md: a card)");
  await click(P, ".hc-log .artifact-card");
  ok(await seen(P, `!!document.querySelector("dialog.sb-hostart[open]") && /probe\.md/.test(document.querySelector("dialog.sb-hostart h3").textContent)`, 5000), "C-7: the card opens the document");
  await P.ev(`(document.querySelector("dialog.sb-hostart .hc-close")?.click(), true)`);

  // ---- a running turn: Stop and the steer switch, a queued message
  ok(await idle(P), "(that turn ends)");
  const from = hostLog.length;
  await type(P, "slow and long");
  ok(await seen(P, `!document.querySelector(".hc-stop").hidden && !document.querySelector(".hc-steer-l").hidden`, 5000), "R-1: while a turn runs: Stop, and the steer switch");
  await type(P, "steer inline");
  ok(await seen(P, `/steer inline/.test(document.querySelector(".hc-log .turn .inline-steer")?.textContent ?? "") && ![...document.querySelectorAll(".hc-log > .user")].some((u) => /steer inline/.test(u.textContent))`, 5000), "R-1b: a steer the agent took is shown inside its turn, where it went in, and not again on its own");
  ok(await idle(P), "(that turn ends)");
  await type(P, "slow again");
  ok(await seen(P, `!document.querySelector(".hc-stop").hidden`, 5000), "(another slow turn)");
  await P.ev(`(document.querySelector(".hc-steer").checked = false, true)`);
  await type(P, "queued behind");
  // (messages that wait together run as one turn, in their order: its reply then names both)
  const ran = await seen(P, `/stub reply to: (slow again\\s*)?queued behind/.test(document.querySelector(".hc-log").textContent) && [...document.querySelectorAll(".hc-log > .user")].some((u) => /queued behind/.test(u.textContent))`, 15_000);
  const turns = given().filter((x) => x.split("\n\n").includes("queued behind"));
  const well = ran && times("slow again") === 1 && times("queued behind") === 1 && ["queued behind", "slow again\n\nqueued behind"].includes(turns[0]);
  ok(well, "R-2: steer off: the message waits, then runs as the next turn, given to the agent once", { ran, turns });
  if (!well) await tells(P, from);
  ok(await idle(P), "(that turn ends)");
  await type(P, "slow stop me");
  ok(await seen(P, `!document.querySelector(".hc-stop").hidden`, 5000), "(another slow turn)");
  await click(P, ".hc-stop");
  ok(await seen(P, `document.querySelector(".hc-stop").hidden`, 5000), "R-3: Stop ends the running turn");
  ok(times("slow again") < 2 && times("queued behind") < 2, "R-4: …and neither message was given to the agent again", given().slice(-5));

  // ---- the model menu: the host's choices
  const models = await P.ev(`[...document.querySelectorAll(".hc-model option")].map((o) => o.value).join()`);
  const shown = await P.ev(`[...document.querySelectorAll(".hc-model option")].map((o) => o.textContent + (o.selected ? "*" : "")).join()`);
  ok(models === "claude-opus-5-6,claude-fable-5-2,claude-sonnet-5-6,claude-haiku-5-5" && shown === "Opus 5.6*,Fable 5.2,Sonnet 5.6,Haiku 5.5", "M-1: the model menu: the host's Claude models by version, the default chosen", { models, shown });
  await P.ev(`(() => { const s = document.querySelector(".hc-model"); s.value = "claude-sonnet-5-6"; s.dispatchEvent(new Event("change")); return true; })()`);
  ok(await seen(P, `document.querySelector(".hc-model")?.value === "claude-sonnet-5-6"`, 5000), "M-2: choosing one sets it on the host (the list shows it)");
  ok(await until(() => H.chats.list().some((c) => c.model === "claude-sonnet-5-6"), 5000), "M-3: …the host has it for the conversation");

  // ---- ask_person
  const conv = H.chats.list()[0].id;
  await H.tools.call(conv, "ask_person", { question: "Which dataset?" });
  ok(await seen(P, `!document.querySelector(".hc-ask").hidden && /Which dataset\\?/.test(document.querySelector(".hc-ask").textContent)`, 5000), "A-1: what the agent asked is shown above the composer");
  ok(await seen(P, `/needs you/.test(document.querySelector(".hc-list").textContent)`, 5000), "A-2: …and the chat list says it needs the person");
  await type(P, "the 2025 one");
  ok(await seen(P, `document.querySelector(".hc-ask").hidden`, 5000), "A-3: the person's next message answers it");
  ok(H.chats.openQuestions(conv).length === 0, "A-4: …on the host too", H.chats.openQuestions(conv));
  ok(await idle(P), "(that turn ends)");
  const steer = (on) => P.ev(`(() => { const s = document.querySelector(".hc-steer"); if (s.checked !== ${on}) s.click(); return true; })()`);
  await type(P, "slow with a question");
  ok(await seen(P, `!document.querySelector(".hc-stop").hidden`, 5000), "(a slow turn)");
  await steer(false);
  const long = "Which version? " + "The notes name two of them. ".repeat(14) + "Should I publish it now?";
  await H.tools.call(conv, "ask_person", { question: long });
  ok(await seen(P, `/Should I publish it now\\?/.test(document.querySelector(".hc-ask").textContent)`, 5000), "A-5: a long question is shown whole", await P.ev(`document.querySelector(".hc-ask").textContent`));
  ok(await P.ev(`/doesn't answer this/.test(document.querySelector(".hc-ask").textContent)`), "A-6: steer off while a turn runs: it says the next message doesn't answer the question");
  const queuedWas = H.chats.openQuestions(conv).length;
  await type(P, "for the next turn");
  ok(queuedWas === 1 && await seen(P, `document.querySelector(".hc-text").value === ""`, 5000) && H.chats.list().find((c) => c.id === conv)?.queued === 1 && H.chats.openQuestions(conv).length === 1, "A-7: …and it waits in the queue, the question still open", { chat: H.chats.list().find((c) => c.id === conv), open: H.chats.openQuestions(conv).length });
  await steer(true);
  ok(await seen(P, `/Your next message answers it/.test(document.querySelector(".hc-ask").textContent)`, 3000), "A-8: steer on: it answers it");
  await type(P, "version two");
  ok(await seen(P, `document.querySelector(".hc-ask").hidden`, 5000) && H.chats.openQuestions(conv).length === 0, "A-9: …and does", H.chats.openQuestions(conv));
  ok(await seen(P, `/stub reply to: for the next turn/.test(document.querySelector(".hc-log").textContent) && document.querySelector(".hc-stop").hidden`, 15_000), "(the queued one runs next)");

  // ---- a second chat, the list per host; each chat keeps its own unsent text
  await P.ev(`(() => { const f = document.querySelector(".hc-text"); f.value = "draft A"; f.dispatchEvent(new Event("input")); return true; })()`);
  await P.ev(`(document.querySelector(".hc-agent").value = "codex", true)`);
  await click(P, ".hc-create");
  ok(await seen(P, `document.querySelectorAll(".hc-item").length === 2 && /Codex/.test(document.querySelector(".hc-item.on").textContent)`), "L-1: a Codex chat beside it, in this host's list");
  // (its models come with the chat's own answer, a moment after the list has it)
  const menu = `[...document.querySelectorAll(".hc-model option")].map((o) => o.value).join()`, came = await seen(P, `${menu} === ",gpt-stub-mini"`, 5000), codexModels = await P.ev(menu);
  ok(came && await P.ev(`document.querySelector(".hc-model").selectedOptions[0].textContent + "/" + document.querySelector(".hc-effort").selectedOptions[0].textContent`) === "Stub (default)/medium (default)", "L-2: a Codex chat's model menu: the host's Codex catalog, its default by name", codexModels);
  ok(await P.ev(`document.querySelector(".hc-text").value === ""`), "D-1: the new chat's composer doesn't carry the other chat's unsent text");
  // (a model whose thinking levels don't include the one set: it goes back to the default, in the same change)
  const pick = (sel, v) => P.ev(`(() => { const s = document.querySelector(${JSON.stringify(sel)}); s.value = ${JSON.stringify(v)}; s.dispatchEvent(new Event("change")); return true; })()`);
  await pick(".hc-model", "gpt-stub-mini");
  ok(await seen(P, `!!document.querySelector('.hc-effort option[value="high"]')`, 5000), "(gpt-stub-mini: low and high)");
  await pick(".hc-effort", "high");
  ok(await seen(P, `document.querySelector(".hc-effort")?.value === "high"`, 5000), "(high, set)");
  await pick(".hc-model", "");
  const cxid = () => H.chats.list().find((c) => c.agent === "codex")?.id;
  ok(await seen(P, `document.querySelector(".hc-model")?.value === "" && document.querySelector(".hc-effort").value === ""`, 5000) && H.chats.get(cxid())?.meta.effort === undefined, "M-4: another model that doesn't list that level: the level goes back to the default, on the host too", H.chats.get(cxid())?.meta.effort);
  // (a level chosen, then another model chosen before the host has echoed that level: decided from the person's choice)
  await pick(".hc-model", "gpt-stub-mini");
  ok(await seen(P, `!!document.querySelector('.hc-effort option[value="high"]')`, 5000) && await seen(P, `document.querySelector(".hc-model")?.value === "gpt-stub-mini"`, 5000), "(gpt-stub-mini again)");
  await P.ev(`(() => { const e = document.querySelector(".hc-effort"); e.value = "high"; e.dispatchEvent(new Event("change")); const s = document.querySelector(".hc-model"); s.value = ""; s.dispatchEvent(new Event("change")); return true; })()`);
  ok(await seen(P, `document.querySelector(".hc-model")?.value === ""`, 5000) && await (async () => { for (let i = 0; i < 50; i++) { const meta = H.chats.get(cxid())?.meta; if (!meta?.model && meta?.effort === undefined) return true; await new Promise((r) => setTimeout(r, 100)); } return false; })(), "M-5: a level chosen, then a model that doesn't list it, before the host echoed the level: the host ends with the default level", H.chats.get(cxid())?.meta);
  // (back to the first chat: its unsent text is there again)
  await P.ev(`([...document.querySelectorAll(".hc-item")].find((b) => !/Codex/.test(b.textContent)).click(), true)`);
  ok(await seen(P, `document.querySelector(".hc-text").value === "draft A"`, 5000), "D-2: back in the first chat, its unsent text is there");
  // (text typed while a send is on its way stays when the send is answered)
  await P.ev(`(() => { const f = document.querySelector(".hc-text"); f.value = "sent one"; document.querySelector(".hc-compose").requestSubmit(); f.value = "typed meanwhile"; f.dispatchEvent(new Event("input")); return true; })()`);
  ok(await seen(P, `/stub reply to: sent one/.test(document.querySelector(".hc-log").textContent)`, 15_000) && await P.ev(`document.querySelector(".hc-text").value === "typed meanwhile"`), "D-3: what was typed while a send was on its way is kept when the send is answered");

  // ---- the window closed and opened again: still live
  await click(P, ".hc-close");
  await P.ev(`(t.open(${JSON.stringify(H.transport.keys.id)}), true)`);
  ok(await seen(P, `!!document.querySelector("dialog.sb-hostchats[open]") && document.querySelectorAll(".hc-item").length === 2`, 5000), "(the window, opened again)");
  await P.ev(`([...document.querySelectorAll(".hc-item")].find((b) => !/Codex/.test(b.textContent)).click(), true)`);
  await P.ev(`(() => { const f = document.querySelector(".hc-text"); f.value = "reopened"; document.querySelector(".hc-compose").requestSubmit(); return true; })()`);
  ok(await seen(P, `/stub reply to: reopened/.test(document.querySelector(".hc-log").textContent)`, 15_000), "O-1: opened again, the chat still updates by itself");

  // ---- the host restarted while the window is open: Send connects again
  const port = H.transport.loopbackPort;
  H.stop();
  ok(await seen(P, `/Not connected/.test(document.querySelector(".hc-state").textContent)`, 10_000), "(the host stops: the window says so)");
  H = startHost({ ...hostOpts, port });
  await type(P, "after restart");
  // (Enter again, while the first is still connecting: the one message)
  await new Promise((r) => setTimeout(r, 10));
  await P.ev(`(document.querySelector(".hc-text").value === "after restart" && document.querySelector(".hc-compose").requestSubmit(), true)`);
  ok(await seen(P, `/stub reply to: after restart/.test(document.querySelector(".hc-log").textContent) && document.querySelector(".hc-state").textContent === ""`, 15_000), "S-1: after the host restarts, Send connects again and the reply comes");
  await new Promise((r) => setTimeout(r, 500));
  const sentTimes = H.chats.list().flatMap((c) => H.chats.get(c.id)?.after(0, 1e6) ?? []).filter((e) => e.method === "chat.message" && e.params.text === "after restart").length;
  ok(sentTimes === 1, "S-2: …sent twice while it connects: the host has it once", sentTimes);

  // ---- a message that gets no answer, on a host from before calls had a time (it's sent again by the person alone): the
  //      keyboard stays on Send again while its row is drawn anew, and goes on to Take back
  {
    const now = Beats.prototype.now, late = Beats.prototype.late, call = VerbTable.prototype.call, words = "is anybody there";
    Beats.prototype.now = () => undefined; Beats.prototype.late = () => false;
    H.stop(); await seen(P, `/Not connected/.test(document.querySelector(".hc-state").textContent)`, 10_000);
    H = startHost({ ...hostOpts, port });
    await type(P, "here again"); await P.until(`/stub reply to: here again/.test(document.querySelector(".hc-log").textContent)`, 15_000);
    let asked = 0;
    VerbTable.prototype.call = function (name, ...a) { if (name !== "chat.send") return call.call(this, name, ...a); asked++; return new Promise(() => {}); };
    const at = `(document.activeElement?.matches(".hc-text") ? "the box" : document.activeElement?.textContent)`, offered = `[...document.querySelectorAll(".hc-log .att-actions button")].map((b) => b.textContent).join()`;
    const key = async (k, code, types = ["keyDown", "keyUp"]) => { for (const type of types) await P.send("Input.dispatchKeyEvent", { type, key: k, code: k === " " ? "Space" : k, windowsVirtualKeyCode: code, ...(k === " " && type === "keyDown" ? { text: " " } : {}) }); };
    await type(P, words); await P.until(`${offered} === "Send again,Take back"`, 25_000);
    await P.ev(`(document.querySelector(".hc-log .att-actions button").focus(), true)`); await key(" ", 32);
    ok(await seen(P, `${offered} === "Sending again…,Take back"`, 3000) && await P.ev(at) === "Sending again…", "W-1: Send again pressed with a key: it says so, and keeps the focus", [await P.ev(offered), await P.ev(at)]);
    await key(" ", 32); await new Promise((r) => setTimeout(r, 200));
    ok(asked === 2 && await P.ev(offered) === "Sending again…,Take back", "W-2: …pressed once more, nothing goes", asked);
    ok(await seen(P, `${offered} === "Send again,Take back"`, 25_000) && await P.ev(at) === "Send again", "W-3: that try got no answer either: it's offered again, with the focus", [await P.ev(offered), await P.ev(at)]);
    // (the window drawn again between the key's going down and its coming up: here another chat gets a name)
    await key(" ", 32, ["keyDown"]); H.chats.set(cxid(), { title: "named meanwhile" }); await new Promise((r) => setTimeout(r, 300)); await key(" ", 32, ["keyUp"]);
    ok(await seen(P, `${offered} === "Sending again…,Take back"`, 3000) && asked === 3 && await P.ev(at) === "Sending again…", "W-3b: something else drawn while the key is down on Send again: it's sent all the same, once", [asked, await P.ev(offered), await P.ev(at)]);
    await key("Tab", 9);
    const next = await P.ev(at); await key(" ", 32);
    ok(next === "Take back" && await seen(P, `document.querySelector(".hc-text").value.includes(${JSON.stringify(words)}) && !document.querySelector(".hc-log .att-actions")`, 8000) && await P.ev(at) === "the box", "W-4: Tab goes on to Take back, which gives the words back, and the focus to their box", [next, await P.ev(`document.querySelector(".hc-text").value`), await P.ev(at)]);
    await P.ev(`(document.querySelector(".hc-text").value = "", true)`);
    Object.assign(Beats.prototype, { now, late }); VerbTable.prototype.call = call;

    // ---- …and every other kind of button the window draws anew, the mouse down on it as something else is drawn
    const spotOf = (what) => P.ev(`(() => { const x = ${what}; x.scrollIntoView({ block: "nearest" }); const r = x.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    let n = 0;
    const pressDrawn = async (what, touch) => {
      const at = await spotOf(what), title = `drawn ${++n}`;
      const mouse = (type) => P.send("Input.dispatchMouseEvent", { type, ...at, button: "left", buttons: type === "mousePressed" ? 1 : 0, clickCount: 1 });
      await (touch ? P.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] }) : mouse("mousePressed"));
      H.chats.set(cxid(), { title }); await new Promise((r) => setTimeout(r, 300)); // (the host's list has come, and would be drawn)
      await (touch ? P.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }) : mouse("mouseReleased"));
      return await seen(P, `document.querySelector(".hc-list").textContent.includes(${JSON.stringify(title)})`, 3000);
    };
    const chat = (re) => `[...document.querySelectorAll(".hc-item")].find((b) => ${re}.test(b.textContent))`, on = `document.querySelector(".hc-item.on")?.textContent ?? ""`;
    for (const touch of [false, true]) {
      const by = touch ? "a finger" : "the mouse", first = await P.ev(`document.querySelector(".hc-item:not(.on)").dataset.id === ${JSON.stringify(cxid())}`);
      const drew = await pressDrawn(chat("/Codex/"), touch);
      ok(first && drew && await seen(P, `/Codex/.test(${on})`, 3000), `W-5: ${by} on a chat in the list: it opens, and the list is drawn after`, await P.ev(on));
      const back = await pressDrawn(chat("/Claude/"), touch);
      ok(back && await seen(P, `/Claude/.test(${on})`, 3000), `W-5b: …and back`, await P.ev(on));
    }
    ok(await pressDrawn(`document.querySelector(".hc-log .artifact-card")`) && await seen(P, `!!document.querySelector("dialog.sb-hostart[open]")`, 3000), "W-6: a document's card in the chat: it opens");
    await P.ev(`(document.querySelector("dialog.sb-hostart .hc-close")?.click(), true)`);
    await P.ev(`(window.confirm = (t) => { window.confirmed = t; return false; }, true)`);
    ok(await pressDrawn(`document.querySelector(".hc-remove")`) && await seen(P, `/^Remove /.test(window.confirmed ?? "")`, 3000), "W-7: the chat's Remove: it asks", await P.ev(`window.confirmed ?? null`));
    // (let go beside the button: nothing is pressed, and the window is drawn again)
    { const at = await spotOf(chat("/Codex/")); await P.send("Input.dispatchMouseEvent", { type: "mousePressed", ...at, button: "left", buttons: 1, clickCount: 1 }); H.chats.set(cxid(), { title: "let go elsewhere" });
      await P.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: 2, y: 2, button: "left", buttons: 0, clickCount: 1 });
      ok(await seen(P, `document.querySelector(".hc-list").textContent.includes("let go elsewhere")`, 3000) && await P.ev(`/Claude/.test(${on})`), "W-8: let go somewhere else: no other chat opens, and the window goes on being drawn"); }

    // ---- Stop and Send with the key held down: nothing of theirs waits, so neither acts on what came after the press
    const wait = (ms) => new Promise((r) => setTimeout(r, ms)), hold = async (sel) => { await P.ev(`(document.querySelector("${sel}").focus(), true)`); await key(" ", 32, ["keyDown"]); };
    const mineId = await P.ev(`document.querySelector(".hc-item.on").dataset.id`), runs = () => !!H.chats.list().find((c) => c.id === mineId)?.running, called = [];
    VerbTable.prototype.call = function (name, ...a) { if (name === "chat.interrupt") called.push(name); return call.call(this, name, ...a); };
    await type(P, "slow apples"); await P.until(`!document.querySelector(".hc-stop").hidden`, 5000);
    await hold(".hc-stop"); await until(() => !runs(), 10_000);
    ok(await seen(P, `document.querySelector(".hc-stop").hidden`, 3000), "W-9: a turn ends with the key down on Stop: Stop goes");
    H.chats.send(mineId, { id: crypto.randomUUID(), text: "slower pears" });
    ok(await seen(P, `/slower pears/.test(document.querySelector(".hc-log").textContent)`, 3000), "W-9b: …the next one, begun elsewhere, is shown");
    await key(" ", 32, ["keyUp"]); await wait(400);
    ok(!called.length && runs(), "W-9c: …and the key let go doesn't stop it", [called, runs()]);
    H.chats.interrupt(mineId); await until(() => !runs(), 10_000);
    VerbTable.prototype.call = call;
    await H.tools.call(mineId, "ask_person", { question: "Which fruit?" }); await P.until(`/Which fruit/.test(document.querySelector(".hc-ask").textContent)`, 5000);
    await hold(".hc-send"); const first = H.chats.openQuestions(mineId)[0].id;
    await H.tools.call(mineId, "ask_person", { question: "Which colour?" }); H.chats.dismiss(mineId, first);
    ok(await seen(P, `/Which colour/.test(document.querySelector(".hc-ask").textContent)`, 3000), "W-10: a question that takes another's place with the key down on Send is the one shown", await P.ev(`document.querySelector(".hc-ask").textContent`));
    await key(" ", 32, ["keyUp"]); for (const q of H.chats.openQuestions(mineId)) H.chats.dismiss(mineId, q.id);
  }

  // ---- the host forgotten, then signed out, in another tab, with the window open here: it goes, with the words not sent,
  //      and nothing of it asks the host anything again, its Send pressed as it went included
  const Q = await B.tab(), id = H.transport.keys.id;
  await Q.send("Page.navigate", { url: site + "/" });
  await Q.until(`window.ready === true`, 10_000);
  await P.send("Page.bringToFront"); // (a tab behind another draws nothing)
  const left = `document.querySelectorAll("dialog.sb-hostchats, dialog.sb-hostart").length === 0 && !/after restart|not sent yet/.test(document.body.textContent) && ![...document.querySelectorAll("textarea")].some((x) => /not sent yet/.test(x.value))`;
  /** the window open on a chat, with words not sent and a document over it; its form kept, to press Send in later */
  const setUp = async () => {
    await P.ev(`(() => { if (!window.dials) { const W = window.WebSocket; window.dials = 0; window.WebSocket = class extends W { constructor(...a) { super(...a); window.dials++; } }; } return true; })()`);
    await P.ev(`(t.open(${JSON.stringify(id)}), true)`);
    if (!(await seen(P, `document.querySelectorAll("dialog.sb-hostchats").length === 1 && document.querySelectorAll(".hc-item").length >= 2 && document.querySelector(".hc-state").textContent === ""`))) throw new Error("the window didn't open: " + await P.ev(`document.querySelector("dialog.sb-hostchats")?.innerText.slice(0, 600) ?? "none: " + document.body.innerText.slice(0, 300)`));
    await P.ev(`([...document.querySelectorAll(".hc-item")].find((b) => !/Codex/.test(b.textContent)).click(), true)`);
    await P.until(`!!document.querySelector(".hc-log .artifact-card")`, 10_000);
    await click(P, ".hc-log .artifact-card");
    await P.until(`!!document.querySelector("dialog.sb-hostart[open]")`, 5000);
    await P.ev(`(() => { const f = document.querySelector(".hc-text"); f.value = "not sent yet"; f.dispatchEvent(new Event("input")); window.form = document.querySelector(".hc-compose"); window.fresh = document.querySelector(".hc-create"); return true; })()`);
  };
  const press = async () => {
    const at = await P.ev(`window.dials`);
    await P.ev(`(window.form.dispatchEvent(new Event("submit", { cancelable: true })), window.fresh.click(), true)`);
    await new Promise((r) => setTimeout(r, 1500));
    return { dialed: (await P.ev(`window.dials`)) - at, dbs: await P.ev(`indexedDB.databases().then((l) => l.map((d) => d.name))`) };
  };
  const said = () => H.chats.list().flatMap((c) => H.chats.get(c.id)?.after(0, 1e6) ?? []).filter((e) => e.method === "chat.message" && e.params.text === "not sent yet").length, chats0 = H.chats.list().length;
  await click(P, ".hc-close");
  await setUp();
  await Q.ev(`(t.forgetOne(${JSON.stringify(id)}), true)`);
  ok(await seen(P, left, 5000), "F-1: the host forgotten in another tab: its window here goes, with the chat, its document and the words not sent", await P.ev(`document.body.innerText.slice(0, 300)`));
  const f = await press();
  ok(f.dialed === 0 && said() === 0 && H.chats.list().length === chats0, "F-2: …and Send or New chat pressed as it goes asks the host nothing", { ...f, said: said() });
  // (paired again: its chats here are new ones, the words of before not among them)
  const again = await P.ev(`t.pair(${JSON.stringify(pairingUrl(site, H.transport.pairing().query))})`);
  ok(again?.id === id, "(paired again)", again);
  await P.ev(`(t.open(${JSON.stringify(id)}), true)`);
  await P.until(`document.querySelectorAll(".hc-item").length === 2`, 10_000);
  await P.ev(`([...document.querySelectorAll(".hc-item")].find((b) => !/Codex/.test(b.textContent)).click(), true)`);
  ok(await seen(P, `/after restart/.test(document.querySelector(".hc-log").textContent)`, 10_000) && await P.ev(`document.querySelector(".hc-text").value === ""`), "F-3: paired again, its window works, without the words of before");
  // ---- a long chat: the host gives its end first; this window shows all of it, and an output as its row is opened
  await click(P, ".hc-close");
  const LONG = chatId(77);
  await H.stop();
  synthChat(join(hostOpts.dir, "chats"), { id: LONG, title: "Long one", turns: 400, say: (i) => (i === 2 ? { output: `${"x ".repeat(2000)} the end of it` } : {}) });
  H = startHost({ ...hostOpts, port });
  await P.ev(`(t.open(${JSON.stringify(id)}), true)`);
  await P.until(`document.querySelectorAll(".hc-item").length === 3`, 15_000);
  await P.ev(`([...document.querySelectorAll(".hc-item")].find((b) => /Long one/.test(b.textContent)).click(), true)`);
  ok(await seen(P, `(() => { const l = [...document.querySelectorAll(".hc-log .msg")].map((m) => /^Answer (\\d+):/.exec(m.textContent)?.[1]).filter(Boolean).map(Number); return l.length === 400 && l.every((n, i) => n === i + 1); })()`, 20_000), "L-long: a long chat is here from its beginning", await P.ev(`[document.querySelectorAll(".hc-log .msg").length, document.querySelector(".hc-state").textContent]`));
  await P.ev(`(() => { const t = [...document.querySelectorAll(".hc-log .turn")].find((t) => t.textContent.includes("Answer 2:")); for (const d of t.querySelectorAll("details")) d.open = true; return true; })()`);
  ok(await seen(P, `(() => { const p = [...document.querySelectorAll(".hc-log pre")].find((x) => /the end of it/.test(x.textContent)); return !!p && p.closest("details").open; })()`, 5000), "…and a tool's output comes as its row is opened, which stays open");
  await P.ev(`([...document.querySelectorAll(".hc-item")].find((b) => !/Codex|Long one/.test(b.textContent)).click(), true)`);
  await click(P, ".hc-close");
  await setUp();
  await Q.ev(`t.signOut().then(() => true)`);
  ok(await seen(P, left, 5000), "X-1: signed out in another tab: the window here goes, with the chat, its document and the words not sent", await P.ev(`document.body.innerText.slice(0, 300)`));
  const x = await press();
  ok(x.dialed === 0 && said() === 0 && H.chats.list().length === chats0 + 1 && !x.dbs.includes("sagebrush-host-device-v1"), "X-2: …and Send or New chat pressed as it goes opens no connection and makes no new key", { ...x, said: said() });
} finally {
  await B.close();
  H.stop();
  server.stop(true);
}
done();
