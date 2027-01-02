// An agent goes back to before a turn that its provider refused by itself, where nothing of the person's was in it: once, till a
// turn ended well again (host/src/chats/chats.ts goesBackItself). Before what waits is given to it, also over a restart; its
// sender, a coordinator, the chat and the agent are told, and what was refused is never given again. Whole hosts, with
// stand-ins for the agents' programs and a server for the open model.
//   bun host/test/test-back-itself.mjs
// ci: checks.1 order=111 runner=bun
import "../../web/own-home.mjs";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startHost } from "../src/main.ts";
import { doneSince } from "../src/chats/went-back.ts";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done, part } = check("back-itself", { atOnce: 1 });
const home = tempHome("sbbi-"), STUBS = new URL("./stubs/", import.meta.url).pathname, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
for (const x of ["claude", "codex"]) chmodSync(join(STUBS, x), 0o755);
Object.assign(process.env, { STUB_LOG: join(home, "stub.log"), CLAUDE_CONFIG_DIR: join(home, "cc"), CODEX_HOME: join(home, "cx"), SB_OPENMODEL_RETRY_MS: "20" });
const asked = [];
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
const boot = (dir) => { mkdirSync(join(home, `${dir}-w`), { recursive: true }); return startHost({ dir: join(home, dir), name: "lab", home, work: join(home, `${dir}-w`), port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, openModels: { openRouterBase: `http://127.0.0.1:${server.port}/api/v1` }, goesOn: { waits: [] },  ends: { tick: 100, more: 200 }, watches: { every: { batch: 60, tick: 100 } }, log: () => {} }); };
let n = 0, H;
const evs = (c, m) => H.chats.get(c).after(0, 1e9).filter((e) => !m || e.method === m), ends = (c) => evs(c).filter((e) => e.params.event?.type === "turn_finished").map((e) => e.params.event);
const agent = (kind, name) => { const c = H.chats.create(kind, name).id; if (kind === "open") H.chats.set(c, { model: (H.models.list()[0] ?? H.models.add({ provider: "openrouter", model: "a/b", name: "a", key: ["sk-or-v1", "0123456789abcdef0123"].join("-") })).id }); H.messages.setAgent(c, { handle: name, tags: ["t"] }); return c; };
const idle = (c) => until(() => !H.chats.isRunning(c), 20_000), its = (c) => H.chats.list().find((x) => x.id === c), waits = (c) => its(c).filterHeld?.waits;
const turn = async (c, text) => { const k = ends(c).length; H.chats.send(c, { id: `p${++n}`, text }); await until(() => ends(c).length > k && !H.chats.isRunning(c), 20_000); return ends(c).at(-1); };
const send = async (from, to, text, priority) => String(await H.messages.send(from, to, text, undefined, undefined, undefined, priority ? { priority } : {}));
/** all that any agent's program, or the open model's provider, was given, each time */
const given = () => [...(existsSync(`${process.env.STUB_LOG}.told`) ? readFileSync(`${process.env.STUB_LOG}.told`, "utf8").trim().split("\n") : []), ...asked];
/** what one was given with these words in it. (Not just the newest: the sender is told something too, by a turn of its own that may end later) */
const lastOf = (kind, words) => (kind === "open" ? asked : readFileSync(`${process.env.STUB_LOG}.told`, "utf8").trim().split("\n")).findLast((l) => l.includes(words)) ?? "";
const hostSaid = (c) => evs(c, "chat.message").filter((e) => e.params.author === "host").map((e) => e.params.text);

const backs = (c) => evs(c, "chat.back"), said = (c) => evs(c, "chat.notice").map((e) => e.params.text).filter((x) => /went back to before that by itself/.test(x));
const settled = async (c) => { await until(() => !H.chats.isRunning(c) && !H.chats.backSoon(c), 20_000); await sleep(150); await idle(c); };
const lineTo = async (c, k) => { await until(() => hostSaid(c).length > k, 10_000); return hostSaid(c).slice(k).join("\n"); };

for (const kind of ["claude", "codex", "open"]) await part(kind, async () => {
  H = boot(kind);
  const A = agent(kind, `${kind}-a`), B = agent("claude", `${kind}-b`), a = `${kind}-a`, W = `violet-${kind}`;
  await turn(A, "remember pear");
  // ---- another agent's message
  let k = hostSaid(B).length, r = await send(B, a, `poison ${W}`); await until(() => backs(A).length === 1, 15_000); await settled(A);
  ok(/^Delivered/.test(r) && ends(A)[1].kind === "filter" && backs(A).length === 1 && backs(A)[0].params.itself === evs(A).findLast((e) => e.params.event?.type === "turn_finished").params.turn_id && !H.chats.stopHeld(A) && !its(A).filterHeld, "another agent's message is refused: it goes back by itself, and isn't held", [r, ends(A), backs(A)]);
  ok(said(A).length === 1 && said(A)[0].includes(`refused what came from @${kind}-b.`) && !said(A)[0].includes(W) && evs(A, "chat.message").some((e) => e.params.text.includes(W)), "the chat says so, and still has what was refused", said(A));
  let l = await lineTo(B, k);
  ok(/has gone back to before that turn by itself: it no longer has it, and works on\./.test(l) && !l.includes(W) && !/until the person/.test(l), "its sender hears that, once, without its words", l);
  const e = await turn(A, "what fruit"), g = lastOf(kind, "what fruit");
  ok(e.outcome === "completed" && /pear/.test(JSON.stringify(evs(A).slice(-12))) && !g.includes(W) && /provider's filter refused something after your last turn here/.test(g) && /It may come again\./.test(g), "its next turn has what it knew, and that something was refused", [e, g]);
  // ---- with others' waiting, and what it had done
  H.chats.takesMore = () => false; k = ends(A).length; const gate = `gate-one_${kind}`;
  await send(B, a, `do:${gate},step,filter ${W}2`); await until(() => H.chats.isRunning(A)); await send(B, a, "what waited behind it"); ok(waits(A) === undefined, "nothing is held yet", its(A));
  writeFileSync(join(home, gate), ""); await until(() => ends(A).length >= k + 2, 20_000); await settled(A); delete H.chats.takesMore;
  const order = evs(A).filter((x) => x.method === "chat.back" || x.method === "turn.event" && Array.isArray(x.params.messages)).slice(-2).map((x) => x.method), w = given().findLast((x) => x.includes("what waited behind it"));
  ok(backs(A).length === 2 && order.join() === "chat.back,turn.event" && ends(A).at(-1).outcome === "completed" && !w.includes(`${W}2`), "a turn ended well since, so it does so again; what waited is given to it after that", [order, w]);
  if (kind !== "open") ok(/By Sagebrush's record you had since then ran 1 command\. Look at what is there/.test(w), "it's told what it had done", w);
  // ---- twice in a row: the second one waits for the person
  await turn(A, "hello"); await send(B, a, "poison three"); await until(() => backs(A).length === 3, 15_000); await settled(A); k = hostSaid(B).length;
  await send(B, a, "poison four"); await until(() => H.chats.stopHeld(A) && !H.chats.isRunning(A), 15_000); await sleep(300);
  ok(backs(A).length === 3 && !H.chats.backSoon(A) && its(A).filterHeld, "refused again before a turn ended well: it's held for the person", [backs(A).length, its(A)]);
  l = await lineTo(B, k); ok(/is given nothing more until the person has looked at it/.test(l), "…which its sender hears", l);
  await H.stop(); H = boot(kind); await sleep(300); ok(H.chats.stopHeld(A) && backs(A).length === 3, "…also over a restart");
  ok(await H.chats.backTo(A, its(A).stopped.turn) === true, "the person has it go back"); await settled(A);
  await send(B, a, "poison five"); await until(() => H.chats.stopHeld(A), 15_000); await settled(A); ok(backs(A).length === 4 && H.chats.stopHeld(A), "that isn't a turn that ended well either"); await H.chats.backTo(A, its(A).stopped.turn); await settled(A); await turn(A, "hello again");
  // ---- a wake
  k = backs(A).length; H.chats.wake(A, { id: `wk-${kind}`, text: "poison from a watch" }); await until(() => backs(A).length > k, 15_000); await settled(A);
  ok(!H.chats.stopHeld(A) && /came from a watch, a sensor, a schedule or a program here/.test(said(A).at(-1)), "a wake that is refused: the same", said(A).at(-1)); await turn(A, "hello again");
  // ---- anything of the person's
  k = backs(A).length; await turn(A, "poison of mine"); await sleep(200); ok(H.chats.stopHeld(A) && backs(A).length === k, "the person's own message: never by itself"); await H.chats.backTo(A, its(A).stopped.turn); await settled(A); await turn(A, "hello again");
  if (kind !== "open") {
    const g2 = `gate-two_${kind}`; await send(B, a, `do:${g2},filter it`); await until(() => H.chats.takesWake(A), 10_000); H.chats.send(A, { id: `p${++n}`, text: "a word of mine", steer: true }); await sleep(200); k = backs(A).length; writeFileSync(join(home, g2), ""); await until(() => H.chats.stopHeld(A), 15_000); await settled(A); await sleep(200);
    ok(backs(A).length === k, "nor with a word of theirs that came into it", ends(A).at(-1)); await H.chats.clear(A); await idle(A); await turn(A, "remember fig");
    await turn(A, "do:step,odd of mine"); k = backs(A).length; await send(B, a, "do:filter after that"); await until(() => H.chats.stopHeld(A), 15_000); await settled(A);
    ok(backs(A).length === k && H.chats.stopHeld(A), "nor where that would take out what they said before it, whose turn was cut short"); await H.chats.clear(A); await idle(A); await turn(A, "remember fig");
  }
  // ---- the host stops just then
  H.chats.o.goesBack = false; k = backs(A).length; await send(B, a, "poison as it stops"); await until(() => H.chats.stopHeld(A) && !H.chats.isRunning(A), 15_000); await send(B, a, "waited over the restart"); ok(backs(A).length === k && waits(A) === 1, "(refused, and the host stops before it went back)", waits(A));
  await H.stop(); H = boot(kind); await until(() => given().some((x) => x.includes("waited over the restart")), 15_000); await settled(A);
  { const x = given().find((y) => y.includes("waited over the restart")); ok(backs(A).length === k + 1 && !H.chats.stopHeld(A) && !x.includes("poison as it stops") && said(A).length === backs(A).filter((y) => y.params.itself).length, "it does so as it starts, before what waited is given to it", x); }
  const real = H.chats.notice; await turn(A, "hello again"); H.chats.notice = () => { throw new Error("full"); }; k = backs(A).length; await send(B, a, "poison unsaid"); await until(() => backs(A).length > k, 15_000); await settled(A); delete H.chats.notice; const s0 = said(A).length;
  await H.stop(); H = boot(kind); await sleep(300); await H.stop(); H = boot(kind); await sleep(300); ok(real && said(A).length === s0 + 1, "gone back but not said: said as it starts, once", [s0, said(A).length]); await turn(A, "hello again");
  // ---- it can't
  const D = H.chats.driver(kind), back = D.back; D.back = async () => ({ no: "its program can't" }); k = backs(A).length; const t0 = hostSaid(B).length; await send(B, a, "poison and stuck"); await until(() => H.chats.stopHeld(A) && !H.chats.isRunning(A) && !H.chats.backSoon(A), 15_000); D.back = back;
  l = await lineTo(B, t0); ok(backs(A).length === k && its(A).filterHeld && /is given nothing more until the person has looked at it/.test(l), "its program can't: it's held, and its sender hears that", l);
  ok(["", "2"].every((x) => given().filter((y) => y.includes(`${W}${x}${x ? "" : "\"" }`) || (!x && y.includes(W) && !y.includes(`${W}2`))).length <= 1), "what was refused was given to the agent once");
  await H.stop();
});

await part("no place to go back to; what it had done", async () => {
  H = boot("more"); const A = agent("claude", "first-a"), B = agent("claude", "first-b"); await send(B, "first-a", "poison at once"); await until(() => H.chats.stopHeld(A), 15_000); await settled(A);
  ok(!backs(A).length && its(A).filterHeld, "its first turn is refused: there's nothing to go back to, and it's held"); await H.stop();
  const ev = (event, turn_id = "t") => ({ seq: 1, t: Date.UTC(2026, 0, 2, 3, 4), method: "turn.event", params: { turn_id, event } }), call = (c, name, summary, input = {}, status = "ok") => [ev({ type: "tool_call_started", call: c, tool: name, name, summary, input: typeof input === "string" ? input : JSON.stringify(input) }), ev({ type: "tool_call_finished", call: c, status })];
  const x = doneSince([...call("1", "Ran command", "echo SECRETWORDS"), ...call("2", "Wrote", "/w/a \"b]\n.txt"), ...call("3", "Edited", "/w/c"), ...call("4", "Edited", "/w/c"), ...call("5", "Wrote", "/w/failed", {}, "error"), ...call("6", "send message", "", { to: "@far@Big server", text: "SECRETWORDS" }), ...call("7", "send message", "", { to: "@near", text: "SECRETWORDS" }), ...call("8", "send message", "", `{"to":"near","text":"SECRETWORDS and cut o`), ...call("9", "job", "", { command: "SECRETWORDS" }), ...call("10", "Read", "/w/SECRETWORDS")]);
  ok(x === `By Sagebrush's record you had since then wrote or moved 2 files: "/w/a ?b??.txt", "/w/c"; sent 3 messages: at 2026-01-02 03:04 UTC, to @near at 2026-01-02 03:04 UTC, to @near at 2026-01-02 03:04 UTC; ran 1 command; started 1 job, which may still run. Look at what is there before you do any of it again.`, "paths, names, times and numbers, and no text or command", x);
  ok(doneSince(call("1", "Read", "/x")) === "", "nothing done: nothing said");
});

server.stop(true);
done();
