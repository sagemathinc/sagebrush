// How fast a save or a copy put back really went (host/src/drive/speed.ts), kept for a forecast: what counts and what
// doesn't, by a clock of the test's own; the file it's kept in; and that the saving process tells it and the host keeps it.
//   bun web/cloud/hostdrive/test-drive-speed.mjs
// ci: checks.2 order=61 runner=bun
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Drive, RATE_DEFAULT, RESTORE_RATE } from "../../../host/src/drive/drive.ts";
import { Meter, Speeds } from "../../../host/src/drive/speed.ts";
import { check, until } from "../../../host/test/kit.mjs";
import { ROOT, workshop } from "./drive-kit.mjs";

const { ok, done } = check("drive-speed"), root = mkdtempSync(join(tmpdir(), "sbdrivespeed-")), MB = 1e6, J = JSON.stringify;
const { store, put, PASS, saveIn } = await workshop(root);
/** One run: `each` piece of `size` bytes takes `net` ms on the line, after `own` ms of work of which `cpu` are the processor's.
 *  `hole`: what happens after the first half. `full`: after how many pieces the line has been full, where our brake holds it. */
const run = ({ pieces = 10, size = 16 * MB, net = 100, own = 0, cpu = 0, hole, before = 0, full, first = net, of }) => {
  let t = 1000, used = 0, n = 0; const m = new Meter({ now: () => t, cpu: () => used, ...(full === undefined ? {} : { full: () => n >= full }) });
  m.waited(before); m.slowed(before); t += before;
  for (; n < pieces; ) { let t0 = 0; if (n) { t += own; used += cpu; } if (n === pieces >> 1) hole?.(m, (ms) => { t += ms; }); m.begins(); const ms = n < full ? first : net; while (t0 < ms) { t += Math.min(1000, ms - t0); t0 += 1000; m.beat(); } n++; m.moved(size); }
  // (what comes after the last piece is no part of it)
  t += 90_000; m.waited(5000); m.slowed(5000);
  return m.end(of, 7);
};
{
  const line = run({}), cpu = run({ own: 900, cpu: 800 }), disk = run({ own: 900, cpu: 100 }), slow = run({ hole: (m, go) => { const s = m.begins(); go(4000); m.refused(s); m.slowed(5000); go(5000); } }), small = run({ pieces: 1000, size: 50_000, net: 20 });
  ok(J(line) === J({ at: 7, bytes: 160 * MB, ms: 1000, limit: "line" }), "what goes over the line, from the first piece to the last", line);
  ok(J([cpu, disk, slow, small].map((x) => x?.limit)) === J(["processor", "disk", "storage", "unknown"]), "what kept it from going faster: the processor, the disk, a store that's asked too much, or many small pieces", [cpu, disk, slow, small]);
  const holes = {
    "for the site or the person": (m, go) => { const s = m.since(); for (let i = 0; i < 3600; i++) { go(1000); m.beat(); } m.asked(s); },
    "for the person, asleep in between": (m, go) => { const s = m.since(); go(5000); m.beat(); go(50_000); m.beat(); go(5000); m.asked(s); },
    "for a line, three tries long": (m, go) => { for (const n of [1000, 2000, 4000]) { const s = m.begins(); for (let i = 0; i < 60; i++) { go(1000); m.beat(); } m.failed(s); m.waited(n); go(n); m.beat(); } },
    "as the computer slept": (m, go) => { m.beat(); go(8 * 3600_000); m.beat(); },
    "as it slept in the middle of a try": (m, go) => { m.beat(); const s = m.begins(); go(8 * 3600_000); m.failed(s); m.beat(); },
  };
  const got = Object.entries(holes).map(([k, hole]) => [k, run({ hole })?.ms]);
  ok(got.every((x) => x[1] === 1000) && run({ before: 60_000 })?.ms === 1000, "without what it waited, for the site or for a line, or slept, and what came before the first piece", got);
  const busy = run({ hole: (m, go) => { for (let i = 0; i < 100; i++) { go(1000); m.beat(); } } });
  ok(busy?.ms === 101_000 && busy.limit === "disk", "…but work that takes long between two pieces counts", busy);
  // (our brake: 100 pieces of 16 MB, of which the first are only tries)
  const steady = run({ pieces: 100, net: 1000, full: 20, first: 9000 }), brief = run({ pieces: 50, net: 1000, full: 20, first: 9000 }), never = run({ pieces: 100, net: 1000, full: 999 }), own = run({ pieces: 100, own: 900, cpu: 800, full: 999 });
  ok(steady?.ms === 80_000 && steady.bytes === 80 * 16 * MB && steady.limit === "line", "held by our own brake: counted from when the line was full", steady);
  ok(brief === null && never === null && own?.limit === "processor", "…and not where it wasn't, or for less than a minute; unless something else was slower", [brief, never, own]);
  {
    // three at once, each 300 ms long, one every 100 ms: the line's time, once; one of them that fails holds up nothing
    let t = 1000; const m = new Meter({ now: () => t, cpu: () => 0 }), go = [];
    for (let i = 0; i < 30; i++) { go.push(m.begins()); t += 100; if (i > 1) { const s = go.shift(); if (i === 10) m.failed(s); else m.moved(16 * MB); } }
    const three = m.end(0, 7);
    ok(three?.ms === 3000 && three.bytes === 27 * 16 * MB && three.limit === "line", "several at once: their time counts once", three);
  }
  ok(run({ of: 641 * MB }) === null && run({ of: 640 * MB }) !== null, "most of it was in the copy already: that isn't how long as much takes that isn't");
  ok(run({ pieces: 1, size: 19 * MB }) === null && run({ pieces: 1, size: 20 * MB }) !== null && run({ pieces: 1, size: 5 * MB, net: 9999 }) === null && run({ pieces: 1, size: 5 * MB, net: 10_000 }) !== null && new Meter().end() === null, "too little says nothing: 20 MB, or 5 MB that took ten seconds");
}
{
  const f = join(root, "speeds", "speeds.json"), s = new Speeds(f), one = (mbs, at) => ({ at, bytes: 100 * MB, ms: Math.round(100_000 / mbs), limit: "line" });
  ok(J(s.now()) === "{}" && !existsSync(f), "nothing measured: nothing said");
  for (const [i, x] of [100, 1, 5, 4, 20, 10].entries()) s.add("put", one(x, i + 1));
  s.add("back", { ...one(8, 9), path: "/home/somebody/secret" });
  const now = s.now(), text = readFileSync(f, "utf8");
  ok(now.put.at === 6 && now.put.usual === 5 * MB && now.back.usual === 8 * MB && !now.up && !now.down, "the last one, and the middle of the last five", now);
  ok(!text.includes("secret") && JSON.parse(text).put.length === 5 && (statSync(f).mode & 0o777) === 0o600 && J(readdirSync(join(f, ".."))) === J(["speeds.json"]), "kept as numbers alone, five of each", text);
  ok(J(new Speeds(f).now()) === J(now), "known after a restart");
  const no = [s.add("put", { ...one(8, 10), bytes: MB }), s.add("put", { ...one(8, 10), ms: NaN }), s.add("put", { ...one(8, 10), limit: "/etc" }), s.add("__proto__", one(8, 10)), s.add("put", null)];
  ok(no.every((x) => x === false) && J(s.now()) === J(now), "too small, or not one: not kept", no);
  const odd = ["", "null", "[]", '{"put":7}', '{"put":[null,{"at":1},{"at":1,"bytes":-5,"ms":1,"limit":"line"}]}'].map((t) => { writeFileSync(f, t); return J(new Speeds(f).now()); });
  writeFileSync(f, "{"); const again = new Speeds(f); again.add("up", one(8, 11));
  ok(odd.every((x) => x === "{}") && J(new Speeds(f).now()) === J(again.now()) && again.now().up.at === 11, "a damaged file: nothing is known, and the next one begins it anew", odd);
  const stuck = new Speeds(join(f, "no", "folder")); ok(stuck.add("up", one(8, 12)) && stuck.now().up.at === 12, "it can't be written: known till the host ends");
}
{
  // the saving process itself: a copy put back tells how fast it went, before it says that it's done; not with a rate of the person's own
  const v = await store.volume(), D = join(root, "big"); put(D, "a", randomBytes(22 * MB)); await saveIn(v, D);
  const access = await store.mint(v, { mode: "ro" }), out = async (name, o) => {
    const c = spawn(process.execPath, [join(ROOT, "host/src/drive/saver.ts")], { stdio: ["pipe", "pipe", "ignore"] }), said = []; let b = "";
    c.stdout.on("data", (d) => { b += d; for (let i; (i = b.indexOf("\n")) >= 0; b = b.slice(i + 1)) { const m = JSON.parse(b.slice(0, i)); if (m.want) c.stdin.write(J({ creds: access }) + "\n"); else if (!m.progress) said.push(m); } });
    const over = new Promise((r) => c.on("close", r));
    c.stdin.write(J({ restore: { folder: join(root, name), password: PASS, never: [], homes: [], generation: 0 }, volume: v.volume, rate: 500 * MB, ...o }) + "\n");
    await over; return said;
  };
  const free = await out("back-free", { way: "all" }), own = await out("back-own", {});
  ok(free.length === 2 && free[0].speed?.bytes >= 22 * MB && free[0].speed.ms > 0 && free[1].done?.files === 1, "a copy put back: how fast it went is told, then that it's done", free);
  ok(own.length === 1 && own[0].done?.files === 1, "…with a rate of the person's own nothing is told", own);
}
{
  // the host keeps what the process tells, also from a run that failed
  const W = join(root, "work"), fake = join(root, "fake.mjs"), dir = join(root, "host"); mkdirSync(W); put(W, "a", "a\n");
  writeFileSync(fake, `for await (const l of console) { const o = JSON.parse(l); console.log(JSON.stringify({ speed: { at: 5, bytes: o.restore ? 40e6 : 30e6, ms: 1000, limit: "line" } })); console.log(JSON.stringify({ failed: { code: "gone", message: "gone" } })); process.exit(0); }`);
  const d = new Drive({ dir, host: "hostS", home: root, log: () => {}, saver: { command: process.execPath, args: [fake] } });
  const none = J(d.speeds());
  d.on({ folder: W, site: "http://127.0.0.1:1", volume: "v_speed", grant: "hd_" + "w".repeat(43), git: false, skip: [], rate: RATE_DEFAULT });
  await until(() => d.speeds().up, 20_000);
  d.restore({ folder: join(root, "to"), site: "http://127.0.0.1:1", volume: "v_other", grant: "hr_" + "w".repeat(43), password: PASS, generation: 1, rate: RESTORE_RATE });
  await until(() => d.speeds().down, 20_000);
  d.measured("put", { at: 6, bytes: 50 * MB, ms: 1000, limit: "disk" }); d.close();
  const later = new Drive({ dir, host: "hostS", home: root, log: () => {}, saver: { command: process.execPath, args: [fake] } }), now = later.speeds(); later.close();
  ok(none === "{}" && now.up?.usual === 30 * MB && now.down?.usual === 40 * MB && now.put?.limit === "disk" && !now.back, "a save, a copy put back and what's put away: kept apart, and there after a restart", [none, now]);
}
store.stop();
done();
