// ci: web-artifacts.2 order=31 runner=bun chrome
// Cloning an agent on a host, the page's side (page/host-clone.ts), in headless Chromium against the assembled host: an
// agent's request as a card over its chat's message box (what's ticked and what isn't, what the approval names, a press
// that isn't the person's), what's said when the host refuses, the person's own Clone…; a host with cloning off, and one
// from before it. The host's answers about clones are given here (`reqs`), as host/test/test-clones.mjs tests what the
// host does; with REAL=1, on a host tree that has cloning, one request goes through the host's own.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-clone.mjs
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { startHost } from "../../host/src/main.ts";
import { VerbTable } from "../../host/src/verbs.ts";

const here = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => {
  checks++;
  if (!cond) fails++;
  console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 400) : ""}`);
};

let server;
const port = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const origin = `http://127.0.0.1:${port}`;
const profile = mkdtempSync(join(tmpdir(), "sb-agents-hostclone-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });

// (the host: its home a temp folder, removed at the end unless KEEP=1; its own folder inside that home)
const home = mkdtempSync(join(tmpdir(), "sb-agents-htclone-"));
const STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
const hostOpts = { dir: join(home, ".sagebrush-host"), name: "lab box", home, work: join(home, "work"), origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} };
// (the host's calls: `at` one of them: held, or refused, before the host sees it)
const at = {};
const call0 = VerbTable.prototype.call;
VerbTable.prototype.call = async function (name, raw, ctx) { const r = await at[name]?.(raw); return r ?? call0.call(this, name, raw, ctx); };
const H = startHost({ ...hostOpts, port: 0, ...(process.env.REAL === "1" ? { clone: true } : {}) });

let code = 1;
try {
  const cdpPort = await devtoolsPort(profile, undefined, { child: chrome });
  let targets;
  for (let i = 0; i < 300 && !targets; i++) targets = await fetch(`http://127.0.0.1:${cdpPort}/json`).then((r) => r.json(), () => sleep(100).then(() => undefined));
  const cdp = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => (cdp.onopen = r));
  let n = 0;
  const waiting = new Map();
  let exceptions = [];
  cdp.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) (waiting.get(m.id)(m.result ?? m.error), waiting.delete(m.id));
    else if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    else if (m.method === "Page.javascriptDialogOpening") cdp.send(JSON.stringify({ id: ++n, method: "Page.handleJavaScriptDialog", params: { accept: true } }));
  };
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result?.value; };
  const until = async (expr, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(50); } throw new Error("timeout: " + expr); };
  const seen = async (expr, ms = 10000) => { try { await until(expr, ms); return true; } catch { return false; } };
  await send("Runtime.enable");
  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
  const go = async (url) => {
    await send("Page.navigate", { url });
    await sleep(300);
    await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb')`);
    await sleep(300);
  };

  const ID = H.transport.keys.id;
  const text = (q) => `(document.querySelector(${JSON.stringify(q)})?.innerText ?? "")`;
  const who = text("#who");
  const click = (q) => ev(`(document.querySelector(${JSON.stringify(q)})?.click(), true)`);


  const gone = async () => { await ev(`(localStorage.clear(), sessionStorage.clear(), localStorage.setItem("sb-ui", "next"), new Promise((r) => { const q = indexedDB.deleteDatabase("sagebrush-host-device-v1"); q.onsuccess = q.onerror = q.onblocked = () => r(true); }))`); };
  const pairUp = async () => { await until(`!!document.querySelector('dialog[open] .sb-yes')`, 10000); await click("dialog[open] .sb-yes"); await until(`!!document.querySelector("#threads .thost .conn.on") && /on lab box/.test(${who})`, 15000); };
  await go(`${origin}/agents/?speed=20&setup=1`);
  await gone();
  exceptions = [];

  const post = (key) => ev(`(() => { const r = document.querySelector(${JSON.stringify(key)}).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  /** The person's own press (a trusted event), once the cards have stood still. */
  const press = async (q, clickCount = 1) => {
    await ev(`(document.querySelector(${JSON.stringify(q)}).scrollIntoView({ block: "nearest" }), true)`); await sleep(500);
    const at = await post(q);
    for (let i = 1; i <= clickCount; i++) for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount: i });
    await sleep(100);
  };

  // ---- the host's clone requests, as this test has them
  const A = H.chats.create("claude", "Lead").id, B = H.chats.create("codex", "Builder").id, C = H.chats.create("claude", "Quiet").id;
  H.messages.setAgent(A, { handle: "lead", tags: ["proj", "ops"] }); H.messages.setAgent(B, { handle: "builder", tags: ["proj", "secret"] });
  const party = (conversation, title, handle, tags) => ({ conversation, title, handle, tags });
  const lead = party(A, "Lead", "lead", ["ops", "proj"]), builder = party(B, "Builder", "builder", ["proj", "secret"]);
  const reqOf = (id, more = {}, facts = {}) => ({ id, at: Date.now(), expires: Date.now() + 86400000, state: "waiting", reason: "Run the tests\nwhile I go on", sha: id.slice(1).repeat(8), wider: ["secret"], reaches: { proj: ["lead", "builder"], secret: ["builder", "vault"] },
    facts: { requester: lead, source: { ...builder, agent: "codex", model: "gpt-x", effort: "high", folder: "/home/x/work", open: null }, handle: "builder-2", tags: ["proj", "secret"], summary: true, sensors: [{ title: "disk", kind: "script", sha: "ab".repeat(32) }], ...facts }, ...more });
  let reqs = [], off = null, refuse = null;
  const asked = [], find = (id) => reqs.find((r) => r.id === id), changed = () => H.transport.notify("clone.changed", {});
  const answer = (name, f) => { at[name] = (p) => { asked.push([name, p]); return off ? { error: off } : f(p); }; };
  if (process.env.REAL !== "1") {
    answer("clone.list", () => ({ result: { requests: reqs.map(({ sha, reaches, ...r }) => r) } }));
    answer("clone.get", (p) => ({ result: { request: find(p.id) } }));
    answer("clone.decline", (p) => { find(p.id).state = "declined"; changed(); return { result: { declined: true } }; });
    answer("clone.approve", (p) => { if (refuse) return refuse(p); find(p.id).state = "approved"; changed(); return { result: { conversation: C, handle: "builder-2", tags: p.tags, summary: p.summary, sensors: 1, sensorsLeft: 0 } }; });
    answer("clone.make", (p) => (refuse ? refuse(p) : { result: { conversation: C, handle: null, tags: [], summary: false, sensors: 0, sensorsLeft: 0 } }));
  }
  const decided = () => asked.filter(([m]) => /approve|decline|make/.test(m));
  const card = (id = "") => `#host-clones .hc${id && `[data-clone="${id}"]`}`, words = (id) => ev(text(card(id)));
  const yes = (id) => `${card(id)} .hc-row .primary`, no = (id) => `${card(id)} .hc-row button:not(.primary)`;
  const ticks = (id) => ev(`[...document.querySelectorAll('${card(id)} .hc-tick')].map((x) => (x.querySelector("input").checked ? "[x] " : "[ ] ") + x.querySelector("span").firstChild.textContent + (x.closest("details") ? " (details)" : ""))`);
  const showChat = async (id) => { await click(`#threads .thread[data-thread="${id}"]`); await until(`document.querySelector('#threads .thread.on')?.dataset.thread === "${id}"`, 8000); };
  const menuOf = async (id) => { await ev(`(document.querySelector('#threads .thread[data-thread="${id}"]').parentElement.querySelector(".thread-more").click(), true)`); const l = await ev(`[...document.querySelectorAll(".tmenu button")].map((b) => b.textContent)`); return l; };

  await go(`${origin}/agents/?speed=20#${H.transport.pairing().query}`);
  await pairUp();
  await until(`!!document.querySelector('#threads .thread[data-thread="${A}"]')`, 10000);

  if (process.env.REAL === "1") {
    // (the host's own cloning, end to end: asked by its tool, approved here with a wider tag ticked, and one of the person's)
    await showChat(A);
    const r = await H.tools.call(A, "clone_agent", { reason: "Run the tests", source: "builder", authority: "source", summary: true });
    ok("HC-real-card", !r.isError && await seen(`!!document.querySelector(${JSON.stringify(card())})`), "an agent's own request: its card", r);
    ok("HC-real-ticks", (await ticks("")).join() === '[ ] Also the tag secret,[ ] Also give it the end of the chat @builder,[x] Tag proj (details)', "…only what the agent that asks has too is ticked", await ticks(""));
    await press(`${card()} .hc-tick input`); await press(yes(""));
    ok("HC-real-made", await seen(`/Cloned: @builder-2/.test(document.body.innerText)`) && H.messages.directory().find((x) => x.handle === "builder-2")?.tags.join() === "proj,secret", "approved with the wider tag ticked: made with it", H.messages.directory());
    ok("HC-real-gone", await seen(`!document.querySelector("#host-clones")`), "…and the card is gone");
    ok("HC-real-menu", (await menuOf(B)).includes("Clone…"), "(Clone… in the menu)");
    await ev(`([...document.querySelectorAll(".tmenu button")].find((b) => b.textContent === "Clone…").click(), true)`);
    await until(`!!document.querySelector("dialog.host-chat-dlg[open] .primary:not(:disabled)")`, 8000); await click("dialog.host-chat-dlg .primary");
    ok("HC-real-own", await seen(`/Builder \\(clone\\)/.test(document.querySelector("#threads .thread.on")?.textContent)`) && H.messages.directory().some((x) => x.handle === "builder-3"), "the person's own: made, and shown", await ev(who));
  } else {

  // ---- an agent asks
  ok("HC-none", await ev(`!document.querySelector("#host-clones")`), "nothing asked: nothing over the message box");
  reqs = [reqOf("c1111aaaa")]; changed();
  ok("HC-list", await seen(`/Clone @builder as @builder-2\\?/.test(${text("#threads")}) && /Waiting for you/.test(${text("#threads")})`), "a request waits: the chat list says so, whichever chat is shown", await ev(text("#threads")));
  ok("HC-elsewhere", await ev(`!document.querySelector("#host-clones")`), "…and no other chat has its card");
  await showChat(A);
  ok("HC-card", await seen(`!!document.querySelector('${card("c1111aaaa")}')`), "its chat has the card");
  const w = await words("c1111aaaa");
  ok("HC-facts", w.includes("@lead asks to clone @builder as @builder-2") && w.includes("“Run the tests\nwhile I go on”") && /Codex, gpt-x · \/home\/x\/work · tags proj\n/.test(w), "who asks, for whom, its words quoted, and one line of facts", w);
  ok("HC-ticks", (await ticks("c1111aaaa")).join() === "[ ] Also the tag secret,[ ] Also give it the end of the chat @builder,[x] Tag proj (details),[x] Copy its sensor (details)", "what the asking agent hasn't isn't ticked, and isn't behind Details", await ticks("c1111aaaa"));
  ok("HC-reach", /@lead hasn't it\. The clone could write to @builder, @vault, and read and write the memory of secret/.test(w) && !/ab{1}ab|Thinking/.test(w), "a wider tag says whom it reaches; the rest is behind Details", w);
  await ev(`(document.querySelector('${card("c1111aaaa")} details').open = true)`);
  const more = await words("c1111aaaa");
  ok("HC-details", ["high", "disk (script, abababababab)", "tags ops, proj", "tags proj, secret", "c1111aaaa, 1111aaaa1111aaaa"].every((x) => more.includes(x)), "Details has every fact", more);

  // ---- only the person's own press decides
  await sleep(500); await click(yes("c1111aaaa")); await sleep(300);
  ok("HC-script", decided().length === 0, "a script's click decides nothing", decided());
  reqs.push(reqOf("c2222bbbb", {}, { requester: lead, source: { ...lead, agent: "claude", model: null, effort: null, folder: "/home/x/work", open: null }, handle: "lead-2", tags: ["ops"], sensors: null })); reqs[1].wider = []; changed();
  await until(`document.querySelectorAll(${JSON.stringify(card())}).length === 2`);
  {
    const q = no("c1111aaaa");
    await ev(`(document.querySelector(${JSON.stringify(q)}).scrollIntoView({ block: "center" }), true)`);
    const p = await post(q), hit = await ev(`document.elementFromPoint(${p.x}, ${p.y}) === document.querySelector(${JSON.stringify(q)})`);
    for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, ...p, button: "left", clickCount: 1 });
    await sleep(200);
    ok("HC-moved", hit && decided().length === 0, "a press as the cards had just moved decides nothing", [hit, decided()]);
    // (and the second press of a double click, meant for what was there at its first)
    await sleep(400); await send("Input.dispatchMouseEvent", { type: "mousePressed", ...p, button: "left", clickCount: 2 }); await send("Input.dispatchMouseEvent", { type: "mouseReleased", ...p, button: "left", clickCount: 2 }); await sleep(200);
    ok("HC-double", decided().length === 0, "…nor does the second press of a double click", decided());
  }
  ok("HC-kept", await ev(`document.querySelector('${card("c1111aaaa")} details').open`), "a card already there stays as it was");
  ok("HC-self", /@lead asks to clone itself as @lead-2/.test(await words("c2222bbbb")) && (await ticks("c2222bbbb")).join() === "[x] Tag ops (details),[x] Start it with the end of this chat (details)", "an agent that asks for its own clone: nothing of it is wider", await ticks("c2222bbbb"));

  // ---- approved: what's ticked, by the sha shown
  await press(yes("c1111aaaa"), 2);
  ok("HC-approve", await seen(`/Cloned: @builder-2/.test(document.body.innerText)`) && JSON.stringify(decided()) === JSON.stringify([["clone.approve", { id: "c1111aaaa", sha: "1111aaaa".repeat(8), tags: ["proj"], summary: false, sensors: true }]]), "approved as shown, nothing wider ticked: named so, once though pressed twice", decided());
  ok("HC-one-left", await seen(`document.querySelectorAll(${JSON.stringify(card())}).length === 1`), "its card goes, the other stays");
  asked.length = 0; await press(no("c2222bbbb"));
  ok("HC-decline", JSON.stringify(decided()) === '[["clone.decline",{"id":"c2222bbbb"}]]' && await seen(`!document.querySelector("#host-clones") && !/Waiting for you/.test(${text("#threads")})`), "declined: gone from the chat and the list", decided());
  reqs = [reqOf("c3333cccc")]; changed(); await until(`!!document.querySelector('${card("c3333cccc")}')`); asked.length = 0;
  for (const i of [1, 2]) await press(`${card("c3333cccc")} > .hc-tick:nth-of-type(${i}) input`);
  await ev(`(document.querySelector('${card("c3333cccc")} details').open = true)`); await press(`${card("c3333cccc")} details .hc-tick input`);

  // ---- the host refuses, and what's ticked stays
  refuse = () => ({ error: { code: -32602, message: "this host is <b>restarting</b>" } });
  await press(yes("c3333cccc"));
  ok("HC-refused", await seen(`/Not approved: this host is <b>restarting<\\/b>\\./.test(${text(`${card("c3333cccc")} .hc-note`)})`), "refused: said on the card, as text", await words("c3333cccc"));
  refuse = () => { find("c3333cccc").state = "void"; changed(); return { error: { code: -32602, message: "it's decided already: @builder-2 was taken since" } }; };
  asked.length = 0; await press(yes("c3333cccc"));
  ok("HC-wider", JSON.stringify(decided()[0]?.[1]) === JSON.stringify({ id: "c3333cccc", sha: "3333cccc".repeat(8), tags: ["secret"], summary: true, sensors: true }), "tried again: the wider tag and the summary the person ticked, without the one they unticked", decided());
  ok("HC-void", await seen(`!document.querySelector("#host-clones") && /Not approved: it's decided already: @builder-2 was taken since/.test(document.body.innerText)`), "void since: the card goes, and it's said why");
  refuse = null;

  // ---- changed while it's shown; something this page doesn't know; what a host says is only ever text
  reqs = [reqOf("c4444dddd")]; changed(); await until(`!!document.querySelector('${card("c4444dddd")}')`);
  await press(`${card("c4444dddd")} > .hc-tick input`);
  reqs = [reqOf("c4444dddd", { reaches: { proj: ["lead"], secret: ["builder", "vault", "bank"] } })]; changed();
  ok("HC-changed", await seen(`/@vault, @bank/.test(${text(card("c4444dddd"))})`) && (await ticks("c4444dddd"))[0] === "[ ] Also the tag secret", "whom a tag reaches changed: shown anew, and not ticked", await ticks("c4444dddd"));
  reqs = [reqOf("c5555eeee", { reason: `<img src=x onerror="window.__bad=1">` }, { root: { shell: true }, source: { ...builder, title: "<b id=bad>t</b>", handle: null, agent: "open", model: "m1", effort: null, folder: "/w", open: { strict: false, tools: ["run", "edit"] } } })]; reqs[0].wider = []; changed();
  await until(`!!document.querySelector('${card("c5555eeee")}')`); await ev(`(document.querySelector('${card("c5555eeee")} details').open = true)`);
  const odd = await words("c5555eeee");
  ok("HC-text", odd.includes("<img src=x") && odd.includes('"<b id=bad>t</b>"') && await ev(`!document.querySelector("#bad") && !window.__bad`), "markup in what the host or the agent says is shown as text", odd);
  ok("HC-open", /Open model, m1 · may use run, edit · /.test(odd) && /root\n?\s*\{"shell":true\}/.test(odd), "an open model's switches are in the facts; a fact this page has no words for is shown as it is", odd);
  ok("HC-marks", (await ticks("c5555eeee"))[0] === "[ ] Also the tag secret", "a tag the asking agent hasn't is wider though the host didn't mark it", await ticks("c5555eeee"));
  await showChat(B);
  ok("HC-away", await seen(`!document.querySelector("#host-clones")`), "another chat shown: no card there");

  // ---- the person's own
  reqs = []; changed(); asked.length = 0;
  ok("HC-menu", (await menuOf(B)).join() === "Rename,Pin,Agent and model…,Clone…,Delete", "a chat on the host has Clone… in its menu", await ev(text(".tmenu")));
  const dlg = "dialog.host-chat-dlg[open]", choose = () => ev(`([...document.querySelectorAll(".tmenu button")].find((b) => b.textContent === "Clone…").click(), true)`);
  await choose(); await until(`!!document.querySelector("${dlg} .primary:not(:disabled)")`, 8000);
  const own = await ev(`[...document.querySelectorAll("${dlg} .hc-tick")].map((x) => (x.querySelector("input").checked ? "[x] " : "[ ] ") + x.querySelector("span").firstChild.textContent)`);
  ok("HC-own", own.join() === "[x] Tag proj,[x] Tag secret,[ ] Start it with the end of this chat,[ ] Copy its sensors, if it has any", "its tags ticked, the summary and the sensors not", own);
  refuse = () => ({ error: { code: -32602, message: "@taken is taken on this host, or was" } });
  await ev(`(() => { const [n, h] = document.querySelectorAll("${dlg} .hcs-row input"); n.value = "Tests"; h.value = "@taken"; document.querySelectorAll("${dlg} .hc-tick input")[1].click(); return true; })()`);
  await click(`${dlg} .primary`);
  ok("HC-own-refused", await seen(`/Not cloned: @taken is taken on this host, or was\\./.test(${text(dlg)})`) && JSON.stringify(decided()[0]) === JSON.stringify(["clone.make", { from: B, title: "Tests", handle: "@taken", tags: ["proj"], summary: false, sensors: false }]), "refused: said there, what's typed still there", decided());
  refuse = null; await click(`${dlg} .primary`);
  ok("HC-own-made", await seen(`!document.querySelector("${dlg}") && document.querySelector('#threads .thread.on')?.dataset.thread === "${C}"`), "made: the clone is shown", await ev(who));
  await menuOf(C); await choose(); await until(`!!document.querySelector("${dlg} .primary:not(:disabled)")`, 8000);
  ok("HC-plain", await ev(`document.querySelectorAll("${dlg} .hcs-row").length === 1 && document.querySelectorAll("${dlg} .hc-tick").length === 2`), "a chat without a handle: neither handle nor tags to choose");
  await click(`${dlg} .row button`);

  // ---- a host with cloning off, and one from before it
  for (const [name, code] of [["off", -32003], ["old", -32601]]) {
    off = null; reqs = [reqOf("c6666ffff")]; changed(); await showChat(A); await until(`!!document.querySelector("${card()}")`);
    off = { code, message: "cloning agents is off on this host" }; changed();
    ok(`HC-${name}`, await seen(`!document.querySelector("#host-clones") && !/Waiting for you/.test(${text("#threads")})`) && (await menuOf(A)).join() === "Rename,Pin,Agent and model…,Delete", `a host ${name === "off" ? "with cloning off" : "from before cloning"}: no card and no menu item`, await ev(text(".tmenu")));
    await ev(`(document.querySelector(".tmenu")?.remove(), true)`);
  }
  // (it goes off while the dialog's open)
  off = null; changed(); await until(`true`); await sleep(300); await menuOf(A); await choose(); await until(`!!document.querySelector("${dlg} .primary:not(:disabled)")`, 8000);
  off = { code: -32601, message: "no" }; await click(`${dlg} .primary`);
  ok("HC-late", await seen(`/Not cloned: update the host on lab box to clone agents there\\./.test(${text(dlg)})`), "an older host in its place meanwhile: said to update it");
  await click(`${dlg} .row button`);
  // (no answer: nothing asked over and over)
  off = null; reqs = [reqOf("c7777abcd")]; const get0 = at["clone.get"]; at["clone.get"] = (p) => { asked.push(["get"]); return { error: { code: -32603, message: "the host couldn't" } }; }; asked.length = 0; changed(); await sleep(1500);
  ok("HC-calm", asked.filter(([m]) => m === "get").length <= 2, "a request the host can't tell: not asked for over and over", asked.length);
  at["clone.get"] = get0;
  }
  ok("HC-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));

  console.log(`${checks - fails}/${checks} passed${fails ? "" : ", all passed"}`);
  code = fails ? 1 : 0;
} catch (e) {
  console.log("FAIL (stopped): " + String(e?.stack ?? e).slice(0, 600));
} finally {
  try { H.stop(); } catch {}
  chrome.kill("SIGKILL");
  server?.kill("SIGKILL");
  await sleep(200);
  rmSync(profile, { recursive: true, force: true });
  if (process.env.KEEP !== "1") rmSync(home, { recursive: true, force: true });
}
process.exit(code);
