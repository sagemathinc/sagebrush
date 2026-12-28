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
const { forgetHeld, newestPictures, REQUEST_MAX, CALL_MAX } = await import("./pictures.ts");
const { apply } = await import("../../workspace/agent-chat/events.ts");
const { estimate } = await import("../../workspace/agent-chat/prices.ts");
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
    let x;
    for (const l of m.code.split("\n")) {
      if ((x = /^show\((\d+)\)$/.exec(l))) this.send({ id: m.id, display: { "image/png": b64(png(+x[1])) } });
      else if ((x = /^savefig\("(.*)", (\d+)\)$/.exec(l))) this.send({ fsChanged: `${this.cwd}/${x[1]}`, data: png(+x[2]) });
      else if (l === "clear_output()") this.send({ id: m.id, clear: true });
      else if (l === "bad()") this.send({ id: m.id, display: { "image/png": "AAAA" } });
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
const asked = []; let lists = 0, listGate = null, charge = true, hold = null, status = 200, onStep = null;
const row = (id, inputs, more = {}) => ({ id, name: id, context_length: 1e6, supported_parameters: ["tools"], pricing: { prompt: "0.000001", completion: "0.000002", ...more }, architecture: { input_modalities: inputs, output_modalities: ["text"] } });
const ROWS = [row("s/eye", ["text", "image"], { image: "0.002" }), row("s/blind", ["text"]), { ...row("s/none"), architecture: undefined }, row("s/swap:free", ["image", "text"]), row("s/swap", ["text"])];
const srv = createServer((q, res) => { let b = ""; q.on("data", (c) => (b += c)); q.on("end", async () => {
  if (q.url.endsWith("/models")) { lists++; if (listGate) await listGate; if (lists < 0) { res.writeHead(500); return res.end(); } res.writeHead(200, { "content-type": "application/json" }); return res.end(JSON.stringify({ data: ROWS })); }
  if (!q.url.endsWith("/chat/completions")) { res.writeHead(404); return res.end(); }
  const j = JSON.parse(b); asked.push(j);
  if (hold) await hold;
  if (status !== 200) { res.writeHead(status, { "content-type": "application/json" }); return res.end(JSON.stringify({ error: { message: "no such luck" } })); }
  const at = j.messages.findLastIndex((m) => m.role === "user" && /CALLS|SAY/.test(JSON.stringify(m.content))), done = j.messages.slice(at).filter((m) => m.role === "tool").length;
  const calls = JSON.parse(/CALLS (\[.*?\])END/s.exec(typeof j.messages[at].content === "string" ? j.messages[at].content : j.messages[at].content[0].text)?.[1] ?? "[]"), c = calls[done];
  onStep?.(done);
  res.writeHead(200, { "content-type": "text/event-stream" });
  const send = (delta, finish_reason = null) => res.write(`data: ${JSON.stringify({ id: "x", choices: [{ index: 0, delta, finish_reason }], ...(finish_reason ? { usage: { prompt_tokens: 1500, completion_tokens: 5, cost: charge ? 0.0123 : undefined } } : {}) })}\n\n`);
  if (c) send({ role: "assistant", content: null, tool_calls: [{ index: 0, id: `c${asked.length}`, type: "function", function: { name: c[0], arguments: JSON.stringify(c[1]) } }] }), send({}, "tool_calls");
  else send({ role: "assistant", content: `answer ${asked.length}` }), send({}, "stop");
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
    page() { c.om = openModels({ thread: () => c.t, save() { c.saves++; }, files: { locations: () => [L], person: () => "Pat" }, context: () => [] }); },
    /** a new page: the chat as it was kept, nothing else */
    reload() { c.t = JSON.parse(JSON.stringify(c.t)); forgetHeld(); c.page(); },
    start(text) { const id = `u${++n}`; c.t.entries.push({ kind: "user", id, text, mode: "sent", time: 1 }); const turn = `t${n}`; return c.om.turn(text, (d) => apply(c.t, { ...d, turn_id: turn, seq: ++c.seq, time: 1, ...(d.type === "turn_started" ? { answers: id } : {}) }), c.t.id); },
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
  ok(/shows a picture \(p131\.png\)\. You can't see pictures/.test(wordsHere(r.sent[0])) && !/come back to you as pictures/.test(all) && /figure 1: a display, not a file/.test(all) && !/for you to see/.test(all), "…the model is told one is there, and never that it is shown its plots", wordsHere(r.sent[0]));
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
  ok(step(3).join() === "144" && step(4).join() === "146", "…a plot both shown and saved: once; one cleared: not at all", [step(3), step(4)]);
  ok(step(5).length === 0 && /couldn't be shown to you: figure 1/.test(wordsOf(py.sent[5])), "…one that can't be drawn: said, the turn goes on", wordsOf(py.sent[5]).slice(-300));
  ok(step(6).join() === "201,202,203,204" && CALL_MAX === 4 && /figure 5: not shown to you \(at most 4 a run\), and not kept/.test(wordsOf(py.sent[6])), "…five: the first four", step(6));
  ok(/come back to you as pictures/.test(JSON.stringify(py.sent[0].tools)) && nothing(c), "…it's told so in the tool's words; the kept chat has none of the bytes");
  const after = await c.ask("SAY of the plots?");
  ok(picsOf(after.sent[0]).join() === picsOf(py.sent[6]).join(), "…a question after it: the plots are still before it", picsOf(after.sent[0]));
  c.reload();
  const later = await c.ask("SAY and after a reload?");
  ok(picsOf(later.sent[0]).length === 0 && /a picture you were shown here isn't sent again/.test(wordsOf(later.sent[0])) && later.turn.outcome === "completed", "…after a reload, a plot kept in no file: words", picsOf(later.sent[0]));
  const nbr = await c.ask(`SAY ${calls(["read", { path: "browser:/nb.ipynb" }], ["read", { path: "browser:/pic.png" }])}`);
  ok(picsOf(nbr.sent[1]).join() === "151,152,153,154" && /saved plots of cell first, c152, c153, c154, in this order\. 1 more saved plot in these lines/.test(wordsOf(nbr.sent[1])), "a notebook's saved plots: the first four of the cells read, the rest said", [picsOf(nbr.sent[1]), wordsOf(nbr.sent[1]).slice(-1500)]);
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
  ok(/figure 1: for you to see; the person doesn't, and it's a display, not a file\]/.test(wordsOf(k.sent[1])) && !/To keep one/.test(wordsOf(k.sent[1])) && /saved: /.test(wordsOf(k.sent[1])), "a plot shown and saved: not told that it isn't kept", wordsOf(k.sent[1]).slice(-400));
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
  mem.set("sb-open-model-openrouter", BASE + "/old");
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
  mem.set("sb-open-model-openrouter", BASE + "/failed");
  lists = -5; const f = await chat(o3, browserLoc(attached(197))).ask(`SAY ${shot(197)}`); lists = 0;
  ok(/It isn't known/.test(f.said) && f.turn.outcome === "completed" && o3.caps.sees === undefined, "…the catalogue can't be reached: the turn still runs, and it's asked again another time", f.said);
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
  ok(lists === count + 1 && late.some((x) => x.id === "s/eye") && stopped.t.openModel.caps.guess && other.t.openModel.caps.guess, "neither Stop nor the timeout cancels the list or changes either chat's capabilities later");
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
srv.close();
console.log(fails ? `${fails} of ${checks} failed` : `ok: pictures for the open models, ${checks} checks`);
process.exit(fails ? 1 : 0);
