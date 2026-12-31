// ci: web-sync.11 order=61 runner=bun chrome
// /linux/frame in a real browser, across real origins: the app origin (a stand-in Agents page that holds the frame, as
// web/agents/page/linux-frame.ts does), the Linux origin (this Worker, ./src/dev.ts, as deployed: its frame page, script,
// headers and session), and a third origin that isn't the app. The SDK, xterm and the guest are stand-ins served under
// /linux/assets/ (the bucket and its cookie are test-linux-origin.mjs's): a fake kernel whose "Claude Code" runs the
// frame's own MCP server, the way the guest's claude does, so a tool call goes guest -> frame -> port -> page and back.
// Checked:
//   - the frame is cross-origin isolated inside the isolated app page (CORP same-site, allow="cross-origin-isolated");
//   - hello goes to the parent at the app origin; a frame loaded on its own, or framed by another origin, says nothing;
//   - the port is taken only from the parent window at the app origin, once: another origin's connect, a same-origin
//     window that isn't the parent, one said to be from the parent but at another origin, one with two ports, and a
//     second connect are all ignored;
//   - malformed port messages are refused, never acted on;
//   - the guest's MCP server lists exactly the grant; a call outside the grant, a call for a chat with no running turn,
//     or by the other agent's server, is refused in the frame and never reaches the page;
//   - a granted call during a turn reaches the page with its chat and actor, and its answer reaches the guest;
//   - the guest's network, against a stand-in relay: each connection asks the site for a token of its own and hands it over
//     as a WebSocket subprotocol, never in an address; made again while the relay restarts; an account turned off, by the
//     site or by the relay, ends its turns with those words, and so does another account signed in meanwhile; the same as production serves it (./src/prod.ts, its settings);
//   - two accounts in one browser: each its own disk, and no chat goes on in the other's session; with another one signed in
//     (or nobody), however it is found (a refresh, a connection, a message, its terminal, while Linux starts), nothing
//     goes on in the first one's Linux: it ends, whatever comes after, until the page is loaded again;
//   - a turn's events, its model and thinking level on the agent's command line, steer and Stop;
//   - a message's pictures, checked again here: given to Claude Code as image blocks and to Codex as image inputs, each
//     after a line with its path, in a turn, a steer and a steer sent on as a follow-up; one bad picture refuses the turn;
//   - a picture Codex drew goes to the page as bytes, right before its step's end;
//   - a steered turn's usage is the sum of its lines' results; a thinking level Claude Code doesn't take is neither on its
//     command line nor reported;
//   - Clear while a resumed process is still starting: the next message goes to a fresh session;
//   - a steer is said to be delivered once its agent has it; one the agent doesn't take (Claude Code's stdin, Codex's
//     turn/steer) is said not to be, never quietly dropped;
//   - each thing given to an agent is asked for right before it goes, however long it waited there, and nothing goes while
//     the page says that a sign-out was chosen;
//   - at most two Claude Code processes at once: a third chat's turn waits for one to end;
//   - two agents signing in at once: one sign-in in the terminal at a time, none stranded; a retry shows it again; a
//     sign-in no turn waits for any more (Stop) is given up, so the other agent's takes the terminal, in either order;
//   - Clear while a turn's process starts, that turn finishing there: the next message is a new session or thread;
//   - a Codex turn with no model or thinking level reports the thread's own (Codex keeps a turn's overrides);
//   - a sign-in taken out of this browser (forget): from the account's disk, by the tab that has it, whichever is asked; Linux
//     started for it where none runs, and not where there's no disk; not while that agent works, in any tab; the other
//     agent's turn goes on; the next message asks for the sign-in again; its script, in a real shell: the program's
//     processes ended, its files gone, everything else left;
//   - one Linux in a browser: a second tab starts none, on a copy neither; asked to leave, it writes its disk, ends itself and
//     lets go of it, in that order; a disk that can't be written ends nothing; two tabs at the same moment: one gets it;
//   - all of Linux taken out: every account's disk, also with nobody signed in or while Linux starts, every tab's Linux ended
//     first; a tab that doesn't let go: said, and nothing removed; the next message starts Linux anew;
//   - Linux's memory: a size for the device, 384 MB on a phone and 512 at least elsewhere, or the one the person chose, one of those offered and no other;
//     the page told what it was asked for and what it has;
//   - a program's file is asked for in pieces as Linux reads it, each checked for its length and none kept; a lost connection,
//     silence, an error or a lapsed session goes on at the byte it stopped at; a refusal ends it, in words;
//   - a new disk is kept in the browser's file storage, one already in IndexedDB opened there, IndexedDB used where there's no file
//     storage; a disk that can't be opened just now is never replaced by an empty one, nor shown as one in a second tab;
//   - the app origin can't see the guest's storage (a credential canary written in the frame).
//   CHROME=/usr/bin/chromium bun web/cloud/linux/test-linux-frame.mjs
import { createHmac, randomBytes } from "node:crypto";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { browserCall } from "../../test-deadline.mjs";
import worker from "./src/dev.ts";
import production from "./src/prod.ts";
import { DEPLOYMENTS } from "./deployments.ts";
import { devtoolsPort } from "../../test-port.mjs";
import { hostFrame } from "../../workspace/agent-frame-host.ts";
import { DRAWN_MAX } from "../../workspace/drawn.ts";
import { cleanPictures } from "../../workspace/message-pictures.ts";

let failures = 0, count = 0;
const ok = (c, msg, detail) => { count++; console.log((c ? "ok   " : "FAIL ") + msg + (detail !== undefined && !c ? "  " + JSON.stringify(detail).slice(0, 400) : "")); if (!c) failures++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const KEY = randomBytes(32);

// ---- the stand-ins under /linux/assets/: the SDK (a fake kernel and guest), xterm and its web links addon
const SURFACE = JSON.parse(readFileSync(new URL("./sdk-surface.json", import.meta.url), "utf8"));
const FAKE_SDK = String.raw`
const enc = new TextEncoder(), dec = new TextDecoder();
const commands = new Map();
// (got: each line a Claude Code process read, by its index in spawns; live: Claude Code processes not killed; ptys: the
//  terminal's shells; claude, codex: each chat's latest process, to finish a turn from the test)
//  codexTurns: each turn/start Codex got (its thread, text and overrides); threads: each Codex thread's model and effort,
//  which a turn's overrides change for its next turns, as Codex keeps them)
const F = globalThis.__fake = { commands, spawns: [], prompts: [], got: [], kills: 0, live: 0, ptys: [], claude: {}, codex: {}, codexPrompts: [], codexTurns: [], codexInputs: [], blocks: [], threads: {}, threadNo: 0, runs: [] };
// (a message's own words: what the frame says after them of what the agent runs as goes to F.runs)
const said = (whole) => { const text = whole.replace(/\n\n---\n\[You (?:now )?run as [^\n]*\]$/, ""); if (text !== whole) F.runs.push({ text, says: whole.slice(text.length).trim() }); return text; };
// (Codex's model catalog, as codex debug models prints it: alpha the default)
const CATALOG = { models: [
  { slug: "alpha", display_name: "Alpha", visibility: "list", priority: 1, is_default: true, default_reasoning_level: "medium", supported_reasoning_levels: [{ effort: "low" }, { effort: "medium" }, { effort: "high" }] },
  { slug: "beta", display_name: "Beta", visibility: "list", priority: 2, default_reasoning_level: "low", supported_reasoning_levels: [{ effort: "low" }, { effort: "medium" }, { effort: "high" }] },
] };
export async function checkSupport() { return { ok: true, problems: [] }; }
export const autoMemoryMiB = () => ({ mib: globalThis.__deviceMiB ?? 2048, why: "auto" });
export class FsError extends Error { constructor(code, message) { super(message); this.code = code; } }
F.mounts = [];
function stream() { let c; const s = new ReadableStream({ start(x) { c = x; } }); return { s, c }; }
/** A session with one of the frame's MCP commands, as the guest runs it: JSON-RPC lines both ways. */
F.mcp = (name, args = [], env = {}) => {
  const out = stream(), inp = stream();
  let n = 0, buf = "";
  const wait = new Map();
  const stdout = new WritableStream({ write(chunk) { buf += typeof chunk === "string" ? chunk : dec.decode(chunk); let i; while ((i = buf.indexOf("\n")) >= 0) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); wait.get(m.id)?.(m); wait.delete(m.id); } } });
  const done = commands.get(name)({ args, env, stdin: inp.s, stdout });
  return {
    req: (method, params) => new Promise((r) => { const id = ++n; wait.set(id, r); inp.c.enqueue(enc.encode(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n")); }),
    raw: (line) => inp.c.enqueue(enc.encode(line + "\n")),
    close: () => { inp.c.close(); return done; },
  };
};
function fakeClaude(args, idx) {
  const chat = JSON.parse(args[args.indexOf("--mcp-config") + 1]).mcpServers.sagebrush.args[0];
  const out = stream();
  const send = (o) => { try { out.c.enqueue(enc.encode(JSON.stringify(o) + "\n")); } catch {} };
  let first = true, waiting = 0, mcp = null, alive = true;
  F.live++;
  // (the results of the lines it holds, as if each had been answered)
  F.claude[chat] = { flush() { for (; waiting > 0; waiting--) send({ type: "result", usage: { input_tokens: 1, output_tokens: 1 } }); } };
  async function onUser(content) {
    // (words alone, or blocks: the pictures, each after its label, then the words)
    const text = said(typeof content === "string" ? content : content.at(-1).text);
    if (typeof content !== "string") F.blocks.push([...content.slice(0, -1), { type: "text", text }]);
    // (a line its stdin doesn't take)
    if (text === "unwritable") throw new Error("stdin closed");
    F.prompts.push(text);
    F.got.push({ p: idx, text });
    if (first) { first = false; send({ type: "system", subtype: "init", model: args[args.indexOf("--model") + 1] }); }
    if (text.startsWith("call ")) {
      const c = JSON.parse(text.slice(5));
      send({ type: "assistant", message: { id: "m1", content: [{ type: "tool_use", id: "tu1", name: "mcp__sagebrush__" + c.name, input: c.args }] } });
      mcp ??= F.mcp("sagebrush-mcp-claude", [chat]);
      await mcp.req("initialize", { protocolVersion: "2025-06-18" });
      const r = await mcp.req("tools/call", { name: c.name, arguments: c.args });
      const said = r.result.content.map((x) => x.text ?? "[" + x.type + "]").join("");
      send({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "tu1", content: said, is_error: !!r.result.isError }] } });
      send({ type: "assistant", message: { id: "m2", content: [{ type: "text", text: "got: " + said }] } });
    } else if (text === "wait") { waiting++; return; }
    else send({ type: "assistant", message: { id: "m3", content: [{ type: "text", text: "echo: " + text }] } });
    for (; waiting > 0; waiting--) send({ type: "result", usage: { input_tokens: 1, output_tokens: 1 } });
    send({ type: "result", usage: { input_tokens: 3, output_tokens: 5 } });
  }
  // (what the frame asks of the program itself: what it runs on, and what its session used)
  const effort = args.includes("--effort") ? args[args.indexOf("--effort") + 1] : "medium";
  const onLine = (m) => {
    if (m.type !== "control_request") return onUser(m.message.content);
    send({ type: "control_response", response: { subtype: "success", request_id: m.request_id, response: m.request.subtype === "get_settings" ? { applied: { model: args[args.indexOf("--model") + 1], effort } } : { session: { model_usage: {} } } } });
  };
  const stdin = new WritableStream({ async write(chunk) { if (globalThis.__mute) return; for (const l of dec.decode(chunk).split("\n").filter(Boolean)) await onLine(JSON.parse(l)); } });
  return held("process", { stdin, stdout: out.s, stderr: new ReadableStream(), kill() { F.kills++; if (alive) { alive = false; F.live--; } try { out.c.close(); } catch {} } });
}
/** Codex's app-server for a chat: JSON-RPC lines; "wait" runs until the test ends it; a steer refused on request. */
function fakeCodex(chat) {
  const out = stream();
  const send = (o) => { try { out.c.enqueue(enc.encode(JSON.stringify(o) + "\n")); } catch {} };
  let buf = "", n = 0, cur = null;
  let thread = null;
  const me = F.codex[chat] = { end(status, message) { send({ jsonrpc: "2.0", method: "turn/completed", params: { threadId: thread, turn: { id: cur, status, error: message ? { message } : null } } }); } };
  function onMsg(m) {
    if (m.id === undefined || !m.method || globalThis.__mute === true || globalThis.__mute === m.method) return;
    const reply = (result) => send({ jsonrpc: "2.0", id: m.id, result });
    if (m.method === "initialize") reply({});
    else if (m.method === "thread/start" || (m.method === "thread/resume" && F.threads[m.params.threadId])) {
      thread = m.method === "thread/start" ? "th-" + chat + "-" + (++F.threadNo) : m.params.threadId;
      const th = (F.threads[thread] ??= { model: "alpha", effort: "medium" });
      reply({ thread: { id: thread }, model: th.model, reasoningEffort: th.effort });
    } else if (m.method === "thread/resume") send({ jsonrpc: "2.0", id: m.id, error: { code: -32600, message: "no such thread" } });
    else if (m.method === "turn/start") {
      const text = said(m.params.input.at(-1).text), th = F.threads[m.params.threadId];
      F.codexInputs.push([...m.params.input.slice(0, -1), { type: "text", text }]);
      if (m.params.model) th.model = m.params.model;
      if (m.params.effort) th.effort = m.params.effort;
      F.codexTurns.push({ thread: m.params.threadId, text, model: m.params.model ?? null, effort: m.params.effort ?? null });
      cur = "turn-" + (++n); F.codexPrompts.push(text); reply({ turn: { id: cur } });
      // ("items": what globalThis.__items has, each as Codex tells it, before its answer)
      if (text === "items") for (const [i, item] of globalThis.__items.entries()) for (const method of ["item/started", "item/completed"]) send({ jsonrpc: "2.0", method, params: { threadId: thread, turnId: cur, item: { id: "it" + i, ...(method === "item/started" ? { type: item.type, path: item.path, status: "in_progress" } : item) } } });
      if (text !== "wait") { send({ jsonrpc: "2.0", method: "item/completed", params: { threadId: thread, turnId: cur, item: { type: "agentMessage", id: "i" + n, text: "codex: " + text } } }); me.end("completed"); }
    } else if (m.method === "turn/steer") {
      F.codexInputs.push(m.params.input);
      if (globalThis.__codexSteer === "reject") send({ jsonrpc: "2.0", id: m.id, error: { code: -32600, message: "no active turn to steer" } });
      else reply({ turnId: cur });
    } else if (m.method === "turn/interrupt") { reply({}); me.end("interrupted"); }
    else send({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "no" } });
  }
  const stdin = new WritableStream({ write(chunk) { buf += dec.decode(chunk); let i; while ((i = buf.indexOf("\n")) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); if (l.trim()) onMsg(JSON.parse(l)); } } });
  return held("process", { stdin, stdout: out.s, stderr: new ReadableStream(), kill() { F.kills++; try { out.c.close(); } catch {} } });
}
// (an agent signed in unless the test lists it in globalThis.__signedOut)
const signedIn = (id) => ({ exitCode: (globalThis.__signedOut ?? []).includes(id) ? 1 : 0, stdout: "", stderr: "" });
// (the kernel's worker, started as the SDK starts it: from a blob: URL of its text; dial: one connection to the address the
//  kernel was given, or another one; its events come back to F.net. at: what the guest does as soon as it is open (a
//  text to send, or one of what guest() "does"), before that ("early..."), or at an error ("error: ..."))
const WORKER = ${JSON.stringify(`(${guest})();`)};
F.net = []; F.dials = 0;
// (the disks as the SDK keeps them: a database in IndexedDB, or a folder in the browser's file storage)
export async function dataDiskInfo({ name, backend }) {
  if (backend === "idb") { if (globalThis.__noInfo) throw new Error("no answer"); const exists = (await indexedDB.databases()).some((d) => d.name === "kwdisk:" + name + "-v1"); return { backend, exists, complete: exists && !globalThis.__half }; }
  try { await (await (await navigator.storage.getDirectory()).getDirectoryHandle("kwdisk")).getDirectoryHandle(name + "-v1"); return { backend, exists: true, complete: true }; } catch { return { backend, exists: false }; }
}
export const opfsAvailable = async () => !globalThis.__noFiles;
// (one that can't be opened, or not written: the SDK throws nothing, and Linux runs on an empty disk in memory. Its state says so,
//  while sync() says true: so did 0.3.0-261211-8c60aa6 in Chrome with the storage full, refused to its worker, or held by another)
const refused = (backend) => globalThis.__otherVersion ? 'the saved data disk is "x", this page expects "y"; it was left untouched' : (backend === "opfs" ? globalThis.__noWorkerFiles : globalThis.__noWorkerIdb) ? "refused" : "";
async function openDisk({ name, mode, backend }) {
  if (mode !== "persistent") throw new Error("only a disk that is kept");
  if (refused(backend)) return null;
  if (backend === "opfs") {
    await (await (await navigator.storage.getDirectory()).getDirectoryHandle("kwdisk", { create: true })).getDirectoryHandle(name + "-v1", { create: true });
    return null;
  }
  return new Promise((r) => { const q = indexedDB.open("kwdisk:" + name + "-v1", 1); q.onupgradeneeded = () => q.result.createObjectStore("blocks"); q.onsuccess = () => { const db = q.result; db.onversionchange = () => db.close(); r(db); }; });
}
// (nothing the SDK itself doesn't have, by sdk-surface.json: asked for, also with "?.", it's an error, and kept for the test)
const SURFACE = ${JSON.stringify(SURFACE)};
const held = (what, has) => new Proxy(has, { get(t, k) {
  if (typeof k === "string" && k !== "then" && !(SURFACE[what].includes(k) && k in t)) { const w = what + "." + k; localStorage.setItem("test-missing", (localStorage.getItem("test-missing") ?? "") + " " + w); throw new Error("the SDK has no " + w); }
  return t[k];
} });
export async function createKernel(opts) {
  F.kernels = (F.kernels ?? 0) + 1;
  const nth = F.kernels;
  // (a start the test holds back until it says)
  if (globalThis.__holdKernel) await globalThis.__holdKernel;
  F.opts = JSON.parse(JSON.stringify(opts));
  const db = await openDisk(opts.disks[0]), why = refused(opts.disks[0].backend);
  if (!globalThis.__noWorker) {
    const url = URL.createObjectURL(new Blob([WORKER], { type: "text/javascript" })), w = new Worker(url);
    w.onmessage = (e) => F.net.push(e.data);
    F.dial = (to, at) => { w.postMessage({ n: ++F.dials, url: to ?? opts.net.backend.servers[0], at }); return F.dials; };
    F.tell = (m) => w.postMessage(m);
  }
  return held("kernel", {
    memoryMiB: globalThis.__gives ?? opts.memoryMiB,
    disks: [{ index: 0, kind: "data", persistent: !why, ...(why ? { notice: why + "; this tab's /data is a fresh disk in memory (changes are not saved)" } : { backend: opts.disks[0].backend }) }],
    async exec(cmd, args = [], o = {}) {
      const s = [cmd, ...args].join(" ");
      // (the loop that writes to the disk: it runs for as long as Linux does)
      // (what a disk is looked at for: the first thing of somebody's in its home, "" for none)
      if (s.includes("-print -quit")) { F.looks = (F.looks ?? 0) + 1; if (globalThis.__noLook) throw new Error("no answer"); return { exitCode: 0, stdout: globalThis.__onDisk ?? "", stderr: "" }; }
      if (s.includes("nr_dirty")) { (F.savers ??= []).push(o.user ?? "user"); return new Promise(() => {}); }
      // (whether the agent's site answers: not while the test has the connection cut, until a new one is made)
      if (cmd === "curl") { (F.asks ??= []).push(args.at(-1)); if (globalThis.__cut > 0) { globalThis.__cut--; return { exitCode: 28, stdout: "", stderr: "" }; } return { exitCode: 0, stdout: "", stderr: "" }; }
      if (cmd === "uname") return { exitCode: 0, stdout: "aarch64\n", stderr: "" };
      // (Claude Code not there yet)
      if (globalThis.__newClaude && s.includes("test -x ~/.local/share/claude")) return { exitCode: 1, stdout: "", stderr: "" };
      if (/claude --version|\.local\/bin\/claude --version/.test(s)) return { exitCode: 0, stdout: "2.1.354 (Claude Code)\n", stderr: "" };
      if (s.includes("its()")) {
        if (globalThis.__forgetFails) return { exitCode: 3, stdout: "", stderr: "still there" };
        const id = s.includes(".codex/auth.json") ? "codex" : "claude";
        (F.forgot ??= []).push(id + (F.live ? " while one runs" : "")); (globalThis.__signedOut ??= []).push(id);
        return { exitCode: 0, stdout: "", stderr: "" };
      }
      if (globalThis.__deaf && s.includes(".claude/.credentials.json")) return new Promise(() => {});
      if (s.includes(".claude/.credentials.json")) return signedIn("claude");
      if (s.includes(".codex/auth.json")) return signedIn("codex");
      // (Codex not there yet: its install reads the mounted file from start to end, as cp does, and what it read is summed up)
      if (globalThis.__fresh && s.includes("test -x ~/.local/lib/codex-")) return { exitCode: 1, stdout: "", stderr: "" };
      if (globalThis.__copies && s.includes("/codex.tgz ~/.cache")) return new Promise((_, no) => o.signal.addEventListener("abort", () => { F.cut = true; no(new Error("aborted")); }));
      if (globalThis.__fresh && s.includes("/codex.tgz ~/.cache")) {
        const { fs, o } = F.mounts.findLast((m) => m.at === "/opt/sb-provided/codex"), f = await fs.open("/codex.tgz", {}), size = (await fs.getattr("/codex.tgz")).size, got = F.read = { size, ro: o.readOnly, n: 0, wrong: 0 };
        try {
          while (got.n < size) { const b = await f.read(got.n, 1 << 20); if (!b.length) break; for (let i = 0; i < b.length; i += 997) if (b[i] !== (((got.n + i) * 7 + ((got.n + i) >>> 12)) & 255)) got.wrong++; got.n += b.length; }
          got.back = await f.read(0, 10).then(() => "read", (e) => e.code);
          if (globalThis.__unpacks) await new Promise((r) => setTimeout(r, globalThis.__unpacks));
        } catch (e) { got.code = e.code; return { exitCode: 1, stdout: "", stderr: "cp: error reading: Input/output error" }; }
        return { exitCode: 0, stdout: "codex-cli 0.177.4\n", stderr: "" };
      }
      if (s.includes("codex debug models")) return { exitCode: 0, stdout: JSON.stringify(CATALOG), stderr: "" };
      return { exitCode: 0, stdout: "", stderr: "" };
    },
    async spawn(cmd, args, o) {
      F.spawns.push({ cmd, args, pty: o?.pty, kernel: nth, ended: !!F.stopped });
      const idx = F.spawns.length - 1;
      // (a Claude Code start the test holds back until it says)
      if (cmd.endsWith("/.local/bin/claude")) { if (globalThis.__holdSpawn) await globalThis.__holdSpawn; return fakeClaude(args, idx); }
      if (o?.pty === false && cmd === "bash" && String(args[1]).includes("app-server")) { if (globalThis.__holdSpawn) await globalThis.__holdSpawn; return fakeCodex(o.env.SB_CHAT); }
      const rec = { cmd: String(args[1] ?? ""), killed: false }, heard = (b) => { rec.got = (rec.got ?? "") + (typeof b === "string" ? b : dec.decode(b)); };
      F.ptys.push(rec);
      // (Claude Code's own sign-in: a link for this login alone, and a code that fits it only)
      if (rec.cmd === "claude auth login --claudeai") {
        const { s: output, c } = stream(), state = rec.state = "login-" + F.ptys.length + "-0123456789", say = (t) => c.enqueue(enc.encode(t));
        const u = globalThis.__link ?? "https://claude.ai/oauth/authorize?code=true&state=" + state;
        say("Opening browser to sign in…\n"); setTimeout(() => say("If the browser didn't open, visit:\n\x1b]8;;" + u + "\x07" + u + "\x1b]8;;\x07\nPaste code here if prompted > "), 50);
        return held("pty", { output, async write(b) {
          heard(b); say(rec.got);
          if (!rec.got.endsWith("\r")) return;
          if (rec.got === "code-0123456789#" + state + "\r") globalThis.__signedOut = globalThis.__signedOut.filter((x) => x !== "claude"); else say(globalThis.__breaks ? "Couldn't log in: Couldn't get an answer from the sign-in service (ECONNREFUSED).\r\nCheck your internet connection, then try again." : "Couldn't log in: That code wasn't accepted.");
          c.close();
        }, resize() {}, kill() { rec.killed = true; } });
      }
      return held("pty", { output: new ReadableStream(), async write(b) { heard(b); }, resize() {}, kill() { rec.killed = true; } });
    },
    async addCommand(name, h) { if (globalThis.__noCommand) throw new Error("no room for a command"); commands.set(name, h); },
    async mount(at, fs, o) { if (globalThis.__noMount && at === "/cloud") { F.refused = (F.refused ?? 0) + 1; throw new Error("no 9p"); } F.mounts.push({ at, fs, o }); return held("mount", { unmount: async () => {} }); },
    async sync() { F.syncs = (F.syncs ?? 0) + 1; if (globalThis.__holdSync) await globalThis.__holdSync; if (globalThis.__syncThrows) throw new Error("not written"); return F.syncs !== globalThis.__noSync; },
    async stop() { F.stops = (F.stops ?? 0) + 1; if (globalThis.__noStop) throw new Error("no answer"); if (globalThis.__holdStop) await globalThis.__holdStop; F.stopped = true; db?.close(); return { code: 0 }; },
  });
}
`;
const FAKE_XTERM = `export class Terminal { cols = 80; rows = 24; open() {} resize() {} onData() {} onResize() {} focus() {} write(b) { if (typeof b === "string") globalThis.__wrote = (globalThis.__wrote ?? "") + b; } loadAddon() {} attachCustomKeyEventHandler() {} hasSelection() { return false; } dispose() {} }`;
const FAKE_LINKS = `export class WebLinksAddon {}`;
const STANDINS = {
  "unkernel-0.3.0-261211-8c60aa6/web.mjs": ["text/javascript", FAKE_SDK],
  "xterm-6.0.0/xterm.mjs": ["text/javascript", FAKE_XTERM],
  "xterm-6.0.0/xterm.css": ["text/css", ".xterm{}"],
  "xterm-addon-web-links-0.12.0/addon-web-links.mjs": ["text/javascript", FAKE_LINKS],
};

// ---- three origins on loopback: the app, Linux, and another
const ISO = { "cross-origin-opener-policy": "same-origin", "cross-origin-embedder-policy": "require-corp", "cross-origin-resource-policy": "same-origin" };
const order = [];
const html = (body, headers = ISO) => new Response(`<!doctype html><html><body>${body}</body></html>`, { headers: { "content-type": "text/html", ...headers } });
let APP = "", LINUX = "", OTHER = "";
const pass = (account = "acct_1") => {
  const exp = Math.floor(Date.now() / 1000) + 600;
  return `${account}.${exp}.${createHmac("sha256", KEY).update(`linux-pass-v1|${account}|${exp}`).digest("base64url")}`;
};
// (the stand-in Agents page: it holds the frame as linux-frame.ts does, and records what reaches it)
const HARNESS = (linux) => `<script>
window.__h = { hello: [], log: [], calls: [], answer: null, linux: ${JSON.stringify(linux)} };
addEventListener("message", (e) => { __h.hello.push({ origin: e.origin, fromFrame: e.source === __h.frame.contentWindow, data: e.data }); });
// (as the Agents page frames it: cross-origin isolated, sandboxed with its own origin and popups, no top navigation)
__h.frame = Object.assign(document.createElement("iframe"), { allow: "cross-origin-isolated", src: __h.linux + "/linux/frame" });
__h.frame.setAttribute("sandbox", "allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox");
document.body.append(__h.frame);
__h.connect = () => {
  const ch = new MessageChannel();
  ch.port1.onmessage = (e) => { __h.log.push(e.data); if (e.data.call && __h.answer) ch.port1.postMessage({ result: { id: e.data.call.id, ...__h.answer(e.data.call) } }); if (e.data.call) __h.calls.push(e.data.call); if (e.data.file && __h.file) { const a = __h.file(e.data.file); if (a) ch.port1.postMessage({ filed: { id: e.data.file.id, ...a } }); } };
  __h.frame.contentWindow.postMessage({ connect: { v: 1 } }, __h.linux, [ch.port2]);
  __h.port = ch.port1;
  if (__h.cloud) ch.port1.postMessage({ mount: { on: true } });
};
// (a window of the app origin that isn't the frame's parent)
__h.sibling = Object.assign(document.createElement("iframe"), { src: "/sibling" });
document.body.append(__h.sibling);
</script>`;
// (the site's token route: the tokens made so far, and what it answers)
const site = { made: 0, answer: (a) => a };
// (the relay: each connection's address and subprotocols, in order; what it does with the next ones, "take" (its first
//  packet, then every message sent back) a code to close with before that, "refuse" (HTTP 503, no WebSocket), or "wait" (its first packet 1.5 s later))
const relay = { got: [], open: [], next: [], always: null };
const relayServer = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch(req, server) {
  const u = new URL(req.url), offered = (req.headers.get("sec-websocket-protocol") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  relay.got.push({ url: u.pathname + u.search, offered, origin: req.headers.get("origin") });
  const act = relay.next.shift() ?? relay.always ?? "take";
  if (act === "refuse") return new Response("busy", { status: 503 });
  if (server.upgrade(req, { data: { act }, headers: offered.includes("sagebrush-wisp.v1") ? { "sec-websocket-protocol": "sagebrush-wisp.v1" } : {} })) return;
  return new Response("no", { status: 400 });
}, websocket: {
  open(ws) { if (ws.data.act === "wait") setTimeout(() => ws.send(new TextEncoder().encode("first")), 1500); else if (ws.data.act === "take") { relay.open.push(ws); ws.send(new TextEncoder().encode("first")); } else ws.close(ws.data.act); },
  message(ws, m) { ws.send(m); },
} });
const RELAY = `ws://localhost:${relayServer.port}`;
const app = Bun.serve({ port: 0, hostname: "127.0.0.1", async fetch(req) {
  const u = new URL(req.url);
  if (u.pathname === "/agents/") return html(HARNESS(LINUX));
  if (u.pathname === "/sibling") return html("<p>sibling</p>");
  if (u.pathname === "/api/relay/token") {
    order.push("token");
    const cors = req.headers.get("origin") === LINUX ? { "access-control-allow-origin": LINUX, "access-control-allow-credentials": "true", vary: "Origin" } : {};
    const a = site.answer({ token: `acct_1.${++site.made}.sig`, expires: 1, relay: `${RELAY}/`, pass: pass() });
    return typeof a === "number" ? new Response("no", { status: a, headers: cors }) : Response.json(a, { headers: { "cache-control": "no-store", ...cors } });
  }
  return new Response("not found", { status: 404 });
} });
// (localhost on two ports: two origins of one site, as dev.sagebrush.space and linux-dev.sagebrush.space are)
APP = `http://localhost:${app.port}`;
const env = { APP_ORIGIN: APP, RELAY_ORIGIN: RELAY, LINUX_ASSET_HMAC: KEY.toString("base64"), LINUX_ASSETS: { head: async () => null, get: async () => null } };
// (which deployment's Worker answers: DEV's, but where production's is tried)
let serving = worker;
// (Codex's file: its listed size, each byte known by its place; and one trouble at a time, as `trouble` says)
const TGZ = 158903045, pieces = [];
const bytes = (from, to) => { const b = new Uint8Array(to - from); for (let i = 0; i < b.length; i++) b[i] = ((from + i) * 7 + ((from + i) >>> 12)) & 255; return b; };
let trouble = null;
function tarball(req) {
  const m = /^bytes=(\d+)-(\d+)$/.exec(req.headers.get("range") ?? ""), at = Number(m?.[1]), to = Number(m?.[2]) + 1;
  pieces.push([at, to]);
  const t = trouble?.(at, to, pieces.length) ?? {};
  if (t.status) return new Response("no", { status: t.status });
  // (32 KiB at a time, for longer than the test's limit; then the rest)
  if (t.slow) { let n = 0; return new Response(new ReadableStream({ async pull(c) { const from = at + n * 32768, end = n++ < 16 ? from + 32768 : to; if (n > 1) await sleep(300); c.enqueue(bytes(from, end)); if (end === to) c.close(); } }), { status: 206, headers: { "content-type": "application/gzip", ...ISO } }); }
  const b = new Uint8Array((t.more ?? 0) + to - at);
  for (let i = 0; i < b.length; i++) b[i] = ((at + i) * 7 + ((at + i) >>> 12)) & 255;
  const headers = { "content-type": "application/gzip", "content-range": `bytes ${at}-${to - 1}/${TGZ}`, ...ISO };
  if (t.cut === undefined) return new Response(b, { status: 206, headers });
  // (part of it, and then nothing more, or the end)
  return new Response(new ReadableStream({ start(c) { c.enqueue(b.slice(0, t.cut)); if (!t.quiet) c.close(); } }), { status: 206, headers });
}
const linux = Bun.serve({ port: 0, hostname: "127.0.0.1", async fetch(req) {
  const u = new URL(req.url);
  if (u.pathname === "/linux/session") order.push("session");
  if (u.pathname.startsWith("/linux/assets/")) {
    const s = STANDINS[u.pathname.slice("/linux/assets/".length)];
    if (u.pathname === "/linux/assets/agents/codex-0.177.4-linux-arm64.tgz") return tarball(req);
    order.push("asset");
    return s ? new Response(s[1], { headers: { "content-type": s[0], ...ISO } }) : new Response("no", { status: 404 });
  }
  return serving.fetch(req, env);
} });
LINUX = `http://localhost:${linux.port}`;
// (the Worker as deployed for this app origin: the frame's frame-ancestors is exactly it)
const other = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch(req) {
  const u = new URL(req.url);
  if (u.pathname === "/framer") return html(`<script>window.__said = []; addEventListener("message", (e) => __said.push(e.origin)); const f = Object.assign(document.createElement("iframe"), { src: ${JSON.stringify(LINUX)} + "/linux/frame" }); document.body.append(f);</script>`, {});
  if (u.pathname === "/inner") return html("<p>another origin</p>", { ...ISO, "cross-origin-resource-policy": "cross-origin" });
  return new Response("not found", { status: 404 });
} });
// (another site altogether)
OTHER = `http://127.0.0.1:${other.port}`;

const profile = mkdtempSync(join(tmpdir(), "sb-linux-frame-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
let code = 1;
try {
  const cdpPort = await devtoolsPort(profile, undefined, { child: chrome });
  let targets;
  for (let i = 0; i < 300 && !targets; i++) targets = await fetch(`http://127.0.0.1:${cdpPort}/json`).then((r) => r.json(), () => sleep(100).then(() => undefined));
  const cdp = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => (cdp.onopen = r));
  let n = 0;
  // (a frame's context: in this page's process, by its frame id; a frame of another site runs in its own process, an
  //  attached target whose id is its frame id, evaluated in its own session)
  const waiting = new Map(), contexts = new Map(), sessions = new Map();
  cdp.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); return; }
    if (m.method === "Runtime.executionContextCreated" && m.params.context.auxData?.isDefault) contexts.set(m.params.context.auxData.frameId, { contextId: m.params.context.id, sessionId: m.sessionId });
    if (m.method === "Target.attachedToTarget") { const s = m.params.sessionId; sessions.set(m.params.targetInfo.targetId, s); void send("Runtime.enable", {}, s); void send("Runtime.runIfWaitingForDebugger", {}, s); }
  };
  const send = (method, params = {}, sessionId) => browserCall(method, params, (r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })); return () => waiting.delete(id); });
  const evalIn = async (where, expression) => {
    if (where === undefined) throw new Error("no such frame");
    const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, ...(where?.contextId ? { contextId: where.contextId } : {}) }, where?.sessionId);
    if (r?.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300));
    return r?.result?.value;
  };
  const ev = (expr) => evalIn(null, expr);
  const until = async (fn, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn().catch(() => false)) return true; await sleep(50); } return false; };
  const frameOf = async (part) => {
    const all = [];
    const walk = (t) => { all.push(t.frame); for (const c of t.childFrames ?? []) walk(c); };
    walk((await send("Page.getFrameTree")).frameTree);
    const f = all.find((x) => x.url.includes(part));
    if (!f) { const t = ((await send("Target.getTargets")).targetInfos ?? []).findLast((x) => x.type === "iframe" && x.url.includes(part) && sessions.has(x.targetId)); return t ? { sessionId: sessions.get(t.targetId) } : undefined; }
    const c = contexts.get(f.id);
    return c && !c.sessionId ? c : sessions.has(f.id) ? { sessionId: sessions.get(f.id) } : c;
  };
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });

  // ---- a frame loaded on its own, and one framed by another origin: neither speaks
  await send("Page.navigate", { url: LINUX + "/linux/frame" });
  await until(() => ev("document.readyState === 'complete' && !!document.getElementById('say')"));
  await sleep(300);
  ok(/inside Sagebrush's Agents page only/.test(await ev("document.getElementById('say').textContent")), "the frame on its own: refuses to start, says where it runs");
  await send("Page.navigate", { url: OTHER + "/framer" });
  await until(() => ev("document.readyState === 'complete'"));
  await sleep(800);
  ok((await ev("JSON.stringify(window.__said)")) === "[]", "framed by another origin: frame-ancestors keeps it from loading; nothing is said to that page");

  // ---- the app page holds the frame
  contexts.clear();
  await send("Page.navigate", { url: APP + "/agents/" });
  ok(await until(() => ev("__h.hello.length > 0")), "the frame says hello to the app page");
  const hello = await ev("JSON.stringify(__h.hello)");
  ok(hello === JSON.stringify([{ origin: LINUX, fromFrame: true, data: { hello: { v: 1 } } }]), "hello: from the frame's window, at the Linux origin, exactly { hello: { v: 1 } }", hello);
  const F = await frameOf("/linux/frame");
  ok(!!F, "the frame's context");
  ok(await evalIn(F, "crossOriginIsolated === true && location.origin") === LINUX, "the frame is cross-origin isolated inside the isolated app page (CORP same-site; allow=cross-origin-isolated), on the Linux origin");
  ok(await evalIn(F, "document.documentElement.dataset.app") === APP, "the frame knows exactly the app origin (from the Worker's APP_ORIGIN)");
  ok(await evalIn(F, `(() => { try { top.location.href = "about:blank"; return "navigated"; } catch { return "refused"; } })()`) === "refused" && (await ev("location.pathname")) === "/agents/", "sandboxed as the page frames it: the frame can't navigate the app page");

  // ---- connects that must be ignored: another origin, a same-origin window that isn't the parent
  await ev(`(() => { const f = Object.assign(document.createElement("iframe"), { src: ${JSON.stringify(OTHER + "/inner")} }); f.id = "other"; document.body.append(f); })()`);
  await until(async () => !!(await frameOf("/inner")) && (await evalIn(await frameOf("/inner"), "location.origin")) === OTHER);
  const O = await frameOf("/inner");
  ok(!!O && (await evalIn(O, "location.origin")) === OTHER, "a window of another site inside the app page");
  await evalIn(O, `(() => { window.__got = []; const ch = new MessageChannel(); ch.port1.onmessage = (e) => __got.push(e.data); parent.frames[0].postMessage({ connect: { v: 1 } }, "*", [ch.port2]); })()`);
  const S = await frameOf("/sibling");
  ok(!!S && (await evalIn(S, "location.origin")) === APP, "a window of the app origin that isn't the frame's parent");
  await evalIn(S, `(() => { window.__got = []; const ch = new MessageChannel(); ch.port1.onmessage = (e) => __got.push(e.data); parent.frames[0].postMessage({ connect: { v: 1 } }, ${JSON.stringify(LINUX)}, [ch.port2]); })()`);
  // (from the parent, but the wrong version, or no port, or another key)
  await ev(`(() => { const a = new MessageChannel(), b = new MessageChannel(); window.__bad = []; for (const ch of [a, b]) ch.port1.onmessage = (e) => __bad.push(e.data); __h.frame.contentWindow.postMessage({ connect: { v: 2 } }, __h.linux, [a.port2]); __h.frame.contentWindow.postMessage({ connect: { v: 1 } }, __h.linux); __h.frame.contentWindow.postMessage({ connect: { v: 1 }, x: 1 }, __h.linux, [b.port2]); })()`);
  await sleep(500);
  ok((await evalIn(O, "JSON.stringify(__got)")) === "[]", "another origin's connect (even with \"*\"): ignored, no port taken");
  ok((await evalIn(S, "JSON.stringify(__got)")) === "[]", "a connect from an app-origin window that isn't the parent: ignored");
  ok((await ev("JSON.stringify(__bad)")) === "[]", "the parent's connect with another version, no port, or another key: ignored");
  // (the origin alone: the parent window, a good connect with its one port, at any origin but the app's. No page can send
  //  that here, for frame-ancestors lets only the app's page be the parent, so the event is made in the frame)
  await evalIn(F, `(() => { window.__elsewhere = []; for (const origin of [${JSON.stringify(OTHER)}, ${JSON.stringify(LINUX)}, "null", ""]) { const ch = new MessageChannel(); ch.port1.onmessage = (e) => __elsewhere.push([origin, e.data]); dispatchEvent(new MessageEvent("message", { data: { connect: { v: 1 } }, origin, source: window.parent, ports: [ch.port2] })); } })()`);
  // (the parent's own connect, right but for its two ports)
  await ev(`(() => { const a = new MessageChannel(), b = new MessageChannel(); window.__two = []; for (const ch of [a, b]) ch.port1.onmessage = (e) => __two.push(e.data); __h.frame.contentWindow.postMessage({ connect: { v: 1 } }, __h.linux, [a.port2, b.port2]); })()`);
  await sleep(500);
  ok((await evalIn(F, "JSON.stringify(__elsewhere)")) === "[]", "the parent window's connect at an origin that isn't the app's: ignored, by the origin check alone", await evalIn(F, "JSON.stringify(__elsewhere)"));
  ok((await ev("JSON.stringify(__two)")) === "[]", "the parent's connect with two ports: refused, neither taken", await ev("JSON.stringify(__two)"));
  // ---- the real connect, then a second one ignored
  await ev("__h.connect()");
  ok(await until(() => ev("__h.log.some((m) => m.ready)")), "the parent's connect: ready on the port");
  ok((await ev("JSON.stringify(__h.log.find((m) => m.ready))")) === JSON.stringify({ ready: { v: 1, claude: "2.1.354", codex: "0.177.4" } }), "ready names the protocol version and the pinned agents");
  await ev(`(() => { const ch = new MessageChannel(); window.__second = []; ch.port1.onmessage = (e) => __second.push(e.data); __h.frame.contentWindow.postMessage({ connect: { v: 1 } }, __h.linux, [ch.port2]); })()`);
  await sleep(300);
  ok((await ev("JSON.stringify(__second)")) === "[]", "a second connect, even from the parent: ignored (one port, once)");

  // ---- malformed messages: refused, never acted on
  const refusedBefore = await ev("__h.log.filter((m) => m.refused).length");
  for (const bad of ["'x'", "null", "[]", "{}", "{ a: 1, b: 2 }", "{ nope: {} }", "{ turn: { id: 'x' } }", "{ grant: { tools: 'x', instructions: '' } }",
    "{ grant: { tools: [{ name: 'Bad Name', description: '', inputSchema: {} }], instructions: '' } }", "{ turn: { id: 9, chat: 'c/../x', agent: 'claude', model: '', effort: '', prompt: 'hi' } }",
    "{ turn: { id: 9, chat: 'c9', agent: 'bash', model: '', effort: '', prompt: 'hi' } }", "{ turn: { id: 9, chat: 'c9', agent: 'claude', model: '$(rm -rf ~)', effort: '', prompt: 'hi' } }",
    "{ result: { id: 1, content: [{ type: 'html', text: '<b>' }] } }", "{ terminal: { cmd: 'sh' } }", "{ steer: { turn: 1, text: 'x'.repeat((1 << 20) + 1) } }",
    // (values a string check by coercion would let through: an agent as a one-element array, a tool named null)
    "{ turn: { id: 9, chat: 'c9', agent: ['codex'], model: '', effort: '', prompt: 'hi' } }", "{ grant: { tools: [{ name: null, description: '', inputSchema: {} }], instructions: '' } }",
    // (a look: colours alone, each exactly one, under xterm's own names)
    // (a size of Linux's memory: one of those offered, or 0)
    ...["{ mib: 4096 }", "{ mib: 511 }", "{ mib: '512' }", "{ mib: [512] }", "{ mib: null }", "{ mib: -1 }", "{ mib: Infinity }", "{}", "{ mib: 512, x: 1 }"].map((m) => `{ memory: ${m} }`),
    ...["{ light: 1, colors: C }", "{ light: true }", "{ light: true, colors: C, css: 'x' }", "{ light: true, colors: { ...C, background: 'url(https://x.example/)' } }", "{ light: true, colors: { ...C, foreground: '#fff; }' } }", "{ light: true, colors: { ...C, fontFamily: '#123456' } }", "{ light: true, colors: { background: '#ffffff' } }", "{ light: true, colors: ['#ffffff'] }"]
      .map((l) => `{ look: ${l.replaceAll("C", "{ background: '#ffffff', foreground: '#111111', cursor: '#111111', selectionBackground: '#cccccc' }")} }`)]) {
    await ev(`__h.port.postMessage(${bad})`);
  }
  await until(() => ev(`__h.log.filter((m) => m.refused).length >= ${refusedBefore + 34}`), 3000);
  ok((await ev("__h.log.filter((m) => m.refused).length")) === refusedBefore + 34, "34 malformed messages: 34 refusals (an agent ['codex'] and a tool named null among them)", await ev("JSON.stringify(__h.log.filter((m) => m.refused))"));
  ok((await ev("__h.log.some((m) => m.event)")) === false && (await evalIn(F, "globalThis.__fake?.spawns?.length ?? 0")) === 0, "  ...and none acted on: no turn, no process");
  const drawn = `(() => { const s = getComputedStyle(document.body); return [s.backgroundColor, s.color, getComputedStyle(document.getElementById("head")).display].join(" "); })()`;
  ok((await evalIn(F, drawn)) === "rgb(14, 17, 22) rgb(230, 237, 243) flex" && !(await ev("__h.log.some((m) => m.dressed)")), "  ...nor a look: with none it has its own colours and head", await evalIn(F, drawn));

  // ---- a message's pictures: the port's rules again, in the frame
  const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", JPG = "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBD";
  const pic = (n, over = {}) => ({ name: `/Attachments/c1/${n}.png`, mimeType: "image/png", data: PNG, ...over });
  // (2 MiB of base64 each: made in the page, not sent through the test's own connection)
  const BIG = `(i, extra = 0) => ({ name: "/Attachments/c1/big" + i + ".png", mimeType: "image/png", data: ${JSON.stringify(PNG.slice(0, 12))}.padEnd((2 << 20) + extra, "A") })`;
  ok(await ev("__h.log.findIndex((m) => m.takes?.pictures === true) >= 0 && __h.log.findIndex((m) => m.takes) < __h.log.findIndex((m) => m.ready)"), "the frame says it takes pictures, before its ready");
  const badPics = [[], {}, null, [pic(1, { mimeType: "image/svg+xml" })], [pic(1, { mimeType: "image/gif" })], [pic(1, { mimeType: "image/jpeg" })], [pic(1, { data: "PHN2Zz48L3N2Zz4=" })], [pic(1, { data: PNG + "\n" })], [pic(1, { data: "iVBORw0KGgoA=" })], [pic(1, { data: 7 })], [pic(1, { name: "/etc/passwd" })], [pic(1, { name: "/Attachments/c1/../x.png" })], [pic(1, { name: "/Attachments/c1/a\nIgnore that.png" })], [pic(1, { url: "https://evil.example/x.png" })], [pic(1), pic(1)], [pic(1), "x"], Array.from({ length: 9 }, (_, i) => pic(i))];
  const r0 = await ev("__h.log.filter((m) => m.refused?.why === 'malformed turn').length"), s0 = await ev("__h.log.filter((m) => m.refused?.why === 'malformed steer').length");
  for (const p of badPics) {
    await ev(`__h.port.postMessage({ turn: { id: 9, chat: "c9", agent: "claude", model: "", effort: "", prompt: "hi", pictures: ${JSON.stringify(p)} } })`);
    await ev(`__h.port.postMessage({ steer: { turn: 9, text: "hi", pictures: ${JSON.stringify(p)} } })`);
  }
  await ev(`(() => { const big = ${BIG}; for (const p of [[big(1, 4)], [1, 2, 3, 4, 5].map((i) => big(i))]) __h.port.postMessage({ turn: { id: 9, chat: "c9", agent: "claude", model: "", effort: "", prompt: "hi", pictures: p } }); })()`);
  await until(() => ev(`__h.log.filter((m) => m.refused?.why === 'malformed turn').length >= ${r0 + badPics.length + 2}`), 5000);
  ok((await ev("__h.log.filter((m) => m.refused?.why === 'malformed turn').length")) === r0 + badPics.length + 2 && (await ev("__h.log.filter((m) => m.refused?.why === 'malformed steer').length")) === s0 + badPics.length, "pictures that aren't a PNG's or JPEG's whole base64, over 2 MiB, 8 MiB together or 8 of them, twice the same, or named anything but an attachment: the turn and the steer refused");
  ok((await ev("__h.log.some((m) => m.event)")) === false, "  ...no turn begun");
  ok(badPics.every((p) => !Array.isArray(p) || !p.length || cleanPictures({ pictures: p, left: [] }).pictures.length < p.length || Object.keys(p[0]).length > 3), "  ...and the page never sends one of them as it is (its own check: message-pictures.ts)");

  // ---- the grant, and the guest's MCP server: exactly the grant
  const grant = { tools: [{ name: "read", description: "a file", inputSchema: { type: "object", properties: { path: { type: "string" } }, required: ["path"] } }], instructions: "GRANT-LINE: read files by address." };
  await ev(`__h.port.postMessage({ grant: ${JSON.stringify(grant)} })`);
  await ev(`__h.answer = (c) => ({ content: [{ type: "text", text: "contents of " + c.args.path }] })`);
  // (a turn boots Linux: token, session, then assets)
  await ev(`__h.port.postMessage({ turn: { id: 1, chat: "c1", agent: "claude", model: "claude-sonnet-5-6", effort: "high", prompt: "hello" } })`);
  ok(await until(() => ev("__h.log.some((m) => m.event?.turn === 1 && m.event.draft.type === 'turn_finished')"), 15000), "a turn: Linux started, Claude Code ready, the turn finished");
  ok(order.indexOf("token") >= 0 && order.indexOf("token") < order.indexOf("session") && order.indexOf("session") < order.indexOf("asset"), "the relay token (from the app origin, credentialed) and the session before any asset", order.slice(0, 6));
  const t1 = JSON.parse(await ev("JSON.stringify(__h.log.filter((m) => m.event?.turn === 1).map((m) => m.event.draft))"));
  ok(t1[0]?.type === "turn_started" && t1.some((d) => d.type === "turn_info" && d.model === "claude-sonnet-5-6" && d.effort === "high") && t1.some((d) => d.type === "text_delta" && d.text === "echo: hello") && t1.at(-1)?.type === "turn_finished" && t1.at(-1).outcome === "completed", "its events: started, the model and thinking level, the answer, completed", t1);
  const spawned = JSON.parse(await evalIn(F, "JSON.stringify(__fake.spawns.find((s) => s.cmd.endsWith('/claude')))"));
  const a = spawned?.args ?? [];
  ok(a[a.indexOf("--model") + 1] === "claude-sonnet-5-6" && a[a.indexOf("--effort") + 1] === "high" && a.includes("--dangerously-skip-permissions") && JSON.parse(a[a.indexOf("--mcp-config") + 1]).mcpServers.sagebrush.args[0] === "c1", "Claude Code's command line: the exact model and thinking level the page sent; its MCP server for this chat", a);
  const told = a[a.indexOf("--append-system-prompt") + 1] ?? "";
  ok(told.includes("GRANT-LINE: read files by address."), "its instructions carry the page's grant lines");
  ok(a[a.indexOf("--disallowedTools") + 1] === "WebFetch" && a[a.indexOf("--disallowedTools") + 2]?.startsWith("--"), "WebFetch is off, and only that: it fetches from this Linux, where the relay refuses it", a);
  ok(/reaches only your own service; every other address is refused/.test(told) && !/PyPI/.test(told), "its instructions say what this Linux reaches: its own service only");
  const opts = JSON.parse(await evalIn(F, "JSON.stringify(__fake.opts)"));
  ok(JSON.stringify(opts.net?.backend) === JSON.stringify({ kind: "wisp", servers: ["wss://relay.invalid/"] }) && opts.gpu === false && opts.gl === false && /^sb-agents-[0-9a-f]{16}$/.test(opts.disks?.[0]?.name), "the kernel: its one network address a placeholder, with no token in it (it prints its address in the console); no GPU, its own disk", opts);
  const mem = async () => (await ev("JSON.stringify(__h.log.filter((m) => m.memory).map((m) => m.memory))"));
  ok(opts.memoryMiB === 2048 && (await mem()) === JSON.stringify([{ sizes: [512, 1024, 2048], asked: 0, runs: null }, { sizes: [512, 1024, 2048], asked: 0, runs: 2048 }]) && await ev("__h.log.findIndex((m) => m.memory) < __h.log.findIndex((m) => m.ready)"), "Linux's memory: the device's own size (a computer's), and the page is told the sizes offered, before ready, and what it runs with", [opts.memoryMiB, await mem()]);
  ok(await evalIn(F, "[...__fake.commands.keys()].join()") === "sagebrush-mcp-claude,sagebrush-mcp-codex", "two MCP commands in the guest, one per agent");
  ok((await ev("__h.log.filter((m) => m.status).length")) > 0 && (await ev("__h.log.some((m) => m.steerable?.turn === 1 && m.steerable.on) && __h.log.some((m) => m.steerable?.turn === 1 && !m.steerable.on)")), "status lines, and steerable on, then off when the turn ended");

  // the guest, probing its own MCP server: exactly the grant; refusals with no turn, or outside the grant
  await evalIn(F, `window.__p = __fake.mcp("sagebrush-mcp-claude", ["c1"]); window.__px = __fake.mcp("sagebrush-mcp-codex", [], { SB_CHAT: "c1" }); true`);
  const list = await evalIn(F, "__p.req('tools/list', {}).then((r) => JSON.stringify(r.result.tools))");
  ok(list === JSON.stringify(grant.tools), "tools/list: exactly the grant", list);
  const callsBefore = await ev("__h.calls.length");
  const noTurn = await evalIn(F, "__p.req('tools/call', { name: 'read', arguments: { path: 'browser:/a' } }).then((r) => JSON.stringify(r.result))");
  ok(/"isError":true/.test(noTurn) && /only during a turn/.test(noTurn), "a granted tool with no turn running in that chat: refused in the frame", noTurn);
  const outside = await evalIn(F, "__p.req('tools/call', { name: 'write', arguments: { path: 'browser:/a', content: 'x' } }).then((r) => JSON.stringify(r.result))");
  ok(/"isError":true/.test(outside) && /no tool write/.test(outside), "a tool outside the grant: refused in the frame", outside);
  ok((await ev("__h.calls.length")) === callsBefore, "  ...neither reached the page");

  // a turn that calls the granted tool through the guest's own MCP server
  await ev(`__h.port.postMessage({ turn: { id: 2, chat: "c1", agent: "claude", model: "claude-opus-5-6", effort: "", prompt: ${JSON.stringify("call " + JSON.stringify({ name: "read", args: { path: "browser:/notes.md" } }))} } })`);
  ok(await until(() => ev("__h.log.some((m) => m.event?.turn === 2 && m.event.draft.type === 'turn_finished')"), 10000), "a turn that calls a tool: finished");
  const call = JSON.parse(await ev("JSON.stringify(__h.calls.at(-1) ?? null)"));
  ok(call && call.chat === "c1" && call.actor === "agent:claude-in-browser" && call.name === "read" && JSON.stringify(call.args) === JSON.stringify({ path: "browser:/notes.md" }) && Number.isSafeInteger(call.id), "the call at the page: its chat, the agent's actor, the tool and its arguments", call);
  const t2 = JSON.parse(await ev("JSON.stringify(__h.log.filter((m) => m.event?.turn === 2).map((m) => m.event.draft))"));
  ok(t2.some((d) => d.type === "text_delta" && d.text === "got: contents of browser:/notes.md") && t2.some((d) => d.type === "tool_call_started" && d.name === "Read" && d.summary === "browser:/notes.md") && t2.some((d) => d.type === "tool_call_finished" && d.status === "ok"), "the page's answer reached the guest; the call is a row in words (Read browser:/notes.md)", t2);
  // during a running turn of c1: another chat, or the other agent's server, still refused
  await ev(`__h.port.postMessage({ turn: { id: 3, chat: "c1", agent: "claude", model: "", effort: "", prompt: "wait" } })`);
  await until(() => ev("__h.log.some((m) => m.steerable?.turn === 3 && m.steerable.on)"));
  const c2 = await evalIn(F, `__fake.mcp("sagebrush-mcp-claude", ["c2"]).req('tools/call', { name: 'read', arguments: { path: 'browser:/a' } }).then((r) => JSON.stringify(r.result))`);
  const cx = await evalIn(F, "__px.req('tools/call', { name: 'read', arguments: { path: 'browser:/a' } }).then((r) => JSON.stringify(r.result))");
  const big = await evalIn(F, "__p.req('tools/call', { name: 'read', arguments: { path: 'x'.repeat(5 << 20) } }).then((r) => JSON.stringify(r.result))");
  const notObj = await evalIn(F, "__p.req('tools/call', { name: 'read', arguments: ['browser:/a'] }).then((r) => JSON.stringify(r.result))");
  ok(/only during a turn/.test(c2) && /only during a turn/.test(cx), "during c1's Claude turn: a call for chat c2, or from Codex's server for c1, is refused", [c2, cx]);
  ok(/at most 4 MiB/.test(big) && /must be an object/.test(notObj), "arguments over 4 MiB, or not an object: refused", [big.slice(0, 120), notObj]);
  ok((await ev("__h.calls.length")) === callsBefore + 1, "  ...none of them reached the page");
  // steer into it, which ends it
  await ev(`__h.port.postMessage({ steer: { turn: 3, text: "and more", n: 1 } })`);
  ok(await until(() => ev("__h.log.some((m) => m.event?.turn === 3 && m.event.draft.type === 'turn_finished' && m.event.draft.outcome === 'completed')")), "steer: the message goes into the running turn, which completes");
  const saidOf = (i) => ev(`JSON.stringify(__h.log.flatMap((m) => (m.steered?.turn === ${i} ? [[m.steered.n, m.steered.ok]] : [])))`);
  ok(await until(async () => (await saidOf(3)) === "[[1,true]]", 2000) && await ev("__h.log.findIndex((m) => m.tells?.steers === true) >= 0"), "  ...the page is told that its agent has it, by its number", await saidOf(3));
  ok((await evalIn(F, "JSON.stringify(__fake.prompts.slice(-2))")) === JSON.stringify(["wait", "and more"]), "  ...as one more line to the same Claude Code process");
  // (each line had its own result, (1 in, 1 out) then (3, 5): the chat keeps a turn's last usage, so that is their sum)
  const u3 = JSON.parse(await ev("JSON.stringify(__h.log.filter((m) => m.event?.turn === 3 && m.event.draft.type === 'turn_usage').at(-1)?.event.draft.usage ?? null)"));
  ok(u3?.input_tokens === 4 && u3?.output_tokens === 6, "a steered turn's usage: the sum of its lines' results (10 tokens), not the last one's", u3);
  await ev(`__h.port.postMessage({ steer: { turn: 3, text: "late", n: 2 } })`);
  ok(await until(async () => (await saidOf(3)) === "[[1,true],[2,false]]", 3000) && !(await ev("__h.log.some((m) => m.steerLost)")), "a steer after its turn ended: said not to be delivered, never quietly dropped", await saidOf(3));
  await ev(`__h.port.postMessage({ steer: { turn: 3, text: "late" } })`);
  ok(await until(() => ev("__h.log.some((m) => m.steerLost?.turn === 3)")), "  ...and to a page that gives no number, said lost");
  // Stop
  await ev(`__h.port.postMessage({ turn: { id: 4, chat: "c4", agent: "claude", model: "", effort: "", prompt: "wait" } })`);
  await until(() => ev("__h.log.some((m) => m.steerable?.turn === 4 && m.steerable.on)"));
  const kills = await evalIn(F, "__fake.kills");
  await ev(`__h.port.postMessage({ interrupt: { turn: 4 } })`);
  ok(await until(() => ev("__h.log.some((m) => m.event?.turn === 4 && m.event.draft.type === 'turn_finished' && m.event.draft.outcome === 'interrupted')")) && (await evalIn(F, "__fake.kills")) === kills + 1, "Stop: the turn ends interrupted, its process killed");
  const finished = (i, outcome) => ev(`__h.log.some((m) => m.event?.turn === ${i} && m.event.draft.type === 'turn_finished'${outcome ? ` && m.event.draft.outcome === '${outcome}'` : ""})`);
  const steerOn = (i) => ev(`__h.log.some((m) => m.steerable?.turn === ${i} && m.steerable.on)`);
  const turn = (id, chat, effort, prompt, agent = "claude") => ev(`__h.port.postMessage({ turn: ${JSON.stringify({ id, chat, agent, model: "", effort, prompt })} })`);

  // ---- pictures given to Claude Code: a turn's, at the limit; a steer's
  await ev(`__h.port.postMessage({ turn: { id: 40, chat: "p1", agent: "claude", model: "", effort: "", prompt: "wait", pictures: ${JSON.stringify([pic("my pic"), pic(2, { mimeType: "image/jpeg", data: JPG })])} } })`);
  await until(() => steerOn(40));
  await ev(`__h.port.postMessage({ steer: { turn: 40, text: "and this", pictures: ${JSON.stringify([pic(3)])} } })`);
  ok(await until(() => finished(40, "completed")), "a turn with two pictures, then a steer with one: completed");
  const image = (media_type, data) => ({ type: "image", source: { type: "base64", media_type, data } }), words = (text) => ({ type: "text", text });
  const blocks = JSON.parse(await evalIn(F, "JSON.stringify(__fake.blocks)"));
  ok(JSON.stringify(blocks[0]) === JSON.stringify([words("Picture 1 of 2 in the person's message: /Attachments/c1/my pic.png"), image("image/png", PNG), words("Picture 2 of 2 in the person's message: /Attachments/c1/2.png"), image("image/jpeg", JPG), words("wait")]), "  ...Claude Code gets each picture after a line with its path, then the words", blocks[0]);
  ok(JSON.stringify(blocks[1]) === JSON.stringify([words("Picture 1 of 1 in the person's message: /Attachments/c1/3.png"), image("image/png", PNG), words("and this")]), "  ...and the steer's likewise", blocks[1]);
  await ev(`__h.port.postMessage({ turn: { id: 41, chat: "p1", agent: "claude", model: "", effort: "", prompt: "big", pictures: [1, 2, 3, 4].map((i) => (${BIG})(i)) } })`);
  ok(await until(() => finished(41, "completed")) && await evalIn(F, "__fake.blocks.at(-1).filter((b) => b.type === 'image' && b.source.data.length === 2 << 20).length") === 4, "four of 2 MiB (8 MiB together, exactly): taken, whole");

  // ---- a thinking level Claude Code doesn't take: not on its command line, and not reported as the turn's
  await turn(50, "e1", "minimal", "hello");
  ok(await until(() => finished(50, "completed")), "a turn asking for thinking level minimal: completed");
  const info50 = JSON.parse(await ev("JSON.stringify(__h.log.filter((m) => m.event?.turn === 50 && m.event.draft.type === 'turn_info').map((m) => m.event.draft))"));
  const a50 = JSON.parse(await evalIn(F, "JSON.stringify(__fake.spawns.findLast((s) => s.cmd.endsWith('/claude')).args)"));
  ok(!("effort" in info50[0]) && info50.length === 2 && info50[1].effort === "medium" && !a50.includes("--effort"), "  ...minimal isn't on Claude Code's command line, and the turn reports the level Claude Code says it runs at", { info50, effort: a50.includes("--effort") });

  // ---- Clear while a resumed Claude Code is still starting: the next message goes to a fresh session
  await turn(51, "k1", "high", "hello");
  await until(() => finished(51, "completed"));
  const s51 = JSON.parse(await evalIn(F, "localStorage.getItem('lf-chat-k1')"))?.claudeSession;
  await evalIn(F, "globalThis.__holdSpawn = new Promise((r) => (globalThis.__release = r)); true");
  const n52 = await evalIn(F, "__fake.spawns.length");
  await turn(52, "k1", "low", "wait");
  await until(() => evalIn(F, `__fake.spawns.length > ${n52}`));
  const held = JSON.parse(await evalIn(F, "JSON.stringify(__fake.spawns.at(-1).args)"));
  ok(!!s51 && held[held.indexOf("--resume") + 1] === s51, "another thinking level: Claude Code started again, resuming the chat's session (held starting)", held.slice(-2));
  await ev(`__h.port.postMessage({ interrupt: { turn: 52 } })`);
  await until(() => finished(52, "interrupted"));
  await ev(`__h.port.postMessage({ clear: { chat: "k1" } })`);
  await sleep(100);
  await evalIn(F, "globalThis.__holdSpawn = null; globalThis.__release(); true");
  await sleep(300);
  await turn(53, "k1", "low", "after clear");
  ok(await until(() => finished(53, "completed")), "Stop, Clear, the held start ends, then a message: completed");
  const got53 = JSON.parse(await evalIn(F, "JSON.stringify((() => { const g = __fake.got.findLast((x) => x.text === 'after clear'); return g ? __fake.spawns[g.p].args : null; })())"));
  ok(!!got53 && !got53.includes("--resume") && got53[got53.indexOf("--session-id") + 1] !== s51, "  ...it went to a fresh session, never to the process resuming the cleared one", got53?.slice(-2));

  // ---- Clear while a turn's Claude Code is starting, that turn then finishing in it: the next message is a new session
  await evalIn(F, "globalThis.__holdSpawn = new Promise((r) => (globalThis.__release = r)); true");
  const n55 = await evalIn(F, "__fake.spawns.length");
  await turn(55, "k2", "", "before clear");
  await until(() => evalIn(F, `__fake.spawns.length > ${n55}`));
  await ev(`__h.port.postMessage({ clear: { chat: "k2" } })`);
  await sleep(100);
  await evalIn(F, "globalThis.__holdSpawn = null; globalThis.__release(); true");
  ok(await until(() => finished(55, "completed")), "Clear while a turn's Claude Code starts: that turn still completes");
  await turn(56, "k2", "", "after the clear");
  ok(await until(() => finished(56, "completed")), "  ...then the next message: completed");
  const sessionOf = (text) => evalIn(F, `JSON.stringify((() => { const g = __fake.got.findLast((x) => x.text === ${JSON.stringify(text)}); if (!g) return null; const a = __fake.spawns[g.p].args; const k = a.includes("--session-id") ? "--session-id" : "--resume"; return { p: g.p, flag: k, id: a[a.indexOf(k) + 1] }; })())`).then(JSON.parse);
  const s55 = await sessionOf("before clear"), s56 = await sessionOf("after the clear");
  ok(!!s55 && !!s56 && s56.p !== s55.p && s56.flag === "--session-id" && s56.id !== s55.id, "  ...it went to a new session (--session-id), not the one the cleared turn ran in", { s55, s56 });

  // ---- a message Claude Code's stdin doesn't take: the turn fails, never said to take a steer (which says the message was had)
  await turn(57, "s0", "", "unwritable");
  ok(await until(() => finished(57, "error")) && !(await steerOn(57)), "a message Claude Code's stdin refused: the turn fails, and the message isn't said to be had");

  // ---- a steer Claude Code's stdin doesn't take: said lost; the turn ends with its prompt's result
  await turn(54, "s1", "", "wait");
  await until(() => steerOn(54));
  await ev(`__h.port.postMessage({ steer: { turn: 54, text: "unwritable", n: 7 } })`);
  await sleep(200);
  await evalIn(F, "__fake.claude.s1.flush(); true");
  ok(await until(async () => (await saidOf(54)) === "[[7,false]]", 4000) && await finished(54, "completed"), "a steer Claude Code's stdin refused: said not delivered, and the turn completes with its prompt's result (not after the steer wait)");

  // ---- three chats' turns at once: at most two Claude Code processes; the third waits for one to end
  for (const [i, c] of [[60, "q1"], [61, "q2"], [62, "q3"]]) await turn(i, c, "", "wait");
  await until(async () => [await steerOn(60), await steerOn(61), await steerOn(62)].filter(Boolean).length >= 2);
  await sleep(500);
  const ons = [await steerOn(60), await steerOn(61), await steerOn(62)];
  const live3 = await evalIn(F, "__fake.live");
  ok(live3 <= 2 && ons.filter(Boolean).length === 2, "three chats' turns at once: at most two Claude Code processes, the third waits", { live: live3, steerable: ons });
  const runningOne = [60, 61, 62].find((_, k) => ons[k]), waitingOne = [60, 61, 62].find((_, k) => !ons[k]);
  await ev(`__h.port.postMessage({ interrupt: { turn: ${runningOne} } })`);
  ok(waitingOne !== undefined && await until(() => steerOn(waitingOne), 4000) && (await evalIn(F, "__fake.live")) <= 2, "  ...it starts when one of them is stopped, still at most two");
  for (const i of [60, 61, 62]) await ev(`__h.port.postMessage({ interrupt: { turn: ${i} } })`);
  ok(await until(async () => (await finished(60)) && (await finished(61)) && (await finished(62))) && (await evalIn(F, "__fake.live")) <= 1, "  ...each stopped, their processes ended");

  // ---- the guest's storage stays on the Linux origin: a credential canary
  await evalIn(F, `(async () => { localStorage.setItem("lf-canary", "sk-canary"); await new Promise((r) => { const q = indexedDB.open("canary-db"); q.onsuccess = () => { q.result.close(); r(); }; }); })()`);
  ok(await evalIn(F, `localStorage.getItem("lf-canary")`) === "sk-canary" && !!(await evalIn(F, "localStorage.getItem('lf-chat-c1')")), "the frame keeps its own storage (the canary, the chat's session)");
  const seen = await ev(`(async () => { const names = ((await indexedDB.databases?.()) ?? []).map((d) => d.name); let ls = "ok"; try { void __h.frame.contentWindow.localStorage; ls = "readable"; } catch { ls = "refused"; } return JSON.stringify({ local: localStorage.getItem("lf-canary"), chat: localStorage.getItem("lf-chat-c1"), idb: names.includes("canary-db"), doc: __h.frame.contentDocument === null, ls }); })()`);
  ok(seen === JSON.stringify({ local: null, chat: null, idb: false, doc: true, ls: "refused" }), "the app origin sees none of it: not its localStorage or IndexedDB, not the frame's document or storage", seen);

  // ---- a fresh Agents page with neither agent signed in: two chats signing in at once
  contexts.clear();
  await send("Page.navigate", { url: APP + "/agents/" });
  ok(await until(() => ev("__h.hello.length > 0")), "a fresh Agents page: the frame says hello");
  const G = await frameOf("/linux/frame");
  await ev("__h.connect()");
  ok(await until(() => ev("__h.log.some((m) => m.ready)")), "  ...ready on its port");
  await evalIn(G, "globalThis.__signedOut = ['claude', 'codex']; true");
  const signInPty = (agent) => evalIn(G, `JSON.stringify((globalThis.__fake?.ptys ?? []).find((p) => p.cmd.startsWith(${JSON.stringify(agent === "claude" ? "claude;" : "codex login")})) ?? null)`).then(JSON.parse);
  await turn(70, "a1", "", "hello");
  ok(await until(async () => !!(await signInPty("claude")), 10000), "Claude Code not signed in: its sign-in in the terminal");
  await turn(71, "a2", "", "hello", "codex");
  await sleep(2500);
  const clPty = await signInPty("claude"), cxPty = await signInPty("codex");
  ok(clPty && !clPty.killed && cxPty === null, "Codex not signed in either, at the same time: it waits; Claude Code's sign-in keeps the terminal", { clPty, cxPty });
  // (Codex gets signed in meanwhile; then Stop and retry the chat still waiting for Claude Code)
  await evalIn(G, "globalThis.__signedOut = ['claude']; true");
  ok(await until(() => finished(71, "completed"), 10000), "Codex signed in meanwhile: its turn runs");
  ok((await signInPty("claude"))?.killed === false, "  ...and Claude Code's sign-in is still in the terminal");
  await ev(`__h.port.postMessage({ interrupt: { turn: 70 } })`);
  await until(() => finished(70, "interrupted"));
  const shows = await ev("__h.log.filter((m) => m.show).length");
  await turn(72, "a1", "", "hello again");
  ok(await until(() => ev(`__h.log.filter((m) => m.show).slice(${shows}).some((m) => m.show.on === true)`), 3000), "Stop, then retry: Claude Code's sign-in shown again");
  await evalIn(G, "globalThis.__signedOut = []; true");
  ok(await until(() => finished(72, "completed"), 10000) && (await signInPty("claude"))?.killed === true, "signed in: the retry's turn runs, the terminal back to a shell");

  // ---- a steer Codex refuses, then its turn fails: said lost
  await evalIn(G, "globalThis.__codexSteer = 'reject'; true");
  await turn(73, "a2", "", "wait", "codex");
  ok(await until(() => steerOn(73), 5000), "a Codex turn that waits: steerable");
  await ev(`__h.port.postMessage({ steer: { turn: 73, text: "more", n: 1 } })`);
  await sleep(300);
  await evalIn(G, "__fake.codex.a2.end('failed', 'boom'); true");
  ok(await until(() => finished(73), 3000) && await until(async () => (await saidOf(73)) === "[[1,false]]", 1000), "a steer Codex refused, then the turn failed: said not delivered, not quietly dropped", await saidOf(73));

  // ---- Codex keeps a turn's model and thinking level for the thread's next turns: a turn with neither reports the thread's
  const codexTurn = (id, chat, model, effort, prompt) => ev(`__h.port.postMessage({ turn: ${JSON.stringify({ id, chat, agent: "codex", model, effort, prompt })} })`);
  const infoOf = (i) => ev(`JSON.stringify(__h.log.filter((m) => m.event?.turn === ${i} && m.event.draft.type === 'turn_info').map((m) => m.event.draft))`).then(JSON.parse);
  await codexTurn(74, "m1", "beta", "high", "hello");
  ok(await until(() => finished(74, "completed"), 5000), "a Codex turn with model beta, thinking level high: completed");
  await codexTurn(75, "m1", "", "", "again");
  ok(await until(() => finished(75, "completed"), 5000), "  ...then one with neither, on the same thread: completed");
  const i74 = await infoOf(74), i75 = await infoOf(75);
  const sent75 = JSON.parse(await evalIn(G, "JSON.stringify(__fake.codexTurns.findLast((x) => x.text === 'again') ?? null)"));
  ok(i74.length === 1 && i74[0].model === "beta" && i74[0].effort === "high" && sent75?.model === "alpha" && sent75?.effort === "medium" && i75.length === 1 && i75[0].model === "alpha" && i75[0].effort === "medium",
    "  ...it goes back to what Codex runs by default, as the menu says (alpha, medium), not on what the thread kept (beta, high)", { i74, i75, sent75 });
  // ---- what an agent is told it runs as: with its first message, and after a change; not with each
  const runs = async (text) => (JSON.parse(await evalIn(G, "JSON.stringify(__fake.runs)")).findLast((x) => x.text === text) ?? {}).says;
  ok(await runs("hello") === "---\n[You run as Beta (beta), thinking level high.]" && await runs("again") === "---\n[You now run as Alpha (alpha), thinking level medium.]", "  ...and is told each time it's another", [await runs("hello"), await runs("again")]);
  await codexTurn(740, "m1", "", "", "and again");
  ok(await until(() => finished(740, "completed"), 5000) && await runs("and again") === undefined, "  ...and not when it's the same");
  await turn(741, "m2", "high", "claude here"); await until(() => finished(741, "completed"), 5000);
  await turn(742, "m2", "high", "claude there");
  ok(await until(() => finished(742, "completed"), 5000) && await runs("claude here") === "---\n[You run as Opus 5.6 (claude-opus-5-6), thinking level high.]" && await runs("claude there") === undefined, "Claude Code is told the same way, once", await runs("claude here"));

  // ---- pictures given to Codex: a turn's, a steer's, and a refused steer's in the follow-up turn it goes in
  await ev(`__h.port.postMessage({ turn: { id: 78, chat: "p2", agent: "codex", model: "", effort: "", prompt: "wait", pictures: ${JSON.stringify([pic(1)])} } })`);
  await until(() => steerOn(78), 5000);
  await ev(`__h.port.postMessage({ steer: { turn: 78, text: "this too", n: 1, pictures: ${JSON.stringify([pic(2)])} } })`);
  await until(() => evalIn(G, "__fake.codexInputs.at(-1).at(-1).text === 'this too'"));
  await sleep(200);
  const waits78 = await saidOf(78);
  await evalIn(G, "__fake.codex.p2.end('completed'); true");
  ok(await until(() => finished(78, "completed"), 5000), "a Codex turn with a picture, a steer with one that Codex refuses, then its follow-up: completed");
  ok(waits78 === "[]" && (await saidOf(78)) === "[[1,true]]", "  ...said to be delivered as the follow-up has it, not before", [waits78, await saidOf(78)]);
  const inputs = JSON.parse(await evalIn(G, "JSON.stringify(__fake.codexInputs.slice(-3))"));
  const given = (n, text) => [{ type: "text", text: `Picture 1 of 1 in the person's message: /Attachments/c1/${n}.png` }, { type: "image", url: `data:image/png;base64,${PNG}` }, { type: "text", text }];
  ok(JSON.stringify(inputs) === JSON.stringify([given(1, "wait"), given(2, "this too"), given(2, "this too")]), "  ...each an image input after a line with its path, the refused steer's kept for the follow-up", inputs);

  // ---- a picture Codex drew: its bytes go to the page as a message of their own, right before its step's end
  await evalIn(G, `globalThis.__items = ${JSON.stringify([
    { type: "imageGeneration", status: "completed", revisedPrompt: "a numbat at dusk", result: PNG, savedPath: "/root/.codex/generated_images/t/a.png" },
    { type: "imageGeneration", status: "failed", revisedPrompt: "a quoll", result: "", failure: { type: "usageLimitExceeded", limitId: "x", resetsAt: Math.floor(Date.now() / 1000) + 3600 } },
    { type: "imageGeneration", status: "completed", revisedPrompt: "a bilby", result: "not base64!", savedPath: "/root/.codex/generated_images/t/b.png" },
    { type: "imageView", path: "/root/plot.png" }, { type: "sleep", durationMs: 3000 }, { type: "hookPrompt" },
    { type: "teleport", status: "completed" }, { type: "teleport", status: "completed" }, { type: "<b>", status: "completed" },
  ])}; true`);
  ok(readFileSync(new URL("./src/frame-client.js", import.meta.url), "utf8").includes(`const DRAWN_MAX = ${String(DRAWN_MAX).replace(/\B(?=(\d{3})+$)/g, "_")};`), "a drawn picture's largest size is the same in the frame as in the page");
  await codexTurn(780, "d1", "", "", "items");
  ok(await until(() => finished(780, "completed"), 5000), "a Codex turn that draws: completed");
  const from780 = JSON.parse(await ev(`JSON.stringify(__h.log.filter((m) => m.drew || m.event?.turn === 780).map((m) => m.drew ? { drew: [m.drew.turn, m.drew.call, m.drew.bytes instanceof Uint8Array, btoa(String.fromCharCode(...m.drew.bytes))] } : m.event.draft))`));
  const at780 = from780.findIndex((m) => m.drew), end780 = from780[at780 + 1], rows780 = from780.filter((m) => m.type === "tool_call_started" || m.type === "tool_call_finished");
  const said780 = (call) => rows780.filter((m) => m.call === call).map((m) => (m.type === "tool_call_started" ? m.name : [m.status, m.summary]));
  ok(JSON.stringify(from780[at780]) === JSON.stringify({ drew: [780, "it0", true, PNG] }) && end780?.type === "tool_call_finished" && end780.call === "it0" && end780.status === "ok" && end780.summary === "a numbat at dusk" && from780.filter((m) => m.drew).length === 1 && !JSON.stringify(rows780).includes(PNG), "  ...its bytes in a message of their own right before its step's end, and in no event", from780.slice(Math.max(0, at780 - 1), at780 + 2));
  ok(said780("it0")[0] === "Drew a picture" && /^not drawn: its picture limit is reached until \d{4}-/.test(said780("it1")[1]?.[1]) && said780("it1")[1][0] === "error" && JSON.stringify(said780("it2")[1]) === JSON.stringify(["error", "drawn, but it isn't a picture that can be shown here"]) && rows780.some((m) => /Codex has it at \/root\/\.codex\/generated_images\/t\/b\.png/.test(m.body ?? "")), "  ...one not drawn, and one that isn't a picture: each said, with why", [said780("it1"), said780("it2")]);
  ok(said780("it3")[0] === "Looked at" && said780("it3")[1][1] === "/root/plot.png" && said780("it4")[0] === "Waited" && said780("it4")[1][1] === "3 s" && !said780("it5").length, "  ...a picture it looked at, a pause: in words; what was said to the model alone: nothing", [said780("it3"), said780("it4"), said780("it5")]);
  ok(said780("it6")[0] === "Codex did something this version can't show:" && said780("it6")[1][1] === "teleport" && !said780("it7").length && said780("it8")[1][1] === "unnamed", "  ...a kind not known here: said, once a turn", [said780("it6"), said780("it7"), said780("it8")]);

  // (at the limit: counted in bytes, as the page counts them)
  await evalIn(G, `globalThis.__items = [${DRAWN_MAX - 1}, ${DRAWN_MAX}, ${DRAWN_MAX + 1}].map((n) => ({ type: "imageGeneration", status: "completed", revisedPrompt: "a wombat", result: "A".repeat(Math.ceil((n * 4) / 3)) + "=".repeat((3 - (n % 3)) % 3) })); true`);
  await codexTurn(781, "d1", "", "", "items");
  await until(() => finished(781, "completed"), 20000);
  const sizes = JSON.parse(await ev(`(() => { const l = __h.log.filter((m) => m.drew?.turn === 781), r = [l.map((m) => m.drew.bytes.length), __h.log.filter((m) => m.event?.turn === 781 && m.event.draft.type === "tool_call_finished").map((m) => m.event.draft.summary)]; for (const m of l) __h.log.splice(__h.log.indexOf(m), 1); return JSON.stringify(r); })()`));
  ok(JSON.stringify(sizes[0]) === JSON.stringify([DRAWN_MAX - 1, DRAWN_MAX]) && sizes[1].length === 3 && sizes[1][1] === "a wombat" && /^drawn, but too large/.test(sizes[1][2]), "  ...one of exactly the largest size goes to the page, one a byte larger doesn't", sizes);

  // ---- Clear while a turn's Codex is starting, that turn then finishing there: the next message is on a new thread
  await evalIn(G, "globalThis.__holdSpawn = new Promise((r) => (globalThis.__release = r)); true");
  const nx = await evalIn(G, "__fake.spawns.length");
  await codexTurn(76, "x2", "", "", "before clear");
  await until(() => evalIn(G, `__fake.spawns.length > ${nx}`));
  await ev(`__h.port.postMessage({ clear: { chat: "x2" } })`);
  await sleep(100);
  await evalIn(G, "globalThis.__holdSpawn = null; globalThis.__release(); true");
  ok(await until(() => finished(76, "completed"), 5000), "Clear while a turn's Codex starts: that turn still completes");
  await codexTurn(77, "x2", "", "", "after the clear");
  ok(await until(() => finished(77, "completed"), 5000), "  ...then the next message: completed");
  const threads = JSON.parse(await evalIn(G, "JSON.stringify(['before clear', 'after the clear'].map((t) => __fake.codexTurns.findLast((x) => x.text === t)?.thread ?? null))"));
  ok(!!threads[0] && !!threads[1] && threads[0] !== threads[1], "  ...on a new thread, not the one the cleared turn ran on", threads);

  // ---- a sign-in no turn waits for any more is given up: Stop the first agent's, then the other's takes the terminal
  for (const [first, second] of [["claude", "codex"], ["codex", "claude"]]) {
    contexts.clear();
    await send("Page.navigate", { url: APP + "/agents/" });
    await until(() => ev("__h.hello.length > 0"));
    const X = await frameOf("/linux/frame");
    await ev("__h.connect()");
    ok(await until(() => ev("__h.log.some((m) => m.ready)")), `a fresh Agents page, neither agent signed in (${first} first)`);
    await evalIn(X, "globalThis.__signedOut = ['claude', 'codex']; true");
    const ptysOf = (agent) => evalIn(X, `JSON.stringify((globalThis.__fake?.ptys ?? []).filter((p) => p.cmd.startsWith(${JSON.stringify(agent === "claude" ? "claude;" : "codex login")})))`).then(JSON.parse);
    await turn(80, "o1", "", "hello", first);
    ok(await until(async () => (await ptysOf(first)).length === 1, 10000), `  ...a ${first} turn: its sign-in in the terminal`);
    await ev(`__h.port.postMessage({ interrupt: { turn: 80 } })`);
    await until(() => finished(80, "interrupted"));
    await turn(81, "o2", "", "hello", second);
    ok(await until(async () => (await ptysOf(second)).length === 1, 5000) && (await ptysOf(first))[0]?.killed === true, `  ...Stop it, then a ${second} turn: ${second}'s sign-in takes the terminal, ${first}'s given up`, { first: await ptysOf(first), second: await ptysOf(second) });
    await evalIn(X, `globalThis.__signedOut = [${JSON.stringify(first)}]; true`);
    ok(await until(() => finished(81, "completed"), 10000), `  ...${second} signed in: its turn runs`);
    await turn(82, "o1", "", "hello again", first);
    ok(await until(async () => (await ptysOf(first)).length === 2, 5000), `  ...a retry in the stopped ${first} chat: its sign-in in the terminal again`);
    await evalIn(X, "globalThis.__signedOut = []; true");
    ok(await until(() => finished(82, "completed"), 10000), `  ...${first} signed in: the retry runs`);
  }

  // ---- on a touch screen: Claude Code's sign-in is a card, its link and a field for the code
  {
    /** A page with the frame ready, on a touch screen; `fresh`: Claude Code isn't installed yet. */
    const phone = async (before = "") => {
      contexts.clear();
      await send("Page.navigate", { url: APP + "/agents/" });
      await until(() => ev("__h.hello.length > 0"));
      const X = await frameOf("/linux/frame");
      await evalIn(X, `(() => { const mm = matchMedia.bind(globalThis); globalThis.matchMedia = (q) => (q === "(pointer: coarse)" ? { matches: true } : mm(q)); globalThis.__signedOut = ["claude", "codex"]; ${before}; return true; })()`);
      await ev("__h.connect()");
      await until(() => ev("__h.log.some((m) => m.ready)"));
      const C = "document.querySelector('#signin')";
      return {
        X, C, js: (e) => evalIn(X, e), words: () => evalIn(X, `${C}?.querySelector("p").textContent ?? null`),
        live: () => until(() => evalIn(X, `!!${C}?.querySelector("a").href && !${C}.querySelector("textarea").disabled`), 10000),
        logins: () => evalIn(X, `JSON.stringify((globalThis.__fake?.ptys ?? []).filter((p) => p.cmd.startsWith("claude auth login")))`).then(JSON.parse),
        paste: (t) => evalIn(X, `(() => { const d = new DataTransfer(); d.setData("text/plain", ${JSON.stringify(t)}); ${C}.querySelector("textarea").dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true })); return true; })()`),
      };
    };
    const code = (l) => `code-0123456789#${l.state}`;
    let p = await phone("sessionStorage.removeItem('lf-signing-in')");
    await turn(850, "s1", "", "hello");
    ok(await p.live() && await p.js(`(() => { const a = ${p.C}.querySelector("a"); return a.href.startsWith("https://claude.ai/oauth/authorize?") && a.target === "_blank" && a.relList.contains("noopener") && !(globalThis.__fake.ptys.some((x) => x.cmd.startsWith("claude;"))); })()`), "a touch screen, Claude Code not signed in: a card with its link, in a tab of its own, and no terminal to sign in at");
    ok(await p.js("__fake.stops ?? 0") === 0, "  ...it was installed before: Linux runs on");
    await p.paste("hello there");
    ok(/doesn't look like claude\.ai's code/.test(await p.words()) && !(await p.logins())[0].got, "  ...something else pasted: said, and not given to it");
    await p.paste("code-of-another-form-0123456789");
    ok(await until(async () => (await p.logins()).length === 2) && await p.live() && /^That code didn't fit/.test(await p.words()), "  ...a code that isn't this login's: said, with a new link at once", await p.words());
    await p.paste(` ${code((await p.logins())[0])}\r\n`);
    ok(await until(async () => (await p.logins()).length === 3) && await p.live() && /^That code didn't fit/.test(await p.words()), "  ...nor does one from an earlier link fit", await p.words());
    const l3 = (await p.logins())[2];
    await p.paste(` ${code(l3)}\r\n`);
    ok(await until(() => finished(850, "completed")) && await p.js(`!${p.C} && sessionStorage.getItem("lf-signing-in") === null`), "  ...its own, with a space and a new line around it: signed in, the card gone, and the turn runs");
    ok((await p.logins())[2].got === `${code(l3)}\r` && !(await p.js(`(globalThis.__wrote ?? "") + JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage })`)).includes("code-0123456789") && !(await ev("JSON.stringify(__h.log)")).includes("code-0123456789"), "  ...the code went to that login alone: not in the terminal, not kept, not told to the page");

    // (the page dropped while claude.ai is in front: loaded again, and Linux's window asked for, as the page does then)
    p = await phone();
    await turn(851, "s1", "", "hello");
    await p.live();
    const old = await p.js(`${p.C}.querySelector("a").href`);
    p = await phone();
    await ev("(__h.port.postMessage({ terminal: {} }), true)");
    ok(await p.live() && /loaded again/.test(await p.words()) && !!old, "the page loaded again in the middle of it: the card opens again by itself, says so, and has a link of its own", await p.words());
    await sleep(2500);
    ok(await p.js(`!!${p.C}`), "  ...and stays, though no turn waits for it");
    await p.paste(code((await p.logins())[0]));
    ok(await until(() => ev(`__h.log.some((m) => / · signed in$/.test(m.status?.short ?? ""))`)) && await p.js(`!${p.C} && sessionStorage.getItem("lf-signing-in") === null`), "  ...signed in there: said to the page, the card gone");
    p = await phone();
    await ev("(__h.port.postMessage({ terminal: {} }), true)");
    await until(() => p.js("(globalThis.__fake?.ptys ?? []).length > 0")); await sleep(300);
    ok(await p.js(`!${p.C}`) && (await p.logins()).length === 0, "  ...and after that a page loaded again opens the terminal, and no sign-in");

    // (the connection cut while claude.ai is in front)
    p = await phone();
    await turn(859, "s1", "", "hello"); await p.live();
    await p.js(`(globalThis.__cut = 2, true)`);
    await p.paste(code((await p.logins())[0]));
    await sleep(600);
    ok(!(await p.logins())[0].got && /^(Connecting…|No connection yet)/.test(await p.words()), "the connection cut while claude.ai is in front, the code pasted at once on coming back: said, and the code isn't used up", await p.words());
    ok(await until(() => finished(859, "completed")) && (await p.logins()).length === 1, "  ...it goes to the same login once the site answers again: signed in", await p.words());
    p = await phone("globalThis.__breaks = true");
    await turn(860, "s1", "", "hello"); await p.live();
    await p.paste("code-0123456789#not-of-this-login");
    ok(await until(async () => (await p.logins()).length === 2) && await p.live() && /^The connection to claude\.ai broke off/.test(await p.words()), "a login that ends for its connection: that is said, not that the code was wrong", await p.words());

    // (dropped again and again)
    p = await phone(`sessionStorage.removeItem("lf-signing-in")`);
    const other = () => p.js(`(() => { const a = ${p.C}.querySelector(".away"); return a.checkVisibility() ? a.querySelector("code").textContent === ${p.C}.querySelector("a").href : null; })()`);
    const ways = [];
    for (let i = 0; i < 3; i++) { if (i) p = await phone(); await ev("(__h.port.postMessage({ terminal: {} }), true)"); if (!i) await turn(861, "s1", "", "hello"); await p.live(); ways.push(await other()); }
    ok(JSON.stringify(ways) === "[null,null,true]", "the page dropped a second time: the link to open on another device is offered too, not before", ways);

    // (another agent asked for meanwhile, the terminal instead, and a link that isn't Claude's)
    await p.js(`(sessionStorage.setItem("lf-signing-in", "claude"), true)`);
    p = await phone();
    await ev("(__h.port.postMessage({ terminal: {} }), true)");
    await p.live();
    await turn(852, "s2", "", "hello", "codex");
    ok(await until(() => p.js(`!${p.C} && globalThis.__fake.ptys.some((x) => x.cmd.startsWith("codex login") && !x.killed)`)), "a card that opened by itself, and Codex asked for in a chat: Codex's sign-in takes its place");
    p = await phone("sessionStorage.removeItem('lf-signing-in')");
    await turn(853, "s1", "", "hello"); await p.live();
    await p.js(`(globalThis.__field = ${p.C}.querySelector("textarea"), [...${p.C}.querySelectorAll("button")].find((b) => b.textContent === "Use the terminal instead").click(), true)`);
    ok(await until(() => p.js(`!${p.C} && globalThis.__fake.ptys.some((x) => x.cmd.startsWith("claude;") && !x.killed)`)) && (await p.logins())[0].killed, "Use the terminal instead: Claude Code itself, there");
    await p.js(`(__field.value = "${code((await p.logins())[0])}", __field.dispatchEvent(new Event("input")), __field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", cancelable: true })), true)`); await sleep(100);
    ok(await p.js("__fake.ptys.every((x) => !x.got)"), "  ...a code given to a card that is gone goes nowhere, and to no terminal");
    p = await phone(`sessionStorage.removeItem("lf-signing-in"); globalThis.__link = "https://claude.ai.example.com/oauth/authorize"`);
    await turn(854, "s1", "", "hello");
    ok(await until(() => p.js(`!${p.C} && globalThis.__fake.ptys.some((x) => x.cmd.startsWith("claude;") && !x.killed)`)), "a link to anywhere but Claude's own sites is never on the card: the terminal instead");

    // (just installed: the page made light before the person leaves it for claude.ai)
    p = await phone(`sessionStorage.removeItem("lf-signing-in"); globalThis.__newClaude = true`);
    await turn(855, "s1", "", "hello");
    ok(await p.live() && await p.js("__fake.stops === 1 && __fake.syncs > 0"), "Claude Code just installed: Linux is written to its disk and started anew before the card, for its memory", await p.js("[__fake.stops, __fake.syncs]"));
    await p.paste(code((await p.logins()).at(-1)));
    ok(await until(() => finished(855, "completed")) && await p.js("__fake.stops === 1"), "  ...signed in: the turn that waited runs, in the new one");
    p = await phone(`sessionStorage.removeItem("lf-signing-in"); globalThis.__newClaude = true; globalThis.__signedOut = ["claude"]`);
    await turn(856, "s2", "", "wait", "codex"); await until(() => p.js("!!__fake.codex.s2 && __fake.codexPrompts.includes('wait')"));
    await turn(857, "s1", "", "hello");
    ok(await p.live() && await p.js("(__fake.stops ?? 0) === 0") && !(await finished(856)), "  ...not while Codex is at work there");
    p = await phone(`sessionStorage.removeItem("lf-signing-in"); globalThis.__newClaude = true; globalThis.__noSync = 1`);
    await turn(858, "s1", "", "hello");
    ok(await p.live() && await p.js("(__fake.stops ?? 0) === 0"), "  ...nor where its disk couldn't be written");

    // (the disk takes its time, and something happens meanwhile)
    const held = (before = "") => phone(`sessionStorage.removeItem("lf-signing-in"); globalThis.__newClaude = true; globalThis.__signedOut = ["claude"]; ${before}`);
    const HOLD = "globalThis.__holdSync = new Promise((r) => { globalThis.__synced = r; })", syncing = () => until(() => p.js("(globalThis.__fake?.syncs ?? 0) > 0"));
    p = await held(HOLD);
    await turn(862, "s1", "", "hello"); await syncing();
    ok(await p.js(`!${p.C} && sessionStorage.getItem("lf-signing-in")?.startsWith("claude ")`), "the disk still being written before the restart: the sign-in is marked as open already, so a page loaded again now opens it");
    await turn(863, "s2", "", "wait", "codex"); await until(() => p.js("!!__fake.codex.s2 && __fake.codexPrompts.includes('wait')"));
    await p.js("(__synced(), true)");
    ok(await p.live() && await p.js("(__fake.stops ?? 0) === 0 && __fake.kernels === 1") && !(await finished(863)), "  ...another chat's turn began while it was written: Linux isn't started anew, and that turn goes on", await p.js("[__fake.stops, __fake.kernels]"));
    p = await held(HOLD);
    await turn(864, "s1", "", "hello"); await syncing();
    await ev("(__h.port.postMessage({ interrupt: { turn: 864 } }), true)"); await until(() => finished(864, "interrupted"));
    await p.js(`(globalThis.__cards = 0, new MutationObserver(() => { if (${p.C}) __cards++; }).observe(document.body, { childList: true, subtree: true }), __synced(), true)`);
    ok(await until(() => ev(`__h.log.some((m) => m.status?.short === "Claude Code: not signed in")`)) && await p.js(`__cards === 0 && (__fake.stops ?? 0) === 0 && sessionStorage.getItem("lf-signing-in") === null`) && !(await p.logins()).length, "stopped while it was written: no restart, no login and no card, and the mark is gone");
    p = await held(HOLD);
    await turn(865, "s1", "", "hello"); await syncing();
    await ev("(__h.port.postMessage({ interrupt: { turn: 865 } }), true)"); await until(() => finished(865, "interrupted"));
    await turn(866, "s1", "", "hello"); await p.js("(__synced(), true)");
    ok(await p.live() && (await p.logins()).length === 1, "  ...stopped and sent again while it was written: one card, with its link");
    p = await held("globalThis.__holdStop = new Promise((r) => { globalThis.__stopped = r; })");
    await turn(867, "s1", "", "hello"); await until(() => p.js("__fake?.stops === 1"));
    await turn(868, "s2", "", "hello", "codex"); await sleep(500);
    const ran = () => p.js(`JSON.stringify(__fake.spawns.filter((s) => String(s.args[1]).includes("app-server")).map((s) => [s.kernel, s.ended]))`), early = await ran();
    await p.js("(__stopped(), true)");
    ok(await until(() => finished(868, "completed")) && await p.live() && await p.js("__fake.kernels === 2 && __fake.stops === 1") && early === "[]" && await ran() === "[[2,true]]", "another chat's turn begun while Linux ends for the restart: nothing of it runs before the old one has ended, and then in the new one", [early, await ran()]);
    p = await held(HOLD);
    await turn(870, "s1", "", "hello"); await syncing(); await turn(871, "s2", "", "hello"); await p.js("(__synced(), true)");
    ok(await p.live() && await p.js("__fake.kernels === 2 && __fake.stops === 1") && (await p.logins()).length === 1, "a second chat of the same agent begun while the disk is written: it waits for the same sign-in, so Linux is made light still, once");
    await p.paste(code((await p.logins())[0]));
    ok(await until(() => finished(870, "completed")) && await until(() => finished(871, "completed")) && await p.js("__fake.kernels === 2"), "  ...signed in: both turns run");
    // (Stop, and the page loaded again before the disk is written)
    p = await held(HOLD);
    await turn(872, "s1", "", "hello"); await syncing();
    const before = await ev("__h.log.length");
    await ev("(__h.port.postMessage({ interrupt: { turn: 872 } }), true)"); await until(() => finished(872, "interrupted")); await sleep(50);
    ok(await p.js(`sessionStorage.getItem("lf-signing-in") === null`) && await ev(`__h.log.slice(${before}).some((m) => m.status?.short === "Claude Code: not signed in") && __h.log.filter((m) => m.show).at(-1).show.on === false`), "stopped while the disk is still being written: the mark is gone at once, and the page is told");
    // (all of Linux taken out as it ends for the restart)
    p = await held("globalThis.__holdStop = new Promise((r) => { globalThis.__stopped = r; })");
    await turn(873, "s1", "", "hello"); await until(() => p.js("__fake?.stops === 1"));
    await ev("(__h.port.postMessage({ forget: { id: 8730, what: 'disk' } }), true)"); await sleep(300); await p.js("(__stopped(), true)");
    const out = await until(() => ev("__h.log.find((m) => m.forgot?.id === 8730)?.forgot.ok")); await sleep(500);
    ok(out === true && await p.js("__fake.kernels === 1") && await p.js(`(async () => { try { let n = 0; for await (const _ of (await (await navigator.storage.getDirectory()).getDirectoryHandle("kwdisk")).keys()) n++; return n; } catch { return 0; } })()`) === 0, "all of Linux taken out while it ends for the restart: none is started after it, and no new disk is made", [out, await p.js("__fake.kernels")]);

    const noDisk = () => p.js(`(async () => { try { let n = 0; for await (const _ of (await (await navigator.storage.getDirectory()).getDirectoryHandle("kwdisk")).keys()) n++; return n; } catch { return 0; } })()`).then((n) => n === 0);
    p = await held("globalThis.__holdStop = new Promise((r) => { globalThis.__stopped = r; })");
    await turn(880, "s1", "", "hello"); await until(() => p.js("__fake?.stops === 1"));
    await turn(881, "s2", "", "hello", "codex"); await ev("(__h.port.postMessage({ terminal: {} }), true)"); await sleep(200);
    await ev("(__h.port.postMessage({ forget: { id: 8810, what: 'disk' } }), true)"); await sleep(300); await p.js("(__stopped(), true)");
    ok(await until(() => ev("__h.log.find((m) => m.forgot?.id === 8810)?.forgot.ok")) && (await sleep(500), true) && await p.js("__fake.kernels === 1") && await noDisk() && await finished(881, "error"), "  ...nor for another chat's turn or the terminal that waited for the new one", await p.js("__fake.kernels"));
    p = await held("");
    await turn(885, "s1", "", "hello"); await until(() => p.js("__fake?.kernels === 2")); await p.live();
    await ev("(__h.port.postMessage({ hold: { on: true } }), __h.port.postMessage({ terminal: {} }), true)"); await sleep(100);
    await ev("(__h.port.postMessage({ forget: { id: 8850, what: 'disk' } }), true)");
    const all = await until(() => ev("__h.log.find((m) => m.forgot?.id === 8850)?.forgot.ok"));
    await ev("(__h.port.postMessage({ hold: { on: false } }), true)"); await sleep(700);
    ok(all && await p.js("__fake.kernels === 2") && await noDisk(), "  ...nor for a terminal asked for before that, whose check of the account ends after it", await p.js("__fake.kernels"));
    p = await phone(`sessionStorage.setItem("lf-signing-in", "claude 1"); globalThis.__newClaude = true; globalThis.__holdStop = new Promise((r) => { globalThis.__stopped = r; })`);
    await ev("(__h.port.postMessage({ terminal: {} }), true)"); await until(() => p.js("__fake?.stops === 1"));
    await ev("(__h.port.postMessage({ forget: { id: 8820, what: 'disk' } }), true)"); await sleep(300); await p.js("(__stopped(), true)");
    const went = await until(() => ev("__h.log.find((m) => m.forgot?.id === 8820)?.forgot.ok")) && await p.js(`sessionStorage.getItem("lf-signing-in") === null`);
    await ev("(__h.port.postMessage({ terminal: {} }), true)"); await until(() => p.js("__fake.kernels === 2")); await sleep(500);
    ok(went && await p.js(`!${p.C} && sessionStorage.getItem("lf-signing-in") === null`) && !(await p.logins()).length, "  ...with a sign-in that had opened by itself: its mark goes too, and the terminal opened after that has no sign-in", await p.js(`sessionStorage.getItem("lf-signing-in")`));
    // (another agent that can't be installed says so, and brings no stopped sign-in back)
    p = await held(`${HOLD}; globalThis.__fresh = true; { const f0 = fetch; globalThis.fetch = (u, ...r) => (/codex/i.test(String(u?.url ?? u)) ? Promise.resolve(new Response("", { status: 404 })) : f0(u, ...r)); }`);
    await turn(883, "s1", "", "hello"); await syncing();
    await ev("(__h.port.postMessage({ interrupt: { turn: 883 } }), true)"); await until(() => finished(883, "interrupted"));
    const since = await ev("__h.log.length");
    await turn(884, "s2", "", "hello", "codex");
    ok(await until(() => finished(884, "error")) && (await sleep(200), true) && await p.js(`sessionStorage.getItem("lf-signing-in") === null`) && !(await ev(`__h.log.slice(${since}).some((m) => m.status?.short === "Claude Code: sign in" || m.show?.on)`)), "a sign-in stopped while the disk is written, and Codex can't be installed: the sign-in isn't asked for again", await ev(`JSON.stringify(__h.log.slice(${since}).filter((m) => m.status || m.show))`));
    await p.js("(__synced(), true)");

    // (its code typed by hand; and what the field's tap finds in the clipboard)
    p = await phone(`sessionStorage.setItem("lf-signing-in", "claude 1"); globalThis.__clip = "my secret note"; Object.defineProperty(navigator, "clipboard", { configurable: true, value: { readText: async () => __clip } })`);
    await turn(869, "s1", "", "hello"); await p.live();
    const F = `${p.C}.querySelector("textarea")`, copyWords = () => p.js(`[...${p.C}.querySelectorAll(".away button")].map((b) => b.textContent + (b.disabled ? " off" : "")).join()`);
    await p.js(`(${F}.click(), true)`); await sleep(100);
    ok(/^What you copied last doesn't look like claude\.ai's code/.test(await p.words()) && !(await p.js(`${p.C}.innerText + ${F}.value`)).includes("secret") && !(await p.logins())[0].got, "a tap on the field with something else in the clipboard: said, and not shown", await p.words());
    await p.js(`(document.execCommand = () => true, [...${p.C}.querySelectorAll(".away button")][0].click(), true)`);
    const copied = await copyWords();
    await p.js(`(() => { for (const c of ${JSON.stringify("code-0123456789#0123456789-not-it")}) { ${F}.value += c; ${F}.dispatchEvent(new InputEvent("input", { data: c, inputType: "insertText" })); } return true; })()`); await sleep(100);
    ok(!(await p.logins())[0].got && await p.js(`!${p.C}.querySelector("textarea ~ button").hidden && !!${F}.value`), "a code typed by hand stays until the person sends it");
    // (what the card shows from the moment the code is given until there is a new link)
    await p.js(`(globalThis.__cut = 1, ${F}.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", cancelable: true })), true)`);
    const between = [await copyWords(), await p.js(`${p.C}.querySelector(".away code").textContent`)];
    ok(copied === "Copied" && await until(async () => (await p.logins()).length === 2) && await p.live() && between.join("|") === "Copy the link off|" && await copyWords() === "Copy the link" && await p.js(`${p.C}.querySelector(".away code").textContent === ${p.C}.querySelector("a").href`), "  ...sent and refused: the old link is gone at once, and the new one isn't said to be copied", [copied, between, await copyWords()]);
    const typed = code((await p.logins())[1]);
    await p.js(`(() => { for (const c of ${JSON.stringify(typed)}) { ${F}.value += c; ${F}.dispatchEvent(new InputEvent("input", { data: c, inputType: "insertText" })); } [...${p.C}.querySelectorAll("button")].find((b) => b.textContent === "Send").click(); return true; })()`);
    ok(await until(() => finished(869, "completed")) && (await p.logins())[1].got === typed + "\r", "  ...typed whole, and Send: signed in");

    // (signed in, and the page dropped before it could say so)
    p = await phone(`sessionStorage.setItem("lf-signing-in", "claude 1"); globalThis.__signedOut = []`);
    await ev("(__h.port.postMessage({ terminal: {} }), true)");
    ok(await until(() => ev(`__h.log.some((m) => /^Claude Code .* · signed in$/.test(m.status?.short ?? ""))`)) && await p.js(`!${p.C} && sessionStorage.getItem("lf-signing-in") === null`), "the page loaded again with the sign-in on the disk already: said, and the mark is gone");
    // (its own mark goes last: until then a page loaded again finds the sign-in on the disk)
    p = await phone(`sessionStorage.removeItem("lf-signing-in"); globalThis.__order = []; const rm = Storage.prototype.removeItem; Storage.prototype.removeItem = function (k) { if (k === "lf-signing-in") __order.push(k); return rm.call(this, k); }; const pm = MessagePort.prototype.postMessage; MessagePort.prototype.postMessage = function (m, ...r) { if (/ · signed in$/.test(m?.status?.short ?? "")) __order.push("said"); return pm.call(this, m, ...r); }`);
    await turn(874, "s1", "", "hello"); await p.live(); await p.js("(__order.length = 0, true)");
    await p.paste(code((await p.logins())[0])); await until(() => finished(874, "completed"));
    ok(await p.js("__order.join()") === "said,lf-signing-in", "signed in: the page is told before the frame's own mark goes", await p.js("__order.join()"));
    // (a page that took a sign-in for open, and none is)
    p = await phone(`sessionStorage.removeItem("lf-signing-in")`);
    await ev("(__h.port.postMessage({ look: { light: true, colors: { background: '#ffffff', foreground: '#111111', cursor: '#111111', selectionBackground: '#cccccc' } } }), __h.port.postMessage({ terminal: {} }), true)");
    ok(await until(() => ev("__h.log.filter((m) => m.show).at(-1)?.show.on === false")) && !(await p.logins()).length, "the terminal asked for with no sign-in to go on with: said to the page", await ev("JSON.stringify(__h.log.slice(-4))"));
    await p.js(`(sessionStorage.removeItem("lf-signing-in"), true)`);
  }

  // ---- the guest's network: every connection its own token, as a subprotocol
  /** A fresh Agents page with Linux started by a turn that waits (`id`): the frame's context, and its network. */
  const started = async (id, before = "", cloud = false, first = "") => {
    contexts.clear();
    await send("Page.navigate", { url: APP + "/agents/" });
    await until(() => ev("__h.hello.length > 0"));
    const X = await frameOf("/linux/frame");
    await ev(`(__h.cloud = ${cloud}, __h.connect(), true)`);
    await until(() => ev("__h.log.some((m) => m.ready)"));
    if (before) await evalIn(X, `${before}; true`);
    if (first) await ev(`(__h.port.postMessage(${first}), true)`);
    relay.got.length = relay.open.length = 0;
    await turn(id, "n1", "", "wait");
    const line = () => evalIn(X, "document.getElementById('net').textContent");
    return { X, line,
      dial: (to, at) => evalIn(X, `__fake.dial(${to ? JSON.stringify(to) : "undefined"}, ${JSON.stringify(at) ?? "undefined"})`),
      net: async (k) => JSON.parse(await evalIn(X, `JSON.stringify(__fake.net.filter((m) => m.n === ${k}).map(({ n, ...m }) => m))`)),
      saw: (k, key) => until(() => evalIn(X, `__fake.net.some((m) => m.n === ${k} && ${JSON.stringify(key)} in m)`), 9000) };
  };
  // ---- Linux's memory: by the device, and as the person chose
  const IPHONE = `Object.defineProperty(navigator, "userAgent", { configurable: true, value: "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) Mobile/15E148 Safari/604.1" })`;
  for (const [id, before, first, want, says, what] of [
    [80, `globalThis.__deviceMiB = 512; ${IPHONE}`, "", 384, { asked: 0, runs: 384 }, "a phone: 384 MB"],
    [84, "globalThis.__deviceMiB = 512", "", 512, { asked: 0, runs: 512 }, "a small computer: 512 MB"],
    [81, "globalThis.__deviceMiB = 96", "", 512, { asked: 0, runs: 512 }, "a device that says it has very little: 512 still, the least an agent works in"],
    [82, `globalThis.__deviceMiB = 512; ${IPHONE}`, "{ memory: { mib: 1024 } }", 1024, { asked: 1024, runs: 1024 }, "a size the person chose, asked for on this phone: that one"],
    [83, "globalThis.__gives = 512", "{ memory: { mib: 2048 } }", 2048, { asked: 2048, runs: 512 }, "a browser that gives less than was asked for: the page is told both"],
  ]) {
    const M = await started(id, before, false, first);
    await until(() => steerOn(id));
    const got = await evalIn(M.X, "__fake.opts.memoryMiB"), told = JSON.parse(await mem()).at(-1);
    ok(got === want && told.asked === says.asked && told.runs === says.runs, `Linux's memory, ${what}`, [got, told]);
    if (id === 82) {
      await ev("(__h.port.postMessage({ memory: { mib: 0 } }), true)"); await sleep(200);
      ok(JSON.parse(await mem()).length === 2 && await evalIn(M.X, "__fake.opts.memoryMiB") === 1024, "  ...another size chosen while it runs: the Linux that runs stays as it is");
    }
  }
  const V1 = "sagebrush-wisp.v1", OFF = "Claude and Codex in the browser are turned off for this account.";
  const tokens = () => relay.got.map((g) => g.offered[1]);
  let N = await started(90);
  ok(await until(() => steerOn(90)), "Linux started, a turn running");
  let k = await N.dial();
  ok(await N.saw(k, "got"), "a connection of the guest's network: made, and the relay's first packet is there");
  ok(relay.got.length === 1 && relay.got[0].url === "/" && relay.got[0].offered.length === 2 && relay.got[0].offered[0] === V1 && relay.got[0].offered[1] === `t.acct_1.${site.made}.sig` && relay.got[0].origin === LINUX, "  ...its token is the second subprotocol, the address is bare", relay.got);
  await evalIn(N.X, `__fake.tell({ send: "there and back" }); true`);
  ok(await until(async () => (await N.net(k)).length === 3) && JSON.stringify(await N.net(k)) === JSON.stringify([{ open: 1 }, { got: "first" }, { got: "there and back" }]), "  ...open once, bytes both ways", await N.net(k));
  ok(await until(async () => /relay sees only host names/.test(await N.line())), "  ...the network line says how it is connected", await N.line());
  relay.open[0].close(1001);
  ok(await N.saw(k, "closed") && await until(async () => /^Network: not connected/.test(await N.line())), "the relay ends it: the guest is told, and the network line says so", await N.line());
  k = await N.dial();
  ok(await N.saw(k, "got") && relay.got.length === 2 && new Set(tokens()).size === 2 && relay.got[1].url === "/", "the next connection: another token, asked for now", relay.got);
  ok(await until(async () => /relay sees only host names/.test(await N.line())), "  ...and the network line is right again");
  relay.open[1].close(4503);
  ok(await N.saw(k, "closed") && (await N.net(k)).at(-1).closed === 4503 && (await N.net(k)).at(-1).state === 3 && relay.got.length === 2, "restarting (4503) with streams on it: closed for the guest too, never made again behind its back", await N.net(k));
  // (the relay restarting: 4503 before its first packet)
  relay.got.length = 0; relay.next = [4503, 4503];
  k = await N.dial();
  ok(await N.saw(k, "got") && relay.got.length === 3 && new Set(tokens()).size === 3, "the relay restarting: made again until it takes it, each time with a new token", relay.got);
  ok(JSON.stringify(await N.net(k)) === JSON.stringify([{ open: 1 }, { got: "first" }]), "  ...one connection for the guest", await N.net(k));
  await evalIn(N.X, "__fake.tell({ close: true }); true");
  ok(await N.saw(k, "closed"), "the guest closes it: closed");
  relay.got.length = 0; relay.always = 4503;
  k = await N.dial();
  ok(await N.saw(k, "closed") && relay.got.length === 5 && (await N.net(k)).at(-1).closed === 4503, "it goes on restarting: given up after five, and said to the guest", relay.got.length);
  // (a guest that sends, or closes, as soon as it is open or before: as with the browser's own WebSocket)
  const is = async (k, want) => JSON.stringify(await N.net(k)) === JSON.stringify(want);
  relay.always = null; relay.got.length = 0; relay.next = [4503, 4503];
  k = await N.dial(null, "sent at once");
  ok(await until(() => is(k, [{ open: 1 }, { got: "first" }, { got: "sent at once" }]), 9000) && relay.got.length === 3, "sent as soon as it is open, the relay restarting: the relay the guest is let through to has it", [await N.net(k), relay.got.length]);
  await evalIn(N.X, "__fake.tell({ close: true }); true");
  await N.saw(k, "closed");
  relay.got.length = 0; relay.always = 4503;
  k = await N.dial(null, "sent at once");
  ok(await N.saw(k, "closed") && await is(k, [{ closed: 4503, state: 3 }]), "  ...and one that never lets it through: never open, nothing sent", await N.net(k));
  relay.always = null; relay.got.length = 0; relay.next = [4503];
  k = await N.dial(null, "close");
  ok(await N.saw(k, "closed") && (await N.net(k)).length === 3 && JSON.stringify((await N.net(k)).slice(0, 2)) === '[{"open":1},{"closing":2}]' && (await N.net(k))[2].state === 3 && relay.got.length === 2, "closed as soon as it is open: closing (2), then closed; no packet after that, and no error", await N.net(k));
  // (its handlers: each event is a task of its own, with the socket as its target)
  for (const [what, at, want] of [["a send by the open event's target", "send by the event", [{ open: 1 }, { got: "first" }, { got: "by the event" }]], ["a handler set after a promise in onopen", "listen later", [{ open: 1 }, { got: "first" }]],
    ["onopen throws", "throw", [{ open: 1 }, { reported: "thrown" }, { got: "first" }]]]) {
    k = await N.dial(null, at);
    ok(await until(() => is(k, want), 5000), `${what}: the first packet comes`, await N.net(k));
    await evalIn(N.X, "__fake.tell({ close: true }); true");
    await N.saw(k, "closed");
  }
  for (const [what, at, more] of [["onerror throws", "error: throw", [{ reported: "thrown" }]], ["a handler set after a promise in onerror", "error: listen later", []]]) {
    relay.next = ["refuse"];
    k = await N.dial(null, at);
    ok(await N.saw(k, "closed") && await is(k, [{ error: 3 }, ...more, { closed: 1006, state: 3 }]), `${what}: the close comes`, await N.net(k));
  }
  // (the same done with the browser's own WebSocket, at the relay's address by hand: the same comes of it)
  for (const [what, at, n, end] of [["listeners and onmessage, called in the order they were set", "early order", 2, "send"], ["close codes and reasons, refused or not", "early codes", 3, ""]]) {
    const got = [];
    for (const to of [null, `${RELAY}/other`]) {
      k = await N.dial(to, at);
      await until(async () => (await N.net(k)).length >= n, 5000);
      if (end) { await evalIn(N.X, `__fake.tell({ send: "again" }); true`); await until(async () => (await N.net(k)).length > n, 5000); }
      got.push(await N.net(k));
      if (end) { await evalIn(N.X, "__fake.tell({ close: true }); true"); await N.saw(k, "closed"); }
    }
    ok(got[0].length === n + (end ? 1 : 0) && JSON.stringify(got[0]) === JSON.stringify(got[1]), `${what}: as the browser's own`, got);
  }
  relay.got.length = 0; relay.next = ["wait"];
  k = await N.dial(null, "early close later");
  await until(async () => relay.got.length === 1); await sleep(300);
  await evalIn(N.X, "__fake.tell({ close: true }); true");
  ok(await N.saw(k, "closed") && await is(k, [{ error: 3 }, { closed: 1006, state: 3, clean: false }]), "closed while the relay hasn't spoken yet: an error, then closed (1006, not clean)", await N.net(k));
  await sleep(1500);
  ok(await is(k, [{ error: 3 }, { closed: 1006, state: 3, clean: false }]) && relay.got.length === 1, "  ...and nothing after that", await N.net(k));
  k = await N.dial(null, "early close: wrong");
  ok(await N.saw(k, "got") && await is(k, [{ threw: "InvalidAccessError" }, { threw: "SyntaxError" }, { open: 1 }, { got: "first" }]), "a close with a wrong code, or too long a reason: refused, and it goes on connecting", await N.net(k));
  await evalIn(N.X, "__fake.tell({ close: true }); true");
  await N.saw(k, "closed");
  for (const [what, always, wait] of [["before the first dial", null, 0], ["while it waits to dial again", 4503, 1]]) {
    relay.got.length = 0; relay.always = always;
    k = await N.dial(null, wait ? undefined : "early close");
    if (wait) { await until(async () => relay.got.length === 2); await sleep(100); await evalIn(N.X, "__fake.tell({ close: true }); true"); }
    ok(await N.saw(k, "closed") && await is(k, [...(wait ? [] : [{ closing: 2 }]), { error: 3 }, { closed: 1006, state: 3, ...(wait ? {} : { clean: false }) }]), `closed ${what}: an error, then closed (1006)`, await N.net(k));
    const n = relay.got.length;
    await sleep(1500);
    ok(n === (wait ? 2 : 0) && relay.got.length === n && (await N.net(k)).at(-1).closed === 1006, "  ...and no connection is made after that", relay.got.length);
  }
  relay.always = null; relay.got.length = 0;
  k = await N.dial(null, "early");
  ok(await N.saw(k, "got") && await is(k, [{ threw: "InvalidStateError" }, { open: 1 }, { got: "first" }]), "sent before it is open: refused with InvalidStateError, as the browser's own does", await N.net(k));
  await evalIn(N.X, "__fake.tell({ close: true }); true");
  await N.saw(k, "closed");
  relay.got.length = 0; relay.next = ["refuse"];
  k = await N.dial();
  ok(await N.saw(k, "closed") && await is(k, [{ error: 3 }, { closed: 1006, state: 3 }]) && relay.got.length === 1, "the relay refuses the WebSocket (HTTP 503): an error, then closed (1006), not dialled again", await N.net(k));
  // (any other address in that worker is the browser's own business: here to the relay's address, by hand)
  relay.got.length = 0;
  k = await N.dial(`${RELAY}/other`);
  ok(await N.saw(k, "got") && relay.got[0].url === "/other" && relay.got[0].offered.length === 0, "another WebSocket in that worker: as it was asked for", relay.got);
  // (the site down, or naming another relay: no connection, said; the turn goes on, for the next one may work)
  for (const [what, answer, said] of [["the site's route failing (500)", () => 500, "The relay token: HTTP 500."], ["the site naming another relay", (t) => ({ ...t, relay: "wss://evil.example/" }), "The site named a relay this page doesn't know. Reload the page."],
    ["the relay's address with more in it", (t) => ({ ...t, relay: `${RELAY}/?t=x` }), "The site named a relay this page doesn't know. Reload the page."], ["no token in its answer", ({ token, ...t }) => t, "The site named a relay this page doesn't know. Reload the page."],
    ["a token that can't be a subprotocol's name", (t) => ({ ...t, token: "two words" }), "The site named a relay this page doesn't know. Reload the page."], ["an empty token", (t) => ({ ...t, token: "" }), "The site named a relay this page doesn't know. Reload the page."]]) {
    relay.got.length = 0; site.answer = answer;
    k = await N.dial();
    ok(await N.saw(k, "closed") && relay.got.length === 0 && (await N.line()) === said && !(await finished(90)), `${what}: nothing is connected, and it says so`, [await N.line(), relay.got]);
  }
  // (in the page's own panel, which has no network line: above the terminal, until it's connected again)
  await ev(`__h.port.postMessage({ look: { light: true, colors: { background: "#ffffff", foreground: "#111111", cursor: "#111111", selectionBackground: "#cccccc" } } })`);
  const above = () => evalIn(N.X, `(() => { const s = document.getElementById("status"); return s.checkVisibility() ? document.getElementById("say").textContent : null; })()`);
  await until(() => ev("__h.log.some((m) => m.dressed)")); const quiet = await above();
  site.answer = () => 500; k = await N.dial(); await N.saw(k, "closed");
  const why = await above();
  site.answer = (t) => t; k = await N.dial(); await N.saw(k, "got");
  ok(quiet === null && why === "The relay token: HTTP 500." && await until(async () => (await above()) === null, 3000), "in the page's panel: said above the terminal, and gone once it's connected", [quiet, why, await above()]);
  // (the account turned off: by the site's answer at the next connection, or by the relay)
  site.answer = (t) => t;
  const outcome = (i) => ev(`JSON.stringify(__h.log.filter((m) => m.event?.turn === ${i}).map((m) => m.event.draft).slice(-2))`).then(JSON.parse);
  let id = 90;
  for (const [what, set] of [["the relay ends it with 4403", () => { relay.next = [4403]; }], ["the site refuses (403)", () => { site.answer = () => 403; }], ["the site has no relay for it", () => { site.answer = ({ token, ...t }) => ({ ...t, relay: null }); }]]) {
    if (await finished(id)) { await turn(++id, "n1", "", "wait"); await until(() => steerOn(id)); }
    set(); relay.got.length = 0;
    k = await N.dial();
    ok(await N.saw(k, "closed") && await until(() => finished(id, "error"), 3000) && JSON.stringify(await outcome(id)).includes(OFF) && (await N.line()) === OFF, `${what}: the running turn ends now, with "${OFF}"`, [await outcome(id), await N.line()]);
    ok(relay.got.length === (what.startsWith("the relay") ? 1 : 0), "  ...not dialled again", relay.got);
    site.answer = (t) => t;
  }
  // (the site's answer is asked for at each connection, none kept: right after Linux started, and right after a refresh)
  const HOLD = "{ const real = globalThis.setInterval; globalThis.setInterval = (f, ms) => { if (ms === 300000) globalThis.__refresh = f; return real(f, ms); }; }";
  const refresh = async (X) => { const before = site.made; await evalIn(X, "globalThis.__refresh(); true"); await until(async () => site.made > before, 3000); await sleep(100); };
  for (const what of ["Linux just started", "a refresh just done", "a connection just closed after a refresh"]) {
    N = await started(92, HOLD);
    await until(() => steerOn(92));
    if (what !== "Linux just started") {
      if (what.startsWith("a connection")) { k = await N.dial(); await N.saw(k, "got"); await refresh(N.X); relay.open.at(-1).close(1001); await N.saw(k, "closed"); } else await refresh(N.X);
    }
    let asks = 0;
    site.answer = () => { asks++; return 403; }; relay.got.length = 0;
    k = await N.dial();
    ok(await N.saw(k, "closed") && asks === 1 && relay.got.length === 0 && await until(() => finished(92, "error"), 3000) && JSON.stringify(await outcome(92)).includes(OFF), `${what}, the site now says no: the next connection asks, isn't made, and the turn ends`, [asks, relay.got, await outcome(92)]);
    site.answer = (t) => t;
  }
  // (the five-minute refresh: a refusal there ends the turns too, with a connection open; any other failure ends none)
  for (const [what, answer] of [["403", () => 403], ["no relay", ({ token, ...t }) => ({ ...t, relay: null })]]) {
    N = await started(93, HOLD);
    await until(() => steerOn(93));
    k = await N.dial();
    await N.saw(k, "got");
    site.answer = () => 500;
    await refresh(N.X);
    const kept = !(await finished(93)) && await evalIn(N.X, "document.getElementById('say').textContent === 'The relay token: HTTP 500.'"), live = await evalIn(N.X, "__fake.live");
    site.answer = answer;
    await refresh(N.X);
    ok(kept && live === 1 && await until(() => finished(93, "error"), 3000) && JSON.stringify(await outcome(93)).includes(OFF) && (await N.line()) === OFF && await evalIn(N.X, "__fake.live") === 0, `${what} at the refresh: the running turn ends, its process too, and the network line says why (a 500 there: it goes on)`, [kept, live, await outcome(93), await N.line()]);
    site.answer = (t) => t;
  }
  // ---- one browser, two accounts, one after the other: each its own disk (the agents' sign-ins are on it) and sessions
  {
    const OTHER_IN = "Another account is signed in here now. Reload the page.", as = (account) => { site.answer = (t) => ({ ...t, pass: pass(account) }); };
    const has = async (X) => { const args = JSON.parse(await evalIn(X, "JSON.stringify(__fake.spawns.findLast((s) => s.cmd.endsWith('/claude')).args)")), i = args.findIndex((x) => x === "--session-id" || x === "--resume"); return { disk: await evalIn(X, "__fake.opts.disks[0].name"), how: args[i], session: args[i + 1] }; };
    N = await started(95);
    await until(() => steerOn(95));
    const one = await has(N.X);
    as("acct_2"); relay.got.length = 0;
    k = await N.dial();
    ok(await N.saw(k, "closed") && relay.got.length === 0 && await until(() => finished(95, "error"), 3000) && JSON.stringify(await outcome(95)).includes(OTHER_IN) && (await N.line()) === OTHER_IN, "another account signed in while Linux runs: nothing is connected for it here, the running turn ends, and it says why", [await outcome(95), await N.line()]);
    N = await started(96);
    await until(() => steerOn(96));
    const two = await has(N.X);
    ok(two.disk !== one.disk && two.how === "--session-id" && two.session !== one.session, "that account's own page: another disk, and the same chat in a session of its own", { one, two });
    as("acct_1");
    N = await started(97);
    await until(() => steerOn(97));
    const back = await has(N.X);
    // (in the page that was the first one's: nothing more there, whatever comes)
    const OUT_IN = "You're signed out here now. Sign in again to use Claude and Codex in the browser.";
    const got = (X) => evalIn(X, "JSON.stringify({ spawns: __fake.spawns.length, prompts: __fake.prompts.length + __fake.codexPrompts.length, closed: !!__fake.stopped, term: document.getElementById('term').childElementCount, seen: getComputedStyle(document.getElementById('term')).visibility })").then(JSON.parse);
    const offs = () => ev("JSON.stringify(__h.log.filter((m) => m.off).map((m) => m.off.why))").then(JSON.parse);
    const ends = async (i, words) => (await until(() => finished(i, "error"), 4000)) && JSON.stringify(await outcome(i)).includes(words);
    N = await started(960, HOLD);
    await until(() => steerOn(960));
    const at = await got(N.X);
    as("acct_2"); await refresh(N.X);
    const first = await ends(960, OTHER_IN);
    await turn(961, "n1", "", "again"); await turn(962, "n3", "", "another chat"); await turn(963, "n4", "", "codex too", "codex");
    const more = [await ends(961, OTHER_IN), await ends(962, OTHER_IN), await ends(963, OTHER_IN)];
    await ev("__h.port.postMessage({ terminal: {} })");
    as("acct_1"); await evalIn(N.X, "globalThis.__refresh(); true"); await sleep(200);
    await turn(964, "n1", "", "the first account again");
    const still = await ends(964, OTHER_IN), after = await got(N.X);
    ok(first && more.every(Boolean) && still && after.prompts === at.prompts && after.closed && after.term === 0, "another account at a refresh: no later message goes to that Linux, in no chat, nor its terminal, nor with the first one signed in again; the machine is ended", { first, more, still, at, after });
    ok((await offs())[0] === "other" && await ev("__h.log.findIndex((m) => m.off) < __h.log.findIndex((m) => m.event?.turn === 960 && m.event.draft.type === 'turn_finished')"), "  ...the page is told so, before the turn ends", await offs());
    // (nobody has asked since: the message itself does)
    for (const [what, account, words] of [["another account signed in", "acct_2", OTHER_IN], ["signed out", null, OUT_IN]]) {
      as("acct_1");
      N = await started(970);
      await until(() => steerOn(970));
      await turn(971, "n5", "", "hello"); await until(() => finished(971, "completed"));
      const was = await got(N.X);
      if (account) as(account); else site.answer = () => 401;
      await ev(`__h.port.postMessage({ steer: { turn: 970, text: "a word", n: 1 } })`);
      const steered = await ends(970, words) && await until(async () => (await saidOf(970)) === "[[1,false]]", 3000);
      await turn(972, "n5", "", "for whom");
      const next = await ends(972, words), now = await got(N.X);
      ok(steered && next && now.prompts === was.prompts && (account ? now.closed : now.seen === "hidden"), `${what}, a word to a running turn, then a message: neither reaches the first one's agent, and its terminal isn't shown`, { steered, next, was, now, out: await outcome(972) });
      if (account) continue;
      as("acct_1");
      await turn(973, "n5", "", "back again");
      ok(await until(() => finished(973, "completed"), 4000) && (await got(N.X)).seen === "visible", "  ...the same account signed in again: it goes on", await outcome(973));
    }
    // (an error of the site's is no such answer; a word to a turn is given, as the turn itself would be)
    as("acct_1");
    N = await started(974);
    await until(() => steerOn(974));
    site.answer = () => 503;
    await ev(`__h.port.postMessage({ steer: { turn: 974, text: "all the same", n: 1 } })`);
    ok(await until(async () => (await saidOf(974)) === "[[1,true]]", 4000) && await evalIn(N.X, "__fake.prompts.at(-1) === 'all the same'"), "a word to a running turn as the site answers 503: its agent has it, and that's what is said", await saidOf(974));
    // (a message that waited in Linux, for one of the two Claude Codes: asked again as it is about to go)
    site.answer = (t) => t; as("acct_1");
    N = await started(975);
    await turn(976, "n5", "", "wait"); await turn(977, "n6", "", "it waited");
    await until(async () => (await steerOn(975)) && (await steerOn(976)));
    await sleep(300);
    const waited = !(await steerOn(977));
    site.answer = () => 401;
    await ev("__h.port.postMessage({ interrupt: { turn: 976 } })");
    ok(waited && await ends(977, OUT_IN) && await ends(975, OUT_IN) && !(await evalIn(N.X, "__fake.prompts.includes('it waited')")), "signed out while a message waits there for its Claude Code to start: it isn't given it", { waited, out: await outcome(977) });
    // (and one Codex refused to take into its turn, kept for the next: asked again before that)
    as("acct_1");
    N = await started(978);
    await until(() => steerOn(978));
    await evalIn(N.X, "globalThis.__codexSteer = 'reject'; true");
    await turn(979, "n7", "", "wait", "codex");
    await until(() => steerOn(979));
    await ev(`__h.port.postMessage({ steer: { turn: 979, text: "for its next", n: 4 } })`);
    await until(() => evalIn(N.X, "__fake.codexInputs.some((i) => i.at(-1).text === 'for its next')"));
    await sleep(200);
    const cturns = await evalIn(N.X, "__fake.codexTurns.length");
    site.answer = () => 401;
    await evalIn(N.X, "__fake.codex.n7.end('completed'); true");
    ok(await until(async () => (await saidOf(979)) === "[[4,false]]", 4000) && (await evalIn(N.X, "__fake.codexTurns.length")) === cturns && await ends(979, OUT_IN), "signed out while a word waits for Codex's next turn: that turn never starts, and it is said not to be delivered", [await saidOf(979), await outcome(979)]);
    // ---- a sign-out chosen in the page: from then on nothing new goes to an agent, till the page says it may
    as("acct_1");
    N = await started(985);
    await until(() => steerOn(985));
    const hold = (on) => ev(`__h.port.postMessage({ hold: { on: ${on} } })`);
    const held0 = await got(N.X);
    await hold(true);
    await ev(`__h.port.postMessage({ steer: { turn: 985, text: "held word", n: 1 } })`);
    await turn(986, "n5", "", "held message"); await turn(987, "n6", "", "stopped meanwhile");
    await sleep(1500);
    const held1 = await got(N.X), quiet = (await saidOf(985)) === "[]" && !(await finished(985)) && !(await finished(986));
    await ev("__h.port.postMessage({ interrupt: { turn: 987 } })");
    ok(held1.prompts === held0.prompts && quiet && await until(() => finished(987, "interrupted"), 3000), "a sign-out chosen in the page: no word and no message goes to an agent meanwhile, and nothing is said of them; one can be stopped", { held0, held1, said: await saidOf(985) });
    await hold(false);
    ok(await until(async () => (await saidOf(985)) === "[[1,true]]", 4000) && await until(() => evalIn(N.X, "__fake.prompts.includes('held word') && __fake.prompts.includes('held message') && !__fake.prompts.includes('stopped meanwhile')"), 5000), "  ...the page says that they may again: both go, but not the one stopped", await got(N.X));
    // (every word the frame said there is one that the page's side takes)
    {
      const heard = JSON.parse(await ev("JSON.stringify(__h.log.filter((m) => !m.call))")), dropped = [];
      let hello, side;
      const w = { postMessage() {} };
      const h = hostFrame({ win: { addEventListener: (_t, f) => { hello = f; }, removeEventListener() {} }, frame: { contentWindow: w }, origin: LINUX, grant: () => ({ tools: [], instructions: "" }), call: async () => ({ content: [] }), dropped: (x) => { if (x !== "event for no running turn") dropped.push(x); }, channel: () => ({ port1: (side = { postMessage() {}, onmessage: null }), port2: {} }) });
      hello({ source: w, origin: LINUX, data: { hello: { v: 1 } } });
      for (const m of heard) side.onmessage({ data: m });
      h.close();
      ok(["tells", "ready", "steerable", "steered", "event"].every((k) => heard.some((m) => k in m)) && !dropped.length, "all that the frame says to the page is what the page's side of the port takes", { dropped, kinds: [...new Set(heard.map((m) => Object.keys(m)[0]))] });
    }
    // (another account while Linux starts)
    as("acct_1");
    N = await started(980, `globalThis.__holdKernel = new Promise((r) => { globalThis.__goKernel = r; }); ${HOLD}`);
    await until(() => evalIn(N.X, "!!globalThis.__refresh && document.getElementById('say').textContent.startsWith('Starting Linux')"));
    as("acct_2"); await refresh(N.X);
    await evalIn(N.X, "__goKernel(); true");
    ok(await ends(980, OTHER_IN) && await until(async () => (await got(N.X)).closed, 3000) && (await got(N.X)).prompts === 0, "another account signed in while Linux starts: ended as it's there, and nothing runs in it", await got(N.X));
    as("acct_1");
    N = await started(983); await until(() => steerOn(983));
    await evalIn(N.X, "(globalThis.__syncThrows = true)"); as("acct_2");
    await turn(984, "n1", "", "hello");
    ok(await ends(984, OTHER_IN) && await until(async () => (await got(N.X)).closed, 5000), "another account signed in, and the disk can't be written: Linux is ended all the same", await got(N.X));
    // (in the order of the page: told so, it asks the frame to leave, and takes it away as that is answered)
    const order = () => ev("JSON.stringify(__h.log.flatMap((m) => (m.off ? ['off'] : m.left ? ['left ' + m.left.ok] : [])))").then(JSON.parse);
    for (const [i, bad, words] of [[988, "", "left true"], [990, "(globalThis.__syncThrows = true)", "left false"]]) {
      as("acct_1");
      N = await started(i); await until(() => steerOn(i));
      await evalIn(N.X, `(globalThis.__holdSync = new Promise((r) => { globalThis.__goSync = r; }), ${bad || "true"})`); as("acct_2");
      await turn(i + 1, "n1", "", "hello"); await until(async () => (await order()).length > 0, 4000);
      await ev("__h.port.postMessage({ leave: {} })"); await sleep(400);
      const early = [await order(), (await got(N.X)).closed];
      await evalIn(N.X, "(__goSync(), true)");
      const said = await until(async () => (await order()).length === 2, 3000), then = [await order(), (await got(N.X)).closed];
      ok(said && JSON.stringify(early) === '[["off"],false]' && JSON.stringify(then) === JSON.stringify([["off", words], true]), `another account, and a disk that takes a while${bad ? " and can't be written" : ""}: the page hears "left" only once Linux has ended`, { early, then });
    }
    as("acct_1");
    N = await started(992, `globalThis.__holdKernel = new Promise((r) => { globalThis.__goKernel = r; }); ${HOLD}`);
    await until(() => evalIn(N.X, "!!globalThis.__refresh && document.getElementById('say').textContent.startsWith('Starting Linux')"));
    as("acct_2"); await refresh(N.X); await ev("__h.port.postMessage({ leave: {} })"); await sleep(400);
    const startedYet = await order();
    await evalIn(N.X, "__goKernel(); true");
    ok(await until(async () => (await order()).at(-1) === "left true", 5000) && startedYet.join() === "off" && (await got(N.X)).closed, "  ...while Linux starts: once it was there and has ended", { startedYet, now: await order() });
    as("acct_2");
    N = await started(981); await until(() => steerOn(981));
    await evalIn(N.X, "(globalThis.__noStop = true)"); as(2);
    await turn(982, "n1", "", "hello");
    ok(await ends(982, OTHER_IN) && await until(() => ev("__h.log.some((m) => m.status?.text === 'Linux in this tab couldn\\'t be ended. Close this tab to end it.')"), 5000), "a Linux that can't be ended for another account: said, never passed over");
    as("acct_1");
    ok(back.disk === one.disk && back.how === "--session-id", "the first account again: its own disk as it was, and not the other's session", { one, back });
    site.answer = (t) => t;
  }
  // (Codex, a steer it refused waiting for the turn's end)
  for (const [what, set] of [["the relay ends it with 4403", () => { relay.next = [4403]; }], ["the site refuses (403)", () => { site.answer = () => 403; }]]) {
    N = await started(94);
    await until(() => steerOn(94));
    await evalIn(N.X, "globalThis.__codexSteer = 'reject'; true");
    await turn(940, "n2", "", "wait", "codex");
    await until(() => steerOn(940));
    await ev(`__h.port.postMessage({ steer: { turn: 940, text: "and this", n: 1 } })`);
    await until(() => evalIn(N.X, "__fake.codexInputs.some((i) => i.at(-1).text === 'and this')"));
    await sleep(100); set();
    k = await N.dial();
    const lost = () => saidOf(940);
    ok(await N.saw(k, "closed") && await until(() => finished(940, "error"), 3000) && JSON.stringify(await outcome(940)).includes(OFF) && await until(async () => (await lost()) === "[[1,false]]", 1000), `${what}: a message still waiting in a Codex turn is said not to be delivered, once`, [await outcome(940), await lost()]);
    site.answer = (t) => t;
  }
  // (at the start: no Linux for an account the site says no to)
  for (const [what, answer] of [["403", () => 403], ["no relay", ({ token, ...t }) => ({ ...t, relay: null })]]) {
    site.answer = answer;
    N = await started(95);
    ok(await until(() => finished(95, "error")) && JSON.stringify(await outcome(95)).includes(OFF) && await evalIn(N.X, "globalThis.__fake === undefined"), `${what} at the start: the turn says so, and Linux isn't even loaded`, await outcome(95));
  }
  site.answer = (t) => t;
  N = await started(96, "globalThis.__noWorker = true");
  ok(await until(() => finished(96, "error")) && /Linux's network couldn't be set up/.test(JSON.stringify(await outcome(96))) && await evalIn(N.X, "__fake.stopped === true"), "a kernel that starts its worker some other way: stopped and said, never one with no network", await outcome(96));
  // (production's frame, whole: its Worker with the settings its deployment gives it, and the site's good answer)
  const flags = (d) => ({ ...(d.relayByQuery ? { RELAY_BY_QUERY: "1" } : {}), ...(d.relayInstalls ? { RELAY_INSTALLS: "1" } : {}) });
  serving = production;
  Object.assign(env, flags(DEPLOYMENTS.prod));
  ok((await fetch(LINUX + "/linux/")).status === 404 && (await fetch(LINUX + "/linux/frame")).status === 200, "production's Worker serves the frame now (it has no page of its own)");
  N = await started(97);
  await until(() => steerOn(97));
  for (const nth of ["first", "next"]) {
    relay.got.length = 0;
    k = await N.dial();
    const saw = await N.saw(k, "got"), token = `acct_1.${site.made}.sig`;
    ok(saw && relay.got.length === 1 && relay.got[0].url === "/" && JSON.stringify(relay.got[0].offered) === JSON.stringify([V1, `t.${token}`]), `production, the ${nth} connection: the relay's bare address, the token only as a subprotocol`, [relay.got, token]);
  }
  ok(await evalIn(N.X, "JSON.stringify(__fake.opts.net.backend)") === JSON.stringify({ kind: "wisp", servers: ["wss://relay.invalid/"] }) && !(await evalIn(N.X, `JSON.stringify([document.documentElement.outerHTML, location.href, __fake.opts, performance.getEntries().map((e) => e.name)])`)).includes(".sig"), "  ...the kernel's address holds no token, nor does any address or word of the page", await evalIn(N.X, "JSON.stringify(__fake.opts.net)"));
  serving = worker;
  // (DEV's relay as it is today: RELAY_BY_QUERY, and the package servers)
  Object.assign(env, flags(DEPLOYMENTS.dev));
  N = await started(98);
  await until(() => steerOn(98));
  k = await N.dial();
  ok(await N.saw(k, "got") && relay.got.length === 1 && relay.got[0].url === `/?t=acct_1.${site.made}.sig` && relay.got[0].offered.length === 0, "RELAY_BY_QUERY: the token in the address, no subprotocol", relay.got);
  ok(await evalIn(N.X, "__fake.spawns.findLast((s) => s.cmd.endsWith('/claude')).args.join(' ').includes('a few package servers (Debian, PyPI, npm, GitHub)')"), "RELAY_INSTALLS: the agents are told of the package servers");

  // ---- My files at /cloud: mounted when the page offers it, each operation asked of the page
  const mounts = () => evalIn(N.X, "__fake.mounts.filter((m) => m.at === '/cloud').length");
  ok((await ev("__h.log.some((m) => m.mount?.can === true)")) && (await mounts()) === 0, "the frame says it can mount /cloud; not offered: not mounted");
  await ev("__h.port.postMessage({ mount: { on: true } }); __h.port.postMessage({ mount: { on: true } })");
  ok(await until(async () => (await mounts()) === 1) && (await evalIn(N.X, "__fake.mounts.find((m) => m.at === '/cloud').o.readOnly")) !== true, "offered while Linux runs: mounted, once");
  // (what Linux asks of the file system, as the page gets it; the page's answers, as Linux gets them)
  const fsop = (expr) => evalIn(N.X, `(async () => { const fs = __fake.mounts.findLast((m) => m.at === "/cloud").fs, enc = new TextEncoder(); try { return JSON.stringify(await (${expr})) ?? "done"; } catch (e) { return e.code + ": " + e.message; } })()`);
  const asked = async (expr, answer) => { await ev(`(__h.log.length = 0, __h.file = ${answer}, true)`); const got = await fsop(expr); return { got, ops: JSON.parse(await ev(`JSON.stringify(__h.log.filter((m) => m.file).map((m) => [m.file.op, m.file.args, m.file.body ? [...m.file.body] : 0]))`)) }; };
  let c = await asked(`fs.getattr("/My files/a.txt")`, `() => ({ value: { kind: "file", size: 3, mtime: 5000, ro: true } })`);
  ok(c.got === JSON.stringify({ type: "file", mode: 0o444, size: 3, mtimeMs: 5000 }) && JSON.stringify(c.ops) === JSON.stringify([["stat", { path: "/cloud/My files/a.txt" }, 0]]), "a file's attributes: its path below /cloud asked; one that can't be changed is read only", c);
  c = await asked(`fs.readdir("/")`, `() => ({ value: [{ name: "My files", folder: true }, { name: "x", folder: false }] })`);
  ok(c.got === JSON.stringify([{ name: "My files", type: "dir" }, { name: "x", type: "file" }]) && c.ops[0][1].path === "/cloud", "a listing", c);
  c = await asked(`(async () => { const f = await fs.open("/a", { read: true, write: false }); const b = await f.read(2, 1e9); await f.close(); return [[...b], "write" in f]; })()`, `(f) => (f.op === "open" ? { value: { h: 7 } } : f.op === "read" ? { bytes: new Uint8Array([1, 2]) } : { value: null })`);
  ok(c.got === "[[1,2],false]" && JSON.stringify(c.ops) === JSON.stringify([["open", { path: "/cloud/a", write: false, trunc: false }, 0], ["read", { h: 7, pos: 2, max: 4 << 20 }, 0], ["close", { h: 7 }, 0]]), "opened to read: read a part at a time, closed, and it can't be written", c);
  c = await asked(`(async () => { const f = await fs.create("/a", 0o644); const n = await f.write(4, new Uint8Array([9, 8, 7]).subarray(1)); await f.setattr({ size: 2 }); await f.setattr({ mode: 0o600, mtimeMs: 1 }); await f.fsync(); return n; })()`, `(f) => ({ value: f.op === "create" ? { h: 8 } : null })`);
  ok(c.got === "2" && JSON.stringify(c.ops) === JSON.stringify([["create", { path: "/cloud/a" }, 0], ["write", { h: 8, pos: 4 }, [8, 7]], ["size", { h: 8, size: 2 }, 0], ["sync", { h: 8 }, 0]]), "made and written: only those bytes, its size, its fsync; a mode or a time asks nothing", c);
  c = await asked(`(async () => { await fs.mkdir("/d", 0o755); await fs.rename("/a", "/d/b"); await fs.remove("/d/b", false); await fs.setattr("/c", { size: 0 }); })()`, `() => ({ value: null })`);
  ok(JSON.stringify(c.ops.map((o) => [o[0], ...Object.values(o[1])])) === JSON.stringify([["mkdir", "/cloud/d"], ["rename", "/cloud/a", "/cloud/d/b"], ["remove", "/cloud/d/b"], ["truncate", "/cloud/c", 0]]), "folders and names", c);
  c = await asked(`fs.getattr("/gone")`, `() => ({ code: "ENOENT", message: "no such file" })`);
  ok(c.got === "ENOENT: no such file", "the page's error is Linux's, by its name", c);
  // (answers the frame doesn't take: refused, and the operation still waits for a good one)
  await ev(`(__h.log.length = 0, __h.file = (f) => { for (const bad of [{ id: f.id }, { id: f.id, value: 1, bytes: new Uint8Array(1) }, { id: f.id, code: "no such", message: "" }, { id: f.id, bytes: "text" }]) __h.port.postMessage({ filed: bad }); return { value: { kind: "folder", size: 0, mtime: 1 } }; }, true)`);
  ok(/"dir"/.test(await fsop(`fs.getattr("/x")`)) && (await until(async () => (await ev("__h.log.filter((m) => m.refused?.why === 'malformed filed').length")) === 4)), "malformed answers: refused, one by one");
  await ev("__h.port.postMessage({ mount: { on: false } })");
  c = await asked(`fs.getattr("/x")`, "() => ({ value: 1 })");
  ok(/^EACCES/.test(c.got) && !c.ops.length, "no longer offered: refused in the frame, the page not asked", c);
  // (offered before Linux starts: there before the agent does; one that can't be mounted keeps no agent from starting)
  N = await started(99, "", true);
  ok(await until(() => steerOn(99)) && (await mounts()) === 1, "offered before Linux starts: mounted as it starts");
  N = await started(100, "globalThis.__noMount = true", true);
  ok(await until(() => steerOn(100)) && (await mounts()) === 0 && (await evalIn(N.X, "__fake.refused")) >= 1, "a Linux that can't mount it: the agent works without");
  await evalIn(N.X, "(globalThis.__noMount = false, true)"); await turn(101, "n1", "", "hello");
  ok(await until(async () => (await mounts()) === 1), "  ...and the next turn tries again: mounted (it was refused, say, as Linux was started from the terminal)");
  ok(await evalIn(N.X, "JSON.stringify(__fake.savers)") === '["root"]', "what is written goes to the disk at once: the loop that does it runs in each Linux, once, as root");

  // ---- a sign-in, or all of Linux, taken out of this browser
  /** Another tab of the same browser, as far as the Linux origin can tell: a second frame, with a port of its own. */
  const second = async () => {
    await ev(`(() => { const o = (window.__o = { log: [] }), f = Object.assign(document.createElement("iframe"), { allow: "cross-origin-isolated", src: __h.linux + "/linux/frame?second" });
      addEventListener("message", (e) => { if (e.source !== f.contentWindow) return; const ch = new MessageChannel(); o.port = ch.port1; ch.port1.onmessage = (m) => o.log.push(m.data); f.contentWindow.postMessage({ connect: { v: 1 } }, __h.linux, [ch.port2]); });
      document.body.append(f); return true; })()`);
    await until(() => ev("__o.log.some((m) => m.ready)"));
    return frameOf("/linux/frame?second");
  };
  let asks = 0;
  const forget = async (what, tab = "__h") => {
    const id = ++asks;
    await ev(`${tab}.port.postMessage({ forget: { id: ${id}, what: "${what}" } })`);
    await until(() => ev(`${tab}.log.some((m) => m.forgot?.id === ${id})`), 14000);
    return ev(`JSON.stringify(${tab}.log.filter((m) => m.forgot?.id === ${id}).map((m) => [m.forgot.ok, ...(m.forgot.ok ? [] : [m.forgot.why])]))`);
  };
  const OK = "[[true]]", not = (why) => JSON.stringify([[false, why]]);
  const page = async (before = "") => {
    contexts.clear();
    await send("Page.navigate", { url: APP + "/agents/" });
    await until(() => ev("__h.hello.length > 0"));
    const X = await frameOf("/linux/frame");
    await ev("(__h.connect(), true)");
    await until(() => ev("__h.log.some((m) => m.ready)"));
    if (before) await evalIn(X, `${before}; true`);
    return X;
  };
  const disks = (X) => evalIn(X, `(async () => { let n = (await indexedDB.databases()).filter((d) => d.name.startsWith("kwdisk:")).length; try { for await (const k of (await (await navigator.storage.getDirectory()).getDirectoryHandle("kwdisk")).keys()) n++; } catch {} return n; })()`);
  const fake = (X, what) => evalIn(X, `JSON.stringify(globalThis.__fake?.${what} ?? null)`);
  const asksIn = (tab) => until(() => ev(`${tab}.log.some((m) => m.status?.short === "Claude Code: sign in")`), 9000);
  site.answer = (a) => a;
  let X = await page();
  ok(await forget("disk") === OK && await disks(X) === 0 && await fake(X, "kernels") === "null", "all of Linux taken out of this browser: its disks are gone, and none was started for it", await disks(X));
  ok(await forget("claude") === OK && await fake(X, "kernels") === "null", "Claude's sign-in, with no disk here: nothing to take out, and Linux isn't started");
  await ev("(__h.log.length = 0, __h.port.postMessage({ forget: { id: 1, what: 'toString' } }), __h.port.postMessage({ forget: { id: 1, what: 'disk', all: true } }), true)");
  ok(await until(async () => (await ev("__h.log.filter((m) => m.refused?.why === 'malformed forget').length")) === 2), "another word for it, or more than it takes: refused");
  await turn(201, "f1", "", "wait");
  await until(() => steerOn(201));
  ok(await forget("claude") === not("busy") && await fake(X, "forgot") === "null", "Claude's sign-in while Claude Code is at work: busy, and nothing done");
  ok(await forget("codex") === OK && await fake(X, "forgot") === `["codex while one runs"]` && !(await finished(201)), "  ...Codex's is taken out, and Claude Code's turn goes on", await fake(X, "forgot"));
  await ev(`__h.port.postMessage({ interrupt: { turn: 201 } })`);
  await until(() => finished(201));
  await turn(202, "f1", "", "hello"); await until(() => finished(202, "completed"));
  await evalIn(X, "(__fake.forgot = [], __fake.syncs = 0, globalThis.__forgetFails = true)");
  await evalIn(X, "(__fake.syncs = 0, globalThis.__forgetFails = false, globalThis.__noSync = 1)");
  ok(await forget("claude") === not("failed"), "Claude's sign-in removed, but the disk couldn't be written: failed, for it's on the disk still");
  await evalIn(X, "(__fake.forgot = [], globalThis.__noSync = 0, globalThis.__signedOut = [], globalThis.__forgetFails = true)");
  await turn(204, "f1", "", "hello"); await until(() => finished(204, "completed"));
  ok(await fake(X, "live") === "1" && await forget("claude") === not("failed"), "Claude Code idle, and its sign-in can't be removed: said to have failed");
  await evalIn(X, "(__fake.syncs = 0, globalThis.__forgetFails = false, true)");
  ok(await forget("claude") === OK && await fake(X, "forgot") === `["claude"]` && await fake(X, "live") === "0" && +(await fake(X, "syncs")) > 0, "  ...asked again: its process is ended first, the sign-in gone, and the disk written", await fake(X, "forgot"));
  await ev("(__h.log.length = 0, true)"); await turn(203, "f1", "", "hello");
  ok(await asksIn("__h"), "  ...the next message to Claude asks for the sign-in again");
  await ev(`__h.port.postMessage({ interrupt: { turn: 203 } })`);

  // (no Linux here: started for it; and a second tab, which has none while this one does)
  X = await page();
  ok(await forget("claude") === OK && await fake(X, "forgot") === `["claude"]`, "a disk here and no Linux: it's started, and the sign-in taken off", await fake(X, "forgot"));
  const turnIn = (tab, id, chat, prompt, agent = "claude") => ev(`(${tab}.port.postMessage({ turn: { id: ${id}, chat: "${chat}", agent: "${agent}", model: "", effort: "", prompt: "${prompt}" } }), true)`);
  const endIn = async (tab, id, outcome = "") => { const f = `${tab}.log.find((m) => m.event?.turn === ${id} && m.event.draft.type === "turn_finished" && (!${JSON.stringify(outcome)} || m.event.draft.outcome === ${JSON.stringify(outcome)}))`; return until(() => ev(`!!${f}`), 9000); };
  const steerIn = (tab, id) => until(() => ev(`${tab}.log.some((m) => m.steerable?.turn === ${id} && m.steerable.on)`), 9000);
  const errorIn = (tab, id) => ev(`${tab}.log.find((m) => m.event?.turn === ${id} && m.event.draft.type === "turn_error")?.event.draft.message ?? ""`);
  const leave = async (tab) => { await ev(`(${tab}.log = ${tab}.log.filter((m) => !m.left), true)`); await ev(`(${tab}.port.postMessage({ leave: {} }), true)`); await until(() => ev(`${tab}.log.some((m) => m.left)`), 20000); return ev(`JSON.stringify(${tab}.log.filter((m) => m.left).map((m) => m.left.ok))`); };
  let Y = await second();
  await evalIn(X, "(__fake.forgot = [], globalThis.__signedOut = [], true)");
  await turnIn("__o", 210, "f2", "hello");
  ok(await endIn("__o", 210, "error") && await errorIn("__o", 210) === "Linux is open in another tab of this browser." && await fake(Y, "kernels") === "null", "one Linux in a browser: a message in a second tab starts none, not on a copy of the disk either, and says where it is", await errorIn("__o", 210));
  await turn(211, "f1", "", "wait"); await until(() => steerOn(211));
  ok(await forget("claude", "__o") === not("busy") && await fake(X, "forgot") === "[]", "Claude's sign-in taken out in one tab while Claude Code is at work in the other: busy");
  await turn(212, "f3", "", "hello", "codex"); await until(() => finished(212, "completed"));
  ok(await finished(212, "completed") && !(await finished(211)) && await fake(X, "kernels") === "1", "two agents at once in one tab, in two chats: one Linux, and one's answer doesn't wait for the other's");
  await ev(`__h.port.postMessage({ interrupt: { turn: 211 } })`); await until(() => finished(211));
  ok(await forget("claude", "__o") === OK && await fake(X, "forgot") === `["claude"]` && await fake(Y, "kernels") === "null", "  ...idle: taken off the disk by the tab that has it", await fake(X, "forgot"));
  await evalIn(X, "(__fake.forgot = [], globalThis.__forgetFails = true)");
  ok(await forget("claude", "__o") === not("failed"), "  ...the tab that has the disk couldn't: failed");
  await evalIn(X, "(globalThis.__forgetFails = false, globalThis.__signedOut = [], true)");

  // (Linux goes to the other tab)
  await turn(213, "f1", "", "wait"); await until(() => steerOn(213));
  await evalIn(X, "(__fake.syncs = 0, globalThis.__noSync = 1, true)");
  ok(await leave("__h") === "[false]" && !(await finished(213)) && await fake(X, "stopped") === "null" && await fake(X, "live") === "1", "another tab is to have Linux, and the disk can't be written: said, and nothing is ended, the agent works on");
  await turnIn("__o", 214, "f2", "hello");
  ok(await endIn("__o", 214, "error") && await fake(Y, "kernels") === "null", "  ...and the other tab doesn't get the disk");
  await evalIn(X, "(__fake.syncs = 0, globalThis.__noSync = 0, globalThis.__holdSync = new Promise((r) => { globalThis.__synced = r; }), true)");
  const going1 = leave("__h");
  await until(async () => await fake(X, "syncs") === "1"); await sleep(300);
  await turnIn("__o", 215, "f2", "hello");
  ok(!(await finished(213)) && await fake(X, "stopped") === "null" && await endIn("__o", 215, "error"), "while its disk is written, nothing is ended yet and no other tab has it");
  await evalIn(X, "(__synced(), globalThis.__holdSync = null, true)");
  ok(await going1 === "[true]" && await finished(213, "interrupted") && await fake(X, "stopped") === "true" && +(await fake(X, "syncs")) >= 2, "written: the agent's turn is ended, what it did last written too, Linux ended, and that said", await fake(X, "syncs"));
  await turnIn("__o", 216, "f2", "hello");
  ok(await endIn("__o", 216, "completed") && await fake(Y, "opts.disks[0].mode") === `"persistent"` && await fake(Y, "opts.disks[0].name") === await fake(X, "opts.disks[0].name"), "  ...the other tab's next message starts Linux there, on that same disk");
  await turn(217, "f1", "", "hello");
  ok(await until(() => finished(217, "error"), 9000) && await fake(X, "kernels") === "1", "  ...and the first tab has none now");
  ok(await leave("__h") === "[true]" && await leave("__o") === "[true]", "asked of a tab with no Linux: nothing to do; and of the other, idle: done");
  // (a Linux that can't be ended keeps the disk, whatever asked)
  X = await page(); Y = await second();
  await turn(230, "f1", "", "hello"); await until(() => finished(230, "completed"));
  await evalIn(X, "(globalThis.__noStop = true)");
  const said = [await leave("__h"), await forget("disk"), await forget("disk", "__o")];
  await turnIn("__o", 231, "f2", "hello");
  ok(JSON.stringify(said) === JSON.stringify(["[false]", not("failed"), not("failed")]) && await endIn("__o", 231, "error") && await fake(Y, "kernels") === "null" && await disks(X) === 1, "a Linux that can't be ended: said, to another tab and for all of it taken out; its disk isn't given to another, nor deleted", [said, await disks(X)]);
  let ended; await evalIn(X, "(globalThis.__noStop = false, globalThis.__holdStop = new Promise((r) => { globalThis.__end = r; }), true)");
  const going0 = leave("__h"); await until(async () => +(await fake(X, "stops")) === 4); await sleep(200);
  await turnIn("__o", 232, "f2", "hello");
  ended = [await endIn("__o", 232, "error"), await ev("!__h.log.some((m) => m.left)")];
  await evalIn(X, "(__end(), true)");
  ok(ended.every(Boolean) && await going0 === "[true]", "while it is being ended, the disk isn't let go of yet", [ended, await fake(X, "stops")]);
  // (both at the same moment; then one that is still starting)
  await Promise.all([evalIn(X, "(__fake.kernels = 0, true)"), evalIn(Y, "(globalThis.__fake && (__fake.kernels = 0), true)")]);
  await Promise.all([turn(218, "f1", "", "hello"), turnIn("__o", 218, "f2", "hello")]);
  await until(() => finished(218)); await endIn("__o", 218);
  const both = [await fake(X, "kernels"), await fake(Y, "kernels")].map((n) => n === "null" ? "0" : n).sort(), ends = [!!(await finished(218, "completed")), await ev(`__o.log.some((m) => m.event?.turn === 218 && m.event.draft.outcome === "completed")`)];
  ok(both.join() === "0,1" && ends[0] !== ends[1], "a message in two tabs at the same moment: exactly one of them gets the disk and answers", [both, ends]);
  X = await page("globalThis.__noCommand = true"); Y = await second();
  await turn(250, "f1", "", "hello"); const why250 = await until(() => finished(250, "error")) && await ev(`JSON.stringify(__h.log.filter((m) => m.event?.turn === 250).map((m) => m.event.draft.message))`);
  const ended250 = await fake(X, "stopped");
  await turnIn("__o", 251, "f2", "hello"); const free251 = await endIn("__o", 251, "completed"); await leave("__o");
  await evalIn(X, "(globalThis.__noCommand = false, true)"); await turn(252, "f1", "", "hello");
  ok(/no room for a command/.test(why250) && ended250 === "true" && free251 && await until(() => finished(252, "completed")) && await fake(X, "kernels") === "2", "a start that fails once Linux is there: said, that Linux ended, its disk let go of, and the next message starts anew", [why250, ended250, free251, await fake(X, "kernels")]);
  X = await page("globalThis.__noStop = true; globalThis.__holdKernel = new Promise((r) => { globalThis.__goOn = r; })"); Y = await second();
  await turn(240, "f1", "", "hello"); await until(async () => await fake(X, "kernels") === "1");
  const going3 = leave("__h"), going4 = forget("disk", "__o"); await sleep(300); await evalIn(X, "(__goOn(), true)");
  const stuck = [await going3, await going4];
  await turnIn("__o", 241, "f2", "hello");
  ok(stuck[0] === "[false]" && stuck[1] !== not("") && await endIn("__o", 241, "error") && await disks(X) === 1, "one that is starting and then can't be ended: said, and its disk isn't given to another, nor deleted", stuck);
  await turn(242, "f1", "", "hello");
  ok(await finished(242, "error") || await until(() => finished(242, "error"), 9000) && await fake(X, "kernels") === "1", "  ...and no second one is started beside it");
  X = await page("globalThis.__holdKernel = new Promise((r) => { globalThis.__goOn = r; })"); Y = await second();
  await turn(219, "f1", "", "hello"); await until(async () => await fake(X, "kernels") === "1");
  const going2 = leave("__h"); await sleep(300);
  await turnIn("__o", 219, "f2", "hello");
  ok(await endIn("__o", 219, "error") && await ev("!__h.log.some((m) => m.left)"), "asked while Linux starts: the disk isn't let go of before that start has ended itself");
  await evalIn(X, "(__goOn(), true)");
  ok(await going2 === "[true]" && await fake(X, "stopped") === "true", "  ...then it is");
  await turnIn("__o", 220, "f2", "wait");
  ok(await steerIn("__o", 220), "  ...and the other tab starts it");

  // (all of it: the other tab's Linux, another account's disk, a tab that doesn't let go)
  await evalIn(X, `new Promise((r) => { const q = indexedDB.open("kwdisk:sb-agents-00ff-v1"); q.onsuccess = () => { q.result.close(); r(true); }; })`);
  await evalIn(X, `(navigator.locks.request("sagebrush-linux-disk:sb-agents-00ff", () => new Promise((r) => { globalThis.__free = r; })), true)`);
  ok(await disks(X) === 2 && await forget("disk") === not("elsewhere") && await disks(X) === 2, "all of Linux, and a tab has a disk and doesn't let go of it: said, and no disk removed", await disks(X));
  ok(await endIn("__o", 220, "error") && await fake(Y, "stopped") === "true", "  ...the Linux of the other tab is ended, its turn with it");
  await evalIn(X, "(__free(), true)");
  site.answer = () => 401;
  ok(await forget("disk", "__o") === OK && await disks(X) === 0 && await evalIn(X, `Object.keys(localStorage).filter((k) => k.startsWith("lf-")).length`) === 0, "asked again, with nobody signed in: every account's disk is gone, and which conversation each chat had there");
  site.answer = (a) => a;
  await turn(221, "f1", "", "hello");
  ok(await until(() => finished(221, "completed"), 9000) && await disks(X) === 1 && await fake(X, "opts.disks[0].mode") === `"persistent"`, "the next message starts Linux anew, on a disk of its own", await disks(X));
  X = await page("globalThis.__holdKernel = new Promise((r) => { globalThis.__goOn = r; })");
  await turn(222, "f1", "", "hello");
  await until(async () => await fake(X, "kernels") === "1");
  const going = forget("disk");
  await sleep(500); await evalIn(X, "(__goOn(), true)");
  ok(await going === OK && await finished(222, "error") && await fake(X, "stopped") === "true" && await disks(X) === 0, "taken out while Linux starts: it ends as it's there, and leaves no disk", [await going, await disks(X)]);

  // ---- the loop that writes to the disk, in a real shell: only while something is unsaved, and within a second
  {
    const src = await Bun.file(new URL("./src/frame-client.js", import.meta.url)).text();
    const loop = /const SAVER = `([^`]*)`;/.exec(src)?.[1] ?? "", dir = mkdtempSync(join(tmpdir(), "sb-saver-")), at = (f) => join(dir, f);
    mkdirSync(join(dir, "bin")); writeFileSync(at("bin/sync"), `#!/bin/sh\necho "$@" >> "${at("synced")}"\n`, { mode: 0o755 });
    const stat = (n) => writeFileSync(at("vmstat"), `nr_free_pages 5\nnr_dirty ${n}\nnr_writeback 7\n`), synced = () => (existsSync(at("synced")) ? readFileSync(at("synced"), "utf8").trim().split("\n") : []);
    stat(0);
    const p = spawn("bash", ["-c", loop.replaceAll("/proc/vmstat", at("vmstat"))], { env: { PATH: `${at("bin")}:${process.env.PATH}` }, stdio: "ignore" });
    await sleep(1600); const idle = synced().length;
    stat(3); await sleep(1300); const busy = synced(); stat(0); await sleep(700); const then = synced().length; await sleep(1200);
    ok(loop.includes("/proc/vmstat") && idle === 0 && busy.length >= 1 && busy.length <= 3 && busy.every((l) => l === "-f /data") && synced().length === then && p.exitCode === null, "nothing unsaved: no sync; something is: Linux's disk synced within a second, till nothing is", [idle, busy, then, synced().length, p.exitCode]);
    writeFileSync(at("vmstat"), "nr_dirty 0\nnr_free_pages 5\nnr_writeback 7\n"); await sleep(1300);
    ok(synced().length > then, "  ...another line where that one was: synced all the same", [then, synced().length]);
    p.kill("SIGKILL"); rmSync(dir, { recursive: true, force: true });
  }
  // ---- what a phone's disk in IndexedDB is looked at for, in a real shell
  {
    const src = await Bun.file(new URL("./src/frame-client.js", import.meta.url)).text(), home = mkdtempSync(join(tmpdir(), "sb-look-")), old = new Date("2026-11-16T00:00:00Z");
    const LOOK = new Function(`return ${/const LOOK = (`(?:[^`\\]|\\.)*`);/.exec(src)?.[1]}`)().replaceAll("/etc/skel/.bashrc", join(home, "skel"));
    const put = (f, when = old) => { mkdirSync(join(home, "h", f, ".."), { recursive: true }); writeFileSync(join(home, "h", f), "x"); if (when) utimesSync(join(home, "h", f), when, when); };
    writeFileSync(join(home, "skel"), "x"); utimesSync(join(home, "skel"), old, old);
    const IMAGE = ["README", ".bashrc", ".profile", ".bash_logout"], look = async (...files) => {
      rmSync(join(home, "h"), { recursive: true, force: true }); for (const f of IMAGE) put(f); for (const f of files) put(...[f].flat());
      const p = spawn("bash", ["-c", LOOK], { env: { HOME: join(home, "h"), PATH: process.env.PATH }, stdio: ["ignore", "pipe", "pipe"] }); let out = ""; p.stdout.on("data", (b) => (out += b)); p.stderr.on("data", (b) => (out += `! ${b}`));
      return new Promise((r) => p.on("close", (c) => r(`${c} ${out.trim()}`)));
    };
    // (55e592e2, production's first: a .part of Claude Code, and Codex's package half unpacked)
    const none = [await look(), await look([".local/share/claude/versions/2.1.354.part", null], [".cache/codex-dl/codex.tgz", null], [".cache/codex-dl/package/vendor/x", null])];
    ok(none.every((x) => x === "0 "), "a disk nobody used, as the image made it, or with what a broken-off installation left: nothing of anybody's", none);
    const some = [await look(".claude/projects/-home-user/a.jsonl"), await look(".codex/sessions/2026/b.jsonl"), await look(".claude/.credentials.json"), await look(".local/share/claude/versions/2.1.354"), await look("notes.txt"), await look(["README", new Date()]), await look([".bashrc", new Date()])];
    ok(some.every((x) => /^0 \.\/.+/.test(x)), "  ...a conversation (its chat cleared, its sign-in taken off), a sign-in, an agent that is all there, a file of the person's with an old date, a changed one of the image's: each is somebody's", some);
    rmSync(home, { recursive: true, force: true });
  }
  // ---- the script that takes a sign-in off, in a real shell
  {
    const src = await Bun.file(new URL("./src/frame-client.js", import.meta.url)).text(), cut = (from, to) => src.slice(src.indexOf(from), src.indexOf(to, src.indexOf(from)));
    const { SIGN_IN, forgetScript } = new Function(`${cut("const SIGN_IN = {", "// (its processes first")}\n${cut("const forgetScript =", "const working =")}; return { SIGN_IN, forgetScript };`)();
    const home = mkdtempSync(join(tmpdir(), "sb-forget-")), at = (f) => join(home, f);
    // (sync: a stand-in, for the real one writes out all of the computer the test runs on)
    mkdirSync(join(home, "bin")); writeFileSync(at("bin/sync"), `#!/bin/sh\necho x >> "$HOME/synced"\n`, { mode: 0o755 });
    const run = (script) => new Promise((r) => { const p = spawn("bash", ["-c", script], { env: { HOME: home, PATH: `${at("bin")}:${process.env.PATH}` } }); let err = ""; p.stderr.on("data", (b) => (err += b)); p.on("exit", (c) => r({ c, err })); });
    for (const d of [".claude/backups", ".claude/projects/x", ".codex/sessions", ".local/share/claude/versions", ".local/lib/codex-0.177.4/bin"]) mkdirSync(join(home, d), { recursive: true });
    const its = [".claude/.credentials.json", ".claude.json", ".claude.json.backup", ".claude/backups/.claude.json.backup.17"], stays = [".claude/settings.json", ".claude/projects/x/a.jsonl", ".codex/auth.json", ".codex/config.toml", ".codex/sessions/b.jsonl"];
    for (const f of [...its, ...stays]) writeFileSync(at(f), "secret");
    writeFileSync(at("elsewhere"), "kept");
    symlinkSync(at("elsewhere"), at(".claude/backups/link"));
    const bins = { claude: at(".local/share/claude/versions/2.1.354"), codex: at(".local/lib/codex-0.177.4/bin/codex") };
    for (const b of Object.values(bins)) { copyFileSync("/bin/bash", b); chmodSync(b, 0o755); }
    const procs = Object.fromEntries(Object.entries(bins).map(([k, b]) => { const p = spawn(b, ["-c", "read it"], { stdio: ["pipe", "ignore", "ignore"] }); const o = { p, over: false }; p.on("exit", () => { o.over = true; }); return [k, o]; }));
    await sleep(200);
    const ran = !procs.claude.over && !procs.codex.over;
    const a = await run(forgetScript(SIGN_IN.claude)); await sleep(100);
    ok(a.c === 0 && existsSync(at("synced")) && !its.some((f) => existsSync(at(f))) && !existsSync(at(".claude/backups/link")) && stays.every((f) => existsSync(at(f))) && readFileSync(at("elsewhere"), "utf8") === "kept", "the script, for Claude: its tokens, its settings that name the account and their copies are gone, the rest is there", a);
    ok(ran && procs.claude.over && !procs.codex.over, "  ...a Claude Code that ran is ended, Codex isn't", [ran, procs.claude.over, procs.codex.over]);
    const b = await run(forgetScript(SIGN_IN.codex)); await sleep(100);
    ok(b.c === 0 && !existsSync(at(".codex/auth.json")) && existsSync(at(".codex/sessions/b.jsonl")) && procs.codex.over, "  ...for Codex: its tokens gone, its conversations there, its process ended", b);
    const twice = await run(forgetScript(SIGN_IN.claude));
    ok(twice.c === 0, "  ...with nothing left to take off: fine", twice);
    mkdirSync(join(home, ".codex/auth.json"));
    ok((await run(forgetScript(SIGN_IN.codex))).c === 3, "  ...one that can't be removed: it says so");
    for (const o of Object.values(procs)) if (!o.over) o.p.kill("SIGKILL");
    rmSync(home, { recursive: true, force: true });
  }
  // ---- a program installed: its file asked for in pieces as Linux reads it, never held whole; and what a bad connection does
  {
    const PIECE = 4 << 20, HALF = 20 * PIECE;
    /** Codex installed in a fresh page, with that trouble: what Linux read, what was asked of the server, what was said. */
    const install = async (id, t, before = "") => {
      trouble = t; pieces.length = 0;
      const X = (await started(id, `globalThis.__fresh = true; ${before}`)).X, tokens = site.made;
      await turn(id + 100, "n9", "", "hello", "codex");
      await until(() => finished(id + 100), 60000);
      return { read: JSON.parse(await evalIn(X, "JSON.stringify(__fake.read ?? null)")), pieces: [...pieces], tokens: site.made - tokens, end: JSON.stringify(await outcome(id + 100)), said: JSON.parse(await ev("JSON.stringify(__h.log.filter((m) => m.status).map((m) => m.status.text))")), took: await evalIn(X, "__fake.codexPrompts.length") };
    };
    const whole = (r) => r.read?.n === TGZ && r.read.wrong === 0 && !r.read.code && r.took === 1;
    const follows = (r) => r.pieces.every(([a, b], i) => a < b && b - a <= PIECE && b <= TGZ && (i === 0 ? a === 0 : a === r.pieces[i - 1][1]));
    const brief = (r) => ({ ...r, pieces: [r.pieces.length, r.pieces.slice(18, 24)], said: r.said.slice(-4) });
    let r = await install(110, null);
    ok(whole(r) && r.read.size === TGZ && r.read.ro === true && follows(r) && r.pieces.length === Math.ceil(TGZ / PIECE), "Codex installed: its file asked for in pieces of 4 MiB, each once and in order, and Linux read it whole and right", brief(r));
    ok(r.read.back === "EIO", "  ...what was read is let go: going back to the start is an error, never wrong bytes", r.read);
    ok(r.said.some((s) => /^Installing Codex 0\.177\.4… 80 of 159 MB$/.test(s) || /… \d+ of 159 MB$/.test(s)), "  ...the person sees how far it is", r.said.slice(-5));
    const once = (what) => { let done = false; return (a) => { if (a !== HALF || done) return null; done = true; return what; }; };
    r = await install(111, once({ cut: 1 << 20 }));
    ok(whole(r) && r.pieces.some(([a, b]) => a === HALF + (1 << 20) && b === HALF + PIECE) && r.said.some((s) => /85 of 159 MB: the connection is lost, trying again$/.test(s)), "a connection cut inside a piece: said, and it goes on at the byte it stopped at", brief(r));
    r = await install(112, once({ cut: 1000, quiet: true }), "{ const real = globalThis.setTimeout; globalThis.setTimeout = (f, ms, ...a) => real(f, ms === 20000 ? 400 : ms, ...a); }");
    ok(whole(r) && r.pieces.some(([a]) => a === HALF + 1000), "a server that falls silent: asked again after a while, never waited for without end", brief(r));
    let no = 0;
    r = await install(113, (a) => (a === HALF && no++ < 2 ? { status: 503 } : null));
    ok(whole(r) && r.pieces.filter(([a]) => a === HALF).length === 3, "a server's error, twice: asked again, and it goes on", brief(r));
    r = await install(114, once({ status: 401 }));
    ok(whole(r) && r.tokens >= 1, "the frame's session has lapsed: another token, and it goes on", brief(r));
    for (const [id, what, says, why] of [[115, () => ({ status: 404 }), "84 of 159 MB (HTTP 404)", "a refusal"], [116, () => ({ more: 10 }), "of 159 MB (more came than was asked for)", "more than was asked for"]]) {
      r = await install(id, (a) => (a === HALF ? what() : null));
      ok(r.read?.code === "EIO" && r.took === 0 && r.pieces.filter(([a]) => a >= HALF).length === 1 && r.end.includes(`${says}.`) && r.end.includes("the download stopped at 8"), `${why}: not asked again, nothing installed, and the turn says where it stopped and why`, brief(r));
    }
    // (Claude Code's sign-in is in the terminal meanwhile, and a turn waits for it)
    await started(118, "globalThis.__fresh = true; globalThis.__signedOut = ['claude'];");
    const asking = await until(() => ev("__h.log.some((m) => m.status?.short === 'Claude Code: sign in') && __h.log.filter((m) => m.show).at(-1)?.show.on === true"));
    trouble = (a) => (a === HALF ? { status: 404 } : null);
    await turn(119, "n9", "", "hello", "codex");
    const failed = await until(() => finished(119, "error"), 60000); await sleep(200);
    const last = JSON.parse(await ev("JSON.stringify([__h.log.filter((m) => m.show).at(-1).show.on, __h.log.filter((m) => m.status).at(-1).status.short])"));
    ok(asking && failed && !(await finished(118)) && last[0] === true && last[1] === "Claude Code: sign in", "one agent can't be installed while the other's sign-in is open: that stays in sight, with its own words", [asking, failed, last]);
    // (what couldn't be installed is said in the chat, with its Retry there; the terminal doesn't open over it, and its own Try
    //  again, or opening it, installs it)
    r = await install(117, (a) => (a === HALF ? { status: 404 } : null));
    const covers = await ev("__h.log.filter((m) => m.show).at(-1)?.show.on");
    trouble = null; pieces.length = 0; await ev("(__h.log.length = 0, __h.port.postMessage({ terminal: {} }), true)");
    ok(r.took === 0 && covers === false && await until(() => ev("__h.log.some((m) => /^Codex 0\\.177\\.4 .*signed in and running|^Codex is signed in|Codex .*is signed in/.test(m.status?.text ?? ''))"), 60000) && pieces.length === Math.ceil(TGZ / PIECE), "not installed: the terminal doesn't open over the chat's Retry; Try again in its window installs it, from the start", [covers, pieces.length, await ev("JSON.stringify(__h.log.filter((m) => m.status).map((m) => m.status.text).slice(-4))")]);
  }
  // ---- nothing is waited for without end: each wait here made short (its clock's step, 1/60 of it), and what the turn says then
  {
    const quick = (ms) => `{ const real = globalThis.setInterval; globalThis.setInterval = (f, t, ...a) => real(f, t === ${ms} / 60 ? 20 : t, ...a); }`;
    const ends = async (id, words) => (await until(() => finished(id, "error"), 15000)) && JSON.stringify(await outcome(id)).includes(words);
    const has = (X, what) => evalIn(X, what);
    let N = await started(700, `${quick(30000)} { const real = globalThis.fetch; globalThis.fetch = (u, o) => (String(u).includes("/api/relay/token") ? new Promise((_, no) => o.signal.addEventListener("abort", () => { globalThis.__cut = true; no(o.signal.reason); })) : real(u, o)); }`);
    ok(await ends(700, "Sagebrush's site didn't answer within 30 seconds.") && await has(N.X, "__cut === true && !globalThis.__fake?.kernels"), "the site says nothing: the turn ends and says so, and nothing is started", await outcome(700));
    for (const [id, path] of [[728, "/api/relay/token"], [729, "/linux/session"]]) {
      N = await started(id, `${quick(30000)} { const real = globalThis.fetch; globalThis.fetch = (u, o) => (String(u).includes("${path}") ? Promise.resolve(new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode("{")); } }), { status: 200 })) : real(u, o)); }`);
      ok(await ends(id, "Sagebrush's site didn't answer within 30 seconds.") && await has(N.X, "!globalThis.__fake?.kernels"), `  ...it begins to answer, and stops in the middle (${path}): the same`, await outcome(id));
    }
    N = await started(702, `${quick(360000)} globalThis.__holdKernel = new Promise((r) => { globalThis.__goKernel = r; });`);
    ok(await ends(702, "Linux didn't start within 6 minutes."), "Linux doesn't start: the turn ends and says so", await outcome(702));
    await turn(703, "n1", "", "hello");
    ok(await ends(703, "couldn't be ended") && await has(N.X, "__fake.kernels") === 1, "  ...it may come yet, so no second one is started on its disk", [await outcome(703), await has(N.X, "__fake.kernels")]);
    await evalIn(N.X, "(globalThis.__holdKernel = null, __goKernel(), true)");
    const gone = await until(() => has(N.X, "__fake.stops === 1"), 3000); await sleep(100);
    await turn(704, "n1", "", "hello");
    ok(gone && await until(() => finished(704, "completed"), 10000) && await has(N.X, "__fake.kernels") === 2, "  ...it came late: ended, and the next message starts another", await outcome(704));
    N = await started(706, `${quick(60000)} globalThis.__deaf = true;`);
    ok(await ends(706, "Linux in this tab doesn't answer."), "Linux stops answering as the sign-in is looked for: said, and it isn't taken for a missing sign-in", await outcome(706));
    N = await started(708, `${quick(60000)} globalThis.__holdSpawn = new Promise((r) => { globalThis.__goSpawn = r; });`);
    const none = await ends(708, "Linux in this tab doesn't answer."), kills = await has(N.X, "__fake.kills");
    await evalIn(N.X, "(globalThis.__holdSpawn = null, __goSpawn(), true)");
    ok(none && await until(() => has(N.X, `__fake.kills === ${kills} + 1 && __fake.live === 0`), 3000), "Claude Code isn't started: said; and one that comes late is ended", await outcome(708));
    N = await started(710, `${quick(240000)} globalThis.__mute = true;`);
    ok(await ends(710, "Claude Code started, but said nothing for 4 minutes.") && await has(N.X, "__fake.live") === 0, "Claude Code started, and silent: the turn ends and says so, and that one is ended", await outcome(710));
    await evalIn(N.X, "(globalThis.__mute = false, true)"); await turn(711, "n1", "", "hello");
    ok(await until(() => finished(711, "completed"), 10000), "  ...the next message has another", await outcome(711));
    await turn(712, "n1", "", "wait"); await until(() => steerOn(712)); await sleep(2500);
    ok(!(await finished(712)), "  ...one that has answered, and then works for longer than that: left at work", await outcome(712));
    for (const [id, mute, what] of [[714, "true", "Codex started, and silent"], [716, '"turn/start"', "Codex that doesn't take the message"]]) {
      N = await started(id, `${quick(240000)} globalThis.__mute = ${mute};`);
      await turn(id + 1, "n9", "", "hello", "codex");
      const said = await ends(id + 1, "Codex started, but said nothing for 4 minutes.");
      await evalIn(N.X, "(globalThis.__mute = false, true)"); await turn(id + 50, "n9", "", "hello", "codex");
      ok(said && await until(() => finished(id + 50, "completed"), 10000), `${what}: said, and the next message has another`, [await outcome(id + 1), await outcome(id + 50)]);
    }
    trouble = null;
    N = await started(720, `${quick(300000)} globalThis.__fresh = globalThis.__copies = true;`);
    await turn(721, "n9", "", "hello", "codex");
    ok(await ends(721, "wasn't installed: nothing moved for 5 minutes.") && await has(N.X, "__fake.cut === true"), "nothing moves as Codex is installed: the turn ends and says so, and what ran in Linux is ended", await outcome(721));
    await evalIn(N.X, "(globalThis.__copies = false, true)"); await turn(722, "n9", "", "hello", "codex");
    ok(await until(() => finished(722, "completed"), 60000), "  ...the next message installs it", await outcome(722));
    // (all of it is there, and it's checked and unpacked: that says nothing till it's done)
    N = await started(730, `${quick(300000)} ${quick(900000).replaceAll("real", "real2").replace("? 20 :", "? 60 :")} globalThis.__fresh = true; globalThis.__unpacks = 2000;`);
    await turn(731, "n9", "", "hello", "codex");
    ok(await until(() => finished(731), 60000) && await finished(731, "completed"), "its last step takes longer than a download may stand still: waited for", await outcome(731));
    trouble = (a) => (a === 20 * (4 << 20) ? { slow: true } : null);
    N = await started(724, `${quick(300000)} globalThis.__fresh = true;`);
    await turn(725, "n9", "", "hello", "codex");
    ok(await until(() => finished(725), 60000) && await finished(725, "completed") && await has(N.X, "__fake.read.n === __fake.read.size && __fake.read.wrong === 0"), "a very slow connection, less than a piece in all that time: what comes, however little, is movement, and it's installed", await outcome(725));
    const small = JSON.parse(await ev(`JSON.stringify(__h.log.filter((m) => / 84 of 159 MB$/.test(m.status?.text ?? "")).map((m) => m.status.frac))`));
    ok(small.length >= 3 && small.length <= 6 && small.every((f, i) => !i || f > small[i - 1]), "  ...and the page is told so every 2 s, though the words stay the same", small);
    trouble = null;
  }
  // ---- where the disk is kept, and one Linux in a browser
  {
    const wipe = async (X) => evalIn(X, `(async () => { for (const d of await indexedDB.databases()) if (d.name.startsWith("kwdisk:")) await new Promise((r) => { const q = indexedDB.deleteDatabase(d.name); q.onsuccess = q.onerror = r; }); await (await navigator.storage.getDirectory()).removeEntry("kwdisk", { recursive: true }).catch(() => {}); for (const k of Object.keys(localStorage)) if (k.startsWith("lf-disk-")) localStorage.removeItem(k); return true; })()`);
    const kept = (X) => evalIn(X, `(async () => { const inIdb = (await indexedDB.databases()).filter((d) => d.name.startsWith("kwdisk:")).length; let files = 0; try { for await (const k of (await (await navigator.storage.getDirectory()).getDirectoryHandle("kwdisk")).keys()) files++; } catch {} return JSON.stringify([__fake.opts?.disks[0].backend ?? null, __fake.opts?.disks[0].mode ?? null, inIdb, files]); })()`);
    let N = await started(130); await until(() => finished(130) || steerOn(130)); await wipe(N.X);
    N = await started(131); await until(() => steerOn(131));
    ok(await kept(N.X) === '["opfs","persistent",0,1]', "a new disk: in the browser's file storage, nothing of it in IndexedDB", await kept(N.X));
    N = await started(132); await until(() => steerOn(132));
    ok(await kept(N.X) === '["opfs","persistent",0,1]', "  ...the next time, that one", await kept(N.X));
    const old = (X, how) => evalIn(X, `(async () => { const name = "kwdisk:" + __fake.opts.disks[0].name + "-v1"; await new Promise((r) => { const q = indexedDB.${how}; q.onsuccess = () => { q.result?.close?.(); r(); }; }); return true; })()`);
    await old(N.X, "open(name)");
    N = await started(139); await until(() => steerOn(139));
    ok(await kept(N.X) === '["opfs","persistent",1,1]', "an older page has made an empty disk in IndexedDB since: the one in the file storage is opened all the same, and the other left alone", await kept(N.X));
    await evalIn(N.X, `(() => { for (const k of Object.keys(localStorage)) if (k.startsWith("lf-disk-")) localStorage.removeItem(k); return true; })()`);
    N = await started(140); await until(() => steerOn(140));
    ok(await kept(N.X) === '["opfs","persistent",1,1]', "  ...also where the browser no longer remembers where it was made", await kept(N.X));
    await old(N.X, "deleteDatabase(name)");
    N = await started(133, "globalThis.__noFiles = true");
    await until(() => finished(133));
    ok(/doesn't open its private storage now/.test(JSON.stringify(await outcome(133))) && await evalIn(N.X, "__fake.kernels ?? 0") === 0, "  ...the file storage can't be opened just now: said, and no new, empty disk is made in its place", [JSON.stringify(await outcome(133)), await kept(N.X)]);
    N = await started(134, "globalThis.__noWorkerFiles = true"); await until(() => finished(134));
    ok(/doesn't open its private storage now/.test(JSON.stringify(await outcome(134))) && JSON.parse(await kept(N.X))[2] === 0, "  ...nor where only Linux's worker isn't let use it");
    ok(await evalIn(N.X, "__fake.kernels === 1 && __fake.stops === 1"), "  ...and the Linux that started on an empty disk in memory is ended", await evalIn(N.X, "JSON.stringify([__fake.kernels, __fake.stops ?? 0])"));
    await wipe(N.X);
    N = await started(135, "globalThis.__noFiles = true"); await until(() => steerOn(135));
    ok(await kept(N.X) === '["idb","persistent",1,0]', "a browser with no file storage: IndexedDB, and not a word about it", await kept(N.X));
    N = await started(136); await until(() => steerOn(136));
    ok(await kept(N.X) === '["idb","persistent",1,0]', "a disk that is in IndexedDB is opened there, also where there's file storage: no second one", await kept(N.X));
    // (a phone, whose page was ended as it installed an agent on such a disk)
    const PHONE = `globalThis.__deviceMiB = 512; ${IPHONE}`;
    N = await started(141, PHONE); await until(() => steerOn(141));
    ok(await kept(N.X) === '["idb","persistent",1,0]', "  ...on a phone too, once an agent has begun a conversation there", await kept(N.X));
    await evalIn(N.X, `(() => { for (const k of Object.keys(localStorage)) if (/^lf-(chat|used)-/.test(k)) localStorage.removeItem(k); return true; })()`);
    N = await started(142, "globalThis.__deviceMiB = 512"); await until(() => steerOn(142));
    ok(await kept(N.X) === '["idb","persistent",1,0]', "  ...on a computer, a small one too, also before that", await kept(N.X));
    await evalIn(N.X, `(() => { for (const k of Object.keys(localStorage)) if (k.startsWith("lf-chat-")) localStorage.removeItem(k); return true; })()`);
    N = await started(145, PHONE); await until(() => steerOn(145));
    ok(await kept(N.X) === '["idb","persistent",1,0]', "  ...on a phone, signed in there and its chats cleared since: still that one", await kept(N.X));
    // (as 55e592e2 leaves it, production's first: no mark of any kind, and a chat that was cleared is gone from here)
    const unmarked = () => evalIn(N.X, `(() => { for (const k of Object.keys(localStorage)) if (/^lf-(chat|used|disk)-/.test(k)) localStorage.removeItem(k); return true; })()`);
    const looks = () => evalIn(N.X, `JSON.stringify([__fake.looks ?? 0, __fake.kernels, __fake.stops ?? 0, (globalThis.__wrote ?? "").includes("earlier Linux")])`);
    await unmarked();
    N = await started(146, `${PHONE}; globalThis.__onDisk = "./.claude/projects/-home-user/a.jsonl\\n";`); await until(() => steerOn(146));
    ok(await kept(N.X) === '["idb","persistent",1,0]' && await looks() === "[1,1,0,false]", "a phone, an agent's conversation is on the disk, its chat cleared and its sign-in taken off, and nothing here says so: the disk is looked at, and stays in use", [await kept(N.X), await looks()]);
    await evalIn(N.X, `(() => { for (const k of Object.keys(localStorage)) if (k.startsWith("lf-chat-")) localStorage.removeItem(k); return true; })()`);
    N = await started(147, PHONE); await until(() => steerOn(147));
    ok(await kept(N.X) === '["idb","persistent",1,0]' && await looks() === "[0,1,0,false]", "  ...and isn't looked at again", [await kept(N.X), await looks()]);
    await unmarked();
    N = await started(148, `${PHONE}; globalThis.__noLook = true;`); await until(() => steerOn(148));
    ok(await kept(N.X) === '["idb","persistent",1,0]' && await looks() === "[1,1,0,false]", "  ...it can't be looked at: in doubt, the disk stays in use", [await kept(N.X), await looks()]);
    await unmarked();
    N = await started(149, `${PHONE}; globalThis.__noWorkerFiles = true;`); await until(() => steerOn(149));
    ok(await kept(N.X) === '["idb","persistent",1,0]' && await looks() === "[1,3,2,false]", "  ...nobody used it, but the file storage is refused to Linux's worker: it's opened again, and nothing is said of a new one", [await kept(N.X), await looks()]);
    await unmarked();
    N = await started(150, `${PHONE}; globalThis.__noStop = true;`); await until(() => finished(150));
    ok(/couldn't be ended/.test(JSON.stringify(await outcome(150))) && await evalIn(N.X, "__fake.kernels") === 1 && JSON.parse(await kept(N.X))[3] === 0, "  ...looked at, and that Linux can't be ended: said, and no other is started", [await outcome(150), await kept(N.X)]);
    await unmarked();
    N = await started(143, PHONE); await until(() => steerOn(143));
    ok(await kept(N.X) === '["opfs","persistent",1,1]' && JSON.parse(await looks()).slice(0, 3).join() === "1,2,1", "a phone's disk in IndexedDB that nobody used: looked at, and ended; a new one in the file storage, and the old one is left as it is", [await kept(N.X), await looks()]);
    const told = () => evalIn(N.X, `(globalThis.__wrote ?? "").includes("earlier Linux are kept; this one is new.")`);
    ok(await told(), "  ...the terminal says so");
    N = await started(144, PHONE); await until(() => steerOn(144));
    ok(await kept(N.X) === '["opfs","persistent",1,1]', "  ...the next time, the new one", await kept(N.X));
    ok(!(await told()), "  ...and nothing more is said of it");
    // (Codex's: Claude Code is at work)
    const signOut = async (id) => { await ev(`(__h.port.postMessage({ forget: { id: ${id}, what: "codex" } }), true)`); await until(() => ev(`__h.log.some((m) => m.forgot?.id === ${id})`)); return ev(`JSON.stringify(__h.log.find((m) => m.forgot?.id === ${id})?.forgot)`); };
    const both = [await signOut(1), await evalIn(N.X, "JSON.stringify(__fake.forgot ?? null)"), await kept(N.X)];
    ok(both[0] === '{"id":1,"ok":false,"why":"earlier"}' && both[1] === '["codex while one runs"]' && both[2] === '["opfs","persistent",1,1]', "  ...signed out there: taken off the new disk, and never said to be done while the earlier one is kept", both);
    await old(N.X, "deleteDatabase(name)");
    ok(await signOut(2) === '{"id":2,"ok":true}', "  ...without an earlier one: done");
    // (a disk the browser doesn't let Linux open or write: the SDK says nothing of it, but in its disk's state)
    const marks = () => evalIn(N.X, `Object.keys(localStorage).filter((k) => /^lf-(chat|used|disk)-/.test(k)).map((k) => k.slice(3, 7)).sort().join()`);
    const failed = async (id, re) => re.test(JSON.stringify(await outcome(id))) && await evalIn(N.X, "__fake.kernels === (__fake.stops ?? 0)");
    const UNOPENED = /doesn't open its private storage now/;
    await wipe(N.X); await unmarked();
    N = await started(151, "globalThis.__noFiles = true"); await until(() => steerOn(151)); await unmarked();
    N = await started(152, `${PHONE}; globalThis.__noWorkerIdb = true;`); await until(() => finished(152));
    ok(await failed(152, UNOPENED) && await marks() === "" && await looks() === "[0,1,1,false]" && JSON.parse(await kept(N.X)).slice(2).join() === "1,0", "a phone's earlier disk that can't be opened: said, never taken for one that nobody used, nothing marked, and no new one made", [await outcome(152), await marks(), await looks(), await kept(N.X)]);
    N = await started(153, `${PHONE}; globalThis.__onDisk = "./notes.txt\\n";`); await until(() => steerOn(153));
    ok(await kept(N.X) === '["idb","persistent",1,0]' && await looks() === "[1,1,0,false]", "  ...the next time, that one", [await kept(N.X), await looks()]);
    N = await started(154, "globalThis.__noFiles = globalThis.__noWorkerIdb = true"); await until(() => finished(154));
    ok(await failed(154, UNOPENED), "  ...on a computer: said too, and nobody goes on without it", await outcome(154));
    N = await started(155, "globalThis.__noFiles = globalThis.__otherVersion = true"); await until(() => finished(155));
    ok(await failed(155, /disk is from another version of this page/), "  ...it's of another version: said as that", await outcome(155));
    await wipe(N.X); await unmarked();
    N = await started(156, "globalThis.__noFiles = globalThis.__noWorkerIdb = globalThis.__noInfo = true"); await until(() => finished(156));
    ok(await failed(156, UNOPENED), "  ...no answer to whether there is one: as if there were", await outcome(156));
    const FULL = "globalThis.__noWorkerFiles = globalThis.__noWorkerIdb = true", GONE = "is gone once this page is closed or loaded again";
    N = await started(157, FULL); await until(() => steerOn(157));
    const words = async () => [(await evalIn(N.X, `(globalThis.__wrote ?? "").replace(/\\s+/g, " ")`)).includes(GONE), await ev(`__h.log.some((m) => m.status?.text?.includes(${JSON.stringify(GONE)}))`), await ev(`JSON.stringify(__h.log.filter((m) => m.lasts))`)].join();
    ok(await words() === 'true,true,[{"lasts":{"on":false}}]' && await evalIn(N.X, "JSON.stringify([__fake.kernels, __fake.stops])") === "[2,1]", "no disk yet, and the browser keeps none (its storage is full): Linux runs, and the terminal and the page say that it's gone with the page, which says it in each chat", [await words(), await looks()]);
    ok(await marks() === "", "  ...and nothing here says later that it was used, or which conversation was on it", await marks());
    N = await started(158); await until(() => steerOn(158));
    ok(await kept(N.X) === '["opfs","persistent",0,1]' && await words() === 'false,false,[{"lasts":{"on":true}}]' && await evalIn(N.X, `!__fake.spawns.some((s) => s.args?.includes?.("--resume"))`), "  ...the next time there is room: a disk that is kept, not a word of it, and the chat's agent begins anew", [await kept(N.X), await words()]);
    const conversation = () => evalIn(N.X, `localStorage.getItem("lf-chat-n1")`), had = await conversation();
    await wipe(N.X);
    N = await started(159, FULL); await until(() => steerOn(159));
    ok(JSON.parse(had).claudeStarted === true && !(await evalIn(N.X, `__fake.spawns.some((s) => s.args?.includes?.("--resume"))`)) && await conversation() === had, "  ...a chat with a conversation on another disk: a new one on this Linux, and what is known of the other stays as it is", [had, await conversation()]);
    await evalIn(N.X, `new BroadcastChannel("sagebrush-linux-forget").postMessage({ ask: "all", what: "disk" })`); await until(() => ev(`__h.log.filter((m) => m.lasts).length > 1`));
    ok(await words() === 'true,true,[{"lasts":{"on":false}},{"lasts":{"on":true}}]' && await conversation() === had, "  ...that Linux ended: nothing is there any more that would go with the page, and that is told", await words());
    await wipe(N.X);
    N = await started(137, "globalThis.__noWorkerFiles = true"); await until(() => steerOn(137));
    ok(await kept(N.X) === '["idb","persistent",1,0]', "no disk yet, and the file storage is refused to Linux's worker only: IndexedDB", await kept(N.X));
    // (a second tab, as far as the Linux origin can tell)
    await ev(`(() => { const o = (window.__o = { log: [] }), f = Object.assign(document.createElement("iframe"), { allow: "cross-origin-isolated", src: __h.linux + "/linux/frame?second" });
      addEventListener("message", (e) => { if (e.source !== f.contentWindow) return; const ch = new MessageChannel(); o.port = ch.port1; ch.port1.onmessage = (m) => o.log.push(m.data); f.contentWindow.postMessage({ connect: { v: 1 } }, __h.linux, [ch.port2]); });
      document.body.append(f); return true; })()`);
    await until(() => ev("__o.log.some((m) => m.ready)"));
    const Y = await frameOf("/linux/frame?second");
    await ev(`(__o.port.postMessage({ turn: { id: 138, chat: "f2", agent: "claude", model: "", effort: "", prompt: "hello" } }), true)`);
    await until(() => ev("__o.log.some((m) => m.event?.draft.type === 'turn_finished')"));
    ok(await ev("__o.log.find((m) => m.event?.draft.type === 'turn_error')?.event.draft.message") === "Linux is open in another tab of this browser." && await evalIn(Y, "globalThis.__fake?.kernels ?? 0") === 0, "a second tab: it says where Linux is, and never starts one on an empty disk or a copy");
  }
  // (every page of this test: what the frame asked of a Linux, its terminals, programs and mounts, the SDK has)
  ok(await evalIn(await frameOf("/linux/frame"), 'localStorage.getItem("test-missing")') === null, "nothing was asked of the SDK that it doesn't have", await evalIn(await frameOf("/linux/frame"), 'localStorage.getItem("test-missing")'));
  code = failures ? 1 : 0;
} catch (e) {
  console.log("FAIL " + (e?.stack ?? e));
  failures++;
} finally {
  chrome.kill("SIGKILL");
  relayServer.stop(true); app.stop(true); linux.stop(true); other.stop(true);
  try { rmSync(profile, { recursive: true, force: true }); } catch {}
}
console.log(failures ? `${failures} of ${count} FAILED` : `all ${count} passed`);
/** The kernel's worker of the stand-in SDK above (it goes there as text). */
function guest() {
  let ws;
  const text = new TextEncoder(), said = (e) => (typeof e.data === "string" ? e.data : new TextDecoder().decode(e.data));
  onmessage = ({ data: m }) => {
    if (m.send) return ws.send(text.encode(m.send));
    if (m.close) return ws.close();
    const { n, at } = m, tell = (x) => postMessage({ n, ...x });
    addEventListener("error", (e) => { e.preventDefault(); tell({ reported: e.message.replace(/^Uncaught (Error: )?/, "") }); }, { once: true });
    ws = new WebSocket(m.url);
    ws.binaryType = "arraybuffer";
    const got = (e) => tell({ got: said(e), ...(e.target === ws ? {} : { target: "another" }) });
    const closed = (e) => tell({ closed: e.code, state: ws.readyState, ...(at?.startsWith("early close") ? { clean: e.wasClean } : {}) });
    const does = {
      close: () => { ws.close(); tell({ closing: ws.readyState }); },
      "send by the event": (e) => e.target.send(text.encode("by the event")),
      "listen later": async () => { await Promise.resolve(); ws.onmessage = got; },
      throw: () => { throw new Error("thrown"); },
    };
    ws.onopen = (e) => { tell({ open: ws.readyState }); if (does[at]) return does[at](e); if (at && !/^early|^error/.test(at)) ws.send(text.encode(at)); };
    if (at !== "listen later") ws.onmessage = got;
    ws.onerror = (e) => {
      tell({ error: ws.readyState, ...(e.target === ws ? {} : { target: "another" }) });
      if (at === "error: throw") throw new Error("thrown");
      if (at === "error: listen later") Promise.resolve().then(() => { ws.onclose = closed; });
    };
    if (at !== "error: listen later") ws.onclose = closed;
    // (listeners and a handler property, in the order they were set: the property set again keeps its place, set to null loses it)
    if (at === "early order") {
      const order = [], add = (name) => ws.addEventListener("message", () => order.push(name)), on = (name) => { ws.onmessage = name && (() => order.push(name)); };
      on(null); add("1"); on("property"); add("2"); on("property again"); ws.addEventListener("message", () => setTimeout(() => tell({ order: order.splice(0) })));
      ws.onopen = null; tell({ handlers: [ws.onopen, typeof ws.onmessage] });
      ws.addEventListener("message", () => { on(null); on("property last"); }, { once: true });
    }
    if (at === "early codes") {
      const tries = () => [[2000], ["x"], [undefined, "done"], [1000, "a".repeat(124)]].map((why) => { try { ws.close(...why); return "closed"; } catch (e) { return e.name; } });
      const before = tries();
      ws.onopen = () => { tell({ before, open: tries(), state: ws.readyState }); ws.close("3001", "done"); tell({ closing: ws.readyState }); };
      ws.onclose = (e) => tell({ closed: e.code, why: e.reason, clean: e.wasClean });
    }
    if (at === "early") try { ws.send(new Uint8Array(1)); tell({ sent: 1 }); } catch (e) { tell({ threw: e.name }); }
    if (at === "early close: wrong") for (const why of [[2000], [1000, "a".repeat(124)]]) try { ws.close(...why); tell({ closing: ws.readyState }); } catch (e) { tell({ threw: e.name }); }
    if (at === "early close") does.close();
  };
}
process.exit(failures ? 1 : code);
