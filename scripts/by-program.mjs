#!/usr/bin/env node
// Every suite, run by a built program: after a build, `node scripts/by-program.mjs build/cli/pyjs-bun` changes the
// built files that the tests start with Node (the compiled CLI, the bundle, the launcher; none is in git) so that Node
// hands over to the program at once, in place: the same process, arguments, environment, descriptors and signals. The
// tests themselves stay as they are, and what they import from those files is still the files'. A new build undoes it.
//   node scripts/by-program.mjs PROGRAM          (--undo puts the files back)
import { accessSync, constants, existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
/** The launcher in packages/ is a source file, and stays: the test takes its copy, build/cli/pyjs, as an argument. */
export const FILES = ["dist/src/cli.js", "build/cli/pyjs.cjs", "build/cli/pyjs", "packages/sagebrush/dist/sagebrush.cjs"];
const MARK = "/*by-program*/";

/** `text` (a CommonJS file) with the hand-over before its first statement; exe null: without it. */
export function handOver(text, exe) {
  const lines = text.split("\n").filter((l) => !l.startsWith(MARK));
  if (exe === null) return lines.join("\n");
  // (what a test gives Node, the program takes by the environment: a preload by Bun's own, a heap's size as from NODE_OPTIONS;
  //  Node's usual 4 GB where it names none, which the tests of what is refused for memory count on: the program's is the computer's)
  const env = `((o) => { if (!/--max[-_](old[-_]space|heap)[-_]size/.test(o)) o = (o + " --max-old-space-size=4096").trim(); const p = [...o.matchAll(/--require[= ]("[^"]*"|\\S+)/g)].map((m) => m[1].replace(/^"|"$/g, "")); return { ...process.env, ...(o ? { NODE_OPTIONS: o } : {}), ...(p.length ? { BUN_OPTIONS: p.map((f) => "--preload=" + f).join(" ") } : {}) }; })([process.env.NODE_OPTIONS ?? "", ...process.execArgv].join(" ").trim())`;
  const run = `${MARK}if (require.main === module && !process.versions.bun && !process.versions.deno && require("node:worker_threads").isMainThread && !process.send) process.execve(${JSON.stringify(exe)}, [${JSON.stringify(exe)}, ...process.argv.slice(2)], ${env});`;
  // (after #! and "use strict", which count only at the top)
  let at = lines[0].startsWith("#!") ? 1 : 0;
  if (/^\s*["']use strict["'];?\s*$/.test(lines[at])) at++;
  else if (/^\s*["']use strict["']/.test(lines[at])) throw new Error("by-program: \"use strict\" shares its line with code");
  lines.splice(at, 0, run);
  return lines.join("\n");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = process.argv[2];
  if (!arg) throw new Error("by-program: which program?");
  const exe = arg === "--undo" ? null : resolve(arg);
  if (exe) accessSync(exe, constants.X_OK);
  for (const f of FILES) {
    const p = join(root, f);
    if (!existsSync(p)) throw new Error(`by-program: no ${f}: build first`);
    writeFileSync(p, handOver(readFileSync(p, "utf8"), exe));
  }
  console.log(exe ? `the suites' programs are now run by ${exe}` : "the suites' programs are run by Node again");
}
