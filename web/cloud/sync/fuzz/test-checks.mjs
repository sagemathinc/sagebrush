// ci: none (the sync fuzz harness's own tests, run with its campaigns; the cloud repository's CI didn't run them either)
// Regression tests of the fuzz harness's checker on synthetic wire records (no Miniflare): each case is a violation
// a reviewer found that the #44 r1 checker missed, with its unchanged control (CORR-44-REV-A-1, -2, -3).
//
//   node web/cloud/sync/fuzz/test-checks.mjs            the checker here
//   CHECKS=<path> node web/cloud/sync/fuzz/test-checks.mjs   another copy of checks.mjs (fail-first against an old one)
//   DEADLINE=<path> node web/cloud/sync/fuzz/test-checks.mjs another copy of deadline.mjs (LIMIT-46-REV-D-1)
import { pathToFileURL } from "node:url";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const { Checker } = await import(pathToFileURL(process.env.CHECKS ?? join(here, "checks.mjs")).href);
const { batchCharge, claimCharge, explains, fixedCharge } = await import(pathToFileURL(join(here, "charge.mjs")).href);
const { stepDeadline } = await import(pathToFileURL(process.env.DEADLINE ?? join(here, "deadline.mjs")).href);

let failures = 0, count = 0;
const ok = (cond, what) => {
  count++;
  if (!cond) failures++, console.log("FAIL", what);
};
const b64 = (t) => Buffer.from(t).toString("base64");
/** A checker and a fake world: two devices of one account, sockets with attach lines, a transcript counter. */
function world() {
  const transcript = { n: 0, write() {} };
  const c = new Checker({ deviceAccount: () => "acct", lose: null, transcript });
  let sockets = 0;
  const sock = (device) => ({ id: `s${++sockets}`, device, attachedAt: transcript.n, closed: null });
  const out = (s, m) => (transcript.n++, c.tap(s, "out", m));
  const inn = (s, m) => (transcript.n++, c.tap(s, "in", m));
  return { c, transcript, sock, out, inn };
}
const env = (cseq, id, parents, text) => ({ cseq, id, parents, size: Buffer.byteLength(text) });

// ---- CORR-44-REV-A-1: an acknowledged patch seen later with another cseq or other parents
for (const [what, mutate] of [["cseq", (e) => ({ ...e, cseq: 9 })], ["parents", (e) => ({ ...e, parents: ["00000000009_other"] })], ["none (control)", (e) => e]]) {
  const w = world();
  const s = w.sock("dev1");
  const e = env(1, "0000000000a_cli1", [], "p1");
  w.out(s, { t: "batch", req: 1, doc: "d1", epoch: 1, patches: [e], body: b64("p1"), fgen: { cli1: 0 } });
  w.inn(s, { t: "ack", req: 1, batch: { seq: 1, new: 1, resent: {}, head: { epoch: 1, seq: 1 } } });
  w.c.checkpoint(w.c.key("acct", "d1"), 1, [{ seq: 1, patches: [mutate(e)], body: b64("p1") }]);
  if (what.startsWith("none")) ok(w.c.failures.length === 0, `REV-A-1 control: the same identity again passes (${w.c.failures.map((f) => f.message)})`);
  else ok(w.c.failures.some((f) => f.inv === 3), `REV-A-1: an acknowledged patch checkpointed with another ${what} fails invariant 3`);
}

// ---- CORR-44-REV-A-2: an unknown old-epoch item reaches a watcher attached after the clear; its ack comes later
for (const control of [false, true]) {
  const w = world();
  const a = w.sock("dev1");
  const e = env(1, "0000000000a_cli1", [], "old");
  w.out(a, { t: "batch", req: 1, doc: "d1", epoch: 1, patches: [e], body: b64("old"), fgen: { cli1: 0 } }); // (sent before the clear, answer held)
  const r = env(1, "0000000000b_root", [], "root");
  w.out(a, { t: "clear", req: 2, doc: "d1", expect_head: { epoch: 1, seq: 1 }, root: { patches: [r], body: b64("root") }, fgen: { root: 0 } });
  w.inn(a, { t: "ack", req: 2, batch: { seq: 2, new: 1, resent: {}, head: { epoch: 2, seq: 2 } } });
  const watcher = w.sock("dev2"); // (attached after the clear's ack)
  if (!control) w.inn(watcher, { t: "batches", doc: "d1", epoch: 1, items: [{ seq: 1, patches: [e], body: b64("old") }], more: false });
  else w.inn(watcher, { t: "batches", doc: "d1", epoch: 2, items: [{ seq: 3, patches: [env(1, "0000000000c_cli3", [], "new")], body: b64("new") }], more: false });
  w.inn(a, { t: "ack", req: 1, batch: { seq: 1, new: 1, resent: {}, head: { epoch: 1, seq: 1 } } }); // (the delayed ack)
  if (control) ok(!w.c.failures.some((f) => f.inv === 4), `REV-A-2 control: a current-epoch item on the post-clear watcher passes (${w.c.failures.map((f) => f.message)})`);
  else ok(w.c.failures.some((f) => f.inv === 4), "REV-A-2: an old-epoch item on a watcher attached after the clear fails invariant 4, though a later ack resolves its identity");
}

// ---- CORR-44-REV-A-3: the charge bound is exact enough to see a false refusal on a small-cap document
{
  const cap = 75_000;
  const floor = fixedCharge(8);
  const e = [env(5, "000000000rt_fz4d1e1", ["000000000rs_fz4d1e1"], "x".repeat(100))];
  const charge = batchCharge(e, 100, "fuzzdev-1-4");
  ok(charge > 100 && charge < 2000, `REV-A-3: a 100-byte batch's charge bound is small (${charge})`);
  ok(!explains(floor + 1000, charge, cap), `REV-A-3: a refusal at do_bytes ${floor + 1000} (the ${floor} floor + 1 KB) of a 75 KB cap is NOT explained (the r1 bound of body x 4 + 64 KiB explained it)`);
  ok(explains(cap - 200, charge, cap), "REV-A-3 control: a refusal 200 B under the cap is explained by the same batch");
  ok(explains(0, claimCharge("fz4d1e1", "fuzzdev-1-4", true), 60_000), "REV-A-3: a claim that makes a document is explained by its fixed charge under a 60 KB cap");
  ok(!explains(floor, claimCharge("fz4d1e1", "fuzzdev-1-4", false), cap), "REV-A-3: a claim on an existing document at its floor is not explained under 75 KB");
}

// ---- LIMIT-46-REV-D-1: a step that extends its own deadline before its first await (the purge on the
// existing-session path) keeps the extension; the step is started only after the deadline is reset
{
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const d = stepDeadline(50);
  const settle = (p) => p.then((v) => v, (e) => e.message);
  ok((await settle(d.within(() => (d.extend(1000), sleep(150).then(() => "done")), "s1"))) === "done", "REV-D-1: an extension made before the step's first await holds (the existing-session purge)");
  ok((await settle(d.within(async () => (await sleep(10), d.extend(1000), await sleep(150), "done"), "s2"))) === "done", "REV-D-1: an extension made after an await holds too");
  ok(/^deadline: s3 over 50 ms$/.test(await settle(d.within(() => sleep(150).then(() => "done"), "s3"))), "REV-D-1 control: a step that doesn't extend gets the 50 ms default (reset after the last extension)");
}

console.log(`${count - failures}/${count} passed`);
process.exit(failures ? 1 : 0);
