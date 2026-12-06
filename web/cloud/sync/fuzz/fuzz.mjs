// The sync fuzz harness, phase 1 (plan-sync-fuzz r2): N stub devices on M accounts and K documents
// each, in Miniflare with the test seams, driven by one seeded scheduler; invariants checked
// continuously (checks.mjs) and at quiescence (here).  On the first failure it stops and keeps the
// seed, the transcript and a snapshot.  Run on a granted VM slot, never in the project:
//
//   scripts/with-core.sh -- node web/cloud/sync/fuzz/fuzz.mjs --seed 1 --smoke --out fuzz-out
//   ... --seed 7 --minutes 120 --devices 8 --accounts 2 --docs 3
//
// The result is one of PASS, FAIL (an invariant, with its witness) or INCOMPLETE (a deadline, the step
// or byte cap, a skipped scenario, an interruption): only PASS is a pass (r2 §8).
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { rng } from "./rng.mjs";
import { Transcript } from "./wire.mjs";
import { Checker } from "./checks.mjs";
import { boot, accountId, hashOf } from "./world.mjs";
import { StubDevice, fold, canonical, rootPayload, pid } from "./driver.mjs";
import { batchCharge, claimCharge, explains } from "./charge.mjs";
import { stepDeadline } from "./deadline.mjs";

// ---- arguments
const argv = process.argv.slice(2);
const arg = (name, d) => {
  const i = argv.indexOf("--" + name);
  if (i < 0) return d;
  const v = argv[i + 1];
  return v === undefined || v.startsWith("--") ? true : v;
};
const smoke = arg("smoke", false) === true;
const seed = Number(arg("seed", 1));
const nDevices = Number(arg("devices", smoke ? 4 : 8));
const nAccounts = Number(arg("accounts", 2));
const nDocs = Number(arg("docs", smoke ? 2 : 3));
const maxSteps = Number(arg("max-steps", smoke ? 300 : 1_000_000));
const minutes = Number(arg("minutes", smoke ? 1.5 : 120));
const every = Number(arg("quiesce-every", 60));
const outRoot = String(arg("out", "/tmp/sagebrush-fuzz"));
const ACTION_MS = 10_000, QUIESCE_MS = 60_000;
const BYTES_CAP = Number(arg("max-bytes", 2 * 2 ** 30)); // (2 GiB: not 2 << 30, which is negative in 32 bits)

const run = `fuzz-s${seed}-${new Date().toISOString().replace(/[:.]/g, "")}`;
const out = join(outRoot, run);
mkdirSync(out, { recursive: true });
const transcript = new Transcript(join(out, "transcript.jsonl.gz"));
const started = Date.now();
const deadline = started + minutes * 60_000;
const sh = (cmd, args) => {
  try {
    return execFileSync(cmd, args, { encoding: "utf8" }).trim();
  } catch {
    return null;
  }
};
const manifest = {
  run, seed, smoke, nDevices, nAccounts, nDocs, maxSteps, minutes,
  command: process.argv.join(" "),
  // (under with-core.sh the working tree is core's at core.lock, the cloud commit overlaid: both are recorded)
  core: sh("git", ["rev-parse", "HEAD"]),
  cloud: process.env.FUZZ_CLOUD_SHA ?? null,
  node: process.version,
  bun: sh("bun", ["--version"]),
  load: sh("cat", ["/proc/loadavg"]),
  started: new Date(started).toISOString(),
};
writeFileSync(join(out, "manifest.json"), JSON.stringify(manifest, null, 2));
const heartbeat = setInterval(() => writeFileSync(join(out, "heartbeat"), JSON.stringify({ at: new Date().toISOString(), step: checker?.step ?? 0, load: sh("cat", ["/proc/loadavg"]) })), 60_000);

// ---- the world
const R = rng(seed);
const accounts = Array.from({ length: nAccounts }, (_, i) => accountId(seed, i));
const hex12 = (s) => createHash("sha256").update(s).digest("hex").slice(0, 12);
const docsOf = new Map(accounts.map((a, ai) => [a, Array.from({ length: nDocs }, (_, j) => [hex12(`fuzz-doc\n${seed}\n${ai}\n${j}`), j % 2 ? "board" : "notebook"])]));
// (one document of the first account loses its answers after commit: SYNC_TEST_LOSE)
const lose = docsOf.get(accounts[0])[nDocs - 1][0];
const devices = [];
const deviceAccount = (name) => devices.find((d) => d.id === name)?.account ?? auditors.get(name);
const checker = new Checker({ deviceAccount, lose, transcript });
const auditors = new Map(); // auditor device name -> account
const world = await boot({ accounts, lose, transcript, taps: [checker.tap] });

let result = null;
const finish = async (status, why, extra = {}) => {
  if (result) return;
  result = { status, why, step: checker.step, seconds: Math.round((Date.now() - started) / 1000), failures: checker.failures.map((f) => ({ inv: f.inv, what: f.message, ctx: f.ctx })), refusals: checker.refusals.length, ...extra };
  transcript.write({ result });
  writeFileSync(join(out, "tail.jsonl"), transcript.tail.join("\n") + "\n");
};

/** A promise with a deadline: its value, or throws "deadline". */
const within = (p, ms, what) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(`deadline: ${what} over ${ms} ms`)), ms))]);
/**
 * A step's deadline: ACTION_MS, or PURGE_MS once the step turns out to be a purge (since #43 an account's deletion is
 * paged, run by its documents' alarms, and the purge waits for it): deadline.mjs.
 */
const PURGE_MS = 6 * ACTION_MS;
const stepClock = stepDeadline(ACTION_MS);

for (const a of accounts) {
  const s = await world.signIn(a);
  const e = await world.post(s, "/api/sync/v1/enable", {});
  if (e.status !== 200) throw new Error(`enable ${a}: ${e.status} ${JSON.stringify(e.body)}`);
  checker.generation.set(a, e.body.generation);
}
const newDevice = (account) => {
  const i = devices.length;
  const d = new StubDevice({ world, account, idx: i, name: `fuzzdev-${seed}-${i}`, rng: R.fork(`dev${i}`), transcript, docs: docsOf.get(account) });
  devices.push(d);
  return d;
};
for (let i = 0; i < nDevices; i++) newDevice(accounts[i % nAccounts]);

// ---- refusals must be justified by the cap they name (r3 §5): checked after the step that saw them
const CAP_OWN = 128 << 20; // (the per-document cap of an own document, design §8; testSetCaps overrides it per doc)
const capOverride = new Map(); // ledger key -> do_bytes cap set by testSetCaps
const toJustify = [];
checker.justify = (rec, m, detail, part) => toJustify.push({ rec, m, detail, part });
async function justifyAll() {
  while (toJustify.length) {
    const { rec, m, detail, part } = toJustify.shift();
    const owner = deviceAccount(rec.device);
    const k = checker.key(owner, m.doc);
    if (rec.code === "limit" && rec.limit === "doc_bytes") {
      const cap = capOverride.get(k) ?? CAP_OWN;
      if (detail?.max !== cap) checker.fail(6, `doc_bytes refusal names a cap of ${detail?.max}, the document's cap is ${cap}`, rec);
      if (rec.t === "clear") {
        // (since #42 a clear's root is admitted over the caps: retired rows still count until deleted, sync-docs)
        checker.fail(6, "a clear refused with doc_bytes: a clear's root is admitted over the caps", rec);
        continue;
      }
      const rc = await world.seam(world.doc(owner, m.doc), "testRecount");
      const doBytes = rc && !rc.absent ? rc.do_bytes : 0;
      // (r3 §5, CORR-44-REV-A-3: the request's upper-bound admission charge, from r9 §5.7's tables (charge.mjs), against
      // do_bytes now, which is never below its value at the refusal: the alarm is held between quiescences, so nothing
      // is deleted meanwhile, and commits only add. The only slack is a clients row per client the document knew)
      const charge = rec.t === "batch" ? batchCharge(part.fresh, part.freshBytes, rec.device) : claimCharge(m.client, rec.device, !rc || rc.absent);
      if (!explains(doBytes, charge, cap)) checker.fail(6, `doc_bytes refusal at do_bytes ${doBytes} + charge ${charge} <= cap ${cap}: unjustified`, { ...rec, rc, charge });
      else for (const e of part.fresh) checker.justified.add(e.id);
    } else if (rec.code === "limit" && rec.limit === "retired_epochs") {
      const r = await world.seam(world.doc(owner, m.doc), "testRetired");
      if (!r || r.absent || (r.retired?.length ?? 0) < 4) checker.fail(6, `retired_epochs refusal with ${r?.retired?.length ?? "no"} retired epochs`, { ...rec, retired: r });
      else for (const e of part.fresh) checker.justified.add(e.id);
    } else {
      // (unused_claims, epoch_clients and storage_full: the stub uses its claims, a few clients an epoch and far less than
      // its quota, so nothing explains them)
      checker.fail(6, `${rec.code} ${rec.limit ?? ""} refusal: no cap of this run explains it`, rec);
    }
  }
}

/** Hold (or release) every document's alarm: deletion and reports run only when quiescence drives them (r3 §5). */
async function holdAlarms(on) {
  for (const account of accounts)
    for (const doc of [...docsOf.get(account).map(([d]) => d), ...(scenarioDocs.get(account) ?? [])]) await world.seam(world.doc(account, doc), "testHoldAlarm", { on });
}

// (one document runs at a small cap, so justified doc_bytes refusals happen: 75 KB, about 12 KB of history over the
// ~62.5 KB fixed floor of 8 fence rows, sync-docs; the cap lives in the instance's memory, so it is applied again after a testAbort)
const capped = nDocs > 1 ? [accounts[0], docsOf.get(accounts[0])[1][0]] : null;
async function applyCaps() {
  if (!capped) return;
  const r = await world.seam(world.doc(capped[0], capped[1]), "testSetCaps", { do_bytes: 75_000, total: 2 ** 30 });
  if (!r?.absent) capOverride.set(checker.key(capped[0], capped[1]), 75_000);
}

// ---- the auditor: one socket per account that only reads, for checkpoints and invariant 1
const audit = new Map();
async function auditor(account) {
  let a = audit.get(account);
  if (a && a.closed === null) return a;
  const name = `fuzzaudit-${seed}-${accounts.indexOf(account)}`;
  auditors.set(name, account);
  const s = await world.signIn(account);
  a = await world.socket(s, { device: name });
  a.send({ t: "hello", v: 3, device: name, name: "audit", index_after: 0 });
  await a.next((m) => m.t === "welcome" || m.t === "error");
  audit.set(account, a);
  return a;
}
/** A checkpoint: the raw records of the document's current epoch, up to `upto` (its head if absent). */
async function checkpoint(account, doc, upto, atEpoch) {
  const a = await auditor(account);
  const k = checker.key(account, doc);
  let epoch = atEpoch ?? checker.doc(k).epoch;
  for (let tries = 0; tries < 5; tries++) {
    const items = [];
    let after = 0, more = true, ok = true;
    for (let page = 0; more && page < 500; page++) {
      const r = await a.ask({ t: "pull", doc, epoch, after, ...(upto ? { upto } : {}) });
      if (r?.t === "error" && r.code === "epoch") {
        epoch = r.detail.epoch;
        checker.doc(k).epoch = Math.max(checker.doc(k).epoch, epoch);
        ok = false;
        break;
      }
      if (r?.t === "error" && r.code === "unknown_doc") return { epoch, items: [], absent: true };
      if (r?.t !== "batches") throw new Error(`checkpoint pull: ${JSON.stringify(r)?.slice(0, 200)}`);
      items.push(...r.items);
      for (const it of r.items) if (it.seq > after) after = it.seq;
      more = r.more;
    }
    if (ok) return { epoch, items, ids: checker.checkpoint(k, epoch, items) };
  }
  throw new Error("checkpoint: the epoch kept moving");
}
const historyOf = (items) => {
  const m = new Map();
  for (const it of items) {
    const b = Buffer.from(it.body, "base64");
    let at = 0;
    for (const e of it.patches) m.set(e.id, b.subarray(at, (at += e.size)).toString());
  }
  return m;
};

// ---- the clear's reference (r2 §4): the prefix up to expect_head, checked before the clear is sent; after its
// ack, the root must be that prefix's fold, by digest
const enc = new TextEncoder();
const sha256 = (b) => createHash("sha256").update(b).digest("hex"); // (full digests, as the ledger keeps them)
async function clearWithReference(dev, doc) {
  const k = checker.key(dev.account, doc);
  let expected = null, ref = null;
  await dev.clear(doc, {
    onPrefix: async (p) => {
      ref = p;
      const cp = await checkpoint(dev.account, doc, p.upto, p.epoch);
      if (cp.epoch !== p.epoch) return false; // (the epoch moved meanwhile: the device's clear would be refused anyway)
      // invariant 2 for the epoch being retired: every identity acknowledged in it up to its head is in the prefix
      for (const [id, x] of checker.doc(k).ids) if (x.epoch === p.epoch && x.seq <= p.upto && !cp.ids.has(id)) checker.fail(2, `${id}, acknowledged at ${x.epoch}/${x.seq}, is not in the prefix the clear keeps`, { doc: k });
      expected = sha256(enc.encode(rootPayload(historyOf(cp.items))));
      return true;
    },
  });
  const c = checker.doc(k).clears.at(-1);
  if (ref && expected && c && c.from === ref.epoch && c.headAtClear === ref.upto && c.rootDigest !== expected) checker.fail(2, `the clear's root of ${doc} (${c.rootDigest.slice(0, 8)}) is not the fold of its prefix (${expected.slice(0, 8)})`, { doc: k });
}

/** Drive a document's deletion steps until no retired epoch is left (#42's seams; nothing without them). */
async function retireAll(account, doc) {
  const dd = world.doc(account, doc);
  for (let i = 0; i < 100; i++) {
    const r = await world.seam(dd, "testRetired");
    // (steps driven by the seam leave the document's report pending without arming its alarm, as the alarm's own steps
    // would: arm it, so the account hears the new total; not a server path, a seam's)
    if (!r || r.absent || !r.retired?.length) return void (i > 0 && (await world.seam(dd, "testArmAlarm")));
    await world.seam(dd, "testRetireSteps", { steps: 50 });
    // (invariant 5 after every deletion step, not only at its end)
    const rc = await world.seam(dd, "testRecount");
    if (rc && !rc.absent && !rc.counting && rc.do_bytes !== rc.recount) return checker.fail(5, `${doc}: do_bytes ${rc.do_bytes} != recount ${rc.recount} during its deletion`, { rc });
  }
  checker.fail(5.5, `${doc}: its retired epochs were not deleted in 100 rounds of steps`);
}

// ---- quiescence: everything settles, then invariants 1, 2 and 5
async function quiescence(label) {
  checker.step++;
  transcript.write({ quiescence: label });
  // (first the alarms run and every retired epoch is deleted, so a document full only of retired rows takes edits again)
  await holdAlarms(false);
  for (const account of accounts) for (const doc of [...docsOf.get(account).map(([d]) => d), ...(scenarioDocs.get(account) ?? [])]) await retireAll(account, doc);
  // (every device's outbox first, then every device's pulls: one device's flush after another's pull would leave it behind)
  for (let pass = 0; pass < 3; pass++) {
    for (const d of devices) if (!d.detached) await within(d.quiesce(), QUIESCE_MS, `device ${d.id} quiescence`);
    if (devices.every((d) => d.detached || [...d.store.values()].every((st) => !st.outbox.length))) break;
  }
  for (const d of devices) if (!d.detached) for (const doc of d.store.keys()) await within(d.pull(doc, { wait: true }), ACTION_MS, `pull ${d.id}`);
  // (no request left unanswered on an open socket past its deadline: a fire-and-forget send is drained too)
  for (const [key, p] of checker.pending) if (p.sock?.closed === null && Date.now() - p.t > 3 * ACTION_MS) checker.fail(5.5, `progress: ${p.m.t} sent at line ${p.at} on ${p.sock.id} has had no answer for ${Math.round((Date.now() - p.t) / 1000)} s`, { key });
  // (the alarms run now: deletion is driven below and the documents' reports reach their accounts; held again after)
  await holdAlarms(false);
  // (refusals seen while settling are judged first: an unjustified one is the finding, not the patches it left unsent)
  await justifyAll();
  if (checker.failures.length) return;
  for (const d of devices) if (!d.detached) for (const [doc, st] of d.store) if (st.outbox.length) checker.fail(5.5, `progress: ${d.id} still has ${st.outbox.length} patches of ${doc} unsent after quiescence`);
  for (const account of accounts) {
    let total = 0;
    for (const [doc] of docsOf.get(account)) {
      const k = checker.key(account, doc);
      // (a fixed head: the account's record of it, so the checkpoint's extent can't move while it pages)
      const head = Number((await world.seam(world.acct(account), "inspect", { doc }))?.doc?.head_seq) || undefined;
      const cp = await checkpoint(account, doc, head);
      // a deleted generation's identities never come back (r3 §4: resurrection)
      for (let g = 1; g < checker.gen(account); g++) {
        const old = checker.docs.get(checker.key(account, doc, g));
        if (old) for (const id of cp.ids ?? []) if (old.ids.has(id)) checker.fail(4, `${id} of the deleted generation ${g} is back in generation ${checker.gen(account)}`, { doc: k });
      }
      // invariant 2: every identity accepted in the current epoch is in its history
      const led = checker.doc(k);
      for (const [id, x] of led.ids) if (x.epoch === cp.epoch && !cp.ids?.has(id)) checker.fail(2, `${id}, acknowledged at ${x.epoch}/${x.seq} (${x.src}), is not in the history`, { doc: k });
      // invariant 4: anything seen live that no ack or checkpoint accounts for (a mislabelled retired body)
      for (const [id, u] of checker.unverifiedLeft(k)) checker.fail(4, `${id} arrived on ${u.sock} as ${u.epoch}/${u.seq}, and no ack or checkpoint has it`, { doc: k });
      // invariant 1: every device's value is the fold of the server's history
      const server = canonical(fold(historyOf(cp.items)));
      for (const d of devices) if (!d.detached && d.account === account && d.store.get(doc).epoch === cp.epoch) {
        const v = d.value(doc);
        if (v !== server) {
          const mine = new Map(JSON.parse(v)), theirs = new Map(JSON.parse(server));
          const onlyDevice = [...mine.keys()].filter((x) => !theirs.has(x)), onlyServer = [...theirs.keys()].filter((x) => !mine.has(x));
          const differ = [...mine.keys()].filter((x) => theirs.has(x) && theirs.get(x) !== mine.get(x));
          checker.fail(1, `${d.id}'s value of ${doc} differs from the server's (${sha256(v).slice(0, 8)} vs ${sha256(server).slice(0, 8)})`, { doc: k, epoch: cp.epoch, deviceEpoch: d.store.get(doc).epoch, lastSeq: d.store.get(doc).lastSeq, onlyDevice: onlyDevice.slice(0, 6), onlyServer: onlyServer.slice(0, 6), differ: differ.slice(0, 6), nDevice: mine.size, nServer: theirs.size });
        }
      } else if (!d.detached && d.account === account) checker.fail(1, `${d.id} is still in epoch ${d.store.get(doc).epoch} of ${doc}, the server in ${cp.epoch}`, { doc: k });
      // invariant 5: the document's bytes, recounted, after its retired epochs are deleted (driven, r3 §5)
      await retireAll(account, doc);
      let rc = await world.seam(world.doc(account, doc), "testRecount");
      for (let w = 0; rc && !rc.absent && rc.counting && w < 50; w++) await new Promise((r) => setTimeout(r, 200)), (rc = await world.seam(world.doc(account, doc), "testRecount"));
      if (rc && !rc.absent && !cp.absent) {
        if (rc.do_bytes !== rc.recount) checker.fail(5, `${doc}: do_bytes ${rc.do_bytes} != recount ${rc.recount}`, { doc: k, rc });
        total += rc.total;
      }
    }
    for (const doc of scenarioDocs.get(account) ?? []) {
      await retireAll(account, doc);
      let rc = await world.seam(world.doc(account, doc), "testRecount");
      for (let w = 0; rc && !rc.absent && rc.counting && w < 50; w++) await new Promise((r) => setTimeout(r, 200)), (rc = await world.seam(world.doc(account, doc), "testRecount"));
      if (rc && !rc.absent) {
        if (rc.do_bytes !== rc.recount) checker.fail(5, `${doc} (a scenario's): do_bytes ${rc.do_bytes} != recount ${rc.recount}`, { rc });
        total += rc.total;
      }
    }
    // (holds drain as their answers settle: lost answers and dropped sockets release by the pin alarm, SYNC_TEST_PIN_MS)
    // (and a document's total reaches its account by the document's report, after its deletion steps: both settle)
    let b = await world.seam(world.acct(account), "budget");
    for (let w = 0; b && !b.absent && (b.holds !== 0 || b.documents !== total) && w < 60; w++) await new Promise((r) => setTimeout(r, 250)), (b = await world.seam(world.acct(account), "budget"));
    if (b && !b.absent) {
      if (b.holds !== 0) checker.fail(5, `account ${account.slice(0, 8)}: ${b.holds} holds at quiescence`, { budget: b });
      if (b.documents !== total) {
        // (which documents disagree: each one's total against the account's row for it)
        const per = [];
        for (const doc of [...docsOf.get(account).map(([d]) => d), ...(scenarioDocs.get(account) ?? [])]) {
          const rc = await world.seam(world.doc(account, doc), "testRecount");
          const row = await world.seam(world.acct(account), "inspect", { doc });
          per.push({ doc, total: rc?.total ?? null, acct: row?.doc?.bytes ?? null });
        }
        checker.fail(5, `account ${account.slice(0, 8)}: documents ${b.documents} != the documents' totals ${total}`, { budget: b, per });
      }
    }
  }
  await holdAlarms(true);
  // the probe (r3 §5): one valid edit per device and document must be ACCEPTED, with its identity in the ledger; only a
  // refusal its cap explains excuses it (the capped document at its cap), and an empty outbox proves nothing
  // (CORR-44-REV-A-3)
  for (const d of devices) if (!d.detached) for (const [doc] of d.store) {
    d.edit(doc, R.fork(`probe${checker.step}`));
    const probe = d.store.get(doc).outbox.at(-1).id;
    await within(d.quiesce(), QUIESCE_MS, `probe ${d.id}`);
    await justifyAll();
    const k = checker.key(d.account, doc);
    if (!checker.doc(k).ids.has(probe) && !checker.justified.has(probe)) checker.fail(5.5, `progress: ${d.id}'s probe ${probe} of ${doc} was not accepted, and no cap explains a refusal of it`, { doc: k });
  }
}

// ---- scripted scenarios (r3 §6): short deterministic prefixes, each a positive control on an unmutated server
const skipped = [];
const scenarioDocs = new Map(); // account -> documents a scenario made (in the account's totals, invariant 5)
/** M1: an accepted P1, a fence, then P1 (a resend) + a fresh P2 under the old fgen: refused whole with `fenced`;
 * P1 stays exactly as it was, P2 is nowhere (a reviewer's CORR-FUZZ-R2-REV-A-1 witness; B7 commits P2 and must fail). */
async function scenarioM1() {
  const account = accounts[0];
  const [doc] = docsOf.get(account)[0];
  const k = checker.key(account, doc);
  const A = newDevice(account);
  transcript.write({ scenario: "M1", device: A.id, doc });
  if (!(await A.connect())) return checker.fail("M1", "the scenario's device couldn't connect");
  const d = A.store.get(doc);
  A.edit(doc, R.fork("m1"));
  const p1 = { ...d.outbox[0] };
  await A.flush(doc);
  if (d.outbox.length || !checker.doc(k).ids.has(p1.id)) return checker.fail("M1", `P1 ${p1.id} wasn't accepted`);
  const old = d.fgen;
  const f = await A.sock.ask({ t: "doc_fence", doc, epoch: d.epoch, clients: [{ client: d.client, target: old + 2 }] });
  const fc = f?.fence?.clients?.[0];
  if (f?.t !== "ack" || fc?.fgen !== old + 2) return checker.fail("M1", `the fence wasn't acknowledged at fgen ${old + 2}: ${JSON.stringify(f)?.slice(0, 200)}`);
  const p2 = { cseq: 2, id: pid(++d.t, d.client), parents: [p1.id], payload: JSON.stringify({ op: "m1", n: d.t }) };
  const bodies = [p1, p2].map((p) => Buffer.from(p.payload));
  checker.expect("batch", "fenced", doc);
  const r = await A.sock.ask({ t: "batch", doc, epoch: d.epoch, patches: [p1, p2].map((p, i) => ({ cseq: p.cseq, id: p.id, parents: p.parents, size: bodies[i].length })), body: Buffer.concat(bodies).toString("base64"), fgen: { [d.client]: old } });
  if (r?.t !== "error" || r.code !== "fenced") checker.fail("M1", `the batch under the old fgen was answered ${JSON.stringify(r)?.slice(0, 200)}, not fenced`);
  const cp = await checkpoint(account, doc);
  if (!cp.ids?.has(p1.id)) checker.fail("M1", `P1 ${p1.id} is gone after the refused batch`);
  if (cp.ids?.has(p2.id)) checker.fail("M1", `P2 ${p2.id} of the refused batch is in the history`);
  // (the device carries on under its new fgen, its next cseq the fence's)
  d.fgen = fc.fgen;
  d.cseq = fc.next_cseq ?? 2;
  d.lastId = p1.id;
  transcript.write({ scenario: "M1", done: checker.failures.length === 0 });
}
/** E1: a batch of the old epoch after a clear must be refused `epoch`, and change nothing (B2 accepts it). */
async function scenarioE1() {
  const account = accounts[0];
  const doc = hex12(`fuzz-e1\n${seed}`);
  scenarioDocs.set(account, [...(scenarioDocs.get(account) ?? []), doc]);
  const A = newDevice(account);
  A.store.clear();
  A.detached = true;
  transcript.write({ scenario: "E1", doc });
  if (!(await A.connect())) return checker.fail("E1", "the scenario's device couldn't connect");
  const s = A.sock;
  const b64 = (t) => Buffer.from(t).toString("base64");
  const c = `e1a${seed}`, cr = `e1r${seed}`;
  const cl = await s.ask({ t: "doc_claim", doc, epoch: 1, client: c });
  const p0 = pid(100, c);
  const a0 = await s.ask({ t: "batch", doc, epoch: 1, kind: "notebook", patches: [{ cseq: 1, id: p0, parents: [], size: 4 }], body: b64("seed"), fgen: { [c]: cl?.claim?.fgen ?? 0 } });
  if (a0?.t !== "ack") return checker.fail("E1", `the seed batch: ${JSON.stringify(a0)?.slice(0, 200)}`);
  const rc = (await s.ask({ t: "doc_claim", doc, epoch: 1, client: cr }))?.claim;
  const cw = await s.ask({ t: "clear", doc, expect_head: { epoch: 1, seq: a0.batch.seq }, root: { patches: [{ cseq: rc?.next_cseq ?? 1, id: pid(110, cr), parents: [], size: 4 }], body: b64("root") }, fgen: { [cr]: rc?.fgen ?? 0 } });
  if (cw?.t !== "ack") return checker.fail("E1", `the clear: ${JSON.stringify(cw)?.slice(0, 200)}`);
  // (the stale batch's client is claimed in the NEW epoch, so a server without its epoch check (B2) would take it,
  // and the old-epoch acceptance checker is what fires, not an unknown client)
  const c2 = `e1b${seed}`;
  const cl2 = await s.ask({ t: "doc_claim", doc, epoch: 2, client: c2 });
  if (cl2?.t !== "ack") return checker.fail("E1", `the new epoch's claim: ${JSON.stringify(cl2)?.slice(0, 200)}`);
  const a1 = await s.ask({ t: "batch", doc, epoch: 1, patches: [{ cseq: cl2.claim.next_cseq ?? 1, id: pid(120, c2), parents: [], size: 5 }], body: b64("stale"), fgen: { [c2]: cl2.claim.fgen ?? 0 } });
  if (!(a1?.t === "error" && a1.code === "epoch")) checker.fail(4, `E1: a batch of epoch 1 after its clear was answered ${JSON.stringify(a1)?.slice(0, 200)}, not epoch`, { doc });
  A.disconnect();
  transcript.write({ scenario: "E1", done: checker.failures.length === 0 });
}

/**
 * S1, #42's m22 shape (r3 §6), on a document of its own: a document socket's batch committed in epoch 1 with its
 * answer held (`after:` gate) and the alarm held (so the retired row is still stored), a clear, a watcher attached
 * after the clear's ack, then the gate opened: no retired body may reach the watcher, by identity (B4 relabels it
 * into the current epoch).  The positive control: a current-epoch batch reaches the watcher at once.
 * It needs #42's seams (testRetired, testHoldAlarm): without them it is SKIPPED, so the run is no PASS.
 */
async function scenarioS1() {
  const account = accounts[0];
  const doc = hex12(`fuzz-s1\n${seed}`);
  scenarioDocs.set(account, [...(scenarioDocs.get(account) ?? []), doc]);
  const dd = world.doc(account, doc);
  const A = newDevice(account), B = newDevice(account);
  // (scenario devices: no documents of the random steps, so out of the steps and of convergence)
  A.store.clear(), B.store.clear();
  A.detached = B.detached = true;
  transcript.write({ scenario: "S1", doc });
  if (!(await A.connect()) || !(await B.connect())) return checker.fail("S1", "the scenario's devices couldn't connect");
  const s = A.sock;
  const body = (t) => Buffer.from(t).toString("base64");
  const claim = async (client, epoch) => (await s.ask({ t: "doc_claim", doc, epoch, client }))?.claim;
  const send = (sock, epoch, client, cseq, id, parents, text, fgen = 0, kind) => sock.ask({ t: "batch", doc, epoch, ...(kind ? { kind } : {}), patches: [{ cseq, id, parents, size: Buffer.byteLength(text) }], body: body(text), fgen: { [client]: fgen } });
  const c0 = `s1a${seed}`, c1 = `s1b${seed}`, cr = `s1r${seed}`;
  if (!(await claim(c0, 1))) return checker.fail("S1", "claim c0");
  const p0 = pid(100, c0);
  const a0 = await send(s, 1, c0, 1, p0, [], "seed", 0, "board");
  if (a0?.t !== "ack") return checker.fail("S1", `the seed batch: ${JSON.stringify(a0)?.slice(0, 200)}`);
  const probe = await world.seam(dd, "testRetired");
  if (probe?.absent) {
    for (const x of [A, B]) x.disconnect();
    return void skipped.push("S1: this server has no testRetired/testHoldAlarm (#42's seams)");
  }
  const t1 = await s.ask({ t: "ticket", doc });
  const d1 = await world.socket(A.session, { device: A.id, doc, path: world.docPath(account, doc, t1.ticket) });
  if (!(await claim(c1, 1))) return checker.fail("S1", "claim c1");
  const held = pid(110, c1);
  await dd.hold({ name: `after:${held}` });
  transcript.write({ scenario: "S1", gate: `after:${held}`, held: true });
  const pending = send(d1, 1, c1, 1, held, [], "OLD-PRIVATE");
  let committed = false;
  for (let w = 0; w < 50 && !committed; w++) committed = (await dd.testRetired())?.rows?.["1"]?.batches === 2, committed || (await new Promise((r) => setTimeout(r, 100)));
  if (!committed) return checker.fail("S1", "the held batch never committed");
  await dd.testHoldAlarm({ on: true });
  const rc = await claim(cr, 1);
  const root = pid(120, cr);
  const cw = await s.ask({ t: "clear", doc, expect_head: { epoch: 1, seq: 2 }, root: { patches: [{ cseq: rc?.next_cseq ?? 1, id: root, parents: [], size: 4 }], body: body("root") }, fgen: { [cr]: rc?.fgen ?? 0 } });
  if (cw?.t !== "ack" || cw.batch?.head?.epoch !== 2) return checker.fail("S1", `the clear: ${JSON.stringify(cw)?.slice(0, 200)}`);
  const t2 = await B.sock.ask({ t: "ticket", doc });
  const w = await world.socket(B.session, { device: B.id, doc, path: world.docPath(account, doc, t2.ticket) });
  const heard = w.next((m) => m.t === "batches" && m.items?.length, 1500);
  await dd.open({ name: `after:${held}` });
  transcript.write({ scenario: "S1", gate: `after:${held}`, held: false });
  const ack = await pending;
  const got = await heard;
  const kept = await dd.testRetired();
  // (the baseline: the retired row must still be stored when the answer comes, or a broken server could pass)
  if (kept?.rows?.["1"]?.batches !== 2) checker.fail("S1", `the retired row was gone before the answer: ${JSON.stringify(kept?.rows)}`);
  if (ack?.t !== "ack") checker.fail("S1", `the held answer: ${JSON.stringify(ack)?.slice(0, 200)}`);
  if (got) checker.fail(4, `S1: a body reached the watcher attached after the clear: ${JSON.stringify(got).slice(0, 200)}`, { doc });
  await dd.testHoldAlarm({ on: false });
  // (the positive control: a current-epoch batch reaches the watcher at once)
  const live = w.next((m) => m.t === "batches" && m.epoch === 2 && m.items?.length, 3000);
  const now = await send(d1, 2, cr, (rc?.next_cseq ?? 1) + 1, pid(130, cr), [root], "NEW", rc?.fgen ?? 0);
  const lv = await live;
  if (now?.t !== "ack" || !lv || lv.items[0].seq !== now.batch.seq) checker.fail("S1", `the positive control: ack ${JSON.stringify(now)?.slice(0, 120)}, heard ${JSON.stringify(lv)?.slice(0, 120)}`);
  for (const x of [d1, w]) x.close();
  for (const x of [A, B]) x.disconnect();
  transcript.write({ scenario: "S1", done: checker.failures.length === 0 });
}

// ---- the actions, by weight
const WEIGHTS = { edit: 40, flush: 20, pull: 8, watch: 3, offline: 3, reconnect: 7, midbatch: 2, restart: 2, clear: 1, abortDoc: 1, crashAcct: 0.5, fresh: 0.5, fence: 2, purge: smoke ? 0.4 : 0.05 };

/**
 * A fence (r3 §5): the device's batch held at its document's `before:` gate, the device fences its own client
 * (fgen + 1) meanwhile, then the gate opens: the held batch, under the old fgen, must be refused whole with
 * `fenced` (expected here only). The device then carries on under the new fgen, its outbox resent.
 */
async function fenceAction(dev, doc) {
  const d = dev.store.get(doc);
  if (!dev.online || Date.now() < dev.waitUntil) return;
  // (a claimed client with something to send: flush one batch first if need be, then make the edit to hold)
  if (!d.claimed) {
    dev.edit(doc, dev.rng);
    await dev.flush(doc);
  }
  if (!d.claimed) return;
  if (!d.outbox.length) dev.edit(doc, dev.rng);
  const k = checker.key(dev.account, doc);
  const dd = world.doc(dev.account, doc);
  const m = dev.batchOf(doc, d);
  const gate = `before:${m.patches[0].id}`;
  await dd.hold({ name: gate });
  transcript.write({ gate, held: true, device: dev.id });
  const pending = dev.sock.ask(m);
  await new Promise((r) => setTimeout(r, 100));
  const f = await dev.sock.ask({ t: "doc_fence", doc, epoch: d.epoch, clients: [{ client: d.client, target: d.fgen + 1 }] });
  const fc = f?.fence?.clients?.[0];
  if (f?.t !== "ack" || !fc) {
    await dd.open({ name: gate });
    await pending;
    if (f?.t === "error" && ["rate", "busy", "stale_epoch", "epoch"].includes(f.code)) return;
    return checker.fail(6, `a fence of ${d.client} was answered ${JSON.stringify(f)?.slice(0, 200)}`, { doc: k });
  }
  checker.expect("batch", "fenced", doc);
  await dd.open({ name: gate });
  transcript.write({ gate, held: false, device: dev.id });
  const r = await pending;
  checker.expected.delete(`batch:fenced:${doc}`); // (an expectation not used is not left to excuse a later refusal)
  // (a batch with a fresh patch is refused whole; one of resends only, all already accepted, keeps their seqs: an ack
  // with new 0, which the ledger checks like any other, a reviewer r1)
  const okFenced = r?.t === "error" && r.code === "fenced";
  const okResent = r?.t === "ack" && r.batch?.new === 0;
  // (refused before it reached the document, by the account's rate or a busy object: the fence was not tested)
  if (r?.t === "error" && (r.code === "rate" || r.code === "busy")) return void (d.fgen = fc.fgen);
  if (r && !okFenced && !okResent) checker.fail(5.5, `a batch held across its client's fence was answered ${JSON.stringify(r)?.slice(0, 200)}: neither fenced nor a pure resend`, { doc: k });
  d.fgen = fc.fgen;
}

/**
 * Delete my synced data (r3 §4), on the last account: the ledger of generation g is retired once the deletion is
 * confirmed (enable answers g+1); a hello bound to g must then be refused; the account's devices detach (their
 * copies stay, out of convergence, never sent again) and rebind to g+1 with empty stores.
 */
let purged = 0;
async function purgeAction() {
  if (purged || nAccounts < 2) return;
  purged++;
  const account = accounts[nAccounts - 1];
  const g = checker.gen(account);
  const mine = devices.filter((d) => d.account === account && !d.detached);
  const s = mine[0]?.session ?? (await world.signIn(account));
  for (const d of mine) d.disconnect();
  // (the deletion is paged and run by each document's alarm (#43): this account's alarms are released for it and
  // held again after, on every path.  Nothing arms them here: the account asks again and each purge() re-arms its
  // document's alarm, production's own safety net, which the fuzz so exercises; sync-docs' N1)
  stepClock.extend(PURGE_MS);
  const t0 = Date.now();
  const theirs = [...docsOf.get(account).map(([d]) => d), ...(scenarioDocs.get(account) ?? [])];
  let next = null;
  try {
    for (const doc of theirs) await world.seam(world.doc(account, doc), "testHoldAlarm", { on: false });
    const r = await world.post(s, "/api/sync/v1/delete", { confirm: "delete", generation: g });
    transcript.write({ purge: account, generation: g, status: r.status, answer: r.body });
    if (r.status !== 202) return checker.fail(6, `delete of generation ${g} answered ${r.status} ${JSON.stringify(r.body)?.slice(0, 200)}`);
    for (let w = 0; w < 120 && !next; w++) {
      const e = await world.post(s, "/api/sync/v1/enable", {});
      if (e.status === 200 && e.body?.generation > g) next = e.body.generation;
      else await new Promise((res) => setTimeout(res, 250));
    }
  } finally {
    for (const doc of theirs) await world.seam(world.doc(account, doc), "testHoldAlarm", { on: true });
  }
  // (how long the paged deletion took, delete to new generation: the headroom PURGE_MS gives is read from this)
  transcript.write({ purged: account, generation: next, ms: Date.now() - t0 });
  if (!next) return checker.fail(5.5, `the deletion of generation ${g} never finished (enable never answered a new generation in 30 s)`);
  checker.retireGeneration(account, next);
  // (a device still bound to g: its hello must be refused, conflict / generation, and nothing sent on that socket)
  const old = await world.socket(s, { device: `fuzzold-${seed}` });
  auditors.set(`fuzzold-${seed}`, account);
  old.send({ t: "hello", v: 3, device: `fuzzold-${seed}`, name: "old", index_after: 0, account: hashOf(account), generation: g });
  const h = await old.next((m) => m.t === "welcome" || m.t === "error");
  if (!(h?.t === "error" && h.code === "conflict")) checker.fail(4, `a hello bound to the deleted generation ${g} was answered ${JSON.stringify(h)?.slice(0, 200)}, not conflict`);
  // (and a batch sent on that socket anyway gets no ack: nothing of generation g is written)
  const [doc0] = docsOf.get(account)[0];
  checker.expect("batch", "invalid", doc0); // ("say hello first": the refused hello bound nothing, so the batch is refused)
  const ob = await old.ask({ t: "batch", doc: doc0, epoch: 1, kind: "notebook", patches: [{ cseq: 1, id: pid(1, `old${seed}`), parents: [], size: 3 }], body: Buffer.from("old").toString("base64"), fgen: { [`old${seed}`]: 0 } }, 2000);
  if (ob?.t === "ack") checker.fail(4, `a batch on a socket bound to the deleted generation ${g} was acknowledged`);
  checker.expected.delete(`batch:invalid:${doc0}`);
  old.close();
  // (the deletion is confirmed before the old ledger counts as retired: every document of g is gone, unknown_doc)
  const a2 = await world.socket(s, { device: `fuzzchk-${seed}` });
  auditors.set(`fuzzchk-${seed}`, account);
  a2.send({ t: "hello", v: 3, device: `fuzzchk-${seed}`, name: "check", index_after: 0 });
  await a2.next((m) => m.t === "welcome" || m.t === "error");
  for (const [doc] of docsOf.get(account)) {
    const r = await a2.ask({ t: "pull", doc, epoch: 1, after: 0 });
    if (!(r?.t === "error" && r.code === "unknown_doc")) checker.fail(4, `after the deletion of generation ${g}, ${doc} answers ${JSON.stringify(r)?.slice(0, 160)}, not unknown_doc`);
  }
  a2.close();
  for (const d of mine) {
    d.detached = true; // (its local copy stays, and stops syncing)
    const n = newDevice(account);
    transcript.write({ rebind: n.id, generation: next, replaces: d.id });
  }
  if (audit.get(account)) audit.get(account).close(), audit.delete(account);
}
async function act(step) {
  const live = devices.filter((d) => !d.detached);
  const dev = R.pick(live);
  const [doc] = R.pick([...docsOf.get(dev.account)]);
  const a = R.weighted(WEIGHTS);
  transcript.write({ step, device: dev.id, action: a, doc });
  switch (a) {
    case "edit":
      for (let i = 1 + R.int(3); i > 0; i--) dev.edit(doc, dev.rng);
      return;
    case "flush":
      return dev.flush(doc);
    case "pull":
      return dev.pull(doc);
    case "watch":
      return dev.open(doc, { watch: true });
    case "offline":
      return dev.disconnect();
    case "reconnect":
      return dev.connect();
    case "midbatch":
      return dev.disconnect({ midBatch: true });
    case "restart":
      dev.restart();
      return dev.connect();
    case "clear":
      await dev.flush(doc);
      return clearWithReference(dev, doc);
    case "abortDoc":
      await world.seam(world.doc(dev.account, doc), "testAbort").catch(() => {});
      // (caps and the alarm hold live in the instance's memory: applied again)
      if (capped && dev.account === capped[0] && doc === capped[1]) await applyCaps();
      await world.seam(world.doc(dev.account, doc), "testHoldAlarm", { on: true });
      return;
    case "crashAcct":
      return world.seam(world.acct(dev.account), "crash").catch(() => {});
    case "fence":
      return fenceAction(dev, doc);
    case "purge":
      return purgeAction();
    case "fresh": {
      if (devices.length >= nDevices + 4) return;
      const f = newDevice(dev.account);
      await f.connect();
      return f.open(doc, { watch: R.chance(0.5) });
    }
  }
}

// ---- the run
process.on("SIGTERM", () => finish("INCOMPLETE", "SIGTERM"));
try {
  for (const d of devices) await d.connect();
  await applyCaps();
  if (!arg("no-scenarios", false)) {
    await within(scenarioM1(), 4 * ACTION_MS, "scenario M1");
    await within(scenarioS1(), 4 * ACTION_MS, "scenario S1");
    await within(scenarioE1(), 4 * ACTION_MS, "scenario E1");
  }
  await holdAlarms(true);
  for (let step = 1; step <= maxSteps && !result; step++) {
    checker.step = step;
    if (Date.now() > deadline) break;
    await stepClock.within(() => act(step), `step ${step}`);
    await justifyAll();
    if (checker.failures.length) break;
    if (step % every === 0) await quiescence(`every ${every}`);
    if (checker.failures.length) break;
    if (transcript.bytes > BYTES_CAP) {
      await finish("INCOMPLETE", "the transcript reached its byte cap");
      break;
    }
  }
  if (!result && !checker.failures.length) await quiescence("final");
  await justifyAll();
  if (!result) await finish(checker.failures.length ? "FAIL" : skipped.length ? "INCOMPLETE" : "PASS", checker.failures[0]?.message ?? (skipped.length ? `all invariants held; skipped: ${skipped.join("; ")}` : "all invariants held"), { skipped });
} catch (e) {
  // a deadline or a harness error is never a pass (r2 §8)
  await finish(/^deadline/.test(e.message) ? "FAIL" : "INCOMPLETE", e.message, { stack: String(e.stack).slice(0, 2000) });
}
// the snapshot: what the objects say at the end
const snapshot = {};
for (const account of accounts) {
  snapshot[account] = { budget: await world.seam(world.acct(account), "budget").catch((e) => String(e)), docs: {} };
  for (const doc of [...docsOf.get(account).map(([d]) => d), ...(scenarioDocs.get(account) ?? [])]) snapshot[account].docs[doc] = { recount: await world.seam(world.doc(account, doc), "testRecount").catch((e) => String(e)), retired: await world.seam(world.doc(account, doc), "testRetired").catch((e) => String(e)), inspect: await world.seam(world.acct(account), "inspect", { doc }).catch((e) => String(e)) };
}
writeFileSync(join(out, "snapshot.json"), JSON.stringify(snapshot, null, 2));
writeFileSync(join(out, "result.json"), JSON.stringify(result, null, 2));
writeFileSync(join(out, "replay.sh"), `#!/bin/sh\n# replays the same action sequence (alarms and delivery run in real time: close, not exact)\n${manifest.command.replace(/^\S+/, "node")}\n`);
clearInterval(heartbeat);
await transcript.close();
console.log(JSON.stringify({ run, out, ...result, failures: result.failures.slice(0, 5) }, null, 2));
await world.dispose();
process.exit(result.status === "PASS" ? 0 : result.status === "FAIL" ? 1 : 2);
