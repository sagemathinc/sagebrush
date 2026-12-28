// The real host (main.ts, with the stand-in Claude Code) under many chats, killed every few seconds, now and then stopped as
// for an update, for as long as asked; some keepers are killed too. In the end each message reached its agent once, each turn
// has its end, all that was said is in the chat once and in order, and nothing is left running.
//   KEEPER=<sb-keeper> bun host/test/keeper/violent-host.mjs <minutes> [chats]      SEED=n
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { endAll, nap, until, world } from "./host-kit.mjs";

const [min = 5, many = 24] = process.argv.slice(2).map(Number), { KEEPER, SEED = "1" } = process.env, home = mkdtempSync(join(tmpdir(), "sbkv-")), w = world(home, "h", KEEPER);
let seed = Number(SEED); const rnd = () => ((seed = (seed * 48271) % 2147483647) / 2147483647), pick = (n) => Math.floor(rnd() * n);
const t0 = Date.now(), end = t0 + min * 60_000, n = { killed: 0, stopped: 0, keepers: 0, sent: 0, steered: 0, stops: 0 };
let up = null;
/** One start at a time; whoever needs the host waits for it. */
const start = () => (w.alive ? undefined : (up ??= (async () => { while (!w.alive) await w.up(); })().finally(() => { up = null; })));
const ask = async (what, x = {}) => { for (;;) { await start(); let r, gone = false; try { r = await w.do(what, x); } catch (e) { if (/write|EPIPE|null/.test(e.message)) gone = true; else throw e; } if (!gone && r !== null) return r; if (!gone && w.alive) return r; await nap(10); } };
await start();
const chats = []; for (let i = 0; i < many; i++) chats.push({ i, id: await ask("create"), sent: [], stops: 0 });
const ends = (async () => { while (Date.now() < end) {
  await nap(300 + pick(rnd() < 0.3 ? 700 : 6000));
  if (!w.alive) continue;
  if (rnd() < 0.25) { n.stopped++; await Promise.race([w.do("leave").catch(() => {}), nap(3000)]); await Promise.race([w.down(), nap(3000)]); if (w.alive) await w.kill(); } else { n.killed++; await w.kill(); }
  await nap(rnd() < 0.1 ? 3000 : pick(400)); await start();
} })();
const dies = (async () => { while (Date.now() < end) { await nap(6000 + pick(12_000)); const run = join(w.dir, "run"), l = readdirSync(run).filter((x) => /\.\d+$/.test(x)); if (!l.length) continue; try { const p = Number(readFileSync(join(run, l[pick(l.length)], "began"), "utf8").split(" ")[2]); if (p > 1) { process.kill(p, "SIGKILL"); n.keepers++; } } catch {} } })();
const page = (c) => ask("page", { chat: c.id }), has = (p, id) => p.events.some((e) => e.method === "chat.message" && e.params.id === id) && p.events.findLast((e) => e.params.id === id)?.params.state !== "dropped";
const talks = chats.map(async (c) => {
  while (Date.now() < end) {
    const p = await page(c), id = `c${c.i}m${c.sent.length + 1}`, words = 5 + pick(60), steer = p.running && rnd() < 0.5;
    if (p.running && !steer) { if (rnd() < 0.05) { n.stops++; c.stops++; await ask("stop", { chat: c.id }); } await nap(100 + pick(500)); continue; }
    const text = steer ? `and this <${id}>` : rnd() < 0.2 ? `tool a-file <${id}>` : `steady ${words} ${10 + pick(60)} w <${id}>`;
    c.sent.push({ id, text, steer, words: text.startsWith("steady") ? words : 0 }); n.sent++; if (steer) n.steered++;
    for (;;) { if (has(await page(c), id)) break; try { await ask("send", { chat: c.id, id, text, ...(steer ? { steer } : {}) }); } catch (e) { if (!/duplicate|already/.test(e.message)) throw e; } }
    await nap(pick(800));
  }
});
const tells = setInterval(() => console.log(JSON.stringify({ min: Math.round((Date.now() - t0) / 60_000), ...n })), 60_000);
await Promise.all([ends, dies, ...talks]); clearInterval(tells);
const wrong = [];
for (const c of chats) await until(async () => !(await page(c)).running, 120_000, `chat ${c.i} comes to an end`).catch((e) => wrong.push(e.message));
await nap(500);
const asked = w.asked().join("\n");
for (const c of chats) {
  const p = await page(c), began = p.events.filter((e) => e.params.event?.type === "turn_started").map((e) => e.params.turn_id), done = p.events.filter((e) => e.params.event?.type === "turn_finished"), of = (t) => done.filter((e) => e.params.turn_id === t);
  for (const t of began) if (of(t).length !== 1) wrong.push(`chat ${c.i}: turn ${t} has ${of(t).length} ends`);
  if (new Set(began).size !== began.length) wrong.push(`chat ${c.i}: a turn began twice`);
  for (const m of c.sent) {
    const times = asked.split(`<${m.id}>`).length - 1, last = p.events.findLast((e) => e.method === "chat.receipt" && e.params.id === m.id)?.params.state;
    // (never, only if the chat says so: the person's Stop dropped it or ended its turn before its agent took it, or its program
    //  died, with its keeper; the stand-in takes what's put into a turn only at that turn's end)
    const its = p.events.findLast((e) => (e.method === "chat.receipt" && e.params.id === m.id || e.params.event?.type === "turn_started" && e.params.messages?.includes(m.id)) && e.params.turn_id)?.params.turn_id, cut = its && of(its)[0]?.params.event.outcome !== "completed";
    if (times > 1 || !times && last !== "dropped" && !cut && !(m.steer && ["unread", "possibly_delivered", "delivered"].includes(last))) wrong.push(`chat ${c.i}: ${m.id} reached its agent ${times} times (${last})`);
    const msg = p.events.findLast((e) => e.method === "chat.message" && e.params.id === m.id), turn = p.events.find((e) => e.params.event?.type === "turn_started" && e.params.messages?.includes(m.id))?.params.turn_id;
    if (!msg) wrong.push(`chat ${c.i}: ${m.id} isn't in the chat`);
    if (!m.words || !turn || of(turn)[0]?.params.event.outcome !== "completed") continue;
    const parts = new Map();
    // (each part's last writing counts: a part is written anew, whole, when its agent has said all of it)
    for (const { params: { turn_id, event: v } } of p.events) if (turn_id === turn && v?.message && (v.type === "text_delta" || v.type === "message_revised")) { const x = parts.get(v.message); if (v.type === "message_revised") parts.set(v.message, { r: v.revision, t: "" }); else if (!x || (v.revision ?? 0) >= x.r) parts.set(v.message, { r: v.revision ?? 0, t: (x && (v.revision ?? 0) === x.r ? x.t : "") + v.text }); }
    const text = [...parts.values()].map((x) => x.t).join(""), said = [...text.matchAll(/\bw\.(\d+)\b/g)].map((x) => Number(x[1])), first = said.slice(0, m.words);
    if (first.length !== m.words || first.some((x, i) => x !== first[0] + i)) wrong.push(`chat ${c.i}: ${m.id}'s words aren't whole: ${said.join(" ").slice(0, 200)}`);
  }
  for (const e of done) if (e.params.event.outcome === "error" && !e.params.event.ended) wrong.push(`chat ${c.i}: a turn failed without a reason ${JSON.stringify(p.events.filter((x) => x.params.turn_id === e.params.turn_id).slice(-3).map((x) => x.params.event))}`);
}
const failed = (await Promise.all(chats.map(page))).flatMap((p) => p.events.filter((e) => e.params.event?.type === "turn_finished").map((e) => `${e.params.event.outcome}${e.params.event.ended ? ` by ${e.params.event.ended.by}` : ""}`)), count = Object.groupBy(failed, (x) => x);
const odd = w.left().filter((f) => /^left-/.test(f) || /\.part$/.test(f)); if (odd.length) wrong.push(`left: ${odd}`);
await w.leave(); endAll(KEEPER, w.dir);
console.log(JSON.stringify({ minutes: min, chats: many, ...n, turns: Object.fromEntries(Object.entries(count).map(([k, v]) => [k, v.length])), wrong: wrong.length }));
for (const x of wrong.slice(0, 20)) console.log(`FAIL ${x.slice(0, 600)}`);
if (wrong.length) console.log(home); else rmSync(home, { recursive: true, force: true });
process.exit(wrong.length ? 1 : 0);
