// How fast the drive sends (host/src/drive/line.ts): on a made-up line with a made-up clock, so nothing here depends on
// how busy the computer is. The line has a speed, a time an answer takes when it's empty, and a queue that others wait in too.
//   bun web/cloud/hostdrive/test-drive-line.mjs
// ci: checks.2 order=61 runner=bun
import { BLIND, FIRST, giveWay, LEAST, Line, REST_EVERY } from "../../../host/src/drive/line.ts";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { Pace, VolumeStore } from "../../../host/src/drive/s3.ts";

let n = 0, bad = 0;
const ok = (c, what, more) => { n++; if (!c) { bad++; console.log("FAIL", what, more ?? ""); } else console.log("ok", what); };

/** A line of `speed` bytes a second whose empty answer takes `rest` ms (`shake`: up to that much more by itself). `others(t)`: what
 *  others want of it, bytes a second. They and we share one queue of at most `room` bytes, with `queue` in it at the start. */
function run(way, { speed, rest = 30, room = Math.max(1e6, speed / 5), shake = 0, own = () => 0, others = () => 0, lost = () => false, seconds, disk = Infinity, queue = 0, line = new Line(way), from: t0 = 0 }) {
  let t = t0 * 1000, seed = 7;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647, by = [];
  while (t < (t0 + seconds) * 1000) {
    const step = line.next, u = Math.min(line.rate, disk), o = others(t / 1000);
    let done = 0;
    for (let i = 0; i < 100; i++) {
      const dt = step / 1000 / 100, came = (u + o) * dt, out = Math.min(queue + came, speed * dt);
      queue = Math.min(room, queue + came - out); done += out * (u / (u + o));
    }
    t += step;
    const wait = (1000 * queue) / speed;
    const ms = rest + wait + shake * random() ** 2 + own(t / 1000, random);
    line.answer(t, lost(t / 1000) || ms > 3000 ? null : ms, (done * 1000) / step);
    by.push({ t: t / 1000, rate: line.rate, done: (done * 1000) / step, wait });
  }
  const from = (a, b = Infinity) => by.filter((x) => x.t >= a && x.t < b), mean = (l, k) => l.reduce((s, x) => s + x[k], 0) / l.length;
  return { line, by, speed: (a, b) => mean(from(a, b), "done"), wait: (a, b) => mean(from(a, b), "wait"), late: (a, b, ms) => { const l = from(a, b); return l.filter((x) => x.wait > ms).length / l.length; } };
}
const MB = 1e6;

for (const [name, speed] of [["1.25 MB/s (10 Mbit/s)", 1.25 * MB], ["5 MB/s", 5 * MB], ["50 MB/s", 50 * MB], ["125 MB/s", 125 * MB]]) {
  const w = run("wait", { speed, seconds: 600 }), q = run("quiet", { speed, seconds: 600 });
  ok(w.speed(60) > 0.85 * speed, `${name}, the person waits: nearly all of the line is used`, w.speed(60) / speed);
  ok(w.wait(60) < 80, `${name}: and others wait less than 80 ms on it, in the mean`, w.wait(60));
  ok(q.speed(60) > 0.85 * speed, `${name}, by itself: nearly all of it too`, q.speed(60) / speed);
  ok(q.wait(60) < 10, `${name}: and others hardly wait`, q.wait(60));
}
{
  // a video call that needs most of a slow line from the third minute to the sixth
  const call = (t) => (t >= 180 && t < 360 ? 0.8 * MB : 0), w = run("wait", { speed: 1.25 * MB, others: call, seconds: 900 }), q = run("quiet", { speed: 1.25 * MB, others: call, seconds: 900 });
  ok(w.late(190, 360, 150) < 0.1, "a call on a slow line: after ten seconds it hardly ever waits 150 ms, though the person waits for the drive", w.late(190, 360, 150));
  ok(w.speed(200, 360) > 0.15 * MB, "…and the drive goes on beside it", w.speed(200, 360));
  ok(w.speed(420) > 0.6 * 1.25 * MB, "…and has the line again after it", w.speed(420) / MB);
  ok(q.late(190, 360, 100) < 0.05, "…what's saved by itself makes it wait less still", q.late(190, 360, 100));
}
{
  // Wi-Fi: answers that differ by up to 60 ms by themselves
  const q = run("quiet", { speed: 5 * MB, shake: 60, seconds: 900 });
  ok(q.speed(60) > 0.2 * 5 * MB, "a line whose answers vary by themselves doesn't hold it at the least", q.speed(60) / MB);
}
{
  // Wi-Fi for three hours: answers late by themselves now and then, however little we send
  const exp = (r, m) => -Math.log(1 - r()) * m, H = 3600;
  for (const [name, own, least] of [["it looks for other networks every 45 s", (t, r) => exp(r, 3) + (t % 45 < 2.5 ? 100 : 0), 0.7], ["answers that vary by 12 ms", (t, r) => exp(r, 12), 0.6], ["answers that vary by 20 ms", (t, r) => exp(r, 20), 0.4]]) {
    const q = run("quiet", { speed: 5 * MB, rest: 20, own, seconds: 3 * H }), last = q.speed(2.5 * H), all = q.speed(60);
    ok(last > least * 5 * MB && all > least * 5 * MB, `Wi-Fi, ${name}: what goes by itself keeps ${100 * least}% of the line, also after three hours`, [last / MB, all / MB]);
    ok(q.wait(60) < 10, "…and others hardly wait for it", q.wait(60));
  }
}
{
  const s = run("wait", { speed: 40_000, seconds: 300 });
  ok(s.by.at(-1).rate === LEAST, "a line slower than the least: the least", s.by.at(-1).rate);
  const never = run("wait", { speed: 5 * MB, lost: () => true, seconds: 60 });
  ok(never.by.at(-1).rate === BLIND, "never an answer: the speed there was before", never.by.at(-1).rate);
  const stops = run("wait", { speed: 5 * MB, lost: (t) => t > 60 && t < 90, seconds: 300 });
  ok(stops.by.find((x) => x.t > 85).rate === LEAST && stops.speed(150) > 3 * MB, "answers that stop: down to the least, and up again after", stops.speed(150) / MB);
  const cut = run("quiet", { speed: 5 * MB, lost: (t) => t > 60 && t < 90, seconds: 400 });
  ok(cut.by.find((x) => x.t > 85).rate === LEAST && cut.speed(200) > 4 * MB, "…also what goes by itself: nearly all of the line again", cut.speed(200) / MB);
  const later = run("wait", { speed: 5 * MB, lost: (t) => t < 60, seconds: 120 });
  ok(later.speed(100) > 3 * MB, "the first answer after a minute: from then on as fast as the line allows", later.speed(100) / MB);
  const disk = run("wait", { speed: 5 * MB, disk: 200_000, seconds: 200 });
  ok(disk.by.at(-1).rate < 0.5 * MB, "little to send: the speed doesn't run ahead of what goes", disk.by.at(-1).rate);
}
{
  // begun while others fill the line: the next look at rest puts it right
  const busy = run("wait", { speed: 1.25 * MB, others: (t) => (t < 20 ? 1.3 * MB : 0), seconds: 1000 });
  const after = (2 * REST_EVERY) / 1000 + 20;
  ok(busy.wait(after) < 120 && busy.speed(after) > 0.6 * 1.25 * MB, "begun on a full line: right again once that's over", [busy.wait(after), busy.speed(after) / MB]);
  // (others had the line until just now: what the person waits for has it again sooner)
  const until = () => run("quiet", { speed: 5 * MB, others: (t) => (t > 60 && t < 200 ? 20 * MB : 0), seconds: 200 }).line, soon = (l, way) => { l.way = way; return run(way, { speed: 5 * MB, seconds: 60, line: l, from: 200 }).speed(200); };
  const a = soon(until(), "quiet"), b = soon(until(), "wait");
  ok(b > 1.3 * a, "the person begins to wait for it: faster from then on", [a / MB, b / MB]);
}
// Beside a download that takes what it gets: both are connections that send more until something is lost, and then less (CUBIC,
// RFC 9438), so ours goes at its pace or at the connection's, whichever is less. `queue`: how many ms the line's queue holds.
class Connection {
  w = 15_000; max = 0; cut = -1e9; k = 0; begins = true;
  lost(t, rtt) { if (t - this.cut <= rtt) return; this.max = this.w < this.max ? this.w * 0.85 : this.w; this.w = Math.max(3000, this.w * 0.7); this.k = Math.cbrt((this.max - this.w) / 1500 / 0.4); this.cut = t; this.begins = false; }
  sent(t, ms, rtt, most) {
    if (this.w > most) return; if (this.begins) { this.w += (this.w * ms) / rtt; return; }
    const cubic = 600 * ((t - this.cut) / 1000 - this.k) ** 3 + this.max; this.w = Math.min(Math.max(cubic, this.w + (1500 * ms) / rtt), this.w * (1 + (0.5 * ms) / rtt));
  }
}
function beside(way, speed, holds, on, seconds) {
  const line = new Line(way), ours = new Connection(), its = new Connection(), by = [], rest = 30, room = (speed * holds) / 1000; let t = 0, queue = 0;
  while (t < seconds * 1000) {
    const step = line.next, n = Math.ceil(step / 5), ms = step / n; let done = 0, got = 0;
    for (let i = 0; i < n; i++) {
      const at = t + i * ms, rtt = rest + (1000 * queue) / speed, there = on(at / 1000), u = Math.min(line.rate, (ours.w / rtt) * 1000), o = there ? (its.w / rtt) * 1000 : 0;
      const came = ((u + o) * ms) / 1000, out = Math.min(queue + came, (speed * ms) / 1000), q = queue + came - out;
      if (q > room) { ours.lost(at, rtt); if (there) its.lost(at, rtt); } else { ours.sent(at, ms, rtt, (2 * line.rate * rtt) / 1000); if (there) its.sent(at, ms, rtt, Infinity); }
      queue = Math.min(q, room); done += (out * u) / (u + o); got += (out * o) / (u + o);
    }
    t += step; line.answer(t, rest + (1000 * queue) / speed, (done * 1000) / step); by.push({ t: t / 1000, ms: step, done, got });
  }
  const share = (k) => (a, b) => { const l = by.filter((x) => x.t >= a && x.t < b); return (l.reduce((s, x) => s + x[k], 0) * 1000) / l.reduce((s, x) => s + x.ms, 0) / speed; };
  return { ours: share("done"), its: share("got") };
}
for (const [name, speed] of [["1.25 MB/s", 1.25 * MB], ["5 MB/s", 5 * MB], ["50 MB/s", 50 * MB]]) for (const holds of [40, 200]) {
  const l = beside("quiet", speed, holds, (t) => t > 300 && t < 600, 900), what = `${name}, a queue of ${holds} ms`;
  ok(l.its(310, 600) > 0.5, `${what}: a download beside what goes by itself keeps more than half`, l.its(310, 600));
  ok(l.ours(750, 900) > 0.8, `${what}: once it's over, the line is ours again`, l.ours(750, 900));
  const w = beside("wait", speed, holds, (t) => t > 300 && t < 600, 700);
  ok(w.its(310, 600) > 0.4, `${what}: beside what the person waits for it keeps about half, or more`, w.its(310, 600));
}
for (const speed of [125_000, 200_000]) {
  // the first bytes stand in a slow line's queue when it's measured
  const s = run("wait", { speed, queue: FIRST * (1 - speed / BLIND), seconds: 280 });
  ok(s.late(30, 280, 150) < 0.1, `the first bytes of a save on ${speed / 1000} KB/s: what's left of them isn't taken for the line at rest`, [s.late(30, 280, 150), s.wait(30)]);
}
{
  // the first bytes, by a clock that goes on only when somebody waits
  const p = new Pace(1), g = giveWay(p, "wait", async () => 5), q = new Pace(1), h = giveWay(q, "quiet", async () => 5); g.stop(); h.stop();
  const real = [Date.now, globalThis.setTimeout]; let t = 1e6;
  Date.now = () => t; globalThis.setTimeout = (f, ms) => { t += ms; queueMicrotask(f); };
  const takes = async (pace, n) => { const t0 = t; for (let i = 0; i < n; i += 10_000) await pace.take(10_000); return t - t0; };
  let few, more, quiet, hurried;
  try { few = await takes(p, 400_000); more = await takes(p, 200_000); quiet = await takes(q, 100_000); h.hurry(); hurried = await takes(q, 300_000); } finally { [Date.now, globalThis.setTimeout] = real; }
  ok(few <= 400 && more > 1500, "400 KB the person waits for go in 0.4 s; past the first 500 KB it's what the line says", [few, more]);
  ok(quiet > 1500 && hurried < 600, "what goes by itself has no quick start, until the person waits for it", [quiet, hurried]);
}
{
  // no brake: what the person puts away or has back
  const p = new Pace(70_000); let asked = 0;
  const g = giveWay(p, "all", async () => { asked++; return 5; }), t0 = Date.now();
  g.hurry(); for (let i = 0; i < 200; i++) await p.take(100_000);
  await new Promise((r) => setTimeout(r, 30)); g.stop();
  ok(p.rate === 0 && p.went === 20 * MB && asked === 0, "with no brake: nothing is held back, and nothing is asked", [p.rate, asked, Date.now() - t0]);
}
{
  // …until the person says that it's to go gently: then it asks, and goes as what goes by itself
  const p = new Pace(1), asked = []; let first = () => {};
  const g = giveWay(p, "all", async () => { asked.push(p.rate); first(); return 5; }), told = new Promise((r) => { first = r; });
  await p.take(20 * MB); g.gently?.(); g.hurry(); g.gently?.();
  const now = p.rate, beat = setInterval(() => { p.went += 1000; }, 5);
  await Promise.race([told, new Promise((r) => setTimeout(r, 5000))]); clearInterval(beat); g.stop();
  ok(now === LEAST && asked.length && asked[0] === LEAST && g.line.way === "quiet" && p.first.bytes === 0, "with no brake, and then gently: held back at once, and the line is asked from then on", [now, asked, g.line.way]);
}
{
  // the pace gets what the line says, and nothing is asked while nothing goes
  const p = new Pace(1); let asked = 0, more = () => {};
  const g = giveWay(p, "wait", async () => { asked++; more(); return 5; });
  await new Promise((r) => setTimeout(r, 30));
  ok(p.rate === LEAST && asked === 0, "nothing goes: nothing is asked", [p.rate, asked]);
  p.went += FIRST; await new Promise((r) => setTimeout(r, 1100));
  ok(asked === 0, "the first bytes: nothing is asked", asked);
  const first = new Promise((r) => { more = r; });
  g.line.answer = () => { g.line.rate = 123_456; };
  p.went += 1000; await first; await new Promise((r) => setTimeout(r, 0));
  ok(asked === 1 && p.rate === 123_456, "something goes: the line is asked, and the pace is what it says", [asked, p.rate]);
  g.stop();
}
{
  // the store says "slow down": it's waited for, longer each time or as long as it says, and what was asked is asked again
  let answers = [], asked = [];
  const hash = (b) => createHash("sha256").update(b).digest("hex"), slow = (status, code, headers = {}) => ({ status, body: `<Error><Code>${code}</Code></Error>`, headers });
  const server = createServer(async (req, res) => {
    const parts = []; for await (const d of req) parts.push(d);
    const body = Buffer.concat(parts), a = answers.length > 1 ? answers.shift() : answers[0], fine = req.method === "PUT" ? { status: 200, body: "", headers: { etag: `"${hash(body)}"` } } : { status: 200, body: "x", headers: { etag: `"${hash("x")}"` } }, { status, body: b, headers } = a ?? fine;
    asked.push(`${req.method} ${body}`); res.writeHead(status, { ...headers, "content-length": Buffer.byteLength(b) }); res.end(b);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const store = (o = {}) => new VolumeStore({ volume: "v", pace: new Pace(0), creds: async () => ({ accessKeyId: "a", secretAccessKey: "s", endpoint: `http://127.0.0.1:${server.address().port}`, bucket: "b", region: "r", expires: 9e9 }), ...o });
  const tries = async (list, f) => { answers = list; asked = []; const s = store(), naps = []; s.nap = async (ms) => { naps.push(ms / 1000); }; const r = await f(s).catch((e) => e); return { r, naps, asked }; };
  const within = (naps, want) => naps.length === want.length && naps.every((x, i) => x >= want[i] && x <= want[i] * 1.25), busy = slow(429, "TooManyRequests"), five = [busy, busy, slow(503, "SlowDown"), busy, busy, null], bytes = Buffer.from("bytes");
  const get = await tries([...five], (s) => s.get("x")), put = await tries([...five], (s) => s.create("x", bytes)), head = await tries([...five], (s) => s.swap("HEAD", bytes, "e"));
  ok(get.r?.body?.length === 1 && put.r === true && head.r === hash(bytes).replace(/^/, '"') + '"' && [get, put, head].every((x) => within(x.naps, [2, 4, 8, 16, 30])) && put.asked.length === 6 && put.asked.every((x) => x === "PUT bytes"), "\"slow down\" five times: waited for, longer each time, then read, written and replaced as asked", [get, put, head]);
  const says = await tries([slow(429, "SlowDown", { "retry-after": "7" }), slow(503, "SlowDown", { "retry-after": new Date(Date.now() + 60_000).toUTCString() }), null], (s) => s.get("x"));
  ok(says.r?.body?.length === 1 && says.naps.length === 2 && says.naps[0] >= 7 && says.naps[0] <= 8.75 && says.naps[1] > 40 && says.naps[1] <= 75, "it says how long, in seconds or as a time: that long", says);
  const ever = await tries([busy], (s) => s.get("x")), long = await tries([slow(429, "SlowDown", { "retry-after": "86400" })], (s) => s.get("x"));
  ok(ever.r?.status === 429 && ever.naps.reduce((a, b) => a + b, 0) <= 300 && ever.naps.length > 6 && long.r?.status === 429 && !long.naps.length, "it says so without end, or for a day: said as that, after five minutes at most", [ever, long]);
  const down = await tries([slow(503, "ServiceUnavailable")], (s) => s.get("x"));
  ok(down.r?.status === 503 && down.naps.join() === "1,2,4", "something is wrong with it: three more tries, as before", down);
  const c = new AbortController(); answers = [slow(429, "SlowDown", { "retry-after": "100" })]; asked = [];
  const end = store({ signal: c.signal }).get("x").then(() => "read", (e) => e.message); while (!asked.length) await new Promise((r) => setTimeout(r, 5));
  setTimeout(() => c.abort(), 50);
  const stopped = await Promise.race([end, new Promise((r) => setTimeout(() => r("still waiting"), 10_000))]);
  ok(stopped === "stopped" && asked.length === 1, "stopped while it waits: over at once, and nothing more is asked", [stopped, asked]);
  server.close(); server.closeAllConnections();
}
console.log(`${n - bad} of ${n}`);
process.exit(bad ? 1 : 0);
