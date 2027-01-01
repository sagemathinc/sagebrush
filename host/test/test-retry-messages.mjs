// What reaches the agent after a turn and its retries.
//   bun host/test/test-retry-messages.mjs
// ci: checks.1 order=63 runner=bun
import "../../web/own-home.mjs";
import { chmodSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startHost } from "../src/main.ts";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done, part } = check("retry-messages", { atOnce: 4 });
const home = tempHome(), STUBS = new URL("./stubs/", import.meta.url).pathname;
for (const x of ["claude", "codex"]) chmodSync(join(STUBS, x), 0o755);
Object.assign(process.env, { STUB_LOG: join(home, "stub.log"), STUB_DOWN: join(home, "down"), STUB_OUT: join(home, "out"), CODEX_HOME: join(home, "codex"), CLAUDE_CONFIG_DIR: join(home, "claude") });
const start = (dir, goesOn) => startHost({ dir: join(home, dir), name: "Studio", work: join(home, `${dir}-w`), port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {}, watches: { every: { batch: 80, tick: 100 } }, goesOn: { blocked: 50, limit: 100, ...goesOn } });
const down = () => writeFileSync(join(home, "down"), ""), up = () => rmSync(join(home, "down"), { force: true });
let n = 0;
const agent = (H, handle, kind = "claude") => { const { id } = H.chats.create(kind, `the ${handle} chat`), r = H.messages.setAgent(id, { handle, tags: ["work"] }); if (!r.ok) throw new Error(r.why); return id; };
const send = async (H, from, to, text, more = {}) => (await H.tools.call(from, "send_message", { to, text, ...more })).text;
const person = (H, chat, text) => H.chats.send(chat, { id: `p${++n}`, text });
const log = (H, chat) => H.chats.get(chat).after(0, 100_000);
const ends = (H, chat) => log(H, chat).filter((e) => e.params.event?.type === "turn_finished").map((e) => ({ t: e.t, turn: e.params.turn_id, ...e.params.event }));
const ended = (H, chat, k) => until(() => ends(H, chat).length >= k && !H.chats.isRunning(chat), 15_000);
/** What the agents' programs were given, in order; `c`: that conversation's alone. */
const told = (H, c) => { const of = c && H.chats.get(c).meta; return readFileSync(`${process.env.STUB_LOG}.told`, "utf8").split("\n").slice(0, -1).map((l) => JSON.parse(l)).filter((x) => !of || x.id === of.session || x.id === of.thread).map((x) => x.text); };
const once = (s, words) => s.split(words).length === 2;
const five = { waits: [80, 80, 80, 80, 80] };

await part("Codex after five retries", async () => {
  for (const step of [true, false]) for (const by of ["person", "peer"]) for (const restart of [false, true]) {
    const boot = () => start([step, by, restart].join("-"), five);
    let H = boot();
    try {
      const c = agent(H, "builder", "codex"), peer = agent(H, "friend");
      H.watches.setPaused(true);
      if (!step) down();
      person(H, c, (step ? "do:step,overloaded " : "") + "build the bridge");
      await ended(H, c, 1);
      down();
      H.watches.setPaused(false);
      await ended(H, c, 6);
      up();
      if (restart) { H.stop(); H = boot(); }
      H.watches.setPaused(true);
      const before = told().length, follow = "also check the output";
      if (by === "peer") await send(H, peer, "builder", follow);
      else person(H, c, follow);
      await ended(H, c, 7);
      const input = told()[before] ?? "", tries = ends(H, c).slice(0, 6).map((e) => e.again?.n);
      const missed = input.includes("is still unanswered: the turn it was given to failed"), made = input.includes("make (done)");
      ok(tries.join() === "1,2,3,4,5," && once(input, "build the bridge") && once(input, follow) &&
        (step ? !missed && made && input.includes("commands may have run") : missed && !made),
        "Codex" + (step ? " sees the completed command and a caution about repeating it" : " hears that the request is still unanswered") +
        " when the " + by + " writes" + (restart ? " after restart" : ""), { tries, input: input.slice(-550) });
    } finally { up(); H.stop(); }
  }
});

/** Keep all attempts at one HTTP request together, even when the provider is asked several times in a turn. */
async function provider(run, free = false, dir = "host") {
  process.env.SB_OPENMODEL_RETRY_MS = "10";
  let status, seconds;
  const requests = [];
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(req) {
    if (!req.url.endsWith("/chat/completions")) return Response.json({ data: [] });
    requests.push(JSON.stringify((await req.json()).messages));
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

for (const first of [503, 429]) await part("what is still wanted after HTTP " + first, () => provider(async ({ H, chat, restart, reply, requests }) => {
  for (const second of [401, 403, "filter", 429, 503]) for (const how of ["dismissed", "replaced", "expired"]) for (const reboot of [false, true]) {
    const c = chat(), task = "check the comet", follow = "count the stars", clock = Date.now;
    H.chats.o.works = () => true;
    reply(first, 120);
    if (how === "expired") H.chats.send(c, { id: "ap-sky", text: task, from: "friend@elsewhere", away: { host: "elsewhere", until: clock() + 3_600_000 } });
    else {
      H.chats.ask(c, [{ text: "What shall I do?" }]);
      H.chats.answer(c, "q1", { id: "sky", text: task });
    }
    await ended(H, c, 1);
    const sent = once(requests[0] ?? "", task);
    reply(second, second === 503 ? 120 : 0);
    due(H, c);
    await ended(H, c, 2);
    const retried = once(requests[0] ?? "", task);
    if (reboot) H = restart();
    H.chats.o.works = () => true;
    reply(200);
    try {
      if (how === "expired") Date.now = () => clock() + 3_700_000;
      if (how === "dismissed" && !H.chats.dismiss(c, "q1")) throw new Error("no open question");
      if (how === "replaced") H.chats.answer(c, "q1", { id: "stars", text: follow });
      else person(H, c, follow);
      await ended(H, c, 3);
    } finally { Date.now = clock; }
    const input = requests[0] ?? "";
    ok(sent && retried && requests.length === 1 && once(input, follow) && !input.includes(task),
      "after " + first + " then " + second + " the next request leaves out work that was " + how + (reboot ? " after restart" : ""),
      { sent, retried, input: input.slice(-450) });
  }
}, first === 429));

await part("commands during a pause", async () => {
  for (const reboot of [false, true]) {
    const boot = () => start("pause-" + reboot, { waits: [300] });
    let H = boot();
    try {
      const c = agent(H, "garden");
      H.watches.setPaused(true);
      down();
      person(H, c, "count red tulips");
      await ended(H, c, 1);
      up();
      writeFileSync(process.env.STUB_OUT, "");
      H.watches.setPaused(false);
      await ended(H, c, 2);
      H.watches.setPaused(true);
      rmSync(process.env.STUB_OUT);
      H.chats.signedIn("claude");
      if (reboot) { H.stop(); H = boot(); }
      const before = told().length;
      person(H, c, "/compact");
      await ended(H, c, 3);
      const paused = told().slice(before);
      H.watches.setPaused(false);
      await ended(H, c, 4);
      const all = told().slice(before), events = ends(H, c);
      ok(events[1]?.kind === "signin" && paused.length === 1 && paused[0] === "/compact" &&
        all.length === 2 && once(all[1], "count red tulips") && events[3]?.outcome === "completed",
        "Claude runs /compact on its own and continues the task when wake-ups resume" + (reboot ? " after restart" : ""),
        { paused, kinds: events.map((e) => e.kind ?? e.outcome), all });
    } finally { up(); rmSync(process.env.STUB_OUT, { force: true }); H.stop(); }
  }
});

async function withAgent(kind, dir, run) {
  if (kind === "open") return provider(run, false, dir);
  const boot = () => start(dir, { waits: Array(5).fill(60_000) });
  let H = boot();
  const restart = () => { H.stop(); H = boot(); return H; };
  try { await run({ H, restart }); }
  finally { up(); H.stop(); }
}

for (const kind of ["claude", "codex", "open"]) await part(kind + " and the last try", async () => {
  for (const reboot of [false, true]) await withAgent(kind, "count-" + reboot, async ({ H, restart, model, reply, requests }) => {
    const c = agent(H, "reader", kind), peer = agent(H, "writer");
    if (model) { H.chats.set(c, { model }); reply(503, 120); }
    else down();
    person(H, c, "count the chairs");
    await ended(H, c, 1);
    for (let k = 1; k <= 5; k++) {
      due(H, c);
      await ended(H, c, k + 1);
    }
    if (reboot) H = restart();
    await send(H, peer, "reader", "check the tables");
    await ended(H, c, 7);
    const waiting = H.chats.goesOnAt(c);
    const peerInput = (requests ?? told(H, c)).at(-1) ?? "";
    person(H, c, "count the stools");
    await ended(H, c, 8);
    if (kind !== "claude") {
      const input = (requests ?? told(H, c)).at(-1) ?? "";
      ok(once(peerInput, "count the chairs") && once(peerInput, "check the tables") &&
        once(input, "count the chairs") && once(input, "check the tables") && once(input, "count the stools"),
        kind + " carries both unanswered requests into the person's next turn" + (reboot ? " after restart" : ""),
        { input: input.slice(-480) });
    }
    const events = ends(H, c), tries = events.map((e) => e.again?.n);
    ok(events.every((e) => e.kind === "overloaded") && !waiting && tries.join() === "1,2,3,4,5,,,1",
      kind + " starts a new set of retries only when the person writes" + (reboot ? " after restart" : ""), { tries, waiting });
  });
});

for (const free of [false, true]) await part("provider waits on " + (free ? "a free model" : "a paid model"), () => provider(async ({ H, chat, restart, reply, requests }) => {
  for (const reboot of [false, true]) for (const by of ["person", "peer"]) {
    const c = chat(), start = Date.now(), waits = [];
    for (const [i, code] of [503, 429, 503].entries()) {
      reply(code, i ? 100 : 600);
      const text = ["check the pier", "and the harbour", "and the boats"][i];
      if (i && by === "peer") H.chats.send(c, { id: "harbour-" + i, text, from: "friend" });
      else person(H, c, text);
      await ended(H, c, i + 1);
      if (!requests[0]?.includes(text)) throw new Error("provider did not receive " + text);
      waits.push(H.chats.goesOnAt(c)?.at - start);
      if (i === 1 && reboot) H = restart();
    }
    const kinds = ends(H, c).map((e) => e.kind);
    ok(kinds.join() === (free ? "overloaded,overloaded,overloaded" : "overloaded,limit,overloaded") && waits[0] >= 600_000 && waits[2] >= waits[0],
      "the longer Retry-After holds across HTTP 429 and messages from the " + by + (reboot ? " after restart" : "") + (free ? " on a free model" : " on a paid model"),
      { waits, kinds });
  }
}, free));

await part("a request sent again", () => provider(async ({ H, chat, restart, reply, requests }) => {
  for (const reboot of [false, true]) for (const answer of [false, true]) {
    const c = chat(), text = "purple", seen = [];
    if (answer) H.chats.ask(c, [{ text: "Which colour?" }]);
    for (const [i, code] of [429, 429, 200].entries()) {
      if (reboot && i) H = restart();
      reply(code);
      if (answer) H.chats.answer(c, "q1", { id: "colour", text });
      else person(H, c, text);
      await ended(H, c, i + 1);
      seen.push(requests.map((s) => s.split(text).length - 1));
    }
    const results = ends(H, c).map((e) => e.kind ?? e.outcome);
    ok(results.join() === "limit,limit,completed" && seen.every((counts) => counts.length && counts.every((n) => n === 1)),
      "each HTTP attempt has one copy of " + (answer ? "an answer with the same id" : "a message sent again") + (reboot ? " across restarts" : ""),
      { results, seen });
  }
}));

for (const kind of ["codex", "open"]) await part(kind + " and group posts", async () => {
  for (const reboot of [false, true]) for (const how of ["agent", "person", "edited"]) {
    await withAgent(kind, how + reboot, async ({ H, model, reply, restart, requests }) => {
      const c = agent(H, "reader", kind), writer = agent(H, "writer");
      const before = "purple petunias", after = "yellow daisies", device = { device: "phone" };
      // (an open model has the board only where the person switched that on for it)
      if (model) { H.models.set(model, { readNotes: true }); H.chats.set(c, { model }); reply(503, 120); }
      else down();
      let post;
      if (how === "agent") {
        const result = await H.tools.call(writer, "board_post", { title: "Flowers", scope: "group:work", text: before + " @reader" });
        if (result.isError) throw new Error(result.text);
      } else {
        post = H.board.personPost({ title: "Flowers", scope: "group:work", text: before }, device).post;
        person(H, c, "check the garden");
      }
      await ended(H, c, 1);
      const input = () => (requests ?? told(H, c)).at(-1) ?? "";
      const sent = input().includes(before);
      if (!H.messages.setAgent(c, { tags: ["others"] }).ok) throw new Error("couldn't leave the group");
      if (how === "edited" && !H.board.personChange(post.id, { text: after }, device).ok) throw new Error("couldn't edit the post");
      if (reboot) H = restart();
      if (model) reply(200);
      else up();
      const count = model ? 0 : told(H, c).length;
      if (H.chats.goesOnAt(c)) due(H, c);
      const settled = await until(() => !H.chats.isRunning(c) && !H.chats.goesOnAt(c), 5000);
      const next = (requests ?? told(H, c)).slice(count);
      // (…and whoever wrote it hears that it didn't arrive after all)
      if (how === "agent") {
        const heard = () => log(H, writer).filter((e) => e.method === "chat.message" && e.params.author === "host").map((e) => e.params.text), its = await until(() => heard().find((s) => s.includes("@reader never got your message")), 10_000);
        ok(!!its && its.includes("you two aren't both in the group it was for any more"), kind + " left the group: the writer is told that its post didn't arrive" + (reboot ? ", with restart" : ""), heard().map((s) => s.slice(-400)));
      }
      ok(sent && settled && !next.some((s) => s.includes(before) || s.includes(after)) &&
        (how === "agent" || next.some((s) => s.includes("check the garden"))),
        kind + " leaves the group's post out after the reader leaves the group, " + how + (reboot ? " with restart" : ""),
        { sent, next: next.map((s) => s.slice(-450)) });
    });
  }
});

await part("open and group posts, not switched on", () => withAgent("open", "unticked", async ({ H, model, reply, requests }) => {
  const c = agent(H, "reader", "open"), seen = [];
  H.chats.set(c, { model }); reply(503, 120);
  H.board.personPost({ title: "Flowers", scope: "group:work", text: "purple petunias" }, { device: "phone" });
  person(H, c, "check the garden"); await ended(H, c, 1); seen.push(requests.at(-1) ?? "");
  if (!H.messages.setAgent(c, { tags: ["others"] }).ok) throw new Error("couldn't leave the group");
  reply(200); person(H, c, "water the roses"); await ended(H, c, 2); seen.push(requests.at(-1) ?? "");
  ok(seen[0].includes("check the garden") && seen[1].includes("water the roses") && !seen.some((s) => s.includes("purple petunias")),
    "an open model without the board switched on: nothing of the group's post, before and after it leaves the group", seen.map((s) => s.slice(-450)));
}));

await part("a new message between the answer and its withdrawal", () => provider(async ({ H, chat, restart, reply, requests }) => {
  for (const first of [401, 403, "filter"]) for (const second of [429, 503]) for (const replace of [false, true]) {
    const c = chat(), task = "check the comet", follow = "count the stars";
    reply(first);
    H.chats.ask(c, [{ text: "What shall I do?" }]);
    H.chats.answer(c, "q1", { id: "sky", text: task });
    await ended(H, c, 1);
    const sent = once(requests[0] ?? "", task);
    reply(second, 120);
    person(H, c, "look for birds");
    await ended(H, c, 2);
    const between = requests[0]?.includes("look for birds");
    H = restart();
    reply(200);
    if (replace) H.chats.answer(c, "q1", { id: "stars", text: follow });
    else {
      if (!H.chats.dismiss(c, "q1")) throw new Error("no open question");
      person(H, c, follow);
    }
    await ended(H, c, 3);
    const input = requests[0] ?? "";
    ok(sent && between && requests.length === 1 && once(input, follow) && !input.includes(task),
      "after " + first + " then " + second + " the next request leaves out the " + (replace ? "replaced" : "dismissed") + " answer",
      { sent, between, input: input.slice(-450) });
  }
}));
await done();
