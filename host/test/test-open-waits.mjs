// ci: checks.1 order=113 runner=bun
// A message that waits for an open model's next turn, and the host stops as that turn is to begin: it's given after the
// restart, once. (The turn before has ended, but its session is still closing: till then the next one hasn't begun.)
import "../../web/own-home.mjs";
import { cpSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { startHost } from "../src/main.ts";
import { check, tempHome, until } from "./kit.mjs";

const home = tempHome(), { ok, done } = check("open-waits");
const asked = [];
const server = Bun.serve({
  port: 0, hostname: "127.0.0.1",
  async fetch(req) {
    if (req.method === "GET") return Response.json({ data: [] });
    asked.push(JSON.stringify((await req.json()).messages));
    const piece = (x) => `data: ${JSON.stringify({ id: "c1", object: "chat.completion.chunk", created: 1, model: "m", ...x })}\n\n`;
    return new Response(piece({ choices: [{ index: 0, delta: { role: "assistant", content: "Done." }, finish_reason: null }] }) + piece({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] }) + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });
  },
});
const work = join(home, "work"); mkdirSync(work, { recursive: true });
const start = (name) => startHost({ soon: { normal: 0 }, dir: join(home, name), work, name: "host", port: 0, origins: [], site: "https://sagebrush.space/", openModels: { openRouterBase: `http://127.0.0.1:${server.port}/api/v1` } });
const events = (l) => l.after(0, 1e9), ended = (l) => events(l).filter((e) => e.params.event?.type === "turn_finished").length;
const states = (l, id) => events(l).filter((e) => e.method === "chat.receipt" && e.params.id === id).map((e) => e.params.state);
const held = () => { let go; const p = new Promise((r) => (go = r)); return { p, go }; };
const times = (word) => asked.filter((x) => x.includes(word)).length;

const H = start("state"), model = H.models.add({ provider: "openrouter", model: "deepseek/deepseek-v4.1-flash", key: "sk-or-v1-" + "0123456789abcdef".repeat(2) }).id;
const chat = (title) => { const { id } = H.chats.create("open", title); H.chats.set(id, { model }); return { id, l: H.chats.get(id) }; };
/** a conversation whose first turn is over, and whose second, for `ids`, is to begin once `go` is called */
async function between(title, ids) {
  const { id, l } = chat(title), first = held(), next = held();
  H.chats.openModels.last.set(id, first.p);
  H.chats.send(id, { id: "first", text: "first" });
  for (const x of ids) H.chats.send(id, { id: x, text: `word-${x}` });
  H.chats.openModels.last.set(id, next.p);
  first.go();
  await until(() => ended(l) === 1 && H.chats.isRunning(id));
  return { id, l, go: next.go };
}

{
  const { id, l, go } = await between("stopped in between", ["waits", "waits-too"]);
  ok(!times("word-waits") && !events(l).some((e) => e.params.event?.type === "turn_started" && e.params.messages?.includes("waits")), "(the second turn is on its way, and hasn't begun)");
  cpSync(join(home, "state"), join(home, "killed"), { recursive: true });
  const B = start("killed");
  await until(() => B.chats.isRunning(id) || times("word-waits"), 3000);
  await until(() => !B.chats.busy(), 15_000);
  const b = B.chats.get(id);
  ok(times("word-waits") === 1 && asked.at(-1).includes("word-waits-too"), "the host killed just then: after the restart what waited is given, once, all of it", { asked: times("word-waits"), states: states(b, "waits") });
  ok(B.chats.send(id, { id: "waits", text: "word-waits" }) === "duplicate", "…and sent again by its page, it isn't taken twice");
  B.stop();
  cpSync(join(home, "killed"), join(home, "again"), { recursive: true });
  const n = asked.length, C = start("again"); await until(() => !C.chats.busy(), 5000);
  ok(asked.length === n, "…nor given by the start after that", asked.length - n);
  C.stop();
  go();
  await until(() => ended(l) === 2);
  const at = events(l).find((e) => e.params.event?.type === "turn_started" && e.params.messages?.includes("waits"));
  ok(states(l, "waits").join() === "queued,started" && events(l).find((e) => e.method === "chat.receipt" && e.params.id === "waits" && e.params.state === "started").seq > at?.seq, "not stopped: it's said to have started once its turn has", states(l, "waits"));
}
{
  // ---- the whole way: another agent's message, the host killed at the worst moment, and off for 30 hours
  const { id, l, go } = await between("an agent's, for long", []), hour = 3_600_000, clock = Date.now;
  for (const [x, wrote] of [["old", clock() - 2 * hour], ["new", clock()]]) H.chats.send(id, { id: x, text: `word-${x}-agent`, from: "docs", wrote });
  H.chats.send(id, { id: "own", text: "word-own-person" });
  cpSync(join(home, "state"), join(home, "long"), { recursive: true });
  try {
    Date.now = () => clock() + 30 * hour;
    const n = asked.length, B = start("long"); await until(() => times("word-old-agent"), 5000); await until(() => !B.chats.busy(), 15_000);
    const x = asked.at(-1) ?? "", at = [x.indexOf("written 32 hours ago ("), x.indexOf("word-old-agent"), x.indexOf("written 30 hours ago ("), x.indexOf("word-new-agent")];
    ok(asked.length === n + 1 && at.every((v, i) => v > (at[i - 1] ?? 0)), "an agent's messages, the host killed as they're to be given and off for 30 hours: they come once, in one turn, the oldest first, each with its age", [asked.length - n, at]);
    ok(!times("word-own-person") && states(B.chats.get(id), "own").at(-1) === "dropped", "…the person's own of the day before doesn't run by itself, and is said to be dropped", states(B.chats.get(id), "own"));
    B.stop();
    const C = start("long"); await until(() => !C.chats.busy(), 5000);
    ok(asked.length === n + 1 && C.chats.send(id, { id: "old", text: "word-old-agent", from: "docs" }) === "duplicate", "…nor again at the start after that, or sent once more", asked.length - n);
    C.stop();
  } finally { Date.now = clock; }
  go(); await until(() => ended(l) === 2);
}
{
  // (the log as it is between the turn's start and that word)
  const { id, l, go } = await between("right after", ["after"]), was = l.append.bind(l);
  l.append = (method, params, ...x) => { const r = was(method, params, ...x); if (params.event?.type === "turn_started" && params.messages?.includes("after")) cpSync(join(home, "state"), join(home, "after"), { recursive: true }); return r; };
  go();
  await until(() => ended(l) === 2);
  delete l.append;
  const n = times("word-after"), B = start("after"); await until(() => !B.chats.busy(), 5000);
  // (the provider was asked nothing yet, so the model had nothing: it's given then, as before)
  ok(n === 1 && times("word-after") - n === 1 && B.chats.send(id, { id: "after", text: "word-after" }) === "duplicate", "killed as the turn began, before the model was asked anything: asked once after the restart, not twice", times("word-after") - n);
  B.stop();
}
{
  const { id, l, go } = await between("the person stops it", ["stopped"]);
  H.chats.interrupt(id); go();
  await until(() => !H.chats.isRunning(id));
  ok(states(l, "stopped").at(-1) === "dropped" && !times("word-stopped"), "the person's Stop just then: it's dropped, and said to be", states(l, "stopped"));
}
H.stop(); server.stop(true);
await done();
