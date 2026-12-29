#!/usr/bin/env node
// The types of the host's code (host/src), which `tsc -p .` doesn't cover: what this tree has wrong that its base hasn't.
// The host runs from its TypeScript as it is, so a call left in an old form after a merge shows nowhere else. There are
// old errors; only a new one fails.
//
//   node scripts/host-types.mjs [--base REF]     (default: $PRECHECK_BASE, or where this branch left origin/master)
//   node scripts/host-types.mjs --all            every error of this tree, old ones too
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(fileURLToPath(import.meta.url), "..", "..");

// (Bun's own types aren't installed: what the host uses of it counts as any)
export const BUN = `declare var Bun: any; declare namespace Bun { type Server<T = any> = any; type ServerWebSocket<T = any> = any; type Subprocess<A = any, B = any, C = any> = any; type Socket<T = any> = any }
declare module "bun" { export const spawn: any, serve: any, connect: any, listen: any, file: any, Glob: any; export type Server<T = any> = any; export type ServerWebSocket<T = any> = any; export type Subprocess<A = any, B = any, C = any> = any; export type Socket<T = any> = any; const all: any; export default all }
declare module "bun:sqlite" { export class Database { constructor(...a: any[]); [k: string]: any } export type Statement<A = any, B = any> = any; const all: any; export default all }
declare module "bun:ffi" { const all: any; export = all }
interface ImportMeta { dir: string; path: string; file: string; main: boolean }
interface WebSocket { terminate(): void }
`;

/** tsc's lines as errors. Implicit any (TS7xxx) is allowed here, as in the repository's tsconfig: it's asked for only
 *  because without it `const x = []` is a list that takes nothing. And TS2347 says only that Bun's things are any here. */
export function errorsOf(out) {
  const l = [];
  for (const line of out.split("\n")) {
    const m = /^(?:(.+?)\((\d+),\d+\): )?error (TS\d+): (.*)$/.exec(line);
    if (m && !/^TS(7\d\d\d|2347)$/.test(m[3])) l.push({ file: m[1] ?? "", line: Number(m[2] ?? 0), code: m[3], text: m[4] });
  }
  return l;
}

/** Those of `now` that aren't in `before`. An error counts as new only if there are more with its words than before, and
 *  also more of its kind in its file: so neither a moved file nor a type that got a member makes an old one new. */
export function newOnes(before, now) {
  const words = (e) => `${e.code} ${e.text}`, place = (e) => `${e.file} ${e.code}`;
  const count = (l, key) => l.reduce((m, e) => m.set(key(e), (m.get(key(e)) ?? 0) + 1), new Map());
  const more = (key) => { const a = count(before, key), b = count(now, key); return (e) => b.get(key(e)) > (a.get(key(e)) ?? 0); };
  const w = more(words), p = more(place);
  return now.filter((e) => w(e) && p(e));
}

const filesIn = (dir) => readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith(".ts") && !f.endsWith(".d.ts")).map((f) => join("host/src", f)).sort();

/** The errors in root's host/src; it throws if tsc didn't get to the code. */
export function check(root, shim) {
  return new Promise((done, fail) => {
    const c = spawn(process.execPath, [join(ROOT, "node_modules/typescript/bin/tsc"), "--ignoreConfig", "--noEmit", "--pretty", "false", "--strict", "--skipLibCheck", "--target", "esnext", "--module", "esnext",
      "--moduleResolution", "bundler", "--allowImportingTsExtensions", "--types", "node", "--lib", "esnext,dom,dom.iterable", shim, ...filesIn(join(root, "host/src"))], { cwd: root, stdio: ["ignore", "pipe", "inherit"] });
    let out = "";
    c.stdout.setEncoding("utf8").on("data", (d) => (out += d));
    c.on("error", fail).on("close", (code) => {
      const l = errorsOf(out), config = l.find((e) => !e.file);
      // (a tsc that didn't get to the code would find nothing new)
      if (config || code === null || (code !== 0 && !/error TS\d+/.test(out))) fail(new Error(`tsc didn't check ${root}: ${config ? `${config.code} ${config.text}` : `it ended with ${code}\n${out.slice(0, 500)}`}`));
      else done(l);
    });
  });
}

async function main(argv) {
  const git = (...a) => execFileSync("git", a, { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 28 }).trim();
  if (!existsSync(join(ROOT, "node_modules/typescript"))) { console.error("host-types: TypeScript isn't installed here: pnpm install --frozen-lockfile"); return 2; }
  const all = argv[0] === "--all", ref = argv[0] === "--base" ? argv[1] : process.env.PRECHECK_BASE || "origin/master";
  if (!ref || (argv.length && !all && argv[0] !== "--base")) { console.error("usage: node scripts/host-types.mjs [--base REF | --all]"); return 2; }
  const tmp = mkdtempSync(join(tmpdir(), "host-types-"));
  try {
    const shim = join(tmp, "bun.d.ts"), say = (e) => console.log(`${e.file}:${e.line}: ${e.code} ${e.text}`);
    writeFileSync(shim, BUN);
    if (all) { const l = await check(ROOT, shim); l.forEach(say); console.log(`host-types: ${l.length} in this tree`); return 0; }
    const base = git("merge-base", ref, "HEAD");
    if (!git("diff", "--name-only", base, "--", "*.ts") && !git("ls-files", "--others", "--exclude-standard", "--", "*.ts")) { console.log("host-types: no TypeScript changed"); return 0; }
    const old = join(tmp, "base");
    mkdirSync(old);
    // (all its TypeScript, and the JSON and package files that it reads: the host's code imports from outside host/ too)
    execFileSync("bash", ["-o", "pipefail", "-c", 'git archive "$1" -- $(git ls-tree -d --name-only "$1") package.json | tar -x -C "$2" --wildcards "*.ts" "*.json" "*.mjs" "*.js"', "-", base, old], { cwd: ROOT });
    for (const d of ["node_modules", "host/node_modules"]) if (existsSync(join(ROOT, d)) && !existsSync(join(old, d))) symlinkSync(join(ROOT, d), join(old, d));
    const [before, now] = await Promise.all([check(old, shim), check(ROOT, shim)]), l = newOnes(before, now);
    l.forEach(say);
    // (where a file has one more of a kind with the same words, all of those are shown: which is the new one can't be told)
    console.log(l.length ? `host-types: ${l.length} to look at in the host's code, new since ${base.slice(0, 12)}` : `host-types: none new (${now.length} old ones)`);
    return l.length ? 1 : 0;
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
