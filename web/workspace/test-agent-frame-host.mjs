// ci: web-runner order=609 runner=bun
// The Agents page's side of /linux/frame (agent-frame-host.ts): the handshake's origin checks, the port's one-key
// messages and their rules, and the grant every guest tool call is checked against: only a granted tool, only during a
// running turn of that chat's agent, bounded both ways; an answer only on the port its call came from; a prompt over the
// frame's 1 MiB ended here; Stop before the frame connected takes the turn out of the queue; when the frame took a
// prompt. With the page's own grant (page/linux-grant.ts: its run verb arguments as the executor takes them, and a run
// verb's call ending with its turn), the Linux origin map (linux-origin.ts) and the Agents page's frame-src
// (csp-policy.mts). A message's pictures (message-pictures.ts): which it names, the port's limits, sent with its turn or
// steer once read, only to a frame that takes them, and said when they don't go. A picture Codex drew: kept, then its step's
// end. A stand-in frame on real MessagePorts.
//   bun web/workspace/test-agent-frame-host.mjs
import { CLOUD_ROOT } from "./cloud-at.ts";
import { ACTOR, cleanDraft, cleanResult, END_MS, FRAME_PROTOCOL, hostFrame, MAX_PROMPT, MAX_FILE_OPS } from "./agent-frame-host.ts";
import { MAX_DRAWN } from "./drawn.ts";
import { DRAWN_MAX } from "./drawn.ts";
import { attachmentsNamed, cleanPictures, messagePictures, PICTURES_DATA_MAX, PICTURES_MAX } from "./message-pictures.ts";
import { PICTURE_DATA_MAX } from "./model-picture.ts";
import { LINUX_FRAME_ORIGIN, linuxOriginFor } from "./linux-origin.ts";
import { agentsPagePolicy, LINUX_FRAME_ORIGINS, machinePagePolicy } from "../csp-policy.mts";
import { frameRunSide, linuxGrant, RUN_NAMES, runArgs } from "../agents/page/linux-grant.ts";
import { GLOBAL_INSTRUCTION, GLOBAL_TOOLS } from "../agents/page/global-tools.ts";
import { runParams, runVerbsFor } from "./run-holder.ts";
import { FILE_TOOLS } from "../agents/om/file-tools.ts";
import { CLOUD_KIND } from "../cloud-volume/location.ts";

let failures = 0, count = 0;
const ok = (c, msg, detail) => { count++; console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 400) : "")); if (!c) failures++; };
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
const LINUX = "https://linux-dev.sagebrush.space";

/** A page with the frame: its window (message listeners), the frame's window (what's posted to it), and the frame's
 *  end of the port once handed over (what the frame sees; send as the frame). */
function setup(over = {}) {
  const listeners = new Set();
  const win = { addEventListener: (t, f) => listeners.add(f), removeEventListener: (t, f) => listeners.delete(f) };
  const posted = [];
  let framePort = null;
  const seen = [];
  const contentWindow = { postMessage(m, origin, transfer) { posted.push({ m, origin, n: transfer?.length ?? 0 }); if (transfer?.[0]) { framePort = transfer[0]; framePort.onmessage = (e) => seen.push(e.data); } } };
  const frame = { contentWindow };
  const log = { calls: [], ready: [], status: [], show: [], catalog: [], lost: 0, unsaid: [], dropped: [], refused: [] };
  const grant = { tools: [{ name: "read", description: "a file", inputSchema: { type: "object" } }, { name: "run_file", description: "run", inputSchema: { type: "object" } }], instructions: "GRANT" };
  let answer = async (c) => ({ content: [{ type: "text", text: `answer to ${c.name}` }] });
  const host = hostFrame({
    win, frame, origin: LINUX, grant: () => grant,
    call: (c, signal) => { log.calls.push({ ...c, signal }); return answer(c, signal); },
    ready: (v) => log.ready.push(v), status: (s) => log.status.push(s), show: (on) => log.show.push(on), catalog: (m) => log.catalog.push(m),
    lost: () => log.lost++, unsaid: (c) => log.unsaid.push(c), dropped: (w) => log.dropped.push(w), refused: (w) => log.refused.push(w),
    ...over,
  });
  const hello = (data = { hello: { v: 1 } }, origin = LINUX, source = contentWindow) => { for (const f of listeners) f({ data, origin, source }); };
  const fromFrame = (m) => framePort.postMessage(m);
  return { host, posted, seen, log, hello, fromFrame, grant, setAnswer: (f) => (answer = f), contentWindow, listeners, port: () => framePort };
}

// ---- the handshake: exact origin and window, one version, one key
{
  const t = setup();
  t.hello({ hello: { v: 1 } }, "https://evil.example");
  t.hello({ hello: { v: 1 } }, "https://dev.sagebrush.space");
  t.hello({ hello: { v: 1 } }, `${LINUX}.evil.example`);
  t.hello({ hello: { v: 1 } }, "null");
  t.hello({ hello: { v: 1 } }, LINUX, { postMessage() {} });
  t.hello({ hello: { v: 1 } }, LINUX, null);
  t.hello({ hello: { v: 2 } });
  t.hello({ hello: { v: 1, x: 1 } });
  t.hello({ hello: { v: 1 }, connect: { v: 1 } });
  t.hello("hello");
  t.hello(null);
  ok(t.posted.length === 0 && !t.host.connected(), "hello from another origin, another window (or none), another version, or with other keys: ignored, no port handed over", t.posted);
  // (a turn asked for before the frame is connected: kept until it is)
  const early = t.host.turn({ chat: "c1", agent: "claude", model: "claude-opus-5-6", effort: "high", prompt: "hi" }, () => {});
  t.hello();
  ok(t.posted.length === 1 && JSON.stringify(t.posted[0].m) === JSON.stringify({ connect: { v: FRAME_PROTOCOL } }) && t.posted[0].origin === LINUX && t.posted[0].n === 1 && t.host.connected(), "the frame's hello: connect posted to that window, its target exactly the Linux origin, with one port", t.posted);
  await tick();
  ok(JSON.stringify(t.seen[0]) === JSON.stringify({ grant: t.grant }) && t.seen[1]?.turn?.chat === "c1" && t.seen[1].turn.agent === "claude" && t.seen[1].turn.model === "claude-opus-5-6" && t.seen[1].turn.effort === "high", "the grant first, then what was asked before the frame connected", t.seen);
  ok(early.steer("x") === false, "no steer before the frame says the turn takes one");
}

// ---- the look: after the grant, before anything asked for; again when it changes, and to a frame that loads again
{
  let look = { light: false, colors: { background: "#0e1116" } }, dressed = 0;
  const t = setup({ look: () => look, dressed: () => dressed++ });
  t.host.relook();
  t.host.terminal();
  t.hello(); await tick();
  ok(JSON.stringify(t.seen.map((m) => Object.keys(m)[0])) === '["grant","look","terminal"]' && JSON.stringify(t.seen[1].look) === JSON.stringify(look), "the look goes right after the grant, before what was asked for", t.seen);
  look = { light: true, colors: { background: "#ffffff" } };
  t.host.relook(); await tick();
  ok(t.seen.at(-1).look?.light === true && t.seen.length === 4, "  ...and again when it changes");
  t.fromFrame({ dressed: {} }); t.fromFrame({ dressed: { x: 1 } }); await tick();
  ok(dressed === 1 && t.log.dropped.join() === "malformed dressed", "  ...the frame's answer to it, and no other", [dressed, t.log.dropped]);
  t.seen.length = 0; t.hello(); await tick();
  ok(t.seen[1]?.look?.light === true, "  ...a frame that loads again is told it");
}

// ---- Linux's memory: the size chosen goes before anything that starts it; none chosen: nothing said; and what the frame says
{
  let mib = 1024; const said = [];
  const t = setup({ memory: () => mib, sized: (m) => said.push(m) });
  t.host.resize();
  t.host.terminal();
  t.hello(); await tick();
  ok(JSON.stringify(t.seen.map((m) => Object.keys(m)[0])) === '["grant","memory","terminal"]' && t.seen[1].memory.mib === 1024, "the memory chosen for Linux goes before what starts it", t.seen);
  mib = 0; t.host.resize(); await tick();
  ok(JSON.stringify(t.seen.at(-1)) === '{"memory":{"mib":0}}', "  ...and again when it changes, also back to the device's own", t.seen.at(-1));
  t.seen.length = 0; t.hello(); await tick();
  ok(!t.seen.some((m) => m.memory), "  ...none chosen: nothing is said (an older frame would refuse it)", t.seen);
  const good = { sizes: [512, 2048], asked: 0, runs: null };
  t.fromFrame({ memory: good }); t.fromFrame({ memory: { sizes: [512], asked: 512, runs: 512 } }); await tick();
  ok(said.length === 2 && JSON.stringify(said[0]) === JSON.stringify(good) && said[1].runs === 512, "  ...the frame's word on it", said);
  const bad = [{ ...good, sizes: [] }, { ...good, sizes: ["512"] }, { ...good, sizes: Array(9).fill(512) }, { ...good, sizes: 512 }, { ...good, asked: null }, { ...good, runs: "<b>" }, { ...good, runs: 0.5 }, { ...good, x: 1 }, { sizes: [512] }];
  for (const m of bad) t.fromFrame({ memory: m }); await tick();
  ok(said.length === 2 && t.log.dropped.length === bad.length, "  ...and nothing else", [said.length, t.log.dropped]);
}

// ---- the port: malformed messages refused, never acted on
{
  const t = setup();
  t.hello();
  await tick();
  const emitted = [];
  t.host.turn({ chat: "c1", agent: "claude", model: "", effort: "", prompt: "hi" }, (d) => emitted.push(d));
  await tick();
  const turnId = t.seen.find((m) => m.turn)?.turn.id;
  const before = t.seen.filter((m) => m.refused).length;
  const bad = [
    "x", null, [], {}, { a: 1, b: 2 }, { nope: {} },
    { ready: { v: 2, claude: "2.1.354", codex: "0.177.4" } }, { ready: { v: 1, claude: "<b>", codex: "0.177.4" } },
    { status: { text: "x".repeat(2001), frac: null, short: "" } }, { status: { text: "", frac: 2, short: "" } },
    { show: { on: "yes" } },
    { event: { turn: turnId, draft: { type: "artifact", id: "x", kind: "markdown", title: "t", body: "<script>" } } },
    { event: { turn: turnId, draft: { type: "attention", id: "a", kind: "question", state: "open", title: "Allow?" } } },
    { event: { turn: turnId, draft: { type: "text_delta", message: "m", revision: 1, text: "x", html: "<img onerror>" } } },
    { event: { turn: turnId, draft: { type: "turn_finished", outcome: "won" } } },
    { event: { turn: 999, draft: { type: "turn_started" } } },
    { catalog: { codex: [{ slug: "$(id)", name: "x", efforts: [], isDefault: false, defaultEffort: null }] } },
    { call: { id: 1, chat: "c1", actor: "agent:root", name: "read", args: {} } },
    { call: { id: 1, chat: "../c1", actor: ACTOR.claude, name: "read", args: {} } },
    { call: { id: 1, chat: "c1", actor: ACTOR.claude, name: "Read Me", args: {} } },
    { call: { id: 1, chat: "c1", actor: ACTOR.claude, name: "read", args: ["browser:/x"] } },
    { call: { id: 1, chat: "c1", actor: ACTOR.claude, name: "read", args: { path: "x".repeat(5 << 20) } } },
  ];
  for (const m of bad) t.fromFrame(m);
  await tick(20);
  const refused = t.seen.filter((m) => m.refused).length - before;
  ok(refused === bad.length, `${bad.length} malformed messages from the frame: each refused`, { refused, dropped: t.log.dropped });
  ok(t.log.calls.length === 0 && emitted.length === 0 && t.log.ready.length === 0 && t.log.status.length === 0 && t.log.show.length === 0 && t.log.catalog.length === 0, "  ...and none acted on: no call, event, status, panel or catalog", { calls: t.log.calls.length, emitted });
  ok(t.seen.every((m) => !m.result), "  ...no tool answer for a malformed call");
}

// ---- a picture Codex drew: judged and kept by the page, then its step's end says where it is; the turn's end waits for it
{
  const asked = [], kept = [];
  let keep = async () => ({ path: `/Attachments/c1/drawn-${kept.length}.png`, w: 3, h: 2 });
  const t = setup({ drewMs: 300, drew: async (chat, bytes) => { asked.push([chat, bytes.length]); const r = await keep(bytes); kept.push(r); return r; } });
  t.hello(); await tick();
  const begin = async (agent = "codex", chat = "c1") => { const got = []; t.host.turn({ chat, agent, model: "", effort: "", prompt: "draw" }, (d) => got.push(d)); await tick(); return { got, id: t.seen.findLast((m) => m.turn).turn.id }; };
  const start = (id, call) => t.fromFrame({ event: { turn: id, draft: { type: "tool_call_started", call, tool: "Drew a picture" } } });
  const pic = (id, call, n = 4) => t.fromFrame({ drew: { turn: id, call, bytes: new Uint8Array(n) } });
  const end = (id, call, status = "ok") => t.fromFrame({ event: { turn: id, draft: { type: "tool_call_finished", call, status, duration_ms: 5, summary: "a numbat", body: "a numbat" } } });
  const over = (id, outcome = "completed") => t.fromFrame({ event: { turn: id, draft: { type: "turn_finished", outcome } } });
  const say = (id, text) => t.fromFrame({ event: { turn: id, draft: { type: "text_delta", message: "m", revision: 1, text } } });
  const ends = (got) => got.filter((d) => d.type === "tool_call_finished"), last = (got) => got.at(-1)?.type;

  const a = await begin();
  let free; keep = () => new Promise((r) => (free = r));
  start(a.id, "x"); pic(a.id, "x"); end(a.id, "x"); say(a.id, "there"); over(a.id);
  await tick(30);
  ok(ends(a.got).length === 0 && last(a.got) === "text_delta" && t.host.running().length === 1, "a picture being kept: its step hasn't ended yet, nor its turn", a.got);
  free({ path: "/Attachments/c1/drawn-1.png", w: 3, h: 2 });
  await tick(30);
  ok(JSON.stringify(ends(a.got)) === JSON.stringify([{ type: "tool_call_finished", call: "x", status: "ok", duration_ms: 5, summary: "a numbat", body: "a numbat", picture: { path: "/Attachments/c1/drawn-1.png", w: 3, h: 2 } }]) && last(a.got) === "turn_finished" && asked.join() === "c1,4" && t.host.running().length === 0, "  ...kept: the step says where it is and its size, not its bytes; then the turn ends", a.got);

  const b = await begin();
  keep = async () => ({ why: "drawn, but it isn't a picture that can be shown here" });
  start(b.id, "x"); pic(b.id, "x"); end(b.id, "x"); await tick(20);
  ok(ends(b.got)[0]?.status === "error" && ends(b.got)[0].summary === "drawn, but it isn't a picture that can be shown here" && /^a numbat\n\n── output ──\ndrawn, but/.test(ends(b.got)[0].body) && !("picture" in ends(b.got)[0]), "one the page doesn't take: its step says why", ends(b.got));
  keep = async () => { throw Object.assign(new Error("/private/path"), { code: "quota" }); };
  start(b.id, "y"); pic(b.id, "y"); end(b.id, "y"); await tick(20);
  ok(ends(b.got)[1]?.summary === "drawn, but it couldn't be kept here (quota)", "one that couldn't be saved: said, by the error's code alone", ends(b.got)[1]);
  keep = () => new Promise(() => {});
  start(b.id, "z"); pic(b.id, "z"); end(b.id, "z"); over(b.id); await tick(500);
  ok(ends(b.got)[2]?.summary === "drawn, but it couldn't be kept here" && last(b.got) === "turn_finished", "one whose saving never ends: the turn ends all the same", b.got.slice(-2));

  keep = async () => ({ path: "/Attachments/c1/drawn-9.png", w: 3, h: 2 });
  let n = asked.length;
  const c = await begin();
  start(c.id, "x"); start(c.id, "y"); pic(c.id, "x"); end(c.id, "y"); end(c.id, "x"); pic(c.id, "x"); end(c.id, "x", "error"); pic(c.id, "x"); over(c.id, "interrupted"); await tick(20);
  ok(asked.length === n && ends(c.got).length === 3 && ends(c.got).every((d) => !d.picture), "a picture for another call than the one that ends next, for one that failed, or for none: never kept", [asked.length - n, ends(c.got)]);
  const was = t.log.dropped.length, d = await begin("claude", "c2");
  pic(d.id, "x"); pic(999, "x"); pic(c.id, "x"); await tick(20);
  ok(t.log.dropped.length === was + 3 && asked.length === n, "a picture in a turn of Claude's, in one there isn't, or in one that has ended: refused", t.log.dropped.slice(was));
  const e = await begin(), bad = [{ turn: e.id, call: "x", bytes: "iVBORw0KGgo=" }, { turn: e.id, call: "x", bytes: new Uint8Array(DRAWN_MAX + 1) }, { turn: e.id, call: "x", bytes: new Uint8Array(4), path: "/x.png" }, { turn: e.id, call: 1, bytes: new Uint8Array(4) }];
  for (const m of bad) t.fromFrame({ drew: m });
  await tick(20);
  ok(t.log.dropped.slice(was + 3).join() === bad.map(() => "malformed drew").join(), "one that isn't bytes, is too large, or names a file: refused", t.log.dropped.slice(was + 3));
  for (let i = 0; i <= MAX_DRAWN; i++) { start(e.id, `k${i}`); pic(e.id, `k${i}`); end(e.id, `k${i}`); }
  over(e.id); await tick(60);
  ok(ends(e.got).filter((x) => x.picture).length === MAX_DRAWN && ends(e.got).filter((x) => x.status === "error").length === 1 && last(e.got) === "turn_finished", `more than ${MAX_DRAWN} in one turn: the rest said, not kept`, ends(e.got).length);
  const old = setup(); old.hello(); await tick();
  const seen = []; old.host.turn({ chat: "c1", agent: "codex", model: "", effort: "", prompt: "draw" }, (x) => seen.push(x)); await tick();
  const oid = old.seen.findLast((m) => m.turn).turn.id;
  old.fromFrame({ event: { turn: oid, draft: { type: "tool_call_started", call: "x", tool: "Drew a picture" } } }); old.fromFrame({ drew: { turn: oid, call: "x", bytes: new Uint8Array(4) } }); old.fromFrame({ event: { turn: oid, draft: { type: "tool_call_finished", call: "x", status: "ok", duration_ms: 5 } } }); await tick(20);
  ok(ends(seen)[0]?.status === "ok" && old.log.dropped.length === 1, "a page that keeps none: the step alone", [seen, old.log.dropped]);
}

// ---- the grant: only a granted tool, only during a running turn of that chat's agent
{
  const t = setup();
  t.hello();
  await tick();
  const call = async (c) => { t.fromFrame({ call: c }); await tick(10); return t.seen.filter((m) => m.result).at(-1)?.result; };
  let r = await call({ id: 1, chat: "c1", actor: ACTOR.claude, name: "read", args: { path: "browser:/a" } });
  ok(r?.id === 1 && r.isError && /only during a turn/.test(r.content[0].text) && t.log.calls.length === 0, "a granted tool with no running turn: refused, never asked of the page's tools", r);
  const emitted = [];
  const turn = t.host.turn({ chat: "c1", agent: "claude", model: "", effort: "", prompt: "hi" }, (d) => emitted.push(d));
  await tick();
  const turnId = t.seen.find((m) => m.turn)?.turn.id;
  r = await call({ id: 2, chat: "c1", actor: ACTOR.claude, name: "write", args: { path: "browser:/a", content: "x" } });
  ok(r?.id === 2 && r.isError && /no tool write/.test(r.content[0].text) && t.log.calls.length === 0, "a tool outside the grant, during the turn: refused, never asked", r);
  r = await call({ id: 3, chat: "c2", actor: ACTOR.claude, name: "read", args: { path: "browser:/a" } });
  ok(r?.isError && t.log.calls.length === 0, "a call for another chat (no turn running there): refused", r);
  r = await call({ id: 4, chat: "c1", actor: ACTOR.codex, name: "read", args: { path: "browser:/a" } });
  ok(r?.isError && t.log.calls.length === 0, "a call by the other agent's actor in a Claude turn: refused", r);
  r = await call({ id: 5, chat: "c1", actor: ACTOR.claude, name: "read", args: { path: "browser:/a" } });
  ok(r?.id === 5 && !r.isError && r.content[0].text === "answer to read" && t.log.calls.length === 1 && t.log.calls[0].chat === "c1" && t.log.calls[0].agent === "claude" && t.log.calls[0].actor === ACTOR.claude && JSON.stringify(t.log.calls[0].args) === JSON.stringify({ path: "browser:/a" }), "a granted call during the turn: asked of the page's tools with its chat, agent and actor; the answer goes back", { r, call: t.log.calls[0] });
  // (an answer is bounded: text cut, an image only as PNG or JPEG base64, at most 8 parts)
  t.setAnswer(async () => ({ content: [{ type: "text", text: "y".repeat((4 << 20) + 10) }, { type: "image", data: "AAAA", mimeType: "image/svg+xml" }, { type: "image", data: "not base64!", mimeType: "image/png" }, { type: "image", data: "iVBORw0KGgo=", mimeType: "image/png" }, { type: "html", text: "<b>" }] }));
  r = await call({ id: 6, chat: "c1", actor: ACTOR.claude, name: "read", args: { path: "browser:/a" } });
  ok(r?.content.length === 2 && r.content[0].text.endsWith("[cut at 4 MiB]") && r.content[0].text.length < (4 << 20) + 40 && r.content[1].type === "image" && r.content[1].mimeType === "image/png", "the page's answer bounded: text cut at 4 MiB, an SVG, a non-base64 image and an unknown part dropped", r?.content.map((c) => [c.type, c.mimeType, (c.text ?? c.data).length]));
  t.setAnswer(async () => { throw new Error("boom"); });
  r = await call({ id: 7, chat: "c1", actor: ACTOR.claude, name: "read", args: { path: "browser:/a" } });
  ok(r?.isError && r.content[0].text === "boom", "a tool that throws: an error answer, never a hang");
  // (a call still running when its turn ends: aborted, answered as such)
  let signal = null;
  t.setAnswer((c, s) => { signal = s; return new Promise((res) => setTimeout(() => res({ content: [{ type: "text", text: "late" }] }), 40)); });
  t.fromFrame({ call: { id: 8, chat: "c1", actor: ACTOR.claude, name: "run_file", args: { path: "/x.py" } } });
  await tick(5);
  t.fromFrame({ event: { turn: turnId, draft: { type: "turn_finished", outcome: "completed" } } });
  await tick(60);
  r = t.seen.filter((m) => m.result).at(-1)?.result;
  ok(signal?.aborted === true && r?.id === 8 && r.isError && /turn ended/.test(r.content[0].text), "a call running when its turn ends: its signal aborted, answered as ended", r);
  ok(emitted.at(-1)?.type === "turn_finished" && await Promise.race([turn.done.then(() => true), tick(20).then(() => false)]), "turn_finished: the turn's done resolves");
  r = await call({ id: 9, chat: "c1", actor: ACTOR.claude, name: "read", args: { path: "browser:/a" } });
  ok(r?.isError && /only during a turn/.test(r.content[0].text), "after the turn: refused again");
  t.fromFrame({ event: { turn: turnId, draft: { type: "text_delta", message: "m", revision: 1, text: "after" } } });
  await tick();
  ok(!emitted.some((d) => d.text === "after"), "an event for a finished turn: refused");
}

// ---- calls bound to the port the turn was sent on (SEC): a chat's turn sent on this port, and no other
{
  const t = setup();
  // (a turn asked for before the frame said hello: sent on the port the hello hands over, and its calls answered there)
  const early = t.host.turn({ chat: "c3", agent: "claude", model: "", effort: "", prompt: "hi" }, () => {});
  t.hello();
  await tick();
  const call = async (c) => { t.fromFrame({ call: c }); await tick(10); return t.seen.filter((m) => m.result).at(-1)?.result; };
  let r = await call({ id: 1, chat: "c3", actor: ACTOR.claude, name: "read", args: { path: "browser:/a" } });
  ok(r?.id === 1 && !r.isError && t.log.calls.length === 1, "a turn sent on the port when it was handed over: its calls answered", r);
  // (the frame says hello again (reloaded): a new port; the turn sent on the old one has ended, and a call naming its chat
  //  on the new port is refused, as is one naming a chat with no turn sent on this port)
  t.hello();
  await tick();
  r = await call({ id: 2, chat: "c3", actor: ACTOR.claude, name: "read", args: { path: "browser:/a" } });
  ok(r?.isError && /only during a turn/.test(r.content[0].text) && t.log.calls.length === 1, "after a new port: a call for a chat whose turn was sent on the old one, refused", r);
  t.host.turn({ chat: "c4", agent: "claude", model: "", effort: "", prompt: "hi" }, () => {});
  await tick();
  r = await call({ id: 3, chat: "c5", actor: ACTOR.claude, name: "read", args: { path: "browser:/a" } });
  ok(r?.isError && t.log.calls.length === 1, "a call naming a chat with no turn sent on this port: refused, never asked", r);
  r = await call({ id: 4, chat: "c4", actor: ACTOR.claude, name: "read", args: { path: "browser:/a" } });
  ok(r?.id === 4 && !r.isError && t.log.calls.length === 2 && t.log.calls[1].chat === "c4", "a call for the chat whose turn was sent on this port: answered", r);
  void early;
}

// ---- a turn's events, steer and Stop
{
  const t = setup();
  t.hello();
  await tick();
  const emitted = [];
  const turn = t.host.turn({ chat: "c3", agent: "codex", model: "gpt-x", effort: "bad effort", prompt: "go" }, (d) => emitted.push(d));
  await tick();
  const sent = t.seen.find((m) => m.turn)?.turn;
  ok(sent?.agent === "codex" && sent.model === "gpt-x" && sent.effort === "", "the turn sent: its agent and model; a thinking level that isn't a plain word sent as none", sent);
  const id = sent.id;
  for (const draft of [{ type: "turn_started" }, { type: "turn_info", model: "gpt-x", effort: "high" }, { type: "thinking_delta", text: "hmm" }, { type: "message_revised", message: "m1", revision: 1 }, { type: "text_delta", message: "m1", revision: 1, text: "hello" },
    { type: "tool_call_started", call: "t1", tool: "Read", name: "Read", summary: "browser:/a" }, { type: "tool_call_finished", call: "t1", status: "ok", summary: "browser:/a", body: "x", body_cut: false, duration_ms: 5 },
    { type: "turn_usage", usage: { input_tokens: 1, output_tokens: 2, cache_read_tokens: 0 } }]) t.fromFrame({ event: { turn: id, draft } });
  await tick(10);
  ok(emitted.length === 8 && emitted[6].body_cut === undefined && emitted.every((d) => typeof d.type === "string"), "eight events of a turn reach the chat, rebuilt from their checked fields", emitted);
  ok(turn.steer("more") === false, "before the frame says the turn takes steers: refused (queued by the session instead)");
  t.fromFrame({ steerable: { turn: id, on: true } });
  await tick();
  ok(turn.steer("more") === false && !t.seen.some((m) => m.steer), "a frame that doesn't say what becomes of a steer (an older one): none is sent to it");
  t.fromFrame({ tells: { steers: true } });
  await tick();
  const told = [], steer = (text) => { const g = turn.steer(text); void Promise.resolve(g).then((ok) => told.push([text, ok])); return g; };
  const steered = steer("more");
  await tick();
  ok(steered instanceof Promise && JSON.stringify(t.seen.at(-1)) === JSON.stringify({ steer: { turn: id, n: 1, text: "more" } }) && !told.length, "once steerable: the steer goes to the frame, numbered, and isn't said to be delivered yet", told);
  steer("and more"); steer("the last");
  t.fromFrame({ steered: { turn: id, n: 2, ok: false } }); t.fromFrame({ steered: { turn: id, n: 1, ok: true } }); t.fromFrame({ steered: { turn: id, n: 1, ok: false } }); t.fromFrame({ steered: { turn: id, n: 9, ok: true } });
  await tick();
  ok(JSON.stringify(told) === JSON.stringify([["and more", false], ["more", true]]), "each is delivered, or not, as the frame says of its number, once", told);
  for (const bad of [{ turn: id, n: 3 }, { turn: id, n: 3, ok: "yes" }, { turn: id, n: -1, ok: true }, { turn: id, n: 3, ok: true, x: 1 }]) t.fromFrame({ steered: bad });
  t.fromFrame({ tells: { steers: false } });
  await tick();
  ok(told.length === 2 && t.log.dropped.length === 5, "a malformed word of one: refused, and it says nothing", [told, t.log.dropped]);
  turn.interrupt();
  await tick();
  ok(JSON.stringify(t.seen.at(-1)) === JSON.stringify({ interrupt: { turn: id } }), "Stop: interrupt sent");
  ok(t.host.running().length === 0, "  ...and from then on it isn't a running turn that a reload would stop");
  t.host.close();
  await tick();
  ok(JSON.stringify(told.at(-1)) === JSON.stringify(["the last", false]) && told.length === 3, "the frame closed before it said anything of a steer: not delivered", told);
}

// ---- what may not go (somebody is signing out): it waits here, and the frame is told to give nothing new
{
  let may = false;
  const t = setup({ may: () => may }), ended = [];
  const kinds = () => t.seen.map((m) => Object.keys(m)[0]).join();
  t.host.turn({ chat: "c1", agent: "claude", model: "", effort: "", prompt: "asked before" }, (d) => ended.push(d));
  t.hello();
  t.fromFrame({ tells: { steers: true } });
  await tick();
  ok(kinds() === "grant,hold" && t.seen.at(-1).hold.on === true, "the frame connects while nothing may go: the turn waits, and the frame is told", t.seen);
  t.host.terminal(); t.host.clear("c9"); t.host.release?.();
  await tick();
  ok(kinds() === "grant,hold,clear", "...nor does its terminal start, but a chat is forgotten at once; said once", kinds());
  may = true; t.host.release?.();
  await tick();
  ok(kinds() === "grant,hold,clear,hold,turn,terminal" && t.seen[3].hold.on === false, "it may again: the frame is told, and what waited goes, in order", kinds());
  const id = t.seen.find((m) => m.turn).turn.id;
  t.fromFrame({ steerable: { turn: id, on: true } });
  await tick();
  // (no release yet: asked as each goes out)
  may = false;
  const h = t.host.turn({ chat: "c2", agent: "claude", model: "", effort: "", prompt: "asked after" }, (d) => ended.push(d));
  await tick();
  ok(!t.seen.some((m) => m.turn?.chat === "c2") && t.seen.at(-1).hold?.on === true, "from then on nothing goes, though nobody has said so to the port yet", t.seen.slice(-2));
  h.interrupt();
  ok(ended.at(-1)?.outcome === "interrupted", "...one stopped while it waits ends");
  t.host.turn({ chat: "c3", agent: "claude", model: "", effort: "", prompt: "asked last" }, (d) => ended.push(d));
  t.host.close("Linux in this tab was closed.");
  may = true; t.host.release?.();
  await tick();
  ok(!t.seen.some((m) => /asked (after|last)/.test(m.turn?.prompt ?? "")) && ended.at(-1)?.type === "turn_finished" && ended.at(-1).outcome === "error", "...and the frame closed meanwhile: what waited never goes, its turn ends", ended.slice(-2));
}
{
  const said = [], t = setup({ lasts: (on) => said.push(on) });
  t.hello();
  for (const m of [{ on: false }, { on: true }, { on: 0 }, {}, { on: false, x: 1 }]) t.fromFrame({ lasts: m });
  await tick();
  ok(said.join() === "false,true" && t.log.dropped.join() === "malformed lasts,malformed lasts,malformed lasts", "whether this browser keeps what is made in Linux: told as the frame says it; a malformed word of it refused", [said, t.log.dropped]);
}
{
  let may = true;
  const t = setup({ may: () => may });
  t.hello(); t.fromFrame({ tells: { steers: true } });
  await tick();
  const turn = t.host.turn({ chat: "c1", agent: "claude", model: "", effort: "", prompt: "go" }, () => {});
  await tick();
  const id = t.seen.find((m) => m.turn).turn.id;
  t.fromFrame({ steerable: { turn: id, on: true } });
  await tick();
  may = false;
  ok(turn.steer("no") === false, "a steer while nothing may go: not taken");
  turn.interrupt();
  await tick();
  ok(JSON.stringify(t.seen.at(-1)) === JSON.stringify({ interrupt: { turn: id } }), "...but Stop goes at once");
}
// (the frame loads again meanwhile: a turn that waited is ended here, a word to one not delivered, so neither goes to the
//  new frame once it may; the terminal the person asked for does)
{
  let may = true;
  const t = setup({ may: () => may }), ended = [], told = [];
  const goes = () => t.seen.map((m) => Object.keys(m)[0]).join();
  may = false;
  t.host.turn({ chat: "c1", agent: "claude", model: "", effort: "", prompt: "asked before" }, (d) => ended.push(d));
  t.hello(); t.fromFrame({ tells: { steers: true } });
  await tick();
  t.host.terminal();
  t.hello(); t.fromFrame({ tells: { steers: true } });
  await tick();
  const said = ended.map((d) => d.message ?? d.outcome).join();
  may = true; t.host.release();
  await tick();
  ok(said === "Linux in this tab restarted; this turn stopped.,error" && goes() === "grant,hold,grant,hold,hold,terminal", "a frame that loads again while nothing may go: the turn that waited is said to have stopped, and never goes; the terminal does", { said, goes: goes() });
  const turn = t.host.turn({ chat: "c1", agent: "claude", model: "", effort: "", prompt: "go" }, () => {});
  await tick();
  t.fromFrame({ steerable: { turn: t.seen.at(-1).turn.id, on: true } });
  await tick();
  let read;
  void turn.steer("a word", new Promise((r) => (read = r))).then((x) => told.push(x));
  may = false; read({ pictures: [], left: [] });
  await tick();
  t.hello();
  await tick();
  may = true; t.host.release();
  await tick();
  ok(told.join() === "false" && !t.seen.some((m) => m.steer), "...a word to a running turn that waited: not delivered, and never sent", { told, goes: goes() });
  t.host.close();
}
{
  const t = setup(), emitted = [];
  t.hello();
  await tick();
  const turn = t.host.turn({ chat: "c3", agent: "codex", model: "", effort: "", prompt: "go" }, (d) => emitted.push(d));
  await tick();
  const id = t.seen.find((m) => m.turn)?.turn.id;
  turn.interrupt();
  await tick();
  t.fromFrame({ event: { turn: id, draft: { type: "turn_finished", outcome: "interrupted" } } });
  await tick();
  ok(emitted.at(-1)?.outcome === "interrupted" && t.host.running().length === 0, "  ...and the frame's turn_finished ends it");
  // (one turn per chat: a second turn in a chat stops the first)
  const e1 = [], e2 = [];
  t.host.turn({ chat: "c4", agent: "claude", model: "", effort: "", prompt: "a" }, (d) => e1.push(d));
  t.host.turn({ chat: "c4", agent: "claude", model: "", effort: "", prompt: "b" }, (d) => e2.push(d));
  await tick();
  ok(e1.at(-1)?.type === "turn_finished" && e1.at(-1).outcome === "interrupted" && JSON.stringify(t.host.running()) === JSON.stringify(["c4"]), "a second turn in the same chat: the first stopped");
  // (the frame loaded again: its running turns end here, said)
  t.hello();
  await tick();
  ok(e2.at(-2)?.type === "turn_error" && e2.at(-1)?.type === "turn_finished" && e2.at(-1).outcome === "error" && t.log.lost === 1 && t.host.running().length === 0, "a second hello (the frame reloaded): its running turns end with an error, and the page is told", e2.slice(-2));
  ok(t.posted.length === 2 && t.posted[1].origin === LINUX && t.posted[1].n === 1, "  ...and it gets a new port, again only at the Linux origin");
  t.host.close();
  ok(t.listeners.size === 0, "close: the window listener removed");
}

// ---- other messages: status, panel, catalog
{
  const t = setup();
  t.hello();
  await tick();
  t.fromFrame({ ready: { v: 1, claude: "2.1.354", codex: "0.177.4" } });
  t.fromFrame({ status: { text: "Starting Linux…", frac: 0.08, short: "starting" } });
  t.fromFrame({ show: { on: true } });
  t.fromFrame({ catalog: { codex: [{ slug: "gpt-5.6-codex", name: "GPT-5.6 Codex", efforts: ["low", "high"], isDefault: true, defaultEffort: "high" }] } });
  await tick();
  ok(JSON.stringify(t.log.ready) === JSON.stringify([{ claude: "2.1.354", codex: "0.177.4" }]) && t.log.status[0]?.short === "starting" && t.log.show[0] === true && t.log.catalog[0]?.[0]?.slug === "gpt-5.6-codex", "ready (the pinned versions), status, show and Codex's catalog reach the page", t.log);
  t.host.terminal(); t.host.clear("c9"); t.host.clear("../x");
  await tick();
  ok(t.seen.some((m) => m.terminal) && t.seen.some((m) => m.clear?.chat === "c9") && !t.seen.some((m) => m.clear?.chat === "../x"), ">_ and clear go to the frame (a chat id that isn't one, never)");
}

// ---- a prompt the frame would refuse (over 1 MiB, or empty): the turn ends here, said, never left running
{
  const t = setup();
  t.hello();
  await tick();
  for (const [what, prompt] of [["1,048,577 characters", "x".repeat((1 << 20) + 1)], ["no characters", ""]]) {
    const emitted = [];
    const turn = t.host.turn({ chat: "c1", agent: "claude", model: "", effort: "", prompt }, (d) => emitted.push(d));
    await tick();
    const done = await Promise.race([turn.done.then(() => true), tick(20).then(() => false)]);
    ok(done && emitted.some((d) => d.type === "turn_error") && emitted.at(-1)?.type === "turn_finished" && emitted.at(-1).outcome === "error" && !t.seen.some((m) => m.turn) && t.host.running().length === 0, `a prompt of ${what}: an error and turn_finished, done resolved, nothing sent, nothing running`, emitted);
  }
  const emitted = [];
  t.host.turn({ chat: "c1", agent: "claude", model: "", effort: "", prompt: "x".repeat(1 << 20) }, (d) => emitted.push(d));
  await tick();
  ok(t.seen.filter((m) => m.turn).length === 1 && !emitted.some((d) => d.type === "turn_error"), "a prompt of exactly 1 MiB: sent");
}

// ---- an answer only on the port its call came from: a call from a port replaced meanwhile is never answered on the new one
{
  const t = setup();
  t.hello();
  await tick();
  t.host.turn({ chat: "c1", agent: "claude", model: "", effort: "", prompt: "one" }, () => {});
  await tick();
  const release = [];
  t.setAnswer(() => new Promise((res) => release.push(res)));
  t.fromFrame({ call: { id: 1, chat: "c1", actor: ACTOR.claude, name: "read", args: { path: "browser:/a" } } });
  await tick();
  // (the frame reloads: a new port, its call numbers from 1 again)
  t.hello();
  await tick();
  const from = t.seen.length;
  t.host.turn({ chat: "c1", agent: "claude", model: "", effort: "", prompt: "two" }, () => {});
  await tick();
  t.fromFrame({ call: { id: 1, chat: "c1", actor: ACTOR.claude, name: "read", args: { path: "browser:/b" } } });
  await tick();
  release[0]?.({ content: [{ type: "text", text: "old answer" }] });
  await tick();
  release[1]?.({ content: [{ type: "text", text: "new answer" }] });
  await tick(10);
  const got = t.seen.slice(from).filter((m) => m.result).map((m) => m.result);
  ok(release.length === 2 && got.length === 1 && got[0].id === 1 && !got[0].isError && got[0].content[0].text === "new answer", "the new port gets only its own call's answer (the old call's, ended with its turn, goes nowhere)", got);
}

// ---- Stop before the frame connected: the turn taken out of the queue, never sent
{
  const t = setup();
  const e1 = [];
  const turn = t.host.turn({ chat: "c1", agent: "claude", model: "", effort: "", prompt: "cancelled" }, (d) => e1.push(d));
  turn.interrupt();
  const ended = await Promise.race([turn.done.then(() => true), tick(30).then(() => false)]);
  ok(ended && e1.at(-1)?.type === "turn_finished" && e1.at(-1).outcome === "interrupted" && t.host.running().length === 0, "Stop before the frame connected: interrupted at once, nothing running", e1);
  // (a second turn in a chat whose first is still queued: the first taken out too)
  const e2 = [];
  t.host.turn({ chat: "c2", agent: "claude", model: "", effort: "", prompt: "replaced" }, (d) => e2.push(d));
  t.host.turn({ chat: "c2", agent: "claude", model: "", effort: "", prompt: "kept" }, () => {});
  t.hello();
  await tick();
  ok(JSON.stringify(t.seen.map((m) => Object.keys(m)[0])) === JSON.stringify(["grant", "turn"]) && t.seen[1].turn.prompt === "kept" && e2.at(-1)?.outcome === "interrupted", "once connected: the grant, then only the turn still wanted (no cancelled prompt, no interrupt for it)", t.seen);
}

// ---- when the frame has taken a turn's prompt (accepted): told once, never for a turn that failed before it
{
  const t = setup();
  t.hello();
  await tick();
  let a1 = 0, a2 = 0;
  t.host.turn({ chat: "c1", agent: "claude", model: "", effort: "", prompt: "p" }, () => {}, () => a1++);
  await tick();
  const id1 = t.seen.filter((m) => m.turn).at(-1).turn.id;
  for (const draft of [{ type: "turn_started" }, { type: "turn_info", model: "claude-opus-5-6" }, { type: "thinking_delta", text: "Starting Claude Code in this tab…" }, { type: "turn_error", code: "claude", message: "Couldn't reach Claude Code" }, { type: "turn_finished", outcome: "error" }]) t.fromFrame({ event: { turn: id1, draft } });
  await tick();
  ok(a1 === 0, "a turn that failed while its agent started (before the prompt was taken): not accepted", a1);
  t.host.turn({ chat: "c1", agent: "claude", model: "", effort: "", prompt: "p" }, () => {}, () => a2++);
  await tick();
  const id2 = t.seen.filter((m) => m.turn).at(-1).turn.id;
  t.fromFrame({ event: { turn: id2, draft: { type: "turn_started" } } });
  t.fromFrame({ steerable: { turn: id2, on: true } });
  t.fromFrame({ event: { turn: id2, draft: { type: "message_revised", message: "m", revision: 1 } } });
  t.fromFrame({ event: { turn: id2, draft: { type: "text_delta", message: "m", revision: 1, text: "hi" } } });
  t.fromFrame({ event: { turn: id2, draft: { type: "turn_finished", outcome: "completed" } } });
  await tick();
  ok(a2 === 1, "a turn whose prompt the agent took (steerable, its text, completed): accepted, once", a2);
}

// ---- a message's pictures: which it names (this browser's attachments only), and the port's limits
// ---- My files at /cloud there: offered to a frame that can, each operation checked, answered only while a turn is at work
{
  const ops = [], ends = [], AT = CLOUD_ROOT;
  let on = true, stops = 0, reply = async () => ({ value: 1 });
  const cloud = { on: () => on, says: "CLOUD", op: (f, who) => { ops.push({ ...f, who }); return reply(f); }, stopping: () => stops++, ended: (cut, left, more) => ends.push([cut, left.map((w) => w.chat).join(), ...(more ? ["more"] : [])]) };
  const make = () => { const t = setup({ cloud }); t.hello(); return t; };
  const filed = (t) => t.seen.filter((m) => m.filed).map((m) => m.filed), J = JSON.stringify;
  const start = (t, chat = "c1", agent = "claude") => { t.host.turn({ chat, agent, model: "", effort: "", prompt: "hi" }, () => {}); };
  const turnId = (t, chat = "c1") => t.seen.findLast((m) => m.turn?.chat === chat).turn.id;
  // (closed while one is on its way)
  {
    const t = make(); t.fromFrame({ mount: { can: true } }); start(t); await tick();
    let answer; reply = () => new Promise((r) => (answer = r));
    t.fromFrame({ file: { id: 71, op: "list", args: { path: AT } } }); await tick();
    const before = filed(t).length, over = t.host.end("Closed."); await tick();
    const now = filed(t); answer({ value: [] }); await tick();
    t.fromFrame({ left: { ok: true } });
    ok(before === 0 && now.length === 1 && now[0].id === 71 && now[0].code === "EACCES" && filed(t).length === 1 && (await over) === true, "one asked before the frame is closed: refused at once, and once, so that its Linux doesn't wait for it as it writes its disk", now);
    reply = async () => ({ value: 1 }); ops.length = ends.length = 0; stops = 0;
  }
  const end = (t, id, outcome = "completed") => t.fromFrame({ event: { turn: id, draft: { type: "turn_finished", outcome } } });
  const stat = (id, path = AT + "/My files/x") => ({ file: { id, op: "stat", args: { path } } });

  // (a frame from before /cloud: never told of it, its operations refused)
  const old = make(); start(old); await tick();
  old.fromFrame(stat(1)); await tick();
  ok(J(old.seen[0]) === J({ grant: old.grant }) && !old.seen.some((m) => m.mount) && filed(old)[0]?.code === "EACCES" && !ops.length, "a frame that doesn't say it can mount /cloud: not told of it, and nothing answered", old.seen);

  const t = make(); t.fromFrame({ mount: { can: true } }); await tick();
  const g = t.seen.findLast((m) => m.grant).grant;
  ok(g.instructions === "GRANT CLOUD" && J(g.tools) === J(t.grant.tools) && J(t.seen.at(-1)) === J({ mount: { on: true } }), "one that can: told it's on, with the line about it among the instructions", t.seen);
  t.fromFrame(stat(1)); await tick();
  ok(filed(t)[0]?.code === "EACCES" && !ops.length, "no turn at work: refused, the page's files not asked");
  start(t); await tick();
  t.fromFrame(stat(2)); await tick();
  ok(J(filed(t)[1]) === J({ id: 2, value: 1 }) && J(ops) === J([{ op: "stat", args: { path: AT + "/My files/x" }, who: [{ chat: "c1", agent: "claude", actor: "agent:claude-in-browser" }] }]), "a turn at work: answered, for that chat and agent", ops);
  reply = async () => ({ bytes: new Uint8Array([1, 2]) });
  t.fromFrame({ file: { id: 3, op: "read", args: { h: 1, pos: 0, max: 10 } } });
  t.fromFrame({ file: { id: 4, op: "write", args: { h: 1, pos: 0 }, body: new Uint8Array([7]) } }); await tick();
  ok(filed(t)[2].bytes instanceof Uint8Array && filed(t)[2].bytes.length === 2 && ops[2].body?.[0] === 7, "bytes both ways");
  reply = async () => ({ code: "ENOENT", message: "no such file" });
  t.fromFrame(stat(5)); await tick();
  reply = async () => { throw new Error("broke"); };
  t.fromFrame(stat(6)); await tick();
  ok(J(filed(t).slice(-2)) === J([{ id: 5, code: "ENOENT", message: "no such file" }, { id: 6, code: "EIO", message: "broke" }]), "an operation's error, by its name; one that threw: EIO", filed(t).slice(-2));
  reply = async () => ({ value: 1 });

  // (malformed: refused, never asked of the page's files)
  const F = (op, args, more = {}) => ({ file: { id: 9, op, args, ...more } }), P = AT + "/My files/x", b = new Uint8Array(1);
  const bad = [F("exec", { path: P }), F("constructor", {}), F("stat", {}), F("stat", { path: P, more: 1 }), F("stat", { path: "/etc/passwd" }), F("stat", { path: AT + "y" }), F("stat", { path: AT + "/../x" }), F("stat", { path: AT + "//x" }), F("stat", { path: AT + "/./x" }), F("stat", { path: AT + "/x/" }), F("stat", { path: AT + "/a\0b" }), F("stat", { path: AT + "/" + "x".repeat(4096) }), F("stat", { path: 7 }),
    F("rename", { from: P, to: "/tmp/x" }), F("open", { path: P, write: 1, trunc: false }), F("read", { h: 0, pos: 0, max: 1 }), F("read", { h: 1, pos: -1, max: 1 }), F("read", { h: 1, pos: 0, max: (4 << 20) + 1 }), F("read", { h: 1, pos: 0.5, max: 1 }), F("write", { h: 1, pos: 0 }), F("write", { h: 1, pos: 0 }, { body: "text" }), F("write", { h: 1, pos: 0 }, { body: new Uint8Array((4 << 20) + 1) }), F("stat", { path: P }, { body: b }), F("truncate", { path: P, size: -1 }), { file: { op: "stat", args: { path: P } } }, { mount: { can: "yes" } }, { cloud: {} }];
  const n0 = ops.length, d0 = t.log.dropped.length;
  for (const m of bad) t.fromFrame(m);
  await tick(20);
  ok(ops.length === n0 && t.log.dropped.length === d0 + bad.length, `${bad.length} malformed operations (a path outside /cloud or with .. in it, sizes, a body where none goes): refused`, [ops.length - n0, t.log.dropped.length - d0]);

  // (two chats at work; one stopped isn't from then on, and an answer that comes after the last is held back)
  start(t, "c2", "codex"); await tick();
  t.fromFrame(stat(20)); await tick();
  ok(ops.at(-1).who.map((w) => w.actor).join() === "agent:claude-in-browser,agent:codex-in-browser", "two at work: an operation is for both");
  end(t, turnId(t, "c2")); await tick();
  ok(J(ends) === J([[false, "c1"]]), "a turn over: said, with those still at work", ends);
  let let_; reply = () => new Promise((r) => (let_ = () => r({ value: "late" })));
  t.fromFrame(stat(21)); await tick();
  end(t, turnId(t)); await tick();
  let_(); await tick();
  ok(filed(t).at(-1).id === 21 && filed(t).at(-1).code === "EACCES" && J(ends.at(-1)) === J([false, ""]), "an answer that comes once no turn is at work: not given", filed(t).at(-1));
  reply = async () => ({ value: 1 });
  const h = t.host.turn({ chat: "c1", agent: "claude", model: "", effort: "", prompt: "again" }, () => {}); await tick();
  h.interrupt();
  ok(stops === 1, "Stop: said at once, before the turn has ended"); h.interrupt(); ok(stops === 1, "…once");
  const n1 = ops.length;
  t.fromFrame(stat(22)); await tick();
  ok(ops.length === n1 && filed(t).at(-1).code === "EACCES", "Stop: refused from that moment, before the agent has ended");
  end(t, turnId(t), "interrupted"); await tick();
  ok(J(ends.at(-1)) === J([true, ""]), "…and said to have been stopped");

  // (two stopped: the first to end says another is on its way)
  const [one, two] = ["c1", "c2"].map((chat) => t.host.turn({ chat, agent: "claude", model: "", effort: "", prompt: "x" }, () => {})); await tick();
  one.interrupt(); two.interrupt();
  end(t, turnId(t), "interrupted"); end(t, turnId(t, "c2"), "interrupted"); await tick();
  ok(stops === 3 && J(ends.slice(-2)) === J([[true, "", "more"], [true, ""]]), "two stopped at once: said of the first that the other is still ending", ends.slice(-2));

  // (turned off while Linux runs)
  start(t); await tick();
  on = false;
  t.fromFrame(stat(24)); await tick();
  ok(ops.length === n1 && filed(t).at(-1).code === "EACCES", "turned off, and the frame not told yet: refused already");
  t.host.regrant(); await tick();
  t.fromFrame(stat(23)); await tick();
  ok(J(t.seen.findLast((m) => m.mount)) === J({ mount: { on: false } }) && t.seen.findLast((m) => m.grant).grant.instructions === "GRANT" && ops.length === n1 && filed(t).at(-1).code === "EACCES", "turned off: said, its line gone, nothing answered");
  on = true; t.host.regrant(); await tick();
  // (too many at once)
  reply = () => new Promise(() => {});
  for (let i = 0; i < MAX_FILE_OPS + 1; i++) t.fromFrame(stat(100 + i));
  await tick(30);
  ok(ops.length === n1 + MAX_FILE_OPS && filed(t).at(-1).code === "EBUSY", "operations not yet answered have an end", [ops.length - n1, filed(t).at(-1)]);
  // (the frame loads again: its turns ended, said once each; the new one says again what it can)
  t.hello(); await tick();
  ok(J(ends.at(-1)) === J([true, ""]) && t.seen.at(-1).grant?.instructions === "GRANT", "the frame loaded again: its turn over, and /cloud not offered until it says it can");
  reply = async () => ({ value: 1 });
  t.fromFrame({ mount: { can: true } }); start(t); await tick();
  t.fromFrame(stat(1)); await tick();
  ok(J(filed(t).at(-1)) === J({ id: 1, value: 1 }), "…then as before, those never answered not counted");
}

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const pic = (n, over = {}) => ({ name: `/Attachments/c1/${n}.png`, mimeType: "image/png", data: PNG, ...over });
{
  const picturesNamed = (t) => attachmentsNamed(t).filter((x) => x.sure).map((x) => x.name), named = (t) => JSON.stringify(picturesNamed(t));
  const A = "/Attachments/c1/a.png";
  ok([`Image: \`${A}\``, `File: \`browser:${A}\``, `![x](${A})`, `![](<${A}>)`, `![](${A} "title")`, `<img src="${A}" width=300>`, `<img alt='x'\n  src='${A}'>`, `see ![x](${A}) and \`${A}\``].every((t) => named(t) === JSON.stringify([A])), "pictures a message names: the composer's Image and File lines, Markdown's image, an <img> tag; each once");
  ok(named("![](/Attachments/c1/my%20pic%20(2).png) `/Attachments/c1/my pic.png`") === JSON.stringify(["/Attachments/c1/my pic (2).png", "/Attachments/c1/my pic.png"]), "  ...a name with spaces and parentheses, as a link has it or as it is", named("![](/Attachments/c1/my%20pic%20(2).png) `/Attachments/c1/my pic.png`"));
  const no = [`![](https://evil.example${A})`, `<img src="//evil.example${A}">`, `<img src="https://evil.example${A}">`, `<a href="${A}">`, "![](/notes/a.png)", "![](/Attachments/a.png)", "![](/Attachments/c1/../../secret.png)", "![](/Attachments/c1/%2e%2e/a.png)", "![](/Attachments/../a/b.png)", "![](/Attachments/c1/.hidden.png)", `cloud:${A}`, `![](cloud:${A})`, `just ${A} in words`, "File: `browser:/Attachments/c1/data.csv`"];
  ok(no.every((t) => named(t) === "[]"), "  ...never a web address, a link, another folder, a path that climbs, a hidden name, a control or invisible character, another place, or a file that isn't a picture", no.filter((t) => named(t) !== "[]"));
  // (a "%" in a file's own name: the composer writes the name as it is, so never as another file's, a folder's or with a hidden character)
  for (const n of ["x%2Fy.png", "a%0Ab.png", "a%E2%80%AEb.png", "%zz.png", "95% CI.png"]) for (const t of [`![](</Attachments/c1/${n}>)`, `<img src="/Attachments/c1/${n}">`])
    ok(named(t) === JSON.stringify([`/Attachments/c1/${n}`]), `  ...${t}: the file of that very name`, named(t));
  {
    const has = new Map([["/Attachments/c1/score%20plot.png", 1], ["/Attachments/c1/score plot.png", 2], ["/Attachments/c1/only this.png", 3]]), sent = [];
    const read = async (p) => { if (!has.has(p)) throw new Error("missing"); return Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, has.get(p)); };
    const got = await messagePictures("![](/Attachments/c1/score%20plot.png) ![](/Attachments/c1/only%20this.png)", read, async (u) => { sent.push(u[8]); return { mimeType: "image/png", data: "", w: 1, h: 1, from: { w: 1, h: 1 } }; });
    ok(sent.join() === "1,3" && got.pictures.map((p) => p.name).join() === "/Attachments/c1/score%20plot.png,/Attachments/c1/only this.png", "  ...of two files, the one of that very name; with none of it, what a link's code says", [sent, got]);
  }
  // (the address is what the chat's own Markdown makes of it: whole, or none; never a part of it)
  for (const [t, name] of [["![](/Attachments/c1/plot.png(v(2)).png)", "plot.png(v(2)).png"], ["![]( /Attachments/c1/plot.png )", "plot.png"], ["![](/Attachments/c1/plot\\(2\\).png)", "plot(2).png"], ["<img src=/Attachments/c1/plot.png>", "plot.png"], ["![x][p]\n\n[p]: /Attachments/c1/plot.png 'a'", "plot.png"], ["[![x](/Attachments/c1/plot.png)](https://x.org)", "plot.png"], ["| a |\n|---|\n| ![x](/Attachments/c1/a&amp;b.png) |", "a&b.png"], ["- $x$\n  > ![x](/Attachments/c1/plot.png)", "plot.png"]])
    ok(named(t) === JSON.stringify([`/Attachments/c1/${name}`]), `  ...${JSON.stringify(t)}: as Markdown reads it`, named(t));
  ok(["```\n![x](/Attachments/c1/a.png)\nImage: `/Attachments/c1/a.png`\n```", "`![x](/Attachments/c1/a.png)`", "\\![x](/Attachments/c1/a.png)", "<!-- <img src='/Attachments/c1/a.png'> -->"].every((t) => named(t) === "[]"), "  ...never one in code, escaped or in a comment, which the chat doesn't draw");
  const t0 = performance.now();
  picturesNamed("/Attachments/" + "<img ".repeat(200_000)); picturesNamed("![".repeat(500_000) + "](/Attachments/"); picturesNamed("<img src=/Attachments/".repeat(50_000));
  ok(performance.now() - t0 < 6000, "  ...a megabyte made to be slow to read isn't", performance.now() - t0);

  const clean = (pictures) => cleanPictures({ pictures, left: [] });
  const bad = [pic(1, { mimeType: "image/svg+xml" }), pic(1, { mimeType: "image/jpeg" }), pic(1, { data: "PHN2Zz48L3N2Zz4=" }), pic(1, { data: PNG + "\n" }), pic(1, { data: "iVBORw0KGgo!" }), pic(1, { data: "iVBORw0KGgoA=" }), pic(1, { data: "" }), pic(1, { data: PNG.slice(0, 12).padEnd(PICTURE_DATA_MAX + 4, "A") }), pic(1, { name: "/etc/passwd" }), pic(1, { name: "https://x/Attachments/c1/a.png" }), pic(1, { name: ["/Attachments/c1/a.png"] }), null, "x"];
  ok(bad.every((p) => clean([p]).pictures.length === 0) && bad.slice(0, 8).every((p) => clean([p]).left.length === 1), "the port's pictures: another type, bytes that aren't the type said, not whole base64, over 2 MiB, or another name: never sent, and said", bad.filter((p) => clean([p]).pictures.length));
  const big = (n) => pic(n, { data: PNG.slice(0, 12).padEnd(PICTURE_DATA_MAX, "A") });
  ok(clean([1, 2, 3, 4].map(big)).pictures.length === 4 && clean([1, 2, 3, 4, 5].map(big)).pictures.length === 4 && clean([1, 2, 3, 4, 5].map(big)).left.length === 1 && PICTURES_DATA_MAX === 4 * PICTURE_DATA_MAX, "  ...8 MiB together, exactly: the fifth of 2 MiB left out, said");
  ok(clean(Array.from({ length: 9 }, (_, i) => pic(i))).pictures.length === PICTURES_MAX && clean([pic(1), pic(1)]).pictures.length === 1 && !("x" in clean([pic(1, { x: 1 })]).pictures[0]), "  ...at most 8, each path once, only the checked fields");
  {
    // (a file attached under a name that isn't a picture's: one if its bytes are; however many others come before it)
    const bytes = Uint8Array.from(atob(PNG), (c) => c.charCodeAt(0)), files = { "/Attachments/c1/chart.dat": bytes, "/Attachments/c1/notes.txt": new Uint8Array([104, 105]), "/Attachments/c1/last.png": bytes };
    const of = (text) => messagePictures(text, async (n) => { if (!files[n]) throw new Error("gone"); return files[n]; }, async () => ({ mimeType: "image/png", data: PNG, w: 1, h: 1, from: { w: 1, h: 1 } }));
    const x = await of("see\nFile: `browser:/Attachments/c1/chart.dat`\nFile: `browser:/Attachments/c1/notes.txt`\nFile: `browser:/Attachments/c1/gone.csv`");
    ok(x.pictures.map((y) => y.name).join() === "/Attachments/c1/chart.dat" && !x.left.length, "a file attached: a picture by its bytes, whatever its name; any other file, nothing said", x);
    const y = await of(Array.from({ length: 700 }, (_, i) => `File: \`browser:/Attachments/c1/${i}.txt\``).join("\n") + "\nImage: `/Attachments/c1/last.png`");
    ok(y.pictures.map((z) => z.name).join() === "/Attachments/c1/last.png", "  ...700 other files named before a picture: the picture goes", y.left);
    ok((await of("`browser:/Attachments/c1/chart.dat` has no picture's name"))?.pictures.length === undefined, "  ...one only mentioned, under such a name: words");
  }

  const asked = [];
  const m = await messagePictures(Array.from({ length: 10 }, (_, i) => `![](/Attachments/c1/${i}.png)`).join(" "), async (p) => { asked.push(p); if (p.endsWith("/3.png")) throw new Error("gone"); return new Uint8Array([p.charCodeAt(16)]); }, async (u, o) => (u[0] === 52 ? { why: "it's damaged" } : { mimeType: "image/png", data: PNG, w: 1, h: 1, from: { w: 1, h: 1 }, max: o.max }));
  ok(messagePictures("no picture", () => { throw new Error("read"); }) === null && asked.length === 8 && m.pictures.length === 6 && m.left.length === 4 && /still there/.test(m.left[0].why) && /damaged/.test(m.left[1].why) && /at most 8/.test(m.left[2].why), "a message's pictures read: at most 8 files; one that's gone, one that's damaged and those past 8 said, the others sent", { asked, left: m.left });
}

// ---- the frame says that it can't be used now: told to the page, before its turns end; and the page closes it, in words
{
  const said = [], events = [];
  const t = setup({ off: (why, text) => { said.push([why, text]); if (why === "other") t.host.close(text); } });
  t.hello(); await tick();
  t.host.turn({ chat: "c1", agent: "claude", model: "", effort: "", prompt: "hi" }, (d) => events.push(d));
  await tick();
  for (const bad of [{ why: "maybe", text: "x" }, { why: "out" }, { why: "out", text: "x".repeat(301) }, { why: "out", text: "x", more: 1 }]) t.fromFrame({ off: bad });
  await tick();
  ok(said.length === 0 && t.log.dropped.filter((w) => w === "malformed off").length === 4, "off, malformed: refused", t.log.dropped);
  t.fromFrame({ off: { why: "out", text: "Signed out." } }); await tick();
  ok(JSON.stringify(said) === JSON.stringify([["out", "Signed out."]]) && events.length === 0, "off: the page is told, and ends nothing by itself", { said, events });
  t.fromFrame({ off: { why: "other", text: "Somebody else." } }); await tick();
  ok(JSON.stringify(events) === JSON.stringify([{ type: "turn_error", code: "linux", message: "Somebody else." }, { type: "turn_finished", outcome: "error" }]) && !t.host.connected(), "closed with the reason: its turns end with those words, once", events);
}

// ---- closed, and its Linux ends first: the page takes the frame away only then
{
  const go = async () => {
    const events = [], calls = [], t = setup({ call: async (c) => { calls.push(c); return { content: [] }; } });
    t.hello(); await tick();
    t.host.turn({ chat: "c1", agent: "claude", model: "", effort: "", prompt: "hi" }, (d) => events.push(d)); await tick();
    const id = t.seen.filter((m) => m.turn).at(-1).turn.id;
    let left; const from = t.seen.length, done = t.host.end("Somebody else.").then((v) => (left = v));
    await tick();
    return { t, id, events, calls, from, done, left: () => left };
  };
  let g = await go();
  ok(JSON.stringify(g.t.seen.slice(g.from).map((m) => Object.keys(m)[0])) === '["interrupt","leave"]' && g.events.at(-1)?.outcome === "error" && !g.t.host.connected() && g.left() === undefined, "closed to end: its turns end here at once, its agents are stopped, then it's asked to leave; not over yet", { seen: g.t.seen.slice(g.from), events: g.events });
  const n = g.events.length;
  g.t.fromFrame({ event: { turn: g.id, draft: { type: "turn_started" } } }); g.t.fromFrame({ call: { id: 9, chat: "c1", actor: "agent:claude-in-browser", name: "ls", args: {} } });
  g.t.fromFrame({ file: { id: 3, op: "list", args: { path: CLOUD_ROOT } } }); g.t.fromFrame({ left: { ok: "yes" } }); await tick();
  ok(g.events.length === n && !g.calls.length && g.left() === undefined && g.t.seen.at(-1).filed?.code === "EACCES", "  ...meanwhile nothing it says is heard, no tool runs, and its files are refused, not kept waiting", g.t.seen.at(-1));
  g.t.fromFrame({ left: { ok: true } }); await g.done;
  ok(g.left() === true, "  ...it says that it has ended: over");
  g = await go(); g.t.fromFrame({ left: { ok: false } }); await g.done;
  ok(g.left() === false, "  ...or that its disk couldn't be written: over, and told apart");
  const real = globalThis.setTimeout; let late;
  globalThis.setTimeout = (f, ms, ...a) => (ms === END_MS ? ((late = f), 0) : real(f, ms, ...a));
  try { g = await go(); } finally { globalThis.setTimeout = real; }
  late(); await g.done;
  ok(g.left() === false && END_MS <= 10_000, "  ...or nothing, in time: over too, as one that didn't say");
  const t = setup();
  ok((await t.host.end()) === true, "  ...a frame that never connected: over at once");
}

// ---- pictures with a turn and a steer: sent once read, to a frame that takes them; to an older one, said
{
  const later = () => { let done; const p = new Promise((r) => (done = r)); return { p, done }; };
  const turnOf = (t) => t.seen.filter((m) => m.turn).at(-1)?.turn;
  const start = (o = {}) => { const t = setup(); t.hello(); t.fromFrame({ tells: { steers: true } }); if (o.takes !== false) t.fromFrame({ takes: { pictures: true } }); if (o.ready !== false) t.fromFrame({ ready: { v: 1, claude: "2.1.354", codex: "0.177.4" } }); return t; };
  const ask = (t, pictures, prompt = "look", emit = () => {}) => t.host.turn({ chat: "c1", agent: "claude", model: "", effort: "", prompt, pictures }, emit);
  let t = start(), w = later();
  await tick();
  ask(t, w.p);
  await tick();
  ok(!turnOf(t) && t.host.running().length === 1, "a turn whose pictures are still being read: running, not sent yet");
  t.fromFrame({ call: { id: 1, chat: "c1", actor: ACTOR.claude, name: "read", args: { path: "browser:/a" } } });
  await tick(10);
  ok(t.log.calls.length === 0 && t.seen.some((m) => m.result?.isError), "  ...a tool call for its chat before it is sent: refused");
  w.done({ pictures: [pic(1), pic(2)], left: [{ name: "/Attachments/c1/3.png", why: "it couldn't be read" }] });
  await tick();
  ok(turnOf(t)?.pictures?.length === 2 && JSON.stringify(turnOf(t).pictures[0]) === JSON.stringify(pic(1)) && /^look\n\n\[Sagebrush: not shown to you with this message: \/Attachments\/c1\/3\.png \(it couldn't be read\)/.test(turnOf(t).prompt), "read: the turn goes with its pictures, and says which couldn't be", turnOf(t)?.prompt);
  t.fromFrame({ call: { id: 2, chat: "c1", actor: ACTOR.claude, name: "read", args: { path: "browser:/a" } } });
  await tick(10);
  ok(t.log.calls.length === 1, "  ...and its tool calls are answered");
  // (steers: in the order sent, one with pictures held till they're read)
  const id = turnOf(t).id;
  t.fromFrame({ steerable: { turn: id, on: true } });
  await tick();
  const steers = () => t.seen.filter((m) => m.steer).map((m) => m.steer);
  const running = start(); await tick(); const h = ask(running, null); await tick(); running.fromFrame({ steerable: { turn: turnOf(running).id, on: true } }); await tick();
  t = running; w = later();
  const gone = [], follow = (h, text, p) => { const g = h.steer(text, p); void Promise.resolve(g).then((ok) => gone.push(`${text} ${ok}`)); return g instanceof Promise; };
  ok(follow(h, "one", w.p) && follow(h, "two"), "a steer with pictures, then one without: both taken");
  await tick();
  ok(steers().length === 0, "  ...neither sent before the first's pictures are read");
  w.done({ pictures: [pic(1)], left: [] });
  await tick();
  ok(steers().map((s) => s.text).join() === "one,two" && steers()[0].pictures?.length === 1 && !("pictures" in steers()[1]), "  ...then both, in order, the pictures with their own", steers().map((s) => [s.text, s.pictures?.length]));
  w = later(); follow(h, "late", w.p);
  t.fromFrame({ event: { turn: turnOf(t).id, draft: { type: "turn_finished", outcome: "completed" } } });
  await tick(); w.done({ pictures: [pic(1)], left: [] }); await tick();
  ok(steers().length === 2 && gone.join() === "late false", "a steer whose turn ended while its pictures were read: not sent, and said so", gone);
  // (Stop, before the frame says the turn is over: a steer waiting for its pictures doesn't go, nor one after it)
  {
    const t = start(); await tick(); const h = ask(t, null); await tick(); t.fromFrame({ steerable: { turn: turnOf(t).id, on: true } }); await tick();
    const w = later(); follow(h, "waiting", w.p); follow(h, "after it"); h.interrupt(); w.done({ pictures: [pic(1)], left: [] }); await tick();
    ok(!t.seen.some((m) => m.steer) && t.seen.some((m) => m.interrupt) && gone.slice(1).join() === "waiting false,after it false", "Stop while a steer's pictures are read: it isn't sent, nor the one after it; both said so", t.seen.map((m) => Object.keys(m)[0]));
  }
  // (turns stopped before any frame is ready keep nothing of their pictures)
  if (typeof Bun !== "undefined") {
    const t = setup(), refs = [];
    for (let i = 0; i < 5; i++) { const m = { pictures: [pic(i)], left: [] }; refs.push(new WeakRef(m)); const h = t.host.turn({ chat: `k${i}`, agent: "claude", model: "", effort: "", prompt: "x", pictures: Promise.resolve(m) }, () => {}); await tick(); h.interrupt(); }
    for (let i = 0; i < 10 && refs.some((r) => r.deref()); i++) { await tick(10); Bun.gc(true); }
    ok(refs.filter((r) => r.deref()).length <= 1 && !t.host.running().length, "turns stopped before the frame is ready: their pictures let go", refs.filter((r) => r.deref()).length);
  }
  // (a message near the limit: said in short; with no room at all, said to the person)
  for (const [room, want] of [[80, /\[Sagebrush: a picture of this message wasn't shown to you\.\]$/], [10, /x$/]]) {
    const t = start(); await tick(); ask(t, Promise.resolve({ pictures: [], left: [{ name: "/Attachments/c1/3.png", why: "it couldn't be read: is it still there?" }] }), "x".repeat(MAX_PROMPT - room)); await tick();
    ok(want.test(turnOf(t).prompt) && turnOf(t).prompt.length <= MAX_PROMPT && t.log.unsaid.length === (room < 60 ? 1 : 0), `a picture left out of a message with room for ${room} characters: ${room < 60 ? "the person is told" : "the agent is told in short"}`, [turnOf(t).prompt.slice(-70), t.log.unsaid]);
  }
  // (Stop, and another turn in the chat, meanwhile: never sent, no interrupt for what the frame never had)
  t = start(); await tick();
  w = later(); const e1 = [], stopped = ask(t, w.p, "stopped", (d) => e1.push(d));
  stopped.interrupt();
  await stopped.done;
  const w2 = later(), e2 = []; ask(t, w2.p, "replaced", (d) => e2.push(d)); ask(t, null, "kept");
  w.done({ pictures: [pic(1)], left: [] }); w2.done({ pictures: [pic(1)], left: [] });
  await tick();
  ok(e1.at(-1)?.outcome === "interrupted" && e2.at(-1)?.outcome === "interrupted" && t.seen.filter((m) => m.turn).length === 1 && turnOf(t).prompt === "kept" && !t.seen.some((m) => m.interrupt), "Stop, or another turn, while the pictures are read: never sent", t.seen.map((m) => Object.keys(m)[0]));
  // (an older frame: it says nothing of pictures before its ready, and would refuse the whole turn for them)
  t = start({ takes: false, ready: false }); await tick();
  ask(t, Promise.resolve({ pictures: [pic(1)], left: [] })); await tick();
  ok(!turnOf(t), "a turn with pictures waits for the frame's ready (which frame it is)");
  t.fromFrame({ ready: { v: 1, claude: "2.1.354", codex: "0.177.4" } }); await tick();
  ok(turnOf(t) && !("pictures" in turnOf(t)) && /Look at each with the read tool: browser:\/Attachments\/c1\/1\.png\]$/.test(turnOf(t).prompt), "an older frame: the turn without its pictures, saying where to look at them", turnOf(t));
  // (it loads again as a new one: what the one before said doesn't count)
  t.hello(); t.fromFrame({ takes: { pictures: true } }); t.fromFrame({ ready: { v: 1, claude: "2.1.354", codex: "0.177.4" } }); await tick();
  ask(t, Promise.resolve({ pictures: [pic(1)], left: [] })); await tick();
  ok(turnOf(t).pictures?.length === 1, "  ...loaded again as one that takes them: sent");
  t.hello(); t.fromFrame({ ready: { v: 1, claude: "2.1.354", codex: "0.177.4" } }); await tick();
  ask(t, Promise.resolve({ pictures: [pic(1)], left: [] })); await tick();
  ok(!("pictures" in turnOf(t)), "  ...and again as an older one: not sent");
  // (asked for before the frame is there)
  t = setup(); ask(t, Promise.resolve({ pictures: [pic(1)], left: [] })); await tick();
  t.hello(); t.fromFrame({ takes: { pictures: true } }); t.fromFrame({ ready: { v: 1, claude: "2.1.354", codex: "0.177.4" } }); await tick();
  ok(t.seen.map((m) => Object.keys(m)[0]).join() === "grant,turn" && turnOf(t).pictures?.length === 1, "a turn with pictures asked for before the frame connected: sent once it has said it takes them");
  const refused = t.seen.filter((m) => m.refused).length;
  for (const m of [{ takes: { pictures: "yes" } }, { takes: {} }, { takes: { pictures: true, files: true } }, { event: { turn: turnOf(t).id, draft: { type: "text_delta", message: "m", revision: 1, text: "x", pictures: [pic(1)] } } }]) t.fromFrame(m);
  await tick(10);
  ok(t.seen.filter((m) => m.refused).length === refused + 4, "a malformed takes, or a picture from the frame in an event: refused");
  // (what the page adds to a message, the person's memory, and whether it went)
  {
    const t = start(); await tick();
    const turn = (prompt, more, emit = () => {}) => { const said = []; const h = t.host.turn({ chat: "c1", agent: "claude", model: "", effort: "", prompt, more }, emit, (sent) => said.push(sent)); return { h, said }; };
    const begin = async () => { t.fromFrame({ steerable: { turn: turnOf(t).id, on: true } }); await tick(); };
    const w = later(), a = turn("hello", w.p); await tick();
    ok(!t.seen.some((m) => m.turn), "a turn whose words from memory are still looked for: not sent yet");
    w.done("\n\n[memory]"); await tick();
    ok(turnOf(t).prompt === "hello\n\n[memory]" && !a.said.length, "  ...they go after the message", turnOf(t));
    await begin();
    ok(a.said.join() === "true", "  ...and once the agent has it, the page is told they went");
    const long = "x".repeat(MAX_PROMPT - 5), b = turn(long, Promise.resolve("\n\n[memory]")); await tick(); await begin();
    ok(turnOf(t).prompt === long && b.said.join() === "false", "no room for them: the message goes whole without, and the page is told they didn't");
    const c = turn("again", Promise.reject(new Error("no"))); await tick(); await begin();
    ok(turnOf(t).prompt === "again" && c.said.join() === "false", "they can't be read: the message goes as it is");
    const x = later(), gone = turn("stopped", x.p); await tick(); gone.h.interrupt(); await gone.h.done; x.done("late"); await tick();
    ok(turnOf(t).prompt === "again" && !gone.said.length, "Stop while they're looked for: never sent");
  }
  // (…which may still go or no longer, asked as the turn leaves, however long it waited for the frame)
  for (const may of [true, false]) {
    const t = setup(), said = []; let still = true;
    t.host.turn({ chat: "c1", agent: "claude", model: "", effort: "", prompt: "hello", more: Promise.resolve("\n\n[memory]"), still: () => still }, () => {}, (sent) => said.push(sent));
    await tick(20); still = may;
    t.hello(); t.fromFrame({ tells: { steers: true } }); t.fromFrame({ ready: { v: 1, claude: "2.1.354", codex: "0.177.4" } }); await tick();
    const got = turnOf(t)?.prompt; t.fromFrame({ steerable: { turn: turnOf(t)?.id, on: true } }); await tick();
    ok(got === (may ? "hello\n\n[memory]" : "hello") && said.join() === String(may), may ? "words from memory that waited with the turn for the frame, and still may go: they go" : "…that may no longer go by then: the message goes without them, and the page is told they didn't", [got, said]);
  }
}

// ---- cleanDraft and cleanResult on their own
{
  const over = cleanResult({ content: [{ type: "text", text: "a".repeat((4 << 20) + 1) }] }).content[0].text;
  ok(over.length === 4 << 20 && /\[cut at 4 MiB\]$/.test(over) && cleanResult({ content: [{ type: "text", text: "a".repeat(4 << 20) }] }).content[0].text.length === 4 << 20, "cleanResult: a text one over 4 MiB cut to exactly 4,194,304 characters, its notice included (the frame's limit); one of exactly 4 MiB whole", over.length);
}
ok(cleanDraft({ type: "turn_info", model: "claude-opus-5-6" })?.model === "claude-opus-5-6" && cleanDraft({ type: "turn_info", model: "a b" }) === null && cleanDraft({ type: "turn_error", code: "x y", message: "m" }) === null && cleanDraft({ type: "turn_meta", subject: "x" }) === null, "cleanDraft: plain model names only; no turn_meta from the frame");
ok(cleanResult({ content: [] }).content[0].text === "no answer" && cleanResult({ content: [], isError: true }).isError === true, "cleanResult: never an empty answer");

// ---- the page's grant
{
  const g = linuxGrant();
  const names = g.tools.map((t) => t.name);
  ok(JSON.stringify(names) === JSON.stringify([...FILE_TOOLS.map((t) => t.name), "find_message", "run_notebook", "run_file", "latex_build"]), "the grant: exactly the address file tools, the one that looks in its own chat and the three run verbs", names);
  ok(!names.some((n) => /^workspace_|shell|exec|term|key/.test(n)), "  ...no workspace verbs, shell, exec, terminal or keys");
  ok(g.tools.every((t) => /^[a-z][a-z0-9_]{0,63}$/.test(t.name) && t.inputSchema.type === "object" && t.inputSchema.additionalProperties === false && t.description.length <= 8192) && JSON.stringify(g).length < 64 << 10 && g.instructions.length <= 16384, "  ...each a plain name and a closed object schema, within the frame's bounds");
  const more = linuxGrant({ tools: GLOBAL_TOOLS, instruction: ` ${GLOBAL_INSTRUCTION}` });
  ok(more.tools.length === g.tools.length + 13 && more.tools.slice(g.tools.length).every((t) => /^((memory|board)_[a-z]+|find_bookmark)$/.test(t.name) && t.inputSchema.additionalProperties === false && t.description.length <= 8192) && !more.tools.some((t) => /confirm|import|approve|pin/.test(t.name)) && JSON.stringify(more).length < 64 << 10 && more.instructions.length <= 16384, "  ...with the memory and the board: thirteen more, none that confirms, uploads or pins, within the same bounds", more.tools.map((t) => t.name));
  ok(g.instructions.includes("by address") && /run_notebook/.test(g.instructions), "  ...its instructions: the files by address, and the run verbs");
  ok(RUN_NAMES.has("latex_build") && runArgs("latex_build", { path: "browser:/a/b.tex", pages: [1, 2] }).path === "/a/b.tex" && runArgs("run_file", { path: "//x.py" }).path === "/x.py", "run verbs: this browser's paths, browser:/ accepted");
  for (const [name, a] of [["run_file", { path: "cloud:/My files/x.py" }], ["run_file", { path: "x.py" }], ["run_file", { path: "/x.py", timeout_s: 601 }], ["latex_build", { path: "/x.md" }], ["latex_build", { path: "/x.tex", pages: [1, 2, 3, 4, 5] }], ["run_notebook", { path: "/x.ipynb", cmd: "rm" }], ["run_file", { path: 7 }]]) {
    let threw = false;
    try { runArgs(name, a); } catch { threw = true; }
    ok(threw, `run verb arguments refused: ${name} ${JSON.stringify(a).slice(0, 60)}`);
  }
  // (latex_build's pages as the executor takes them (run-holder.ts runParams): 1 to 4 numbers, each 1 to 10,000; the
  //  advertised schema says the same)
  for (const pages of [[], [10001], [0], [1, 2, 3, 4, 5], [1.5], [1], [10000], [1, 2, 3, 4]]) {
    let mine = true;
    try { runArgs("latex_build", { path: "/x.tex", pages }); } catch { mine = false; }
    const theirs = runParams("workspace.latex_build", { path: "/x.tex", pages }) === null;
    ok(mine === theirs, `latex_build pages ${JSON.stringify(pages)}: ${theirs ? "accepted" : "refused"}, as the executor does`, { mine, theirs });
  }
  const pagesSchema = linuxGrant().tools.find((x) => x.name === "latex_build").inputSchema.properties.pages;
  ok(pagesSchema.minItems === 1 && pagesSchema.maxItems === 4 && pagesSchema.items.minimum === 1 && pagesSchema.items.maximum === 10000, "latex_build's advertised pages: 1 to 4 numbers, each 1 to 10,000", pagesSchema);
}

// ---- a run verb's call ends with its turn: the run's grant is in force only while the turn runs, and the run is told
{
  const ac = new AbortController();
  const got = [], told = [];
  let may = "write";
  const side = frameRunSide({ actor: ACTOR.claude, agent: "Claude in your browser", signal: ac.signal, open: () => true, folders: ["/"], may: () => may, changed: (f) => { told.push(f); return () => {}; }, context: { conversation: "c1", turnId: "T1" }, done: (v) => got.push(v) });
  ok(side.current(side.grant) && side.live.state() === "granted" && side.live.grant() === side.grant && side.grant.run === true && JSON.stringify(side.grant.folders) === JSON.stringify(["/"]) && side.context.turnId === "T1", "a run verb's side while its turn runs: this browser's whole workspace, May run code, bound to the chat's turn");
  // (the run verbs themselves (run-holder.ts runVerbsFor), with a run held at its first step until the test lets it go)
  globalThis.document ??= (() => { const node = () => ({ append() {}, remove() {}, setAttribute() {} }); return { createElement: node, head: node(), body: node() }; })();
  let release;
  const steps = [];
  const gate = new Promise((r) => (release = r));
  const verbs = runVerbsFor({ host: () => ({}), load: async () => ({ run: async (_m, _p, ctx) => {
    let ended = null;
    const un = ctx.onChange(() => { if (!ctx.live()) ended = "revoked"; });
    try {
      await gate; // (its snapshot)
      if (ended) return { ok: false, ended };
      steps.push("listed", "start");
      return { ok: true, ended: "done" };
    } finally { un(); }
  } }) });
  const served = verbs.serve("workspace.run_file", { path: "/x.py" }, side);
  await tick();
  ac.abort();
  ok(!side.current(side.grant) && side.live.state() === "closed", "the turn ended (its signal aborted): the run's grant no longer in force");
  release();
  await served;
  ok(steps.length === 0 && got.length === 1 && got[0].result?.ok === false && got[0].result.ended === "revoked", "a run held at its first step when the turn ended: it stops there (never listed, never started), answered as ended", { steps, got });
}

// ---- where the frame comes from: a fixed map; the page's frame-src
{
  ok(JSON.stringify(LINUX_FRAME_ORIGIN) === JSON.stringify({ "https://dev.sagebrush.space": "https://linux-dev.sagebrush.space", "https://sagebrush.space": "https://linux.sagebrush.space" }) && JSON.stringify(Object.values(LINUX_FRAME_ORIGIN)) === JSON.stringify(LINUX_FRAME_ORIGINS), "the Linux origin: DEV's app frames DEV's, production's frames production's, and the Agents page's frame-src names those two; nothing else");
  const at = (u) => { const x = new URL(u); return { origin: x.origin, hostname: x.hostname }; };
  ok(linuxOriginFor(at("https://dev.sagebrush.space/agents/"), null) === LINUX && linuxOriginFor(at("https://dev.sagebrush.space/agents/"), "http://localhost:9") === LINUX, "DEV: its Linux origin, whatever localStorage says");
  ok([null, "https://linux-dev.sagebrush.space", "http://localhost:9"].every((s) => linuxOriginFor(at("https://sagebrush.space/agents/"), s) === "https://linux.sagebrush.space"), "production: its own Linux origin, whatever localStorage says");
  ok(["https://preview.sagebrush.space", "https://www.sagebrush.space", "http://sagebrush.space", "https://sagebrush.space.evil.example"].every((o) => [null, "https://linux.sagebrush.space", "http://localhost:9"].every((s) => linuxOriginFor(at(o + "/agents/"), s) === null)), "any other hosted origin: none, whatever localStorage says");
  ok(linuxOriginFor(at("http://localhost:5000/agents/"), "http://localhost:5001") === "http://localhost:5001" && linuxOriginFor(at("http://127.0.0.1:5000/agents/"), "http://127.0.0.1:5001") === "http://127.0.0.1:5001", "a loopback page: a loopback Linux origin from localStorage (a developer's server, the tests)");
  ok([["http://localhost:5000/", "https://evil.example"], ["http://localhost:5000/", "http://localhost:5000"], ["http://localhost:5000/", "http://localhost:5001/x"], ["http://localhost:5000/", "*"], ["http://localhost:5000/", "http://evil.localhost:1"]].every(([p, s]) => linuxOriginFor(at(p), s) === null), "  ...never another site, the page's own origin, a path, a wildcard or a subdomain");
  const p = agentsPagePolicy(["'sha256-x'"]);
  ok(/(^|; )frame-src 'self' https:\/\/linux-dev\.sagebrush\.space https:\/\/linux\.sagebrush\.space(;|$)/.test(p) && p.replace(/frame-src [^;]*/, "") === machinePagePolicy(["'sha256-x'"], "'none'").replace(/frame-src [^;]*/, ""), "the Agents page's policy: frame-src 'self' and the two Linux origins exactly; everything else the machine page's, framed by none", p);
}


// ---- a run follows what the person lets the chat use of this browser's files, while it runs: only narrowed
{
  let may = "write", hear = () => {};
  const mk = () => frameRunSide({ actor: ACTOR.claude, agent: "Claude", signal: new AbortController().signal, open: () => true, folders: ["/"], may: () => may, changed: (f) => { hear = f; return () => {}; }, done: () => {} });
  let side = mk(), heard = 0;
  side.onChange(() => heard++);
  ok(side.grant.write === true && side.live.grant() === side.grant && !("context" in side), "read and write: its code may write; without a chat's turn given, none is said");
  may = "read"; hear();
  ok(heard === 1 && side.live.state() === "granted" && side.live.grant().write === false, "made read only: told, and its writes end");
  may = "write";
  ok(side.live.grant().write === false, "opened again: not for the run going on");
  may = "off";
  ok(side.live.state() === "closed" && side.live.grant() === null && !side.current(side.grant), "turned off: the run's grant is gone");
  may = "read"; side = mk();
  ok(side.grant.write === false && side.current(side.grant), "read only from the start: it runs, and writes nothing");
}

// ---- what a chat's agents may use (page/may-use.ts): kept per chat, read again at each question
{
  const store = new Map();
  let full = false;
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => { if (full) throw new Error("full"); store.set(k, String(v)); }, removeItem: (k) => store.delete(k) };
  const M = await import("../agents/page/may-use.ts");
  const mine = { id: "browser", kind: "browser", label: "This browser", caps: { history: true } }, vol = { id: "cloud:v1", kind: CLOUD_KIND, label: "Papers", caps: {} }, moon = { id: "machine:m1", kind: "machine", label: "moon", caps: {} }, deep = { ...moon, id: "machine:m2", label: "deep", caps: { history: true } };
  const all = [mine, vol, moon, deep], ids = all.map((l) => l.id), of = (c) => all.map((l) => M.mayUse(c, l)).join();
  ok(of("a") === "write,off,off,off", "nothing chosen: this browser's files read and written, the rest off", of("a"));
  M.setPlace("a", null, "read", ids);
  ok(of("a") === "read,read,read,read" && M.mayUse("a", { ...moon, id: "machine:new" }) === "read" && of("b") === "write,off,off,off", "all places read: a new one too, this chat only");
  M.setPlace("a", null, "write", ids);
  ok(of("a") === "write,read,read,write", "all read and write: only where agents' changes are kept in history", of("a"));
  M.setPlace("a", "machine:m1", "off", ids);
  ok(of("a") === "write,read,off,write" && M.mayUse("a", { ...moon, id: "machine:new" }) === "off", "one place off after that: the others as they were, one that comes later off", of("a"));
  ok(M.mayUse("a", mine, "/Cloud/v1/x.md") === "write" && M.mayUse("b", mine, "/Cloud/v1/x.md") === "off" && M.mayUse("b", mine, "/Clouds/v1/x.md") === "write", "a Cloud volume mounted in this browser's files: as that volume is");
  ok(JSON.stringify(M.placesFor("b", () => all).locations().map((l) => l.id)) === '["browser"]' && JSON.stringify(M.placesFor("b", () => all).closed().labels) === '["Papers","moon","deep"]', "the file tools' side: the places open, and the labels of the others");
  // (the default for new chats: those there are keep theirs)
  M.pinPlaces("old");
  M.useForNew("a", ["c"]);
  ok(M.isForNew("a", ids) && of("new") === of("a") && of("old") === "write,off,off,off" && of("c") === "write,off,off,off", "Use for new chats: a chat there is keeps what it had");
  for (const bad of ["{", "null", "[]", '{"all":"everything"}', '{"at":[]}', '{"at":{"browser":"admin"}}']) { store.set("sb-may-use:x", bad); ok(M.mayUse("x", mine) === "off" && M.mayUse("x", moon) === "off", `kept as ${bad}: nothing is open`); }
  store.set("sb-may-use:x", '{"at":{"machine:m1":"read"}}');
  ok(of("x") === "write,off,read,off", "a place not named: as if not chosen", of("x"));
  // (the classic page's checkbox: the others read too, whichever come; and how it stands)
  const later = { ...moon, id: "machine:new" };
  store.set("sb-may-use:k", '{"at":{}}');
  ok(!M.readsOthers("k", ids) && M.setOthers("k", true) && M.readsOthers("k", ids) && of("k") === "write,read,read,read" && M.mayUse("k", later) === "read" && M.mayUse("k", mine, "/Cloud/v9/x") === "read", "the others read: every one, a later one too, none changed", of("k"));
  M.setPlace("k", "machine:m1", "off", ids);
  ok(of("k") === "write,read,off,read" && M.mayUse("k", later) === "off", "…one place off after that: a later one is off", of("k"));
  M.setPlace("k", "browser", "read", ids); M.setOthers("k", false);
  ok(!M.readsOthers("k", ids) && of("k") === "read,off,off,off", "…unticked: this browser's files alone, as they were", of("k"));
  store.set("sb-may-use:x", '{"at":{"browser":"write"},"others":"write"}');
  ok(of("x") === "write,off,off,off", "…and no more than read is ever taken from it", of("x"));
  M.setPlace("m", "cloud:v1", "read", ids);
  ok(M.openMounts("m", ["v1", "v2"]).join() === "v1" && M.openMounts("m", []).length === 0, "of the volumes mounted here, those that are open");
  full = true;
  ok(M.setPlace("a", null, "off", ids) === false && of("a") === "off,off,off,off", "storage full: said, and it holds in this page");
}

console.log(failures ? `${failures} of ${count} FAILED` : `all ${count} passed`);
process.exit(failures ? 1 : 0);
