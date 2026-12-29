// When a message put into a running turn counts as read, in random orders: a model of Claude Code and one of Codex each
// drive the bookkeeping their drivers share (steerReads), with what the host hears coming as late as it may. A message is
// read once, never before a request had it and the agent did something after that, and in the end if it did.
//   bun host/test/test-steer-reads.mjs          RUNS=n; SEED=n: that one alone, with what happened
// ci: checks.1 order=104 runner=bun
import { steerReads } from "../src/agents/turn.ts";
import { check } from "./kit.mjs";

const { ok, done } = check("steer-reads");
const RUNS = Number(process.env.RUNS ?? 20_000), ONE = process.env.SEED;
const random = (seed) => { let a = seed * 2654435761 >>> 0; return () => { a = a + 0x6d2b79f5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; };

/** What both models share: the messages, with what is true of each, and what was wrong. */
function world(seed) {
  const R = random(seed), r = steerReads(), all = [], wrong = [], trace = [];
  const w = {
    R, r, all, wrong, trace, n: (k) => Math.floor(R() * k), some: (p) => R() < p,
    /** (`had`: a request has it; `did`: and the agent did something after, or for a peer's where that's enough, it's there) */
    message(peer = false, own = false) {
      const x = { i: all.length, text: `m${!own && w.some(0.3) ? 0 : all.length}`, peer, had: false, did: false, reads: 0 };
      x.read = () => { trace.push(`read ${x.i}`); if (x.reads++) wrong.push(`${x.i} read twice`); if (!w.may(x)) wrong.push(`${x.i} read too early`); };
      all.push(x); return x;
    },
    // (two with the same words can't be told apart by what a program says: as many may be read as it had)
    may: (x) => all.filter((y) => y.text === x.text && y.reads).length <= all.filter((y) => y.text === x.text && y.did).length,
    end(what) { for (const t of new Set(all.map((x) => x.text))) { const its = all.filter((x) => x.text === t), did = its.filter((x) => x.did).length, read = its.filter((x) => x.reads).length; if (did !== read) wrong.push(`${what}: ${did} had of "${t}", ${read} read`); } },
  };
  return w;
}

/** Claude Code: takes in what waits as a tool ends, and after its reply the first one waiting in a turn of its own; what it
 *  says reaches the host in order but late, and it answers a question written with a message once it has read both. */
function claude(seed) {
  const w = world(seed), { r, trace } = w, stdin = [], queue = [], out = [], began = w.some(0.5) ? "m0" : "begin", record = [began];
  let busy = "request", tools = w.n(5), now = [], took = 0;
  // (what a request has becomes "did" as its answer is written: from then on the host may know)
  const say = (what, f) => out.push([what, f]);
  const readIn = () => { for (const m of stdin.splice(0)) { queue.push(m.x); say(`answer ${m.x.i}`, m.answered); } };
  const step = () => {
    if (w.some(0.7)) readIn();
    if (busy === "request") { now = []; say("request", () => r.request()); if (tools-- > 0) { say("work", () => r.work()); busy = "tool"; } else { say("work", () => r.work()); say("reply's end", () => r.next()); busy = "over"; } }
    else if (busy === "tool") { say("step", () => r.step()); now = queue.splice(0); for (const x of now) { record.push(x.text); x.had = x.did = true; } took += now.length; busy = "request"; }
    else if (queue.length) { const x = queue.shift(); record.push(x.text); x.had = x.did = true; took++; tools = w.n(3); busy = "request"; }
  };
  const hear = (k) => { for (const [what, f] of out.splice(0, k)) { trace.push(`hears ${what}`); f(); } };
  const looks = () => { trace.push("looks at the record"); r.found([...record], [began]); };
  for (let k = 0, most = 12 + w.n(30); k < most; k++) {
    const p = w.R();
    if (p < 0.25 && w.all.length < 6) { const x = w.message(); trace.push(`put ${x.i} (${x.text})`); r.put(x.read, x.text); stdin.push({ x, answered: r.asked() }); }
    else if (p < 0.6) { trace.push(`it goes on (${busy})`); step(); }
    else if (p < 0.95) hear(1 + w.n(3));
    else looks();
  }
  // stopped here, with the record looked at; or left to run to its end, where what it says is enough
  if (w.some(0.5)) { hear(w.n(out.length + 1)); looks(); w.end("stopped"); }
  else { for (let k = 0; k < 200 && (stdin.length || queue.length || busy !== "over"); k++) step(); hear(out.length); w.end("run to its end"); if (r.waits()) w.wrong.push("over, and it still waits for one"); }
  return w;
}

/** Codex: says which message it took, before or after it answers whether it takes it; one it refuses goes into the next
 *  prompt. In half the orders it answers in any order and refuses any. In the others some have the same words, and there the
 *  model assumes what nothing promises: that it answers in the order they were sent, and once it refuses one, refuses all
 *  till the next prompt. (Of two with the same words, the first refused and the second taken, which it took can't be told.) Another agent's message is read as it's in the conversation, the person's once the agent does something then. */
function codex(seed) {
  const w = world(seed), { r, trace } = w, waiting = [], followUps = [], answers = [];
  let now = [], open = true, prompt = null, over = false;
  const names = w.some(0.8), any = w.some(0.5);
  const has = (x) => { x.had = true; if (x.peer) x.did = true; else now.push(x); };
  const work = () => { for (const x of now) x.did = true; now = []; trace.push("work"); r.work(); };
  const answer = (a) => { const taken = a.f(a.yes); trace.push(`answers ${a.x.i}: ${a.yes}`); if (!taken) { if (a.x.had) w.wrong.push(`${a.x.i} was had, and goes in again`); followUps.push(a.x); } else if (!a.yes && !a.x.had) w.wrong.push(`${a.x.i} refused, and taken as had`); };
  const act = () => {
    const p = w.R();
    if (prompt) { const its = prompt; prompt = null; trace.push("its prompt is in"); for (const x of its) has(x); r.prompt(); over = false; return; }
    if (p < 0.3 && w.all.length < 6 && open) {
      const x = w.message(w.some(0.4), any), yes = any ? w.some(0.75) : !(over ||= w.some(0.15)); trace.push(`send ${x.i} (${x.text}${x.peer ? ", a peer's" : ""})`);
      answers.push({ x, yes, f: r.sending(x.text, x.read, x.peer) }); if (yes) waiting.push(x);
    } else if (p < 0.5 && answers.length) answer(answers.splice(any ? w.n(answers.length) : 0, 1)[0]);
    else if (p < 0.7 && waiting.length && names) { const x = waiting.shift(); trace.push(`it says it took ${x.i}`); has(x); if (!r.took(x.text)) w.wrong.push(`${x.i} was taken, and isn't known here`); }
    // (a tool's end: its next request has all it accepted till then; one that doesn't name them says only that there are some)
    else if (p < 0.8) {
      if (!names) while (answers.length) answer(answers.shift());
      trace.push("a tool's end"); r.step(); const its = waiting.splice(0);
      if (names) for (const x of its) { has(x); if (!r.took(x.text)) w.wrong.push(`${x.i} was taken, and isn't known here`); } else if (its.length) { for (const x of its) has(x); r.step(); r.request(); }
      r.request(); work();
    }
    else work();
  };
  const settle = () => { while (answers.length) answer(answers.shift()); if (!followUps.length) return false; prompt = followUps.splice(0); trace.push(`a new prompt with ${prompt.map((x) => x.i)}`); for (const x of prompt) r.inPrompt(x.read, x.peer); return true; };
  for (let k = 0, most = 10 + w.n(25); k < most; k++) act();
  if (w.some(0.4)) { w.end("stopped"); return w; }
  open = false; for (let k = 0; k < 300 && (waiting.length || answers.length || followUps.length || prompt || now.length); k++) { act(); if (!waiting.length && !now.length && !prompt) settle(); }
  if (w.all.some((x) => !x.did)) w.wrong.push("the model didn't come to its end");
  w.end("run to its end"); if (r.waits()) w.wrong.push("over, and it still waits for one");
  return w;
}

for (const [name, model] of [["Claude Code", claude], ["Codex", codex]]) {
  let bad = 0, first = null, messages = 0, read = 0;
  for (let s = ONE ? Number(ONE) : 1, to = ONE ? s : RUNS; s <= to; s++) {
    const w = model(s); messages += w.all.length; read += w.all.filter((x) => x.reads).length;
    if (w.wrong.length) { bad++; first ??= { seed: s, wrong: w.wrong, trace: w.trace }; }
    if (ONE) console.log(name, w.wrong, w.trace.join("\n  "));
  }
  ok(!bad && (ONE || read > RUNS / 2 && read < messages), `${name}: ${ONE ? 1 : RUNS} random orders, each message read once, and only when the agent had it`, { bad, first, messages, read });
}
done();
