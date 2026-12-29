// Messages to an agent, whatever comes between: updates and kills of the host at any step of a turn, a sign-in that fails, a
// program that takes hours to install, deadlines that pass, hosts taken out, messages taken back. In random orders, each
// from its number: a message is given once, whole; or never, and then something says why; and none is given that shouldn't
// be any more. With the real conversations, logs and restarts, and a stand-in for the agent's program.
//   bun host/test/test-update-orders.mjs [how many, 1500] [the first, 0]      (one order, told step by step: … 1 NUMBER)
// ci: checks.1 order=102 runner=bun
import "../../web/own-home.mjs";
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bootNow } from "../src/agents/given.ts";
import { notSignedIn } from "../src/agents/turn.ts";
import { Chats } from "../src/chats/chats.ts";
import { check } from "./kit.mjs";

const { ok, done } = check("update-orders");
const MANY = Number(process.argv[2] ?? 1500), FIRST = Number(process.argv[3] ?? 0);
const home = mkdtempSync(join(existsSync("/dev/shm") ? "/dev/shm" : tmpdir(), "sborders-")), boot = bootNow(), tick = () => new Promise((r) => setImmediate(r));
const clock = Date.now, HOUR = 3_600_000;
let ahead = 0, reads = 0;
// (reads: at that one from now, a deadline of an hour has just passed)
Date.now = () => { if (reads && !--reads) ahead += HOUR + 1; return clock() + ahead; };

/** One order of steps, random or `told`: what went wrong in it (nothing, if all's well), its steps, and what became of its
 *  messages. */
async function order(seed, told) {
  let r = Math.imul(seed + 7919, 2654435761) >>> 0;
  const rnd = (n) => { r = (Math.imul(r, 1664525) + 1013904223) >>> 0; return Math.floor((n * r) / 2 ** 32); };
  for (let i = 0; i < 5; i++) rnd(2);
  const agent = rnd(2) ? "claude" : "codex", steps = [], wrong = [], gone = new Set(), record = [], sent = new Map();
  let dir = join(home, String(seed)), C, t = null, id, runs = 0, copies = 0, signedOut = false, missing = false, there = null, mute = false, since = 0, owed = -1, blind = false;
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
    // (what the agent has, by its own record: the host reads that as it starts)
    if (C) Object.getPrototypeOf(C.driver(agent)).after = (m) => (blind ? null : record.slice(m.size));
    C = new Chats({
      dir, alone: true, log: () => {}, onEvent: () => {}, account: () => ({ id: "default", configDir: home }),
      claude: { cwd: home, bin: () => { throw new Error("no program here"); }, privateDir: home, mcp: () => "{}", system: "" },
      codex: { cwd: home, bin: () => { throw new Error("no program here"); }, overrides: [] },
      contextNote: (_m, c) => `\n(shown: ${c.path})`, works: (host) => !gone.has(host),
      prepare: () => (missing ? async (say) => { say({ type: "model_prep", state: "load", program: "it", step: "download", text: "Installing it" }); await (there ? coming : (coming = gate())); } : null),
    });
    const D = C.driver(agent);
    Object.assign(D, { mark: () => ({ boot, size: record.length, at: Date.now() }), after: (m) => record.slice(m.size), settled: () => true });
    D.turn = (_chat, turn, prompt, emit, _account, _make, handing) => {
      let over, text;
      const mine = {
        id: turn, prompt, done: new Promise((f) => (over = f)), ended: false, canSteer: () => false, steer: () => false,
        interrupt() { this.end("interrupted"); },
        end(outcome) { if (this.ended) return; this.ended = true; emit({ type: "turn_finished", outcome }); over(outcome); },
        /** the program is there, and is about to be given it: false if it isn't to be */
        give() {
          if (text !== undefined) return true;
          try { text = handing(prompt) ?? prompt; } catch (e) { emit({ type: "turn_error", code: "x", message: String(e) }); this.end("error"); return false; }
          for (const m of inIt(text)) {
            if (m.host && gone.has(m.host)) wrong.push(`${m.id} given though its host was taken out`);
            if (m.host && m.run < runs && cameAt(m) < Date.now() - 24 * HOUR - 1000) wrong.push(`${m.id} given though it's days old`);
            if (m.host && m.run < runs && m.until < Date.now() - 1000) wrong.push(`${m.id} given after its deadline`);
          }
          return true;
        },
        /** …and has it */
        take() {
          if (this.took) return true;
          if (!this.give()) return false;
          this.took = true; record.push({ said: text });
          const again = /You may not have got /.test(text);
          // (one that may have been had is given again with a word that says so)
          for (const m of inIt(text)) { if (!again || !m.had) m.had++; if (m.file && !text.includes(`(shown: ${m.file})`)) wrong.push(`${m.id} given without its file`); }
          return true;
        },
        /** …and is at work on it */
        work() { if (this.take()) emit({ type: "text_delta", text: "on it" }); },
        finish() { if (this.take()) { emit({ type: "text_delta", text: "done" }); this.end("completed"); } },
        refuse() { if (this.give()) { emit(notSignedIn(agent, "default")); this.end("error"); } },
      };
      // (a host killed as its agent's program came begins that turn a moment later: nobody's, as that host is gone)
      if (run === runs) t = mine;
      emit({ type: "turn_started" });
      return mine;
    };
    if (id) { C.resume(); const l = C.get(id), append = l.append.bind(l); l.append = (method, ...x) => { if (mute && method === "chat.notice") throw new Error("the disk is full"); return append(method, ...x); }; }
  };
  // (what waited for an update counts its day from that host's end)
  const cameAt = (m) => (events().some((e) => e.method === "chat.receipt" && e.params.id === m.id && e.params.state === "queued" && e.params.reason === "update") ? Math.max(m.at, since) : m.at);
  // (while its log can't be written, a message isn't taken, and whoever sends it is told)
  const say = (m, send) => { sent.set(m.id, m); m.at = Date.now(); try { send(); } catch (e) { if (!mute) throw e; sent.delete(m.id); } };
  const runsNow = () => t && !t.ended;
  const DO = {
    person() { const m = { id: `m${sent.size}`, text: `words-${sent.size};`, had: 0, run: runs, file: rnd(2) ? `f${sent.size}.pdf` : undefined }; say(m, () => C.send(id, { id: m.id, text: m.text, ...(m.file ? { context: { path: m.file } } : {}) })); },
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
      const all = [...sent.values()].filter((m) => !m.host && !m.back); if (!all.length) return false;
      const m = all[rnd(all.length)]; let is; try { is = C.withdraw(id, m.id); } catch (e) { if (!mute) throw e; } if (is === "withdrawn") { m.back = true; m.before = m.had; }
    },
    give() { if (!runsNow()) return false; t.give(); },
    take() { if (!runsNow()) return false; t.take(); },
    work() { if (!runsNow() || signedOut && !t.took) return false; t.work(); },
    finish() { if (!runsNow()) return false; if (signedOut && !t.took) t.refuse(); else t.finish(); },
    out() { if (signedOut) return false; signedOut = true; },
    /** signed in, and nobody has said so yet */
    signed() { signedOut = false; },
    /** its agent's record can't be read from now on */
    blind() { blind = true; },
    async in() { if (!signedOut) return false; signedOut = false; await tick(); C.signedIn(agent); },
    /** its program is gone (an update of the computer's, say): the next turn has it installed, which takes till `there` */
    gone() { if (missing) return false; missing = true; },
    async there() { if (!missing) return false; missing = false; there?.(); await tick(); await tick(); },
    async fails() { if (!there) return false; there("no network"); await tick(); },
    hours(n) { ahead += HOUR * (n || (rnd(5) ? 1 + rnd(3) : 25)); },
    unlink(all) { if (all) { gone.add("h0"); gone.add("h1"); return; } const h = `h${rnd(2)}`; if (gone.has(h) || rnd(3)) return false; gone.add(h); },
    /** no notice can be written until the host starts again */
    mute() { if (mute) return false; mute = true; },
    async update(meanwhile) { if (runsNow() && t.took) owed = record.length; C.paused = "upgrading"; C.interruptAll(); await tick(); if (meanwhile) meanwhile(); else if (!told && !rnd(3)) DO.person(); C.stopAll(); await tick(); open(); },
    /** (the old host's writes after it go to the old folder) */
    async kill(changed) { const next = join(home, `${seed}-${++copies}`); cpSync(dir, next, { recursive: true }); if (changed) for (const f of readdirSync(next, { recursive: true })) if (f.endsWith(".jsonl")) writeFileSync(join(next, f), changed(readFileSync(join(next, f), "utf8"))); dir = next; open(); },
  };
  const names = ["person", "person", "away", "away", "answer", "answer", "ask", "back", "give", "give", "take", "work", "finish", "finish", "out", "in", "gone", "there", "fails", "hours", "unlink", "update", "update", "update", "kill", "kill"];
  const step = async (name) => { const at = t; if ((await DO[name]()) === false) return; steps.push(name); if (rnd(4)) await tick(); if (t !== at && MANY === 1) steps.push("→turn"); };
  try {
    open();
    id = C.create(agent, "an order").id;
    if (told) await told(DO, { tick, C: () => C, id, sent, gone, now: () => t });
    else await step("person");
    if (!told) for (let i = 6 + rnd(14); i > 0; i--) await step(names[rnd(names.length)]);
    // …then nothing more goes wrong: signed in, and every turn runs to its end
    steps.push("|"); signedOut = mute = false; await tick(); await DO.there(); C.signedIn(agent); await tick();
    // (what couldn't be given as its program wasn't there goes with the person's next message)
    if (!C.isRunning(id) && C.ungiven.get(id)) DO.person();
    for (let i = 0; i < 60 && C.isRunning(id); i++) { if (runsNow()) t.finish(); await tick(); await tick(); }
    if (runsNow() || C.isRunning(id)) wrong.push("it never comes to rest");
    C.payOwed(C.get(id));
    const log = events(), of = (m, why) => log.some((e) => e.method === "chat.receipt" && e.params.id === m.id && e.params.state === "dropped" && e.params.reason === why);
    // (not where it wasn't signed in for a day, or the host
    //  died as it told it to go on: that's said)
    // (nor where all it was given is too old to be given again, or its host is taken out: the person is told that it may not have been read)
    // (nor where a second update cut off the turn in its place, and what that one had been given is too old: so said too)
    const last1 = log.findLast((e) => e.method === "chat.message" && e.params.author === "host" && e.params.its);
    const over = owed === record.length && !!last1?.params.its.every((x) => log.some((e) => e.params.not_again?.includes(x))) || owed === record.length && inIt(record.at(-1).said).every((m) => log.some((e) => e.params.not_again?.includes(m.id)));
    // (nor where the host died as the turn in its place was given a message: nobody can tell whether its agent has that, and it's shown as cut off)
    //  Also where one more turn came after that, and its agent had nothing: what it was for was taken back, or too old
    const worked = log.findLastIndex((e) => e.params.event?.type === "text_delta");
    const died = log.slice(worked + 1).some((f) => f.params.event?.type === "turn_finished" && f.params.event.ended?.by === "nobody" && !log.find((e) => e.params.turn_id === f.params.turn_id && e.params.messages)?.params.messages.every((x) => x.startsWith("on-")));
    if (owed === record.length && !over && !died && !log.some((e) => /isn't given again by itself/.test(e.params.text ?? "") || /wasn't signed in here within a day/.test(e.params.event?.text ?? ""))) wrong.push("a turn that an update cut off, its agent at work on it, never went on");
    const notices = log.filter((e) => e.method === "chat.notice").map((e) => e.params), unsure = (m) => notices.some((n) => /may not have been|might not|couldn.t tell/.test(n.text) && (!m.host || n.wake || n.not_again?.includes(m.id) && n.text.includes(`@friend@${m.host} `)));
    const waits = new Set([...(C.queued.get(id) ?? []), ...(C.ungiven.get(id)?.msgs ?? [])].map((m) => m.id));
    // (a turn the host died in, not one it stopped itself, shows as cut off: the person sees that, and can go on)
    const cut = new Set(), for_ = new Map();
    for (const { method, params: p } of log) {
      if (method === "chat.message" && Array.isArray(p.its)) for_.set(p.id, p.its);
      if (p.event?.type === "turn_started") t = { its: (p.messages ?? []).flatMap((x) => for_.get(x) ?? [x]) };
      if (p.event?.type === "turn_finished") for (const x of t.its) if (p.event.outcome === "error" && p.event.ended?.by === "nobody") cut.add(x); else cut.delete(x);
    }
    // (one to be tried again after a sign-in that didn't come within a day: its turn says that it wasn't signed in)
    const refused = log.some((e) => e.params.event?.code === "host_not_signed_in"), notSent = new Set(refused ? log.filter((e) => e.method === "chat.receipt" && e.params.reason === "late").flatMap((e) => for_.get(e.params.id) ?? []) : []);
    const isOpen = (m) => !!m.q && C.openQuestions(id).some((q) => q.id === m.q);
    for (const m of sent.values()) {
      m.end = m.had ? "given" : m.back ? "taken back" : of(m, "late") ? "late" : of(m, "unlinked") ? "unlinked" : m.host && of(m, "stopped") ? "brought again" : unsure(m) ? "unsure" : cut.has(m.id) ? "cut off" : notSent.has(m.id) ? "late" : !m.host && of(m, "restart") && Date.now() - m.at > 24 * HOUR ? "a day old" : isOpen(m) ? "asked again" : waits.has(m.id) ? "waits" : "lost";
      if (m.had > 1) wrong.push(`${m.id} given ${m.had} times`);
      if (m.back && m.had > m.before) wrong.push(`${m.id} given though it was taken back`);
      if (m.end === "lost" || m.end === "waits") wrong.push(`${m.id} ${m.end}`);
      if (m.end === "unlinked" && !notices.some((n) => n.text.includes(`@friend@${m.host}`) && n.text.includes("doesn't work with this one any more"))) wrong.push(`${m.id}: its host was taken out, and nobody was told`);
      // (answered, it's closed; an answer that its agent may not have had has it open again, also one it can't be given again as
      //  it wasn't signed in for a day. Not where there was another)
      if (m.q && isOpen(m) === (m.end === "given") && !unsure(m) && !cut.has(m.id) && !notSent.has(m.id) && ![...sent.values()].some((x) => x.q === m.q && x !== m)) wrong.push(`${m.id} ${m.end}, and ${m.q} is ${isOpen(m) ? "open" : "closed"}`);
    }
    if (MANY === 1) console.log(log.map((e) => `${e.method} ${JSON.stringify(e.params).slice(0, 260)}`).join("\n"), "\n", record);
  } catch (e) { wrong.push(String(e?.stack ?? e).slice(0, 400)); }
  finally { try { C.stopAll(); } catch {} }
  return { seed, agent, wrong, steps: steps.join(" "), ends: [...sent.values()].map((m) => m.end), dirs: copies };
}

// ---- what a review found, each by itself
const row = async (words, want, told) => { const o = await order(`row${++rows}`, told); ok(!o.wrong.length && o.ends.join() === want, words, [o.wrong, o.ends]); };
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
  await row("…also where it isn't signed in then, and is later: it goes on, its question closed all along", "given,given",
    async (DO, w) => {
      DO.person(); DO.finish(); await w.tick(); DO.ask(); DO.answer(); w.now().take(); DO.out(); await DO.update(); DO.finish(); await w.tick();
      const open = w.C().openQuestions(w.id).length; await DO.in();
      if (open || !w.C().isRunning(w.id)) throw new Error(open ? "its question is open" : "it doesn't go on");
    });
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
  await row("…or the host stops, and once more a day later, before it's signed in: the turn before goes on, and the message is said to be too old", "given,late",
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
  // ---- a turn that an update cut off, and one with what came meanwhile in its place: if that one's agent never gets it, the
  //      turn before goes on
  const instead2 = async (DO, w, what) => { DO.person(); w.now().work(); await DO.update(what); };
  /** the turn before goes on now, told so by the host */
  const goes = (w) => { const said = w.C().get(w.id).after(0, 1e9).filter((e) => e.method === "chat.message" && e.params.author === "host").length; if (!w.C().isRunning(w.id) || said !== 1) throw new Error(`the turn before doesn't go on (told so ${said} times)`); };
  const back = (w, id) => { const m = w.sent.get(id); if (w.C().withdraw(w.id, id) !== "withdrawn") throw new Error("not taken back"); Object.assign(m, { back: true, before: m.had }); };
  await row("what came is too old just as its agent would be given it: the turn before goes on", "given,late", async (DO, w) => {
    await instead2(DO, w, () => DO.away(1)); DO.hours(2); w.now().give(); await w.tick(); goes(w);
  });
  await row("…or is taken back while its agent's program is installed", "given,taken back", async (DO, w) => {
    DO.person(); w.now().work(); DO.gone(); await DO.update(() => DO.person()); back(w, "m1"); await w.tick(); goes(w); await DO.there();
  });
  await row("…or was refused, not signed in, and is taken back", "given,taken back", async (DO, w) => {
    await instead2(DO, w, () => DO.person()); DO.out(); DO.finish(); await w.tick(); back(w, "m1"); await w.tick(); goes(w); await DO.in();
  });
  await row("…or was refused, and is too old by the time it's signed in", "given,late", async (DO, w) => {
    await instead2(DO, w, () => DO.away(1)); DO.out(); DO.finish(); await w.tick(); DO.hours(2); await DO.in(); goes(w);
  });
  await row("…or was refused, it's signed in while an update waits that doesn't come, and it's too old then", "given,late", async (DO, w) => {
    await instead2(DO, w, () => DO.away(1)); DO.out(); DO.finish(); await w.tick(); w.C().paused = "upgrading"; await DO.in(); DO.hours(2); w.C().paused = null; w.C().resume(); await w.tick(); goes(w);
  });
  await row("…or still waited to be given at a second update, and is too old after that", "given,late", async (DO, w) => {
    await instead2(DO, w, () => DO.away(1)); await DO.update(() => {}); DO.hours(2); w.now().give(); await w.tick(); goes(w);
  });
  await row("the agent is told to go on, with the answer it may not have had, and is at work on that at a second update: its question stays closed", "given,given,given", async (DO, w) => {
    DO.person(); DO.ask(); DO.answer(); DO.finish(); await w.tick(); w.now().take(); await DO.update(() => {}); w.now().work(); await DO.update(() => DO.person()); w.now().finish(); await w.tick();
    if (w.C().openQuestions(w.id).length) throw new Error("it's open");
  });
  /** m1 is sent once more while an update waits (and `then`) */
  const again = (w, then) => { w.C().paused = "upgrading"; const m = w.sent.get("m1"); w.C().answer(w.id, "q1", { id: m.id, text: m.text }); then?.(); };
  const givenUp = async (w) => { w.C().paused = null; w.C().resume(); await w.tick(); };
  await row("an answer's turn goes on, refused; the answer is sent once more while an update waits: after that it's given once", "given,given", async (DO, w) => {
    await refused(DO, w); await DO.update(() => again(w)); await DO.in(); const both = [w.now()?.prompt, ...(w.C().queued.get(w.id) ?? []).map((m) => m.text)].join(); if (both.split("words-1;").length !== 2) throw new Error("it isn't there once");
  });
  await row("…or it's taken back then, and the update doesn't come: it isn't given, and nothing goes on", "given,taken back", async (DO, w) => {
    await refused(DO, w); again(w, () => back(w, "m1")); await givenUp(w); await DO.in(); if (w.C().isRunning(w.id) || w.C().ungiven.get(w.id)) throw new Error("it goes on, or waits to");
  });
  await row("…with an instruction beside it: only that goes", "given,taken back,given", async (DO, w) => {
    await refused(DO, w, () => DO.person()); again(w, () => back(w, "m1")); await givenUp(w); await DO.in(); if (!w.C().isRunning(w.id)) throw new Error("it doesn't go on");
  });
  await row("…taken back at a host that didn't look at what a turn gives again: not given after its next start either", "given,taken back", async (DO, w) => {
    await refused(DO, w); w.C().recheck = () => {}; again(w, () => back(w, "m1")); await DO.kill(); await DO.in();
  });
  await row("what an update cut off goes on, refused, and with the person's next message; an update cuts that off before its agent has it: it's given after that", "given,given", async (DO, w) => {
    DO.person(); w.now().work(); await DO.update(() => {}); DO.out(); DO.finish(); await w.tick(); DO.signed(); DO.person(); await w.tick(); await DO.update(() => {});
  });
  await row("the host dies as it ends a turn for an update that has another go on, given and not known to be had, and its record can't be read: it doesn't go on, and that's said", "given", async (DO, w) => {
    DO.blind(); DO.person(); w.now().work(); await DO.update(() => {}); w.now().give(); const C = w.C(); C.paused = "upgrading"; C.unhad = C.cutOff = () => {}; C.interruptAll(); await DO.kill();
    if (w.C().isRunning(w.id) || !/isn't given again by itself/.test(JSON.stringify(w.C().get(w.id).after(0, 1e9)))) throw new Error("it goes on, or that isn't said");
  });
  await row("a message with the very id of the host's own word to go on: given as what it is, once", "given,given", async (DO, w) => {
    DO.person(); w.now().work(); const m = { id: `on-${w.now().id}`, text: "words-x;", had: 0, run: 0, at: 0 }; await DO.update(() => { m.at = Date.now(); w.sent.set(m.id, m); w.C().send(w.id, { id: m.id, text: m.text }); }); w.now().finish(); await w.tick();
  });
  await row("…and a second update comes before its agent has it: it's given after that", "given,given", async (DO, w) => {
    DO.person(); w.now().work(); const m = { id: `on-${w.now().id}`, text: "words-x;", had: 0, run: 0, at: 0 }; await DO.update(() => { m.at = Date.now(); w.sent.set(m.id, m); w.C().send(w.id, { id: m.id, text: m.text }); }); await DO.update(() => {});
  });
  await row("a message with an id that begins so, refused, tried again as the host dies: given once, as any other", "given", async (DO, w) => {
    const m = { id: "on-call", text: "words-x;", had: 0, run: 0, at: Date.now() }; w.sent.set(m.id, m); DO.out(); w.C().send(w.id, { id: m.id, text: m.text }); DO.finish(); await w.tick(); DO.signed(); w.C().retry(w.id, w.C().ungiven.get(w.id).turn); await w.tick(); await DO.kill();
  });
  await row("another host's message waits 20 hours for an update, and 10 more for its agent's program: its day counts from that host's end", "given,given,given", async (DO, w) => {
    DO.person(); w.now().work(); await DO.update(() => { const m = { id: "ap-9", text: "words-9;", had: 0, run: 1, host: "h0", at: Date.now(), until: Infinity }; w.sent.set(m.id, m); w.C().send(w.id, { id: m.id, text: m.text, from: "friend@h0", away: { host: "h0" } }); DO.hours(20); DO.gone(); DO.person(); });
    DO.hours(10); await DO.there();
  });
  await row("another host's message and the person's in one turn, and the first is too old as they're given: the other is, and every receipt names its message", "given,late,given", async (DO, w) => {
    await instead2(DO, w, () => { DO.away(1); DO.person(); }); DO.hours(2); w.now().give(); await w.tick();
    if (w.C().get(w.id).after(0, 1e9).some((e) => e.method === "chat.receipt" && typeof e.params.id !== "string")) throw new Error("one names none");
  });
  await row("that a message may not have been read is said once, however often the host starts", "given,unsure", async (DO, w) => {
    DO.person(); lines(w); DO.finish(); await w.tick(); w.now().give(); await DO.update(() => {}); DO.hours(2); w.now()?.give(); await w.tick(); await DO.kill(); await DO.kill();
    const n = w.C().get(w.id).after(0, 1e9).filter((e) => e.method === "chat.notice" && e.params.not_again).length; if (n !== 1) throw new Error(`said ${n} times`);
  });
  await row("a message that waits as its host is taken out, and that can't be written then: the next start says so, once", "given,unlinked", async (DO, w) => {
    DO.person(); lines(w); w.now().take(); w.gone.add("h0"); DO.mute(); DO.finish(); await w.tick(); await DO.kill(); await DO.kill();
    const n = w.C().get(w.id).after(0, 1e9).filter((e) => e.method === "chat.notice" && /friend@h0/.test(e.params.text)).length; if (n !== 1) throw new Error(`said ${n} times`);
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
  await row("another host's message is refused, not signed in, and tried again as the host dies: given after that", "given,given",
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
    const o = await order(i);
    for (const e of o.ends) ends[e] = (ends[e] ?? 0) + 1;
    if (o.wrong.length) bad.push(o);
    await tick(); rmSync(join(home, String(i)), { recursive: true, force: true });
    for (let k = 1; k <= o.dirs; k++) rmSync(join(home, `${i}-${k}`), { recursive: true, force: true });
  }
} finally { rmSync(home, { recursive: true, force: true }); }
console.log(JSON.stringify(ends));
for (const o of bad.sort((a, b) => a.steps.length - b.steps.length).slice(0, process.env.SHOW ? Number(process.env.SHOW) : 5)) console.log(`${o.seed} ${o.agent}: ${o.wrong.join("; ")}\n    ${o.steps}`);
ok(!bad.length, `${MANY} random orders: each message given once and whole, or never and it's said why`, `${bad.length} orders went wrong: ${bad.slice(0, 20).map((o) => o.seed).join(" ")}`);
if (MANY > 1000) ok(["given", "taken back", "late", "unlinked"].every((e) => ends[e] > 5), "…and every such end was among them", ends);
done();
