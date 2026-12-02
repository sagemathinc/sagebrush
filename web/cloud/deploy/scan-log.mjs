// Before any line of a log is printed (plan-auto-dev-deploy r2 §2): scan it for every secret value, held only in
// memory.  A hit deletes the log and prints only the count, never a line or a value.  This guards what the job
// prints; it can't undo what a tool may already have sent elsewhere.
//   node web/cloud/deploy/scan-log.mjs <log> [<log>...]     (the values: the env variables SCAN_NAMES lists)
//   exit 0: no hit (the logs are left as they are); 1: a hit (those logs deleted); 2: a usage error
import { readFileSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";

// (every value, and its base64 and URL-encoded forms; only values of 8 characters or more, so a short or empty
// value can't match everything)
export function needles(values) {
  const out = new Set();
  for (const v of values) {
    if (typeof v !== "string" || v.length < 8) continue;
    out.add(v);
    out.add(Buffer.from(v).toString("base64").replace(/=+$/, ""));
    out.add(encodeURIComponent(v));
  }
  return [...out].filter((n) => n.length >= 8);
}

export function hits(text, ns) {
  let n = 0;
  for (const x of ns) for (let i = text.indexOf(x); i >= 0; i = text.indexOf(x, i + 1)) n++;
  return n;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const logs = process.argv.slice(2);
  const names = (process.env.SCAN_NAMES ?? "").split(/[\s,]+/).filter(Boolean);
  if (!logs.length || !names.length) {
    console.error("usage: SCAN_NAMES='A B' node web/cloud/deploy/scan-log.mjs <log>...");
    process.exit(2);
  }
  const missing = names.filter((k) => !process.env[k]);
  if (missing.length) {
    console.error(`scan-log: ${missing.length} of the named secrets aren't set: ${missing.join(", ")}`);
    process.exit(2);
  }
  const ns = needles(names.map((k) => process.env[k]));
  let bad = 0;
  for (const f of logs) {
    let text;
    try { text = readFileSync(f, "utf8"); } catch { continue; }
    const n = hits(text, ns);
    if (n) {
      rmSync(f, { force: true });
      console.error(`log withheld: ${f} (${n} matches of a secret; deleted)`);
      bad++;
    }
  }
  process.exit(bad ? 1 : 0);
}
