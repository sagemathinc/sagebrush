// ci: web-runner order=616 runner=bun
// What an open model is told of the place it works in, and what it gets when a call or a reply goes wrong, on the raw
// requests to a stand-in for OpenRouter: the map (place-map.ts: whiteboards, the message board, memory, notebooks, where
// files go) and the memory and board tools, or, turned off for the chat, a word that they aren't open; search's own help;
// a notebook in the language its fences name; a write that says what's there now, so the next edit fits; an edit that
// lacks a field, or whose text isn't there, answered with the whole right call; a whiteboard that's there never changed,
// and said how to go on; room for a reply, with less when the key can't pay for it; an empty reply asked again by itself,
// once, said in the chat, and one cut off gone on with, no tool ever run twice.
//   bun web/agents/om/test-om-place.mjs
import { createServer } from "node:http";

const kept = new Map();
globalThis.localStorage ??= { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, String(v)), removeItem: (k) => void kept.delete(k), key: (i) => [...kept.keys()][i] ?? null, get length() { return kept.size; } };
globalThis.__sbRetryMs = 5;
const { openModels, setKey, toolRow, OM_TOOLS } = await import("./open-model.ts");
const { capsOf, ROOM_MAX } = await import("./core-backends.ts");
const { trimSession } = await import("./pi-harness.ts");
const { help, placeMap, BOARD_FORM, SPACE_FORM } = await import("./place-map.ts");
const { search } = await import("./py-tools.ts");
const { setIndexSource } = await import("./search.ts");
const { GLOBAL_INSTRUCTION, GLOBAL_TOOLS } = await import("../page/global-tools.ts");
const { linuxGrant } = await import("../page/linux-grant.ts");
const { apply } = await import("../../workspace/agent-chat/events.ts");

let fails = 0, n = 0;
const ok = (cond, msg, detail) => { n++; if (!cond) { fails++; console.log(`FAIL ${msg}  ${JSON.stringify(detail)?.slice(0, 1500)}`); } else console.log(`ok   ${msg}`); };
const enc = new TextEncoder(), dec = new TextDecoder();
const hex = async (b) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", b))].map((x) => x.toString(16).padStart(2, "0")).join("");

/** This browser's files. */
function browserLoc() {
  const f = new Map();
  let v = 0;
  const put = async (p, bytes) => { f.set(p, { bytes: bytes.slice(), v: ++v }); return { version: String(v), sha256: await hex(bytes) }; };
  return {
    files: f, text: (p) => (f.has(p) ? dec.decode(f.get(p).bytes) : null), id: "browser", label: "This browser", kind: "browser", caps: { history: true, restore: true }, place: { name: "browser" },
    writable: () => true, status: () => "online", onChange: () => () => {},
    async list(dir) { const pre = dir === "/" ? "/" : dir + "/"; return [...f].filter(([p]) => p.startsWith(pre) && !p.slice(pre.length).includes("/")).map(([p, x]) => ({ path: p, kind: "file", size: x.bytes.length, mtime: 1 })); },
    async read(p) { const x = f.get(p); if (!x) throw new Error("missing"); return { bytes: x.bytes.slice(), version: String(x.v), sha256: await hex(x.bytes) }; },
    async versions(ps) { return ps.map((p) => (f.has(p) ? { path: p, version: String(f.get(p).v) } : { path: p, missing: true })); },
    async writeIfUnchanged(p, bytes, base) { const x = f.get(p); if (!x) return { missing: true }; if ((await hex(x.bytes)) !== base) return { conflict: true, current: {} }; return { ok: true, ...(await put(p, bytes)) }; },
    async create(p, bytes) { if (f.has(p)) throw new Error("exists"); return { path: p, kind: "file", size: bytes.length, mtime: 1, ...(await put(p, bytes)) }; },
  };
}

// ---- the stand-in: each request answered by the next of `script` (its requests kept), as OpenRouter streams
const CATALOGUE = { data: [{ id: "maker/thinks", name: "Maker: Thinks", context_length: 1048576, top_provider: { max_completion_tokens: 131072 }, pricing: { prompt: "0.0000001", completion: "0.0000004" }, supported_parameters: ["tools", "reasoning"], reasoning: { mandatory: true, supported_efforts: ["max", "high", "low"], default_effort: "max" } }] };
const sse = (delta, finish = null, extra = {}) => `data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", model: "m", choices: [{ index: 0, delta, finish_reason: finish }], ...extra })}\n\n`;
const usage = { usage: { prompt_tokens: 10, completion_tokens: 5 } };
const says = (text, finish = "stop") => sse({ role: "assistant", content: text }) + sse({}, finish, usage);
let calls = 0;
const makes = (name, args, finish = "tool_calls") => sse({ role: "assistant", content: null, tool_calls: [{ index: 0, id: `c${++calls}`, type: "function", function: { name, arguments: typeof args === "string" ? args : JSON.stringify(args) } }] }) + sse({}, finish, usage);
let script = [], bodies = [], listed = 0;
const srv = createServer((req, res) => {
  let b = ""; req.on("data", (c) => (b += c));
  req.on("end", () => {
    if (req.url.endsWith("/models")) { listed++; res.writeHead(200, { "content-type": "application/json" }); return res.end(JSON.stringify(CATALOGUE)); }
    const j = JSON.parse(b); bodies.push(j);
    const next = script.shift() ?? says("nothing more"), a = typeof next === "function" ? next(j) : next;
    if (typeof a === "object") { res.writeHead(a.status, { "content-type": "application/json" }); return res.end(JSON.stringify(a.body)); }
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.end(a + "data: [DONE]\n\n");
  });
});
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
kept.set("sb-open-model-openrouter", `http://127.0.0.1:${srv.address().port}/api/v1`);
setKey("openrouter", "sk-or-v1-" + "0123456789abcdef".repeat(4), false);

const memTools = GLOBAL_TOOLS.map((t) => ({ name: t.name, args: t.inputSchema.properties, required: t.inputSchema.required, doc: t.description }));
/** A chat with the stand-in's model, and what the page would give it of the person's memory (`on`: not turned off). */
function chat({ on = true, model = {} } = {}) {
  const L = browserLoc(), t = { id: "c1", title: "A chat", applied_seq: 0, entries: [], artifacts: [], omFolder: "/Agents/A chat c1", openModel: { provider: "openrouter", model: "maker/thinks", name: "Thinks", tools: true, web: false, ...model } };
  const mem = { calls: [], given: [], forgot: 0, asked: [] };
  const om = openModels({ thread: () => t, save() {}, files: { locations: () => [L], person: () => "Pat" }, context: () => [], memory: {
    on: () => on, tools: () => memTools, instruction: () => ` ${GLOBAL_INSTRUCTION}`, call: async (c, name, args) => { mem.calls.push([c, name, args]); return { text: `Kept as fact-1 (${name})` }; },
    context: async (_c, m) => { mem.asked.push(m); return mem.asked.length === 1 ? "\n\n---\n[The person's own word: decimals, never fractions]" : ""; }, given: (_c, yes) => mem.given.push(yes), forget: () => { mem.forgot++; } } });
  let seq = 0, at = 0;
  return { L, t, mem, async say(text, ...answers) {
    script = answers; bodies = [];
    const id = `u${++at}`; t.entries.push({ kind: "user", id, text, mode: "sent", time: at });
    await om.turn(text, (d) => apply(t, { ...d, seq: ++seq, turn_id: `t${at}`, answers: id }), t.id).done;
    const turn = t.entries.findLast((e) => e.kind === "turn");
    return { turn, bodies: [...bodies], left: script.length, words: (turn?.parts ?? []).filter((p) => p.kind === "message").map((p) => p.text), rows: Object.values(turn?.tools ?? {}), results: bodies.at(-1)?.messages.filter((m) => m.role === "tool").map((m) => textOf(m.content)) ?? [] };
  } };
}
const textOf = (c) => (typeof c === "string" ? c : (c ?? []).map((x) => x.text ?? "").join(""));
const sysOf = (b) => textOf(b.messages[0].content);

// ---- what it's told, whole
{
  const c = chat(), r = await c.say("Hello", says("Hi."));
  const sys = sysOf(r.bodies[0]), names = r.bodies[0].tools.map((x) => x.function.name);
  ok(GLOBAL_TOOLS.length === 13 && GLOBAL_TOOLS.every((t) => names.includes(t.name) === (t.name !== "find_bookmark")) && OM_TOOLS.every((t) => names.includes(t.name)), "an open model has the memory and message board tools, with its own", names);
  ok(sys.includes(placeMap({ memory: true })) && sys.includes(GLOBAL_INSTRUCTION), "its instructions hold the map of the place, and the lines about memory and the board");
  for (const [what, re] of [["whiteboards", /Whiteboard[^\n]*\.board\.json with \{"format":"sagebrush-board"/], ["the message board", /"Post on the \(message\) board" is board_post/], ["memory", /"Remember that …" is memory_write/], ["Sage notebooks", /\{code-cell\} sage makes a Sage notebook/], ["LaTeX", /LaTeX \(\.tex\)/], ["3D spaces", /\.space\.json/], ["other agents", /Other agents: you can't list/], ["where files go", /Where files go: browser:\/ \(My files\)/]]) ok(re.test(sys), `…the map names ${what}`);
  ok(textOf(r.bodies[0].messages.at(-1).content).endsWith("[The person's own word: decimals, never fractions]") && c.mem.given.join() === "true", "the person's own decisions go with their message, as with Claude's and Codex's, and are said to have gone");
  // (their bookmarks and history: by the person's switch for this chat's model; else neither offered nor answered)
  const no = chat(), rn = await no.say("What did I bookmark?", makes("find_bookmark", { query: "zeta" }), says("I can't look there."));
  ok(!JSON.stringify(rn.bodies).includes('"name":"find_bookmark","description"') && no.mem.calls.length === 0, "find_bookmark isn't among an open model's tools, and a call of it reaches nothing", no.mem.calls);
  const yes = chat({ model: { marks: true } }), ry = await yes.say("What did I bookmark?", makes("find_bookmark", { query: "zeta" }), says("The zeta plot."));
  ok(ry.bodies[0].tools.some((x) => x.function.name === "find_bookmark") && yes.mem.calls[0]?.[1] === "find_bookmark", "…with the switch on, it has it", yes.mem.calls);
  const r2 = await c.say("And now?", says("Now."));
  ok(!textOf(r2.bodies[0].messages.at(-1).content).includes("decimals") && JSON.stringify(r2.bodies[0]).includes("decimals"), "…once: with the next message only what's new, the rest in what it was told before");
  const off = await chat({ on: false }).say("Hello", says("Hi."));
  ok(!off.bodies[0].tools.some((x) => /^(memory|board)_/.test(x.function.name)) && /Message board, memory, other agents: not open to you/.test(sysOf(off.bodies[0])) && !JSON.stringify(off.bodies[0]).includes("decimals"), "turned off for the chat: no such tool, nothing of it given, and it's told so");
  const train = chat({ model: { allowCollection: true } }), r3 = await train.say("Hello", says("Hi."));
  ok(!JSON.stringify(r3.bodies[0]).includes("decimals") && r3.bodies[0].tools.some((x) => x.function.name === "memory_search"), "a provider that may store or train on prompts: the notes don't go by themselves, the tools are there");
  ok(placeMap({ memory: true }).length < 3000 && placeMap({ memory: false }).length < placeMap({ memory: true }).length, "the map stays short (3,000 characters are about 700 tokens)", placeMap({ memory: true }).length);
  for (const f of [BOARD_FORM, SPACE_FORM]) { let v = null; try { v = JSON.parse(f); } catch {} ok(v?.nodes?.length > 0 && v.version === 1, `the smallest ${v?.format} is JSON as it stands`); }
}
// ---- the same for Claude and Codex in the browser
{
  const g = linuxGrant({ tools: GLOBAL_TOOLS, instruction: ` ${GLOBAL_INSTRUCTION}` });
  ok(g.instructions.startsWith(placeMap({ memory: true })) && g.instructions.length < 16384 && g.tools.some((t) => t.name === "search"), "Claude and Codex in the browser get the same map, and search", g.instructions.length);
  ok(linuxGrant().instructions.includes("not open to you in this chat"), "…without memory, its word that it isn't open");
}
// ---- a note kept and a post made: by the page's own calls, for this chat; their rows
{
  const c = chat(), r = await c.say("Remember that I like short answers, and post that the code is ready", makes("memory_write", { kind: "profile", description: "Likes short answers" }), makes("board_post", { title: "The code is ready", text: "Try it." }), says("Done."));
  ok(JSON.stringify(c.mem.calls) === JSON.stringify([["c1", "memory_write", { kind: "profile", description: "Likes short answers" }], ["c1", "board_post", { title: "The code is ready", text: "Try it." }]]), "memory_write and board_post reach the person's memory and board, as this chat's", c.mem.calls);
  ok(r.rows.map((x) => `${x.name}: ${x.summary}`).join("; ") === "Kept a note: Likes short answers; Posted on the message board: The code is ready" && r.results.every((x) => /^Kept as/.test(x)), "…and their rows say so", r.rows);
  ok(toolRow("memory_nothing", {}).name === "Invalid call", "a tool there isn't stays an invalid call");
}
// ---- search: the place's own help first
{
  setIndexSource(async (f) => (f === "docs-index.json" ? [{ name: "prime_pi", signature: "prime_pi(x)", summary: "The number of primes <= x.", doc: "", lang: "sage" }, { name: "post", signature: "post(x)", summary: "Send a request.", doc: "", lang: "sage" }] : []));
  for (const [q, re] of [["whiteboard", /^Whiteboards\. [\s\S]*\.board\.json/], ["post to the board", /^The message board\. [\s\S]*board_post/], ["post on the message board", /^The message board\./], ["how do I make a whiteboard", /^Whiteboards\./], ["board", /Whiteboards\.[\s\S]*The message board\./], ["remember something", /^Memory\. [\s\S]*memory_write/], ["sage notebook", /^Notebooks\. [\s\S]*\{code-cell\} sage/], ["3D space", /^3D spaces\. [\s\S]*\.space\.json/], ["latex paper", /^LaTeX documents\./], ["what other agents are there", /^Other agents\. [\s\S]*board_read/], ["undo a change, earlier version", /^Earlier versions\./], ["board_post", /^The message board\./]]) { const r = await search(q); ok(!r.isError && re.test(r.text), `search "${q}": the page about it`, r.text.slice(0, 200)); }
  const f = (await search("count primes")).text;
  ok(/^Functions for "count primes"[\s\S]*prime_pi/.test(f) && help("kernel of a matrix") === "" && help("factor a polynomial") === "" && help("probability density function") === "", "…and a function's words still find functions, no page in their way", f);
  ok(!/post\(x\)/.test((await search("post to the board")).text), "…nor a function that only shares a word with the page asked for");
  ok(/aren't open to you in this chat/.test((await search("message board", { memory: false })).text), "…where they're off for the chat, it says so");
}
// ---- a notebook in the language its fences name
const NB = "# Curves\n\n```{code-cell} sage\nplot(sin(x), (x, 0, 5))\n```\n\nThen:\n\n```{code-cell} sage\nE = EllipticCurve([0, 1])\n```\n";
const docOf = (L, p) => JSON.parse(L.text(p));
{
  const c = chat(), P = "browser:/curves.ipynb";
  let r = await c.say("make a sage notebook", makes("write", { path: P, content: NB }), says("Made."));
  ok(docOf(c.L, "/curves.ipynb").mode === "sage" && docOf(c.L, "/curves.ipynb").cells.length === 4, "sage fences make a Sage notebook", c.L.text("/curves.ipynb"));
  const made = r.results[0], rev = /revision (sha256:[0-9a-f]{16})/.exec(made)?.[1];
  ok(rev && /It is a Sage notebook\. Its cells/.test(made) && (made.match(/^\+\+\+ id=[\w-]+ \((Markdown|sage)\): /gm) ?? []).length === 4, "the write says the notebook's language, its cells by id, and its revision", made);
  // (with nothing read in between)
  r = await c.say("1 to 7", makes("edit", { path: P, old_string: "(x, 0, 5)", new_string: "(x, 0, 7)", expected_revision: rev }), says("Changed."));
  ok(/^Edited browser:\/curves\.ipynb: 1 change/.test(r.results.at(-1)) && /The cells you changed, as they are now:\n\+\+\+ id=[\w-]+\n\n```\{code-cell\} sage\nplot\(sin\(x\), \(x, 0, 7\)\)\n```\n/.test(r.results.at(-1)) && !/EllipticCurve/.test(r.results.at(-1)), "an edit on the revision the write gave: made, and the changed cell said as it is now", r.results.at(-1));
  const rev2 = /revision (sha256:[0-9a-f]{16})/.exec(r.results.at(-1))[1];
  // (the failures of an edit: each with the whole right call)
  const bad = async (args) => (await c.say("again", makes("edit", args), says("Hm."))).results.at(-1);
  const whole = (t) => { const m = /The whole call: edit (\{.*\})/.exec(t); try { return Object.keys(JSON.parse(m[1])).sort().join(); } catch { return ""; } }, ALL = "expected_revision,new_string,old_string,path";
  let e = await bad({ path: P, old_string: "(x, 0, 7)", new_string: "(x, 0, 8)" });
  ok(whole(e) === ALL && e.includes(rev2), "an edit without its revision: the whole call, with the revision this chat has seen", e);
  e = await bad({ path: P, expected_revision: rev2 });
  ok(/edit needs old_string and new_string too\. Nothing was done/.test(e) && whole(e) === ALL && e.includes(rev2), "an edit without its texts: which are missing, and the whole call", e);
  e = await bad({ path: P, old_string: "plot(sin(x), (x, 0, 5))", new_string: "x", expected_revision: rev2 });
  ok(/old_string isn't in/.test(e) && whole(e) === ALL && e.includes(rev2), "an edit of a text that isn't there: the whole call", e);
  e = await bad({ path: P, old_string: "```{code-cell} sage\nplot(sin(x), (x, 0, 7))\n```\n\nThen:", new_string: "x", expected_revision: rev2 });
  ok(/What is there, exactly:\n[\s\S]*plot\(sin\(x\), \(x, 0, 7\)\)\n```\n\n\+\+\+ id=/.test(e), "…whose first line is there: what stands around it now", e);
  e = await bad({ path: P, old_string: "(x, 0, 7)", new_string: "(x, 0, 8)", expected_revision: rev });
  ok(/changed since you read it/.test(e) && e.includes(`one you've seen (your own last change, or a later read): ${rev2}`), "an edit on the revision before its own last change: told the one since", e);
  ok(docOf(c.L, "/curves.ipynb").cells[1].code === "plot(sin(x), (x, 0, 7))", "…and nothing of those was written");
  r = await c.say("in python", makes("edit", { path: P, old_string: "{code-cell} sage", new_string: "{code-cell} python", replace_all: true, expected_revision: rev2 }), says("Done."));
  ok(docOf(c.L, "/curves.ipynb").mode === "python" && /It is a Python notebook/.test(r.results.at(-1)), "every fence's language changed: the notebook's is", r.results.at(-1));
  r = await c.say("mixed", makes("write", { path: "browser:/mixed.ipynb", content: NB.replace("sage", "python") }), says("Hm."));
  ok(/name 2 languages \(python, sage\)/.test(r.results.at(-1)) && c.L.text("/mixed.ipynb") === null, "fences of two languages: refused, with what to do, nothing written", r.results.at(-1));
}
// ---- a whiteboard: made; one that's there isn't changed, and it's said what to do instead
{
  const c = chat(), P = "browser:/fermat.board.json";
  let r = await c.say("draw a whiteboard", makes("write", { path: P, content: BOARD_FORM }), says("Drawn."));
  ok(/^Made browser:\/fermat\.board\.json/.test(r.results[0]) && c.L.text("/fermat.board.json") === BOARD_FORM, "a whiteboard is made with write");
  {
    const bad = await c.say("another", makes("write", { path: "browser:/bad.board.json", content: '{"nodes":[{"id":"a","text":"$a \\equiv b$"}]}' }), makes("write", { path: "browser:/bad.space.json", content: '{"title":"x"}' }), says("No."));
    ok(/isn't JSON .*a backslash of its LaTeX is written \\\\ in the file.*Nothing was written\. The form: \{"format":"sagebrush-board"/.test(bad.results.at(-2)) && /no list of nodes.*"sagebrush-space"/.test(bad.results.at(-1)) && !c.L.text("/bad.board.json"), "…one that isn't JSON, or a 3D space with no nodes: refused, with the form", bad.results);
  }
  const rev = /revision (sha256:[0-9a-f]{16})/.exec(r.results[0])[1];
  for (const [name, args] of [["edit", { path: P, old_string: "…", new_string: "x", expected_revision: rev }], ["write", { path: P, content: "{}", expected_revision: rev }]]) {
    r = await c.say("change its title", makes(name, args), says("Hm."));
    ok(/is a whiteboard, and it's there already: change it item by item\. Nothing was written\. whiteboard_read shows its items.*whiteboard_delete deletes/.test(r.results.at(-1)) && c.L.text("/fermat.board.json") === BOARD_FORM, `…${name} of one that's there: refused, with the tools that change it`, r.results.at(-1));
  }
  r = await c.say("change its title", makes("whiteboard_read", { path: P }), makes("whiteboard_change", { path: P, title: "Fermat" }), makes("whiteboard_add", { path: P, kind: "formula", text: "x^n + y^n = z^n" }), says("Done."));
  const now = JSON.parse(c.L.text("/fermat.board.json"));
  ok(now.title === "Fermat" && now.nodes.length === 3 && now.nodes[2].text === "$$x^n + y^n = z^n$$" && now.edges.length === 1, "…and by its own tools it's changed: its title, a formula more, the rest as it was", { now, r: r.results });
}
// ---- room for a reply
{
  ok(capsOf(CATALOGUE.data[0]).room === ROOM_MAX && capsOf({ context_length: 32768 }).room === 10922 && capsOf({ context_length: 200000, top_provider: { max_completion_tokens: 8192 } }).room === 8192, "a reply's room: as much as the model gives, 32,000 tokens at most, a third of a small context");
  const c = chat({ model: { caps: { json: "none", stop: false, reasoning: { effort: "low" }, maxTokens: 2048 } } }), r = await c.say("Hello", says("Hi."));
  ok(r.bodies[0].max_tokens === ROOM_MAX && c.t.openModel.caps.room === ROOM_MAX, "a chat whose model was chosen before: read again from the catalogue, its replies no longer cut at 2,048 tokens", { max: r.bodies[0].max_tokens, caps: c.t.openModel.caps });
  const before = listed; await c.say("Again", says("Hi."));
  ok(listed === before, "…once, not at every message");
  const poor = await chat().say("Hello", { status: 402, body: { error: { code: 402, message: "This request requires more credits, or fewer max_tokens. You requested up to 32000 tokens, but can only afford 5000." } } }, says("Hi."));
  ok(poor.bodies.length === 2 && poor.bodies[1].max_tokens === 5000 && poor.turn.outcome === "completed", "credits for less than that: asked again with what they pay for", poor.bodies.map((b) => b.max_tokens));
  const none = await chat().say("Hello", { status: 402, body: { error: { code: 402, message: "This request requires more credits, or fewer max_tokens. You requested up to 32000 tokens, but can only afford 3." } } });
  ok(none.bodies.length === 1 && none.turn.outcome === "error" && /out of credits/.test(JSON.stringify(none.turn)), "…and with next to none, the words for that", none.turn);
}
// ---- an empty reply, and one cut off
{
  const c = chat(), r = await c.say("make a file", makes("write", { path: "browser:/a.md", content: "one" }), says("", "length"), says("Made browser:/a.md."));
  ok(r.turn.outcome === "completed" && r.words.at(-1) === "Made browser:/a.md." && r.words.some((w) => /came empty, so it was asked again/.test(w)), "an empty reply in the middle: asked again by itself, said in a quiet line, and answered", r.words);
  ok(r.bodies.length === 3 && r.rows.length === 1 && c.L.files.get("/a.md").v === 1 && r.bodies[2].messages.filter((m) => m.role === "tool").length === 1, "…the tool that had run isn't run again: its result goes with the new request", r.rows);
  const two = await chat().say("Hello", says("", "length"), says("", "length"), says("never asked"));
  ok(two.bodies.length === 2 && two.left === 1 && /without an answer \(an empty reply, twice\)/.test(two.words.at(-1)), "…once: a second empty one ends the turn, and says so", two.words);
  const cut = await chat().say("Tell me", says("The answer is that the", "length"), says(" group is cyclic."));
  ok(cut.turn.outcome === "completed" && cut.words.join("") === "The answer is that the group is cyclic." && /cut off at its length limit/.test(textOf(cut.bodies[1].messages.at(-1).content)), "a reply cut off in a sentence: gone on with, and the person has all of it", cut.words);
  const d = chat(), half = await d.say("make a file", makes("write", '{"path": "browser:/b.md", "content": "one two', "length"), makes("write", { path: "browser:/b.md", content: "one two three" }), says("Made."));
  ok(d.L.text("/b.md") === "one two three" && d.L.files.get("/b.md").v === 1 && /output token limit/.test(half.results[0]), "a tool call cut off: never run half, made anew", half.results);
}
// ---- what a turn cost: what OpenRouter said it charged, request by request; else an estimate by its prices, kept with it
{
  const today = new Date().toISOString().slice(0, 10), charged = (cost, more = {}) => ({ usage: { prompt_tokens: 1000, completion_tokens: 100, prompt_tokens_details: { cached_tokens: 400 }, ...(cost === undefined ? {} : { cost }), ...more } });
  const call = (cost, more) => sse({ role: "assistant", content: null, tool_calls: [{ index: 0, id: `c${++calls}`, type: "function", function: { name: "ls", arguments: '{"path":"browser:/"}' } }] }) + sse({}, "tool_calls", charged(cost, more));
  const word = (cost, more) => sse({ role: "assistant", content: "Done." }) + sse({}, "stop", charged(cost, more));
  const said = await chat().say("Look", call(0.001), word(0.002, { is_byok: false })), m = said.turn.models;
  ok(m.length === 1 && m[0].cost_usd === 0.003 && m[0].est_usd === undefined && m[0].from === "openrouter", "what OpenRouter says it charged is the turn's cost, though it doesn't say whose key it was", m);
  const own = await chat().say("Look", word(0.001, { is_byok: true, cost_details: { upstream_inference_cost: 0.02 } }));
  ok(own.turn.models[0].cost_usd === 0.021, "…on a provider's key of the person's own: that provider's part too", own.turn.models);
  const free = await chat().say("Look", word(0));
  ok(free.turn.models[0].cost_usd === 0, "…nothing charged: 0, never an estimate", free.turn.models);
  const c = chat(), none = await c.say("Look", call(0.001), word());
  // (2 times 600 new at $0.10, 400 from the cache (no price of its own: as new) and 100 out at $0.40 a million)
  ok(none.turn.models[0].cost_usd === undefined && none.turn.models[0].est_usd === 0.00028 && none.turn.models[0].prices === today, "one request it says nothing of: the whole turn an estimate, with the day of the prices, never half a sum", none.turn.models);
  ok(c.t.openModel.price?.in === 0.1 && c.t.openModel.price.out === 0.4, "…by the list its picker shows, read for a model chosen before it was kept", c.t.openModel.price);
  ok(!/sk-or|Look/.test(JSON.stringify([none.turn.models, kept.get("sb-open-model-prices-v1")])) && JSON.parse(kept.get("sb-open-model-prices-v1")).of["maker/thinks"][0] === 0.1, "no key and no words in what's kept of it");
}
// ---- thinking levels: those OpenRouter's list says a model has, read at each message, kept with the turn; its thinking
//      shown, and sent back as it came with the results of the calls it was for
{
  const of = (reasoning, sp = ["reasoning", "tools"]) => capsOf({ supported_parameters: sp, reasoning }).levels;
  ok(JSON.stringify([of({ mandatory: true, supported_efforts: ["max", "high", "low"] }), of({ mandatory: false, supported_efforts: ["high", "medium"] }), of({ mandatory: false, supported_efforts: null }).of, of({ mandatory: false })])
    === JSON.stringify([{ of: ["low", "high", "max"], usual: "low" }, { of: ["none", "medium", "high"], usual: "none" }, ["none", "minimal", "low", "medium", "high", "xhigh", "max"], { of: ["none", "on"], usual: "none" }]), "a model's levels, least first, with off unless it always thinks; one with no efforts: off or on");
  ok([of({ mandatory: true }), of({ mandatory: true, supported_efforts: ["high"] }), of(null), of({ supported_efforts: ["low", "high"] }, ["tools"])].every((x) => x === null), "one with no choice, or that doesn't think: none");
  const c = chat(), info = async (text, ...a) => { const r = await c.say(text, ...a); return { ...r, sent: r.bodies.map((b) => [b.reasoning, b.max_tokens]), said: [r.turn.info?.effort, r.turn.models?.[0]?.effort] }; };
  const first = await info("Hello", says("Hi."));
  ok(JSON.stringify(first.sent) === '[[{"effort":"low"},32000]]' && first.said.join() === "low,low", "none chosen: the least, said with the turn and with what it used", [first.sent, first.said]);
  c.t.openModel.effort = "max";
  const det = [{ type: "reasoning.text", text: "Look at the ", id: "r1", format: "maker-v1", index: 0 }, { type: "reasoning.text", text: "files first.", id: "r1", format: "maker-v1", index: 0 }, { type: "reasoning.encrypted", data: "b64==", id: "r2", format: "maker-v1", index: 1 }];
  const think = det.map((d) => sse({ role: "assistant", content: "", reasoning: d.text ?? null, reasoning_details: [d] })).join("");
  const next = await info("What's here?", think + makes("ls", { path: "browser:/" }), says("Nothing."));
  ok(JSON.stringify(next.sent) === '[[{"effort":"max"},64000],[{"effort":"max"},64000]]' && next.said.join() === "max,max", "another chosen: from the next message on, in all its requests, with room for it", [next.sent, next.said]);
  ok(next.turn.parts[0]?.kind === "thinking" && next.turn.parts[0].text === "Look at the files first.", "its thinking is shown in the turn, before what it did", next.turn.parts);
  const back = next.bodies[1].messages.findLast((m) => m.role === "assistant");
  ok((back.reasoning_details ?? []).filter((d) => d.type === "reasoning.text").map((d) => d.text).join("") === "Look at the files first." && back.reasoning_details.some((d) => d.type === "reasoning.encrypted" && d.data === "b64==") && back.tool_calls?.length === 1, "…and goes back with its call's result, as it came", back);
  c.t.openModel.effort = "medium";
  ok(JSON.stringify((await info("Again", says("Yes."))).sent) === '[[{"effort":"low"},32000]]', "a level the model hasn't: its usual one");
  const off = await chat({ model: { effort: "high", caps: capsOf({ context_length: 200000, supported_parameters: ["tools"] }) } }).say("Hello", says("Hi."));
  ok(!("reasoning" in off.bodies[0]) && off.turn.info?.effort === undefined && off.turn.models[0].effort === undefined, "a model that has none: nothing sent, nothing said", off.turn.info);
  const long = [{ role: "user", content: "a" }, { role: "assistant", content: [{ type: "thinking", thinking: "x".repeat(70_000) }, { type: "text", text: "yes" }] }], kept2 = trimSession(long);
  ok(kept2.length === 2 && kept2[1].content.length === 1 && kept2[1].content[0].text === "yes" && trimSession(long.slice(0, 1)).length === 1, "a long thinking isn't kept in place of the conversation", kept2.length);
}
srv.close();
console.log(fails ? `${fails} of ${n} failed` : `ok: what an open model is told, ${n} checks`);
process.exit(fails ? 1 : 0);
