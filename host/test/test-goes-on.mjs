// A turn that a passing fault cut short goes on by itself (chats/goes-on.ts): when, how often, what its agent is told, and
// everything that ends that. Whole hosts, with stand-ins for the agents' programs (host/test/stubs): while $STUB_DOWN is
// there every turn ends as with the provider overloaded.
//   bun host/test/test-goes-on.mjs
// ci: checks.1 order=63 runner=bun
import "../../web/own-home.mjs";
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { stoppedOf, wokenBy } from "../../web/workspace/hostlink/host-chats.ts";
import { againAt, againShort, openEnd, hereEnd } from "../../web/workspace/agent-chat/turn-end.ts";
import { againOf, GOES_ON, planOf } from "../src/chats/goes-on.ts";
import { ACCOUNTS } from "../src/agents/accounts.ts";
import { writeState } from "../src/state-file.ts";
import { startHost } from "../src/main.ts";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done, part } = check("goes-on", { atOnce: 4 });
const home = tempHome(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), STUBS = new URL("./stubs/", import.meta.url).pathname;
for (const x of ["claude", "codex"]) chmodSync(join(STUBS, x), 0o755);
Object.assign(process.env, { STUB_LOG: join(home, "stub.log"), STUB_DOWN: join(home, "down"), STUB_OUT: join(home, "out"), STUB_BEFORE_TAKE: join(home, "deaf"), CODEX_HOME: join(home, "codex"), CLAUDE_CONFIG_DIR: join(home, "claude") });
const start = (dir, goesOn) => startHost({ dir: join(home, dir), name: "Studio", work: join(home, `${dir}-w`), port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {}, watches: { every: { batch: 80, tick: 100 } }, goesOn: { blocked: 50, limit: 100, ...goesOn } });
const down = () => writeFileSync(join(home, "down"), ""), up = () => rmSync(join(home, "down"), { force: true }), open = (g) => writeFileSync(join(home, `gate-${g}`), "");
let n = 0;
const go = "Go on. Your last turn was cut short.";
const agent = (H, handle, kind = "claude") => { const { id } = H.chats.create(kind, `the ${handle} chat`), r = H.messages.setAgent(id, { handle, tags: ["work"] }); if (!r.ok) throw new Error(r.why); return id; };
const send = async (H, from, to, text, more = {}) => (await H.tools.call(from, "send_message", { to, text, ...more })).text;
const person = (H, chat, text) => H.chats.send(chat, { id: `p${++n}`, text });
const log = (H, chat) => H.chats.get(chat).after(0, 100_000);
const ends = (H, chat) => log(H, chat).filter((e) => e.params.event?.type === "turn_finished").map((e) => ({ t: e.t, turn: e.params.turn_id, ...e.params.event }));
const again = (H, chat) => log(H, chat).filter((e) => e.method === "chat.message" && e.params.again).map((e) => e.params);
const row = (H, chat) => H.chats.list().find((c) => c.id === chat);
const ended = (H, chat, k) => until(() => ends(H, chat).length >= k && !H.chats.isRunning(chat), 15_000);
/** What the agents' programs were given, in order. */
const told = () => readFileSync(`${process.env.STUB_LOG}.told`, "utf8").split("\n").slice(0, -1).map((l) => JSON.parse(l).text);
/** A chat whose turn was cut short with this text, the provider down, and is to go on. */
const cut = async (H, handle, text, kind) => { const c = agent(H, handle, kind); down(); person(H, c, text); await ended(H, c, 1); up(); return c; };

// ================= when, and after what
{
  const now = 1e12, p = (kind, k, free = null, r = 0.5) => planOf(kind, k, free, GOES_ON, now, () => r);
  ok(["filter", "full", "credit", "signin", "program", "host", "stopped", "unknown"].every((k) => p(k, 1, now) === null), "nothing goes on by itself after the filter, a full chat, no credit, no sign-in, a Stop, or what isn't known");
  const at = [1, 2, 3, 4, 5].map((k) => p("overloaded", k).at - now);
  ok(at.every((x, i) => !i || x > at[i - 1]) && at[0] === 30_000 && p("network", 5).n === 5 && p("overloaded", 6) === null && p("limit", 6, now) === null, "a wait that grows, and five tries at most", at);
  ok(p("overloaded", 1, null, 0).at !== p("overloaded", 1, null, 1).at, "…not all agents at one moment");
  ok(p("limit", 1) === null && p("limit", 1, now + 3_600_000).at > now + 3_600_000 && p("limit", 1, now - 5).at > now && p("limit", 1, now + 30 * 86_400_000) === null, "a limit: once it's over, if it's known when");
  ok(againOf({ at: "x", n: 1 }) === undefined && againOf({ at: 5, n: 0 }) === undefined && againOf(null) === undefined && againOf({ at: 5, n: 1, x: 1 }).at === 5, "a plan in a log that isn't one is none");
}
await part("an automatic retry that needs a sign-in", async () => {
  for (const how of ["stop", "stop-live", "replace", "restart", "update"]) {
    const boot = () => start("out-" + how, { waits: [250] });
    let H = boot();
    const c = await cut(H, "verse", "write a poem");
    writeFileSync(process.env.STUB_OUT, "");
    await ended(H, c, 2);
    const retry = ends(H, c)[1], before = told().length;
    const stopped = how.startsWith("stop") && H.chats.interrupt(c, retry.turn);
    rmSync(process.env.STUB_OUT);
    if (how === "update") { H.chats.paused = "upgrading"; person(H, c, "instead write a limerick"); }
    if (how !== "replace" && how !== "stop-live") { H.stop(); H = boot(); }
    if (how.startsWith("stop")) {
      H.chats.signedIn("claude");
      await sleep(350);
      ok(stopped && retry.kind === "signin" && !H.chats.isRunning(c) && ends(H, c).length === 2 && told().length === before,
        "Stop ends the retry waiting for sign-in, " + how, ends(H, c));
    } else {
      if (how !== "update") person(H, c, "instead write a limerick");
      await ended(H, c, 3);
      const input = told()[before] ?? "";
      ok(retry.kind === "signin" && input.includes("instead write a limerick") && !input.includes("the person hasn't written since"),
        "the new instruction reaches the first turn after sign-in, " + how, input.slice(-450));
    }
    H.stop();
  }
});
await part("wake-ups paused before sign-in", async () => {
  for (const restart of [false, true]) {
    const boot = () => start("pause-" + restart, { waits: [500] });
    let H = boot();
    const c = await cut(H, "garden", "count red tulips");
    writeFileSync(process.env.STUB_OUT, ""); await ended(H, c, 2); rmSync(process.env.STUB_OUT);
    H.watches.setPaused(true); H.chats.signedIn("claude"); await sleep(350);
    const held = ends(H, c).length === 2 && !H.chats.isRunning(c);
    if (restart) { H.stop(); H = boot(); await sleep(200); }
    const still = ends(H, c).length === 2 && !H.chats.isRunning(c);
    H.watches.setPaused(false); await until(() => ends(H, c).length === 3 && !H.chats.isRunning(c), 4000);
    ok(held && still && ends(H, c)[2]?.outcome === "completed" && told().at(-1).includes("count red tulips"),
      "sign-in respects paused wake-ups until resumed, restart " + restart, [held, still, ends(H, c)]);
    H.stop();
  }
});
await part("a sign-in that fails again, then a pause and a command", async () => {
  for (const times of [1, 2, 3]) for (const restart of [false, true]) {
    const boot = () => start(`twice-out-${times}-${restart}`, { waits: [300] }), task = `count red tulips ${times} ${restart}`;
    let H = boot();
    const c = await cut(H, "tulips", task);
    writeFileSync(process.env.STUB_OUT, ""); await ended(H, c, 2);
    for (let i = 1; i < times; i++) { H.chats.signedIn("claude"); await ended(H, c, 2 + i); }
    rmSync(process.env.STUB_OUT);
    H.watches.setPaused(true);
    const before = told().length, k = ends(H, c).length;
    person(H, c, "/compact"); await ended(H, c, k + 1); await sleep(400);
    const alone = told().slice(before), plan = !!H.chats.goesOnAt(c);
    if (restart) { H.stop(); H = boot(); await sleep(200); }
    const still = told().length === before + 1;
    H.watches.setPaused(false); await until(() => told().length > before + 1 && !H.chats.isRunning(c), 8000); await sleep(400);
    const then = told().slice(before + 1);
    ok(alone.join() === "/compact" && plan && still && then.length === 1 && then[0].includes(task) && ends(H, c).at(-1).outcome === "completed", `the command runs alone, and the work goes on once after the pause: ${times} failed sign-in${times > 1 ? "s" : ""}${restart ? ", restarted" : ""}`, [alone, plan, still, then, ends(H, c)]);
    H.stop();
  }
});
await part("an unanswered request after a turn that can't be tried again", async () => {
  for (const how of ["credit", "limit"]) for (const restart of [false, true]) {
    const boot = () => start(`carried-${how}-${restart}`, { waits: [80] }), one = `count the herons ${how} ${restart}`, two = `count the egrets ${how} ${restart}`;
    let H = boot();
    const c = agent(H, "marsh", "codex"); down(); person(H, c, one); await ended(H, c, 2); up();
    person(H, c, `do:${how} ${two}`); await ended(H, c, 3);
    const end = ends(H, c)[2], before = told().length;
    if (restart) { H.stop(); H = boot(); }
    person(H, c, "count the ducks"); await ended(H, c, 4);
    const input = told()[before] ?? "";
    ok(end.kind === how && !end.again && [one, two, "count the ducks"].every((x) => input.split(x).length === 2), `the next message has it and the one after it, each once: ${how}${restart ? ", restarted" : ""}`, [end, input]);
    H.stop();
  }
});
await part("a wake that waits for a sign-in, wake-ups paused", async () => {
  for (const by of ["sign-in", "command", "person"]) for (const restart of [false, true]) {
    const boot = () => start(`wake-${by}-${restart}`), mine = `the heron ${by} ${restart} came`;
    let H = boot();
    const c = agent(H, "marsh"); person(H, c, "hello"); await ended(H, c, 1);
    writeFileSync(process.env.STUB_OUT, ""); H.watches.wakeSaved(c, `[watch w0000000a, still armed] ${mine}`, "heron"); await ended(H, c, 2); rmSync(process.env.STUB_OUT);
    const before = told().length, now = () => told().slice(before), n = () => now().filter((t) => t.includes(mine)).length;
    H.watches.setPaused(true);
    if (restart) { H.stop(); H = boot(); }
    H.chats.signedIn("claude"); await sleep(300);
    if (by !== "sign-in") { person(H, c, by === "command" ? "/compact" : "count the reeds"); await ended(H, c, 3); await sleep(300); }
    const held = now();
    if (restart && by !== "sign-in") { H.stop(); H = boot(); await sleep(300); }
    const still = n() === 0;
    H.watches.setPaused(false); await until(() => n() && !H.chats.isRunning(c), 8000); await sleep(200);
    ok(held.length === (by === "sign-in" ? 0 : 1) && still && n() === 1, `it starts nothing till they aren't, and comes once then: ${by}${restart ? ", restarted" : ""}`, [held, still, now(), log(H, c).slice(-12).map((e) => e.params)]);
    H.stop();
  }
});
await part("a message sent while a wake finds its agent signed out, wake-ups paused", async () => {
  const hold = process.env.STUB_OUT + ".hold";
  for (const kind of ["claude", "codex"]) for (const by of ["person", "agent"]) for (const restart of [false, true]) {
    const name = `behind-${kind}-${by}-${restart}`, boot = () => start(name), heron = `the heron ${name} came`, reeds = `count the reeds ${name}`;
    let H = boot();
    const c = agent(H, "marsh", kind), friend = agent(H, "friend"); person(H, c, "hello"); await ended(H, c, 1);
    writeFileSync(hold, ""); writeFileSync(process.env.STUB_OUT, "");
    H.watches.wakeSaved(c, `[watch w0000000a, still armed] ${heron}`, "heron"); await until(() => told().some((t) => t.includes(heron)));
    H.watches.setPaused(true); if (by === "person") person(H, c, reeds); else await send(H, friend, "marsh", reeds);
    rmSync(hold); await ended(H, c, 2);
    if (restart) { H.stop(); H = boot(); }
    const before = told().length, n = (x) => told().slice(before).filter((t) => t.includes(x)).length;
    rmSync(process.env.STUB_OUT); H.chats.signedIn(kind); await until(() => n(reeds) && !H.chats.isRunning(c), 5000); await sleep(200);
    const held = [n(reeds), n(heron)];
    H.watches.setPaused(false); await until(() => n(heron) && !H.chats.isRunning(c), 8000); await sleep(200);
    ok(held.join() === "1,0" && n(reeds) === 1 && n(heron) === 1, `it runs at the sign-in, the wake once the pause ends, each once: ${kind}, ${by}${restart ? ", restarted" : ""}`, [held, told().slice(before)]);
    H.stop();
  }
});
await part("a sign-in after a day, wake-ups paused, a message behind the wake", async () => {
  const hold = process.env.STUB_OUT + ".hold", clock = Date.now, hour = 3_600_000;
  // (hours from the wake to the message, and from the wake to the sign-in; what still runs then)
  for (const kind of ["claude", "codex"]) for (const [sent, signed, runs] of [[0, 25, "0,0"], [0, 23, "1,1"], [10, 25, "1,0"]]) {
    const name = `day-${kind}-${sent}-${signed}`, heron = `the heron ${name} came`, reeds = `count the reeds ${name}`;
    const H = start(name), c = agent(H, "marsh", kind); person(H, c, "hello"); await ended(H, c, 1);
    try {
      writeFileSync(hold, ""); writeFileSync(process.env.STUB_OUT, "");
      H.watches.wakeSaved(c, `[watch w0000000a, still armed] ${heron}`, "heron"); await until(() => told().some((t) => t.includes(heron)));
      H.watches.setPaused(true);
      Date.now = () => clock() + sent * hour; person(H, c, reeds);
      rmSync(hold); await ended(H, c, 2);
      const before = told().length, n = (x) => told().slice(before).filter((t) => t.includes(x)).length;
      Date.now = () => clock() + signed * hour; rmSync(process.env.STUB_OUT); H.chats.signedIn(kind);
      await sleep(700); await until(() => !H.chats.isRunning(c)); const held = n(heron);
      H.watches.setPaused(false); await sleep(700); await until(() => !H.chats.isRunning(c));
      const late = log(H, c).filter((e) => e.method === "chat.receipt" && e.params.reason === "late").length;
      ok(`${n(reeds)},${n(heron)}` === runs && !held && late === 2 - n(reeds) - n(heron), `what is over a day old is dropped, the rest runs: ${kind}, sent after ${sent} h, signed in after ${signed} h`, [late, held, told().slice(before)]);
    } finally { Date.now = clock; rmSync(hold, { force: true }); rmSync(process.env.STUB_OUT, { force: true }); H.stop(); }
  }
});
await part("a sign-in after a day", async () => {
  const boot = () => start("day", { waits: [500] });
  let H = boot();
  const c = await cut(H, "lake", "count the swans");
  writeFileSync(process.env.STUB_OUT, ""); await ended(H, c, 2); rmSync(process.env.STUB_OUT);
  const clock = Date.now;
  try {
    Date.now = () => clock() + 86_500_000;
    H.chats.signedIn("claude");
    const late = log(H, c).some((x) => x.method === "chat.receipt" && x.params.reason === "late");
    H.stop(); H = boot();
    person(H, c, "count the frogs"); await ended(H, c, 3);
    const input = told().at(-1);
    ok(late && input.includes("count the frogs") && !input.includes("count the swans"), "a sign-in too late leaves no earlier task to quote", input.slice(-400));
  } finally { Date.now = clock; H.stop(); }
});
await part("an expired timer on the next restart", async () => {
  const boot = () => start("twice", { waits: [500], late: 100 });
  let H = boot();
  const c = await cut(H, "tree", "count the maples");
  H.stop(); await sleep(800); H = boot();
  const expired = await until(() => !H.chats.goesOnAt(c));
  H.stop(); H = boot();
  person(H, c, "count the pines"); await ended(H, c, 2);
  const input = told().at(-1);
  ok(expired && log(H, c).filter((e) => e.params.lapsed === ends(H, c)[0].turn).length === 1 && !input.includes("count the maples") && input.includes("count the pines"), "a second restart cannot revive an expired retry", input.slice(-400));
  H.stop();
});
await part("a fresh message queued while the sign-in wait expires", async () => {
  const boot = () => start("overnight", { waits: [500] });
  let H = boot();
  const c = await cut(H, "overnight", "count the swans");
  writeFileSync(process.env.STUB_OUT, ""); await ended(H, c, 2); rmSync(process.env.STUB_OUT);
  const clock = Date.now;
  try {
    Date.now = () => clock() + 86_200_000;
    H.chats.paused = "upgrading"; person(H, c, "count the frogs"); H.stop();
    Date.now = () => clock() + 86_500_000;
    H = boot(); await ended(H, c, 3);
    const input = told().at(-1);
    ok(input.includes("count the frogs") && !input.includes("count the swans"), "only the fresh message runs after an overnight update", input.slice(-400));
  } finally { Date.now = clock; H.stop(); }
});
await part("nothing waiting after a failed turn that did work", async () => {
  const H = start("worked"), c = agent(H, "garden"), clock = Date.now;
  try {
    person(H, c, "do:step,credit sort the seeds"); await ended(H, c, 1);
    const first = ends(H, c)[0], worked = log(H, c).some((e) => e.params.event?.type === "tool_call_finished");
    Date.now = () => clock() + 2 * 86_400_000;
    person(H, c, "thanks, bye"); await ended(H, c, 2);
    const notices = log(H, c).filter((e) => e.method === "chat.notice" && e.params.lapsed);
    ok(worked && first.kind === "credit" && !first.again && !first.unanswered && ends(H, c)[1].outcome === "completed" && !notices.length,
      "a new message two days after a failed turn with work has no expiry notice", { worked, first, notices });
  } finally { Date.now = clock; H.stop(); }
});
await part("unanswered after all tries", async () => {
  const boot = (dir) => start(dir, { waits: [250] });
  let stopped;
  for (const how of ["stop", "fresh", "agent", "late"]) {
    let H = boot(how);
    const c = agent(H, "chairs", "codex");
    down(); person(H, c, "count orange chairs"); await ended(H, c, 2); up();
    const last = ends(H, c)[1];
    if (how === "stop") H.chats.interrupt(c, last.turn);
    H.stop();
    const clock = Date.now;
    try {
      if (how === "late") Date.now = () => clock() + GOES_ON.late + 1000;
      H = boot(how);
      if (how === "agent") H.chats.send(c, { id: "books", text: "sort the books", from: "friend" });
      else person(H, c, how === "late" ? go : "sort the books");
      await ended(H, c, 3);
      const input = told().at(-1), completed = !last.again && ends(H, c)[2]?.outcome === "completed";
      if (how === "stop") stopped = completed && input.includes("sort the books") && !input.includes("count orange chairs");
      else if (how === "late") ok(completed && !input.includes("count orange chairs") && log(H, c).some((e) => e.params.lapsed === last.turn),
        "a day after the last attempt, even Go on leaves the old request out", input.slice(-450));
      else ok(completed && stopped && /sort the books[\s\S]*still unanswered[\s\S]*> count orange chairs/.test(input) && input.split("count orange chairs").length === 2,
        "after the last attempt the new message comes first and the task follows once unless stopped, " + how, input.slice(-450));
    } finally { Date.now = clock; H.stop(); }
  }
});
await part("a replacement answer can itself fail", async () => {
  const H = start("answers", { waits: [4000] }), c = agent(H, "answer", "codex");
  H.chats.ask(c, [{ text: "Which color?" }]);
  for (const [k, color] of ["purple", "teal"].entries()) {
    H.chats.answer(c, "q1", { id: color, text: "reject before start " + color });
    await ended(H, c, k + 1);
  }
  person(H, c, go); await ended(H, c, 3);
  const input = told().at(-1);
  ok(!input.includes("purple") && input.split("teal").length === 2 && !H.chats.openQuestions(c).length,
    "only the latest answer is given after both failed", input.slice(-400));
  H.stop();
});
await part("two answers sent again", async () => {
  const H = start("resent", { waits: [60000] }), c = agent(H, "resent", "codex");
  H.chats.ask(c, [{ text: "Which color?" }, { text: "Which shape?" }]);
  const answer = (q, id) => H.chats.answer(c, q, { id, text: "reject before start " + id });
  H.chats.paused = "update";
  const sent = [answer("q1", "indigo"), answer("q2", "hexagon")];
  H.chats.paused = null; await ended(H, c, 1);
  sent.push(answer("q2", "hexagon")); await ended(H, c, 2);
  sent.push(answer("q1", "indigo")); await ended(H, c, 3);
  person(H, c, go); await ended(H, c, 4);
  const input = told().at(-1);
  ok(sent.join() === "queued,queued,started,started" && ends(H, c).map(e => e.outcome).join() === "error,error,error,completed"
    && input.match(/indigo|hexagon/g)?.join() === "hexagon,indigo", "each answer once in the order last sent", [sent, ends(H, c).map(e => e.outcome), input.match(/indigo|hexagon/g)]);
  H.stop();
});
await part("an omitted answer is still open", async () => {
  const H = start("omitted", { waits: [30000] }), c = agent(H, "long", "codex");
  H.chats.ask(c, [{ text: "Which color?" }]);
  H.chats.answer(c, "q1", { id: "color", text: "reject before start lavender" }); await ended(H, c, 1);
  for (let i = 0; i < 10; i++) { person(H, c, "reject before start " + i + "x".repeat(61500)); await ended(H, c, i + 2); }
  person(H, c, go); await ended(H, c, 12);
  ok(ends(H, c).at(-1)?.outcome === "completed" && !told().at(-1).includes("lavender") && H.chats.openQuestions(c).length === 1,
    "a continuation that omits the answer leaves its question open", [told().at(-1)?.length, H.chats.openQuestions(c)]);
  H.stop();
});
await part("an overdue retry and a message sent during an update", async () => {
  const boot = () => start("old", { waits: [300], late: 100 });
  let H = boot();
  const c = await cut(H, "old", "catalogue the shells");
  H.chats.paused = "upgrading"; person(H, c, "count the birds"); H.stop();
  await sleep(650);
  H = boot(); await ended(H, c, 2);
  const input = told().at(-1);
  ok(input.includes("count the birds") && !input.includes("catalogue the shells") && !input.includes("go on with that work"),
    "the update queue cannot revive an overdue plan", input.slice(-500));
  H.stop();
});
await part("when the final retry fails for another reason", async () => {
  const boot = () => start("reason", { waits: [150, 150, 150, 150, 800] });
  let H = boot();
  const c = agent(H, "reason", "codex");
  // Fail before accepting any work. On restart a real stand-in takes the next request.
  let attempts = 0;
  H.chats.driver("codex").turn = (_chat, id, _prompt, emit, _account, _make, hands) => {
    emit({ type: "turn_started" }); hands(_prompt);
    emit({ type: "turn_error", kind: ++attempts === 6 ? "credit" : "overloaded", message: "refused" });
    emit({ type: "turn_finished", outcome: "error" });
    return { id, done: Promise.resolve("error"), ended: true };
  };
  person(H, c, "count blue chairs"); await ended(H, c, 6);
  H.stop(); H = boot(); person(H, c, go); await ended(H, c, 7);
  ok(ends(H, c)[5]?.kind === "credit" && ends(H, c)[6]?.outcome === "completed" && told().at(-1).split("count blue chairs").length === 2,
    "Go on carries the task after the fifth failure changes to credit", [ends(H, c)[5], told().at(-1).slice(-250)]);
  H.stop();
});
await part("a file beside a turn with no known reset", async () => {
  const H = start("file"), c = agent(H, "file", "codex");
  H.chats.send(c, { id: "file", text: "do:step,limit outline this", context: { open: [{ address: "studio:~/outline.md", shown: true }] } });
  await ended(H, c, 1); person(H, c, go); await ended(H, c, 2);
  ok(!ends(H, c)[0]?.again && told().at(-1).split("outline.md").length === 2, "manual continuation keeps the file shown with the task", told().at(-1).slice(-350));
  H.stop();
});
await part("the first open-model request after a provider failure", async () => {
  process.env.SB_OPENMODEL_RETRY_MS = "10";
  const { createServer } = await import("node:http");
  const task = "Summarize the walrus report", follow = "and write it in French", requests = [];
  let status, seconds, during;
  const server = createServer(async (req, res) => {
    if (!req.url.endsWith("/chat/completions")) return res.end('{"data":[]}');
    let body = "";
    for await (const chunk of req) body += chunk;
    requests.push(JSON.stringify(JSON.parse(body).messages));
    during?.();
    if (status === 0) return res.destroy();
    if (status !== 200) {
      const message = status === 429 ? "Rate limit exceeded" : status === 402 ? "Insufficient credits" : status === 403 ? "blocked by content filter" : "busy";
      if (seconds) res.setHeader("Retry-After", String(seconds));
      return res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify({ error: { message } }));
    }
    const data = (delta, finish_reason) => "data: " + JSON.stringify({ id: "c1", object: "chat.completion.chunk", model: "m", choices: [{ index: 0, delta, finish_reason }] }) + "\n\n";
    res.writeHead(200, { "Content-Type": "text/event-stream" }).end(data({ role: "assistant", content: "Bien." }, null) + data({}, "stop") + "data: [DONE]\n\n");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const boot = () => startHost({ dir: join(home, "first"), name: "Studio", home, work: join(home, "work"), port: 0, origins: [], site: "https://sagebrush.space/", given: {}, openModels: { openRouterBase: "http://127.0.0.1:" + server.address().port + "/api/v1" }, goesOn: { waits: [600_000] }, log: () => {} });
  let H = boot();
  try {
    const add = (model) => H.models.add({ provider: "openrouter", model, name: model, key: "sk-or-v1-0123456789abcdef0123456789abcdef" }).id;
    const paid = add("x/first"), free = add("x/first:free");
    for (const [code, delay, kind, model = paid] of [
      [429, 0, "limit"], [429, 120, "limit"], [503, 9 * 86_400, "overloaded"],
      [503, 120, "overloaded"], [500, 0, "overloaded"], [529, 0, "overloaded"],
      [429, 120, "overloaded", free], [402, 0, "credit"], [400, 0, "unknown"], [0, 0, "network"],
    ]) for (const restart of [false, true]) for (const stop of [false, true]) {
      const noPlan = kind === "limit" || delay > 7 * 86_400;
      if (stop && !noPlan) continue;
      const label = [code || "network", delay, model === free ? "free" : "paid", restart ? "restart" : "live", stop ? "Stop" : "follow-up"].join(" ");
      const c = H.chats.create("open", label).id; H.chats.set(c, { model });
      status = code; seconds = delay; requests.length = 0;
      person(H, c, task); await ended(H, c, 1);
      const first = ends(H, c)[0], sent = requests[0]?.includes(task);
      const cancelled = stop && H.chats.interrupt(c, first.turn);
      if (restart) { H.stop(); H = boot(); }
      status = 200; requests.length = 0;
      person(H, c, follow); await ended(H, c, 2);
      const input = requests[0] ?? "";
      ok(sent && first.kind === kind && (!noPlan || !first.again && first.unanswered === true) && (!stop || cancelled) && ends(H, c)[1].outcome === "completed" &&
        requests.length === 1 && input.split(follow).length === 2 && input.split(task).length === (stop ? 1 : 2),
        "HTTP first request " + label, { first, sent, cancelled, calls: requests.length, input: input.slice(-360) });
    }
    for (const restart of [false, true]) for (const stop of [false, true]) for (const wakes of [1, 2]) {
      const c = H.chats.create("open", "watch").id; H.chats.set(c, { model: paid });
      status = 429; seconds = 0;
      person(H, c, task); await ended(H, c, 1);
      const first = ends(H, c)[0], cancelled = stop && H.chats.interrupt(c, first.turn);
      if (restart) { H.stop(); H = boot(); }
      status = 200; requests.length = 0;
      for (let i = 1; i <= wakes; i++) {
        if (H.chats.wake(c, { id: "watch" + i, text: "[watch] tide " + i }) !== true) break;
        await ended(H, c, i + 1);
      }
      if (restart) { H.stop(); H = boot(); }
      person(H, c, follow); await ended(H, c, wakes + 2);
      ok(first.kind === "limit" && !first.again && (!stop || cancelled) && requests.length === wakes + 1 &&
        requests.every((input, i) => input.split(task).length === (stop ? 1 : 2) && input.includes(i < wakes ? "[watch] tide " + (i + 1) : follow)),
        "HTTP 429 then " + wakes + " wake(s), restart " + restart + ", Stop " + stop, requests.map((s) => s.slice(-300)));
    }
    // Only Claude treats /compact as a command. Check what an open model
    // actually receives, including when the wake itself is refused.
    for (const between of ["refused wake", "/compact", "agent"]) {
      const c = H.chats.create("open", between).id; H.chats.set(c, { model: paid });
      status = 429; seconds = 0;
      person(H, c, task); await ended(H, c, 1);
      requests.length = 0;
      if (between === "refused wake") H.chats.wake(c, { id: "watch", text: "[watch] tide" });
      else {
        status = 200;
        if (between === "agent") H.chats.send(c, { id: "other", text: "check the tide", from: "friend" });
        else person(H, c, between);
      }
      await ended(H, c, 2);
      const middle = ends(H, c)[1], attempts = requests.length;
      status = 200; person(H, c, follow); await ended(H, c, 3);
      ok((between === "refused wake" ? middle.kind === "limit" : middle.outcome === "completed") &&
        attempts > 0 && requests.length === attempts + 1 && requests.every((input) => input.split(task).length === 2) && requests.at(-1).includes(follow),
        "HTTP 429 then " + between + " then follow-up", requests.map((s) => s.slice(-300)));
    }
    for (const code of [400, 402, 503]) {
      const c = H.chats.create("open", "retry").id; H.chats.set(c, { model: paid });
      status = code; seconds = 0;
      person(H, c, task); await ended(H, c, 1);
      const plan = H.chats.goesOnAt(c);
      status = code === 503 ? 403 : 200; requests.length = 0;
      if (plan) {
        const clock = Date.now;
        try { Date.now = () => plan.at; H.chats.goesOnNow(c); } finally { Date.now = clock; }
      } else person(H, c, go);
      await ended(H, c, 2);
      const retry = ends(H, c)[1];
      H.stop(); H = boot(); status = 200;
      person(H, c, follow); await ended(H, c, 3);
      ok((code === 503 ? plan && retry.kind === "filter" : !plan && retry.outcome === "completed") &&
        // (what the filter refused isn't sent again: the next request says that something is missing)
        requests.length === 2 && requests.map((input) => input.split(task).length - 1).join() === (code === 503 ? "1,0" : "1,1") && requests[1].includes(follow) && requests[1].includes("filter refused what was written here") === (code === 503),
        code === 503 ? "HTTP request after the filter refused an automatic retry" : "HTTP request after Go on for " + code,
        { retry, inputs: requests.map((s) => s.slice(-300)) });
    }
    H.chats.o.works = () => true; // The synthetic peer stays linked through the deadline.
    for (const how of ["dismissed", "expired"]) {
      const c = H.chats.create("open", how).id; H.chats.set(c, { model: paid });
      status = 429; seconds = 0; requests.length = 0;
      const clock = Date.now;
      if (how === "dismissed") {
        H.chats.ask(c, [{ text: "Which report?" }]);
        H.chats.answer(c, "q1", { id: "report", text: task });
      } else H.chats.send(c, { id: "ap-report", text: task, from: "friend@elsewhere", away: { host: "elsewhere", until: clock() + 60_000 } });
      await ended(H, c, 1);
      if (how === "dismissed") H.chats.dismiss(c, "q1");
      const sent = requests[0]?.includes(task);
      status = 200; requests.length = 0;
      try {
        Date.now = () => clock() + 120_000;
        H.chats.wake(c, { id: "watch", text: "[watch] tide" }); await ended(H, c, 2);
      } finally { Date.now = clock; }
      ok(sent && requests.length === 1 && !requests[0].includes(task), "HTTP wake leaves out a request that was " + how, { sent, input: requests[0]?.slice(-300) });
    }
    // Another agent writes while the retry is asked, and that fails too: its message waits again, the retry was a turn all the same.
    for (const code of [402, 429]) {
      const c = H.chats.create("open", "beside").id; H.chats.set(c, { model: paid });
      status = 503; seconds = 120;
      person(H, c, task); await ended(H, c, 1);
      const plan = H.chats.goesOnAt(c), clock = Date.now;
      status = code; seconds = 0; requests.length = 0;
      during = () => { during = null; H.chats.send(c, { id: "beside", text: "check the tide", from: "friend" }); };
      try { Date.now = () => plan.at; H.chats.goesOnNow(c); } finally { Date.now = clock; }
      await ended(H, c, 3);
      const retry = ends(H, c)[1].turn, last = requests.at(-1) ?? "";
      ok(log(H, c).some((e) => e.method === "turn.event" && e.params.continues === retry) && last.includes("check the tide") && last.split(task).length === 2,
        "HTTP " + code + " on a retry that another agent's message came into: the next request has the first one once", requests.map((x) => x.slice(-600)));
    }
    // Lose the last log write all the way through shutdown. The session is
    // now the only place the next turn can find the original request.
    const c = H.chats.create("open", "unwritten").id; H.chats.set(c, { model: paid });
    const l = H.chats.get(c), append = l.append;
    let failed = false;
    l.append = (m, p, ...rest) => {
      if (p.event?.type === "turn_finished") { failed = true; throw new Error("disk full"); }
      return append.call(l, m, p, ...rest);
    };
    status = 429; seconds = 120;
    person(H, c, task); await until(() => failed && !H.chats.isRunning(c), 15_000);
    H.stop();
    const saved = readFileSync(join(home, "first", "chats", c, "agent", "openmodel-session.json"), "utf8");
    H = boot(); status = 200; requests.length = 0;
    // (the host may give the first request again by itself before the follow-up: what counts is what the model has with that)
    person(H, c, follow); await until(() => requests.some((x) => x.includes(follow)), 15_000);
    const input = requests.find((x) => x.includes(follow)) ?? "";
    ok(failed && saved.includes(task) && input.split(task).length === 2 && input.includes(follow),
      "a failed write of the turn end leaves the first request in the session and the next HTTP request", input.slice(-350));
  } finally { H.stop(); server.close(); }
});
await part("the provider's copy of an unanswered request", async () => {
  const { Chats } = await import("../src/chats/chats.ts"), resume = Chats.prototype.resume;
  Chats.prototype.resume = function () { this.o.works = () => true; return resume.call(this); };
  const requests = [];
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(req) {
    if (!req.url.endsWith("/chat/completions")) return Response.json({ data: [] });
    requests.push(JSON.stringify((await req.json()).messages));
    return Response.json({ error: { message: "busy" } }, { status: 503, headers: { "Retry-After": "120" } });
  } });
  const boot = () => startHost({ dir: join(home, "history"), name: "Studio", home, work: join(home, "work"), port: 0, origins: [], site: "https://sagebrush.space/", given: {}, openModels: { openRouterBase: "http://127.0.0.1:" + server.port + "/api/v1" }, log: () => {} });
  let H = boot();
  try {
    const model = H.models.add({ provider: "openrouter", model: "x/busy", name: "Busy", key: "sk-or-v1-0123456789abcdef0123456789abcdef" });
    for (const how of ["automatic", "overdue"]) {
      const c = H.chats.create("open", how).id; H.chats.set(c, { model: model.id });
      person(H, c, "orange"); await ended(H, c, 1);
      if (how === "automatic") {
        H.chats.ask(c, [{ text: "Which fruit?" }]);
        H.chats.answer(c, "q1", { id: "fruit", text: "watermelon" }); await ended(H, c, 2);
        H.chats.dismiss(c, "q1");
      }
      const clock = Date.now, at = H.chats.goesOnAt(c).at;
      try {
        Date.now = () => at + (how === "overdue" ? GOES_ON.late + 1 : 0);
        if (how === "automatic") H.chats.goesOnNow(c);
        else person(H, c, "peach");
      } finally { Date.now = clock; }
      await ended(H, c, how === "automatic" ? 3 : 2);
      const input = requests.at(-1) ?? "";
      ok(how === "automatic" ? !input.includes("watermelon") && input.split("orange").length === 2 : !input.includes("orange") && input.includes("peach"),
        "only current instructions reach the HTTP request, " + how, input.slice(-450));
    }
    for (const how of ["expired", "dismissed", "replaced"]) {
      const c = H.chats.create("open", how).id; H.chats.set(c, { model: model.id });
      if (how === "expired") H.chats.send(c, { id: "ap-fruit", text: "watermelon", from: "friend@elsewhere", away: { host: "elsewhere", until: Date.now() + 1000 } });
      else {
        H.chats.ask(c, [{ text: "Which fruit?" }]);
        H.chats.answer(c, "q1", { id: "fruit", text: "watermelon" });
      }
      await ended(H, c, 1);
      const first = requests.at(-1)?.includes("watermelon");
      if (how === "expired") { H.stop(); await sleep(1100); H = boot(); }
      if (how === "dismissed") H.chats.dismiss(c, "q1");
      if (how === "replaced") H.chats.answer(c, "q1", { id: "other", text: "orange" });
      else person(H, c, "orange");
      await ended(H, c, 2);
      const input = requests.at(-1) ?? "";
      ok(first && input.includes("orange") && !input.includes("watermelon"), "the HTTP history leaves out work that was " + how, input.slice(-500));
    }
  } finally { H.stop(); server.stop(true); }
});
await part("limits on provider waits", async () => {
  ok(["overloaded", "network"].every((k) => !planOf(k, 1, Date.now() + 8 * 86_400_000)), "an excessive provider wait leaves the decision to the person");
});
await part("the credit codes", async () => {
  for (const code of ["credit", "credit_busy"]) {
    const words = "OpenRouter says: This request requires more credits, or fewer max_tokens.";
    ok(openEnd(code, words) === "credit" && hereEnd(code, words) === "credit", "credit reason kept for " + code);
  }
});
await part("a forwarded message expires before its retry", async () => {
  // Keep the peer linked from the instant each host starts, including queue recovery.
  const { Chats } = await import("../src/chats/chats.ts"), resume = Chats.prototype.resume;
  Chats.prototype.resume = function () { this.o.works = () => true; return resume.call(this); };
  // Even with the 20% variation the retry waits at least seven seconds.
  const boot = () => start("away", { waits: [7000 / 0.8] });
  let H = boot();
  const c = agent(H, "away"), id = "ap-timed";
  H.chats.paused = "upgrading";
  H.chats.send(c, { id, text: "read the blue envelope", from: "friend@elsewhere", away: { host: "elsewhere", until: Date.now() + 6000 } });
  H.stop(); down(); H = boot(); await ended(H, c, 1); H.stop(); up();
  if (!ends(H, c).length) throw new Error(JSON.stringify(log(H, c).map(e => e.params)));
  const before = told().length;
  H = boot();
  await until(() => !H.chats.goesOnAt(c) && !H.chats.isRunning(c), 16000);
  const receipt = log(H, c).filter((e) => e.method === "chat.receipt" && e.params.id === id).at(-1)?.params;
  ok(ends(H, c)[0]?.again && receipt?.reason === "late" && told().length === before, "a retry after two restarts drops expired work before dispatch", [ends(H, c), receipt]);
  H.stop(); H = boot();
  ok(!H.chats.goesOnAt(c), "a start after the last message expired finds no retry", H.chats.goesOnAt(c));
  H.stop();
});
await part("a retry with another host's message in it", async () => {
  const H = start("far-again", { waits: [1500] }); H.chats.o.works = () => true;
  const both = [["far-stays", "sort the amber jars"], ["far-left", "sort the violet jars"]].map(([name, text]) => ({ c: agent(H, name), name, text }));
  down(); for (const x of both) H.chats.send(x.c, { id: `ap-${x.name}`, text: x.text, from: "friend@elsewhere", group: "work", away: { host: "elsewhere", until: Date.now() + 600_000 } });
  await Promise.all(both.map((x) => ended(H, x.c, 1))); up();
  // (it's for the group: one of the two leaves that before the retry)
  const left = H.messages.setAgent(both[1].c, { tags: ["other"] }).ok, before = told().length;
  await ended(H, both[0].c, 2); await until(() => !H.chats.goesOnAt(both[1].c) && !H.chats.isRunning(both[1].c), 5000);
  const now = told().slice(before), n = (x) => now.filter((t) => t.includes(x.text)).length;
  ok(ends(H, both[0].c)[0]?.again && ends(H, both[0].c)[1]?.outcome === "completed" && n(both[0]) === 1, "a turn cut short that another host's agent had asked for in a group: it goes on, with that message in it, once", [ends(H, both[0].c), now]);
  ok(left && n(both[1]) === 0, "…but not for one that has left the group by then", [left, now]);
  H.stop();
});
await part("a new message carries a task", async () => {
  const H = start("carrier", { waits: [5000] }), a = agent(H, "friend");
  const c = await cut(H, "carrier", "do:gate-carrier,overloaded carry this", "codex");
  await send(H, a, "carrier", "check the path");
  const running = await until(() => H.chats.isRunning(c) && told().at(-1).includes("check the path"), 4000);
  const cancelled = H.chats.interrupt(c, ends(H, c)[0].turn);
  const steered = await until(() => readFileSync(process.env.STUB_LOG, "utf8").includes("the person has now pressed Stop"), 1200);
  open("carrier"); await ended(H, c, 2);
  person(H, c, go); await ended(H, c, 3);
  const input = told().at(-1);
  ok(running && cancelled && steered && ends(H, c)[1]?.again && input.includes("check the path") && !input.includes("carry this"),
    "Stop corrects the running agent and leaves only the new task for a retry", [cancelled, steered, input.slice(-280)]);
  H.stop();
});
await part("signing in during a retry", async () => {
  for (const how of ["manual", "automatic", "restart"]) {
    const restart = how === "restart";
    const boot = () => start("signin-" + how, { waits: [650, 650, 650] });
    let H = boot();
    const task = "count green chairs " + restart, c = await cut(H, "chairs", task);
    writeFileSync(process.env.STUB_OUT, "");
    if (how === "manual") person(H, c, go);
    await ended(H, c, 2);
    if (restart) { H.stop(); H = boot(); }
    rmSync(process.env.STUB_OUT);
    if (how === "automatic") down();
    H.chats.signedIn("claude"); await ended(H, c, 3);
    if (how === "automatic") { up(); await ended(H, c, 4); }
    const e = ends(H, c);
    ok(e[1]?.kind === "signin" && e.at(-1)?.outcome === "completed" && told().at(-1).split(task).length === 2,
      "the task survives sign-in, " + how, [e, told().at(-1)]);
    H.stop();
  }
});
await part("after the fifth try", async () => {
  const boot = () => start("fifth", { waits: [120, 120, 120, 120, 120] });
  let H = boot();
  const c = agent(H, "fifth", "codex");
  down(); person(H, c, "count orange chairs"); await ended(H, c, 6); up(); H.stop();
  H = boot(); person(H, c, go); await ended(H, c, 7);
  ok(!ends(H, c)[5]?.again && ends(H, c)[6]?.outcome === "completed" && told().at(-1).split("count orange chairs").length === 2, "manual continuation after exhaustion still carries the request once", told().at(-1));
  H.stop();
});
await part("the answer on another try", async () => {
  const H = start("questions", { waits: [800] });
  for (const how of ["dismiss", "manual", "replace", "auto"]) {
    const c = agent(H, how, "codex");
    H.chats.ask(c, [{ text: "Which color?" }]);
    H.chats.answer(c, "q1", { id: "color", text: "reject before start purple" }); await ended(H, c, 1);
    const reopened = H.chats.openQuestions(c).length === 1, before = told().length;
    if (how === "dismiss") H.chats.dismiss(c, "q1");
    if (how === "manual") person(H, c, go);
    if (how === "replace") H.chats.answer(c, "q1", { id: "better", text: "teal" });
    await until(() => !H.chats.goesOnAt(c) && !H.chats.isRunning(c), 4000);
    const given = told().slice(before).join(" ");
    ok(reopened && !H.chats.openQuestions(c).length && (how === "dismiss" || how === "replace" ? !given.includes("purple") : given.split("purple").length === 2)
      && (how !== "replace" || given.includes("teal")), "only the answer still wanted closes the question on delivery, " + how, [reopened, H.chats.openQuestions(c), given.slice(-250)]);
  }
  H.stop();
});
await part("recoverable after progress", async () => {
  const H = start("stuck", { waits: [5000] }), c = agent(H, "steps", "codex"), d = agent(H, "shorten", "codex");
  for (const [i, action] of ["filter", "filter", "step,overloaded"].entries()) { person(H, c, "do:" + action); await ended(H, c, i + 1); }
  ok(ends(H, c)[2]?.again?.n === 1, "a completed step clears the earlier refusals before planning", ends(H, c));
  ok(!row(H, c).stopped?.twice, "a completed step clears the repeated refusal mark");
  const stream = agent(H, "stream");
  for (const [i, action] of ["filter", "filter", "say-20,overloaded"].entries()) { person(H, stream, "do:" + action); await ended(H, stream, i + 1); }
  const progressed = row(H, stream).stopped;
  ok(progressed?.again && !progressed.stuck && !progressed.twice, "a streamed answer clears both refusal marks before planning", progressed);
  const switched = agent(H, "switched", "codex");
  for (const k of [1, 2]) { person(H, switched, "do:filter"); await ended(H, switched, k); }
  H.chats.set(switched, { agent: "claude" });
  person(H, switched, "do:network"); await ended(H, switched, 3);
  const end = row(H, switched).stopped;
  ok(end?.kind === "network" && end.again && !end.twice && !end.stuck, "a new program starts without the previous filter history", end);
  person(H, d, "do:compact"); await ended(H, d, 1);
  ok(row(H, d).stopped?.stuck && !row(H, d).stopped.twice, "one refused compaction is stuck but happened only once", row(H, d).stopped);
  H.stop();
});
for (const listed of [true, false]) await part("a reset known before restart, " + (listed ? "listed" : "default"), async () => {
  if (listed) {
    const dir = join(home, "reset");
    mkdirSync(dir, { recursive: true });
    writeState(join(dir, "accounts.json"), ACCOUNTS, { accounts: [{ id: "garden", agent: "claude" }] });
  }
  let H = start("reset");
  const c = agent(H, "reset"), a = agent(H, "source");
  person(H, c, "limit known"); await ended(H, c, 1); const free = H.chats.o.freeAt(H.chats.get(c).meta);
  H.stop(); H = start("reset");
  writeFileSync(process.env.STUB_DOWN + ".limit", "");
  await send(H, a, "reset", "a second note"); await ended(H, c, 2);
  const e = ends(H, c);
  ok(free > Date.now() && e[1]?.again?.n === 1 && e[1].again.at >= free, "an unchanged limit keeps its known reset, " + (listed ? "listed" : "default"), e);
  H.stop();
});
await part("guidance read during retry", async () => {
  const H = start("steer", { waits: [900, 4000] });
  const c = await cut(H, "steer", "do:gate-guide,step,say-50,overloaded count the trees", "codex");
  await until(() => H.chats.isRunning(c) && again(H, c).length && told().at(-1).includes("count the trees"), 5000);
  await sleep(150);
  H.chats.send(c, { id: "roses", text: "also the roses", steer: true });
  await sleep(150); open("guide"); await ended(H, c, 2);
  const receipts = log(H, c).filter((e) => e.method === "chat.receipt" && e.params.id === "roses").map((x) => x.params.state);
  ok(receipts.includes("read") && ends(H, c)[1]?.again?.n === 1, "read guidance starts the count over", [receipts, ends(H, c)]);
  H.stop();
});
await part("Retry-After on a turn that will continue", async () => {
  process.env.SB_OPENMODEL_RETRY_MS = "10"; // Short in-turn waits for a response without Retry-After.
  let status = 503, at = 0, seconds = 120;
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(req) {
    if (!req.url.endsWith("/chat/completions")) return Response.json({ data: [] });
    at = Date.now();
    return Response.json({ error: { message: status === 503 ? "busy" : "Rate limit exceeded" } }, { status, headers: seconds ? { "Retry-After": String(seconds) } : {} });
  } });
  const H = startHost({ dir: join(home, "http"), name: "Studio", home, work: join(home, "work"), port: 0, origins: [], site: "https://sagebrush.space/", given: {}, openModels: { openRouterBase: "http://127.0.0.1:" + server.port + "/api/v1" }, log: () => {} });
  try {
    for (status of [503, 429]) {
      at = 0;
      const model = H.models.add({ provider: "openrouter", model: status === 503 ? "x/busy" : "x/busy:free", name: "Busy " + status, key: "sk-or-v1-0123456789abcdef0123456789abcdef" });
      const c = H.chats.create("open", "busy").id; H.chats.set(c, { model: model.id });
      person(H, c, "hello"); await ended(H, c, 1);
      ok(at && H.chats.goesOnAt(c)?.at >= at + 120000, "HTTP " + status + " keeps the requested delay across turns", [at, ends(H, c)]);
    }
    status = 503;
    for (const later of [120, 0]) {
      seconds = 600;
      const model = H.models.add({ provider: "openrouter", model: "x/again" + later, name: "Again " + later, key: "sk-or-v1-0123456789abcdef0123456789abcdef" });
      const c = H.chats.create("open", "later").id; H.chats.set(c, { model: model.id });
      person(H, c, "first"); await ended(H, c, 1);
      const deadline = H.chats.goesOnAt(c)?.at;
      seconds = later;
      person(H, c, "second"); await ended(H, c, 2);
      ok(ends(H, c).length === 2 && deadline && H.chats.goesOnAt(c)?.at >= deadline, "a later 503 cannot shorten Retry-After, second wait " + later, ends(H, c));
    }
  } finally { H.stop(); server.stop(true); }
});
// Compare the driver's input against the outstanding instructions, independently
// of the retry log. Move only this process's clock to each scheduled deadline.
await part("orders of retries, sign-ins, messages, Stops and restarts", async () => {
  const { Chats } = await import("../src/chats/chats.ts");
  const { notSignedIn } = await import("../src/agents/turn.ts");
  const clock = Date.now;
  let now = clock();
  Date.now = () => now;
  const errors = [];
  for (let seed = 1; seed <= 120; seed++) {
    let r = Math.imul(seed, 2654435761), C, chat, active;
    const pick = (n) => Math.floor(n * ((r = (Math.imul(r, 1664525) + 1013904223) >>> 0) / 2 ** 32));
    const dir = join(home, "order-" + seed), steps = [], pending = [];
    const boot = () => {
      C = new Chats({
        dir, alone: true, log: () => {}, onEvent: () => {}, account: () => ({ id: "default" }),
        claude: { cwd: home, bin: () => { throw new Error("no program here"); }, privateDir: home, mcp: () => "{}", system: "" },
        codex: { cwd: home, bin: () => { throw new Error("no program here"); }, overrides: [] },
        goesOn: { waits: [30000, 60000] },
      });
      C.driver("codex").turn = (_chat, id, prompt, emit, _account, _make, hands) => {
        let finish;
        const turn = { id, done: new Promise((f) => { finish = f; }), ended: false, canSteer: () => false };
        emit({ type: "turn_started" });
        const input = hands(prompt) ?? prompt;
        active = { input, end(how) {
          if (how === "signin") emit(notSignedIn("codex", "default"));
          if (how === "busy") emit({ type: "turn_error", kind: "overloaded", message: "busy" });
          const outcome = how === "ok" ? "completed" : "error";
          turn.ended = true; emit({ type: "turn_finished", outcome }); finish(outcome);
        } };
        return turn;
      };
      chat ??= C.create("codex", "garden").id;
      C.resume();
    };
    try {
      boot();
      let waiting = false;
      for (let i = 0; i < 9; i++) {
        if (i && pick(2)) { steps.push("restart"); C.stopAll(); boot(); }
        const plan = C.goesOnAt(chat);
        if (waiting) { steps.push("sign in"); C.signedIn("codex"); }
        else {
          const choice = plan ? pick(4) : 1;
          if (plan && choice === 0) {
            steps.push("stop");
            if (!C.interrupt(chat, plan.turn)) throw new Error("couldn't cancel");
            pending.length = 0;
          }
          const agent = choice === 2;
          if (plan && choice === 3) { steps.push("timer"); now = plan.at; C.goesOnNow(chat); }
          else if (pending.length && choice === 1) { steps.push("Go on"); C.send(chat, { id: "go" + i, text: go }); }
          else {
            const text = "flower-" + i;
            steps.push(agent ? "agent" : "person"); pending.push(text);
            C.send(chat, { id: "m" + i, text, ...(agent ? { from: "friend" } : {}) });
          }
        }
        if (!active) throw new Error("no turn");
        const got = active.input.match(/flower-\d+/g) ?? [];
        if (got.join() !== pending.join()) throw new Error("expected " + pending + ", got " + got);
        const how = i === 8 ? "ok" : pick(4) ? "busy" : "signin";
        steps.push(how); active.end(how); active = null; waiting = how === "signin";
        await new Promise((resolve) => setImmediate(resolve));
      }
    } catch (e) { errors.push([seed, steps, String(e)]); }
    finally { C?.stopAll(); }
  }
  Date.now = clock;
  ok(!errors.length, "120 seeded orders give every outstanding request once and no cancelled request", errors.slice(0, 2));
});
await part("the tries, and what the agent is told", async () => {
  const H = start("a", { waits: [250, 300, 350], look: 60 }), boss = agent(H, "boss");
  for (const kind of ["claude", "codex"]) {
    const at = existsSync(`${process.env.STUB_LOG}.told`) ? told().length : 0;
    const c = agent(H, `${kind}-a`, kind); await send(H, boss, `${kind}-a`, "do:step,overloaded the parser"); await ended(H, c, 4); await sleep(900);
    const e = ends(H, c), a = again(H, c);
    ok(e.length === 4 && e.slice(0, 3).every((x, i) => x.again?.n === i + 1 && x.again.at > x.t) && !e[3].again && a.length === 3 && a.every((m, i) => m.again === e[i].turn), `${kind}: tried again three times, then no more`, e);
    ok(a.every((m, i) => log(H, c).find((x) => x.params.id === m.id).t >= e[i].again.at), "…each at its time, not before");
    ok(/^\[From this host \(Sagebrush\): your last turn was cut short at 20[\d: -]+ UTC: the provider was overloaded\. Sagebrush has you go on with it now \(try 1 of 3\)/.test(a[0].text) && /Its commands may have run, wholly or in part: look/.test(a[0].text) && /\n> [\w ]+: make \(done\)/.test(a[0].text), "…told that it was cut short, why, and which steps had run", a[0].text.slice(400));
    const tries = told().slice(at).filter((x) => x.includes("Sagebrush has you go on with it now"));
    ok(/The agent @boss had written \(from another agent, not the person\):\n> do:step,overloaded the parser/.test(tries[0]) && tries[2].split("> do:step,overloaded the parser").length === 2 && !tries[2].includes("> [From this host") && tries[2].split("make (done)").length === 4, "…and what it had been given, once, however often it's tried; the steps of every try", tries[2]);
  }
  const no = agent(H, "none-a"), nx = agent(H, "none-b", "codex");
  for (const x of ["filter", "full", "credit", "odd", "die", "limit"]) for (const c of [no, nx]) { const k = ends(H, c).length; person(H, c, `do:step,${x} it`); await ended(H, c, k + 1); }
  await sleep(700);
  ok([no, nx].every((c) => ends(H, c).length === 6 && ends(H, c).every((e) => !e.again) && !again(H, c).length), "any other end isn't tried again (a limit whose end nobody said, neither)", ends(H, nx));
  const c = await cut(H, "mends", "hello there"), t = ends(H, c)[0]; ok(t.again && row(H, c).stopped?.again === t.again.at, "its row shows the time until then", [row(H, c), t]);
  await ended(H, c, 2); await sleep(600);
  ok(ends(H, c).length === 2 && ends(H, c)[1].outcome === "completed" && !row(H, c).stopped && /The person had written:\n> hello there/.test(told().at(-1)), "the provider is back: it goes on, once, and that's all", ends(H, c));
  // (what was open beside the chat as they wrote goes with the words: the program that reads them may never have had it)
  {
    const d = agent(H, "beside"); down();
    H.chats.send(d, { id: `p${++n}`, text: "fix this file", context: { open: [{ address: "studio:~/plan.md", shown: true }] } }); await ended(H, d, 1); up();

    await ended(H, d, 2); const g = told().findLast((m) => m.includes("fix this file"));
    ok(g.split("plan.md").length === 2 && g.includes(`fix this file\n> \n> [Sagebrush: shown beside this chat: "studio:~/plan.md".]`), `goes on by itself: with the file that was shown beside the message`, g.slice(-250));
  }
  // (…also with a command between: that isn't the turn it's kept for)
  { const d = agent(H, "beside-command"); down(); H.chats.send(d, { id: `p${++n}`, text: "fix the last file", context: { open: [{ address: "studio:~/last.md", shown: true }] } }); await ended(H, d, 1); person(H, d, "/compact"); up();
    await until(() => told().some((m) => /try 1 of/.test(m) && m.includes("fix the last file")), 15_000); await ended(H, d, 3); const g = told().findLast((m) => m.includes("fix the last file"));
    ok(/try 1 of/.test(g) && g.split("last.md").length === 2 && ends(H, d).length === 3, "…also with a command before it goes on", [ends(H, d).length, g.slice(-250)]); }
  // (…also where the host starts again before it goes on; and once a turn has ended well nothing of it is kept)
  { let R = start("r", { waits: [1500] }); const d = agent(R, "beside-restart"), kept = () => { try { return readFileSync(join(home, "r", "chats", d, "waiting.json"), "utf8"); } catch { return ""; } };
    down(); R.chats.send(d, { id: `p${++n}`, text: "fix that file", context: { open: [{ address: "studio:~/after.md", shown: true }] } }); await ended(R, d, 1); up();
    R.stop(); R = start("r", { waits: [1500] }); await ended(R, d, 2); const g = told().findLast((m) => m.includes("fix that file"));
    ok(/try 1 of/.test(g) && g.split("after.md").length === 2, "…also after the host has started again", g.slice(-250));
    // The stand-in echoes everything the agent got. Its own reply is part of the conversation.
    const events = log(R, d), echo = (e) => e.params.event?.type === "text_delta";
    ok(events.filter(echo).some((e) => e.params.event.text.includes("after.md")) && !JSON.stringify(events.filter((e) => !echo(e))).includes("after.md"), "only the stand-in's reply names the file in the log", events.filter((e) => JSON.stringify(e).includes("after.md")).map((e) => e.params.event?.type ?? e.method));
    ok(await until(() => !kept().includes("after.md"), 3000), "…and once a turn has ended well, what was open isn't kept", kept()); R.stop(); }
  // (a turn ends well: the count begins anew)
  down(); person(H, c, "and more"); await until(() => ends(H, c).length === 3, 5000); up(); ok(ends(H, c)[2].again?.n === 1, "what's cut short after that counts from one"); await ended(H, c, 4);
  H.stop();
});
await part("what ends it", async () => {
  const H = start("b", { waits: [1500, 1500, 1500] }), boss = agent(H, "boss"), all = {};
  const fast = agent(H, "fast", "codex");
  person(H, fast, "reject before start count the violets"); await ended(H, fast, 1);
  ok(ends(H, fast)[0]?.again, "Codex did not accept the request but a retry is planned", ends(H, fast));
  person(H, fast, "Go on. Your last turn was cut short."); await ended(H, fast, 2);
  const input = told().at(-1);
  ok(input.includes("> reject before start count the violets") && input.includes("Go on. Your last turn") && !H.chats.goesOnAt(fast), "Go on now includes the task even if turn/start failed", input);
  // A Stop stands until the next request reaches the agent. What if that request itself needs a retry?
  for (const manual of [true, false]) {
    const chat = await cut(H, manual ? "sooner" : "later", "sort the marbles", "codex");
    H.chats.interrupt(chat, ends(H, chat)[0].turn);
    person(H, chat, "reject before start count the tulips"); await ended(H, chat, 2);
    const planned = !!H.chats.goesOnAt(chat);
    if (manual) person(H, chat, "Go on. Your last turn was cut short.");
    await ended(H, chat, 3);
    const given = told().at(-1);
    ok(planned && ends(H, chat)[2]?.outcome === "completed" && given.includes("the person stopped an earlier turn")
      && given.split("> reject before start count the tulips").length === 2 && !given.includes("sort the marbles"),
      `${manual ? "Go on now" : "automatic retry"} passes on the new task once, separate from the earlier Stop`, given);
  }
  const wipe = agent(H, "wipe"); down();
  H.chats.send(wipe, { id: `p${++n}`, text: "read the chart", context: { open: [{ address: "studio:~/chart.md", shown: true }] } });
  await ended(H, wipe, 1); up();
  const context = () => JSON.stringify(H.chats.get(wipe).waits ?? null).includes("chart.md");
  const had = context(); await H.chats.clear(wipe);
  ok(had && !context(), "clearing an idle chat removes pending file context");
  all.words = await cut(H, "words", "sort the shelf"); person(H, all.words, "good morning"); await ended(H, all.words, 2); let t = told().at(-1);
  ok(/^\[From this host, not the person's words: your last turn was cut short at .* UTC: the provider was overloaded\. The message below came before you could go on with it\. Its commands may have run.*unless the person's message here says otherwise\.\][\s\S]*> sort the shelf[\s\S]*\n\ngood morning/.test(t), "the person writes first: their message goes at once, and says before it what was cut short", t);
  all.other = await cut(H, "other", "sort the desk"); await send(H, boss, "other", "and mine"); await ended(H, all.other, 2); t = told().at(-1);
  ok(/your last turn was cut short/.test(t) && /Then go on with that work too\.\]/.test(t), "…another agent's too, which changes nothing of it", t);
  const k = agent(H, "counts"); down(); person(H, k, "one"); await ended(H, k, 2); // the host tried once
  await send(H, boss, "counts", "two"); await ended(H, k, 3); person(H, k, "three"); await ended(H, k, 4); up();
  ok(ends(H, k).map((e) => e.again?.n).join() === "1,2,2,1", "only the host's try advances the count, and the person starts it over", ends(H, k)); H.chats.interrupt(k);
  all.stop = agent(H, "stop"); down(); await send(H, boss, "stop", "sort the attic"); await ended(H, all.stop, 1); up();
  ok(H.chats.interrupt(all.stop, ends(H, all.stop)[0].turn) && !row(H, all.stop).stopped, "the person's Don't go on");
  all.any = await cut(H, "any", "sort the yard"); ok(H.chats.interrupt(all.any) && !H.chats.goesOnAt(all.any), "…a Stop that names no turn, the same");
  all.clear = await cut(H, "clear", "sort the cellar"); await H.chats.clear(all.clear); ok(!H.chats.goesOnAt(all.clear), "a cleared chat");
  await sleep(2200);
  ok(Object.values(all).every((c) => !again(H, c).length) && [all.stop, all.any, all.clear].every((c) => ends(H, c).length === 1), "none of these goes on by itself after that", Object.fromEntries(Object.entries(all).map(([k, c]) => [k, again(H, c).length])));
  person(H, all.stop, "hi, attic"); await ended(H, all.stop, 2); const hi = told().findLast((x) => x.includes("hi, attic")) ?? ""; ok(/the person stopped your last turn/.test(hi) && !/was cut short/.test(hi), "…and its next turn isn't told to take that up", hi);
  // ---- Stop, just as it goes on
  const s = await cut(H, "just", "do:gate-j"); await until(() => H.chats.isRunning(s) && told().at(-1).includes("do:gate-j") && again(H, s).length, 5000); await sleep(200);
  ok(H.chats.interrupt(s, ends(H, s)[0].turn), "Don't go on, pressed just as it does"); await ended(H, s, 2); open("j"); await sleep(300);
  ok(ends(H, s)[1].kind === "stopped" && ends(H, s).length === 2, "…stops the one that goes on", ends(H, s));
  // ---- what isn't for the agent to work on
  const w = await cut(H, "wakes", "sort the wakes"); ok(H.chats.wake(w, { id: "w1", text: "[watch] x" }) === "busy" && H.chats.wake(w, { id: "w2", text: "[turn ended] x", notices: true }) === "busy", "what would wake it waits till that's over");
  await ended(H, w, 2); ok(again(H, w).length === 1 && H.chats.wake(w, { id: "w1", text: "[watch] x" }) === true, "…and goes then"); await ended(H, w, 3);
  const pz = await cut(H, "paused", "sort the pause"), pause = (on) => H.watches.setPaused(on); pause(true); ok(row(H, pz).stopped.paused && !("again" in row(H, pz).stopped), "wake-ups paused by the person: nothing goes on by itself"); await sleep(2200); ok(ends(H, pz).length === 1, "…while that's so"); pause(false); await ended(H, pz, 2); ok(again(H, pz).length === 1, "…and then it does");
  const m = await cut(H, "command", "sort the mail"); person(H, m, "/cost"); await ended(H, m, 2); ok(H.chats.goesOnAt(m) && !/cut short/.test(told().at(-1)), "a command of the person's changes nothing of it", told().at(-1)); await ended(H, m, 3); ok(again(H, m).length === 1 && ends(H, m)[2].outcome === "completed", "…it goes on after that", ends(H, m));
  H.stop();
});
await part("over a restart", async () => {
  let H = start("c", { waits: [1200, 1200] }); const c = await cut(H, "over", "sort the boxes"), t = ends(H, c)[0]; H.stop(); await sleep(300);
  H = start("c", { waits: [1200, 1200] }); ok(H.chats.goesOnAt(c)?.at === t.again.at, "the host starts anew: it still goes on, when it was to"); await ended(H, c, 2); await sleep(1500);
  ok(again(H, c).length === 1 && ends(H, c)[1].outcome === "completed" && log(H, c).find((e) => e.params.again).t >= t.again.at, "…once", ends(H, c)); H.stop();
  H = start("c", { waits: [1200, 1200] }); await sleep(600); ok(again(H, c).length === 1 && !H.chats.goesOnAt(c), "…and another start doesn't do it again");
  const passed = agent(H, "passed"); down();
  H.chats.send(passed, { id: "forward", from: "sender", text: "See the attached word", word: [{ link: "message:other/m1", at: Date.now(), now: Date.now(), title: "Test", since: 0, later: [], said: { text: "Paint the bench lilac" } }] });
  await ended(H, passed, 1); up(); H.stop();
  H = start("c", { waits: [1200, 1200] }); await ended(H, passed, 2);
  const given = told().at(-1);
  ok(given.split("Paint the bench lilac").length === 2 && given.includes("See the attached word") && given.includes("not @sender's words"), "a forwarded request and its origin survive a restart and automatic retry", given);
  const boss = agent(H, "boss"), o = agent(H, "old"); down(); await send(H, boss, "old", "sort the lot"); await ended(H, o, 1); up(); H.stop(); await sleep(1900);
  H = start("c", { waits: [1200], late: 300 }); await sleep(400);
  ok(!again(H, o).length && row(H, o).stopped && !row(H, o).stopped.again, "one long overdue, the computer was off: not taken up, still shown as stopped", row(H, o));
  H.stop();
});
await part("the host killed before the agent had what came next", async () => {
  // (the host's folder as it was right after the note that the agent is being given it, and an agent that never took it)
  for (const [k, next] of ["person", "retry"].entries()) {
    const dir = `cut${k}`, task = `sort the ${next} beads`, more = `and then the ${next} shells`, deaf = join(home, "deaf"), slow = { waits: [next === "retry" ? 300 : 60_000] };
    const R = start(dir, slow), c = agent(R, `cut-${next}`), l = R.chats.get(c), append = l.append;
    down(); person(R, c, task); await ended(R, c, 1); up(); writeFileSync(deaf, "");
    let copied = false;
    l.append = (method, ...r) => { const x = append.call(l, method, ...r); if (method === "chat.given" && !copied) { copied = true; cpSync(join(home, dir), join(home, `${dir}-after`), { recursive: true }); } return x; };
    if (next === "person") person(R, c, more);
    await until(() => copied, 10_000); await sleep(100); R.stop(); rmSync(deaf);
    // (counted before that host starts: its agent may be told as it does)
    const at = told().length, S = start(`${dir}-after`, { waits: [300] });
    await until(() => told().slice(at).some((x) => x.includes(`> ${task}`)), 5000); await sleep(500); await until(() => !S.chats.isRunning(c), 5000);
    const got = told().slice(at);
    ok(copied && got.filter((x) => x.includes(`> ${task}`)).length === 1 && (next !== "person" || got.filter((x) => x.includes(more)).length === 1), `${next}: what was cut short is still gone on with, once`, got.map((x) => x.slice(0, 400)));
    S.stop();
  }
});
for (const restart of [false, true]) await part(restart ? "messages during a limit across a restart" : "messages during a limit", async () => {
  const dir = restart ? "limit-restart" : "limit-live", limit = process.env.STUB_DOWN + ".limit";
  let free = Date.now() + 3_600_000;
  const boot = () => { const h = start(dir); h.chats.o.freeAt = () => free; return h; };
  let H = boot();
  const c = agent(H, "garden"), boss = agent(H, "boss"), task = "Draw the garden plan", notes = ["Plant tulips", "Move the bench", "Leave the gate", "Trim the hedge", "Keep the pond", "Add a path"];
  try {
    writeFileSync(limit, "");
    person(H, c, task); await ended(H, c, 1);
    for (const [i, text] of notes.entries()) {
      if (restart && i === 3) { H.stop(); H = boot(); }
      if (i === notes.length - 1) free = Date.now() + 1000;
      const reply = await send(H, boss, "garden", text);
      if (!await ended(H, c, i + 2)) throw new Error(`missing turn for ${text}: ${reply}`);
    }
    rmSync(limit);
    const e = ends(H, c);
    ok(e.length === 7 && e.every((x) => x.kind === "limit" && x.again?.n === 1), "six other messages leave the first try available", e);
    await ended(H, c, 8);
    const given = told().at(-1);
    ok(again(H, c).length === 1 && ends(H, c)[7]?.outcome === "completed" && /try 1 of 5/.test(given)
      && [task, ...notes].every((m) => given.split(m).length === 2), "when the limit lifts, the agent gets the person's task and all six messages once", given);
  } finally { rmSync(limit, { force: true }); H.stop(); }
});
await part("a usage limit", async () => {
  const H = start("d", { waits: [300, 300, 300] }), c = agent(H, "real"); person(H, c, "limit known"); await ended(H, c, 1);
  const at = H.chats.o.freeAt(H.chats.get(c).meta); ok(ends(H, c)[0].kind === "limit" && at > Date.now() + 60_000 && ends(H, c)[0].again?.at > at, "a limit whose end its program said: that's when it has room", at);
  H.chats.interrupt(c, ends(H, c)[0].turn);
  person(H, c, "limit unknown"); await ended(H, c, 2);
  ok(ends(H, c)[1].kind === "limit" && !ends(H, c)[1].again, "the sign-in picker's fallback is no promise of a reset", ends(H, c));
  let free = 0; H.chats.o.freeAt = () => free; const l = agent(H, "soon"); free = Date.now() + 900; person(H, l, "do:limit it"); await ended(H, l, 1); H.chats.o.freeAt = () => null; await ended(H, l, 2);
  ok(ends(H, l)[0].again.at > free && log(H, l).find((e) => e.params.again).t > free && !ends(H, l)[1].again, "…not before a sign-in has room", [free, ends(H, l)]);
  H.stop();
});
{
  const d = new Date(2026, 4, 5, 12, 0).getTime(); ok(/^at \d/.test(againAt(d + 3_600_000, d)) && /^on .*5?6.* at \d/.test(againAt(d + 86_400_000, d)) && againAt(d + 5, d) === "in a moment" && againAt(d - 5, d) === "in a moment", "…in words", againAt(d + 86_400_000, d));
  { const d = new Date(2026, 4, 5, 23, 30).getTime(); ok(againShort(d + 3_600_000, d) === "at 12:30 AM" && againShort(d + 60_000 * 20, d) === "at 11:50 PM" && againShort(d + 86_400_000 * 2, d) === "May 7" && againShort(d + 5, d) === "in a moment", "…short, in the list: past midnight the time alone, further off the day", againShort(d + 3_600_000, d)); }
}
{
  ok(stoppedOf({}) === null && stoppedOf({ cut: { turn: "t" } }) === null, "older hosts have no stopped field");
  const s = { turn: "t", kind: "overloaded", at: 5 }; ok(stoppedOf({ stopped: { ...s, again: 7 } }).again === 7 && !("again" in stoppedOf({ stopped: { ...s, again: "7" } })) && !("again" in stoppedOf({ stopped: s })), "the page: when it goes on, if its host says so");
  ok(wokenBy("[From this host (Sagebrush): your last turn was cut short at 2026-12-27 05:00 UTC: usage limit reached. This host has you go on with it now (try 1 of 5); x]\n…") === "Went on by itself, after its turn was cut short: usage limit reached", "…and the line in the chat");
}
await done();
