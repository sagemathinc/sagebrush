import test, { after } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// ci/pretest/vm.mjs, the pretest controller's GCP and SSH half, against a fake Compute API and a fake ssh: names only
// pretest-w-*, the re-read deleting any mismatch (the boot disk's image included), the host key pinned from the guest
// attribute before ready, the SSH options (SEC C3), argv's closed character set, fetch's size bound, preemption vs
// infrastructure, capacity from the live list and the day's ledger, and destroy idempotent.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const load = async (): Promise<any> => require(join(__dirname, "..", "..", "ci", "pretest", "vm.mjs"));

const HOSTKEY = "ssh-ed25519 " + "A".repeat(68);
const PUB = "ssh-ed25519 " + "B".repeat(68);
const PROJECT = "sagebrush-pretest";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

/** A fake Compute API: instances by zone, the image family, guest attributes, scripted refusals. */
function fakeGcp(o: { refuse?: (zone: string, type: string) => number; tamper?: (body: Any) => void; diskImage?: string; hostkey?: string | null; status?: string } = {}) {
  const inst = new Map<string, Any>(); // name -> instance
  const calls: string[] = [];
  const api = async (method: string, path: string, body?: Any) => {
    calls.push(`${method} ${path}`);
    let m;
    if (method === "GET" && path.startsWith("/global/images/family/")) return { status: 403, json: {} }; // (the role's name condition refuses it, as on GCP)
    if (method === "GET" && path.startsWith("/global/images?")) return { status: 200, json: { items: [
      { name: "pretest-img-20261203-00000000", family: "pretest-img", status: "READY", creationTimestamp: "2026-12-03T10:00:00Z" },
      { name: "pretest-img-20261204-abcdef12", family: "pretest-img", status: "READY", creationTimestamp: "2026-12-04T10:00:00Z" },
      { name: "pretest-img-20261205-pending0", family: "pretest-img", status: "PENDING", creationTimestamp: "2026-12-05T10:00:00Z" },
      { name: "pretest-img-20261206-deprec00", family: "pretest-img", status: "READY", creationTimestamp: "2026-12-06T10:00:00Z", deprecated: { state: "DEPRECATED" } },
      { name: "pretest-base-20261206", family: "pretest-img", status: "READY", creationTimestamp: "2026-12-07T10:00:00Z" },
    ] } };
    if (method === "GET" && path.startsWith("/aggregated/instances")) {
      const items: Any = {};
      for (const i of inst.values()) (items[`zones/${i.zone}`] ??= { instances: [] }).instances.push({ name: i.name, status: i.status });
      return { status: 200, json: { items } };
    }
    if (method === "POST" && (m = path.match(/^\/zones\/([^/]+)\/instances$/))) {
      const zone = m[1], type = body.machineType.split("/").pop();
      const s = o.refuse?.(zone, type) ?? 200;
      if (s !== 200) return { status: s, json: {} };
      if (inst.has(body.name)) return { status: 409, json: {} };
      const i = {
        name: body.name, zone, status: o.status ?? "RUNNING", machineType: `https://x/projects/${PROJECT}/zones/${zone}/machineTypes/${type}`,
        networkInterfaces: [{ network: `https://x/projects/${PROJECT}/global/networks/pretest-net`, subnetwork: `https://x/projects/${PROJECT}/regions/us-central1/subnetworks/pretest-workers`, networkIP: "10.64.0.7" }],
        serviceAccounts: body.serviceAccounts, tags: body.tags, scheduling: body.scheduling, canIpForward: body.canIpForward,
        disks: [{ boot: true, autoDelete: true, source: `https://x/compute/v1/projects/${PROJECT}/zones/${zone}/disks/${body.name}` }], labels: body.labels, metadata: body.metadata,
      };
      o.tamper?.(i);
      inst.set(body.name, i);
      return { status: 200, json: { name: "op" } };
    }
    if ((m = path.match(/^\/zones\/([^/]+)\/disks\/([^/]+)$/))) {
      return inst.has(m[2]) ? { status: 200, json: { sourceImage: o.diskImage ?? `https://x/compute/v1/projects/${PROJECT}/global/images/pretest-img-20261204-abcdef12` } } : { status: 404, json: {} };
    }
    if (method === "GET" && (m = path.match(/^\/zones\/([^/]+)\/instances\/([^/?]+)\/getGuestAttributes/))) {
      if (!inst.has(m[2]) || o.hostkey === null) return { status: 404, json: {} };
      return { status: 200, json: { queryValue: { items: [{ namespace: "pretest", key: "hostkey", value: o.hostkey ?? HOSTKEY }] } } };
    }
    if (method === "GET" && (m = path.match(/^\/zones\/([^/]+)\/instances\/([^/?]+)$/))) {
      const i = inst.get(m[2]);
      return i ? { status: 200, json: i } : { status: 404, json: {} };
    }
    if (method === "DELETE" && (m = path.match(/^\/zones\/([^/]+)\/instances\/([^/?]+)$/))) {
      // (this fake removes the instance at once, so its operation is already DONE: destroy() closes the run then.
      //  A PENDING delete keeps the run billed until a listing shows it gone (#6309); scripts/test-pretest.mjs has those rows)
      return inst.delete(m[2]) ? { status: 200, json: { name: "op", status: "DONE" } } : { status: 404, json: {} };
    }
    return { status: 400, json: {} };
  };
  return { api, inst, calls };
}

/** A fake spawn: ssh-keygen writes a key pair; ssh is answered by `ssh(args)` -> { code, out?, hang? }. */
function fakeSpawn(ssh: (args: string[]) => Any) {
  const seen: string[][] = [];
  const spawn = (cmd: string, args: string[]) => {
    const child: Any = new EventEmitter();
    child.stdout = new PassThrough();
    seen.push([cmd, ...args]);
    let killed = false;
    child.kill = () => { killed = true; setImmediate(() => child.emit("close", null)); };
    setImmediate(() => {
      if (cmd === "ssh-keygen") {
        const f = args[args.indexOf("-f") + 1];
        writeFileSync(f, "private"); writeFileSync(f + ".pub", PUB + " pretest\n");
        child.emit("close", 0);
        return;
      }
      const r = ssh(args);
      if (r.hang) return;
      if (r.out) child.stdout.write(r.out);
      child.stdout.end();
      setImmediate(() => { if (!killed) child.emit("close", r.code); });
    });
    return child;
  };
  return { spawn, seen };
}

// (every row's temporary directory, removed when the file ends)
const dirs: string[] = [];
after(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });

async function setup(gcpOpts = {}, ssh: (args: string[]) => Any = () => ({ code: 0 }), extra: Any = {}) {
  const { pretestVm } = await load();
  const gcp = fakeGcp(gcpOpts);
  const sp = fakeSpawn(ssh);
  const dir = mkdtempSync(join(tmpdir(), "pretest-vm-"));
  dirs.push(dir);
  let t = Date.parse("2026-12-04T12:00:00Z");
  const vm = pretestVm({ api: gcp.api, spawn: sp.spawn, sleep: async (ms: number) => { t += ms; }, now: () => t, tmp: join(dir, "keys"), ledger: join(dir, "ledger.jsonl"), log: () => {}, readyMs: 60_000, ...extra });
  return { vm, gcp, sp, dir, advance: (ms: number) => { t += ms; } };
}

test("pretest vm: create names pretest-w-<run>-<shard>, no service account or external address, spot, the newest pretest-img; ready pins the guest attribute's host key", async () => {
  const s = await setup();
  const { name, ready } = await s.vm.create({ run: "r1", shard: 3 });
  assert.equal(name, "pretest-w-r1-3");
  const i = s.gcp.inst.get(name);
  assert.deepEqual(i.serviceAccounts, []);
  assert.equal(i.networkInterfaces[0].accessConfigs, undefined);
  assert.equal(i.scheduling.provisioningModel, "SPOT");
  assert.equal(i.scheduling.instanceTerminationAction, "DELETE");
  const md = Object.fromEntries(i.metadata.items.map((x: Any) => [x.key, x.value]));
  assert.equal(md["pretest-ssh"], PUB, "the per-VM public key, never ssh-keys");
  assert.equal(md["ssh-keys"], undefined);
  assert.deepEqual(await ready, { ip: "10.64.0.7" });
  const kh = s.sp.seen.find((a) => a[0] === "ssh-keygen")!;
  const keyDir = kh[kh.indexOf("-f") + 1].replace(/\/id$/, "");
  assert.equal(readFileSync(join(keyDir, "known_hosts"), "utf8"), `10.64.0.7 ${HOSTKEY}\n`);
  assert.equal((await s.vm.create({ run: "3713-mf2k9x0", shard: "2r" })).name, "pretest-w-3713-mf2k9x0-2r", "the controller's run and retry shard");
  for (const bad of [{ run: "R1" }, { run: "a b" }, { run: "x".repeat(32) }, { run: "-r" }, { run: "r-" }, { run: "r", shard: -1 }, { run: "r", shard: 1000 }, { run: "r", shard: "r" }, { run: "r", shard: "1rr" }]) {
    await assert.rejects(s.vm.create(bad), /bad_form/, JSON.stringify(bad));
  }
});

test("pretest vm: a pinned image (a replay): the newest must be exactly it, else no VM is made; newestImage is read the same way", async () => {
  const ok = await setup({}, undefined, { pinImage: "pretest-img-20261204-abcdef12" });
  assert.equal(await ok.vm.newestImage(), "pretest-img-20261204-abcdef12");
  const { name } = await ok.vm.create({ run: "p1", shard: 0 });
  assert.ok(ok.gcp.inst.has(name), "the pinned image is the newest: the VM is made");
  const other = await setup({}, undefined, { pinImage: "pretest-img-20261203-00000000" });
  await assert.rejects(other.vm.create({ run: "p2", shard: 0 }), /image.*not the pinned pretest-img-20261203-00000000/);
  assert.equal(other.gcp.inst.size, 0, "no VM when the newest isn't the pinned one");
});

test("pretest vm: spentSince counts the workers' spend from a moment across a UTC midnight (a replay's window cap)", async () => {
  const s = await setup();
  // (setup's clock is 2026-12-04T12:00Z; a 1-hour worker from 23:30 Dec 3 to 00:30 Dec 4, and a 30-min one this morning)
  const H = 3_600_000, t = (iso: string) => Date.parse(iso);
  const lines = [
    { op: "create", name: "pretest-w-a-0", type: "c2d-standard-4", at: t("2026-12-03T23:30:00Z") },
    { op: "delete", name: "pretest-w-a-0", at: t("2026-12-04T00:30:00Z") },
    { op: "create", name: "pretest-w-b-0", type: "c2d-standard-4", at: t("2026-12-04T09:00:00Z") },
    { op: "delete", name: "pretest-w-b-0", at: t("2026-12-04T09:30:00Z") },
  ];
  writeFileSync(join(s.dir, "ledger.jsonl"), lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
  const all = s.vm.spentSince(t("2026-12-03T23:00:00Z")), today = s.vm.spentSince(t("2026-12-04T00:00:00Z"));
  assert.ok(all > today && today > 0, `the window from before midnight keeps the pre-midnight half hour (${all} > ${today})`);
  assert.ok(Math.abs(all / today - 1.5 / 1.0) < 1e-9, "1.5 worker-hours against 1.0");
  void H;
});

test("pretest vm: the re-read deletes and throws on any mismatch (subnet, external address, service account, tags, scheduling, metadata, the boot disk's image)", async () => {
  const tampers: [string, (i: Any) => void][] = [
    ["subnet", (i) => { i.networkInterfaces[0].subnetwork = "https://x/regions/us-central1/subnetworks/default"; }],
    ["an external address", (i) => { i.networkInterfaces[0].accessConfigs = [{ type: "ONE_TO_ONE_NAT" }]; }],
    ["a service account", (i) => { i.serviceAccounts = [{ email: "x@y" }]; }],
    ["network tags", (i) => { i.tags = { items: ["allow-all"] }; }],
    ["scheduling", (i) => { i.scheduling = { ...i.scheduling, provisioningModel: "STANDARD" }; }],
    ["metadata", (i) => { i.metadata = { items: [...i.metadata.items, { key: "ssh-keys", value: "x" }] }; }],
    ["machine type", (i) => { i.machineType = "zones/z/machineTypes/n2d-standard-64"; }],
    ["the lifetime limit", (i) => { i.scheduling = { ...i.scheduling, maxRunDuration: undefined }; }],
    ["the boot disk", (i) => { i.disks = [{ ...i.disks[0], source: "https://x/compute/v1/projects/sagebrush-pretest/zones/z/disks/other" }]; }],
    ["network", (i) => { i.networkInterfaces[0].network = "https://x/projects/someone-else/global/networks/pretest-net"; }],
    ["metadata keys", (i) => { i.metadata = { items: [...i.metadata.items, { key: "startup-script", value: "x" }] }; }],
  ];
  for (const [why, tamper] of tampers) {
    const s = await setup({ tamper });
    await assert.rejects(s.vm.create({ run: "r1" }), new RegExp(`mismatch: pretest-w-r1-0: ${why}`), why);
    assert.equal(s.gcp.inst.size, 0, `${why}: deleted`);
  }
  const s = await setup({ diskImage: "https://x/compute/v1/projects/debian-cloud/global/images/debian-12" });
  await assert.rejects(s.vm.create({ run: "r1" }), /the boot disk's image/);
  assert.equal(s.gcp.inst.size, 0);
});

test("pretest vm (SEC N3): a failure after the insert never leaks the VM: a disk read, a poll or the insert's own answer that throws, and a call that hangs", async () => {
  const { pretestVm } = await load();
  const cases: [string, (m: string, p: string) => "throw" | "hang" | null][] = [
    ["the disk read throws", (m, p) => (m === "GET" && /\/disks\//.test(p) ? "throw" : null)],
    ["the poll throws", (m, p) => (m === "GET" && /\/instances\/pretest-w-/.test(p) && !/GuestAttributes/.test(p) ? "throw" : null)],
    ["the insert's answer is lost", (m, p) => (m === "POST" && /\/instances$/.test(p) ? "throw" : null)],
    ["the disk read hangs", (m, p) => (m === "GET" && /\/disks\//.test(p) ? "hang" : null)],
  ];
  for (const [why, fault] of cases) {
    const gcp = fakeGcp();
    const api = async (m: string, p: string, b?: Any) => {
      const f = fault(m, p);
      if (f === "hang") return new Promise(() => {});
      const r = await gcp.api(m, p, b); // (the server acts first: an insert that "throws" still made the VM)
      if (f === "throw") throw new Error("network");
      return r;
    };
    const dir = mkdtempSync(join(tmpdir(), "pretest-vm-"));
    dirs.push(dir);
    const vm = pretestVm({ api, spawn: fakeSpawn(() => ({ code: 0 })).spawn, sleep: async () => {}, tmp: join(dir, "k"), ledger: join(dir, "ledger.jsonl"), log: () => {}, apiMs: 50 });
    await assert.rejects(vm.create({ run: "r1" }), (e: Any) => e instanceof Error, why);
    assert.equal(gcp.inst.size, 0, `${why}: the VM is deleted`);
  }
});

test("pretest vm: concurrent creates never pass the worker cap; a 400 is a bad request, not capacity; a ledger record without a time fails closed", async () => {
  const s = await setup({}, undefined, { workers: 1 });
  const outs = await Promise.allSettled([s.vm.create({ run: "c1" }), s.vm.create({ run: "c2" })]);
  assert.deepEqual(outs.map((o) => o.status).sort(), ["fulfilled", "rejected"]);
  assert.match(String((outs.find((o) => o.status === "rejected") as Any).reason), /capacity: no free worker/);
  assert.equal(s.gcp.inst.size, 1);
  const b = await setup({ refuse: () => 400 });
  await assert.rejects(b.vm.create({ run: "r1" }), /request: insert pretest-w-r1-0: 400/);
  const l = await setup();
  writeFileSync(join(l.dir, "ledger.jsonl"), JSON.stringify({ op: "create", name: "pretest-w-x-0", type: "n2d-standard-4" }) + "\n");
  await assert.rejects(l.vm.capacity(), /capacity: a ledger record without a time/);
});

test("pretest vm: a run with no delete record counts only up to its lifetime limit (GCP deleted it then)", async () => {
  const s = await setup({}, undefined, { dayUsd: 10, maxRunSeconds: 3600 });
  const t0 = Date.parse("2026-12-04T12:00:00Z");
  writeFileSync(join(s.dir, "ledger.jsonl"), JSON.stringify({ op: "create", name: "pretest-w-x-0", type: "n2d-standard-4", at: t0 - 6 * 3_600_000 }) + "\n");
  // (created at 06:00, gone by 07:00: 1 h at 0.045, not 6 h)
  const left = (await s.vm.capacity()).dayUsdLeft;
  assert.ok(left > 9.95 && left < 9.96, String(left));
});

test("pretest vm: ready refuses a host key that isn't one ed25519 line, and a VM that's gone (preempted) before it's ready", async () => {
  for (const hostkey of ["ssh-rsa " + "A".repeat(68), HOSTKEY + "\nsecond", null]) {
    const s = await setup({ hostkey }, undefined, { readyMs: 1 });
    const { ready } = await s.vm.create({ run: "r1" });
    await assert.rejects(ready, /timeout/, String(hostkey));
  }
  const s = await setup({ status: "TERMINATED" });
  const { ready } = await s.vm.create({ run: "r1" });
  await assert.rejects(ready, /preempted/);
});

test("pretest vm: a zone or type without capacity moves on to the next; none anywhere is capacity", async () => {
  // (the types in DEFAULTS order, c2d, n2d, c3d: c2d and n2d out of capacity everywhere, c3d only in zone c -> c3d in c)
  const s = await setup({ refuse: (zone: string, type: string) => (type === "c2d-standard-4" || type === "n2d-standard-4" || zone !== "us-central1-c" ? 503 : 200) });
  const { name } = await s.vm.create({ run: "r1" });
  assert.match(s.gcp.inst.get(name).machineType, /c3d-standard-4$/);
  assert.equal(s.gcp.inst.get(name).zone, "us-central1-c");
  // (c2d out of capacity everywhere: the next type, n2d, before c3d (#6508: a c2d stockout falls back, never stops))
  const s2 = await setup({ refuse: (zone: string, type: string) => (type === "c2d-standard-4" ? 503 : 200) });
  const second = await s2.vm.create({ run: "r1" });
  assert.match(s2.gcp.inst.get(second.name).machineType, /n2d-standard-4$/);
  // (the first preference is c2d when it has capacity)
  const s3 = await setup({});
  const first = await s3.vm.create({ run: "r1" });
  assert.match(s3.gcp.inst.get(first.name).machineType, /c2d-standard-4$/);
  // (quota: on to the next, then capacity, never a PR's failure; a refusal of rights stops at once)
  const quota = await setup({ refuse: () => 403 }, undefined, {});
  const qapi = quota.gcp.api;
  const quotaApi = async (m: string, p: string, b?: Any) => { const r = await qapi(m, p, b); return r.status === 403 ? { status: 403, json: { error: { errors: [{ reason: "QUOTA_EXCEEDED" }] } } } : r; };
  const { pretestVm } = await load();
  const q = pretestVm({ api: quotaApi, spawn: quota.sp.spawn, sleep: async () => {}, tmp: join(quota.dir, "k"), ledger: join(quota.dir, "q.jsonl"), log: () => {} });
  await assert.rejects(q.create({ run: "r3" }), /capacity: no zone/);
  await assert.rejects(quota.vm.create({ run: "r4" }), /rights: insert pretest-w-r4-0: 403/);
  const none = await setup({ refuse: () => 503 });
  await assert.rejects(none.vm.create({ run: "r2" }), /capacity/);
});

test("pretest vm: exec uses SEC C3's SSH options and the pinned key, passes argv as words of a closed set, and maps the outcomes", async () => {
  let answer: Any = { code: 0 };
  const s = await setup({}, () => answer);
  const { name, ready } = await s.vm.create({ run: "r1" });
  await ready;
  assert.deepEqual(await s.vm.exec(name, ["--master", "abc123", "--only", "a,b"], { timeoutMs: 1000 }), { code: 0, timedOut: false });
  const args = s.sp.seen.at(-1)!;
  assert.equal(args[0], "ssh");
  const joined = args.join(" ");
  for (const opt of ["-T", "-e none", "StrictHostKeyChecking=yes", "ForwardAgent=no", "ClearAllForwardings=yes", "ForwardX11=no", "PermitLocalCommand=no", "GlobalKnownHostsFile=/dev/null", "HostKeyAlgorithms=ssh-ed25519", "BatchMode=yes"]) {
    assert.ok(joined.includes(opt), opt);
  }
  assert.deepEqual(args.slice(args.indexOf("--") - 1), ["pretest@10.64.0.7", "--", "run", "--master", "abc123", "--only", "a,b"]);
  for (const bad of [["a b"], ["$(x)"], ["a;b"], [""], ["`x`"], ["a\nb"], Array(65).fill("a")]) {
    await assert.rejects(s.vm.exec(name, bad, { timeoutMs: 1000 }), /bad_form/, JSON.stringify(bad).slice(0, 30));
  }
  answer = { code: 3 };
  assert.deepEqual(await s.vm.exec(name, ["x"], { timeoutMs: 1000 }), { code: 3, timedOut: false });
  answer = { hang: true };
  assert.deepEqual(await s.vm.exec(name, ["x"], { timeoutMs: 20 }), { code: null, timedOut: true });
  // (ssh's own failure: the VM gone is preemption, the VM still running is infrastructure; never a red either way)
  answer = { code: 255 };
  assert.deepEqual(await s.vm.exec(name, ["x"], { timeoutMs: 1000 }), { code: null, timedOut: false, infra: true });
  s.gcp.inst.get(name).status = "STOPPING";
  assert.deepEqual(await s.vm.exec(name, ["x"], { timeoutMs: 1000 }), { code: null, timedOut: false, preempted: true });
  s.gcp.inst.delete(name);
  assert.deepEqual(await s.vm.exec(name, ["x"], { timeoutMs: 1000 }), { code: null, timedOut: false, preempted: true });
  await assert.rejects(s.vm.exec("pretest-w-nope-0", ["x"], { timeoutMs: 1000 }), /not_ready/);
});

test("pretest vm: check is the D2 verb, true only on exit 0", async () => {
  let code = 0;
  const s = await setup({}, () => ({ code }));
  const { name, ready } = await s.vm.create({ run: "r1" });
  await ready;
  assert.equal(await s.vm.check(name), true);
  assert.deepEqual(s.sp.seen.at(-1)!.slice(-2), ["--", "check"]);
  code = 1;
  assert.equal(await s.vm.check(name), false);
});

test("pretest vm: fetch returns at most maxBytes, null when larger, on a failure, or for a name outside the closed set", async () => {
  let out = Buffer.from('{"v":1}');
  let code = 0;
  const s = await setup({}, () => ({ code, out }));
  const { name, ready } = await s.vm.create({ run: "r1" });
  await ready;
  assert.deepEqual(await s.vm.fetch(name, "result.json", 1048576), out);
  assert.deepEqual(s.sp.seen.at(-1)!.slice(-4), ["--", "fetch", "result.json", "1048576"]);
  out = Buffer.alloc(11, 120);
  assert.equal(await s.vm.fetch(name, "result.json", 10), null, "over the bound: rejected");
  out = Buffer.alloc(10, 120);
  assert.equal((await s.vm.fetch(name, "result.json", 10)).length, 10);
  code = 66;
  assert.equal(await s.vm.fetch(name, "result.json", 10), null);
  for (const bad of ["../etc/passwd", "/var/lib/pretest/result.json", "a b", ".hidden"]) assert.equal(await s.vm.fetch(name, bad, 10), null, bad);
});

test("pretest vm: check answers the primitive true or false, and relays the failed checks' names from ssh's stdout (Codex on #6509)", async () => {
  const s = await setup({}, (args: string[]) => (args.includes("check") ? { code: 1, out: "check-rules: v4 reject missing\nnot an item\ncheck-rules: resolver query failed\n" } : { code: 0 }));
  const { name, ready } = await s.vm.create({ run: "r1" });
  await ready;
  let items: Any = null;
  const r = await s.vm.check(name, { onItems: (x: Any) => { items = x; } });
  assert.equal(r, false);
  assert.equal(typeof r, "boolean");
  assert.deepEqual(items, ["v4 reject missing", "resolver query failed"]);
  const ok = await setup({}, () => ({ code: 0 }));
  const o = await ok.vm.create({ run: "r1" });
  await o.ready;
  assert.equal(await ok.vm.check(o.name), true);
});

test("pretest vm: capacity counts live pretest-w-* VMs from the API and the day's spend from the ledger; create refuses at either bound", async () => {
  const s = await setup({}, undefined, { workers: 2, dayUsd: 1 });
  assert.deepEqual(await s.vm.capacity(), { free: 2, dayUsdLeft: 1 });
  const a = await s.vm.create({ run: "r1", shard: 0 });
  await s.vm.create({ run: "r1", shard: 1 });
  assert.equal((await s.vm.capacity()).free, 0);
  await assert.rejects(s.vm.create({ run: "r1", shard: 2 }), /capacity: no free worker/);
  await s.vm.destroy(a.name);
  s.advance(6 * 3_600_000); // (18:00 UTC: the live one counts to its 3 h lifetime limit at most, 3 h at its type's rate)
  const left = (await s.vm.capacity()).dayUsdLeft;
  // (the default type's rate (c2d-standard-4 since #6508: 3 x 0.06 = 0.18), plus the destroyed one's few minutes)
  const { DEFAULTS, SPOT_USD_PER_HOUR } = await load();
  const live3h = 3 * SPOT_USD_PER_HOUR[DEFAULTS.types[0]];
  assert.ok(left > 1 - live3h - 0.01 && left < 1 - live3h, String(left));
  s.advance(7 * 3_600_000); // (01:00 the next UTC day: GCP deleted it yesterday, nothing counts today)
  const next = (await s.vm.capacity()).dayUsdLeft;
  assert.ok(next > 0.999, String(next));
});

test("pretest vm: a day's own cap (dayUsdByDay) holds only on its UTC day; the defaults approve $80 on Dec 10 and 11 2026 only", async () => {
  const { DEFAULTS } = await load();
  assert.deepEqual({ ...DEFAULTS.dayUsdByDay }, { "2026-12-10": 80, "2026-12-11": 80 });
  assert.equal(DEFAULTS.dayUsd, 40);
  assert.equal(DEFAULTS.workers, 32);
  // (setup's clock is Dec 4 12:00Z: a cap named for that day is used, the next day is dayUsd's again)
  const s = await setup({}, undefined, { dayUsd: 1, dayUsdByDay: { "2026-12-04": 5 } });
  assert.equal((await s.vm.capacity()).dayUsdLeft, 5);
  s.advance(24 * 3_600_000);
  assert.equal((await s.vm.capacity()).dayUsdLeft, 1);
  // (the defaults on Dec 4: dayUsd's, not $80)
  const d = await setup({}, undefined, { dayUsd: 1 });
  assert.equal((await d.vm.capacity()).dayUsdLeft, 1);
  // (and on Dec 10: the approved $80)
  d.advance(6 * 24 * 3_600_000);
  assert.equal((await d.vm.capacity()).dayUsdLeft, 80);
});

test("pretest vm (SEC C2): DAY_USD fails closed: no ledger refuses to start, and a ledger that can't be read or parsed is no budget", async () => {
  const { pretestVm } = await load();
  const dir = mkdtempSync(join(tmpdir(), "pretest-vm-"));
  dirs.push(dir);
  assert.throws(() => pretestVm({ api: fakeGcp().api, tmp: join(dir, "k") }), /bad_form: pretestVm needs a ledger/);
  const s = await setup();
  writeFileSync(join(s.dir, "ledger.jsonl"), "{not json\n");
  await assert.rejects(s.vm.capacity(), /capacity: the ledger doesn't parse/);
  await assert.rejects(s.vm.create({ run: "r1" }), /capacity/);
  assert.equal(s.gcp.inst.size, 0, "nothing created");
  const t = await setup();
  mkdirSync(join(t.dir, "ledger.jsonl")); // (a directory: the read fails)
  await assert.rejects(t.vm.capacity(), /capacity: the ledger can't be read/);
});

test("pretest vm: destroy is idempotent, removes the key directory, and refuses any name that isn't pretest-w-*", async () => {
  const s = await setup();
  const { name, ready } = await s.vm.create({ run: "r1" });
  await ready;
  const kh = s.sp.seen.find((a) => a[0] === "ssh-keygen")!;
  const keyDir = kh[kh.indexOf("-f") + 1].replace(/\/id$/, "");
  assert.ok(existsSync(keyDir));
  await s.vm.destroy(name);
  assert.equal(s.gcp.inst.size, 0);
  assert.ok(!existsSync(keyDir), "the private key is gone");
  await s.vm.destroy(name);
  for (const bad of ["ctl-1", "imgbuild-abc", "pretest-img-x", "pretest-w-", "pretest-w-a-b"]) await assert.rejects(s.vm.destroy(bad), /bad_form/, bad);
});
