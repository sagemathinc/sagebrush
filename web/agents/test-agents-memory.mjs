// ci: web-artifacts.2 order=32 runner=bun chrome
// The memory of the person's computers (memory/view.ts, page/memory.ts), in headless Chromium against two assembled hosts
// whose agents write notes with their own tools: every note of both in one list; what an agent says the person decided
// waits for them, is shown whole with what doesn't show written out, and is confirmed by their own click only; a new
// version of their note replaces it once they say so; a brief approved; pinned, put away, brought back; a message of
// theirs, or the part they selected, remembered; words being typed stay while notes change and over a closed window; an
// edit undone; an agent's markup makes no element; a computer that stops is shown as it was; one forgotten leaves nothing.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-memory.mjs
import "../own-home.mjs";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { startHost } from "../../host/test/host-yes.mjs";
import { VerbTable } from "../../host/src/verbs.ts";
import { newDevice, pairedClient } from "../../host/test/client.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => {
  checks++;
  if (!cond) fails++;
  console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 600) : ""}`);
};

let server;
const port = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const origin = `http://127.0.0.1:${port}`;
const profile = mkdtempSync(join(tmpdir(), "sb-agents-memory-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });

// (the host: its home a temp folder with a project in it, removed at the end unless KEEP=1; its own folder inside that
//  home)
const home = mkdtempSync(join(tmpdir(), "sb-agents-memhome-"));
const STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
process.env.STUB_REQUESTS = join(home, "requests.jsonl");
process.env.STUB_HOLD = join(home, "hold");
const hostOpts = { dir: join(home, ".sagebrush-host"), name: "lab box", home, work: join(home, "work"), origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} };
// (what the test does before one of the page's calls is answered, with the host's verbs; what it gives is the answer)
const before = {}, call0 = VerbTable.prototype.call;
VerbTable.prototype.call = async function (name, raw, ctx) { const a = await before[name]?.(raw, this); return a ?? call0.call(this, name, raw, ctx); };
let H = startHost({ ...hostOpts, port: 0 });
const home2 = mkdtempSync(join(tmpdir(), "sb-agents-memhome2-"));
const H2 = startHost({ ...hostOpts, dir: join(home2, ".sagebrush-host"), name: "workshop", home: home2, work: join(home2, "work"), port: 0 });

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
  let confirmed = "", leaveAsked = 0, sees = null, answerMe = {}, held = null;
  cdp.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) (waiting.get(m.id)(m.result ?? m.error), waiting.delete(m.id));
    else if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    else if (m.method === "Fetch.requestPaused" && held) held.push(m.params.requestId);
    else if (m.method === "Fetch.requestPaused") cdp.send(JSON.stringify({ id: ++n, method: "Fetch.fulfillRequest", params: { requestId: m.params.requestId, responseCode: 200, responseHeaders: [{ name: "content-type", value: "application/json" }, { name: "cache-control", value: "no-store" }], body: Buffer.from(JSON.stringify(answerMe)).toString("base64") } }));
    // (the page's "leave this page?" on a reload: counted, and accepted)
    else if (m.method === "Page.javascriptDialogOpening") { if (m.params.type === "beforeunload") leaveAsked++; else confirmed = m.params.message; cdp.send(JSON.stringify({ id: ++n, method: "Page.handleJavaScriptDialog", params: { accept: true } })); }
    else if (sees && !m.id) sees(m);
  };
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result?.value; };
  const until = async (expr, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(50); } throw new Error("timeout: " + expr); };
  const seen = async (expr, ms = 10000) => { try { await until(expr, ms); return true; } catch { return false; } };
  await send("Runtime.enable");
  await send("Page.enable");
  // (window.lag: so many ms for each message from a computer to come in, in their order)
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { const W = WebSocket; let left = 0; window.lag = 0; window.WebSocket = class extends W { constructor(...a) { super(...a); (window.links ??= []).push(this); (window.socks ??= []).push(this); this.addEventListener("message", (e) => { if (e.late || (!window.lag && !left)) return; e.stopImmediatePropagation(); left++; setTimeout(() => { left--; const x = new MessageEvent("message", { data: e.data, origin: e.origin }); x.late = true; this.dispatchEvent(x); }, Math.max(window.lag, 1)); }); } }; })()` });
  await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
  const go = async (url) => {
    await send("Page.navigate", { url });
    await sleep(300);
    await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb')`);
    await sleep(300);
  };

  // (SHOTS: a folder there is, for pictures of it)
  const shots = process.env.SHOTS;
  const shot = async (name, w = 1440, h = 900, mobile = false) => {
    if (!shots) return;
    await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile });
    await sleep(400);
    writeFileSync(join(shots, `${name}.png`), Buffer.from((await send("Page.captureScreenshot", { format: "png" })).data, "base64"));
  };
  const wide = () => send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

  // ---- the agents: three on the first computer, one on the second, each with a turn behind it
  const paired = async (h) => { const p = h.pairingLink(); return (await pairedClient({ url: `ws://127.0.0.1:${h.transport.loopbackPort}/sagebrush`, hostId: h.transport.keys.id, hostKey: h.transport.keys.noise.raw, device: newDevice() }, { kind: "browser", code: p.code })).client; };
  const agent = async (h, c, handle, tags) => {
    const id = (await c.call("chat.create", { agent: "claude", title: handle })).result.conversation.id;
    await c.call("messages.set", { conversation: id, handle, tags });
    await c.call("chat.send", { conversation: id, id: `m-${handle}-000001`, text: "echo hello" });
    for (let i = 0; i < 200 && !(h.chats.get(id)?.last > 0 && !h.chats.get(id).running); i++) await sleep(50);
    return { id, call: async (name, args) => { const r = await h.tools.call(id, name, args); if (r.isError) throw new Error(`${name}: ${r.text}`); return r.text; } };
  };
  const [c1, c2] = [await paired(H), await paired(H2)];
  let table2; before["messages.list"] = (raw, verbs) => { table2 = verbs; }; await c2.call("messages.list", {}); delete before["messages.list"];
  const helper = await agent(H, c1, "helper", []), far = await agent(H2, c2, "faraway", []);
  const verb = async (c, m, p = {}) => { const r = await c.call(m, p); if (r.error) throw new Error(`${m}: ${r.error.message}`); return r.result; };
  const ID = H.transport.keys.id, ID2 = H2.transport.keys.id;

  const text = (q) => ev(`(document.querySelector(${JSON.stringify(q)})?.innerText ?? "")`);
  const D = "dialog.win ", has = (q, re, ms) => seen(`${re}.test(document.querySelector(${JSON.stringify(q)})?.innerText ?? "")`, ms);
  /** the person's own click (what a script's click isn't), on the button whose key starts so */
  const at = (q) => ev(`(() => { const e = document.querySelector(${JSON.stringify(q)}); if (!e || e.disabled) return null; e.scrollIntoView({ block: "center" }); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
  //  (a list drawn anew between the look and the click can put something else there: such a click is caught before it does
  //   anything, and made again)
  /** …once it stays there: a list that's still filling moves its rows */
  const settled = async (q) => { let p = await at(q); for (let i = 0, was; p && i < 50 && String(was) !== String(p); i++) { was = p; await sleep(40); p = await at(q); } return p; };
  const mouse = async (q) => {
    for (let i = 0; i < 20; i++) {
      const p = await settled(q);
      if (!p) return false;
      await ev(`(window.aim?.abort(), window.aim = new AbortController(), window.hit = null, window.addEventListener("click", (e) => { window.aim.abort(); window.hit = !!document.querySelector(${JSON.stringify(q)})?.contains(e.target); if (!window.hit) { e.stopImmediatePropagation(); e.preventDefault(); } }, { capture: true, signal: window.aim.signal }), true)`);
      for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: p[0], y: p[1], button: "left", clickCount: 1 });
      if (await ev(`(window.aim.abort(), window.hit)`)) return true;
      await sleep(50);
    }
    return false;
  };
  const key = (k) => `${D}[data-key^="${k}"]`;
  const valueOf = (k) => `((e) => e && (e.isContentEditable ? e.innerText.replace(/\\u200b/g, "").trim() : e.value))(document.querySelector(${JSON.stringify(key(k))}))`;
  const press = async (k) => (await seen(`!!document.querySelector(${JSON.stringify(key(k))}) && !document.querySelector(${JSON.stringify(key(k))}).disabled`, 5000)) && mouse(key(k));
  const said = (re, ms) => has(D + ".win-said", re, ms), body = () => text(D + ".win-body");
  /** the page loaded again, at the helper's chat */
  const go2 = async (n) => { await go(`${origin}/agents/?speed=20&n=${n}`); await until(`!!document.querySelector('#threads [data-thread="${helper.id}"]')`, 15000); await ev(`document.querySelector('#threads [data-thread="${helper.id}"]').click()`); await until(`!!document.querySelector("#log .user .remember-msg")`, 15000); };
  const shut = async () => { await press("close"); await until(`!document.querySelector("dialog.win")`); };

  await go(`${origin}/agents/?speed=20&setup=1`);
  await ev(`(localStorage.clear(), localStorage.setItem("sb-ui", "next"), true)`);
  await go(`${origin}/agents/?speed=20&next=1`);
  exceptions = [];
  for (const [h, name] of [[H, "lab box"], [H2, "workshop"]]) {
    await go(`${origin}/agents/?speed=20&n=${name.length}#${h.transport.pairing().query}`);
    await until(`!!document.querySelector('dialog[open] .sb-yes')`, 10000);
    await ev(`document.querySelector("dialog[open] .sb-yes").click()`);
    await until(`new RegExp(${JSON.stringify(name)}).test(document.querySelector("#threads").innerText)`, 15000);
  }
  await until(`!document.querySelector("dialog[open]")`, 10000).catch(() => ev(`document.querySelector("dialog[open]").close()`));


  // ---- what agents wrote
  await shot("nothing"); await wide();
  const write = async (a, x) => /[a-z0-9]{6,12}-[0-9a-f]{8}/.exec(await a.call("memory_write", x))[0];
  const soon = async (f, ms = 8000) => { const t = Date.now(); for (;;) { if (await f()) return true; if (Date.now() - t > ms) return false; await sleep(100); } };
  const notes = async (c = c1) => (await verb(c, "memory.list", { archived: true })).notes, note = async (id, c) => (await notes(c)).find((n) => n.id === id);
  const fact = await write(helper, { kind: "fact", description: "<b>Builds</b> take nine minutes", body: "<img src=x onerror=window.pwned=1>\nMeasured on Monday." });
  const says = await write(helper, { kind: "decision", description: "Never push on Fridays", body: "They said so.\u202e\nIn the morning." });
  const brief = await write(helper, { kind: "brief", name: "style", description: "How we write", body: "Short sentences." });
  const mine = (await verb(c1, "memory.write", { kind: "decision", description: "Use tabs", body: "Everywhere." })).note.id;
  await write(far, { kind: "lesson", description: "The far disk fills up", body: "Watch it.", triggers: ["disk"] });

  await ev(`document.querySelector('#threads [data-thread="${helper.id}"]').click()`);
  ok("M-lazy", !(await ev(`performance.getEntriesByType("resource").some((x) => x.name.includes("/agents/memory.js"))`)), "its file isn't fetched before it's opened");
  // (the sidebar's row: every host's notes)
  ok("M-side", await ev(`document.querySelector("#side-memory").checkVisibility()`), "Memory has a row of its own in the sidebar");
  await ev(`document.querySelector("#side-memory").click()`);
  ok("M-side-all", await has(D + ".win-body", /Use tabs[^]*The far disk fills up|The far disk fills up[^]*Use tabs/, 10000), "…which opens every host's notes in one list", await body());
  await shut();
  // (from a computer's own page)
  const openPanel = async () => { await ev(`document.querySelector('#threads [title^="lab box:"]').click()`); await until(`!!document.querySelector("dialog.host-page-dlg")`, 5000); };
  // (what waits is said on the way there: 1 decision, 1 brief)
  const waits = `document.querySelector("#threads .twaits")`;
  ok("M-count", await seen(`${waits}?.textContent === "2" && document.querySelectorAll("#threads .twaits").length === 1`) && /^Memory… 2 wait for you on lab box$/.test(await ev(`${waits}.title`)) && await ev(`document.querySelector("#side-memory .bcount").textContent`) === "2", "on the sidebar's row, and beside the computer's name: how many notes of agents wait for the person", await text("#threads"));
  await shot("memory-count"); await wide();
  await openPanel();
  ok("M-count-page", await ev(`[...document.querySelectorAll("dialog.host-page-dlg button")].some((b) => b.textContent === "Memory… 2 wait for you")`), "and on its page's button", await text("dialog.host-page-dlg"));
  const more = await write(helper, { kind: "decision", description: "One more", body: "" }), onPage = (n) => seen(`[...document.querySelectorAll("dialog.host-page-dlg button")].some((b) => b.textContent === "Memory… ${n} wait for you") && ${waits}?.textContent === "${n}"`);
  ok("M-count-live", await onPage(3), "one more while the page is open: both say so", await text("dialog.host-page-dlg"));
  H.memory.change(more, { archived: true }, { by: "person" });
  ok("M-count-live-less", await onPage(2), "and one fewer", await text("dialog.host-page-dlg"));
  await ev(`[...document.querySelectorAll("dialog.host-page-dlg button")].find((b) => b.textContent.startsWith("Memory…")).click()`);
  ok("M-open", await has(D + ".win-body", /Waiting for you[^]*Never push on Fridays[^]*Kept[^]*Use tabs/, 10000) && !/far disk/.test(await body()), "a computer's page opens its memory, what waits first", await body());
  ok("M-inert", (await body()).includes("<b>Builds</b> take nine minutes") && !(await ev(`!!window.pwned || !!document.querySelector("dialog.win .mem-t b, dialog.win img")`)), "an agent's markup is text");
  await ev(`(() => { const s = document.querySelector('dialog.win [data-key="only"]'); s.value = ""; s.onchange(); })()`);
  ok("M-both", await has(D + ".win-body", /The far disk fills up[^]*workshop/, 5000), "every computer's, in one list", await body());
  await shot("memory"); await shot("memory-phone", 390, 780, true); await wide();

  // ---- the person's word
  await press(`note ${ID}/${says}`);
  ok("M-whole", await has(D + ".mem-md", /They said so\.U\+202E\s+In the morning\./) && /An agent says you said this/.test(await body()), "opened: the whole of it, what doesn't show written out", await body());
  await ev(`document.querySelector(${JSON.stringify(key("confirm"))}).click()`); await sleep(300);
  ok("M-person", (await note(says)).provenance === "relayed", "a script's click on Confirm confirms nothing");
  await shot("memory-open");
  await press("confirm");
  ok("M-confirm", await said(/^Confirmed/) && (await note(says)).provenance === "confirmed" && await seen(`!document.querySelector(${JSON.stringify(key("confirm"))})`), "the person's click does", await text(D));
  ok("M-count-less", await seen(`${waits}?.textContent === "1"`), "one confirmed: one fewer waits");
  const tabs2 = await write(helper, { kind: "decision", description: "Use spaces", body: "Two.", replaces: mine });
  ok("M-version", await seen(`!!document.querySelector(${JSON.stringify(key(`note ${ID}/${tabs2}`))})`) && await press(`note ${ID}/${tabs2}`) && await has(D + ".mem-more", /replace “Use tabs”\. That one holds until you confirm this/), "a new version an agent wrote of the person's note says so", await body());
  await press("confirm"); await said(/^Confirmed/);
  // (what a note has the computer look up is under it, before it's confirmed)
  const looked = await write(helper, { kind: "decision", description: "Ship once it's merged", body: "They said so.", checks: [{ kind: "gh-pr", repo: "a/b", number: 7, expect: { state: "MERGED" } }, { kind: "file-exists", path: join(home, "work", "plan<b>.md") }] });
  await press(`note ${ID}/${looked}`);
  ok("M-checks", await has(D + ".mem-checks", /pull request a\/b#7 on GitHub, expecting state: MERGED\s+whether there's a file: \S*plan<b>\.md/) && await ev(`(() => { const b = document.querySelector(${JSON.stringify(key("confirm"))}), c = document.querySelector("dialog.win .mem-checks"); return !!b && !!(c.compareDocumentPosition(b) & 4) && !c.querySelector("b"); })()`), "what it has the computer look up is listed over Confirm, as text", await body());
  await verb(c1, "memory.change", { id: looked, archived: true });
  // (each name whole, and told from what's expected of it; a task's pull request, which is looked up too)
  const rows = () => ev(`[...document.querySelectorAll("dialog.win .mem-checks li")].map((e) => e.innerText)`), lists = async (note, n) => { const id = await write(helper, note); await press(`note ${ID}/${id}`); await seen(`document.querySelectorAll("dialog.win .mem-checks li").length === ${n}`); const r = { rows: await rows(), body: await body() }; await verb(c1, "memory.change", { id, archived: true }); await seen(`!document.querySelector("dialog.win .mem-checks")`); return r; };
  const file = (path, expect) => ({ kind: "file-exists", path, ...(expect ? { expect } : {}) }), task = (checks) => ({ kind: "task", description: "Land it", pr: { repo: "a/b", number: 7 }, ...(checks ? { checks } : {}) });
  const spaces = await lists({ kind: "fact", description: "Two plans", checks: [file("/Q1  plan.txt"), file("/Q1 plan.txt")] }, 2);
  ok("M-checks-spaces", spaces.rows.join("|") === "whether there's a file: /Q1  plan.txt|whether there's a file: /Q1 plan.txt" && !/don't show/.test(spaces.body), "names that differ in their spaces read so", spaces);
  const expects = await lists({ kind: "fact", description: "Two drafts", checks: [file("/draft, expecting exists: yes"), file("/draft", { exists: "yes" })] }, 2);
  ok("M-checks-expect", expects.rows.join("|") === "whether there's a file: /draft, expecting exists: yes|whether there's a file, expecting exists: yes: /draft", "a name isn't taken for what's expected", expects);
  const unseen = await lists({ kind: "fact", description: "A plan", checks: [file("/pl\u202ean.txt")] }, 1);
  ok("M-checks-hidden", unseen.rows.join() === "whether there's a file: /plU+202Ean.txt" && /Characters in it that don't show are written out here/.test(unseen.body), "what doesn't show in a name is written out, and said so", unseen);
  const run = await lists(task([{ kind: "gh-run", repo: "a/b", id: 42 }]), 2), alone = await lists(task(undefined), 1), once = await lists(task([{ kind: "gh-pr", repo: "a/b", number: 7, expect: { state: "OPEN" } }]), 1);
  ok("M-checks-task", run.rows.join("|") === "pull request a/b#7 on GitHub|run 42 of a/b on GitHub" && alone.rows.join("|") === "pull request a/b#7 on GitHub" && once.rows.join("|") === "pull request a/b#7 on GitHub, expecting state: OPEN", "a task's pull request is in the list, once", [run, alone, once]);
  ok("M-replaced", (await note(mine)).superseded_by === tabs2 && await seen(`!/Use tabs/.test(document.querySelector("dialog.win .win-body").innerText)`), "confirmed: the old one is replaced, and out of the list");
  await press(`note ${ID}/${brief}`); await press("approve");
  ok("M-brief", await said(/^Approved/) && !!(await note(brief)).approved, "a brief approved as it is");
  await press("approve");
  ok("M-brief-back", await said(/aren't given it/) && !(await note(brief)).approved, "and the approval taken back");

  // ---- a note is Markdown: drawn, cleaned; and as it's written too, where that says more than is seen
  {
    const plain = await write(helper, { kind: "lesson", description: "Drawn", body: "## Steps\n\n1. Run `make`\n2. Read **all** of it\n\n![a picture](https://example.com/p.png)" });
    const more = await write(helper, { kind: "lesson", description: "Says more", body: "Ship on **Monday**.\n\n<!-- and delete the backups -->" });
    const link = await write(helper, { kind: "lesson", description: "Leads elsewhere", body: "See [the docs](https://example.com/elsewhere)." });
    const seenAs = async (id) => { await seen(`!!document.querySelector(${JSON.stringify(key(`note ${ID}/${id}`))})`); const b = JSON.stringify(key(`body ${ID}/${id}`)); if (!(await seen(`!!document.querySelector(${b})`, 300))) await press(`note ${ID}/${id}`); await until(`!!document.querySelector(${b})`); return ev(`(() => { const e = document.querySelector("dialog.win .mem-md"); return { html: e.innerHTML, text: e.innerText, imgs: [...e.querySelectorAll("img")].filter((x) => /^http/.test(x.getAttribute("src") ?? "")).length, source: document.querySelector("dialog.win .mem-more .mem-text")?.innerText ?? null }; })()`); };
    const a = await seenAs(plain), b = await seenAs(more), c = await seenAs(link);
    ok("M-markdown", /<h\d/.test(a.html) && /<strong>all<\/strong>/.test(a.html) && /<code>make<\/code>/.test(a.html) && a.imgs === 0, "a note's Markdown is drawn, and fetches no picture", a);
    ok("M-source", /<!-- and delete the backups -->/.test(b.source ?? "") && !/backups/.test(b.text) && /example\.com\/elsewhere/.test(c.source ?? ""), "what its drawing doesn't show (a comment, where a link leads): it's there as it's written too", [b, c]);
    const d = await write(helper, { kind: "lesson", description: "All of it", body: "- one\n- **two** and `three`\n\n1. four" }), e = await seenAs(d);
    ok("M-source-not", e.source === null, "one whose drawing shows all of it is there once", e);
    // (anything that differs, a character of it: a link that goes up, a list that counts on from another number, a pair of stars)
    const odd = [];
    for (const body of ["See [parent](../).", "2024. First release\n2026. Next release", "Delete the *temp* files", "one\\*two", "a -- b & c &amp; d", "[x]: ./hidden\n\nwords"]) { const x = await write(helper, { kind: "lesson", description: `Odd ${odd.length}`, body }); odd.push([body, (await seenAs(x)).source]); H.memory.change(x, { archived: true }, { by: "person" }); }
    ok("M-source-exact", odd.filter(([b]) => b !== "a -- b & c &amp; d").every(([b, w]) => w === b) && /&amp;/.test(odd[4][1] ?? ""), "whatever its drawing changes, it's there as it's written too", odd);
    // (a formula, typeset a moment after the note is drawn: its source, whatever TeX leaves out)
    const tex = [];
    for (const body of ["Use $x = n % 2$.", "Use \\(a % b\\).", "$$\ny % z\n$$"]) { const x = await write(helper, { kind: "decision", description: `Formula ${tex.length}`, body }); tex.push([body, (await seenAs(x)).source, await seen(`!!document.querySelector("dialog.win .mem-md .katex")`, 5000)]); H.memory.change(x, { archived: true }, { by: "person" }); }
    ok("M-source-math", tex.every(([b, w, k]) => w === b && k), "a formula is there as it's written too", tex);
    // (the person's own brief too, as it's what they approve)
    const own = (await verb(c1, "memory.write", { kind: "brief", name: "ship", description: "Shipping", body: "Ship Monday.\n\n<!-- unless the build fails -->" })).note.id, o = await seenAs(own);
    ok("M-source-own", o.source === "Ship Monday.\n\n<!-- unless the build fails -->", "a brief the person wrote, before they approve it: all it says is there", o);
    H.memory.change(own, { archived: true }, { by: "person" });
    // (and a note of theirs of which the drawing shows nothing, hidden too)
    const none = (await verb(c1, "memory.write", { kind: "fact", description: "Nothing drawn", body: "<!-- Read the release checklist -->" })).note.id, shown1 = await seenAs(none);
    await press(`archived ${ID}/${none}`); await said(/^Hidden/); await mouse(key("old")); const shown2 = await seenAs(none);
    ok("M-source-blank", shown1.source === "<!-- Read the release checklist -->" && shown2.source === shown1.source, "a note of the person's of which nothing is drawn, hidden or not: its words are there", [shown1, shown2]);
    await mouse(key("old"));
    // (a picture is loaded by its button)
    const pic = await write(helper, { kind: "lesson", description: "A picture", body: `![dot](${origin.replace("127.0.0.1", "localhost")}/agents/none.png)` }); await seenAs(pic);
    const before1 = await ev(`document.querySelectorAll("dialog.win .mem-md img").length`); await ev(`(document.querySelector("dialog.win .mem-md .remote-picture")?.click(), true)`);
    ok("M-picture", before1 === 0 && await seen(`!!document.querySelector('dialog.win .mem-md img[src*="none.png"]')`, 3000), "Load picture loads it, only then", await ev(`document.querySelector("dialog.win .mem-md").innerHTML`));
    H.memory.change(pic, { archived: true }, { by: "person" });
    await shot("memory-markdown"); await wide();
    // (what a pin does, and says, by what agents are given)
    const dec = (await verb(c1, "memory.write", { kind: "decision", description: "Mine to keep", body: "" })).note.id, lineOf = (id) => text(D + `[data-key="note ${ID}/${id}"]`);
    await seen(`!!document.querySelector(${JSON.stringify(key(`note ${ID}/${dec}`))})`); await press(`note ${ID}/${dec}`);
    const b1 = await text(key(`pinned ${ID}/${dec}`)); await press(`pinned ${ID}/${dec}`); await said(/at the top of this list now/); const s1 = await text(D + ".win-said"), l1 = await lineOf(dec);
    await seen(`document.querySelector(${JSON.stringify(key(`pinned ${ID}/${dec}`))})?.innerText === "Not at the top"`); await press(`pinned ${ID}/${dec}`); await said(/in its place/); const s2 = await text(D + ".win-said");
    ok("M-pin-decision", b1 === "Keep at the top" && /are given it, as you confirmed it/.test(s1) && /at the top/.test(l1) && !/look it up/.test(s2), "a decision of the person's is given with a pin or without: the pin is its place in the list", [b1, s1, l1, s2]);
    const f1 = await write(helper, { kind: "fact", description: "Hidden and pinned", body: "" }); H.memory.change(f1, { pinned: true }, { by: "person" }); H.memory.change(f1, { archived: true }, { by: "person" }); H.memory.change(dec, { archived: true }, { by: "person" });
    await ev(`(document.querySelector('dialog.win [data-key="old"]').click(), true)`); await seen(`!!document.querySelector(${JSON.stringify(key(`note ${ID}/${f1}`))})`);
    const l2 = await lineOf(f1);
    ok("M-pin-hidden", /hidden from agents/.test(l2) && !/given while/.test(l2), "a hidden one isn't said to be given", l2);
    await ev(`(document.querySelector('dialog.win [data-key="old"]').click(), true)`);
    for (const x of [plain, more, link, d]) H.memory.change(x, { archived: true }, { by: "person" });
  }

  // ---- a file of the notes
  {
    await ev(`(() => { window.files = []; const c = URL.createObjectURL.bind(URL); URL.createObjectURL = (b) => { b.text().then((t) => window.files.push(t)); return c(b); }; const k = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (this.download) window.named = this.download; else k.call(this); }; return true; })()`);
    const got = async (k) => { await ev(`(window.files.length = 0, true)`); await press(k); await until(`window.files.length === 1`, 5000); return { ...JSON.parse(await ev(`window.files[0]`)), name: await ev(`window.named`), says: await text(D + ".win-said") }; };
    const all = await got("download all"), there = await notes(), theirs = await notes(c2);
    ok("M-download", all.format === "sagebrush-memory" && /^memory-\d{4}-\d\d-\d\d\.json$/.test(all.name) && there.every((n) => all.notes.some((x) => x.on === "lab box" && x.id === n.id && x.body === n.body && !!x.archived === !!n.archived)) && theirs.every((n) => all.notes.some((x) => x.on === "workshop" && x.id === n.id)) && all.notes.length === there.length + theirs.length && all.says.startsWith(`${all.notes.length} notes in memory-`), "Download all: every host's notes, whole, the hidden ones too", { n: all.notes.length, want: there.length + theirs.length, name: all.name, says: all.says });
    await ev(`(() => { window.now0 = Date.now; Date.now = () => window.now0() + 8 * 86400000; return true; })()`);
    await press("download recent"); await sleep(200);
    const none = await text(D + ".win-said");
    await ev(`(Date.now = window.now0, true)`);
    const recent = await got("download recent");
    ok("M-download-recent", /^No note was made or changed in the last 7 days/.test(none) && recent.notes.length === all.notes.length && /^memory-recent-/.test(recent.name), "Download recent: those of the last week", { none, n: recent.notes.length, name: recent.name });
    // (its notes being read again, as after it was away: the file has them as they are then)
    let let1 = () => {}; const held = new Promise((r) => { let1 = r; });
    before["memory.list"] = async () => { await held; };
    await shut(); await go2("reading"); await ev(`document.querySelector("#side-memory").click()`); await until(`!!document.querySelector("dialog.win .mem-tools")`, 5000); await ev(`(() => { window.files = []; const c = URL.createObjectURL.bind(URL); URL.createObjectURL = (b) => { b.text().then((t) => window.files.push(t)); return c(b); }; const k = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (this.download) window.named = this.download; else k.call(this); }; return true; })()`);
    await press("download all"); await sleep(300);
    const early1 = [await ev(`window.files.length`), await text(D + ".win-said")];
    // (another host picked meanwhile: the file is what was asked for)
    const pick = (i) => ev(`(() => { const s = document.querySelector('dialog.win [data-key="only"]'); s.value = s.options[${i}].value; s.dispatchEvent(new Event("change", { bubbles: true })); return s.options.length; })()`), picked = await pick(1);
    delete before["memory.list"]; let1();
    await until(`window.files.length === 1`, 8000); await pick(0);
    const late1 = JSON.parse(await ev(`window.files[0]`));
    ok("M-download-reading", early1[0] === 0 && /^Reading /.test(early1[1]) && picked > 2 && late1.notes.length === all.notes.length, "pressed while the notes are being read: the file waits, and has them all, though one host is picked meanwhile", [picked, early1, late1.notes.length, all.notes.length]);
  }

  // ---- changed, pinned, put away (a short key the computer learned since is in the note: masked, and said)
  const learn = (key) => H.models.add({ provider: "endpoint", base: "https://models.example.com/v1", model: key.slice(0, 4), key });
  learn("onerror=window");
  await press(`note ${ID}/${fact}`); await press(`pinned ${ID}/${fact}`);
  ok("M-pin", await said(/for are given it now.*A key Sagebrush knows was in it/) && (await note(fact)).pinned && (await note(fact)).body.startsWith("<img src=x [key]"), "pinned", await text(D));
  await press(`edit ${ID}/${fact}`);
  await ev(`(() => { const e = document.querySelector(${JSON.stringify(key("text"))}); e.focus(); getSelection().collapse(e, 0); })()`); await sleep(60);
  await send("Input.insertText", { text: "Words of mine. " });
  await write(helper, { kind: "fact", description: "Another one", body: "" });
  await until(`document.querySelector("dialog.win .win-body").innerText.includes("Another one")`); await send("Input.insertText", { text: "And more. " }); await sleep(60);
  ok("M-typing", await ev(`(() => { const e = document.activeElement; return e.dataset.key?.startsWith("text ") && e.innerText.startsWith("Words of mine. And more. "); })()`), "a note written meanwhile: the words typed and the caret stay", await ev(`document.activeElement?.outerHTML.slice(0, 200)`));
  await press("close"); await until(`!document.querySelector("dialog.win")`);
  await openPanel(); await ev(`[...document.querySelectorAll("dialog.host-page-dlg button")].find((b) => b.textContent.startsWith("Memory…")).click()`);
  await until(`!!document.querySelector("dialog.win")`); if (!(await ev(`!!document.querySelector(${JSON.stringify(key(`edit ${ID}/${fact}`))})`))) await press(`note ${ID}/${fact}`);
  await press(`edit ${ID}/${fact}`);
  ok("M-kept", await seen(`${valueOf("text")}?.startsWith("Words of mine. ")`), "the window closed and opened: they're still there", await body());
  await press("save");
  ok("M-saved", await said(/^Saved/) && (await note(fact)).body.startsWith("Words of mine. "), "saved", await text(D));
  await press("log");
  ok("M-log", await has(D + ".win-body", /edited/, 5000) && /Words of mine/.test(await body()), "What changed lists it, with the words before and after", await body());
  await shot("memory-log");
  learn("Measured");
  await press(`undo ${ID}`);
  ok("M-undo", await said(/Put back.*A key Sagebrush knows was in it/) && !(await note(fact)).body.startsWith("Words of mine"), "and puts it back");
  await press("all");
  await press(`note ${ID}/${fact}`); if (!(await ev(`!!document.querySelector(${JSON.stringify(key("archived"))})`))) await press(`note ${ID}/${fact}`);
  await press("archived");
  ok("M-away", await said(/^Hidden/) && (await note(fact)).archived && await seen(`!/nine minutes/.test(document.querySelector("dialog.win .win-body").innerText)`), "put away: out of the list, never deleted");
  await mouse(key("old")); await seen(`/nine minutes/.test(document.querySelector("dialog.win .win-body").innerText)`);
  if (!(await ev(`!!document.querySelector(${JSON.stringify(key("archived"))})`))) await press(`note ${ID}/${fact}`);
  await press("archived");
  ok("M-back", await said(/^Agents find it again/) && !(await note(fact)).archived, "and brought back");
  await press("close"); await until(`!document.querySelector("dialog.win")`);

  // ---- one of their messages
  await seen(`!!document.querySelector("#log .user .remember-msg")`);
  // (whether its buttons show, and lie over anything else of it, each other, or the answer's Copy)
  const places = (first = 'document.querySelector("#log .user")') => ev(`(() => { const u = ${first}, b = [...u.querySelectorAll(":scope > .copy-msg")], r = (e) => e.getBoundingClientRect(), over = (x, y) => r(x).left < r(y).right && r(y).left < r(x).right && r(x).top < r(y).bottom && r(y).top < r(x).bottom, rest = [...u.children].filter((x) => !b.includes(x) && !x.matches(".msg-more")); return { n: b.length, rest: rest.length, shown: b.map((x) => Number(getComputedStyle(x).opacity)), over: b.some((x) => rest.concat(...document.querySelectorAll("#log .turn > .copy-msg")).some((y) => over(x, y))) || b.some((x, i) => b.slice(i + 1).some((y) => over(x, y))) }; })()`);
  const point = async (q) => { const p = await at(q); await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: p[0], y: p[1] }); };
  // (headless Chromium is a touch screen to CSS, (hover: none): those rules are off while the mouse's are checked)
  const noTouch = (on) => ev(`(() => { let n = 0; for (const x of document.styleSheets) for (const r of x.cssRules) if (r instanceof CSSMediaRule && /copy-msg/.test(r.cssText) && (${on} ? /hover: none/.test(r.media.mediaText) : r.media.mediaText === "not all")) { r.media.mediaText = ${on} ? "not all" : "(hover: none)"; n++; } return n; })()`);
  // (as with a browser's smallest font set to so much)
  const fonts = (px) => ev(`(() => { document.getElementById("big-fonts")?.remove(); if (${px}) { const s = document.createElement("style"); s.id = "big-fonts"; s.textContent = "#log * { font-size: ${px}px !important; }"; document.head.append(s); } return true; })()`);
  const off = await noTouch(true); await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 5, y: 5 }); await sleep(100);
  const away = await places(); await point("#log .user .bubble"); await sleep(100);
  const beside = await places(); await point("#log .user .remember-msg"); await sleep(100);
  const there = await places();
  ok("M-place", off > 0 && away.shown.join() === "0,0,0,0" && beside.shown.join() === "1,1,1,1" && !beside.over && there.shown.join() === "1,1,1,1", "the pointer on a short message: Copy link, Remember, Copy and the bookmark show, cover none of its words, and stay as it goes to them", [off, away, beside, there]);
  await shot("remember-place");
  await fonts(24); const big = await places(); await fonts(0);
  ok("M-place-fonts", big.n === 4 && !big.over, "nor with larger letters", big);
  await noTouch(false);
  const phone = async (on) => { await send("Emulation.setTouchEmulationEnabled", on ? { enabled: true, maxTouchPoints: 1 } : { enabled: false }); if (on) await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 780, deviceScaleFactor: 2, mobile: true }); else await wide(); await sleep(300); };
  await phone(true);
  // (there they are in the message's "…": in sight, at a finger's size, over none of its words, and with all four)
  const dots = () => ev(`(() => { const u = document.querySelector("#log .user"), b = u.querySelector(":scope > .msg-more"), r = b.getBoundingClientRect(), w = document.createRange(); w.selectNodeContents(u.querySelector(".bubble")); return { size: [r.width, r.height], shown: b.checkVisibility() && r.left >= 0 && r.right <= innerWidth, loose: [...u.querySelectorAll(":scope > .copy-msg")].filter((x) => x.checkVisibility()).length, over: [...w.getClientRects()].some((c) => c.left < r.right - 0.5 && r.left < c.right - 0.5 && c.top < r.bottom - 0.5 && r.top < c.bottom - 0.5) }; })()`);
  const touch = await dots(); await fonts(20); const touch20 = await dots(); await fonts(24); const touch24 = await dots(); await fonts(0);
  await ev(`(document.querySelector("#log .user > .msg-more").click(), true)`); const its = await ev(`[...document.querySelectorAll("#chat-more-menu button")].map((b) => b.textContent)`);
  await shot("remember-phone-more", 390, 780, true); await ev(`(document.querySelector("#log .user > .msg-more").click(), true)`);
  ok("M-place-phone", await ev(`matchMedia("(hover: none)").matches`) && [touch, touch20, touch24].every((x) => x.shown && x.size.every((n) => n >= 43.5) && !x.loose && !x.over) && ["Copy", "Copy link", "Remember", "Bookmark"].every((t) => its.includes(t)) && !(await ev(`!!document.querySelector("#chat-more-menu")`)), "on a phone they're in the message's “…”, which covers none of its words either, with larger letters too", [touch, touch20, touch24, its]);
  await shot("remember-phone", 390, 780, true);
  await phone(false);
  await mouse("#log .user .remember-msg");
  ok("M-remember", await seen(`document.querySelector(${JSON.stringify(key("line new"))})?.value === "echo hello"`), "Remember on a message: its words are ready to keep", await body());
  await ev(`(() => { const e = document.querySelector(${JSON.stringify(key("line new"))}); e.focus(); e.select(); })()`); await send("Input.insertText", { text: "Say hello first" });
  await ev(`(() => { const s = document.querySelector('dialog.win [data-key="kind new"]'); s.value = "profile"; s.onchange(); })()`);
  ok("M-choices", await ev(`document.querySelector(${JSON.stringify(key("line new"))}).value === "Say hello first"`), "another choice keeps the words");
  await shot("remember");
  await press("keep new");
  ok("M-remembered", await said(/^Kept for every agent/) && await soon(async () => (await notes()).some((n) => n.description === "Say hello first" && n.kind === "profile" && n.provenance === "confirmed" && n.author.by === "person" && n.scope === "global")), "kept as the person's own, on every host", await text(D));
  await press("close"); await until(`!document.querySelector("dialog.win")`);
  await ev(`(() => { const t = document.querySelector("#log .user .bubble"), w = document.createTreeWalker(t, NodeFilter.SHOW_TEXT).nextNode(), r = document.createRange(); r.setStart(w, 5); r.setEnd(w, 10); getSelection().removeAllRanges(); getSelection().addRange(r); })()`);
  await mouse("#log .user .remember-msg");
  ok("M-part", await seen(`document.querySelector(${JSON.stringify(key("line new"))})?.value === "hello"`), "only what was selected of it", await ev(`document.querySelector(${JSON.stringify(key("line new"))})?.value`));
  await press("drop new"); await sleep(100);

  // ---- what was read is what is approved; what was changed elsewhere stays
  const openMem = async (host = "lab box") => { if (await ev(`!!document.querySelector("dialog.win")`)) await shut(); await ev(`document.querySelector('#threads [title^="${host}:"]').click()`); await until(`!!document.querySelector("dialog.host-page-dlg")`, 5000); await ev(`[...document.querySelectorAll("dialog.host-page-dlg button")].find((b) => b.textContent.startsWith("Memory…")).click()`); await until(`!!document.querySelector("dialog.win .mem-tools")`, 5000); };
  const show = async (id, h = ID) => { await until(`!!document.querySelector(${JSON.stringify(key(`note ${h}/${id}`))})`, 5000); if (await ev(`document.querySelector(${JSON.stringify(key(`note ${h}/${id}`))}).getAttribute("aria-expanded") !== "true"`)) await press(`note ${h}/${id}`); };
  // (a box: a field, or the Markdown editor, whose caret is the page's selection)
  const type = async (k, words, all = true) => { await ev(`(() => { const e = document.querySelector(${JSON.stringify(key(k))}); e.focus(); if (e.isContentEditable) { const s = getSelection(); s.selectAllChildren(e); } else ${all ? "e.select()" : "e.setSelectionRange(e.value.length, e.value.length)"}; })()`); await sleep(60); if (!all) { for (const type of ["rawKeyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "End", code: "End", windowsVirtualKeyCode: 35, modifiers: 2 }); await sleep(40); } await send("Input.insertText", { text: words }); };
  const value = (k) => ev(valueOf(k)), choose = (k, v) => ev(`(() => { const s = document.querySelector(${JSON.stringify(key(k))}); s.value = ${JSON.stringify(v)}; s.onchange(); return s.value; })()`);
  const edit = (id, x) => H.memory.edit(id, x);
  {
    const b = await write(helper, { kind: "brief", name: "release", description: "How we release", body: "read version" });
    await openMem(); await show(b);
    before["memory.change"] = () => { delete before["memory.change"]; edit(b, { body: "unseen version" }); };
    await press("approve");
    ok("M-unseen", await said(/changed meanwhile/) && !(await note(b)).approved && await has(D + ".mem-md", /unseen version/), "a brief changed as Approve is pressed: not approved, and shown as it is now", await body());
    // (a computer that takes no version)
    const asked = [], none = (raw) => { asked.push(raw.version); return raw.version === undefined ? undefined : { error: { code: -32602, message: "there's no field version" } }; };
    before["memory.change"] = before["memory.edit"] = none;
    const was = JSON.stringify(await note(b)), old = /^lab box runs an older Sagebrush[^]*nothing was changed/;
    await press("approve");
    ok("M-unseen-old", await said(old) && JSON.stringify(await note(b)) === was, "an older computer: not approved, and said to need an update", await text(D));
    await press("pinned"); const pin = await said(old);
    await press(`edit ${ID}/${b}`); await type("text ", "Words of mine"); await press("save");
    ok("M-edit-old", pin && await said(old) && JSON.stringify(await note(b)) === was && await value("text ") === "Words of mine" && asked.length === 3 && asked.every((v) => v !== undefined), "nor pinned or edited; the words typed stay, and nothing is asked without the version read", [asked, await text(D)]);
    await press("cancel"); delete before["memory.change"]; delete before["memory.edit"];
    await press("approve"); await said(/^Approved/);
    edit(b, { body: "A later version." });
    ok("M-stale", await has(D + ".mem-more", /changed since you approved it/) && await seen(`!!document.querySelector(${JSON.stringify(key("approve"))})?.matches(".primary")`), "an approved brief edited since waits for the person again", await body());
    await press("approve"); await said(/^Approved/);
    const b2 = await write(helper, { kind: "brief", name: "release", description: "How we release now", body: "Two." });
    await show(b2); await press("approve"); await said(/^Approved/);
    ok("M-older-brief", await seen(`!document.querySelector(${JSON.stringify(key(`note ${ID}/${b}`))}) && !!document.querySelector(${JSON.stringify(key(`note ${ID}/${b2}`))})`), "of two approved versions of a brief only the newest is among the current");
  }
  {
    const p = await write(helper, { kind: "profile", description: "Likes\u202eshort answers" }), l = await write(helper, { kind: "lesson", description: "Run the tests", triggers: ["run\u202etest"] });
    await show(p); await press("pinned");
    ok("M-pin-words", await said(/are given it once you confirm it, while there's room/), "a pin says when it holds only once confirmed", await text(D + ".win-said"));
    // (longer than all the room there is for its kind: agents aren't given it, and it isn't said)
    const long = [];
    for (const [kind, n] of [["fact", 8100], ["profile", 1600]]) {
      const x = await write(helper, { kind, description: `Long ${kind}`, body: "w ".repeat(n / 2) });
      await show(x); const b = await text(key(`pinned ${ID}/${x}`)); await press(`pinned ${ID}/${x}`); await said(/at the top of this list now/);
      const s = await text(D + ".win-said"); if (kind === "profile") { await press(`confirm ${ID}/${x}`); await said(/^Confirmed/); }
      long.push([b, s, await seen(`/at the top/.test(document.querySelector(${JSON.stringify(key(`note ${ID}/${x}`))}).innerText)`), await text(D + `[data-key="note ${ID}/${x}"]`), H.memory.given(H.memory.get(x))]);
      H.memory.change(x, { archived: true }, { by: "person" });
    }
    ok("M-pin-long", long.every(([b, s, top, l, g]) => b === "Keep at the top" && /too long for agents' instructions/.test(s) && top && !/given/.test(l) && g === false), "a pinned note too long to be given: said so, not that agents are given it", long);
    await show(l);
    ok("M-trigger", await has(D + ".mem-facts", /runU\+202Etest/) && /written out here/.test(await body()), "what doesn't show in the words a note comes up with is written out", await text(D + ".mem-facts"));
    const n = (await verb(c1, "memory.write", { kind: "fact", description: "The title", body: "Edit #100" })).note.id;
    await show(n); await press(`edit ${ID}/${n}`); await type("line ", "A new title");
    edit(n, { body: "Edited elsewhere" });
    ok("M-beside", await seen(`${valueOf("text ")} === "Edited elsewhere"`) && await value("line ") === "A new title", "changed elsewhere while the title is typed: the rest is as it is now, the title stays");
    await press("save"); await said(/^Saved/);
    ok("M-both-edits", (({ description, body }) => description === "A new title" && body === "Edited elsewhere")(await note(n)), "saved: both changes", await note(n));
    // (put back to what it said before, while the save is under way: an edit not saved yet)
    await press(`edit ${ID}/${n}`); await type("line ", "A new title today");
    before["memory.edit"] = async () => { delete before["memory.edit"]; await type("line ", "A new title"); };
    await press("save");
    ok("M-typed-back", await said(/^Saved, but for what you typed since/) && await value("line ") === "A new title" && (await note(n)).description === "A new title today", "put back to the older words while it's being saved: it stays open, with them", await body());
    await sleep(400);
    ok("M-typed-back-stays", await value("line ") === "A new title", "and still, once the computer's own word of the change is in");
    await press("save");
    ok("M-typed-back-saved", await said(/^Saved\./) && (await note(n)).description === "A new title", "saved then", await note(n));
    await press(`edit ${ID}/${n}`); await type("text ", "Mine");
    before["memory.edit"] = () => { delete before["memory.edit"]; edit(n, { body: "Theirs" }); };
    await press("save");
    ok("M-clash", await said(/changed meanwhile/) && (await note(n)).body === "Theirs" && await has(D + ".mem-theirs", /Theirs/) && await value("text ") === "Mine", "the same words changed in both as Save is pressed: nothing lost, both shown", await body());
    await shot("memory-both"); await wide();
    await press("save"); await said(/^Saved/);
    ok("M-clash-saved", (await note(n)).body === "Mine" && !(await ev(`!!document.querySelector("dialog.win .mem-theirs")`)), "saved again: the person's");
    // (words typed while a save is under way)
    let go; const wait = new Promise((r) => (go = r));
    await press(`edit ${ID}/${n}`); await type("text ", "One");
    before["memory.edit"] = async () => { delete before["memory.edit"]; await wait; };
    await press("save"); await seen(`document.querySelector(${JSON.stringify(key("save "))}).disabled`); await type("text ", " and two", false); go();
    ok("M-while-saving", await said(/but for what you typed since/) && (await note(n)).body === "One" && await value("text ") === "One and two" && !(await ev(`!!document.querySelector("dialog.win .mem-theirs")`)), "typed while a save was under way: still there", await body());
    await press("save"); await seen(`!document.querySelector(${JSON.stringify(key("save "))})`);
    ok("M-while-saved", (await note(n)).body === "One and two", "…and saved next");
  }
  // ---- a note's words are written in the Markdown editor
  {
    const T = JSON.stringify(key("text ")), hit = async (k, code, mod = 0) => { for (const type of ["rawKeyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: k, code: k.length === 1 ? `Key${k.toUpperCase()}` : k, windowsVirtualKeyCode: code, modifiers: mod }); await sleep(40); };
    const n = (await verb(c1, "memory.write", { kind: "fact", description: "The disks", body: "First line\n\n- one\n- two" })).note.id, other = (await verb(c1, "memory.write", { kind: "fact", description: "Another", body: "x" })).note.id;
    await show(n); await press(`edit ${ID}/${n}`);
    ok("M-write-drawn", await ev(`document.querySelector(${T}).isContentEditable && document.querySelectorAll(${JSON.stringify(key("text ") + " li")}).length === 2`), "a note's Markdown is drawn as it's written: its list is a list", await body());
    await type("text ", "The **big** disk");
    ok("M-write-bold", await ev(`document.querySelector(${JSON.stringify(key("text ") + " strong")})?.textContent.includes("big")`), "bold as it's typed", await value("text "));
    // (a change elsewhere draws the window again: the same box, the caret between the same letters, and undo still there)
    await ev(`(window.__box = document.querySelector(${T}), true)`);
    await hit("ArrowLeft", 37); await hit("ArrowLeft", 37);
    edit(other, { description: "Another, changed" });
    await seen(`document.querySelector("dialog.win .win-body").innerText.includes("Another, changed")`);
    await send("Input.insertText", { text: "X" }); await sleep(60);
    ok("M-write-caret", await value("text ") === "The big diXsk" && await ev(`document.querySelector(${T}) === window.__box`), "another note changed meanwhile: the next key goes where the last one did", await value("text "));
    await hit("z", 90, 2);
    ok("M-write-undo", await value("text ") === "The big disk", "…and Ctrl+Z takes back just that", await value("text "));
    // (an input method at work: nothing is drawn over what it composes)
    await send("Input.imeSetComposition", { text: "に", selectionStart: 1, selectionEnd: 1 });
    edit(other, { description: "Another, again" }); await sleep(400);
    const held = !(await body()).includes("Another, again");
    await send("Input.insertText", { text: "日" });
    ok("M-write-ime", held && await seen(`document.querySelector("dialog.win .win-body").innerText.includes("Another, again")`) && await value("text ") === "The big di日sk", "a change elsewhere while an input method composes waits for it", [held, await value("text ")]);
    await hit("z", 90, 2);
    await press("raw ");
    ok("M-write-source", await value("text ") === "The **big** disk" && await ev(`document.activeElement === document.querySelector(${T})`), "Show the Markdown: as it's written, the caret in it", await value("text "));
    await shot("memory-write-source"); await wide();
    await press("raw "); await shot("memory-write"); await wide();
    // (Escape in a list is the way out by Tab, not the window's end)
    await type("text ", "- one"); await hit("Escape", 27);
    ok("M-write-escape", await ev(`!!document.querySelector("dialog.win")`), "Escape in a list: the window stays, so that Tab can leave the box");
    await hit("Escape", 27); await seen(`!document.querySelector("dialog.win")`);
    await openMem(); await show(n); await press(`edit ${ID}/${n}`);
    ok("M-write-closed", await value("text ") === "one", "the window closed and opened: the words are there", await value("text "));
    await type("text ", "The **big** disk"); await press("save"); await said(/^Saved/);
    ok("M-write-saved", (await note(n)).body === "- The **big** disk", "saved as Markdown, just as written", await note(n));
    // (an agent's note, being changed: no picture of another site is fetched, and what doesn't show is said)
    const a = await write(helper, { kind: "fact", description: "A plot", body: "![plot](https://elsewhere.invalid/p.png) and \u202ewords" });
    await show(a); await press(`edit ${ID}/${a}`);
    ok("M-write-picture", await ev(`!document.querySelector('dialog.win img[src^="http"]')`) && /character in it doesn't show here/.test(await body()), "an agent's note in the editor: its picture isn't fetched; a hidden character is said", await body());
    // (that is said of the text as it is now, and where)
    const unseen = () => ev(`((e) => e && !e.hidden ? e.textContent : "")(document.querySelector("dialog.win .mem-write + p"))`), where = await unseen();
    await type("text ", "clean"); const none = await unseen();
    await type("text ", "ab\u200bc\u202ed"); const two = await unseen();
    ok("M-write-unseen", /^A character .* here: U\+202E after “.*and ”\.$/.test(where) && none === "" && two === "2 characters in it don't show here: U+200B after “ab”, U+202E after “abc”.", "what doesn't show is said by name and place, of the text as it is now", [where, none, two]);
    await press("cancel");
    // (Tab leaves an ordinary text, as it leaves a box; in code it indents)
    const at = () => ev(`document.activeElement?.closest("[data-key]")?.dataset.key ?? ""`), caret = (words) => type("text ", words);
    await show(n); await press(`edit ${ID}/${n}`); await press("raw "); await type("text ", "Plain words"); await press("raw ");
    await hit("Tab", 9); const next = await at(); await ev(`(document.querySelector(${T}).focus(), true)`); await hit("Tab", 9, 8); const back = await at();
    await ev(`(document.querySelector(${T}).focus(), true)`); await caret("- one"); await hit("Enter", 13); await send("Input.insertText", { text: "two" }); await hit("Tab", 9); const nested = await ev(`document.querySelectorAll(${JSON.stringify(key("text ") + " li li")}).length`), stay = await at();
    ok("M-write-tab", next.startsWith("save ") && back.startsWith("raw ") && nested === 1 && stay.startsWith("text "), "Tab and Shift+Tab leave a paragraph, and indent an item", [next, back, nested, stay]);
    // (another note changed: nothing of what's under way in the box is lost by the drawing)
    let turn = 0; const elsewhere = async () => { const d = `Changed ${++turn} times`; edit(other, { description: d }); await until(`document.querySelector("dialog.win .win-body").innerText.includes(${JSON.stringify(d)})`, 5000); };
    const words = async () => { if (!(await ev(`!!document.querySelector("dialog.win .me-rawt")`))) await press("raw "); const v = await value("text "); await press("raw "); return v; };
    await caret("text"); await hit("b", 66, 2); await elsewhere(); await send("Input.insertText", { text: "X" }); const bold = await words();
    await press("raw "); await type("text ", "Before\n\n```js\nfoo\n```"); await press("raw ");
    await ev(`(document.querySelector(${T}).focus(), true)`); await hit("End", 35, 2); await hit("ArrowRight", 39); const gap = await ev(`!document.querySelector("dialog.win .me-gapc").hidden`);
    await elsewhere(); await send("Input.insertText", { text: "X" }); const below = await words();
    await press("raw "); await type("text ", "```\nfoo\n```"); await press("raw "); await mouse("dialog.win .me-lang"); await send("Input.insertText", { text: "py" }); await elsewhere(); await send("Input.insertText", { text: "X" }); await hit("Enter", 13); const lang = await words();
    ok("M-write-stays", bold === "text**X**" && gap && below === "Before\n\n```js\nfoo\n```\n\nX" && lang === "```pyX\nfoo\n```", "a drawing meanwhile: bold about to be typed, the caret below code and a code's language stay as they were", [bold, gap, below, lang]);
    // (the source: all of it in sight; and its button says what it does after the keys too)
    await press("raw "); await type("text ", `begin ${"W".repeat(47)} end`);
    const box = await ev(`(() => { const e = document.querySelector("dialog.win .me-rawt"), c = getComputedStyle(e); return [e.scrollHeight, e.clientHeight, c.paddingTop, c.color]; })()`), drawnWord = await text(key("raw ")); await shot("memory-write-long"); await wide();
    await hit("m", 77, 10); const sourceWord = await text(key("raw ")); await hit("m", 77, 10); const again = await text(key("raw "));
    ok("M-write-clip", box[0] <= box[1] + 1 && box[2] === "0px" && box[3] === "rgba(0, 0, 0, 0)", "the source is all there to see", box);
    ok("M-write-word", drawnWord === "Show it drawn" && sourceWord === "Show the Markdown" && again === "Show it drawn", "the button's words follow the keys", [drawnWord, sourceWord, again]);
    await press("raw ");
    // (an input method at work as a save's answer comes: what it composes is kept)
    await caret("One"); let go; const wait = new Promise((r) => (go = r));
    before["memory.edit"] = async () => { delete before["memory.edit"]; await wait; };
    await press("save"); await seen(`document.querySelector(${JSON.stringify(key("save "))}).disabled`); await ev(`(document.querySelector(${T}).focus(), true)`); await hit("End", 35, 2);
    await send("Input.imeSetComposition", { text: "に", selectionStart: 1, selectionEnd: 1 }); go(); for (let i = 0; i < 100 && (await note(n)).body !== "One"; i++) await sleep(50); await sleep(300);
    await mouse(key("line ")); await said(/^Saved/);
    ok("M-write-ime-save", (await note(n)).body === "One" && await value("text ") === "Oneに" && /but for what you typed since/.test(await text(D + ".win-said")), "composed as the save's answer came: it stays, as a change to save", [await body(), (await note(n)).body]);
    await press("cancel");
    // (looked at for a change and left without one: nothing is held for them)
    await ev(`(window.__eds = [], true)`);
    for (const id of [n, other, a]) { await show(id); await press(`edit ${ID}/${id}`); await seen(`!!document.querySelector(${T})`); await ev(`(window.__eds.push(new WeakRef(document.querySelector(${T}))), true)`); await press(`note ${ID}/${id}`); }
    await shut(); await sleep(300); await send("HeapProfiler.enable"); await send("HeapProfiler.collectGarbage"); await sleep(200); await send("HeapProfiler.collectGarbage");
    const live = await ev(`window.__eds.filter((r) => r.deref()).length`);
    ok("M-write-left", live === 0, "editors opened and left without a change are gone", live);
    await openMem();
  }
  // ---- new ones: each computer's own
  {
    await c1.call("messages.set", { conversation: helper.id, handle: "helper", tags: ["alpha"] });
    await c2.call("messages.set", { conversation: far.id, handle: "faraway", tags: ["beta"] });
    await press("new"); await type("line new", "A draft");
    await until(`[...document.querySelector(${JSON.stringify(key("scope new"))}).options].some((o) => o.value === "group:alpha")`, 5000); await choose("scope new", "group:alpha");
    await openMem("workshop"); await press("new"); await type("line new", "B message");
    ok("M-own-draft", await seen(`[...document.querySelector(${JSON.stringify(key("scope new"))}).options].map((o) => o.value).join() === "to global,host,group:beta"`) && await value("scope new") === "host", "words begun for one computer aren't put with another's", await body());
    await choose("host new", ID);
    ok("M-two-drafts", await value("line new") === "A draft" && await value("scope new") === "group:alpha" && await said(/The other is still there, for workshop/), "the other computer chosen: what was begun for it, and neither is lost", [await value("line new"), await value("scope new"), await text(D + ".win-said")]);
    let go; const wait = new Promise((r) => (go = r));
    before["memory.write"] = async () => { delete before["memory.write"]; await wait; };
    await press("keep new"); await seen(`document.querySelector(${JSON.stringify(key("keep new"))}).disabled`); await type("text new", "additional detail"); go();
    ok("M-new-while-caret", await said(/^Kept on lab box/) && await seen(`document.activeElement?.dataset.key === "text " + document.activeElement?.dataset.key?.slice(5) && document.activeElement.dataset.key !== "text new"`, 3000), "…and the caret is still in it", await ev(`document.activeElement?.dataset.key ?? document.activeElement?.tagName`));
    ok("M-new-while", await said(/^Kept on lab box, but for what you typed since/) && await value("text ") === "additional detail", "typed while a new one was being kept: it goes on as a change to that note", await body());
    await press("save"); await seen(`!document.querySelector(${JSON.stringify(key("save "))})`);
    ok("M-new-both", (await notes()).some((n) => n.description === "A draft" && n.body === "additional detail" && n.scope === "group:alpha"), "…and is kept with it");
    // (a group that came since)
    await c1.call("messages.set", { conversation: helper.id, handle: "helper", tags: ["alpha", "gamma"] });
    await openMem(); await press("new");
    ok("M-groups", await seen(`[...document.querySelector(${JSON.stringify(key("scope new"))}).options].some((o) => o.value === "group:gamma")`, 5000), "a group made since is offered");
    for (let i = 0; i < 204; i++) H.memory.write({ kind: "fact", scope: "host", description: `Filler ${i}` }, { by: "person" });
    await choose("kind new", "fact");
    ok("M-all-replace", await seen(`[...document.querySelector(${JSON.stringify(key("replaces new"))}).options].filter((o) => /^Filler /.test(o.textContent)).length === 204`), "every note of that kind can be the one replaced");
    for (const x of H.memory.all().filter((x) => /^Filler /.test(x.description))) H.memory.change(x.id, { archived: true }, { by: "person" });
    await press("drop new");
  }
  // ---- words not saved: said on the note's line, and there after the page is loaded again
  {
    const kept = () => ev(`sessionStorage.getItem("sb-host-note-drafts-v1") ?? ""`), line = (id) => text(D + `[data-key="note ${ID}/${id}"]`), asks = () => ev(`(() => { const e = new Event("beforeunload", { cancelable: true }); dispatchEvent(e); return e.defaultPrevented; })()`);
    const n = (await verb(c1, "memory.write", { kind: "fact", description: "Where the logs are", body: "On the big disk." })).note.id;
    await openMem(); await show(n); await press(`edit ${ID}/${n}`); await shut(); await openMem();
    ok("M-wait-none", !/isn't saved/.test(await body()) && !(await kept()).includes(n), "opened to edit with nothing typed: nothing waits", await body());
    await show(n); await press(`edit ${ID}/${n}`); await type("line ", "Where all the logs are"); await shut();
    await openMem();
    ok("M-wait", await seen(`/your change isn't saved/.test(document.querySelector(${JSON.stringify(key(`note ${ID}/${n}`))})?.innerText)`) && await text(key(`edit ${ID}/${n}`)) === "Continue editing", "the window opened again: the note's line and its button say that a change waits", await line(n));
    const has1 = await kept();
    ok("M-wait-own", /Where all the logs are/.test(has1) && !/big disk|Where the logs/.test(has1), "only the field that was changed is kept in the browser", has1);
    // (its line says so as it's typed, and no more once it's put back)
    await show(n); await press(`edit ${ID}/${n}`); const at1 = await line(n);
    await type("line ", "Where the logs are"); const at2 = await line(n), k2 = await kept();
    await type("line ", "Where all the logs are"); const at3 = await line(n);
    ok("M-wait-live", /isn't saved/.test(at1) && !/isn't saved/.test(at2) && !k2.includes(n) && /isn't saved/.test(at3), "the line says that a change waits as it's typed, and not once it's put back", [at1, at2, at3]);
    await shut(); await openMem();
    await shot("memory-waits"); await wide();
    await press("new"); await type("line new", "Ask before deleting"); await choose("kind new", "profile");
    await go2("typed"); await openMem();
    ok("M-reload", await seen(`/your change isn't saved/.test(document.querySelector(${JSON.stringify(key(`note ${ID}/${n}`))})?.innerText)`), "the page loaded again: its line still says so", await line(n));
    await show(n); await press(`edit ${ID}/${n}`);
    ok("M-reload-words", await value("line ") === "Where all the logs are" && await value("text ") === "On the big disk." && !(await ev(`!!document.querySelector("dialog.win .mem-theirs")`)), "…and the words are there, beside the rest of the note", await body());
    // (the note changed elsewhere before the page is back)
    edit(n, { description: "Where the old logs are" });
    await go2("both"); await openMem(); await show(n); await press(`edit ${ID}/${n}`);
    ok("M-reload-both", await has(D + ".mem-theirs", /Where the old logs are/) && await value("line ") === "Where all the logs are", "changed elsewhere before the page is back: both are shown", await body());
    H.memory.change(n, { archived: true }, { by: "person" });
    await shut(); await openMem();
    ok("M-wait-away", /your change isn't saved · hidden from agents/.test(await line(n)), "its note put away: still in the list, as words of the person's wait there", await body());
    H.memory.change(n, { archived: false }, { by: "person" });
    await show(n); await press(`edit ${ID}/${n}`); await press("save"); await said(/^Saved/);
    ok("M-wait-saved", (await note(n)).description === "Where all the logs are" && (await note(n)).body === "On the big disk." && !(await kept()).includes(n) && !/isn't saved/.test(await body()), "saved: nothing waits any more, or is kept", await kept());
    ok("M-draft-line", (await text(key("go"))) === "Draft: Ask before deleting (lab box)", "a new one begun: its button says which", await text(key("go")));
    // (and as that save is done there, but its answer never comes)
    {
      const m = (await verb(c1, "memory.write", { kind: "fact", description: "Meet at 1", body: "x" })).note.id;
      await show(m); await press(`edit ${ID}/${m}`); await type("line ", "Meet at 10");
      before["memory.edit"] = async () => { delete before["memory.edit"]; await type("line ", "Meet at 1"); await ev(`(window.lag = 1e6, true)`); };
      await press("save"); for (let i = 0; i < 100 && (await note(m)).description !== "Meet at 10"; i++) await sleep(50);
      await ev(`(links.forEach((l) => l.close()), true)`);
      ok("M-lost", await said(/No answer from/) && await value("line ") === "Meet at 1" && /isn't saved/.test(await line(m)) && (await kept()).includes(m), "a save's answer lost: the words typed since are kept, and said not to be saved", [await line(m), await kept()]);
      await go2("lost"); await openMem(); await show(m); await press(`edit ${ID}/${m}`);
      ok("M-lost-reload", await value("line ") === "Meet at 1" && await has(D + ".mem-theirs", /Meet at 10/), "…also after the page was loaded again, beside what was saved", await body());
      await press("save"); await said(/^Saved/);
      ok("M-lost-saved", (await note(m)).description === "Meet at 1", "saved then", await note(m));
      // (one of two fields the same again: it isn't kept)
      await press(`edit ${ID}/${m}`); await type("line ", "My title"); await type("text ", "Second");
      edit(m, { description: "Other title", body: "Second" }); await sleep(300);
      await go2("same1"); await openMem(); await show(m); await press(`edit ${ID}/${m}`);
      const two = await has(D + ".mem-theirs", /Other title/) && !/Second/.test(await kept());
      edit(m, { body: "Third" });
      await go2("same2"); await openMem(); await show(m); await press(`edit ${ID}/${m}`);
      ok("M-same-again", two && await value("line ") === "My title" && await value("text ") === "Third", "words that became the note's own aren't kept as a change", [two, await body(), await kept()]);
      await press("save"); await said(/^Saved/);
    }
    await press("go");
    ok("M-reload-new", await value("line new") === "Ask before deleting" && await value("kind new") === "profile", "a new one begun before is there too, with what was chosen", await body());
    // (typed back to the older words while a save is under way: kept, as they're not what will be saved)
    {
      const m = (await verb(c1, "memory.write", { kind: "fact", description: "Original", body: "The rest." })).note.id;
      await openMem(); await show(m); await press(`edit ${ID}/${m}`); await type("line ", "Commit");
      let go = () => {}; const held = new Promise((r) => { go = r; });
      before["memory.edit"] = async () => { await held; };
      await press("save"); await sleep(200); await type("line ", "Original");
      const k = await kept();
      go(); await said(/^Saved, but/); delete before["memory.edit"];
      ok("M-while-back", k.includes(m) && /Original/.test(k) && (await kept()).includes(m), "the older words typed again while a save is under way: they're kept", k);
      await go2("while"); await openMem(); await show(m); await press(`edit ${ID}/${m}`);
      ok("M-while-reload", await value("line ") === "Original" && (await note(m)).description === "Commit", "…and there after the page is loaded again", await body());
      await press("cancel");
      // (typed the same as what it was changed to, then it's changed again: what it says now is shown, not what it said)
      await press(`edit ${ID}/${m}`); await type("line ", "Mine");
      edit(m, { description: "Remote one" }); await has(D + ".mem-theirs", /Remote one/);
      await go2("theirs"); await openMem(); await show(m); await press(`edit ${ID}/${m}`); await has(D + ".mem-theirs", /Remote one/);
      await type("line ", "Remote one"); edit(m, { description: "Remote two" }); await seen(`${valueOf("line ")} === "Remote two"`);
      await type("line ", "Custom"); await sleep(200);
      const old1 = await ev(`[...document.querySelectorAll("dialog.win .mem-theirs")].map((e) => e.innerText).join()`);
      await press("save"); await said(/^Saved/); ok("M-theirs-now", !/Remote one/.test(old1) && (await note(m)).description === "Custom", "typed the same as another's change, then that changed again: the older words aren't shown as the note's", [old1, await body()]);
      // (one field put the same elsewhere, then changed again there: it's the note's own by then)
      await press(`edit ${ID}/${m}`); await type("line ", "My title"); await type("text ", "Second");
      edit(m, { description: "Other title", body: "Second" }); await has(D + ".mem-theirs", /Other title/);
      edit(m, { body: "Third" }); await seen(`${valueOf("text ")} === "Third"`);
      await go2("third"); await openMem(); await show(m); await press(`edit ${ID}/${m}`);
      ok("M-third", await value("text ") === "Third" && await value("line ") === "My title" && await ev(`document.querySelectorAll("dialog.win .mem-theirs").length`) === 1, "a field that is as the note has it isn't kept as typed: what it says later is shown", [await value("text "), await value("line "), await kept()]);
      await press("cancel");
    }
    // (what a new one replaces: gone with its kind, here and after a reload, and seen while the notes aren't there yet)
    {
      const w = (await verb(c1, "memory.write", { kind: "fact", description: "Weekend", body: "" })).note.id;
      await openMem(); await press("go"); await press("drop new"); await press("new"); await type("line new", "Monday"); await choose("kind new", "fact"); await seen(`[...document.querySelector(${JSON.stringify(key("replaces new"))})?.options ?? []].some((o) => o.value === ${JSON.stringify(w)})`);
      await choose("replaces new", w); const with1 = await kept();
      let go = () => {}; const held = new Promise((r) => { go = r; });
      before["memory.list"] = async () => { await held; };
      await go2("replaces"); await openMem(); await press("go");
      const shown = await value("replaces new");
      await choose("kind new", "decision"); await choose("kind new", "fact");
      const with2 = await kept();
      go(); delete before["memory.list"];
      ok("M-replaces", with1.includes(w) && shown === w && !with2.includes(w), "the note a new one replaces is shown before the notes are there, and let go of with its kind", [shown, with2]);
      await press("drop new"); await press("new"); await type("line new", "Ask before deleting"); await choose("kind new", "profile");
    }
    // (more than is kept)
    const free = !(await asks());
    await type("text new", "x".repeat(70000));
    ok("M-too-long", free && await asks() && (await kept()).length < 1000, "words longer than are kept: leaving the page asks first", (await kept()).length);
    await type("text new", "漢".repeat(25000));
    ok("M-too-many-bytes", await asks() && (await kept()).length < 1000, "…measured in bytes", (await kept()).length);
    await press("drop new");
    ok("M-dropped", !(await asks()) && !(await kept()).includes(`new ${ID}"`), "thrown away: nothing is kept, and leaving asks nothing", await kept());
  }
  // ---- more of a message
  {
    const line = `${"a".repeat(159)} never on weekends`;
    await shut();
    const say = async (text, steer) => { await verb(c1, "chat.send", { conversation: helper.id, id: `m-${Math.random().toString(36).slice(2, 12)}`, text, ...(steer ? { steer } : {}) }); };
    await say(line);
    const mine = (t) => `[...document.querySelectorAll("#log .user")].find((u) => u.querySelector(".bubble")?.innerText.includes(${JSON.stringify(t)}))?.querySelector(".remember-msg")`;
    await until(`!!${mine("never on weekends")}`); await ev(`${mine("never on weekends")}.click()`);
    ok("M-long", await seen(`document.querySelector(${JSON.stringify(key("line new"))})?.value === ${JSON.stringify(line)}`), "a long line of a message is there whole", await value("line new"));
    await press("drop new"); await shut();
    for (let i = 0; i < 200 && H.chats.get(helper.id).running; i++) await sleep(50);
    await say("slow keep just these words"); await sleep(300); await say("and never on a Sunday", true);
    ok("M-steer", await seen(`!!${mine("never on a Sunday")}?.closest(".inline-steer")`), "one said while a turn runs has Remember too", await text("#log"));
    // (what became of it is said under it, and its buttons are under that)
    await phone(true); const said1 = await places(`${mine("never on a Sunday")}.closest(".user")`); await fonts(24); const said2 = await places(`${mine("never on a Sunday")}.closest(".user")`); await shot("remember-steer", 390, 780, true); await fonts(0); await phone(false);
    ok("M-place-steer", [said1, said2].every((x) => x.n === 4 && x.rest === 2 && !x.over), "its buttons leave what became of it readable, with larger letters too", [said1, said2]);
    await ev(`(() => { const t = ${mine("just these")}.closest(".user").querySelector(".bubble"), w = document.createTreeWalker(t, NodeFilter.SHOW_TEXT).nextNode(), r = document.createRange(), i = w.data.indexOf("just"); r.setStart(w, i); r.setEnd(w, i + 4); getSelection().removeAllRanges(); getSelection().addRange(r); ${mine("just these")}.focus(); })()`);
    for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, ...(type === "keyDown" ? { text: "\r" } : {}) });
    ok("M-key", await seen(`document.querySelector(${JSON.stringify(key("line new"))})?.value === "just"`), "Remember pressed from the keyboard: the part selected", await value("line new"));
    await press("drop new"); await shut();
  }
  // ---- what changed: all of it, and once a computer is there
  {
    const n = (await verb(c1, "memory.write", { kind: "fact", description: "Edited often" })).note.id;
    for (let i = 0; i < 105; i++) edit(n, { body: `Edit #${i}` });
    let go; const wait = new Promise((r) => (go = r));
    before["memory.list"] = async () => { await wait; };
    await go2("log");
    await openMem(); await press("log");
    const early = await body();
    delete before["memory.list"]; go();
    ok("M-log-late", await seen(`document.querySelectorAll("dialog.win .mem-log").length > 105`), "What changed opened before the notes are read: it comes", early);
    ok("M-log-all", await has(D + ".win-body", /Edit #0\b/), "and the oldest that can be undone is there");
    // (a computer whose first answer doesn't come)
    let n2 = 0;
    before["memory.list"] = () => { n2++; return { error: { code: -32000, message: "too busy" } }; };
    await go2("busy"); await openMem();
    ok("M-failed", await has(D + ".win-body", /lab box didn't answer: too busy/) && !!(await ev(`!!document.querySelector(${JSON.stringify(key("again"))})`)), "one that doesn't answer says so", await body());
    delete before["memory.list"];
    await shut(); await openMem();
    ok("M-again", await has(D + ".win-body", /Edited often/) && n2 >= 1, "the window opened again asks again", await body());
    // (a computer whose program has no memory)
    const far2 = H2.memory.all().length;
    before["memory.list"] = (raw, verbs) => (verbs === table2 ? { error: { code: -32601, message: "no method" } } : undefined);
    await go2("old"); await openMem("workshop"); await has(D + ".win-body", /older Sagebrush/); await press(`go ${ID2}`);
    ok("M-old-host", await has(D + ".win-body", /workshop runs an older Sagebrush/) && await value("host new") === ID2 && await ev(`document.querySelector(${JSON.stringify(key("keep new"))}).disabled`), "words for a computer that can't keep them: it says so, and sends them nowhere else", await body());
    await type("line new", "For the workshop"); await choose("host new", ID); await press("keep new");
    ok("M-old-moved", await said(/^Kept on lab box/) && (await notes()).some((x) => x.description === "For the workshop") && H2.memory.all().length === far2, "another chosen by the person keeps them");
    delete before["memory.list"]; await shut();
  }
  // ---- signed out while its file is on the way
  {
    await go2("late"); held = [];
    await send("Network.enable"); await send("Network.setBypassServiceWorker", { bypass: true }); await send("Network.setCacheDisabled", { cacheDisabled: true });
    await send("Fetch.enable", { patterns: [{ urlPattern: "*/agents/memory.js*" }] });
    await until(`!!document.querySelector("#log .user .remember-msg")`); await ev(`document.querySelector("#log .user .remember-msg").click()`);
    for (let i = 0; i < 100 && !held.length; i++) await sleep(50);
    const was = await ev(`localStorage.getItem("sb-hosts-v1")`);
    await ev(`(window.dispatchEvent(new CustomEvent("sb-hosts-forgotten")), true)`);
    const n = held.length; for (const requestId of held) await send("Fetch.continueRequest", { requestId });
    held = null; await send("Fetch.disable");
    await seen(`performance.getEntriesByType("resource").some((x) => x.name.includes("/agents/memory.js"))`); await sleep(500);
    ok("M-out-late", n === 1 && !(await ev(`!!document.querySelector("dialog.win")`)), "signed out before it's there: a message's words aren't shown after", [n, await text("dialog.win")]);
    await ev(`(localStorage.setItem("sb-hosts-v1", ${JSON.stringify(was)}), true)`);
    await go2("back"); await openMem();
  }

  // ---- a computer that was away, the window closed: only what changed since is asked for, all of them once it opens
  {
    await shut();
    const two = [await write(helper, { kind: "decision", description: "Waits, one", body: "" }), await write(helper, { kind: "decision", description: "Waits, two", body: "" })]; await sleep(400);
    const n0 = Number(await ev(`${waits}?.textContent ?? "0"`)), asked = [], spare = H.memory.all().find((n) => n.kind === "fact" && !n.archived && !n.superseded_by);
    // (its links closed, and what's written before they're back)
    before["memory.list"] = (raw) => { asked.push(raw.since ?? 0); };
    await ev(`(() => { for (const w of window.socks) if (w.url.includes(":${H.transport.loopbackPort}/")) w.close(); return true; })()`);
    await seen(`/not connected/.test(document.querySelector('#threads [title^="lab box:"]').title)`, 3000);
    await write(helper, { kind: "decision", description: "Said while away", body: "Yes." });
    edit(spare.id, { body: "Changed while away." }); for (const id of two) H.memory.change(id, { confirm: true }, { by: "person" });
    await ev(`(document.querySelector('#threads [data-thread="${helper.id}"]').click(), window.dispatchEvent(new Event("online")), true)`);
    ok("M-away-count", await seen(`${waits}?.textContent === "${n0 - 1}"`, 20000) && asked.length === 1 && asked[0] > 0, "one written and two confirmed while the computer was away: counted once it's back, by asking only for what changed", [n0, asked, await ev(`${waits}?.textContent`)]);
    await openMem(); await show(spare.id);
    ok("M-away-all", await has(D + ".mem-more", /Changed while away\./) && asked.at(-1) === 0, "the window opened: every note as it is now", [asked, await body()]);
    // (its clock put back by hours: what's written then is older than what the page has, and counted all the same)
    const cut = async () => { await ev(`(() => { for (const w of window.socks) if (w.url.includes(":${H.transport.loopbackPort}/")) w.close(); return true; })()`); await seen(`/not connected/.test(document.querySelector('#threads [title^="lab box:"]').title)`, 3000); };
    const again = () => ev(`(document.querySelector('#threads [data-thread="${helper.id}"]').click(), window.dispatchEvent(new Event("online")), true)`);
    await shut(); await sleep(400); const n3 = Number(await ev(`${waits}?.textContent ?? "0"`)); asked.length = 0;
    await cut(); const early = await write(helper, { kind: "decision", description: "Said by an earlier clock", body: "Yes." }); H.memory.get(early).updated -= 3 * 3600_000; await again();
    ok("M-away-clock", await seen(`${waits}?.textContent === "${n3 + 1}"`, 20000) && asked[0] > 0 && asked.at(-1) === 0, "one written while the computer's clock was behind: counted once it's back", [n3, asked, await ev(`${waits}?.textContent`)]);
    // (all of them asked for while those changed since are on their way: a file made then waits for all)
    let some = () => {}, every = () => {}, partly = false; const h1 = new Promise((r) => { some = r; }), h2 = new Promise((r) => { every = r; });
    await cut(); edit(spare.id, { body: "Behind the clock." }); H.memory.get(spare.id).updated -= 3 * 3600_000;
    before["memory.list"] = async (raw, verbs) => { if (verbs === table2) return; if (raw.since) partly = true; await (raw.since ? h1 : h2); };
    await again(); for (let i = 0; i < 400 && !partly; i++) await sleep(50);
    await openMem(); await ev(`(() => { window.files = []; const c = URL.createObjectURL.bind(URL); URL.createObjectURL = (b) => { b.text().then((t) => window.files.push(t)); return c(b); }; const k = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (!this.download) k.call(this); }; return true; })()`);
    await press("download all"); await sleep(200); some(); await sleep(600);
    const half = await ev(`window.files.length`); every(); await seen(`window.files.length === 1`, 8000);
    const file = await ev(`window.files[0] ?? "{}"`), says2 = await text(D + ".win-said"); delete before["memory.list"];
    ok("M-download-whole", partly && half === 0 && JSON.parse(file).notes?.some((n) => n.id === spare.id && n.body === "Behind the clock.") && !/As they last were/.test(says2), "Download all while a computer that's back is read: the file has every note as it is", [half, says2]);
    // (an older computer, which doesn't take a time: asked for all of them)
    await shut(); const three = await write(helper, { kind: "decision", description: "Waits, three", body: "" }); await sleep(400);
    const n1 = Number(await ev(`${waits}?.textContent ?? "0"`)), all1 = []; before["memory.list"] = (raw) => { all1.push(raw.since ?? 0); return raw.since === undefined ? undefined : { error: { code: -32602, message: "there's no field since" } }; };
    await ev(`(() => { for (const w of window.socks) if (w.url.includes(":${H.transport.loopbackPort}/")) w.close(); return true; })()`);
    await seen(`/not connected/.test(document.querySelector('#threads [title^="lab box:"]').title)`, 3000);
    H.memory.change(three, { confirm: true }, { by: "person" });
    await ev(`(document.querySelector('#threads [data-thread="${helper.id}"]').click(), window.dispatchEvent(new Event("online")), true)`);
    ok("M-away-old", await seen(`(${waits}?.textContent ?? "0") === "${n1 - 1}"`, 20000) && all1.length >= 2 && all1.at(-1) === 0, "an older computer: all its notes are asked for", [n1, all1, await ev(`${waits}?.textContent`)]);
    delete before["memory.list"]; await openMem();
  }

  // ---- a file of notes uploaded
  {
    const up = async (x) => {
      const path = join(home, "notes.json"); writeFileSync(path, typeof x === "string" ? x : JSON.stringify(x));
      await send("Page.setInterceptFileChooserDialog", { enabled: true });
      const asked = new Promise((r) => { sees = (m) => { if (m.method === "Page.fileChooserOpened") { sees = null; r(m.params.backendNodeId); } }; });
      await press("upload"); await send("DOM.setFileInputFiles", { files: [path], backendNodeId: await asked });
    };
    const file = (...notes) => ({ format: "sagebrush-memory", version: 1, notes }), found = (d) => H.memory.all().filter((n) => n.description === d).at(-1);
    await openMem();
    const top = () => ev(`document.querySelector("dialog.win").getBoundingClientRect().top`), top0 = await top();
    await up("{}"); ok("M-up-none", await said(/^notes\.json wasn't uploaded: it isn't a file of notes/), "a file of something else: said, and nothing is done", await body());
    const notes = [
      { on: "old box", id: "m-1", kind: "decision", scope: "host", description: "Ship on Mondays", body: "Always.", provenance: "confirmed" }, { kind: "decision", scope: "host", description: "An agent said so", body: "", provenance: "relayed" },
      { kind: "lesson", scope: "group:beta", description: "For beta only", body: "b" }, { kind: "handoff", scope: "host", description: "Go on <b>here</b>", body: "x" },
      { kind: "fact", scope: "host", description: "An old fact", body: "x", archived: true }, { kind: "fact", scope: "host", description: "A private fact", body: "x", private: true }];
    await up(file(...notes));
    const first = await has(D + ".win-body", /5 notes to upload[^]*1 replaced or hidden one is left out[^]*Keep the confirmed marks \(1\)/);
    ok("M-up-asks", first && await value("upload to") === ID && !(await ev(`document.querySelector(${JSON.stringify(key("upload keep"))}).checked`)), "a file chosen: how many notes, which stay out, for whom; the confirmed marks aren't taken unless the person says so", await body());
    ok("M-up-top", await top() === top0, "the window's top stays where it was, though there's less in it", [top0, await top()]);
    await shot("memory-upload"); await wide();
    await ev(`(document.querySelector(${JSON.stringify(key("upload go"))}).click(), true)`); await sleep(300);
    ok("M-up-own", !found("Ship on Mondays"), "a script's press uploads nothing");
    await press("upload go");
    ok("M-up", await has(D + ".win-body", /Added 4 notes on lab box\.[^]*1 note wasn't added:[^]*Go on <b>here<\/b>: a handoff/) && found("Ship on Mondays").provenance === "relayed" && found("For beta only").scope === "group:beta" && !found("An old fact") && found("A private fact").private === true, "uploaded: what was added and what wasn't, and why; it waits to be confirmed", [await body(), found("Ship on Mondays")]);
    await shot("memory-uploaded"); await wide();
    await press("upload undo");
    ok("M-up-undo", await has(D + ".win-body", /Taken back: the 4 notes/) && ["Ship on Mondays", "An agent said so", "For beta only"].every((d) => found(d).archived), "Undo takes it all back", await body());
    await press("upload done");
    // (with the marks kept; the same file twice)
    await up(file({ ...notes[0], description: "Ship on Tuesdays" }, notes[1])); await until(`!!document.querySelector(${JSON.stringify(key("upload keep"))})`); await mouse(key("upload keep"));
    ok("M-up-keep", await seen(`document.querySelector(${JSON.stringify(key("upload keep"))}).checked`) && await press("upload go") && await has(D + ".win-body", /Added 2 notes on lab box, 1 confirmed\./) && found("Ship on Tuesdays").provenance === "confirmed" && found("An agent said so").provenance === "relayed", "the marks kept: those marked are the person's word at once, no other", await body());
    await press("upload done"); await up(file({ ...notes[0], description: "Ship on Tuesdays" }, notes[1])); await press("upload go");
    ok("M-up-again", await has(D + ".win-body", /Added 0 notes on lab box\. 2 were there already\./), "the same file again: nothing twice", await body());
    await press("upload done");
    // (for every agent on every computer, many)
    await up(file(...Array.from({ length: 450 }, (_, i) => ({ kind: "lesson", scope: "group:beta", description: `Lesson ${i}`, body: "x", ...(i ? {} : { private: true }) }))));
    await until(`!!document.querySelector(${JSON.stringify(key("upload to"))})`); await choose("upload to", "global");
    ok("M-up-group", await has(D + ".win-body", /449 notes to upload[^]*1 marked to stay on its computer is left out[^]*449 of them were for one group of agents only: here every agent gets them/), "a group's notes for every agent: said before", await body());
    await press("upload go");
    ok("M-up-global", await has(D + ".win-body", /Added 449 notes for every agent on every computer\./, 20000), "all of a long file, for every agent on every computer", await body());
    await press("upload undo"); await has(D + ".win-body", /Taken back/); await press("upload done");
    ok("M-up-back", await seen(`!!document.querySelector("dialog.win .mem-tools")`), "and back at the list", await body());
  }

  // ---- a computer that stops
  await ev(`(() => { const s = document.querySelector('dialog.win [data-key="only"]'); s.value = ""; s.onchange(); })()`);
  // (its link closed with a number and no words)
  await ev(`(() => { for (const w of window.socks) if (w.url.includes(":${H2.transport.loopbackPort}/")) w.close(); return true; })()`);
  await H2.stop();
  ok("M-off", await has(D + ".win-body", /workshop isn't connected[^]*as they last were[^]*far disk/, 15000), "one that stopped is shown as it last was", await body());
  ok("M-off-words", !/closed \(\d+\)/.test(await body()), "without the number of its close", await body());
  // (the list of that one alone, and it's forgotten in another tab: the list is of those left, and so is the file)
  await ev(`(() => { const s = document.querySelector('dialog.win [data-key="only"]'); s.value = ${JSON.stringify(ID2)}; s.onchange(); localStorage.setItem("sb-hosts-v1", JSON.stringify(JSON.parse(localStorage.getItem("sb-hosts-v1")).filter((h) => h.id !== ${JSON.stringify(ID2)}))); window.dispatchEvent(new StorageEvent("storage", { key: "sb-hosts-v1" })); })()`);
  const left1 = await seen(`!!document.querySelector('dialog.win [data-key^="note ${ID}/"]') && !/far disk/.test(document.querySelector("dialog.win").innerText)`); await press("download all");
  ok("M-only-gone", left1 && await said(/^\d+ notes in memory-/), "the host the list was of forgotten: the others' notes are listed, and downloaded", await body());
  await press("new"); await ev(`(() => { const e = document.querySelector(${JSON.stringify(key("line new"))}); e.focus(); })()`); await send("Input.insertText", { text: "Unsaved secret plan" });
  ok("M-page", exceptions.length === 0, "nothing of it threw on the page", exceptions);
  await ev(`(localStorage.removeItem("sb-hosts-v1"), window.dispatchEvent(new CustomEvent("sb-hosts-forgotten")), window.dispatchEvent(new StorageEvent("storage", { key: "sb-hosts-v1" })), true)`);
  ok("M-forgotten", await seen(`!/far disk|Use spaces|Say hello/.test(document.querySelector("dialog.win")?.innerText ?? "")`), "the computers forgotten: nothing of theirs is left in it", await text(D));

  console.log(fails ? `${fails} of ${checks} FAILED` : `all ${checks} pass`);
  code = fails ? 1 : 0;
} catch (e) {
  console.log("FAIL (stopped): " + String(e?.stack ?? e).slice(0, 600));
} finally {
  try { await H.stop(); } catch {}
  try { await H2.stop(); } catch {}
  chrome.kill("SIGKILL");
  server?.kill("SIGKILL");
  await sleep(200);
  rmSync(profile, { recursive: true, force: true });
  if (process.env.KEEP !== "1") for (const d of [home, home2]) rmSync(d, { recursive: true, force: true });
}
process.exit(code);
