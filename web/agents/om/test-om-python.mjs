// ci: web-runner order=614 runner=bun
// run_python, search and turn_meta for the open models (om/py-tools.ts, om/search.ts, open-model.ts), against a
// stand-in for Sagebrush's Python worker (the messages web/worker.ts speaks: init, startDir, fsPut, a run's stream and
// done, fsChanged) and a stand-in for this browser's location (files by path, writes on a sha, who each change is by):
// - a run's working folder is the chat's own (browser:/Agents/<title> <id>/): its files given to Python, only that
//   chat's; what the run saved there kept through the file tools' rules (the chat's model as its author; a file the run
//   was given replaced only if it's still that version; a notebook never saved from bytes; nothing outside the folder);
// - its output, an error's next step (search), the time limit and Stop (the interpreter restarted, nothing saved);
// - notebook_check's code cells run in order on a fresh interpreter, each failure said;
// - search: "count primes" finds prime_pi in the function index;
// - a turn of an endpoint's model (native tool calls, streamed) that calls run_python, search and turn_meta: the rows
//   ("Ran Python" with its code, a real duration), the file saved with the chat's model as its author, turn_meta's event
//   on the turn (events.ts), the context note at the end of the message, keys scrubbed from a tool's answer.
//   bun web/agents/om/test-om-python.mjs
import { createServer } from "node:http";
const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k), clear: () => mem.clear() };
globalThis.__sbRetryMs = 1;
const { PY_TOOLS, PY_TOOLS_LEAN, runCells, runPython, setPythonWorker } = await import("./py-tools.ts");
const { fileTools, FILE_TOOLS, FILE_TOOLS_LEAN } = await import("./file-tools.ts");
const { setIndexSource } = await import("./search.ts");
const { folderFor, openModels, OM_TOOLS, OM_TOOLS_LEAN, scrubKeys, setKey, toolRow } = await import("./open-model.ts");
const { apply } = await import("../../workspace/agent-chat/events.ts");

let fails = 0, checks = 0;
const ok = (c, what, detail) => { checks++; if (!c) { fails++; console.log("FAIL " + what + (detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 600) : "")); } else console.log("ok   " + what); };
const enc = new TextEncoder(), dec = new TextDecoder();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sha = async (b) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", b)), (x) => x.toString(16).padStart(2, "0")).join("");
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

// ---- the stand-in Python worker: a tiny language of its own, one command a line, as the tests below write it
class PyWorker {
  static made = 0; static all = [];
  constructor() { PyWorker.made++; PyWorker.all.push(this); this.files = new Map(); this.cwd = "/"; this.dead = false; this.runs = []; }
  send(x) { setTimeout(() => !this.dead && this.onmessage?.({ data: x }), 1); }
  postMessage(m) {
    if (m.init) return this.send({ ready: true, version: "stand-in" });
    if (m.startDir !== undefined) { this.cwd = m.startDir; return; }
    if (m.fsPut !== undefined) { if (m.data == null) this.files.delete(m.fsPut); else this.files.set(m.fsPut, new Uint8Array(m.data)); return; }
    if (m.id !== undefined && typeof m.code === "string") this.run(m);
  }
  path(n) { return n.startsWith("/") ? n : `${this.cwd}/${n}`; }
  write(p, bytes) { this.files.set(p, bytes); this.send({ fsChanged: p, data: bytes }); }
  run(m) {
    this.runs.push({ code: m.code, sage: !!m.sage, cwd: this.cwd });
    const id = m.id, out = (text, stream = "stdout") => this.send({ id, stream, text });
    this.send({ id, start: true });
    let error = false;
    for (const line of m.code.split("\n")) {
      let x;
      if (/^sleep forever/.test(line)) return; // (never done: the limit or Stop interrupts it)
      if ((x = /^print\("(.*)"\)$/.exec(line))) out(x[1] + "\n");
      else if ((x = /^cat\("(.*)"\)$/.exec(line))) { const f = this.files.get(this.path(x[1])); if (f) out(dec.decode(f)); else { out(`FileNotFoundError: [Errno 2] No such file or directory: '${x[1]}'\n`, "stderr"); error = true; break; } }
      else if ((x = /^savefig\("(.*)"\)$/.exec(line))) this.write(this.path(x[1]), PNG);
      else if ((x = /^write\("(.*)", "(.*)"\)$/.exec(line))) this.write(this.path(x[1]), enc.encode(x[2].replace(/\\n/g, "\n")));
      else if (/^show\(\)$/.test(line)) this.send({ id, display: { "image/png": "iVBORw0KGgo=" } });
      else if ((x = /^fail (.*)$/.exec(line))) { out(x[1] + "\n", "stderr"); error = true; break; }
      else if (line.trim() && line !== "pass") out(`[ran ${line}]\n`);
    }
    this.send({ id, done: true, ms: 1, ...(error ? { error: true } : {}) });
  }
  terminate() { this.dead = true; }
}
setPythonWorker(() => new PyWorker());

// ---- a stand-in for this browser's location: files by path, writes on a sha, each change's author recorded
function browserLoc(files = {}) {
  const f = new Map(Object.entries(files).map(([p, t]) => [p, { bytes: typeof t === "string" ? enc.encode(t) : t, v: 1 }]));
  let gen = 1;
  const L = {
    id: "browser", label: "This browser", kind: "browser", caps: { history: true, restore: true }, place: { name: "browser" }, by: [], beforeWrite: null,
    writable: () => true, status: () => "online", onChange: () => () => {},
    async list(dir) { const pre = dir === "/" ? "/" : dir.replace(/\/$/, "") + "/"; const seen = new Map(); for (const [p, x] of f) if (p.startsWith(pre)) { const rest = p.slice(pre.length), i = rest.indexOf("/"); if (i < 0) seen.set(p, { path: p, kind: "file", size: x.bytes.length, mtime_ms: 0, version: String(x.v) }); else seen.set(pre + rest.slice(0, i), { path: pre + rest.slice(0, i), kind: "folder", size: 0, mtime_ms: 0, version: "d" }); } return [...seen.values()]; },
    async read(p) { const x = f.get(p); if (!x) throw Object.assign(new Error("missing"), { code: "missing" }); return { bytes: x.bytes.slice(), version: String(x.v), sha256: await sha(x.bytes) }; },
    async versions(ps) { return ps.map((p) => (f.has(p) ? { path: p, version: String(f.get(p).v) } : { path: p, missing: true })); },
    async writeIfUnchanged(p, bytes, base, by) {
      if (L.beforeWrite) { const b = L.beforeWrite; L.beforeWrite = null; await b(); }
      const x = f.get(p);
      if (!x) return { missing: true };
      const now = await sha(x.bytes);
      if (now !== base) return { conflict: true, current: { version: String(x.v), sha256: now } };
      x.bytes = bytes.slice(); x.v = ++gen; L.by.push({ op: "write", path: p, author: by?.author });
      return { ok: true, version: String(x.v), sha256: await sha(bytes) };
    },
    async create(p, bytes, by) { if (f.has(p)) throw Object.assign(new Error(`${p} exists`), { code: "exists" }); f.set(p, { bytes: bytes.slice(), v: ++gen }); L.by.push({ op: "create", path: p, author: by?.author }); return { path: p, kind: "file", size: bytes.length, mtime_ms: 0, version: String(gen) }; },
    async rename() { throw new Error("no"); }, async trash() { throw new Error("no"); }, async mkdir() { throw new Error("no"); }, async unlink() {},
    theirs(p, t) { const x = f.get(p); if (x) { x.bytes = enc.encode(t); x.v = ++gen; } else f.set(p, { bytes: enc.encode(t), v: ++gen }); },
    bytes: (p) => f.get(p)?.bytes ?? null,
    now: (p) => (f.has(p) ? dec.decode(f.get(p).bytes) : null),
  };
  return L;
}
const AUTHOR = { kind: "agent", actor: "agent:test", label: "Test model", place: "this browser", person: null };

// ---- the tools as the model is told them: the lean ones are the same tools (names, arguments, required ones)
{
  const by = new Map(FILE_TOOLS.map((t) => [t.name, t]));
  ok(FILE_TOOLS_LEAN.length >= 6 && FILE_TOOLS_LEAN.every((t) => { const f = by.get(t.name); return f && JSON.stringify(f.args) === JSON.stringify(t.args) && JSON.stringify(f.required) === JSON.stringify(t.required) && !!f.changes === !!t.changes && t.doc.length < f.doc.length; }), "each lean file tool's schema is its FILE_TOOLS counterpart's (only its doc is shorter)", FILE_TOOLS_LEAN.map((t) => t.name));
  ok(FILE_TOOLS_LEAN.find((t) => t.name === "edit").required.includes("expected_revision"), "the lean edit still requires the revision read gave");
  ok(PY_TOOLS_LEAN.every((t, i) => t.name === PY_TOOLS[i].name && JSON.stringify(t.args) === JSON.stringify(PY_TOOLS[i].args)), "run_python and search: the lean ones take the same arguments");
  ok(["run_python", "search", "turn_meta"].every((n) => OM_TOOLS.some((t) => t.name === n)) && OM_TOOLS_LEAN.map((t) => t.name).join() === "ls,read,write,edit,open,notebook_check,run_python,search", "the full set has run_python, search and turn_meta; the lean one what a small model needs", OM_TOOLS_LEAN.map((t) => t.name));
  const say = (text, o = {}) => ({ kind: "user", id: text, text, mode: "sent", time: 1, ...o });
  const named = (...entries) => folderFor({ id: "abcd1234", title: "Private idea", entries });
  const cleared = say("Context cleared", { mode: "note", marker: "context-cleared" });
  ok(named(say("Draw a spiral / please?")) === "/Agents/Draw a spiral please abcd" && folderFor({ id: "x" }) === "/Agents/chat x", "a chat's working folder: the first message sent (cleaned) and its id's start", [named(say("Draw a spiral / please?")), folderFor({ id: "x" })]);
  ok(named(say("Private idea", { mode: "note" }), say("Draw a spiral\nplease")) === "/Agents/Draw a spiral abcd" && named(say("Old"), cleared, say("New one")) === "/Agents/New one abcd", "…named by what was sent to the agent: never a note's title, nor what was cleared");
  ok(named(say("Private idea", { mode: "note" }), say("Old"), cleared, say("Not sent yet", { mode: "queued" })) === "/Agents/chat abcd", "…nothing sent since the clear: a neutral name, never the title", named(say("Old"), cleared));
  ok(toolRow("run_python", { code: "import numpy as np\nprint(2**10)\nx = 1" }).summary === "print(2**10) …" && toolRow("nope", {}).name === "Invalid call", "rows: Python's first line of code; a tool it doesn't have is an invalid call");
}

// ---- runPython against a folder of this browser, saved through the file tools
const B = browserLoc({ "/Agents/c 1/data.csv": "a,b\n1,2\n", "/Agents/c 1/old.txt": "old\n", "/Agents/d 2/secret.txt": "other chat's\n", "/notes.md": "x\n" });
const FT = fileTools({ locations: () => [B], author: () => AUTHOR });
const folder = (path) => ({
  path, address: `browser:${path}/`,
  async files() { const out = []; for (const e of await B.list(path)) if (e.kind === "file") { const r = await B.read(e.path); out.push({ path: e.path, bytes: r.bytes, sha256: r.sha256 }); } return out; },
  save: (p, bytes, base, signal) => FT.save(`browser:${p}`, bytes, base, signal),
});
const sig = () => new AbortController().signal;
{
  const r = await runPython(folder("/Agents/c 1"), 'print("hi")\ncat("data.csv")\nsavefig("spiral.png")\nwrite("notes.txt", "made by python")', sig());
  const w = PyWorker.all.at(-1);
  ok(!r.isError && /^hi\na,b\n1,2/.test(r.text), "its output; a file of its working folder read by its name", r.text);
  ok(w.runs[0].sage && w.runs[0].code === "pass" && !w.runs[1].sage && w.runs[1].cwd === "/Agents/c 1", "Sage's functions loaded once (a quiet run in Sage mode), then the code as Python, in the chat's working folder", w.runs);
  ok(/\[saved: browser:\/Agents\/c 1\/spiral\.png, browser:\/Agents\/c 1\/notes\.txt\]/.test(r.text) && B.bytes("/Agents/c 1/spiral.png")?.[1] === 0x50 && B.now("/Agents/c 1/notes.txt") === "made by python", "what it saved in its working folder is kept there, and said", r.text);
  ok(B.by.length === 2 && B.by.every((x) => x.op === "create" && x.author?.actor === "agent:test" && x.author?.label === "Test model"), "…each new file made with who it's by (the page's author for the chat's model)", B.by);
  ok(!w.files.has("/Agents/d 2/secret.txt"), "only this chat's files are given to its Python");
  const n = PyWorker.made;
  await runPython(folder("/Agents/c 1"), 'print("same chat")', sig());
  const same = PyWorker.made === n;
  await runPython(folder("/Agents/d 2"), 'cat("secret.txt")', sig());
  const other = PyWorker.all.at(-1);
  ok(same && PyWorker.made === n + 1 && w.dead && !other.files.has("/Agents/c 1/data.csv") && other.files.has("/Agents/d 2/secret.txt"), "a chat's interpreter lasts across its runs; another chat's run gets a fresh one (no variables or files of the first)", { same, made: PyWorker.made - n });
}
{
  // (the file it was given, changed by someone else while it ran: not written over)
  const n = B.by.length;
  B.beforeWrite = async () => B.theirs("/Agents/c 1/old.txt", "theirs\n");
  const r = await runPython(folder("/Agents/c 1"), 'write("old.txt", "mine")', sig());
  ok(r.isError && /\[not saved: browser:\/Agents\/c 1\/old\.txt \(it changed while Python ran/.test(r.text) && B.now("/Agents/c 1/old.txt") === "theirs\n" && B.by.length === n, "a file it was given that changed while it ran: not written over, said", r.text);
  const r2 = await runPython(folder("/Agents/c 1"), 'write("old.txt", "mine again")', sig());
  ok(!r2.isError && B.now("/Agents/c 1/old.txt") === "mine again" && B.by.at(-1).op === "write" && B.by.at(-1).author?.actor === "agent:test", "the version it was given, replaced by what it saved (with who it's by)", r2.text);
}
{
  const r = await runPython(folder("/Agents/c 1"), 'write("/elsewhere.txt", "x")\nwrite("nb.ipynb", "{}")\nwrite("/tmp/scratch", "x")', sig());
  ok(B.now("/elsewhere.txt") === null && B.now("/Agents/c 1/nb.ipynb") === null && /not kept, outside your working folder: \/elsewhere\.txt/.test(r.text) && /nb\.ipynb \(a notebook is made with write/.test(r.text) && !/\/tmp\/scratch/.test(r.text), "nothing kept outside its working folder (said), a notebook never saved from bytes, /tmp quietly not", r.text);
  const e = await runPython(folder("/Agents/c 1"), 'fail NameError: name \'prime_count\' is not defined', sig());
  ok(e.isError && /NameError/.test(e.text) && /Try search\("prime_count"\)/.test(e.text), "an error: said, with search as the next step", e.text);
  const f = await runPython(folder("/Agents/c 1"), 'show()', sig());
  ok(/figure 1: not kept; savefig\("name\.png"\)/.test(f.text), "a figure shown: said how to keep it", f.text);
}
{
  // (the limit, and Stop: the interpreter restarted, its folder given again next time)
  const made = PyWorker.made;
  const t0 = Date.now();
  const r = await runPython(folder("/Agents/c 1"), "sleep forever", sig(), 300);
  ok(r.isError && /\[stopped: the 0\.3 s limit\]/.test(r.text) && Date.now() - t0 < 3000 && PyWorker.made === made + 1, "past its limit: stopped and said, the interpreter restarted", { text: r.text, ms: Date.now() - t0 });
  const ac = new AbortController();
  const p = runPython(folder("/Agents/c 1"), "sleep forever", ac.signal);
  await sleep(100); ac.abort();
  const s = await p;
  ok(s.isError && PyWorker.made === made + 2, "Stop: the run interrupted", s.text);
  const again = await runPython(folder("/Agents/c 1"), 'cat("data.csv")', sig());
  ok(/a,b/.test(again.text) && PyWorker.all.at(-1).runs[0].code === "pass", "the next run: a fresh interpreter, Sage loaded again and the folder's files given again", again.text);
}

// ---- notebook_check's code cells: a fresh interpreter each check, run in order, failures said
{
  const before = PyWorker.made;
  const r = await runCells(["x = 1", "fail ZeroDivisionError: division by zero", ""], sig());
  ok(r.length === 3 && r[0].ok && !r[1].ok && /ZeroDivisionError/.test(r[1].error) && r[2].ok && PyWorker.made === before + 1 && PyWorker.all.at(-1).dead && PyWorker.all.at(-1).runs.every((x) => x.cwd === "/check"), "runCells: in order, on an interpreter of its own (in a scratch folder, closed after)", r);
  const NB = JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata: {}, cells: [{ cell_type: "markdown", metadata: {}, source: "$x$" }, { cell_type: "code", metadata: {}, source: "x = 1", outputs: [], execution_count: null }, { cell_type: "code", metadata: {}, source: "fail NameError: name 'y' is not defined", outputs: [], execution_count: null }] });
  const L = browserLoc({ "/n.ipynb": NB });
  const t = fileTools({ locations: () => [L], author: () => AUTHOR, runCells: (c, s) => runCells(c, s) });
  const c = await t.call("notebook_check", { path: "browser:/n.ipynb" }, sig());
  ok(/3 cells \(1 Markdown, 2 code; code cells run on a copy: 1 failed\)/.test(c.text) && /code cell 2: NameError: name 'y' is not defined/.test(c.text) && /1 code cell failed/.test(c.text) && L.now("/n.ipynb") === NB, "notebook_check runs the code cells on a copy: which failed and why; the notebook unchanged", c.text);
}

// ---- search: the function index, "count primes" finds prime_pi
{
  const sage = [{ name: "prime_pi", signature: "prime_pi(x)", summary: "The number of primes <= x.", doc: "sage: prime_pi(100)\n25", lang: "sage" }, { name: "factor", signature: "factor(n)", summary: "Factor n into primes.", doc: "", lang: "sage" }];
  const python = [{ name: "matplotlib.pyplot.savefig", signature: "savefig(fname)", summary: "Save the current figure.", doc: "", lang: "python" }];
  setIndexSource(async (f) => (f === "docs-index.json" ? sage : python));
  const { search } = await import("./py-tools.ts");
  const r = await search("count primes");
  ok(/^Functions for "count primes"/.test(r.text) && /prime_pi\(x\): The number of primes <= x\.\s+e\.g\. prime_pi\(100\) -> 25/.test(r.text.split("\n")[1]), "search: \"count primes\" finds prime_pi first, with an example", r.text);
  ok(/savefig/.test((await search("save a plot")).text), "…and Python's functions (\"save a plot\": savefig)");
}

// ---- a turn of an endpoint's model (native tool calls, streamed): run_python, search and turn_meta through the page's wiring
{
  const KEY = "sk-or-v1-" + "0123456789abcdef".repeat(4);
  const chunk = (delta, finish = null, extra = {}) => `data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", model: "m", choices: [{ index: 0, delta, finish_reason: finish }], ...extra })}\n\n`;
  const SCRIPT = [
    { turn_meta: { subject: "Drawing a spiral", priority: "high" } },
    { search: { query: "count primes" } },
    { run_python: { code: 'print("drawing")\nsavefig("spiral.png")' } },
    { read: { path: "browser:/Agents/A spiral please 7f3a/secret.txt" } },
  ];
  const bodies = [], results = [];
  const srv = createServer((req, res) => {
    let b = ""; req.on("data", (c) => (b += c));
    req.on("end", () => {
      const j = JSON.parse(b || "{}"); bodies.push(j);
      const tools = (j.messages ?? []).filter((m) => m.role === "tool");
      for (const t of tools.slice(results.length)) results.push(typeof t.content === "string" ? t.content : (t.content ?? []).map((c) => c.text ?? "").join(""));
      res.writeHead(200, { "content-type": "text/event-stream" });
      if (tools.length < SCRIPT.length) {
        const [name, args] = Object.entries(SCRIPT[tools.length])[0];
        res.write(chunk({ role: "assistant", content: null, tool_calls: [{ index: 0, id: `c${tools.length}`, type: "function", function: { name, arguments: JSON.stringify(args) } }] }));
        res.write(chunk({}, "tool_calls", { usage: { prompt_tokens: 10, completion_tokens: 5 } }));
      } else { res.write(chunk({ role: "assistant", content: "Here is the spiral: `open(\"browser:/Agents/A spiral please 7f3a/spiral.png\")`" })); res.write(chunk({}, "stop", { usage: { prompt_tokens: 10, completion_tokens: 5 } })); }
      res.end("data: [DONE]\n\n");
    });
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${srv.address().port}/v1`;
  setKey(base, KEY, false);
  const L = browserLoc({ "/Agents/A spiral please 7f3a/secret.txt": `my key is ${KEY}\n`, "/paper.tex": "\\documentclass{article}\n" });
  const t = { id: "7f3a9c", title: "A spiral, please", entries: [{ kind: "user", id: "m1", text: "A spiral, please", mode: "sent", time: 1 }], artifacts: [{ id: "loc:browser:/paper.tex", kind: "code", title: "paper.tex", path: "/paper.tex", body: "", turn_id: "" }], applied_seq: 0,
    openModel: { provider: "endpoint", base, model: "stand/in-1b", name: "Stand-in 1B", tools: true } };
  const om = openModels({ thread: (id) => (id === t.id ? t : undefined), save() {}, files: { locations: () => [L], person: () => "Pat" }, context: () => [{ address: "browser:/paper.tex", shown: true }] });
  const evs = [];
  let seq = 0;
  const th = { id: "t", entries: [], applied_seq: 0 };
  await om.turn("Draw a spiral", (d) => { evs.push(d); apply(th, { seq: ++seq, turn_id: "u1", ...d }); }, t.id).done;
  srv.close();
  const first = bodies[0], user = first.messages.find((m) => m.role === "user");
  const userText = typeof user.content === "string" ? user.content : user.content.map((c) => c.text ?? "").join("");
  const sys = first.messages.find((m) => m.role === "system")?.content ?? "";
  ok(/^Draw a spiral\n\n\[Sagebrush: what the person is looking at[\s\S]*- shown \(you're looking at this\): browser:\/paper\.tex \(LaTeX document\)\]$/.test(userText), "the message ends with the context note: the file shown beside the chat, by address", userText);
  ok(/Your working folder is browser:\/Agents\/A spiral please 7f3a\/: Python runs there/.test(sys) && t.omFolder === "/Agents/A spiral please 7f3a", "the identity line names the chat's working folder, kept with the chat", { sys: sys.slice(0, 400), folder: t.omFolder });
  ok(["run_python", "search", "turn_meta", "read", "write"].every((n) => (first.tools ?? []).some((x) => x.function?.name === n)), "the model is offered run_python, search and turn_meta with the file tools", (first.tools ?? []).map((x) => x.function?.name));
  const turn = th.entries.find((e) => e.kind === "turn");
  ok(turn?.meta?.subject === "Drawing a spiral" && turn.meta.priority === "high" && /Noted/.test(results[0]), "turn_meta: its subject and priority on the turn (events.ts)", { meta: turn?.meta, r: results[0] });
  ok(/prime_pi/.test(results[1]), "search answered from the function index", results[1]);
  ok(/^drawing\n\[saved: browser:\/Agents\/A spiral please 7f3a\/spiral\.png\]$/.test(results[2]) && L.bytes("/Agents/A spiral please 7f3a/spiral.png")?.[0] === 0x89, "run_python ran in the chat's working folder, and the picture it saved is there", results[2]);
  const made = L.by.find((x) => x.path === "/Agents/A spiral please 7f3a/spiral.png");
  ok(made?.author?.label === "Stand-in 1B" && made.author.actor === "agent:stand-in-1b" && made.author.person === "Pat" && made.author.place === "this browser", "…made with who it's by: the chat's model as configured, in this browser, for the person (S6)", made);
  const rows = Object.values(turn?.tools ?? {});
  const py = rows.find((x) => x.tool === "run_python");
  ok(py?.name === "Ran Python" && py.summary === 'print("drawing") …' && /savefig\("spiral\.png"\)/.test(py.input ?? "") && typeof py.duration_ms === "number" && rows.some((x) => x.name === "Searched functions" && x.summary === "count primes") && rows.some((x) => x.name === "Set the turn's subject"), "the rows: Ran Python with its code (shown when opened) and a duration, Searched functions, the turn's subject", rows.map((x) => [x.name, x.summary, x.duration_ms]));
  ok(!results[3].includes(KEY) && /my key is \[key\]/.test(results[3]), "a key in a file the model reads: scrubbed before the model reads it", results[3]);
  const answer = turn.parts.filter((p) => p.kind === "message").map((p) => p.text).join("");
  ok(/Here is the spiral: `browser:\/Agents\/A spiral please 7f3a\/spiral\.png`$/.test(answer), "a reply telling the person to run open(...): shown as the address (tidyReply)", answer);
  ok(scrubKeys(`x ${KEY} y`) === "x [key] y", "scrubKeys: a kept key out of any text");
  // (a short key, kept for this tab for an endpoint on this computer: scrubbed from a tool's answer too, as its exact text)
  setKey("http://127.0.0.1:11434/v1", "k3y9Z", false);
  const L2 = browserLoc({ "/leak.txt": "the key is k3y9Z; ak3y9Zb stays\n" });
  const t2 = { id: "s5", title: "short", entries: [], artifacts: [], applied_seq: 0, openModel: { provider: "endpoint", base, model: "stand/in-1b", name: "Stand-in 1B", tools: true } };
  const seen5 = [];
  const srv5 = createServer((req, res) => { let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => {
    const tools = (JSON.parse(b || "{}").messages ?? []).filter((m) => m.role === "tool");
    for (const t of tools) seen5.push(typeof t.content === "string" ? t.content : (t.content ?? []).map((c) => c.text ?? "").join(""));
    res.writeHead(200, { "content-type": "text/event-stream" });
    if (!tools.length) { res.write(chunk({ role: "assistant", content: null, tool_calls: [{ index: 0, id: "c0", type: "function", function: { name: "read", arguments: JSON.stringify({ path: "browser:/leak.txt" }) } }] })); res.write(chunk({}, "tool_calls")); }
    else { res.write(chunk({ role: "assistant", content: "ok" })); res.write(chunk({}, "stop")); }
    res.end("data: [DONE]\n\n"); }); });
  await new Promise((r) => srv5.listen(0, "127.0.0.1", r));
  t2.openModel.base = `http://127.0.0.1:${srv5.address().port}/v1`;
  setKey(t2.openModel.base, KEY, false);
  await openModels({ thread: (id) => (id === t2.id ? t2 : undefined), save() {}, files: { locations: () => [L2], person: () => "Pat" } }).turn("read it", () => {}, t2.id).done;
  srv5.close();
  ok(seen5.length > 0 && !/(^|[^A-Za-z0-9])k3y9Z([^A-Za-z0-9]|$)/.test(seen5.join("\n")) && /the key is \[key\]/.test(seen5[0]) && /ak3y9Zb stays/.test(seen5[0]), "a tool's answer that echoes a 5-character loopback key: scrubbed (as its exact text) before the model reads it", seen5);
}

console.log(`${checks - fails}/${checks} passed${fails ? "" : ", all passed"}`);
process.exit(fails ? 1 : 0);
