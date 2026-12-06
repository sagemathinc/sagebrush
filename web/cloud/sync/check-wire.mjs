// INV-A7's source check (cloud PR A census r3 §3): every message to a sync socket leaves by web/cloud/sync/wire.ts, so the
// assertion there sees every one.  Fails on any `.send(` (a socket's, or anything else's) in web/cloud/sync's server code
// outside wire.ts: the tests and fixtures are not server code.
//   node web/cloud/sync/check-wire.mjs [dir]       (exit 0, or 1 naming each file:line)
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const root = process.argv[2] ?? import.meta.dirname;
const ALLOWED = new Set(["wire.ts"]);
/** server code: .ts files that aren't tests, harness entries or fixtures */
const server = (name) => name.endsWith(".ts") && !/^test-/.test(name) && !ALLOWED.has(name);

export function offenders(dir) {
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) continue;
    if (!server(name)) continue;
    readFileSync(p, "utf8").split("\n").forEach((line, i) => {
      if (/\.send\s*\(/.test(line)) out.push(`${relative(process.cwd(), p)}:${i + 1}: ${line.trim().slice(0, 120)}`);
    });
  }
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const bad = offenders(root);
  if (bad.length) {
    console.error("FAILED: a send outside web/cloud/sync/wire.ts (INV-A7: every message to a socket goes by wire()):\n  " + bad.join("\n  "));
    process.exit(1);
  }
  console.log("ok: every socket send in web/cloud/sync goes by wire.ts");
}
