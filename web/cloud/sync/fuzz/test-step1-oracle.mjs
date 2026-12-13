// ci: none (the sync fuzz harness's own tests, run with its campaigns; the cloud repository's CI didn't run them either)
// Step 1's write/reset oracle (step1-oracle.mjs) on synthetic wire logs: a write is met only by its dseq's accepted ack
// or echo; the faulted context must reconnect and resend its faulted ops, decided, all before the restart; and the
// delayed-notification case (a cached status still synced/0 after the write and the reset) can't pass it, as the old
// quiesce-only oracle did (a reviewer ORACLE-P2-2).
//   node web/cloud/sync/fuzz/test-step1-oracle.mjs
import { readFileSync } from "node:fs";
import { writeObligations } from "./step1-oracle.mjs";

// (r5: delivery is affirmative.  These synthetic logs and the step-5 fixture predate front.delivered records, so
// `wo` adds one right after every inbound frame not marked undelivered, as r5's front would after its send; the
// pending, delayed and failed-send cases below call writeObligations on raw logs, without it)
const withDelivery = (log) => log.flatMap((r) => (r.t === "frame" && r.dir === "in" && !r.undelivered ? [r, { seq: r.seq + 0.5, t: "front.delivered", ctx: r.ctx, sock: r.sock, frame_seq: r.seq }] : [r]));
const wo = (log, ...a) => writeObligations(withDelivery(log), ...a);

let failures = 0, count = 0;
const ok = (cond, what) => { count++; if (!cond) failures++, console.log("FAIL", what); };
let n = 0;
const R = (o) => ({ seq: ++n, ...o });
const hello = (ctx, sock, device) => R({ t: "frame", dir: "out", ctx, sock, m: { t: "hello", device } });
const ops = (ctx, sock, req, list) => R({ t: "frame", dir: "out", ctx, sock, m: { t: "ops", req, ops: list } });
const ack = (ctx, sock, req, list) => R({ t: "frame", dir: "in", ctx, sock, m: { t: "ack", req, ops: list } });
const echo = (ctx, sock, list) => R({ t: "frame", dir: "in", ctx, sock, m: { t: "index", ops: list } });
const socket = (ctx, sock) => R({ t: "front.socket", ctx, sock });
// (the front's real order: the fault record, bound to the frame's req and dseqs, THEN the frame it matched)
const fault = (ctx, sock, label, req, dseqs) => R({ t: "fault", kind: "reset_after", label, ctx, sock, dir: "out", frame: "ops", req, dseqs });

/** the complete story: two devices write; dev A's ops frame is reset; A reconnects, resends, and is acked */
function story({ resend = true, replace = true, ackA = true, refuseB = false, echoB = false } = {}) {
  n = 0;
  const log = [socket("A", "s1"), hello("A", "s1", "devA"), socket("B", "s2"), hello("B", "s2", "devB")];
  const f = fault("A", "s1", "smoke-reset-mid-ops", 5, [1]); log.push(f);
  log.push(ops("A", "s1", 5, [{ dseq: 1, path: "/a.txt" }]));
  log.push(ops("B", "s2", 6, [{ dseq: 1, path: "/b.txt" }]));
  log.push(refuseB ? ack("B", "s2", 6, [{ dseq: 1, code: "limit" }]) : echoB ? echo("B", "s2", [{ seq: 9, device: "devB", dseq: 1, path: "/b.txt" }]) : ack("B", "s2", 6, [{ dseq: 1, seq: 8 }]));
  if (replace) log.push(socket("A", "s3"), hello("A", "s3", "devA"));
  if (replace && resend) log.push(ops("A", "s3", 1, [{ dseq: 1, path: "/a.txt" }]));
  if (replace && resend && ackA) log.push(ack("A", "s3", 1, [{ dseq: 1, seq: 10 }]));
  return { log, fault: f, writes: [{ ctx: "A", path: "/a.txt" }, { ctx: "B", path: "/b.txt" }] };
}

// 1. the complete story passes, the reset's ops resent on the replacement socket and decided
{
  const s = story();
  const r = wo(s.log, s.writes, { fault: s.fault });
  ok(r.ok, "the complete story passes: " + JSON.stringify(r.problems));
  ok(r.met.some((x) => x.on === "s3" && x.how === "resent" && x.dseq === 1), "the faulted dseq is met on the replacement socket");
  ok(wo(story({ echoB: true }).log, s.writes, { fault: story({ echoB: true }).fault }).ok, "an echo (index op with the device and dseq) meets an obligation too");
}
// 2. each missing piece fails, by name
{
  const cases = [["no replacement socket", { replace: false }, /no replacement socket/], ["no resend", { resend: false }, /was not resent, and the replacement's welcome/], ["the resend never decided", { ackA: false }, /never decided/], ["a refused ack", { refuseB: true }, /refused \(limit\)/]];
  for (const [what, opts, re] of cases) {
    const s = story(opts);
    const r = wo(s.log, s.writes, { fault: s.fault });
    ok(!r.ok && r.problems.some((p) => re.test(p)), `${what}: fails (${JSON.stringify(r.problems)})`);
  }
}
// 3. the delayed-notification case (a reviewer): after the write and the reset, the client's cached status still says
// synced/0 because it hasn't noticed either yet, and nothing else is on the wire.  The OLD oracle (quiesce on cached
// status) passes it; this one doesn't.
{
  n = 0;
  const log = [socket("A", "s1"), hello("A", "s1", "devA")];
  const f = fault("A", "s1", "smoke-reset-mid-ops", 5, [1]); log.push(f);
  log.push(ops("A", "s1", 5, [{ dseq: 1, path: "/a.txt" }]));
  const cachedStatus = { state: "synced", waiting: 0 };
  const oldOracle = cachedStatus.state === "synced" && cachedStatus.waiting === 0;
  const r = wo(log, [{ ctx: "A", path: "/a.txt" }], { fault: f });
  ok(oldOracle === true && r.ok === false, "the old quiesce-only oracle passes the delayed-notification case; this one fails it: " + JSON.stringify(r.problems));
  // (and a write whose op never went up at all, the status equally stale)
  const r2 = wo([socket("A", "s1"), hello("A", "s1", "devA")], [{ ctx: "A", path: "/a.txt" }]);
  ok(!r2.ok && /no ops frame carried it/.test(r2.problems.join()), "a write whose op never went up fails");
}
// 3b. (a reviewer ORACLE-P2-2a) the front's order, fault first: the FIRST ops frame faulted, resent on the replacement
// socket and acked -> PASS; an unrelated ops frame swapped in after the fault (another req/dseq) -> FAIL
{
  n = 0;
  const log = [socket("A", "s1"), hello("A", "s1", "devA")];
  const f = fault("A", "s1", "smoke-reset-mid-ops", 1, [1]); log.push(f);
  log.push(ops("A", "s1", 1, [{ dseq: 1, path: "/a.txt" }]), socket("A", "s2"), hello("A", "s2", "devA"), ops("A", "s2", 1, [{ dseq: 1, path: "/a.txt" }]), ack("A", "s2", 1, [{ dseq: 1, seq: 4 }]));
  const r = wo(log, [{ ctx: "A", path: "/a.txt" }], { fault: f });
  ok(r.ok, "the first ops frame faulted, resent and acked: PASS: " + JSON.stringify(r.problems));
  n = 0;
  const log2 = [socket("A", "s1"), hello("A", "s1", "devA")];
  const f2 = fault("A", "s1", "smoke-reset-mid-ops", 1, [1]); log2.push(f2);
  log2.push(ops("A", "s1", 2, [{ dseq: 2, path: "/b.txt" }]), socket("A", "s2"), hello("A", "s2", "devA"), ops("A", "s2", 1, [{ dseq: 1, path: "/a.txt" }]), ack("A", "s2", 1, [{ dseq: 1, seq: 4 }]));
  const r2 = wo(log2, [{ ctx: "A", path: "/a.txt" }], { fault: f2 });
  ok(!r2.ok && /isn't the ops frame it was bound to/.test(r2.problems.join()), "an unrelated ops frame after the fault: FAIL: " + JSON.stringify(r2.problems));
  // (each identity half binds on its own: same dseqs under another req, or the same req with other dseqs -> FAIL;
  // and the frame taken is the one right after the fault, not a later bound-looking one on the same socket)
  // (the replacement resends and acks the frame actually sent, so only the binding can fail it)
  for (const [label, req, dseq, bound] of [["another req", 7, 1, [1]], ["other dseqs", 1, 2, [1]], ["fewer dseqs than bound", 1, 1, [1, 2]]]) {
    n = 0;
    const lg = [socket("A", "s1"), hello("A", "s1", "devA")];
    const fx = fault("A", "s1", "smoke-reset-mid-ops", 1, bound); lg.push(fx);
    lg.push(ops("A", "s1", req, [{ dseq, path: "/a.txt" }]), socket("A", "s2"), hello("A", "s2", "devA"), ops("A", "s2", req, [{ dseq, path: "/a.txt" }]), ack("A", "s2", req, [{ dseq, seq: 4 }]));
    ok(!wo(lg, [{ ctx: "A", path: "/a.txt" }], { fault: fx }).ok, `the frame after the fault has ${label}: FAIL`);
  }
  {
    n = 0;
    const lg = [socket("A", "s1"), hello("A", "s1", "devA")];
    const fx = fault("A", "s1", "smoke-reset-mid-ops", 1, [1]); lg.push(fx);
    lg.push(ops("A", "s1", 2, [{ dseq: 2, path: "/b.txt" }]), ops("A", "s1", 1, [{ dseq: 1, path: "/a.txt" }]), socket("A", "s2"), hello("A", "s2", "devA"), ops("A", "s2", 1, [{ dseq: 1, path: "/a.txt" }]), ack("A", "s2", 1, [{ dseq: 1, seq: 4 }]));
    const rx = wo(lg, [{ ctx: "A", path: "/a.txt" }], { fault: fx });
    ok(!rx.ok && rx.problems.length === 1 && /isn't the ops frame it was bound to/.test(rx.problems[0]), "a bound-looking frame later on the socket isn't the faulted one: FAIL, for that reason only: " + JSON.stringify(rx.problems));
  }
  // (and the r2 bug's order, a frame BEFORE the fault, is no longer taken for the hit)
  n = 0;
  const log3 = [socket("A", "s1"), hello("A", "s1", "devA"), ops("A", "s1", 1, [{ dseq: 1, path: "/a.txt" }])];
  const f3 = fault("A", "s1", "smoke-reset-mid-ops", 9, [9]); log3.push(f3);
  ok(!wo(log3, [{ ctx: "A", path: "/a.txt" }], { fault: f3 }).ok, "an ops frame before the fault isn't the faulted frame");
}

// 4. evidence only after the explicit restart doesn't count: the restart can't be the recovery
{
  const s = story();
  const restartSeq = s.log.find((r) => r.t === "front.socket" && r.sock === "s3").seq; // (the replacement only after the restart)
  const r = wo(s.log, s.writes, { fault: s.fault, restartSeq });
  ok(!r.ok && r.problems.some((p) => /no replacement socket before the restart/.test(p)), "recovery seen only after the restart mark fails: " + JSON.stringify(r.problems));
}
// 5. an ack on another context, or an echo naming another device, never meets the obligation
{
  n = 0;
  const log = [socket("A", "s1"), hello("A", "s1", "devA"), socket("B", "s2"), hello("B", "s2", "devB"), ops("A", "s1", 5, [{ dseq: 1, path: "/a.txt" }]), ack("B", "s2", 5, [{ dseq: 1, seq: 3 }]), echo("A", "s1", [{ seq: 4, device: "devB", dseq: 1, path: "/a.txt" }])];
  const r = wo(log, [{ ctx: "A", path: "/a.txt" }]);
  ok(!r.ok, "another context's ack, or an echo of another device's dseq, doesn't count");
  ok(!wo([], []).ok, "no writes at all is no evidence");
}

// 6. r4 (a reviewer's binding conditions, after step 5 on aff82c9d): the reset's frame went up before the cut, so a
// replacement may find it already committed; undelivered frames decide nothing.
{
  // (the fixture is step 5's own transcript, as the front's log: device records removed, seq = front.log seq; the
  // restart mark was 59.  The r3 front didn't mark the ack that came after the cut (seq 32): r4's front does
  // (test-front.mjs), so the fixture gets that mark here.  The transcript's redaction leaves no fingerprints, so these
  // run without requireFp; the fingerprint checks are the synthetic ones below)
  const raw = JSON.parse(readFileSync(new URL("./fixtures/step5-aff82c9d-front-log.json", import.meta.url), "utf8"));
  const real = () => raw.map((r) => (r.seq === 32 ? { ...r, undelivered: true } : structuredClone(r)));
  const fr = raw.find((r) => r.t === "fault");
  const fault = { seq: fr.seq, ctx: fr.ctx, sock: fr.sock, label: fr.label, req: fr.req, dseqs: fr.dseqs };
  const writes = ["95796a458b743c16", "5753be28e1ea9b8f", "32feef31572a1f58", "c5c3572badacd26d"].map((ctx, i) => ({ ctx, path: `/smoke-dev${i}.txt` }));
  const run = (log, o = {}) => wo(log, writes, { fault, restartSeq: 59, ...o });
  const r1 = run(real());
  ok(r1.ok, "step 5's real sequence (n45-n74): PASS under r4: " + JSON.stringify(r1.problems));
  ok(r1.met.some((m) => m.how === "echoed" && m.on === "s5" && m.dseq === 1), "the faulted op is decided by the echo on the replacement socket s5");
  ok(r1.met.some((m) => m.path === "/smoke-dev0.txt" && m.by === "echo" && m.seq === 58), "dev0's own write is met by that delivered echo, not by the undelivered ack (seq 32)");
  // (without the s5 index entry: FAIL, and dev0's write too, since its only other decision is the undelivered ack)
  const noEcho = real().map((r) => (r.seq === 58 ? { ...r, m: { ...r.m, ops: r.m.ops.filter((e) => e.device !== "608d98820ce8a1f1") } } : r));
  const r2 = run(noEcho);
  ok(!r2.ok && r2.problems.some((p) => /neither resent nor echoed/.test(p)) && r2.problems.some((p) => /smoke-dev0\.txt.*never acked or echoed/.test(p)), "the same sequence without the s5 echo: FAIL: " + JSON.stringify(r2.problems));
  // (the undelivered ack as the only decision: FAIL; the same ack unmarked would have met it, so it's the mark)
  const r3 = wo(noEcho, [writes[0]], { restartSeq: 59 });
  ok(!r3.ok, "an undelivered ack as the only decision: FAIL");
  ok(wo(noEcho.map((r) => (r.seq === 32 ? { ...r, undelivered: undefined } : r)), [writes[0]], { restartSeq: 59 }).ok, "(the same ack delivered meets it: the mark is what fails it)");
  // (wrong content at the same device and dseq: FAIL)
  for (const [what, edit] of [["another fid", (e) => ({ ...e, fid: "0000000000000000" })], ["another path", (e) => ({ ...e, path: "/other.txt" })], ["an extra client field", (e) => ({ ...e, size: 999999 })], ["a missing client field", ({ kind: _k, ...e }) => e], ["a new client field", (e) => ({ ...e, extra: 1 })]]) {
    const log = real().map((r) => (r.seq === 58 ? { ...r, m: { ...r.m, ops: r.m.ops.map((e) => (e.device === "608d98820ce8a1f1" ? edit(e) : e)) } } : r));
    ok(!run(log).ok, `the s5 echo with ${what} at the same device and dseq: FAIL`);
  }
  // (2) the welcome: next_dseq must exceed the dseq, and the welcome must be delivered
  ok(!run(real().map((r) => (r.seq === 57 ? { ...r, m: { ...r.m, next_dseq: 1 } } : r))).ok, "welcome next_dseq 1 (not > dseq 1): FAIL");
  ok(!run(real().map((r) => (r.seq === 57 ? { ...r, undelivered: true } : r))).ok, "an undelivered welcome: FAIL");
  ok(!run(real().map((r) => (r.seq === 58 ? { ...r, undelivered: true } : r))).ok, "an undelivered index page: FAIL");
  ok(!run([...real().filter((r) => r.seq < 59), { seq: 58.5, t: "front.undelivered", ctx: fault.ctx, sock: "s5", frame_seq: 58 }]).ok, "an index page named by a front.undelivered record: FAIL");
  // (the post-restart s6 index also echoes dev0's op: it can't stand in for s5's, the restart mark excludes it)
  ok(noEcho.some((r) => r.seq > 59 && r.sock === "s6" && r.m?.t === "index" && r.m.ops.some((e) => e.device === "608d98820ce8a1f1")) && !run(noEcho).ok, "the post-restart s6 echo can't stand in for s5's");
  // (1) the replacement's hello: the same device, account and generation
  for (const [what, edit] of [["another device", (m) => ({ ...m, device: "ffffffffffffffff" })], ["another generation", (m) => ({ ...m, generation: 2 })], ["another account", (m) => ({ ...m, account: "[redacted 63]" })]]) {
    const log = real().map((r) => (r.seq === 56 && r.m?.t === "hello" ? { ...r, m: edit(r.m) } : r));
    ok(log.some((r) => r.seq === 56 && r.m?.t === "hello") && !run(log).ok, `the replacement's hello with ${what}: FAIL`);
  }
}
{
  // synthetic: a multi-op faulted frame proves each dseq on its own; fingerprints bind under requireFp
  const base = (entries, fps = null) => {
    n = 0;
    const L = [socket("A", "s1"), R({ t: "frame", dir: "out", ctx: "A", sock: "s1", m: { t: "hello", device: "devA", account: "[redacted 64]", generation: 1 }, ...(fps ? { id_fp: fps.id } : {}) })];
    const f = fault("A", "s1", "smoke-reset-mid-ops", 1, [1, 2]); L.push(f);
    L.push(R({ t: "frame", dir: "out", ctx: "A", sock: "s1", m: { t: "ops", req: 1, ops: [{ dseq: 1, path: "/a.txt", sha256: "[redacted 64]" }, { dseq: 2, path: "/b.txt", sha256: "[redacted 64]" }] }, ...(fps ? { fps: fps.out } : {}) }));
    L.push(R({ t: "front.close", ctx: "A", sock: "s1" }), R({ t: "frame", dir: "in", ctx: "A", sock: "s1", m: { t: "ack", req: 1, ops: [{ dseq: 1, seq: 1 }, { dseq: 2, seq: 2 }] }, undelivered: true }));
    L.push(socket("A", "s2"), R({ t: "frame", dir: "out", ctx: "A", sock: "s2", m: { t: "hello", device: "devA", account: "[redacted 64]", generation: 1 }, ...(fps ? { id_fp: fps.id2 ?? fps.id } : {}) }));
    L.push(R({ t: "frame", dir: "in", ctx: "A", sock: "s2", m: { t: "welcome", next_dseq: 3 } }));
    L.push(R({ t: "frame", dir: "in", ctx: "A", sock: "s2", m: { t: "index", ops: entries }, ...(fps ? { fps: fps.in } : {}) }));
    return { L, f };
  };
  const e1 = { seq: 1, device: "devA", dseq: 1, path: "/a.txt", sha256: "[redacted 64]" }, e2 = { seq: 2, device: "devA", dseq: 2, path: "/b.txt", sha256: "[redacted 64]" };
  const W = [{ ctx: "A", path: "/a.txt" }, { ctx: "A", path: "/b.txt" }];
  { const { L, f } = base([e1, e2]); ok(wo(L, W, { fault: f }).ok, "multi-op: both dseqs echoed: PASS"); }
  { const { L, f } = base([e1]); const r = wo(L, W, { fault: f }); ok(!r.ok && r.problems.some((p) => /dseq 2 was neither/.test(p)), "multi-op: only dseq 1 echoed: FAIL on dseq 2"); }
  // (the sha256 differs only in the raw op: the redacted log can't see it, the fingerprints can)
  const fps = { id: "i".repeat(32), out: ["a".repeat(32), "b".repeat(32)], in: ["a".repeat(32), "b".repeat(32)] };
  { const { L, f } = base([e1, e2], fps); ok(wo(L, W, { fault: f, requireFp: true }).ok, "requireFp: matching fingerprints: PASS"); }
  { const { L, f } = base([e1, e2], { ...fps, in: ["a".repeat(32), "c".repeat(32)] }); ok(!wo(L, W, { fault: f, requireFp: true }).ok, "requireFp: same redacted entry, another raw sha256 (fingerprint): FAIL"); }
  { const { L, f } = base([e1, e2], { ...fps, id2: "j".repeat(32) }); ok(!wo(L, W, { fault: f, requireFp: true }).ok, "requireFp: the replacement's hello with another raw account (fingerprint): FAIL"); }
  { const { L, f } = base([e1, e2]); ok(!wo(L, W, { fault: f, requireFp: true }).ok, "requireFp: no fingerprints at all: FAIL (fail closed)"); }
  // ((b) binds the replacement socket: the same echo on another socket of the context isn't it)
  {
    const { L, f } = base([]);
    L.push(socket("A", "s9"), R({ t: "frame", dir: "in", ctx: "A", sock: "s9", m: { t: "index", ops: [e1, e2] } }));
    const r = wo(L, W, { fault: f });
    ok(!r.ok && r.problems.every((p) => /labelled reset/.test(p)), "(b): the echo on another socket of the context, not the replacement: the reset FAILs (the writes themselves are met)");
  }
  // ((b) is decided by the echo only: an ack, even a delivered one on the old socket, isn't (b)'s evidence)
  {
    const { L, f } = base([]);
    L.push(R({ t: "frame", dir: "in", ctx: "A", sock: "s1", m: { t: "ack", req: 1, ops: [{ dseq: 1, seq: 1 }, { dseq: 2, seq: 2 }] } }));
    ok(!wo(L, W, { fault: f }).ok, "(b): an ack isn't the echo it needs: FAIL");
  }
  // ((a) a resend must carry the same op, not just its dseq; the writes are met by echoes on another socket, so
  // only the reset can fail)
  {
    const { L, f } = base([]);
    L.push(socket("A", "s9"), R({ t: "frame", dir: "in", ctx: "A", sock: "s9", m: { t: "index", ops: [e1, e2] } }));
    L.push(R({ t: "frame", dir: "out", ctx: "A", sock: "s2", m: { t: "ops", req: 1, ops: [{ dseq: 1, path: "/x.txt", sha256: "[redacted 64]" }, { dseq: 2, path: "/y.txt", sha256: "[redacted 64]" }] } }));
    L.push(R({ t: "frame", dir: "in", ctx: "A", sock: "s2", m: { t: "ack", req: 1, ops: [{ dseq: 1, seq: 3 }, { dseq: 2, seq: 4 }] } }));
    const r = wo(L, W, { fault: f });
    ok(!r.ok && r.problems.every((p) => /labelled reset/.test(p)), "(a): a 'resend' with the same dseqs but other ops, acked: FAIL: " + JSON.stringify(r.problems));
  }
  // ((a) a true resend is decided on the replacement socket: an echo elsewhere isn't its decision)
  {
    const { L, f } = base([]);
    L.push(R({ t: "frame", dir: "out", ctx: "A", sock: "s2", m: { t: "ops", req: 1, ops: [{ dseq: 1, path: "/a.txt", sha256: "[redacted 64]" }, { dseq: 2, path: "/b.txt", sha256: "[redacted 64]" }] } }));
    L.push(socket("A", "s9"), R({ t: "frame", dir: "in", ctx: "A", sock: "s9", m: { t: "index", ops: [e1, e2] } }));
    const r = wo(L, W, { fault: f });
    ok(!r.ok && r.problems.every((p) => /resent but never decided/.test(p)), "(a): resent, but echoed only on another socket: FAIL: " + JSON.stringify(r.problems));
  }
}
{
  // an ack binds its carrier's socket and req (r4: a reviewer, req stays required for every ack)
  const one = (ackSock, ackReq) => {
    n = 0;
    const L = [socket("A", "s1"), hello("A", "s1", "devA"), socket("A", "s2"), hello("A", "s2", "devA"), ops("A", "s1", 7, [{ dseq: 1, path: "/a.txt" }]), ack("A", ackSock, ackReq, [{ dseq: 1, seq: 1 }])];
    return wo(L, [{ ctx: "A", path: "/a.txt" }]).ok;
  };
  ok(one("s1", 7), "an ack on the carrier's socket with its req meets the write");
  ok(!one("s1", 8), "an ack with another req: FAIL");
  ok(!one("s2", 7), "an ack with the req on another socket: FAIL");
}

// 7. r5 (a reviewer D4-DELIVERY-PENDING): delivery is affirmative.  A delayed ack or index is pending until the
// front's own front.delivered record: the oracle FAILS while it's pending, PASSES once it's delivered, and a page
// closed or a send failed first stays FAIL (front.undelivered), even if a front.delivered somehow followed.
{
  const mk = () => {
    n = 0;
    return [socket("A", "s1"), hello("A", "s1", "devA"), ops("A", "s1", 7, [{ dseq: 1, path: "/a.txt" }])];
  };
  const W1 = [{ ctx: "A", path: "/a.txt" }];
  const dl = (fr) => ({ seq: fr.seq + 100, t: "front.delivered", ctx: fr.ctx, sock: fr.sock, frame_seq: fr.seq });
  const ul = (fr, why) => ({ seq: fr.seq + 50, t: "front.undelivered", ctx: fr.ctx, sock: fr.sock, frame_seq: fr.seq, why });
  for (const [what, frame] of [["ack", () => ack("A", "s1", 7, [{ dseq: 1, seq: 1 }])], ["index echo", () => echo("A", "s1", [{ seq: 1, device: "devA", dseq: 1, path: "/a.txt" }])]]) {
    const L = mk(), fr = frame(); L.push(fr);
    ok(!writeObligations(L, W1).ok, `a delayed ${what}, still pending (no front.delivered): FAIL`);
    ok(writeObligations([...L, dl(fr)], W1).ok, `the same ${what} after its front.delivered: PASS`);
    ok(!writeObligations([...L, dl(fr)], W1, { restartSeq: fr.seq + 99 }).ok, `its front.delivered after the restart mark: FAIL`);
    for (const why of ["page closed", "send failed", "send threw"]) {
      ok(!writeObligations([...L, ul(fr, why)], W1).ok, `the ${what} undelivered (${why}): FAIL`);
      ok(!writeObligations([...L, ul(fr, why), dl(fr)], W1).ok, `the ${what} undelivered (${why}), then a stray front.delivered: still FAIL`);
    }
    ok(!writeObligations([...L, { ...dl(fr), frame_seq: fr.seq + 1 }], W1).ok, `a front.delivered naming another frame: FAIL`);
    ok(!writeObligations([...L.slice(0, -1), { ...fr, undelivered: true }, dl(fr)], W1).ok, `the ${what} marked undelivered on arrival, with a stray front.delivered: still FAIL (the mark is a backstop)`);
  }
}

console.log(failures ? `${failures} of ${count} FAILED` : `all ${count} pass`);
process.exit(failures ? 1 : 0);
