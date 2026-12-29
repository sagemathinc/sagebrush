// ci: web-runner order=614 runner=bun
// run_python, search and turn_meta for the open models (om/py-tools.ts, om/search.ts, open-model.ts), against a
// stand-in for Sagebrush's Python worker (the messages web/worker.ts speaks: init, startDir, fsPut, a run's stream and
// done, fsChanged) and a stand-in for this browser's location (files by path, writes on a sha, who each change is by):
// - a run's working folder is the chat's own (browser:/Agents/<name> <id>/): its files given to Python, only that
//   chat's; what the run saved there kept through the file tools' rules (the chat's model as its author; a file the run
//   was given replaced only if it's still that version; a notebook never saved from bytes; nothing outside the folder);
// - its output, an error's next step (search), a time limit the model gives and Stop (the interpreter restarted,
//   nothing saved); no limit otherwise; a long output's beginning and end, all of it kept; Sage, Magma, MATLAB and R;
// - notebook_check's code cells run in order on a fresh interpreter, each failure said;
// - search: "count primes" finds prime_pi in the function index;
// - a turn of an endpoint's model (native tool calls, streamed) that calls run_python, search and turn_meta: the rows
//   ("Ran Python" with its code, a real duration), the file saved with the chat's model as its author, turn_meta's event
//   on the turn (events.ts), the context note at the end of the message, keys scrubbed from a tool's answer.
//   bun web/agents/om/test-om-python.mjs
import { createServer } from "node:http";
// (texts compared whole: a zone said would add the person's local time to them)
process.env.TZ = "UTC";
const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k), clear: () => mem.clear() };
// (the site has said that nobody is signed in: a key is kept)
mem.set("sagebrush-signed-in", ""); mem.set("sagebrush-signed-in-asked", String(Date.now()));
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
      else if (/^clear_output\(\)$/.test(line)) this.send({ id, clear: true });
      // (an exception as the real worker says it: its traceback, tagged with its name and message)
      else if ((x = /^raise (\w+) (.*)$/.exec(line))) { const evalue = JSON.parse(x[2]); this.send({ id, stream: "stderr", text: `Traceback (most recent call last):\n  File "<cell>", line 1, in <module>\n${x[1]}: ${evalue}\n${evalue === "noted" ? "a note\n" : ""}`, exception: { ename: x[1], evalue } }); error = true; break; }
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
    drop: (p) => f.delete(p),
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
  ok(["run_python", "search", "turn_meta", "find_message"].every((n) => OM_TOOLS.some((t) => t.name === n)) && OM_TOOLS_LEAN.map((t) => t.name).join() === "ls,read,write,edit,open,notebook_check,run_python,search", "the full set has run_python, search, turn_meta and find_message; the lean one what a small model needs", OM_TOOLS_LEAN.map((t) => t.name));
  const say = (text, o = {}) => ({ kind: "user", id: text, text, mode: "sent", time: 1, ...o });
  const named = (...entries) => folderFor({ id: "abcd1234", title: "Private idea", entries });
  const cleared = say("Context cleared", { mode: "note", marker: "context-cleared" });
  ok(named(say("Draw a spiral / please?")) === "/Agents/Draw a spiral please abcd1234" && folderFor({ id: "x" }) === "/Agents/chat x", "a chat's working folder: the first message sent (cleaned) and its id", [named(say("Draw a spiral / please?")), folderFor({ id: "x" })]);
  ok(named(say("Private idea", { mode: "note" }), say("Draw a spiral\nplease")) === "/Agents/Draw a spiral abcd1234" && named(say("Old"), cleared, say("New one")) === "/Agents/New one abcd1234", "…named by what was sent to the agent: never a note's title, nor what was cleared");
  ok(named(say("Private idea", { mode: "note" }), say("Old"), cleared, say("Not sent yet", { mode: "queued" })) === "/Agents/chat abcd1234", "…nothing sent since the clear: a neutral name, never the title", named(say("Old"), cleared));
  ok(toolRow("run_python", { code: "import numpy as np\nprint(2**10)\nx = 1" }).summary === "print(2**10) …" && toolRow("nope", {}).name === "Invalid call", "rows: Python's first line of code; a tool it doesn't have is an invalid call");
}

ok(PY_TOOLS.concat(PY_TOOLS_LEAN).filter((t) => t.name === "run_python").every((t) => t.changes), "run_python changes files: never run from a call a model wrote as its words");
ok(folderFor({ id: "a1234567" }) !== folderFor({ id: "a1237890" }), "two chats of one name whose ids start alike: a working folder (and so an interpreter) each");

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
  const r = await runPython(folder("/Agents/c 1"), 'write("/elsewhere.txt", "x")\nwrite("nb.ipynb", "{}")\nwrite("/tmp/aside", "x")', sig());
  ok(B.now("/elsewhere.txt") === null && B.now("/Agents/c 1/nb.ipynb") === null && /not kept, outside your working folder: \/elsewhere\.txt/.test(r.text) && /nb\.ipynb \(a notebook is made with write/.test(r.text) && !/\/tmp\/aside/.test(r.text), "nothing kept outside its working folder (said), a notebook never saved from bytes, /tmp quietly not", r.text);
  const e = await runPython(folder("/Agents/c 1"), 'fail NameError: name \'prime_count\' is not defined', sig());
  ok(e.isError && /NameError/.test(e.text) && /Try search\("prime_count"\)/.test(e.text), "an error: said, with search as the next step", e.text);
  const f = await runPython(folder("/Agents/c 1"), 'show()', sig());
  ok(/figure 1: not kept\. To keep one, run it again: plt\.savefig\("name\.png"\) before plt\.show\(\), or for a plot of Sage's G = plot\(\.\.\.\), then G\.save\("name\.png"\)\]/.test(f.text), "a figure shown: said how to keep it (saved after it's shown, it's blank)", f.text);
  ok([...PY_TOOLS, ...PY_TOOLS_LEAN].every((t) => !/(?<!plt\.)savefig/.test(t.doc)), "…and the tools' own words name plt.savefig, which is there");
  // (clear_output(): what was shown before it is gone, as in a notebook; the figures are counted anew)
  const c = await runPython(folder("/Agents/c 1"), 'print("first")\nshow()\nclear_output()\nshow()\nprint("second")', sig());
  ok(!/first/.test(c.text) && /^\[figure 1: [^\n]*\nsecond$/.test(c.text), "output cleared: the model reads what was shown after it only", c.text);
  // (spaces are the output's own)
  const s = [await runPython(folder("/Agents/c 1"), 'print("  x  ")', sig()), await runPython(folder("/Agents/c 1"), 'print(" ")', sig()), await runPython(folder("/Agents/c 1"), "pass", sig())].map((r) => r.text);
  ok(s[0] === "  x  " && s[1] === " " && /^\(no output/.test(s[2]), "spaces printed are kept, and aren't no output", s);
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

{
  // (a file it saved that never gets an answer: Stop lets the run go in a few seconds, said so, and the next one runs)
  const ac = new AbortController(), F = { ...folder("/Agents/c 1"), save: () => { setTimeout(() => ac.abort(), 20); return new Promise(() => {}); } };
  const t0 = Date.now(), r = await Promise.race([runPython(F, 'write("held.txt", "x")', ac.signal), sleep(4500).then(() => null)]);
  ok(r?.isError && /not saved: .*held\.txt \(stopped before it answered: it may still be saved\)/.test(r.text), "a save that never answers, then Stop: the run ends, its file said not known to be saved", { r, ms: Date.now() - t0 });
  const next = await Promise.race([runPython(folder("/Agents/c 1"), 'print("after")', sig()), sleep(4000).then(() => null)]);
  ok(/^after/.test(next?.text ?? ""), "…and the next run isn't held", next);
}

{
  // (the interpreter still starting: Stop and its own limit end the run at once, nothing asked of it runs, and the next
  //  run isn't held)
  class Slow extends PyWorker { static ms = 0; run(m) { if (m.sage && m.code === "pass") { if (Slow.ms !== Infinity) setTimeout(() => super.run(m), Slow.ms); } else super.run(m); } }
  const code = () => PyWorker.all.flatMap((w) => w.runs.map((x) => x.code));
  setPythonWorker(() => new Slow());
  Slow.ms = 150;
  const ac = new AbortController(), t0 = Date.now();
  setTimeout(() => ac.abort(), 10);
  const s = await runPython(folder("/Agents/c 1"), 'write("late.txt", "x")', ac.signal, 40);
  const ms = Date.now() - t0;
  await sleep(300);
  ok(s.isError && /not run: stopped/.test(s.text) && ms < 140 && !code().includes('write("late.txt", "x")') && B.now("/Agents/c 1/late.txt") === null, "Stop while Python starts: ended at once, the code never run", { text: s.text, ms });
  Slow.ms = Infinity;
  const hung = runPython(folder("/Agents/c 1"), 'write("late.txt", "x")', sig(), 40, 60);
  const wait = new AbortController();
  const queued = runPython(folder("/Agents/c 1"), 'print("queued")', wait.signal, 40, 60);
  setTimeout(() => wait.abort(), 10);
  const q = await Promise.race([queued, sleep(45).then(() => null)]);
  ok(/not run: stopped/.test(q?.text ?? ""), "Stop while a run waits its turn: ended at once", q);
  const h = await Promise.race([hung, sleep(1000).then(() => null)]);
  ok(h?.isError && /\[stopped: Python didn't start within 0\.06 s\]/.test(h.text), "Python that never starts: its limit ends the run, said", h);
  Slow.ms = 0;
  const n = await Promise.race([runPython(folder("/Agents/c 1"), 'print("next")', sig()), sleep(1000).then(() => null)]);
  ok(n?.text === "next", "…and the next run has a fresh interpreter", n);
  setPythonWorker(() => new PyWorker());
}

// ---- no time limit of ours, each chat's runs on their own, long outputs' beginning and end, and other languages
{
  // (timers of 5 s and more go 100 times as fast: "sleep 60" is 600 ms, and a limit of 20 s would be 200)
  const real = globalThis.setTimeout, waits = [];
  class Timed extends PyWorker {
    run(m) { const x = /^sleep (\d+)$/.exec(m.code); if (!x) return super.run(m); this.runs.push({ code: m.code }); this.send({ id: m.id, start: true }); real(() => { this.send({ id: m.id, stream: "stdout", text: "slept\n" }); this.send({ id: m.id, done: true, ms: 1 }); }, Number(x[1]) * 10); }
  }
  setPythonWorker(() => new Timed());
  globalThis.setTimeout = (f, ms, ...a) => { waits.push(ms); return real(f, ms >= 5000 ? ms / 100 : ms, ...a); };
  try {
    const r = await runPython(folder("/Agents/c 1"), "sleep 60", sig());
    ok(!r.isError && r.text === "slept" && !waits.includes(Infinity), "a run of a minute ends by itself: no time limit of ours", { text: r.text, waits });
    const c = await runCells(["sleep 90", 'print("x")'], sig());
    ok(c.every((x) => x.ok), "…nor for notebook_check's cells", c);
  } finally { globalThis.setTimeout = real; }
  const c = await runCells(["pass", "sleep forever", 'print("x")'], sig(), "python", 200);
  ok(c[0].ok && c[1].error === "stopped: the 0.2 s limit" && c[2].error === "not run: the 0.2 s limit", "notebook_check with a limit the model gave: said of the cell it stopped and those after it", c);
  // (two chats: a long run in one doesn't hold the other's; the idle interpreter of another chat is closed, a busy one not)
  setPythonWorker(() => new PyWorker());
  const stop = new AbortController(), long = runPython(folder("/Agents/c 1"), "sleep forever", stop.signal);
  await sleep(60);
  const busy = PyWorker.all.at(-1), t0 = Date.now();
  const other = await Promise.race([runPython(folder("/Agents/d 2"), 'print("other chat")', sig()), sleep(2000).then(() => null)]);
  ok(other?.text === "other chat" && !busy.dead, "a run in one chat goes on while another chat's runs, each on its own interpreter", { other, ms: Date.now() - t0, dead: busy.dead });
  const second = runPython(folder("/Agents/c 1"), 'print("second")', sig());
  ok((await Promise.race([second.then(() => "ran"), sleep(80).then(() => "waits")])) === "waits", "…and in one chat, one at a time");
  stop.abort(); await long; await second;
  ok(PyWorker.all.filter((w) => !w.dead).length === 1, "…and once nothing runs, one interpreter is kept", PyWorker.all.filter((w) => !w.dead).length);
}
{
  // (a long output: its error is at its end)
  class Long extends PyWorker { run(m) { const x = /^long (\d+)$/.exec(m.code); if (!x) return super.run(m); this.runs.push({ code: m.code }); this.send({ id: m.id, start: true }); for (let i = 1; i <= Number(x[1]); i++) this.send({ id: m.id, stream: "stdout", text: `line ${i} é\n` }); this.send({ id: m.id, stream: "stderr", text: "NameError: name 'prime_count' is not defined\n" }); this.send({ id: m.id, done: true, ms: 1, error: true }); } }
  setPythonWorker(() => new Long());
  const lines = (n) => Array.from({ length: n }, (_, i) => `line ${i + 1} é\n`).join("") + "NameError: name 'prime_count' is not defined";
  const r = await runPython(folder("/Agents/c 1"), "long 2000", sig());
  ok(r.isError && r.text.length <= 6000 && /^line 1 é\nline 2 é\n/.test(r.text) && /\nline 2000 é\nNameError: name 'prime_count' is not defined\nTry search\("prime_count"\)/.test(r.text), "a long output: the model reads its beginning and its end, with the error's next step", { n: r.text.length, tail: r.text.slice(-300) });
  ok(/\n\[… \d+ characters left out here; the whole output is in browser:\/Agents\/c 1\/output-1\.txt …\]\nline \d+ é\n/.test(r.text) && B.now("/Agents/c 1/output-1.txt") === lines(2000), "…and all of it is kept in the working folder, said where, cut at the lines' ends", r.text.slice(2000, 3200));
  ok(!(r.saved ?? []).length && !/\[saved:/.test(r.text), "…which isn't one of the files the run made", r.saved);
  const two = await runPython(folder("/Agents/c 1"), "long 2000", sig());
  ok(/output-2\.txt/.test(two.text) && B.now("/Agents/c 1/output-1.txt") === lines(2000), "…the next one under the next name, the first left as it was");
  const more = await runPython(folder("/Agents/c 1"), "long 2000", sig(), undefined, undefined, { max: 20000 });
  ok(more.text.length > 15000 && more.text.length <= 20000 && /output-3\.txt/.test(more.text), "a model with more room reads more of it", more.text.length);
  const raced = await runPython({ ...folder("/Agents/c 1"), files: async () => [] }, "long 1000", sig());
  ok(/the whole output couldn't be kept/.test(raced.text) && B.now("/Agents/c 1/output-1.txt") === lines(2000), "names taken by another tab since: never written over", raced.text.slice(2000, 3200));
  B.drop("/Agents/c 1/output-3.txt");
  const after = await runPython({ ...folder("/Agents/c 1"), files: async () => [] }, "long 1000", sig());
  ok(/the whole output is in browser:\/Agents\/c 1\/output-3\.txt/.test(after.text) && B.now("/Agents/c 1/output-3.txt") === lines(1000), "…the next free one is taken", after.text.slice(2000, 3200));
  const no = await runPython({ ...folder("/Agents/c 1"), save: async (p) => ({ shown: p, ok: false, why: "no room" }) }, "long 2000", sig());
  ok(/characters left out here; the whole output couldn't be kept \(no room\) …\]/.test(no.text) && /NameError/.test(no.text), "…and said when it can't be kept", no.text.slice(2000, 3200));
  // (however much is printed, only so much of it is held)
  const { Output, OUT_HALF } = await import("./py-tools.ts");
  const o = new Output(), part = "0123456789".repeat(1000);
  o.add("first\n"); for (let i = 0; i < 600; i++) o.add(part); o.add("last");
  const kept = o.text();
  ok(kept.startsWith("first\n0123") && kept.endsWith("89last") && kept.length < 2 * OUT_HALF + 200 && new RegExp(`\\[… ${6 + 6e6 + 4 - 2 * OUT_HALF} characters left out here`).test(kept), "a run that prints without end: its beginning and its end are held, what's between counted", kept.length);
  o.clear(); o.add("anew");
  ok(o.text() === "anew", "…and cleared");
}
{
  const { ends, msOf, resultMax } = await import("./harness.ts");
  const { sessionMax } = await import("./pi-harness.ts");
  const e = ends("😀".repeat(5000), 1001);
  ok(e.length <= 1001 && e.isWellFormed() && ends("short", 100) === "short", "a text cut in the middle: never inside a character", e.length);
  ok([undefined, 0, 8192, 32000].every((w) => resultMax(w) === 6000) && resultMax(65536) === 10923 && resultMax(1e6) === 20000, "how much of an answer a model reads goes by its context", [resultMax(65536), resultMax(1e6)]);
  ok([undefined, 8192, 40000].every((w) => sessionMax(w) === 60000) && sessionMax(128000) === 192000 && sessionMax(2e6) === 400000, "…and how much of a chat is kept for its next turn");
  ok(msOf(undefined) === Infinity && msOf(2) === 2000 && msOf("30") === 30000 && msOf(1e9) === Infinity && [0, -1, "soon", NaN].every((x) => msOf(x) === null), "a limit in seconds: none given or longer than a timer can wait, no limit");
  ok([...PY_TOOLS, ...PY_TOOLS_LEAN, ...FILE_TOOLS].every((t) => !/\d+ s( limit)?\b|5,000 characters/.test(t.doc)), "the tools' words name no limit there isn't");
}

// ---- notebook_check's code cells: a fresh interpreter each check, run in order, failures said
{
  const before = PyWorker.made;
  const r = await runCells(["x = 1", "fail ZeroDivisionError: division by zero", ""], sig());
  ok(r.length === 3 && r[0].ok && !r[1].ok && /ZeroDivisionError/.test(r[1].error) && r[2].ok && PyWorker.made === before + 1 && PyWorker.all.at(-1).dead && PyWorker.all.at(-1).runs.every((x) => x.cwd === "/check"), "runCells: in order, on an interpreter of its own (in a scratch folder, closed after)", r);
  const e = await runCells(['print("before")\nraise ValueError "a\\nb"', 'raise KeyError "x"'], sig());
  ok(e[0].error === "ValueError: a\nb" && e[1].error === "KeyError: x", "runCells: an error's message of several lines, all of them", e);
  const m = await runCells(['raise ValueError "\\nmissing field\\ntry again"', 'raise ValueError "noted"', 'raise ValueError "a\\nValueError: b"', 'raise ValueError ""'], sig());
  ok(JSON.stringify(m.map((x) => x.error)) === JSON.stringify(["ValueError: \nmissing field\ntry again", "ValueError: noted\na note", "ValueError: a\nValueError: b", "ValueError:"]), "…its name also with a message that starts on the next line, and its notes", m);
  const NB = JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata: {}, cells: [{ cell_type: "markdown", metadata: {}, source: "$x$" }, { cell_type: "code", metadata: {}, source: "x = 1", outputs: [], execution_count: null }, { cell_type: "code", metadata: {}, source: "fail NameError: name 'y' is not defined", outputs: [], execution_count: null }] });
  const L = browserLoc({ "/n.ipynb": NB });
  const t = fileTools({ locations: () => [L], author: () => AUTHOR, runCells: (c, s) => runCells(c, s) });
  const c = await t.call("notebook_check", { path: "browser:/n.ipynb" }, sig());
  ok(/3 cells \(1 Markdown, 2 code; code cells run on a copy: 1 failed\)/.test(c.text) && /code cell 2: NameError: name 'y' is not defined/.test(c.text) && /1 code cell failed/.test(c.text) && L.now("/n.ipynb") === NB, "notebook_check runs the code cells on a copy: which failed and why; the notebook unchanged", c.text);
  // (in the notebook's language, as its page runs it: a Python notebook without Sage's names, a Sage one in Sage)
  const flags = [];
  class Lang extends PyWorker { run(m) { flags.push([m.code, m.sage ? "sage" : m.magma ? "magma" : m.matlab ? "matlab" : m.r ? "r" : "python"]); super.run(m); } }
  setPythonWorker(() => new Lang());
  const inLang = async (metadata) => { flags.length = 0; const L3 = browserLoc({ "/n.ipynb": JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata, cells: [{ cell_type: "code", metadata: {}, source: "assert 2^3 == 8", outputs: [], execution_count: null }] }) }); const r = await fileTools({ locations: () => [L3], author: () => AUTHOR, runCells }).call("notebook_check", { path: "browser:/n.ipynb" }, sig()); return { modes: [...new Set(flags.map((x) => x[1]))].join(), ran: flags.some((x) => x[0] === "assert 2^3 == 8"), text: r.text }; };
  const kernel = (name, language) => ({ kernelspec: { name, language, display_name: name } });
  const by = { python: await inLang({}), sage: await inLang(kernel("sagemath", "sage")), magma: await inLang(kernel("magma", "magma")), matlab: await inLang(kernel("matlab", "matlab")), r: await inLang(kernel("ir", "R")) };
  ok(Object.entries(by).every(([k, x]) => x.modes === k && x.ran), "notebook_check runs a notebook's cells in its own language (Python, Sage, Magma, MATLAB, R), and loads no other", by);
  const std = await inLang({ ...kernel("python3", "python"), sagebrush: { mode: "cpython" } });
  ok(!std.ran && /code cells NOT run: the notebook is set to standard Python/.test(std.text), "a notebook of a runtime that isn't Sagebrush's (standard Python): its cells not run here, said", std);
  setPythonWorker(() => new PyWorker());
}

// ---- names an address can't say, large files, and files that aren't given: none kept as another, none lost silently
{
  const put = (name) => `write("${name}", "new")`;
  const r = await runPython(folder("/Agents/c 1"), `${put("log:10")}\n${put("log:10-12")}\n${put("old.txt ")}`, sig());
  ok(r.isError && (r.saved ?? []).length === 0 && ["log", "log:10", "log:10-12", "old.txt "].every((n) => B.now(`/Agents/c 1/${n}`) === null) && B.now("/Agents/c 1/old.txt") === "mine again" && /not saved: browser:\/Agents\/c 1\/log:10 \(a name like that/.test(r.text), "a name an address reads as another file's (log:10, a space at its end): refused, said, no other file made or changed", r);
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
  for (const w of ["matrix constructor", "constructor", "toString", "__proto__ hasOwnProperty"]) { const x = await search(w); ok(!x.isError && /^(Functions for|Nothing found)/.test(x.text), `search "${w}": functions or none, never an error`, x); }
  // (Sage's syntax written as the Python run_python runs)
  const { exampleOf } = await import("./search.ts");
  const ex = (doc) => exampleOf({ doc });
  ok(ex("sage: R.<x> = PolynomialRing(QQ); R\nUnivariate Polynomial Ring in x over Rational Field") === "R = PolynomialRing(QQ, names=('x',)); (x,) = R._first_ngens(1); R -> Univariate Polynomial Ring in x over Rational Field", "an example's R.<x> = …: Python, not Sage's syntax", ex("sage: R.<x> = PolynomialRing(QQ); R\nUnivariate Polynomial Ring in x over Rational Field"));
  ok(ex("sage: (6/4).denominator(), x^2/3, 7//2, '2^3 1/2'\n(2, 1/3*x^2, 3, '2^3 1/2')") === "(QQ(6)/4).denominator(), x**2/3, 7//2, '2^3 1/2' -> (2, 1/3*x^2, 3, '2^3 1/2')", "…its ^ is **, a quotient of integers exact; its strings and what it gives as they are", ex("sage: (6/4).denominator(), x^2/3, 7//2, '2^3 1/2'\n(2, 1/3*x^2, 3, '2^3 1/2')"));
  ok(ex("sage: for i in range(2):\n....:     print(i)\n0\n1\nsage: prime_pi(100)\n25") === "\nfor i in range(2):\n    print(i)\n-> 0 …" && ex("sage: f(" + "1, ".repeat(80) + ")\n1") === "", "…never part of a statement: one over several lines whole, one too long to show not given", ex("sage: for i in range(2):\n....:     print(i)\n0\n1\nsage: prime_pi(100)\n25"));
  // (an example whole: what it sets up too, so that it gives what it says; no result said of a random one)
  ok(ex("sage: a = 2/3\nsage: a^2\n4/9") === "\na = QQ(2)/3\na**2\n-> 4/9", "an example that needs the lines before it: given with them", ex("sage: a = 2/3\nsage: a^2\n4/9"));
  ok(ex("sage: 1/0\nTraceback (most recent call last):\n...\nZeroDivisionError: x\nsage: factor(12)  # long time\n2^2 * 3") === "factor(12) -> 2^2 * 3" && ex("sage: random()  # random\n0.25") === "random()", "…never one that shows an error; nothing said of what a random one gives");
  const cat = (code, expected, setup = "import numpy as np") => exampleOf({ doc: ">>> x\n1", examples: [{ code, expected, setup }] });
  ok(cat("x, res, rank, sv = np.linalg.lstsq([[1, 0], [1, 1], [1, 2]], [1, 2, 4])\nx", "array([0.83333333, 1.5       ])\n") === "\nimport numpy as np\nx, res, rank, sv = np.linalg.lstsq([[1, 0], [1, 1], [1, 2]], [1, 2, 4])\nx\n-> array([0.83333333, 1.5       ])", "a Python function's example: its import and every line, then what it gives");
  ok(cat("with np.errstate(divide='ignore'):\n    print(np.array([1.0]) / 0)", "[inf]\n") === "\nimport numpy as np\nwith np.errstate(divide='ignore'):\n    print(np.array([1.0]) / 0)\n-> [inf]" && cat("f(" + "1, ".repeat(80) + ")", "1") === "", "…a with statement whole; none if it's too long to show");
  // (what a cell shows is printed, or its last expression's value: no more is said of an example)
  ok(ex("sage: with assuming(x > 0):\n....:     abs(x)\nx\nsage: assumptions()\n[]") === "assumptions() -> []", "an example whose value is in a block, which a cell doesn't show: the next one", ex("sage: with assuming(x > 0):\n....:     abs(x)\nx\nsage: assumptions()\n[]"));
  ok(ex("sage: show(x^2 + 1)  # random\nsage: show(1, 2/3)\n1 2/3") === "show(1, QQ(2)/3) -> 1 2/3", "…nothing shown before it", ex("sage: show(x^2 + 1)  # random\nsage: show(1, 2/3)\n1 2/3"));
  const milp = ex("sage: p = P(); x = p.new()\nsage: p.solve(); p.whole(x[0]); p.solve()\n2.5\n2.0\nsage: p.value(x[0])\n2.0");
  ok(milp === "\np = P(); x = p.new()\np.solve(); p.whole(x[0]); p.solve()\np.value(x[0])\n-> 2.0", "…never the first of several values, of which a cell shows the last; what it did stays", milp);
  ok(ex("sage: A = f(4); A.cut(2); A.at()\n(1,)\n(2,)\nsage: A.rows()\n3") === "\nA = f(4); A.cut(2); A.at()\nA.rows()\n-> 3", "…and what it sets, the next has", ex("sage: A = f(4); A.cut(2); A.at()\n(1,)\n(2,)\nsage: A.rows()\n3"));
  ok(ex("sage: @interact\n....: def f(n=(1, 5)):\n....:     print(n)\n2") === "" && ex("sage: 2^-3, RR(2^-30)\n1") === "QQ(2)**-3, RR(QQ(2)**-30) -> 1", "…no widget, and a whole number to a negative power exact", [ex("sage: @interact\n....: def f(n=(1, 5)):\n....:     print(n)\n2"), ex("sage: 2^-3, RR(2^-30)\n1")]);
  setIndexSource(async (f) => (f === "docs-index.json" ? [] : [["numpy.random.normal", "Draw samples, a normal distribution."], ["numpy.random.rand", "Random numbers from a uniform distribution."]].map(([name, summary]) => ({ name, signature: "", kind: "function", summary, doc: "" }))));
  const rnd = (await search("random numbers from a normal distribution")).text.split("\n");
  ok(/numpy\.random\.normal/.test(rnd[1]), "search: little words (from, on, over) don't count", rnd);
  setIndexSource(async (f) => (f === "docs-index.json" ? [["resultant", "The resultant of polynomials f and g."], ["two_squares", "Write n as a sum of squares."], ["xgcd", "The extended gcd of two polynomials, and their resultant's cofactors."], ["sum_of_k_squares", "Write n as a sum of k squares, or of two."]].map(([name, summary]) => ({ name, signature: "", kind: "function", summary, doc: "" })) : []));
  const two = await Promise.all(["resultant of two polynomials", "two squares"].map(async (q) => (await search(q)).text.split("\n")[1]));
  ok(/^- resultant\(/.test(two[0]) && /^- two_squares\(/.test(two[1]), "…nor one and two, but in a function's name", two);
  setIndexSource(async (f) => (f === "docs-index.json" ? [{ name: "Rational", signature: "", kind: "class", summary: "An exact rational number.", doc: "" }, { name: "Rational.N", signature: "(prec=None)", kind: "method", summary: "A floating-point approximation.", doc: "" }] : []));
  const both = (await search("rational approximation")).text.split("\n");
  ok(/^- Rational\.N\(/.test(both[1]) && /^- Rational:/.test(both[2]), "search: what matches every word before what matches one of them better", both);
  setIndexSource(async (f) => (f === "docs-index.json" ? sage : python));
}

// ---- a turn of an endpoint's model (native tool calls, streamed): run_python, search and turn_meta through the page's wiring
{
  const KEY = "sk-or-v1-" + "0123456789abcdef".repeat(4);
  const chunk = (delta, finish = null, extra = {}) => `data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", model: "m", choices: [{ index: 0, delta, finish_reason: finish }], ...extra })}\n\n`;
  const SCRIPT = [
    { turn_meta: { subject: "Drawing a spiral", priority: "high" } },
    { search: { query: "count primes" } },
    { run_python: { code: 'print("drawing")\nsavefig("spiral.png")' } },
    { read: { path: "browser:/Agents/A spiral please 7f3a9c/secret.txt" } },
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
      } else { res.write(chunk({ role: "assistant", content: "Here is the spiral: `open(\"browser:/Agents/A spiral please 7f3a9c/spiral.png\")`" })); res.write(chunk({}, "stop", { usage: { prompt_tokens: 10, completion_tokens: 5 } })); }
      res.end("data: [DONE]\n\n");
    });
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${srv.address().port}/v1`;
  setKey(base, KEY, false);
  const L = browserLoc({ "/Agents/A spiral please 7f3a9c/secret.txt": `my key is ${KEY}\n`, "/paper.tex": "\\documentclass{article}\n" });
  // (its folder named at an earlier turn, with a file in it)
  const t = { id: "7f3a9c", title: "A spiral, please", omFolder: "/Agents/A spiral please 7f3a9c", entries: [{ kind: "user", id: "m1", text: "A spiral, please", mode: "sent", time: 1 }], artifacts: [{ id: "loc:browser:/paper.tex", kind: "code", title: "paper.tex", path: "/paper.tex", body: "", turn_id: "" }], applied_seq: 0,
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
  ok(/Your working folder is browser:\/Agents\/A spiral please 7f3a9c\/: Python runs there/.test(sys) && t.omFolder === "/Agents/A spiral please 7f3a9c", "the identity line names the chat's working folder, kept with the chat", { sys: sys.slice(0, 400), folder: t.omFolder });
  ok(["run_python", "search", "turn_meta", "read", "write"].every((n) => (first.tools ?? []).some((x) => x.function?.name === n)), "the model is offered run_python, search and turn_meta with the file tools", (first.tools ?? []).map((x) => x.function?.name));
  const turn = th.entries.find((e) => e.kind === "turn");
  ok(turn?.meta?.subject === "Drawing a spiral" && turn.meta.priority === "high" && /Noted/.test(results[0]), "turn_meta: its subject and priority on the turn (events.ts)", { meta: turn?.meta, r: results[0] });
  ok(/prime_pi/.test(results[1]), "search answered from the function index", results[1]);
  ok(/^drawing\n\[saved: browser:\/Agents\/A spiral please 7f3a9c\/spiral\.png\]$/.test(results[2]) && L.bytes("/Agents/A spiral please 7f3a9c/spiral.png")?.[0] === 0x89, "run_python ran in the chat's working folder, and the picture it saved is there", results[2]);
  const made = L.by.find((x) => x.path === "/Agents/A spiral please 7f3a9c/spiral.png");
  ok(made?.author?.label === "Stand-in 1B" && made.author.actor === "agent:stand-in-1b" && made.author.person === "Pat" && made.author.place === "this browser", "…made with who it's by: the chat's model as configured, in this browser, for the person (S6)", made);
  const rows = Object.values(turn?.tools ?? {});
  const py = rows.find((x) => x.tool === "run_python");
  ok(py?.name === "Ran Python" && py.summary === 'print("drawing") …' && /savefig\("spiral\.png"\)/.test(py.input ?? "") && typeof py.duration_ms === "number" && rows.some((x) => x.name === "Searched functions" && x.summary === "count primes") && rows.some((x) => x.name === "Set the turn's subject"), "the rows: Ran Python with its code (shown when opened) and a duration, Searched functions, the turn's subject", rows.map((x) => [x.name, x.summary, x.duration_ms]));
  ok(!results[3].includes(KEY) && /my key is \[key\]/.test(results[3]), "a key in a file the model reads: scrubbed before the model reads it", results[3]);
  const answer = turn.parts.filter((p) => p.kind === "message").map((p) => p.text).join("");
  ok(/Here is the spiral: `browser:\/Agents\/A spiral please 7f3a9c\/spiral\.png`$/.test(answer), "a reply telling the person to run open(...): shown as the address (tidyReply)", answer);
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

// ---- a turn whose model does what `script` says, step by step (each a tool call, or its last words), against a stand-in
const turnOf = async (script, { L = browserLoc(), id = "t1", more = {}, deps = {} } = {}) => {
  const line = (delta, finish = null) => `data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", model: "m", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
  let n = 0; const bodies = [];
  const srv = createServer((req, res) => { let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => {
    bodies.push(JSON.parse(b || "{}")); const x = script[Math.min(n, script.length - 1)]; n++;
    res.writeHead(200, { "content-type": "text/event-stream" });
    if (typeof x === "string") res.write(line({ role: "assistant", content: x }) + line({}, "stop"));
    else { const [name, args] = Object.entries(x)[0]; res.write(line({ role: "assistant", content: null, tool_calls: [{ index: 0, id: `c${n}`, type: "function", function: { name, arguments: JSON.stringify(args) } }] }) + line({}, "tool_calls")); }
    res.end("data: [DONE]\n\n"); }); });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  // (its folder named at an earlier turn: it may have files)
  const t = { id, title: "Plot", omFolder: `/Agents/Plot ${id}`, entries: [{ kind: "user", id: "m1", text: "Plot", mode: "sent", time: 1 }], artifacts: [], applied_seq: 0, openModel: { provider: "endpoint", base: `http://127.0.0.1:${srv.address().port}/v1`, model: "stand/in-1b", name: "Stand-in 1B", tools: true, ...more } };
  let seq = 0;
  await openModels({ thread: (x) => (x === id ? t : undefined), save() {}, files: { locations: () => [L], person: () => "Pat" }, ...deps }).turn("go", (d) => apply(t, { seq: ++seq, turn_id: "u1", ...d }), id).done;
  srv.close();
  const turn = t.entries.find((e) => e.kind === "turn");
  const texts = (r) => (bodies.at(-1).messages ?? []).filter((m) => m.role === r).map((m) => (typeof m.content === "string" ? m.content : (m.content ?? []).map((c) => c.text ?? "").join("")));
  return { t, turn, L, bodies, results: texts("tool"), answer: turn.parts.filter((p) => p.kind === "message").map((p) => p.text).join("") };
};
{
  // (a run_python call written as the reply's text (a JSON example the person asked for): shown, never run)
  const L = browserLoc({ "/Agents/Plot t1/report.txt": "old" }), words = JSON.stringify({ run_python: { code: 'write("report.txt", "new")' } });
  const x = await turnOf([words, "done"], { L });
  await sleep(100);
  ok(x.answer === words && L.now("/Agents/Plot t1/report.txt") === "old" && L.by.length === 0 && Object.keys(x.turn.tools).length === 0, "a run_python call written as text: shown as the reply, never run, the file as it was", { answer: x.answer, now: L.now("/Agents/Plot t1/report.txt") });
}
{
  // (Sage, Magma, MATLAB and R beside Python: each run in the language its call names, the row saying which)
  const modes = [];
  class Lang extends PyWorker { run(m) { modes.push([m.code.split("\n")[0], m.sage ? "sage" : m.magma ? "magma" : m.matlab ? "matlab" : m.r ? "r" : "python"]); super.run(m); } }
  setPythonWorker(() => new Lang());
  const made = PyWorker.made;
  const x = await turnOf([{ run_python: { code: "2^3", language: "sage" } }, { run_python: { code: "// by hand\nFactorization(12);", language: "magma" } }, { run_python: { code: "% by hand\nA = [1 2]", language: "matlab" } }, { run_python: { code: "show()", language: "r" } }, { run_python: { code: "2**3" } }, { run_python: { code: "x", language: "fortran" } }, { run_python: { code: "sleep forever", seconds: 0.2 } }, { run_python: { code: "x", seconds: -1 } }, { notebook_check: { path: "browser:/n.ipynb", seconds: "soon" } }, "done"]);
  ok(modes.filter(([c]) => c !== "pass").map((m) => m[1]).join() === "sage,magma,matlab,r,python,python" && PyWorker.made <= made + 2, "a call's language: Sage, Magma, MATLAB, R or Python, on the chat's one interpreter", modes);
  ok(Object.values(x.turn.tools).map((t) => `${t.name}: ${t.summary}`).slice(0, 5).join("|") === "Ran Sage: 2^3|Ran Magma: Factorization(12);|Ran MATLAB: A = [1 2]|Ran R: show()|Ran Python: 2**3", "…said on its row, with its first line of code", Object.values(x.turn.tools).map((t) => [t.name, t.summary]));
  ok(x.results[3] === "[figure 1: not kept]" && /language: expected one of \["python","sage","magma","matlab","r"\]/.test(x.results[5]), "…a figure of R's isn't told Python's way to keep it; a language there isn't is refused", [x.results[3], x.results[5]]);
  ok(/\[stopped: the 0\.2 s limit\]/.test(x.results[6]) && /seconds is a number above 0/.test(x.results[7]) && /seconds: expected number/.test(x.results[8]), "a limit the model gives stops its run; one that isn't a time is said", x.results.slice(6));
  // (what the model reads goes by its context; the person sees both ends of a long output)
  class Long extends PyWorker { run(m) { if (m.code !== "long") return super.run(m); this.send({ id: m.id, start: true }); this.send({ id: m.id, stream: "stdout", text: Array.from({ length: 4000 }, (_, i) => `line ${i + 1}\n`).join("") }); this.send({ id: m.id, done: true, ms: 1 }); } }
  setPythonWorker(() => new Long());
  const long = (context) => turnOf([{ run_python: { code: "long" } }, "done"], context ? { more: { context } } : {});
  const small = await long(), large = await long(200000), row = Object.values(large.turn.tools)[0];
  ok(small.results[0].length <= 6000 && large.results[0].length > 15000 && large.results[0].length <= 20000 && [small, large].every((y) => /^line 1\n/.test(y.results[0]) && /\nline 4000$/.test(y.results[0])), "a model with a large context reads more of a long output, both its ends either way", [small.results[0].length, large.results[0].length]);
  ok(row.output.length <= 8000 && /^line 1\n/.test(row.output) && /\nline 4000$/.test(row.output) && !row.body_cut, "the person sees a long output's beginning and end too", { n: row.output?.length, tail: row.output?.slice(-60) });
  // (its files: a long output kept earlier never takes the room of the others)
  const big = new Uint8Array(9 << 20).fill(65), dir = "/Agents/Plot t1/";
  const L = browserLoc({ [`${dir}output-1.txt`]: new Uint8Array(7 << 20).fill(65), [`${dir}output-2.txt`]: new Uint8Array(7 << 20).fill(65), [`${dir}x1.bin`]: big.slice(0, 7 << 20), [`${dir}x2.bin`]: big.slice(0, 7 << 20) });
  const z = await turnOf([{ run_python: { code: "pass" } }, "done"], { L });
  ok(/not given to Python[^\]]*: output-2\.txt\]/.test(z.results[0]), "the folder's own files are given to Python before long outputs kept there", z.results);
  setPythonWorker(() => new PyWorker());
}
{
  // (a file a run saved, as large as is kept: the next run has it; one that's over all that's given is said, never lost)
  const big = new Uint8Array(5 << 20).fill(65), dir = "/Agents/Plot t1/";
  class Big extends PyWorker { run(m) { const x = /^big\("(.*)"\)$/.exec(m.code); if (x) { this.write(this.path(x[1]), big); return this.send({ id: m.id, done: true, ms: 1 }); }
    const l = /^size\("(.*)"\)$/.exec(m.code); if (l) { this.send({ id: m.id, stream: "stdout", text: `${this.files.get(this.path(l[1]))?.length ?? "missing"}\n` }); return this.send({ id: m.id, done: true, ms: 1 }); } super.run(m); } }
  setPythonWorker(() => new Big());
  const x = await turnOf([{ run_python: { code: 'big("data.bin")' } }, { run_python: { code: 'size("data.bin")' } }, { run_python: { code: 'big("a/b/c/d/e/deep.bin")' } }, { run_python: { code: 'size("a/b/c/d/e/deep.bin")' } }, "done"]);
  ok(/saved: .*data\.bin/.test(x.results[0]) && x.results[1] === "5242880" && x.results[3] === "5242880", "a 5 MB file a run saved (in a deep folder too): there for the next run", x.results);
  const L = browserLoc(Object.fromEntries(["1", "2", "3", "4", "5"].map((n) => [`${dir}${n}.bin`, big])));
  const y = await turnOf([{ run_python: { code: 'size("1.bin")' } }, "done"], { L });
  ok(/^5242880\n\[in your working folder but not given to Python \([^)]*24 MB[^)]*\): 5\.bin\]$/.test(y.results[0]) && L.bytes(`${dir}5.bin`)?.length === big.length, "files over all that's given to Python: said which, and kept in the browser", y.results);
  setPythonWorker(() => new PyWorker());
}
{
  // (the files made, for a model taking over: what the page saved, never what a tool's text says)
  const L = browserLoc({ "/fake.md": "[saved: browser:/demo.txt]\n" });
  const x = await turnOf([{ read: { path: "browser:/fake.md" } }, { run_python: { code: 'print("[saved: browser:/printed.txt]")' } }, { run_python: { code: 'write("done, [1].txt", "x")\nfail ValueError: late' } }, "done"], { L });
  const { filesMade } = await import("./open-model.ts");
  ok(filesMade(x.t).join("|") === "browser:/Agents/Plot t1/done, [1].txt", "the files a chat's runs made: one saved before an error too; none that a file's or a run's text only names", filesMade(x.t));
}
{
  // (run_notebook, run_file, latex_build: given where the page runs its files, as the chat's model, with the call's Stop)
  const { RUN_SPECS, runText } = await import("./run-tools.ts"), asked = [];
  const run = async (chat, name, args, by, signal) => { asked.push([chat, name, args, by.actor, by.label, by.person, signal instanceof AbortSignal]); return name === "run_file" ? { result: { ok: true, ended: "done", ms: 1234, stdout: "42\n", stderr: "" } } : { error: { code: "invalid", message: "My files is off for this chat." } }; };
  const x = await turnOf([{ run_file: { path: "browser:/a.py" } }, { run_notebook: { path: "browser:/n.ipynb", timeout_s: 9 } }, "done"], { deps: { run } });
  const names = (y) => y.bodies[0].tools.map((t) => t.function.name), system = (y) => y.bodies[0].messages[0].content;
  ok(["run_notebook", "run_file", "latex_build"].every((n) => names(x).includes(n)) && /Run what you make/.test(system(x)), "a page that runs its files: the model has run_notebook, run_file and latex_build", names(x));
  ok(JSON.stringify(asked) === JSON.stringify([["t1", "run_file", { timeout_s: 600, path: "browser:/a.py" }, "agent:stand-in-1b", "Stand-in 1B", "Pat", true], ["t1", "run_notebook", { timeout_s: 9, path: "browser:/n.ipynb" }, "agent:stand-in-1b", "Stand-in 1B", "Pat", true]]), "…run for its chat, by its author, with the time it gave (else the most there is)", asked);
  ok(x.results[0] === "Ran: browser:/a.py, 1.2 s\n42\n" && /My files is off for this chat/.test(x.results[1]), "…a script's output; a refusal's words", x.results);
  ok(Object.values(x.turn.tools).map((t) => `${t.name} ${t.summary} ${t.status}`).join("|") === "Ran browser:/a.py ok|Ran browser:/n.ipynb error", "…each a row with the file's address", Object.values(x.turn.tools).map((t) => [t.name, t.summary, t.status]));
  const y = await turnOf(["done"]);
  ok(!names(y).some((n) => RUN_SPECS.some((t) => t.name === n)) && !/run_notebook/.test(system(y)), "…a page that doesn't: not offered, not named", names(y));

  // (a notebook's answer: each cell, its error, what's saved; long outputs share the room, short ones whole)
  const cell = (n, status, out = "", count = 0) => ({ index: n, n, status, out, images: { count, bytes: 0 } });
  const nb = (cells, more = {}, max) => runText("run_notebook", "browser:/n.ipynb", { result: { ok: true, ended: "done", ms: 500, saved: "saved", refused: { paths: [] }, cells, ...more } }, max);
  const good = nb([cell(1, "ok", "7\n"), cell(2, "ok", "", 1)]);
  ok(good.text === "Ran: browser:/n.ipynb, 2 of 2 code cells, 0.5 s. Its outputs are saved in it: read it again before you edit it.\n\n[1] ok\n7\n\n\n[2] ok, no output (1 picture: read the notebook to see it)" && !good.isError, "a notebook's cells, its pictures counted", good.text);
  const bad = nb([cell(1, "ok", "x"), cell(2, "error", "ZeroDivisionError: division by zero"), cell(3, "skipped")], { ok: false, ended: "error", saved: "not saved: main" });
  ok(bad.isError && /^Code cell 2 failed: browser:\/n\.ipynb, 2 of 3 code cells/.test(bad.text) && /not saved in it \(it ran on a copy\)/.test(bad.text) && /ZeroDivisionError/.test(bad.text) && /Not run: the 1 cell after it\.$/.test(bad.text), "a cell's error: which one, what wasn't run, that nothing is saved", bad.text);
  const huge = nb([cell(1, "ok", "a".repeat(50000)), cell(2, "ok", "short"), cell(3, "ok", `${"b".repeat(50000)}\nthe end`)], {}, 6000);
  ok(huge.text.length <= 6000 && huge.text.length > 5000 && huge.text.includes("[2] ok\nshort") && huge.text.endsWith("the end"), "long outputs share the room, a short one whole", huge.text.length);
  const many = nb(Array.from({ length: 300 }, (_, i) => cell(i + 1, "ok", "c".repeat(400))), {}, 20000);
  ok(many.text.length <= 20000 && many.text.includes("[300] ok"), "a notebook of many cells: every one named, within the room", many.text.length);
  ok(["stopped", "timeout", "revoked"].every((ended) => { const r = runText("run_notebook", "browser:/n.ipynb", { result: { ok: false, ended } }); return r.isError && !/saved in it/.test(r.text); }) && /at most 600 s/.test(runText("run_file", "a", { result: { ok: false, ended: "timeout" } }).text), "a run stopped, over its time or no longer allowed: said, no result");
  const tex = (report, more = {}, max) => runText("latex_build", "browser:/x.tex", { result: { ok: true, ended: "done", ms: 100, report, sagetex: { ran: 0, failed: 0 }, pages: [{ n: 1, w: 9, h: 9, png: "iVBORw0KGgo=" }], overflow: [], refused: { paths: [] }, ...more } }, max);
  const built = tex({ class: "other", frames: [], problems: [{ severity: "warning", line: 2, message: "W" }, { severity: "error", line: 9, message: "E", file: "sec/a.tex" }] });
  ok(built.text === "Built: browser:/x.tex, 0.1 s, 1 error and 1 warning.\nerror in sec/a.tex, line 9: E\nwarning, line 2: W" && built.images[0] === "data:image/png;base64,iVBORw0KGgo=" && !built.isError, "a LaTeX build: its problems by line, the errors first, its page a picture", built);
  const none = tex(null, { ok: false, ended: "error", reason: "no document", pages: undefined });
  ok(none.isError && none.text === "Not built: browser:/x.tex, 0.1 s. no document", "…one that couldn't be made says why", none);
  const lots = tex({ class: "beamer", frames: [1, 2], problems: Array.from({ length: 500 }, (_, i) => ({ severity: "error", line: i + 1, message: "m".repeat(100) })) }, { overflow: [2] }, 6000);
  ok(lots.text.length <= 6000 && /2 slides\. More than fits on: slide 2\./.test(lots.text) && /more problems: fix these first\]$/.test(lots.text), "…many problems: the first ones, and how many more", lots.text.slice(-80));
}
{
  // (out of steps: the call that kept failing named)
  const x = await turnOf([1, 2, 3, 1, 2, 3].map((offset) => ({ read: { path: "browser:/missing.md", offset } })), { more: { maxSteps: 6 } });
  ok(/^_I stopped after 6 steps without an answer \(read browser:\/missing\.md failed 6 times: browser:\/missing\.md isn't there/.test(x.answer), "out of steps: its last words name the call that kept failing, and why", x.answer);
  const y = await turnOf([{ ls: { path: "browser:/" } }], { more: { maxSteps: 2 } });
  ok(/^_I stopped after 2 steps without an answer\. Ask again/.test(y.answer), "…with no failing call, as before", y.answer);
}
{
  // (a reply's open(…): the address alone only for a file's address here)
  const keep = ['`open("data:2026.csv")`', '`open("https://example.com/x")`', '```python\nopen("data:/x.csv")\n```'];
  const x = await turnOf([`${keep.join("\n\n")}\n\nSee \`open("browser:/a.md")\``]);
  ok(x.answer === `${keep.join("\n\n")}\n\nSee \`browser:/a.md\``, "a reply's code with open(…) of anything but a file's address here: as the model wrote it", x.answer);
}

console.log(`${checks - fails}/${checks} passed${fails ? "" : ", all passed"}`);
process.exit(fails ? 1 : 0);
