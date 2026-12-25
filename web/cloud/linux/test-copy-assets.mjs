// ci: web-sync.11 order=62 runner=bun
// copy-assets.mjs: the Linux origin's files from one deployment's bucket to another's, only as listed (size and sha256),
// each read back; and cloudflare.config.ts, whose two modes are ./deployments.ts's names and nothing of each other's.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { copyAssets } from "./copy-assets.mjs";
import { DEPLOYMENTS } from "./deployments.ts";
import { FRAME_ASSETS, keyOf } from "./src/assets.ts";

let failures = 0, count = 0;
const ok = (c, msg, detail) => { count++; console.log((c ? "ok   " : "FAIL ") + msg + (detail !== undefined && !c ? "  " + JSON.stringify(detail).slice(0, 400) : "")); if (!c) failures++; };
const DEV = DEPLOYMENTS.dev.bucket, PROD = DEPLOYMENTS.prod.bucket;

// (stand-ins: three files, two buckets, and cf's `r2 objects get` and `put`)
const bytes = { "a/one.mjs": "one", "two.wasm": "two two", "a/three.gz": "three" };
const assets = Object.fromEntries(Object.entries(bytes).map(([p, b]) => [p, { type: `type/${p.at(-1)}`, size: b.length, sha256: createHash("sha256").update(b).digest("hex") }]));
function world(over = {}) {
  const w = { [DEV]: new Map(Object.entries(bytes).map(([p, b]) => [keyOf(p), b])), [PROD]: new Map(), puts: [], said: [], types: new Map() };
  w.cf = async (args, out) => {
    const [, , verb, key] = args, bucket = args[args.indexOf("--bucket-name") + 1];
    if (args[0] !== "r2" || args[1] !== "objects") throw new Error(args.join(" "));
    if (verb === "get") { if (!w[bucket].has(key)) return 1; writeFileSync(out, w[bucket].get(key)); return 0; }
    if (verb !== "put") throw new Error(verb);
    w.puts.push([bucket, key]);
    if (over.put) { const r = over.put(w, bucket, key); if (r !== undefined) return r; }
    w[bucket].set(key, readFileSync(args[args.indexOf("--file") + 1], "utf8"));
    w.types.set(key, args[args.indexOf("--content-type") + 1]);
    return 0;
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
ok((await w.run("dev")).join() === "two.wasm", "a write that fails: said");
w = world(); w[PROD].set("two.wasm", "two twO"); w[PROD].set("a--one.mjs", "one");
bad = await w.run(null);
ok(bad.join() === "two.wasm,a/three.gz" && w.puts.length === 0 && w.said.some((s) => /^WRONG +two\.wasm/.test(s)) && w.said.some((s) => /^MISSING +a\/three\.gz/.test(s)), "check: says what is wrong or missing, writes nothing", w.said);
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
