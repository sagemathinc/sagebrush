// ci: web-runner order=615 runner=bun
// What an open model is sent, on the raw request bodies, through a chat's own session (messages sent, queued, steered,
// stopped, sent again (Retry), the model changed, the context cleared): never a word of a message that's still queued or
// from before the last "Context cleared" line (its text, its answer, its files, its working folder's name), and with no
// clear, everything the chat said. First each rule by itself, then many sequences of all of them.
//   bun web/agents/om/test-om-requests.mjs
import { createServer } from "node:http";

const kept = new Map();
globalThis.localStorage ??= { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, String(v)), removeItem: (k) => void kept.delete(k), key: (i) => [...kept.keys()][i] ?? null, get length() { return kept.size; } };
const { openModels } = await import("./open-model.ts");
const { folderOf, leftOut, leftWords, oldFolders, openedAgain, tabsOfClone } = await import("./folder.ts");
const { ChatSession } = await import("../../workspace/agent-chat/session.ts");
const { putMarker, sinceClear } = await import("../../workspace/agent-chat/events.ts");

let fails = 0, n = 0;
const ok = (cond, msg, detail) => { n++; if (!cond) { fails++; console.log(`FAIL ${msg}  ${JSON.stringify(detail)?.slice(0, 900)}`); } else console.log(`ok   ${msg}`); };
const enc = new TextEncoder();
const hex = async (b) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", b))].map((x) => x.toString(16).padStart(2, "0")).join("");
const until = async (f, what) => { for (let i = 0; i < 2000; i++) { if (f()) return; await new Promise((r) => setTimeout(r, 2)); } throw new Error(`waited for ${what}`); };

/** This browser's files. */
function browserLoc() {
  const f = new Map();
  let v = 0;
  const bad = (code) => Object.assign(new Error(code), { code });
  const put = async (p, bytes) => { f.set(p, { bytes: bytes.slice(), v: ++v }); return { version: String(v), sha256: await hex(bytes) }; };
  return {
    files: f, id: "browser", label: "This browser", kind: "browser", caps: { history: true, restore: true }, place: { name: "browser" },
    writable: () => true, status: () => "online", onChange: () => () => {},
    async list(dir) { const pre = dir === "/" ? "/" : dir + "/", seen = new Map(); for (const [p, x] of f) if (p.startsWith(pre)) { const i = p.indexOf("/", pre.length); if (i < 0) seen.set(p, { path: p, kind: "file", size: x.bytes.length, mtime: 1 }); else seen.set(p.slice(0, i), { path: p.slice(0, i), kind: "folder", size: 0, mtime: 1 }); } return [...seen.values()]; },
    async read(p) { const x = f.get(p); if (!x) throw bad("missing"); return { bytes: x.bytes.slice(), version: String(x.v), sha256: await hex(x.bytes) }; },
    async versions(ps) { return ps.map((p) => (f.has(p) ? { path: p, version: String(f.get(p).v) } : { path: p, missing: true })); },
    async writeIfUnchanged(p, bytes, base) { const x = f.get(p); if (!x) return { missing: true }; if ((await hex(x.bytes)) !== base) return { conflict: true, current: { version: String(x.v), sha256: await hex(x.bytes) } }; return { ok: true, ...(await put(p, bytes)) }; },
    async create(p, bytes) { if (f.has(p)) throw bad("exists"); return { path: p, kind: "file", size: bytes.length, mtime: 1, ...(await put(p, bytes)) }; },
    async mkdir() {}, async rename() { throw bad("no"); }, async trash() { throw bad("no"); }, async unlink() {},
  };
}

// ---- the stand-in model: every request kept; a message says what it does: "write" makes a file in its working folder,
//      "wait" answers only when let go (or stopped), "fail" is refused
const chunk = (delta, finish = null) => `data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", model: "m", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
let onAsk = () => {}, letGo = () => {};
const textOf = (c) => (typeof c === "string" ? c : (c ?? []).map((x) => x.text ?? "").join(""));
const srv = createServer((req, res) => {
  let b = ""; req.on("data", (c) => (b += c));
  req.on("end", async () => {
    const j = JSON.parse(b), last = textOf(j.messages.findLast((m) => m.role === "user").content), now = last.slice(last.lastIndexOf("SAY: "));
    const word = /^SAY: (\w+)/.exec(now)?.[1] ?? "none", tool = j.messages.at(-1).role === "tool";
    onAsk(b, word, tool);
    if (/^SAY: \w+ fail/.test(now)) { res.writeHead(400, { "content-type": "application/json" }); return res.end(JSON.stringify({ error: { message: "refused" } })); }
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.on("error", () => {});
    if (/^SAY: \w+ wait/.test(now)) { res.write(chunk({ role: "assistant", content: "part " })); await new Promise((r) => { letGo = r; res.on("close", r); }); }
    const folder = /Your working folder is (browser:\/Agents\/[^\n]*?\/):/.exec(textOf(j.messages[0].content))?.[1] ?? "";
    if (/^SAY: \w+ write/.test(now) && !tool) { res.write(chunk({ role: "assistant", content: null, tool_calls: [{ index: 0, id: "c1", type: "function", function: { name: "write", arguments: JSON.stringify({ path: `${folder}file${word}.txt`, content: `made by ${word}` }) } }] })); res.write(chunk({}, "tool_calls")); }
    else { res.write(chunk({ role: "assistant", content: `answer${word}` })); res.write(chunk({}, "stop")); }
    res.end("data: [DONE]\n\n");
  });
});
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${srv.address().port}/v1`;
const model = (name) => ({ provider: "endpoint", base, model: `stand/${name}`, name, tools: true });

/** One chat, as the page has it: its session, its open model, its tabs (every file made is opened beside it), and what
 *  the page's Clear context and Retry do (page/chat-polish.ts). `said`: each message's word and whether it may be sent. */
function chat(L = browserLoc(), over = {}) {
  let t;
  const open = () => t.artifacts.map((a) => `browser:${a.path}`).filter((a) => !leftOut(t, a)).map((address, i) => ({ address, ...(i ? {} : { shown: true }) }));
  const om = openModels({ thread: (id) => (id === t.id ? t : undefined), save() {}, files: { locations: () => [L], person: () => "Pat" }, context: open });
  const s = new ChatSession({ load: () => null, store() {}, pairing: () => null, mayDemo: () => true, inPage: () => true, localAgent: () => t.openModel.name, opened: open, demo: (p, e, c, o) => om.turn(p, e, c, o), emitted() {}, changed() {}, notSent() {}, ...over.host });
  t = s.current(); t.openModel = model("m1"); Object.assign(t, over.thread);
  // (`back`: the words in the address of a file of an old folder that the person opened again since the clear)
  const said = new Map(), requests = [], back = new Set();
  let word = 0;
  onAsk = (body, w, tool) => {
    c.settle();
    const done = t.entries.some((e) => e.marker) ? [] : t.entries.filter((e) => e.kind === "turn" && e.outcome === "completed").map((e) => /SAY: (\w+)/.exec(t.entries.find((x) => x.id === e.answers).text)?.[1]);
    requests.push({ body, w, tool, may: new Map([...said, ...[...back].map((w) => [w, "said"])]), done });
  };
  const tabs = () => { for (const p of L.files.keys()) if (p.includes(t.id) && !t.artifacts.some((a) => a.path === p)) t.artifacts.push({ id: `loc:browser:${p}`, kind: "code", title: p.split("/").pop(), path: p, body: "", turn_id: "" }); };
  const c = {
    L, s, t, said, requests, tabs,
    open(path) { if (openedAgain(t, path)) for (const w of path.match(/[WL]\d+Q/g)) back.add(w); },
    running: () => s.isRunning(t),
    send(what, mode = "sent") { const w = `W${++word}Q`; said.set(w, "waiting"); s.submit(`SAY: ${w} ${what}`, mode); c.settle(); return w; },
    /** What each message is now, by the chat itself: waiting, sent since the clear, or from before it. */
    settle() { const since = new Set(sinceClear(t.entries)), run = t.entries.findLast((e) => e.kind === "turn" && !e.outcome)?.answers; for (const e of t.entries) if (e.kind === "user" && !e.marker) said.set(/SAY: (\w+)/.exec(e.text)[1], e.mode === "queued" ? "waiting" : since.has(e) || e.id === run ? "said" : "old"); },
    idle: async () => { await until(() => { letGo(); c.settle(); return !c.running() && !s.queues.get(t.id)?.length; }, "the chat's turns"); tabs(); c.settle(); },
    async clear() { const now = () => { putMarker(t.entries, "context-cleared", `Context cleared${leftWords(t)}`, s.queues.get(t.id)); back.clear(); c.settle(); }; if (c.running()) await s.stopThen(t, now); else now(); c.settle(); },
    retry() { const turn = t.entries.findLast((e) => e.kind === "turn"), e = turn && turn.outcome !== "completed" && t.entries.find((x) => x.id === turn.answers); if (!e || !s.canRetry(t)) return false; said.set(/SAY: (\w+)/.exec(e.text)[1], "said"); return s.retry(t, e); },
    asked: (w) => requests.filter((r) => r.w === w && !r.tool).at(-1),
  };
  return c;
}
const count = (s, w) => s.split(w).length - 1;

// ---- Clear context: nothing from before it, and a new working folder, the old one left as it is
for (const [name, mk] of [["a new chat", () => chat()], ["a chat whose folder was named before folders said when", () => { const c = chat(); c.before = () => { delete c.t.omFolderAt; delete c.t.omOld; }; return c; }]]) {
  const c = mk();
  const a = c.send("write"); await c.idle(); c.before?.();
  const f1 = c.t.omFolder, file1 = `${f1}/file${a}.txt`;
  const again = c.send("again"); await c.idle();
  ok(c.asked(again).body.includes(`file${a}.txt`) && count(c.asked(again).body, `SAY: ${a}`) === 1 && c.t.omFolder === f1, `${name}: before a clear, its history, its folder and its open file are given`, c.asked(again).body.slice(-900));
  await c.clear();
  ok(c.t.entries.at(-1).text === `Context cleared · its files stay in My files ▸ ${f1.slice(1).replace("/", " ▸ ")}`, `${name}: the line says where the files are`, c.t.entries.at(-1).text);
  const b = c.send("write"); await c.idle();
  const f2 = folderOf(c.t);
  ok(c.requests.filter((r) => r.w === b).length === 2 && c.requests.filter((r) => r.w === b).every((r) => !r.body.includes(a) && !r.body.includes(f1)), `${name}: after it, no word of before: no message, answer, folder name or open file`, c.asked(b).body.slice(0, 900));
  ok(f2 !== f1 && f2.includes(b) && c.L.files.has(`${f2}/file${b}.txt`), `${name}: its new folder, named by the first message since`, f2);
  ok(new TextDecoder().decode(c.L.files.get(file1).bytes) === `made by ${a}` && c.L.files.get(file1).v === 1, `${name}: the old folder's file is there, unchanged`);
  await c.clear();
  const d = c.send("say"); await c.idle();
  ok(![a, again, b].some((w) => c.asked(d).body.includes(w)) && oldFolders(c.t).join() === [f1, f2].join(), `${name}: a second clear: nothing of either before`, c.asked(d).body.slice(-600));
  // (the person opens the old file again: said from then on; until the next clear)
  openedAgain(c.t, file1);
  const e = c.send("say"); await c.idle();
  ok(c.asked(e).body.includes(`file${a}.txt`) && !c.asked(e).body.includes(`file${b}.txt`), `${name}: a file of the old folder opened again since: given, that one only`, c.asked(e).body.slice(-600));
  await c.clear();
  const g = c.send("say"); await c.idle();
  ok(!c.asked(g).body.includes(`file${a}.txt`), `${name}: …left out again after another clear`);
}
// ---- the same first line after each clear, no name at all, and a folder already there by the next name
{
  const c = chat(), named = [];
  const ask = async () => { c.s.submit("Same line", "sent"); await until(() => !c.running(), "a turn"); named.push(folderOf(c.t)); };
  c.settle = () => {};
  await ask(); await c.clear(); await ask();
  await c.L.create(`/Agents/Same line ${c.t.id}-3/mine.txt`, enc.encode("mine"));
  await c.clear(); await ask();
  ok(named.join() === [`/Agents/Same line ${c.t.id}`, `/Agents/Same line ${c.t.id}-2`, `/Agents/Same line ${c.t.id}-4`].join(), "the same first line after each clear: a new folder each time, never one there is", named);
}
// ---- a message queued: in no request until it's sent; queued before a clear (with the old folder's file open), answered after
{
  const c = chat();
  const a = c.send("write"); await c.idle();
  const slow = c.send("wait"); await until(() => c.asked(slow), "the slow one's request");
  const q = c.send("say", "queued");
  await c.clear(); await c.idle();
  ok(!c.asked(slow).body.includes(q) && c.asked(q) && ![a, slow].some((w) => c.asked(q).body.includes(w)), "queued, then Stop and clear: it goes after the line, with nothing of before, nor the file that was open", c.asked(q)?.body.slice(-600));
  const z = c.send("say"); c.t.openModel = model("m2"); await c.idle();
  const y = c.send("say"); await c.idle();
  ok([q, z].every((w) => c.asked(y).body.includes(`SAY: ${w}`) && c.asked(y).body.includes(`answer${w}`)), "…and it counts as said since, for another model too", c.asked(y).body.slice(-900));
}
// ---- sent while a turn runs, twice: the first is in no request before its own
{
  const c = chat();
  const slow = c.send("wait"); await until(() => c.asked(slow), "the slow one's request");
  const one = c.send("say"), two = c.send("wait");
  await until(() => c.asked(two), "the second one's request");
  const three = c.send("say");
  await c.idle();
  ok(c.requests.indexOf(c.asked(two)) < c.requests.indexOf(c.asked(one)) && ![two, three].some((w) => c.asked(w).body.includes(one)), "sent again while a turn runs, twice: the last goes first, with nothing of the one still waiting", [one, two, three].map((w) => c.asked(w)?.body.slice(-300)));
}
// ---- Stop while My files are looked at for the new folder's name: nothing sent
{
  const L = browserLoc(), list = L.list;
  let go; const gate = new Promise((r) => (go = r));
  L.list = async (d) => { await gate; return list(d); };
  const c = chat(L);
  c.send("write"); await new Promise((r) => setTimeout(r, 20)); c.s.interrupt(c.t); go();
  await until(() => !c.running(), "the stop");
  ok(c.requests.length === 0 && c.t.entries.at(-1).outcome === "interrupted" && L.files.size === 0, "stopped before its first request: nothing sent, nothing made", c.requests.length);
}
// ---- a clone: told of its source's open files until its own clear; never its source's folder after, nor as its own
{
  const from = chat();
  const a = from.send("write"); await from.idle();
  const c = chat(from.L);
  c.t.artifacts = from.t.artifacts.map((x) => ({ ...x }));
  tabsOfClone(c.t, from.t, c.t.artifacts);
  const b = c.send("say"); await c.idle();
  ok(c.asked(b).body.includes(`file${a}.txt`) && folderOf(c.t) !== folderOf(from.t), "a clone is told of the files open beside it, in a folder of its own");
  await c.clear();
  // (its words start again at W1Q: the source's folder is what's looked for)
  const d = c.send("say"); await c.idle();
  ok(!c.asked(d).body.includes(from.t.omFolder) && !c.asked(d).body.includes(`file${a}.txt`), "…cleared: nothing of its source's folder", c.asked(d).body.slice(0, 700));
}
// ---- a chat cleared by a page from before folders were named anew, its files made after it in the same folder
{
  const c = chat();
  await c.clear();
  const a = c.send("write"); await c.idle();
  const dir = c.t.omFolder; delete c.t.omFolderAt;
  await c.clear();
  ok(c.t.entries.at(-1).text.endsWith(` ▸ ${dir.split("/").at(-1)}`), "…cleared again: the line still says where its files are", c.t.entries.at(-1).text);
  const b = c.send("say"); await c.idle();
  ok(!c.asked(b).body.includes(a), "…and none of it is given");
}
// ---- Retry with another model while a later message is still queued: the queued one isn't sent, the retried one once
{
  const c = chat();
  const a = c.send("say"); await c.idle();
  const bad = c.send("fail"); await c.idle();
  c.t.entries.push({ kind: "user", id: "later", text: "SAY: LATERQ say", mode: "queued", time: 9 });
  // (kept as queued in the chat, as after the page is loaded again; the second try's turn is below it)
  for (const m of ["m2", "m3"]) {
    c.t.openModel = model(m);
    const before = c.requests.length;
    ok(c.retry(), `Retry with another model (${m}) is taken with a message still queued`);
    await until(() => !c.running(), "the retry");
    const r = c.requests[before].body;
    ok(!r.includes("LATERQ") && count(r, `SAY: ${bad}`) === 1 && r.includes(`answer${a}`), "…never the message still queued; the retried one once; the history given", r.slice(-900));
  }
}

// ---- any sequence of them
{
  let seed = Number(process.env.SEED ?? 7);
  const rnd = (k) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return Math.floor((seed / 0x7fffffff) * k) % k; };
  const bad = [], did = {};
  const lost = [];
  let asked = 0, whole = 0;
  const RUNS = Number(process.env.RUNS ?? 150);
  for (let run = 0; run < RUNS; run++) {
    const c = chat(), log = [];
    for (let i = 0; i < 12; i++) {
      const busy = c.running(), x = busy ? ["queued", "queued", "stop", "clear", "go", "sent"][rnd(6)] : ["sent", "sent", "sent", "clear", "retry", "retry", "model", "open", "wait", "wait", "left"][rnd(11)];
      const what = ["say", "write", "fail", "write"][rnd(4)];
      log.push(x === "sent" || x === "queued" ? `${x} ${what}` : x);
      did[x] = (did[x] ?? 0) + 1;
      if (x === "queued") c.send(what, "queued");
      else if (x === "sent" && busy) { c.send(what); if (rnd(2)) c.send("say"); }
      else if (x === "sent") { c.send(what); await c.idle(); }
      else if (x === "wait") { const w = c.send("wait"); await until(() => c.asked(w) || !c.running(), "a slow turn's request"); }
      // (a message left queued as the page was loaded again: it stays queued, in its place)
      else if (x === "left") c.t.entries.push({ kind: "user", id: `left${i}`, text: `SAY: L${i}Q ${what}`, mode: "queued", time: i });
      else if (x === "stop") { c.s.interrupt(c.t); await c.idle(); }
      else if (x === "go") await c.idle();
      else if (x === "clear") { await c.clear(); await c.idle(); }
      else if (x === "retry") { if (c.retry()) await c.idle(); }
      else if (x === "model") c.t.openModel = model(["m1", "m2", "m3"][rnd(3)]);
      else if (x === "open" && c.t.artifacts.length) { const a = c.t.artifacts[rnd(c.t.artifacts.length)]; c.open(a.path); }
      if (c.running() && x !== "wait") await c.idle();
    }
    if (c.running()) await c.idle();
    for (const r of c.requests) {
      asked++;
      for (const [w, is] of r.may) if (w !== r.w && is !== "said" && r.body.includes(w)) bad.push({ run, w, is, for: r.w, log, at: r.body.slice(Math.max(0, r.body.indexOf(w) - 120), r.body.indexOf(w) + 40) });
      for (const w of r.done) { whole++; if (!r.body.includes(`SAY: ${w}`) || !r.body.includes(`answer${w}`)) lost.push({ run, w, for: r.w, log }); }
    }
  }
  ok(asked > RUNS * 4 && ["queued", "sent", "wait", "stop", "go", "clear", "retry", "model", "open", "left"].every((x) => did[x] > 5), `sequences of every kind (${RUNS}, ${asked} requests)`, did);
  ok(!bad.length, "no request holds a word of a message that's queued or from before the clear", bad.slice(0, 2));
  ok(whole > RUNS && !lost.length, `with no clear, every exchange is given (${whole})`, lost.slice(0, 2));
}
srv.close(); srv.closeAllConnections?.();
console.log(fails ? `test-om-requests: ${fails} of ${n} failed` : `ok: what an open model is sent, ${n} checks`);
process.exit(fails ? 1 : 0);
