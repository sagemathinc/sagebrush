// When another agent's message is given: an urgent one at once, also into a running turn; one that isn't marked as the turn
// ends, and into it after a while; one marked low with the next turn, and by itself never, or at the time its sender gave; a copy is such a one. The person's
// words and wakes wait for none of them (host/src/chats/chats.ts SOON). Whole hosts, with stand-ins for the agents' programs.
//   bun host/test/test-soon.mjs
// ci: checks.1 order=112 runner=bun
import "../../web/own-home.mjs";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { WakeSize, wakeWords } from "../src/chats/wake-cost.ts";
import { baseOf, paidByUse } from "../src/agents/openmodel/models.ts";
import { TURNS_STATE } from "../src/chats/turn-rate.ts";
import { startHost } from "../src/main.ts";
import { readState } from "../src/state-file.ts";
import { newDevice, pairedClient } from "./client.mjs";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done, part } = check("soon", { atOnce: 1 });
const home = tempHome("sbso-"), STUBS = new URL("./stubs/", import.meta.url).pathname, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
for (const x of ["claude", "codex"]) chmodSync(join(STUBS, x), 0o755);
Object.assign(process.env, { STUB_LOG: join(home, "stub.log"), CLAUDE_CONFIG_DIR: join(home, "cc"), CODEX_HOME: join(home, "cx"), SB_OPENMODEL_RETRY_MS: "20" });
const SOON_T = { normal: 2500, low: 5000 }, asked = [];
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", async fetch(q) {
  const b = await q.json().catch(() => null);
  if (!b?.messages) return new Response("{}", { status: 404 });
  const said = b.messages.filter((m) => m.role === "user").map((m) => (typeof m.content === "string" ? m.content : m.content.map((c) => c.text ?? "").join("")));
  // (what it was given now: what came before is in its record, as in any agent's)
  asked.push(said.at(-1) ?? "");
  for (const gate = /do:(gate-\w+)/.exec(said.at(-1) ?? "")?.[1]; gate && !existsSync(join(home, gate));) await sleep(25);
  if (/(^|\n(> )?)poison\b|do:[\w,-]*filter/.test(said.at(-1) ?? "")) return Response.json({ error: { code: 403, message: "flagged: violence", metadata: { provider_name: "X" } } }, { status: 403 });
  const fruit = said.flatMap((s) => /remember (\w+)/.exec(s)?.[1] ?? []).at(-1) ?? "unknown";
  const ev = (o) => `data: ${JSON.stringify({ id: "g", model: "a/b", choices: [], ...o })}\n\n`;
  return new Response(ev({ choices: [{ index: 0, delta: { role: "assistant", content: `it is ${fruit}` }, finish_reason: null }] }) + ev({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 5, completion_tokens: 2, total_tokens: 7 } }) + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });
} });
const boot = (dir, more = {}) => { mkdirSync(join(home, `${dir}-w`), { recursive: true }); return startHost({ ...more, dir: join(home, dir), name: "lab", home, work: join(home, `${dir}-w`), port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, openModels: { openRouterBase: `http://127.0.0.1:${server.port}/api/v1` }, goesOn: { waits: [] }, soon: SOON_T,  ends: { tick: 100, more: 200 }, watches: { every: { batch: 60, tick: 100 } }, log: () => {} }); };
let n = 0, H;
const evs = (c, m) => H.chats.get(c).after(0, 1e9).filter((e) => !m || e.method === m), ends = (c) => evs(c).filter((e) => e.params.event?.type === "turn_finished").map((e) => e.params.event);
const agent = (kind, name) => { const c = H.chats.create(kind, name).id; if (kind === "open") H.chats.set(c, { model: (H.models.list()[0] ?? H.models.add({ provider: "openrouter", model: "a/b", name: "a", key: ["sk-or-v1", "0123456789abcdef0123"].join("-") })).id }); H.messages.setAgent(c, { handle: name, tags: ["t"] }); return c; };
const idle = (c) => until(() => !H.chats.isRunning(c), 20_000), its = (c) => H.chats.list().find((x) => x.id === c), waits = (c) => its(c).filterHeld?.waits;
const turn = async (c, text) => { const k = ends(c).length; H.chats.send(c, { id: `p${++n}`, text }); await until(() => ends(c).length > k && !H.chats.isRunning(c), 20_000); return ends(c).at(-1); };
const send = async (from, to, text, priority) => String(await H.messages.send(from, to, text, undefined, undefined, undefined, priority ? { priority } : {}));
/** all that any agent's program, or the open model's provider, was given, each time */
const given = () => [...(existsSync(`${process.env.STUB_LOG}.told`) ? readFileSync(`${process.env.STUB_LOG}.told`, "utf8").trim().split("\n") : []), ...asked];
const last = (kind) => (kind === "open" ? asked.at(-1) : readFileSync(`${process.env.STUB_LOG}.told`, "utf8").trim().split("\n").at(-1));
const hostSaid = (c) => evs(c, "chat.message").filter((e) => e.params.author === "host").map((e) => e.params.text);

// (the stand-in for Codex notes what goes into a running turn among its calls)
const into = () => (existsSync(process.env.STUB_LOG) ? readFileSync(process.env.STUB_LOG, "utf8") : "").trim().split("\n").filter((x) => x.includes('"turn/steer"'));
const has = (x) => [...given(), ...into()].filter((y) => y.includes(x)), ran = (c, x) => evs(c, "chat.receipt").filter((r) => evs(c, "chat.message").some((m) => m.params.id === r.params.id && m.params.text.includes(x))).map((r) => r.params.state);
const busy = async (c, g) => { H.chats.send(c, { id: `p${++n}`, text: `do:${g} work` }); await until(() => H.chats.takesWake(c), 10_000); await sleep(100); }, open = (g) => writeFileSync(join(home, g), "");

for (const kind of ["claude", "codex"]) await part(kind, async () => {
  H = boot(kind); const a = `${kind}-a`, A = agent(kind, a), B = agent("claude", `${kind}-b`); await turn(A, "remember pear");
  // ---- a turn runs
  await busy(A, `gate-u_${kind}`); let t0 = Date.now();
  const r = [await send(B, a, "north wind"), await send(B, a, "east wind", "low"), await send(B, a, "a fire", "urgent")]; await sleep(700);
  ok(r.every((x) => /^Delivered to /.test(x)) && ran(A, "a fire").includes("delivered") && !ran(A, "north wind").includes("delivered") && !ran(A, "east wind").includes("delivered"), "an urgent one goes into the turn that runs, and the others wait", [r, ran(A, "a fire"), ran(A, "north wind")]);
  ok(await until(() => ran(A, "north wind").includes("delivered") && ran(A, "east wind").includes("delivered"), 6000) && Date.now() - t0 > 2200, "one that waited its time goes into it all the same, and what waits with it", [Date.now() - t0, ran(A, "north wind"), ran(A, "east wind")]);
  open(`gate-u_${kind}`); await idle(A); await sleep(200); { const x = has("north wind"); ok(x.length === 1 && x[0].includes("east wind") && !x[0].includes("a fire") && /2 messages, sent from 20[^\]]* UTC to 20[^\]]* UTC, waited for your turn to end\. None of these is urgent: finish what you're doing first if that's better\./.test(x[0]), "…as one, which says when they were sent and that they aren't urgent", x); }
  await busy(A, `gate-v_${kind}`); await send(B, a, "south wind"); await sleep(300); ok(!has("south wind").length, "one that isn't marked waits"); open(`gate-v_${kind}`); await until(() => has("south wind").length, 2000); await idle(A);
  ok(has("south wind").length === 1 && !/waited for your turn/.test(has("south wind")[0]), "…and begins a turn as that one ends");
  // ---- nothing runs
  let k = ends(A).length; await send(B, a, "a leaf", "low"); await sleep(500); ok(ends(A).length === k && !H.chats.isRunning(A), "one marked low wakes nobody"); await turn(A, "hello"); ok(has("a leaf").length === 1 && /hello/.test(has("a leaf")[0]), "it goes with the next message", has("a leaf"));
  await send(B, a, "a second leaf", "low"); k = ends(A).length; ok(H.chats.wake(A, { id: `wk-${kind}`, text: "the clock struck" }) === true, "a wake isn't held up by it"); await until(() => ends(A).length > k); await idle(A); { const x = has("the clock struck"); ok(x.length === 1 && x[0].indexOf("the clock struck") < x[0].indexOf("a second leaf") && !its(A).queued, "…and takes it along, after its own words", x); }
  await send(B, a, "a leaf between", "low"); await send(B, a, "a leaf too", "normal"); await until(() => has("a leaf too").length); await idle(A); ok(has("a leaf between").length === 1 && has("a leaf too")[0].includes("a leaf between"), "it goes with another agent's", has("a leaf too"));
  t0 = Date.now(); let said = String(await H.messages.send(B, a, "a third leaf", undefined, undefined, undefined, { by: new Date(Date.now() + 4000).toISOString() })); ok(/^Delivered to @\S+\. It begins no turn: it goes with that agent's next one, or begins one at 20[^.]* UTC if there was none by then\.$/.test(said), "one with a time says both", said);
  ok(await until(() => has("a third leaf").length, 8000) && Date.now() - t0 > 3500, "…and begins a turn at that time, as nothing else did", Date.now() - t0); await idle(A);
  await send(B, a, "a fourth leaf", "low"); k = ends(A).length; await H.stop(); await sleep(100); H = boot(kind); await sleep(6000); ok(!has("a fourth leaf").length && ends(A).length === k && its(A).queued === 1, "over a restart it waits on, and begins no turn, however long that takes"); await turn(A, "good morning"); ok(has("a fourth leaf").length === 1 && /good morning/.test(has("a fourth leaf")[0]), "…and goes with the next", has("a fourth leaf"));
  ok(["north wind", "east wind", "a fire", "south wind", "a leaf too", "a second leaf", "a leaf between", "a third leaf", "a fourth leaf"].every((x) => has(x).length === 1), "each was given once");
  await H.stop();
});

// (an agent that only its watches wake, in turns too short for anything to come into them)
for (const kind of ["claude", "codex", "open"]) await part(`${kind}, woken by watches alone, and stopped`, async () => {
  const dir = `wk-${kind}`, a = `${dir}-a`; H = boot(dir); const A = agent(kind, a), B = agent("claude", `${dir}-b`); await turn(A, "remember fig");
  const wake = async (id, text) => { const k = ends(A).length, r = H.chats.wake(A, { id, text }); await until(() => ends(A).length > k); await idle(A); return r; }, once = (...l) => l.every((x) => ran(A, x).filter((y) => y === "started" || y === "read").length === 1);
  await send(B, a, "a red apple", "low"); await send(B, a, "a green apple", "low"); let k = ends(A).length;
  ok(await wake("w1", "the bell rang") === true && ends(A).length === k + 1 && !its(A).queued && once("a red apple", "a green apple"), "those marked low go with the turn that a wake begins", [its(A).queued, ran(A, "a red apple")]);
  { const x = has("the bell rang").at(-1) ?? "", at = ["the bell rang", "a red apple", "a green apple"].map((y) => x.indexOf(y)); ok(at[0] >= 0 && at[0] < at[1] && at[1] < at[2], "…after its words, in the order they were sent", at); }
  await send(B, a, "a plum", "low"); await wake("w2", "the bell rang twice"); ok(has("a red apple").filter((x) => !x.includes("the bell rang")).length === 0 && once("a red apple", "a plum"), "…each once, and none again with the next wake");
  // ---- the person's Stop, and a cleared context
  k = ends(A).length; await send(B, a, "a pear tree", "low"); H.chats.interrupt(A); await sleep(300); ok(its(A).queued === 1 && its(A).idles === 1 && ends(A).length === k && !ran(A, "a pear tree").includes("dropped"), "a Stop with nothing running leaves one marked low waiting", ran(A, "a pear tree"));
  if (kind !== "open") {
    await busy(A, `gate-s_${kind}`); await send(B, a, "a cherry tree", "low"); await send(B, a, "an old oak"); H.chats.interrupt(A); await idle(A); await sleep(300);
    ok(ran(A, "an old oak").includes("dropped") && !ran(A, "a cherry tree").includes("dropped") && its(A).queued >= 1 && !H.chats.isRunning(A), "a Stop of a turn drops what waited for its end, and leaves one marked low", [ran(A, "an old oak"), ran(A, "a cherry tree")]);
  }
  const n1 = its(A).queued; k = ends(A).length; await H.stop(); await sleep(100); H = boot(dir); await sleep(500); ok(its(A).queued === n1 && ends(A).length === k, "…also over a restart after it", [n1, its(A).queued]);
  await H.chats.clear(A); await sleep(200); ok(its(A).queued === n1 && ends(A).length === k, "a cleared context leaves it waiting too, and begins no turn"); await H.stop(); await sleep(100); H = boot(dir); await sleep(300); ok(its(A).queued === n1, "…also over a restart after that", its(A).queued);
  await wake("w3", "the bell rang again"); ok(!its(A).queued && has(kind === "open" ? "a pear tree" : "a cherry tree").length === 1, "…and it goes with the next turn, once", [its(A).queued, has("a pear tree"), has("a cherry tree")]);
  // ---- a turn that an update cut off goes on, whatever waits
  if (kind !== "open") {
    await busy(A, `gate-t_${kind}`); await send(B, a, "a walnut", "low"); H.chats.paused = "the host restarts"; H.chats.interruptAll(); await idle(A); await H.stop(); open(`gate-t_${kind}`); k = ends(A).length; await sleep(100); H = boot(dir);
    ok(await until(() => ends(A).length > k, 8000) && hostSaid(A).some((x) => x.startsWith("[after the host's update]")), "a turn that an update cut off goes on, though one marked low waits", hostSaid(A).slice(-1)); await idle(A); await turn(A, "good night"); ok(once("a walnut") && !its(A).queued, "…and that one is given once", ran(A, "a walnut"));
  }
  await H.stop();
});

// (sizes as they are: twenty of 50,000 characters wait, a megabyte, more than goes with any turn)
await part("more than a turn takes", async () => {
  H = boot("full"); const A = agent("claude", "full-a"), S = [1, 2, 3, 4, 5].map((i) => agent("claude", `full-s${i}`)), long = (x) => `${x} ${"lorem ipsum ".repeat(4160)}`, n0 = (x) => has(x).length; await turn(A, "remember fig");
  const k = ends(A).length, r = []; for (const i of [0, 1, 2, 3]) for (let j = 0; j < 5; j++) r.push(await send(S[i], "full-a", long(`page ${i}-${j}.`), "low"));
  ok(r.every((x) => /^Delivered to @full-a\. It begins no turn/.test(x)) && its(A).queued === 20 && ends(A).length === k, "twenty long ones wait", r.filter((x) => !/^Deliv/.test(x)));
  const mine = await send(S[0], "full-a", long("page 0-5."), "low"), other = await send(S[4], "full-a", long("page 4-0."), "low"), small = await send(S[4], "full-a", "a short line", "low");
  ok(/^Not delivered: not taken: as much waits there already .*\(256 KB from you\)/.test(mine) && /\(1 MB from all agents\)/.test(other) && /^Delivered/.test(small) && its(A).queued === 21, "past one agent's share, and past the whole room, its sender hears that it isn't taken, and a short one of another's still is", [mine, other, small]);
  const begun = async (w, go) => { const e = ends(A).length; const said = await go(); await until(() => ends(A).length > e); await idle(A); const x = has(w); return { said, x, one: ends(A).length === e + 1, left: its(A).queued }; }, more = (x, n) => x.length === 1 && Buffer.byteLength(x[0]) < 64 * 1024 + 4000 && x[0].includes(`${n} more messages that can wait are here for you`);
  let y = await begun("a normal word", () => send(S[0], "full-a", "a normal word")); ok(/^Delivered/.test(y.said) && y.one && y.left === 20 && more(y.x, 20) && y.x[0].includes("page 0-0."), "with the room full a normal one is taken and begins its turn, which takes the oldest along, and says how many wait", [y.said, y.left, y.x.map((z) => z.slice(-300))]);
  await send(S[0], "full-a", long("page 0-5b."), "low"); y = await begun("a fire", () => send(S[1], "full-a", "a fire", "urgent")); ok(/^Delivered/.test(y.said) && y.one && y.left === 20 && y.x[0].includes("page 0-1."), "…an urgent one too", [y.said, y.left]);
  y = await begun("my own words, whole", async () => void H.chats.send(A, { id: `p${++n}`, text: "my own words, whole" })); ok(y.one && y.left === 19 && more(y.x, 19) && y.x[0].includes("page 0-2."), "…and what the person writes, whole", [y.left, y.x.map((z) => z.slice(-300))]);
  await H.stop(); await sleep(100); H = boot("full"); await sleep(300); ok(its(A).queued === 19 && !H.chats.isRunning(A), "over a restart the rest waits on");
  y = await begun("the bell rang", async () => void H.chats.wake(A, { id: "wf", text: "the bell rang" })); ok(y.one && y.left === 18 && more(y.x, 18) && y.x[0].includes("page 0-3."), "…and a wake takes the next, and no more", [y.left]);
  for (let i = 0; i < 19 && its(A).queued; i++) await turn(A, `go on ${i}`); const all = [0, 1, 2, 3].flatMap((i) => [0, 1, 2, 3, 4].map((j) => `page ${i}-${j}.`)).concat("page 0-5b.", "a short line"); ok(all.every((x) => n0(x) === 1) && !n0("page 0-5. ") && !n0("page 4-0."), "the turns after that have all the others, each once", all.map(n0)); await H.stop();
});
for (const kind of ["claude", "codex"]) await part(`${kind}, a long turn and a Stop before the time`, async () => {
  const dir = `st-${kind}`, a = `${dir}-a`, b = `${dir}-b`, more = { room: { turn: 900 } }; H = boot(dir, more); const A = agent(kind, a), B = agent("claude", b), at = (ms) => ({ by: new Date(Date.now() + ms).toISOString() }), by = async (text, ms) => String(await H.messages.send(B, a, text, undefined, undefined, undefined, at(ms))); await turn(A, "remember fig"); await turn(B, "remember fig");
  await busy(A, `gate-l_${kind}`); for (const x of ["one", "two", "three", "four", "five", "six"]) await send(B, a, `leaf ${x}.`, "low"); const all = ["one", "two", "three", "four", "five", "six"].map((x) => `leaf ${x}.`), got = () => all.filter((x) => ran(A, x).includes("delivered") || ran(A, x).includes("started")).length;
  await until(() => got() > 0, 8000); await sleep(600); const g1 = got(); let k = ends(A).length; open(`gate-l_${kind}`); await idle(A); await sleep(300); ok(g1 > 0 && g1 < 6 && got() === g1 && ends(A).length === k + 1 && its(A).queued === 6 - g1, "into a running turn go as many as a turn takes, and the rest waits, and begins none", [g1, got(), its(A).queued]);
  for (let i = 0; i < 6 && its(A).queued; i++) await turn(A, `go on ${i}`); ok(all.every((x) => ran(A, x).filter((y) => y === "read" || y === "started").length === 1), "…until the turns after it have them, each once", all.map((x) => ran(A, x)));
  // ---- a time, and the person's Stop before it
  const e = ends(B).length; k = ends(A).length; const s1 = await by("the gate shuts", 2500); H.chats.interrupt(A); await sleep(200); const s2 = its(A).queued; await sleep(3300);
  ok(/or begins one at/.test(s1) && s2 === 1 && ends(A).length === k && !H.chats.isRunning(A) && its(A).queued === 1, "one that was to begin a turn at a time begins none once the person stopped its agent", [s1, s2, ends(A).length - k]); ok(ends(B).length === e && !H.chats.isRunning(B), "…and its sender isn't woken for that");
  await turn(B, "what's new"); ok(has("doesn't begin a turn at its time any more").filter((x) => x.includes(`@${a}`) && x.includes("the person stopped that agent since")).length === 1, "…but told with its next turn"); await turn(A, "hello again"); ok(has("the gate shuts").length === 1 && /hello again/.test(has("the gate shuts")[0]), "…and the message goes with the next turn there");
  await by("the gate opens", 3000); H.chats.interrupt(A); await H.stop(); k = ends(A).length; await sleep(100); H = boot(dir, more); await sleep(3600); ok(ends(A).length === k && its(A).queued === 1, "the same over a restart in between", [ends(A).length - k, its(A).queued]);
  await by("the gate is painted", 2500); await H.chats.clear(A); await H.stop(); await sleep(100); H = boot(dir, more); await sleep(3000); ok(ends(A).length === k && its(A).queued === 2, "…and after a cleared context", [ends(A).length - k, its(A).queued]); await busy(A, `gate-m_${kind}`); await by("the gate is gone", 1500); H.chats.interrupt(A); await idle(A); k = ends(A).length; await sleep(2000); ok(ends(A).length === k && its(A).queued === 1, "…and after a Stop of a turn that ran", [ends(A).length - k, its(A).queued]);
  await H.stop();
});

await part("what its program says by itself", async () => {
  H = boot("own"); const A = agent("claude", "own-a"), B = agent("claude", "own-b"), said = () => evs(A).filter((e) => e.params.event?.type === "text_delta").map((e) => e.params.event.text).join("|");
  await turn(A, "comeback later"); await send(B, "own-a", "a hazel", "low"); const k = ends(A).length;
  ok(await until(() => ends(A).length > k, 5000) && /the build is over/.test(said()), "what Claude Code says once its own work has ended is a turn, though one marked low waits", [ends(A).length, said().slice(-80)]); await idle(A);
  await turn(A, "and now"); ok(has("a hazel").length === 1, "…and that one is given once", has("a hazel")); await H.stop();
});

await part("copies", async () => {
  H = boot("copies"); const A = agent("claude", "copy-a"), B = agent("claude", "copy-b"), C = agent("codex", "copy-c"), D = agent("claude", "copy-d"); for (const x of [A, C, D]) await turn(x, "remember fig");
  const k = [A, C, D].map((x) => ends(x).length), said = await H.messages.sendCopies(B, "@copy-a", "the tree is cut", undefined, undefined, { task: 28315 }, ["copy-c", "@copy-d", "copy-a", "@copy-a@lab"]);
  await until(() => ends(A).length > k[0]); await idle(A); await sleep(500);
  ok(ends(C).length === k[1] && ends(D).length === k[2] && /^Delivered to @copy-a\.[^\n]*\nCopies, which begin no turn:\n@copy-c: Delivered [^\n]*\n@copy-d: Delivered [^\n]*$/.test(said), "the one it's for is woken, and those with a copy aren't", said);
  await turn(C, "hello"); ok(has("the tree is cut").filter((x) => x.includes("(A copy, for you to know. The message is for @copy-a.)")).length === 1, "a copy says whose it is, and goes with the next turn", has("the tree is cut"));
  ok([A, C, D].every((x) => evs(x, "chat.message").some((e) => e.params.task === 28315)), "each has the number of its task in its log");
  const no = await H.messages.sendCopies(B, "nobody", "a word", undefined, undefined, {}, ["copy-d"]); ok(/The copies didn't go either\.$/.test(no) && its(D).queued === 1, "none goes if the message itself doesn't", no);
  const w1 = String(await H.messages.send(B, "copy-a", "good for an hour", 60, undefined, undefined, { priority: "low" })), w2 = String(await H.messages.send(B, "copy-a", "good for an hour", 60, undefined, undefined, { by: new Date(Date.now() + 9e6).toISOString() })), w3 = await H.messages.sendCopies(B, "@copy-a", "good for an hour", 60, undefined, {}, ["copy-c"]);
  ok([w1, w2, w3].every((x) => /^Not sent: .*within_minutes/.test(x)) && !evs(A, "chat.message").some((e) => e.params.text === "good for an hour"), "one that begins no turn takes no within_minutes, nor does one with copies, and that says why", [w1, w2, w3]);
  const bad = async (w) => String(await H.messages.send(B, "copy-a", "x", undefined, undefined, undefined, w)); const l = [await bad({ by: "15:00" }), await bad({ by: "2020-01-01T00:00Z" }), await bad({ by: new Date(Date.now() + 9e6).toISOString(), priority: "urgent" }), await bad({ task: "a" })];
  ok(l.every((x) => /^Not sent: /.test(x)) && /with its zone/.test(l[0]) && /has passed/.test(l[1]) && /urgent/.test(l[2]) && /whole number/.test(l[3]), "a time without a zone, one gone by, one for an urgent message and a task that's no number aren't taken", l); await H.stop();
});

await part("what begins no turn, and what is collected", async () => {
  H = boot("coll"); const A = agent("claude", "coll-a"), B = agent("claude", "coll-b"), call = async (c, name, a = {}) => (await H.tools.call(c, name, a)).text, n0 = (x) => has(x).length; for (const x of [A, B]) await turn(x, "remember date");
  // ---- a job's end, a reminder and a post on the board, each marked low
  let k = ends(A).length; const j = await call(A, "job", { command: "echo reef", title: "reef", priority: "low" }), w = await call(A, "watch", { kind: "time", in_minutes: 0, note: "the kelp", priority: "low" }), p = await call(B, "board_post", { title: "The sponge moved", text: "@coll-a should know of the sponge.", priority: "low", task: 28315 });
  await until(() => H.watches.held().some((x) => x.conversation === A && x.n >= 2), 8000); await sleep(1000); const held = H.watches.held().find((x) => x.conversation === A);
  ok(ends(A).length === k && !H.chats.isRunning(A) && held?.reason === "next" && its(A).queued === 1 && /or with your next one/.test(j) && /got it as a message from you, which begins no turn there/.test(p), "a job that ended, a reminder and a post on the board, marked low, begin no turn", [ends(A).length - k, held, its(A), j, w, p]);
  ok(evs(A, "chat.message").some((e) => e.params.task === 28315 && e.params.priority === "low"), "a post's message has the number of its task");
  await busy(A, "gate-c"); await until(() => !H.watches.held().some((x) => x.conversation === A), 9000); open("gate-c"); await idle(A); ok(n0("the kelp") === 1 && n0("ended after") === 1 && n0("the sponge") === 1, "they're in the next turn, each once", [n0("the kelp"), n0("ended after"), n0("the sponge")]); await sleep(300); ok(ends(A).length === k + 1, "…which is one turn", ends(A).length - k);
  // ---- collected
  ok(/one turn of yours in 1 minute/.test(await call(A, "collect", { minutes: 1 })), "an agent has what isn't urgent collected"); H.chats.o.rate.setEvery(A, 4000); await send(B, "coll-a", "a first wave"); await until(() => n0("a first wave")); await idle(A); k = ends(A).length; const t0 = Date.now();
  await send(B, "coll-a", "a second wave"); await send(B, "coll-a", "a third wave"); await call(A, "watch", { kind: "time", in_minutes: 0, note: "a fourth wave" }); await sleep(800); const list = await call(B, "list_agents");
  ok(ends(A).length === k && !n0("a second wave") && /@coll-a [^\n]*what isn't urgent waits there till 20[^\n]*, and then begins one turn together/.test(list), "what comes then waits, and others see till when", list);
  await turn(A, "what the person writes"); ok(Date.now() - t0 < 3500 && n0("what the person writes") === 1 && n0("a second wave") === 1 && has("what the person writes")[0].includes("a third wave"), "what the person writes goes at once, and takes the messages along", Date.now() - t0);
  k = ends(A).length; await send(B, "coll-a", "a fifth wave"); await sleep(200); const calm = !n0("a fifth wave"), t1 = Date.now(); await send(B, "coll-a", "a storm", "urgent"); ok(await until(() => n0("a storm") === 1, 2000) && Date.now() - t1 < 2000, "an urgent one goes at once", [calm, Date.now() - t1]); await idle(A);
  await until(() => n0("a fourth wave") === 1, 9000); await idle(A); ok(n0("a fourth wave") === 1, "a reminder that was collected comes in its time"); await H.stop(); H = boot("coll"); ok(/in 0\.0\d+ minutes/.test(await call(A, "collect")) && /nothing is collected/.test(await call(A, "collect", { minutes: 0 })), "over a restart it's as it was, until the agent ends it");
  // ---- a very long time
  ok(/^Not changed: minutes is at most 525,600/.test(await call(A, "collect", { minutes: Number.MAX_SAFE_INTEGER })) && /nothing is collected/.test(await call(A, "collect")), "more than a year isn't taken"); await call(A, "collect", { minutes: 50_000 }); await send(B, "coll-a", "a first tide"); await until(() => n0("a first tide")); await idle(A);
  { let looks = 0; const was = H.chats.o.rate.wait; H.chats.o.rate.wait = (...a) => { looks++; return was(...a); }; k = ends(A).length; await send(B, "coll-a", "a second tide"); await sleep(2000); H.chats.o.rate.wait = was; ok(looks < 10 && !n0("a second tide") && ends(A).length === k, "fifty thousand minutes: it waits, and isn't looked at again and again", looks); }
  await H.stop(); { const f = join(home, "coll", "messages", "turns.json"), d = JSON.parse(readFileSync(f, "utf8")); d.data.chats[A].every = 2e11 * 60_000; writeFileSync(f, JSON.stringify(d)); } H = boot("coll"); ok(/@coll-a [^\n]*waits there till 20/.test(await call(B, "list_agents")), "a time in the file that's no date: the host starts, and says who is there", await call(B, "list_agents")); await H.stop();
});

await part("two days off", async () => {
  H = boot("off"); const A = agent("claude", "off-a"), B = agent("claude", "off-b"); await turn(A, "remember quince"); await send(B, "off-a", "an old shell", "low"); await H.stop();
  const real = Date.now; Date.now = () => real() + 48 * 3_600_000; H = boot("off"); await sleep(300); const k = ends(A).length; ok(its(A).queued === 1 && !H.chats.isRunning(A), "a host that was off for two days: one marked low still waits", its(A));
  await turn(A, "good evening"); ok(ends(A).length === k + 1 && has("an old shell").length === 1 && /good evening/.test(has("an old shell")[0]), "…and goes with the next turn", has("an old shell")); Date.now = real; await H.stop();
});

await part("what waking one costs", async () => {
  H = boot("cost"); const A = agent("claude", "cost-a"), B = agent("claude", "cost-b"); await turn(A, "remember plum");
  const said = async () => (await H.tools.call(B, "list_agents", {})).text, before = await said(), use = (context) => H.chats.get(A).append("turn.event", { turn_id: "t-old", agent: "claude", event: { type: "turn_usage", usage: {}, models: [], ...(context ? { context } : {}) } }, true);
  const first = evs(A).findLast((e) => e.params.event?.type === "turn_usage").params.event.context; ok(first?.tokens === 23 && !/costs/.test(before), "a turn's record says how large its conversation is, and a cost under half a cent isn't said", [first, before]);
  use({ tokens: 210_000, model: "claude-opus-5-6" }); const list = await said(); ok(/@cost-a [^\n]*; idle [^\n]*; waking it costs about 4 cents at API prices just to read its 210,000 tokens again, and then what it does/.test(list), "the list of agents says what waking one costs", list);
  const low = await send(B, "cost-a", "a pebble", "low"), r = await send(B, "cost-a", "a stone"); ok(!/costs|cents/.test(low) && r === "Delivered to @cost-a. That begins a turn there: about 4 cents at API prices just to read its 210,000 tokens again, and then what it does.", "…and so does sending, where it wakes it", [low, r]); await idle(A);
  // (the sums by hand, from the price table: 0.20 a million from the cache, 8 written for an hour; over 272,000 tokens OpenAI's long rates)
  const S = new WakeSize(), at = (t, tokens, model) => S.apply({ t, seq: 1, method: "turn.event", params: { turn_id: "a", event: { type: "turn_usage", context: { tokens, model } } } }), H1 = 3_600_000, is = (x, usd, cold) => Math.abs(x.usd - usd) < 1e-9 && x.cold === cold;
  at(0, 210_000, "claude-opus-5-6"); const c = [S.now("claude", H1), S.now("claude", H1 + 1)]; at(0, 300_000, "gpt-6.2-sol"); c.push(S.now("codex", H1 / 2), S.now("codex", H1)); ok(is(c[0], 0.042) && is(c[1], 1.68, true) && is(c[2], 0.06) && is(c[3], 1.5, true), "dear once the provider has let go of it", c);
  at(0, 300_000, "no-such-model"); const none = S.now("claude", 1); S.apply({ t: 2, seq: 2, method: "chat.cleared", params: {} }); ok(none.usd === undefined && wakeWords(none) === "" && S.now("claude", 3) === undefined, "without a price, or once it was cleared, nothing is said", none); await H.stop();
});

await part("past its number of turns a day", async () => {
  H = boot("many", { turns: { paid: () => true, limits: { each: 2, everyMs: 60_000 } } }); const A = agent("claude", "much-a"), B = agent("claude", "much-b");
  for (let i = 0; i < 2; i++) { const k = ends(A).length; await send(B, "much-a", `number ${i}`); await until(() => ends(A).length > k); await idle(A); }
  await sleep(200); const l = evs(A, "chat.notice").map((e) => e.params.text); ok(l.length === 1 && /^This agent has begun 2 turns in 24 hours that you didn't start, and they're paid for one by one\. .* comes together, one turn every 1 minutes\. Nothing is lost, what is urgent still goes at once, and so does what you write\.$/.test(l[0]), "the chat says that what others send comes together from now on", l);
  const k = ends(A).length; await send(B, "much-a", "number 3"); await sleep(400); ok(ends(A).length === k && its(A).queued === 1, "…and so it does", its(A));
  const e = evs(A, "chat.notice")[0].params; ok(e.turns?.limit === 2 && e.turns.conversation === A, "the page is told which number it was, for its two buttons", e);
  const { client } = await pairedClient({ url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw, device: newDevice() }, { kind: "browser", code: H.pairingLink().code }), call = (v, x) => client.call(v, x);
  const was = (await call("messages.list", {})).result.turns, no = [await call("messages.turns", {}), await call("messages.turns", { each: 0 }), await call("messages.turns", { each: "9" }), await call("messages.turns", { day: 9 }), await call("messages.goOn", { conversation: "../x" }), await call("messages.goOn", { conversation: "c".repeat(12) }), await call("messages.goOn", { chat: A }), await call("messages.goOn", { conversation: A, x: 1 })]; await sleep(300);
  ok(was.each === 2 && was.usual.each === 2 && no.every((r) => r.error) && its(A).queued === 1 && !(await call("messages.list", {})).result.turns.goesOn.length, "the person's page sees the numbers; what isn't one, or names no agent rightly, is refused and lets nothing go", [was, no]);
  const on = await call("messages.goOn", { conversation: A }); ok(on.result?.turns.goesOn[0].conversation === A && await until(() => ends(A).length === k + 1, 5000) && its(A).queued === 0, "the person lets it go on: what waited goes at once", [on, its(A)]); await idle(A);
  const C = agent("claude", "much-c"); for (let i = 0; i < 3; i++) { const k = ends(C).length; await send(B, "much-c", `number ${i}`); if (i < 2) await until(() => ends(C).length > k); await idle(C); }
  const c = ends(C).length; await sleep(300); const still = ends(C).length === c && its(C).queued === 1, off = await call("messages.turns", { each: null }); ok(still && off.result?.turns.each === null && await until(() => ends(C).length === c + 1, 5000), "or no number for anybody: what waited for another goes too", [still, off, its(C)]); client.close?.(); await H.stop();
});

// (which turns the numbers count: those that a key pays for, wherever the model is; not one on this computer or the local network)
await part("which open models are paid for by use", async () => {
  H = boot("paid"); const B = agent("claude", "asks"), key = "k-0123456789abcdef", at = `http://127.0.0.1:${server.port}/api/v1`;
  const cases = { openrouter: [{ provider: "openrouter", model: "a/b", name: "a", key: ["sk-or-v1", "0123456789abcdef0123"].join("-") }, true], free: [{ provider: "openrouter", model: "a/b:free", name: "f", key: ["sk-or-v1", "0123456789abcdef0123"].join("-") }, false],
    far: [{ provider: "endpoint", base: "https://models.example.invalid/v1", model: "m", name: "far", key }, true], "far-no-key": [{ provider: "endpoint", base: "https://open.example.invalid/v1", model: "m", name: "open" }, false],
    here: [{ provider: "endpoint", base: at, model: "m", name: "here", key }, false], near: [{ provider: "endpoint", base: "http://192.168.77.77:1/v1", model: "m", name: "near", key }, false] };
  const ids = {}; for (const [name, [m]] of Object.entries(cases)) { const c = ids[name] = H.chats.create("open", name).id; H.chats.set(c, { model: H.models.add(m).id }); H.messages.setAgent(c, { handle: name, tags: ["t"] }); if (name !== "near") await send(B, name, "hello there"); }
  ok(Object.entries(cases).every(([, [m, paid]]) => paidByUse({ base: "", key: "", ...m }) === paid), "told from the model alone", Object.entries(cases).map(([k, [m]]) => [k, paidByUse({ base: "", key: "", ...m })]));
  const keyed = (host) => paidByUse({ provider: "endpoint", model: "m", key, base: baseOf(`https://${host}/v1`) }), own = ["localhost", "localhost.", "model.local", "model.local.", "rack.model.local", "[::1]", "[::ffff:127.0.0.1]", "[::ffff:192.168.1.9]", "[::ffff:10.0.0.9]", "[fd12:3456::1]", "[fc00::1]", "10.1.2.3", "172.16.0.9"],
    others = ["models.example.com", "[2001:db8::1]", "[::ffff:8.8.8.8]", "8.8.8.8", "172.32.0.1", "local", "models.local.example.com", "fd12.example.com", "modellocal", "[fe00::1]", "gpu.corp.example"];
  ok(!own.some(keyed) && others.every(keyed), "an address of one's own network, however it's written, isn't; any other is", [own.filter(keyed), others.filter((h) => !keyed(h))]);
  ok(baseOf("http://[fd12:3456::1]/v1") === null && baseOf("http://model.local./v1") === null && baseOf("http://[::ffff:127.0.0.1]/v1") === null, "(where a key may go in the clear is as it was)");
  ok(Object.keys(cases).every((x) => (H.watches.reminderMinutes(ids[x]) > 1) === cases[x][1]), "the wakes of a day go by the same rule", Object.keys(cases).map((x) => [x, H.watches.reminderMinutes(ids[x])]));
  const kept = () => readState(join(home, "paid", "messages", "turns.json"), TURNS_STATE).chats, sent = Object.keys(cases).filter((x) => x !== "near"); await until(() => sent.every((x) => kept()[ids[x]]), 10_000).catch(() => {});
  ok(sent.every((x) => kept()[ids[x]]?.slices.length === 1 && !!kept()[ids[x]].paid === cases[x][1]), "and so their turns are counted", sent.map((x) => [x, kept()[ids[x]]])); await H.stop();
});

server.stop(true);
done();
