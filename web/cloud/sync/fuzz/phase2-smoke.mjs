// Phase 2 step 1's smoke run (plan-sync-fuzz phase 2 r1 §2), on a granted VM slot, never in the project:
// Miniflare (phase 1's world, seams on) behind the front, N Chrome devices on 2 accounts, each driven through the
// step-1 shim over master's SyncClient: connect, quiesce, a front-made reset mid-batch, restart, connect, quiesce.
// It checks what step 1 can: every device settles, the frames are tapped, faults are labelled, the pacer was spent,
// and no session reaches the evidence.  Documents come with sync-client's driver (after 2c-3).
//   scripts/with-core.sh -- node web/cloud/sync/fuzz/phase2-smoke.mjs --devices 4 --out <dir>
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { SITE, accountId, boot } from "./world.mjs";
import { Transcript } from "./wire.mjs";
import { Pacer } from "./pacer.mjs";
import { startFront, miniflareUpstream } from "./front.mjs";
import { ChromeDevice, launchChrome } from "./device-chrome.mjs";
import { leaks } from "./redact.mjs";
import { writeObligations } from "./step1-oracle.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, "../../../site/package.json"));
const { WebSocketServer } = require("ws");
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const N = Number(arg("--devices", "4")), OUT = arg("--out", "/tmp/sb-fuzz-phase2");
mkdirSync(OUT, { recursive: true });
const transcript = new Transcript(join(OUT, "transcript.jsonl"));
const accounts = [accountId(2, 0), accountId(2, 1)];
const result = {
  claim: "a connectivity smoke: the labelled reset fired; each write's op was decided by a delivered ack or echo; and the faulted context reconnected, and each faulted op was decided on the replacement socket, either resent and then decided there, or proven already committed by that socket's delivered welcome (next_dseq past it) and index entry (same device, dseq and op), all before the explicit restart. NOT an edit-preservation or content oracle (a reviewer item 6): that needs independent reads, with the document driver after 2c-3",
  // (the run record: which commit, host and slot lock this ran on, from fuzz-vm.sh; "unrecorded" if run by hand)
  run: { cloud_sha: process.env.FUZZ_CLOUD_SHA || "unrecorded", host: process.env.FUZZ_HOST || "unrecorded", slot_lock: process.env.FUZZ_SLOT_LOCK || "unrecorded" },
  devices: [], failures: [],
};
const secrets = [];
const pacer = new Pacer({ profile: "paced" });
// (everything is made inside the try, so a failed start still cleans up what it made: a reviewer item 5, in part)
let world = null, front = null, chrome = null;
try {
  world = await boot({ accounts, transcript, taps: [] });
  // the page: core's workspace bundle (ws.js), the shim, an index that loads it
  const ws = execFileSync("bun", ["build", join(here, "../../../workspace/index.ts"), "--target", "browser", "--format", "esm"], { encoding: "utf8", maxBuffer: 64 << 20 });
  const pages = {
    "/": { type: "text/html", body: '<!doctype html><meta charset="utf-8"><title>fuzz device</title><script type="module" src="/driver.js"></script>' },
    "/ws.js": { type: "text/javascript", body: ws },
    "/driver.js": { type: "text/javascript", body: readFileSync(join(here, "driver-shim.js"), "utf8") },
  };
  front = await startFront({ upstream: miniflareUpstream(world, SITE), pages, pacer, transcript, WebSocketServer });
  chrome = await launchChrome();
  const devs = [];
  // (each account's sync turned on first, as phase 1's fuzz.mjs does: a fresh account's status is "off", so the client
  // stops at "sync is off for this account"; the first VM smoke found it there)
  for (const a of accounts) {
    const s = await world.signIn(a);
    secrets.push(s, s.split("=")[1]);
    const e = await world.post(s, "/api/sync/v1/enable", {});
    if (e.status !== 200) throw new Error(`enable ${a}: ${e.status} ${JSON.stringify(e.body)}`);
  }
  for (let i = 0; i < N; i++) {
    const d = new ChromeDevice({ cdp: chrome.cdp, front, account: accounts[i % 2], name: `dev${i}`, transcript });
    await d.start();
    const session = await world.signIn(d.account); // (Miniflare's dev sign-in: the session goes into the front's jar only)
    secrets.push(session, session.split("=")[1]);
    front.setSession(d.ctx, session);
    devs.push(d);
  }
  const step = async (label, f) => { try { await f(); } catch (e) { result.failures.push({ label, why: String(e?.why ?? e?.message ?? e).slice(0, 300), tail: e?.tail }); } };
  for (const d of devs) await step(d.name + " connect", () => d.connect());
  for (const d of devs) await step(d.name + " quiesce", () => d.quiesce(60_000));
  // (a labelled reset right after the first ops frame goes up: that socket drops before its answer)
  const reset = front.faults.add({ kind: "reset_after", dir: "out", label: "smoke-reset-mid-ops", match: (m) => m.t === "ops" });
  const writes = devs.map((d) => ({ ctx: d.ctx, path: `/smoke-${d.name}.txt`, device: d.name }));
  for (const d of devs) await step(d.name + " write a file", () => d.writeFile(`smoke-${d.name}.txt`, "written by " + d.name));
  // (the post-fault oracle: from the wire, never a cached status, a reviewer ORACLE-P2-2: every write's op decided, and
  // the faulted context reconnected and resent; polled up to 60 s, all of it before the explicit restart below)
  const t0 = Date.now();
  let verdict;
  for (;;) {
    const fr = front.log.find((r) => r.t === "fault" && r.label === "smoke-reset-mid-ops");
    verdict = writeObligations(front.log, writes, { fault: fr ? { seq: fr.seq, ctx: fr.ctx, sock: fr.sock, label: fr.label, req: fr.req, dseqs: fr.dseqs } : null, requireFp: true });
    if (verdict.ok || Date.now() - t0 > 60_000) break;
    await new Promise((r) => setTimeout(r, 250));
  }
  result.reset_fired = reset.times <= 0;
  if (!result.reset_fired) result.failures.push({ label: "the labelled reset", why: "never fired: no ops frame went up" });
  result.oracle = { ok: verdict.ok, problems: verdict.problems, met: verdict.met, waited_ms: Date.now() - t0 };
  if (!verdict.ok) result.failures.push({ label: "the write/reset oracle", why: verdict.problems.join("; ").slice(0, 600) });
  result.restart_mark = front.mark();
  for (const d of devs) await step(d.name + " restart", () => d.restart());
  for (const d of devs) await step(d.name + " reconnect", () => d.connect());
  for (const d of devs) await step(d.name + " quiesce again", () => d.quiesce(60_000));
  for (const d of devs) result.devices.push({ name: d.name, account: d.account, events: await d.events().catch((e) => ({ error: String(e?.why ?? e) })) });
  for (const d of devs) await d.dispose();
} catch (e) {
  result.failures.push({ label: "the run", why: String(e?.message ?? e).slice(0, 300) });
} finally {
  // (each cleanup step on its own, so one that throws doesn't skip the rest)
  for (const f of [() => front?.revoke(), () => front?.close(), () => chrome?.close(), () => world?.dispose(), () => transcript.close()]) {
    try { await f(); } catch (e) { result.failures.push({ label: "cleanup", why: String(e?.message ?? e).slice(0, 200) }); }
  }
}
const tail = transcript.tail.join("\n");
result.leaks = leaks(tail, secrets).length;
result.pacer = pacer.report;
result.pacer_failures = pacer.failures;
writeFileSync(join(OUT, "result.json"), JSON.stringify(result, null, 1));
const pass = result.failures.length === 0 && result.leaks === 0 && pacer.failures.length === 0;
console.log(pass ? "SMOKE PASS" : "SMOKE FAIL", JSON.stringify({ failures: result.failures.length, leaks: result.leaks, frames: transcript.n, oracle: result.oracle?.ok }));
process.exit(pass ? 0 : 1);
