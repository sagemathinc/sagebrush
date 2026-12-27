// ci: none (a tool, run by hand: a minute, or an hour with --long)
// A stress test of the Agents page and the host together. A host of its own, in a new folder, with stand-in agents (no
// sign-in, no model), and the built page in two Chromes, as on two computers: one on the host's own port, one through a relay.
// 300 chats in 10 projects (two of 5,000 messages), ten agents writing all the time, sensors, watches, agents that message
// each other, a folder of 20,000 files, 30 tabs opened one after another. Meanwhile the host is stopped and started, the
// connection is cut, a page is reloaded, a window is closed and opened again. Then everything is let finish, and what was
// sent is compared with the host's logs, with what the agents were given, and with what both windows show.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/stress.mjs
//     --seed N       the same choices again (each run says its seed)
//     --long         an hour of load, the connection cut for a minute at a time (--minutes N: another length)
//     --out DIR      where the results go (default ~/stress/runs): <seed>-<when>.json and .txt
//     --keep         the host's folder is left there
//     --profile      where the pages' long pauses were spent (in the .json), and the host's CPU profiles (it's stopped then, never killed)
import { spawn } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir, loadavg, tmpdir } from "node:os";
import { join } from "node:path";
import { newDevice, pairedClient } from "../../host/test/client.mjs";
import { freePort, spawnTracked, until } from "../../host/test/kit.mjs";
import { chatId, filler, synthChat, turnEvents } from "../../host/test/synth-chats.mjs";
import { openAdmission } from "../../host/src/relay/admission.ts";
import { startRelay } from "../../host/src/relay/relay.ts";
import { projectId } from "../../host/src/global/projects.ts";
import { startServe } from "../test-port.mjs";
import { browser } from "./a14-cases.mjs";
import { slowWay } from "./slow-way.mjs";
import { browser as personsBrowser } from "./test-global-kit.mjs";

const opt = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; }, has = (n) => process.argv.includes(`--${n}`);
const minutes = Number(opt("minutes", has("long") ? 60 : 0.6)), LONG = minutes >= 5;
const seed = Number(opt("seed", Math.floor(Math.random() * 1e6))), out = opt("out", join(homedir(), "stress", "runs"));
const CUT_MS = LONG ? 60_000 : 6_000, PAUSE = 200, OPENING = 400, JS = JSON.stringify;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// (mulberry32: each part of the test has numbers of its own, so one that takes longer doesn't change another's)
const dice = (s) => { let a = s >>> 0; const f = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; }; f.of = (l) => l[Math.floor(f() * l.length)]; f.int = (a, b) => a + Math.floor(f() * (b - a + 1)); return f; };

const T0 = Date.now(), at = () => ((Date.now() - T0) / 1000).toFixed(1).padStart(6), story = [];
const say = (s) => { const l = `${at()} ${s}`; story.push(l); console.log(l); };
const faults = [];
/** A fault, with what it takes to see it. */
const fault = (kind, text, detail) => { faults.push({ kind, text, detail, at: Number(at()) }); if (faults.filter((f) => f.kind === kind && f.text === text).length <= 3) say(`FAULT ${kind}: ${text}${detail === undefined ? "" : `  ${JS(detail)?.slice(0, 400)}`}`); };
const note = {}; // (the numbers)

/** How long a window may stand still while it does `what`. (Its first opening reads the page's whole program: 250 to 265 ms on
 *  a quiet machine.) */
const limitOf = (what) => (/^(loading the page|the window opened again)/.test(what) ? OPENING : PAUSE);
// ---- the folder: chats, files
const home = mkdtempSync(join(tmpdir(), "sb-stress-")), dir = join(home, ".sagebrush-host"), chatsDir = join(dir, "chats"), proj = join(home, "work", "tabs"), STUB = join(home, "stub.log");
for (const d of [proj, join(home, "big"), chatsDir]) mkdirSync(d, { recursive: true });
say(`seed ${seed}, ${minutes} min of load, in ${home}`);
const d0 = dice(seed), N = 300, big = [], chats = [];
const records = join(home, ".claude", "projects", realpathSync(join(home, "work")).replace(/[^A-Za-z0-9]/g, "-"));
for (let i = 0; i < N; i++) {
  const id = chatId(1000 + i), turns = i < 2 ? 2500 : 2 + (i % 5);
  const { session } = synthChat(chatsDir, { id, title: i < 2 ? `Long talk ${i + 1}` : `Chat ${i} ${filler(seed + i, 2)}`, turns, started: true, at: Date.now() - 86_400_000 * (1 + (i % 20)), events: (k) => turnEvents(k, i < 2 ? { calls: k % 3 === 0 ? 1 : 0 } : {}) });
  // (its agent's own record of it: the program doesn't go on with a chat it has none of)
  mkdirSync(records, { recursive: true }); writeFileSync(join(records, `${session}.jsonl`), JS({ type: "user", message: { role: "user", content: "earlier" }, sessionId: session }) + "\n");
  chats.push(id);
  if (i < 2) big.push(id);
}
for (let i = 0; i < 20_000; i++) writeFileSync(join(home, "big", `file-${String(i).padStart(5, "0")}.txt`), `${i}\n`);
const tabs = Array.from({ length: 30 }, (_, i) => {
  const [name, text] = i % 3 === 0 ? [`text-${i}.py`, `# file ${i}\n${"x = 1\n".repeat(400)}`]
    : i % 3 === 1 ? [`book-${i}.ipynb`, JS({ cells: Array.from({ length: 30 }, (_, k) => (k % 2 ? { cell_type: "markdown", id: `m${k}`, metadata: {}, source: `## Part ${k}\n\n$x^${k}$ ${filler(k, 30)}` } : { cell_type: "code", id: `c${k}`, metadata: {}, source: `print(${k})`, execution_count: null, outputs: [] })), metadata: { kernelspec: { name: "python3", display_name: "Python 3", language: "python" } }, nbformat: 4, nbformat_minor: 5 })]
    : [`plan-${i}.board.json`, JS({ format: "sagebrush-board", version: 1, title: `Plan ${i}`, nodes: Array.from({ length: 40 }, (_, k) => ({ id: `n${k}`, kind: "note", x: (k % 8) * 220, y: Math.floor(k / 8) * 160, w: 200, h: 120, text: filler(k, 12) })), edges: [] })];
  writeFileSync(join(proj, name), text);
  return name;
});
const workers = chats.slice(10, 20), talkers = chats.slice(20, 26), sensed = chats.slice(26, 29), watching = chats[29], typedIn = { A: chats.slice(30, 40), B: chats.slice(40, 50) }, drafts = { A: chats[50], B: chats[51] };

// ---- the site, the relay, the lines to the host that can be cut, the host
let server, host = null, hostUp = false;
const servePort = await startServe(() => (server = spawn("python3", [join(import.meta.dirname, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "ignore"] }))).port;
const origin = `http://127.0.0.1:${servePort}`, port = await freePort(), control = await freePort();
const probe = startRelay({ origin: "ws://127.0.0.1:1", port: 0, admit: openAdmission }), rport = probe.port; probe.stop();
const relayUrl = `ws://127.0.0.1:${rport}`, relay = startRelay({ origin: relayUrl, port: rport, admit: openAdmission });
const lines = { A: slowWay(port, 1), B: slowWay(rport, 20) };
const ask = async (path, body) => { try { const r = await fetch(`http://127.0.0.1:${control}${path}`, body ? { method: "POST", body: JS(body) } : {}); return r.ok ? await r.json() : null; } catch { return null; } };
async function startIt() {
  host = spawnTracked(process.execPath, [...(has("profile") ? ["--cpu-prof-md", `--cpu-prof-dir=${out}`, `--cpu-prof-name=${seed}-host-${Date.now()}.md`] : []), join(import.meta.dirname, "../../host/test/stress-host.mjs")], {
    stdio: ["ignore", "pipe", "pipe"],
    env: { PATH: process.env.PATH, HOME: home, LANG: "C.UTF-8", SHELL: "/bin/sh", STUB_LOG: STUB, SB_STRESS: JS({ home, origin, port, control, relay: relayUrl }) },
  });
  let said = "";
  host.stdout.on("data", (d) => (said += d)); host.stderr.on("data", (d) => { said += d; appendFileSync(join(home, "host.err"), d); });
  host.on("exit", (c, s) => { if (hostUp) fault("host", `the host ended by itself (${c ?? s})`, said.slice(-500)); });
  if (!(await until(() => /ready/.test(said) || host.exitCode !== null, 60_000)) || host.exitCode !== null) throw new Error(`the host didn't start: ${said.slice(-1500)}`);
  hostUp = true;
}
const hostPauses = [], hostMemory = [], hostLog = [];
const heed = (s) => { if (!s) return; for (const p of s.pauses) hostPauses.push(p); hostMemory.push({ t: Number(at()), rss: Math.round(s.memory.rss / 2 ** 20), heap: Math.round(s.memory.heapUsed / 2 ** 20) }); hostLog.push(...s.log); };
async function stopIt(sig) {
  heed(await ask("/stats"));
  hostUp = false;
  const gone = new Promise((r) => host.once("exit", r)), t = Date.now();
  host.kill(sig);
  await gone;
  if (sig === "SIGTERM") try { heed(JSON.parse(readFileSync(join(home, "host-end.json"), "utf8"))); } catch {}
  return Date.now() - t;
}
const du = (d) => { let n = 0; for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); try { n += e.isDirectory() ? du(p) : statSync(p).size; } catch {} } return n; };

// ---- the person's other client: it sends as the page does (the same id again until it's answered), and hears every event
const device = newDevice(), clock = newDevice();
let C = null, ended = false;
const events = new Map(), hearing = new Set(); // (turns that ended, by chat)
async function client(code, device_ = device) {
  const p = await ask("/pair");
  if (!p) return null;
  const r = await pairedClient({ url: `ws://127.0.0.1:${port}/sagebrush`, hostId: p.id, hostKey: new Uint8Array(Buffer.from(p.key, "base64url")), device: device_ }, code ? { kind: "browser", code: p.code } : { kind: "browser" });
  return r.client && r.reply?.result ? r.client : null;
}
const call = async (method, params, ms = 20_000) => {
  for (let tries = 0; !ended && tries < 400; tries++) {
    if (!C || C.closeInfo) { C = null; await sleep(250); continue; }
    const r = await C.call(method, params, ms);
    if (r.result !== undefined) return r.result;
    if (r.error) return { error: r.error };
    await sleep(100);
  }
  return { error: { message: "never answered" } };
};
// (how long the host takes to answer someone else meanwhile: a connection of its own that asks for little, ten times a second)
const answers = [];
async function timeAnswers() {
  let Q = await client(true, clock).catch(() => null);
  while (!ended) {
    if ((!Q || Q.closeInfo) && hostUp) Q = await client(false, clock).catch(() => null);
    if (Q && !Q.closeInfo) { const t = performance.now(), r = await Q.call("ping", {}, 20_000); if (r.result) answers.push({ at: Date.now(), ms: Math.round(performance.now() - t) }); }
    await sleep(100);
  }
}
const running = new Set();
async function hear() {
  while (!ended) {
    if ((!C || C.closeInfo) && hostUp) { C = await client(false).catch(() => null); running.clear(); if (C) for (const c of (await C.call("chat.list", {}, 20_000)).result?.chats ?? []) if (c.running) running.add(c.id); }
    for (const n of C?.notes.splice(0) ?? []) if (n.method === "chat.event") {
      const e = n.params.event, k = e.params.event?.type, c = e.params.conversation;
      if (k === "turn_started") running.add(c);
      if (k === "turn_finished") { running.delete(c); events.set(c, (events.get(c) ?? 0) + 1); }
    }
    await sleep(40);
  }
}

// ---- what was sent: by its mark, in the chat it went to, by whom, and what was said of it
const ledger = [], word = "amber birch cedar delta ember fjord grove heron inlet jetty knoll larch maple north ocean pearl quartz ridge slate tulip".split(" ");
const MARK = new RegExp(`mk\\d{5}(?:${word.join("|")})(?!\\.)`, "g"); // (not one of the numbered words an agent writes)
const mark = (who) => { const m = { mark: `mk${String(ledger.length).padStart(5, "0")}${word[ledger.length % 20]}`, who, t: Number(at()) }; ledger.push(m); return m; };

// ---- a window: a Chrome of its own, on its own line
const PROBE = `(() => { if (window !== top) return;
  const S = (window.__stress = { gaps: [], long: [], toasts: [] });
  let last = performance.now();
  setInterval(() => { const now = performance.now(), late = now - last - 20; last = now; if (late > ${PAUSE}) S.gaps.push({ at: Date.now(), ms: Math.round(late) }); }, 20);
  addEventListener("DOMContentLoaded", () => { const t = document.querySelector("#toast"); if (t) new MutationObserver(() => { if (!t.hidden && t.textContent && S.toasts.at(-1) !== t.textContent) S.toasts.push(t.textContent); }).observe(t, { childList: true, characterData: true, subtree: true, attributes: true }); });
})()`;
const windows = {};
async function openWindow(name) {
  const B = await browser({ plain: name === "B" });
  const W = (windows[name] = { name, B, P: null, doing: "", did: [], pauses: [], toasts: [], memory: [], weighed: [], own: [], errors: [], shown: null, dice: dice(seed + name.charCodeAt(0)), free: true, profiles: [] });
  B.handlers.add((m) => { if (m.method === "Page.javascriptDialogOpening") void B.send("Page.handleJavaScriptDialog", { accept: true }, m.sessionId).catch(() => {}); });
  await tab(W);
  return W;
}
async function tab(W) {
  W.P = await W.B.tab({ retry: true });
  await W.P.send("Page.addScriptToEvaluateOnNewDocument", { source: PROBE });
  await W.P.send("Performance.enable");
  if (has("profile")) { await W.P.send("Profiler.enable"); await W.P.send("Profiler.setSamplingInterval", { interval: 1000 }); W.profiled = Date.now(); await W.P.send("Profiler.start"); }
}
/** What the window does from now on: a pause is said with it. */
const does = (W, what) => { W.doing = what; W.did.push({ at: Date.now(), what }); };
async function drain(W) {
  let s;
  try { s = await W.P.ev(`(() => { const S = window.__stress; if (!S) return null; return { gaps: S.gaps.splice(0), toasts: S.toasts.splice(0) }; })()`, {}, 15_000); } catch { return; }
  // (the page stands still as its memory is weighed, by this test's own asking: that's no fault of the page's)
  for (const g of s?.gaps ?? []) if (W.weighed.some((x) => g.at - g.ms >= x.from - 30 && g.at <= x.to)) W.own.push(g); else W.pauses.push({ ...g, what: W.did.findLast((x) => x.at <= g.at - g.ms / 2)?.what ?? "" });
  for (const t of s?.toasts ?? []) W.toasts.push(`${at()} ${t}`);
  if (has("profile") && s?.gaps.length) try { const { profile } = await W.P.send("Profiler.stop"), from = W.profiled; W.profiled = Date.now(); await W.P.send("Profiler.start"); for (const g of s.gaps) W.profiles.push({ ...g, top: topOf(profile, g.at - g.ms - 20 - from, g.at - from) }); } catch {}
}
/** Where a profile's time went between two moments (ms from its start): the functions with the most time of their own, and
 *  with all they call. */
function topOf(p, from, to) {
  const by = new Map(p.nodes.map((n) => [n.id, n])), self = new Map(), all = new Map(), up = new Map();
  for (const n of p.nodes) for (const c of n.children ?? []) up.set(c, n.id);
  const name = (n) => `${n.callFrame.functionName || "(anonymous)"} ${n.callFrame.url.split("/").pop().slice(0, 40)}:${n.callFrame.lineNumber + 1}:${n.callFrame.columnNumber}`;
  let t = 0;
  p.samples.forEach((id, i) => {
    t += (p.timeDeltas[i] ?? 0) / 1000;
    if (t < from || t > to) return;
    const ms = (p.timeDeltas[i] ?? 0) / 1000, n = by.get(id), seen = new Set();
    self.set(name(n), (self.get(name(n)) ?? 0) + ms);
    for (let k = id; k !== undefined; k = up.get(k)) { const x = name(by.get(k)); if (!seen.has(x)) { seen.add(x); all.set(x, (all.get(x) ?? 0) + ms); } }
  });
  const best = (m) => [...m].filter(([k]) => !/^\(root\)/.test(k)).sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, v]) => `${Math.round(v)} ms ${k}`);
  return { self: best(self), all: best(all) };
}
const seen = async (W, expr, ms = 15_000) => { try { await W.P.until(expr, ms); return true; } catch { return false; } };
const CONN = `[...document.querySelectorAll('#threads .thost .conn')].some((c) => c.classList.contains("on"))`;
const row = (id) => `document.querySelector('#threads .thread[data-thread="${id}"]')`;
async function pairWindow(W) {
  const p = await ask("/pair"), q = new URLSearchParams(p.query);
  if (W.name === "A") { q.set("port", String(lines.A.port)); q.delete("relay"); } else { q.delete("port"); q.set("relay", `ws://127.0.0.1:${lines.B.port}`); }
  does(W, "loading the page");
  await W.P.navigate(`${origin}/agents/?setup=1`);
  await W.P.ev(`(localStorage.clear(), localStorage.setItem("sb-ui", "next"), localStorage.setItem("sb-hosts-preview", "1"), true)`);
  await W.P.navigate(`${origin}/agents/?n=1#${q}`);
  await W.P.until(`!!document.querySelector("dialog[open] .sb-yes")`, 15_000);
  does(W, "pairing: the list of 300 chats comes");
  await W.P.ev(`(document.querySelector("dialog[open] .sb-yes").click(), true)`);
  await W.P.until(CONN, 30_000);
  await W.P.ev(`(document.querySelector("dialog[open]")?.close(), true)`);
}
async function show(W, id) {
  if (!(await seen(W, `!!${row(id)}`, 10_000))) return false;
  await W.P.ev(`(${row(id)}.click(), true)`);
  const ok = await seen(W, `${row(id)}?.classList.contains("on") && document.querySelectorAll("#log .turn, #log .user").length > 0`, 20_000);
  if (ok) W.shown = id;
  return ok;
}
/** The chat's box, as text. */
const BOX = `(document.querySelector('#editor textarea')?.value ?? document.querySelector('#editor').innerText).trim()`;
async function type(W, id, how = "send") {
  if (!(await show(W, id))) return false;
  const m = mark(`window ${W.name}`);
  m.chat = id;
  m.connected = await W.P.ev(CONN);
  // (a message that couldn't go may still be in this chat's box: this one goes under it, at the very end, as a person's would)
  const had = (await W.P.ev(BOX)).replace(/\u200b/g, "").trim();
  if (had) { m.under = had.match(MARK) ?? []; await W.P.draft(""); await W.P.key("End", { windowsVirtualKeyCode: 35, modifiers: 2 }); await W.P.send("Input.insertText", { text: `\n\nsteady 8 20 ${m.mark}` }); }
  else await W.P.draft(`steady 8 20 ${m.mark}`);
  if (how === "send") { await W.P.ev(`(document.querySelector('#send').click(), true)`); m.sent = true; }
  return m;
}

// (what's known so far, every half minute: a run that's cut off has told that much)
const file = join(out, `${seed}-${new Date(T0).toISOString().replace(/[:.]/g, "-").slice(0, 19)}`);
const soFar = setInterval(() => { try {
  mkdirSync(out, { recursive: true });
  writeFileSync(`${file}.json`, JS({ unfinished: true, seed, minutes, at: Number(at()), note, faults, hostPauses: [...hostPauses].sort((a, b) => b.ms - a.ms).slice(0, 200), hostMemory, late: answers.filter((a) => a.ms > PAUSE), answers: answers.length, windows: Object.values(windows).map(({ name, pauses, memory, toasts }) => ({ name, pauses, memory, toasts })), story }));
} catch {} }, 30_000);

// ================= the run
let code = 1;
try {
  // (the Chromes start beside the host)
  const opening = Promise.all(["A", "B"].map(openWindow));
  opening.catch(() => {});
  say("the folder is made");
  await startIt();
  say("the host is up");
  C = await client(true);
  if (!C) throw new Error("the test's own client couldn't pair");
  void hear(); void timeAnswers(); await until(() => answers.length > 0, 5000);
  // (ten projects, by a browser of the person's: signed records, as a page makes them)
  const me = await personsBrowser(), ids = [];
  await call("global.hello", { key: me.key.key });
  for (let i = 0; i < 10; i++) { const id = projectId(crypto.getRandomValues(new Uint8Array(10))); await me.copy.make("project", id, { name: `Project ${i + 1}` }, "person"); ids.push(id); }
  const gave = await call("global.give", { records: [...me.copy.rows()].map((r) => r.rec) });
  if (gave.took?.length !== 10) fault("set-up", "the projects weren't taken", gave);
  const t1 = Date.now();
  await Promise.all(chats.map(async (_, i) => { const r = await call("messages.set", { conversation: chats[i], handle: `agent-${i}`, tags: [ids[talkers.includes(chats[i]) ? 0 : i % 10]] }); if (r.error) fault("set-up", "a chat wasn't put in its project", r.error); }));
  note.putInProjects = Date.now() - t1; say(`300 chats put in projects in ${note.putInProjects} ms`);
  await call("sensor.budget", { daily: 5000 });
  const tool = (chat, name, args) => ask("/tool", { chat, name, args });
  for (const [i, c] of sensed.entries()) { const r = await tool(c, "sensor_propose", { kind: "script", title: `Look ${i}`, purpose: "a stress test's sensor", language: "sh", script: `n=$(date +%s%N); echo "{\\"wake\\": true, \\"summary\\": \\"steady 6 20 sn$n\\"}"`, schedule: { kind: "interval", minutes: 1 } }); if (r?.isError) fault("set-up", "a sensor wasn't proposed", r); }
  const sensors = (await call("sensor.pending", {})).proposals ?? [];
  for (const s of sensors) { const r = await call("sensor.approve", { id: s.id, sha: s.sha }); if (r.error) fault("set-up", "a sensor wasn't approved", r.error); }
  const LOG = join(home, "work", "app.log"); writeFileSync(LOG, "");
  const w = await tool(watching, "watch", { kind: "file", path: "~/work/app.log" }); if (w?.isError) fault("set-up", "a file isn't watched", w);
  note.diskBefore = du(dir);
  say(`set up: ${sensors.length} sensors, ${ids.length} projects, the host has ${Math.round(note.diskBefore / 2 ** 20)} MB`);

  const [A, B] = await opening;
  // (one after the other: a new link ends the one before)
  for (const W of [A, B]) { const t = Date.now(); try { await pairWindow(W); } catch (e) { throw new Error(`window ${W.name} didn't pair: ${e.message}: ${(await W.P.ev("document.body.innerText").catch(() => "")).slice(0, 600)}`); } say(`window ${W.name} paired in ${Date.now() - t} ms`); }
  await Promise.all([A, B].map(async (W) => {
    const n = (await W.P.until(`document.querySelectorAll("#threads .thread").length > 50`, 20_000).then(() => 0, () => 1)); if (n) say(`(window ${W.name} doesn't list the chats)`);
    // (the projects are signed by another browser of the person's: said to be theirs here, by a real press)
    does(W, "the Memory window opened");
    await W.P.ev(`(document.querySelector("#side-memory").click(), true)`);
    const theirs = `document.querySelector("dialog.win .mem-browser .btn.primary")`;
    if (await seen(W, `!!${theirs}`, 10_000)) { const [x, y] = await W.P.ev(`(() => { const r = ${theirs}.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`); for (const type of ["mousePressed", "mouseReleased"]) await W.P.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 }); await seen(W, `!${theirs}`, 5000); }
    await W.P.ev(`(document.querySelector('dialog.win [data-key="close"]')?.click(), true)`);
    if (!(await seen(W, `document.querySelectorAll('#threads .thost[data-key^="project:"]').length === 10`, 10_000))) fault("set-up", `window ${W.name} doesn't list the ten projects`);
    say(`window ${W.name}: ${await W.P.ev(`document.querySelectorAll("#threads .thread").length`)} chats, ${await W.P.ev(`document.querySelectorAll('#threads .thost[data-key^="project:"]').length`)} projects in its list`);
    // (words typed in a box and not sent: there to the end)
    await show(W, drafts[W.name]);
    await W.P.draft(`unsent words of window ${W.name}`);
    await sleep(700);
  }));

  // ---- the load
  const start = Date.now(), end = start + minutes * 60_000, going = () => Date.now() < end, jobs = [];
  say("the load begins");
  const send = async (chat, who, words) => { const m = mark(who); m.chat = chat; const r = await call("chat.send", { conversation: chat, id: m.mark, text: `${words} ${m.mark}` }); m.said = r.state ?? `refused: ${r.error?.message}`; m.sent = true; return m; };
  for (const [i, c] of workers.entries()) jobs.push((async () => { const d = dice(seed + 100 + i); while (going()) { const n = events.get(c) ?? 0; await send(c, "client", `steady ${d.int(80, 200)} ${d.int(30, 80)}`); if (d() < 0.3) await send(c, "client", "steady 5 20"); for (const t = Date.now(); (events.get(c) ?? 0) === n && going() && Date.now() - t < 60_000; ) await sleep(100); } })());
  jobs.push((async () => { const d = dice(seed + 200); while (going()) { const a = d.of(talkers), b = d.of(talkers.filter((x) => x !== a)); const m = mark("agent"); m.chat = b; m.from = a; const r = await tool(a, "send_message", { to: `agent-${chats.indexOf(b)}`, text: `steady 5 20 ${m.mark} ${d.of(word)} ${d.of(word)} ${d.of(word)}` }); m.said = r ? r.text.slice(0, 160) : "no answer"; m.sent = !!r && /^(Delivered|Queued|Held)/i.test(r.text); m.maybe = !r; await sleep(LONG ? d.int(5000, 9000) : d.int(1500, 3000)); } })());
  jobs.push((async () => { let i = 0; while (going()) { await call("sensor.run", { id: sensors[i++ % sensors.length].id }); await sleep(3000); } })());
  const appended = [];
  jobs.push((async () => { while (going()) { const m = `ln${appended.length}${word[appended.length % 20]}`; appended.push(m); appendFileSync(LOG, `${m}\n`); await sleep(2000); } })());

  // ---- the numbers, once a second; and whether the marks for working are right, three looks in a row
  const wrong = new Map(), mine = { last: performance.now(), worst: 0 };
  const lag = setInterval(() => { const now = performance.now(); mine.worst = Math.max(mine.worst, now - mine.last - 20); mine.last = now; }, 20);
  let looking = true;
  jobs.push((async () => { while (looking) {
    heed(await ask("/stats"));
    const before = new Set(running), looks = await Promise.all([A, B].filter((W) => W.P).map(async (W) => { await drain(W); return [W, await W.P.ev(`(${CONN}) && [...document.querySelectorAll("#threads .thread")].map((t) => [t.dataset.thread, !!t.querySelector(".dot")])`, {}, 10_000).catch(() => null)]; }));
    for (const [W, l] of looks) for (const [id, dot] of l || []) {
      const k = `${W.name} ${id}`, bad = hostUp && C && !W.cut && dot !== running.has(id) && before.has(id) === running.has(id);
      const n = bad ? (wrong.get(k)?.n ?? 0) + 1 : 0;
      if (n === 4) fault("mark", `window ${W.name}: a chat ${dot ? "has the mark for working and isn't" : "works and hasn't the mark for it"}, for four seconds`, { chat: chats.indexOf(id), doing: W.doing });
      wrong.set(k, { n });
    }
    await sleep(1000);
  } })());
  const weigh = async (W) => { const it = { from: Date.now(), to: Infinity }; W.weighed.push(it); try { await W.P.send("HeapProfiler.collectGarbage"); await W.P.ev("new Promise((r) => setTimeout(r, 40))"); it.to = Date.now(); const { metrics } = await W.P.send("Performance.getMetrics"), m = Object.fromEntries(metrics.map((x) => [x.name, x.value])); W.memory.push({ t: Number(at()), heap: Math.round(m.JSHeapUsedSize / 2 ** 20 * 10) / 10, nodes: m.Nodes, listeners: m.JSEventListeners }); } catch {} it.to = Math.min(it.to, Date.now()); };

  // ---- what the two windows do
  const LOC = `[...document.querySelectorAll("#side-files-body .ft-row")]`, file = (name) => `${LOC}.find((r) => r.dataset.path?.split("/").pop() === ${JS(name)})`;
  // (the tree draws the rows in view: scrolled to its top, where these folders are)
  const TOP = `(() => { const b = document.querySelector("#side-files-body"); for (let e = b; e; e = e.parentElement) if (e.scrollTop) e.scrollTop = 0; for (const e of b?.querySelectorAll("*") ?? []) if (e.scrollTop) e.scrollTop = 0; return true; })()`;
  const press = async (W, expr, ms = 10_000) => (await seen(W, `!!(${expr}) || (${TOP}, false)`, ms)) && W.P.ev(`(${expr}.click(), true)`);
  const actions = {
    async typing(W) { does(W, "a message typed and sent"); await type(W, W.dice.of(typedIn[W.name])); },
    async look(W) { does(W, "a chat with a working agent shown"); await show(W, W.dice.of(workers)); await sleep(W.dice.int(500, 2500)); },
    async long(W) { const id = W.dice.of(big); does(W, "a chat of 5,000 messages opened"); await show(W, id); await sleep(800); does(W, "a chat of 5,000 messages scrolled"); for (let i = 0; i < 6; i++) { const moved = await W.P.ev(`(() => { const s = document.querySelector("#log"), was = s.scrollTop; s.scrollTop = ${i % 2 ? "s.scrollHeight" : "0"}; return Math.abs(s.scrollTop - was) > 100; })()`); if (moved) note.scrolled = (note.scrolled ?? 0) + 1; await sleep(250); }
      // (named by itself: a pause long after the scrolling isn't the scrolling's)
      does(W, "a chat of 5,000 messages left open, the rest of it drawn"); },
    async files(W) { does(W, "a folder of 20,000 files opened"); const open = `${file("big")}?.getAttribute("aria-expanded") === "true"`; if (!(await press(W, file("big")))) { fault("files", `window ${W.name}: the folder isn't in the tree, ten seconds long`, { connected: await W.P.ev(CONN), cut: !!W.cut, tree: await W.P.ev(`document.querySelector("#side-files-body")?.innerText.slice(0, 300) ?? null`), rows: await W.P.ev(`${LOC}.length`), scrolled: await W.P.ev(`document.querySelector("#side-files-body")?.scrollTop`) }); return; } await sleep(1500); await seen(W, `${LOC}.some((r) => /file-0/.test(r.dataset.path ?? ""))`, 15_000); does(W, "a folder of 20,000 files closed"); for (let i = 0; i < 5 && (await seen(W, `${open} || (${TOP}, false)`, 1000)); i++) { await press(W, file("big")); await sleep(300); } },
    async tab(W) {
      if (!(await W.P.ev(`!!${file(tabs[0])}`))) { does(W, "a folder opened"); await press(W, file("work")); await press(W, file("tabs")); }
      const n = (W.tabs = (W.tabs ?? 0) + 1), name = tabs[(n - 1) % 30];
      does(W, `a tab opened: ${/ipynb/.test(name) ? "a notebook" : /board/.test(name) ? "a whiteboard" : "a text file"}`);
      await press(W, file(name)); await sleep(W.dice.int(500, 1500));
      if (LONG && n % 30 === 0) await weigh(W);
    },
  };
  const LIST = ["typing", "typing", "look", "tab", "tab", "tab", "long", "files"];
  for (const W of [A, B]) jobs.push((async () => {
    // (each kind once, then as the dice say)
    for (let i = 0; going(); i++) {
      while (W.busy && going()) await sleep(100);
      if (!going()) break;
      W.free = false;
      const what = i < 5 ? ["long", "typing", "files", "tab", "look"][(i + (W.name === "B" ? 2 : 0)) % 5] : W.dice.of(LIST);
      try { await actions[what](W); } catch (e) { say(`(window ${W.name}, ${W.doing}: ${String(e.message).slice(0, 160)})`); }
      W.free = true;
      await sleep(W.dice.int(100, 500));
    }
  })());
  const alone = async (W, f) => { W.busy = true; try { for (const t = Date.now(); !W.free && Date.now() - t < 60_000; ) await sleep(50); await f(); } catch (e) { fault("page", `window ${W.name}: ${W.doing}: ${String(e.message).slice(0, 200)}`); } finally { W.busy = false; } };

  // ---- what goes wrong meanwhile
  const back = async (W, what, since = Date.now()) => { const ok = await seen(W, CONN, 60_000); (note.back ??= []).push({ window: W.name, after: what, ms: Date.now() - since }); if (!ok) fault("page", `window ${W.name}: not connected again a minute after ${what}`); };
  const trouble = {
    async reload(W) { await alone(W, async () => { say(`window ${W.name} is reloaded`); await drain(W); does(W, "the page reloaded"); const t = Date.now(); await W.P.reload(); await back(W, "a reload", t); }); },
    async restart() { const sig = d0() < 0.5 || has("profile") ? "SIGTERM" : "SIGKILL"; const ms = await stopIt(sig); say(`the host was stopped (${sig}, ${ms} ms)`); (note.stop ??= []).push({ sig, ms }); for (const W of [A, B]) does(W, `${W.doing}; the host stopped`); await sleep(2000); const t = Date.now(); await startIt(); (note.start ??= []).push(Date.now() - t); say(`the host is started again (${Date.now() - t} ms)`); await Promise.all([A, B].map((W) => back(W, "the host's start", t))); },
    async cut(W) { say(`window ${W.name}'s connection is cut for ${CUT_MS / 1000} s`); W.cut = true; lines[W.name].hold(true); d0() < 0.5 ? lines[W.name].cut() : lines[W.name].freeze(); await sleep(CUT_MS); lines[W.name].cut(); lines[W.name].hold(false); const t = Date.now(); say(`window ${W.name}'s connection is there again`); await back(W, "a cut", t); W.cut = false; },
    async close(W) { await alone(W, async () => { say(`window ${W.name} is closed and opened again`); await drain(W); does(W, "the window opened again"); const old = W.P; W.errors.push(...old.errors); const url = await old.ev("location.href"); await tab(W); await W.B.send("Target.closeTarget", { targetId: old.targetId }); await sleep(500); const t = Date.now(); await W.P.navigate(url.split("#")[0]); await back(W, "it was opened again", t); }); },
  };
  jobs.push((async () => {
    const steps = [["reload", B], ["restart"], ["cut", A], ["close", A]], more = LONG ? Math.floor(minutes / 6) : 1;
    const L = Array.from({ length: more }, () => steps).flat();
    for (const [i, [what, W]] of L.entries()) {
      const when = start + ((i + 1) / (L.length + 1)) * (end - start);
      while (Date.now() < when) await sleep(50);
      const w = i % 8 > 3 && W ? (W === A ? B : A) : W;
      try { await trouble[what](w); } catch (e) { fault("host", `${what}: ${String(e.message).slice(0, 300)}`); }
      if (LONG) await Promise.all([weigh(A), weigh(B)]);
    }
  })());
  await sleep(3000); await Promise.all([weigh(A), weigh(B)]);
  // (agents that never get anything answer at once and are no load: said after a minute, not after the hour)
  const early = Date.now() + 60_000; while (going() && Date.now() < early) await sleep(200);
  if (!existsSync(`${STUB}.told`)) throw new Error("no agent was given anything in the first minute");
  while (going()) await sleep(200);
  looking = false;
  await Promise.all(jobs);
  say("the load is over; what runs is let finish");

  // ---- quiet: everything ends
  const idle = await until(async () => { const l = (await call("chat.list", {})).chats ?? []; return l.length && !l.some((c) => c.running || c.queued) ? l : null; }, 60_000, 500);
  if (!idle) fault("host", "a minute after the load, turns still run or wait", ((await call("chat.list", {})).chats ?? []).filter((c) => c.running || c.queued).map((c) => [chats.indexOf(c.id), c.running, c.queued]));
  await sleep(2500);
  clearInterval(lag); note.testWorstPause = Math.round(mine.worst);
  heed(await ask("/stats"));
  await Promise.all([drain(A), drain(B), weigh(A), weigh(B)]);

  // ---- what the logs on disk have, against what was sent
  const logOf = (id) => { const d = join(chatsDir, id), l = []; for (const f of readdirSync(join(d, "chunks")).sort()) l.push(...readFileSync(join(d, "chunks", f), "utf8").split("\n")); l.push(...readFileSync(join(d, "live.jsonl"), "utf8").split("\n")); return l.filter(Boolean).map((x) => JSON.parse(x)); };
  const told = existsSync(`${STUB}.told`) ? readFileSync(`${STUB}.told`, "utf8").split("\n").filter(Boolean).map((x) => JSON.parse(x)) : [];
  // (each by the conversation it was told to: the sender's own is told what became of its message, with its words)
  const given = new Map(); for (const { id, text } of told) for (const m of text.match(MARK) ?? []) { const by = given.get(m) ?? new Map(); given.set(m, by.set(id, (by.get(id) ?? 0) + 1)); }
  const sessionOf = new Map(readdirSync(chatsDir).flatMap((c) => { try { return [[JSON.parse(readFileSync(join(chatsDir, c, "meta.json"), "utf8")).data?.session, c]]; } catch { return []; } }));
  const timesGiven = (m) => [...(given.get(m.mark) ?? [])].reduce((n, [id, k]) => n + ((sessionOf.get(id) ?? m.chat) === m.chat ? k : 0), 0);
  const logs = new Map(), used = new Set([...ledger.map((m) => m.chat), ...sensed, watching, ...workers, ...talkers]);
  for (const c of used) {
    const l = logOf(c); logs.set(c, l);
    l.forEach((e, i) => { if (i && e.seq !== l[i - 1].seq + 1) fault("log", "a chat's events aren't numbered one after another", { chat: chats.indexOf(c), seq: e.seq }); });
    // (each turn's numbered words: from 1 on, none missing, none twice)
    // (a message written anew is its last writing)
    const text = new Map(); for (const e of l) { const v = e.params.event; if (v?.type !== "text_delta" && v?.type !== "message_revised") continue; let by = text.get(e.params.turn_id); if (!by) text.set(e.params.turn_id, (by = new Map())); by.set(v.message, v.type === "message_revised" ? "" : (by.get(v.message) ?? "") + v.text); }
    for (const [turn, parts] of text) { const t = [...parts.values()].join(""); const by = new Map(); for (const [, w, n] of t.matchAll(/((?:mk|sn)[0-9a-z]+)\.(\d+) /g)) { const was = by.get(w) ?? 0; if (Number(n) !== was + 1) { fault("words", "an agent's words in the log: one lost, twice or out of order", { chat: chats.indexOf(c), turn, w, was, n }); break; } by.set(w, Number(n)); } }
  }
  // (each log read once for them: an hour's logs looked through for every message took half an hour)
  const messagesOf = new Map([...logs].map(([c, l]) => [c, l.filter((e) => e.method === "chat.message")])), receiptsOf = new Map([...logs].map(([c, l]) => [c, l.filter((e) => e.method === "chat.receipt")]));
  const inLog = (m) => messagesOf.get(m.chat).filter((e) => e.params.text.includes(m.mark));
  const fates = (m, its) => { const ids = new Set(its.map((x) => x.params.id)); return receiptsOf.get(m.chat).filter((e) => ids.has(e.params.id)).map((e) => e.params.state); };
  const kept = {};
  for (const W of [A, B]) kept[W.name] = await W.P.ev(`JSON.stringify([...Object.entries(localStorage), ...Object.entries(sessionStorage)])`).catch(() => "");
  for (const m of ledger) {
    if (!m.sent && !m.maybe) continue;
    const its = inLog(m), n = its.length, g = timesGiven(m), f = fates(m, its), page = /^window/.test(m.who), box = page && kept[m.who.slice(-1)].includes(m.mark);
    m.inLog = n; m.given = g; m.fates = f; m.box = box;
    if (m.maybe && !n && !g) continue;
    if (n > 1) fault("twice", `a message is ${n} times in its chat's log`, m);
    if (g > 1) fault("twice", `a message was given to its agent ${g} times`, m);
    if (!n && !(page && box) && !/^refused|refused/.test(m.said ?? "")) fault("lost", page ? "a message sent in a window is neither in the chat nor in its box" : "a message is in no log", m);
    if (n && !g && !f.some((x) => /dropped|possibly|unread/.test(x))) fault("lost", "a message in the chat was never given to its agent", m);
  }
  for (const c of new Set(ledger.map((m) => m.chat))) for (const who of ["client", "window A", "window B"]) {
    const sent = ledger.filter((m) => m.chat === c && m.who === who && m.inLog === 1), order = logs.get(c).filter((e) => e.method === "chat.message").flatMap((e) => e.params.text.match(MARK) ?? []).filter((x) => sent.some((m) => m.mark === x));
    if (order.join() !== sent.map((m) => m.mark).join()) fault("order", "messages of one sender are in the chat in another order than sent", { chat: chats.indexOf(c), who, sent: sent.map((m) => m.mark), order });
  }
  // (a watched file's lines: each woke its agent once at the most, in order. At most 12 wakes an hour: the last ones may
  //  wait, and one wake shows the last 20 of its lines, and says how many there were)
  { const got = logs.get(watching).filter((e) => e.method === "chat.message").flatMap((e) => [...e.params.text.matchAll(/ln\d+[a-z]+/g)].map((x) => x[0])), n = new Set(got).size; if (n !== got.length) fault("twice", "a watched file's line came twice", got);
    let told = 0; const wakes = logs.get(watching).filter((e) => e.method === "chat.message").flatMap((e) => e.params.text.split(/(?=\b\d+ new lines? in )/)).filter((t) => /^\d+ new lines? in /.test(t)).map((t) => ({ n: parseInt(t), lines: [...t.matchAll(/ln\d+[a-z]+/g)].map((x) => x[0]) }));
    for (const w of wakes) { const from = told, of = appended.slice(from, (told += w.n)); if (w.lines.join() !== of.slice(-20).join()) { fault("lost", "a watched file's lines: some didn't come, or in another order", { from, said: w.n, got: w.lines, appended: of.slice(-20) }); break; } }
    if (got.length && !wakes.length) fault("lost", "a watched file's lines came without their number", got.slice(-20));
    note.watched = { appended: appended.length, told, shown: got.length }; }
  { const runs = (await Promise.all(sensors.map((s) => call("sensor.runs", { id: s.id })))).flatMap((r) => r.runs ?? []); note.sensorRuns = { kept: runs.length, woke: runs.filter((r) => r.woke).length, failed: runs.filter((r) => r.error || r.timedOut).length }; const l = sensed.flatMap((c) => logs.get(c)).filter((e) => e.method === "chat.message").flatMap((e) => e.params.text.match(/sn\d+/g) ?? []); if (new Set(l).size !== l.length) fault("twice", "a sensor's wake came twice"); note.sensorWakes = l.length; }

  // ---- what the windows show, against the logs
  for (const W of [A, B]) {
    does(W, "at the end: chats compared with the host's logs");
    const dots = await W.P.ev(`[...document.querySelectorAll("#threads .thread")].filter((t) => t.querySelector(".dot")).map((t) => t.dataset.thread)`);
    if (dots.length) fault("mark", `window ${W.name}: nothing works any more, and chats have the mark for it`, dots.map((c) => chats.indexOf(c)));
    for (const c of [...workers.slice(0, 4), ...talkers.slice(0, 2), sensed[0], watching, ...typedIn[W.name].filter((c) => ledger.some((m) => m.chat === c && m.inLog)).slice(0, 4)]) {
      if (!(await show(W, c))) { fault("page", `window ${W.name}: a chat doesn't open`, chats.indexOf(c)); continue; }
      const all = logs.get(c).filter((e) => e.method === "chat.message"), marks = (l) => l.flatMap((e) => e.params.text.match(MARK) ?? []), want = marks(all.filter((e) => e.params.author !== "agent")), theirs = new Set(marks(all.filter((e) => e.params.author === "agent"))), words = new Set(), LOOK = `(() => { const l = document.querySelector("#log"), u = l.textContent.match(${MARK}) ?? []; const t = l.cloneNode(true); t.querySelectorAll(".user").forEach((x) => x.remove()); return { u, t: [...t.textContent.matchAll(/((?:mk|sn)\\d+[a-z]*)\\.(\\d+) /g)].map((m) => [m[1], Number(m[2])]), whole: !/Show earlier|Earlier messages/.test(l.textContent) }; })()`;
      // (a chat opens at its end: what's before that comes as it's scrolled to; so many of the last ones are looked at)
      const every = marks(all);
      let r, agents = 0, due = 0; const right = () => { const w = want.slice(-r.u.length || want.length); return (r.u.length > 0 || !want.length) && r.u.join() === w.join(); };
      for (const t = Date.now(); ; await sleep(200)) { r = await W.P.ev(LOOK); const from = every.indexOf(r.u[0]); agents = r.u.filter((x) => theirs.has(x)).length; due = from < 0 ? theirs.size : every.slice(from).filter((x) => theirs.has(x)).length; r.u = r.u.filter((x) => !theirs.has(x)); if ((right() && r.u.length >= Math.min(want.length, 40) && agents >= due) || Date.now() - t > 20_000) break; await W.P.ev(`(document.querySelector("#log").scrollTop = 0, true)`); }
      if (!right()) fault("shown", `window ${W.name}: a chat's messages aren't those of the host's log`, { chat: chats.indexOf(c), missing: want.filter((x) => !r.u.includes(x)).slice(0, 8), twice: r.u.filter((x, i) => r.u.indexOf(x) !== i).slice(0, 8), shown: r.u.length, inLog: want.length, text: await W.P.ev(`document.querySelector("#log").innerText.slice(0, 200)`) });
      if (agents < due) fault("not shown", `window ${W.name}: messages from other agents aren't shown in the chat they went to`, { chat: chats.indexOf(c), inLog: due, shown: agents });
      const by = new Map(); for (const [w, n] of r.t) { const was = by.get(w); if (was !== undefined && n !== was + 1 && !words.has(w)) { words.add(w); fault("shown", `window ${W.name}: an agent's words are shown with one lost, twice or out of order`, { chat: chats.indexOf(c), w, was, n }); } by.set(w, n); }
    }
    await show(W, drafts[W.name]);
    if (!(await seen(W, `${BOX} === ${JS(`unsent words of window ${W.name}`)}`, 5000))) fault("typed", `window ${W.name}: the words typed and not sent aren't in their box`, await W.P.ev(BOX));
    await drain(W); await weigh(W);
    W.errors.push(...W.P.errors);
    for (const e of new Set(W.errors)) fault("error", `window ${W.name}: an error in the page`, e);
  }
  note.diskAfter = du(dir); note.chatBytes = du(chatsDir);
  code = 0;
} catch (e) { say(`the test itself stopped: ${e.stack}`); }
finally {
  ended = true; clearInterval(soFar);
  // ---- the numbers and the faults
  const secs = (Date.now() - T0) / 1000, W2 = Object.values(windows), lines2 = [];
  for (const W of W2) for (const p of W.pauses) if (p.ms > limitOf(p.what)) { const f = faults.find((f) => f.kind === "pause" && f.window === W.name && f.what === p.what); if (f) { f.n++; f.worst = Math.max(f.worst, p.ms); } else faults.push({ kind: "pause", window: W.name, what: p.what, n: 1, worst: p.ms }); }
  const hp = hostPauses.sort((a, b) => b.ms - a.ms);
  if (hp[0]?.ms > PAUSE) faults.push({ kind: "host pause", n: hp.filter((p) => p.ms > PAUSE).length, worst: hp[0].ms, at: hp.slice(0, 8).map((p) => `${((p.at - T0) / 1000).toFixed(1)} s: ${p.ms} ms, ${p.own} its own`) });
  const late = answers.filter((a) => a.ms > PAUSE).sort((a, b) => b.ms - a.ms);
  if (late.length) faults.push({ kind: "late answer", n: late.length, worst: late[0].ms, at: late.slice(0, 8).map((p) => `${((p.at - T0) / 1000).toFixed(1)} s: ${p.ms} ms`) });
  const S = (l) => l.length ? `${l[0]} → ${l.at(-1)} (most ${Math.max(...l)})` : "none";
  lines2.push(`seed ${seed}: ${minutes} min of load, ${secs.toFixed(0)} s in all; the machine's load ${loadavg()[0].toFixed(1)}, the test's own longest pause ${note.testWorstPause ?? "?"} ms`);
  lines2.push(`messages: ${ledger.filter((m) => m.sent).length} sent (${["client", "agent", "window A", "window B"].map((w) => `${ledger.filter((m) => m.sent && m.who === w).length} by ${w}`).join(", ")}), ${note.sensorWakes ?? "?"} wakes by sensors, ${note.watched?.told ?? "?"} of ${note.watched?.appended ?? "?"} watched lines`);
  { const l = answers.map((a) => a.ms).sort((a, b) => a - b); lines2.push(`the host's answers to someone else meanwhile: ${l.length} asked, half within ${l[l.length >> 1] ?? "?"} ms, 99 of 100 within ${l[Math.floor(l.length * 0.99)] ?? "?"} ms, the longest ${l.at(-1) ?? "?"} ms`); }
  lines2.push(`host: longest pause ${hp[0]?.ms ?? 0} ms (${hp.length} over 50 ms; of its own processor time ${Math.max(0, ...hp.map((p) => p.own))} ms at most, ${hp.filter((p) => p.own > PAUSE).length} over ${PAUSE} ms), memory ${S(hostMemory.map((m) => m.rss))} MB, its folder ${Math.round((note.diskBefore ?? 0) / 2 ** 20)} → ${Math.round((note.diskAfter ?? 0) / 2 ** 20)} MB; stopped in ${note.stop?.map((x) => `${x.ms} ms (${x.sig})`).join(", ")}, started in ${note.start?.join(", ")} ms`);
  for (const W of W2) lines2.push(`window ${W.name}: longest pause ${Math.max(0, ...W.pauses.map((p) => p.ms))} ms (${W.pauses.length} over ${PAUSE} ms), memory ${S(W.memory.map((m) => m.heap))} MB, elements ${S(W.memory.map((m) => m.nodes))}, listeners ${S(W.memory.map((m) => m.listeners))}, ${W.tabs ?? 0} tabs opened`);
  lines2.push(`connected again after: ${(note.back ?? []).map((b) => `${b.after} (${b.window}) ${b.ms} ms`).join("; ")}`);
  const kinds = Map.groupBy(faults, (f) => `${f.kind} ${f.text ?? `${f.window} ${f.what}`}`);
  lines2.push(`faults: ${faults.length} of ${kinds.size} kinds`, ...[...kinds.values()].flatMap((l) => (l.length > 3 ? [...l.slice(0, 3), { more: l.length - 3 }] : l)).map((f) => (f.more ? `    …and ${f.more} more like it` : f.kind === "pause" ? `  pause: window ${f.window}, ${f.what}: ${f.n} times, the longest ${f.worst} ms` : f.kind === "host pause" || f.kind === "late answer" ? `  ${f.kind}: ${f.n} times over ${PAUSE} ms, the longest ${f.worst} ms (${f.at.join(", ")})` : `  ${f.kind}: ${f.text}  ${JS(f.detail)?.slice(0, 300) ?? ""}`)));
  const toasts = W2.flatMap((W) => W.toasts.map((t) => `  ${W.name} ${t}`)); if (toasts.length) lines2.push("the pages said:", ...toasts.slice(0, 40));
  mkdirSync(out, { recursive: true });
  const f = file;
  writeFileSync(`${f}.txt`, lines2.join("\n") + "\n\n" + story.join("\n") + "\n");
  writeFileSync(`${f}.json`, JS({ seed, minutes, note, faults, ledger, hostPauses: hp.slice(0, 200), hostMemory, hostLog: hostLog.slice(-3000), windows: W2.map(({ name, pauses, memory, weighed, own, toasts, errors, profiles, did }) => ({ name, pauses, memory, weighed, own, toasts, errors, profiles, did })) }, null, 1));
  console.log(`\n${lines2.join("\n")}\n\n${f}.txt\n${f}.json (every fault whole)\nagain: CHROME=google-chrome bun web/agents/stress.mjs --seed ${seed}${minutes === 0.6 ? "" : ` --minutes ${minutes}`}`);
  await Promise.all(W2.map((W) => W.B.close().catch(() => {})));
  if (hostUp) { hostUp = false; host.kill("SIGTERM"); await Promise.race([new Promise((r) => host.once("exit", r)), sleep(5000)]); }
  for (const l of Object.values(lines)) l.stop(); relay.stop(); server.kill();
  if (!has("keep")) rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); else console.log(`kept: ${home}`);
  process.exit(code || (faults.length ? 1 : 0));
}
