// ci: web-hosts.1 order=59 runner=bun chrome
// Cloning an agent on a host, the page's side (page/host-clone.ts), in headless Chromium against the assembled host: an
// agent's request as a card over its chat's message box (what's ticked and what isn't, what the approval names, a press
// that isn't the person's), what's said when the host refuses, the person's own Clone…; a host with cloning off, and one
// from before it. The host's answers about clones are given here (`reqs`), as host/test/test-clones.mjs tests what the
// host does; with REAL=1, on a host tree that has cloning, one request goes through the host's own.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-clone.mjs
import "../own-home.mjs";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { browserCall, notYet, socketOpen } from "../test-deadline.mjs";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { startHost } from "../../host/test/host-yes.mjs";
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
VerbTable.prototype.call = async function (name, raw, ctx) { const r = await at[name]?.(raw, this, ctx); return r ?? call0.call(this, name, raw, ctx); };
const H = startHost({ ...hostOpts, port: 0, ...(process.env.REAL === "1" ? { clone: true } : {}) });

let H2 = null;
let code = 1;
try {
  const cdpPort = await devtoolsPort(profile, undefined, { child: chrome });
  let targets;
  for (let i = 0; i < 300 && !targets; i++) targets = await fetch(`http://127.0.0.1:${cdpPort}/json`).then((r) => r.json(), () => sleep(100).then(() => undefined));
  const cdp = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await socketOpen(cdp);
  let n = 0;
  const waiting = new Map();
  let exceptions = [];
  cdp.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) (waiting.get(m.id)(m.result ?? m.error), waiting.delete(m.id));
    else if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    else if (m.method === "Page.javascriptDialogOpening") cdp.send(JSON.stringify({ id: ++n, method: "Page.handleJavaScriptDialog", params: { accept: true } }));
  };
  const send = (method, params = {}) => browserCall(method, params, (r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params })); return () => waiting.delete(id); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result?.value; };
  const until = async (expr, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(notYet)) return true; await sleep(50); } throw new Error("timeout: " + expr); };
  const seen = async (expr, ms = 10000) => { try { await until(expr, ms); return true; } catch (e) { return notYet(e); } };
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
  const may = { agent: "claude", folder: "/home/x/work" };
  const lead = { ...party(A, "Lead", "lead", ["ops", "proj"]), ...may }, builder = party(B, "Builder", "builder", ["proj", "secret"]);
  const reqOf = (id, more = {}, facts = {}) => ({ id, at: Date.now(), expires: Date.now() + 86400000, state: "waiting", reason: "Run the tests\nwhile I go on", sha: id.slice(1).repeat(8), wider: ["secret"], reaches: { proj: ["lead", "builder"], secret: ["builder", "vault"] },
    facts: { requester: lead, source: { ...builder, agent: "codex", model: "gpt-x", effort: "high", folder: "/home/x/work", open: null }, freer: false, handle: "builder-2", tags: ["proj", "secret"], summary: true, sensors: [{ title: "disk", kind: "script", sha: "ab".repeat(32) }], ...facts }, ...more });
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
  const card = (id = "") => `#host-clones .clq${id && `[data-clone="${id}"]`}`, words = (id) => ev(text(card(id)));
  const yes = (id) => `${card(id)} .clq-row .primary`, no = (id) => `${card(id)} .clq-row button:not(.primary)`;
  const ticks = (id) => ev(`[...document.querySelectorAll('${card(id)} .clq-tick')].map((x) => (x.querySelector("input").checked ? "[x] " : "[ ] ") + x.querySelector("span").firstChild.textContent + (x.closest("details") ? " (details)" : ""))`);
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
    await press(`${card()} .clq-tick input`); H.messages.setAgent(C, { handle: "quiet", tags: ["secret"] }); await press(yes(""));
    ok("HC-real-changed", await seen(`/Not approved: it changed since/.test(${text(card())}) && /@quiet/.test(${text(card())})`) && !H.messages.directory().some((x) => x.handle === "builder-2") && (await ticks(""))[0] === "[ ] Also the tag secret", "another given the wider tag since: not approved, and shown", await words(""));
    await press(`${card()} .clq-tick input`); await press(yes(""));
    ok("HC-real-made", await seen(`/Cloned: @builder-2/.test(document.body.innerText)`) && H.messages.directory().find((x) => x.handle === "builder-2")?.tags.join() === "proj,secret", "approved with the wider tag ticked: made with it", H.messages.directory());
    ok("HC-real-gone", await seen(`!document.querySelector("#host-clones")`), "…and the card is gone");
    ok("HC-real-menu", (await menuOf(B)).includes("Clone…"), "(Clone… in the menu)");
    await ev(`([...document.querySelectorAll(".tmenu button")].find((b) => b.textContent === "Clone…").click(), true)`);
    await until(`!!document.querySelector("dialog.host-chat-dlg[open] .primary:not(:disabled)")`, 8000); await click("dialog.host-chat-dlg .primary");
    ok("HC-real-own", await seen(`/Builder \\(clone\\)/.test(document.querySelector("#threads .thread.on")?.textContent)`) && H.messages.directory().some((x) => x.handle === "builder-3"), "the person's own: made, and shown", await ev(who));
  } else {

  // (the card's style is the card's alone: a comment in colored code has a class of its own there)
  ok("HC-style", await ev(`(() => { const p = document.createElement("pre"); p.className = "code"; p.innerHTML = '<span class="hc"># note</span>'; document.body.append(p); const c = getComputedStyle(p.firstChild), r = [c.paddingLeft, c.borderTopWidth, c.backgroundColor, c.fontSize === getComputedStyle(p).fontSize].join(); p.remove(); return r; })()`) === "0px,0px,rgba(0, 0, 0, 0),true", "a comment in a code block has no box");

  // ---- an agent asks
  ok("HC-none", await ev(`!document.querySelector("#host-clones")`), "nothing asked: nothing over the message box");
  reqs = [reqOf("c1111aaaa")]; changed();
  ok("HC-list", await seen(`/Clone @builder as @builder-2\\?/.test(${text("#threads")}) && /Waiting for you/.test(${text("#threads")})`), "a request waits: the chat list says so, whichever chat is shown", await ev(text("#threads")));
  ok("HC-elsewhere", await ev(`!document.querySelector("#host-clones")`), "…and no other chat has its card");
  await showChat(A);
  ok("HC-card", await seen(`!!document.querySelector('${card("c1111aaaa")}')`), "its chat has the card");
  const w = await words("c1111aaaa");
  ok("HC-facts", w.includes("@lead asks to clone @builder as @builder-2") && w.includes("“Run the tests\nwhile I go on”") && /Codex, gpt-x · does everything without asking · \/home\/x\/work · tags proj\n/.test(w), "who asks, for whom, its words quoted, and one line of facts", w);
  ok("HC-ticks", (await ticks("c1111aaaa")).join() === "[ ] Also the tag secret,[ ] Also give it the end of the chat @builder,[x] Tag proj (details),[x] Copy its sensor (details)", "what the asking agent hasn't isn't ticked, and isn't behind Details", await ticks("c1111aaaa"));
  ok("HC-reach", /@lead hasn't it\. The clone could write to @builder, @vault and any agent given it later, and read and write the memory of secret/.test(w) && !/ab{1}ab|Thinking/.test(w), "a wider tag says whom it reaches; the rest is behind Details", w);
  await ev(`(document.querySelector('${card("c1111aaaa")} details').open = true)`);
  const more = await words("c1111aaaa");
  ok("HC-details", ["high", "disk (script, abababababab)", "tags ops, proj", "tags proj, secret", "c1111aaaa, 1111aaaa1111aaaa"].every((x) => more.includes(x)), "Details has every fact", more);
  ok("HC-may", /May do\s*everything, without asking/.test(more), "…and what the clone may do, as its chat has it: here, all of it", more);

  // ---- only the person's own press decides
  await sleep(500); await click(yes("c1111aaaa")); await sleep(300);
  ok("HC-script", decided().length === 0, "a script's click decides nothing", decided());
  reqs.push(reqOf("c2222bbbb", {}, { requester: lead, source: { ...lead, agent: "claude", model: null, effort: null, mode: "plan", folder: "/home/x/work", open: null }, handle: "lead-2", tags: ["ops"], sensors: null })); reqs[1].wider = []; changed();
  await until(`document.querySelectorAll(${JSON.stringify(card())}).length === 2`);
  ok("HC-may-mode", await ev(`/May doPlan \\(plan\\)Folder/.test(document.querySelector(${JSON.stringify(card("c2222bbbb"))}).textContent) && /Claude Code, Opus 5\\.6 · may do: Plan ·/.test(document.querySelector(${JSON.stringify(card("c2222bbbb"))}).textContent)`), "a chat held back: its mode is in the facts", await ev(`document.querySelector(${JSON.stringify(card("c2222bbbb"))}).textContent`));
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
  {
    // (Details of one opens: the other's buttons move. In a window so tall that nothing scrolls)
    const tall = (height) => send("Emulation.setDeviceMetricsOverride", { width: 1600, height, deviceScaleFactor: 1, mobile: false });
    await tall(2000);
    await ev(`(document.querySelector('${card("c1111aaaa")} details').open = false)`); await sleep(500);
    const q = yes("c1111aaaa"), was = await post(q);
    await ev(`(document.querySelector('${card("c2222bbbb")} details').open = true)`); await sleep(36);
    const p = await post(q), hit = await ev(`document.elementFromPoint(${p.x}, ${p.y}) === document.querySelector(${JSON.stringify(q)})`);
    for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, ...p, button: "left", clickCount: 1 });
    await sleep(300);
    ok("HC-shifted", hit && p.y !== was.y && await ev(`(() => { const b = document.getElementById("host-clones"); return b.scrollHeight <= b.clientHeight; })()`) && decided().length === 0, "…nor one just after another card's Details opened and moved it", [hit, was, p, decided()]);
    await ev(`(document.querySelector('${card("c2222bbbb")} details').open = false)`);
    await tall(900);
  }
  ok("HC-self", /@lead asks to clone itself as @lead-2/.test(await words("c2222bbbb")) && (await ticks("c2222bbbb")).join() === "[x] Tag ops (details),[x] Start it with the end of this chat (details)", "an agent that asks for its own clone: nothing of it is wider", await ticks("c2222bbbb"));

  // ---- the same agent waits to be allowed something too: both in the list, a card each, and each press its own
  {
    H.chats.set(A, { mode: "default" }); H.chats.send(A, { id: "beside", text: "ask touch beside" });
    const may = `#host-approvals .apq`, allow = `${may} .clq-row .primary`;
    ok("HC-beside", await seen(`!!document.querySelector("${may}")`) && await ev(`document.querySelectorAll(${JSON.stringify(card())}).length`) === 2 && await seen(`/Waiting for you/.test(${text("#threads")}) && /Waiting for you\\s+3\\s+run a command: touch beside/.test(${text("#threads")}) && /2 more/.test(${text("#threads")})`), "an approval beside its clones: both counted in the list, a card for each", await ev(text("#threads")));
    await press(allow); await seen(`!document.querySelector("#host-approvals")`);
    for (let i = 0; i < 200 && H.chats.isRunning(A); i++) await sleep(50);
    ok("HC-beside-allow", existsSync(join(home, "work", "beside")) && decided().length === 0 && await ev(`document.querySelectorAll(${JSON.stringify(card())}).length`) === 2 && await seen(`/Waiting for you\\s+2\\s+Clone @builder as @builder-2\\?/.test(${text("#threads")})`), "allowed: it's done, and no clone is decided by it", [decided(), await ev(text("#threads"))]);
    H.chats.set(A, { mode: "" });
  }

  // ---- approved: what's ticked, by the sha shown
  await press(yes("c1111aaaa"), 2);
  ok("HC-approve", await seen(`/Cloned: @builder-2/.test(document.body.innerText)`) && JSON.stringify(decided()) === JSON.stringify([["clone.approve", { id: "c1111aaaa", sha: "1111aaaa".repeat(8), tags: ["proj"], summary: false, sensors: true }]]), "approved as shown, nothing wider ticked: named so, once though pressed twice", decided());
  ok("HC-one-left", await seen(`document.querySelectorAll(${JSON.stringify(card())}).length === 1`), "its card goes, the other stays");
  asked.length = 0; await press(no("c2222bbbb"));
  ok("HC-decline", JSON.stringify(decided()) === '[["clone.decline",{"id":"c2222bbbb"}]]' && await seen(`!document.querySelector("#host-clones") && !/Waiting for you/.test(${text("#threads")})`), "declined: gone from the chat and the list", decided());

  // ---- several of one agent, alike but for name and reason: one card with every name and reason, one press; each still decided by
  //      its own id and sha
  {
    // (`run`: the next ones are others, though they have the ids of those before: what was unticked is remembered by id and sha)
    let run = 1;
    const shaOf = (n) => `${run}00dddd${n}`.repeat(8), one = at["clone.approve"], own = (n, facts = {}, more = {}) => reqOf(`d${n}00dddd${n}`.slice(0, 9), { reason: `Pack ${n}`, wider: [], reaches: { proj: ["builder", "lead"] }, sha: shaOf(n), ...more }, { source: { ...lead, model: null, effort: null, open: null }, handle: `pack-${n}`, tags: ["proj"], sensors: null, summary: false, ...facts });
    const ids = (l) => l.map((n) => `d${n}00dddd${n}`.slice(0, 9)).join(" "), all = (n) => ({ sha: shaOf(n), tags: ["proj"], summary: false, sensors: false }), approved = (...l) => JSON.stringify(l.map((n) => ["clone.approve", { id: ids([n]), ...all(n) }]));
    const shows = (...l) => seen(`JSON.stringify([...document.querySelectorAll(${JSON.stringify(card())})].map((c) => c.dataset.clone)) === ${JSON.stringify(JSON.stringify(l.map((x) => ids(x))))}`), names = (k) => `${card(ids(k))} .clq-scroll`;
    // (its buttons wait a moment on a card just drawn; while its last name isn't in sight, the first one only scrolls to it)
    const pressOn = async (q, n, scrolls = false) => { await until(`(() => { const b = document.querySelector(${JSON.stringify(q)}); return b?.disabled === false && (${scrolls} || b.textContent !== "Show the rest"); })()`); await press(q, n); };
    // (each one made has the tag too, so the next could write to it: news to its request, by this press)
    const make = () => { let n = 0; answer("clone.approve", (p) => { const q = find(p.id), handle = q.facts.handle; q.state = "approved"; n++; for (const x of reqs) x.reaches = { proj: [...x.reaches.proj, handle] }; reqs = reqs.filter((x) => x !== q); changed(); return { result: { conversation: C, handle, tags: p.tags, summary: false, sensors: 0, sensorsLeft: 0 } }; }); return () => n; };
    make();
    reqs = [own(1), own(2), own(3), own(4, { tags: ["proj", "secret"] }, { wider: ["secret"], reaches: { proj: ["builder", "lead"], secret: ["vault"] } })]; changed();
    ok("HC-many", await shows([1, 2, 3], [4]) && /^@lead asks for 3 clones of itself\n/.test(await words(ids([1, 2, 3]))) && (await ev(text(`${card(ids([1, 2, 3]))} .clq-row`))).replace(/\s+/g, " ") === "Decline all 3 Approve all 3", "three that ask for the same are one card; one that wants more has its own", await words(""));
    const sight = `(() => { const b = document.querySelector("#host-clones .clq-many .clq-scroll").getBoundingClientRect(); return [...document.querySelectorAll("#host-clones .clq-one")].every((x) => { const r = x.getBoundingClientRect(); return r.height > 0 && r.top >= b.top - 1 && r.bottom <= b.bottom + 2 && r.bottom <= innerHeight; }); })()`;
    ok("HC-many-names", /@pack-1 Pack 1[^]*@pack-2 Pack 2[^]*@pack-3 Pack 3/.test(await ev(text(names([1, 2, 3])))) && await ev(sight), "each one's name and reason stands on it, nothing to open", await ev(text(names([1, 2, 3]))));
    asked.length = 0; await press(`${names([1, 2, 3])} .clq-one:nth-of-type(2) input`);
    ok("HC-many-fewer", (await ev(text(yes(ids([1, 2, 3]))))) === "Approve 2" && (await ev(text(no(ids([1, 2, 3]))))) === "Decline 2", "one unticked: the buttons say how many", await ev(text(`${card(ids([1, 2, 3]))} .clq-row`)));
    await pressOn(yes(ids([1, 2, 3])), 2);
    ok("HC-many-approve", await seen(`/2 cloned: @pack-1, @pack-3\\. They wait/.test(document.body.innerText)`) && JSON.stringify(decided()) === approved(1, 3), "one press approves the two, each by its own sha, once though pressed twice", decided());
    ok("HC-many-left", await shows([2], [4]) && /asks to clone itself as @pack-2/.test(await words(ids([2]))) && (await ev(text(yes(ids([2]))))) === "Approve", "…and the other waits, a card as ever", await words(""));
    // (one that changed meanwhile, and one the host refuses: the others are made)
    run++;
    asked.length = 0; reqs = [own(5), own(6), own(7), own(8)]; changed(); await shows([5, 6, 7, 8]);
    { const real = at["clone.approve"]; answer("clone.approve", (p) => { if (p.id === ids([7])) return { error: { code: -32000, message: "that name is taken" } }; asked.pop(); if (p.id === ids([5])) find(ids([6])).reaches = { proj: ["builder", "lead", "stranger"] }; return real(p); }); }
    await pressOn(yes(ids([5, 6, 7, 8])));
    ok("HC-many-some", await seen(`/2 cloned: @pack-5, @pack-8|2 of 4 cloned: @pack-5, @pack-8/.test(document.body.innerText)`) && !decided().some(([, p]) => p.id === ids([6])) && await shows([6], [7]) && await seen(`/it changed since it was shown here/.test(${text(card(ids([6])))}) && /that name is taken/.test(${text(card(ids([7])))})`), "one that changed isn't approved, one refused says why, the others are made", [decided(), await words(ids([6])), await words(ids([7]))]);
    // (while they're being made the card stays, and a second press does nothing)
    make(); asked.length = 0; reqs = [own(1), own(2)]; changed(); await shows([1, 2]);
    { const real = at["clone.approve"]; let go; const gate = new Promise((f) => { go = f; }); at["clone.approve"] = async (p) => { if (p.id === ids([2])) await gate; return real(p); };
      await pressOn(yes(ids([1, 2]))); await until(`document.querySelector('${yes(ids([1, 2]))}')?.disabled`); await sleep(600);
      const still = await shows([1, 2]) && await ev(`document.querySelector('${yes(ids([1, 2]))}').disabled && document.querySelector('${no(ids([1, 2]))}').disabled`), l = JSON.stringify(decided()); go();
      ok("HC-many-busy", still && l === approved(1) && await seen(`!document.querySelector("#host-clones")`) && JSON.stringify(decided()) === approved(1, 2), "half made, the card is as it was, its buttons off; then it goes", [still, l, decided()]); }
    // (on a phone)
    const dozen = Array.from({ length: 12 }, (_, i) => i + 1).map((n) => (n > 9 ? { ...own(n % 10), id: `e${n}00eee${n}`.slice(0, 9), sha: `e${n}00eee${n}`.slice(1, 9).repeat(8), facts: { ...own(1).facts, handle: `pack-${n}` } } : own(n)));
    reqs = dozen; changed(); await seen(`document.querySelectorAll(${JSON.stringify(card())}).length === 1 && document.querySelectorAll("#host-clones .clq-one").length === 12`);
    await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true }); await sleep(600);
    ok("HC-many-phone", await ev(`(() => { const b = document.getElementById("host-clones"), r = document.querySelector('${yes("")}').getBoundingClientRect(); return b.scrollHeight <= b.clientHeight && r.top >= 0 && r.bottom <= innerHeight && r.right <= innerWidth && r.width > 0; })()`) && await ev(sight) && (await ev(text(yes("")))) === "Approve all 12", "a dozen, on a phone: every name and reason and the button in sight, nothing scrolled", await words(""));
    if (process.env.SHOTS) (await import("node:fs")).writeFileSync(join(process.env.SHOTS, "clones-phone.png"), Buffer.from((await send("Page.captureScreenshot", {})).data, "base64"));
    await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false }); await sleep(600);
    if (process.env.SHOTS) (await import("node:fs")).writeFileSync(join(process.env.SHOTS, "clones.png"), Buffer.from((await send("Page.captureScreenshot", {})).data, "base64"));
    asked.length = 0; make(); await pressOn(yes(""));
    ok("HC-many-dozen", await seen(`/12 cloned: @pack-1, /.test(document.body.innerText) && !document.querySelector("#host-clones")`) && JSON.stringify(decided().map(([m, p]) => [m, p.id, p.sha])) === JSON.stringify(dozen.map((x) => ["clone.approve", x.id, x.sha])), "one press: all twelve, each by its own sha", decided());
    reqs = [own(1), own(2), own(3)]; changed(); await shows([1, 2, 3]); asked.length = 0; await pressOn(no(ids([1, 2, 3])));
    ok("HC-many-decline", await seen(`!document.querySelector("#host-clones")`) && JSON.stringify(decided()) === JSON.stringify([1, 2, 3].map((n) => ["clone.decline", { id: ids([n]) }])), "one press declines all three", decided());
    // (one alone)
    reqs = [own(1), own(2), own(3)]; changed(); await shows([1, 2, 3]); asked.length = 0; await sleep(1100); await press(`${names([1, 2, 3])} .clq-one:nth-of-type(2) .clq-out`);
    ok("HC-many-one-out", await shows([1, 3]) && JSON.stringify(decided()) === JSON.stringify([["clone.decline", { id: ids([2]) }]]), "one alone is declined, the others stay", decided());
    // (one more comes: the card is another, its button waits; what was pressed for the old one approves nothing, and one that comes
    //  while the pressed ones are being made isn't among them)
    make(); asked.length = 0; reqs.push(own(4)); reqs = reqs.filter((x) => x.state === "waiting"); await until(`!document.querySelector('${yes(ids([1, 3]))}').disabled`);
    const spot = await post(yes(ids([1, 3]))); changed(); await shows([1, 3, 4]); const off1 = await ev(`document.querySelector('${yes(ids([1, 3, 4]))}').disabled`);
    for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, ...spot, button: "left", clickCount: 1 });
    await sleep(300); ok("HC-many-later", off1 && decided().length === 0, "one more comes: the card is made anew and its button waits; a press just then approves nothing", [off1, decided()]);
    { const real = at["clone.approve"]; let first = true; at["clone.approve"] = (p) => { if (first) { first = false; reqs.push(own(5)); changed(); } return real(p); }; }
    await pressOn(yes(ids([1, 3, 4])));
    ok("HC-many-slips", await shows([5]) && JSON.stringify(decided()) === approved(1, 3, 4), "one that comes while they're made isn't approved with them", decided());
    // (what the person unticked stays so as the card is made anew: one of them, and what's under Details for all of them)
    make(); asked.length = 0; reqs = [own(1), own(2)]; changed(); await shows([1, 2]); await press(`${names([1, 2])} .clq-one:nth-of-type(2) input`);
    reqs.push(own(3)); changed(); await shows([1, 2, 3]);
    { const said = await ev(text(yes(ids([1, 2, 3])))); await pressOn(yes(ids([1, 2, 3])));
      ok("HC-many-unticked", said === "Approve 2" && await shows([2]) && JSON.stringify(decided()) === approved(1, 3), "one unticked, and another comes: it's unticked still, and isn't approved", [said, decided()]); }
    {
      const more = { summary: true, sensors: [{ title: "disk", kind: "script", sha: "ab".repeat(32) }] }, at3 = (k) => `${card(ids(k))} details .clq-tick`, boxes = (k) => ev(`[...document.querySelectorAll('${at3(k)} input')].map((x) => x.checked).join()`);
      reqs = [own(4, more)]; changed(); await shows([4]); asked.length = 0;
      const was = await boxes([4]);
      await ev(`(document.querySelector('${card(ids([4]))} details').open = true)`); for (const i of [1, 2, 3]) await press(`${at3([4])}:nth-of-type(${i}) input`);
      const one1 = await boxes([4]); reqs.push(own(5, more)); changed(); await shows([4, 5]);
      const off = await boxes([4, 5]); reqs.push(own(6, more)); changed(); await shows([4, 5, 6]);
      const then = await boxes([4, 5, 6]); await sleep(1100); await press(`${names([4, 5, 6])} .clq-one:nth-of-type(1) .clq-out`); await shows([5, 6]);
      const fewer = await boxes([5, 6]); await sleep(1100); await press(`${names([5, 6])} .clq-one:nth-of-type(1) .clq-out`); await shows([6]);
      const last = await boxes([6]); asked.length = 0; await pressOn(yes(ids([6])));
      ok("HC-many-tags-off", was === "true,true,true" && [one1, off, then, fewer, last].every((x) => x === "false,false,false") && await seen(`!document.querySelector("#host-clones")`) && JSON.stringify(decided()) === JSON.stringify([["clone.approve", { id: ids([6]), ...all(6), tags: [] }]]), "a tag, the summary and the sensors unticked under Details of one alone, others come and go: unticked still, and not given", [was, one1, off, then, fewer, last, decided()]);
    }
    run++;
    // (no answer to the second: the two after it aren't sent, and that's said. The page's own wait for an answer is over at once)
    await ev(`(() => { const t = window.setTimeout; window.waits = []; window.waitsBack = () => { window.setTimeout = t; }; window.setTimeout = (f, ms, ...a) => { if (ms === 30000) waits.push(f); return t(f, ms, ...a); }; window.pressedOn = null; addEventListener("click", (e) => { pressedOn = e.target.textContent.slice(0, 40); }, { capture: true, once: true }); return true; })()`);
    asked.length = 0; reqs = [own(1), own(2), own(3), own(4)]; changed(); await shows([1, 2, 3, 4]);
    { const real = at["clone.approve"]; at["clone.approve"] = (p) => { if (p.id !== ids([2])) return real(p); asked.push(["clone.approve", p]); return new Promise(() => {}); }; }
    await pressOn(yes(ids([1, 2, 3, 4]))); for (const t = Date.now(); decided().length < 2 && Date.now() - t < 10000; ) await sleep(20);
    // (no such wait: the press asked the host nothing. The row says what it was on, and what the card said)
    const then = [await ev(`[waits.length, pressedOn]`), (await words("")).slice(-200)];
    await ev(`(waits.at(-1)?.(), waitsBack(), true)`);
    ok("HC-many-unsent", await shows([2, 3, 4]) && await seen(`/@pack-2: Not approved: .* didn't answer in time, so it may be: look at its chats\\. 2 more not sent\\./.test(${text(card(ids([2, 3, 4])))})`) && JSON.stringify(decided()) === approved(1, 2), "one gets no answer: those after it aren't sent, and the card says so", [then, decided(), await words("")]);
    make();
    // (a single fact differs)
    for (const [what, x] of [["model", { source: { ...lead, model: "claude-haiku-5-5", effort: null, open: null } }], ["sensors", { sensors: [{ title: "disk", kind: "script", sha: "ab".repeat(32) }] }], ["tags", { tags: [] }]]) {
      reqs = []; changed(); await seen(`!document.querySelector("#host-clones")`); reqs = [own(1), own(2, x)]; changed();
      ok("HC-many-differs", await shows([1], [2]), `only the ${what} another: two cards`, await words(""));
    }
    // (what can't be seen in a reason is said; one too long for the card: the rest is shown before there's an Approve)
    reqs = [own(1, {}, { reason: "Pack\u200b one\u202e" }), own(2, {}, { reason: "word ".repeat(199) }), own(3, {}, { reason: "word ".repeat(199) }), own(6, {}, { reason: "word ".repeat(199) }), own(7, {}, { reason: "the last" })]; changed(); await shows([1, 2, 3, 6, 7]);
    await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true }); reqs[0].reason += "!"; reqs[0].sha = "ab".repeat(32); changed(); await sleep(600); asked.length = 0;
    const k5 = ids([1, 2, 3, 6, 7]), says = () => ev(text(yes(k5)));
    ok("HC-many-unseen", (await words(k5)).includes("Pack\\u{200b} one\\u{202e}!"), "signs that can't be seen are said", await words(k5));
    const first = await says(); let n = 0; while ((await says()) === "Show the rest" && n++ < 40) await pressOn(yes(k5), 1, true);
    ok("HC-many-rest", first === "Show the rest" && n > 0 && (await says()) === "Approve all 5" && decided().length === 0 && await ev(`(() => { const r = document.querySelector('${yes(k5)}').getBoundingClientRect(); return r.bottom <= innerHeight && r.top >= 0; })()`), "long reasons: Approve only once the last was in sight, the button in view all the while", [first, n, await says()]);
    await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
    reqs = []; changed(); await seen(`!document.querySelector("#host-clones")`);
    at["clone.approve"] = one;
  }
  reqs = [reqOf("c3333cccc")]; changed(); await until(`!!document.querySelector('${card("c3333cccc")}')`); asked.length = 0;
  for (const i of [1, 2]) await press(`${card("c3333cccc")} > .clq-tick:nth-of-type(${i}) input`);
  await ev(`(document.querySelector('${card("c3333cccc")} details').open = true)`); await press(`${card("c3333cccc")} details .clq-tick input`);

  // ---- the host refuses, and what's ticked stays
  refuse = () => ({ error: { code: -32602, message: "this host is <b>restarting</b>" } });
  await press(yes("c3333cccc"));
  ok("HC-refused", await seen(`/Not approved: this host is <b>restarting<\\/b>\\./.test(${text(`${card("c3333cccc")} .clq-note`)})`), "refused: said on the card, as text", await words("c3333cccc"));
  refuse = () => { find("c3333cccc").state = "void"; changed(); return { error: { code: -32602, message: "it's decided already: @builder-2 was taken since" } }; };
  asked.length = 0; await press(yes("c3333cccc"));
  ok("HC-wider", JSON.stringify(decided()[0]?.[1]) === JSON.stringify({ id: "c3333cccc", sha: "3333cccc".repeat(8), tags: ["secret"], summary: true, sensors: true }), "tried again: the wider tag and the summary the person ticked, without the one they unticked", decided());
  ok("HC-void", await seen(`!document.querySelector("#host-clones") && /Not approved: it's decided already: @builder-2 was taken since/.test(document.body.innerText)`), "void since: the card goes, and it's said why");
  refuse = null;

  // ---- changed while it's shown; something this page doesn't know; what a host says is only ever text
  reqs = [reqOf("c4444dddd")]; changed(); await until(`!!document.querySelector('${card("c4444dddd")}')`);
  await press(`${card("c4444dddd")} > .clq-tick input`);
  reqs = [reqOf("c4444dddd", { reaches: { proj: ["lead"], secret: ["builder", "vault", "bank"] } })]; changed();
  ok("HC-changed", await seen(`/@bank, @builder, @vault and any agent given it later/.test(${text(card("c4444dddd"))})`) && (await ticks("c4444dddd"))[0] === "[ ] Also the tag secret", "whom a tag reaches changed: shown anew, and not ticked", await ticks("c4444dddd"));
  // (…and the page wasn't told, or has asked and has no answer yet)
  for (const [name, more, tell] of [["untold", "carol", false], ["late", "dave", true]]) {
    await press(`${card("c4444dddd")} > .clq-tick input`);
    const ticked = (await ticks("c4444dddd"))[0], get = at["clone.get"];
    reqs = [reqOf("c4444dddd", { reaches: { proj: ["lead"], secret: [...reqs[0].reaches.secret, more] } })]; asked.length = 0;
    if (tell) { at["clone.get"] = async (p) => { await sleep(1200); return get(p); }; changed(); await sleep(100); }
    await press(yes("c4444dddd"));
    ok(`HC-${name}`, ticked === "[x] Also the tag secret" && await seen(`/@${more}/.test(${text(card("c4444dddd"))}) && /Not approved: it changed since it was shown here/.test(${text(card("c4444dddd"))})`) && decided().length === 0 && (await ticks("c4444dddd"))[0] === "[ ] Also the tag secret", "whom a tag reaches changed as it was approved: not approved, shown anew and not ticked", [ticked, decided(), await words("c4444dddd")]);
    await sleep(tell ? 1500 : 0); at["clone.get"] = get;
  }
  reqs[0].sha = "9".repeat(64); asked.length = 0; await press(yes("c4444dddd"));
  ok("HC-sha", await seen(`/9999999999999999/.test(document.querySelector('${card("c4444dddd")}').textContent)`) && decided().length === 0, "another request under the same id: the card's press doesn't approve it", decided());
  refuse = () => ({ error: { code: -32602, message: "paused during update" } });
  asked.length = 0; await press(yes("c4444dddd"));
  await until(`/paused during update/.test(${text(card("c4444dddd"))})`);
  ok("HC-again", JSON.stringify(decided().map(([, p]) => p.tags)) === '[["proj"]]', "looked at again: approved as shown now", decided());
  reqs = [reqOf("c4444dddd", { reaches: { proj: ["lead", "erin"], secret: ["builder"] } })]; changed();
  ok("HC-refused-kept", await seen(`/@erin/.test(document.querySelector('${card("c4444dddd")}').textContent)`) && /Not approved: paused during update\./.test(await words("c4444dddd")), "drawn anew: why the host refused is still said", await words("c4444dddd"));
  refuse = null;

  // ---- a clone that may do more than the agent that asks
  reqs = [reqOf("c5555eeee", {}, { freer: true, requester: { ...lead, mode: "plan", folder: "/home/x/one" }, tags: ["proj"], summary: false, sensors: null })]; reqs[0].wider = []; changed(); asked.length = 0;
  await until(`!!document.querySelector('${card("c5555eeee")}')`);
  const fw = await words("c5555eeee");
  ok("HC-freer", (await ticks("c5555eeee"))[0] === "[ ] It may do more than @lead" && /The clone: does everything without asking, in \/home\/x\/work\. @lead: may do: Plan, in \/home\/x\/one\./.test(fw), "it says so, with what each may do, not ticked", fw);
  await press(yes("c5555eeee"));
  ok("HC-freer-off", await ev(`document.querySelector('${yes("c5555eeee")}').disabled && !document.querySelector('${no("c5555eeee")}').disabled`) && asked.every(([m]) => m === "clone.list" || m === "clone.get") && decided().length === 0, "not ticked: it can be declined, not approved", asked);
  await press(`${card("c5555eeee")} > .clq-tick input`);
  refuse = () => ({ error: { code: -32602, message: "not now" } });
  await press(yes("c5555eeee"));
  ok("HC-freer-yes", await seen(`/Not approved: not now/.test(${text(card("c5555eeee"))})`) && decided().length === 1 && decided()[0][1].freer === true && await ev(`!document.querySelector('${yes("c5555eeee")}').disabled`), "ticked: approved, and the approval says it", decided());
  refuse = null;
  // (two folders whose names differ only in what a page doesn't show)
  for (const [i, [a, b, sa = a, sb = b, da, db]] of [["/w/Quarter 1", "/w/Quarter  1", "/w/Quarter 1", '"/w/Quarter  1"'], ["/w/a b", "/w/a\u00a0b", "/w/a b", '"/w/a\\u{a0}b"'], ["/w/a", "/w/a ", "/w/a", '"/w/a "'], ["/w/a", "/w/a\nb", "/w/a", '"/w/a\\u{a}b"'], ["/w/a", "/w/a\u3164", "/w/a", '"/w/a\\u{3164}"'], ["/w/a", "/w/a\u115f", "/w/a", '"/w/a\\u{115f}"'], ["/w/a", "/w/a\ufe0f", "/w/a", '"/w/a\\u{fe0f}"'], ["/w/a", "/w/a\u2800", "/w/a", '"/w/a\\u{2800}"'],
    // (an accent, a syllable or a sign written in two ways, two marks in another order; and blanks of single scripts)
    ["/w/\u00e9t\u00e9", "/w/e\u0301te\u0301", "/w/\u00e9t\u00e9", '"/w/e\\u{301}te\\u{301}"'], ["/w/\uac00", "/w/\u1100\u1161", "/w/\uac00", '"/w/\u1100\\u{1161}"'], ["/w/\u00c5  1", "/w/\u212b  1", '"/w/\u00c5  1"', '"/w/\\u{212b}  1"'], ["/w/q\u0323\u0307", "/w/q\u0307\u0323", "/w/q\u0323\u0307", '"/w/q\u0307\\u{323}"'],
    ...[0x2d7f, 0x1107f, 0x13441, 0x13442, 0x16fe4, 0x1d159].map((c) => ["/w/a", `/w/a${String.fromCodePoint(c)}`, "/w/a", `"/w/a\\u{${c.toString(16)}}"`]),
    // (right-to-left letters beside digits and signs, and how each is drawn: in the order of the name, words with a space between as one run)
    ["/w/\u05d01", "/w/1\u05d0", , , "\u05d01", "1\u05d0"], ["/w/\u05d0-\u05d1", "/w/\u05d1-\u05d0", , , "\u05d0-\u05d1", "\u05d1-\u05d0"], ["/w/\u0628\u0662", "/w/\u0662\u0628", , , "\u0628\u0662", "\u0662\u0628"],
    ["/w/\u05e9\u05dc \u05d0\u05d1", "/w/\u05d0\u200e1", , '"/w/\u05d0\\u{200e}1"', "\u05d1\u05d0 \u05dc\u05e9", '\u05d0\\u{200e}1"'],
    // (a mark stays with the sign it's on)
    ["/w/\u0663\u0338\u0664", "/w/\u0663\u0664\u0338", , , "\u0663\u0664", "\u0663\u0664"], ["/w/1\u05b0\u05b1", "/w/\u05d0\u05b01", , , "1", "\u05d01"]].entries()) {
    const id = `cfeed0${String(i).padStart(3, "0")}`;
    reqs = [reqOf(id, {}, { freer: true, requester: { ...lead, mode: "plan", folder: a }, source: { ...builder, agent: "claude", mode: "plan", model: null, effort: null, folder: b, open: null }, tags: ["proj"], summary: false, sensors: null })]; reqs[0].wider = []; changed();
    await until(`!!document.querySelector('${card(id)}')`);
    const w = await ev(`(() => { const c = document.querySelector('${card(id)}'); c.querySelector("details").open = true; return [c.querySelector(".clq-tick small").innerText, c.querySelector("dl").innerText, c.querySelector(".clq-facts").innerText]; })()`);
    ok(`HC-folder-${i}`, w[0].includes(`in ${sb}. @lead: may do: Plan, in ${sa}. `) && w[1].includes(`in ${sa}\n`) && w[1].includes(sb) && w[2].includes(sb), "two folders that look the same: told apart, in the box's words, the facts and Details", w);
    if (!da) continue;
    // (by where the browser puts each character; no mark begins a text of its own; and what's copied is the name)
    const d = await ev(`(() => { const c = document.querySelector('${card(id)}'), all = [c.querySelector(".clq-tick small"), c.querySelector(".clq-facts"), ...c.querySelectorAll("dd")].flatMap((x) => [...x.children]), r = document.createRange();
      const drawn = all.map((x) => { const l = [], w = document.createTreeWalker(x, NodeFilter.SHOW_TEXT); let loose = false; for (let n; (n = w.nextNode()); ) { loose ||= /^\\p{M}/u.test(n.data); for (let i = 0; i < n.data.length; i++) if (!/\\p{M}/u.test(n.data[i])) { r.setStart(n, i); r.setEnd(n, i + 1); l.push([r.getBoundingClientRect().left, n.data[i]]); } } return loose ? "a mark on its own" : l.sort((x, y) => x[0] - y[0]).map((x) => x[1]).join("").split("/w/")[1]; });
      const s = getSelection(); s.selectAllChildren([...c.querySelectorAll("dt")].find((x) => x.textContent === "Folder").nextSibling); const copied = s.toString(); s.removeAllRanges(); return { drawn, copied }; })()`);
    ok(`HC-folder-drawn-${i}`, d.drawn.join("|") === [db, da, db, da, db].join("|") && d.copied === sb, "…each drawn in the order of its name, wherever it's shown, and copied with nothing added", d);
  }
  reqs = [reqOf("c6666eeee", {}, { source: { ...builder, agent: "codex", mode: "read-only/never", held: true, model: null, effort: null, folder: "/w", open: null } })]; changed();
  ok("HC-modes", await seen(`/may do: read only, approvals never/i.test(document.querySelector('${card("c6666eeee")}')?.textContent) && /Held back/.test(document.querySelector('${card("c6666eeee")}').textContent)`), "a mode in the program's own words, and that it's held back", await ev(`document.querySelector('${card("c6666eeee")}')?.textContent`));
  reqs = [reqOf("c7777eeee", {}, { freer: undefined })]; changed();
  ok("HC-freer-missing", await seen(`!document.querySelector("#host-clones") && /can't be shown by this page/.test(document.body.innerText)`), "a request that doesn't say whether it may do more: not shown to approve");

  // ---- everything it says can be seen
  const many = (x) => Array.from({ length: 13 }, (_, i) => `${x}-${String(i).padStart(2, "0")}`);
  reqs = [reqOf("c8888abcd", { reaches: { proj: many("near"), secret: many("far") } }, { extra: { a: "a".repeat(410), b: "important" }, sensors: [{ title: "disk", kind: "script", sha: "ab".repeat(32), other: "unseen" }] })]; changed();
  await until(`!!document.querySelector('${card("c8888abcd")}')`);
  ok("HC-rest", /@far-11 and 1 more \(all in Details\), and any agent given it later/.test(await words("c8888abcd")), "more than twelve a wider tag reaches: said so");
  ok("HC-open-details", await ev(`document.querySelector('${card("c8888abcd")} details').open`), "a fact this page has no words for: Details is open");
  const full = await words("c8888abcd");
  ok("HC-all", [...many("near"), ...many("far"), '"b":"important"', "unseen"].every((x) => full.includes(x)), "Details names everyone, and has what this page has no words for whole", full);
  reqs = [reqOf("c9999abcd", {}, { extra: "a".repeat(5000) })]; changed();
  ok("HC-long", await seen(`!document.querySelector("#host-clones") && /can't be shown by this page/.test(document.body.innerText)`), "a fact too long to show: no card, rather than one cut short");

  reqs = [reqOf("cabcd0123", {}, { source: { ...builder, agent: "toString", model: null, effort: null, folder: "/w", open: null } })]; asked.length = 0; changed();
  for (let i = 0; i < 100 && !asked.some(([m]) => m === "clone.get"); i++) await sleep(50);
  await sleep(400);
  ok("HC-kind", asked.some(([m]) => m === "clone.get") && await seen(`!/Clone @builder/.test(${text("#threads")})`) && await ev(`!document.querySelector("#host-clones")`), "an agent this page doesn't know, named like a built-in: no card");

  // ---- what a host says is only ever text
  reqs = [reqOf("c5555eeee", { reason: `<img src=x onerror="window.__bad=1">` }, { root: { shell: true }, source: { ...builder, title: "<b id=bad>t</b>", handle: null, agent: "open", model: "m1", effort: null, folder: "/w", open: { strict: false, tools: ["run", "edit"] } } })]; reqs[0].wider = []; changed();
  await until(`!!document.querySelector('${card("c5555eeee")}')`); await ev(`(document.querySelector('${card("c5555eeee")} details').open = true)`);
  const odd = await words("c5555eeee");
  ok("HC-text", odd.includes("<img src=x") && odd.includes('"<b id=bad>t</b>"') && await ev(`!document.querySelector("#bad") && !window.__bad`), "markup in what the host or the agent says is shown as text", odd);
  ok("HC-open", /Open model, m1 · may use run, edit · /.test(odd) && /root\n?\s*\{"shell":true\}/.test(odd), "an open model's switches are in the facts; a fact this page has no words for is shown as it is", odd);
  ok("HC-may-open", !/May do/.test(odd), "…and nothing says it may do everything", odd);
  ok("HC-marks", (await ticks("c5555eeee"))[0] === "[ ] Also the tag secret", "a tag the asking agent hasn't is wider though the host didn't mark it", await ticks("c5555eeee"));
  await showChat(B);
  ok("HC-away", await seen(`!document.querySelector("#host-clones")`), "another chat shown: no card there");

  // ---- the person's own
  reqs = []; changed(); asked.length = 0;
  ok("HC-menu", (await menuOf(B)).filter((x) => !/^Move /.test(x)).join() === "Rename,Pin,Agent and model…,Clone…,Export…,Name and project…,Archive…,Delete", "a chat on the host has Clone… in its menu", await ev(text(".tmenu")));
  const dlg = "dialog.host-chat-dlg[open]", choose = () => ev(`([...document.querySelectorAll(".tmenu button")].find((b) => b.textContent === "Clone…").click(), true)`);
  await choose(); await until(`!!document.querySelector("${dlg} .primary:not(:disabled)")`, 8000);
  const own = await ev(`[...document.querySelectorAll("${dlg} .clq-tick")].map((x) => (x.querySelector("input").checked ? "[x] " : "[ ] ") + x.querySelector("span").firstChild.textContent)`);
  ok("HC-own", own.join() === "[x] Tag proj,[x] Tag secret,[ ] Start it with the end of this chat,[ ] Copy its sensors, if it has any", "its tags ticked, the summary and the sensors not", own);
  refuse = () => ({ error: { code: -32602, message: "@taken is taken on this host, or was" } });
  await ev(`(() => { const [n, h] = document.querySelectorAll("${dlg} .hcs-row input"); n.value = "Tests"; h.value = "@taken"; document.querySelectorAll("${dlg} .clq-tick input")[1].click(); return true; })()`);
  await click(`${dlg} .primary`);
  ok("HC-own-refused", await seen(`/Not cloned: @taken is taken on this host, or was\\./.test(${text(dlg)})`) && JSON.stringify(decided()[0]) === JSON.stringify(["clone.make", { from: B, title: "Tests", handle: "@taken", tags: ["proj"], summary: false, sensors: false }]), "refused: said there, what's typed still there", decided());
  refuse = null; await click(`${dlg} .primary`);
  ok("HC-own-made", await seen(`!document.querySelector("${dlg}") && document.querySelector('#threads .thread.on')?.dataset.thread === "${C}"`), "made: the clone is shown", await ev(who));
  await menuOf(C); await choose(); await until(`!!document.querySelector("${dlg} .primary:not(:disabled)")`, 8000);
  ok("HC-plain", await ev(`document.querySelectorAll("${dlg} .hcs-row").length === 2 && document.querySelectorAll("${dlg} .clq-tick").length === 2`), "a chat with no tags: its clone's name to choose, and no tags");
  H.messages.setAgent(C, { handle: "quiet", tags: ["finance"] }); asked.length = 0;
  // (made: the list is asked for, then the clone is shown; the next chat is chosen after that)
  let lists = 0; at["chat.list"] = () => { lists++; };
  await click(`${dlg} .primary`); await until(`!document.querySelector("${dlg}")`);
  for (let i = 0; i < 100 && !lists; i++) await sleep(50);
  delete at["chat.list"]; await sleep(500);
  ok("HC-unseen", JSON.stringify(decided()) === JSON.stringify([["clone.make", { from: C, tags: [], summary: false, sensors: false }]]), "given a tag since: none was shown, so none is given", decided());
  // (the chat list held after a clone is made, and what the person does meanwhile. Each list let go names a chat anew,
  //  so that the page is seen to have taken it)
  const make0 = at["clone.make"], shown = () => ev(`document.body.classList.contains("file-main") ? "Home" : document.body.classList.contains("board-on") ? "board" : document.querySelector('#threads .thread.on')?.dataset.thread`);
  let held = [], next = C, taken = 0;
  at["clone.make"] = (p) => { const r = make0(p); return { result: { ...r.result, conversation: next } }; };
  const cloneTo = async (id) => { next = id; const n = held.length; await menuOf(A); await choose(); await until(`!!document.querySelector("${dlg} .primary:not(:disabled)")`, 8000); await click(`${dlg} .primary`); await until(`!document.querySelector("${dlg}")`); for (let i = 0; i < 200 && held.length === n; i++) await sleep(25); return held[n]; };
  const letGo = async (one) => { const name = `Taken ${++taken}`; one(name); await until(`${text("#threads")}.includes("${name}")`, 8000); await sleep(150); };
  const home_ = async () => { await click("#brand"); await until(`document.body.classList.contains("file-main")`, 8000); };
  const late = async (key, from, meanwhile, want, what) => {
    await showChat(A); if (from) await from();
    held = []; at["chat.list"] = (raw, table, ctx) => new Promise((r) => held.push(r)).then(async (name) => { const l = await call0.call(table, "chat.list", raw, ctx); return { ...l, result: { ...l.result, chats: l.result.chats.map((c) => (c.id === A ? { ...c, title: name } : c)) } }; });
    await meanwhile();
    for (const one of held) one("Taken"); delete at["chat.list"];
    const is = await shown(); ok(key, is === want, what, { is, want });
  };
  await late("HC-late-same", null, async () => letGo(await cloneTo(C)), C, "nothing done meanwhile: the clone is shown");
  await late("HC-late-home", home_, async () => letGo(await cloneTo(C)), C, "…from Home too");
  await late("HC-own-left", null, async () => { const l = await cloneTo(C); await showChat(B); await letGo(l); }, B, "another chat opened before the clone is shown: that one stays");
  await late("HC-own-back", null, async () => { const l = await cloneTo(C); await showChat(B); await showChat(A); await letGo(l); }, A, "…and the first one, gone back to");
  // (…while the clone itself is still being made: Back to the chat before)
  {
    let make = null; const made1 = at["clone.make"];
    await showChat(B); await showChat(A); next = C;
    at["clone.make"] = async (p) => { const r = await made1(p); await new Promise((f) => { make = f; }); return r; };
    await menuOf(A); await choose(); await until(`!!document.querySelector("${dlg} .primary:not(:disabled)")`, 8000); await click(`${dlg} .primary`);
    for (let i = 0; i < 200 && !make; i++) await sleep(25);
    await ev(`(history.back(), true)`); await until(`document.querySelector('#threads .thread.on')?.dataset.thread === "${B}"`, 8000);
    make?.(); at["clone.make"] = made1; await sleep(1500);
    const is = await shown(); ok("HC-own-making", !!make && is === B, "gone back to another chat while the clone is being made: that one stays", { is, B });
    if (await ev(`!!document.querySelector("${dlg}")`)) await ev(`(document.querySelector("${dlg}").close(), true)`);
  }
  await late("HC-own-reopened", home_, async () => { const l = await cloneTo(C); await showChat(A); await letGo(l); }, A, "…and from Home, the chat shown before it");
  await late("HC-own-home", null, async () => { const l = await cloneTo(C); await home_(); await letGo(l); }, "Home", "…and Home");
  const board = async () => { await click("#side-board"); await until(`document.body.classList.contains("board-on")`, 8000); };
  await late("HC-own-board", null, async () => { const l = await cloneTo(C); await board(); await letGo(l); }, "board", "…and the board");
  await late("HC-own-board-back", null, async () => { const l = await cloneTo(C); await board(); await click(`#threads .thread[data-thread="${A}"]`); await until(`!document.body.classList.contains("board-on")`, 8000); await letGo(l); }, A, "…and the chat behind the board, gone back to");
  await late("HC-two", null, async () => { const l = await cloneTo(C), m = await cloneTo(B); await letGo(l); const first = await shown(); await letGo(m); ok("HC-two-first", first === C, "two clones made: the first is shown", first); }, B, "…then the second");
  await late("HC-two-turned", null, async () => { const l = await cloneTo(C), m = await cloneTo(B); await letGo(m); l("Older"); await sleep(500); ok("HC-two-older", !(await ev(text("#threads"))).includes("Older"), "a list asked for before the one shown: not taken"); }, B, "the second one's list first: the second stays");
  at["clone.make"] = make0;

  // (another chat opened while the host's list, with the clone in it, is on its way: that one stays)
  await showChat(B); await menuOf(B); await choose(); await until(`!!document.querySelector("${dlg} .primary:not(:disabled)")`, 8000);
  lists = 0;
  at["chat.list"] = async () => { lists++; await sleep(1000); };
  await click(`${dlg} .primary`); await until(`!document.querySelector("${dlg}")`);
  for (let i = 0; i < 100 && !lists; i++) await sleep(20);
  await showChat(A); await sleep(1500); delete at["chat.list"];
  ok("HC-elsewhere", lists > 0 && await ev(`document.querySelector('#threads .thread.on')?.dataset.thread === "${A}"`), "another chat opened as the clone is made: it stays shown", [lists, await ev(who)]);
  // (two made from one chat, the second before the first is listed: the second is shown in the end)
  await showChat(B); lists = 0; let listed = 0;
  at["chat.list"] = async () => { lists++; await sleep(1500); listed++; };
  for (const id of [A, C]) {
    refuse = () => ({ result: { conversation: id, handle: null, tags: [], summary: false, sensors: 0, sensorsLeft: 0 } });
    await menuOf(B); await choose(); await until(`!!document.querySelector("${dlg} .primary:not(:disabled)")`, 8000);
    await click(`${dlg} .primary`); await until(`!document.querySelector("${dlg}")`);
    if (id === A) for (let i = 0; i < 100 && !lists; i++) await sleep(20);
  }
  const early = listed;
  await until(`document.querySelector('#threads .thread.on')?.dataset.thread === "${C}"`, 6000); await sleep(300);
  refuse = null; delete at["chat.list"];
  ok("HC-two", !early && await ev(`document.querySelector('#threads .thread.on')?.dataset.thread === "${C}"`), "two clones made one after the other: the second is shown", [early, lists, await ev(who)]);

  // ---- a host with cloning off, and one from before it
  for (const [name, code] of [["off", -32003], ["old", -32601]]) {
    off = null; reqs = [reqOf("c6666ffff")]; changed(); await showChat(A); await until(`!!document.querySelector("${card()}")`);
    off = { code, message: "cloning agents is off on this host" }; changed();
    ok(`HC-${name}`, await seen(`!document.querySelector("#host-clones") && !/Waiting for you/.test(${text("#threads")})`) && (await menuOf(A)).filter((x) => !/^Move /.test(x)).join() === "Rename,Pin,Agent and model…,Clear context…,Export…,Name and project…,Archive…,Delete", `a host ${name === "off" ? "with cloning off" : "from before cloning"}: no card and no menu item`, await ev(text(".tmenu")));
    await ev(`(document.querySelector(".tmenu")?.remove(), true)`);
  }
  // (it goes off while the dialog's open)
  off = null; changed(); await until(`true`); await sleep(300); await menuOf(A); await choose(); await until(`!!document.querySelector("${dlg} .primary:not(:disabled)")`, 8000);
  off = { code: -32601, message: "no" }; await click(`${dlg} .primary`);
  ok("HC-late", await seen(`/Not cloned: update Sagebrush on lab box to clone agents there\\./.test(${text(dlg)})`), "an older host in its place meanwhile: said to update it");
  await click(`${dlg} .row button`);
  // (no answer: nothing asked over and over. The page's ten-second timers are held here, and run by hand)
  await ev(`(() => { const t = window.setTimeout; window.held = []; window.heldBack = () => { window.setTimeout = t; }; window.setTimeout = (f, ms, ...a) => ms === 10000 ? (held.push(f), t(() => {}, 0)) : t(f, ms, ...a); return true; })()`);
  off = null; reqs = [reqOf("c7777abcd")]; const get0 = at["clone.get"], list1 = at["clone.list"]; let lists1 = 0; asked.length = 0;
  const gets = () => asked.filter(([m]) => m === "get").length, quiet = async () => { for (let n = -1; n !== gets() + lists1;) { n = gets() + lists1; await sleep(1500); } };
  at["clone.get"] = () => { asked.push(["get"]); return { error: { code: -32603, message: "the host couldn't" } }; };
  at["clone.list"] = (...a) => { lists1++; return list1(...a); };
  changed(); await until(`held.length > 0`); await quiet();
  ok("HC-calm", gets() > 0 && gets() <= 2, "a request the host can't tell: not asked for over and over", gets());
  // (and once more later for all of them, not once for each change)
  for (let i = 0; i < 4; i++) { changed(); await sleep(50); }
  await quiet(); asked.length = lists1 = 0;
  await ev(`(held.splice(0).forEach((f) => f()), true)`); await until(`held.length > 0`); await quiet();
  ok("HC-retry", gets() === 1 && lists1 === 1, "…and tried again later as one", [gets(), lists1]);
  await ev(`(heldBack(), true)`); at["clone.list"] = list1;
  at["clone.get"] = get0;

  // ---- a second host, that names a chat of the first
  reqs = []; changed(); await showChat(A);
  const mine = new Set(), list0 = at["clone.list"];
  at["clone.list"] = (p, table) => { mine.add(table); return list0(p); }; changed();
  for (let i = 0; i < 100 && !mine.size; i++) await sleep(50);
  let theirs = 0;
  at["clone.list"] = (p, table) => (mine.has(table) ? list0(p) : (theirs++, { result: { requests: [reqOf("cdddd4444")] } }));
  at["clone.get"] = () => ({ result: { request: reqOf("cdddd4444") } });
  H2 = startHost({ ...hostOpts, dir: join(home, ".second"), work: join(home, "work2"), name: "other box", port: 0 });
  await go(`${origin}/agents/?speed=20&second=1#${H2.transport.pairing().query}`);
  await until(`!!document.querySelector('dialog[open] .sb-yes')`, 10000); await click("dialog[open] .sb-yes");
  for (let i = 0; i < 200 && !theirs; i++) await sleep(50);
  await showChat(A); await sleep(600);
  ok("HC-host", theirs > 0 && await ev(`!document.querySelector("#host-clones") && !/Waiting for you/.test(${text("#threads")})`), "another host's request that names this host's chat: no card on it, nothing in the list", [theirs, await ev(text("#threads"))]);
  }
  ok("HC-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));

  console.log(`${checks - fails}/${checks} passed${fails ? "" : ", all passed"}`);
  code = fails ? 1 : 0;
} catch (e) {
  console.log("FAIL (stopped): " + String(e?.stack ?? e).slice(0, 600));
} finally {
  for (const h of [H, H2]) try { h?.stop(); } catch {}
  chrome.kill("SIGKILL");
  server?.kill("SIGKILL");
  await sleep(200);
  rmSync(profile, { recursive: true, force: true });
  if (process.env.KEEP !== "1") rmSync(home, { recursive: true, force: true });
}
process.exit(code);
