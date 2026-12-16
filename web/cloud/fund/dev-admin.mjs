// The one way to call the fund ledger's DEV ops route (dev.sagebrush.space, POST /api/fund-dev/admin/<op>;
// web/cloud/fund/dev-admin.ts) from a terminal.
//
// The route is signed with FUND_ADMIN_KEY, an HMAC key that exists only as the DEV site Worker's secret.  So each use
// makes a new key here, in memory, sets it on the Worker (piped into `cf workers secrets update`, so it is never in
// argv, on disk, in the environment or in any output), waits until the Worker takes it, and signs with it until the
// use ends.  Each use replaces the key before it, so uses are serialised by a lock (a directory, made atomically); a
// lock whose owner has died is cleared.  This copies the pattern of the LTI tool's DEV admin helper.
//
// As a module:
//   import { withFundAdmin } from "./dev-admin.mjs";
//   await withFundAdmin(async ({ call }) => {
//     const r = await call("inspect", "dev-fund-1");                       // {status, body}
//     await call("kill", "dev-fund-1");
//   });
// As a command (one call; prints the status and the answer's body):
//   node web/cloud/fund/dev-admin.mjs <op> <fund_id> ['<json args>']
// Needs: the cf CLI signed in to the Sagebrush Cloudflare account.  FUND_DEV_ADMIN_LOCK names the lock (default
// fund-dev-admin.lock in the system's temporary directory).
import { spawn } from "node:child_process";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const SITE = "https://dev.sagebrush.space";
export const PREFIX = "/api/fund-dev/admin/";
export const OPS = ["createFund", "setGroup", "kill", "inspect", "closeMonth", "creditCarry"];
const WORKER = "sagebrush-site-dev";
const LOCK = process.env.FUND_DEV_ADMIN_LOCK ?? join(tmpdir(), "fund-dev-admin.lock");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function alive(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; }
}
async function lock(waitMs = 15 * 60_000) {
  const t0 = Date.now();
  for (;;) {
    try {
      mkdirSync(LOCK);
      writeFileSync(join(LOCK, "owner"), JSON.stringify({ pid: process.pid, at: new Date().toISOString() }));
      return;
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
      let owner = null;
      try { owner = JSON.parse(readFileSync(join(LOCK, "owner"), "utf8")); } catch {}
      if (owner && !alive(owner.pid)) { rmSync(LOCK, { recursive: true, force: true }); continue; }
      if (Date.now() - t0 > waitMs) throw new Error(`fund dev-admin: the lock ${LOCK} is held by ${JSON.stringify(owner)}`);
      await sleep(2000);
    }
  }
}
const unlock = () => rmSync(LOCK, { recursive: true, force: true });

// (the key through cf's stdin; cf's own output is kept from the console, and only its exit status is reported; never
// --dry-run here: a dry run prints the request body, the key with it)
function setKey(key) {
  return new Promise((resolve, reject) => {
    // (node's stdin pipe is a socket, which cf can't open as /dev/stdin: cat turns it into a pipe)
    const p = spawn("bash", ["-c", `cat | cf workers secrets update FUND_ADMIN_KEY --worker ${WORKER} --type secret_text --text @/dev/stdin`],
      { cwd: tmpdir(), stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (out += d));
    p.on("error", reject);
    // (on a failure, cf's error lines, with the key and any long key-like run masked)
    const masked = () => out.split(key).join("<key>").replace(/[A-Za-z0-9+/_=-]{40,}/g, "<masked>").split("\n")
      .filter((l) => /error|denied|not found|unauthor|forbidden|\b[45]\d\d\b/i.test(l)).slice(0, 8).join("\n");
    p.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`fund dev-admin: cf workers secrets update exited ${code}\n${masked()}`))));
    p.stdin.end(key);
  });
}

/** The signed headers for one request (exported for the tests, which sign with a key of their own). */
export function signed(key, path, body, now = Date.now()) {
  const t = String(now);
  return { "x-fund-time": t, "x-fund-signature": createHmac("sha256", key).update(`POST\n${path}\n${t}\n${body}`).digest("hex") };
}

function caller(key, site = SITE) {
  // (a new key reaches every isolate within seconds, not at once: a call refused for its signature is made again,
  // with a new request id and time, a few times)
  const call = async (op, fund_id, args) => {
    if (!OPS.includes(op)) throw new Error(`fund dev-admin: no op ${op}`);
    const path = PREFIX + op;
    for (let i = 0; ; i++) {
      const b = JSON.stringify({ request_id: randomUUID().replace(/-/g, ""), fund_id, ...(args ? { args } : {}) });
      const r = await fetch(site + path, { method: "POST", headers: { "content-type": "application/json", ...signed(key, path, b) }, body: b });
      const out = { status: r.status, body: await r.json().catch(() => null) };
      if (!(out.status === 401 && out.body?.error === "signature") || i >= 8) return out;
      await sleep(2000);
    }
  };
  return { call };
}

/** Run fn with a caller signing with a key that is, for the duration, the DEV Worker's FUND_ADMIN_KEY. */
export async function withFundAdmin(fn) {
  await lock();
  try {
    const key = randomBytes(32).toString("hex");
    await setKey(key);
    const c = caller(key);
    // (a new version takes some seconds to reach every isolate: wait until five signed reads in a row are accepted)
    let good = 0;
    for (let i = 0; i < 60 && good < 5; i++) {
      const r = await c.call("inspect", "dev-admin-probe");
      good = r.status === 200 ? good + 1 : 0;
      if (good < 5) await sleep(1000);
    }
    if (good < 5) throw new Error("fund dev-admin: the Worker did not take the new key");
    return await fn(c);
  } finally {
    unlock();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [op, fund_id, args] = process.argv.slice(2);
  if (!OPS.includes(op) || !fund_id) {
    console.error(`usage: node web/cloud/fund/dev-admin.mjs <${OPS.join("|")}> <fund_id> ['<json args>']`);
    process.exit(2);
  }
  const r = await withFundAdmin(({ call }) => call(op, fund_id, args ? JSON.parse(args) : undefined));
  console.log(r.status, JSON.stringify(r.body, null, 1));
}
