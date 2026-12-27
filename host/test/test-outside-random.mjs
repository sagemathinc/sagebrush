// Agents outside, at random (messages/outside.ts, verbs/outside.ts, outside/program.ts): two hosts' messages and the program
// of an agent outside, writing to each other while answers are lost, connections cut, hosts killed, turns stopped, disks
// full, messages taken back or too late, and the program killed at any write to its disk. In the end each message was had once, in the order sent, or its sender was told
// that it wasn't. The whole programs with real kills: test-outside-killed.mjs. The conversations and the connections are
// stand-ins, the clock is the test's own.
//   bun host/test/test-outside-random.mjs            SEED=7 STEPS=5000: another run
// ci: checks.1 order=62 runner=bun
import "../../web/own-home.mjs";
import { chmodSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { loadKeys } from "../src/link/keys.ts";
import { idHere } from "../src/messages/away.ts";
import { openMessages } from "../src/messages/messages.ts";
import { openDisk, writeMe } from "../src/outside/disk.ts";
import { openProgram } from "../src/outside/program.ts";
import { b64u } from "../src/relay/wire.ts";
import { VerbTable } from "../src/verbs.ts";
import { openOutsideConns, registerOutsideVerbs } from "../src/verbs/outside.ts";
import { mkChats } from "./chats-kit.mjs";
import { budget } from "../src/link/budget.ts";
import { check, tempHome } from "./kit.mjs";
import { P1, person } from "./outside-kit.mjs";

const { ok, done } = check("outside-random");
const home = tempHome(), sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function run(seed, steps, log = false) {
  let s = seed >>> 0 || 1; const rnd = () => ((s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff), pick = (l) => l[Math.floor(rnd() * l.length)], maybe = (p) => rnd() < p;
  const dir = join(home, `r${seed}`), W = { t: 1_900_000_000_000, eat: 0, slow: 0 }, now = () => W.t, said = [];
  const me = await person({}), pdir = join(dir, "program"); mkdirSync(pdir, { recursive: true });
  const K = loadKeys(pdir), key = b64u(K.noise.raw), hosts = [0, 1].map((i) => ({ i, id: "ab"[i].repeat(26), key: "AB"[i].repeat(43), name: ["Studio", "Big server"][i], place: ["studio", "big-server"][i], chats: mkChats(now, () => maybe(0.3)), up: false, run: 0, agents: [], conns: new Set() }));
  const recs = await Promise.all([...hosts.map((h) => me.sign("host", h.key, { id: h.id, name: h.name, linked: true })), me.lets({ key, id: K.id })]), all = recs.map((rec) => ({ id: rec.sig, rec, person: true, since: 0 }));
  writeMe(pdir, { name: "sagebrush", computer: "c", relay: { url: "ws://x" }, root: me.key, since: 0 }, { records: recs.map((rec) => ({ rec, person: true })) });

  // ---- hosts
  function up(h) {
    const run = ++h.run, lets = () => [{ key, id: K.id, name: "sagebrush", called: "sagebrush", computer: "c", on: true, projects: [P1] }];
    h.up = true;
    const conns = openOutsideConns({ thereMs: 30, changed() {} });
    h.M = openMessages({ dir: join(dir, `h${h.i}`), chats: h.chats, now, log: (l) => said.push(`h${h.i} ${l}`), retryMs: 3_600_000, listMs: 15, alert: (c, text, about, again) => h.chats.notice(c, text, about, again), outsiders: { list: lets, instead: () => undefined, connected: (id) => h.run === run && conns.connected(id), tell: conns.tell } });
    const t = new VerbTable((l) => said.push(l)); registerOutsideVerbs(t, { peers: { outside: lets }, messages: h.M, global: { all: () => all, age: () => 0 }, conns, host: { id: h.id, name: h.name } });
    h.table = t; h.D = h.M.outside;
  }
  const kill = (h) => { h.up = false; h.run++; h.M.stop(); for (const c of [...h.conns]) c.end(1006, "killed"); h.chats.restart(); };
  let seq = 0;
  /** Marked as read by its agent; and it stays so. */
  const read = new Set(), unread = new Set(), still = () => { for (const k of read) if (P.disk.ins.has(k) && !P.disk.ins.get(k).read) unread.add(k); }, mark = (which) => { still(); try { for (const k of P.p.done(which).done) read.add(k); } catch {} };
  /** The connection of the program to a host, as link/dialhost.ts makes one: any answer may be lost, and the line with it. */
  const dial = (life) => async ({ to, onNote }) => {
    const h = hosts.find((x) => x.id === to.id); await sleep(rnd() * 3);
    if (!h.up || W.cut || !life.on) return { failed: { code: 4404, reason: "" } };
    let over = null, fin; const closed = new Promise((r) => { fin = r; }), hooks = [], c = { end(code, reason) { if (over) return; over = { code, reason }; h.conns.delete(c); for (const f of hooks) f(); fin(over); for (const f of waits) f({ closed: over }); waits.clear(); } }, waits = new Set(), table = h.table, run = h.run;
    h.conns.add(c);
    const ctx = { peer: { kind: "outside", id: key }, protocol: 1, signal: new AbortController().signal, conn: { key, via: "relay", id: `c${++seq}`, paired: true, pair() {}, notify: (m, p) => { if (over) return false; setTimeout(() => { if (!over && life.on) onNote(m, p); }, rnd() * 2); return true; }, onClose: (f) => { hooks.push(f); } } };
    const call = (m, p = {}) => new Promise((done) => {
      if (over || !life.on) { done({ closed: over ?? { code: 1006, reason: "" } }); return; }
      if (m === "outside.hello" && maybe(0.3)) setTimeout(() => { if (life.on) mark("all"); }, 1);
      waits.add(done); const wire = JSON.stringify(p), fin1 = (r) => { if (waits.delete(done)) done(r); };
      setTimeout(async () => {
        // (lost on its way there, or its answer on the way back)
        if (over || h.run !== run) return; if (maybe(Math.max(W.lose ?? 0, m === "outside.took" ? 0.2 : 0))) { c.end(1006, "cut"); return; }
        const r = await table.call(m, JSON.parse(wire), ctx);
        said.push(`h${h.i} run ${run} ${ctx.conn.id} ${m} ${wire.slice(0, 700)} => ${JSON.stringify(r).slice(0, 700)}`);
        if (over || h.run !== run) return; if (maybe(W.lose ?? 0)) { c.end(1006, "cut"); return; }
        setTimeout(() => fin1(JSON.parse(JSON.stringify(r))), rnd() * 2);
      }, rnd() * 2);
    });
    return { call, close: (code = 1000, reason = "") => c.end(code, reason), closed };
  };

  // ---- the program: killed at any write, before it or after it
  const P = { p: null, life: null, die: 0 };
  function start() {
    const life = { on: true }, disk = openDisk(pdir, (l) => said.push(`disk ${l}`));
    for (const k of ["in", "out", "know"]) { const f = disk[k]; disk[k] = (v) => { if (!life.on) throw new Error("dead"); if (P.full) throw new Error("ENOSPC: no space left on device"); if (P.die && !--P.die) { if (maybe(0.5)) f(v); life.on = false; W.kills = (W.kills ?? 0) + 1; throw new Error("killed"); } return f(v); }; }
    P.life = life; P.disk = disk;
    P.p = openProgram({ disk, keys: K, version: "t", log: (l) => said.push(`p ${l}`), now, dial: dial(life), budget: () => budget(1e9, 1e9), times: { retryMs: 12, awayMs: 12, laterMs: 8, waitMs: 25, sleepMs: 20 } });
  }
  for (const h of hosts) { mkdirSync(join(dir, `h${h.i}`), { recursive: true }); up(h); for (const k of [0, 1]) { const c = `${"abcd"[h.i * 2 + k]}`.repeat(16); h.chats.add(c); h.M.setAgent(c, { handle: `agent-${h.i}${k}`, tags: [P1] }); h.agents.push({ h, c, handle: `agent-${h.i}${k}` }); } }
  start();
  const agents = hosts.flatMap((h) => h.agents);
  await sleep(40);

  // ---- what each was told of its own
  const out = [], into = []; let n = 0; const tasks = new Set(), task = (p) => { tasks.add(p); p.finally(() => tasks.delete(p)); };
  for (let i = 0; i < steps; i++) {
    W.t += 2500 + Math.floor(rnd() * 2000); W.lose = maybe(0.3) ? 0.12 : 0;
    const x = rnd();
    if (x < 0.3) { const l = [...new Set([pick(agents), ...(maybe(0.2) ? [pick(agents)] : [])])], text = `out ${++n}`, r = { text, to: l, life: P.life, names: l.map((a) => `${a.handle}@${a.h.place}`), o: { lot: (0x10000000000000 + n).toString(16).padStart(16, "0"), ...(maybe(0.15) ? { within: 0.1 } : {}) } }; out.push(r); if (P.life.on) task(P.p.send(r.names, text, r.o).then((a) => { if (r.life.on) r.a = a; }).catch(() => {})); else r.none = true; }
    else if (x < 0.6) { const a = pick(agents), text = `in ${++n}`, r = { text, a, run: a.h.run }; into.push(r); if (a.h.up) task(Promise.resolve(a.h.M.send(a.c, "sagebrush@outside", text, maybe(0.15) ? 0.1 : undefined)).then((y) => { r.r = y; }).catch(() => {})); }
    else if (x < 0.7) { const a = pick(agents); a.h.chats.finish(a.c, pick(["ended", "failed"])); if (a.h.up) a.h.D.happened(a.c); }
    else if (x < 0.73) { const a = pick(agents); a.h.chats.stop(a.c); if (a.h.up) a.h.D.happened(a.c); }
    else if (x < 0.78) { const h = pick(hosts); if (h.up) kill(h); else up(h); }
    else if (x < 0.82) { P.die = 1 + Math.floor(rnd() * 8); }
    else if (x < 0.86) { const h = pick(hosts); if (h.up) h.M.setPaused(!h.M.isPaused()); }
    else if (x < 0.9) { for (const h of hosts) for (const c of [...h.conns]) c.end(1006, "cut"); W.cut = maybe(0.5); }
    else if (x < 0.94) { if (P.life.on) mark(maybe(0.5) ? "all" : [1 + Math.floor(rnd() * 40)]); }
    else if (x < 0.95) P.full = !P.full && maybe(0.5);
    else if (x < 0.97) { const h = pick(hosts); h.full = !h.full && maybe(0.5); chmodSync(join(dir, `h${h.i}`), h.full ? 0o500 : 0o700); }
    else if (x < 0.99) { const m = pick([...P.disk.outs.values()].slice(-6)); if (m && P.life.on) P.p.drop(m.id); }
    if (!P.life.on && maybe(0.6)) { P.p.stop(); for (const h of hosts) for (const c of [...h.conns]) c.end(1006, "killed"); start(); }
    if (maybe(0.5)) await sleep(rnd() * 6);
  }
  // ---- all is well again
  W.lose = 0; W.cut = P.full = false; P.die = 0; for (const h of hosts) { chmodSync(join(dir, `h${h.i}`), 0o700); if (!h.up) up(h); h.M.setPaused(false); }
  if (!P.life.on) { P.p.stop(); for (const h of hosts) for (const c of [...h.conns]) c.end(1006, "killed"); start(); }
  await Promise.race([Promise.all(tasks), sleep(2000)]);
  // (as a command does whose program was killed before it answered: it asks again, with its id for the send)
  for (const r of out) if (!r.none && !r.a) { r.late = true; r.a = await P.p.send(r.names, r.text, r.o); }
  const quiet = () => [...P.disk.outs.values()].every((m) => m.state === "over") && hosts.every((h) => !h.M.held().length);
  // (a long run leaves a lot to bring)
  for (let k = 0; k < Math.max(400, steps) && !quiet(); k++) { W.t += 61_000; for (const a of agents) { a.h.chats.finish(a.c); a.h.D.happened(a.c); } for (const h of hosts) h.M.setPaused(false); P.p.kick(); await sleep(15); }
  await sleep(60);

  // ---- what it came to
  const bad = [], had = new Map(agents.map((a) => [a, a.h.chats.all.get(a.c).log.map((m) => m.text)]));
  if (!quiet()) bad.push(["something waits still", [...P.disk.outs.values()].filter((m) => m.state !== "over").slice(0, 3), hosts.map((h) => h.M.held().length), P.p.status()]);
  const count = (l, t) => l.filter((y) => y === t).length, num = (y) => Number(y.split(" ")[1]), late = new Set(out.flatMap((r) => (r.late ? r.text : []))), inOrder = (l0) => { const l = l0.filter((y) => !late.has(y)); return l.every((y, i) => !i || num(y) > num(l[i - 1])); };
  let fine = 0, refused = 0;
  for (const r of out) for (const a of r.to) {
    const c = count(had.get(a), r.text), m = [...P.disk.outs.values()].find((y) => y.lot === r.o.lot && y.to === a.handle && y.host === a.h.id), x = r.a?.find((y) => y.to === `${a.handle}@${a.h.place}`);
    if (c > 1) bad.push(["given twice", r.text, c]);
    if (x?.ok && !m) bad.push(["taken, and gone from its disk", r.text]);
    if (m && !m.no && c !== 1) bad.push(["called delivered, and it isn't there", r.text, m]);
    if (m?.no && !m.unsure && c) bad.push(["called undelivered, and it's there", r.text, m]);
    if (m?.no && m.no !== "you took it back" && !x?.state?.includes("Not delivered") && ![...P.disk.ins.values()].some((y) => y.id === `about ${m.id}`)) bad.push(["not delivered, and nobody was told", r.text, m, x]);
    if (c) fine++; else if (m) refused++;
  }
  for (const a of agents) if (!inOrder(had.get(a))) bad.push(["out of order there", a.handle, had.get(a), [...P.disk.outs.values()].filter((m) => m.host === a.h.id && m.to === a.handle).map((m) => [m.n, m.text, m.state, m.at, m.id])]);
  const mine = [...P.disk.ins.values()].filter((m) => m.host).sort((x, y) => x.n - y.n);
  for (const r of into) {
    const c = mine.filter((m) => m.text === r.text).length, told = r.a.h.chats.notices(r.a.c).find((y) => y.includes(JSON.stringify(r.text)));
    if (c > 1) bad.push(["came twice", r.text]);
    if (/^(Delivered|Held)/.test(r.r ?? "") && !c && !told) bad.push(["taken, and it never came, and nobody was told", r.text, r.r]);
    if (c && told && !/may not/.test(told)) bad.push(["called undelivered, and it came", r.text, told]);
    if (c) fine++;
  }
  still(); if (unread.size) bad.push(["marked as read, and unread again", [...unread]]);
  for (const a of agents) if (!inOrder(mine.filter((m) => m.from === `${a.handle}@${a.h.place}`).map((m) => m.text))) bad.push(["out of order here", a.handle]);
  void idHere;
  P.p.stop(); for (const h of hosts) h.M.stop();
  if (process.env.LOUD) for (const b of bad) console.log(JSON.stringify(b));
  if (process.env.LOUD) for (const b of bad) if (/order there/.test(b[0])) { const l = b[2].filter((y, i) => (i && num(y) < num(b[2][i - 1])) || (i < b[2].length - 1 && num(y) > num(b[2][i + 1]))), ids = b[3].filter((x) => l.includes(x[1])).map((x) => x[4]); console.log(ids, said.filter((y) => ids.some((id) => y.includes(id))).join("\n")); }
  return { bad, fine, refused, out: out.length, into: into.length, kills: W.kills ?? 0 };
}

const steps = Number(process.env.STEPS ?? 700), seeds = process.env.SEED ? [Number(process.env.SEED)] : [1, 2, 3, 4, 5, 6];
const rs = await Promise.all(seeds.map(async (x) => [x, await run(x, steps, !!process.env.SEED)]));
for (const [seed, r] of rs) ok(!r.bad.length && r.fine > 40, `seed ${seed}: ${r.out} messages from outside, ${r.into} to it, its program killed ${r.kills} times, ${r.fine} came: each came once and in order, or its sender was told`, [r.bad.length, r.fine, r.refused, r.bad.slice(0, 3)]);
done();
