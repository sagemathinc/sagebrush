// The install.sh a release publishes: host/install.sh with the production keys (src/release/key.ts) filled in, refused
// while they're unset or if one is the prototype's key (as host/build.ts refuses). The release workflow's build job:
//   bun host/release/install-sh.ts OUT_FILE
import { readFileSync, writeFileSync } from "node:fs";
import { PRODUCTION, releaseKeysProblem } from "../src/release/key.ts";

export function installScript(keys: { active: string; recovery: string }, src = readFileSync(new URL("../install.sh", import.meta.url), "utf8")): string {
  const why = releaseKeysProblem(keys);
  if (why) throw new Error(why);
  if (!src.includes('\nACTIVE_KEY=""\n') || !src.includes('\nRECOVERY_KEY=""\n')) throw new Error("install.sh's key lines aren't the placeholders");
  return src.replace('\nACTIVE_KEY=""\n', `\nACTIVE_KEY="${keys.active}"\n`).replace('\nRECOVERY_KEY=""\n', `\nRECOVERY_KEY="${keys.recovery}"\n`);
}

if (import.meta.main) {
  const out = process.argv[2];
  if (!out) { console.error("usage: bun host/release/install-sh.ts OUT_FILE"); process.exit(2); }
  try { writeFileSync(out, installScript(PRODUCTION), { mode: 0o644 }); } catch (e: any) { console.error(`install.sh: ${e.message}`); process.exit(1); }
}
