// ci: web-runner order=372 runner=bun
// The agents chat's turn view and reducer (web/workspace/agent-chat/view.ts, events.ts): what turn events carry into
// the thread is checked as it's applied (states and kinds from their sets, an artifact's language a short name, counts
// numbers), and the view escapes and checks again what it draws, for a thread kept from before (localStorage).
//   bun web/workspace/agent-chat/test-view.mjs
const fakeEl = (tagName) => { const e = { tagName, className: "", innerHTML: "", children: [], append: (...x) => void e.children.push(...x), querySelectorAll: () => [], querySelector: () => null }; return e; };
globalThis.document = { createElement: fakeEl };
const { apply, newThread, errorLine, codeLine, dropWithheldInputs, withoutWithheld, TOOL_INPUT_MAX } = await import("./events.ts");
const { turnNode, userNode, toolHtml, artifactLabel, liveWords, prepHtml, keepDetails, forgetDetails } = await import("./view.ts");
const { modelWords } = await import("./use-box.ts");

const results = [];
const check = (ok, what, detail) => { results.push([!!ok, what]); if (!ok) console.log("FAIL", what, JSON.stringify(detail)?.slice(0, 500)); };
const hooks = { answer() {}, openArtifact() {}, md: (s) => s.replace(/</g, "&lt;") };
const HOSTILE = '"><img src=x onerror=alert(1)>';
const bad = (html) => /<img|onerror|<script/i.test(html);

// ---- through apply, as the page receives them
const t = newThread("t1", "T");
let seq = 0;
const ev = (e) => apply(t, { seq: ++seq, turn_id: "u1", ...e }, 1000);
ev({ type: "turn_started" });
ev({ type: "artifact", id: "a1", kind: "code", title: "x.py", lang: HOSTILE, body: "1" });
ev({ type: "artifact", id: "a2", kind: "code", title: "y.py", lang: "python", body: "2" });
ev({ type: "artifact", id: "a3", kind: HOSTILE, title: "z", body: "3" });
ev({ type: "tool_call_started", call: "c1", tool: "terminal", name: "sh", summary: "ls" });
ev({ type: "tool_call_finished", call: "c1", status: HOSTILE, duration_ms: "9" });
ev({ type: "tool_call_started", call: "c2", tool: "constructor", name: "n", summary: "s" });
ev({ type: "tool_call_finished", call: "c2", status: "ok", duration_ms: 12 });
ev({ type: "attention", id: "q1", kind: "approval", state: HOSTILE, title: "T" });
ev({ type: "attention", id: "q2", kind: "approval", state: "open", title: "Allow?" });
ev({ type: "turn_usage", usage: { output_tokens: HOSTILE } });
ev({ type: "turn_finished", outcome: HOSTILE });
const turn = t.entries.find((e) => e.kind === "turn");
check(t.artifacts.length === 2 && t.artifacts[0].lang === undefined && t.artifacts[1].lang === "python", "apply: an artifact's language kept only as a short name; an unknown kind left out", t.artifacts);
check(turn.tools.c1.status === "unknown" && turn.tools.c1.duration_ms === undefined && turn.tools.c2.status === "ok" && turn.tools.c2.duration_ms === 12, "apply: a tool's status from its set (else unknown), its duration a number", turn.tools);
check(!turn.attention.q1 && turn.attention.q2?.state === "open" && turn.parts.filter((p) => p.kind === "attention").length === 1, "apply: a prompt with a state outside its set left out", turn.attention);
check(turn.usage === undefined && turn.outcome === "error" && turn.state === "error", "apply: usage with a count that isn't a number left out; an unknown outcome is an error", { usage: turn.usage, outcome: turn.outcome });
const html = turnNode(t, turn, hooks).innerHTML;
check(!bad(html) && /class="tool unknown"/.test(html) && /<span class="ti">•<\/span>sh|<span class="ti">•<\/span>n/.test(html), "the turn drawn: nothing hostile, the tool's class from its set, an unknown tool's icon the default", html.slice(0, 600));
check(/Code · python/.test(artifactLabel(t.artifacts[1])) && artifactLabel(t.artifacts[0]) === "Code", "the card's label: the language when it's a name, none otherwise", [artifactLabel(t.artifacts[0]), artifactLabel(t.artifacts[1])]);

// ---- a thread kept from before (localStorage), never through apply: the view checks and escapes on its own
const kept = { kind: "code", id: "k", title: "k", lang: HOSTILE, body: "" };
check(artifactLabel({ kind: "code", title: "a.txt", path: "/a.txt" }) === "Text" && artifactLabel({ kind: "code", title: "a.txt.py", path: "/a.txt.py" }) === "Code", "a plain text file's card says Text");
// ---- a picture an agent drew
{
  const pic = (o = {}, ev = {}, over = false) => { const th = newThread("c", "x"); let q = 0; const add = (e) => apply(th, { seq: ++q, turn_id: "t", ...e }, 1); add({ type: "turn_started" }); add({ type: "tool_call_started", call: "s", tool: "Ran command", name: "Ran command", summary: "ls" }); add({ type: "tool_call_finished", call: "s", status: "ok", duration_ms: 1, summary: "ls" }); add({ type: "tool_call_started", call: "d", tool: "Drew a picture", name: "Drew a picture", summary: "" }); if (ev) add({ type: "tool_call_finished", call: "d", status: "ok", duration_ms: 1, summary: `a "cat" <b>`, picture: { path: "Attachments/x.png", w: 300, h: 200 }, ...ev }); if (over) add({ type: "turn_finished", outcome: "completed" }); return turnNode(th, th.entries[0], { answer() {}, openArtifact() {}, md: (x) => x, next: true, picture: () => null, ...o }); };
  const html = (...a) => pic(...a).innerHTML, at = html({ picture: (p) => ({ url: `blob:${p}` }) });
  check(/data-picture="Attachments\/x\.png"[^>]*--w:300;--h:200[^>]*><img src="blob:Attachments\/x\.png" alt="a &quot;cat&quot; &lt;b[&>]/.test(at) && /2 steps/.test(at), "a picture it drew: shown after its steps, with what it's of", at.slice(0, 600));
  check(/data-picture=[^>]*--w:300;--h:200[^>]*><span/.test(html()) && !/<img/.test(html()), "...in a box of its size while it isn't at hand");
  check(!/data-picture/.test(html({ picture: undefined })), "...and none where pictures aren't shown");
  check(/Drawing a picture/.test(html({}, null)) && !/data-picture/.test(html({}, null)), "while it draws: its step says so");
  const no = html({}, { status: "error", summary: "not drawn", picture: undefined }, true);
  check(!/steps/.test(no) && /Picture <code>not drawn/.test(no) && !/Drew/.test(no), "not drawn: its step stands by itself and says why", no.slice(0, 600));
  for (const p of [{ path: "Attachments/x.png", w: 0, h: 5 }, { path: "Attachments/x.png", w: 9000, h: 5 }, { path: "Attachments/x.png", w: '1;"><script>', h: 5 }, { path: 5, w: 5, h: 5 }, { w: 5, h: 5 }, "x", null]) check(!/data-picture|script/.test(html({}, { picture: p })), "a picture that isn't one as it should be: none", JSON.stringify(p));
}
check(!bad(artifactLabel(kept)) && artifactLabel(kept) === "Code", "a kept artifact with a hostile language: its label shows none (as text, never markup)", artifactLabel(kept));
check(!bad(artifactLabel({ ...kept, lang: "<b>x" })) && artifactLabel({ ...kept, lang: "c++" }) === "Code · c++", "…a language with markup characters isn't a name; c++ is", [artifactLabel({ ...kept, lang: "<b>x" }), artifactLabel({ ...kept, lang: "c++" })]);
const tool = toolHtml({ call: "x", tool: "terminal", name: "sh", summary: "ls", status: HOSTILE, output: "" });
check(!bad(tool) && /^<details class="tool other"/.test(tool), "a kept tool with a hostile status: its class is other", tool.slice(0, 200));
const keptTurn = { kind: "turn", turn_id: "k", state: "completed", outcome: "completed", parts: [{ kind: "attention", id: "a" }], tools: {}, attention: { a: { id: "a", kind: "approval", state: HOSTILE, title: "t" } }, started: 0, finished: 1, usage: { output_tokens: HOSTILE } };
const kh = turnNode({ ...newThread("k", "k"), entries: [keptTurn] }, keptTurn, hooks).innerHTML;
check(!bad(kh) && /class="attention other"/.test(kh) && /0 tokens/.test(kh), "a kept prompt with a hostile state, usage not a number: class other, 0 tokens", kh.slice(0, 400));
const u = userNode({ kind: "user", id: "u", mode: HOSTILE, text: "hi" }, hooks.md);
check(u.className === "user other", "a kept message with a hostile mode: class other", u.className);
// (a steer's line: what the agent said became of it; a hostile receipt or reason is never written into the page)
{
  {
    // (what the page told the agent with a message: shown under it, folded, as text)
    const told = userNode({ kind: "user", id: "c", mode: "sent", text: "what changed?", context: "[Sagebrush: <b>task</b> merged]" }, hooks.md);
    const html = told.innerHTML;
    const delivered = { kind: "user", id: "s", mode: "steer", text: "go", receipt: "delivered", context: "[<updates>]" };
    const inline = turnNode({ ...t, entries: [delivered] }, { ...turn, parts: [{ kind: "steer", id: "s" }] }, hooks).innerHTML;
    check(inline.includes("inline-steer") && inline.includes("<pre>[&lt;updates&gt;]</pre>"), "delivered steer keeps its disclosure inside the turn", inline);
    const wake = { kind: "user", id: "w", mode: "note", marker: "woken", text: "Came in while it worked: <disk>" };
    const mark = turnNode({ ...t, entries: [wake] }, { ...turn, parts: [{ kind: "steer", id: "w" }] }, hooks).innerHTML;
    check(mark.includes('class="marker" role="separator"') && mark.includes("<span>Came in while it worked: &lt;disk&gt;</span>") && !mark.includes("inline-steer"), "a wake inside a turn is a separator with plain text", mark);
    const other = { ...delivered, theirs: true };
    const steered = turnNode({ ...t, entries: [other] }, { ...turn, parts: [{ kind: "steer", id: "s" }] }, hooks).innerHTML;
    check(userNode({ ...other, mode: "sent" }, hooks.md).innerHTML.includes("Someone else") && steered.includes("Someone else") && !inline.includes("Someone else"), "someone else's words are marked in ordinary messages and inside turns", steered);
    const busy = userNode({ kind: "user", id: "r", mode: "steer", text: "go", receipt: "rejected", receipt_reason: "busy", context: "[updates]" }, hooks.md).innerHTML;
    check(busy.includes("Task updates weren’t sent to the agent") && !busy.includes("also told") && busy.includes("<pre>[updates]</pre>"), "busy steer disclosure says the updates were not sent", busy);
    check(/<details class="told" data-k="told:c"><summary>Sagebrush also told the agent: task updates \(from the task agents' work\)<\/summary><pre>\[Sagebrush: &lt;b&gt;task&lt;\/b&gt; merged\]<\/pre><\/details>/.test(html) && !/<details[^>]* open/.test(html), "a message with a preface: shown folded under it, as text (its markup escaped)", html);
    check(!/details class="told"/.test(userNode({ kind: "user", id: "d", mode: "sent", text: "hi" }, hooks.md).innerHTML), "a message without one: nothing extra");
  }
  const tag = (e) => userNode({ kind: "user", id: "s", mode: "steer", text: "go", ...e }, hooks.md).innerHTML.match(/<div class="tag">(.*?)<\/div>/)?.[1];
  check(tag({}) === "Steering: the agent reads it at its next step", "a steer, no receipt yet: steering", tag({}));
  check(tag({ receipt: "delivered" }) === "Delivered to the running turn", "delivered", tag({ receipt: "delivered" }));
  check(tag({ receipt: "queued", receipt_reason: "ended" }) === "Queued, runs next: the turn ended first", "queued, the turn ended first");
  check(tag({ receipt: "queued", receipt_reason: "no_steer" }) === "Queued until this turn ends: this agent can't take guidance mid-turn" && tag({ receipt: "queued", receipt_reason: "codex" }) === "Queued until this turn ends: this agent can't take guidance mid-turn", "queued by an agent that can't take guidance mid-turn (no_steer, or codex from older agents): said so, naming no vendor");
  check(tag({ receipt: "queued", receipt_reason: "not_steerable" }) === "Queued until this turn ends: this turn can't take guidance", "queued by a turn that refuses guidance (a review or a compaction): said so");
  check(tag({ receipt: "queued", receipt_reason: HOSTILE }) === "Queued, runs next" && tag({ receipt: HOSTILE }) === "Steering: the agent reads it at its next step", "a hostile receipt or reason: fixed words only");
  check(userNode({ kind: "user", id: "s", mode: "steer", text: "go" }, hooks.md).className === "user steer", "class steer");
  check(tag({ mode: "sent", receipt: "rejected", receipt_reason: "busy" }) === "Not delivered: the agent had too many messages waiting" && tag({ mode: "sent", receipt: "rejected" }) === "Not delivered: the agent didn't take it" && tag({ mode: "sent" }) === undefined, "a message refused before its turn: said so under it", tag({ mode: "sent", receipt: "rejected" }));
  {
    // (a message only the person may send again: said, with Send where the page can)
    const e = { kind: "user", id: "u", mode: "queued", unsent: true, text: "go" };
    let sent = 0, removed = 0;
    const all = (n, tag) => [...(n.tagName === tag ? [n] : []), ...n.children.flatMap((c) => all(c, tag))];
    const node = userNode(e, hooks.md, { send: () => sent++, remove: () => removed++ }), find = (n, tag) => (n.tagName === tag ? n : n.children.map((c) => find(c, tag)).find(Boolean));
    const buttons = all(node, "button");
    for (const b of buttons) b.onclick();
    check(/Not sent/.test(node.innerHTML) && !/Queued/.test(node.innerHTML) && buttons.map((b) => b.textContent).join() === "Send,Remove" && sent === 1 && removed === 1 && !find(userNode(e, hooks.md), "button"), "an unsent message says so, with Send and Remove where the page can", node.innerHTML);
    // (one that waits for an agent not connected here: for whom, and whom Send would give it to)
    const waits = userNode({ ...e, unsent: undefined }, hooks.md, { waitsFor: "Claude", to: "<b>Other", send() {}, remove() {} });
    check(/Queued for Claude/.test(waits.innerHTML) && all(waits, "button").map((b) => b.textContent).join() === "Send to <b>Other,Remove" && !/<b>/.test(userNode({ ...e, unsent: undefined }, hooks.md, { waitsFor: "<b>x" }).innerHTML), "a message waiting for another agent says for which, and whom Send would give it to", waits.innerHTML);
    check(/Queued: sent when/.test(userNode({ ...e, unsent: undefined }, hooks.md).innerHTML), "one waiting for this agent's turn to end, as before");
    const why = (w) => userNode({ ...e, unsent_why: w }, hooks.md).innerHTML;
    check(/Not sent: the turn ended before the agent had it/.test(why("turn")), "one for a turn that ended before its agent was given it says so", why("turn"));
    const way = userNode({ ...e, unsent: undefined, steers: true }, hooks.md).innerHTML, gone = (w, u = true) => userNode({ ...e, unsent: u, unsent_why: w }, hooks.md, { gone: "Claude" }).innerHTML;
    check(/Steering: the agent reads it at its next step/.test(way) && !/Delivered|Queued/.test(way), "one on its way into the running turn: not said to be delivered", way);
    check(/Queued: Claude can't be used here now/.test(gone("page")) && /Not sent: the turn ended/.test(gone("turn")) && /can't say whether/.test(gone(undefined)), "where its agent can't be used now, one that waited as the page was closed says that; one that may have gone, or didn't get into its turn, still says so", gone("page"));
    check(/started again/.test(why("run")), "one written for the agent's earlier run says so", why("run"));
    check(/can't say whether/.test(node.innerHTML) && /limit/.test(why("over")) && /waiting/.test(why("full")) && /disconnected/.test(why("disconnected")) && !["over", "full", "disconnected"].some((w) => /can't say whether/.test(why(w))) && /can't say whether/.test(why("<b>")), "and why, where it couldn't go", why("over"));
  }
  check(tag({ receipt: "rejected" }) === "Not delivered: the agent dropped it when the turn ended", "rejected: fixed words", tag({ receipt: "rejected" }));
  check(tag({ receipt: "rejected", receipt_reason: "busy" }) === "Not delivered: the agent had too many messages waiting" && tag({ receipt: "rejected", receipt_reason: HOSTILE }) === "Not delivered: the agent dropped it when the turn ended", "rejected (busy), and a hostile reason: fixed words only");
  check(tag({ settled: true }) === "Sent during the turn" && tag({ receipt: "steering", settled: true }) === "Sent during the turn", "settled without a final receipt: Sent during the turn");
  check(tag({ receipt: "delivered", settled: true }) === "Delivered to the running turn" && tag({ receipt: "queued", settled: true }).startsWith("Queued"), "settled never hides a receipt that says what became of it");
}

// ---- an agent's ids are keys, never a prototype's (the hardening review's E932-1): "__proto__" and "constructor" as a tool's call
// and a prompt's id, in a turn made here and in one kept from before (an ordinary object, as JSON.parse makes it)
{
  const p = newThread("p", "P");
  let n = 0;
  const pe = (e) => apply(p, { seq: ++n, turn_id: "v1", ...e }, 1000);
  pe({ type: "turn_started" });
  for (const id of ["__proto__", "constructor"]) {
    pe({ type: "tool_call_started", call: id, tool: "terminal", name: "sh", summary: id });
    pe({ type: "attention", id, kind: "approval", state: "open", title: "Q " + id });
  }
  pe({ type: "tool_output", call: "toString", text: "x" });
  pe({ type: "turn_finished", outcome: "completed" });
  const pt = p.entries.find((e) => e.kind === "turn");
  const tools = Object.values(pt.tools), atts = Object.values(pt.attention);
  check(Object.getPrototypeOf(pt.tools) === null && Object.getPrototypeOf(pt.attention) === null && tools.length === 2 && atts.length === 2 && tools.every((x) => x.status === "unknown") && pt.parts.filter((x) => x.kind === "attention").length === 2 && Object.getPrototypeOf({}) === Object.prototype && !("summary" in Object.prototype),
    "ids __proto__ and constructor: ordinary entries (each tool ended unknown with the turn, each prompt a part); no prototype changed; an unknown call's output dropped", { tools, atts: atts.map((x) => x.id) });
  const ph = turnNode(p, pt, hooks).innerHTML;
  check((ph.match(/<details class="tool/g) ?? []).length === 2 && (ph.match(/data-attention=/g) ?? []).length === 2, "…both drawn, tools and prompts", ph.slice(0, 300));
  // (a kept turn: JSON's ordinary objects; an own "__proto__" key is data, and a part naming an id with no entry draws nothing)
  const keptP = JSON.parse('{"kind":"turn","turn_id":"w","state":"completed","outcome":"completed","parts":[{"kind":"tool","call":"__proto__"},{"kind":"tool","call":"toString"},{"kind":"attention","id":"constructor"}],"tools":{"__proto__":{"call":"__proto__","tool":"terminal","name":"sh","summary":"s","status":"ok","output":""}},"attention":{},"started":0}');
  const kph = turnNode({ ...newThread("w", "w"), entries: [keptP] }, keptP, hooks).innerHTML;
  check((kph.match(/<details class="tool/g) ?? []).length === 1 && !/data-attention=/.test(kph), "a kept turn: its own __proto__ tool drawn; an inherited toString or constructor never", kph.slice(0, 300));
}
// (a running turn kept across a reload (JSON: ordinary objects) whose events go on: __proto__ is still an own entry,
//  never the record's prototype)
{
  const r = newThread("r", "R");
  let n = 0;
  const re = (th, e) => apply(th, { seq: ++n, turn_id: "y1", ...e }, 1000);
  re(r, { type: "turn_started" });
  const back = JSON.parse(JSON.stringify(r));
  re(back, { type: "tool_call_started", call: "__proto__", tool: "terminal", name: "sh", summary: "s" });
  re(back, { type: "attention", id: "__proto__", kind: "approval", state: "open", title: "Q" });
  const bt = back.entries.find((e) => e.kind === "turn");
  check(Object.getPrototypeOf(bt.tools) === Object.prototype && Object.getPrototypeOf(bt.attention) === Object.prototype && Object.hasOwn(bt.tools, "__proto__") && Object.hasOwn(bt.attention, "__proto__"),
    "a turn kept across a reload, its events going on: __proto__ is an own entry, the records' prototypes unchanged", { tools: Object.keys(bt.tools), att: Object.keys(bt.attention) });
}
// (the test review's P6, P7 on #932 r2: in a kept turn, inherited names are never entries: a prompt "constructor" becomes a part
//  and is drawn; tool_output for calls "constructor" and "toString" that never started adds nothing and writes nowhere)
{
  const k = newThread("k6", "K");
  let n = 0;
  const ke = (th, e) => apply(th, { seq: ++n, turn_id: "z1", ...e }, 1000);
  ke(k, { type: "turn_started" });
  const kb = JSON.parse(JSON.stringify(k));
  ke(kb, { type: "attention", id: "constructor", kind: "approval", state: "open", title: "Q ctor" });
  ke(kb, { type: "tool_output", call: "constructor", text: "x" });
  ke(kb, { type: "tool_output", call: "toString", text: "y" });
  const kt = kb.entries.find((e) => e.kind === "turn");
  const kh = turnNode(kb, kt, hooks).innerHTML;
  check(kt.parts.some((x) => x.kind === "attention" && x.id === "constructor") && /data-attention="constructor"/.test(kh), "a kept turn: a prompt with id constructor becomes a part and is drawn", kt.parts);
  check(Object.keys(kt.tools).length === 0 && Object.output === undefined && Function.prototype.output === undefined && Object.prototype.output === undefined, "a kept turn: tool_output for calls constructor and toString that never started adds nothing, and writes onto no prototype", Object.keys(kt.tools));
}
// ---- usage and durations: finite, not negative, numbers (the hardening review's E932-2), as applied and again where drawn
{
  const q = newThread("q", "Q");
  let n = 0;
  const qe = (e) => apply(q, { seq: ++n, turn_id: "w1", ...e }, 1000);
  qe({ type: "turn_started" });
  qe({ type: "turn_usage", usage: { output_tokens: 5, input_tokens: HOSTILE, extra: HOSTILE } });
  const qt = q.entries.find((e) => e.kind === "turn");
  check(JSON.stringify(qt.usage) === '{"input_tokens":0,"output_tokens":5}', "usage: a fresh object of the two counts, a bad one 0, nothing else kept", qt.usage);
  for (const v of [-1, Infinity, NaN, "7"]) {
    qe({ type: "turn_usage", usage: { output_tokens: v, input_tokens: 1 } });
  }
  check(qt.usage.output_tokens === 5, "…an output count that is negative, infinite, NaN or text changes nothing", qt.usage);
  const draw = (usage, dur) => {
    const k = { kind: "turn", turn_id: "z", state: "completed", outcome: "completed", parts: [{ kind: "tool", call: "c" }], tools: { c: { call: "c", tool: "terminal", name: "sh", summary: "s", status: "error", output: "", duration_ms: dur } }, attention: {}, usage, started: 0, finished: 0 };
    return turnNode({ ...newThread("z", "z"), entries: [k] }, k, hooks).innerHTML;
  };
  const shown = [["12", "9"], [-3, -5], [Infinity, Infinity], [1e400, NaN]].map(([u, d]) => draw({ output_tokens: u }, d));
  check(shown.every((x) => /0 tokens/.test(x) && !/ s<|NaN|Infinity|-/.test(x.replace(/data-[a-z-]+/g, ""))), "a kept turn's usage and a tool's duration that aren't finite, non-negative numbers: 0 tokens, no duration", shown.map((x) => x.slice(-120)));
  check(/12 tokens/.test(draw({ output_tokens: 12 }, 1500)) && /1\.5 s/.test(draw({ output_tokens: 12 }, 1500)), "…and good ones shown", draw({ output_tokens: 12 }, 1500).slice(-200));
}

// ---- the test review's rows on #932: a hostile name with no spaces, the 32-character bound, negative and non-finite numbers
// from the wire (JSON's 1e400 is Infinity), and a tool finished "running"
{
  const g = newThread("g", "G");
  let n = 0;
  const ge = (e) => apply(g, { seq: ++n, turn_id: "x1", ...e }, 1000);
  ge({ type: "turn_started" });
  const L32 = "a".repeat(32), L33 = "a".repeat(33);
  ge({ type: "artifact", id: "s1", kind: "code", title: "s", lang: '"><svg/onload=alert(1)>', body: "" });
  ge({ type: "artifact", id: "s2", kind: "code", title: "s", lang: L33, body: "" });
  ge({ type: "artifact", id: "s3", kind: "code", title: "s", lang: L32, body: "" });
  check(g.artifacts[0].lang === undefined && g.artifacts[1].lang === undefined && g.artifacts[2].lang === L32, "a language with no spaces but markup characters is dropped; 33 characters dropped, 32 kept", g.artifacts.map((a) => a.lang));
  const wire = JSON.parse('[{"d":-5},{"d":1e400},{"u":-1},{"u":1e400}]');
  ge({ type: "tool_call_started", call: "d1", tool: "terminal", name: "sh", summary: "s" });
  ge({ type: "tool_call_finished", call: "d1", status: "ok", duration_ms: wire[0].d });
  ge({ type: "tool_call_started", call: "d2", tool: "terminal", name: "sh", summary: "s" });
  ge({ type: "tool_call_finished", call: "d2", status: "ok", duration_ms: wire[1].d });
  ge({ type: "tool_call_started", call: "r1", tool: "terminal", name: "sh", summary: "s" });
  ge({ type: "tool_call_finished", call: "r1", status: "running" });
  ge({ type: "turn_usage", usage: { output_tokens: wire[2].u } });
  ge({ type: "turn_usage", usage: { output_tokens: wire[3].u } });
  const gt = g.entries.find((e) => e.kind === "turn");
  check(gt.tools.d1.duration_ms === undefined && gt.tools.d2.duration_ms === undefined, "durations -5 and 1e400 (Infinity, from JSON) are left out", [gt.tools.d1.duration_ms, gt.tools.d2.duration_ms]);
  check(gt.usage === undefined, "output counts -1 and 1e400 (from JSON): the usage is left out", gt.usage);
  check(gt.tools.r1.status === "unknown", "a tool finished with status running is unknown, not left spinning", gt.tools.r1.status);
  ge({ type: "turn_finished", outcome: "completed" });
  const gh = turnNode(g, gt, hooks).innerHTML;
  check(!/-0\.0 s|-5\.0 s|Infinity|NaN/.test(gh) && !bad(gh), "…and none of them is drawn (no -0.0 s, no Infinity s)", gh.slice(0, 300));
}

// ---- W3: turn_info, the model and thinking level under the agent's name: only as reported, each field as last said,
// nothing before the first, nothing from another turn, every value checked again and escaped
{
  const th = newThread("ti", "T");
  let n = 0;
  const te = (turn_id, e) => apply(th, { seq: ++n, turn_id, ...e }, 1000);
  te("i1", { type: "turn_started" });
  const info = (id) => { const d = turnNode(th, th.entries.find((e) => e.kind === "turn" && e.turn_id === id), hooks).innerHTML; return /<div class="who-info">([^<]*)<\/div>/.exec(d)?.[1] ?? null; };
  check(info("i1") === null, "W3: nothing shown before the first turn_info");
  te("i1", { type: "turn_info", model: "claude-opus-5-5" });
  check(info("i1") === "claude-opus-5-5", "W3: the model, as the agent gave it (no name mapping)", info("i1"));
  te("i1", { type: "turn_info", effort: "high" });
  check(info("i1") === "claude-opus-5-5 · thinking: high", "W3: an effort later in the turn joins the model", info("i1"));
  te("i1", { type: "turn_info", effort: "low" });
  check(info("i1") === "claude-opus-5-5 · thinking: low", "W3: a changed effort replaces it", info("i1"));
  te("i1", { type: "turn_info", model: HOSTILE, effort: "Very High" });
  check(info("i1") === "claude-opus-5-5 · thinking: low", "W3: malformed fields change nothing", info("i1"));
  check(modelWords("claude-sonnet-4-5-20250929") === "Sonnet 4.5" && modelWords("gpt-6.3-astra") === "GPT-6.3-Astra" && modelWords("gpt-6") === "GPT-6" && ["gpt-oss-120b", "claude-opus", "claude-3-5-sonnet", "claude-opus-5-6[1m]", "x/claude-opus-5-6"].every((m) => modelWords(m) === m), "a model by the name people know it by, any other id as it is");
  {
    const next = turnNode(th, th.entries.find((e) => e.kind === "turn" && e.turn_id === "i1"), { ...hooks, next: true }).innerHTML;
    check(/<span class="who-info" title="claude-opus-5-5">Opus 5\.5 · thinking: low<\/span>/.test(next) && !/<div class="who-info">/.test(next), "W3: the next UI: the model by its name beside the agent's, its exact id in the title", next.slice(0, 400));
  }
  te("i2", { type: "turn_started" });
  check(info("i2") === null, "W3: a new turn shows nothing until its own turn_info (nothing carried over)");
  te("i2", { type: "turn_info", effort: "medium" });
  check(info("i2") === "thinking: medium", "W3: an effort alone, without a model", info("i2"));
  te("i2", { type: "turn_info", model: "claude-opus-5-5[1m]" });
  check(info("i2") === "claude-opus-5-5[1m] · thinking: medium", "W3: a model id with a context suffix, as given", info("i2"));
  te("i2", { type: "turn_finished", outcome: "completed" });
  te("i2", { type: "turn_info", effort: "max" });
  check(info("i2") === "claude-opus-5-5[1m] · thinking: medium", "W3: nothing said after the turn's end changes it", info("i2"));
  // (a thread kept from before, with a hostile info in storage: escaped where drawn)
  const kept = th.entries.find((e) => e.kind === "turn" && e.turn_id === "i2");
  kept.info = { model: HOSTILE };
  check(!bad(turnNode(th, kept, hooks).innerHTML) && info("i2") === null, "W3: a malformed stored info is checked again and not drawn");
}

// ---- a Claude sign-in failure (#1804): the agent's closed reasons in the page's own words, whatever text came with
//      them; Claude Code's own text, with its advice about a long-lived token, never drawn. Any other error as before
{
  const RAW = "Failed to authenticate: this login reached its time limit and cannot be renewed. Run `claude auth login` to sign in again, or use `claude setup-token` and set CLAUDE_CODE_OAUTH_TOKEN for unattended jobs";
  const EXPIRED = "Your Claude sign-in expired. On the computer running your agent, run `claude auth login` in a terminal, then send your message again.";
  const NOT_IN = "Claude Code isn't signed in on the computer running your agent. There, run `claude auth login` in a terminal, then send your message again.";
  const drawn = (code, message) => {
    const th = newThread("s-" + code, "S");
    apply(th, { seq: 1, turn_id: "s1", type: "turn_started" }, 1000);
    apply(th, { seq: 2, turn_id: "s1", type: "turn_error", code, message }, 1000);
    apply(th, { seq: 3, turn_id: "s1", type: "turn_finished", outcome: "error", code }, 1000);
    const m = /<div class="turn-error">([^<]*)<\/div>/.exec(turnNode(th, th.entries.find((e) => e.kind === "turn"), hooks).innerHTML);
    return m ? m[1] : null;
  };
  const unesc = (s) => s?.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
  // (a turn ended in error with no turn_error before it; one that went well, or was stopped, says nothing of the kind)
  const ended = (outcome) => { const th = newThread("e", "E"); apply(th, { seq: 1, turn_id: "e1", type: "turn_started" }, 1000); apply(th, { seq: 2, turn_id: "e1", type: "turn_finished", outcome }, 1000); return turnNode(th, th.entries.find((e) => e.kind === "turn"), hooks).innerHTML; };
  check(/<div class="turn-error">This turn ended with an error\. The agent didn't say why\.<\/div>/.test(ended("error")) && !/turn-error/.test(ended("completed") + ended("interrupted")), "a turn ended in error without a reason says so, and only that one", ended("error"));
  const expired = unesc(drawn("claude_login_expired", RAW));
  check(expired === EXPIRED && !/setup-token|CLAUDE_CODE_OAUTH_TOKEN|Failed to authenticate/.test(expired), "SI-1: claude_login_expired is drawn in the page's words alone, even with Claude Code's own text beside it", expired);
  const notIn = unesc(drawn("claude_not_signed_in", "Not logged in · Please run /login"));
  check(notIn === NOT_IN, "SI-2: claude_not_signed_in is drawn in the page's words", notIn);
  const other = unesc(drawn("authentication_failed", "Invalid API key · Fix external API key"));
  check(other === "Error: Invalid API key · Fix external API key", "SI-3: any other error keeps its own text, after \"Error: \"", other);
  check(errorLine("credit_busy", "OpenRouter says so", true) === "OpenRouter says so", "SI-3b: credit held by the account's other requests: its own sentence alone, as for credit used up", null);
  const proto = ["constructor", "__proto__", "toString"].map((c) => errorLine(c, "m"));
  check(proto.every((x) => x === "Error: m"), "SI-4: a code that is an Object property name is just another code", proto);
  check(errorLine("claude_login_expired", "claude_login_expired") === EXPIRED && errorLine("is_error", "is_error") === "Error: is_error", "SI-5: an error given by its code only says the same", null);
}

// ---- #1789: a thinking block whose text isn't shown streams deltas with none: no "Thinking" disclosure until some
// text comes; one kept from before (an empty part) draws nothing either
{
  const th = newThread("t-th", "T");
  let n = 0;
  const e = (x) => apply(th, { seq: ++n, turn_id: "k1", ...x }, 1000);
  e({ type: "turn_started" });
  e({ type: "thinking_delta", text: "" });
  e({ type: "thinking_delta", text: "" });
  e({ type: "thinking_delta", text: "  " });
  const turn = th.entries.find((x) => x.kind === "turn");
  check(!turn.parts.some((p) => p.kind === "thinking") && !/Thinking/.test(turnNode(th, turn, hooks).innerHTML), "#1789: thinking deltas with no text make no part and no Thinking disclosure", turn.parts);
  e({ type: "thinking_delta", text: "Let me look at the files." });
  e({ type: "thinking_delta", text: " Then plot." });
  // (while there's nothing but it, the turn's last line says so and opens it; a row of its own after)
  check(!/<details/.test(turnNode(th, turn, { ...hooks, next: true }).innerHTML), "a turn that has only thought so far: no row that comes and goes", turnNode(th, turn, { ...hooks, next: true }).innerHTML);
  const html = turnNode(th, { ...turn, outcome: "completed" }, { ...hooks, next: true }).innerHTML;
  check(/<details class="thinking" data-k="think:\d+"><summary>Thinking<\/summary><div>Let me look at the files\. Then plot\.<\/div><\/details>/.test(html), "#1789: once text comes, the disclosure shows it", html);
  // (a host puts a blank line before a thought that follows another; the person's steer may have come between them)
  apply(th, { seq: ++n, type: "user_message", id: "s1", text: "also", mode: "steer", turn_id: "k1" }, 1000);
  const two = { ...turn, outcome: "completed", parts: [{ kind: "thinking", text: "\n\nThen plot.", at: 9 }] };
  check(/<div>Then plot\.<\/div><\/details>/.test(turnNode(th, two, { ...hooks, next: true }).innerHTML), "a thought drawn with no empty lines above it", turnNode(th, two, { ...hooks, next: true }).innerHTML);
  // (as a host sends them, a file between two of them: one the chat has already, written again, leaves nothing between)
  {
    const { thoughtsApart } = await import("../../../host/src/agents/turn.ts"), t = newThread("t-th3", "T");
    let q = 0; const send = (id, ...es) => { const to = thoughtsApart((x) => apply(t, { seq: ++q, turn_id: id, ...x }, 1000)); for (const x of [{ type: "turn_started" }, ...es]) to(x); };
    const file = { type: "artifact", id: "f.md", kind: "markdown", title: "f.md", body: "x" }, think = (text) => ({ type: "thinking_delta", text });
    send("n1", think("One."), file, think("**Two**")); send("n2", think("One."), file, think("**Two**"));
    const shown = t.entries.filter((x) => x.kind === "turn").map((x) => [...turnNode(t, { ...x, outcome: "completed" }, { ...hooks, next: true }).innerHTML.matchAll(/<summary>Thinking<\/summary><div>([^<]*)<\/div>/g)].map((m) => m[1]));
    check(JSON.stringify(shown) === JSON.stringify([["One.", "**Two**"], ["One.\n\n**Two**"]]), "a file between two thoughts: a new one stands between them; one written again doesn't, and a blank line does", shown);
  }
  const kept = newThread("t-th2", "T");
  apply(kept, { seq: 1, turn_id: "k2", type: "turn_started" }, 1000);
  const kt = kept.entries.find((x) => x.kind === "turn");
  kt.parts.push({ kind: "thinking", text: "" });
  check(!/Thinking/.test(turnNode(kept, kt, hooks).innerHTML), "#1789: an empty thinking part kept from before draws nothing", turnNode(kept, kt, hooks).innerHTML);
}

// ---- diffHtml (Codex audit S12): the changed middle's table admitted within DIFF_PRODUCT_LIMIT, counted before it is
// made; past it, the middle shown removed then added with a note. Every output still is the change: its "-" and " "
// lines are the old text, its "+" and " " lines the new one
{
  const { diffHtml, DIFF_PRODUCT_LIMIT, DIFF_TOO_LARGE } = await import("./view.ts");
  const { TEXT_DIFF_PRODUCT_LIMIT } = await import("../../notebook/text-overlap.ts");
  check(DIFF_PRODUCT_LIMIT === TEXT_DIFF_PRODUCT_LIMIT, "diff: the same bound as the notebook merge's", [DIFF_PRODUCT_LIMIT, TEXT_DIFF_PRODUCT_LIMIT]);
  const unesc = (x) => x.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
  const lines = (html) => [...html.matchAll(/<div class="dl( del| add| note)?">([\s\S]*?)<\/div>/g)].map((m) => [m[1]?.trim() ?? "", unesc(m[2])]);
  const sides = (html) => { const L = lines(html).filter(([k]) => k !== "note"); return [L.filter(([k]) => k !== "add").map(([, t]) => t.slice(1)).join("\n"), L.filter(([k]) => k !== "del").map(([, t]) => t.slice(1)).join("\n")]; };
  const changed = (html) => lines(html).filter(([k]) => k === "del" || k === "add").length;
  const noted = (html) => lines(html).some(([k, t]) => k === "note" && t === DIFF_TOO_LARGE);
  // (the diff before this bound, kept as the reference: its changed-line count is the shortest)
  const old = (before, after) => {
    const a = before.split("\n"), b = after.split("\n"), n = a.length, m = b.length;
    const L = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    return 2 * 0 + (n - L[0][0]) + (m - L[0][0]);
  };
  let seed = 7;
  // (mulberry32: the low bits of a linear congruential generator repeat after a few draws)
  const rnd = (k) => { let t = (seed = (seed + 0x6d2b79f5) | 0); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) % k; };
  let same = 0, shortest = 0, N = 400;
  for (let c = 0; c < N; c++) {
    const mk = () => Array.from({ length: rnd(9) }, () => "abcd"[rnd(4)]).join("\n");
    const x = mk(), y = mk();
    const h = diffHtml(x, y);
    const [sx, sy] = sides(h);
    if (sx === x && sy === y) same++;
    if (changed(h) === old(x, y)) shortest++;
  }
  check(same === N && shortest === N, `diff: ${N} small random diffs: each is the change, and as short as before (${same} the change, ${shortest} shortest)`);
  const distinct = (k, tag) => Array.from({ length: k }, (_, i) => `${tag}${i}`).join("\n");
  const at = diffHtml(distinct(2000, "a"), distinct(2000, "b"));
  check(!noted(at) && changed(at) === 4000, "diff: a middle of exactly DIFF_PRODUCT_LIMIT cells (2000 x 2000) gets its table, no note");
  const past = diffHtml(distinct(2001, "a"), distinct(2000, "b"));
  const [px, py] = sides(past);
  check(noted(past) && px === distinct(2001, "a") && py === distinct(2000, "b"), "diff: one row past the bound (2001 x 2000): the note, and the middle removed then added, still the change");
  const big = Array.from({ length: 200000 }, (_, i) => `line ${i}`), edited = big.slice();
  edited[100000] = "changed";
  const t0 = performance.now(), mid = diffHtml(big.join("\n"), edited.join("\n")), ms = performance.now() - t0;
  check(!noted(mid) && changed(mid) === 2 && sides(mid)[1] === edited.join("\n"), `diff: 200,000 lines with one changed: the head and tail taken first, no table, no note (${ms.toFixed(0)} ms)`);
  const t1 = performance.now(), hostile = diffHtml(distinct(20000, "x"), distinct(20000, "y")), ms1 = performance.now() - t1;
  check(noted(hostile) && ms1 < 2000, `diff: 20,000 x 20,000 distinct lines (400 M cells) is refused its table and returns at once (${ms1.toFixed(0)} ms)`);
  check(!/<img/i.test(diffHtml(HOSTILE, HOSTILE + "\n" + HOSTILE)) && !/<img/i.test(diffHtml(distinct(2001, HOSTILE), distinct(2000, HOSTILE))), "diff: lines escaped (no tag survives), in both forms");
}

// ---- #16907's narrow: a steer that goes in mid-message, then more of that same message: before → steer → after; a
//      revision starts the message over; an agent's artifact over one the person opened becomes the agent's, with a card
{
  const th = newThread("ts", "T");
  let n = 0;
  const e2 = (e) => apply(th, { seq: ++n, turn_id: "w1", ...e }, 1000);
  e2({ type: "turn_started" });
  e2({ type: "message_revised", message: "m", revision: 1 });
  e2({ type: "text_delta", message: "m", revision: 1, text: "before" });
  th.entries.push({ kind: "user", id: "st", text: "the steer", mode: "steer", receipt: "delivered" });
  const tw = th.entries.find((x) => x.kind === "turn");
  tw.parts.push({ kind: "steer", id: "st" });
  e2({ type: "text_delta", message: "m", revision: 1, text: " after" });
  const order = tw.parts.map((p) => (p.kind === "message" ? "msg:" + p.text : p.kind));
  check(JSON.stringify(order) === JSON.stringify(["msg:before", "steer", "msg: after"]), "a steer mid-message: the message's later text continues after the steer", order);
  const html = turnNode(th, tw, hooks).innerHTML;
  check(html.indexOf("before") < html.indexOf("the steer") && html.indexOf("the steer") < html.indexOf(" after") && html.indexOf("before") >= 0, "…and it's drawn in that order", html);
  e2({ type: "message_revised", message: "m", revision: 2 });
  const again = tw.parts.filter((p) => p.kind === "message");
  check(again.length === 1 && again[0].text === "" && again[0].revision === 2, "a revision starts the message over: its continuation goes, its first part emptied", again);
  // (an artifact the person opened from the sidebar (turn_id "") that the agent then writes: the agent's, with its card)
  th.artifacts.push({ id: "/b.board.json", kind: "board", title: "b.board.json", path: "/b.board.json", body: "board", turn_id: "" });
  e2({ type: "artifact", id: "/b.board.json", kind: "board", title: "b.board.json", path: "/b.board.json", body: "board" });
  const a = th.artifacts.find((x) => x.id === "/b.board.json");
  check(a.turn_id === "w1" && tw.parts.some((p) => p.kind === "artifact" && p.id === "/b.board.json"), "an agent's artifact over one the person opened: now the agent's (its turn), with a card in the turn", { a, parts: tw.parts.map((p) => p.kind) });
  e2({ type: "artifact", id: "/c.md", kind: "markdown", title: "c.md", path: "/c.md", body: "# c" });
  check(th.artifacts.find((x) => x.id === "/c.md")?.turn_id === "w1", "an agent's artifact whose event names no turn is its turn's", th.artifacts.find((x) => x.id === "/c.md"));
}

// ---- a review, Dec 22: what a search was given is withheld; the classic view exactly as it was; a Python row's line; a
//      model getting ready: its fraction, its turn ended; an output's scroll; the footer's pieces
{
  const next = { ...hooks, next: true };
  const run = (id, ...events) => { const th = newThread(id, "T"); events.forEach((e, i) => apply(th, { seq: i + 1, turn_id: "u", ...e }, 1000)); return [th, th.entries.find((x) => x.kind === "turn")]; };
  const start = { type: "turn_started" };
  // (item 1: neither UI shows a web tool's words, and the thread, which is what's stored, never has them)
  for (const [name, tool] of [["WebSearch", "WebSearch"], ["WebSearch", "run_python"], ["web_fetch", "tool"], ["mcp__sagebrush_page__web_fetch", "run_python"], ["Searched the web", "web_search"]]) {
    const [th, t] = run("s1", start, { type: "tool_call_started", call: "c", tool, name, summary: name === "Searched the web" ? "" : "orchid colors", input: "orchid colors" });
    check(!/orchid/.test(turnNode(th, t, hooks).innerHTML + turnNode(th, t, next).innerHTML) && !/orchid/.test(JSON.stringify(th)), `RV-1: ${name} (${tool}): what it was given is neither shown nor kept`, th);
  }
  const [oth, ot] = run("s2", start, { type: "tool_call_started", call: "c", tool: "WebSearch", name: "WebSearch", summary: "x" });
  ot.tools.c.input = "orchid colors";
  check(!/orchid/.test(turnNode(oth, ot, next).innerHTML), "RV-1: a thread kept from before with a search's words: not shown");
  check(dropWithheldInputs(oth) && !/orchid/.test(JSON.stringify(oth)) && !dropWithheldInputs(oth) && !dropWithheldInputs({ id: "x" }), "RV-1: …and dropped as it's read", oth);
  // (an event may name only the tool: its row's line is withheld too, as it starts and as it ends; one kept so before is)
  {
    const [th, t] = run("s3", start, { type: "tool_call_started", call: "c", tool: "WebSearch", summary: "orchid colors", input: "orchid colors" }, { type: "tool_call_finished", call: "c", status: "ok", summary: "orchid colors" });
    check(!/orchid/.test(turnNode(th, t, hooks).innerHTML + turnNode(th, t, next).innerHTML + JSON.stringify(th)) && t.tools.c.summary === "(search withheld)", "RV-1: a search named only by its tool: its line withheld", t.tools.c);
    t.tools.c.summary = "orchid colors";
    const was = JSON.stringify(th), out = withoutWithheld(th);
    check(!/orchid/.test(JSON.stringify(out)) && JSON.stringify(th) === was && withoutWithheld(out) === out && dropWithheldInputs(th) && JSON.stringify(th) === JSON.stringify(out), "RV-1: …kept so from before: dropped as it's read; a copy without it leaves the thread as it was", out);
  }
  // (items 2 and 18: the classic view's exact HTML, as commit 2ffb77d1 drew the same events)
  const think = (text) => ({ type: "thinking_delta", text });
  const tool = { type: "tool_call_started", call: "c", tool: "terminal", name: "sh", summary: "ls" };
  const prep = { type: "model_prep", state: "ready", text: "ready" };
  const WHO = `<div class="who"><span class="avatar" data-agent="claude">✳</span>Claude <span class="demo">demo</span></div>`;
  const WORKING = `<div class="status working"><span class="spinner"></span>Working…</div>`;
  const T = (text) => `<details class="thinking"><summary>Thinking</summary><div>${text}</div></details>`;
  // (but for data-part, each part's index: find in the chat goes by it, in either UI, and it draws nothing)
  const classic = (...events) => { const [th, t] = run("cl", start, ...events); return turnNode(th, t, hooks).innerHTML.replace(/ data-part="\d+"/g, ""); };
  check(classic(think("Trying "), prep, think("again")) === WHO + T("Trying again") + WORKING, "RV-2: classic: one Thinking passage across a model getting ready", classic(think("Trying "), prep, think("again")));
  check(classic(think("Trying"), prep, think(" "), think("again")) === WHO + T("Trying again") + WORKING, "RV-2: …its spaces too");
  const ROW = `<details class="tool running" open><summary><span class="spinner"></span><span class="ti">▸</span><code>ls</code></summary></details>`;
  const retried = classic(tool, { type: "tool_call_finished", call: "c", status: "error", duration_ms: 5 }, think("Trying "), tool, think("again"));
  check(retried === WHO + ROW + T("Trying ") + ROW + T("again") + WORKING, "RV-18: classic: a call started again is a row again, the Thinking around it two passages", retried);
  const all = classic(tool, { type: "tool_call_finished", call: "c", status: "ok", duration_ms: 1500, body: "a" }, { type: "attention", id: "q", kind: "approval", state: "open", title: "Allow?", detail: "d" }, { type: "turn_usage", usage: { input_tokens: 1, output_tokens: 2, decode_tps: 9, cost_usd: 1 } }, { type: "turn_finished", outcome: "completed" });
  check(all === WHO + `<details class="tool ok"><summary><span class="ok">✓</span><span class="ti">▸</span><code>ls</code><span class="meta">1.5 s</span></summary><pre class="out">a</pre></details><div class="attention open" data-attention="q" data-instance=""><div class="att-title">⚠ Allow?</div><details class="att-detail"><summary>All of the request</summary><pre>d</pre></details><div class="att-state">No answer</div></div><div class="status done"><details class="meta"><summary>3 tokens</summary><span>New input: 1 · Output: 2</span></details></div>`, "RV-2: classic: a tool, a prompt and the token line, exactly as before", all);
  // (item 12)
  const [, py] = run("py", start, { type: "tool_call_started", call: "c", tool: "run_python", name: "Ran Python", summary: "", input: "\n# example\nprint(1)" });
  check(/Running Python <code>print\(1\)<\/code>/.test(toolHtml(py.tools.c, true)) && /Ran Python <code><\/code>/.test(toolHtml(py.tools.c)), "RV-12: a Python call without a summary: its code's line (classic as before)", toolHtml(py.tools.c, true));
  // (item 13)
  const dl = { type: "model_prep", state: "download", text: "Downloading", total: 1000000000, frac: 0.4 };
  const [pth, pt] = run("pr", start, dl);
  const card = turnNode(pth, pt, next).innerHTML;
  check(/<progress max="1" value="0\.4000">/.test(card) && /40%/.test(card) && !/0\.00/.test(card), "RV-13: a download that says only its fraction: 40%", card);
  check(/<progress><\/progress>/.test(prepHtml({ kind: "prep", state: "download", text: "D", total: 1e9 })), "RV-13: …one that says neither: a bar without a value");
  // (item 14)
  for (const [what, end] of [["interrupted", (t) => apply(pth, { seq: 3, turn_id: "u", type: "turn_finished", outcome: "interrupted" }, 1000)], ["away", (t) => { delete t.outcome; t.away = true; }]]) {
    end(pt);
    const h = turnNode(pth, pt, next).innerHTML;
    check(!/spinner|<progress/.test(h) && /data-prep="stopped"/.test(h) && /40%/.test(h), `RV-14: a turn ${what} while its model got ready: nothing spins, how far it got`, h);
  }
  // (item 15: each speed a piece of its own; its width at 320 px: test-view-keep-page.mjs)
  const [fth, ft] = run("ft", start, { type: "turn_usage", usage: { input_tokens: 128481, output_tokens: 11988, prefill_tps: 1210, decode_tps: 91.1 } }, { type: "turn_finished", outcome: "completed" });
  const foot = turnNode(fth, ft, next).innerHTML;
  check((foot.match(/<span class="speed"[^>]*>(input 128,481 at 1,210|output 11,988 at 91\.1) tok\/s<\/span>/g) ?? []).length === 2, "RV-15: the footer's two speeds wrap apart", foot);
  // (item 3: a scrolled output drawn again is back where it was by the end of the task, never a frame later)
  const frames = [];
  globalThis.requestAnimationFrame = (f) => frames.push(f);
  const draw = () => {
    const on = {}, pre = { scrollTop: 0, isConnected: true, addEventListener: (n, f) => (on[n] = f) };
    const det = { dataset: { k: "tool:c" }, className: "tool", children: [], open: true, addEventListener() {}, querySelectorAll: () => [pre] };
    pre.closest = () => det;
    keepDetails({ querySelectorAll: () => [det] }, "scroll|u");
    return { pre, scroll: (y) => { pre.scrollTop = y; on.scroll(); } };
  };
  draw().scroll(120);
  const tops = [];
  for (let i = 0; i < 10; i++) { const { pre } = draw(); await Promise.resolve(); tops.push(pre.scrollTop); }
  check(tops.every((y) => y === 120) && !frames.length, "RV-3: an output's scroll holds through a redraw at every frame", tops);
  forgetDetails();
}

// ---- the next UI's chat view (page landing S2): a tool's code, a model getting ready, the live line, speeds and cost;
//      and without `next` (the classic page) nothing of it changes what was drawn before
{
  const next = { ...hooks, next: true };
  const th = newThread("t-s2", "T");
  let s3 = 0;
  const e3 = (e) => apply(th, { seq: ++s3, turn_id: "s1", ...e }, 1000);
  e3({ type: "turn_started" });
  check(codeLine("\nimport re\nx = 1") === "import re" && codeLine("# a comment\n\n  y = 2") === "y = 2" && codeLine("# only") === "# only" && codeLine(undefined) === "" && codeLine("a".repeat(300)).length === 120, "a Python row's line: the first line of code that says something, capped");
  e3({ type: "tool_call_started", call: "k1", tool: "run_python", name: "Ran Python", summary: "import re", input: "\nimport re\n" + HOSTILE });
  e3({ type: "tool_call_finished", call: "k1", status: "ok", duration_ms: 5, body: "out" + HOSTILE });
  e3({ type: "tool_call_started", call: "k2", tool: "run_python", name: "Ran Python", summary: "", input: 42 });
  e3({ type: "tool_call_started", call: "k3", tool: "run_python", name: "Ran Python", summary: "big", input: "x".repeat(TOOL_INPUT_MAX + 50) });
  const tp = th.entries.find((x) => x.kind === "turn");
  check(tp.tools.k1.input === "\nimport re\n" + HOSTILE && tp.tools.k2.input === undefined && tp.tools.k3.input.length === TOOL_INPUT_MAX, "apply: a tool's input kept when it's a string, capped", { k2: tp.tools.k2.input, k3: tp.tools.k3.input?.length });
  const h1 = toolHtml(tp.tools.k1, true);
  check(/data-k="tool:k1"/.test(h1) && /<pre class="in">import re\n/.test(h1) && h1.indexOf('class="in"') < h1.indexOf('class="out"') && !/<img/i.test(h1), "an opened Python row: its code (leading blank lines dropped, escaped), then its output; keyed by its call", h1);
  check(/Running Python/.test(toolHtml(tp.tools.k2, true)) && /Ran Python/.test(h1) && /Ran Python/.test(toolHtml(tp.tools.k2)) && /Edited/.test(toolHtml({ call: "e", tool: "edit", name: "Edited", summary: "a.py", status: "unknown" }, true)), "a step says what it's doing while it runs, then what it did", toolHtml(tp.tools.k2, true));
  check((h1.match(/class="(?:ok|bad|ti|spinner)"/g) ?? []).length === 1 && /class="ok">✓<\/span><span class="ti"/.test(toolHtml(tp.tools.k1)), "one mark a row; without `next`, the tick and the kind, as before", h1);
  check(!/<code>/.test(toolHtml(tp.tools.k2, true)) && /<code><\/code>/.test(toolHtml(tp.tools.k2)), "an empty code chip: not drawn in the next UI; drawn as before without it");
  // (a model getting ready: one card, replaced in place, never in Thinking; its ready time not counted as the turn's)
  e3({ type: "model_prep", state: "download", text: "Downloading Qwen" + HOSTILE, done: 1.43e9, total: 2.39e9 });
  e3({ type: "model_prep", state: "load", text: "Loading onto the GPU", frac: 0.57 });
  const preps = tp.parts.filter((p) => p.kind === "prep");
  check(preps.length === 1 && preps[0].state === "load" && preps[0].frac === 0.57 && !tp.parts.some((p) => p.kind === "thinking"), "model_prep: one card per turn, replaced in place, nothing in Thinking", tp.parts);
  // (Linux getting ready in this tab: when it last said something new is the event's time, which a computer's log says too)
  {
    const lx = (time, more = {}) => { const t = newThread("lx", "x"); for (const [i, d] of [{ type: "turn_started" }, { type: "model_prep", state: "load", step: "linux", text: "Starting Linux", ...more }].entries()) apply(t, { seq: i + 1, turn_id: "t", ...d }, time); return t.entries.find((x) => x.kind === "turn").parts.find((x) => x.kind === "prep"); };
    const bad = '1"><img src=x onerror=alert(1)>', p = lx(bad), html = [prepHtml(p), prepHtml({ ...p, linux: { ...p.linux, at: bad } }), prepHtml(p, false, bad)].join("");
    check(!/<img|onerror/.test(html) && /data-at="\d+"/.test(html), "Linux's card: a time that isn't a number stays out of the page", html.slice(0, 300));
    const said = (ms, more) => /prep-quiet"( hidden)?><span role="status">([^<]*)/.exec(prepHtml(lx(Date.now() - ms, more), false, Date.now())).slice(1);
    check(said(25_000)[1] === "Nothing has moved for 20 seconds." && said(25_000, { slow: true })[0] === " hidden" && said(75_000, { slow: true })[1] === "This step has taken 70 seconds so far. On a slow connection or device it can take some minutes.", "…nothing new for 20 seconds is said; at a step that says nothing for long, not before a minute, and what it may be", [said(25_000), said(25_000, { slow: true }), said(75_000, { slow: true })]);
  }
  e3({ type: "model_prep", state: "bogus", text: "x" });
  e3({ type: "model_prep", state: "load", text: "x", frac: 7 });
  check(tp.parts.filter((p) => p.kind === "prep").length === 1 && tp.parts.find((p) => p.kind === "prep").frac === undefined, "model_prep: an unknown state is ignored, a fraction outside 0..1 dropped");
  const unknown = prepHtml({ kind: "prep", state: "load", text: "", program: "Codex", done: 250000, frac: 0.4 });
  check(unknown.includes("Downloading Codex") && unknown.includes("250 kB") && !/value=|%/.test(unknown), "host install without a total: amount only, indeterminate bar");
  const ph = prepHtml({ kind: "prep", state: "download", text: "Downloading " + HOSTILE, done: 1.43e9, total: 2.39e9 });
  check(/1\.43\u00a0GB of 2\.39\u00a0GB/.test(ph) && /<progress max="1" value="0\.5983">/.test(ph) && !/<img/i.test(ph), "a download card: its bytes and its bar, escaped", ph);
  e3({ type: "model_prep", state: "ready", text: "Qwen ready (downloaded 2.39 GB, 14 s)", ms: 14000 });
  check(tp.prep_ms === 14000 && /class="model-prep ready"/.test(turnNode(th, tp, next).innerHTML), "ready: one quiet line, and its time noted to leave out of the turn's");
  // (the live line)
  e3({ type: "turn_speed", phase: "streaming", tps: 6.1, tokens: 54 });
  check(liveWords(tp) === " · 6.1 tok/s · 54 tokens" && /Working…\s·\s6\.1 tok\/s/.test(turnNode(th, tp, next).innerHTML), "the Working line: a streaming model's speed and tokens so far", liveWords(tp));
  e3({ type: "turn_speed", phase: "generating", ms: 12000 });
  check(liveWords(tp) === " · generating · 12 s", "…a model that answers all at once: generating and for how long", liveWords(tp));
  // (a line at each full dollar: Stop beside the last one while it runs, where the page can stop it)
  { const was = tp.parts, d = (n) => ({ kind: "message", id: `cost-${n}`, revision: 1, text: `_This turn has cost $${n} so far._` }), draw = (t, h) => turnNode(th, t, { ...next, ...h }).innerHTML, stops = (x) => x.split("data-stop-turn").length - 1, can = { stop: () => () => {} };
    tp.parts = [d(1), d(2), { kind: "message", id: "m9", revision: 1, text: "Going on." }]; const on = draw(tp, can);
    check(stops(on) === 1 && on.indexOf("data-stop-turn") > on.indexOf("cost $2") && on.indexOf("data-stop-turn") < on.indexOf("Going on"), "a line at each dollar: Stop beside the last one", on.slice(0, 600));
    check([draw(tp, {}), draw(tp, { stop: () => null }), draw({ ...tp, outcome: "completed" }, can), draw({ ...tp, parts: [{ ...d(1), id: "m10" }] }, can)].every((x) => !stops(x) && x.includes("cost $1")), "…none once the turn is over, where it can't be stopped, or beside a model's own words that say the same");
    tp.parts = was; }
  e3({ type: "turn_speed", phase: "nonsense", ms: 1 });
  check(tp.live.phase === "generating", "an unknown phase is ignored");
  // (the turn's speeds and cost; its time without the model's preparation)
  e3({ type: "turn_usage", usage: { input_tokens: 481, output_tokens: 88, prefill_tps: 210, decode_tps: 6.1, cost_usd: 0.0012 } });
  e3({ type: "turn_finished", outcome: "completed" });
  tp.started = 0; tp.finished = 23500;
  check(tp.live === undefined, "the live figures go when the turn ends");
  const done = turnNode(th, tp, next).innerHTML;
  check(/input 481 at 210 tok\/s · output 88 at 6\.1 tok\/s/.test(done.replace(/<[^>]*>/g, "")) && /\$0\.0012/.test(done) && /<summary>9\.5 s<\/summary>/.test(done), "the footer: both speeds, the cost, and the turn's own time (23.5 s less 14 s of preparation)", done);
  const classic = turnNode(th, tp, hooks).innerHTML;
  check(!/tok\/s/.test(classic) && !/\$0\.0012/.test(classic), "without the next UI: no speeds or cost in the footer, as before", classic);
  e3({ type: "turn_usage", usage: { input_tokens: 1, output_tokens: 1, prefill_tps: -5, decode_tps: 1e9, cost_usd: Infinity } });
  check(tp.usage.prefill_tps === undefined && tp.usage.decode_tps === undefined && tp.usage.cost_usd === undefined, "speeds and cost that aren't sane numbers are dropped", tp.usage);
}

// ---- the box a click on the tokens opens (use-box.ts): what the turn ran on, its tokens by kind, its cost in words
{
  const next = { ...hooks, next: true };
  const box = (usage, ...before) => {
    const th = newThread("ub", "T"); let n = 0;
    for (const e of [{ type: "turn_started" }, { type: "turn_info", model: "claude-opus-5-6", effort: "medium" }, ...before, { type: "turn_usage", ...usage }]) apply(th, { seq: ++n, turn_id: "b", ...e }, 1000);
    return (end = "completed", by) => { apply(th, { seq: ++n, turn_id: "b", type: "turn_finished", outcome: end }, 9000); if (by) th.entries.at(-1).cut = { by }; return turnNode(th, th.entries.at(-1), next).innerHTML; };
  };
  const usage = { input_tokens: 1200, output_tokens: 90, cache_read_tokens: 5000, cache_write_tokens: 30 };
  const OPUS = { model: "claude-opus-5-6", effort: "medium", input_tokens: 1000, output_tokens: 80, cache_read_tokens: 5000, cache_write_tokens: 30, thinking_tokens: 40, cost_usd: 0.4 }, SUB = { model: "claude-haiku-5-5", by: "subagent", input_tokens: 200, output_tokens: 10, thinking_tokens: 0, cost_usd: 0.0213 };
  const words = (h) => (/<div class="use-box">.*?<\/div>/s.exec(h)?.[0] ?? "").replace(/<[^>]*>/g, "|").replace(/\|+/g, "|");
  const one = words(box({ usage, models: [OPUS], paid: "plan" })());
  check(one === "|Model|Opus 5.6|Thinking level|medium|New input|1,200|Read from cache|5,000|Written to cache|30|Output|90 (40 thinking)|Time|8.0 s|Paid|in your subscription|API price|about $0.40|All usage|", "the box: model, thinking level, each kind of token, the time, and on a subscription the API price beside what was paid", one);
  const two = words(box({ usage, models: [OPUS, SUB], paid: "key" })());
  check(/\|Opus 5\.6, medium\|6,110 tokens\|Haiku 5\.5 \(subagent\)\|210 tokens\|/.test(two) && /\|Paid\|about \$0\.42\|An estimate, by the prices of its API: paid with your API key\.\|/.test(two) && !/API price/.test(two), "…two models: what each used, one cost for both; on a key it's what was paid, and an estimate", two);
  const part = words(box({ usage, models: [OPUS, { ...SUB, cost_usd: undefined }], paid: "plan" })());
  // (200 new at $0.10 and 10 out at $0.50 a million: too little to show beside the other's $0.40)
  check(/\|Paid\|in your subscription\|API price\|about \$0\.40\|All/.test(part), "…a model whose program didn't say its cost: by the price table", part);
  const some = words(box({ usage, models: [OPUS, { model: "gpt-stub", input_tokens: 5, output_tokens: 1 }], paid: "plan" })());
  check(/\|API price\|at least \$0\.40\|No price known for gpt-stub\.\|/.test(some), "…one no price is known of beside it: the sum is a least one, and says so", some);
  const none = words(box({ usage, models: [{ model: "gpt-stub", input_tokens: 5, output_tokens: 1 }] })());
  check(/\|No price known for gpt-stub\.\|/.test(none) && !/\$/.test(none), "…none known at all: no sum", none);
  const est = words(box({ usage, models: [{ model: "claude-opus-5-6", input_tokens: 1e6, output_tokens: 0, est_usd: 9, prices: "2025-01-01" }] })());
  check(/\|API price\|about \$9\.00\|All/.test(est), "…a turn from when prices were others: what it came to then", est);
  const old = words(box({ usage })());
  check(/\|Model\|Opus 5\.6\|/.test(old) && !/API|subscription/.test(old), "…a record from before: what it has, and nothing of its cost", old);
  const open = words(box({ usage, models: [{ model: "z-ai/glm", from: "openrouter", input_tokens: 1200, output_tokens: 90, cost_usd: 0.0012 }] })());
  check(/\|Paid\|\$0\.0012\|What OpenRouter charged\.\|/.test(open) && !/API price/.test(open), "…an open model: what OpenRouter charged", open);
  const GLM = { model: "z-ai/glm", from: "openrouter", input_tokens: 1200, output_tokens: 90 };
  const guess = words(box({ usage, models: [{ ...GLM, est_usd: 0.02, prices: "2026-12-20" }] })());
  check(/\|Paid\|about \$0\.02\|An estimate: OpenRouter didn't say what it charged, so it's by its prices of Dec 20, 2026\.\|/.test(guess), "…of which it didn't say: an estimate, called one, by its prices of that day", guess);
  const free = words(box({ usage, models: [{ ...GLM, cost_usd: 0 }] })());
  check(/\|Paid\|\$0\|What OpenRouter charged\.\|/.test(free), "…a free one: $0", free);
  const nil = words(box({ usage, models: [GLM] })());
  check(/\|No price known for z-ai\/glm\.\|/.test(nil) && !/Paid/.test(nil), "…one with no price kept: said", nil);
  const bound = words(box({ usage, models: [{ ...GLM, searches: 2, est_usd: 0.01, prices: "2026-12-20", missingSearchPrice: true }] })());
  check(bound.includes("at least $0.01") && bound.includes("No price known for web searches"), "unpriced searches leave the token estimate as a lower bound", bound);
  const both = words(box({ usage, models: [OPUS, { ...GLM, cost_usd: 0.01 }], paid: "plan" })());
  check(/\|Paid\|\$0\.01\|Paid\|in your subscription\|API price\|about \$0\.40\|/.test(both) && !/0\.41/.test(both), "…both kinds in one turn: two numbers, never added", both);
  const cut = box({ usage, models: [OPUS] })("interrupted");
  check(/<div class="status">Interrupted<\/div>/.test(cut) && /6,320 tokens/.test(cut) && /its last request may count more/.test(words(cut)), "a turn that was stopped shows what it used too", cut);
  const theirs = box({ usage, models: [OPUS] })("interrupted", "person");
  check(/<div class="status">You stopped this turn<\/div>/.test(theirs) && /6,320 tokens/.test(theirs), "…and one on a host that the person stopped", theirs);
  const evil = box({ usage, models: [{ model: HOSTILE, input_tokens: 5, cost_usd: 1 }], paid: HOSTILE }, { type: "turn_info", model: HOSTILE })();
  check(!bad(evil) && !/subscription|key/.test(words(evil)), "…and nothing an agent sends is markup in it", words(evil));
}

// ---- the classic view stays as it was when an agent sends the next UI's fields; keys that don't move (a review, Dec 21)
{
  const th = newThread("t-cl", "T"); let sq = 0; const e = (x) => apply(th, { seq: ++sq, turn_id: "u", ...x }, 1000);
  e({ type: "turn_started" });
  e({ type: "tool_call_started", call: "c1", tool: "run_python", name: "Ran Python", summary: "x", input: "print(1)" });
  e({ type: "model_prep", state: "download", text: "Downloading", done: 1, total: 2 });
  e({ type: "turn_speed", phase: "streaming", tps: 5, tokens: 10 });
  const t = th.entries.find((x) => x.kind === "turn");
  const classic = turnNode(th, t, hooks).innerHTML;
  check(!/pre class="in"/.test(classic) && !/model-prep/.test(classic) && !/tok\/s/.test(classic), "classic: no code block, no prep card, no live speed, even when the agent sends them", classic);
  const nextHtml = turnNode(th, t, { ...hooks, next: true }).innerHTML;
  check(/pre class="in"/.test(nextHtml) && /model-prep/.test(nextHtml) && /tok\/s/.test(nextHtml), "the next UI: all three", nextHtml);
  // (a call started twice under one id: one row, one key, in the next UI; classic: a row each time, as before)
  e({ type: "tool_call_started", call: "c1", tool: "run_python", name: "Ran Python", summary: "x" });
  const rowsOf = (h) => (turnNode(th, t, h).innerHTML.match(/<details class="tool/g) ?? []).length;
  check(rowsOf({ ...hooks, next: true }) === 1 && rowsOf(hooks) === 2, "a tool call started again under its id keeps one row (the next UI); classic draws it again, as before", t.parts);
  // (a thinking block's key: the event that began it, not its place among the parts, which a steer's revision moves)
  const tk = newThread("t-tk", "T"); let sk = 0; const k = (x) => apply(tk, { seq: ++sk, turn_id: "u", ...x }, 1000);
  k({ type: "turn_started" });
  k({ type: "thinking_delta", text: "think A" });
  k({ type: "message_revised", message: "m", revision: 1 });
  k({ type: "text_delta", message: "m", revision: 1, text: "a" });
  k({ type: "thinking_delta", text: "think B" });
  const turn = tk.entries.find((x) => x.kind === "turn");
  const keyOf = (txt) => new RegExp(`data-k="(think:[^"]+)"[^>]*><summary>Thinking</summary><div>${txt}<`).exec(turnNode(tk, { ...turn, outcome: "completed" }, { ...hooks, next: true }).innerHTML)?.[1];
  const before = keyOf("think B");
  // (a revision drops the message part before it: B moves up one place)
  turn.parts.splice(turn.parts.findIndex((p) => p.kind === "message"), 1);
  check(before && keyOf("think B") === before && keyOf("think A") !== before, "a thinking block keeps its key when parts before it go", { before, after: keyOf("think B") });
}

// ---- a key on a host, in one line
{
  const { keyLine, askedNow } = await import("./credit-help.ts"), now = Date.now(), i = { limit: 20, remaining: 15.86, expires: null, at: now - 7200e3 };
  const got = [keyLine("…1c96", "lab box", i, { is: "now", t: now }), keyLine("…1c96", "lab box", { ...i, limit: null, remaining: null }, { is: "asking" }), keyLine("set", "lab box", null, { is: "failed" }), keyLine("…1c96", "lab box", i, { is: "failed" }), keyLine("…1c96", "lab box", { ...i, at: undefined }), keyLine("…1c96", "lab box", i, { is: "now", t: now - 600e3 }), ...["sk-or-v1-ac8...123", "sk-or-v1-0123456789abcdef", "x".repeat(70) + "...123"].map((label) => keyLine("…1c96", "lab box", { ...i, at: undefined, label })), keyLine("…1c96", "lab box", { ...i, at: undefined, reset: "monthly" })];
  check(got[0] === "Key ending in c96 is on lab box · $15.86 left of $20 on this key · asked just now" && got[1] === "Key ending in c96 is on lab box · no credit limit · asking OpenRouter…" && got[2] === "A key is on lab box · OpenRouter didn't say what's left" && /on this key · OpenRouter didn't answer now: as of .*\d:\d\d\s[AP]M$/.test(got[3]) && got[4].endsWith("on this key") && /asked at .*\d:\d\d\s[AP]M$/.test(got[5]) && got[6].startsWith("Key sk-or-v1-ac8...123 is on") && got[9].endsWith("on this key (resets monthly)") && got.slice(7).every((x) => x.startsWith("Key ending in c96 is on")), "a key on a host: which, what's left, and when that was asked", got);
  check(askedNow(i, { ...i, at: now }).is === "now" && askedNow(i, i).is === "failed" && askedNow(i, undefined).is === "failed" && askedNow(null, i).is === "now", "an answer from before isn't one of now");
}

// ---- the next UI's chat polish (N6a): Retry on a failed or interrupted turn, Pi's mark for an open model in this tab,
//      a key's used-up credit in its own words, a question card's own button words
{
  const th = newThread("t-r", "T"); let sq = 0; const e = (x) => apply(th, { seq: ++sq, turn_id: "r", ...x }, 1000);
  e({ type: "turn_started" });
  e({ type: "turn_error", code: "credit_limit", message: "Your OpenRouter key is out of credit: add credit at openrouter.ai, or choose a free model." });
  e({ type: "turn_finished", outcome: "error" });
  const t = th.entries.find((x) => x.kind === "turn");
  t.agent = "Qwen3.5-9B · OpenRouter in browser";
  const next = (over = {}) => turnNode(th, t, { ...hooks, next: true, retryable: () => ({ other: true }), retry() {}, ...over }).innerHTML;
  const html = next();
  check(/data-retry="same">Retry</.test(html) && /data-retry="other">Retry with another model…</.test(html), "a failed turn: Retry, and Retry with another model for an open model", html);
  check(!/data-retry="other"/.test(next({ retryable: () => ({ other: false }) })) && !/data-retry/.test(next({ retryable: () => null })), "…only Retry where there's no other model to choose; none where it can't be retried");
  check(!/data-retry/.test(turnNode(th, t, hooks).innerHTML), "classic: no Retry");
  // (credit used up: the page of OpenRouter's that helps, beside Retry, and on a turn that can't be tried again too)
  {
    const was = t.error, agent = t.agent, C = "https://openrouter.ai/settings/credits", K = "https://openrouter.ai/settings/keys";
    const hrefs = (code, message, over, who = agent) => { t.error = { code, message }; t.agent = who; const h = next(over); return [...h.matchAll(/<a class="credit-link" href="([^"]*)" target="_blank" rel="noopener noreferrer">/g)].map((m) => m[1]).join(" "); };
    const rows = [
      ["credit_limit", "This key's credit limit is used up: raise it on OpenRouter, or add a new key", K], ["no_credits", "x", C], ["credit_busy", "x", C],
      ["credit", "OpenRouter says: This request requires more credits, or fewer max_tokens. You requested up to 32000 tokens, but can only afford 12.", `${C} ${K}`],
      // (a host's program from before those codes: its words for the key's limit; for the account's credits they may be a guess)
      ["credit_limit", "This key's own credit limit is used up. Your OpenRouter account may still have credit: raise the key's limit there, or use another key", K],
      ["credit_limit", "This OpenRouter account is out of credits: add credits on OpenRouter, or use another key", `${C} ${K}`], ["credit_limit", "Your OpenRouter key is out of credit.", `${C} ${K}`],
      // (another provider's error, whatever it says)
      ["model", "This request would exceed your available credits.", ""], ["open_model", "Insufficient credits on your plan", ""], ["model", "You can only afford 1144. To increase, visit https://openrouter.ai/settings/credits", ""],
      ["model", "This key's credit limit is used up: raise it on OpenRouter, or add a new key", ""], ["model", "The model is overloaded", ""],
    ];
    for (const who of ["Open model", "Claude Opus 5.6 · OpenRouter in browser", "Codex Mini · OpenRouter in browser"]) {
      const got = rows.map(([c, m]) => hrefs(c, m, {}, who));
      check(got.every((x, i) => x === rows[i][2]), `a credit error links to the page of OpenRouter's that helps, by its code: the balance, the key's limit, or both; no other error does, whatever it says (${who})`, got.map((x, i) => [rows[i][1].slice(0, 60), x, rows[i][2]]).filter(([, a, b]) => a !== b));
    }
    check(hrefs("credit_busy", "x", { retryable: () => null }) === C, "…without Retry too");
    const words = (code, message) => { hrefs(code, message, {}, "Open model"); return next().match(/<div class="turn-error">([^<]*)/)[1].replace(/&#39;|&#x27;/g, "'"); };
    const told = rows.map(([c, m]) => words(c, m));
    check(told[1] === "Your OpenRouter account is low on credits. This isn't the key's limit." && [0, 4].every((i) => told[i] === "This key's credit limit is used up on OpenRouter. This isn't your account's balance.") && /^Your OpenRouter account is low on credits: .*still running\.$/.test(told[2]) && [3, 5, 6].every((i) => told[i] === rows[i][1]) && [7, 8, 9, 10, 11].every((i) => told[i] === `Error: ${rows[i][1]}`), "…and says which it is, and that it isn't the other; its own words where that can't be told, and every other error's", told);
    t.retried = true; check(hrefs("no_credits", "x") === C, "…nor lost once tried again"); delete t.retried;
    {
      const but = (code, over) => { t.error = { code, message: "OpenRouter: the key was refused (401)" }; return [...next(over).matchAll(/data-retry="(\w+)"/g)].map((m) => m[1]).join(); };
      check(but("key_refused", { newKey() {} }) === "key,same,other" && but("key_refused", {}) === "same,other" && but("model", { newKey() {} }) === "same,other", "a key that was refused: Replace key, before Retry; beside no other error", but("key_refused", { newKey() {} }));
    }
    t.error = was; t.agent = agent; check(!/credit-link/.test(turnNode(th, t, hooks).innerHTML), "classic: no such link");
  }
  t.retried = true;
  check(/Retried below/.test(next()) && !/data-retry/.test(next()), "once retried: \"Retried below\", no buttons");
  delete t.retried;
  check(/<svg class="pi-mark"/.test(html) && /data-agent="open"/.test(html) && !/<svg class="pi-mark"/.test(turnNode(th, t, hooks).innerHTML), "an open model in this tab: Pi's mark (the next UI); classic: ✳ as before");
  t.agent = "Claude";
  check(!/pi-mark/.test(next()), "Claude: ✳, never Pi's mark");
  check(html.includes("Your OpenRouter key is out of credit") && !html.includes("Error: Your OpenRouter") && errorLine("no_provider", "No provider", true) === "No provider" && errorLine("model", "x", true) === "Error: x" && errorLine("connection", "It was cut off", true) === "It was cut off", "a key's used-up credit and no provider: in their own words, not \"Error: \"");
  check(turnNode(th, t, hooks).innerHTML.includes("Error: Your OpenRouter key is out of credit") && errorLine("no_provider", "No provider") === "Error: No provider", "classic: both said as before, after \"Error: \"", turnNode(th, t, hooks).innerHTML);
  // (an open model's "seems stuck" question: its own buttons' words, and what it says once answered)
  const q = newThread("t-q", "T"); let qs = 0; const qe = (x) => apply(q, { seq: ++qs, turn_id: "q", ...x }, 1000);
  qe({ type: "turn_started" });
  qe({ type: "attention", id: "repeat-1", kind: "question", state: "open", title: "The agent seems stuck repeating read", summary: "s", buttons: "two", allow: "Continue", deny: "Stop", allowed: "Continued", denied: "Stopped" });
  const qt = q.entries.find((x) => x.kind === "turn");
  const open = turnNode(q, qt, hooks).innerHTML;
  check(/data-approve="1">Continue</.test(open) && /data-approve="0">Stop</.test(open), "a question card: its own Allow and Deny words", open);
  const away = turnNode(q, qt, { ...hooks, inOtherTab: () => true }).innerHTML;
  check(!/data-approve/.test(away) && /att-state">Answer it in the tab where this runs</.test(away), "…and in another tab than the one it runs in: no buttons, and where to answer", away);
  qe({ type: "attention", id: "repeat-1", kind: "question", state: "denied", title: "The agent seems stuck repeating read", summary: "s", buttons: "two", allow: "Continue", deny: "Stop", allowed: "Continued", denied: "Stopped" });
  check(/att-state">Stopped</.test(turnNode(q, qt, hooks).innerHTML), "…and once answered, its own word for the answer");
}

const failed = results.filter(([ok]) => !ok);
if (failed.length) { console.log(`FAIL: ${failed.length} of ${results.length}`); process.exit(1); }
console.log(`ok: the agents chat's view and its checks, ${results.length} checks`);
