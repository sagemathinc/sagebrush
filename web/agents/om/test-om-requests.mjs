// ci: web-runner order=615 runner=bun
// What an open model is sent, on the raw request bodies, through a chat's own session (messages sent, queued, steered,
// stopped, sent again (Retry), the model changed, the context cleared): never a word of a message that's still queued or
// from before the last "Context cleared" line (its text, its answer, its files, its working folder's name), and with no
// clear, everything the chat said. First each rule by itself, then many sequences of all of them.
//   bun web/agents/om/test-om-requests.mjs
import { createServer } from "node:http";
// (texts compared whole: a zone said would add the person's local time to them)
process.env.TZ = "UTC";

const kept = new Map();
globalThis.localStorage ??= { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, String(v)), removeItem: (k) => void kept.delete(k), key: (i) => [...kept.keys()][i] ?? null, get length() { return kept.size; } };
// (nobody is signed in, by the site's answer)
localStorage.setItem("sagebrush-signed-in", ""); localStorage.setItem("sagebrush-signed-in-asked", String(Date.now()));
const { openModels, STOP_MS } = await import("./open-model.ts");
const { folderOf, leftOut, leftWords, oldFolders, openedAgain, tabsOfClone } = await import("./folder.ts");
const { setPythonWorker } = await import("./py-tools.ts");
const { mergeThread } = await import("../../workspace/agent-chat/thread-merge.ts");
const { ChatSession } = await import("../../workspace/agent-chat/session.ts");
const { zoneHere } = await import("../../workspace/person-time.ts");
const { withEngine, WEBLLM_MODELS } = await import("./webllm/engine.ts");
const { putMarker, sinceClear } = await import("../../workspace/agent-chat/events.ts");

let fails = 0, n = 0;
const ok = (cond, msg, detail) => { n++; if (!cond) { fails++; console.log(`FAIL ${msg}  ${JSON.stringify(detail)?.slice(0, 900)}`); } else console.log(`ok   ${msg}`); };
const enc = new TextEncoder();
const hex = async (b) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", b))].map((x) => x.toString(16).padStart(2, "0")).join("");
const until = async (f, what) => { for (const end = Date.now() + 15_000; Date.now() < end; ) { if (f()) return; await new Promise((r) => setTimeout(r, 2)); } throw new Error(`waited for ${what}`); };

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
//      "wait" answers only when let go (or stopped), "fail" is refused, "call {name, args}" calls that tool,
//      "silent" never answers, "busy" is told to come back later, "halfbusy" the same, its words never ending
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
    if (/^SAY: \w+ silent/.test(now)) return; // (never answers)
    if (/^SAY: \w+ halfbusy/.test(now)) { res.writeHead(429, { "content-type": "application/json", "retry-after": "8" }); return void res.write('{"error": {"mess'); }
    if (/^SAY: \w+ busy/.test(now)) { res.writeHead(429, { "content-type": "application/json", "retry-after": "8" }); return res.end(JSON.stringify({ error: { message: "busy" } })); }
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.on("error", () => {});
    if (/^SAY: \w+ wait/.test(now)) { res.write(chunk({ role: "assistant", content: "part " })); await new Promise((r) => { letGo = r; res.on("close", r); }); }
    const folder = /Your working folder is (browser:\/Agents\/[^\n]*?\/):/.exec(textOf(j.messages[0].content))?.[1] ?? "";
    if (/^SAY: \w+ astext/.test(now)) { res.write(chunk({ role: "assistant", content: `{"name": "read", "arguments": {"path": "browser:/a.txt"}}` })); res.write(chunk({}, "stop")); return res.end("data: [DONE]\n\n"); }
    const calls = /^SAY: \w+ call (\{.*\})/.exec(now)?.[1];
    if (calls && !tool) { const c = JSON.parse(calls); res.write(chunk({ role: "assistant", content: null, tool_calls: [{ index: 0, id: "c1", type: "function", function: { name: c.name, arguments: JSON.stringify(c.args) } }] })); res.write(chunk({}, "tool_calls")); }
    else if (/^SAY: \w+ write/.test(now) && !tool) { res.write(chunk({ role: "assistant", content: null, tool_calls: [{ index: 0, id: "c1", type: "function", function: { name: "write", arguments: JSON.stringify({ path: `${folder}file${word}.txt`, content: `made by ${word}` }) } }] })); res.write(chunk({}, "tool_calls")); }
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
  const s = new ChatSession({ load: () => null, store() {}, zone: zoneHere, pairing: () => null, mayDemo: () => true, inPage: () => true, localAgent: () => t.openModel.name, opened: open, demo: (p, e, c, o, by, zone) => om.turn(p, e, c, o, by, zone), emitted() {}, changed() {}, notSent() {}, ...over.host });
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

// ---- a stored chat continues from its saved exchanges or the visible conversation
for (const [what, memory, extra, reuse] of [
  ["marked as having shared context", true, "old notes", false],
  ["before the flag, with pinned notes", undefined, "[The person's own word, from their memory:]", false],
  ["before the flag, with news", undefined, "[New on the message board since the last message]", false],
  ["before the flag, with a board call", undefined, '"board_read"', false],
  ["before the flag, with a bookmark lookup", undefined, "find_bookmark", false],
  ["before the flag, with ordinary context", undefined, "browser:/guide.md", true],
  ["known to omit shared context", false, "reduce memory usage", true],
]) {
  const original = chat();
  const first = original.send("say"); await original.idle();
  const stored = structuredClone(original.t);
  const session = stored.omSession;
  if (memory === undefined) delete session.memory; else session.memory = memory;
  const user = session.messages.find(m => m.role === "user");
  user.content = textOf(user.content) + "\n\n---\n" + extra + " ONLYINTRANSCRIPT";
  const previous = stored.entries.length, visible = JSON.stringify(stored.entries);
  const again = chat(original.L, { thread: stored });
  for (const word of ["CONTINUE", "ONCEMORE"]) {
    again.s.submit(`SAY: ${word} say`, "sent"); await again.idle();
    const sent = again.asked(word).body;
    ok(sent.includes("ONLYINTRANSCRIPT") === reuse && sent.includes(`SAY: ${first}`) && sent.includes(`answer${first}`) &&
      !JSON.parse(sent).tools.some(t => /^(memory_|board_|find_bookmark)/.test(t.function.name)),
      `reopened ${what}, ${word}: visible history and only eligible context`);
  }
  ok(JSON.stringify(again.t.entries.slice(0, previous)) === visible, `reopened ${what}: earlier messages unchanged`);
}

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
// ---- a message sent into a running turn: told what's shown beside the chat as it's sent, once
{
  const c = chat(), tab = (path) => ({ id: `loc:browser:${path}`, kind: "code", title: path.slice(1), path, body: "", turn_id: "" });
  c.t.artifacts = [tab("/old.md")];
  const one = c.send("wait"); await until(() => c.asked(one), "the first request");
  c.t.artifacts = [tab("/revised.md"), tab("/old.md")];
  const two = c.send("say", "steer"), three = c.send("say", "steer");
  c.t.artifacts = [tab("/afterwards.md")];
  await c.idle();
  const users = JSON.parse(c.requests.at(-1).body).messages.filter((m) => m.role === "user").map((m) => textOf(m.content)).join("\n\n"), from = users.slice(users.indexOf(two));
  ok(users.includes(`SAY: ${one}`) && from.includes(three) && /shown \(you're looking at this\): browser:\/revised\.md/.test(from.slice(0, from.indexOf(three))) && count(from, "[Sagebrush: ") === 1 && !from.includes("afterwards"), "a message sent into a running turn: the file shown as it was sent is named, once while it stays shown", from);
}
// ---- the person's local time, by the zone as each message goes: with the turn's own message, and with one sent into it
{
  const said = (s) => [...s.matchAll(/\[Sagebrush: The person's local time: \w+day, \w+ \d+, \d{4}, \d+:\d\d [AP]M \(([\w/]+)\)\.\]/g)].map((m) => m[1]).join();
  process.env.TZ = "Asia/Tokyo";
  const c = chat(), one = c.send("wait"); await until(() => c.asked(one), "the first request");
  process.env.TZ = "America/New_York";
  const two = c.send("say", "steer"), three = c.send("say", "queued");
  process.env.TZ = "America/Los_Angeles"; // (where they are by the time those go)
  await c.idle();
  const queued = said(textOf(JSON.parse(c.asked(three).body).messages.findLast((m) => m.role === "user").content));
  process.env.TZ = "UTC";
  const users = JSON.parse(c.requests.find((q) => q.body.includes(two)).body).messages.filter((m) => m.role === "user").map((m) => textOf(m.content)).join("\n\n"), at = users.indexOf(two);
  ok(at > 0 && said(users.slice(0, at)) === "Asia/Tokyo" && said(users.slice(at)) === "America/New_York" && queued === "America/New_York", "the person's local time is said with a message, with one sent into the running turn and with one that waited, by the zone they wrote it in", { users, queued });
}
// ---- Stop while My files are looked at for the new folder's name: nothing sent
{
  const L = browserLoc(), list = L.list;
  let go; const gate = new Promise((r) => (go = r));
  L.list = async (d) => { await gate; return list(d); };
  const c = chat(L);
  c.send("write"); await new Promise((r) => setTimeout(r, 20)); c.s.interrupt(c.t); go();
  await until(() => !c.running(), "the stop");
  ok(c.requests.length === 0 && c.t.entries.at(-1).outcome === "interrupted" && L.files.size === 0 && !c.t.omFolder, "stopped before its first request: nothing sent, nothing made, no folder named", c.requests.length);
}
// ---- Stop, whatever the turn waits for: it ends, and nothing it was to send after is sent
{
  const never = () => new Promise(() => {}), stopIn = async (c, ms) => { const t0 = Date.now(); c.s.interrupt(c.t); await until(() => !c.running(), "the stop"); return Date.now() - t0 < ms && c.t.entries.at(-1).outcome === "interrupted"; };
  const pause = (ms = 30) => new Promise((r) => setTimeout(r, ms));
  {
    const L = browserLoc(), list = L.list; L.list = never;
    const c = chat(L);
    const a = c.send("say"), q = c.send("say", "queued");
    await pause();
    const cleared = await c.s.stopThen(c.t, () => { L.list = list; putMarker(c.t.entries, "context-cleared", "Context cleared", c.s.queues.get(c.t.id)); }, 1000);
    await c.idle();
    ok(cleared && !c.asked(a) && c.asked(q) && !c.asked(q).body.includes(a), "a folder's listing that never answers: Stop and clear ends the turn, clears, and the message queued goes after", c.requests.map((r) => r.w));
  }
  for (const [what, tool, hold] of [["ls", { name: "ls", args: { path: "browser:/" } }, "list"], ["read", { name: "read", args: { path: "browser:/a.txt" } }, "read"]]) {
    const L = browserLoc(); await L.create("/a.txt", enc.encode("a"));
    const c = chat(L);
    c.send("say"); await c.idle();
    let held = 0; L[hold] = () => (held++, never());
    const w = c.send(`call ${JSON.stringify(tool)}`);
    await until(() => held, `the ${what}`);
    ok(await stopIn(c, 500) && !c.requests.some((r) => r.w === w && r.tool), `${what}, on a place that never answers: Stop ends the turn at once`, c.t.entries.at(-1).tools);
  }
  for (const what of ["silent", "busy", "halfbusy", "wait"]) {
    const c = chat(); const w = c.send(what);
    await until(() => c.asked(w), "its request"); await pause(100);
    const was = c.running(), n = c.requests.length;
    ok(was && await stopIn(c, 500) && (await pause(100), c.requests.length === n), `a model that ${{ silent: "never answers", busy: "says to come back later", halfbusy: "says so and never finishes saying it", wait: "is part way through its answer" }[what]}: Stop ends the turn at once`, c.t.entries.at(-1));
  }
  {
    // (a change on its way: given a moment to say what it did; never longer than the page waits for a turn to stop)
    for (const answers of [true, false]) {
      const L = browserLoc(), create = L.create; let held = 0, go; const gate = new Promise((r) => (go = r));
      const c = chat(L); c.send("say"); await c.idle();
      L.create = async (p, b) => { held++; await (answers ? gate : never()); return create(p, b); };
      c.send("write"); await until(() => held, "the write");
      if (answers) setTimeout(go, 100);
      const turn = c.t.entries.at(-1); // (the message sent after Stop begins a turn of its own)
      if (!answers) { c.s.interrupt(c.t); c.sent = c.send("say", "steer"); }
      const t0 = Date.now(), ms = answers ? 1000 : STOP_MS + 1000;
      if (answers) c.s.interrupt(c.t);
      await until(() => turn.outcome, "the stop");
      const stopped = turn.outcome === "interrupted" && Date.now() - t0 < ms, row = Object.values(turn.tools)[0];
      ok(stopped && (answers ? row.status === "ok" && L.files.size === 1 : row.status === "error" && /may still be made/.test(row.output)), answers ? "a change under way as Stop is pressed: its row says it was made" : "…one that never answers: the turn ends, its row says the change may still be made", row);
      if (!answers) { await c.idle(); ok(c.t.entries.find((e) => e.text?.includes(c.sent)).receipt !== "delivered" && c.asked(c.sent) && c.t.entries.at(-1).outcome === "completed", "…a message sent into it after Stop: queued, and answered next", c.t.entries.slice(-3)); }
    }
  }
  {
    // (this browser's model, behind another chat's: the turn that waits for the engine leaves alone)
    let free; const other = withEngine(() => new Promise((r) => (free = r)));
    const c = chat(); c.t.openModel = { provider: "webllm", model: WEBLLM_MODELS[0].id, name: "Local", tools: true };
    c.send("say"); await pause();
    const was = c.running();
    ok(was && await stopIn(c, 500), "waiting for another chat's model to load: Stop ends this turn, the other's load goes on", c.t.entries.at(-1));
    free(); await other;
  }
}
// ---- a call written as text, slower than the model's next answer: its row is done when the turn is
{
  const L = browserLoc(), read = L.read; await L.create("/a.txt", enc.encode("a"));
  L.read = async (...a) => { await new Promise((r) => setTimeout(r, 300)); return read(...a); };
  const c = chat(L); c.send("astext"); await until(() => c.t.entries.at(-1).outcome, "its turn");
  const row = Object.values(c.t.entries.at(-1).tools)[0];
  ok(row?.status === "ok" && c.t.entries.at(-1).outcome === "completed", "a call written as text, slower than the answer after it: its row is done when the turn is", row);
  const told = c.requests.at(-1).body;
  ok(/it has been run for you\.[^\n]*Its result:[^\n]*revision sha256:[^\n]*1\\ta/.test(told), "…and the model is given its result", told.slice(-700));
}
// ---- a clone's summary: what its model is told until the context is cleared, once in each request, whatever happened to
//      the turns before it, and whichever model
{
  const summary = "SUMMARYQ of the other chat", give = (c) => { c.t.openModel.preamble = summary; }, set = (c, m) => openModels({ thread: () => c.t, save() {} }).set(c.t, model(m));
  const L = browserLoc(), list = L.list; let go; const gate = new Promise((r) => (go = r));
  L.list = async (d) => { await gate; return list(d); };
  const c = chat(L); give(c);
  const a = c.send("say"); await new Promise((r) => setTimeout(r, 20)); c.s.interrupt(c.t); await until(() => !c.running(), "the stop"); go();
  ok(!c.requests.length && c.retry(), "a clone's first turn stopped before its first request, then Retry");
  await c.idle();
  ok(count(c.asked(a).body, summary) === 1, "…the summary is given with it, once", c.asked(a).body.slice(-600));
  const b = c.send("say"); await c.idle();
  ok(count(c.asked(b).body, summary) === 1, "…the next turn has it from the conversation, not again", count(c.asked(b).body, summary));
  set(c, "m2");
  const e = c.send("say"); await c.idle();
  ok(count(c.asked(e).body, summary) === 1 && [a, b].every((w) => count(c.asked(e).body, `SAY: ${w}`) === 1), "…another model chosen after: told it too, with the conversation since", c.asked(e).body.slice(-900));
  // (a transcript that outgrew what's kept (pi-harness trimSession): its first turns gone, or all of it)
  for (const what of ["its first turns", "all of it"]) {
    c.send("say"); await c.idle();
    const all = c.t.omSession.messages, cut = what === "all of it" ? all.length : all.findIndex((m, i) => i > 0 && m.role === "user");
    c.t.omSession.messages = all.slice(cut);
    const f = c.send("say"); await c.idle();
    ok(cut > 0 && count(c.asked(f).body, summary) === 1, `…its transcript cut as too long, ${what}: told again`, c.asked(f).body.slice(-600));
  }
  // (a first turn that failed; then another message, to another model chosen since)
  const d = chat(); give(d);
  const bad = d.send("fail"); await d.idle(); set(d, "m2");
  const g = d.send("say"); await d.idle();
  ok(count(d.asked(bad).body, summary) === 1 && count(d.asked(g).body, summary) === 1 && count(d.asked(g).body, `SAY: ${bad}`) === 1, "a first turn that failed, another model chosen: told it, with what the person said meanwhile", d.asked(g).body.slice(-700));
  // (cleared, as the page does it: page/chat-polish.ts)
  await d.clear(); delete d.t.openModel.preamble;
  const h = d.send("say"); await d.idle();
  ok(!d.asked(h).body.includes(summary), "…and never after a clear");
  // (cleared in one tab while another changed the model: the two copies made one, either way round, and as each copy is)
  for (const [name, mine] of [["the cleared copy's", 0], ["the other's", 1], ["cleared, its record still holding it", null]]) {
    const f = chat(); give(f); f.send("say"); await f.idle();
    const was = structuredClone(f.t), other = structuredClone(f.t);
    set({ t: other }, "m3"); await f.clear();
    if (mine === null) set(f, "m3");
    else {
      delete f.t.openModel.preamble;
      const got = mergeThread(was, ...(mine ? [other, f.t] : [f.t, other]));
      ok(got.openModel.model === "stand/m3" && !JSON.stringify(got.openModel).includes("SUMMARYQ"), `…cleared in one tab, its model changed in another (${name} tab's merge): the chat no longer holds it`, got.openModel);
      // (a copy an earlier version of the page merged holds it still)
      Object.assign(f.t, got, { openModel: { ...got.openModel, preamble: summary } });
    }
    const i = f.send("say"); await f.idle();
    ok(!f.asked(i).body.includes(summary), `…and it isn't sent (${name})`, f.asked(i).body.slice(-600));
    set(f, "m4");
    ok(f.t.openModel.preamble === undefined, `…nor kept through another change of model (${name})`);
  }
}
// ---- the chat open in two tabs, a turn in each at once: both exchanges are in the next request
{
  const c = chat();
  const a = c.send("wait"); await until(() => c.requests.some((r) => r.w === a), "the first tab's request");
  const base = structuredClone(c.t), L2 = chat(c.L);
  // (the second tab: the chat as it was before, with a turn of its own)
  Object.assign(L2.t, structuredClone({ ...base, entries: [] }), { id: base.id });
  L2.s.submit("SAY: OTHERQ say", "sent"); await until(() => !L2.running(), "the second tab's turn");
  onAsk = (body, w, tool) => c.requests.push({ body, w, tool, may: new Map(), done: [] });
  await until(() => { letGo(); return !c.running(); }, "the first tab's turn");
  ok(L2.t.omSession.turns.length === 1 && c.t.omSession.turns.length === 1, "(each tab's transcript has its own turn only)", [L2.t.omSession.turns, c.t.omSession.turns]);
  Object.assign(c.t, mergeThread(base, c.t, L2.t));
  c.s.submit("SAY: THIRDQ say", "sent"); await until(() => !c.running(), "the third turn");
  const body = c.requests.findLast((r) => r.w === "THIRDQ").body;
  ok([`SAY: ${a}`, "answer" + a, "SAY: OTHERQ", "answerOTHERQ"].every((x) => body.includes(x)), "a turn in each of two tabs at once: the next request has both exchanges", body.slice(-900));
  c.s.submit("SAY: FOURTHQ say", "sent"); await until(() => !c.running(), "the fourth turn");
  const next = c.requests.findLast((r) => r.w === "FOURTHQ").body;
  ok(["SAY: OTHERQ", "answerTHIRDQ"].every((x) => count(next, x) === 1), "…and the one after, from the model's own transcript, each once", next.slice(-900));
}
// ---- a transcript too long to keep whole: the exchanges cut from it aren't counted as the model's still, so the next
//      request has them from the chat's own words
{
  const L = browserLoc(); await L.create("/nine.txt", enc.encode("nine kilobytes, line by line\n".repeat(320)));
  const c = chat(L), a = c.send("say"); await c.idle();
  for (let i = 0; i < 9; i++) { c.send('call {"name":"read","args":{"path":"browser:/nine.txt"}}'); await c.idle(); }
  const e = c.send("say"); await c.idle();
  ok(count(c.asked(e).body, `answer${a}`) === 1, "a long chat's first exchange, cut from the kept transcript: the next request still has it, from the chat", { len: c.asked(e).body.length, turns: c.t.omSession.turns });
}
// ---- the working folder named in one tab, a file of the old one opened again in another: both kept
{
  const c = chat(), a = c.send("write"); await c.idle();
  const file = `${c.t.omFolder}/file${a}.txt`; await c.clear();
  const was = structuredClone(c.t), other = structuredClone(c.t);
  ok(openedAgain(other, file), "a file of the folder before the clear opened again, in another tab");
  c.send("say"); await c.idle();
  const got = mergeThread(was, c.t, other); Object.assign(c.t, got);
  const e = c.send("say"); await c.idle();
  ok(c.t.omFolder !== was.omFolder && c.asked(e).body.includes(`file${a}.txt`), "…while this one named its new folder: the next message is told of the file", c.asked(e).body.slice(-700));
}
// ---- a call written as text that never answers, the model's answer after it: the turn ends, and what waits is sent
{
  const L = browserLoc(), read = L.read; await L.create("/a.txt", enc.encode("a"));
  let late; const slow = new Promise((r) => (late = r));
  L.read = async (...a) => { await slow; return read(...a); };
  const c = chat(L); const t0 = Date.now(); c.send("astext"); const b = c.send("say", "queued");
  await until(() => c.asked(b), "the message waiting"); await c.idle();
  const turn = c.t.entries.find((e) => e.kind === "turn"), row = Object.values(turn.tools)[0];
  ok(turn.outcome === "completed" && row.status === "error" && /didn't answer/.test(row.output) && Date.now() - t0 < 6000, "a call written as text that never answers: its row says so, its turn ends, the message waiting is sent", [turn.outcome, row, Date.now() - t0]);
  late(); await new Promise((r) => setTimeout(r, 30));
  ok(Object.values(turn.tools)[0].status === "error" && turn.outcome === "completed", "…and an answer that comes after the turn changes nothing", turn.tools);
}
// ---- run_python's folder of many files, stopped at its first read: no other is read, and no interpreter started
{
  const L = browserLoc(), read = L.read; let reads = 0;
  const c = chat(L); c.send("write"); await c.idle();
  for (let i = 0; i < 210; i++) await L.create(`${c.t.omFolder}/d${i}.csv`, enc.encode(`${i}`));
  let first; const held = new Promise((r) => (first = r));
  L.read = async (...a) => { reads++; await held; return read(...a); };
  let started = 0; setPythonWorker(() => { started++; return { postMessage() {}, terminate() {}, onmessage: null, onerror: null }; });
  c.send(`call ${JSON.stringify({ name: "run_python", args: { code: "print(1)" } })}`); await until(() => reads, "its first read");
  const t0 = Date.now(); c.s.interrupt(c.t); await until(() => !c.running(), "the stop");
  ok(Date.now() - t0 < 500 && c.t.entries.at(-1).outcome === "interrupted", "run_python stopped while its folder is read: the turn ends at once", [Date.now() - t0, c.t.entries.at(-1).outcome]);
  await new Promise((r) => setTimeout(r, 100)); first(); await new Promise((r) => setTimeout(r, 50));
  ok(reads === 1 && started === 0, "…no other file is read, and no interpreter started", [reads, started]);
  setPythonWorker(null);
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
