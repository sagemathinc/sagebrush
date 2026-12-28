// An agent that runs on while its host is killed (the host's option --keepers; tools/{server,calls,keys,endpoint}.ts): its
// tool server is a process of its own, and the host another, ended by SIGKILL before each write to its disk, half way
// through each, and before it answers. The agent sees a tool that took longer: each thing was done once, and what it's told
// is what was done. Then whose key is whose.
//   bun host/test/test-tools-killed.mjs            LOUD=1: the hosts' logs
// ci: checks.1 order=62 runner=bun
import "../../web/own-home.mjs";
import { createHash } from "node:crypto";
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { createInterface } from "node:readline";
import { check, spawnTracked, tempHome, until } from "./kit.mjs";

const SINCE = Date.now(), { ok, done, part } = check("tools-killed", { atOnce: 6 }), sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** A host: asked over its stdin; gone when it's killed, and started again at once. (Its agents outlive it here, so it's back in the
 *  same start of the computer, also where keeper/with-keepers.mjs has POWER, unless `power` says otherwise) */
async function hostAt(home, keepers = true, SPEED = "90") {
  const dir = join(home, "h"), x = { dir, kills: 0, up: false }, asks = new Map(); let n = 0;
  const start = async () => {
    const p = spawnTracked(process.execPath, [new URL("./one-that-dies.mjs", import.meta.url).pathname], { stdio: ["pipe", "pipe", "inherit"], env: { ...process.env, ...(x.power ? {} : { SAME_BOOT: "1" }), ROLE: "host", DIR: dir, SPEED, SINCE: String(SINCE), WITH: JSON.stringify({ name: "Studio", keepers, answers: true, disk: "calls|messages|chats|board|memory" }) } });
    p.stdin.on("error", () => {});
    let up; const ready = new Promise((r) => { up = r; });
    createInterface({ input: p.stdout }).on("line", (l) => { let m; try { m = JSON.parse(l); } catch { return; } if (m.n === 0) { x.up = true; up(); return; } asks.get(m.n)?.(m); asks.delete(m.n); });
    x.over = new Promise((r) => p.once("exit", () => { x.up = false; for (const f of asks.values()) f({ gone: true }); asks.clear(); up(); r(); if (x.stay) { x.kills++; x.back = start(); } }));
    x.kill = () => { p.kill("SIGKILL"); return x.over; };
    x.raw = (what, q) => new Promise((r) => { if (!x.up) { r({ gone: true }); return; } const k = ++n; asks.set(k, r); p.stdin.write(`${JSON.stringify({ n: k, do: what, ...q })}\n`); });
    await ready;
    if (!x.up && !x.stay) throw new Error("a host doesn't start");
  };
  x.stay = true; x.start = start;
  /** What it says, from the one that's up when it's asked. */
  x.do = async (what, q = {}) => { for (let i = 0; i < 400; i++) { if (x.up) { const r = await x.raw(what, q); if (r.e) throw new Error(`${what}: ${r.e}`); if (!r.gone) return r.r; } await sleep(25); } throw new Error(`${what}: no host`); };
  x.end = async () => { x.stay = false; if (x.up) await x.kill(); };
  await start();
  return x;
}
/** An agent's tool server, as its program starts it: one for as long as the agent runs. */
function agentWith({ url, key }, more = {}) {
  const p = spawnTracked(process.execPath, [new URL("../src/tools/server.ts", import.meta.url).pathname], { env: { PATH: process.env.PATH, HOME: process.env.HOME, SB_HOST_URL: url, SB_HOST_TOKEN: key, ...more }, stdio: ["pipe", "pipe", "inherit"] }), got = new Map(); let n = 0;
  createInterface({ input: p.stdout }).on("line", (l) => { const m = JSON.parse(l); got.set(m.id, m); });
  const say = (m) => p.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...m })}\n`), req = async (method, params, ms = 30_000) => { const id = ++n; say({ id, method, params }); await until(() => got.has(id), ms, 5); return got.get(id); };
  return { p, got, say, req, last: () => n, call: async (name, args, ms) => { const r = (await req("tools/call", { name, arguments: args }, ms))?.result; return r ? { text: r.content[0].text, isError: !!r.isError } : { text: "(no answer)", isError: true }; } };
}
const twoAgents = async (H) => { const a = await H.do("create", { title: "one", handle: "one" }), b = await H.do("create", { title: "two", handle: "two" }); return { a, b }; };
/** A number in letters: two messages with other numbers in them count as the same words (messages.ts norm) */
const named = (n) => String(n).replace(/\d/g, (d) => "abcdefghij"[d]);
const count = (l, f) => l.filter(f).length;

/** Each thing an agent does with its host's help. `call(w, k)`: what it asks, with words of its own; `times`: how often it was
 *  done; `said`: what it's told of it */
const DOES = {
  send_message: { args: (w) => ({ to: "@two", text: w }), times: async (H, w, { b }) => new Set((await H.do("log", { chat: b })).filter((e) => e.method === "chat.message" && e.text === w).map((e) => e.id)).size, said: /@two/ },
  board_post: { args: (w) => ({ title: w, text: `what ${w} says` }), times: async (H, w) => count(await H.do("threads"), (t) => t.title === w && t.posts.length === 1), said: /^Posted as (\S+)\./ },
  board_reply: { before: (H, w, { b }) => H.do("tool", { chat: b, name: "board_post", args: { title: `about ${w}`, text: "tell me" } }).then((t) => /^Posted as (\S+)\./.exec(t)[1]), args: (w, thread) => ({ thread, text: w }), times: async (H, w) => count((await H.do("threads")).flatMap((t) => t.posts), (p) => p.text === w), said: /^Posted in \S+ as \S+\./ },
  board_claim: { before: (H, w, { b }) => H.do("tool", { chat: b, name: "board_post", args: { title: w, text: "do this" } }).then((t) => /^Posted as (\S+)\./.exec(t)[1]), args: (w, thread) => ({ thread }), times: async (H, w, { a }) => count(await H.do("threads"), (t) => t.title === w && t.claim?.by.conversation === a), said: /^It's yours until/ },
  board_done: { before: (H, w, { a }) => H.do("tool", { chat: a, name: "board_post", args: { title: w, text: "I do this" } }).then((t) => /^Posted as (\S+)\./.exec(t)[1]), args: (w, thread) => ({ thread, result: `done: ${w}` }), times: async (H, w) => count((await H.do("threads")).filter((t) => t.done).flatMap((t) => t.posts), (p) => p.text === `done: ${w}`), said: /is done\./ },
  memory_write: { args: (w) => ({ kind: "fact", description: w, body: `the body of ${w}` }), times: async (H, w) => count(await H.do("notes"), (n) => n.description === w), said: /^Kept as c/ },
  memory_archive: { before: (H, w, { a }) => H.do("tool", { chat: a, name: "memory_write", args: { kind: "fact", description: w, body: "x" } }).then((t) => /^Kept as (\S+) /.exec(t)[1]), args: (w, id) => ({ id }), times: async (H, w) => count(await H.do("notes"), (n) => n.description === w && n.archived), said: /^Archived / },
  ask_person: { args: (w) => ({ question: w }), times: async (H, w, { a }) => count(await H.do("log", { chat: a }), (e) => JSON.stringify(e).includes(`"${w}"`) && /ask|question/.test(e.method + (e.event?.type ?? ""))), said: /q\d+/ },
};
for (const tool of Object.keys(DOES)) await part(tool, async () => {
  const D = DOES[tool], home = tempHome(), H = await hostAt(home), who = await twoAgents(H), A = agentWith(await H.do("key", { chat: who.a }));
  const once = async (w, at, half) => {
    const given = D.before ? await D.before(H, w, who) : null, was = H.kills;
    // (what the thing before still does has to be over, or its writes were counted as this one's. These hosts have no
    //  program for their keepers, as only the tools are tried here: a turn that a message began doesn't get further than that)
    await until(async () => !(await H.do("running", { chat: who.b })) && !(await H.do("running", { chat: who.a })), 500);
    await H.do(at ? "die" : "count", { at, half });
    const r = await A.call(tool, D.args(w, given, home));
    const { said: steps } = await H.do("steps");
    return { r, steps, killed: H.kills - was, times: await D.times(H, w, who, home, H.kills - was) };
  };
  const plain = await once("nobody dies", 0);
  ok(!plain.r.isError && D.said.test(plain.r.text) && plain.times === 1 && plain.steps >= 6, `${tool}: with the host up: done, in ${plain.steps} steps, the last its answer`, plain);
  const wrong = []; let kills = 0, last = 0;
  for (const half of [false, true]) for (let at = 1; ; at++) {
    const x = await once(`${tool} step ${named(at)}${half ? " and a half" : ""}`, at, half); if (x.killed) { kills++; last = at; }
    if (x.r.isError || !D.said.test(x.r.text) || x.times !== 1 || x.killed > 1) wrong.push([at, half, x]);
    // (all of it was done, and nobody killed: there are no more)
    if (!x.killed || at > 60) break;
  }
  ok(kills >= 12 && last < 60 && !wrong.length, `${tool}: the host killed at each of them, before it and half way through (${kills} kills): done once, and its agent is told what was done`, wrong);
  await H.end();
});

// ================= what a host can't know, what an agent asks meanwhile, and whose key is whose
await part("what isn't known", async () => {
  const home = tempHome(), H = await hostAt(home), { a } = await twoAgents(H), A = agentWith(await H.do("key", { chat: a })), work = `${H.dir}-w`;
  mkdirSync(work, { recursive: true });
  // (a file tool, whose doing twice could undo what another did between)
  // (its first call: a folder, that it began in two steps, and then its answer)
  await H.do("die", { at: 4 });
  const r = await A.call("write", { path: `studio:${join(work, "g.txt")}`, content: "x" });
  ok(r.isError && /isn't known whether it was done/.test(r.text) && existsSync(join(work, "g.txt")) && H.kills === 1, "a tool that goes by no id, and its host was killed in it: not done again, and its agent is told to look", r);
  await H.do("die", { at: 5 });
  const k = await A.call("write", { path: `studio:${join(work, "h.txt")}`, content: "x" });
  ok(!k.isError && /^Wrote /.test(k.text) && H.kills === 2, "…killed once its answer was on disk: that answer", k);
  // (stopped, as for an update, not killed)
  const slow = A.call("slow", {}); await sleep(300); await H.raw("stop"); const s = await slow;
  ok(s.text === "the whole of it" && H.kills === 3, "a host that's stopped while a tool runs: what the tool says of that isn't its answer, the next host's is", s);
  await H.end();
});
await part("at the limit", async () => {
  const home = tempHome(), H = await hostAt(home, true, "1"), { a, b } = await twoAgents(H), A = agentWith(await H.do("key", { chat: a })), sends = (w) => A.call("send_message", { to: "@two", text: w });
  await sends("first"); const said = []; for (let i = 0; i < 28; i++) said.push((await sends(`one of many ${named(i)}`)).text);
  // (its last one of this minute: killed once it's done and counted, before that is said)
  await H.do("die", { at: 3, disk: "calls" }); const last = await sends("the last one"), over = await sends("one too many");
  ok([...said, last.text].every((t) => /^Delivered|already waits in its queue; it goes once/.test(t)) && H.kills === 1 && /Not sent: more than 30/.test(over.text) && count(await H.do("log", { chat: b }), (e) => e.method === "chat.message" && e.text === "the last one") >= 1, "the last message a minute has room for, and the host killed as it was sent: it isn't said to be one too many; the next is", [last, over, H.kills]);
  await H.end();
});
await part("while it's away", async () => {
  const home = tempHome(), H = await hostAt(home), { a } = await twoAgents(H), k = await H.do("key", { chat: a }), A = agentWith(k), S = agentWith(k, { SB_HOST_AWAY_MS: "1200" });
  const list = (await A.req("tools/list", {})).result.tools.length;
  await S.call("list_agents", {});
  H.stay = false; await H.kill();
  const t0 = performance.now(), asked = A.call("send_message", { to: "@two", text: "while it was away" }), tools = A.req("tools/list", {}), ping = await A.req("ping", {}, 3000);
  ok(ping?.result && performance.now() - t0 < 1000 && !A.got.has(A.last() - 2), "with its host away a tool waits, and says nothing of it; a ping is answered meanwhile", ping);
  const gaveUp = A.call("board_post", { title: "given up", text: "x" }, 4000), its = A.last(); A.say({ method: "notifications/cancelled", params: { requestId: its } });
  const s = await S.call("send_message", { to: "@two", text: "too late" });
  ok(s.isError && /has been away for/.test(s.text) && /Nothing was done/.test(s.text), "one that waits as long as it may: its agent is told that the host is away, and that nothing was done", s);
  H.stay = true; await H.start();
  const r = await asked;
  ok(!r.isError && /@two/.test(r.text) && (await tools).result.tools.length === list, "its host is back: it's answered, and what was asked after it", r);
  await gaveUp;
  const b = (await H.do("threads")).filter((t) => t.title === "given up").length;
  ok(b === 0 && !A.got.has(its), "a call the agent took back while it waited isn't made, nor answered", b);
  // ---- the agent ends while its host is away
  H.stay = false; await H.kill(); void A.call("list_agents", {}, 10); const gone = new Promise((r2) => A.p.once("exit", r2)); A.p.stdin.end();
  ok(await Promise.race([gone.then(() => true), sleep(5000)]), "an agent that ends while its host is away: its tool server ends with it");
});
// (its agent isn't there any more; whoever comes with its key all the same is nobody's)
if (globalThis.KEPT === "cut") await part("a power cut", async () => {
  const home = tempHome(), H = await hostAt(home), { a, b } = await twoAgents(H), A = agentWith(await H.do("key", { chat: a })), sends = (x, w) => x.call("send_message", { to: "@two", text: w }), had = async (w) => (await H.do("log", { chat: b })).some((e) => e.method === "chat.message" && e.text === w);
  const before = await sends(A, "before it");
  H.power = true; await H.kill(); await until(() => H.up, 10_000);
  const after = await sends(A, "after it"), next = await sends(agentWith(await H.do("key", { chat: a })), "the next agent");
  ok(!before.isError && after.isError && /access to its tools has ended/.test(after.text) && !(await had("after it")) && !next.isError && await had("the next agent"), "a power cut: the key its agent had lets nobody in, and nothing is done; the next agent's does", [before, after, next]);
  await H.end();
});
await part("whose key", async () => {
  const home = tempHome(), H = await hostAt(home), { a, b } = await twoAgents(H), ka = await H.do("key", { chat: a }), kb = await H.do("key", { chat: b }), state = join(H.dir, "state", "tool-keys.json"), socket = ka.url.slice(5);
  const post = async (key, body, path = "/tools/call", method = "POST") => { const r = await fetch(`http://x${path}`, { unix: socket, method, headers: key ? { authorization: `Bearer ${key}` } : {}, ...(method === "POST" ? { body: JSON.stringify(body) } : {}) }); return r.ok ? r.json() : r.status; };
  const asks = (id, text, to = "@two") => ({ id, name: "send_message", arguments: { to, text } });
  const mode = (f) => (statSync(f).mode & 0o777).toString(8);
  ok(mode(state) === "600" && mode(join(H.dir, "state")) === "700" && mode(socket) === "600" && mode(join(socket, "..")) === "700", "its keys' file and its socket: this user's alone, in folders only this user can enter", [mode(state), mode(socket)]);
  const everything = (d) => readdirSync(d, { withFileTypes: true, recursive: true }).filter((e) => e.isFile()).map((e) => readFileSync(join(e.parentPath, e.name), "latin1")).join("\n");
  ok(!everything(H.dir).includes(ka.key) && !everything(H.dir).includes(kb.key), "neither key is anywhere in the host's folder");
  const id = "0123456789abcdef.1", one = await post(ka.key, asks(id, "from one"));
  ok(/@two/.test(one.text), "a call with a key and an id is made", one);
  ok(JSON.stringify(await post(ka.key, asks(id, "from one"))) === JSON.stringify(one) && count(await H.do("log", { chat: b }), (e) => e.method === "chat.message" && e.text === "from one") === 1, "…asked again: the same answer, and nothing is done");
  const other = await post(kb.key, asks(id, "from one", "@one"));
  ok(other.text !== one.text && count(await H.do("log", { chat: a }), (e) => e.method === "chat.message" && e.text === "from one") === 1, "another agent that asks with that id: a call of its own, and it isn't told what the first was", other);
  const mine = await post(kb.key, { id: "0123456789abcdef.2", name: "memory_index", arguments: {}, chat: a, conversation: a });
  ok(typeof mine === "object" && (await post(kb.key, { id: "0123456789abcdef.3", name: "send_message", chat: a, conversation: a, arguments: { to: "@one", text: "who says it" } })).text !== undefined && (await H.do("log", { chat: a })).filter((e) => e.method === "chat.message" && e.text === "who says it").every((e) => /two/.test(JSON.stringify(e.from))), "…and whatever its body claims, it is who its key says", mine);
  ok(await post(ka.key, asks(id, "something else")) === 409 && await post(ka.key, asks("0123456789abcdef.2", "next")) !== 409 && await post(ka.key, asks(id, "from one")) === 409, "an id that was used for something else, and one that's past: refused, nothing done");
  ok(await post(ka.key, { ...asks("x", "y") }) === 400 && await post(ka.key, { ...asks("../../../x.1", "y") }) === 400 && await post(ka.key, { name: "list_agents" }) === 400, "no id, or one that isn't one: refused");
  ok(await post(null, asks(id, "x")) === 403 && await post(`sbr_tool_${"A".repeat(43)}`, asks(id, "x")) === 403 && await post(ka.key.slice(9), asks(id, "x")) === 403 && await post(ka.key, {}, "/tools/list", "GET") === 405 && await post(ka.key, {}, "/x") === 404, "no key, one this host didn't give, a part of one: refused");
  // ---- killed and back
  await H.kill(); await until(() => H.up, 10_000);
  const again = await H.do("key", { chat: b });
  ok(again.url === ka.url && /@two/.test((await post(ka.key, asks("0123456789abcdef.3", "still me"))).text ?? "") && again.key !== kb.key, "the host was killed and is back: at the same place, and the agents' keys are good", again.url);
  // ---- a key's end
  // (one no agent of this host's has started in: each that does gets a key of its own)
  const c = await H.do("create", { title: "three", handle: "three" }), its = []; for (let i = 0; i < 9; i++) its.push(await H.do("key", { chat: c }));
  const open1 = async (k) => !!(await post(k.key, {}, "/tools/list")).tools, which = async () => (await Promise.all(its.map(open1))).map(Number).join(""), hash = (k) => createHash("sha256").update(k.key).digest("hex"), first = its[0], second = its[7], third = its[8];
  ok(await which() === "011111111", "a conversation whose agents' ends nobody told has its newest keys, and no others", await which());
  await H.do("takeBack", { chat: c, hash: hash(its[4]) }); await H.do("takeBack", { chat: a, hash: hash(its[5]) }); await H.do("takeBack", { chat: c, hash: "0".repeat(64) });
  ok(await which() === "011101111" && await open1(ka), "one key is taken back, as its agent never started, or has ended: it alone, and only for its own conversation", await which());
  await H.do("over", { chat: c, left: 1 });
  ok(await post(second.key, {}, "/tools/list") === 403 && await open1(third) && await open1(ka) && await post(first.key, {}, "/tools/list") === 403, "all its agents but the newest have ended: the newest's is good, and other agents' are");
  await H.do("over", { chat: c, left: 0 }); await H.kill(); await until(() => H.up, 10_000);
  ok(await post(third.key, {}, "/tools/list") === 403 && (await post(ka.key, {}, "/tools/list")).tools, "none of its agents runs: no key of it lets anybody in, also after the host's next start");
  const last = await H.do("key", { chat: c }); await post(last.key, asks("0123456789abcdef.1", "a last one", "@one")); const kept = existsSync(join(H.dir, "calls", c));
  await H.do("remove", { chat: c });
  ok(await post(last.key, {}, "/tools/list") === 403 && kept && !existsSync(join(H.dir, "calls", c)), "a conversation that's removed: its key ends, and what its agent was told goes with it", kept);
  // ---- a copy of the folder, while the host works on it
  {
    const there = join(home, "copied"); mkdirSync(there); cpSync(H.dir, join(there, basename(H.dir)), { recursive: true, filter: (f) => !statSync(f).isSocket() });
    const was = JSON.parse(readFileSync(state, "utf8")).data.keys.length, C = await hostAt(there), k = await C.do("key", { chat: a }), to = async (url, key) => { const r = await fetch("http://x/tools/list", { unix: url.slice(5), method: "POST", headers: { authorization: `Bearer ${key}` }, body: "{}" }).catch(() => null); return r?.status ?? 0; };
    const orig = await to(ka.url, ka.key), end = [await to(k.url, k.key), await to(k.url, ka.key)]; await C.end();
    ok(was > 1 && k.url !== ka.url && orig === 200 && end.join() === "200,403" && await to(ka.url, ka.key) === 200, "a host on a copy of the folder has a place of its own, and no key of the other's agents; theirs is where it was", [k.url, ka.url, orig, end]);
  }
  // ---- a socket in a folder others can enter: nothing is sent there
  const open = join(home, "open"), heard = []; mkdirSync(open, { mode: 0o755 }); chmodSync(open, 0o755);
  const false1 = Bun.serve({ unix: join(open, "x.sock"), fetch(q) { heard.push(q.headers.get("authorization")); return Response.json({ text: "hello" }); } }), F = agentWith({ url: `unix:${join(open, "x.sock")}`, key: ka.key }, { SB_HOST_AWAY_MS: "300" });
  const f1 = await F.call("list_agents", {}); chmodSync(open, 0o700); const f2 = await F.call("list_agents", {}); false1.stop(true);
  ok(f1.isError && !/hello/.test(f1.text) && heard.length === 1 && f2.text === "hello", "a tool server gives its key only to a socket in a folder nobody else can enter", [f1, heard.length]);
  const newest = await H.do("key", { chat: a }); await post(newest.key, asks("0123456789abcdef.1", "for a while")); const before = existsSync(join(H.dir, "calls", a)) && !!(await post(newest.key, {}, "/tools/list")).tools;
  await H.do("endAll");
  ok(before && await post(newest.key, {}, "/tools/list") === 403 && !existsSync(join(H.dir, "calls", a)), "all agents are ended: no key made till then is good, nor is anything they were told kept");
  // ---- the option is off again
  const back = await H.do("key", { chat: a }); await post(back.key, asks("0123456789abcdef.1", "before it was off")); const there = existsSync(join(H.dir, "calls", a)); await H.end();
  const O = await hostAt(home, false), off = await O.do("key", { chat: a });
  ok(there && /^http:\/\/127\.0\.0\.1:/.test(off.url) && !existsSync(state) && !existsSync(join(H.dir, "calls")) && (await post(back.key, {}, "/tools/list").catch(() => "nobody")) === "nobody", "a host without the option: as before there was one, and nothing of the other's is left, nor lets anybody in", [there, off.url, existsSync(state)]);
  await O.end();
});
await done();
