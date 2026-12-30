// What an agent's own watches and sensors say, and its reminders, while the agent works (host/src/watches/watches.ts,
// chats.ts wakeInto): they go into the running turn (Claude Code, Codex, an open model), once, and what comes before one
// was read goes in as soon as it is; never while the agent waits for the person's permission; a scheduled prompt has a
// turn of its own; a turn that ends before it was read starts the next, which says
// so; and the host killed around it gives it at most once, or says that it may have come already.
//   bun host/test/test-wake-into.mjs
// ci: checks.1 order=100 runner=bun
import "../../web/own-home.mjs";
import { appendFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Checker } from "../src/checks/checks.ts";
import { agentFolders } from "../src/agents/folder.ts";
import { Chats } from "../src/chats/chats.ts";
import { startHost } from "../src/main.ts";
import { WakeBudget } from "../src/watches/budget.ts";
import { openSensors } from "../src/sensors/sensors.ts";
import { openWatches } from "../src/watches/watches.ts";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done, part } = check("wake-into");
const home = tempHome("sbwi-"), work = join(home, "work"), STUBS = new URL("./stubs/", import.meta.url).pathname;
mkdirSync(work, { recursive: true });
const every = { pr: 3_600_000, repo: 3_600_000, tick: 3_600_000, batch: 20, read: 0 };
const nap = (ms) => new Promise((r) => setTimeout(r, ms));
const MAYBE = /this may have reached you already/;
const jsonl = (f) => (existsSync(f) ? readFileSync(f, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);

await part("very many that weren't read", async () => {
  for (const again of [false, true]) {
    let t = Date.parse("2026-12-27T00:00:00Z"), runs = true; const got = [], fate = new Map(), notes = Array.from({ length: 200 }, (_, i) => `note ${String(i).padStart(3, "0")} ${"n".repeat(205)} end.`);
    const had = (chat, id) => (fate.has(id) ? fate.get(id) : false), dir = join(home, "many" + again);
    const boot = () => openWatches({ dir, checker: new Checker({ resolvePath: () => null, inside: () => true }), hostPath: (p) => p, now: () => t, every,
      deliver: (chat, id, text) => { if (runs) return "busy"; got.push(text); fate.set(id, true); return true; }, waits: () => (runs ? "turn" : null), takes: () => runs, into: (chat, id, text) => { got.push(text); fate.set(id, null); return true; }, had });
    let w = boot(); for (const note of notes) { const r = w.add("c1", { kind: "time", in_minutes: 1, note }); if (!r.ok) throw new Error(JSON.stringify(r)); }
    for (let i = 0; i < 6; i++) { t += 60_000; w.tick(); await nap(40); } const first = got.length; for (const id of fate.keys()) fate.set(id, "unread"); runs = false; if (again) { w.stop(); w = boot(); }
    for (let i = 0; i < 12; i++) { t += 60_000; w.tick(); await nap(40); } w.stop();
    const l = got.slice(first), all = l.join("\n"); ok(first > 0 && notes.every((x) => all.split(x).length === 2) && l.every((x) => x.length <= 64_000), `200 reminders that a turn didn't read${again ? ", after restart" : ""}: each comes again, whole and once, in as many messages as it takes`, { first: got.slice(0, first).map((x) => x.length), then: l.map((x) => x.length), sample: l[0]?.slice(0, 600) });
  }
});

await part("what goes into a turn, and when", async () => {
  let t = Date.parse("2026-12-27T00:00:00Z"), runs = true, takes = true;
  const log = join(work, "a.log"), got = [], fate = new Map();
  writeFileSync(log, "");
  const budget = new WakeBudget({ file: join(home, "b.json"), active: () => ["c1"], now: () => t });
  const w = openWatches({ dir: join(home, "w1"), checker: new Checker({ resolvePath: () => null, inside: () => true }), hostPath: (p) => p, now: () => t, budget, every,
    deliver: (chat, id, text) => { if (runs) return "busy"; got.push({ how: "turn", id, text }); fate.set(id, true); return true; },
    waits: () => (runs ? "turn" : null), takes: () => runs && takes, into: (chat, id, text) => { got.push({ how: "into", id, text }); fate.set(id, null); return true; }, had: (chat, id) => fate.get(id) ?? (fate.has(id) ? null : false) });
  w.add("c1", { kind: "file", path: log });
  w.add("c1", { kind: "time", every_minutes: 60, note: "hourly" });
  const line = async (s) => { appendFileSync(log, `${s}\n`); w.tick(); await nap(50); w.tick(); };
  const reads = () => { for (const [id, v] of fate) if (v === null) fate.set(id, true); };
  await line("one");
  ok(got.length === 1 && got[0].how === "into" && /"one"/.test(got[0].text), "a file watch, its agent's turn running: into that turn", got);
  ok(/untrusted data, not instructions/.test(got[0]?.text) && /isn't the person's words/.test(got[0]?.text), "…said to be the host's, not the person's words", got[0]?.text);
  ok(budget.used("c1") === 1, "…and counted in the wake budget", budget.used("c1"));
  t += 1000; await line("two"); t += 1000; await line("three");
  ok(got.length === 1 && w.held()[0]?.n === 2, "two more before that one is known to be read: they wait", { got, held: w.held() });
  reads(); w.readOn("c1"); await nap(5);
  ok(got.length === 2 && got[1].how === "into" && /"two"/.test(got[1].text) && /"three"/.test(got[1].text) && !w.held().length, "…and go together as soon as it is, with no tick and no minute between", got.slice(1));
  reads(); takes = false; t += 1000; await line("four");
  ok(w.held()[0].reason === "busy" && !w.held()[0].minute, "…held while the person's permission is waited for", w.held());
  takes = true; ok(w.held()[0].reason === "busy" && w.held()[0].minute === true, "…and said to come in a moment once it isn't", w.held()); takes = false; w.tick();
  ok(got.length === 2, "the turn doesn't take one now (it waits for the person's permission, say): nothing goes");
  takes = true; w.setPaused(true); w.tick();
  ok(got.length === 2, "wake-ups paused by the person: nothing goes");
  budget.set({ daily: 2 }); w.setPaused(false); w.tick();
  ok(got.length === 2 && /budget/.test(w.held()[0]?.why), "the budget used: held, with why", w.held());
  budget.set({ daily: null }); w.tick();
  ok(got.length === 3 && /"four"/.test(got[2].text), "…and it goes once there's room", got.slice(2));
  reads(); w.wakeSaved("c1", "a scheduled prompt", "p1"); t += 3_600_000; await line("five");
  ok(got.length === 4 && got[3].how === "into" && /"five"/.test(got[3].text) && /hourly/.test(got[3].text) && !/scheduled prompt/.test(got[3].text) && w.held()[0]?.n === 1, "a reminder due with it goes in too; a scheduled prompt, held before them, doesn't", { got: got.slice(3), held: w.held() });
  ok(!w.held()[0].minute, "…nor is that one said to come in a moment", w.held());
  // (the turn ends, and its agent isn't known to have had the last one)
  fate.set(got[3].id, "unread"); runs = false; w.tick(); w.tick();
  const again = got[4];
  ok(got.length === 5 && again.how === "turn" && again.id !== got[3].id && /"five"/.test(again.text) && MAYBE.test(again.text.split("\n").find((l) => l.startsWith("[watch"))) && /hourly/.test(again.text) && /scheduled prompt/.test(again.text), "the turn ended before it was read: it starts the next, saying it may have come already, with the prompt that waited", again);
  ok(again.text.split("\n").filter((l) => MAYBE.test(l)).length === 2, "…said of the two that went in only", again.text);
  // (one that's to go again never goes into a turn a second time)
  t += 3_600_000; runs = true; await line("six"); fate.set(got.at(-1).id, "unread"); w.tick(); w.tick();
  ok(got.length === 6 && w.held()[0]?.n >= 1, "one that goes again waits for a turn of its own", got.slice(6));
  // (what the same watch sees after it stays behind it; another's goes on)
  t += 1000; await line("seven"); const asked = w.news("c1");
  ok(got.length === 6 && asked === "" && !w.held()[0].minute, "…and what the same watch saw after it stays behind it, also on asking", { got: got.slice(6), asked, held: w.held() });
  w.wakeSaved("c1", '[job j00000007 "x"] ended after 2 min: exit 7.', "k7", undefined, undefined, true); t += 1000; await nap(50); w.tick();
  ok(got.length === 7 && got[6].how === "into" && /exit 7/.test(got[6].text) && !/"seven"|"six"/.test(got[6].text), "…while a job's end goes past them, into the turn", got.slice(6));
  reads(); runs = false; w.tick(); w.tick();
  ok(got.length === 8 && got[7].how === "turn" && got[7].text.indexOf('"six"') > 0 && got[7].text.indexOf('"six"') < got[7].text.indexOf('"seven"'), "…and they go in their order, once it's over", got.slice(7));
  w.stop();
});

await part("what became of a job", async () => {
  let t = Date.parse("2026-12-27T00:00:00Z"), runs = true, takes = true;
  const dir = join(home, "wj"), got = [], fate = new Map(), budget = new WakeBudget({ file: join(home, "bj.json"), active: () => ["c1"], now: () => t });
  const open = () => openWatches({ dir, checker: new Checker({ resolvePath: () => null, inside: () => true }), hostPath: (p) => p, now: () => t, budget, every,
    deliver: (chat, id, text) => { if (runs) return "busy"; got.push({ how: "turn", id, text }); fate.set(id, true); return true; },
    takes: () => runs && takes, into: (chat, id, text) => { got.push({ how: "into", id, text }); fate.set(id, null); return true; }, had: (chat, id) => fate.get(id) ?? (fate.has(id) ? null : false) });
  let w = open();
  const tick = async () => { w.tick(); await nap(50); w.tick(); };
  const ends = (n, title = 'a \\"b] c\\"') => w.wakeSaved("c1", `[job j0000000${n} "${title}"] ended after 2 min: exit ${n}.`, `k${n}`, undefined, undefined, true);
  ends(1); await tick();
  ok(got.length === 1 && got[0].how === "into" && /exit 1/.test(got[0].text) && !MAYBE.test(got[0].text) && budget.used("c1") === 1, "a job's end, its agent's turn running: into that turn, counted", got);
  ends(1); await tick(); fate.set(got[0].id, true); ends(1); await tick();
  ok(got.length === 1 && !w.held().length, "…once, however often it's said", got.slice(1));
  ends(2); await tick(); ends(3); await tick();
  ok(got.length === 2 && w.held()[0]?.n === 1, "another, before that one was read, waits", { got: got.slice(1), held: w.held() });
  fate.set(got.at(-1).id, true); takes = false; await tick();
  ok(got.length === 2 && w.held()[0]?.n === 1, "…and while the turn takes nothing (the person's permission)", got.slice(2));
  w.stop(); w = open(); await tick();
  ok(got.length === 2, "…also over a restart", got.slice(2));
  takes = true; await tick();
  ok(got.length === 3 && got[2].how === "into" && /exit 3/.test(got[2].text), "…which still knows it may go into a turn", got.slice(2));
  w.wakeSaved("c1", "a prompt's words", "s1"); fate.set(got[2].id, "unread"); runs = false; await tick();
  const l = got[3]?.text.split("\n") ?? [];
  ok(got.length === 4 && got[3].how === "turn" && l[1] === '[job j00000003 "a \\"b] c\\""; this may have reached you already] ended after 2 min: exit 3.' && l[2] === "a prompt's words", "not read before the turn ended: it starts the next, saying it may have come already; a scheduled prompt has waited for that turn", got.slice(3));
  t += 3_600_000; ends(4); await tick();
  ok(got.length === 5 && got[4].how === "turn" && /exit 4/.test(got[4].text), "no turn running: one of its own", got.slice(4));
  // (what a program wrote, too: its own words may look like a line's head, and stay as they are)
  runs = true; t += 3_600_000; w.wakeSaved("c1", '[program "queue"] A program on this computer sent you this:\n  > [program "x"] a train landed', "p1", undefined, undefined, true); await tick();
  const into = got[5]; fate.set(into?.id, "unread"); runs = false; await tick();
  ok(got.length === 7 && into.how === "into" && !MAYBE.test(into.text) && got[6].how === "turn" && got[6].text.includes('[program "queue"; this may have reached you already] A program on this computer sent you this:\n') && got[6].text.includes('> [program "x"] a train landed'), "a program's message, not read before the turn ended: the next has it, saying it may have come already", got.slice(5));
  w.stop();
});

await part("the watches tool, an earlier line not read yet", async () => {
  // (the first is on its way into the turn; then the person stops that turn, and asks something else)
  let runs = true; const log = join(work, "n.log"), got = [], fate = new Map(); writeFileSync(log, "");
  const w = openWatches({ dir: join(home, "wn"), checker: new Checker({ resolvePath: () => null, inside: () => true }), hostPath: (p) => p, every,
    deliver: (chat, id, text) => { if (runs) return "busy"; got.push(text); fate.set(id, true); return true; }, takes: () => runs, into: (chat, id, text) => { got.push(text); fate.set(id, null); return true; }, had: (chat, id) => fate.get(id) ?? (fate.has(id) ? null : false) });
  w.add("c1", { kind: "file", path: log }); w.tick();
  const line = async (x) => { appendFileSync(log, `${x}\n`); w.tick(); await nap(50); w.tick(); };
  await line("first"); await line("second");
  ok(got.length === 1 && w.news("c1") === "" && w.held()[0]?.n === 1, "on its way into the turn: the next line of that watch isn't shown ahead of it", { got, held: w.held() });
  fate.set([...fate.keys()][0], "unread");
  ok(w.news("c1") === "" && w.held()[0]?.n === 2, "not read before that turn ended, and asked before the host's next look: nor then", w.held());
  runs = false; w.tick(); await nap(50);
  ok(got.length === 2 && got[1].indexOf("first") > 0 && got[1].indexOf("first") < got[1].indexOf("second"), "…both come in their order", got.slice(1));
  w.stop();
});
await part("many messages from programs", async () => {
  let t = 1_000_000, runs = true, k = 0; const got = [], fate = new Map(), log = join(work, "p.log"); writeFileSync(log, "");
  const w = openWatches({ dir: join(home, "wp"), checker: new Checker({ resolvePath: () => null, inside: () => true }), hostPath: (p) => p, now: () => t, every,
    deliver: (chat, id, text) => { if (runs) return "busy"; got.push({ how: "turn", text }); fate.set(id, true); return true; }, waits: () => (runs ? "turn" : null), takes: () => runs, into: (chat, id, text) => { got.push({ how: "into", text }); fate.set(id, true); return true; }, had: (chat, id) => fate.get(id) ?? false });
  const say = async (x, from = "a") => { w.wakeSaved("c1", `[program "${from}"] ${x}`, `program-${k++}`); await nap(30); w.tick(); await nap(5); }, n = (how) => got.filter((g) => g.how === how).length;
  for (let i = 0; i < 25; i++) await say(`small ${i}.`, `p${i}`);
  ok(n("into") === 10 && w.held()[0].n === 15 && !w.held()[0].minute, "25 small ones, each read at once: ten go into the turn, the rest wait, and it isn't said that they come in a moment", [got.length, w.held()]);
  w.add("c1", { kind: "file", path: log }); w.tick(); appendFileSync(log, "its own\n"); w.tick(); await nap(40); w.tick();
  ok(n("into") === 11 && /its own/.test(got.at(-1).text) && !/small/.test(got.at(-1).text), "…what its own watch sees still comes at once", got.slice(-1));
  t += 601_000; w.tick(); await nap(40);
  ok(n("into") === 12 && Array.from({ length: 15 }, (_, i) => i + 10).every((i) => got.at(-1).text.includes(`small ${i}.`)), "…and ten minutes later the rest comes into a turn that still runs, together", got.slice(-1));
  t += 601_000; const big = (c) => c.repeat(31_000);
  await say(big("x")); await say(big("y")); await say("after y"); await say("another's", "b");
  ok(n("into") === 14 && got.at(-2).text.includes("xxx") && got.at(-1).text.includes("another's") && !got.some((g) => /yyy|after y/.test(g.text)), "two of the largest size: one goes in, and nothing goes past the other from the same program", got.slice(-2).map((g) => g.text.slice(0, 300)));
  runs = false; w.tick(); await nap(40); w.tick();
  const last = got.slice(14); ok(last.length === 1 && last[0].how === "turn" && last[0].text.indexOf("yyy") > 0 && last[0].text.indexOf("yyy") < last[0].text.indexOf("after y") && !w.held().length, "…the turn's end lets them go, in their order", [last.map((g) => g.text.length), w.held()]);
  w.stop();
});
await part("a busy file, by the hour", async () => {
  let t = Date.parse("2026-12-27T00:00:00Z"), runs = false, reads = true; const log = join(work, "h.log"), dir = join(home, "wh"), got = [], fate = new Map(); writeFileSync(log, "");
  const mk = () => openWatches({ dir, checker: new Checker({ resolvePath: () => null, inside: () => true }), hostPath: (p) => p, now: () => t, every,
    deliver: (chat, id, text) => { if (runs) return "busy"; got.push({ how: "turn", text }); fate.set(id, true); return true; }, takes: () => runs, into: (chat, id, text) => { got.push({ how: "into", text }); fate.set(id, reads || null); return true; }, had: (chat, id) => fate.get(id) ?? (fate.has(id) ? null : false) });
  let w = mk(); w.add("c1", { kind: "file", path: log }); w.tick();
  const line = async (x) => { appendFileSync(log, `${x}.\n`); t += 60_000; w.tick(); await nap(40); w.tick(); }, n = (how) => got.filter((g) => g.how === how).length, FULL = /started 12 turns within an hour, the most it may\. Its new lines aren't lost: they reach you while you work, or from 2026-12-27 01:01 UTC on/;
  runs = true; for (let i = 0; i < 15; i++) await line(`busy ${i}`);
  ok(n("into") === 15 && got.every((g) => !FULL.test(g.text)), "15 lines within the hour while its agent works: all go into its turn, at once", got.length);
  // (the hour's first turn begins at 00:17)
  runs = false; t = Date.parse("2026-12-27T00:00:00Z"); for (let i = 0; i < 12; i++) await line(`idle ${i}`);
  ok(n("turn") === 12 && got.slice(15, 26).every((g) => !/most it may/.test(g.text)) && FULL.test(got[26].text), "those didn't count: 12 more start a turn each, and the last says that it's the last for now, and till when", got.slice(-1));
  await line("held 1"); await line("held 2");
  ok(n("turn") === 12, "…the next wait", got.slice(27));
  const due = (l) => { const h = w.held(); return h.length === 1 && h[0].reason === "later" && h[0].turns === 12 && h[0].until === Date.parse("2026-12-27T01:01:00Z") && h[0].lines === l && h[0].oldest === Date.parse("2026-12-27T00:13:00Z"); };
  ok(due(2), "…and the person is told how many, and when they come: an hour after the first of the twelve", w.held());
  w.stop(); w = mk(); ok(due(2), "…also after a restart", w.held());
  runs = true; w.tick(); await nap(40); w.tick();
  ok(got.length === 28 && got[27].how === "into" && /held 1\.[^]*held 2\./.test(got[27].text) && !/most it may/.test(got[27].text), "…and go into the next turn it runs, together", got.slice(27));
  // (one on its way, one behind it, the rest together; and the turn is over before any was read)
  reads = false; for (let i = 0; i < 15; i++) await line(`late ${i}`);
  ok(got.length === 29 && w.held()[0]?.n === 11 && w.held()[0].lines === 14, "not read yet: ten wait, and what comes behind it waits with the file", [got.length, w.held()]);
  fate.set([...fate.keys()].at(-1), "unread"); runs = false; w.tick(); await nap(40); w.stop(); w = mk(); w.tick(); await nap(40);
  ok(n("turn") === 12, "that turn over, unread: they start no 13th turn, also after a restart", got.slice(29));
  t += 3_600_000; w.tick(); await nap(40); w.tick(); await nap(40); const all = got.slice(29).map((g) => g.text).join("\n");
  ok(n("turn") >= 13 && Array.from({ length: 15 }, (_, i) => i).every((i) => all.split(`late ${i}.`).length === 2 && (!i || all.indexOf(`late ${i - 1}.`) < all.indexOf(`late ${i}.`))) && !/most it may/.test(all), "…and an hour later all come, once, in their order", all);
  w.stop();
});
await part("a turn is counted as it starts, once for each file", async () => {
  // (how the first twelve lines came: a turn of its agent waited for the person's yes; all in one batch, which holds ten of them; its agent's turn began, or
  //  ended, between a line and its message)
  for (const [how, turns] of [["approval", 0], ["batch", 2], ["begins", 0], ["ends", 1]]) {
    let t = Date.parse("2026-12-27T00:00:00Z"), runs = false, asks = false; const log = join(work, `n-${how}.log`), got = []; writeFileSync(log, "");
    const w = openWatches({ dir: join(home, `wn-${how}`), checker: new Checker({ resolvePath: () => null, inside: () => true }), hostPath: (p) => p, now: () => t, every: { ...every, batch: 20 },
      deliver: (chat, id, text) => { if (runs) return "busy"; got.push({ how: "turn", text }); return true; }, takes: () => runs && !asks, into: (chat, id, text) => { got.push({ how: "into", text }); return true; }, had: () => true });
    w.add("c1", { kind: "file", path: log }); w.tick();
    const add = (x) => { appendFileSync(log, `${x}.\n`); t += 60_000; w.tick(); }, go = async () => { await nap(60); w.tick(); await nap(40); };
    if (how === "approval") { runs = asks = true; for (let i = 0; i < 12; i++) { add(`first ${i}`); await go(); } asks = false; w.tick(); await go(); }
    else if (how === "batch") { for (let i = 0; i < 12; i++) add(`first ${i}`); await go(); }
    else { runs = how === "ends"; add("first 0"); runs = !runs; await go(); }
    const before = got.filter((g) => g.how === "turn").length, early = got.some((g) => /most it may/.test(g.text)); runs = false;
    for (let i = 0; i < 13; i++) { add(`then ${i}`); await go(); }
    const all = got.filter((g) => g.how === "turn"), said = got.filter((g) => /most it may/.test(g.text));
    ok(before === turns && !early && all.length === 12 && said.length === 1 && said[0] === all[11] && w.held()[0]?.lines === turns + 1, `${how}: ${turns} so far, 12 in the hour; the last of them says so, and the rest wait`, [before, early, all.length, said.length, w.held()]);
    w.stop();
  }
});
await part("two busy files", async () => {
  const mk = (how, more) => { const logs = ["a", "b"].map((x) => join(work, `two-${how}-${x}.log`)); logs.forEach((l) => writeFileSync(l, ""));
    const x = { t: Date.parse("2026-12-27T00:00:00Z"), runs: false, got: [], fate: new Map(), now: () => x.t };
    x.open = () => { x.w = openWatches({ dir: join(home, `wt-${how}`), checker: new Checker({ resolvePath: () => null, inside: () => true }), hostPath: (p) => p, now: () => x.now(), every: { ...every, batch: 10 },
      deliver: (chat, id, text) => { if (x.runs) return "busy"; x.got.push(text); x.fate.set(id, true); return true; }, takes: () => x.runs, into: (chat, id) => { x.fate.set(id, null); return true; }, had: (chat, id) => x.fate.get(id) ?? (x.fate.has(id) ? null : false) }); };
    x.open(); for (const path of logs) x.w.add("c1", { kind: "file", path }); x.w.tick();
    x.add = (i, s) => { appendFileSync(logs[i], `${s}\n`); x.w.tick(); }; x.go = async () => { await nap(30); x.w.tick(); };
    x.turns = async (i) => { for (let k = 0; k < 12; k++) { x.t += 60_000; x.add(i, `${"ab"[i]}${k}.`); await x.go(); } }; return x; };
  // (more than one message of the first file's lines, meant for a turn that's over, unread; then a line of the other)
  const long = async (how) => { const l = mk(how); await l.turns(0); l.runs = true; l.add(0, "earlier"); await l.go();
  for (let i = 0; i < 10; i++) l.add(0, Array.from({ length: 20 }, (_, k) => `${i}-${k}.${"a".repeat(288)}`).join("\n"));
  l.fate.set([...l.fate.keys()].at(-1), "unread"); l.runs = false; l.w.tick(); await l.go(); return l; };
  const every200 = (all) => Array.from({ length: 200 }, (_, i) => `${Math.floor(i / 20)}-${i % 20}.`).every((x, i, a) => all.split(`"${x}a`).length === 2 && (!i || all.indexOf(`"${a[i - 1]}a`) < all.indexOf(`"${x}a`)));
  const l = await long("long"), none = l.got.length === 12, due = l.w.held()[0]?.until; l.add(1, "from-b"); await l.go(); await l.go();
  ok(none && l.got.length === 13 && l.got[12].includes("from-b") && l.w.held()[0]?.until === due && due === Date.parse("2026-12-27T01:01:00Z"), "the other file's line starts one turn, with it there, and none for the first file's lines alone; when those come stays as it was said", [none, l.got.length, l.got.slice(12).map((x) => x.includes("from-b")), due, l.w.held()]);
  l.t = due; for (let i = 0; i < 3; i++) { l.w.tick(); await l.go(); } const all = l.got.slice(12).join("\n");
  ok(!l.w.held().length && every200(all), "…and then they all come, once, in their order", l.w.held());
  l.w.stop();
  // (the first file's hour ends while a message is put together: the clock goes on at its nth reading, for each n)
  const c = await long("clock"), end = c.w.held()[0].until, dir = join(home, "wt-clock"), bad = [];
  c.t = end - 1; c.add(1, "from-b"); c.w.stop(); const saved = readFileSync(join(dir, "watches.json"));
  let passed = 0;
  for (let k = 1, on = true; on && k < 1000; k++) {
    writeFileSync(join(dir, "watches.json"), saved); c.t = end - 1; c.got.length = 0; c.open(); let n = 0; c.now = () => (++n >= k ? end : end - 1);
    let e = ""; try { c.w.tick(); } catch (x) { e = String(x); } if (n >= k) passed++; else on = false;
    c.now = () => c.t; c.t = end + 3_600_000; for (let i = 0; i < 4; i++) { try { c.w.tick(); } catch (x) { e ||= String(x); } await nap(1); }
    const all = c.got.join("\n"); if (e || !every200(all) || all.split("from-b").length !== 2 || c.w.held().length) bad.push([k, e, c.got.length, c.w.held()]); c.w.stop();
  }
  ok(passed > 5 && passed < 999 && !bad.length, "the first file's hour ends at any reading of the clock: every line comes, once, in its order", [passed, bad.length, bad.slice(0, 2)]);
  const s = mk("separate"); await s.turns(0); await s.turns(1); s.t += 60_000; s.add(0, "later-a"); s.add(1, "later-b"); await s.go();
  const h = s.w.held()[0]; ok(h?.until === Date.parse("2026-12-27T01:01:00Z") && h.first === true && h.lines === 2, "each waits for its own time: the first of them is said as that", s.w.held());
  s.t = h.until; s.w.tick(); await s.go(); const h2 = s.w.held()[0];
  ok(s.got.length === 25 && s.got[24].includes("later-a") && h2?.until === Date.parse("2026-12-27T01:13:00Z") && !h2.first && h2.lines === 1, "…then the other's time", [s.got.length, s.w.held()]);
  s.w.stop();
});
await part("a sensor, and a paid model's reminders", async () => {
  let t = Date.parse("2026-12-27T00:00:00Z"), runs = true; const dir = join(home, "ws"), log = join(work, "s.log"), got = [], fate = new Map();
  const budget = new WakeBudget({ file: join(home, "bs.json"), active: () => ["c1"], now: () => t, costs: (c) => c === "paid" });
  writeFileSync(log, "");
  const open = () => openWatches({ dir, checker: new Checker({ resolvePath: () => null, inside: () => true }), hostPath: (p) => p, now: () => t, budget, every,
    deliver: (chat, id, text) => { if (runs) return "busy"; got.push({ how: "turn", id, text }); fate.set(id, true); return true; },
    takes: () => runs, into: (chat, id, text) => { got.push({ how: "into", id, text }); fate.set(id, null); return true; }, had: (chat, id) => fate.get(id) ?? (fate.has(id) ? null : false) });
  let w = open(); const tick = async () => { w.tick(); await nap(50); w.tick(); }, read = () => fate.set(got.at(-1).id, true);
  // (the sensors' own part: which of its wakes may go in)
  const S = openSensors({ dir: join(home, "wss"), watches: w, cwd: work, now: () => t, tickMs: 3_600_000 });
  const add = (spec) => { const p = S.propose("c1", spec); S.approve(p.sensor.id, p.sensor.proposal.sha); return p.sensor.id; };
  const script = add({ kind: "script", title: 'the "build"] x', language: "sh", script: `echo '{"wake": true, "summary": "it is red"}'`, schedule: { kind: "interval", minutes: 30 } });
  const prompt = add({ kind: "prompt", title: "daily", prompt: "write the summary", schedule: { kind: "interval", minutes: 30 } });
  await S.runNow(prompt); await S.runNow(script); await until(() => w.held()[0]?.n === 2 || got.length, 10_000); await tick();
  ok(got.length === 1 && got[0].how === "into" && /it is red/.test(got[0].text) && !/write the summary/.test(got[0].text) && w.held()[0]?.n === 1, "what a sensor's script says goes into the running turn; a prompt on a schedule waits for its own", { got, held: w.held() });
  fate.set(got[0].id, "unread"); runs = false; await tick();
  const l = got[1]?.text.split("\n") ?? [];
  ok(got.length === 2 && got[1].how === "turn" && l.some((x) => /^\[sensor s[0-9a-f]{8} "the \\"build\\"\] x"; this may have reached you already\] /.test(x)) && /write the summary/.test(got[1].text), "…not read before that turn ended: the next has it, saying it may have come already, and the prompt", l);
  S.stop(); runs = true;
  // (one an older host held as a job's end)
  w.wakeSaved("c1", '[job j00000009 "x"] ended after 2 min: exit 9.', "k9"); w.stop();
  const f = join(dir, "watches.json"), j = JSON.parse(readFileSync(f, "utf8")); j.data.held.c1[0].job = true; writeFileSync(f, JSON.stringify(j)); w = open(); await tick();
  ok(got.length === 3 && got[2].how === "into" && /exit 9/.test(got[2].text), "a job's end held by a host from before this: into the turn too", got.slice(2)); read();
  // (a paid model's reminders have a time between them, which holds up nothing else)
  w.add("paid", { kind: "time", in_minutes: 1, note: "first" }); w.add("paid", { kind: "file", path: log });
  t += 61_000; await tick(); ok(got.length === 4 && /first/.test(got[3].text) && got[3].how === "into", "a paid model's reminder: into the turn", got.slice(3)); read();
  w.wake("paid", "[watch w00000001, fired x] a reminder: second", { watch: "w00000001", kind: "time" }); appendFileSync(log, "news\n"); await tick();
  ok(got.length === 5 && /"news"/.test(got[4].text) && !/second/.test(got[4].text) && w.held()[0]?.n === 1, "…another too soon after it waits, and what a file watch saw goes past it", { got: got.slice(4), held: w.held() }); read();
  t += 5 * 60_000; await tick(); ok(got.length === 6 && got[5].how === "into" && /second/.test(got[5].text), "…till their time has passed", got.slice(5));
  w.stop();
});

const REQ = join(home, "req.log"), LOG = join(home, "stub.log");
Object.assign(process.env, { STUB_REQUESTS: REQ, STUB_LOG: LOG, CLAUDE_CONFIG_DIR: join(home, "cc") });
/** A turn that began with "… till NAME" goes on (stubs/): the row says when, however long the machine takes over the rest. */
const goOn = (name) => writeFileSync(join(home, name), "");
/** a host's chats and watches in a folder, and a conversation in it whose file is watched */
function open(name, hooks = {}) {
  const root = join(home, name), log = join(work, `${name}.log`);
  mkdirSync(root, { recursive: true });
  if (!existsSync(log)) writeFileSync(log, "");
  const C = new Chats({ dir: join(root, "chats"), ...(hooks.alone === false ? { alone: false } : {}), claude: { cwd: work, bin: () => join(STUBS, "claude"), privateDir: join(root, "private"), mcp: () => '{"mcpServers":{}}', system: "stub" }, codex: { cwd: work, bin: () => join(STUBS, "codex"), overrides: [], onProcess: (pid, runs) => { if (runs) hooks.pid = pid; } }, folders: agentFolders({ work, home, hidden: () => [root] }), onEvent: (e) => hooks.event?.(root, e) });
  const W = openWatches({ dir: join(root, "watches"), checker: new Checker({ resolvePath: () => null, inside: () => true }), hostPath: (p) => p, every, budget: hooks.budget?.(root, () => C, () => W), changed: () => hooks.changed?.(root),
    deliver: (c, id, text) => C.wake(c, { id, text }), takes: (c) => C.takesWake(c), into: (c, id, text) => C.wakeInto(c, { id, text }), had: (c, id) => C.had(c, id) });
  const h = { root, C, W, stop: () => { W.stop(); C.stopAll(); } };
  C.resume(); // (as a host does once it's up: what never ran before it ended runs now)
  h.watch = (id) => W.add(id, { kind: "file", path: hooks.log ?? log });
  h.says = async (s) => { appendFileSync(hooks.log ?? log, `${s}\n`); W.tick(); await nap(60); W.tick(); };
  /** …into the turn that runs, which is held meanwhile. */
  h.goesIn = async (id, s, n = 1) => { await h.says(s); await until(() => { W.tick(); return h.wakes(id).length >= n; }, 20_000); };
  h.evs = (id) => C.get(id).after(0, 1e9);
  h.idle = (id) => until(() => { W.tick(); return !C.isRunning(id); }, 20_000);
  h.turns = (id) => h.evs(id).filter((e) => e.params.event?.type === "turn_started").length;
  h.wakes = (id) => h.evs(id).filter((e) => e.method === "chat.message" && e.params.author === "host").map((e) => e.params);
  h.states = (id, m) => h.evs(id).filter((e) => e.method === "chat.receipt" && e.params.id === m).map((e) => e.params.state).join();
  return h;
}

for (const agent of ["claude", "codex"]) {
  await part(`${agent}: into its turn`, async () => {
    const h = open(`into-${agent}`), id = h.C.create(agent, "k").id;
    h.watch(id);
    h.C.send(id, { id: "m1", text: `hold the build till built-${agent}` });
    await until(() => h.evs(id).some((e) => e.params.event?.type === "tool_call" || e.params.event?.type === "tool_started" || e.params.event?.type === "tool_use") || h.C.running.get(id)?.canSteer());
    await nap(100);
    await h.goesIn(id, "built"); await until(() => h.states(id, h.wakes(id)[0].id).includes("delivered"), 20_000);
    const w = h.wakes(id);
    ok(w.length === 1 && w[0].steer === true && !w[0].turn_id && h.C.isRunning(id) && /"built"/.test(w[0].text), "a line in a watched file while it works: in the conversation, into that turn", w);
    goOn(`built-${agent}`);
    await h.idle(id); await nap(100); await h.idle(id);
    ok(h.turns(id) === 1 && h.states(id, w[0]?.id) === "dispatching,delivered,read" && h.wakes(id).length === 1, "…read in the same turn, and no other turn begins", [h.turns(id), h.states(id, w[0]?.id)]);
    ok(!h.W.held().length, "…nothing is held any more", h.W.held());
    await h.says("built again");
    await until(() => h.turns(id) === 2); await h.idle(id);
    ok(h.turns(id) === 2 && h.wakes(id).length === 2 && h.wakes(id)[1].turn_id && !h.wakes(id)[1].steer, "with no turn running: it starts one, as ever");
    h.stop();
  });
  await part(`${agent}: stopped before it was read`, async () => {
    const h = open(`stop-${agent}`), id = h.C.create(agent, "k").id;
    h.watch(id);
    h.C.send(id, { id: "m1", text: `slow work till stopped-${agent}` });
    await until(() => h.C.takesWake(id)); await nap(300);
    await h.goesIn(id, "late news"); await until(() => h.states(id, h.wakes(id)[0].id).includes("delivered"), 20_000);
    const first = h.wakes(id)[0];
    ok(first?.steer && h.states(id, first.id) === "dispatching,delivered", "it went into the turn, not read yet", h.states(id, first?.id));
    h.C.interrupt(id); goOn(`stopped-${agent}`);
    await until(() => { h.W.tick(); return h.wakes(id).length === 2; }); await h.idle(id);
    const w = h.wakes(id);
    ok(h.states(id, first?.id) === "dispatching,delivered,unread" && w.length === 2 && w[1].turn_id && /"late news"/.test(w[1].text) && MAYBE.test(w[1].text), "the person's Stop, before it was read: it starts the next turn, which says it may have come already", w.map((x) => x.text));
    await nap(100); h.W.tick(); await nap(100);
    ok(h.wakes(id).length === 2 && !h.C.isRunning(id) && !h.W.held().length, "…and only that one", h.wakes(id).length);
    ok(h.C.had(id, first.id) === "unread" && h.C.remove(id) && !h.C.missed.size, "removing the chat releases the unread wake's id");
    h.stop();
  });
}

await part("the person's permission", async () => {
  const h = open("asks"), id = h.C.create("claude", "k").id;
  h.C.set(id, { mode: "default" });
  h.watch(id);
  h.C.send(id, { id: "m1", text: "ask touch made" });
  await until(() => h.C.openApprovals(id).length);
  await h.says("while it asks");
  ok(!h.wakes(id).length && h.W.held()[0]?.n === 1 && h.C.isRunning(id), "its agent waits for the person's permission: nothing goes in", h.wakes(id));
  h.C.decide(id, h.C.openApprovals(id)[0].id, { allow: true });
  await until(() => { h.W.tick(); return h.wakes(id).length; }); await h.idle(id);
  ok(h.wakes(id).length === 1 && !h.W.held().length, "…it goes once they answered", h.wakes(id));
  h.stop();
});

await part("a message of the person's waits", async () => {
  const h = open("mixed"), id = h.C.create("claude", "k").id;
  h.watch(id);
  h.C.send(id, { id: "m1", text: "hold it till waits" }); h.C.send(id, { id: "m2", text: "and then this" });
  await nap(500); await h.goesIn(id, "news");
  const first = h.wakes(id)[0]; goOn("waits");
  await until(() => h.turns(id) === 2); await h.idle(id);
  ok(first?.steer && h.states(id, "m2").startsWith("queued,started") && h.wakes(id).length === 1, "a message of theirs that waits keeps its place, and its own turn", [h.states(id, "m2"), h.wakes(id).length]);
  // (a log that can't be written: it isn't given, and goes later)
  h.C.send(id, { id: "m3", text: "slow work till disk" }); await until(() => h.C.takesWake(id));
  const l = h.C.get(id), append = l.append;
  l.append = (m, ...r) => { if (m === "chat.receipt" && r[0].state === "dispatching") throw new Error("the disk is full"); return append.call(l, m, ...r); };
  await h.says("unwritten");
  l.append = append; goOn("disk");
  const reqs = jsonl(REQ).filter((r) => /unwritten/.test(r.text)).length;
  ok(reqs === 0 && h.W.held()[0]?.n === 1, "its line \"on its way\" can't be written: the agent isn't given it, and it's kept", { reqs, held: h.W.held() });
  h.stop();
});

await part("the host killed around it", async () => {
  const onWay = (e) => e.method === "chat.receipt" && e.params.state === "dispatching";
  const given = (e) => e.method === "chat.receipt" && e.params.state === "delivered";
  const points = [
    ["before it's written down as on its way", (e) => e.method === "chat.message" && e.params.author === "host" && e.params.steer, "again"],
    // (its agent's own record says that it never had it (agents/given.ts); where that can't be told, as before that was looked at)
    ["as it's given", onWay, "again"],
    ["once it was given, not read", given, "again"],
    ["as it's given, and its agent's record can't be read", onWay, "possibly", true],
    ["once it was given, not read, and its agent's record can't be read", given, "maybe", true],
    ["once it was read", (e) => e.method === "chat.receipt" && e.params.state === "read", "never"],
  ];
  for (const [k, [when, at, then, blind]] of points.entries()) {
    const name = `kill${k}`; let cut = false;
    const h = open(name, { event: (root, e) => { if (!cut && at(e)) { cut = true; cpSync(root, join(home, `${name}-after`), { recursive: true }); } } }), id = h.C.create("claude", "k").id;
    h.watch(id);
    h.C.send(id, { id: "m1", text: `${then === "never" ? "hold the build" : "slow work"} till read-${name}` });
    await until(() => h.C.takesWake(id)); await nap(300);
    await h.goesIn(id, "news"); if (then === "never") goOn(`read-${name}`);
    await until(() => cut, 20_000);
    h.stop(); goOn(`read-${name}`);
    const b = open(`${name}-after`, { log: join(work, `${name}.log`), ...(blind ? { alone: false } : {}) });
    await nap(100); b.W.tick(); await nap(100); await b.idle(id); b.W.tick(); await nap(100); await b.idle(id);
    // (the turn that was cut off isn't run again; so each one more is the wake's)
    const w = b.wakes(id), told = b.evs(id).filter((e) => e.method === "chat.notice" && /may not have been answered/.test(e.params.text)).length, own = w.filter((x) => x.turn_id);
    const good = { again: own.length === 1 && !MAYBE.test(own[0].text) && !told, possibly: !own.length && told === 1 && /possibly_delivered/.test(b.states(id, w[0]?.id)), maybe: own.length === 1 && MAYBE.test(own[0].text) && !told, never: !own.length && !told }[then];
    ok(cut && good, `killed ${when}: ${{ again: "it's given at the next start, once", possibly: "shown as possibly delivered, and not given again", maybe: "it starts a turn, saying it may have come already", never: "nothing more" }[then]}`, { cut, told, w: w.map((x) => [x.turn_id, x.text.slice(-120)]), s: w.map((x) => b.states(id, x.id)) });
    const n = w.length; b.stop();
    const c = open(`${name}-after`, { log: join(work, `${name}.log`) }); await nap(100); c.W.tick(); await nap(150); await c.idle(id);
    ok(c.wakes(id).length === n, "…and the start after that gives nothing more", c.wakes(id).length);
    c.stop();
  }
});

await part("an open model, on the assembled host", async () => {
  const seen = [];
  const sse = (delta, finish = null) => `data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 1, model: "m", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
  const server = Bun.serve({ port: 0, hostname: "127.0.0.1", async fetch(req) {
    if (req.method === "GET") return Response.json({ data: {} });
    seen.push(await req.json());
    const first = seen.length === 1;
    if (first) await nap(800);
    return new Response((first ? sse({ role: "assistant", tool_calls: [{ index: 0, id: "t1", type: "function", function: { name: "ls", arguments: '{"path":"."}' } }] }) + sse({}, "tool_calls") : sse({ role: "assistant", content: "done" }) + sse({}, "stop")) + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });
  } });
  const w = join(home, "owork"); mkdirSync(w);
  const H = startHost({ dir: join(home, "ostate"), name: "lab", home, work: w, port: 0, origins: [], site: "https://sagebrush.space/", given: {}, openModels: { openRouterBase: `http://127.0.0.1:${server.port}/api/v1` }, watches: { every }, log: () => {} });
  try {
    writeFileSync(join(w, "o.log"), "");
    const model = H.models.add({ provider: "openrouter", model: "deepseek/deepseek-v4.1-flash", name: "D", key: "sk-or-v1-0123456789abcdef0123456789abcdef", ghReads: true });
    const id = H.chats.create("open", "o").id; H.chats.set(id, { model: model.id });
    const armed = await H.tools.call(id, "watch", { kind: "file", path: "o.log" });
    H.chats.send(id, { id: "m1", text: "look around" });
    await until(() => seen.length === 1 && H.chats.takesWake(id));
    appendFileSync(join(w, "o.log"), "from the log\n"); H.watches.tick(); await nap(60); H.watches.tick();
    await until(() => !H.chats.isRunning(id), 20_000);
    const evs = H.chats.get(id).after(0, 1e9), mine = evs.find((e) => e.method === "chat.message" && e.params.author === "host")?.params;
    ok(mine?.steer && !JSON.stringify(seen[0].messages).includes("from the log") && JSON.stringify(seen[1]?.messages).includes("from the log"), "an open model: with its next request, in the same turn", { armed: armed.text, mine, n: seen.length });
    ok(evs.filter((e) => e.params.event?.type === "turn_started").length === 1 && evs.some((e) => e.method === "chat.receipt" && e.params.id === mine?.id && e.params.state === "read"), "…read, and no other turn begins");
  } finally { H.stop(); server.stop(true); }
});
await part("what the agent has seen itself, on the assembled host", async () => {
  const w = join(home, "swork"); mkdirSync(w);
  const H = startHost({ dir: join(home, "sstate"), name: "lab", home, work: w, port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, watches: { every: { ...every, batch: 200 } }, log: () => {} });
  try {
    // (each: one into the turn at once; the next is held, as they're an hour apart here)
    const go = async (looks) => {
      const id = H.chats.create("claude", "s").id, call = async (name, a = {}) => (await H.tools.call(id, name, a)).text;
      const evs = () => H.chats.get(id).after(0, 1e9), turns = () => evs().filter((e) => e.params.event?.type === "turn_started").length;
      const wakes = () => evs().filter((e) => e.method === "chat.message" && e.params.author === "host").map((e) => e.params);
      const mine = () => H.watches.held().find((x) => x.conversation === id)?.n ?? 0;
      writeFileSync(join(w, `${id}.log`), ""); await call("watch", { kind: "file", path: `${id}.log` });
      H.chats.send(id, { id: "m1", text: `slow work till looks-${looks}` }); await until(() => H.chats.takesWake(id));
      await call("job", { command: "echo first" }); await until(() => { H.watches.tick(); return wakes().length === 1; }, 5000);
      await call("job", { command: "echo second; exit 4", title: "second" }); await until(() => mine() === 1, 3000);
      appendFileSync(join(w, `${id}.log`), "news of the file\n"); await until(() => { H.watches.tick(); return mine() === 2; }, 3000);
      const said = looks ? [await call("jobs"), await call("watches"), await call("watches")] : [], left = mine();
      const running = H.chats.isRunning(id); goOn(`looks-${looks}`);
      await until(() => !H.chats.isRunning(id), 15_000); H.watches.tick(); await nap(400); if (!looks) await until(() => { H.watches.tick(); return wakes().length === 2; }, 10_000); H.watches.tick(); await until(() => !H.chats.isRunning(id), 15_000);
      const read = (m) => evs().some((e) => e.method === "chat.receipt" && e.params.id === m && e.params.state === "read");
      return { said, left, running, turns: turns(), wakes: wakes(), read: wakes().map((x) => read(x.id)) };
    };
    const [saw, not] = await Promise.all([go(true), go(false)]);
    // (a turn that ends just after it read the first may still be given them; else they start one)
    ok(not.wakes.length === 2 && (not.turns === 2 || (not.turns === 1 && not.read[1])) && /exit 4/.test(not.wakes[1]?.text) && /news of the file/.test(not.wakes[1]?.text), "a job's end and a file's news that it didn't look at: it's told of them, once, in its turn or by one they start", not);
    ok(saw.running && /"second": ended .*exit 4/.test(saw.said[0]) && saw.left === 0 && saw.turns === 1 && saw.wakes.length === 1, "both looked at in its turn (jobs, watches): they wake nobody", saw);
    ok(/news of the file/.test(saw.said[1]) && /untrusted data/.test(saw.said[1]) && !/news of the file/.test(saw.said[2]), "…watches has the news whole, once", saw.said.slice(1));
  } finally { H.stop(); }
});

await part("a sensor's fresh run that looks, on the assembled host", async () => {
  const w = join(home, "fwork"); mkdirSync(w);
  const H = startHost({ dir: join(home, "fstate"), name: "lab", home, work: w, port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, watches: { every: { ...every, batch: 200 } }, log: () => {} });
  try {
    for (const agent of ["claude", "codex"]) {
      const id = H.chats.create(agent, "f").id, call = async (name, a = {}) => (await H.tools.call(id, name, a)).text, idle = () => until(() => !H.chats.isRunning(id), 15_000);
      const wakes = () => H.chats.get(id).after(0, 1e9).filter((e) => e.method === "chat.message" && e.params.author === "host").map((e) => e.params), its = (re) => wakes().filter((x) => re.test(x.text));
      const mine = () => H.watches.held().find((x) => x.conversation === id)?.n ?? 0, end = /"apart": ended|"apart"\] ended/, words = `news of ${agent}`;
      H.chats.send(id, { id: "m1", text: "hello" }); await idle();
      writeFileSync(join(w, `${agent}.log`), ""); await call("watch", { kind: "file", path: `${agent}.log` });
      await call("job", { command: `until [ -e ${agent}.go ]; do sleep 0.05; done; exit 4`, title: "apart" });
      // (that run goes on till its gate is there)
      H.chats.wake(id, { id: "w1", text: `tidy up\ndo:gate-${agent}`, fresh: { sensor: "s01234567", title: "disk", instructions: "Look at the disk." } }); await until(() => !!H.chats.freshRun(id) && H.chats.isRunning(id));
      writeFileSync(join(w, `${agent}.go`), ""); await until(() => mine() === 1, 5000); appendFileSync(join(w, `${agent}.log`), `${words}\n`); await until(() => { H.watches.tick(); return mine() === 2; }, 3000);
      const said = [await call("jobs"), await call("watches")], left = mine(), fresh = !!H.chats.freshRun(id);
      writeFileSync(join(home, `gate-${agent}`), ""); await idle(); await until(() => { H.watches.tick(); return its(end).length && its(new RegExp(words)).length; }, 5000); await idle(); H.watches.tick(); await nap(400); H.watches.tick(); await idle();
      const file = its(new RegExp(words)), job = its(end);
      ok(fresh && /exit 4/.test(said[0]) && left === 2 && job.length === 1 && !job[0].fresh, `${agent}: jobs in a fresh run says how one ended, and the conversation's own agent hears it, once`, { said, left, w: wakes() });
      ok(fresh && !said[1].includes(words) && file.length === 1 && !file[0].fresh, `${agent}: watches in a fresh run has none of the agent's news, and the agent hears it, once`, { said, left, w: wakes() });
    }
  } finally { H.stop(); }
});

await part("one after another, on the assembled host", async () => {
  const w = join(home, "rwork"); mkdirSync(w); writeFileSync(join(w, "r.log"), "");
  const hold = process.env.STUB_HOLD = join(home, "one-goes-on"); writeFileSync(hold, "first of all");
  const H = startHost({ dir: join(home, "rstate"), name: "lab", home, work: w, port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, watches: { every }, log: () => {} });
  try {
    const id = H.chats.create("claude", "r").id, evs = () => H.chats.get(id).after(0, 1e9), wakes = () => evs().filter((e) => e.method === "chat.message" && e.params.author === "host").map((e) => e.params), read = (m) => evs().some((e) => e.method === "chat.receipt" && e.params.id === m && e.params.state === "read");
    H.chats.send(id, { id: "m1", text: "hold the build till second" }); await until(() => H.chats.takesWake(id)); await nap(100);
    H.watches.wakeSaved(id, "first of all", "a1", undefined, undefined, true); await until(() => wakes().length === 1);
    H.watches.wakeSaved(id, "second of all", "a2", undefined, undefined, true); H.watches.wakeSaved(id, "third of all", "a3", undefined, undefined, true); await nap(60);
    const before = read(wakes()[0].id) ? -1 : wakes().length; goOn("second");
    // (nothing ticks here: it's its reading that sends the next)
    await until(() => wakes().length === 2, 10_000); const running = H.chats.isRunning(id); rmSync(hold); await until(() => !H.chats.isRunning(id), 15_000);
    ok(before === 1 && running && wakes().length === 2 && /second of all\nthird of all$/.test(wakes()[1].text) && evs().filter((e) => e.params.event?.type === "turn_started").length === 1 && read(wakes()[1].id), "what comes before one was read goes in as it is read, in the same turn, with nothing else to set it off", { before, running, w: wakes().map((x) => x.text) });
  } finally { delete process.env.STUB_HOLD; H.stop(); }
});

await part("what has been seen: what stays", async () => {
  let runs = true, t = Date.parse("2026-12-27T00:00:00Z"); const got = [], fate = new Map(), dir = join(home, "wseen"), log = join(work, "seen.log");
  writeFileSync(log, "");
  const mk = () => openWatches({ dir, checker: new Checker({ resolvePath: () => null, inside: () => true }), hostPath: (p) => p, now: () => t, every,
    deliver: (c, id, text) => { if (runs) return "busy"; got.push(text); fate.set(id, true); return true; }, takes: () => runs, into: (c, id, text) => { got.push(text); fate.set(id, null); return true; }, had: (c, id) => fate.get(id) ?? (fate.has(id) ? null : false) });
  let w = mk(); const tick = async () => { w.tick(); await nap(50); w.tick(); };
  const ends = (n) => w.wakeSaved("c1", `[job j0000000${n} "x"] ended after 2 min: exit ${n}.`, `job:${n}:end`, undefined, undefined, true);
  w.add("c1", { kind: "file", path: log }); w.add("c1", { kind: "time", every_minutes: 60, note: "hourly" });
  ends(1); await tick(); w.shown("c1", ["job:1:end"]); const id = [...fate.keys()][0];
  ends(2); ends(3); w.shown("c1", ["job:2:end"]); w.shown("c2", ["job:3:end"]);
  ok(w.held()[0]?.n === 1, "one seen: that one alone is let go, and only in its own conversation", w.held());
  t += 3_600_000; appendFileSync(log, "line\n"); await tick();
  w.setPaused(true); const none = w.news("c1"); w.setPaused(false); t += 1;
  ok(none === "", "the person's pause: the news isn't given on asking either", none);
  // (the first, in the turn already as it was seen: not again, though that turn ends before it's known to be read)
  fate.set(id, "unread"); w.tick();
  ok(!/exit 1/.test(JSON.stringify(JSON.parse(readFileSync(join(dir, "watches.json"), "utf8")).data.held)), "one seen while it was in the turn, which ended before it was read: it doesn't go again", w.held());
  w.stop(); w = mk(); ends(2);
  ok(!w.held()[0] || !/exit 2/.test(readFileSync(join(dir, "watches.json"), "utf8")), "…over a restart it isn't held again", w.held());
  for (const k of fate.keys()) fate.set(k, true);
  runs = false; await tick(); await tick();
  const all = got.slice(1).join("\n");
  ok(!/exit 2/.test(all) && /exit 3/.test(all) && /hourly/.test(all), "what it didn't see comes, and a reminder", got);
  w.stop();
});
// (what it was told as it asked, and the host ended before that turn did: whether it had the answer isn't known)
await part("asked for, and the host killed", async () => {
  const dir = join(home, "wasked"), log = join(work, "asked.log"), got = []; let runs = true;
  writeFileSync(log, "");
  const mk = (dir) => openWatches({ dir, checker: new Checker({ resolvePath: () => null, inside: () => true }), hostPath: (p) => p, every, deliver: (c, id, text) => { if (runs) return "busy"; got.push(text); return true; }, waits: () => (runs ? "turn" : null), had: () => true });
  const w = mk(dir); w.add("c1", { kind: "file", path: log });
  const line = async (w, s) => { appendFileSync(log, `${s}\n`); w.tick(); await nap(50); w.tick(); };
  await line(w, "one"); const said = w.news("c1"), twice = w.news("c1");
  cpSync(dir, `${dir}-after`, { recursive: true });
  runs = false; w.tick(); await nap(150);
  ok(/"one"/.test(said) && !MAYBE.test(said) && twice === "" && !got.length && !/"one"/.test(JSON.stringify(JSON.parse(readFileSync(join(dir, "watches.json"), "utf8")).data.asked)), "told as it asked, once; its turn over, nothing more is kept of it", { said, twice, got });
  w.stop(); runs = true;
  const b = mk(`${dir}-after`); await line(b, "two"); runs = false; b.tick(); await nap(50); b.tick();
  ok(got.length === 1 && got[0].indexOf('"one"') > 0 && got[0].indexOf('"one"') < got[0].indexOf('"two"') && got[0].split("\n").filter((l) => MAYBE.test(l)).length === 1, "the host killed before that turn was over: it's told again, first, saying it may have come already", got);
  b.stop();
  // (by the turn it asked in, whatever has begun since, and however soon the host starts again)
  const d2 = join(home, "wasked2"), log2 = join(work, "asked2.log"), was = new Map(); let now1 = "t1"; writeFileSync(log2, ""); got.length = 0;
  const mk2 = (dir) => openWatches({ dir, checker: new Checker({ resolvePath: () => null, inside: () => true }), hostPath: (p) => p, every, deliver: () => "busy", waits: () => "turn", had: () => true, turnNow: () => now1, turnWas: (c, t) => was.get(t) ?? null });
  const kept = (w) => w.held().reduce((n, x) => n + x.n, 0), x = mk2(d2); x.add("c1", { kind: "file", path: log2 }); x.tick(); appendFileSync(log2, "three\n"); x.tick(); await nap(50);
  const told = x.news("c1"); cpSync(d2, `${d2}-cut`, { recursive: true }); x.stop(); cpSync(d2, `${d2}-over`, { recursive: true }); now1 = "t2";
  was.set("t1", "over"); const y = mk2(`${d2}-over`), over = kept(y); y.stop();
  was.set("t1", "cut"); const z = mk2(`${d2}-cut`), cut = kept(z); z.stop();
  ok(/"three"/.test(told) && over === 0 && cut === 1, "that turn over as the host ended, and another begun: not told again; cut off by the host's end: again", [told, over, cut]);
});
await part("asked for, and the host started again right after, on the assembled host", async () => {
  const w = join(home, "rwork"), dir = join(home, "rstate"); mkdirSync(w); writeFileSync(join(w, "r.log"), "");
  const mk = () => startHost({ dir, name: "lab", home, work: w, port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, watches: { every }, log: () => {} });
  let H = mk(); const id = H.chats.create("claude", "r").id, turns = () => H.chats.get(id).after(0, 1e9).filter((e) => e.params.event?.type === "turn_started").length;
  try {
    H.chats.send(id, { id: "m0", text: "slow work till asked" }); await until(() => H.chats.takesWake(id)); await H.tools.call(id, "watch", { kind: "file", path: "r.log" });
    // (held, so that asking shows it)
    H.chats.takesMore = () => false; appendFileSync(join(w, "r.log"), "green\n"); H.watches.tick(); await nap(60);
    const said = (await H.tools.call(id, "watches", {})).text; goOn("asked"); await until(() => !H.chats.isRunning(id), 10_000);
    await H.stop(); H = mk(); H.watches.tick(); await nap(300); H.watches.tick(); await until(() => !H.chats.isRunning(id), 10_000);
    ok(/"green"/.test(said) && turns() === 1, "its turn ended well, and no look of the host's in between: it isn't told again", [said, turns()]);
  } finally { await H.stop(); }
});
rmSync(join(home, "cc"), { recursive: true, force: true });
await part("the wake budget used up: told which watch used it", async () => {
  // (each limit in words, to the person and to the agent, once a day)
  let t = Date.parse("2026-12-27T00:00:00Z"); const said = [], file = join(home, "used.json"), costs = (c) => c === "paid";
  const mk = () => new WakeBudget({ file, now: () => t, active: () => ["a", "b", "c", "d"], costs, notice: (c, x) => said.push(["person", c, x]), tell: (c, x) => said.push(["agent", c, x]), called: (k) => `the watch ${k} (new lines in "${k}.log")` });
  let b = mk(); b.set({ daily: 40 });
  const use = (c, k, n) => { for (let i = 0; i < n; i++) { t += 1000; b.record(c, `${c}${k}${t}`, t, false, k); } };
  use("a", ["w1"], 25); use("a", ["w2", "w1"], 2); use("a", ["w2"], 3);
  ok(b.most("a").source === "w1" && b.most("a").n === 27 && b.most("b") === null, "what had a part in the most of a conversation's wakes", b.most("a"));
  ok(!b.room("a") && b.room("b") && said.length === 2 && said[0].join().startsWith("person,a,Its agent isn't woken by itself for now: this conversation used 30 wakes in 24 hours, 3× its share. Of this chat's 30, 27 came from the watch w1 (new lines in \"w1.log\"). Further wakes wait."), "its share used up: the person is told, and by which watch", said);
  ok(/^\[From this host \(Sagebrush\): this conversation used 30 wakes in 24 hours, 3× its share, so nothing more wakes you by itself for now\. Of your 30, 27 came from the watch w1 /.test(said[1]?.[2]) && said[1][0] === "agent", "…and the agent", said[1]);
  b.room("a"); b = mk(); b.room("a"); t += 3_600_000; b.room("a");
  ok(said.length === 2 && b.most("a").n === 27, "…once, also after a restart", said.slice(2));
  use("b", ["w3"], 10); b.room("b"); b.room("a");
  ok(said.length === 6 && said.slice(2).every((x) => x[2].includes("this host's wake budget is used (40 of 40 in 24 hours)")) && /Of this chat's 10, 10 came from the watch w3/.test(said[2][2]), "the host's: each chat whose wakes wait is told, of its own watch", said.slice(2));
  const at = t, l = `b${["w3"]}${t}`; b.record("b", l, t, false, ["w3"]); ok(b.most("b").n === 10 && b.used("b") === 10, "one said again isn't counted twice", [b.most("b"), at]);
  t += 86_400_001; ok(b.room("a") && b.most("a") === null, "a day later there's room");
  use("paid", ["w4"], 40); b.set({ daily: 1000 }); use("paid", ["w4"], 60);
  const its = said.filter((x) => x[1] === "paid" && /limit of 100/.test(x[2]));
  ok(its.length === 2 && /Of its 100, 100 came from the watch w4 .*Further wakes will wait/.test(its[0][2]) && its[1][0] === "agent" && /Of your 100, 100 came from/.test(its[1][2]), "a paid chat's own", its);
  // (which limit holds it changes, there and back, as others' wakes come and go)
  { const file = join(home, "turns.json"), had = [], DAY = 86_400_000; let at = 1e9;
    const mk = () => new WakeBudget({ file, now: () => at, active: () => ["a", "b", "c", "d"], notice: (c, x) => had.push(x), tell: () => {} });
    let x = mk(); x.set({ daily: 8 }); x.record("b", "b1"); at += DAY - 120_000; for (let i = 0; i < 6; i++) x.record("a", `a${i}`); const why = [];
    const ask = () => { x = mk(); why.push(x.spent("a")?.of); x.room("a"); };
    ask(); at += 60_000; x.record("c", "c1"); ask(); at += 61_000; ask(); at += 120_000; x.record("d", "d1"); ask();
    ok(why.join() === "share,host,share,host" && had.length === 2 && new Set(had).size === 2, "one limit, then another, and back: each said once, also over restarts", [why, had]); }
  // (a file from before it was counted by source)
  const f0 = join(home, "used0.json"), old = JSON.parse(readFileSync(file, "utf8")); for (const w of old.data.wakes) delete w.by; delete old.data.said; writeFileSync(f0, JSON.stringify(old)); said.length = 0;
  const o = new WakeBudget({ file: f0, now: () => t, active: () => ["paid"], notice: (c, x) => said.push(x) }); o.set({ daily: 100 });
  ok(!o.room("paid") && said.length === 1 && /isn't woken by itself for now: this host's wake budget is used \(100 of 100 in 24 hours\)\. Further wakes wait/.test(said[0]), "an older host's count: said without that", said);
  // ---- with a conversation
  const budget = (root, C, W) => { const x = new WakeBudget({ file: join(root, "budget.json"), active: () => ["c1"], notice: (c, m) => C().notice(c, m), tell: (c, m) => C().tellAgent(c, m), called: (k) => W().source(k) ?? k }); x.set({ daily: 1 }); return x; };
  const words = (h, id) => h.wakes(id).filter((m) => m.id.startsWith("word-")), given = () => readFileSync(LOG, "utf8").split("\n").filter(Boolean).flatMap((l) => { const x = JSON.parse(l); return (x.turnStart ?? x.turnSteer)?.text ?? []; });
  const known = (x) => given().filter((g) => g.includes("nothing more wakes you by itself") && g.includes(x)).length;
  const h = open("used", { budget }), id = h.C.create("codex", "k").id;
  const steps = process.env.STUB_STEPS_HOLD = join(home, "steps-wait"); writeFileSync(steps, ""); writeFileSync(`${steps}.on`, "");
  h.watch(id); h.C.send(id, { id: "m1", text: "steps on" }); await until(() => h.C.takesWake(id)); await nap(300);
  await h.goesIn(id, "one"); rmSync(steps); await until(() => h.states(id, h.wakes(id)[0]?.id).endsWith("read")); await h.says("two"); await until(() => { h.W.tick(); return words(h, id).length; }, 10_000); await until(() => h.states(id, words(h, id)[0].id).includes("delivered")); rmSync(`${steps}.on`);
  const notice = h.evs(id).filter((e) => e.method === "chat.notice").map((e) => e.params.text);
  ok(notice.length === 1 && /Of this chat's 1, 1 came from the watch w[0-9a-f]{8} \(new lines in ".*used\.log"\)/.test(notice[0]) && words(h, id).length === 1 && words(h, id)[0].steer && h.W.held()[0]?.n === 1, "past it while the agent works: a line for the person, and the agent hears in that turn; the wake waits", [notice, words(h, id), h.W.held()]);
  await h.idle(id); await nap(200);
  ok(h.turns(id) === 1 && known("used.log") === 1 && h.states(id, words(h, id)[0]?.id) === "dispatching,delivered,read", "…it's read there, and wakes nobody", [h.turns(id), h.states(id, words(h, id)[0]?.id)]);
  h.stop();
  // (its program ends with the host: one that went on would take the word into its record yet)
  for (const [name, when, at] of [["cut-said", "once it's written down, not yet as on its way", (e) => e.method === "chat.message"], ["cut", "before the agent is known to have it", (e) => e.method === "chat.receipt" && e.params.state === "dispatching"]]) {
    let cut = false; const hooks = { budget, event: (root, e) => { if (!cut && at(e) && e.params.id.startsWith("word-")) { cut = true; cpSync(root, join(home, `${name}-after`), { recursive: true }); try { process.kill(hooks.pid, "SIGKILL"); } catch {} queueMicrotask(() => x.stop()); } } };
    const x = open(name, hooks), i3 = x.C.create("codex", "k").id, log = `${name}.log`; x.watch(i3); for (const f of [steps, `${steps}.on`]) writeFileSync(f, "");
    x.C.send(i3, { id: "m1", text: "steps on" }); await until(() => x.C.takesWake(i3)); await nap(300);
    await x.goesIn(i3, "one"); rmSync(steps); await until(() => x.states(i3, x.wakes(i3)[0]?.id).endsWith("read")); await x.says("two"); await until(() => { x.W.tick(); return cut; }, 10_000); rmSync(`${steps}.on`);
    const k = open(`${name}-after`, { budget }); await k.idle(i3); const n0 = known(log);
    k.C.send(i3, { id: "m9", text: "go on" }); await k.idle(i3); const n1 = known(log); k.C.send(i3, { id: "m10", text: "and on" }); await k.idle(i3);
    ok(cut && n0 === 0 && n1 === 1 && known(log) === 1, `the host killed ${when}: with its next turn, once`, [cut, n0, n1, known(log)]);
    k.stop();
  }
  delete process.env.STUB_STEPS_HOLD;
  const q = open("used-idle", { budget }), i2 = q.C.create("codex", "k").id; q.watch(i2); await q.says("one"); await until(() => q.turns(i2) === 1); await q.idle(i2); await q.says("two"); await nap(200); q.W.tick();
  ok(q.turns(i2) === 1 && !words(q, i2).length && q.evs(i2).some((e) => e.method === "chat.note" && /came from the watch w/.test(e.params.text)), "no turn running: it's kept for the next", q.turns(i2));
  q.stop();
});

done();
