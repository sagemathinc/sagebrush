// The capacity load generator (notes/selfhost-b-workload-model.md): simulated devices on the real protocol, against
// a running portable sync server (bench/server.ts).  Each device signs in (/auth/dev), enables sync, opens its
// account socket, says hello and claims one notebook; then, by profile:
// - typical (the headline): sessions active with long-run probability 0.15 (exponential, 60 s mean); while active,
//   batches arrive as a Poisson stream at 1 a second (about 0.15 a second a user overall);
// - active: every device active, Poisson at 1 a second (everyone editing at once, arrivals spread out);
// - heavy (the worst case): every device active, one batch a second, aligned to the same second (+ up to 50 ms).
// One batch in flight per notebook, as the client (web/workspace/doc-sync.ts); a tick with one unanswered is skipped.
// Active devices also send an `ops` message every 30 s; a share of users has a second device that pulls on `changed`.
//
//   bun web/cloud/portable/bench/load.ts --url http://127.0.0.1:8787 --token <dev token> --users 200 --profile heavy
//     [--duration 60] [--warmup 15] [--interval 10] [--second 0.3] [--shard 0 --shards 1] [--setup 64] [--sync]
// Prints one JSON line per interval (with every acknowledgement latency of the interval, so a driver can merge the
// shards' intervals exactly) and a final summary.  --sync: after setup, wait for a line on stdin before the warm-up,
// so every shard of a step measures the same intervals.

type Row = Record<string, any>;
const arg = (k: string, d?: string) => {
  const i = process.argv.indexOf(`--${k}`);
  return i >= 0 ? process.argv[i + 1] : d;
};
const URL_ = arg("url")!;
const TOKEN = arg("token")!;
const USERS = Number(arg("users", "100"));
const PROFILE = arg("profile", "typical") as "typical" | "active" | "heavy";
const DURATION = Number(arg("duration", "60")) * 1000;
const WARMUP = Number(arg("warmup", "15")) * 1000;
const INTERVAL = Number(arg("interval", "10")) * 1000;
const SECOND = Number(arg("second", "0.3"));
const SHARD = Number(arg("shard", "0")), SHARDS = Number(arg("shards", "1"));
const SETUP = Number(arg("setup", "64"));
const SYNC = process.argv.includes("--sync");
const ACTIVE = 0.15, SESSION_MS = 60_000, OPS_EVERY = 30;

const enc = new TextEncoder();
const hex = (n: number, w: number) => n.toString(16).padStart(w, "0");
const accountOf = (i: number) => `${hex(i, 8)}-0000-4000-8000-${hex((i * 7919) % 2 ** 48, 12)}`;
const docOf = (i: number) => hex(i + 0x100000, 12);
const pid = (n: number, c: string) => n.toString(36).padStart(11, "0") + "_" + c;
const exp = (mean: number) => -Math.log(1 - Math.random()) * mean;
function gauss(): number {
  let u = 0, v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
/** a batch body's size: log-normal, median 400 B, p95 4 KB, at most 64 KB [modeled] */
const bodySize = () => Math.min(65536, Math.max(16, Math.round(Math.exp(Math.log(400) + 1.4 * gauss()))));
const sha256Hex = async (s: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s)))].map((b) => b.toString(16).padStart(2, "0")).join("");

// ---- measurement
// (the load generator's own use, per interval: its CPU (one core = 100%) and RSS, so the client side is disclosed)
let lastCpu = process.cpuUsage(), lastAt = performance.now();
function driverUse() {
  const c = process.cpuUsage(), t = performance.now();
  const pct = ((c.user + c.system - lastCpu.user - lastCpu.system) / 1000 / (t - lastAt)) * 100;
  lastCpu = c;
  lastAt = t;
  return { cpuPct: +pct.toFixed(1), rssMB: Math.round(process.memoryUsage().rss / 2 ** 20) };
}
const stats = { acks: 0, sent: 0, skipped: 0, errors: {} as Record<string, number>, lat: [] as number[], ops: 0, pulls: 0, closed: 0 };
function resetStats() {
  stats.acks = stats.sent = stats.skipped = stats.ops = stats.pulls = stats.closed = 0;
  stats.errors = {};
  stats.lat = [];
}
const pct = (xs: number[], p: number) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return +s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))].toFixed(2);
};

class Device {
  ws!: WebSocket;
  req = 0;
  pending = new Map<number, { t0: number; kind: string }>();
  waiters: Array<{ match: (m: Row) => boolean; resolve: (m: Row) => void }> = [];
  cseq = 0;
  dseq = 0;
  inFlight = false;
  lastSeq = 0;
  active = false;
  constructor(readonly i: number, readonly owner: string, readonly doc: string, readonly client: string, readonly device: string, readonly writer: boolean) {}
  async connect(cookie: string): Promise<void> {
    this.ws = new WebSocket(URL_.replace("http", "ws") + "/api/sync/v1/account", { headers: { cookie, origin: URL_ } } as never);
    await new Promise<void>((res, rej) => {
      this.ws.onopen = () => res();
      this.ws.onerror = () => rej(new Error(`socket ${this.device}`));
    });
    this.ws.onmessage = (e) => this.onMessage(JSON.parse(String(e.data)));
    this.ws.onclose = () => stats.closed++;
    await this.wait({ t: "hello", v: 3, device: this.device, name: this.device, index_after: 0 }, (m) => m.t === "welcome");
  }
  /** send and wait for the answer `match` picks (default: the same req) */
  wait(m: Row, match?: (m: Row) => boolean): Promise<Row> {
    const req = ++this.req;
    return new Promise((resolve) => {
      this.waiters.push({ match: match ?? ((x) => x.req === req), resolve });
      this.ws.send(JSON.stringify(match ? m : { ...m, req }));
    });
  }
  send(m: Row, kind: string): void {
    const req = ++this.req;
    this.pending.set(req, { t0: performance.now(), kind });
    this.ws.send(JSON.stringify({ ...m, req }));
  }
  onMessage(m: Row): void {
    const w = this.waiters.findIndex((x) => x.match(m));
    if (w >= 0) return this.waiters.splice(w, 1)[0].resolve(m);
    if (m.req !== undefined && this.pending.has(m.req)) {
      const p = this.pending.get(m.req)!;
      this.pending.delete(m.req);
      if (p.kind === "batch") this.inFlight = false;
      if (m.t === "error") stats.errors[`${p.kind}:${m.code}`] = (stats.errors[`${p.kind}:${m.code}`] ?? 0) + 1;
      else if (p.kind === "batch") {
        stats.acks++;
        stats.lat.push(performance.now() - p.t0);
      }
      return;
    }
    if (!this.writer && m.t === "changed" && m.doc === this.doc) {
      // (the second device pulls what changed, from where it is)
      const after = this.lastSeq;
      this.lastSeq = Math.max(this.lastSeq, Number(m.head?.seq ?? 0));
      stats.pulls++;
      this.send({ t: "pull", owner: this.owner, doc: this.doc, epoch: 1, after }, "pull");
    }
  }
  batch(): void {
    if (this.inFlight) {
      stats.skipped++;
      return;
    }
    const n = ++this.cseq;
    const body = new Uint8Array(bodySize());
    for (let k = 0; k < body.length; k++) body[k] = 97 + ((k * 31 + n) % 26);
    const m: Row = { t: "batch", doc: this.doc, epoch: 1, patches: [{ cseq: n, id: pid(n, this.client), parents: n > 1 ? [pid(n - 1, this.client)] : [], size: body.length }], body: Buffer.from(body).toString("base64"), fgen: { [this.client]: 0 } };
    if (n === 1) m.kind = "notebook";
    this.inFlight = true;
    stats.sent++;
    this.send(m, "batch");
  }
  ops(): void {
    const k = 1 + Math.floor(Math.random() * 3);
    const ops = Array.from({ length: k }, () => ({ dseq: ++this.dseq, t: Date.now(), by: "person", op: "mkdir", path: `/load/${this.i}/${this.dseq}`, kind: "folder" }));
    stats.ops += k;
    this.send({ t: "ops", ops }, "ops");
  }
}

async function setupUser(i: number): Promise<Device[]> {
  const account = accountOf(i);
  const owner = await sha256Hex("sagebrush-account\n" + account);
  const r = await fetch(URL_ + "/auth/dev", { method: "POST", headers: { origin: URL_, "content-type": "application/json" }, body: JSON.stringify({ token: TOKEN, account_id: account }) });
  if (r.status !== 200) throw new Error(`sign-in ${i}: ${r.status} ${await r.text()}`);
  const cookie = r.headers.getSetCookie().map((c) => c.split(";")[0]).find((c) => c.startsWith("__Host-sb_session="))!;
  const e = await fetch(URL_ + "/api/sync/v1/enable", { method: "POST", headers: { cookie, origin: URL_, "content-type": "application/json" }, body: "{}" });
  if (e.status !== 200) throw new Error(`enable ${i}: ${e.status} ${await e.text()}`);
  const client = "clientL" + i.toString(36).padStart(5, "0");
  const w = new Device(i, owner, docOf(i), client, `load-dev-${hex(i, 8)}-a`, true);
  await w.connect(cookie);
  const claim = await w.wait({ t: "doc_claim", doc: w.doc, epoch: 1, client });
  if (claim.t !== "ack") throw new Error(`claim ${i}: ${JSON.stringify(claim)}`);
  const out = [w];
  if (Math.random() < SECOND) {
    const d2 = new Device(i, owner, w.doc, client, `load-dev-${hex(i, 8)}-b`, false);
    await d2.connect(cookie);
    out.push(d2);
  }
  return out;
}

async function metrics(): Promise<Row | null> {
  if (SHARD !== 0) return null;
  try {
    return (await (await fetch(URL_ + "/__portable/metrics")).json()) as Row;
  } catch {
    return null;
  }
}

async function main(): Promise<void> {
  const mine = Array.from({ length: USERS }, (_, i) => i).filter((i) => i % SHARDS === SHARD);
  const t0 = performance.now();
  const devices: Device[] = [];
  for (let k = 0; k < mine.length; k += SETUP) devices.push(...(await Promise.all(mine.slice(k, k + SETUP).map(setupUser))).flat());
  const writers = devices.filter((d) => d.writer);
  console.log(JSON.stringify({ phase: "setup", shard: SHARD, users: writers.length, devices: devices.length, ms: Math.round(performance.now() - t0) }));
  // (tests of the driver only: this shard fails right after setup)
  if (process.env.SB_LOAD_FAIL_SHARD === String(SHARD)) process.exit(3);
  if (SYNC) {
    // (every shard of the step set up: the driver says go to all of them at once)
    const reader = Bun.stdin.stream().getReader();
    await reader.read();
  }
  // (typical: each writer's own sessions; heavy: all active)
  const timers: ReturnType<typeof setTimeout>[] = [];
  const idleMean = (SESSION_MS * (1 - ACTIVE)) / ACTIVE;
  for (const d of writers) {
    if (PROFILE !== "typical") {
      d.active = true;
      continue;
    }
    d.active = Math.random() < ACTIVE;
    const flip = () => {
      d.active = !d.active;
      timers.push(setTimeout(flip, exp(d.active ? SESSION_MS : idleMean)));
    };
    timers.push(setTimeout(flip, exp(d.active ? SESSION_MS : idleMean)));
  }
  if (PROFILE === "active") for (const d of writers) d.active = true;
  let stop = false;
  if (PROFILE === "heavy") {
    // (the worst case: one tick a second, at the second's boundary; each writer within 50 ms of it; ops every 30 s at
    // a writer's own second)
    const offsets = new Map(writers.map((d) => [d, Math.random() * 50]));
    const opsSecond = new Map(writers.map((d) => [d, Math.floor(Math.random() * OPS_EVERY)]));
    let second = 0;
    const tick = () => {
      if (stop) return;
      second++;
      for (const d of writers) {
        const ops = second % OPS_EVERY === opsSecond.get(d);
        setTimeout(() => {
          d.batch();
          if (ops) d.ops();
        }, offsets.get(d)!);
      }
      setTimeout(tick, 1000 - (Date.now() % 1000));
    };
    setTimeout(tick, 1000 - (Date.now() % 1000));
  } else {
    // (Poisson arrivals while active: batches at 1 a second, ops at 1 per 30 s, each writer on its own clock)
    const poisson = (d: Device, mean: number, f: () => void) => {
      const next = () => {
        if (stop) return;
        setTimeout(() => {
          if (d.active && !stop) f();
          next();
        }, exp(mean));
      };
      next();
    };
    for (const d of writers) {
      poisson(d, 1000, () => d.batch());
      poisson(d, OPS_EVERY * 1000, () => d.ops());
    }
  }
  await Bun.sleep(WARMUP);
  resetStats();
  // (the generator's own CPU is measured from here: setup and warm-up excluded)
  lastCpu = process.cpuUsage();
  lastAt = performance.now();
  let m0 = await metrics();
  const intervals: Row[] = [];
  for (let at = 0; at < DURATION; at += INTERVAL) {
    await Bun.sleep(INTERVAL);
    const m1 = await metrics();
    const row: Row = {
      phase: "interval",
      profile: PROFILE,
      users: writers.length,
      active: writers.filter((d) => d.active).length,
      batchesPerSec: +(stats.acks / (INTERVAL / 1000)).toFixed(1),
      ackMs: { p50: pct(stats.lat, 50), p95: pct(stats.lat, 95), p99: pct(stats.lat, 99), max: pct(stats.lat, 100) },
      sent: stats.sent,
      skipped: stats.skipped,
      ops: stats.ops,
      pulls: stats.pulls,
      errors: stats.errors,
      closed: stats.closed,
      shard: SHARD,
      driver: driverUse(),
      lat: stats.lat.map((x) => Math.round(x * 100) / 100),
    };
    if (m0 && m1) {
      const dt = (m1.at - m0.at) / 1000;
      row.server = {
        cpuPct: +(((m1.cpu.user + m1.cpu.system - m0.cpu.user - m0.cpu.system) / 1e6 / dt) * 100).toFixed(1),
        rssMB: Math.round(m1.rss / 2 ** 20),
        loopMs: m1.loop,
        objects: m1.objects.objects,
        sockets: m1.objects.sockets,
        objectCommitsPerSec: +((m1.objects.commits - m0.objects.commits) / dt).toFixed(1),
        objectWriteCommitsPerSec: m1.objects.writeCommits === undefined ? null : +((m1.objects.writeCommits - m0.objects.writeCommits) / dt).toFixed(1),
        d1WritesPerSec: +((m1.d1.writes - m0.d1.writes) / dt).toFixed(1),
        d1BatchesPerSec: +((m1.d1.batches - m0.d1.batches) / dt).toFixed(1),
        eventsPerSec: +((m1.objects.events - m0.objects.events) / dt).toFixed(1),
      };
    }
    intervals.push({ ...row, lat: undefined });
    console.log(JSON.stringify(row));
    resetStats();
    m0 = m1;
  }
  stop = true;
  timers.forEach(clearTimeout);
  const p99s = intervals.map((r) => r.ackMs.p99).filter((x) => x !== null) as number[];
  const errs = intervals.reduce((a, r) => a + Object.values(r.errors as Record<string, number>).reduce((x, y) => x + y, 0), 0);
  console.log(JSON.stringify({ phase: "summary", shard: SHARD, devices: devices.length, profile: PROFILE, users: writers.length, intervals: intervals.length, batchesPerSec: +(intervals.reduce((a, r) => a + r.batchesPerSec, 0) / intervals.length).toFixed(1), p99: { worst: Math.max(...p99s), median: pct(p99s, 50) }, errors: errs }));
  for (const d of devices) d.ws.close();
  process.exit(0);
}

await main();
