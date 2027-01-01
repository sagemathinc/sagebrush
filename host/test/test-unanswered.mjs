// What an agent is given after turns that failed: every request nobody answered, once, and nothing that was taken back.
// Single cases first; then random orders of messages, answers, group posts, wakes, retries, Stops and restarts, held against
// a plain list of what is still wanted.
//   bun host/test/test-unanswered.mjs        S0=1 S1=200 KIND=open: other orders
// ci: checks.1 order=64 runner=bun
import "../../web/own-home.mjs";
import { chmodSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startHost } from "../src/main.ts";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done, part } = check("unanswered", { atOnce: 1 });
const home = tempHome(), STUBS = new URL("./stubs/", import.meta.url).pathname;
for (const x of ["claude", "codex"]) chmodSync(join(STUBS, x), 0o755);
Object.assign(process.env, { STUB_LOG: join(home, "stub.log"), STUB_DOWN: join(home, "down"), STUB_OUT: join(home, "out"), CODEX_HOME: join(home, "codex"), CLAUDE_CONFIG_DIR: join(home, "claude") });
const start = (dir, goesOn) => startHost({ dir: join(home, dir), name: "Studio", work: join(home, `${dir}-w`), port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {}, watches: { every: { batch: 80, tick: 100 } }, goesOn: { blocked: 50, limit: 100, ...goesOn } });
const up = () => rmSync(join(home, "down"), { force: true });
const agent = (H, handle, kind = "claude") => { const { id } = H.chats.create(kind, `the ${handle} chat`), r = H.messages.setAgent(id, { handle, tags: ["work"] }); if (!r.ok) throw new Error(r.why); return id; };
const log = (H, chat) => H.chats.get(chat).after(0, 100_000);
const ends = (H, chat) => log(H, chat).filter((e) => e.params.event?.type === "turn_finished").map((e) => ({ t: e.t, turn: e.params.turn_id, ...e.params.event }));
writeFileSync(`${process.env.STUB_LOG}.told`, "");
/** What the agents' programs were given, in order. */
const told = () => readFileSync(`${process.env.STUB_LOG}.told`, "utf8").split("\n").slice(0, -1).map((l) => JSON.parse(l));

/** Keep all attempts at one HTTP request together, even when the provider is asked several times in a turn. */
async function provider(run, free = false, dir = "host") {
  process.env.SB_OPENMODEL_RETRY_MS = "10";
  let status, seconds;
  const requests = [];
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(req) {
    if (!req.url.endsWith("/chat/completions")) return Response.json({ data: [] });
    requests.push((await req.json()).messages);
    if (status !== 200) {
      const message = status === "filter" ? "blocked by content filter" : status === 429 ? "Rate limit exceeded" : "busy";
      return Response.json({ error: { message } }, { status: status === "filter" ? 403 : status, headers: seconds ? { "Retry-After": String(seconds) } : {} });
    }
    const data = (delta, finish_reason) => "data: " + JSON.stringify({ id: "c1", object: "chat.completion.chunk", model: "m", choices: [{ index: 0, delta, finish_reason }] }) + "\n\n";
    return new Response(data({ role: "assistant", content: "Done." }, null) + data({}, "stop") + "data: [DONE]\n\n", { headers: { "Content-Type": "text/event-stream" } });
  } });
  const boot = () => startHost({ dir: join(home, dir), name: "Studio", home, work: join(home, "work"), port: 0, origins: [], site: "https://sagebrush.space/", given: {},
    openModels: { openRouterBase: "http://127.0.0.1:" + server.port + "/api/v1" }, goesOn: { waits: Array(5).fill(60_000) }, log: () => {} });
  let H = boot();
  try {
    const model = H.models.add({ provider: "openrouter", model: free ? "x/test:free" : "x/test", name: "Test", key: "sk-or-v1-0123456789abcdef0123456789abcdef" });
    const chat = () => { const c = H.chats.create("open", "sky").id; H.chats.set(c, { model: model.id }); return c; };
    const restart = () => { H.stop(); H = boot(); return H; };
    const reply = (code, wait = 0) => { status = code; seconds = wait; requests.length = 0; };
    await run({ H, chat, restart, reply, requests, model: model.id });
  } finally { H.stop(); server.stop(true); }
}

function due(H, c) {
  const clock = Date.now, plan = H.chats.goesOnAt(c);
  if (!plan) throw new Error("no automatic retry");
  try { Date.now = () => plan.at; H.chats.goesOnNow(c); }
  finally { Date.now = clock; }
}

async function withAgent(kind, dir, run) {
  if (kind === "open") return provider(run, false, dir);
  const boot = () => start(dir, { waits: Array(5).fill(60_000) });
  let H = boot();
  const restart = () => { H.stop(); H = boot(); return H; };
  try { await run({ H, restart }); }
  finally { up(); H.stop(); }
}

const GO = "Go on. Your last turn was cut short.", dev = { device: "phone" };
const count = (s, x) => s.split(x).length - 1;

const last = (requests) => requests ? JSON.stringify(requests.at(-1)) : told().at(-1)?.text ?? "";
/** …what this one's was given last. */
const lastOf = (H, c) => told().findLast((x) => [H.chats.get(c).meta.session, H.chats.get(c).meta.thread].includes(x.id))?.text ?? "";
const both = async (name, run) => { for (const again of [false, true]) await run(again, name + (again ? " after restart" : "")); };
const wake = (H, c, i) => H.chats.wake(c, { id: "w" + i, text: "[watch] heron" });
const say = (H, c, id, text, more) => H.chats.send(c, { id, text, ...more });
const ended = (H, c, k) => until(() => ends(H, c).length >= k && !H.chats.isRunning(c), 15_000);

await part("open, taken back", async () => {
  await both("Stop after a wake that failed too", (again, name) => withAgent("open", "stop" + again, async ({ H, restart, model, reply, requests }) => {
    const c = agent(H, "reader", "open"); H.chats.set(c, { model });
    reply(429); say(H, c, "a", "count tulips"); await ended(H, c, 1);
    reply(503); wake(H, c, 1); await ended(H, c, 2); const both = count(last(requests), "count tulips");
    const stopped = H.chats.interrupt(c); if (again) H = restart();
    reply(200); say(H, c, "b", "count roses"); await ended(H, c, 3); const x = last(requests);
    ok(both === 1 && stopped && !x.includes("count tulips") && count(x, "count roses") === 1, `${name}: the next turn has the new request only`, x.slice(-500));
  }));
  for (const code of [401, 402, 429]) await both("HTTP " + code + ", and the group is left", (again, name) => withAgent("open", "group" + code + again, async ({ H, restart, model, reply, requests }) => {
    const c = agent(H, "reader", "open"); H.models.set(model, { readNotes: true }); H.chats.set(c, { model }); reply(code);
    const { post } = H.board.personPost({ title: "Spring", scope: "group:work", text: "use spring guide" }, dev);
    say(H, c, "a", "check the garden"); await ended(H, c, 1); const had = last(requests).includes("use spring guide");
    H.messages.setAgent(c, { tags: ["others"] }); H.board.personChange(post.id, { text: "use autumn guide" }, dev); if (again) H = restart();
    reply(200); if (code === 429) wake(H, c, 1); else say(H, c, "b", "water the roses"); await ended(H, c, 2); const x = last(requests);
    ok(had && !/use (spring|autumn) guide/.test(x) && count(x, "check the garden") === 1, `${name}: what the group was told isn't given, the person's request is`, x.slice(-600));
  }));
  await withAgent("open", "unticked", async ({ H, model, reply, requests }) => {
    const c = agent(H, "reader", "open"); H.chats.set(c, { model }); reply(200);
    H.board.personPost({ title: "Spring", scope: "group:work", text: "use spring guide" }, dev); say(H, c, "a", "check the garden"); await ended(H, c, 1);
    ok(count(last(requests), "check the garden") === 1 && !last(requests).includes("use spring guide"), "an open model that the person didn't switch the board on for: a group's post isn't given to it");
    H.messages.setAgent(c, { tags: ["others"] }); say(H, c, "b", "water the roses"); await ended(H, c, 2);
    ok(count(last(requests), "water the roses") === 1 && !last(requests).includes("use spring guide"), "…nor once it left the group");
  });
  for (const how of ["dismissed", "past its deadline"]) await both("Go on after what failed was " + how, (again, name) => withAgent("open", "go" + how.length + again, async ({ H, restart, model, reply, requests }) => {
    const c = agent(H, "reader", "open"), clock = Date.now; H.chats.set(c, { model }); H.chats.o.works = () => true; reply(401);
    if (how === "dismissed") { H.chats.ask(c, [{ text: "What shall I do?" }]); H.chats.answer(c, "q1", { id: "a", text: "check the comet" }); }
    else say(H, c, "ap-a", "check the comet", { from: "friend@elsewhere", away: { host: "elsewhere", until: clock() + 3_600_000 } });
    await ended(H, c, 1); const had = last(requests).includes("check the comet");
    if (how === "dismissed") H.chats.dismiss(c, "q1"); if (again) H = restart(); H.chats.o.works = () => true; reply(200);
    try { if (how !== "dismissed") Date.now = () => clock() + 3_700_000; say(H, c, "b", GO); await ended(H, c, 2); } finally { Date.now = clock; }
    const x = last(requests); ok(had && x.includes(GO) && !x.includes("check the comet"), `${name}: it isn't given`, x.slice(-500));
  }));
  for (const code of [402, 429, 503]) for (const how of ["nothing", "Stop", "dismissed"]) await both(`HTTP ${code}, then a model that's gone, ${how}, and back`, (again, name) => withAgent("open", "gone" + code + how.length + again, async ({ H, restart, model, reply, requests }) => {
    const c = agent(H, "reader", "open"); H.chats.set(c, { model }); reply(code, code === 503 ? 120 : 0);
    if (how === "dismissed") { H.chats.ask(c, [{ text: "Which?" }]); H.chats.answer(c, "q1", { id: "a", text: "count tulips" }); } else say(H, c, "a", "count tulips");
    await ended(H, c, 1); const g = H.models.add({ provider: "openrouter", model: "x/gone", name: "Gone", key: "sk-or-v1-0123456789abcdef0123456789abcdef" }).id; H.chats.set(c, { model: g }); H.models.remove(g);
    say(H, c, "b", "count roses"); await ended(H, c, 2);
    if (how === "Stop") H.chats.interrupt(c, ends(H, c).at(-1).turn); if (how === "dismissed") H.chats.dismiss(c, "q1"); if (again) H = restart();
    H.chats.set(c, { model }); reply(200); say(H, c, "c", "count daisies"); await ended(H, c, 3); const x = last(requests);
    ok(count(x, "count tulips") === (how === "nothing" ? 1 : 0) && count(x, "count roses") === (how === "Stop" ? 0 : 1) && count(x, "count daisies") === 1, `${name}: what is still wanted, once`, x.slice(-700));
  }));
});
await part("the same words again", async () => {
  for (const code of [400, 401, 402, 403, 429]) for (const by of ["the person", "an agent"]) await both(`open, HTTP ${code}, from ${by}`, (again, name) => withAgent("open", "same" + code + by.length + again, async ({ H, restart, model, reply, requests }) => {
    const c = agent(H, "reader", "open"), more = by === "an agent" ? { from: "friend" } : {}; H.chats.set(c, { model });
    reply(code); say(H, c, "a", "count tulips", more); await ended(H, c, 1); if (again) H = restart();
    reply(200); say(H, c, "b", "count tulips", more); await ended(H, c, 2); const x = last(requests);
    ok(count(x, "count tulips") === 1, `${name}: one request`, x.slice(-500));
  }));
  for (const kind of ["open", "codex", "claude"]) await withAgent(kind, "twice-" + kind, async ({ H, model, reply, requests }) => {
    const c = agent(H, "reader", kind); if (model) { H.chats.set(c, { model }); reply(503, 120); } else writeFileSync(join(home, "down"), "");
    say(H, c, "a", "count tulips"); await ended(H, c, 1); if (model) reply(200); else up();
    H.chats.paused = "updating"; say(H, c, "b", "count roses"); say(H, c, "c", "count roses"); H.chats.paused = null; H.chats.resume(); await ended(H, c, 2); const x = last(requests);
    ok(count(x, "count roses") === 1 && count(x, "count tulips") === 1, `${kind}, twice while an update waits: once, beside the request that failed`, x.slice(-600));
  });
});
await part("two failures of different kinds", async () => {
  for (const then of ["credit", "limit"]) await both(`codex refuses a turn, then ${then}`, (again, name) => withAgent("codex", then + again, async ({ H, restart }) => {
    const c = agent(H, "reader", "codex"), fail = (how) => writeFileSync(join(home, "down"), how);
    fail("before start"); say(H, c, "a", "count tulips"); await ended(H, c, 1);
    fail(then); say(H, c, "b", "count roses"); await ended(H, c, 2); if (again) H = restart(); up();
    say(H, c, "c", "count daisies"); await ended(H, c, 3); const x = last();
    ok(["count tulips", "count roses", "count daisies"].every((w) => count(x, w) === 1), `${name}: the third turn has all three requests, once each`, x);
  }));
  await both("claude, overloaded in all tries", (again, name) => withAgent("claude", "tries" + again, async ({ H, restart }) => {
    const c = agent(H, "reader", "claude"); writeFileSync(join(home, "down"), ""); say(H, c, "a", "count tulips"); await ended(H, c, 1);
    for (let k = 1; k <= 5; k++) { due(H, c); await ended(H, c, k + 1); }
    up(); if (again) H = restart(); say(H, c, "b", "count roses"); await ended(H, c, 7); const x = last();
    ok(count(x, "count tulips") === 1 && count(x, "count roses") === 1, `${name}: the next message has the first request beside it`, x);
  }));
  await both("claude, overloaded, and the same words again", (again, name) => withAgent("claude", "alike" + again, async ({ H, restart }) => {
    const c = agent(H, "reader", "claude"); writeFileSync(join(home, "down"), ""); say(H, c, "a", "count tulips"); await ended(H, c, 1);
    up(); if (again) H = restart(); say(H, c, "b", "count tulips"); await ended(H, c, 2); const x = last();
    ok(count(x, "count tulips") === 1, `${name}: one request`, x);
  }));
});
await part("a deadline while it isn't signed in", () => withAgent("codex", "signin", async ({ H }) => {
  const c = agent(H, "reader", "codex"), clock = Date.now, out = process.env.STUB_OUT; H.chats.o.works = () => true; writeFileSync(out, "");
  say(H, c, "ap-a", "check the comet", { from: "friend@elsewhere", away: { host: "elsewhere", until: clock() + 60_000 } }); await ended(H, c, 1); rmSync(out);
  try { Date.now = () => clock() + 61_000; say(H, c, "b", "count roses"); await ended(H, c, 2); } finally { Date.now = clock; }
  const x = last(); ok(x.includes("count roses") && !x.includes("check the comet"), "codex, another host's message past its deadline as it's signed in: not given", x);
}));
await part("work that waits while it isn't signed in", async () => {
  for (const kind of ["claude", "codex"]) for (const how of ["overloaded", "credit"]) await both(`${kind}, two messages take along what failed (${how}), and the second is past its deadline`, (again, name) => withAgent(kind, "plan-out-" + kind + how + again, async ({ H, restart }) => {
    const c = agent(H, "reader", kind), clock = Date.now, out = process.env.STUB_OUT, works = () => { H.chats.o.works = () => true; }; works();
    writeFileSync(join(home, "down"), how); say(H, c, "a", "count tulips"); await ended(H, c, 1); up(); writeFileSync(out, "");
    say(H, c, "b", "count roses"); await ended(H, c, 2); if (again) { H = restart(); works(); }
    say(H, c, "ap-c", "count lilies", { from: "friend@elsewhere", away: { host: "elsewhere", until: clock() + 60_000 } }); await ended(H, c, 3); H.chats.withdraw(c, "b"); rmSync(out);
    try { Date.now = () => clock() + 61_000; say(H, c, "d", GO); await ended(H, c, 4); } finally { Date.now = clock; }
    const x = lastOf(H, c); ok(count(x, "count tulips") === 1 && !/roses|lilies/.test(x) && x.includes(GO), `${name}: Go on has what failed, and neither of the two`, x);
  }));
  for (const kind of ["claude", "codex"]) for (const how of ["overloaded", "credit"]) for (const which of ["the turn that failed", "the turn that took it along"]) await both(`${kind}, a post takes along what failed (${how}), its group is left, and then Stop on ${which}`, (again, name) => withAgent(kind, "plan-stop-" + kind + how + which.length + again, async ({ H, restart }) => {
    const c = agent(H, "reader", kind), w = agent(H, "writer"), out = process.env.STUB_OUT; H.chats.o.works = () => true;
    writeFileSync(join(home, "down"), how); say(H, c, "a", "count tulips"); await ended(H, c, 1); up(); writeFileSync(out, "");
    await H.tools.call(w, "board_post", { title: "Flowers", scope: "group:work", text: "count roses @reader" }); await ended(H, c, 2);
    H.messages.setAgent(c, { tags: ["others"] }); H = restart(); H.chats.o.works = () => true; await until(() => log(H, c).some((e) => e.params.event?.step === "back"), 5000);
    const stopped = H.chats.interrupt(c, ends(H, c).at(which === "the turn that failed" ? 0 : 1).turn); if (again) { H = restart(); H.chats.o.works = () => true; } rmSync(out);
    say(H, c, "b", "count lilies"); await ended(H, c, 3); const x = lastOf(H, c);
    ok(x.includes("count lilies") && !/roses/.test(x) && x.includes("tulips") !== stopped && (stopped || which === "the turn that failed"), `${name}: what was stopped isn't given`, { stopped, x });
  }));
  for (const kind of ["claude", "codex"]) for (const how of ["overloaded", "credit"]) for (const then of ["both taken back", "Stop on the first"]) await both(`${kind}, two messages take along what failed (${how}), then ${then}`, (again, name) => withAgent(kind, "plan-two-" + kind + how + then.length + again, async ({ H, restart }) => {
    const c = agent(H, "reader", kind), out = process.env.STUB_OUT;
    writeFileSync(join(home, "down"), how); say(H, c, "a", "count tulips"); await ended(H, c, 1); up(); writeFileSync(out, "");
    say(H, c, "b", "count roses"); await ended(H, c, 2); say(H, c, "c", "count lilies"); await ended(H, c, 3); if (again) H = restart(); H.chats.withdraw(c, "b"); H.chats.withdraw(c, "c");
    const stopped = then === "Stop on the first" && H.chats.interrupt(c, ends(H, c)[1].turn); rmSync(out); say(H, c, "d", "count daisies"); await ended(H, c, 4);
    const x = lastOf(H, c); ok(count(x, "count tulips") === (stopped ? 0 : 1) && !/roses|lilies/.test(x) && x.includes("count daisies"), `${name}: the next has ${stopped ? "itself alone" : "what failed, once"}`, { stopped, x });
  }));
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (how) => how ? writeFileSync(join(home, "down"), how) : up();
const over = (H, c, n) => until(() => ends(H, c).length > n && !H.chats.isRunning(c), 15_000);

await part("the turn that goes on after an update fails too", async () => {
  for (const how of ["dismissed", "left", "sent again"]) await withAgent("claude", "update-" + how[0], async ({ H, restart }) => {
    // (its program never takes it before the host stops, however slow this machine is)
    process.env.STUB_TAKE_MS = "120000";
    const c = agent(H, "reader", "claude"), words = "use spring guide";
    if (how === "left") { const w = agent(H, "writer"); await H.tools.call(w, "board_post", { title: "Flowers", scope: "group:work", text: words + " @reader" }); }
    else if (how === "dismissed") { H.chats.ask(c, [{ text: "Which guide?" }]); H.chats.answer(c, "q1", { id: "a", text: words }); }
    else say(H, c, "a", words);
    await sleep(500); H.chats.paused = "restarting"; H.chats.interruptAll(); await until(() => !H.chats.isRunning(c)); const n = ends(H, c).length;
    delete process.env.STUB_TAKE_MS; fail("credit"); H = restart(); await over(H, c, n); const had = count(lastOf(H, c), words);
    if (how === "left") H.messages.setAgent(c, { tags: ["others"] }); else if (how === "dismissed") H.chats.dismiss(c, "q1");
    fail(); const k = ends(H, c).length; say(H, c, "b", how === "sent again" ? words : "count roses"); await over(H, c, k); const x = lastOf(H, c);
    ok(had === 1 && count(x, words) === (how === "sent again" ? 1 : 0), `what the host gave again, ${how} since: ${how === "sent again" ? "once" : "not given"}`, { had, x });
  });
});
await part("a Stop for what the turn that runs took along", async () => {
  for (const kind of ["claude", "codex"]) for (const how of ["credit", "overloaded"]) for (const when of ["as it runs", "before its agent has it"]) await withAgent(kind, "late-" + kind + how + when.length, async ({ H }) => {
    const c = agent(H, "reader", kind), early = when !== "as it runs", steers = [], gate = `late-${kind}${how}${when.length}`;
    fail(how); say(H, c, "a", "count tulips"); await ended(H, c, 1); fail(); const n = told().length;
    if (early) H.chats.o.prepare = () => async () => { await sleep(400); };
    say(H, c, "b", `do:gate-${gate} count roses`); if (early) await sleep(150); else await until(() => told().length > n); await sleep(50);
    const t = H.chats.running.get(c), steer = t.steer; t.steer = function (x, ...more) { steers.push(x); return steer.call(this, x, ...more); };
    const stopped = H.chats.interrupt(c, ends(H, c)[0].turn); await sleep(300); writeFileSync(join(home, `gate-${gate}`), ""); await ended(H, c, 2); delete H.chats.o.prepare; const x = told()[n].text;
    ok(stopped && x.includes("count roses") && (early ? !x.includes("tulips") && !steers.length && /person stopped/.test(x) : x.includes("tulips") && steers.length === 1 && /pressed Stop for the turn before/.test(steers[0])), `${kind}, ${how}, Stop on the first ${when}: ${early ? "it's given the second only" : "it's told"}`, { stopped, steers, x });
  });
});
await part("wake-ups paused, and an update", async () => {
  for (const kind of ["claude", "codex"]) for (const how of ["given up", "made"]) await withAgent(kind, "held-wake-" + kind + how.length, async ({ H, restart }) => {
    const out = process.env.STUB_OUT, c = agent(H, "reader", kind); writeFileSync(out, ""); wake(H, c, 1); await ended(H, c, 1);
    H.chats.paused = "restarting"; say(H, c, "a", "count tulips"); H.watches.setPaused(true); rmSync(out); const n = told().length;
    if (how === "given up") H.chats.paused = null; else H = restart();
    await until(() => told().length > n && !H.chats.isRunning(c), 10_000); await sleep(300); const l = told().slice(n).map((x) => x.text), later = H.chats.had(c, "w1");
    ok(l.length === 1 && l[0].includes("count tulips") && !l[0].includes("heron") && later === "paused", `${kind}, an update ${how}: a wake that waited for a sign-in goes on waiting, the message goes`, [l, later]);
  });
});
await part("a Stop for a wake that hasn't got the request before it", async () => {
  for (const [kind, how] of [["codex", "before start"], ["codex", "credit"], ["claude", "credit"]]) for (const when of ["as it runs", "just after"]) await both(`${kind} (${how}), ${when}`, (again, name) => withAgent(kind, "spare-" + kind + how.length + when.at(-1) + again, async ({ H, restart }) => {
    const c = agent(H, "reader", kind), runs = when === "as it runs"; fail(how); say(H, c, "a", "count tulips"); await ended(H, c, 1); let k = 1; while (H.chats.goesOnAt(c)) { due(H, c); await ended(H, c, ++k); } fail();
    H.chats.wake(c, { id: "w1", text: `[watch] heron${runs ? `\ndo:gate-spare-${kind}${how.length}${again}` : ""}` }); if (runs) { await until(() => last().includes("heron"), 5000); await sleep(50); } else await ended(H, c, k + 1);
    const w = last(), stopped = H.chats.interrupt(c, H.chats.running.get(c)?.id ?? ends(H, c).at(-1).turn); await ended(H, c, k + 1); if (again) H = restart();
    say(H, c, "b", "count lilies"); await ended(H, c, k + 2); const x = last(); ok(w.includes("heron") && !w.includes("tulips") && (stopped || !runs) && count(x, "count tulips") === 1 && count(x, "count lilies") === 1, `${name}: the next message has both, once`, { w, stopped, x });
  }));
});
await part("a wake that fails too, and a request that is too old", async () => {
  const clock = Date.now, H1 = 3_600_000, out = process.env.STUB_OUT, notices = (H, c) => log(H, c).filter((e) => e.method === "chat.notice" && /More than a day/.test(e.params.text)).length;
  for (const kind of ["claude", "codex"]) for (const how of ["overloaded", "credit"]) await both(`${kind}, a wake fails after it (${how}), then Stop`, (again, name) => withAgent(kind, "both-" + kind + how + again, async ({ H, restart }) => {
    const c = agent(H, "reader", kind); fail("credit"); say(H, c, "a", "count tulips"); await ended(H, c, 1); fail(how); wake(H, c, 1); await ended(H, c, 2); fail(); if (again) H = restart();
    const stopped = H.chats.interrupt(c, ends(H, c)[1].turn); if (again) H = restart(); say(H, c, "b", "count roses"); await ended(H, c, 3); const x = last();
    ok(stopped && count(x, "count tulips") === 1 && count(x, "count roses") === 1 && !x.includes("heron"), `${name}: the wake is gone, and the request the wake wasn't given isn't`, x);
  }));
  for (const kind of ["claude", "codex"]) await both(`${kind}, a wake fails after it and is tried again`, (again, name) => withAgent(kind, "retry-" + kind + again, async ({ H, restart }) => {
    const c = agent(H, "reader", kind); fail("credit"); say(H, c, "a", "count tulips"); await ended(H, c, 1); fail("overloaded"); wake(H, c, 1); await ended(H, c, 2); fail(); if (again) H = restart();
    due(H, c); await ended(H, c, 3); const w = last(); if (again) H = restart(); say(H, c, "b", "count roses"); await ended(H, c, 4); const x = last();
    ok(w.includes("heron") && !w.includes("tulips") && count(x, "count tulips") === 1 && !x.includes("heron"), `${name}: the retry has the wake, and the next message the request, once`, [w.includes("heron"), w.includes("tulips"), count(x, "count tulips"), x.includes("heron"), ends(H,c).length, x]);
  }));
  for (const kind of ["claude", "codex"]) for (const how of ["the person writes", "signed in"]) await both(`${kind}, a wake's retry finds no sign-in, then: ${how}`, (again, name) => withAgent(kind, "retry-out-" + kind + how.length + again, async ({ H, restart }) => {
    try {
      const c = agent(H, "reader", kind); fail("credit"); say(H, c, "a", "count tulips"); await ended(H, c, 1); fail("overloaded"); wake(H, c, 1); await ended(H, c, 2); fail(); writeFileSync(out, ""); due(H, c); await ended(H, c, 3); if (again) H = restart(); rmSync(out);
      if (how === "signed in") { H.chats.signedIn(kind); await ended(H, c, 4); const w = last(); say(H, c, "b", "count roses"); await ended(H, c, 5); const x = last(); ok(count(w, "heron") === 1 && !w.includes("tulips") && count(x, "count tulips") === 1 && count(x, "count roses") === 1 && !x.includes("heron"), `${name}: the retry has the wake alone, and the next message the request`, { w, x }); }
      else { say(H, c, "b", "count roses"); await ended(H, c, 4); const x = last(); say(H, c, "c", "count lilies"); await ended(H, c, 5); const y = last(); ok(["count tulips", "count roses", "heron"].every((z) => count(x, z) === 1) && !/tulips|roses|heron/.test(y), `${name}: it has all of it, once`, { x, y }); }
    } finally { rmSync(out, { force: true }); }
  }));
  // (and one whose program had read it: not a second time)
  for (const kind of ["claude", "codex"]) await both(`${kind}, its program ends after it has begun on it, then Go on`, (again, name) => withAgent(kind, "begun-" + kind + again, async ({ H, restart }) => {
    const c = agent(H, "reader", kind); say(H, c, "a", "do:step,die tulips"); await ended(H, c, 1); if (again) H = restart(); say(H, c, "b", GO); await ended(H, c, 2); const x = last(); ok(x.includes(GO) && /your program ended/.test(x) && !x.includes("tulips"), `${name}: it hears that it was cut off, and what it had read isn't given again`, x);
  }));
  for (const kind of ["claude", "codex"]) for (const next of [GO, "count roses"]) await both(`${kind}, its program ends before it has read it, then "${next}"`, (again, name) => withAgent(kind, "ends-" + kind + next.length + again, async ({ H, restart }) => {
    const c = agent(H, "reader", kind); fail("die"); say(H, c, "a", "count tulips"); await ended(H, c, 1); fail(); if (again) H = restart();
    say(H, c, "b", next); await ended(H, c, 2); const x = last(); say(H, c, "c", "count lilies"); await ended(H, c, 3); const y = last();
    ok(count(x, "count tulips") === 1 && count(x, next) === 1 && (next !== GO || count(x, "[From this host") === 1) && !y.includes("tulips"), `${name}: it's given, once`, { x, y });
  }));
  for (const kind of ["claude", "codex"]) for (const how of ["overloaded", "credit"]) await both(`${kind}, a message took it along and failed (${how}), then Stop`, (again, name) => withAgent(kind, "along-" + kind + how + again, async ({ H, restart }) => {
    const c = agent(H, "reader", kind); fail("credit"); say(H, c, "a", "count tulips"); await ended(H, c, 1); fail(how); say(H, c, "b", "count lilies"); await ended(H, c, 2); fail(); if (again) H = restart();
    H.chats.interrupt(c, ends(H, c)[1].turn); say(H, c, "c", "count roses"); await ended(H, c, 3); const x = last(); ok(x.includes("count roses") && !/tulips|lilies/.test(x), `${name}: both are gone`, x);
  }));
  for (const kind of ["claude", "codex"]) for (const hours of [23, 26]) await both(`${kind}, a day later behind a missing sign-in, ${hours} hours`, (again, name) => withAgent(kind, "old-" + kind + hours + again, async ({ H, restart }) => {
    try {
      const c = agent(H, "reader", kind), old = hours > 24; fail("credit"); say(H, c, "a", "count tulips"); await ended(H, c, 1); fail(); Date.now = () => clock() + 20 * H1; writeFileSync(out, "");
      say(H, c, "b", "count roses"); await ended(H, c, 2); Date.now = () => clock() + hours * H1; if (again) H = restart(); rmSync(out); H.chats.signedIn(kind); await ended(H, c, 3); const x = last();
      ok(count(x, "count roses") === 1 && count(x, "count tulips") === (old ? 0 : 1) && notices(H, c) === (old ? 1 : 0), `${name}: ${old ? "the old one isn't given, and the person is told once" : "both"}`, { x, n: notices(H, c) });
    } finally { Date.now = clock; rmSync(out, { force: true }); }
  }));
  for (const kind of ["claude", "codex"]) for (const hours of [23, 26]) await withAgent(kind, "ready-" + kind + hours, async ({ H }) => {
    try {
      const c = agent(H, "reader", kind), old = hours > 24; fail("credit"); say(H, c, "a", "count tulips"); await ended(H, c, 1); fail(); let go; H.chats.o.prepare = () => () => new Promise((r) => { go = r; }); Date.now = () => clock() + 22 * H1;
      say(H, c, "b", "count roses"); await until(() => go, 5000); Date.now = () => clock() + hours * H1; go(); await ended(H, c, 2); const x = last();
      ok(count(x, "count roses") === 1 && count(x, "count tulips") === (old ? 0 : 1) && notices(H, c) === (old ? 1 : 0), `${kind}, its program isn't ready for hours (${hours}): ${old ? "what is too old by then isn't given" : "both"}`, { x, n: notices(H, c) });
    } finally { Date.now = clock; }
  });
  for (const kind of ["claude", "codex"]) await both(`${kind}, a wake fails a day after it, then Stop`, (again, name) => withAgent(kind, "meet-" + kind + again, async ({ H, restart }) => {
    try {
      const c = agent(H, "reader", kind); fail("credit"); say(H, c, "a", "count tulips"); await ended(H, c, 1); fail("overloaded"); Date.now = () => clock() + 23 * H1; wake(H, c, 1); await ended(H, c, 2); fail(); Date.now = () => clock() + 26 * H1; if (again) H = restart();
      H.chats.interrupt(c, ends(H, c)[1].turn); if (again) H = restart(); say(H, c, "b", "count roses"); await ended(H, c, 3); const x = last();
      ok(count(x, "count roses") === 1 && !/tulips|heron/.test(x) && notices(H, c) === 1, `${name}: neither is given, and the person is told once of what is too old`, { x, n: notices(H, c) });
    } finally { Date.now = clock; }
  }));
});
await part("the next request never gets there", async () => {
  for (const kind of ["claude", "codex"]) {
    for (const how of ["taken back", "past its deadline"]) await withAgent(kind, "out-" + kind + how.length, async ({ H }) => {
      const c = agent(H, "reader", kind), clock = Date.now, out = process.env.STUB_OUT; H.chats.o.works = () => true;
      fail("credit"); say(H, c, "a", "count tulips"); await ended(H, c, 1); fail(); writeFileSync(out, "");
      if (how === "taken back") say(H, c, "b", "count roses"); else say(H, c, "ap-b", "count roses", { from: "friend@elsewhere", away: { host: "elsewhere", until: clock() + 60_000 } });
      await ended(H, c, 2); rmSync(out);
      try { if (how === "taken back") H.chats.withdraw(c, "b"); else Date.now = () => clock() + 61_000; say(H, c, "c", "count daisies"); await ended(H, c, 3); } finally { Date.now = clock; }
      const x = last(); ok(count(x, "count tulips") === 1 && !x.includes("count roses") && count(x, "count daisies") === 1, `${kind}, not signed in, the next request ${how}: the one before it goes with the one after`, x);
    });
    process.env.STUB_TAKE_MS = "1500";
    await withAgent(kind, "early-" + kind, async ({ H, restart }) => {
      const c = agent(H, "reader", kind); fail(kind === "codex" ? "before start" : "credit"); say(H, c, "a", "count tulips"); await ended(H, c, 1); fail();
      const n = told().length; say(H, c, "b", "count roses"); await sleep(kind === "codex" ? 60 : 700); H = restart(); await sleep(300); await until(() => !H.chats.isRunning(c), 15_000);
      say(H, c, "c", "count daisies"); await ended(H, c, 3); await until(() => !H.chats.isRunning(c), 15_000);
      const all = told().slice(n).map((x) => x.text); ok(["count tulips", "count roses", "count daisies"].every((w) => all.some((x) => x.includes(w))), `${kind}: the host stops before the next request is taken: none is lost`, all);
    });
    delete process.env.STUB_TAKE_MS;
  }
});
await part("wakes in between", async () => {
  for (const kind of ["claude", "codex", "open"]) await withAgent(kind, "wakes-" + kind, async ({ H, model, reply, requests }) => {
    const c = agent(H, "reader", kind); if (model) { H.chats.set(c, { model }); reply(402); } else fail("credit");
    const size = () => model ? JSON.stringify(requests.at(-1).slice(1)).length : last().length, at = [];
    say(H, c, "a", "count tulips"); await ended(H, c, 1);
    for (let i = 1; i <= 24; i++) { H.chats.wake(c, { id: "w" + i, text: `[watch] heron ${i}. ` + "It flew over the lake. ".repeat(8) }); await ended(H, c, i + 1); at.push(size()); }
    if (model) reply(200); else fail(); say(H, c, "b", "count roses"); await ended(H, c, 26); const x = last(requests);
    ok(at[23] < at[11] + 100 && count(x, "count tulips") === 1 && count(x, "count roses") === 1 && x.includes("heron 24.") && count(x, "] heron ") <= 10 && x.includes("earlier pieces of news"),
      `${kind}, 24 wakes that fail: none is longer than the one before, and the next request has the unanswered one and the latest news`, { at, x: x.slice(-900) });
  });
  for (const kind of ["claude", "open"]) await withAgent(kind, "days-" + kind, async ({ H, model, reply, requests }) => {
    const c = agent(H, "reader", kind), clock = Date.now; if (model) { H.chats.set(c, { model }); reply(402); } else fail("credit");
    say(H, c, "a", "count tulips"); await ended(H, c, 1);
    try {
      for (let i = 1; i <= 2; i++) { Date.now = () => clock() + i * 20 * 3_600_000; wake(H, c, i); await ended(H, c, i + 1); }
      if (model) reply(200); else fail(); say(H, c, "b", "count roses"); await ended(H, c, 4);
    } finally { Date.now = clock; }
    const x = last(requests); ok(count(x, "count tulips") === 0 && count(x, "count roses") === 1, `${kind}: a request over a day old isn't given, though wakes failed since`, x.slice(-700));
  });
  for (const kind of ["claude", "codex", "open"]) await both(`${kind}, requests that failed 20 hours apart`, (again, name) => withAgent(kind, "apart-" + kind + again, async ({ H, restart, model, reply, requests }) => {
    const c = agent(H, "reader", kind), clock = Date.now, notices = () => log(H, c).filter((e) => e.method === "chat.notice" && /More than a day/.test(e.params.text)).length; if (model) { H.chats.set(c, { model }); reply(402); } else fail("credit");
    say(H, c, "a", "count tulips"); await ended(H, c, 1); let had, told;
    try {
      Date.now = () => clock() + 20 * 3_600_000; say(H, c, "b", "count roses"); await ended(H, c, 2); had = count(last(requests), "count tulips");
      Date.now = () => clock() + 40 * 3_600_000; if (again) H = restart(); say(H, c, "d", "count lilies"); await ended(H, c, 3); told = notices();
      if (model) reply(200); else fail(); say(H, c, "c", "count daisies"); await ended(H, c, 4);
    } finally { Date.now = clock; }
    const x = last(requests); ok(had === 1 && !x.includes("count tulips") && ["count roses", "count lilies", "count daisies"].every((w) => count(x, w) === 1) && told === 1 && notices() === 1, `${name}: the one over a day old is left out, and the person told once; the others are given`, { had, told, now: notices(), x: x.slice(-700) });
  }));
  for (const kind of ["claude", "codex", "open"]) for (const secs of [30, 90]) await both(`${kind}, a request that is ${secs === 30 ? "over" : "just under"} a day old as the one after it is tried again`, (again, name) => withAgent(kind, "ages-" + kind + secs + again, async ({ H, restart, model, reply, requests }) => {
    const c = agent(H, "reader", kind), clock = Date.now; if (model) { H.chats.set(c, { model }); reply(402); } else fail("credit");
    say(H, c, "a", "count tulips"); await ended(H, c, 1); let told;
    try {
      Date.now = () => clock() + 86_400_000 - secs * 1000; if (model) reply(503, 60); else fail("overloaded"); say(H, c, "b", "count roses"); await ended(H, c, 2); if (again) H = restart();
      if (model) reply(200); else fail(); const at = H.chats.goesOnAt(c).at; Date.now = () => at; H.chats.goesOnNow(c); await ended(H, c, 3); told = log(H, c).filter((e) => e.method === "chat.notice" && /More than a day/.test(e.params.text)).length;
    } finally { Date.now = clock; }
    const x = last(requests), old = secs === 30; ok(count(x, "count tulips") === (old ? 0 : 1) && count(x, "count roses") === 1 && told === (old ? 1 : 0), `${name}: ${old ? "left out, and the person told" : "given with it"}`, { told, x: x.slice(-600) });
  }));
  for (const kind of ["claude", "codex", "open"]) await withAgent(kind, "news-" + kind, async ({ H, model, reply, requests }) => {
    const c = agent(H, "reader", kind), clock = Date.now; if (model) { H.chats.set(c, { model }); reply(402); } else fail("credit");
    wake(H, c, 1); await ended(H, c, 1); if (model) reply(200); else fail();
    try { Date.now = () => clock() + 25 * 3_600_000; say(H, c, "b", "count roses"); await ended(H, c, 2); } finally { Date.now = clock; }
    const x = last(requests); ok(!x.includes("heron") && !log(H, c).some((e) => /More than a day/.test(e.params.text)), `${kind}, only a wake failed, a day ago: it isn't given, and the person isn't asked to send anything again`, x.slice(-500));
  });
  await withAgent("claude", "commands", async ({ H, restart }) => {
    const c = agent(H, "reader", "claude"); fail("credit"); say(H, c, "a", "count tulips"); await ended(H, c, 1);
    say(H, c, "k", "/compact"); await ended(H, c, 2); fail(); say(H, c, "l", "/compact"); await ended(H, c, 3); H = restart();
    say(H, c, "b", "count roses"); await ended(H, c, 4); const x = last(); ok(count(x, "count tulips") === 1, "two commands in between, one of which failed: it goes with the next request", x);
  });
});
await part("words that are no answer, and words said twice", async () => {
  await withAgent("open", "other", async ({ H, model, reply, requests }) => {
    const c = agent(H, "reader", "open"), w = agent(H, "writer"); H.chats.set(c, { model }); reply(200);
    for (let i = 0; i < 4; i++) { say(H, c, "p" + i, `talk ${i} ${"z".repeat(9000)}`); await ended(H, c, i + 1); }
    H.chats.set(c, { model: H.models.add({ provider: "openrouter", model: "x/other", name: "Other", key: "sk-or-v1-0123456789abcdef0123456789abcdef" }).id }); reply(402);
    await H.tools.call(w, "board_post", { title: "Flowers", scope: "group:work", text: "use spring guide @reader" }); await ended(H, c, 5); const had = last(requests).includes("use spring guide");
    const cut = log(H, c).some((e) => /left out to fit/.test(e.params.event?.text ?? "")); H.messages.setAgent(c, { tags: ["others"] }); reply(200); say(H, c, "b", "count roses"); await ended(H, c, 6);
    ok(had && cut && !last(requests).includes("use spring guide"), "open, a turn that only said that earlier messages were left out: what it was given is still unanswered, and not given once the group was left", { had, cut });
  });
  await withAgent("claude", "undo", async ({ H }) => {
    const c = agent(H, "reader", "claude"); say(H, c, "a", "slow start"); await sleep(300); say(H, c, "b", "undo the last change"); say(H, c, "c", "undo the last change"); await ended(H, c, 2);
    ok(count(last(), "undo the last change") === 2, "said twice behind a turn that runs well: twice", last());
  });
  for (const kind of ["claude", "codex"]) for (const how of ["a restart", "the update called off"]) await withAgent(kind, "behind-" + kind + how.length, async ({ H, restart }) => {
    const c = agent(H, "reader", kind); process.env.STUB_TAKE_MS = "1200"; say(H, c, "a", "count tulips"); await sleep(300); delete process.env.STUB_TAKE_MS;
    say(H, c, "b", "undo the last change"); say(H, c, "c", "undo the last change"); H.chats.paused = "updating"; await ended(H, c, 1); const held = log(H, c).some((e) => e.params.reason === "update");
    if (how === "a restart") H = restart(); else { H.chats.paused = null; H.chats.resume(); }
    await ended(H, c, 2); ok(held && count(last(), "undo the last change") === 2, `${kind}, said twice behind a turn that runs, then an update waits, then ${how}: twice`, { held, x: last() });
  });
  for (const kind of ["claude", "codex"]) for (const how of ["a restart", "the update called off"]) for (const more of [1, 2]) await withAgent(kind, "once-more-" + kind + how.length + more, async ({ H, restart }) => {
    const c = agent(H, "reader", kind); process.env.STUB_TAKE_MS = "1200"; say(H, c, "a", "count tulips"); await sleep(300); delete process.env.STUB_TAKE_MS;
    say(H, c, "b", "undo the last change"); say(H, c, "c", "undo the last change"); H.chats.paused = "updating"; await ended(H, c, 1); for (let i = 0; i < more; i++) say(H, c, "d" + i, "undo the last change");
    if (how === "a restart") H = restart(); else { H.chats.paused = null; H.chats.resume(); }
    await ended(H, c, 2); ok(count(last(), "undo the last change") === 2, `${kind}, said twice behind a turn that runs, and ${more === 1 ? "once" : "twice"} more while an update waits, then ${how}: twice`, last());
  });
  for (const kind of ["claude", "codex"]) for (const [k, how] of ["a restart", "the update called off", "no update"].entries()) for (const tried of [false, true]) await withAgent(kind, `signed-out-${kind}${k}${tried}`, async ({ H, restart }) => {
    const c = agent(H, "reader", kind), out = process.env.STUB_OUT, n = tried ? 2 : 1; writeFileSync(out, ""); writeFileSync(out + ".hold", "");
    try { say(H, c, "b", "undo the last change"); await until(() => H.chats.isRunning(c)); await sleep(300); say(H, c, "c", "undo the last change"); rmSync(out + ".hold"); await ended(H, c, 1); if (tried) { H.chats.signedIn(kind); await ended(H, c, 2); } } finally { rmSync(out + ".hold", { force: true }); rmSync(out, { force: true }); }
    const waits = ends(H, c).length === n && ends(H, c).every((e) => e.kind === "signin"); if (k < 2) H.chats.paused = "updating"; say(H, c, "d", "undo the last change"); if (k === 0) H = restart(); if (k === 1) { H.chats.paused = null; H.chats.resume(); }
    await ended(H, c, n + 1); ok(waits && count(last(), "undo the last change") === 2, `${kind}, said twice, not signed in there${tried ? ", also as both are tried" : ""}, and once more (${how}): twice`, { waits, x: last() });
  });
  for (const [kind, fails] of [["claude", "overloaded"], ["codex", "credit"]]) await both(`${kind}, said twice behind a turn that runs, and the next one fails (${fails})`, (again, name) => withAgent(kind, "pair-" + kind + fails + again, async ({ H, restart }) => {
    const c = agent(H, "reader", kind); process.env.STUB_TAKE_MS = "1200"; say(H, c, "a", "count tulips"); await sleep(300); delete process.env.STUB_TAKE_MS;
    say(H, c, "b", `do:${fails} undo that`); say(H, c, "c", `do:${fails} undo that`); await ended(H, c, 2); const had = count(last(), "undo that"); if (again) H = restart();
    if (fails === "overloaded") due(H, c); else say(H, c, "d", `do:${fails} undo that`); await ended(H, c, 3); const then = count(last(), "undo that");
    say(H, c, "e", "count roses"); await ended(H, c, 4); const x = last();
    ok(had === 2 && then === 2 && count(x, "undo that") === 2, `${name}: twice in each turn after it, ${fails === "credit" ? "also when the same is sent once more" : "till one answers"}`, { had, then, x });
  }));
  for (const kind of ["claude", "codex"]) await withAgent(kind, "alike-" + kind, async ({ H }) => {
    const c = agent(H, "reader", kind); H.chats.paused = "updating"; say(H, c, "a", "do:step,overloaded roses"); say(H, c, "b", "do:step,overloaded roses"); H.chats.paused = null; H.chats.resume(); await ended(H, c, 1);
    const first = count(last(), "overloaded roses"); due(H, c); await ended(H, c, 2); ok(first === 1 && count(last(), "overloaded roses") === 1, `${kind}, said twice while an update waits, and it had begun on it: once, and once as it goes on`, last());
  });
});

/** One random conversation. `open` is all the test goes by: what was sent, less what was taken back, less what was answered. */
async function order(kind, seed, { H, restart, model, reply, requests }) {
  let r = Math.imul(seed, 2654435761), open = [], q = 0, left = false, posts = 0, over = [], failed = false, held = false;
  const pick = (l) => l[Math.floor(l.length * ((r = (Math.imul(r, 1664525) + 1013904223) >>> 0) / 2 ** 32))];
  const steps = [], c = agent(H, "reader" + seed, kind), writer = agent(H, "writer" + seed);
  if (model) H.chats.set(c, { model });
  const back = (is) => { over.push(...open.filter(is).map((x) => x.text)); open = open.filter((x) => !is(x)); };
  try {
    for (let i = 0; i < 9; i++) {
      if (i && pick([true, false, false])) { steps.push("restart"); H = restart(); }
      const plan = H.chats.goesOnAt(c), n = ends(H, c).length, text = `flower-${seed}-${i}.`, own = open.filter((x) => x.by);
      // (its provider's filter refused the last turn: only the person's own words are given to it till one of theirs is answered, and what was refused isn't)
      const does = held ? pick(["message", "message", "question", "two alike"]) : pick(["message", "message", "agent", ...(left || posts > 1 ? [] : ["post"]), "question", "two alike", ...(own.length ? ["again", "again"] : []), ...(plan ? ["try", "try"] : ["wake"]),
        ...(open.length ? ["Go on"] : []), ...(open.length && ends(H, c).at(-1).outcome !== "completed" ? ["Stop", "Stop"] : []), ...(open.some((x) => x.q) ? ["dismiss", "dismiss"] : []), ...(open.some((x) => x.group) ? ["leave", "leave"] : [])]);
      const fails = pick(["", "", "overloaded", "overloaded", "limit", "credit", ...(kind === "open" ? ["filter", 400, 401] : []), ...(kind === "codex" ? ["before start"] : [])]);
      steps.push(does);
      if (does === "Stop") { if (!H.chats.interrupt(c, ends(H, c).at(-1).turn)) throw new Error("no Stop"); back(() => true); failed = false; continue; }
      if (does === "dismiss") { const x = pick(open.filter((x) => x.q)); if (!H.chats.dismiss(c, x.q)) throw new Error("not dismissed"); back((y) => y === x); continue; }
      if (does === "leave") { H.messages.setAgent(c, { tags: ["others"] }); left = true; back((x) => x.group); continue; }
      steps.push(String(fails || "answered"));
      if (model) reply({ "": 200, overloaded: 503, limit: 429, credit: 402 }[fails] ?? fails, fails === "overloaded" ? 120 : 0);
      else if (fails) writeFileSync(join(home, "down"), fails); else up();
      const before = model ? 0 : told().length, send = (id, words, more) => { H.chats.send(c, { id: `m${seed}-${i}${id}`, text: words, ...more }); };
      if (does === "message") { open.push({ text, by: "person" }); send("", text); }
      else if (does === "again") { const x = pick(own); send("", x.text, x.by === "person" ? {} : { from: x.by }); }
      else if (does === "two alike") {
        open.push({ text, by: "person" });
        H.chats.paused = "updating"; send("a", text); send("b", text);
        H.chats.paused = null; H.chats.resume();
      }
      else if (does === "agent") { open.push({ text, by: "writer" + seed }); send("", text, { from: "writer" + seed }); }
      else if (does === "post") { posts++; open.push({ text, group: true }); const said = await H.tools.call(writer, "board_post", { title: `Flowers ${seed} ${i}`, scope: "group:work", text: `${text} @reader${seed}` }); if (said.isError) throw new Error(said.text); }
      else if (does === "question") { const id = `q${++q}`; H.chats.ask(c, [{ text: "Which one? " + i }]); open.push({ text, q: id }); H.chats.answer(c, id, { id: `m${seed}-${i}`, text }); }
      else if (does === "wake") H.chats.wake(c, { id: `w${seed}-${i}`, text: `[watch] drum-${seed}-${i}.` });
      else if (does === "Go on") send("", GO);
      else due(H, c);
      // (all that was wanted may have been taken back: then there's nothing to try)
      if (!open.length && does === "try") { await until(() => !H.chats.goesOnAt(c) && !H.chats.isRunning(c), 5000); continue; }
      if (!await until(() => ends(H, c).length > n && !H.chats.isRunning(c), 15_000)) throw new Error("no turn");
      const given = model ? requests.at(-1) : told().slice(before).findLast((x) => [H.chats.get(c).meta.session, H.chats.get(c).meta.thread].includes(x.id))?.text, all = model ? JSON.stringify(given) : given ?? "", last = model ? JSON.stringify(given.findLast((m) => m.role === "user")) : all;
      // (a program with a record of its own is woken without them: they go with the next message)
      const without = does === "wake" && kind !== "open";
      for (const x of open) if (count(all, x.text) !== (without ? 0 : 1)) throw new Error(`${x.text} ${count(all, x.text)} times`);
      for (const x of over) if (count(last, x)) throw new Error(`${x} though it was over`);
      if (!fails && !without || fails === "filter") back(() => true);
      held = fails === "filter" || held && !!fails;
    }
    return null;
  } catch (e) { return { seed, why: String(e.message), steps: steps.join(", ") }; }
}

const from = Number(process.env.S0 ?? 1), to = Number(process.env.S1 ?? 12);
for (const kind of ["open", "codex", "claude"]) if ((process.env.KIND ?? kind) === kind) await part(kind, () => withAgent(kind, "orders", async (x) => {
  const wrong = [], its = { ...x, restart: () => (its.H = x.restart()) };
  for (let seed = from; seed <= to; seed++) { const w = await order(kind, seed, its); if (w) wrong.push(w); }
  ok(!wrong.length, `${kind}: whatever fails, each turn has every request that nobody answered, once, and none that was stopped, dismissed or for a group that was left`, { wrong: wrong.length, first: wrong.sort((a, b) => a.steps.length - b.steps.length).slice(0, 4) });
}));
await done();
