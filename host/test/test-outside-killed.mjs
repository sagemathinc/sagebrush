// The whole of it, killed at any step: the relay, two hosts with their agents, and the program of an agent outside, each a
// process of its own, ended by SIGKILL before a write to its disk, half way through one, or as it says something, and at any
// moment; the relay too. Messages go both ways all the while. In the end each came once, in the order sent, or its sender
// was told that it didn't. (Its rules, at random and faster: test-outside-random.mjs.)
//   bun host/test/test-outside-killed.mjs            SEED=7 MANY=400: another run, of so many messages each way
// ci: checks.1 order=62 runner=bun
import "../../web/own-home.mjs";
import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { loadKeys } from "../src/link/keys.ts";
import { writeMe } from "../src/outside/disk.ts";
import { askProgram, socketOf } from "../src/outside/where.ts";
import { b64u } from "../src/relay/wire.ts";
import { pairedClient } from "./client.mjs";
import { check, spawnTracked, tempHome, until } from "./kit.mjs";
import { give, P1, person, relayAt } from "./outside-kit.mjs";

const { ok, done } = check("outside-killed");
const home = tempHome(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), SINCE = Date.now(), SPEED = 90, MANY = Number(process.env.MANY ?? 90);
let seed = Number(process.env.SEED ?? Math.floor(Math.random() * 1e6)); const first = seed, rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff), pick = (l) => l[Math.floor(rnd() * l.length)];
process.env.STUB_LOG = join(home, "stub.log");

/** One process: asked over its stdin; gone when it's killed, and started again. */
function one(ROLE, dir, WITH = {}) {
  const x = { dir, ROLE, kills: 0, up: false };
  x.start = async () => {
    const p = spawnTracked(process.execPath, [new URL("./one-that-dies.mjs", import.meta.url).pathname], { stdio: ["pipe", "pipe", "inherit"], env: { ...process.env, ROLE, DIR: dir, SPEED: String(SPEED), SINCE: String(SINCE), WITH: JSON.stringify(WITH) } }), asks = new Map(); let n = 0, up; const ready = new Promise((r) => { up = r; });
    p.stdin.on("error", () => {});
    createInterface({ input: p.stdout }).on("line", (l) => { let m; try { m = JSON.parse(l); } catch { return; } if (m.n === 0) { x.up = true; up(); return; } asks.get(m.n)?.(m); asks.delete(m.n); });
    x.over = new Promise((r) => p.once("exit", () => { x.up = false; for (const f of asks.values()) f({ gone: true }); asks.clear(); up(); r(); }));
    x.do = (what, q = {}) => new Promise((r) => { if (!x.up) { r({ gone: true }); return; } const k = ++n; asks.set(k, r); p.stdin.write(`${JSON.stringify({ n: k, do: what, ...q })}\n`); });
    x.kill = () => { p.kill("SIGKILL"); return x.over; };
    await ready;
  };
  /** Up, whatever happened: started again as often as it takes. */
  x.keep = async () => { for (let i = 0; !x.up; i++) { if (i > 20) throw new Error(`${ROLE} doesn't start`); if (x.over) { await x.over; x.kills++; } await x.start(); } };
  return x;
}
const get = async (x, what, q) => { const r = await x.do(what, q); if (r.gone || r.e) throw new Error(`${what}: ${r.e ?? "gone"}`); return r.r; };

const relay = await relayAt(home), me = await person(relay), dir = join(home, "sagebrush"), hosts = [one("host", join(home, "a"), { name: "Studio", relay: relay.at }), one("host", join(home, "b"), { name: "Big server", relay: relay.at })], places = ["studio", "big-server"];
mkdirSync(dir, { recursive: true, mode: 0o700 }); await Promise.all(hosts.map((h) => h.start()));
const K = loadKeys(dir); for (const [i, h] of hosts.entries()) { Object.assign(h, await get(h, "keys"), { place: places[i] }); h.keyOf = h.key; h.idOf = h.id; h.called = ["Studio", "Big server"][i]; }
const recs = [...await Promise.all(hosts.map((h) => me.host(h))), await me.project(P1, "Landing page"), await me.lets({ key: b64u(K.noise.raw), id: K.id })], agents = [];
for (const h of hosts) {
  const { client } = await until(async () => { try { return await pairedClient({ url: `${relay.url}/v1/connect?host=${h.id}`, hostId: h.id, hostKey: Buffer.from(h.key, "base64url"), token: relay.token, device: me.device }, { kind: "browser", code: await get(h, "link") }); } catch { return null; } }, 15_000);
  await client.call("global.hello", { key: me.key }); await give(client, ...recs);
  for (const k of [0, 1]) { const chat = (await client.call("chat.create", { agent: "claude", title: `agent ${k}` })).result.conversation.id, handle = `agent-${h.place[0]}${k}`; await get(h, "set", { chat, handle, tags: [P1] }); agents.push({ h, chat, handle, name: `${handle}@${h.place}` }); }
  client.close?.();
}
writeMe(dir, { name: "sagebrush", computer: "work laptop", relay: relay.at, root: me.key, since: Date.now() }, { records: recs.map((rec) => ({ rec, person: true })) });
const P = one("program", dir); await P.start();
/** A command, as cli.ts asks: again, where the program was killed before it answered. */
const ask = async (q) => { for (;;) { const a = await askProgram(socketOf(dir), { ...q, v: "t" }); if (a !== "gone") { if ("error" in a) return a; return a.r; } await sleep(30); } };
ok(await until(async () => (await ask({ cmd: "status" })).hosts.every((h) => h.connected), 20_000), `everything is up (SEED=${first})`);

// ---- messages both ways, and kills
const out = [], into = []; let n = 0, going = true, cuts = 0;
const keeper = (async () => { while (going) { for (const x of [P, ...hosts]) await x.keep(); await sleep(20); } })();
const reaper = (async () => {
  while (going) {
    await sleep(60 + rnd() * 400);
    const x = rnd(), it = rnd() < 0.55 ? P : pick(hosts);
    if (x < 0.65) void it.do("die", { at: 1 + Math.floor(rnd() * (it === P ? 14 : 40)), half: rnd() < 0.5 });
    else if (x < 0.85) { if (it.up) void it.kill(); }
    else if (x < 0.93) { cuts++; await relay.stop(); await sleep(rnd() * 400); await relay.again(); }
    else if (it === P) { void P.do("full", { on: true }); await sleep(300); void P.do("full", { on: false }); }
  }
})();
const from = async () => { for (let i = 0; i < MANY; i++) { const a = pick(agents), text = `out ${++n}`, r = { a, text }; out.push(r); r.r = (await ask({ cmd: "send", to: [a.name], text, lot: String(n).padStart(16, "0") }))[0]; await sleep(rnd() * 260); } };
const to = async () => { for (let i = 0; i < MANY; i++) { const a = pick(agents), text = `in ${++n}`, r = { a, text }; into.push(r); while (!a.h.up) await sleep(20); r.r = (await a.h.do("send", { chat: a.chat, text })).r; await sleep(rnd() * 260); } };
await Promise.all([from(), to()]);
going = false; await Promise.all([keeper, reaper]); for (const x of [P, ...hosts]) { if (x.up) await x.kill(); await x.keep(); }

// ---- all is well again: what waits goes
const files = (way) => readdirSync(join(dir, way)).filter((f) => /^\d+\.json$/.test(f)).sort().map((f) => JSON.parse(readFileSync(join(dir, way, f), "utf8")).data);
const quiet = await until(async () => files("out").every((m) => m.state === "over") && (await Promise.all(hosts.map((h) => get(h, "held")))).every((x) => !x), 60_000);
ok(quiet, "with all of them back, nothing waits any more", [files("out").filter((m) => m.state !== "over").slice(0, 3), await ask({ cmd: "status" })]);
const kills = P.kills + hosts[0].kills + hosts[1].kills, outs = files("out"), ins = files("in"), bad = [], inOrder = (l) => l.every((y, i) => !i || Number(y.split(" ")[1]) > Number(l[i - 1].split(" ")[1])); let came = 0, said = 0;
const has = new Map(); for (const a of agents) has.set(a, await get(a.h, "had", { chat: a.chat }));
for (const r of out) {
  const c = has.get(r.a).had.filter((y) => y === r.text).length, m = outs.find((y) => y.text === r.text);
  if (c > 1) bad.push(["given twice", r.text]);
  if (r.r?.ok && !m) bad.push(["taken, and gone", r]);
  if (m && !m.no && c !== 1) bad.push(["called delivered, and it isn't there", m]);
  if (m?.no && !m.unsure && c) bad.push(["called undelivered, and it's there", m]);
  if (m?.no && r.r?.ok && !ins.some((y) => y.id === `about ${m.id}`)) bad.push(["not delivered, and nobody was told", m]);
  if (c) came++; else said++;
}
for (const a of agents) if (!inOrder(has.get(a).had)) bad.push(["out of order there", a.name, has.get(a).had]);
let back = 0, un = 0; const mine = ins.filter((m) => m.host);
for (const r of into) {
  const c = mine.filter((m) => m.text === r.text).length, told = has.get(r.a).told.find((y) => y.includes(JSON.stringify(r.text)));
  if (c > 1) bad.push(["came twice", r.text]);
  if (/^(Delivered|Held)/.test(r.r ?? "") && !c && !told) bad.push(["taken, and it never came, and nobody was told", r.text, r.r]);
  if (c && told && !/may not/.test(told)) bad.push(["called undelivered, and it came", r.text, told]);
  if (c) back++; else un++;
}
for (const a of agents) { const l = mine.filter((m) => m.from === a.name).map((m) => m.text); if (!inOrder(l)) bad.push(["out of order here", a.name, l]); }
ok(!bad.length, `${out.length} messages from outside (${came} came, ${said} refused or not sent), ${into.length} to it (${back} came, ${un} cut off as they were written): each once and in order, or its sender was told`, [bad.length, bad.slice(0, 3)]);
if (process.env.LOUD) for (const b of bad) console.log(JSON.stringify(b));
ok(kills > MANY / 12 && came + back > MANY, `…with ${P.kills} kills of the program, ${hosts[0].kills + hosts[1].kills} of the hosts, and the relay's ${cuts}`);
for (const x of [P, ...hosts]) await x.kill(); await relay.stop();
done();
