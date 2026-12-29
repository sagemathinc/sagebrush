// An open model's messages, on a host that's killed at any write, once and twice in a row: the model has each message
// exactly once, in the order they came, whether an update, a Stop or nothing at all came before the kill.
//   bun host/test/test-open-every-write.mjs             (every first kill, some of the second ones)
//   ALL=1 bun host/test/test-open-every-write.mjs       (all of both: some minutes)
//   ONE="update 41 hangs 12" bun host/test/test-open-every-write.mjs   (one of them, with its log and requests)
// Every write of the host's is noted by way of the file functions it calls, and its folder copied right after it: what a
// host finds that was killed there. A kill between a write and the call to the model finds the same folder.
// ci: checks.1 order=58 runner=bun
import "../../web/own-home.mjs";
import * as fs from "node:fs";
import { join } from "node:path";
import { check, tempHome } from "./kit.mjs";

const { ok, done } = check("open-every-write");
const home = tempHome(), KEY = "sk-or-v1-" + "a1b2c3d4".repeat(8);
process.env.SB_OPENMODEL_RETRY_MS = "1";

// ================= the host's writes, one by one
let wrote = null; // (a path was changed)
const WRITES = { writeFileSync: 0, appendFileSync: 0, renameSync: 1, rmSync: 0, unlinkSync: 0, truncateSync: 0, writeSync: 0, mkdirSync: 0 };
globalThis.__noted = { ...fs };
for (const [name, arg] of Object.entries(WRITES)) globalThis.__noted[name] = (...a) => { const r = fs[name](...a); if (wrote && (name !== "mkdirSync")) wrote(typeof a[arg] === "string" ? a[arg] : ""); return r; };
const names = Object.keys(fs).filter((n) => n !== "default" && /^[A-Za-z_]\w*$/.test(n));
fs.writeFileSync(join(home, "noted-fs.mjs"), `const f = globalThis.__noted;\n${names.map((n) => `export const ${n} = f.${n};`).join("\n")}\nexport default f;\n`);
Bun.plugin({ name: "noted", setup(b) {
  b.onLoad({ filter: /host\/src\/(chats|agents\/openmodel|state-file).*\.ts$/ }, (a) => ({ loader: "ts", contents: fs.readFileSync(a.path, "utf8").replace(/from "node:fs"/g, `from ${JSON.stringify(join(home, "noted-fs.mjs"))}`) }));
} });
const { Chats } = await import("../src/chats/chats.ts");
const { ModelStore } = await import("../src/agents/openmodel/models.ts");

// ================= a model that's asked, and a host with one conversation
let reply = null; // (words of the request, its response)
let holds = null; // (the catalogue's answer waits for this)
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", idleTimeout: 0, async fetch(req) {
  if (req.method === "GET") { await holds; return new Response("{}"); }
  const b = await req.json().catch(() => null);
  if (!b?.messages) return new Response("{}");
  const text = b.messages.map((m) => (typeof m.content === "string" ? m.content : (m.content ?? []).map((c) => c.text ?? "").join(""))).join("\n");
  return reply(text.match(/Say-\w+/g) ?? [], text);
} });
const sse = (delta, finish = "stop") => new Response([{ id: "x", object: "chat.completion.chunk", choices: [{ index: 0, delta: { role: "assistant", ...delta }, finish_reason: null }] }, { id: "x", object: "chat.completion.chunk", choices: [{ index: 0, delta: {}, finish_reason: finish }], usage: { prompt_tokens: 5, completion_tokens: 5, total_tokens: 10 } }].map((x) => `data: ${JSON.stringify(x)}\n\n`).join("") + "data: [DONE]\n\n", { headers: { "Content-Type": "text/event-stream" } });
const words = (t) => sse({ content: t }), call = () => sse({ tool_calls: [{ index: 0, id: "c1", type: "function", function: { name: "ls", arguments: '{"path":"."}' } }] }, "tool_calls");
const never = () => new Promise(() => {});

const store = join(home, "models"); fs.mkdirSync(store);
const newModels = () => new ModelStore(store, { openRouterBase: `http://127.0.0.1:${server.port}/api/v1`, keyInfo: async () => null });
let models = newModels();
const model = models.add({ provider: "openrouter", model: "deepseek/deepseek-v4.1-flash", name: "A", key: KEY }).id;
const another = models.add({ provider: "openrouter", model: "mistralai/mistral-5-flash", name: "B", key: KEY }).id;
const spec = { name: "ls", args: { path: { type: "string" } }, required: ["path"], doc: "ls" };
const NONE = { cwd: home, bin: "/nonexistent", mcp: () => "{}", system: "" };
const openAt = (dir) => { const C = new Chats({ dir, log: (x) => /not opened|not read/.test(x) && console.log(x), claude: NONE, codex: NONE, open: { models, strict: () => true, hostName: "h", standing: "", tools: () => ({ specs: [spec], tools: { call: async () => ({ text: "a.txt" }) } }) } }); return C; };
const idle = async (C) => { for (const end = Date.now() + 10_000; Date.now() < end; await wait(1)) if (!C.busy()) return true; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// ================= what the person does, up to the kill
// Each: messages sent as the model is asked for the nth time, and what comes then. `hang`: that request is never answered.
const FIRST = {
  // (a correction in the turn, and one behind it, that the model hadn't answered)
  crash: { asked: { 1: ["A", "B"] }, answer: { 1: call } },
  update: { asked: { 1: ["A", "B"] }, answer: { 1: call }, then: (C) => { C.paused = "restarting"; C.interruptAll(); } },
  "update, unanswered": { asked: { 1: ["A"] }, answer: {}, then: (C) => { C.paused = "restarting"; C.interruptAll(); } },
  stop: { asked: { 1: ["A", "B"] }, answer: { 1: call }, then: (C, chat) => C.interrupt(chat), stops: true },
  answered: { asked: { 1: ["A", "B"] }, answer: { 1: call, 2: () => words("Done.") } },
  fails: { asked: { 1: ["A", "B"] }, answer: { 1: call, 2: () => words("") }, otherwise: () => new Response('{"error":{"message":"Busy"}}', { status: 502 }) },
  // (ordinary messages, that wait for the turn's end and begin the next)
  queue: { asked: { 1: ["q:A", "q:B"], 2: ["q:C"] }, answer: { 1: () => words("One.") } },
  "queue, update": { asked: { 1: ["q:A", "q:B"] }, answer: { 1: () => words("One.") }, then: (C) => { C.paused = "restarting"; C.interruptAll(); } },
  // (its agent starts afresh: nothing of before is there, nor comes back by itself)
  clear: { asked: { 1: ["A", "B"] }, answer: { 1: call }, then: (C, chat) => C.clear(chat, true), stops: true },
  "queue, stop": { asked: { 1: ["q:A", "q:B"] }, answer: { 1: () => words("One.") }, then: (C, chat) => C.interrupt(chat), stops: true },
};
// (they waited for the host's update, and begin its first turn: from another host's agent, alone and with others)
for (const [name, waited, outside] of [["one from outside", ["first"], ["first"]], ["from outside, together", ["first", "A", "B"], ["first", "A", "B"]], ["from outside and the person", ["first", "A", "B"], ["first", "B"]]]) FIRST[name] = { waited, outside, asked: { 1: ["C"] }, answer: { 1: call } };
// (the model refuses what the turn began with, each time: its corrections begin a turn of their own, and more go into that,
// `joined`, as the model is asked for it)
const refused = () => new Response('{"error":{"message":"No"}}', { status: 400 });
FIRST["refused"] = { refuses: true, asked: { 1: ["A", "B"] }, joined: ["C"], every: 5 };
FIRST["refused, from outside"] = { refuses: true, outside: ["A"], asked: { 1: ["A"] }, joined: ["B"], every: 5 };
FIRST["refused, from both"] = { refuses: true, outside: ["A", "B"], asked: { 1: ["A"] }, joined: ["B", "C"], every: 5 };
// (a conversation of another model's before: the first request of this one takes it over. `holds`: what the catalogue says
// of the model is still waited for as `then` comes)
const update = (C) => { C.paused = "restarting"; C.interruptAll(); };
for (const name of ["crash", "update", "update, unanswered", "stop", "answered", "fails", "queue, update", "clear"]) FIRST[`switch, ${name}`] = { ...FIRST[name], switched: true };
FIRST["switch, update in the wait"] = { switched: true, holds: true, then: update };
FIRST["switch, stop in the wait"] = { switched: true, holds: true, then: (C, chat) => C.interrupt(chat), stops: true };
FIRST["switch, corrected in the wait"] = { switched: true, holds: true, then: (C, chat, send) => { send("A"); send("B"); } };
FIRST["switch, corrected in the wait, update"] = { switched: true, holds: true, then: (C, chat, send) => { send("A"); send("B"); update(C); } };
/** …and on the next host, up to the second kill. */
const SECOND = {
  hangs: {},
  answers: { otherwise: () => words("Done.") },
  corrected: { asked: { 1: ["D"] } },
  "update again": { then: (C) => { C.paused = "restarting"; C.interruptAll(); } },
  cleared: { then: (C, chat) => C.clear(chat, true), stops: true },
  "another model": { model, otherwise: () => words("Done.") },
  "stopped then": { then: (C, chat) => C.interrupt(chat), stops: true },
};
let outside = []; // (the letters of the scenario that another host's agent sent)
const msgOf = (id) => ({ ...(outside.includes(id) ? { id: `ap-${id}`, from: "docs@studio" } : { id }), text: `Say-${id}` });
const LETTERS = ["zero", "first", "A", "B", "C", "D"];

/** Runs a host in `dir`, copying its folder after each write: the states a kill leaves. */
async function run(dir, how, from, begin) {
  const states = [], accepted = new Set(from.accepted); let stopped = from.stopped, n = 0, C, last = "";
  const chat = from.chat;
  // (killed just after it was taken: the folder is as its last write left it)
  const send = (x) => { const id = x.replace("q:", ""); if (accepted.has(id)) return; C.send(chat, { ...msgOf(id), ...(x.startsWith("q:") ? {} : { steer: true }) }); accepted.add(id); states.at(-1)?.accepted.add(id); };
  const note = (path) => {
    if (/\.(part|tmp)$/.test(path)) return;
    const now = JSON.stringify(fs.readdirSync(join(dir, chat), { recursive: true }).sort().map((f) => { const p = join(dir, chat, f); return [f, fs.statSync(p).isFile() ? fs.readFileSync(p, "utf8") : ""]; }));
    if (now === last) return; last = now;
    const to = join(home, `s${count++}`); fs.cpSync(dir, to, { recursive: true });
    states.push({ dir: to, chat, accepted: new Set(accepted), stopped, asked: n, path: path.split("/").at(-1) });
  };
  reply = async (its) => {
    n++; seen.push(its.join());
    for (const x of how.asked?.[n] ?? []) send(x);
    if (how.refuses && !its.includes("Say-A")) return refused();
    if (!joined) { joined = true; how.joined.forEach(send); }
    const a = how.answer?.[n] ?? how.otherwise;
    return a ? a() : never();
  };
  const seen = []; let joined = !how.joined;
  wrote = note;
  let go = () => {}; if (how.holds) { models = newModels(); holds = new Promise((r) => (go = r)); }
  C = openAt(dir);
  if (how.model) C.set(chat, { model: how.model });
  C.resume();
  if (begin) send("first");
  // (till it's done, or its request hangs: not before the last request that something is to come of, however long the host takes)
  const needs = Math.max(0, ...Object.keys({ ...how.asked, ...how.answer }).map(Number)), end = Date.now() + 10_000;
  let was = -1; for (let i = 0; i < 400 || n < needs || !joined; i++) {
    await wait(4); if (!C.busy()) { await wait(2); if (!C.busy()) break; }
    if (n < needs || !joined) { if (Date.now() > end) throw new Error(`what was to come hasn't: the model was asked ${seen}`); continue; }
    if (was === states.length + n && i > 6) break; was = states.length + n;
  }
  if (how.then) { if (how.stops) stopped = true; how.then(C, chat, send); if (how.stops || C.paused) await idle(C); }
  wrote = null;
  C.stopAll();
  holds = null; go();
  await wait(1);
  return { states, seen, accepted, stopped };
}
let count = 0;

/** What the model has once the host is up again, and the person says one more thing; what's wrong with that. `line`: how often
 *  it's told that another model gave the answers. */
async function after(state, line = null) {
  const dir = join(home, `s${count++}`); fs.cpSync(state.dir, dir, { recursive: true });
  const asked = []; let told = 0; reply = async (its, text) => { asked.push(its.map((x) => x.slice(4))); told = text.split("[Another model gave the answers above").length - 1; return words("Done."); };
  const said = fs.readdirSync(join(dir, state.chat), { recursive: true }).filter((f) => f.endsWith(".jsonl") && !f.includes("openmodel")).sort().map((f) => fs.readFileSync(join(dir, state.chat, f), "utf8")).join("");
  const over = ['"chat.stop"', '"chat.cleared"'].some((x) => said.lastIndexOf(x) > said.lastIndexOf('"chat.message"'));
  const C = openAt(dir); C.resume(); await idle(C);
  let wrong = over && asked.length ? `starts by itself after a Stop or a clear: ${asked}` : "";
  C.send(state.chat, { id: "N", text: "Say-N" }); await idle(C);
  const had = asked.at(-1) ?? [], missing = [...state.accepted].filter((x) => !had.includes(x));
  for (const l of asked) if (new Set(l).size !== l.length) wrong ||= `twice: ${l}`;
  if (had.join() !== [...LETTERS, "N"].filter((x) => had.includes(x)).join()) wrong ||= `out of order: ${had}`;
  if (missing.length && !state.stopped) wrong ||= `lost: ${missing}`;
  if (!said.includes('"chat.cleared"') && !(line || /^0$/).test(String(told))) wrong ||= `told ${told} times of the other model's answers`;
  // (what isn't there can be sent again; what is there, not)
  // (cleared since: what ran before that isn't)
  if (!wrong && !said.includes('"chat.cleared"')) for (const id of state.accepted) {
    const r = C.send(state.chat, { ...msgOf(id), steer: true }); await idle(C);
    const l = asked.at(-1), k = l.filter((x) => x === id).length;
    if (k !== 1 || (r === "duplicate") !== had.includes(id)) { wrong = `sent again: ${id} ${r}, there ${k} times`; break; }
  }
  C.stopAll();
  fs.rmSync(dir, { recursive: true, force: true });
  return { wrong, asked };
}

const [, one, w1, second, w2] = /^([a-z, ]+?)(?: (\d+)(?: ([a-z ]+) (\d+))?)?$/.exec(process.env.ONE ?? "") ?? [];
const show = (s, r) => { console.log(s.path, r.wrong, r.asked.map(String)); for (const f of fs.readdirSync(join(s.dir, s.chat), { recursive: true })) if (/jsonl?$/.test(f)) console.log("--", f, "\n" + fs.readFileSync(join(s.dir, s.chat, f), "utf8").slice(0, 9000)); };
const every = process.env.ALL ? 1 : 23; let firsts = 0, seconds = 0;
for (const [name, how] of Object.entries(FIRST)) {
  if (one && one !== name) continue;
  const dir = join(home, `s${count++}`); fs.mkdirSync(dir);
  const C = openAt(dir), chat = C.create("open", "it").id; C.set(chat, { model });
  outside = how.outside ?? [];
  if (how.waited) { C.paused = "restarting"; for (const id of how.waited) if (C.send(chat, msgOf(id)) !== "queued") throw new Error("it didn't wait"); }
  const before = how.waited ?? (how.switched ? ["zero"] : []);
  if (how.switched) { reply = async () => words("Zero."); C.send(chat, msgOf("zero")); await idle(C); C.set(chat, { model: another }); }
  C.stopAll();
  const { states, accepted } = await run(dir, how, { chat, accepted: before, stopped: false }, !how.waited);
  const fails = [];
  for (const [i, s] of states.entries()) {
    if (w1 && +w1 !== i) continue;
    firsts++;
    const r = await after(s, how.switched && /^1$/); if (r.wrong) fails.push(`${i} (${s.path}): ${r.wrong}`);
    if (one && w1 && !second) show(s, r);
    if (!s.accepted.size || process.env.ONCE) continue;
    let j = 0;
    for (const [n2, h2] of Object.entries(SECOND)) {
      const d2 = join(home, `s${count++}`); fs.cpSync(s.dir, d2, { recursive: true });
      const two = await run(d2, h2, s, false);
      for (const [k, s2] of two.states.entries()) {
        if (second ? +w2 !== k || n2 !== second : (i * 31 + k + j++) % Math.min(every, how.every ?? every) && !(how.every && n2 === "answers" && k < 6)) continue;
        seconds++;
        const r2 = await after(s2, how.switched && (h2.model ? /^[01]$/ : /^1$/)); if (second) show(s2, r2); if (r2.wrong) fails.push(`${i} (${s.path}), ${n2} ${k} (${s2.path}): ${r2.wrong}`);
        fs.rmSync(s2.dir, { recursive: true, force: true });
      }
      fs.rmSync(d2, { recursive: true, force: true });
    }
  }
  for (const s of states) fs.rmSync(s.dir, { recursive: true, force: true });
  ok(states.length > 8 && (how.joined ?? []).every((x) => accepted.has(x)) && !fails.length, `${name}: killed at any of ${states.length} writes, and once more: each message once, in order`, [fails.length, ...fails.slice(0, process.env.ALL ? 400 : 8)]);
}
// ================= a log whose turn had begun, with corrections "delivered" into it and a message waiting: a host that finds
//                   that, killed at any write
for (const [name, first, more] of [["begun by the person", "person", "local"], ["begun by an agent here", "local", "person"], ["begun from outside", "away", "away"], ["begun from outside, given", "given", "local"]]) {
  if (one && one !== name) continue;
  const dir = join(home, `s${count++}`); fs.mkdirSync(dir);
  const C = openAt(dir), chat = C.create("open", "it").id, l = C.get(chat), turn_id = "t0"; C.set(chat, { model });
  const by = (k) => (k === "F" ? first.replace("given", "away") : more), id = (k) => (by(k) === "away" ? `ap-${k}` : k);
  const message = (k) => l.append("chat.message", { id: id(k), ...(by(k) === "person" ? { author: "person" } : { author: "agent", from: by(k) === "away" ? "docs@studio" : "docs" }), ...(by(k) === "away" ? { host: "studio", until: Date.now() + 600_000 } : {}), text: `Say-${k}` });
  const receipt = (k, state) => l.append("chat.receipt", { id: id(k), turn_id, state });
  message("F"); l.append("turn.event", { turn_id, agent: "open", event: { type: "turn_started" }, messages: [id("F")], marks: true }); receipt("F", "started");
  if (first === "given") receipt("F", "dispatching");
  message("Q"); receipt("Q", "queued");
  for (const k of ["A", "B"]) { message(k); receipt(k, "delivered"); }
  C.stopAll();
  const { states } = await run(dir, { otherwise: () => words("Yes.") }, { chat, accepted: [], stopped: false }, false), fails = [];
  for (const [i, s] of states.entries()) {
    firsts++;
    const asked = []; reply = async (its) => { asked.push(its.map((x) => x.slice(4)).join("")); return words("Yes."); };
    const D = openAt(s.dir); D.resume(); await idle(D); D.send(chat, { id: "N", text: "Say-N" }); await idle(D); D.stopAll();
    if (asked.at(-1) !== "FABQN" || asked.some((a) => new Set(a).size !== a.length)) fails.push(`${i} (${s.path}): ${asked}`);
    fs.rmSync(s.dir, { recursive: true, force: true });
  }
  ok(states.length > 8 && !fails.length, `${name}, its corrections not answered: killed at any of ${states.length} writes: each message once, in order`, [fails.length, ...fails.slice(0, 8)]);
}
// ================= whether all of a turn is given again: a correction that went with its prompt as the same turn began again is a part of it
if (!one) {
  const dir = join(home, `s${count++}`); fs.mkdirSync(dir);
  const C = openAt(dir), chat = C.create("open", "it").id, l = C.get(chat), turn_id = "t0", was = [];
  const receipt = (id, state) => { l.append("chat.receipt", { id, state, ...(state === "started" ? { turn_id } : {}) }); was.push(C.gaveAgain(chat, turn_id)); };
  for (const id of ["F", "A"]) l.append("chat.message", { id, author: "person", text: `Say-${id}` });
  l.append("turn.event", { turn_id, agent: "open", event: { type: "turn_started" }, messages: ["F"], marks: true });
  receipt("F", "started"); receipt("A", "started"); receipt("F", "queued"); receipt("A", "queued");
  C.stopAll();
  ok(was.join() === "false,false,false,true", "a turn is given again once its prompt and what joined it both are", was);
}
// ================= a turn cut off before its model answered, as it's found by a host that…
if (!one) {
  const cut = async (how) => {
    const dir = join(home, `s${count++}`); fs.mkdirSync(dir);
    const C = openAt(dir), chat = C.create("open", "it").id; C.set(chat, { model }); C.stopAll(); outside = how.outside ?? [];
    const { states } = await run(dir, how, { chat, accepted: [], stopped: false }, true);
    return { chat, states };
  };
  /** what the model is asked at the next start, before anybody says more; and the log then */
  const starts = async (s, first) => {
    const asked = []; reply = async (its) => { asked.push(its.map((x) => x.slice(4)).join()); return words("Yes."); };
    const D = openAt(s.dir); first?.(D); D.resume(); await idle(D); const log = D.get(s.chat).after(0, Number.MAX_SAFE_INTEGER); D.stopAll();
    return { asked, log };
  };
  const late = await cut(FIRST["refused, from outside"]), s = late.states.at(-1), files = fs.readdirSync(join(s.dir, s.chat), { recursive: true }).filter((f) => /\.jsonl$/.test(f) && !f.includes("openmodel"));
  for (const f of files) { const p = join(s.dir, s.chat, f); fs.writeFileSync(p, fs.readFileSync(p, "utf8").replace(/"t":(\d+)/g, (_, t) => `"t":${t - 25 * 3_600_000}`)); }
  const old = await starts(s); ok(!old.asked.length, "…comes up more than a day later: nothing begins by itself", old.asked);

  // (it begins again with what joined it, and can't)
  const fails = await cut(FIRST["refused, from outside"]);
  const { log } = await starts(fails.states.at(-1), (D) => { const start = D.start; D.start = function (...a) { if (a[4]?.joins?.length) { D.start = start; throw new Error("no room"); } return start.apply(D, a); }; });
  const last = (id) => log.filter((x) => x.method === "chat.receipt" && x.params.id === id).at(-1)?.params.state;
  ok(last("ap-A") === "dropped" && last("B") === "dropped", "…can't begin it again: it says so of the correction too", [last("ap-A"), last("B")]);
}
console.log(`${firsts} first kills, ${seconds} second ones`);
server.stop(true);
done();
