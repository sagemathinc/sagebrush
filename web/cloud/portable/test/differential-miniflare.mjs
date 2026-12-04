// The Miniflare side of the portable runtime's differential check: the same
// LtiContentGate interleaving scenario as alarms.ts's `differential`, with
// the same LTI test entry and Worker configuration as web/cloud/lti/test-content.mjs.
// Prints the observable outcome as JSON; compare-differential.mjs compares it.
//   node web/cloud/portable/test/differential-miniflare.mjs   (after `cd web/cloud/site; npm ci`)

import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { dispatch } from "../../../miniflare-dispatch.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const lti = join(here, "../../lti");
const require = createRequire(join(here, "../../../site/package.json"));
const { Miniflare, convertV4MiniflareOptions } = require("miniflare");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const TOOL = "https://lti.vmtest";
const toolKeys = generateKeyPairSync("rsa", { modulusLength: 2048 });
const TOOL_KEY = JSON.stringify({ ...toolKeys.privateKey.export({ format: "jwk" }), kid: "tool1" });
const script = execFileSync("bun", ["build", join(lti, "test-entry.ts"), "--format", "esm", "--target", "browser", "--external", "cloudflare:workers"], { encoding: "utf8" });
const objects = { LTI_REG: { className: "LtiReg", useSQLite: true }, LTI_SHARD: { className: "LtiLaunchShard", useSQLite: true }, LTI_COURSE: { className: "LtiCourse", useSQLite: true }, LTI_FLEET: { className: "LtiFleet", useSQLite: true }, LTI_GATE: { className: "LtiContentGate", useSQLite: true } };
const mf = new Miniflare(convertV4MiniflareOptions({
  workers: [{
    name: "lti", modules: true, script, compatibilityDate: "2026-10-01",
    bindings: { ENV: "vm-test", LTI_ORIGIN: TOOL, LTI_KEY: "lti-test-key", TOOL_KEY, LTI_SYNTHETIC_ENTITLEMENT: "1", MAPPING_BACKUP_KEY: "backup-test-key", COCALC_ORIGIN: "https://cocalc.vmtest" },
    d1Databases: ["LTI_DB", "LTI_AUDIT", "LTI_CONTENT"], r2Buckets: ["LTI_BUNDLES"], durableObjects: objects, routes: ["lti.vmtest/*"],
    outboundService: () => new Response("not found", { status: 404 }),
    ratelimits: { LTI_PREAUTH: { namespace_id: "2101", simple: { limit: 1000000, period: 60 } } },
  }],
}));

// (web/cloud/lti/test-content.mjs's statement splitter and migration order)
function splitSql(sql) {
  const out = [];
  let cur = [], inTrigger = false;
  for (const raw of sql.split("\n")) {
    const line = raw.replace(/--.*$/, "").trimEnd();
    if (!line.trim()) continue;
    cur.push(line);
    if (/^\s*CREATE\s+TRIGGER/i.test(line)) inTrigger = true;
    if (inTrigger ? /^\s*END;\s*$/i.test(line) : /;\s*$/.test(line)) {
      out.push(cur.join("\n").replace(/;\s*$/, ""));
      cur = [];
      inTrigger = false;
    }
  }
  return out;
}
async function migrate(db, dir) {
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) for (const s of splitSql(readFileSync(join(dir, f), "utf8"))) await db.prepare(s).run();
}
await migrate(await mf.getD1Database("LTI_DB", "lti"), join(lti, "migrations"));
await migrate(await mf.getD1Database("LTI_AUDIT", "lti"), join(lti, "migrations", "audit"));
const content = await mf.getD1Database("LTI_CONTENT", "lti");
await migrate(content, join(lti, "migrations", "content"));

const tool = (path, init) => dispatch(mf, TOOL + path, { redirect: "manual", ...init });
const cgate = async (m, ...args) => (await tool("/__test/cgate", { method: "POST", body: JSON.stringify({ m, args }) })).json();
const chain = async () => (await content.prepare("SELECT seq, kind, nonce FROM gate_calls ORDER BY seq").all()).results;

const { scenario, observe } = await import(join(here, "differential-scenario.mjs"));
const raw = await scenario({ call: cgate, chain, sleep });
console.log(JSON.stringify({ runtime: "miniflare", observed: observe(raw) }));
await mf.dispose();
