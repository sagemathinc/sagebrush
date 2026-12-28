// Messages to an agent, whatever comes between: updates and kills of the host at any step of a turn, a sign-in that fails, a
// program that takes hours to install, deadlines that pass, hosts taken out, messages taken back; in half of Claude
// Code's its program is under a keeper: it runs on while its host is updated or dies, and the next one goes on with its turn,
// which also takes what's written to it (a steer). In random orders, each from its number: a message is given once, whole; or never, and then something says why; and none is given that shouldn't
// be any more. With the real conversations, logs and restarts, and a stand-in for the agent's program.
//   bun host/test/test-update-orders.mjs [how many, 1500] [the first, 0]      (one order, told step by step: … 1 NUMBER)
//   KEPT=1: in every random order it's Claude Code under a keeper
// ci: checks.1 order=102 runner=bun
import "../../web/own-home.mjs";
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ClaudeDriver } from "../src/agents/claude.ts";
import { notSignedIn } from "../src/agents/turn.ts";
import { Chats } from "../src/chats/chats.ts";
import { check } from "./kit.mjs";

const { ok, done } = check("update-orders");
const MANY = Number(process.argv[2] ?? 1500), FIRST = Number(process.argv[3] ?? 0);
const home = mkdtempSync(join(existsSync("/dev/shm") ? "/dev/shm" : tmpdir(), "sborders-")), tick = () => new Promise((r) => setImmediate(r));
const clock = Date.now, HOUR = 3_600_000;
let ahead = 0, reads = 0;
// (reads: at that one from now, a deadline of an hour has just passed)
Date.now = () => { if (reads && !--reads) ahead += HOUR + 1; return clock() + ahead; };

/** the driver's own word on what is under keepers, where none is */
const PLAIN = Object.fromEntries(["still", "kept", "floored", "leaveOff", "wake"].map((k) => [k, ClaudeDriver.prototype[k]]));

/** One order of steps, random or `told`: what went wrong in it (nothing, if all's well), its steps, and what became of its
 *  messages. */
async function order(seed, told, { keeps = seed % 2 === 1, of } = {}) {
  let r = Math.imul(seed + 7919, 2654435761) >>> 0;
  const rnd = (n) => { r = (Math.imul(r, 1664525) + 1013904223) >>> 0; return Math.floor((n * r) / 2 ** 32); };
  for (let i = 0; i < 5; i++) rnd(2);
  const agent = [rnd(2) ? "claude" : "codex", of].findLast(Boolean), kept = keeps && agent === "claude", steps = [], wrong = [], gone = new Set(), record = [], sent = new Map();
  let dir = join(home, String(seed)), C, t = null, id, runs = 0, copies = 0, signedOut = false, missing = false, there = null, mute = false, since = 0, owed = -1, alone = null, places = 0, dies = "", asItWas = null; const hosts = [];
  // (what its driver says of the program under a keeper: which turn it's in, and by their ids what was put into that)
  const KEPT = {
    still: () => alone && { turn: alone.turn, run: alone.run, account: { id: "default", configDir: home }, note: undefined, session: "s", steers: alone.steers.flatMap((x) => (x.ids ? [x.ids] : [])), dropped: false, lost: false },
    kept: () => new Set(alone ? [id] : []), floored: () => null, leaveOff() { alone = null; }, wake() { if (alone && alone.host !== runs) alone = null; },
  };
  const events = () => C.get(id).after(0, 1e9);
  /** the messages a prompt gives: the person's in their own words (quoted, they're only recalled), another agent's quoted
   *  under a line that says whose it is */
  const inIt = (text) => [...sent.values()].filter((m) => (m.host ? new RegExp(`\\[A message from @friend@${m.host}[^\\]]*\\]\\n> ${m.text}`).test(text) : text.split("\n").some((l) => l.includes(m.text) && !l.trimStart().startsWith(">"))));
  const open = () => {
    t = there = null; mute = false; since = Date.now();
    const run = ++runs;
    // (its program, while it's missing: `there` ends the wait for it, well or not. A host that died waits for ever)
    const gate = () => new Promise((well, no) => (there = (why) => { there = null; if (why) no(new Error(why)); else well(); }));
    let coming = null;
    // (what the last host's agent has is known as the next one opens)
    Object.assign(ClaudeDriver.prototype, kept ? KEPT : PLAIN);
    C = new Chats({
      dir, alone: true, log: () => {}, onEvent: () => {}, account: () => ({ id: "default", configDir: home }),
      claude: { cwd: home, bin: () => { throw new Error("no program here"); }, privateDir: home, mcp: () => "{}", system: "", keepers: kept && { root: join(home, "none"), log() {} } },
      codex: { cwd: home, bin: () => { throw new Error("no program here"); }, overrides: [] },
      contextNote: (_m, c) => `\n(shown: ${c.path})`, works: (host) => !gone.has(host),
      prepare: () => (missing ? async (say) => { say({ type: "model_prep", state: "load", program: "it", step: "download", text: "Installing it" }); await (there ? coming : (coming = gate())); } : null),
    });
    hosts.push(C);
    const D = C.driver(agent);
    /** a turn, begun or (`its`: the program that goes on) taken up again */
    const turnOf = (turn, prompt, to, handing, its, reads) => {
      let over, text = its && "";
      const emit = (e) => to(kept && its ? { ...e, at: [its.run, ++places, 0] } : e);
      const check = (text) => {
        for (const m of inIt(text)) {
          if (m.host && gone.has(m.host)) wrong.push(`${m.id} given though its host was taken out`);
          if (m.host && m.run < runs && cameAt(m) < Date.now() - 24 * HOUR - 1000) wrong.push(`${m.id} given though it's days old`);
          if (m.host && m.run < runs && m.until < Date.now() - 1000) wrong.push(`${m.id} given after its deadline`);
        }
      };
      const has = (text) => {
        record.push({ said: text });
        const again = /You may not have got /.test(text);
        // (one that may have been had is given again with a word that says so)
        for (const m of inIt(text)) { if (!again || !m.had) m.had++; if (m.file && !text.includes(`(shown: ${m.file})`)) wrong.push(`${m.id} given without its file`); }
      };
      const mine = {
        id: turn, done: new Promise((f) => (over = f)), ended: false, took: !!its,
        canSteer() { return kept && this.took && !this.ended && run === runs; },
        /** it's with its program, which reads it later (reads) */
        steer(text, read, _person, ids) {
          if (!this.canSteer()) return false;
          check(text);
          // (the host dies before its program has it; or before it can note that it has)
          const cut = dies === "never"; if (!cut) its.steers.push({ text, read, ids });
          if (dies) { asItWas = join(home, `${seed}-${++copies}`); cpSync(dir, asItWas, { recursive: true }); dies = ""; }
          return !cut;
        },
        // (from the moment its host is to have died in, nothing more happens till the next one is there)
        reads() {
          if (asItWas) return false;
          const all = its?.steers.filter((x) => !x.had) ?? []; if (!all.length || this.ended) return false;
          for (const x of all) { x.had = true; has(x.text); (x.read ?? (x.ids && reads?.(x.ids)))?.(); emit({ type: "text_delta", text: "I see" }); }
        },
        interrupt() { this.end("interrupted"); },
        end(outcome) { if (this.ended) return; this.ended = true; if (alone === its) alone = null; emit({ type: "turn_finished", outcome }); over(outcome); },
        /** the program is there, and is about to be given it: false if it isn't to be */
        give() {
          if (text !== undefined) return true;
          try { text = handing(prompt) ?? prompt; } catch (e) { emit({ type: "turn_error", code: "x", message: String(e) }); this.end("error"); return false; }
          check(text);
          return true;
        },
        /** …and has it */
        take() {
          if (this.took || asItWas) return true;
          if (!this.give()) return false;
          this.took = true; its = { turn, run: ++places, host: run, steers: [] };
          if (kept) { if (alone) wrong.push(`${turn} is given to a program beside the one that goes on`); alone = its; }
          has(text);
          return true;
        },
        finish() { if (!asItWas && this.take()) { this.reads(); emit({ type: "text_delta", text: "done" }); this.end("completed"); } },
        refuse() { if (this.give()) { emit(notSignedIn(agent, "default")); this.end("error"); } },
      };
      // (a host killed as its agent's program came begins that turn a moment later: nobody's, as that host is gone)
      if (run === runs) t = mine;
      return mine;
    };
    D.turn = (_chat, turn, prompt, emit, _account, _make, handing) => { const mine = turnOf(turn, prompt, emit, handing); emit({ type: "turn_started" }); return mine; };
    if (kept) D.takeUp = (_chat, emit, o) => { alone.host = run; for (const x of alone.steers) x.read = undefined; return turnOf(alone.turn, "", emit, undefined, alone, o.read); };
    if (id) { C.resume(); const l = C.get(id), append = l.append.bind(l); l.append = (method, ...x) => { if (mute && method === "chat.notice") throw new Error("the disk is full"); return append(method, ...x); }; }
  };
  // (what waited for an update counts its day from that host's end)
  const cameAt = (m) => (events().some((e) => e.method === "chat.receipt" && e.params.id === m.id && e.params.state === "queued" && e.params.reason === "update") ? Math.max(m.at, since) : m.at);
  // (while its log can't be written, a message isn't taken, and whoever sends it is told)
  // (a host that died has nobody to send it to: the page sends it to the next)
  const say = (m, send) => { if (asItWas) return; sent.set(m.id, m); m.at = Date.now(); try { send(); } catch (e) { if (!mute) throw e; sent.delete(m.id); } };
  const runsNow = () => t && !t.ended;
  const DO = {
    person() { const m = { id: `m${sent.size}`, text: `words-${sent.size};`, had: 0, run: runs, file: rnd(2) ? `f${sent.size}.pdf` : undefined }; say(m, () => C.send(id, { id: m.id, text: m.text, ...(m.file ? { context: { path: m.file } } : {}) })); },
    /** written to the turn that runs: into it, where it takes that */
    steer() { if (!runsNow()) return false; const m = { id: `m${sent.size}`, text: `words-${sent.size};`, had: 0, run: runs, file: rnd(2) ? `f${sent.size}.pdf` : undefined }; say(m, () => C.send(id, { id: m.id, text: m.text, steer: true, ...(m.file ? { context: { path: m.file } } : {}) })); },
    reads() { if (!runsNow()) return false; return t.reads(); },
    away(hours) {
      const host = `h${rnd(2)}`; if (gone.has(host)) return false;
      const m = { id: `ap-${sent.size}`, text: `words-${sent.size};`, had: 0, run: runs, host, until: hours ? Date.now() + HOUR * hours : rnd(2) ? Date.now() + HOUR * (1 + rnd(3)) : Infinity };
      say(m, () => C.send(id, { id: m.id, text: m.text, from: `friend@${host}`, away: { host, ...(m.until < Infinity ? { until: m.until } : {}) } }));
    },
    answer() {
      const q = C.openQuestions(id)[0]; if (!q || [...sent.values()].some((m) => m.q === q.id && !m.back)) return false;
      const m = { id: `m${sent.size}`, text: `words-${sent.size};`, had: 0, run: runs, q: q.id }; say(m, () => C.answer(id, q.id, { id: m.id, text: m.text }));
    },
    ask() { if (C.openQuestions(id).length) return false; C.ask(id, [{ text: "Which one?" }]); },
    back() {
      if (asItWas) return false;
      const all = [...sent.values()].filter((m) => !m.host && !m.back); if (!all.length) return false;
      const m = all[rnd(all.length)]; let is; try { is = C.withdraw(id, m.id); } catch (e) { if (!mute) throw e; } if (is === "withdrawn") { m.back = true; m.before = m.had; }
    },
    /** the person's Stop, for the turn they see run */
    stop() { if (asItWas) return false; const turn = C.running.get(id)?.id; if (!turn) return false; owed = -1; try { if (C.interrupt(id, turn)) for (const m of sent.values()) if (!m.had) m.stop = true; } catch (e) { if (!mute) throw e; } },
    give() { if (!runsNow()) return false; t.give(); },
    take() { if (!runsNow()) return false; t.take(); },
    finish() { if (!runsNow()) return false; if (signedOut && !t.took) t.refuse(); else t.finish(); },
    out() { if (signedOut) return false; signedOut = true; },
    /** signed in, and nobody has said so yet */
    signed() { signedOut = false; },
    async in() { if (!signedOut) return false; signedOut = false; await tick(); C.signedIn(agent); },
    /** its program is gone (an update of the computer's, say): the next turn has it installed, which takes till `there` */
    gone() { if (missing) return false; missing = true; },
    async there() { if (!missing) return false; missing = false; there?.(); await tick(); await tick(); },
    async fails() { if (!there) return false; there("no network"); await tick(); },
    hours(n) { ahead += HOUR * (n || (rnd(5) ? 1 + rnd(3) : 25)); },
    unlink(all) { if (all) { gone.add("h0"); gone.add("h1"); return; } const h = `h${rnd(2)}`; if (gone.has(h) || rnd(3)) return false; gone.add(h); },
    /** no notice can be written until the host starts again */
    mute() { if (mute) return false; mute = true; },
    async update(meanwhile) { if (runsNow() && t.took && !kept) owed = record.length; C.paused = "upgrading"; C.interruptAll(); await tick(); if (meanwhile) meanwhile(); else if (!told && !rnd(3)) DO.person(); C.stopAll(); await tick(); open(); },
    /** (the old host's writes after it go to the old folder) */
    async kill(changed) { let next = asItWas; asItWas = null; if (!next) { next = join(home, `${seed}-${++copies}`); cpSync(dir, next, { recursive: true }); } if (changed) for (const f of readdirSync(next, { recursive: true })) if (f.endsWith(".jsonl")) writeFileSync(join(next, f), changed(readFileSync(join(next, f), "utf8"))); dir = next; open(); },
    /** what waits for its program goes with this host (a keeper whose program doesn't start): how many */
    unreached() { const n = alone.steers.length; alone.steers = alone.steers.filter((x) => x.had); return n - alone.steers.length; },
    /** …or as the next one is being written into the turn */
    dies(how) { if (dies) return false; dies = how ?? ["has", "never"][rnd(2)]; },
  };
  const names = ["person", "person", "away", "away", "answer", "answer", "ask", "back", "give", "give", "take", "finish", "finish", "out", "in", "gone", "there", "fails", "hours", "unlink", "update", "update", "update", "kill", "kill", ...(kept ? ["steer", "steer", "steer", "reads", "dies", "stop"] : [])];
  const step = async (name) => { if (asItWas) await DO.kill(); const at = t; if ((await DO[name]()) === false) return; steps.push(name); if (asItWas) await DO.kill(); if (rnd(4)) await tick(); if (t !== at && MANY === 1) steps.push("→turn"); };
  try {
    open();
    id = C.create(agent, "an order").id;
    if (told) await told(DO, { tick, C: () => C, id, sent, now: () => t });
    else await step("person");
    if (!told) for (let i = 6 + rnd(14); i > 0; i--) await step(names[rnd(names.length)]);
    // …then nothing more goes wrong: signed in, and every turn runs to its end
    steps.push("|"); signedOut = mute = false; dies = ""; if (kept) await new Promise((r) => setTimeout(r, 2)); await tick(); await DO.there(); C.signedIn(agent); await tick();
    // (what couldn't be given as its program wasn't there goes with the person's next message)
    if (!C.isRunning(id) && C.ungiven.get(id)) DO.person();
    for (let i = 0; i < 60 && C.isRunning(id); i++) { if (runsNow()) t.finish(); await tick(); await tick(); }
    if (runsNow() || C.isRunning(id)) wrong.push("it never comes to rest");
    C.payOwed(C.get(id));
    const log = events(), of = (m, why) => log.some((e) => e.method === "chat.receipt" && e.params.id === m.id && e.params.state === "dropped" && e.params.reason === why);
    // (not where it wasn't signed in for a day, or the host
    //  died as it told it to go on: that's said)
    // (nor where all it was given is too old to be given again, or its host is taken out: the person is told that it may not have been read)
    const over = owed === record.length && inIt(record.at(-1).said).every((m) => log.some((e) => e.params.not_again?.includes(m.id)));
    if (owed === record.length && !over && !log.some((e) => /isn't given again by itself/.test(e.params.text ?? "") || /wasn't signed in here within a day/.test(e.params.event?.text ?? ""))) wrong.push("a turn that an update cut off, its agent at work on it, never went on");
    const notices = log.filter((e) => e.method === "chat.notice").map((e) => e.params), unsure = (m) => notices.some((n) => /may not have been|might not|couldn.t tell/.test(n.text) && (!m.host || n.wake || n.not_again?.includes(m.id) && n.text.includes(`@friend@${m.host} `)));
    const waits = new Set([...(C.queued.get(id) ?? []), ...(C.ungiven.get(id)?.msgs ?? [])].map((m) => m.id));
    // (a turn the host died in, not one it stopped itself, shows as cut off: the person sees that, and can go on)
    const cut = new Set(), halted = new Set(), for_ = new Map();
    for (const { method, params: p } of log) {
      if (method === "chat.message" && Array.isArray(p.its)) for_.set(p.id, p.its);
      if (p.event?.type === "turn_started") t = { its: (p.messages ?? []).flatMap((x) => for_.get(x) ?? [x]) };
      if (p.event?.type === "turn_finished" && p.event.ended?.by === "person") { for (const x of t.its) halted.add(x);
        // (…and what went into it, unread: the page shows it in the turn that was stopped)
        for (const e of log) if (e.method === "chat.receipt" && e.params.turn_id === p.turn_id && ["dispatching", "delivered"].includes(e.params.state)) halted.add(e.params.id); }
      if (p.event?.type === "turn_finished") for (const x of t.its) if (p.event.outcome === "error" && p.event.ended?.by === "nobody") cut.add(x); else cut.delete(x);
    }
    // (one to be tried again after a sign-in that didn't come within a day: its turn says that it wasn't signed in)
    const refused = log.some((e) => e.params.event?.code === "host_not_signed_in"), notSent = new Set(refused ? log.filter((e) => e.method === "chat.receipt" && e.params.reason === "late").flatMap((e) => for_.get(e.params.id) ?? []) : []);
    const isOpen = (m) => !!m.q && C.openQuestions(id).some((q) => q.id === m.q);
    for (const m of sent.values()) {
      m.end = m.had ? "given" : m.back ? "taken back" : of(m, "late") ? "late" : of(m, "unlinked") ? "unlinked" : m.stop && (of(m, undefined) || halted.has(m.id)) ? "stopped" : m.host && of(m, "stopped") ? "brought again" : unsure(m) ? "unsure" : cut.has(m.id) ? "cut off" : notSent.has(m.id) ? "late" : !m.host && of(m, "restart") && Date.now() - m.at > 24 * HOUR ? "a day old" : isOpen(m) ? "asked again" : waits.has(m.id) ? "waits" : "lost";
      if (m.had > 1) wrong.push(`${m.id} given ${m.had} times`);
      if (m.had && m.stop) wrong.push(`${m.id} given though the person had pressed Stop since`);
      if (m.had && log.some((e) => e.method === "chat.receipt" && e.params.id === m.id && e.params.state === "possibly_delivered")) wrong.push(`${m.id} given, and it's said that it may not have been`);
      if (m.back && m.had > m.before) wrong.push(`${m.id} given though it was taken back`);
      if (m.end === "lost" || m.end === "waits") wrong.push(`${m.id} ${m.end}`);
      if (m.end === "unlinked" && !notices.some((n) => n.text.includes(`@friend@${m.host}`) && n.text.includes("doesn't work with this one any more"))) wrong.push(`${m.id}: its host was taken out, and nobody was told`);
      // (answered, it's closed; an answer that its agent may not have had has it open again, also one it can't be given again as
      //  it wasn't signed in for a day. Not where there was another)
      if (m.q && isOpen(m) === (m.end === "given") && !unsure(m) && !cut.has(m.id) && !halted.has(m.id) && !notSent.has(m.id) && ![...sent.values()].some((x) => x.q === m.q && x !== m)) wrong.push(`${m.id} ${m.end}, and ${m.q} is ${isOpen(m) ? "open" : "closed"}`);
    }
    if (MANY === 1) console.log(log.map((e) => `${e.method} ${JSON.stringify(e.params).slice(0, 260)}`).join("\n"), "\n", record);
  } catch (e) { wrong.push(String(e?.stack ?? e).slice(0, 400)); }
  // (those that were killed too: their timers would still run, their folder gone)
  finally { for (const x of hosts) try { x.stopAll(); } catch {} }
  return { seed, agent: `${agent}${kept ? ", kept" : ""}`, wrong, steps: steps.join(" "), ends: [...sent.values()].map((m) => m.end), dirs: copies };
}

// ---- what a review found, each by itself
const row = async (words, want, told, how) => { const o = await order(`row${++rows}`, told, how); ok(!o.wrong.length && o.ends.join() === want, words, [o.wrong, o.ends]); };
let rows = 0;
if (MANY > 1) {
  await row("an update cuts a turn off, and what waited behind it is too old by the time the host is up: the turn goes on all the same", "given,late",
    async (DO) => { DO.person(); DO.away(1); await DO.update(DO.hours); });
  await row("…or the host that it came from was taken out", "given,unlinked", async (DO) => { DO.person(); DO.away(); await DO.update(() => DO.unlink(true)); });
  await row("a turn that goes on isn't signed in; signed in, a second update comes before its agent has it: it goes on again", "given",
    async (DO, w) => { DO.person(); await DO.update(); DO.out(); DO.finish(); await w.tick(); await DO.in(); await DO.update(); });
  await row("…or the host dies then", "given", async (DO, w) => { DO.person(); await DO.update(); DO.out(); DO.finish(); await w.tick(); await DO.in(); await DO.kill(); });
  await row("its agent has an answer as an update cuts the turn off, and a second one comes before it's told to go on: it still is, and the question stays closed", "given,given",
    async (DO, w) => {
      DO.person(); DO.finish(); await w.tick(); DO.ask(); DO.answer(); w.now().take(); await DO.update(); await DO.update();
      if (!w.C().isRunning(w.id) || w.C().openQuestions(w.id).length) throw new Error("it doesn't go on, or its question is open");
    });
  await row("what was to begin the next turn waits for its program, and is too old at a second start: the turn before it goes on", "given,late",
    async (DO, w) => { DO.person(); w.now().take(); DO.away(1); DO.gone(); await DO.update(); DO.hours(2); await DO.kill(); });
  await row("told to go on, it's cut off once more before it has said anything: it's told again", "given",
    async (DO, w) => { DO.person(); w.now().take(); await DO.update(); w.now().take(); await DO.update(); if (!w.C().isRunning(w.id)) throw new Error("it doesn't go on"); });
  for (const [words, how, end] of [["is too old by the time its agent would be given it", (DO) => DO.hours(2), "late"], ["comes from a host taken out by then", (DO) => DO.unlink(true), "unlinked"]]) {
    await row(`an update cuts a turn off, and all that waited behind it ${words}: the turn goes on`, `given,${end}`, async (DO, w) => { DO.person(); w.now().take(); DO.away(1); await DO.update(); how(DO); });
    await row("…also after a second update", `given,${end}`, async (DO, w) => { DO.person(); w.now().take(); DO.away(1); await DO.update(); how(DO); await DO.update(); });
  }
  for (const [words, cut] of [["a second update comes", (DO) => DO.update()], ["the host is killed", (DO) => DO.kill()]]) await row(`…and ${words} just as its agent was to be given it: the turn before still goes on`, "given,late",
    async (DO, w) => { DO.person(); w.now().take(); DO.away(1); await DO.update(); w.now().give(); await cut(DO); DO.hours(2); });
  await row("a turn that goes on waits for its program over a start of the host, and is cut off as that has come: it goes on again", "given",
    async (DO, w) => { DO.person(); w.now().take(); DO.gone(); await DO.update(); await DO.update(); await DO.there(); await DO.update(); });
  await row("…or it isn't signed in, and once it is, an update comes before its agent has it", "given",
    async (DO, w) => { DO.person(); w.now().take(); DO.out(); await DO.update(); w.now().give(); DO.finish(); await DO.kill(); await DO.in(); w.now().give(); await DO.update(); });
  for (const [words, how, end] of [["its host is taken out", (DO) => DO.unlink(true), "unlinked"], ["it's too old", (DO) => DO.hours(2), "late"]]) await row(`what waited behind a turn that an update cut off is refused, not signed in, and ${words} before that's done: the turn before goes on`, `given,${end}`,
    async (DO, w) => { DO.person(); w.now().take(); DO.away(1); await DO.update(); DO.out(); DO.finish(); await w.tick(); how(DO); await DO.in(); });
  await row("…or the person takes it back: the turn before goes on, and says that it isn't signed in", "given,taken back",
    async (DO, w) => {
      DO.person(); w.now().take(); await DO.update(DO.person); DO.out(); DO.finish(); await w.tick();
      if (w.C().withdraw(w.id, "m1") !== "withdrawn") throw new Error("not taken back"); Object.assign(w.sent.get("m1"), { back: true, before: 0 });
      if (!w.C().isRunning(w.id) && !w.C().ungiven.get(w.id)?.msgs.some((x) => x.id.startsWith("on-"))) throw new Error("it doesn't go on");
    });
  await row("…or the host stops, and once more a day later, before it's signed in: the turn before goes on, and the message is too old", "given,a day old",
    async (DO, w) => { DO.person(); w.now().take(); await DO.update(DO.person); DO.out(); DO.finish(); await DO.update(); await DO.kill(); DO.hours(25); await DO.kill(); await DO.in(); if (!w.C().isRunning(w.id)) throw new Error("it doesn't go on"); });
  await row("another agent's message was on its way into a turn, and is noted as read, but not that it was delivered: no later start says that it may not have been read", "given",
    async (DO, w) => {
      DO.person(); w.now().take(); const l = w.C().get(w.id), turn_id = w.now().id;
      l.append("chat.message", { id: "as-1", author: "agent", from: "friend", text: "one more", steer: true });
      for (const state of ["dispatching", "read"]) l.append("chat.receipt", { id: "as-1", state, turn_id }, true);
      for (let i = 0; i < 2; i++) await DO.kill();
      const said = w.C().get(w.id).after(0, 1e9).filter((e) => e.method === "chat.receipt" && e.params.id === "as-1").map((e) => e.params.state).join();
      if (said !== "dispatching,read") throw new Error(said);
    });
  // ---- a turn that goes on, and isn't signed in: what it gives again is as things are by then
  /** an answer (m1) is cut off before its agent had it, and what gives it again is refused */
  const refused = async (DO, w, more) => { DO.person(); DO.ask(); DO.answer(); more?.(); DO.finish(); await w.tick(); w.now().give(); await DO.update(() => {}); DO.out(); DO.finish(); await w.tick(); };
  /** another answer to the same question; the first is over with it */
  const instead = (w) => { const m = { id: "b1", text: "words-b1;", had: 0, run: 0, at: Date.now(), q: "q1" }; w.sent.set(m.id, m); w.C().answer(w.id, "q1", { id: m.id, text: m.text }); over(w); };
  const over = (w) => Object.assign(w.sent.get("m1"), { back: true, before: w.sent.get("m1").had });
  const older = (text) => text.replaceAll(/,"its":\[[^\]]*\]/g, "");
  for (const [log, change] of [["", undefined], [" (noted by an older host)", older]]) {
    await row(`an answer's turn goes on, refused; another answer is given then: only that one goes${log}`, "given,taken back,given", async (DO, w) => { await refused(DO, w); await DO.kill(change); instead(w); await DO.in(); });
    await row(`…or its question is closed: none goes${log}`, "given,taken back", async (DO, w) => { await refused(DO, w); await DO.kill(change); w.C().dismiss(w.id, "q1"); over(w); delete w.sent.get("m1").q; await DO.in(); if (w.C().isRunning(w.id)) throw new Error("it goes on"); });
  }
  await row("…or it's sent once more while an update waits, and taken back: it doesn't go, and its question is open", "given,taken back", async (DO, w) => {
    await refused(DO, w); await DO.update(() => { const m = w.sent.get("m1"); w.C().answer(w.id, "q1", { id: m.id, text: m.text }); if (w.C().withdraw(w.id, m.id) !== "withdrawn") throw new Error("not taken back"); over(w); });
    await DO.in(); if (!w.C().openQuestions(w.id).length) throw new Error("its question is closed");
  });
  await row("…with an instruction beside it, and another answer waits with that for the program over a start: the instruction and that answer go", "given,taken back,given,given", async (DO, w) => {
    await refused(DO, w, () => DO.person()); DO.gone(); DO.signed(); instead(w); await w.tick(); await DO.kill(); await DO.there();
  });
  /** another host's message of two lines (it's too old an hour later) */
  const lines = (w) => { const m = { id: "ap-9", text: "words-9;", had: 0, run: 0, host: "h0", at: Date.now(), until: Date.now() + HOUR }; w.sent.set(m.id, m); w.C().send(w.id, { id: m.id, text: `${m.text}\nand a second line`, from: "friend@h0", away: { host: "h0", until: m.until } }); };
  await row("…with another host's message of two lines beside it, noted by an older host, and the question closed: that message goes", "given,taken back,given", async (DO, w) => {
    await refused(DO, w, () => lines(w)); await DO.kill(older); w.C().dismiss(w.id, "q1"); over(w); delete w.sent.get("m1").q; await DO.in();
  });
  await row("…that message alone, noted so, and too old by the time it's signed in: it doesn't go, and that's said", "given,unsure", async (DO, w) => {
    DO.person(); lines(w); DO.finish(); await w.tick(); w.now().give(); await DO.update(() => {}); DO.out(); DO.finish(); await w.tick(); await DO.kill(older); DO.hours(2); await DO.in();
  });
  await row("a message whose sender gave it an id that begins as the host's own do: cut off by an update, it's given with its words", "given", async (DO, w) => {
    const m = { id: "on-call", text: "words-x;", file: "x.pdf", had: 0, run: 0, at: Date.now() }; w.sent.set(m.id, m); w.C().send(w.id, { id: m.id, text: m.text, context: { path: m.file } }); w.now().give(); await DO.update(() => {});
  });
  await row("told to go on, and cut off by an update once more: nothing says that it isn't given again, as it is", "given", async (DO, w) => {
    DO.person(); w.now().take(); await DO.update(() => {}); w.now().take(); await DO.update(() => {}); await w.tick();
    if (!w.C().isRunning(w.id) || /isn't given again by itself/.test(JSON.stringify(w.C().get(w.id).after(0, 1e9)))) throw new Error("that's said, or it doesn't go on");
  });
  await row("another host's message whose agent's program can't be installed: it isn't had, also after a start, and once it's too old that's what became of it", "late", async (DO, w) => {
    DO.gone(); DO.away(1); await w.tick(); const became = () => w.C().became(w.id, "ap-0"), was = [];
    await DO.update(() => {}); await DO.fails(); was.push(became()); await DO.kill(); was.push(became()); DO.hours(2); was.push(became());
    const u = w.C().ungiven.get(w.id); if (u) w.C().retry(w.id, u.turn); was.push(became());
    if (was.join() !== "starting,starting,late,late") throw new Error(was.join());
  });
  // ---- its agent ran on without the host
  for (const [words, put, end] of [["an answer", (DO) => { DO.ask(); DO.dies("never"); DO.answer(); }, "asked again"], ["what the person wrote", (DO) => { DO.dies("never"); DO.steer(); }, "given"]]) await row(`${words} that didn't get into the running turn as the host died is queued again: also where that turn ends well, and the next one's program can't be installed, over an update`, `given,${end},given`,
    async (DO, w) => { DO.person(); w.now().take(); DO.gone(); put(DO); await DO.kill(); DO.finish(); await w.tick(); await DO.update(() => {}); await DO.fails(); }, { keeps: true, of: "claude" });
  await row("what the person wrote went into a running turn only at the next start, whose host dies too before the agent's program has it: it's given all the same", "given,given",
    async (DO, w) => { DO.person(); w.now().take(); DO.dies("never"); DO.steer(); await DO.kill(); await new Promise((r) => setTimeout(r, 2)); if (!DO.unreached()) throw new Error("it wasn't put into the turn"); await DO.kill(); }, { keeps: true, of: "claude" });
  // (a deadline that passes between two looks at the clock: whichever they are, it's given, or the person is told)
  const all = [];
  for (let at = 1; at <= 40; at++) { const o = await order(`clock${at}`, async (DO, w) => { DO.away(1); w.now().give(); await DO.update(); reads = at; w.now().give(); await w.tick(); reads = 0; }); all.push({ at, ...o }); }
  ok(all.every((o) => !o.wrong.length) && ["given", "unsure"].every((e) => all.some((o) => o.ends[0] === e)), "a message's deadline passes at any of the next 40 looks at the clock, as it's to be given again: it is, or the person is told that it may not have been read", all.filter((o) => o.wrong.length).map((o) => [o.at, o.ends, o.wrong]));
  await row("a message that waits for its agent's program over a start of the host, and past its deadline: not given", "late",
    async (DO, w) => { DO.gone(); DO.away(1); await w.tick(); await DO.update(DO.hours); });
  await row("…also where the deadline passes only while the program is installed", "late", async (DO, w) => { DO.gone(); DO.away(1); await w.tick(); await DO.update(); DO.hours(); await DO.there(); });
  await row("…and where its host is taken out in that time; what the person wrote is given", "unlinked,given,given",
    async (DO, w) => { DO.gone(); DO.away(); await w.tick(); DO.person(); await DO.fails(); DO.person(); await w.tick(); DO.unlink(true); });
  await row("a deadline that passes between a turn's start and the moment its agent is given it", "late", async (DO) => { DO.gone(); DO.away(1); await DO.update(); DO.hours(); await DO.there(); });
  await row("another host's message that waits behind a turn whose program is missing: not given once it's a day old", "given,late",
    async (DO, w) => { DO.gone(); DO.person(); await w.tick(); DO.away(72); await DO.update(); DO.hours(25); await DO.there(); });
  await row("one that an update cut off, and its host is taken out before it's given again: the person is told, also if only the next start can write it", "unsure",
    async (DO, w) => { DO.away(72); await w.now().give(); await DO.update(); DO.mute(); DO.unlink(true); w.now().finish(); await w.tick(); await DO.kill(); });
  await row("…also of two such messages: both are named", "given,unsure,unsure",
    async (DO, w) => { DO.person(); DO.away(72); DO.away(72); w.now().finish(); await w.tick(); w.now().give(); await DO.update(); DO.mute(); DO.unlink(true); w.now().finish(); await w.tick(); await DO.kill(); });
  await row("one that's tried again after a sign-in counts its day from when it came", "late",
    async (DO, w) => { DO.away(72); DO.out(); DO.finish(); await w.tick(); DO.hours(14); await DO.in(); await DO.update(); DO.hours(12); await w.tick(); if (w.now()?.give?.() !== undefined && w.sent.get("ap-0").had) throw new Error("given"); });
  for (const [words, how] of [["too old", (DO) => DO.hours(2)], ["from a host taken out", (DO) => DO.unlink(true)]]) await row(`an answer waits for its agent's program, and one behind it is dropped, ${words}: the answer is given`, words === "too old" ? "given,late" : "given,unlinked",
    async (DO, w) => { DO.ask(); DO.gone(); DO.answer(); await w.tick(); DO.away(1); await DO.update(() => how(DO)); });
  await row("another host's message is refused, not signed in, and tried again as the host dies: given after that (the turn of the person's own words shows as cut off)", "given,cut off",
    async (DO, w) => { DO.away(); DO.out(); DO.finish(); await w.tick(); DO.person(); await DO.kill(); });
  await row("an answer cut off by an update, sent once more as that waits, and then taken back: not given, and its question is open", "given,taken back",
    async (DO, w) => {
      DO.person(); DO.finish(); await w.tick(); DO.ask(); DO.answer();
      await DO.update(() => { const m = w.sent.get("m1"); w.C().answer(w.id, m.q, { id: m.id, text: m.text }); m.back = w.C().withdraw(w.id, m.id) === "withdrawn"; m.before = 0; });
      if (!w.C().openQuestions(w.id).length) throw new Error("its question is closed");
    });
  await row("the word that a host was taken out can't be written, and the host dies: it's said at the next start", "given,unlinked",
    async (DO) => { DO.person(); DO.away(); DO.mute(); DO.unlink(true); DO.finish(); await tick(); await DO.kill(); });
}

const ends = {}, bad = [];
try {
  for (let i = FIRST; i < FIRST + MANY; i++) {
    const o = await order(i, undefined, process.env.KEPT ? { keeps: true, of: "claude" } : undefined);
    for (const e of o.ends) ends[e] = (ends[e] ?? 0) + 1;
    if (o.wrong.length) bad.push(o);
    await tick(); rmSync(join(home, String(i)), { recursive: true, force: true });
    for (let k = 1; k <= o.dirs; k++) rmSync(join(home, `${i}-${k}`), { recursive: true, force: true });
  }
} finally { rmSync(home, { recursive: true, force: true }); }
console.log(JSON.stringify(ends));
for (const o of bad.sort((a, b) => a.steps.length - b.steps.length).slice(0, process.env.SHOW ? Number(process.env.SHOW) : 5)) console.log(`${o.seed} ${o.agent}: ${o.wrong.join("; ")}\n    ${o.steps}`);
ok(!bad.length, `${MANY} random orders: each message given once and whole, or never and it's said why`, `${bad.length} orders went wrong: ${bad.slice(0, 20).map((o) => o.seed).join(" ")}`);
if (MANY > 1000 && !process.env.KEPT) ok(["given", "taken back", "late", "unlinked", "unsure"].every((e) => ends[e] > 5), "…and every such end was among them", ends);
done();
