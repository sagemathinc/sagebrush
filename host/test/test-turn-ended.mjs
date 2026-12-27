// Whoever waits for an agent hears when its turn ends without an answer (messages/ends.ts): the agent that wrote to it, on
// the same host or another, and its project's coordinator. Whole hosts, with stand-ins for the agents' programs that end a
// turn as the real ones do ("do:…", host/test/stubs); agents' tools are called as the tool endpoint calls them.
//   bun host/test/test-turn-ended.mjs
// ci: checks.1 order=62 runner=bun
import "../../web/own-home.mjs";
import { webcrypto } from "node:crypto";
import { chmodSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { claudeEnd, codexEnd, END_KINDS, openEnd, sentence } from "../../web/workspace/agent-chat/turn-end.ts";
import { wokenBy } from "../../web/workspace/hostlink/host-chats.ts";
import { textOf } from "../src/global/records.ts";
import { idOf } from "../src/global/store.ts";
import { startHost } from "../src/main.ts";
import { ENDS_HEAD } from "../src/messages/ends.ts";
import { tokenHash, TOKENS } from "../src/relay/admission.ts";
import { b64u } from "../src/relay/wire.ts";
import { writeState } from "../src/state-file.ts";
import { VerbTable } from "../src/verbs.ts";
import { newDevice, pairedClient } from "./client.mjs";
import { check, freePort, spawnTracked, tempHome, until } from "./kit.mjs";

const { ok, done, part } = check("turn-ended");
const home = tempHome(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), STUBS = new URL("./stubs/", import.meta.url).pathname;
for (const x of ["claude", "codex"]) chmodSync(join(STUBS, x), 0o755);
Object.assign(process.env, { STUB_LOG: join(home, "stub.log"), STUB_DOWN: join(home, "down"), STUB_OUT: join(home, "out"), CODEX_HOME: join(home, "codex"), CLAUDE_CONFIG_DIR: join(home, "claude") });

const start = (dir, name, more = {}) => {
  const said = [], H = startHost({ dir: join(home, dir), name, work: join(home, `${dir}-w`), port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: (l) => said.push(l), peers: { awayMs: 2000, retryMs: 500 }, watches: { every: { batch: 80, tick: 100 } }, ends: { gather: 1200, quiet: 1500, tick: 200 }, ...more });
  return Object.assign(H, { said });
};
let n = 0;
const agent = (H, handle, tags = ["work"], kind = "claude") => { const { id } = H.chats.create(kind, `the ${handle} chat`), r = handle && H.messages.setAgent(id, { handle, tags }); if (r && !r.ok) throw new Error(r.why); return id; };
const tool = async (H, chat, name, args = {}) => (await H.tools.call(chat, name, args)).text;
const send = (H, from, to, text, more = {}) => tool(H, from, "send_message", { to, text: `${text} (${++n})`, ...more });
const log = (H, chat) => H.chats.get(chat).after(0, 100_000);
const person = (H, chat, text) => H.chats.send(chat, { id: `p${++n}`, text });
const open = (gate) => writeFileSync(join(home, `gate-${gate}`), "");
/** The messages of the host's own that came into a conversation about others' turns, and the lines in them. */
const notices = (H, chat) => log(H, chat).filter((e) => e.method === "chat.message" && e.params.author === "host" && e.params.text.startsWith(ENDS_HEAD)).map((e) => e.params);
const lines = (H, chat) => notices(H, chat).flatMap((m) => m.text.split("\n").slice(1).filter((l) => l.startsWith("[")));
const ends = (H, chat) => log(H, chat).filter((e) => e.params.event?.type === "turn_finished").map((e) => e.params.event);
const idle = (H, chat) => until(() => !H.chats.isRunning(chat), 15_000);
const works = (H, chat) => until(() => H.chats.isRunning(chat) && log(H, chat).at(-1)?.params.event, 10_000);
/** …once nothing more is to come. */
const settled = async (H, chat, want) => { await until(() => lines(H, chat).length >= want, 8000); await sleep(700); return lines(H, chat); };

// ================= why a turn ended, as each program and provider says it
{
  const cx = (codexErrorInfo, message = "x") => codexEnd({ message, codexErrorInfo }), http = (httpStatusCode) => cx({ responseStreamDisconnected: { httpStatusCode } });
  ok([cx("cyberPolicy"), cx("bioPolicy"), cx("misalignmentPolicyViolation")].every((x) => x === "filter") && cx("usageLimitExceeded") === "limit" && cx("rateLimitExceeded") === "limit" && cx("organizationSpendLimitExceeded") === "credit" && cx("serverOverloaded") === "overloaded" && cx("internalServerError") === "overloaded" && cx("unauthorized") === "signin", "Codex: its kinds of error");
  ok(http(503) === "overloaded" && http(429) === "limit" && http(null) === "network" && http(418) === "unknown" && http(401) === "unknown", "…a connection's, by its status");
  ok(cx("other", "This content was flagged for possible cybersecurity risk.") === "filter" && cx(null, "You've hit your usage limit.") === "limit", "…with no kind, by the words that are its own");
  ok(cx("contextWindowExceeded") === "unknown" && cx("aKindOfTomorrow", "You've hit your usage limit.") === "unknown" && cx("badRequest") === "unknown" && codexEnd(null) === "unknown" && cx("other", "the test says: rate of flow limited, try again") === "unknown", "…any other is unknown: never guessed");
  const cl = (words, more = {}) => claudeEnd({ words, ...more });
  ok(cl("x", { stop: "refusal" }) === "filter" && cl("API Error: Claude Code is unable to respond to this request, which appears to violate our Usage Policy (https://…)") === "filter" && cl("x", { error: "rate_limit" }) === "limit" && cl("Credit balance is too low") === "credit" && cl("x", { error: "billing_error" }) === "credit", "Claude Code: its kinds of error");
  ok(cl("API Error: 529 Overloaded") === "overloaded" && cl("API Error: 500 Internal server error") === "overloaded" && cl("x", { status: 503 }) === "overloaded" && cl("API Error: Unable to connect to API (ECONNRESET)") === "network" && cl("x", { error: "authentication_failed" }) === "signin" && cl("Prompt is too long", { error: "invalid_request" }) === "unknown" && cl("error_max_turns") === "unknown", "…by its fields, then by its own words, else unknown");
  ok(openEnd("credit_limit") === "credit" && openEnd("key_refused") === "signin" && openEnd("open_model", "OpenRouter's provider (X) failed: busy. HTTP 503. Tried 5 times over 20 s.") === "overloaded" && openEnd("open_model", "OpenRouter's provider (X) failed: flagged: violence. HTTP 403. Tried 1 time over 1 s.") === "filter" && openEnd("open_model", "fetch failed") === "network" && openEnd("no_provider", "x") === "unknown" && openEnd("open_model", "the model didn't answer") === "unknown", "an open model's");
  ok(sentence(" a\n\tb\u202Ec\u0000 ") === "a b c" && [...sentence("🧮".repeat(400))].length === 300, "a sentence as it's quoted: one line, nothing unseen, at most 300 characters");
}
await part("each kind, from both programs", async () => {
  const H = start("k", "Studio"), boss = agent(H, "boss"), by = {};
  const KIND = { filter: "filter", limit: "limit", credit: "credit", overloaded: "overloaded", "status-503": "overloaded", network: "network", odd: "unknown", die: "program" };
  for (const kind of ["claude", "codex"]) for (const [x, want] of Object.entries(KIND)) {
    const to = `${kind}-${x}`, id = agent(H, to, ["work"], kind);
    by[to] = { id, want, sent: send(H, boss, to, `do:step,${x} the parser`) };
  }
  await Promise.all(Object.values(by).map(async (x) => { await x.sent; await until(() => ends(H, x.id).length, 20_000); }));
  const got = await settled(H, boss, 16);
  for (const [to, { id, want }] of Object.entries(by)) {
    const e = ends(H, id)[0], l = got.filter((x) => x.includes(`@${to}'s turn`));
    ok(e.outcome !== "completed" && e.kind === want && l.length === 1 && /had done 1 step by then/.test(l[0]) && /your message of 20\d\d-[^("]*\("do:step/.test(l[0]), `${to}: its turn's end is "${want}", and its sender is told once, with how far it was`, [e, l]);
  }
  const of = (to) => got.find((x) => x.includes(`@${to}'s turn`)) ?? "";
  ok(/flagged by the provider\. The provider said: "This content was flagged for possible cybersecurity risk\./.test(of("codex-filter")) && /doesn't try it again and doesn't send it to another provider\. Describe the work more clearly, and truthfully, or give it to somebody else, or ask the person/.test(of("codex-filter")), "the provider's filter: its own words, quoted, and what is sensible; nothing goes round it", of("codex-filter"));
  ok(/an error\. The error says: "Something nobody has seen"/.test(of("claude-odd")) && /an error\. The error says: "Something nobody has seen"/.test(of("codex-odd")), "an unknown one is said to be that, with its sentence");
  ok(log(H, by["codex-filter"].id).filter((e) => e.params.event?.type === "turn_started").length === 1, "the filtered turn isn't tried again");
  ok(notices(H, boss).length < 16 && notices(H, boss).every((m) => m.notices === true), "those that came close together are fewer messages", notices(H, boss).length);
  H.stop();
});

await part("on one host", async () => {
  let H = start("o", "Studio");
  const boss = agent(H, "boss"), aide = agent(H, "aide"), w = agent(H, "worker"), x = agent(H, "coder", ["work"], "codex");
  // ---- two senders in one turn
  await send(H, boss, "worker", "do:gate-a first"); await works(H, w);
  await send(H, boss, "worker", "do:gate-b,step,step,limit one"); await send(H, boss, "worker", "and two"); await send(H, aide, "worker", "and three");
  open("a"); await until(() => ends(H, w).length === 1); await works(H, w);
  ok(!lines(H, boss).length, "a turn that ended well, and no answer asked for: nothing is said");
  open("b"); await idle(H, w);
  let b = await settled(H, boss, 1), a = await settled(H, aide, 1);
  ok(b.length === 1 && / and 1 more of yours\. It had done 2 steps/.test(b[0]) && a.length === 1 && a[0].includes('("and three') && !a[0].includes("limit one"), "two senders in one turn: each is told once, of its own messages only", [b, a]);
  // ---- an answer asked for
  await send(H, boss, "worker", "do:gate-c no reply", { expect_reply: true }); await works(H, w); open("c"); b = (await settled(H, boss, 2)).slice(1);
  ok(b.length === 1 && /finished its turn without an answer to you\..*It wrote last, in its own chat: "/.test(b[0]), "ended well, nothing said to the one that asked for an answer: a line, with what it wrote last", b);
  await send(H, boss, "worker", "do:gate-d reply", { expect_reply: true }); await works(H, w); await send(H, w, "boss", "here it is"); open("d"); await idle(H, w); b = (await settled(H, boss, 2)).slice(2);
  ok(!b.length, "…answered: nothing more is said", b);
  await send(H, boss, "worker", "do:gate-e reply then", { expect_reply: true }); await works(H, w); await send(H, aide, "worker", "wait"); await send(H, w, "aide", "to you, not to the other"); await send(H, w, "boss", "on it"); open("e"); await until(() => ends(H, w).length === 5);
  await send(H, boss, "worker", "do:gate-f,filter now", { expect_reply: true }); await works(H, w); await send(H, w, "boss", "on it, too"); open("f"); b = (await settled(H, boss, 3)).slice(2);
  ok(b.length === 1 && /cut short: flagged by the provider/.test(b[0]), "…answered, and then cut short: that's said all the same", b);
  // ---- the person's Stop, and what waited behind
  await send(H, boss, "coder", "do:gate-never work"); await works(H, x); await send(H, aide, "coder", "behind"); H.chats.interrupt(x);
  b = (await settled(H, boss, 4)).slice(3); a = (await settled(H, aide, 2)).slice(1);
  ok(b.length === 1 && /cut short: the person stopped it/.test(b[0]) && /unless the person asks/.test(b[0]) && a.length === 1 && /@coder never got your message.*the person stopped it/.test(a[0]), "the person's Stop: its sender hears, and so does the one whose message waited behind it", [b, a]);
  // ---- nothing has begun
  await send(H, boss, "coder", "do:gate-g long"); await works(H, x); const t0 = lines(H, aide).length;
  await send(H, aide, "coder", "soon please", { tell_after_minutes: 0.02 }); a = (await settled(H, aide, t0 + 1)).slice(t0);
  ok(a.length === 1 && /^\[not begun\] @coder hasn't begun on your message.*it waits behind the turn that runs there\. It isn't lost: don't send it again/.test(a[0]), "nothing has begun by the time its sender gave: said once", a);
  ok(/Not sent: tell_after_minutes/.test(await send(H, aide, "coder", "x", { tell_after_minutes: -1 })), "…a time that can't be: refused");
  // ---- list_agents: what each does
  const list = await tool(H, boss, "list_agents");
  ok(/@worker .*wrote last: "/.test(list) && /@coder .*hasn't answered @boss \(20/.test(list), "…what it wrote last, and whose messages it hasn't answered", list);
  ok(/@coder .*; working since 20/.test(list) && /@worker .*; stopped at 20\d\d-.*UTC: flagged by the provider/.test(list) && /@aide .*; idle since/.test(list), "list_agents says what each does now", list);
  await send(H, x, "boss", "sorry, here"); ok(!/@coder .*hasn't answered @boss/.test(await tool(H, boss, "list_agents")), "…till it does");
  await tool(H, aide, "ask_person", { questions: [{ question: "Which one?" }] });
  ok(/@aide .*; waiting for the person since/.test(await tool(H, boss, "list_agents")), "…and that one waits for the person", [await tool(H, boss, "list_agents"), H.chats.openQuestions(aide)]);
  // ---- the host is killed between the end and the notice; and one that's cut off by it
  const k = lines(H, boss).length;
  await send(H, boss, "worker", "do:gate-h,step,overloaded late"); await works(H, w);
  H.ends.ended = () => {}; const real = H.chats.o.onEnded; H.chats.o.onEnded = () => {};
  open("h"); await idle(H, w); await sleep(300);
  ok(lines(H, boss).length === k && real, "(the host has the end in its log, and has told nobody)");
  H.stop(); H = start("o", "Studio");
  b = (await settled(H, boss, k + 2)).slice(k);
  ok(b.filter((l) => /@worker's turn was cut short: the provider was overloaded/.test(l)).length === 1 && b.filter((l) => /@coder's turn was cut short: its host stopped.*It doesn't go on by itself/.test(l)).length === 1 && b.length === 2, "the host stops between the end and the notice: told once it's back, once; and so is the one whose turn that cut off", b);
  H.stop(); H = start("o", "Studio"); await sleep(1200);
  ok(lines(H, boss).length === k + 2, "…and not again after another start");
  // ---- not signed in: it waits
  writeFileSync(join(home, "out"), ""); const k2 = lines(H, boss).length;
  await send(H, boss, "worker", "do:gate-i,odd after"); b = (await settled(H, boss, k2 + 1)).slice(k2);
  ok(b.length === 1 && /@worker couldn't begin: not signed in\..*It waits there and is given to it once the person has seen to that, so don't send it again/.test(b[0]), "its agent isn't signed in: the sender hears that its message waits", b);
  ok(/@worker .*not signed in \(it waits for the person to sign it in\)/.test(await tool(H, aide, "list_agents")), "…list_agents says so");
  H.chats.signedIn("claude"); await until(() => ends(H, w).at(-1).kind === "signin" && !H.chats.isRunning(w)); await sleep(700);
  ok(lines(H, boss).length === k2 + 1, "…tried again and still not: nothing new to say", lines(H, boss).slice(k2));
  rmSync(join(home, "out")); H.chats.signedIn("claude"); await works(H, w); open("i"); b = (await settled(H, boss, k2 + 2)).slice(k2 + 1);
  ok(b.length === 1 && /cut short: an error/.test(b[0]), "…signed in, its turn runs, and ends in another way: that's said", b);
  // ---- its chat is removed
  await send(H, aide, "coder", "do:gate-never more"); const k3 = lines(H, aide).length; await works(H, x); H.chats.remove(x);
  a = (await settled(H, aide, k3 + 1)).slice(k3);
  ok(a.length === 1 && /never got your message.*its chat was removed/.test(a[0]), "its chat is removed: its sender hears", a);
  const shown = [boss, aide].flatMap((c) => notices(H, c).map((m) => wokenBy(m.text)));
  ok(shown.every((s) => /^Its computer told it: @\w+('s turn was cut short: [a-z]| finished its turn without| never got its message| hasn't begun on its message| couldn't begin: )/.test(s)), "the person reads each of them in one line", shown);
  ok(!JSON.parse(readFileSync(join(home, "o", "messages", "ends.json"), "utf8")).data.asked.length, "nothing is left open");
  H.stop();
});

await part("a chat whose provider refuses everything", async () => {
  const H = start("s", "Studio"), boss = agent(H, "boss"), x = agent(H, "coder", ["work"], "codex"), y = agent(H, "packer", ["work"], "codex");
  const kinds = async (chat, text) => { const k = ends(H, chat).length; person(H, chat, text); await until(() => ends(H, chat).length > k); await idle(H, chat); }, STUCK = /something earlier in its chat sets off the provider's filter, so it refuses every message till its context is cleared/;
  const held = (chat) => log(H, chat).filter((e) => e.method === "chat.notice" && e.params.held).length, woke = (chat) => log(H, chat).filter((e) => e.params.author === "host" && /a build failed/.test(e.params.text)).length;
  await kinds(x, "do:filter one"); ok(!H.chats.isStuck(x), "refused once: that may be its message"); await kinds(x, "do:step,filter two"); await kinds(x, "do:step,filter three"); ok(!H.chats.isStuck(x), "refused, each time after it had done something: so is that");
  await send(H, boss, "coder", "do:filter hi"); const l = await settled(H, boss, 1);
  ok(H.chats.isStuck(x) && l.length === 1 && /It was refused before too: something earlier in its chat sets off/.test(l[0]) && STUCK.test(await tool(H, boss, "list_agents")), "refused at once, and before too: whatever it's asked is; its sender and list_agents say so", l);
  H.watches.wakeSaved(x, "[watch w00000000, fired] a build failed", "k1"); await sleep(1500); H.watches.wakeSaved(x, "[watch w00000000, fired] a build failed too", "k2"); await sleep(700);
  ok(!woke(x) && held(x) === 1 && ends(H, x).length === 4, "what wakes it waits, tried against nothing, and that's said once", [woke(x), held(x)]);
  ok(/^Not cleared: you aren't the coordinator/.test(await tool(H, boss, "clear_agent", { to: "coder", text: "go on" })) && H.chats.isStuck(x), "an agent that coordinates no project of its can't clear it");
  await H.chats.clear(x); await until(() => woke(x), 5000);
  ok(!H.chats.isStuck(x) && woke(x) === 1, "the person clears its context: what waited comes");
  await kinds(y, "do:compact"); ok(H.chats.isStuck(y), "its context couldn't even be made shorter: at once"); await kinds(y, "hello"); ok(!H.chats.isStuck(y), "…till a turn goes well");
  H.stop();
});

/** The relay, two hosts at it that work together, and the person's page that says so. */
async function two(more = {}) {
  const TOKEN = `ends-${crypto.randomUUID()}`, port = await freePort(), url = `ws://127.0.0.1:${port}`, tokens = join(home, "tokens.json");
  writeState(tokens, TOKENS, { tokens: [{ sha256: tokenHash(TOKEN), account: "acct-me" }] });
  const relay = () => new Promise((r) => { const p = spawnTracked(process.execPath, [new URL("../src/relay/main.ts", import.meta.url).pathname, "--port", String(port), "--origin", url, "--tokens", tokens], { stdio: ["ignore", "pipe", "pipe"] }); p.stdout.on("data", (b) => /listening/.test(String(b)) && r(p)); });
  let R = await relay();
  const k = await webcrypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]), key = Buffer.from(await webcrypto.subtle.exportKey("raw", k.publicKey)).toString("base64url"), dev = newDevice();
  const signed = async (r) => ({ ...r, sig: Buffer.from(await webcrypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, k.privateKey, Buffer.from(textOf(r)))).toString("base64url") });
  const opts = { relay: { url, token: TOKEN }, ...more }, W = { A: start("a", "Studio", opts), B: start("b", "Big server", opts) };
  await until(() => W.A.transport.link.up && W.B.transport.link.up, 15_000);
  const of = (H, name) => signed({ v: 2, kind: "host", of: b64u(H.transport.keys.noise.raw), after: [], n: 1, by: { key }, data: { id: H.transport.keys.id, name, linked: true } });
  const intro = [await of(W.A, "Studio"), await of(W.B, "Big server")];
  const with_ = async (H, records) => {
    const { client } = await pairedClient({ url: `${url}/v1/connect?host=${H.transport.keys.id}`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw, token: TOKEN, device: dev }, { kind: "browser", code: H.pairingLink().code });
    await client.call("global.hello", { key }); await client.call("global.give", { records });
    return client;
  };
  for (const H of [W.A, W.B]) { const c = await with_(H, intro); await c.call("device.leave", {}); await c.closed; }
  const on = (H) => H.peers.list().hosts.some((x) => x.connected);
  return Object.assign(W, {
    on, both: () => until(() => on(W.A) && on(W.B), 25_000), give: with_, signed, key,
    down: async () => { R.kill(); await until(() => !on(W.A) && !on(W.B), 15_000); }, up: async () => { R = await relay(); await W.both(); },
    again(which) { W[which].stop(); return (W[which] = start(which.toLowerCase(), which === "A" ? "Studio" : "Big server", opts)); },
  });
}

// (a test's own hand on what comes: an answer that gets lost)
const register = VerbTable.prototype.register;
let lose = null;
VerbTable.prototype.register = function (v) { register.call(this, v.name === "peer.ended" ? { ...v, handler: async (p, c) => { const r = await v.handler(p, c); if (lose) await lose(p); return r; } } : v); };

await part("on two hosts", async () => {
  const W = await two(), boss = agent(W.A, "boss"), w = agent(W.B, "worker", ["work"], "codex");
  ok(await W.both(), "two hosts, connected");
  // ---- the filter, in the middle of a turn, while the link is down
  ok(/^Delivered/.test(await send(W.A, boss, "worker@big-server", "do:step,gate-m,filter the relay")), "a message to the agent on the other host"); await works(W.B, w);
  ok(await until(async () => /@worker@big-server .*; working since/.test(await tool(W.A, boss, "list_agents")), 15_000, 500), "list_agents: what an agent on another host does", await tool(W.A, boss, "list_agents"));
  await W.down(); open("m"); await idle(W.B, w); await sleep(800);
  ok(!lines(W.A, boss).length && ends(W.B, w)[0].kind === "filter", "the link is down as the provider's filter ends its turn: nobody can be told yet");
  await W.up(); let b = await settled(W.A, boss, 1);
  ok(b.length === 1 && /^\[turn ended\] @worker@big-server's turn was cut short: flagged by the provider\. The provider said: "This content was flagged.*your message of .*\("do:step,gate-m,filter/.test(b[0]) && /had done 1 step/.test(b[0]), "…connected again: its sender hears, once, in this host's words", b);
  // ---- the other host restarts between the end and the notice
  await send(W.A, boss, "worker@big-server", "do:gate-n,overloaded two"); await works(W.B, w); await W.down();
  open("n"); await idle(W.B, w); W.again("B"); await W.up(); b = (await settled(W.A, boss, 2)).slice(1);
  ok(b.length === 1 && /the provider was overloaded/.test(b[0]), "that host restarts before it could say it: said once", b);
  // ---- the answer to it is lost, and this host restarts
  let took = 0; lose = async (p) => { took++; if (took === 1) { W.B.peers.stop(); await sleep(200); } };
  await send(W.A, boss, "worker@big-server", "do:gate-o,network three"); await works(W.B, w); open("o"); await until(() => took === 1, 10_000);
  W.again("B"); await W.both(); W.again("A"); await W.both(); await until(() => took > 1, 25_000); b = (await settled(W.A, boss, 3)).slice(2);
  ok(took > 1 && b.length === 1 && /couldn't reach the provider/.test(b[0]), "the answer to that word gets lost, and both restart: it comes again, and is said once", [took, b]);
  lose = null;
  // ---- an answer asked for, over the link
  await send(W.A, boss, "worker@big-server", "do:gate-p quiet", { expect_reply: true }); await works(W.B, w); open("p"); b = (await settled(W.A, boss, 4)).slice(3);
  ok(b.length === 1 && /@worker@big-server finished its turn without an answer to you/.test(b[0]) && !/wrote last/.test(b[0]), "an answer asked for, and none: a line; what the agent wrote in its own chat stays there", b);
  await send(W.A, boss, "worker@big-server", "do:gate-q loud", { expect_reply: true }); await works(W.B, w); ok(/^Delivered/.test(await send(W.B, w, "boss@studio", "done")), "(it answers)"); open("q"); await idle(W.B, w); b = (await settled(W.A, boss, 4)).slice(4);
  ok(!b.length, "…answered: nothing is said", b);
  // ---- nothing has begun
  await send(W.A, boss, "worker@big-server", "do:gate-r long"); await works(W.B, w); await send(W.A, boss, "worker@big-server", "next", { tell_after_minutes: 0.03 }); b = (await settled(W.A, boss, 5)).slice(4);
  ok(b.length === 1 && /^\[not begun\] @worker@big-server hasn't begun.*waits behind the turn/.test(b[0]), "nothing has begun there by the time its sender gave", b);
  open("r"); await idle(W.B, w); await W.down(); ok(/^Held/.test(await send(W.A, boss, "worker@big-server", "held", { tell_after_minutes: 0.03 })), "(held: that host isn't connected)"); b = (await settled(W.A, boss, 6)).slice(5);
  ok(b.length === 1 && /hasn't begun.*big-server isn't connected now/.test(b[0]), "…nor could it get there", b);
  await W.up(); await until(() => ends(W.B, w).length >= 8, 10_000); await idle(W.B, w);
  // ---- what another host says of a message that isn't its own
  const x = agent(W.A, "local"); await send(W.A, boss, "local", "do:gate-s here"); await works(W.A, x);
  const id = log(W.A, x).find((e) => e.params.author === "agent").params.id, k = lines(W.A, boss).length;
  const word = (p) => W.B.peers.call(W.A.transport.keys.id, "peer.ended", { ends: [{ turn: "t1", at: 1, kind: "filter", ids: [id] }], news: [], ...p });
  ok((await word()).result && (await word({ ends: [], news: [{ turn: "t2", at: 1, kind: "filter", project: `pj-${"a".repeat(16)}`, name: "worker" }] })).result && (await word({ ends: [{ turn: "x\ny", at: 1, kind: null, ids: [] }] })).error, "(another host's word on a message this one didn't send it)");
  await sleep(1000);
  ok(lines(W.A, boss).length === k, "…is nothing, and so is one on a project that isn't there", lines(W.A, boss).slice(k));
  open("s"); W.A.stop(); W.B.stop();
});

await part("a project's coordinator", async () => {
  const W = await two(), P = `pj-${"a".repeat(16)}`, lead = agent(W.A, "lead", [P]), a = agent(W.A, "docs", [P], "codex"), b = agent(W.B, "tests", [P], "codex"), other = agent(W.B, "other", ["elsewhere"], "codex");
  await W.both();
  // (the page is open at both: a record it signs after it left one isn't that one's person's)
  const c = await W.give(W.A, []), c2 = await W.give(W.B, []);
  await c.call("global.give", { records: [await W.signed({ v: 2, kind: "project", of: P, after: [], n: 1, by: { key: W.key }, data: { name: "Sagebrush", coordinator: { host: W.A.transport.keys.id, chat: lead, name: "lead" } } })] });
  ok(await until(() => W.B.global.all().some((k) => k.rec.kind === "project"), 10_000), "a project over two hosts, with a coordinator");
  // ---- turns the person began
  person(W.A, a, "do:step,gate-y,filter it"); person(W.B, b, "do:gate-y,credit it"); person(W.B, other, "do:gate-y,filter it"); await Promise.all([works(W.A, a), works(W.B, b), works(W.B, other)]); open("y"); await Promise.all([idle(W.A, a), idle(W.B, b)]);
  let l = await settled(W.A, lead, 1);
  const whole = notices(W.A, lead).map((m) => m.text).join("\n");
  ok(l.length === 1 && /^\[project\] In project "Sagebrush", 2 turns ended badly/.test(l[0]) && /@docs, 20.*: flagged by the provider\. The provider said: "This content/.test(whole) && /@tests@big-server, 20.*: out of credit/.test(whole) && !/@other/.test(whole) && /list_agents/.test(whole), "its agents' turns that ended badly, on both hosts and whoever began them: one message", whole);
  person(W.A, a, "do:gate-never it"); await works(W.A, a); W.A.chats.interrupt(a); person(W.B, b, "do:credit again"); await sleep(2500);
  ok(lines(W.A, lead).length === 1, "the person's own Stop is no news, nor is the same want of credit", lines(W.A, lead));
  person(W.A, a, "do:odd it"); l = await settled(W.A, lead, 2);
  ok(l.length === 2 && /@docs's turn ended badly: an error/.test(l[1]), "another end is", l.slice(1));
  const word = (...turns) => W.B.peers.call(W.A.transport.keys.id, "peer.ended", { ends: [], news: turns.map((turn) => ({ project: P, name: "tests", turn, at: Date.now(), kind: "unknown", says: turn })) }), k0 = lines(W.A, lead).length;
  await word("t8"); await settled(W.A, lead, k0 + 1); await word("t8", "t9"); await settled(W.A, lead, k0 + 2);
  ok(notices(W.A, lead).filter((m) => /says: "t8"/.test(m.text)).length === 1 && notices(W.A, lead).filter((m) => /says: "t9"/.test(m.text)).length === 1, "the same word of another host's twice, as its answer was lost: said once", lines(W.A, lead).slice(k0));
  // ---- the coordinator wrote to it itself
  await send(W.A, lead, "docs", "do:filter this"); await send(W.A, lead, "tests@big-server", "do:network this"); l = (await settled(W.A, lead, 6)).slice(4); await sleep(900);
  ok(lines(W.A, lead).length === 6 && l.every((x) => x.startsWith("[turn ended]")), "one the coordinator began itself: told as its sender, and not a second time", lines(W.A, lead).slice(4));
  // ---- the coordinator is the one that ended
  await idle(W.A, lead); const k = lines(W.A, lead).length;
  await send(W.A, a, "lead", "do:filter please"); await until(() => ends(W.A, lead).at(-1).kind === "filter", 10_000); const d = await settled(W.A, a, 1); await sleep(900);
  ok(d.length === 1 && /@lead's turn was cut short: flagged by the provider/.test(d[0]) && lines(W.A, lead).length === k, "the coordinator's own turn ended: its sender hears, and it isn't told of itself", [d, lines(W.A, lead).slice(k)]);
  // ---- one that's refused whatever it's asked: the coordinator has it start afresh
  const refuse = async (H, chat) => { for (const t of ["do:filter x", "do:filter y"]) { const k = ends(H, chat).length; person(H, chat, t); await until(() => ends(H, chat).length > k); await idle(H, chat); } }, clear = (H, chat, to) => tool(H, chat, "clear_agent", { to, text: "Say hello" });
  const aide = agent(W.B, "lead2", [P, "elsewhere"]);
  ok(/^Not cleared: its provider doesn't refuse/.test(await clear(W.A, lead, "tests@big-server")), "an agent that isn't refused so isn't cleared"); await refuse(W.B, b); await refuse(W.B, other); await refuse(W.A, a);
  ok(/^Not cleared: you aren't/.test(await clear(W.B, aide, "tests")) && /^Not cleared: you aren't/.test(await clear(W.A, a, "tests@big-server")) && (await W.A.peers.call(W.B.transport.keys.id, "peer.clear", { project: P, from: "docs", to: "tests" })).result?.no === "coordinator" && W.B.chats.isStuck(b), "nor by any other agent of the project");
  const near = agent(W.A, "near", ["elsewhere"], "codex"); await refuse(W.A, near); W.A.messages.setAgent(lead, { tags: [P, "elsewhere"] });
  ok(/^Not cleared: you aren't/.test(await clear(W.A, lead, "other@big-server")) && W.B.chats.isStuck(other) && /^Not cleared: you aren't/.test(await clear(W.A, lead, "near")) && W.A.chats.isStuck(near), "nor one outside the project, though they may write to each other");
  const did = await clear(W.A, lead, "tests@big-server"), did2 = await clear(W.A, lead, "docs"), of = (H, chat) => log(H, chat).slice(log(H, chat).findLastIndex((e) => e.method === "chat.cleared"));
  ok(/^Cleared\. Delivered to @tests@big-server/.test(did) && /^Cleared\. Delivered to @docs/.test(did2) && [[W.B, b, "@lead@studio"], [W.A, a, "@lead"]].every(([H, chat, who]) => of(H, chat)[1].params.text.startsWith(`${who}, the coordinator of project "Sagebrush", cleared this chat's context`) && of(H, chat).some((e) => e.params.author === "agent" && /^Say hello/.test(e.params.text))), "it clears one of its project's, here or on another host: a line there says who did, and it has its work", [did, did2, of(W.B, b).slice(0, 3).map((e) => e.params)]);
  await idle(W.B, b); await refuse(W.B, b); ok(/^Not cleared: that was done today already.*ask the person/.test(await clear(W.A, lead, "tests@big-server")) && W.B.chats.isStuck(b), "…once a day: refused again, it's the person's");
  await sleep(3000);
  // ---- a bad hour: the provider is down, for twenty agents that wait for each other
  const team = Array.from({ length: 20 }, (_, i) => agent(W.A, `agent-${i}`, [P])), all = [lead, ...team], turns = () => all.reduce((s, x) => s + ends(W.A, x).length, 0), told = () => all.reduce((s, x) => s + notices(W.A, x).length, 0);
  for (const [i, x] of team.entries()) await send(W.A, x, `agent-${(i + 1) % 20}`, "do:gate-z,overloaded on with it", { expect_reply: true });
  const quiet = agent(W.A, "quiet", [P]); await send(W.A, quiet, "agent-0", "and this");
  await until(() => team.every((x) => W.A.chats.isRunning(x)), 20_000);
  writeFileSync(join(home, "down"), ""); const t0 = turns(), n0 = told(); open("z");
  await until(() => told() - n0 >= 21 && lines(W.A, quiet).length, 20_000); await sleep(3000);
  ok(lines(W.A, quiet).length === 1 && ends(W.A, quiet).at(-1).kind === "overloaded" && !notices(W.A, lead).some((m) => /@quiet/.test(m.text)), "a turn that only had such a notice, and ended badly itself, causes no other", notices(W.A, lead).at(-1).text);
  const sent = told() - n0, ran = turns() - t0, per = Math.max(...team.map((x) => notices(W.A, x).length));
  console.log(`     a bad hour, 20 agents: ${sent} notices as messages (at most ${per} to one agent), ${ran} turns ended in all`);
  ok(sent === 21 && per === 1 && team.every((x) => /the provider was overloaded/.test(lines(W.A, x).at(-1))) && all.every((x) => !W.A.chats.isRunning(x)) && await sleep(2500).then(() => told() - n0 === sent), "the provider down, 20 agents: what's said comes to an end by itself", [sent, ran, per]);
  await Promise.all([c, c2].map((x) => x.call("device.leave", {}))); W.A.stop(); W.B.stop();
});
await done();
