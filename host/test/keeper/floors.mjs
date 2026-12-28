// A release that repairs a fault in the keeper, or in Claude Code: what ran under an older one is ended by the first host of
// that release, at once ("now": its turn is cut off, the chat says why, and it goes on in the new one by itself) or once its
// turn is over ("replace"). And that host killed at each of its steps meanwhile.
//   KEEPER=<sb-keeper> bun host/test/keeper/floors.mjs      EVERY=n
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { join } from "node:path";
import { differ, endAll, nap, shown, until, world } from "./host-kit.mjs";

const home = mkdtempSync(join(tmpdir(), "sbkf-")), { KEEPER, EVERY = "1" } = process.env;
let bad = 0, extra = 0;
const ok = (c, what, x) => { if (!c) bad++; console.log(`${c ? "ok  " : "FAIL"} ${what}${!c && x !== undefined ? `  ${JSON.stringify(x)?.slice(0, 1800)}` : ""}`); };
const kinds = { now: { FLOORS: JSON.stringify({ keeper: { replace: 2, now: 2 }, programs: {} }), KEEPER_V: "2" }, replace: { FLOORS: JSON.stringify({ keeper: { replace: 2, now: 0 }, programs: {} }), KEEPER_V: "2" }, program: { FLOORS: JSON.stringify({ keeper: { replace: 0, now: 0 }, programs: { claude: { now: "999.0.0" } } }) } };
const lives = (pid) => { try { return pid > 1 && !/^\d+ \(.*\) Z/.test(readFileSync(`/proc/${pid}/stat`, "utf8")); } catch { return false; } };
/** Two chats of one host, one in a turn and one idle; the next host has the floors, killed at its step `die`, and the one after it. */
async function life(kind, name, die = 0, count = false) {
  const w = world(home, name, KEEPER, {}), F = kinds[kind], gate = join(home, `gate-${name}`);
  await w.up();
  const busy = await w.do("create", {}), idle = await w.do("create", {}), page = (chat) => w.do("page", { chat }), ends = (p) => p.events.filter((e) => e.params.event?.type === "turn_finished").length;
  await w.do("send", { chat: idle, id: "i1", text: "remember plums" }); await until(async () => ends(await page(idle)) === 1);
  await w.do("send", { chat: busy, id: "b1", text: `do:gate-${name}` });
  await until(async () => (await page(busy)).running && (await page(busy)).events.some((e) => e.params.event?.effort)); await nap(250);
  const [a] = await w.do("programs", { chat: busy }), [b] = await w.do("programs", { chat: idle });
  await w.kill();
  // (that release's hosts, one after the other)
  let left = die, starts = 0;
  const up = async () => { while (!w.alive) { if (++starts > 20) throw new Error("it doesn't stay"); await w.up({ ...F, DIE: String(left), ...(count ? { COUNT: "1" } : {}) }); left = 0; } };
  const ask = async (what, x) => { for (;;) { await up(); const r = await w.do(what, x); if (w.alive) return r; await nap(0); } };
  const look = (chat) => ask("page", { chat });
  const over = async (chat, n) => until(async () => { const p = await look(chat); return ends(p) >= n && !p.running && p; }, 30_000, `${n} ends`);
  await up();
  // (cut off, it goes on by itself, before anybody lets what it waited for go)
  if (kind !== "replace") await over(busy, 2);
  const during = lives(a);
  writeFileSync(gate, "");
  const p = await over(busy, kind === "replace" ? 1 : 2);
  await until(() => !lives(a) && !lives(b), 20_000, "the old ones' end");
  const sends = async (chat, id, text, n) => { for (;;) { const p = await look(chat); if (p.events.some((e) => e.method === "chat.message" && e.params.id === id) && !p.events.some((e) => e.params.id === id && e.params.state === "dropped")) break; await ask("send", { chat, id, text }).catch((e) => { if (!/duplicate|already/.test(e.message)) throw e; }); } return over(chat, n); };
  const q = await sends(busy, "b2", "hello", ends(p) + 1), r = await sends(idle, "i2", "what fruit", 2);
  const now = [...(await ask("programs", { chat: busy })), ...(await ask("programs", { chat: idle }))], vers = readdirSync(join(w.dir, "run")).filter((n) => /\.\d+$/.test(n)).map((n) => JSON.parse(readFileSync(join(w.dir, "run", n, "about"), "utf8")).keeper);
  const steps = count ? await w.do("steps") : 0, asked = w.asked(), log = w.log();
  await w.leave(); endAll(KEEPER, w.dir);
  // (killed between its go-on message's turn beginning and its agent being given it, that one shows as cut off and the message
  //  begins another, as at any start: the host doesn't begin a message of its own twice in silence)
  const one = (l) => { const cut = l.filter((e) => e.params.event?.code === "host_stopped" && l.some((s) => s.params.turn_id === e.params.turn_id && s.params.event?.type === "turn_started" && s.params.messages?.some((m) => m.startsWith("on-")))).map((e) => e.params.turn_id); extra += cut.length; return l.filter((e) => !cut.includes(e.params.turn_id) && !(cut.length && e.method === "chat.receipt" && e.params.id?.startsWith("on-") && e.params.state === "dropped")); };
  const plain = (x) => JSON.parse(JSON.stringify(shown(one(x.events))).replaceAll(`gate-${name}`, "GATE").replace(/"again":\{"at":\d+/g, `"again":{"at":0`).replace(/"on-[^"]+"/g, `"on"`).replace(/"again":"[^"]+"/g, `"again":"it"`));
  return { a, b, during, now, vers, steps, log, asked: asked.map((x) => x.replaceAll(`gate-${name}`, "GATE")), busy: plain(q), idle: plain(r) };
}
for (const kind of Object.keys(kinds)) {
  const x = await life(kind, `${kind}-plain`, 0, true), evs = x.busy.map((e) => e.event).filter(Boolean), says = evs.find((e) => e.type === "turn_error");
  if (kind === "replace") {
    ok(x.during && !says && x.asked.filter((m) => m.includes("do:GATE")).length === 1, `${kind}: its turn goes on to its end in the program it had`, [says, x.asked]);
  } else {
    ok(!x.during && /repair a security fault/.test(says?.message ?? "") && says.code === "host_stopped", `${kind}: ended at once, and the chat says: ${says?.message}`, evs);
    ok(x.asked.length === 5 && /cut off because this host restarted for an upgrade/.test(x.asked.find((m, i) => i > 1 && m.includes("cut off")) ?? ""), `${kind}: its turn goes on by itself, its agent told why`, x.asked);
  }
  ok(!x.now.includes(x.a) && !x.now.includes(x.b) && (kind === "program" || x.vers.every((v) => v === 2)), `${kind}: then each has another program, under the new keeper`, [x.a, x.b, x.now, x.vers]);
  ok(/plums/.test(JSON.stringify(x.idle.at(-2)) + JSON.stringify(x.idle)), `${kind}: the idle one's next message goes on in its session, and nothing is said`, x.idle);
  if (kind === "program") continue;
  const jobs = []; for (let n = 1; n <= x.steps + 3; n += Number(EVERY)) jobs.push(n);
  const wrong = []; let k = 0;
  await Promise.all(Array.from({ length: Math.max(2, availableParallelism() - 4) }, async () => { for (let n; (n = jobs[k++]); ) {
    let why = null;
    try { const r = await life(kind, `${kind}-${n}`, n); const d = differ(r.busy, x.busy) ?? differ(r.idle, x.idle); if (d) why = d; else if (JSON.stringify(r.asked.toSorted()) !== JSON.stringify(x.asked.toSorted())) why = { asked: r.asked, was: x.asked }; else if (r.now.includes(r.a) || r.now.includes(r.b)) why = { still: r.now }; } catch (e) { why = { error: e.message }; }
    if (why) { wrong.push(n); if (wrong.length < 8) console.log(`FAIL ${kind}-${n} ${JSON.stringify(why).slice(0, 1200)}`); } else rmSync(join(home, `${kind}-${n}`), { recursive: true, force: true });
  } }));
  ok(!wrong.length, `${kind}: that host killed at each of its ${jobs.length} steps looked at: the same in the end${extra ? ` (${extra} with its go-on message's turn begun twice, given once)` : ""}`, wrong); extra = 0;
}
// (one at the floor, or above: every later host of that release lets it go on)
{
  const w = world(home, "at", KEEPER, { OWN: "1" }), { version } = JSON.parse(readFileSync(new URL("../../src/agents/pins.json", import.meta.url), "utf8")).claude, F = { FLOORS: JSON.stringify({ keeper: { replace: 0, now: 0 }, programs: { claude: { now: version } } }) };
  await w.up(F);
  const chat = await w.do("create", {}), page = () => w.do("page", { chat });
  await w.do("send", { chat, id: "m1", text: "do:gate-at" }); await until(async () => (await page()).events.some((e) => e.params.event?.effort)); await nap(250);
  const [a] = await w.do("programs", { chat });
  for (let i = 0; i < 2; i++) { await w.kill(); await w.up(F); await until(async () => (await page()).running, 5000, "its turn"); }
  const same = (await w.do("programs", { chat }))[0] === a && lives(a);
  writeFileSync(join(home, "gate-at"), ""); await until(async () => !(await page()).running);
  const evs = (await page()).events.flatMap((e) => e.params.event ?? []);
  ok(same && w.asked().length === 1 && !evs.some((e) => e.type === "turn_error") && evs.at(-1).outcome === "completed", `Claude Code ${version} goes on where that's the oldest one allowed, however often its host starts`, [same, w.asked(), evs.at(-1)]);
  await w.leave(); endAll(KEEPER, w.dir);
}
if (bad) console.log(home); else rmSync(home, { recursive: true, force: true });
console.log(bad ? `${bad} wrong` : "all right");
process.exit(bad ? 1 : 0);
