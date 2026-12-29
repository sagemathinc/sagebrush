// A turn that a passing fault cut short goes on by itself (chats/goes-on.ts): when, how often, what its agent is told, and
// everything that ends that. Whole hosts, with stand-ins for the agents' programs (host/test/stubs): while $STUB_DOWN is
// there every turn ends as with the provider overloaded.
//   bun host/test/test-goes-on.mjs
// ci: checks.1 order=63 runner=bun
import "../../web/own-home.mjs";
import { mkdirSync, chmodSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { stoppedOf, wokenBy } from "../../web/workspace/hostlink/host-chats.ts";
import { againAt, againShort, openEnd, hereEnd } from "../../web/workspace/agent-chat/turn-end.ts";
import { againOf, GOES_ON, planOf } from "../src/chats/goes-on.ts";
import { ACCOUNTS } from "../src/agents/accounts.ts";
import { writeState } from "../src/state-file.ts";
import { startHost } from "../src/main.ts";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done, part } = check("goes-on");
const home = tempHome(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), STUBS = new URL("./stubs/", import.meta.url).pathname;
for (const x of ["claude", "codex"]) chmodSync(join(STUBS, x), 0o755);
Object.assign(process.env, { STUB_LOG: join(home, "stub.log"), STUB_DOWN: join(home, "down"), STUB_OUT: join(home, "out"), CODEX_HOME: join(home, "codex"), CLAUDE_CONFIG_DIR: join(home, "claude") });
const start = (dir, goesOn) => startHost({ dir: join(home, dir), name: "Studio", work: join(home, `${dir}-w`), port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {}, watches: { every: { batch: 80, tick: 100 } }, goesOn: { blocked: 50, limit: 100, ...goesOn } });
const down = () => writeFileSync(join(home, "down"), ""), up = () => rmSync(join(home, "down"), { force: true }), open = (g) => writeFileSync(join(home, `gate-${g}`), "");
let n = 0;
const agent = (H, handle, kind = "claude") => { const { id } = H.chats.create(kind, `the ${handle} chat`), r = H.messages.setAgent(id, { handle, tags: ["work"] }); if (!r.ok) throw new Error(r.why); return id; };
const send = async (H, from, to, text, more = {}) => (await H.tools.call(from, "send_message", { to, text, ...more })).text;
const person = (H, chat, text) => H.chats.send(chat, { id: `p${++n}`, text });
const log = (H, chat) => H.chats.get(chat).after(0, 100_000);
const ends = (H, chat) => log(H, chat).filter((e) => e.params.event?.type === "turn_finished").map((e) => ({ t: e.t, turn: e.params.turn_id, ...e.params.event }));
const again = (H, chat) => log(H, chat).filter((e) => e.method === "chat.message" && e.params.again).map((e) => e.params);
const row = (H, chat) => H.chats.list().find((c) => c.id === chat);
const ended = (H, chat, k) => until(() => ends(H, chat).length >= k && !H.chats.isRunning(chat), 15_000);
/** What the agents' programs were given, in order. */
const told = () => readFileSync(`${process.env.STUB_LOG}.told`, "utf8").trim().split("\n").map((l) => JSON.parse(l).text);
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
await part("the credit codes", async () => {
  for (const code of ["credit", "credit_busy"]) {
    const words = "OpenRouter says: This request requires more credits, or fewer max_tokens.";
    ok(openEnd(code, words) === "credit" && hereEnd(code, words) === "credit", "credit reason kept for " + code);
  }
});
const go = "Go on. Your last turn was cut short.";
await part("a forwarded message expires before its retry", async () => {
  // Keep the peer linked from the instant each host starts, including queue recovery.
  const { Chats } = await import("../src/chats/chats.ts"), resume = Chats.prototype.resume;
  Chats.prototype.resume = function () { this.o.works = () => true; return resume.call(this); };
  const boot = () => start("away", { waits: [2500] });
  let H = boot();
  const c = agent(H, "away"), id = "ap-timed";
  H.chats.paused = "upgrading";
  H.chats.send(c, { id, text: "read the blue envelope", from: "friend@elsewhere", away: { host: "elsewhere", until: Date.now() + 1800 } });
  H.stop(); down(); H = boot(); await ended(H, c, 1); H.stop(); up();
  if (!ends(H, c).length) throw new Error(JSON.stringify(log(H, c).map(e => e.params)));
  const before = told().length;
  H = boot();
  await until(() => !H.chats.goesOnAt(c) && !H.chats.isRunning(c), 5000);
  const receipt = log(H, c).filter((e) => e.method === "chat.receipt" && e.params.id === id).at(-1)?.params;
  ok(ends(H, c)[0]?.again && receipt?.reason === "late" && told().length === before, "a retry after two restarts drops expired work before dispatch", [ends(H, c), receipt]);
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
  let status = 503, at = 0;
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(req) {
    if (!req.url.endsWith("/chat/completions")) return Response.json({ data: [] });
    at = Date.now();
    return Response.json({ error: { message: status === 503 ? "busy" : "Rate limit exceeded" } }, { status, headers: { "Retry-After": "120" } });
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
    ok(/^\[From this host \(Sagebrush\): your last turn was cut short at 20[\d: -]+ UTC: the provider was overloaded\. This host has you go on with it now \(try 1 of 3\)/.test(a[0].text) && /Its commands may have run, wholly or in part: look/.test(a[0].text) && /\n> [\w ]+: make \(done\)/.test(a[0].text), "…told that it was cut short, why, and which steps had run", a[0].text.slice(400));
    const tries = told().slice(at).filter((x) => x.includes("This host has you go on with it now"));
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
  person(H, all.stop, "hi"); await ended(H, all.stop, 2); ok(/the person stopped your last turn/.test(told().at(-1)) && !/was cut short/.test(told().at(-1)), "…and its next turn isn't told to take that up", told().at(-1));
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
