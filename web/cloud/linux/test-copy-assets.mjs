// ci: web-sync.11 order=62 runner=bun
// copy-assets.mjs: the Linux origin's files from one deployment's bucket to another's, only as listed (size and sha256),
// each read back; a failed read stops it, never taken for a file that isn't there; and cloudflare.config.ts, whose two modes are ./deployments.ts's names and nothing of each other's.
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { copyAssets } from "./copy-assets.mjs";
import { DEPLOYMENTS } from "./deployments.ts";
import { FRAME_ASSETS, keyOf } from "./src/assets.ts";

let failures = 0, count = 0;
const ok = (c, msg, detail) => { count++; console.log((c ? "ok   " : "FAIL ") + msg + (detail !== undefined && !c ? "  " + JSON.stringify(detail).slice(0, 400) : "")); if (!c) failures++; };
const DEV = DEPLOYMENTS.dev.bucket, PROD = DEPLOYMENTS.prod.bucket;

// (stand-ins: three files, two buckets, and cf's `r2 objects get` and `put`, with cf's own words for what fails)
const box = (...lines) => `\n┌ ${lines[0]}\n${lines.slice(1).map((l) => `│ ${l}\n`).join("")}└\nnpm notice\n`;
const at = (bucket, key) => `HTTP /accounts/local/r2/buckets/${bucket}/objects/${key}`;
const NO_KEY = (b, k) => box("APIError", "[10007] The specified key does not exist.", `404 Not Found · ${at(b, k)}`);
const FAILED_READS = {
  "R2 failing": (b, k) => box("APIError", "[10001] We encountered an internal error. Please try again.", `500 Internal Server Error · ${at(b, k)}`),
  "no such bucket (a 404 too)": (b, k) => box("APIError", "[10006] The specified bucket does not exist.", `404 Not Found · ${at(b, k)}`),
  "a 404 with no code": (b, k) => box("APIError", "Not Found", `404 Not Found · ${at(b, k)}`),
  "not signed in": () => box("Error", "No authentication token found."),
  "the network, and 10007 only inside a line": () => box("Error", "fetch failed: request [10007] timed out"),
  "nothing said": () => "",
};
const bytes = { "a/one.mjs": "one", "two.wasm": "two two", "a/three.gz": "three" };
const assets = Object.fromEntries(Object.entries(bytes).map(([p, b]) => [p, { type: `type/${p.at(-1)}`, size: b.length, sha256: createHash("sha256").update(b).digest("hex") }]));
function world(over = {}) {
  const w = { [DEV]: new Map(Object.entries(bytes).map(([p, b]) => [keyOf(p), b])), [PROD]: new Map(), puts: [], said: [], types: new Map() };
  w.cf = async (args, out) => {
    const [, , verb, key] = args, bucket = args[args.indexOf("--bucket-name") + 1];
    if (args[0] !== "r2" || args[1] !== "objects") throw new Error(args.join(" "));
    if (verb === "get") {
      const failed = over.get?.(w, bucket, key);
      if (failed !== undefined) return { code: 1, said: failed };
      if (!w[bucket].has(key)) return { code: 1, said: NO_KEY(bucket, key) };
      writeFileSync(out, w[bucket].get(key));
      return { code: 0, said: "" };
    }
    if (verb !== "put") throw new Error(verb);
    w.puts.push([bucket, key]);
    if (over.put) { const r = over.put(w, bucket, key); if (r !== undefined) return { code: r, said: r ? "cf's words" : "" }; }
    w[bucket].set(key, readFileSync(args[args.indexOf("--file") + 1], "utf8"));
    w.types.set(key, args[args.indexOf("--content-type") + 1]);
    return { code: 0, said: "" };
  };
  w.run = (from) => copyAssets({ from, to: "prod", assets, cf: w.cf, say: (s) => w.said.push(s) });
  return w;
}
let w = world(), bad = await w.run("dev");
ok(bad.length === 0 && Object.entries(bytes).every(([p, b]) => w[PROD].get(keyOf(p)) === b && w.types.get(keyOf(p)) === assets[p].type), "every listed file copied, with its content type", w.said);
ok(w.puts.every(([b]) => b === PROD), "nothing is ever written to the bucket it reads from");
w.puts.length = 0;
ok((await w.run("dev")).length === 0 && w.puts.length === 0, "again: all right already, nothing written");
w[PROD].delete("two.wasm");
ok((await w.run("dev")).length === 0 && w.puts.join() === `${PROD},two.wasm`, "one missing: only that one is copied (a run cut off goes on)");
w = world(); w[DEV].set("two.wasm", "two twO");
bad = await w.run("dev");
ok(bad.join() === "two.wasm" && !w[PROD].has("two.wasm") && w[PROD].size === 2, "a source file of the right size with other bytes: not copied, and said", w.said);
w = world(); w[DEV].delete("a--one.mjs");
ok((await w.run("dev")).join() === "a/one.mjs", "a source file that isn't there: said");
w = world({ put: (x, b, k) => { if (k === "two.wasm") { x[b].set(k, "two tw"); return 0; } } });
ok((await w.run("dev")).join() === "two.wasm", "written, but read back otherwise: said");
w = world({ put: (x, b, k) => (k === "two.wasm" ? 1 : undefined) });
ok((await w.run("dev")).join() === "two.wasm" && w.said.some((s) => /^FAILED +two\.wasm .*not written \(cf's words\)/.test(s)), "a write that fails: said, with cf's words", w.said);
w = world(); w[PROD].set("two.wasm", "two twO"); w[PROD].set("a--one.mjs", "one");
bad = await w.run(null);
ok(bad.join() === "two.wasm,a/three.gz" && w.puts.length === 0 && w.said.some((s) => /^WRONG +two\.wasm/.test(s)) && w.said.some((s) => /^MISSING +a\/three\.gz/.test(s)), "check: says what is wrong or missing, writes nothing", w.said);

// ---- a read that fails says nothing about the file: it stops there, whatever would come after
const stopped = async (x, from) => { try { return { bad: await x.run(from) }; } catch (e) { return { error: e.message }; } };
const full = (over) => { const x = world(over); for (const [p, b] of Object.entries(bytes)) x[PROD].set(keyOf(p), b); return x; };
/** Fails the `nth` read of `bucket` (from 1) with `words`, and no other. */
const once = (bucket, nth, words) => { let n = 0; return { get: (x, b, k) => (b === bucket && ++n === nth ? words(b, k) : undefined) }; };
for (const [what, words] of Object.entries(FAILED_READS)) {
  for (const from of ["dev", null]) {
    w = full(once(PROD, 1, words));
    const r = await stopped(w, from);
    ok(r.error?.startsWith(`a/one.mjs could not be read in ${PROD}: `) && w.puts.length === 0 && !w.said.some((s) => /MISSING|copied|right/.test(s)), `${from ? "copy" : "check"}, both buckets right, the first read fails (${what}): stopped, nothing written`, [r, w.puts, w.said]);
  }
}
w = world(once(DEV, 2, FAILED_READS["R2 failing"]));
let end = await stopped(w, "dev");
ok(end.error?.includes(`two.wasm could not be read in ${DEV}: `) && end.error.includes("[10001] We encountered an internal error") && w.puts.join() === `${PROD},a--one.mjs`, "copy, a source that can't be read: stopped with cf's words, that file and those after it not written", [end, w.puts]);
w = world(once(PROD, 2, FAILED_READS["R2 failing"]));
end = await stopped(w, "dev");
ok(end.error?.includes(`a/one.mjs could not be read in ${PROD}: `) && w.puts.length === 1 && !w.said.some((s) => /^copied/.test(s)), "copy, the read back fails: stopped, never said to be copied", [end, w.said]);
ok((await w.run("dev")).length === 0 && w.puts.length === 3 && w[PROD].size === 3, "  ...run again: goes on, that one not written twice", w.puts);

// ---- the program itself, with a stand-in `npx` that fails as cf does: its exit code, and what it wrote
if (process.platform !== "win32") {
  const dir = mkdtempSync(join(tmpdir(), "sb-copy-assets-")), log = join(dir, "log");
  try {
    const run = (first, words) => {
      writeFileSync(log, ""); writeFileSync(join(dir, "words"), words);
      // (its arguments are kept; every "get" fails with those words)
      writeFileSync(join(dir, "npx"), `#!/bin/sh\necho "$*" >> '${log}'\ncat '${join(dir, "words")}' >&2\nexit 1\n`, { mode: 0o755 });
      const r = spawnSync(process.execPath, [fileURLToPath(new URL("./copy-assets.mjs", import.meta.url)), first, "prod"], { encoding: "utf8", env: { ...process.env, PATH: dir + delimiter + process.env.PATH } });
      return { code: r.status, out: r.stdout, err: r.stderr, asked: readFileSync(log, "utf8").split("\n").filter(Boolean) };
    };
    const P1 = Object.keys(FRAME_ASSETS)[0];
    for (const first of ["dev", "check"]) {
      const r = run(first, FAILED_READS["R2 failing"](PROD, "k"));
      ok(r.code === 1 && r.asked.length === 1 && r.asked[0] === `--no-install cf r2 objects get ${keyOf(P1)} --bucket-name ${PROD}` && r.err.startsWith(`STOPPED  ${P1} could not be read in ${PROD}: `) && r.err.includes("[10001] We encountered") && r.out === "", `node copy-assets.mjs ${first} prod, the first read fails: exit 1 after that one read`, r);
    }
    const r = run("check", NO_KEY(PROD, "k")), N = Object.keys(FRAME_ASSETS).length;
    ok(r.code === 1 && r.asked.length === N && (r.out.match(/^MISSING /gm) ?? []).length === N && r.err === "", "node copy-assets.mjs check prod, an empty bucket: every file looked for and said to be missing, exit 1", r);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
ok(Object.keys(FRAME_ASSETS).every((p) => FRAME_ASSETS[p].size < 300_000_000), "every file is under the 300 MB one upload takes");

// ---- the Worker's config, evaluated with a stand-in for cf's own module
{
  const src = readFileSync(new URL("./cloudflare.config.ts", import.meta.url), "utf8");
  const js = new Bun.Transpiler({ loader: "ts" }).transformSync(src.replace(/^import .*$/gm, ""));
  const make = (type) => (o) => (typeof o === "object" ? { type, ...o } : { type, ...(o === undefined ? {} : { value: o }) });
  const bindings = { r2: make("r2"), secret: make("secret"), text: make("text") };
  const cfg = new Function("defineConfig", "bindings", "DEPLOYMENTS", "entrypoint", "devEntrypoint", js.replace("export default", "return"))((c) => c, bindings, DEPLOYMENTS, "prod.ts", "dev.ts");
  const dev = cfg.worker({ mode: "dev" }), prod = cfg.worker({ mode: "production" });
  ok(JSON.stringify(prod) === JSON.stringify({ name: "sagebrush-linux", compatibilityDate: "2026-10-01", entrypoint: "prod.ts", domains: ["linux.sagebrush.space"], workersDev: false, previewUrls: false,
    env: { LINUX_ASSETS: { type: "r2", name: "sagebrush-linux" }, LINUX_ASSET_HMAC: { type: "secret" }, APP_ORIGIN: { type: "text", value: "https://sagebrush.space" }, RELAY_ORIGIN: { type: "text", value: "wss://relay.sagebrush.space" } } }), "production's Worker, whole: its name, domain, entry and four bindings", prod);
  ok(JSON.stringify(dev) === JSON.stringify({ name: "sagebrush-linux-dev", compatibilityDate: "2026-10-01", entrypoint: "dev.ts", domains: ["linux-dev.sagebrush.space"], workersDev: false, previewUrls: false,
    env: { LINUX_ASSETS: { type: "r2", name: "sagebrush-linux-dev" }, LINUX_ASSET_HMAC: { type: "secret" }, APP_ORIGIN: { type: "text", value: "https://dev.sagebrush.space" }, RELAY_ORIGIN: { type: "text", value: "wss://relay-dev.sagebrush.cloud" }, RELAY_BY_QUERY: { type: "text", value: "1" }, RELAY_INSTALLS: { type: "text", value: "1" } } }), "DEV's Worker, whole", dev);
  for (const mode of ["", "prod", "staging", undefined]) { let threw = false; try { cfg.worker({ mode }); } catch { threw = true; } ok(threw, `mode ${JSON.stringify(mode)}: refused`); }
}
console.log(`${count - failures}/${count} passed`);
process.exit(failures ? 1 : 0);
