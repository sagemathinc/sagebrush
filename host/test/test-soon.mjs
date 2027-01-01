// When another agent's message is given: an urgent one at once, also into a running turn; one that isn't marked as the turn
// ends, and into it after a while; one marked low with the next message, and by itself only after a longer while. The person's
// words and wakes wait for none of them (host/src/chats/chats.ts SOON). Whole hosts, with stand-ins for the agents' programs.
//   bun host/test/test-soon.mjs
// ci: checks.1 order=112 runner=bun
import "../../web/own-home.mjs";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startHost } from "../src/main.ts";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done, part } = check("soon", { atOnce: 1 });
const home = tempHome("sbso-"), STUBS = new URL("./stubs/", import.meta.url).pathname, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
for (const x of ["claude", "codex"]) chmodSync(join(STUBS, x), 0o755);
Object.assign(process.env, { STUB_LOG: join(home, "stub.log"), CLAUDE_CONFIG_DIR: join(home, "cc"), CODEX_HOME: join(home, "cx"), SB_OPENMODEL_RETRY_MS: "20" });
const SOON_T = { normal: 2500, low: 5000, lowIdle: 3000 }, asked = [];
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
const agent = (kind, name) => { const c = H.chats.create(kind, name).id; if (kind === "open") H.chats.set(c, { model: (H.models.list()[0] ?? H.models.add({ provider: "openrouter", model: "a/b", name: "a", key: "sk-or-v1-0123456789abcdef0123" })).id }); H.messages.setAgent(c, { handle: name, tags: ["t"] }); return c; };
const idle = (c) => until(() => !H.chats.isRunning(c), 20_000), its = (c) => H.chats.list().find((x) => x.id === c), waits = (c) => its(c).filterHeld?.waits;
const turn = async (c, text) => { const k = ends(c).length; H.chats.send(c, { id: `p${++n}`, text }); await until(() => ends(c).length > k && !H.chats.isRunning(c), 20_000); return ends(c).at(-1); };
const send = async (from, to, text, priority) => String(await H.messages.send(from, to, text, undefined, undefined, undefined, priority ? { priority } : {}));
/** all that any agent's program, or the open model's provider, was given, each time */
const given = () => [...(existsSync(`${process.env.STUB_LOG}.told`) ? readFileSync(`${process.env.STUB_LOG}.told`, "utf8").trim().split("\n") : []), ...asked];
const last = (kind) => (kind === "open" ? asked.at(-1) : readFileSync(`${process.env.STUB_LOG}.told`, "utf8").trim().split("\n").at(-1));
const hostSaid = (c) => evs(c, "chat.message").filter((e) => e.params.author === "host").map((e) => e.params.text);

// (the stand-in for Codex notes what goes into a running turn among its calls)
const into = () => readFileSync(process.env.STUB_LOG, "utf8").trim().split("\n").filter((x) => x.includes('"turn/steer"'));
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
  await send(B, a, "a second leaf", "low"); k = ends(A).length; ok(H.chats.wake(A, { id: `wk-${kind}`, text: "the clock struck" }) === true, "a wake isn't held up by it"); await until(() => ends(A).length > k); await idle(A); ok(has("the clock struck").length === 1 && !has("the clock struck")[0].includes("second leaf"), "…nor given with it");
  await send(B, a, "a leaf too", "normal"); await until(() => has("a leaf too").length); await idle(A); ok(has("a second leaf").length === 1 && has("a leaf too")[0].includes("a second leaf"), "it goes with another agent's", has("a leaf too"));
  t0 = Date.now(); await send(B, a, "a third leaf", "low"); ok(await until(() => has("a third leaf").length, 6000) && Date.now() - t0 > 2700, "and by itself after its time", Date.now() - t0); await idle(A);
  await send(B, a, "a fourth leaf", "low"); await H.stop(); await sleep(100); H = boot(kind); await sleep(400); ok(!has("a fourth leaf").length, "over a restart it waits on"); ok(await until(() => has("a fourth leaf").length, 6000), "…and goes then"); await idle(A);
  ok(["north wind", "east wind", "a fire", "south wind", "a leaf too", "a second leaf", "a third leaf", "a fourth leaf"].every((x) => has(x).length === 1), "each was given once");
  await H.stop();
});

await part("past its number of turns a day", async () => {
  H = boot("many", { turns: { limits: { each: 2, everyMs: 60_000 } } }); const A = agent("claude", "much-a"), B = agent("claude", "much-b");
  for (let i = 0; i < 2; i++) { const k = ends(A).length; await send(B, "much-a", `number ${i}`); await until(() => ends(A).length > k); await idle(A); }
  await sleep(200); const l = evs(A, "chat.notice").map((e) => e.params.text); ok(l.length === 1 && /^This agent has begun 2 turns in 24 hours that you didn't start\. .* comes together, one turn every 1 minutes\. Nothing is lost/.test(l[0]), "the chat says that what others send comes together from now on", l);
  const k = ends(A).length; await send(B, "much-a", "number 3"); await sleep(400); ok(ends(A).length === k && its(A).queued === 1, "…and so it does", its(A)); await H.stop();
});

server.stop(true);
done();
