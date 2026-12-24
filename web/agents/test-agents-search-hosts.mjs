// ci: web-artifacts.1 order=27 runner=bun chrome
// Search chats over the chats on the person's hosts (page/search-hosts.ts), in headless Chromium against two
// assembled hosts (host/src/main.ts) with stand-ins for their agents: "All chats" asks each host and its results join the
// list under its name, as text; a click opens the chat at that message; each host is a scope of its own; one that's slow,
// too old, failing or gone says that its chats weren't searched, the others' results shown meanwhile; an answer to words
// typed before is dropped, and a host is asked one search at a time; a host forgotten leaves nothing in the results.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-search-hosts.mjs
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
  console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 500) : ""}`);
};

let server;
const port = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const origin = `http://127.0.0.1:${port}`;
const profile = mkdtempSync(join(tmpdir(), "sb-agents-hostsearch-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });

// (each host's searches: `asked`, their words; `at[name]`: answers one in its place, or holds it)
const STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
const at = {}, asked = { lab: [], office: [] }, nameOf = new WeakMap(), call0 = VerbTable.prototype.call;
VerbTable.prototype.call = async function (name, raw, ctx) {
  if (name === "xchat.search") { const h = nameOf.get(this); asked[h].push(raw.query); const r = await at[h]?.(raw); if (r) return r; }
  const r = await call0.call(this, name, raw, ctx);
  if (name === "hello" && r.result?.host) nameOf.set(this, r.result.host.name);
  return r;
};
const homes = [], hosts = {};
for (const name of ["lab", "office"]) {
  const home = mkdtempSync(join(tmpdir(), "sb-agents-hs-"));
  homes.push(home);
  process.env.STUB_LOG = join(home, "stub.log");
  hosts[name] = startHost({ dir: join(home, ".sagebrush-host"), name, home, work: join(home, "work"), origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {}, port: 0 });
}
const { lab, office } = hosts;
/** A chat on a host, with these messages, each answered by its stand-in ("stub reply to: ..."). */
const chat = async (H, title, texts) => {
  const { id } = H.chats.create("claude", title);
  for (const [i, text] of texts.entries()) {
    H.chats.send(id, { id: `m${i + 1}`, text });
    for (let t = Date.now(); H.chats.isRunning(id) && Date.now() - t < 20_000; ) await sleep(20);
    await sleep(20);
  }
  return id;
};

let code = 1;
try {
  const fruit = await chat(lab, "Fruit on lab", ["one kiwi", "two kiwi", "three kiwi"]);
  await chat(lab, "Bold", ["<img src=x onerror=window.__bad=1> mango"]);
  const desk = await chat(office, "Desk", ["a kiwi at the office"]);

  const cdpPort = await devtoolsPort(profile, undefined, { child: chrome });
  let targets;
  for (let i = 0; i < 300 && !targets; i++) targets = await fetch(`http://127.0.0.1:${cdpPort}/json`).then((r) => r.json(), () => sleep(100).then(() => undefined));
  const cdp = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => (cdp.onopen = r));
  let n = 0, exceptions = [];
  const waiting = new Map();
  cdp.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) (waiting.get(m.id)(m.result ?? m.error), waiting.delete(m.id));
    else if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    else if (m.method === "Page.javascriptDialogOpening") cdp.send(JSON.stringify({ id: ++n, method: "Page.handleJavaScriptDialog", params: { accept: true } }));
  };
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result?.value; };
  const seen = async (expr, ms = 10_000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(50); } return false; };
  const until = async (expr, ms = 20_000) => { if (!(await seen(expr, ms))) throw new Error("timeout: " + expr); };
  await send("Runtime.enable");
  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });
  const go = async (url) => {
    await send("Page.navigate", { url });
    await sleep(300);
    await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb') && !!window.__sbFind`);
    await sleep(300);
  };
  const click = (q) => ev(`(document.querySelector(${JSON.stringify(q)})?.click(), true)`);

  // ---- both paired
  await go(`${origin}/agents/?speed=20&ui=next`);
  exceptions = [];
  for (const [i, H] of [lab, office].entries()) {
    await go(`${origin}/agents/?speed=20&pair=${i}#${H.transport.pairing().query}`);
    await until(`!!document.querySelector('dialog[open] .sb-yes')`);
    await click("dialog[open] .sb-yes");
    await until(`document.querySelectorAll("#threads .thost .conn.on").length === ${i + 1}`);
  }
  await go(`${origin}/agents/?speed=20`);
  await until(`document.querySelectorAll("#threads .thost .conn.on").length === 2`);

  const SEARCH = ".sb-cs input[type=search]", SCOPE = ".sb-cs select";
  const type = (words) => ev(`(() => { const i = document.querySelector('${SEARCH}'); i.value = ${JSON.stringify(words)}; i.dispatchEvent(new Event('input')); i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); return true; })()`);
  const lines = `[...document.querySelectorAll('.sb-cs-status > div')].map((d) => d.textContent)`;
  const says = (line, ms) => seen(`${lines}.includes(${JSON.stringify(line)})`, ms);
  const groups = () => ev(`[...document.querySelectorAll('.sb-cs-group')].map((g) => [g.dataset.chat, g.querySelector('.sb-cs-ghead').textContent, g.querySelectorAll('.sb-cs-hit').length].join('|')).sort()`);
  const shown = async () => ({ lines: await ev(lines), groups: await groups() });
  const pick = (label) => ev(`(() => { const s = document.querySelector('${SCOPE}'), o = [...s.options].find((x) => x.textContent === ${JSON.stringify(label)}); if (!o) return false; s.value = o.value; s.dispatchEvent(new Event('change')); return true; })()`);

  // ---- all chats: each host's too
  await click(".sb-cs-btn");
  await type("kiwi");
  const both = (await says("lab: 6 results")) && (await says("office: 2 results"));
  const all = await shown();
  ok("SH-all", both && all.lines[0] === "This browser: 0 results" && all.groups.join() === [`${fruit}|lab · Fruit on lab|6`, `${desk}|office · Desk|2`].sort().join(), "All chats: each host's chats searched, their results under its name", all);
  const menu = await ev(`[...document.querySelectorAll('${SCOPE} option')].map((o) => o.textContent)`);
  const picked = await pick("On office"), only = picked && (await says("office: 2 results")) ? await shown() : null;
  ok("SH-scope", menu.join() === "All chats,In this browser,On lab,On office" && only?.lines.length === 1 && only.groups.length === 1, "each host is a place to search by itself", { menu, only });
  await pick("All chats");
  await says("lab: 6 results");

  // ---- a result opened: its chat, at its message
  const open = async (words) => {
    await ev(`([...document.querySelectorAll('.sb-cs-group[data-chat="${fruit}"] .sb-cs-hit')].find((b) => b.firstChild.textContent + b.querySelector("mark").textContent === ${JSON.stringify(words)})?.click(), true)`);
    await seen(`window.__sbFind.state().thread === '${fruit}' && !!window.__sbFind.state().current`, 8000);
    await sleep(300);
    const s = await ev(`(() => { const s = window.__sbFind.state(); return { open: s.open, thread: s.thread, kind: s.current?.kind, entry: s.current?.entry, label: document.querySelector('.sb-find-count').textContent, chat: new URLSearchParams(location.search).get('chat') }; })()`);
    return s;
  };
  const person = await open("two kiwi"), agent = await open("stub reply to: three kiwi");
  ok("SH-open", person.open && person.chat === fruit && person.entry === "m2" && person.label === "3 of 6", "a result opened: its chat, found at the person's message it's in", person);
  ok("SH-open-agent", agent.kind === "turn" && agent.label === "6 of 6", "…and at the agent's", agent);

  // ---- a host's words are text
  await type("mango");
  const text = await says("lab: 2 results");
  const markup = await ev(`({ img: document.querySelectorAll('.sb-cs img').length, bad: window.__bad ?? null, text: [...document.querySelectorAll('.sb-cs-hit')].some((b) => b.textContent.includes('<img src=x')) })`);
  ok("SH-text", text && !markup.img && markup.bad === null && markup.text, "markup in a host's chat is shown as the text it is", markup);

  // ---- match case and whole words, which a host doesn't know
  await click(".sb-cs button[title='Whole words only']");
  await type("kiw");
  const whole = await says("lab: 0+ results");
  await type("two");
  const word = await says("lab: 2 results");
  await click(".sb-cs button[title='Whole words only']");
  ok("SH-words", whole && word, "whole words only: a host's other matches left out, and that there may be more is said", await shown());
  await type("k");
  ok("SH-short", await says("lab needs at least 2 characters: its chats weren't searched"), "one letter, which a host doesn't search for: said", await shown());

  // ---- one slow: the others at once; its late answer to older words dropped; asked one search at a time
  let release;
  const held = new Promise((r) => (release = r));
  at.office = async () => { await held; return { result: { hits: [{ conversation: desk, seq: 1, t: 1, who: "the person", snippet: "a kiwi of before" }], more: false, timedOut: false } }; };
  asked.office.length = 0;
  await type("kiwi");
  const early = (await says("lab: 6 results")) && (await says("office: searching…"));
  ok("SH-slow", early, "a slow host: searching, the other's results shown meanwhile", await shown());
  await type("mang");
  await says("lab: 2 results");
  await type("office");
  await says("lab: 0 results");
  await ev(`(() => { window.__lines = []; new MutationObserver(() => window.__lines.push(...${lines}, ...[...document.querySelectorAll('.sb-cs-hit')].map((b) => b.textContent))).observe(document.querySelector('.sb-cs'), { childList: true, subtree: true }); return true; })()`);
  const one = asked.office.join();
  delete at.office;
  release();
  const last = await says("office: 2 results"), between = await ev(`window.__lines.filter((l) => /^office: /.test(l) && !/searching|2 results/.test(l))`);
  ok("SH-late", last && one === "kiwi" && asked.office.join() === "kiwi,office" && !between.length, "its late answer to older words is dropped, and of those typed meanwhile only the latest is asked", { one, asked: asked.office, between });

  // ---- one that can't: too old, failing, no answer
  at.office = async () => ({ error: { code: -32601, message: "no method" } });
  await type("kiwi");
  const old = await says("office has an older version of the host, without search: its chats weren't searched");
  ok("SH-old", old && (await says("lab: 6 results")), "a host too old to search: said, not 0 results", await shown());
  at.office = async () => ({ error: { code: -32603, message: "the disk <b>is</b> gone" } });
  await type("kiwi");
  ok("SH-fails", await says("office couldn't search (the disk <b>is</b> gone): its chats weren't searched"), "…one whose search fails: said, with why", await shown());
  at.office = async () => ({ result: { hits: [null, { conversation: "../x", seq: 1, t: 1, who: "x", snippet: "kiwi" }, { conversation: desk, seq: 1, t: 1, who: "the person", snippet: 7 }], more: false, timedOut: true } });
  await type("kiwi");
  ok("SH-partly", await says("office: 0 results so far: not all of its chats were searched, it took too long"), "…one that stopped early: said; what isn't a result is left out", await shown());
  at.office = () => new Promise(() => {});
  await type("kiwi");
  ok("SH-silent", await says("office didn't answer in time: its chats weren't searched", 20_000), "…one that never answers: said after a while", await shown());
  delete at.office;

  // ---- one that's gone, then forgotten
  office.stop();
  await seen(`document.querySelectorAll("#threads .thost .conn.on").length === 1`);
  await type("kiwi");
  const off = await says("office isn't connected: its chats weren't searched", 3000), others = await says("lab: 6 results", 3000);
  ok("SH-offline", off && others, "a host that isn't connected: said at once, the other's results shown", await shown());
  await ev(`(() => { const k = "sb-hosts-v1", l = JSON.parse(localStorage.getItem(k)); localStorage.setItem(k, JSON.stringify(l.filter((h) => h.name !== "lab"))); dispatchEvent(new StorageEvent("storage", { key: k })); return true; })()`);
  const gone = await seen(`!/lab/.test(document.querySelector('.sb-cs').textContent) && !document.querySelector('.sb-cs-hit')`, 5000);
  ok("SH-forgotten", gone && picked, "a host forgotten in another tab: its results and its place in the menu go", await shown());
  ok("SH-exceptions", exceptions.length === 0, "no exception on the page", exceptions.slice(0, 3));

  console.log(`${checks - fails}/${checks} passed${fails ? "" : ", all passed"}`);
  code = fails ? 1 : 0;
} catch (e) {
  console.log("FAIL (stopped): " + String(e?.stack ?? e).slice(0, 600));
} finally {
  for (const H of Object.values(hosts)) { try { H.stop(); } catch {} }
  chrome.kill("SIGKILL");
  server?.kill("SIGKILL");
  await sleep(200);
  for (const d of [profile, ...homes]) rmSync(d, { recursive: true, force: true });
}
process.exit(code);
