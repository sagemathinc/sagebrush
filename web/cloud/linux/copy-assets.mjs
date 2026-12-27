// The Linux origin's files, from one deployment's bucket to another's, each checked by its sha256 (src/assets.ts):
//   node web/cloud/linux/copy-assets.mjs dev prod     copies what production serves (FRAME_ASSETS) from DEV's bucket
//   node web/cloud/linux/copy-assets.mjs check prod   only checks what is in a deployment's bucket
// Run by a person with a Cloudflare token for both buckets, after `npm ci` in web/cloud/linux (it calls cf there); the
// bucket has to exist. For each file: read, compare its size and sha256 with the list, write it with the list's content
// type, read it back and compare again. One that is already right in the target isn't written, so a run that was cut off
// goes on where it was. A file that isn't the listed one is never written. Only R2's own "no such key" means a file isn't
// there: any other failed read (not signed in, no such bucket, the network) says nothing about the file, so it stops the
// run, with nothing written for it. Prints names, sizes, results and cf's own words when it fails; exits 1 if it was
// stopped or any file isn't right in the end. Everything after the two names goes to cf as it is (the test's --local).
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { DEPLOYMENTS } from "./deployments.ts";
import { FRAME_ASSETS, keyOf } from "./src/assets.ts";

const here = fileURLToPath(new URL(".", import.meta.url));

/** cf with these arguments, its output to `out` (a path) if given: its exit code, and what it said if that isn't 0. */
const cfRun = (args, out) => new Promise((resolve, reject) => {
  const p = spawn("npx", ["--no-install", "cf", ...args], { cwd: here, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, NO_COLOR: "1", CF_SEND_TELEMETRY: "false" } });
  const file = out ? createWriteStream(out) : null;
  if (file) p.stdout.pipe(file); else p.stdout.resume();
  let err = "";
  p.stderr.on("data", (b) => { err = (err + b).slice(-4000); });
  p.on("error", reject);
  p.on("close", (code) => {
    const done = () => resolve({ code, said: code === 0 ? "" : err });
    (file && !file.closed ? file.on("close", done) : done());
  });
});
/** Whether cf's words are R2's "The specified key does not exist" (its code at the start of a line of cf's box). */
const noSuchKey = (said) => /^\W*\[10007\] /m.test(said);
const words = (said) => said.replace(/[^\x20-\x7e]+/g, " ").trim().slice(0, 300);
const sha256 = async (path) => { const h = createHash("sha256"); for await (const b of createReadStream(path)) h.update(b); return h.digest("hex"); };

/** Copies (from a name) or only checks (from null) `assets` in `to`'s bucket: the paths that aren't right in the end.
 *  Throws at the first file it couldn't read. */
export async function copyAssets({ from, to, assets = FRAME_ASSETS, more = [], cf = cfRun, say = console.log }) {
  const dir = mkdtempSync(join(tmpdir(), "linux-assets-")), file = join(dir, "file"), bad = [];
  // (whether the object at `path` in a bucket is the listed one: "right", "wrong" or "missing"; its bytes in `file`)
  const look = async (bucket, path) => {
    const { code, said } = await cf(["r2", "objects", "get", keyOf(path), "--bucket-name", bucket, ...more], file);
    if (code !== 0) {
      if (noSuchKey(said)) return "missing";
      throw new Error(`${path} could not be read in ${bucket}: ${words(said)}`);
    }
    return statSync(file).size === assets[path].size && await sha256(file) === assets[path].sha256 ? "right" : "wrong";
  };
  try {
    for (const path of Object.keys(assets)) {
      const { size, type } = assets[path], name = `${path} (${size} bytes)`;
      const had = await look(DEPLOYMENTS[to].bucket, path);
      if (had === "right") { say(`right    ${name}`); continue; }
      if (!from) { bad.push(path); say(`${had.toUpperCase().padEnd(8)} ${name}`); continue; }
      const src = await look(DEPLOYMENTS[from].bucket, path);
      if (src !== "right") { bad.push(path); say(`FAILED   ${name}: ${src} in ${from}'s bucket, not copied`); continue; }
      const put = await cf(["r2", "objects", "put", keyOf(path), "--bucket-name", DEPLOYMENTS[to].bucket, "--file", file, "--content-type", type, ...more]);
      const now = put.code === 0 ? await look(DEPLOYMENTS[to].bucket, path) : `not written (${words(put.said)})`;
      if (now !== "right") bad.push(path);
      say(now === "right" ? `copied   ${name}` : `FAILED   ${name}: ${now} in ${to}'s bucket`);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
  say(bad.length ? `${bad.length} of ${Object.keys(assets).length} not right` : `all ${Object.keys(assets).length} right in ${DEPLOYMENTS[to].bucket}`);
  return bad;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [from, to, ...more] = process.argv.slice(2);
  const known = (d) => Object.hasOwn(DEPLOYMENTS, d ?? "");
  if (!known(to) || !(from === "check" || known(from)) || from === to) { console.error("usage: node copy-assets.mjs <from: dev|prod, or check> <to: dev|prod> [arguments for cf]"); process.exit(2); }
  try { process.exitCode = (await copyAssets({ from: from === "check" ? null : from, to, more })).length ? 1 : 0; }
  catch (e) { console.error(`STOPPED  ${e.message}`); process.exitCode = 1; }
}
