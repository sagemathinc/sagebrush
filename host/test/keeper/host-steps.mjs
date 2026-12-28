// The real host with the stand-in Claude Code under a keeper, killed at each step of a turn's life, once each, and started
// again: what a page shows in the end is what it shows of the same without a kill, each message reached the agent once, and
// nothing is left. A step: ./a-host.mjs. And killed twice: at each so-many-th step, and again soon after its start.
//   KEEPER=<sb-keeper> bun host/test/keeper/host-steps.mjs [scene...]      AT=n: that step alone; EVERY=n; ATONCE=n;
//   AWAY=ms: it's started again so much later; SOFT=1: it's stopped in an orderly way there
//   BREAK=1: it isn't killed: from each step on (and killed soon after, at each third) the keeper's program is gone, till a turn
//   has ended for that; then it's put back and the person presses Try again: its agent has each message, once, and in order
import { copyFileSync, existsSync, renameSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { join } from "node:path";
import { differ, endAll, nap, shown, strays, until, world } from "./host-kit.mjs";

const home = mkdtempSync(join(tmpdir(), "sbks-")), { KEEPER, AT, EVERY = "1", ATONCE = String(Math.max(2, availableParallelism() - 2)), HALVES, AWAY, SOFT, BREAK } = process.env;
/** Each scene: what the person does, step by step. A step that finds itself done already does nothing (the host may have
 *  been killed just after it did it), and is tried again till it's done. */
const SCENES = {
  /** a question, a steer, a command; then another turn */
  both: { mode: "default", async play(s) {
    await s.send("m1", "both GATE touch made-it");
    await s.when((p) => p.asks.length === 1 && p.events.some((e) => e.params.event?.type === "tool_call_started"));
    await nap(260);
    await s.send("m2", "and this too", true);
    await s.allow();
    s.gate();
    await s.over(1);
    await s.send("m3", "hello again");
    await s.over(2);
  } },
  /** a short turn, and words in a stream, with commands between */
  words: { async play(s) { await s.send("m1", "steady 45 12 w"); await s.over(1); await s.send("m2", "tool a-file"); await s.over(2); } },
  /** the person's Stop */
  stop: { async play(s) { await s.send("m1", "slower one"); await s.when((p) => p.events.some((e) => e.params.event?.effort)); await nap(250); await s.stop(); await s.over(1); await s.send("m2", "hello"); await s.over(2); } },
  /** its program ends in the middle of its turn; the next one goes on in the same session */
  ends: { async play(s) { await s.send("m1", "remember plums"); await s.over(1); await s.send("m2", "exits 7"); await s.over(2); await s.send("m3", "what fruit"); await s.over(3); } },
  /** what the conversation's own watch saw begins a turn of its own */
  woken: { async play(s) { await s.send("m1", "hello one"); await s.over(1); await s.wake("w1", "slow a file changed"); await s.over(2); await s.send("m2", "hello"); await s.over(3); } },
  /** it does something more by itself, after its turn */
  behind: { async play(s) { await s.send("m1", "behind it"); await s.over(1); await nap(600); await s.send("m2", "hello"); await s.over(2); } },
  /** its session isn't there any more, nor the host's copy: a second program in the same turn, in a new one */
  gone: { async play(s) { await s.send("m1", "remember plums"); await s.over(1); await s.lose(); await s.send("m2", "what fruit"); await s.over(2); await s.send("m3", "hello"); await s.over(3); } },
  /** its keeper is killed in the middle of its turn, and its agent with it */
  alone: { async play(s) { await s.send("m1", "do:GATE"); await s.when((p) => p.running && p.events.some((e) => e.params.event?.effort)); await nap(250); await s.killed(); await s.over(1); await s.send("m2", "hello"); await s.over(2); } },
  /** its keeper can't be started, whatever is tried: the turn says so and ends; put right, it's tried again, with what was sent meanwhile */
  nostart: { own: true, async play(s) { s.break(); await s.send("m1", "hello one"); await s.failing(); await s.send("m2", "and two", true); await s.over(1); s.mend(); await s.again(2); await s.over(2); await s.send("m3", "hello"); await s.over(3); } },
  /** …it's put right between two tries: nothing is said */
  mended: { own: true, async play(s) { s.break(); await s.send("m1", "hello one"); await s.failing(); s.mend(); await s.over(1); await s.send("m2", "hello"); await s.over(2); } },
  /** …and the person's Stop between two tries */
  nostop: { own: true, async play(s) { s.break(); await s.send("m1", "hello one"); await s.failing(); await s.stop(); await s.over(1); s.mend(); await s.send("m2", "hello"); await s.over(2); } },
  /** out of its limit; and a command of its own */
  limits: { async play(s) { await s.send("m1", "limit it"); await s.over(1); await s.send("m2", "compact this"); await s.over(2); await s.send("m3", "hello"); await s.over(3); } },
};

const MINUTE = /\d{4}-\d\d-\d\d \d\d:\d\d UTC/g;
/** the turns that ended as their program couldn't be started */
const unbegun = (p) => new Set(p.events.filter((e) => e.params.event?.type === "model_prep" && e.params.event.state === "failed").map((e) => e.params.turn_id));
const turnsOver = (p) => { const no = BREAK ? unbegun(p) : new Set(); return p.events.filter((e) => e.params.event?.type === "turn_finished" && !no.has(e.params.turn_id)).length; };
/** One life of a host's folder: `die`: at which steps it's killed, one for each start. */
async function life(scene, name, die, half, gone = 0) {
  const own = scene.own || BREAK ? join(home, `${name}.sb-keeper`) : null; if (own) copyFileSync(KEEPER, own);
  const w = world(home, name, own ?? KEEPER, { ...(half ? { HALF: "1" } : {}), ...(SOFT ? { SOFT } : {}) }), left = [...die];
  let starts = 0, chat = null;
  const up = async () => { while (!w.alive) { if (starts++ && AWAY) await nap(Number(AWAY)); await w.up({ DIE: String(left.shift() ?? 0), ...(gone && starts === 1 ? { BREAK: String(gone) } : {}), ...(die.length ? {} : { COUNT: "1" }) }); if (starts > 40) throw new Error("it doesn't stay"); } };
  const ask = async (what, x) => { for (;;) { await up(); const r = await w.do(what, { chat, ...x }); if (w.alive) return r; await nap(0); } };
  // (every time it's looked at: each agent's folder names this one, also in the moments before and after a kill)
  const stray = new Set(), page = async () => { for (const x of strays(w.dir)) stray.add(`${x} doesn't say whose it is`); const p = await ask("page"), last = p.events.findLast((e) => e.params.event?.type === "turn_finished")?.params.turn_id; if (gone && !p.running && unbegun(p).has(last) && !p.events.some((e) => e.method === "chat.stop" && e.params.turn_id === last)) { s.mend(); await ask("retry", { turn: last }); return ask("page"); } return p; };
  const s = {
    async when(f, ms = 30_000) { let p; return until(async () => { p = await page(); return f(p) && p; }, ms, String(f)).catch((e) => { if (process.env.LOUD) console.log(JSON.stringify(p.events.slice(-12).map((x) => [x.method, x.params.event ?? x.params])), p.running, w.log().slice(-1500)); throw e; }); },
    over: (n) => s.when((p) => turnsOver(p) >= n && !p.running),
    async send(id, text, steer) {
      text = text.replace("GATE", `gate-${name}`);
      for (;;) {
        // (a page that doesn't hear whether it was taken sends it again, with the same id)
        const p = await page(), last = p.events.filter((e) => e.params.id === id).at(-1);
        if (last && !(last.method === "chat.receipt" && last.params.state === "dropped") && p.events.some((e) => e.method === "chat.message" && e.params.id === id)) return;
        try { await ask("send", { id, text, ...(steer ? { steer } : {}) }); } catch (e) { if (!/duplicate|already/.test(e.message)) throw e; }
      }
    },
    async wake(id, text) {
      for (;;) {
        const p = await page(), last = p.events.filter((e) => e.params.id === id).at(-1);
        if (last && !(last.method === "chat.receipt" && last.params.state === "dropped") && last.method !== "chat.message") return;
        await ask("wake", { id, text }); await nap(20);
      }
    },
    async allow() { for (;;) { const p = await page(); if (p.events.some((e) => JSON.stringify(e.params.event ?? "").includes("asked: did it"))) return; if (p.asks[0]) { await ask("allow", { id: p.asks[0].id, r: "once" }); await nap(20); if (!(await page()).asks.length) return; } else { if (s.answered) return; await nap(20); s.tries = (s.tries ?? 0) + 1; if (s.tries > 200) return; } } },
    async stop() { for (;;) { const p = await page(); if (turnsOver(p) || p.events.some((e) => e.method === "chat.stop")) return; await ask("stop"); } },
    async lose() {
      const files = (d) => (existsSync(d) ? readdirSync(d, { recursive: true }).map(String).filter((f) => f.endsWith(".jsonl")).map((f) => join(d, f)) : []);
      const go = () => { for (const f of files(join(`${w.dir}-home`, ".claude", "projects"))) rmSync(f); rmSync(join(w.dir, "chats", chat, "agent"), { recursive: true, force: true }); };
      // (…and its idle program, which the host knows by the time the next message is sent)
      go(); await w.end("agent"); go(); await s.when(() => !w.left().some((f) => f !== "epoch"));
    },
    async killed() { if (!s.did) { s.did = true; await w.end("began"); } },
    break() { if (!s.broken) { s.broken = true; renameSync(own, `${own}.gone`); } }, mend() { if (existsSync(`${own}.gone`)) renameSync(`${own}.gone`, own); },
    failing: () => s.when((p) => turnsOver(p) || /couldn't be started \(1 of 3\)/.test(w.log()) && p.running),
    async again(n) { for (;;) { const p = await page(); if (p.running || turnsOver(p) >= n) return; await ask("retry", { turn: p.events.findLast((e) => e.params.event?.type === "turn_finished").params.turn_id }); } },
    gate() { writeFileSync(join(home, `gate-${name}`), ""); },
  };
  await up();
  for (; chat === null;) { await up(); chat = await w.do("create", { mode: scene.mode }); }
  await scene.play(s);
  const p = await page(), steps = await w.do("steps");
  const asked = w.asked();
  await up();
  // (nothing is in there but what this start knows: a journal has its beginning, and its folder)
  const odd = w.left().filter((f) => f.endsWith(".log") && !readFileSync(join(w.dir, "run", f), "utf8").startsWith('{"t":"head"') || /^left-/.test(f)).concat([...stray], w.early());
  await w.leave();
  endAll(KEEPER, w.dir);
  return { shown: shown(p.events).map((x) => JSON.parse(JSON.stringify(x).replaceAll(`gate-${name}`, "GATE").replaceAll(own ?? "\0", "KEEPER").replace(/own-[0-9a-f-]{36}/g, "own").replace(/"lost-\d+"/g, '"lost"').replace(MINUTE, "THEN"))), asked: asked.map((x) => x.replaceAll(`gate-${name}`, "GATE").replace(MINUTE, "THEN")), steps, starts, odd, w };
}

const only = process.argv.slice(2);
let bad = 0, runs = 0;
for (const [what, scene] of Object.entries(SCENES)) {
  if (only.length && !only.includes(what)) continue;
  if (BREAK && scene.own) continue;
  const plain = await life(scene, `${what}-plain`, []), t0 = Date.now(), again = await life(scene, `${what}-again`, []), noise = differ(again.shown, plain.shown);
  if (noise) { bad++; console.log(`FAIL ${what}: it isn't the same twice without a kill ${JSON.stringify(noise).slice(0, 800)}`); continue; }
  const jobs = [];
  if (BREAK) for (let n = AT ? Number(AT) : 1; n <= (AT ? Number(AT) : plain.steps + 5); n += Number(EVERY)) { jobs.push([[], false, n]); if (n % 3 === 0) jobs.push([[n + 1 + ((n * 7) % 40)], false, n]); }
  else for (let n = AT ? Number(AT) : 1; n <= (AT ? Number(AT) : plain.steps + 5); n += Number(EVERY)) { jobs.push([[n], false]); if (HALVES !== "0" && n % 2 === 0) jobs.push([[n], true]); if (n % 3 === 0) jobs.push([[n, 1 + ((n * 7) % 40)], false]); }
  let k = 0;
  const wrong = [];
  await Promise.all(Array.from({ length: Number(ATONCE) }, async () => {
    for (let j; (j = jobs[k++]); ) {
      const [die, half, gone] = j, name = `${what}-${gone ? `b${gone}-` : ""}${die.join("_")}${half ? "h" : ""}`;
      runs++;
      let why = null, w = null;
      try { const r = await life(scene, name, die, half, gone); w = r.w; const d = gone ? null : differ(r.shown, plain.shown); if (d) why = { shows: d }; else if (r.odd.length) why = { odd: r.odd }; else if (gone ? r.asked.join("\n\n") !== plain.asked.join("\n\n") : JSON.stringify(r.asked) !== JSON.stringify(plain.asked)) why = { asked: r.asked, was: plain.asked }; }
      catch (e) { why = { error: String(e.message).slice(0, 300) }; }
      if (why) { wrong.push([name, why]); if (wrong.length <= 12) console.log(`FAIL ${name} ${JSON.stringify(why).slice(0, 900)}`); } else for (const x of [name, ...["-home", "-w", ".log", ".stub", ".stub.told", ".stub.runs", ".req", ".sb-keeper", ".early", ".kept"].map((x) => name + x)]) rmSync(join(home, x), { recursive: true, force: true });
    }
  }));
  bad += wrong.length;
  console.log(`${wrong.length ? "FAIL" : "ok  "} ${what}: ${plain.steps} steps, ${jobs.length} lives, ${wrong.length} wrong, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}
if (bad) console.log(home); else rmSync(home, { recursive: true, force: true });
console.log(bad ? `${bad} of ${runs} wrong` : `all right, ${runs} lives`);
process.exit(bad ? 1 : 0);
