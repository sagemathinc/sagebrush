// ci: web-runner order=616 runner=bun
// Pictures for the open models in this browser (om/pictures.ts, open-model.ts, pi-harness.ts, py-tools.ts, file-tools.ts):
// what a stand-in for OpenRouter (and one for a person's own endpoint) is sent, every request kept.
// - a model whose catalogue entry takes images gets the pictures of the person's message, those it reads, the plots its
//   Python shows or saves, and the plots saved in a notebook it reads; one that doesn't gets none of them, and both it
//   and the person are told in words;
// - the chat as it's kept has no picture's bytes, and after a reload the next request has them again;
// - pictures of older turns aren't sent again; a turn of many pictures sends the newest;
// - what can't be sent (a ninth, a file that's gone, one too large) is said; an attachment changed since isn't passed off
//   as the one shown; a model chosen before this was kept is looked up once; a model taking over sees the last ones;
// - words added while a turn runs bring theirs; a turn that fails or is stopped loses nothing.
// Fake keys only, stand-ins on this computer.
//   bun web/agents/om/test-om-pictures.mjs
import { createServer } from "node:http";
const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k), clear: () => mem.clear() };
mem.set("sagebrush-signed-in", ""); mem.set("sagebrush-signed-in-asked", String(Date.now()));
globalThis.__sbRetryMs = 1;
const { openModels, catalogue, knownCatalogue, setKey, seesOf } = await import("./open-model.ts");
const { capsOf } = await import("./core-backends.ts");
const { normalizeSaved } = await import("./label.ts");
const { setPythonWorker, runPython } = await import("./py-tools.ts");
const { fileTools } = await import("./file-tools.ts");
const { forgetHeld, newestPictures, withoutPictures, REQUEST_MAX, CALL_MAX } = await import("./pictures.ts");
const { estimate } = await import("../../workspace/agent-chat/prices.ts");
const { piOpenAI, runAgentPi, startsExchange, trimSession } = await import("./pi-harness.ts");
const { apply } = await import("../../workspace/agent-chat/events.ts");
const reader = await import("../../workspace/message-pictures.ts");
const { pictureSize } = await import("../../workspace/model-picture.ts");

let fails = 0, checks = 0;
const ok = (c, what, detail) => { checks++; if (!c) { fails++; console.log("FAIL " + what + (detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 900) : "")); } else console.log("ok   " + what); };
const enc = new TextEncoder(), dec = new TextDecoder();
const sha = async (b) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", b)), (x) => x.toString(16).padStart(2, "0")).join("");
const be32 = (n) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
/** A PNG as wide as its number: what the drawing below gives back says which it was. */
const png = (w, h = 10) => Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...be32(13), 0x49, 0x48, 0x44, 0x52, ...be32(w), ...be32(h), 8, 6, 0, 0, 0]);
const b64 = (u) => btoa(String.fromCharCode(...u));
globalThis.createImageBitmap = async (b) => { const s = pictureSize(new Uint8Array(await b.arrayBuffer())); return { width: s.w, height: s.h, close() {} }; };
globalThis.OffscreenCanvas = class { constructor(w, h) { this.width = w; this.height = h; } getContext() { return { drawImage() {}, fillRect() {} }; } async convertToBlob({ type }) { return new Blob([png(this.width, this.height)], { type }); } };
/** The pictures of a request, by their widths, in order; and all of its words. */
const picsOf = (j) => j.messages.flatMap((m) => (Array.isArray(m.content) ? m.content : [])).filter((c) => c.type === "image_url").map((c) => pictureSize(Uint8Array.from(atob(c.image_url.url.replace(/^data:image\/png;base64,/, "")), (x) => x.charCodeAt(0)))?.w ?? c.image_url.url.slice(0, 40));
const wordsOf = (j) => j.messages.map((m) => (typeof m.content === "string" ? m.content : (m.content ?? []).map((c) => c.text ?? "").join("\n"))).join("\n");
const wordsHere = (j) => { const u = j.messages.filter((m) => m.role === "user").at(-1); return typeof u.content === "string" ? u.content : u.content.map((c) => c.text ?? "").join("\n"); };

// ---- the stand-in Python: show(w) displays a plot, savefig("x.png", w) saves one, svg() displays an SVG
class PyWorker {
  constructor() { this.cwd = "/"; }
  send(x) { setTimeout(() => !this.dead && this.onmessage?.({ data: x }), 1); }
  postMessage(m) {
    if (m.init) return this.send({ ready: true, version: "stand-in" });
    if (m.startDir !== undefined) return void (this.cwd = m.startDir);
    if (m.id === undefined || typeof m.code !== "string") return;
    this.send({ id: m.id, start: true });
    onPython?.();
    let x;
    for (const l of m.code.split("\n")) {
      if ((x = /^show\((\d+)\)$/.exec(l))) this.send({ id: m.id, display: { "image/png": b64(png(+x[1])) } });
      else if ((x = /^savefig\("(.*)", (\d+)\)$/.exec(l))) this.send({ fsChanged: `${this.cwd}/${x[1]}`, data: png(+x[2]) });
      else if (l === "clear_output()") this.send({ id: m.id, clear: true });
      else if (l === "bad()") this.send({ id: m.id, display: { "image/png": "AAAA" } });
      else if ((x = /^jpeg\((\d+)\)$/.exec(l))) this.send({ id: m.id, display: { "image/jpeg": b64(png(+x[1])) } });
      else if ((x = /^svgfile\("(.*)", (\d+)\)$/.exec(l))) this.send({ fsChanged: `${this.cwd}/${x[1]}`, data: enc.encode(`<svg xmlns='http://www.w3.org/2000/svg' width='${x[2]}' height='9'/>`) });
      else if (l === "svg()") this.send({ id: m.id, display: { "image/svg+xml": "<svg xmlns='http://www.w3.org/2000/svg' width='33' height='9'/>" } });
    }
    this.send({ id: m.id, done: true, ms: 1 });
  }
  terminate() { this.dead = true; }
}
setPythonWorker(() => new PyWorker());

function browserLoc(files = {}) {
  const f = new Map(Object.entries(files)), L = {
    id: "browser", label: "This browser", kind: "browser", caps: { history: true, restore: true }, place: { name: "browser" }, files: f, reads: [], writable: () => true, status: () => "online", onChange: () => () => {},
    async list(dir) { const pre = dir === "/" ? "/" : dir.replace(/\/$/, "") + "/"; return [...f].filter(([p]) => p.startsWith(pre) && !p.slice(pre.length).includes("/")).map(([p, b]) => ({ path: p, kind: "file", size: b.length })); },
    async read(p) { L.reads.push(p); const b = f.get(p); if (!b) throw Object.assign(new Error("missing"), { code: "missing" }); return { bytes: b.slice(), version: "1", sha256: await sha(b) }; },
    async versions(ps) { return ps.map((p) => (f.has(p) ? { path: p, version: "1" } : { path: p, missing: true })); },
    async writeIfUnchanged(p, b) { f.set(p, b.slice()); return { ok: true, version: "1", sha256: await sha(b) }; },
    async create(p, b) { if (f.has(p)) throw Object.assign(new Error("exists"), { code: "exists" }); f.set(p, b.slice()); return { path: p, kind: "file", size: b.length, version: "1", sha256: await sha(b) }; },
    mkdir: async () => {}, unlink: async () => {},
  };
  return L;
}

// ---- the stand-in server: what it's asked, kept; it calls the tools a message names (CALL {…}), a step each, then answers
const asked = []; let lists = 0, hung = 0, listGate = null, charge = true, hold = null, status = 200, mute = false, onStep = null, onPython = null;
const row = (id, inputs, more = {}) => ({ id, name: id, context_length: 1e6, supported_parameters: ["tools"], pricing: { prompt: "0.000001", completion: "0.000002", ...more }, architecture: { input_modalities: inputs, output_modalities: ["text"] } });
const ROWS = [row("s/eye", ["text", "image"], { image: "0.002" }), row("s/blind", ["text"]), { ...row("s/none"), architecture: undefined }, row("s/swap:free", ["image", "text"]), row("s/swap", ["text"])];
const srv = createServer((q, res) => { let b = ""; q.on("data", (c) => (b += c)); q.on("end", async () => {
  if (q.url === "/v1/hang/models" && !hung++) return;
  if (q.url.endsWith("/models")) { lists++; if (listGate) await listGate; if (lists < 0) { res.writeHead(500); return res.end(); } res.writeHead(200, { "content-type": "application/json" }); return res.end(JSON.stringify({ data: ROWS })); }
  if (!q.url.endsWith("/chat/completions")) { res.writeHead(404); return res.end(); }
  const j = JSON.parse(b); asked.push(j);
  if (hold) await hold;
  if (status !== 200) { res.writeHead(status, { "content-type": "application/json" }); return res.end(JSON.stringify({ error: { message: "no such luck" } })); }
  const at = j.messages.findLastIndex((m) => m.role === "user" && /CALLS|SAY/.test(JSON.stringify(m.content))), done = j.messages.slice(at).filter((m) => m.tool_calls).length;
  const calls = JSON.parse(/CALLS (\[.*?\])END/s.exec(typeof j.messages[at].content === "string" ? j.messages[at].content : j.messages[at].content[0].text)?.[1] ?? "[]"), c = calls[done];
  onStep?.(done);
  res.writeHead(200, { "content-type": "text/event-stream" });
  const send = (delta, finish_reason = null) => res.write(`data: ${JSON.stringify({ id: "x", choices: [{ index: 0, delta, finish_reason }], ...(finish_reason ? { usage: { prompt_tokens: 1500, completion_tokens: 5, cost: charge ? 0.0123 : undefined } } : {}) })}\n\n`);
  // (a step of several calls: a list of them; ASTEXT {…}: that call, written as text)
  const many = c && (Array.isArray(c[0]) ? c : [c]), text = /ASTEXT (\{.*?\})TXEND/s.exec(j.messages.slice(at).map((m) => (typeof m.content === "string" ? m.content : (m.content ?? []).map((x) => x.text ?? "").join("\n"))).join("\n"));
  if (c && !mute) send({ role: "assistant", content: null, tool_calls: many.map((x, i) => ({ index: i, id: `c${asked.length}_${i}`, type: "function", function: { name: x[0], arguments: JSON.stringify(x[1]) } })) }), send({}, "tool_calls");
  else send({ role: "assistant", content: mute ? "" : text && at === j.messages.length - 1 ? text[1] : `answer ${asked.length}` }), send({}, "stop");
  res.end("data: [DONE]\n\n");
}); });
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
const BASE = `http://127.0.0.1:${srv.address().port}/v1`;
mem.set("sb-open-model-openrouter", BASE);
setKey("openrouter", "sk-or-test-0123456789", true);
const CAT = await catalogue(BASE), or = (id) => { const r = CAT.find((x) => x.id === id); return { provider: "openrouter", model: id, name: id.split("/")[1], caps: structuredClone(r.caps), tools: true, web: false }; };

let n = 0;
/** A chat with a model, on files; `ask` sends a message and gives the requests it made, its turn and what was said in it. */
function chat(model, L = browserLoc()) {
  const t = { id: `chat${++n}`, title: "T", applied_seq: 0, artifacts: [], closed: [], entries: [], openModel: model };
  const c = { t, L, seq: 0, om: null, saves: 0,
    page() { c.om = openModels({ thread: () => c.t, save() { c.saves++; }, files: { locations: () => [L], person: () => "Pat" }, pictures: reader, context: () => [] }); },
    /** a new page: the chat as it was kept, nothing else */
    reload() { c.t = JSON.parse(JSON.stringify(c.t)); forgetHeld(); c.page(); },
    start(text) { const id = `u${++n}`; c.t.entries.push({ kind: "user", id, text, mode: "sent", time: 1 }); const turn = `t${n}`; return c.om.turn(text, (d) => {
      apply(c.t, { ...d, turn_id: turn, seq: ++c.seq, time: 1 });
      // (as the session has it)
      if (d.type === "turn_started") Object.assign(c.t.entries.findLast((e) => e.turn_id === turn), { here: true, answers: id });
    }, c.t.id); },
    async ask(text) { const from = asked.length, h = c.start(text); await h.done; return c.result(from); },
    result(from) { const turn = c.t.entries.findLast((e) => e.kind === "turn"); return { sent: asked.slice(from), turn, said: turn.parts.filter((p) => p.kind === "message").map((p) => p.text).join("\n") }; } };
  c.page();
  return c;
}
const A = "/Attachments/c1", shot = (i) => `![shot](${A}/p${i}.png)`;
const attached = (...ws) => Object.fromEntries(ws.map((w) => [`${A}/p${w}.png`, png(w)]));
const calls = (...c) => `CALLS ${JSON.stringify(c)}END`;
const nothing = (c) => { const s = JSON.stringify(c.t); return !/iVBOR|"data":"[^"]|base64/.test(s); };

// ---- what a model takes, from the catalogue
ok(CAT.map((m) => m.caps.sees).join() === "true,false,false,true,false" && CAT[0].perPicture === 0.002 && CAT[1].perPicture === undefined, "the catalogue: which models take pictures, and what one costs where it says", CAT.map((m) => [m.id, m.caps.sees, m.perPicture]));
ok(seesOf({ provider: "webllm" }) === false && seesOf({ provider: "endpoint" }) === false && seesOf({ provider: "endpoint", sees: true }) === true && seesOf({ provider: "openrouter", caps: { json: "none", stop: true } }) === null, "whether a chat's model sees: this browser's none, an endpoint's as the person says, one chosen before it was kept: not known");

// ---- the person's pictures
{
  const c = chat(or("s/eye"), browserLoc(attached(101, 102)));
  const r = await c.ask(`SAY look ${shot(101)} and\n\nImage: \`${A}/p102.png\``);
  ok(r.sent.length === 1 && picsOf(r.sent[0]).join() === "101,102" && r.turn.outcome === "completed", "a model that sees gets the message's pictures: one in the text, one attached as a line", [r.sent.map(picsOf), r.turn.outcome]);
  ok(/browser:\/Attachments\/c1\/p101\.png/.test(wordsOf(r.sent[0])) && !/can't see/.test(wordsOf(r.sent[0]) + r.said), "…each after its address, nothing said of not seeing", r.said);
  ok(nothing(c) && /p101\.png/.test(JSON.stringify(c.t.omSession)), "the chat as kept: which pictures, none of their bytes", JSON.stringify(c.t.omSession).slice(0, 600));
  const r2 = await c.ask("SAY and now?");
  ok(picsOf(r2.sent[0]).join() === "101,102", "the next question: they're still before the model", picsOf(r2.sent[0]));
  c.reload();
  const r3 = await c.ask("SAY after a reload");
  ok(picsOf(r3.sent[0]).join() === "101,102" && r3.turn.outcome === "completed" && /answer/.test(JSON.stringify(c.t.entries[1])), "after a reload: read again from their files, the chat's words as they were", picsOf(r3.sent[0]));
  const r4 = await c.ask("SAY fourth"), r5 = await c.ask("SAY fifth");
  ok(picsOf(r4.sent[0]).length === 2 && picsOf(r5.sent[0]).length === 0 && /isn't sent again\. It was browser:\/Attachments\/c1\/p101\.png: read it, if you can reach it/.test(wordsOf(r5.sent[0])), "older than the last three turns: not sent again, its address in words", [picsOf(r4.sent[0]), picsOf(r5.sent[0]), wordsOf(r5.sent[0]).slice(-900)]);
  const r6 = await c.ask(`SAY again ${calls(["read", { path: `browser:${A}/p102.png` }])}`);
  ok(r6.sent.length === 2 && picsOf(r6.sent[1]).join() === "102", "…and it can read it to see it again", r6.sent.map(picsOf));
}
{
  const L = browserLoc(attached(111, 112)), c = chat(or("s/eye"), L);
  await c.ask(`SAY ${shot(111)} ${shot(112)}`);
  L.files.set(`${A}/p111.png`, png(999)); L.files.delete(`${A}/p112.png`);
  c.reload();
  const r = await c.ask("SAY what was it?");
  ok(picsOf(r.sent[0]).length === 0 && (wordsOf(r.sent[0]).match(/isn't sent again/g) ?? []).length === 2, "after a reload, a file changed or gone since: never passed off as the picture shown then", [picsOf(r.sent[0])]);
}
{
  const ws = Array.from({ length: 9 }, (_, i) => 120 + i), c = chat(or("s/eye"), browserLoc(attached(...ws)));
  const r = await c.ask(`SAY ${ws.map(shot).join(" ")} ${shot(77)}`);
  ok(picsOf(r.sent[0]).join() === ws.slice(0, 8).join() && /Not shown to eye: .*p128\.png.*at most 8/.test(r.said) && /not shown to you with this message: .*p128\.png/.test(wordsOf(r.sent[0])), "nine pictures: eight sent, the ninth said to the person and the model", [picsOf(r.sent[0]), r.said]);
  const gone = await chat(or("s/eye"), browserLoc(attached(5))).ask(`SAY ${shot(5)} ${shot(77)}`);
  ok(picsOf(gone.sent[0]).join() === "5" && /p77\.png.*couldn't be read/.test(gone.said) && gone.turn.outcome === "completed", "one whose file is gone: said, the other sent", gone.said);
  const big = await chat(or("s/eye"), browserLoc({ [`${A}/p6.png`]: png(60000, 60000) })).ask(`SAY ${shot(6)}`);
  ok(picsOf(big.sent[0]).length === 0 && /too many pixels/.test(big.said) && big.turn.outcome === "completed", "one with too many pixels: never opened, said", big.said);
  const web = await chat(or("s/eye")).ask("SAY ![x](https://example.com/a.png) ![y](data:image/png;base64,iVBORw0KGgo=)");
  ok(picsOf(web.sent[0]).length === 0, "a web address in a message is words: nothing is fetched or sent for it");
}

// ---- a model that can't see
for (const id of ["s/blind", "s/none"]) {
  const c = chat(or(id), browserLoc({ ...attached(131), "/nb.ipynb": enc.encode(JSON.stringify({ cells: [{ cell_type: "code", id: "a", metadata: {}, source: "plot()", execution_count: 1, outputs: [{ output_type: "display_data", metadata: {}, data: { "image/png": b64(png(140)) } }] }], metadata: {}, nbformat: 4, nbformat_minor: 5 })) }));
  const r = await c.ask(`SAY look ${shot(131)} ${calls(["read", { path: `browser:${A}/p131.png` }], ["run_python", { code: 'show(132)\nsavefig("a.png", 133)' }], ["read", { path: "browser:/nb.ipynb" }])}`);
  const all = JSON.stringify(r.sent);
  ok(r.sent.length === 4 && r.sent.every((j) => picsOf(j).length === 0) && !/image_url|iVBOR/.test(all), `${id}: no picture in any request: not the message's, not one it reads, not its plots, not a notebook's`, r.sent.map(picsOf));
  ok(/can't see pictures/.test(r.said) && /`p131\.png`/.test(r.said) && /change to a model that sees pictures/.test(r.said) && /answer/.test(r.said), "…the turn says so to the person, once, and still answers", r.said);
  ok(/shows a picture \(p131\.png\)\. You can't see pictures/.test(wordsHere(r.sent[0])) && !/come back to you as pictures/.test(all) && /figure 1: a display, not a file/.test(all) && !/person doesn't see it/.test(all), "…the model is told one is there, and never that it is shown its plots", wordsHere(r.sent[0]));
  const r2 = await c.ask("SAY no picture here");
  ok(!/can't see/.test(r2.said), "…a message without one: nothing said", r2.said);
}

// ---- its own plots and what it reads
{
  const nb = { cells: [
    { cell_type: "markdown", id: "m", metadata: {}, source: "# T" },
    { cell_type: "code", id: "first", metadata: {}, source: "plot(1)", execution_count: 1, outputs: [{ output_type: "display_data", metadata: {}, data: { "text/plain": "<Figure>", "image/png": [b64(png(151))] } }] },
    { cell_type: "code", id: "quiet", metadata: {}, source: "1", execution_count: 2, outputs: [] },
    ...[152, 153, 154, 155].map((w) => ({ cell_type: "code", id: `c${w}`, metadata: {}, source: "plot(2)", execution_count: 3, outputs: [{ output_type: "display_data", metadata: {}, data: { "image/png": b64(png(w)) } }] })),
  ], metadata: {}, nbformat: 4, nbformat_minor: 5 };
  const c = chat(or("s/eye"), browserLoc({ "/nb.ipynb": enc.encode(JSON.stringify(nb)), "/pic.png": png(160) }));
  const py = await c.ask(`SAY ${calls(["run_python", { code: "show(141)\nshow(142)" }], ["run_python", { code: 'savefig("a.png", 143)' }], ["run_python", { code: 'show(144)\nsavefig("b.png", 145)' }], ["run_python", { code: "show(1)\nclear_output()\nshow(146)" }], ["run_python", { code: "bad()" }], ["run_python", { code: [1, 2, 3, 4, 5].map((i) => `show(20${i})`).join("\n") }])}`);
  const step = (i) => picsOf(py.sent[i]).slice(picsOf(py.sent[i - 1]).length);
  ok(step(1).join() === "141,142" && step(2).join() === "143", "Python's plots: the ones it shows; with none shown, those it saves", [step(1), step(2)]);
  ok(step(3).join() === "144,145" && step(4).join() === "146", "…one shown and another saved: both; one cleared: not at all", [step(3), step(4)]);
  ok(step(5).length === 0 && /couldn't be shown to you: figure 1/.test(wordsOf(py.sent[5])), "…one that can't be drawn: said, the turn goes on", wordsOf(py.sent[5]).slice(-300));
  ok(step(6).join() === "201,202,203,204" && CALL_MAX === 4 && /figure 5: not shown to you \(at most 4 a run\), and not kept/.test(wordsOf(py.sent[6])), "…five: the first four", step(6));
  ok(/come back to you as pictures/.test(JSON.stringify(py.sent[0].tools)) && nothing(c), "…it's told so in the tool's words; the kept chat has none of the bytes");
  const after = await c.ask("SAY of the plots?");
  ok(picsOf(after.sent[0]).join() === picsOf(py.sent[6]).join(), "…a question after it: the plots are still before it", picsOf(after.sent[0]));
  c.reload();
  const later = await c.ask("SAY and after a reload?");
  ok(picsOf(later.sent[0]).join() === "143,145" && /a picture you were shown here isn't sent again/.test(wordsOf(later.sent[0])) && later.turn.outcome === "completed", "…after a reload, those saved in a file again, a plot kept in none: words", picsOf(later.sent[0]));
  const nbr = await c.ask(`SAY ${calls(["read", { path: "browser:/nb.ipynb" }], ["read", { path: "browser:/pic.png" }])}`);
  ok(picsOf(nbr.sent[1]).slice(-4).join() === "151,152,153,154" && /saved plots of cell first, c152, c153, c154, in this order\. 1 more saved plot in these lines/.test(wordsOf(nbr.sent[1])), "a notebook's saved plots: the first four of the cells read, the rest said", [picsOf(nbr.sent[1]), wordsOf(nbr.sent[1]).slice(-1500)]);
  ok(picsOf(nbr.sent[2]).at(-1) === 160, "a picture it reads", picsOf(nbr.sent[2]));
  const line = wordsOf(nbr.sent[1]).split("\n").find((l) => l.includes("+++ id=c155"))?.trim().split("\t")[0];
  const rest = await c.ask(`SAY ${calls(["read", { path: "browser:/nb.ipynb", offset: Number(line) }])}`);
  ok(picsOf(rest.sent[1]).at(-1) === 155 && picsOf(rest.sent[1]).length === picsOf(rest.sent[0]).length + 1, "…read on from a later cell: that one's alone", [line, picsOf(rest.sent[1])]);
  // (Claude's and Codex's reads, the same tools in the page: a notebook's plots aren't given, as before)
  const other = await fileTools({ locations: () => [c.L], sees: true }).call("read", { path: "browser:/nb.ipynb" }, new AbortController().signal);
  ok(!other.images && !/Shown to you/.test(other.text), "the same tool for another agent: as it was");
}
{
  const c = chat(or("s/eye")), many = Array.from({ length: 6 }, (_, i) => ["run_python", { code: [1, 2, 3, 4].map((k) => `show(${300 + 10 * i + k})`).join("\n") }]);
  const r = await c.ask(`SAY ${calls(...many)}`), counts = r.sent.map((j) => picsOf(j).length);
  ok(Math.max(...counts) === REQUEST_MAX && picsOf(r.sent.at(-1)).at(-1) === 354 && counts.join() === "0,4,8,12,16,12,16", "a turn of 24 plots: never more than 16 in a request, the newest", counts);
  const fit = newestPictures(), im = (id, k) => ({ role: "user", content: [{ type: "image", id, data: "x".repeat(k), mimeType: "image/png" }] });
  const left = (s) => fit(s).flatMap((m) => m.content).filter((b) => b.type === "image").length;
  ok(left([im("a", 12 << 20), im("b", 5 << 20)]) === 1 && left([im("a", 12 << 20), im("b", 5 << 20), im("c", 1)]) === 2 && newestPictures()([im("z", 17 << 20)]).flatMap((m) => m.content)[0].type === "image", "…nor more than they may weigh together; one alone always goes");
  const heavy = (k) => Array.from({ length: 8 }, (_, i) => im(`${k}${i}`, 1 << 20)), sent = newestPictures()([...heavy("old"), im("mid", 1 << 20), ...heavy("new")]).flatMap((m) => m.content);
  ok(sent.filter((b) => b.type === "image").map((b) => b.id).slice(-9).join() === ["mid", ...heavy("new").map((m) => m.content[0].id)].join() && sent.filter((b) => b.type === "image").length === 16, "…a message of eight as heavy as they may be: all eight go");
}

{
  // (has the model seen it, once? `k` new ones of `size` in one step, `old` before them: which go, and what's said in the place of the others)
  const pics = (name, k, size) => Array.from({ length: k }, (_, i) => ({ type: "image", id: `${name}${i}`, at: `browser:/${name}${i}.png`, data: "x".repeat(size), mimeType: "image/png" }));
  const reply = () => ({ role: "assistant", content: [{ type: "toolCall", id: "c", name: "read", arguments: {} }] }), tool = (l) => ({ role: "toolResult", toolCallId: "c", content: l });
  const kinds = (s) => s.flatMap((m) => m.content).filter((b) => b.type !== "toolCall").map((b) => (b.type === "image" ? b.id : /was not shown to you/.test(b.text) ? "not" : /were shown here/.test(b.text) ? "was" : b.text));
  const run = (old, k, size) => { const fit = newestPictures(), s = [{ role: "user", content: pics("old", old, size) }]; fit(s); s.push(reply(), tool(pics("a", k, size))); const one = kinds(fit(s)); s.push(reply(), tool(pics("b", 1, size))); return [one, kinds(fit(s)), s]; };
  const all = (name, a, b) => Array.from({ length: b - a }, (_, i) => `${name}${a + i}`).join();
  const [a] = run(1, 16, 1), [b, b2, s] = run(1, 20, 1), [c] = run(1, 5, 3 << 20), [d] = run(1, 7, 3 << 20);
  ok(a.join() === `was,${all("a", 0, 16)}`, "sixteen new pictures in one step, one before: the old one goes, every new one is shown", a);
  ok(b.join() === `was,not,not,not,not,${all("a", 4, 20)}`, "…twenty: the four that don't fit are said not to have been shown", b);
  ok(b2.slice(0, 5).join() === "was,not,not,not,not" && b2.at(-1) === "b0" && b2.slice(5, -1).every((x) => x === "was" || /^a/.test(x)) && b2.includes("was", 5), "…and the next step says the same of each, and of those that go then, that they were", b2);
  ok(c.join() === `was,${all("a", 0, 5)}` && d.join() === `was,not,not,${all("a", 2, 7)}`, "…the same by what they weigh: five of 3 MB go, two of seven are said not to have been shown", [c, d]);
  const held = JSON.parse(JSON.stringify(withoutPictures(s))).flatMap((m) => m.content).filter((p) => p.unseen).map((p) => p.id);
  ok(held.join() === `${all("a", 0, 4)},b0`, "…and it's kept with the chat which were never shown (the last: no answer came yet)", held);
}

// ---- in the place of a picture that isn't sent: whether the model has seen it, and nothing beside it that says otherwise
const NOT = "was not shown to you", WAS = "a picture you were shown here", many = (s, w) => s.split(w).length - 1;
/** Nothing says of a picture that it was shown, but what stands in the place of one that was. */
const says = (j) => { const w = wordsOf(j); return { pics: picsOf(j).join(), not: many(w, NOT), was: many(w, WAS), other: /[Ss]hown to you(?!:|,? as)|for you to see/.test(w.replaceAll(NOT, "")) }; };
{
  const w = (from, k) => Array.from({ length: k }, (_, i) => from + i), pics = Object.fromEntries(w(801, 17).map((x) => [`/r${x}.png`, png(x)]));
  const books = Object.fromEntries(w(0, 5).map((b) => [`/b${b}.ipynb`, enc.encode(JSON.stringify({ cells: w(0, 4).map((i) => ({ cell_type: "code", id: `c${i}`, metadata: {}, source: "plot()", execution_count: 1, outputs: [{ output_type: "display_data", metadata: {}, data: { "image/png": b64(png(801 + 4 * b + i)) } }] })), metadata: {}, nbformat: 4, nbformat_minor: 5 }))]));
  // (17 pictures read in one step; five notebooks of four plots; five runs of four displays; five of four saved files)
  for (const [what, step, k] of [["seventeen pictures read", w(801, 17).map((x) => ["read", { path: `browser:/r${x}.png` }]), 17], ["five notebooks of four plots", w(0, 5).map((b) => ["read", { path: `browser:/b${b}.ipynb` }]), 20],
    ["five runs of four plots", w(0, 5).map((b) => ["run_python", { code: w(801 + 4 * b, 4).map((x) => `show(${x})`).join("\n") }]), 20], ["five runs that save four", w(0, 5).map((b) => ["run_python", { code: w(801 + 4 * b, 4).map((x) => `savefig("s${x}.png", ${x})`).join("\n") }]), 20]]) {
    const c = chat(or("s/eye"), browserLoc({ ...pics, ...books })), r = await c.ask(`SAY ${calls(step)}`), one = says(r.sent[1]), next = says((await c.ask("SAY and?")).sent[0]); c.reload();
    const again = says((await c.ask("SAY and now?")).sent[0]), fit = (x) => x.pics === w(801 + k - 16, 16).join() && x.not === k - 16 && !x.was && !x.other;
    // (a display is in no file: after a reload there's none to send, but it's known which were seen)
    ok(r.sent.length === 2 && fit(one) && fit(next) && (/runs of/.test(what) ? !again.pics && again.not === k - 16 && again.was === 16 && !again.other : fit(again)), `${what} in one step: the newest sixteen go, the others are said not to have been shown and nothing says that they were, also in the next turn and after a reload`, [one, next, again]);
  }
  // (its place in the list isn't seen by a request without pictures: a model with its pictures off for a turn)
  const c = chat(or("s/eye"), browserLoc({ ...pics, ...attached(841) }));
  await c.ask(`SAY ${calls(w(801, 17).map((x) => ["read", { path: `browser:/r${x}.png` }]))}`); c.reload(); c.L.files.delete("/r817.png");
  const caps = structuredClone(c.t.openModel.caps); c.t.openModel.caps = { ...caps, ...structuredClone(or("s/blind").caps) }; const off = await c.ask("SAY without"); c.t.openModel.caps = caps;
  const on = says((await c.ask(`SAY ${shot(841)}`)).sent[0]);
  ok(picsOf(off.sent[0]).length === 0 && on.pics === [...w(802, 15), 841].join() && on.not === 1 && on.was === 1, "a turn with its pictures off shows it none: what it hadn't seen before, it still hasn't", [picsOf(off.sent[0]), on]);
}
{
  // (a picture out for want of room, then shown after all: from then on it's one it has seen)
  const c = chat(or("s/eye"), browserLoc(Object.fromEntries(Array.from({ length: 17 }, (_, i) => [`/r${801 + i}.png`, png(801 + i)]))));
  await c.ask(`SAY ${calls(Array.from({ length: 17 }, (_, i) => ["read", { path: `browser:/r${801 + i}.png` }]))}`); for (let i = 805; i < 818; i++) c.L.files.delete(`/r${i}.png`); c.reload();
  const shown = says((await c.ask("SAY again")).sent[0]); c.reload(); c.L.files.clear(); const gone = says((await c.ask("SAY and now?")).sent[0]);
  ok(shown.pics === "801,802,803,804" && !shown.not && !gone.pics && !gone.not && gone.was === 17, "one that didn't fit, sent in a later turn: said to have been shown from then on", [shown, gone]);
}
{
  // (read by the turn's last step: no request had it)
  const c = chat({ ...or("s/eye"), maxSteps: 6 }, browserLoc({ "/last.png": png(851) }));
  const r = await c.ask(`SAY ${calls(...Array.from({ length: 5 }, () => ["ls", { path: "browser:/" }]), ["read", { path: "browser:/last.png" }])}`); c.reload(); c.L.files.delete("/last.png");
  const x = says((await c.ask("SAY what is in it?")).sent[0]);
  ok(r.sent.length === 6 && r.sent.every((j) => !picsOf(j).length) && !x.pics && x.not === 1 && !x.was && !x.other, "a picture read by a turn's last step, its file gone since: said not to have been shown", [r.sent.length, x]);
}
{
  // (sent with a request that failed, or came back empty: no reply has seen them; a real reply has)
  const im = (id) => ({ role: "user", content: [{ type: "image", id, at: `browser:/${id}.png`, data: "x", mimeType: "image/png" }] }), reply = (text, stopReason = "stop") => ({ role: "assistant", content: text ? [{ type: "text", text }] : [], stopReason });
  const thought = (stopReason, ...more) => ({ role: "assistant", content: [{ type: "thinking", thinking: "a cat, I think" }, ...more], stopReason });
  const said = (r) => { const m = newestPictures()([im("first"), r, ...Array.from({ length: 16 }, (_, i) => im(`n${i}`))])[0].content[0]; return m.text.includes(NOT) ? "not" : m.text.includes(WAS) ? "was" : m.type; };
  const each = [reply("a cat"), reply("", "error"), reply("a c", "error"), reply("", "aborted"), reply(""), reply(" \n"), thought("length"), thought("stop"), thought("stop", { type: "text", text: " " }), thought("stop", { type: "text", text: "a cat" }), thought("toolUse", { type: "toolCall", id: "c1", name: "ls", arguments: {} })].map(said);
  ok(each.join() === "was,not,not,not,not,not,not,not,not,was,was", "a picture counts as shown only once a real reply came after it, words or a call: none that failed, was stopped, is empty or only thinking", each);
  // (one it hadn't seen in an earlier turn, sent again: an empty reply is no sign of it, words are)
  const later = (r) => { const old = { ...im("old"), content: [{ ...im("old").content[0], unseen: true }] }, fit = newestPictures(), s = [old, reply("no picture came"), im("new")]; fit(s); s.push(r); fit.over(s); return [old, s[2]].map((m) => !!m.content[0].unseen).join(); };
  ok(later(reply("")) === "true,true" && later(reply("", "error")) === "true,true" && later(thought("length")) === "true,true" && later(reply("two cats")) === "false,false", "…the same of one from an earlier turn, sent again", [later(reply("")), later(reply("", "error")), later(reply("two cats"))]);
  for (const reload of [false, true]) {
    const w = (from) => Array.from({ length: 8 }, (_, i) => from + i), c = chat(or("s/eye"), browserLoc(attached(...w(421), ...w(431), ...w(441))));
    mute = true; const a = await c.ask(`SAY ${w(421).map(shot).join(" ")}`); await c.ask(`SAY ${w(431).map(shot).join(" ")}`); mute = false; if (reload) c.reload();
    const r = says((await c.ask(`SAY ${w(441).map(shot).join(" ")}`)).sent[0]);
    ok(picsOf(a.sent[0]).length === 8 && r.pics === [...w(431), ...w(441)].join() && r.not === 8 && !r.was, `two turns that got only empty replies, then a third${reload ? ", after a reload" : ""}: the pictures that go are said not to have been shown`, [picsOf(a.sent[0]), r]);
  }
}
// ---- a call the model wrote as text: its result, an error said to be one, its picture for a model that sees them
for (const [id, sees] of [["s/eye", true], ["s/blind", false]]) {
  const as = (name, args) => `ASTEXT ${JSON.stringify({ name, arguments: args })}TXEND`, c = chat(or(id), browserLoc({ "/pic.png": png(861) }));
  const bad = await c.ask(`SAY ${as("read", { path: "browser:/none.png" })}`), r = await c.ask(`SAY ${as("read", { path: "browser:/pic.png" })}`), last = r.sent.at(-1);
  ok(/Its result \(an error\):\n[^\n]*none\.png/.test(wordsHere(bad.sent.at(-1))) && /Its result:\nbrowser:\/pic\.png/.test(wordsHere(last)), `a call written as text (${id}): its result, and an error is said to be one`, [wordsHere(bad.sent.at(-1)).slice(-300), wordsHere(last).slice(-300)]);
  ok(r.sent.length === 2 && picsOf(last).join() === (sees ? "861" : "") && /can't see pictures/.test(wordsHere(last)) === !sees, sees ? "…its picture is sent with it" : "…a model that sees none gets none, and is told", [picsOf(last), wordsHere(last).slice(-300)]);
  // (a tool that gives a picture all the same, as when its pictures are turned off meanwhile)
  const run = await runAgentPi(piOpenAI({ base: BASE, key: () => "sk-or-test-0123456789", model: id, sees }), { call: async () => ({ text: "drawn", images: [`data:image/png;base64,${b64(png(862))}`] }) }, `SAY ${as("read", { path: "x.png" })}`, { maxSteps: 3, maxTokens: 100, temperature: 0, signal: new AbortController().signal, specs: [{ name: "read", args: { path: { type: "string" } }, required: ["path"], doc: "reads" }], system: "s" });
  ok(run.answer?.startsWith("answer") && run.session.flatMap((m) => (Array.isArray(m.content) ? m.content : [])).filter((b) => b.type === "image").length === (sees ? 1 : 0), `…a picture that comes with it is ${sees ? "" : "not "}put in its transcript`, [run.answer, run.errors, run.session.map((m) => m.content)]);
  if (!sees) continue;
  // (what we say after such a call is in the middle of that turn: three turns are three, and no transcript is cut there)
  const two = await c.ask("SAY 2"), three = await c.ask("SAY 3"), four = await c.ask("SAY 4"), five = await c.ask("SAY 5"), kept = c.t.omSession.messages, k = kept.findIndex((m) => /written as text/.test(JSON.stringify(m.content)) && m.role === "user" && /pic\.png/.test(JSON.stringify(m.content)));
  ok([two, three, four, five].map((x) => picsOf(x.sent[0]).join()).join("|") === "861|861|861|" && k > 0 && !startsExchange(kept[k]) && kept.filter(startsExchange).length === 6, "…and it begins no turn: the picture goes for as many turns as another", [[two, three, four, five].map((x) => picsOf(x.sent[0])), k, kept.filter(startsExchange).length]);
  const from = trimSession(kept, JSON.stringify(kept.slice(k)).length + 5);
  ok(from.length < kept.length - k && startsExchange(from[0]), "…nor is a transcript cut to begin there", [from.length, kept.length - k]);
}

{
  // (the same files again: an older one that goes doesn't take the one just attached with it)
  const first = Array.from({ length: 8 }, (_, i) => 401 + i), other = first.map((w) => w + 20), c = chat(or("s/eye"), browserLoc(attached(...first, ...other)));
  await c.ask(`SAY ${first.map(shot).join(" ")}`); await c.ask(`SAY ${other.map(shot).join(" ")}`);
  const r = await c.ask(`SAY ${first.map(shot).join(" ")}`), one = await c.ask(`SAY ${shot(401)}`);
  ok(picsOf(r.sent[0]).join() === [...other, ...first].join() && picsOf(one.sent[0]).at(-1) === 401, "files attached again after others: those of the message are always sent", [picsOf(r.sent[0]), picsOf(one.sent[0])]);
}

{
  // (a notebook's four plots, then messages of eight: the eight before stay beside the eight just sent)
  const all = Array.from({ length: 24 }, (_, i) => 501 + i), c = chat(or("s/eye"), browserLoc(attached(...all)));
  await c.ask(`SAY ${calls(["run_python", { code: [1, 2, 3, 4].map((k) => `show(${k})`).join("\n") }])}`);
  const r = []; for (const k of [0, 8, 16]) r.push(picsOf((await c.ask(`SAY ${all.slice(k, k + 8).map(shot).join(" ")}`)).sent[0]));
  ok(r.map((x) => x.length).join() === "12,16,16" && r[1].join() === all.slice(0, 16).join() && r[2].join() === all.slice(8).join(), "messages of eight, one after another: the message before stays, as many as there is room for", r);
  const many = Array.from({ length: 18 }, (_, i) => 601 + i), m = await chat(or("s/eye"), browserLoc(attached(...many))).ask(`SAY ${many.map(shot).join(" ")}`);
  ok((m.said.match(/at most 8/g) ?? []).length === 1 && /and 2 more/.test(m.said), "eighteen in a message: why ten aren't sent, said once", m.said);
  const k = await chat(or("s/eye")).ask(`SAY ${calls(["run_python", { code: 'show(1)\nsavefig("a.png", 2)' }])}`);
  ok(/figure 1: the person doesn't see it, and it's a display, not a file\]/.test(wordsOf(k.sent[1])) && !/To keep one/.test(wordsOf(k.sent[1])) && /saved: /.test(wordsOf(k.sent[1])), "a plot shown and saved: not told that it isn't kept", wordsOf(k.sent[1]).slice(-400));
}

// ---- added while it runs, stopped, failed, tried again
{
  const c = chat(or("s/eye"), browserLoc(attached(171, 172, 173)));
  let from = asked.length, h;
  onStep = (d) => { if (d === 0) { onStep = null; h.steer(`also ${shot(172)}`, []); } };
  h = c.start(`SAY ${shot(171)} ${calls(["run_python", { code: "pass" }])}`); await h.done;
  let r = c.result(from);
  ok(picsOf(r.sent[1]).join() === "171,172" && /The person adds, while you work: also/.test(wordsOf(r.sent[1])), "words added while it runs bring their picture to its next step", r.sent.map(picsOf));
  onStep = (d) => { onStep = null; h.steer(`last ${shot(173)}`, []); }; from = asked.length;
  h = c.start("SAY plain"); await h.done; r = c.result(from);
  ok(picsOf(r.sent.at(-1)).at(-1) === 173 && r.turn.outcome === "completed", "…also those that came with its last step", r.sent.map(picsOf));
}
{
  const c = chat(or("s/eye"), browserLoc(attached(181)));
  await c.ask("SAY first");
  const kept = JSON.stringify(c.t.omSession), words = `SAY ${shot(181)}`;
  status = 400; const bad = await c.ask(words); status = 200;
  ok(bad.turn.outcome === "error" && /no such luck/.test(JSON.stringify(bad.turn)) && JSON.stringify(c.t.omSession) === kept && c.t.entries.some((e) => e.text === words), "refused by the provider: said, the message and the transcript as they were", bad.turn.outcome);
  let go; hold = new Promise((r) => (go = r));
  const from = asked.length, h = c.start(words); while (asked.length === from) await new Promise((r) => setTimeout(r, 2));
  h.interrupt(); await h.done; hold = null; go();
  ok(c.result(from).turn.outcome === "interrupted" && JSON.stringify(c.t.omSession) === kept, "stopped: the transcript as it was");
  const again = await c.ask(words);
  ok(picsOf(again.sent[0]).join() === "181" && again.turn.outcome === "completed", "sent again: its picture goes with it", picsOf(again.sent[0]));
  // (Stop while a picture is being read)
  const L = browserLoc(attached(182)), slow = chat(or("s/eye"), L), read = L.read;
  L.read = () => new Promise(() => {}); const f2 = asked.length, h2 = slow.start(`SAY ${shot(182)}`);
  await new Promise((r) => setTimeout(r, 20)); h2.interrupt(); await h2.done; L.read = read;
  ok(asked.length === f2 && slow.t.entries.at(-1).outcome === "interrupted", "Stop while a picture is being read: ends at once, nothing sent");
}

// ---- another model in the same chat
{
  const c = chat(or("s/blind"), browserLoc(attached(191)));
  await c.ask(`SAY what is it? ${shot(191)}`);
  c.om.set(c.t, or("s/eye"));
  const r = await c.ask("SAY and you?");
  ok(picsOf(r.sent[0]).join() === "191", "a model that sees taking over from one that doesn't: it has the picture asked about before", [picsOf(r.sent[0]), wordsOf(r.sent[0]).slice(-500)]);
  c.om.set(c.t, or("s/blind"));
  const b = await c.ask("SAY back");
  ok(picsOf(b.sent[0]).length === 0 && b.turn.outcome === "completed" && !/image_url/.test(JSON.stringify(b.sent)), "…and back to one that doesn't: none");
}
{
  mem.set("sb-open-model-openrouter", BASE + "/old"); // Start with a cold catalogue even if another chat already looked up prices.
  // (as chats of before have it: the catalogue's words on pictures not kept)
  const old = or("s/eye"); delete old.caps.sees;
  old.price = { in: 1, out: 2, at: new Date().toISOString().slice(0, 10) };
  const c = chat(old, browserLoc(attached(195))), l0 = lists, r = await c.ask(`SAY ${shot(195)}`);
  ok(picsOf(r.sent[0]).join() === "195" && lists === l0 + 1 && c.t.openModel.caps.sees === true, "a model chosen before this was kept: looked up, and kept", [picsOf(r.sent[0]), lists - l0]);
  ok(c.t.openModel.price?.perPicture === 0.002, "the same list adds the picture rate to a token price kept earlier today");
  await c.ask("SAY more"); ok(lists === l0 + 1, "…once");
  const o2 = { ...or("s/blind"), model: "s/unlisted", name: "unlisted" }; delete o2.caps.sees;
  const u = await chat(o2, browserLoc(attached(196))).ask(`SAY ${shot(196)}`);
  ok(/It isn't known whether unlisted sees pictures/.test(u.said) && picsOf(u.sent[0]).length === 0 && u.turn.outcome === "completed", "…one the catalogue doesn't have: said that it isn't known, no picture sent", u.said);
  const o3 = { provider: "openrouter", model: "s/eye", name: "eye", tools: true, web: false, caps: { json: "none", stop: true, reasoning: { effort: "none" } } }; normalizeSaved(o3);
  lists = -5; mem.set("sb-open-model-openrouter", `${BASE}/other`); const f = await chat(o3, browserLoc(attached(197))).ask(`SAY ${shot(197)}`); lists = 0; mem.set("sb-open-model-openrouter", BASE);
  ok(/It isn't known/.test(f.said) && f.turn.outcome === "completed" && o3.caps.sees === undefined, "…the catalogue can't be reached: the turn still runs, and it's asked again another time", f.said);
}

{
  // (a catalogue that never answers: the turn goes on after a while, and the next one asks anew)
  const o4 = or("s/eye"); delete o4.caps.sees; mem.set("sb-open-model-openrouter", `${BASE}/hang`);
  const c = chat(o4, browserLoc(attached(198))), one = await c.ask(`SAY ${shot(198)}`), t0 = Date.now(), two = await c.ask(`SAY ${shot(198)}`), ms = Date.now() - t0;
  mem.set("sb-open-model-openrouter", BASE);
  ok(one.turn.outcome === "completed" && /It isn't known/.test(one.said) && hung === 2 && picsOf(two.sent[0]).at(-1) === 198 && ms < 4000, "a catalogue that never answers: the next turn doesn't wait for that request, it asks again", [hung, ms, one.said, two.said]);
}
// ---- a chat kept before thinking, pictures and prices were known
{
  const old = () => ({ ...or("s/eye"), caps: { json: "none", stop: true, reasoning: { effort: "none" } } });
  mem.set("sb-open-model-openrouter", BASE + "/first");
  const c = chat(old(), browserLoc(attached(198))), l0 = lists;
  charge = false;
  const r = await c.ask(`SAY ${shot(198)} ${calls(["run_python", { code: "show(199)" }])}`);
  charge = true;
  const m = r.turn.models?.[0];
  ok(lists === l0 + 1 && c.t.openModel.caps.sees && !c.t.openModel.caps.guess && c.t.openModel.price?.in === 1, "one list for thinking, pictures and prices on the first message", lists - l0);
  // (two requests at $0.00151 in tokens each, the attachment twice and the plot once at $0.002)
  ok(r.sent.map(picsOf).join(";") === "198;198,199" && m?.pictures === 3 && m.est_usd === 0.00902 && estimate(m) === 0.00902 && m.cost_usd === undefined, "the estimate counts the pictures each request actually sends, including a plot", [r.sent.map(picsOf), m]);
  charge = false;
  const two = await chat(or("s/eye"), browserLoc(attached(193, 194))).ask(`SAY ${shot(193)} ${shot(194)}`), both = two.turn.models?.[0];
  charge = true;
  // (1,500 tokens in and 5 out at $1 and $2 a million, two pictures at $0.002)
  ok(two.sent.length === 1 && picsOf(two.sent[0]).length === 2 && both?.pictures === 2 && both.est_usd === 0.00551 && both.cost_usd === undefined, "two attached pictures in one request: each at the list's price, beside the tokens", both);
  const paid = await c.ask("SAY again"), exact = paid.turn.models?.[0];
  ok(picsOf(paid.sent[0]).length && exact?.pictures && exact.cost_usd === 0.0123 && exact.est_usd === undefined, "a reported charge already includes pictures", exact);

  mem.set("sb-open-model-openrouter", BASE + "/slow");
  let release;
  listGate = new Promise((r) => (release = r));
  const safety = setTimeout(release, 13000);
  const count = lists, from = asked.length, start = performance.now();
  const stopped = chat(old()), h = stopped.start("SAY stop");
  while (lists === count && performance.now() - start < 2000) await new Promise((r) => setTimeout(r, 5));
  const other = chat(old()), waiting = other.ask("SAY go on");
  h.interrupt(); await h.done;
  ok(lists === count + 1 && asked.length === from && stopped.result(from).turn.outcome === "interrupted" && performance.now() - start < 3000, "Stop during the shared read ends the turn at once, before any message goes");
  const slow = await waiting, ms = performance.now() - start;
  clearTimeout(safety); listGate = null; release();
  ok(ms >= 7900 && ms < 12500 && lists === count + 1 && slow.turn.outcome === "completed" && asked.length === from + 1, "a slow list holds the other message for just one eight-second wait", [ms, lists - count, slow.turn.outcome]);
  const late = await knownCatalogue();
  ok(lists === count + 2 && late.some((x) => x.id === "s/eye") && stopped.t.openModel.caps.guess && other.t.openModel.caps.guess, "a timed-out list is fetched again without changing either chat's capabilities later");
  mem.set("sb-open-model-openrouter", BASE);
}

// ---- a person's own endpoint
{
  const own = { provider: "endpoint", base: BASE, model: "mine", name: "mine", tools: true }, l0 = lists;
  const b = await chat({ ...own }, browserLoc(attached(201))).ask(`SAY ${shot(201)}`);
  ok(picsOf(b.sent[0]).length === 0 && /mine isn't set to see pictures/.test(b.said) && /tick "It sees pictures"/.test(b.said) && lists === l0, "an endpoint nobody said sees: no picture, the way to say it does, no catalogue asked", b.said);
  const c = chat({ ...own, sees: true }, browserLoc(attached(201))), r = await c.ask(`SAY ${shot(201)} ${calls(["run_python", { code: "show(202)" }])}`);
  ok(picsOf(r.sent[0]).join() === "201" && picsOf(r.sent[1]).join() === "201,202" && nothing(c), "one the person said sees: their picture and its plots", r.sent.map(picsOf));
  const plain = await chat({ ...own, sees: true, tools: false }, browserLoc(attached(203))).ask(`SAY ${shot(203)}`);
  ok(picsOf(plain.sent[0]).join() === "203", "…one without tools too", picsOf(plain.sent[0]));
}
// (a run's own answer, where the model doesn't see: as before)
{
  const folder = { path: "/Agents/x", address: "browser:/Agents/x/", files: async () => [], save: async (p) => ({ shown: `browser:${p}`, ok: true }) };
  const r = await runPython(folder, "show(7)");
  ok(!r.images && /^\[figure 1: not kept\. To keep one/.test(r.text), "run_python for a model that doesn't see: its words as they were", r.text);
}

// ---- one damaged picture is its own failure
globalThis.Image = class { async decode() { const w = /width='(\d+)'/.exec(await (await fetch(this.src)).text())?.[1]; if (!w) throw new Error("no"); this.naturalWidth = +w; this.naturalHeight = 9; } };
const cell = (id, ...datas) => ({ cell_type: "code", id, metadata: {}, source: "plot()", execution_count: 1, outputs: datas.map((data) => ({ output_type: "display_data", metadata: {}, data })) });
const book = (...cells) => enc.encode(JSON.stringify({ cells, metadata: {}, nbformat: 4, nbformat_minor: 5 })), P = (w) => ({ "image/png": b64(png(w)) });
const eye2 = () => ({ ...or("s/eye"), model: "s/eye2", name: "eye2" });
const turns = async (c, k) => { const out = []; for (let i = 0; i < k; i++) out.push(picsOf((await c.ask(`SAY more ${i}`)).sent[0]).join()); return out; };
{
  const c = chat(or("s/eye"), browserLoc({ "/nb.ipynb": book(cell("a", { "image/png": "invalid" }), cell("b", P(701))), ...attached(702) }));
  const r = await c.ask(`SAY ${calls(["read", { path: "browser:/nb.ipynb" }])}`), s = await c.ask(`SAY ${shot(702)} ${calls(["read", { path: "browser:/nb.ipynb" }])}`);
  ok(picsOf(r.sent[1]).join() === "701" && /Couldn't be shown to you: saved plot 1 \(cell a: it's damaged\)/.test(wordsOf(r.sent[1])) && picsOf(s.sent[0]).join() === "701,702" && picsOf(s.sent[1]).at(-1) === 701, "a notebook's damaged plot: said which; the one after it, a picture attached next and the same read again are sent", [picsOf(r.sent[1]), s.sent.map(picsOf), s.said]);
}
// ---- another model takes over: the pictures as they were, as old as they are
{
  for (const reload of [false, true]) {
    const c = chat(or("s/eye"), browserLoc(attached(711, 712)));
    await c.ask(`SAY ${shot(711)} ${shot(712)}`);
    c.L.files.set(`${A}/p711.png`, png(999)); if (reload) c.reload();
    c.om.set(c.t, eye2());
    const r = await c.ask("SAY what was it?");
    ok(picsOf(r.sent[0]).join() === "712" && /not shown to you, as the file has changed or gone since .*p711\.png/.test(wordsOf(r.sent[0])) && !/p712[^\n]*as its file is now/.test(wordsOf(r.sent[0])), `a file changed since${reload ? ", and a reload" : ""}: not passed off as the one shown; the other goes`, [picsOf(r.sent[0]), wordsOf(r.sent[0]).slice(-700)]);
    const w = await c.ask(`SAY anew ${shot(711)}`);
    ok(picsOf(w.sent[0]).join() === "712,999" && !/not shown to you with/.test(wordsHere(w.sent[0])), "…attached again as it is now: sent", picsOf(w.sent[0]));
  }
  const c = chat(or("s/eye"), browserLoc(attached(715)));
  await c.ask(`SAY ${shot(715)}`); await turns(c, 2);
  c.om.set(c.t, eye2());
  const after = await turns(c, 2);
  ok(after.join("|") === "715|", "a picture of turn 1, another model from turn 4 on: sent in turn 4, not in turn 5", after);
  const d = chat(or("s/eye"), browserLoc(attached(716)));
  await d.ask(`SAY ${shot(716)}`); d.om.set(d.t, eye2()); d.reload();
  const kept = await turns(d, 4);
  ok(kept.join("|") === "716|716|716|", "…from turn 2 on: in turns 2 to 4", kept);
}
{
  const c = chat(or("s/eye"), browserLoc(attached(721, 722)));
  let h; onStep = (k) => { if (k === 0) { onStep = null; const id = `u${++n}`; c.t.entries.push({ kind: "user", id, text: `also ${shot(722)}`, mode: "steer", time: 1 }); c.t.entries.findLast((e) => e.kind === "turn").parts.push({ kind: "steer", id }); h.steer(`also ${shot(722)}`, []); } };
  h = c.start(`SAY ${"x".repeat(3050)} ${shot(721)} ${calls(["run_python", { code: "pass" }])}`); await h.done;
  c.om.set(c.t, eye2());
  const r = await c.ask("SAY and you?");
  ok(picsOf(r.sent[0]).join() === "721,722" && /the picture browser:\/Attachments\/c1\/p721\.png, from an earlier message:/.test(wordsOf(r.sent[0])), "a picture after 3,050 characters, and one added while the turn ran: the next model has both", picsOf(r.sent[0]));
  // (a chat of before that was kept, or another agent's turn: how its file was isn't known, and that is said)
  for (const e of c.t.entries) delete e.omPictures;
  c.om.set(c.t, or("s/eye"));
  const u = await c.ask("SAY and then?");
  ok(picsOf(u.sent[0]).join() === "721,722" && (wordsOf(u.sent[0]).match(/as its file is now \(it may have changed since\)/g) ?? []).length === 2, "…not known what it was then: sent, and said to be as it is now", wordsOf(u.sent[0]).slice(-700));
}
{
  const ws = Array.from({ length: 8 }, (_, i) => 731 + i), c = chat(or("s/eye"), browserLoc(attached(730, ...ws)));
  await c.ask(`SAY ${shot(730)}`); c.om.set(c.t, eye2());
  const r = await c.ask(`SAY ${ws.map(shot).join(" ")}`);
  ok(picsOf(r.sent[0]).join() === [730, ...ws].join(), "one before, eight in the message to another model: all nine", picsOf(r.sent[0]));
}
// ---- said to see pictures only after one was sent
for (const reload of [false, true]) {
  const c = chat({ provider: "endpoint", base: BASE, model: "mine", name: "mine", tools: true }, browserLoc({ ...attached(741, 742, 743), "/pic.png": png(744) }));
  await c.ask(`SAY old ${shot(741)}`); await c.ask("SAY two"); await c.ask("SAY three");
  await c.ask(`SAY look ${shot(742)} ${shot(743)} ${calls(["read", { path: "browser:/pic.png" }])}`);
  c.L.files.set(`${A}/p743.png`, png(999));
  if (reload) c.reload();
  c.t.openModel.sees = true;
  const r = await c.ask("SAY look at it again"), w = wordsOf(r.sent[0]);
  ok(picsOf(r.sent[0]).join() === "742" && !/You can't see pictures/.test(w) && (w.match(/You weren't shown/g) ?? []).length === 2 && /has changed or gone since [^\n]*p743\.png/.test(w) && !/p741\.png, from/.test(w) && /You couldn't see pictures then: read it again/.test(w), `an endpoint ticked as one that sees${reload ? ", after a reload" : ""}: the recent picture goes, an older and a changed one in words, and it isn't told any more that it can't see`, [picsOf(r.sent[0]), w.slice(-1500)]);
  ok(picsOf((await c.ask("SAY more")).sent[0]).join() === "742" && nothing(c), "…and with the next");
  c.t.openModel.sees = false;
  ok(!/image_url/.test(JSON.stringify((await c.ask("SAY blind again")).sent)), "…unticked: none");
}
for (const [what, second] of [["with a picture of its own", `SAY second ${shot(852)}`], ["with words alone", "SAY second"]]) {
  // (a model that can't see took the chat over in between)
  const c = chat(or("s/eye"), browserLoc(attached(851, 852)));
  await c.ask(`SAY first ${shot(851)}`);
  c.om.set(c.t, { provider: "endpoint", base: BASE, model: "mine", name: "mine", tools: true });
  await c.ask(second); c.reload(); c.t.openModel.sees = true;
  const want = second.includes("852") ? "851,852" : "851", r = await c.ask("SAY compare them"), s = await c.ask("SAY more"), u = await c.ask("SAY more");
  ok([r, s, u].map((x) => picsOf(x.sent[0]).join()).join("|") === `${want}|${want}|${want.replace(/851,?/, "")}`, `taken over by a model that can't see, ${what}, then ticked: the one of turn 1 too, in turns 3 and 4, not in turn 5`, [r, s, u].map((x) => picsOf(x.sent[0])));
}
{
  const c = chat({ provider: "endpoint", base: BASE, model: "mine", name: "mine", tools: true, sees: true }, browserLoc(attached(861)));
  await c.ask(`SAY ${shot(861)}`); c.t.openModel.sees = false; await c.ask("SAY off"); c.t.openModel.sees = true;
  ok(picsOf((await c.ask("SAY on")).sent[0]).join() === "861", "ticked, unticked, ticked: its picture once");
}
// ---- ticked, or unticked, while the reply is being written: what the transcript has is what was sent
{
  const during = async (c, words, f) => {
    let go; hold = new Promise((r) => (go = r));
    const at = asked.length, h = c.start(words); while (asked.length === at) await new Promise((r) => setTimeout(r, 2));
    f(h); hold = null; go(); await h.done; return c.result(at);
  };
  /** Words added to the turn that runs, with their entry in the chat, as the session has it. */
  const steer = (c, h, text) => { const id = `u${++n}`; c.t.entries.push({ kind: "user", id, text, mode: "steer", time: 1 }); c.t.entries.findLast((e) => e.kind === "turn").parts.push({ kind: "steer", id }); h.steer(text, []); };
  const mine = (sees) => ({ provider: "endpoint", base: BASE, model: "mine", name: "mine", tools: true, sees });
  for (const reload of [false, true]) {
    const c = chat(mine(false), browserLoc(attached(871)));
    const a = await during(c, `SAY look ${shot(871)}`, () => { c.t.openModel.sees = true; });
    if (reload) c.reload();
    const r = await c.ask("SAY now?"), s = await c.ask("SAY more");
    ok(picsOf(a.sent[0]).length === 0 && picsOf(r.sent[0]).join() === "871" && !/You can't see pictures/.test(wordsOf(r.sent[0])) && picsOf(s.sent[0]).join() === "871", `ticked during the reply${reload ? ", then a reload" : ""}: the next message brings the picture, and it isn't told that it can't see`, [picsOf(r.sent[0]), wordsOf(r.sent[0]).slice(-500)]);
  }
  const b = chat(mine(false), browserLoc({ ...attached(872), "/pic.png": png(873) }));
  const t1 = await during(b, `SAY look ${calls(["read", { path: "browser:/pic.png" }])}`, (h) => { b.t.openModel.sees = true; steer(b, h, `also ${shot(872)}`); });
  const t2 = await b.ask("SAY now?");
  ok(t1.sent.every((j) => !picsOf(j).length && !/image omitted/.test(JSON.stringify(j))) && /was asked before/.test(t1.said) && picsOf(t2.sent[0]).join() === "872" && !/You can't see pictures/.test(wordsOf(t2.sent[0])), "…a picture added, and one read, after the tick in the same turn: told in words then, there with the next message", [t1.sent.map(picsOf), t1.said, picsOf(t2.sent[0])]);
  const c = chat(mine(true), browserLoc(attached(875, 876)));
  await during(c, `SAY look ${shot(875)}`, () => { c.t.openModel.sees = false; });
  const off = await c.ask("SAY off"); c.t.openModel.sees = true; const on = await c.ask("SAY on");
  ok(!/image_url/.test(JSON.stringify(off.sent)) && picsOf(on.sent[0]).join() === "875" && !/You can't see pictures/.test(wordsOf(on.sent[0])), "unticked during the reply: none with the next message; ticked again: once", [picsOf(off.sent[0]), picsOf(on.sent[0])]);
  const e = chat(mine(true), browserLoc(attached(877, 878)));
  const u = await during(e, `SAY look ${shot(877)}`, (h) => { e.t.openModel.sees = false; steer(e, h, `also ${shot(878)}`); });
  e.t.openModel.sees = true; const v = await e.ask("SAY on");
  ok(u.sent.every((j) => !picsOf(j).includes(878)) && [...picsOf(v.sent[0])].sort().join() === "877,878" && !/You can't see pictures/.test(wordsOf(v.sent[0])), "…a picture added after that: not sent; ticked again: both, each once", [u.sent.map(picsOf), picsOf(v.sent[0])]);
}
{
  const c = chat({ provider: "endpoint", base: BASE, model: "mine", name: "mine", tools: true, sees: true }, browserLoc());
  onPython = () => { onPython = null; c.t.openModel.sees = false; };
  const r = await c.ask(`SAY ${calls(["run_python", { code: "show(881)" }])}`), w = wordsOf(r.sent[1]);
  ok(picsOf(r.sent[1]).length === 0 && !/shown to you|after this|person doesn't see it/.test(w) && r.turn.outcome === "completed", "unticked while its Python runs: the plot isn't sent, nor said to be", [picsOf(r.sent[1]), w.slice(-300)]);
}
// ---- more plots than one answer shows
{
  const c = chat(or("s/eye"), browserLoc({ "/nb.ipynb": book(cell("five", ...[751, 752, 753, 754, 755].map(P)), cell("j", { "image/jpeg": b64(png(756)) })) }));
  const r = await c.ask(`SAY ${calls(["read", { path: "browser:/nb.ipynb" }], ["read", { path: "browser:/nb.ipynb", plot: 5 }], ["read", { path: "browser:/nb.ipynb", plot: 9 }], ["run_python", { code: "jpeg(757)" }])}`);
  ok(/2 more saved plots in these lines: read this notebook with plot: 5 to see them/.test(wordsOf(r.sent[1])) && picsOf(r.sent[2]).slice(4).join() === "755,756" && /"plot"/.test(JSON.stringify(r.sent[0].tools)), "a cell's fifth plot: read says how to see it, and so it's seen; a JPEG one too", [r.sent.map(picsOf), wordsOf(r.sent[1]).slice(0, 0)]);
  ok(/has 6 saved plots: plot is a number from 1 to 6/.test(wordsOf(r.sent[3])) && picsOf(r.sent[4]).at(-1) === 757, "…one there isn't: said; a JPEG its Python shows: seen", wordsOf(r.sent[3]).slice(-300));
  c.reload();
  ok(picsOf((await c.ask("SAY again")).sent[0]).join() === "751,752,753,754,755,756", "…after a reload: the notebook's plots again");
  c.L.files.set("/nb.ipynb", book(cell("five", P(999)))); c.reload();
  const g = await c.ask("SAY again");
  ok(picsOf(g.sent[0]).length === 0 && /browser:\/nb\.ipynb, its saved plot 5: read it with plot: 5/.test(wordsOf(g.sent[0])), "…its file changed: words, with the plot's number", picsOf(g.sent[0]));
  const b = await chat(or("s/blind"), browserLoc()).ask("SAY hi");
  ok(!/"plot"/.test(JSON.stringify(b.sent[0].tools)), "…a model that can't see isn't told of it");
}
// ---- read, or saved by Python: again after a reload, as long as the file is what it was, and the chat may read it
{
  const c = chat(or("s/eye"), browserLoc({ ...attached(761), "/pic.png": png(762), "/was.png": png(763) }));
  await c.ask(`SAY ${shot(761)} ${calls(["read", { path: "browser:/pic.png" }], ["read", { path: "browser:/was.png" }], ["run_python", { code: 'savefig("a.png", 764)\nsvgfile("b.svg", 382)' }])}`);
  c.L.files.set("/was.png", png(999)); c.reload();
  const r = await c.ask("SAY and now?");
  ok(picsOf(r.sent[0]).join() === "761,762,764,764" && /It was browser:\/was\.png/.test(wordsOf(r.sent[0])), "after a reload: attached, read and saved ones again; one whose file changed in words", [picsOf(r.sent[0])]);
  c.reload(); const may = c.om; c.om = openModels({ thread: () => c.t, save() {}, files: { locations: () => [c.L], person: () => "Pat" }, pictures: reader, places: () => ({ may: (_l, p) => (p === "/pic.png" ? "off" : "write") }), context: () => [] });
  ok(picsOf((await c.ask("SAY and now?")).sent[0]).join() === "761,764,764", "…one this chat may no longer read: not read again"); c.om = may;
  const slow = c.L.versions; c.L.versions = () => new Promise(() => {}); c.reload();
  const t0 = Date.now(), s = await c.ask("SAY slow"); c.L.versions = slow;
  ok(s.turn.outcome === "completed" && Date.now() - t0 < 12_000, "…a file that never answers: the turn goes on without it", Date.now() - t0);
}
// ---- what Python saves
{
  const c = chat(or("s/eye"));
  const r = await c.ask(`SAY ${calls(["run_python", { code: 'svgfile("blue.svg", 385)' }], ["run_python", { code: 'show(772)\nsavefig("same.png", 772)\nsavefig("other.png", 773)' }], ["run_python", { code: 'savefig("c.pdf", 1)' }], ["run_python", { code: [1, 2, 3, 4, 5].map((i) => `savefig("m${i}.png", 78${i})`).join("\n") }])}`);
  const step = (i) => picsOf(r.sent[i]).slice(picsOf(r.sent[i - 1]).length).join();
  ok(step(1) === "770" && /pictures after this, in this order: browser:\S+blue\.svg/.test(wordsOf(r.sent[1]).replaceAll(/Agents\/[^\]]*?\//g, "")), "an SVG its Python saves: drawn, and sent", [step(1), wordsOf(r.sent[1]).slice(-300)]);
  ok(step(2) === "772,773", "a plot shown and saved: once; another saved beside it: too", step(2));
  ok(step(4) === "781,782,783,784" && /m5\.png \(at most 4 a run\)/.test(wordsOf(r.sent[4])), "five saved: four sent, the fifth said", [step(4), wordsOf(r.sent[4]).slice(-400)]);
}
{
  const c = chat(or("s/eye"), browserLoc({ [`${A}/95% CI.png`]: png(791), [`${A}/score%20plot.png`]: png(792), [`${A}/score plot.png`]: png(793) }));
  const r = await c.ask(`SAY ![a](<${A}/95% CI.png>) <img src="${A}/score%20plot.png" alt="b" width="9">`);
  ok(picsOf(r.sent[0]).join() === "791,792", "a % in a file's name: that very file, not another", [picsOf(r.sent[0]), r.said]);
  c.reload(); c.om.set(c.t, eye2());
  ok(picsOf((await c.ask("SAY you?")).sent[0]).join() === "791,792", "…for a model taking over too");
}
{
  const c = chat(or("s/eye"), browserLoc({ [`${A}/a%20b.png`]: png(801), [`${A}/a b.png`]: png(802), [`${A}/c d.png`]: png(803) }));
  const r = await c.ask(`SAY ![one](${A}/a%20b.png) ![two](<${A}/a b.png>) ![three](${A}/c%20d.png) <img src="${A}/c d.png">`);
  ok(picsOf(r.sent[0]).join() === "801,802,803" && !/Not shown/.test(r.said), "two files, one's name the other's as a link: both; one file written two ways: once", [picsOf(r.sent[0]), r.said]);
 c.om.set(c.t, eye2());
  const s = await c.ask("SAY you?");
  ok(picsOf(s.sent[0]).join() === "801,802,803" && !/has changed or gone/.test(wordsOf(s.sent[0])), "…another model: the same three, none said to have changed", [picsOf(s.sent[0]), wordsOf(s.sent[0]).slice(-500)]);
  c.L.files.set(`${A}/a%20b.png`, png(999)); c.reload(); c.om.set(c.t, or("s/eye"));
  const v = await c.ask("SAY and you?");
  ok(picsOf(v.sent[0]).join() === "802,803" && /has changed or gone since [^\n]*a%20b\.png/.test(wordsOf(v.sent[0])), "…one of the two changed: left out, and said", [picsOf(v.sent[0]), wordsOf(v.sent[0]).slice(-500)]);
}
srv.close();
console.log(fails ? `${fails} of ${checks} failed` : `ok: pictures for the open models, ${checks} checks`);
process.exit(fails ? 1 : 0);
