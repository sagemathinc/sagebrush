// Clear context on the assembled host (chat.clear): Claude Code's next turn is in a new session, Codex's in a new thread,
// and neither the host's copy of the old one nor what memory and the host said before counts any more; the log stays, with
// an event where it was cleared; refused while a turn runs, or that turn stopped first and what was queued dropped, as
// what waits for a sign-in is; the conversation's choices stay; the same after a restart; and an agent that looks back
// in its own conversation finds nothing from before by words, nor by a search, but still opens an address.
//   bun host/test/test-clear.mjs
// ci: checks.1 order=65 runner=bun
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startHost } from "../src/main.ts";
import { openXchat } from "../src/xchat/xchat.ts";
import { newDevice, pairedClient } from "./client.mjs";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done } = check("clear");
const home = tempHome(), STUBS = new URL("./stubs/", import.meta.url).pathname, LOG = join(home, "stub.log");
Object.assign(process.env, { STUB_LOG: LOG, STUB_REQUESTS: join(home, "requests.log"), CLAUDE_CONFIG_DIR: join(home, "claude-config"), CODEX_HOME: join(home, "codex-home") });
const start = () => startHost({ dir: join(home, "state"), name: "lab", home, work: join(home, "work"), port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} });
let H = start();
const connect = async () => (await pairedClient({ yes: H, url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw, device: newDevice() }, { kind: "browser", code: H.pairingLink().code })).client;
let client = await connect();
const lines = () => (existsSync(LOG) ? readFileSync(LOG, "utf8").split("\n").slice(0, -1).filter(Boolean).map((l) => JSON.parse(l)) : []);
const sessions = () => lines().map((l) => l.argv).filter((a) => a && (a.includes("--session-id") || a.includes("--resume"))).map((a) => (a.includes("--resume") ? ["resume", a[a.indexOf("--resume") + 1]] : ["new", a[a.indexOf("--session-id") + 1]]));
const threads = () => lines().map((l) => l.method).filter((m) => m === "thread/start" || m === "thread/resume");
const evs = (id) => H.chats.get(id).after(0, 1e9), kinds = (id) => evs(id).map((e) => (e.method === "turn.event" ? e.params.event.type : e.method));
const ends = (id, n) => until(() => kinds(id).filter((k) => k === "turn_finished").length === n && !H.chats.isRunning(id), 20_000);
const agentDir = (id) => join(home, "state", "chats", id, "agent");
let k = 0;
const say = async (id, text, o = {}) => client.call("chat.send", { conversation: id, id: `m${++k}`, text, ...o });

try {
  // ---- Claude Code
  const c = H.chats.create("claude", "work"), old = H.chats.get(c.id).meta.session;
  H.chats.set(c.id, { model: "claude-sonnet-5-6", effort: "high" });
  await say(c.id, "the walrus plan"); await ends(c.id, 1);
  ok(sessions().at(-1)?.join() === `new,${old}` && existsSync(join(agentDir(c.id), "claude-transcript.jsonl")), "before: a session of its own, with the host's copy of it", sessions());
  const before = evs(c.id).length, r = await client.call("chat.clear", { conversation: c.id });
  const meta = H.chats.get(c.id).meta;
  ok(r.result?.cleared === true && meta.session !== old && !meta.started && !existsSync(join(agentDir(c.id), "claude-transcript.jsonl")), "cleared: another session, not begun, and the copy of the old one is gone", [r, meta]);
  ok(evs(c.id).length === before + 1 && evs(c.id).at(-1).method === "chat.cleared", "…the log is whole, with an event that says so");
  ok(meta.model === "claude-sonnet-5-6" && meta.effort === "high" && meta.title === "work", "…its model, thinking level and title stay", meta);
  await say(c.id, "a new start"); await ends(c.id, 2);
  ok(sessions().at(-1).join() === `new,${meta.session}`, "its next message begins the new session, and goes on with nothing", sessions());
  await say(c.id, "and on"); await ends(c.id, 3);
  ok(H.chats.get(c.id).meta.session === meta.session && !sessions().some(([how, s]) => how === "resume" && s === old), "…which later ones go on with");
  const me = H.xchat, own = (a) => me.find(c.id, a).text;
  ok(!/walrus/.test(own({ words: "walrus" })) && /new start/.test(own({ words: "new start" })) && !/walrus/.test(me.read(c.id, c.id)) && /walrus/.test(own({ link: `message:${c.id}/m1` })), "looking back in its own conversation, by words or as a whole: from there on; an address from before still opens", [own({ words: "walrus" }), own({ link: `message:${c.id}/m1` })]);

  // (a search of the chats: by the host's index, and by the logs themselves, as before there's an index)
  {
    const e = H.chats.create("claude", "other"), logs = openXchat({ dir: join(home, "x"), chats: H.chats });
    for (const [how, x] of [["the index", me], ["the logs", logs]]) {
      const by = async (who, words) => String(await x.search(who, words));
      ok(!/walrus/.test((await by(c.id, "walrus")).split("\n").slice(1).join()) && /new start/.test(await by(c.id, "new start")), `nor does a search find it for its own agent, by ${how}`, await by(c.id, "walrus"));
      ok(/the walrus plan/.test(await by(e.id, "walrus")) && JSON.stringify(await x.personSearch("walrus")).includes("walrus"), "…another agent's does, and the person's");
    }
  }

  // (a log so long that it isn't read to its end in time: what was read is still searched, and that's said)
  {
    const long = H.chats.create("claude", "long");
    await say(long.id, "the quoll plan"); await ends(long.id, 1); await client.call("chat.clear", { conversation: long.id });
    await say(long.id, "the numbat plan"); await ends(long.id, 2);
    const l = H.chats.get(long.id), after = l.after.bind(l), upTo = evs(long.id).findIndex((e) => e.params.text === "the numbat plan") + 1; let t = Date.now();
    l.after = (from, n, bytes) => { t += 10_000; return after(from, Math.min(n, upTo), bytes); };
    const got = String(await openXchat({ dir: join(home, "x2"), chats: { get: (id) => (id === long.id ? l : undefined), list: () => [l.meta], isRunning: () => false, titleOf: () => "long" }, now: () => t }).search(long.id, "plan"));
    l.after = after;
    ok(/numbat/.test(got) && !/quoll/.test(got) && /took too long/.test(got), "a log that isn't read to its end in time: found is what came after the clear, and that the search was cut short", got);
  }

  // ---- while a turn runs
  await say(c.id, "slow one"); await until(() => H.chats.isRunning(c.id));
  await say(c.id, "queued behind it");
  const no = await client.call("chat.clear", { conversation: c.id }), at = H.chats.get(c.id).meta.session;
  ok(!!no.error && H.chats.isRunning(c.id) && at === meta.session, "refused while a turn runs, which goes on", no);
  const yes = await client.call("chat.clear", { conversation: c.id, stop: true });
  const order = kinds(c.id);
  ok(yes.result?.cleared === true && !H.chats.isRunning(c.id) && order.at(-1) === "chat.cleared" && order.lastIndexOf("turn_finished") < order.length - 1 && evs(c.id).findLast((e) => e.params.event?.type === "turn_finished").params.event.outcome === "interrupted", "stop: it's stopped first, then cleared", order.slice(-5));
  ok(evs(c.id).some((e) => e.method === "chat.receipt" && e.params.state === "dropped") && !/queued behind it/.test(JSON.stringify(evs(c.id).filter((e) => e.params.event?.type === "text_delta"))), "…and what was queued is dropped, as with Stop");

  // ---- Codex
  const d = H.chats.create("codex", "x"); let n = threads().length;
  await say(d.id, "the quokka plan"); await ends(d.id, 1); await say(d.id, "more of it"); await ends(d.id, 2);
  const thread = H.chats.get(d.id).meta.thread;
  ok(!!thread && threads().slice(n).join() === "thread/start", "Codex: a thread of its own, gone on with", threads());
  n = threads().length;
  await client.call("chat.clear", { conversation: d.id });
  ok(H.chats.get(d.id).meta.thread === undefined && !existsSync(join(agentDir(d.id), "codex-rollout.jsonl")), "cleared: no thread, and no copy of it");

  // ---- all that's kept of the conversation for its agent, an open model's too, is gone before the log says so (a host
  //      killed just after that has nothing of it to go on with)
  {
    const o = H.chats.create("open", "m"), l = H.chats.get(o.id), kept = ["claude-transcript.jsonl", "codex-rollout.jsonl", "codex-rollout.rel", "openmodel-session.json"], append = l.append.bind(l);
    mkdirSync(agentDir(o.id), { recursive: true });
    for (const f of kept) writeFileSync(join(agentDir(o.id), f), "{}");
    let left = null;
    l.append = (m, ...x) => { if (m === "chat.cleared") left = kept.filter((f) => existsSync(join(agentDir(o.id), f))); return append(m, ...x); };
    await client.call("chat.clear", { conversation: o.id }); l.append = append;
    ok(left?.length === 0 && kinds(o.id).at(-1) === "chat.cleared", "what's kept of it for its agent is gone before the log says that it's cleared", left);
  }

  // ---- a message that waits for its agent's sign-in
  const out = process.env.STUB_OUT = join(home, "signed-out"); writeFileSync(out, "");
  const w = H.chats.create("claude", "waits");
  await say(w.id, "the heron plan"); await ends(w.id, 1);
  const waits = evs(w.id).find((e) => e.params.event?.type === "turn_error")?.params;
  await client.call("chat.clear", { conversation: w.id });
  ok(waits?.event.waits === true && evs(w.id).findLast((e) => e.method === "chat.receipt").params.state === "dropped" && !H.chats.retry(w.id, waits.turn_id), "a message that waited for a sign-in isn't sent any more, nor tried again", evs(w.id));
  rmSync(out); H.chats.signedIn("claude");
  await say(w.id, "and a new one"); await ends(w.id, 2);
  const said = evs(w.id).filter((e) => e.params.event?.type === "text_delta").map((e) => e.params.event.text).join("");
  ok(/and a new one/.test(said) && !/heron/.test(said), "…signed in, its agent has only what came after", said);

  // ---- Stop, sent for a turn that has just ended because its agent isn't signed in: what waited behind it goes with it
  for (const agent of ["claude", "codex"]) {
    writeFileSync(out, "");
    const hold = `${out}.hold`; // (its answer waits till the second message waits behind it: else that one begins a turn with the first)
    const x = H.chats.create(agent, "stopped late"), y = H.chats.create(agent, "and started again"), texts = (id) => evs(id).filter((e) => e.params.event?.type === "text_delta").map((e) => e.params.event.text).join("");
    const gone = (id, m) => evs(id).some((e) => e.method === "chat.receipt" && e.params.state === "dropped" && e.params.id === m);
    const first = {}, behind = {};
    for (const c of [x, y]) {
      writeFileSync(hold, ""); await say(c.id, "the first words"); first[c.id] = `m${k}`; const turn = await until(() => evs(c.id).find((e) => e.params.event?.type === "turn_started")?.params.turn_id);
      const sent = await say(c.id, "the words behind"); behind[c.id] = `m${k}`; rmSync(hold); await ends(c.id, 1);
      ok(sent.result?.state === "queued", `${agent}: (the second message waits behind the turn)`, sent);
      const r = await client.call("chat.interrupt", { conversation: c.id, turn });
      ok(r.result?.interrupted === true && gone(c.id, behind[c.id]), `${agent}: Stop for the turn that wasn't signed in, just after it ended: the message behind it is dropped`, [r, evs(c.id).slice(-4)]);
    }
    if (agent === "codex") { client.close?.(); H.stop(); H = start(); client = await connect(); }
    rmSync(out); H.chats.signedIn(agent);
    for (const c of [x, y]) {
      const fate = H.chats.became(c.id, first[c.id]);
      ok(fate === "stopped", agent + ": a sender checking the first message learns that the person stopped it", fate);
      await say(c.id, "fresh words"); await ends(c.id, 2);
      const input = texts(c.id);
      ok(input.includes("fresh words") && !/first words|words behind/.test(input) && kinds(c.id).filter((e) => e === "turn_started").length === 2,
        agent + ": signing in after Stop leaves both messages cancelled", input);
    }
  }

  // ---- what a sensor left for an agent whose turn then failed, having done nothing: in what it's given next
  {
    const x = H.chats.create("codex", "failed"); H.chats.leaveNote(x.id, "[From a sensor: the lab is warm]");
    writeFileSync(out, ""); await say(x.id, "elsewhere it fails"); await ends(x.id, 1); rmSync(out);
    const no = evs(x.id).find((e) => e.params.event?.type === "turn_error")?.params.event;
    await say(x.id, "once more"); await ends(x.id, 2);
    // (its stand-in says again all that it's given)
    const given = evs(x.id).filter((e) => e.params.event?.type === "text_delta").map((e) => e.params.event.text).join("");
    ok(no && !no.waits && /once more/.test(given) && /the lab is warm/.test(given), "a note for a turn that failed before its agent did anything: with its next message", [no, given, evs(x.id).map((e) => e.params.event?.type ?? e.method)]);
  }

  // ---- what its agent asked, and what was stopped, before: told to nobody after
  const asks = async (id, q) => { H.chats.ask(id, [{ text: q }]); return evs(id).findLast((e) => e.method === "chat.ask").params.id; };
  const got = () => readFileSync(process.env.STUB_REQUESTS, "utf8").trim().split("\n").map((l) => JSON.parse(l).text).at(-1);
  const q1 = H.chats.create("claude", "asked"), q2 = H.chats.create("claude", "asked, restart"), q3 = H.chats.create("claude", "closed after"), q4 = H.chats.create("claude", "stopped"), q5 = H.chats.create("claude", "not cleared"), q6 = H.chats.create("claude", "a note"), q7 = H.chats.create("claude", "a note, restart");
  for (const x of [q6, q7]) { await say(x.id, "hello"); await ends(x.id, 1); H.chats.leaveNote(x.id, "[From a sensor: the build is red]"); }
  for (const x of [q1, q2, q3, q5]) { await say(x.id, "hello"); await ends(x.id, 1); x.q = await asks(x.id, "Which chocolate?"); }
  for (const x of [q1, q2, q5]) H.chats.dismiss(x.id, x.q);
  await say(q4.id, "slower work"); await until(() => kinds(q4.id).includes("turn_info")); H.chats.interrupt(q4.id); await ends(q4.id, 1);
  for (const x of [q1, q2, q3, q4, q6, q7]) await client.call("chat.clear", { conversation: x.id });
  const later = H.chats.dismiss(q3.id, q3.q);
  const poem = async (x, n) => { await say(x.id, "Write me a poem"); await ends(x.id, n); return got(); };
  const p5 = await poem(q5, 2), p1 = await poem(q1, 2), p3 = await poem(q3, 2);
  ok(/Which chocolate/.test(p5) && !/chocolate/.test(p1), "a question closed before the clear isn't in what its agent is given after it (it is where nothing was cleared)", [p5, p1]);
  ok(later === true && !/chocolate/.test(p3), "…nor one asked before it, and closed after", p3);
  const p6 = await poem(q6, 2);
  ok(/poem/.test(p6) && !/build is red/.test(p6), "…nor what a sensor had left for its next turn", p6);
  H.chats.leaveNote(q7.id, "[From a sensor: the disk is full]");

  // (killed as a turn that wasn't signed in had just ended, a message steered into it: nothing says yet that it waits)
  const st = H.chats.create("claude", "steered");
  {
    const l = H.chats.get(st.id), ev = (event) => l.append("turn.event", { turn_id: "tsteered1", agent: "claude", event }), msg = (id, text, more = {}) => l.append("chat.message", { id, author: "person", text, ...more });
    msg("s1", "the otter plan", { turn_id: "tsteered1" }); l.append("chat.receipt", { id: "s1", state: "started", turn_id: "tsteered1" }); l.append("turn.event", { turn_id: "tsteered1", agent: "claude", event: { type: "turn_started" }, messages: ["s1"] });
    msg("s2", "and its ending"); for (const state of ["dispatching", "delivered"]) l.append("chat.receipt", { id: "s2", state, turn_id: "tsteered1" });
    ev({ type: "turn_error", code: "host_not_signed_in", message: "not signed in", agent: "claude", waits: true }); ev({ type: "turn_finished", outcome: "error" });
  }

  // ---- a restart
  client.close?.(); H.stop(); H = start(); client = await connect();
  H.chats.signedIn("claude"); await ends(st.id, 2);
  ok(/the otter plan[^]*and its ending/.test(got()), "killed as a turn that wasn't signed in had ended: signed in, its message goes, and what was steered into it", [got(), evs(st.id).slice(-6)]);
  const p2 = await poem(q2, 2), p4 = await poem(q4, 2), p7 = await poem(q7, 2);
  ok(!/build is red/.test(p7) && /disk is full/.test(p7), "after a restart too: of what a sensor left, only what came after the clear", p7);
  ok(!/chocolate/.test(p2), "after a restart too: nothing of the question", p2);
  ok(!/From this host/.test(p4), "…nor that the person stopped a turn that its agent knows nothing of", p4);
  n = threads().length;
  await say(d.id, "fresh words"); await ends(d.id, 3);
  ok(threads().slice(n).join() === "thread/start" && H.chats.get(d.id).meta.thread !== thread, "after a restart too: its next message begins a new thread", threads().slice(n));
  await say(c.id, "after all that"); await until(() => kinds(c.id).at(-1) === "turn_finished" && !H.chats.isRunning(c.id));
  ok(sessions().at(-1).join() === `new,${H.chats.get(c.id).meta.session}`, "…and Claude Code's a new session", sessions().slice(-2));

  ok(!!(await client.call("chat.clear", { conversation: "aaaaaaaaaaaaaaaa" })).error && !!(await client.call("chat.clear", { conversation: c.id, stop: "yes" })).error, "no such conversation, or no plain answer: refused");
} finally { client.close?.(); H.stop(); }
done();
