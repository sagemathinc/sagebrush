// The SIZE packet against a real extracted download (web/cloud/portable/build/size-packet.ts): a small release fixture is
// assembled by the real assemble.ts (a stand-in binary with its provenance), packed, extracted, and the packet's file
// count and bytes must equal a walk of the extracted tree (MANIFEST.json included, once); the engines' parts must add
// up to their group; the provenance must keep the server's own commits apart from the assets'.
//   bun web/cloud/portable/test/size-packet.ts <run dir>
import { mkdirSync, readdirSync, rmSync, statSync, writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const run = process.argv[2];
if (!run) throw new Error("usage: size-packet.ts <run dir>");
rmSync(run, { recursive: true, force: true });
mkdirSync(run, { recursive: true });
let failures = 0, count = 0;
const ok = (c: unknown, what: string) => {
  count++;
  if (!c) {
    failures++;
    console.log("FAIL", what);
  }
};
const here = join(import.meta.dir, "..");
const put = (p: string, body: string | Uint8Array) => {
  mkdirSync(join(p, ".."), { recursive: true });
  writeFileSync(p, body);
};
// ---- the release fixture, as build-release.sh lays one out
const rel = join(run, "release"), ENGINE = "0123456789abcdef0123";
const ASSET_CLOUD = "a".repeat(40), ASSET_CORE = "b".repeat(40);
put(join(rel, "RELEASE.json"), JSON.stringify({ n: 7, core: ASSET_CORE }));
put(join(rel, "MANIFEST.json"), JSON.stringify({ cloud: ASSET_CLOUD, core: ASSET_CORE, engine: ENGINE }));
const assets = join(rel, "prod/output/v0/workers/default/assets");
put(join(assets, "index.html"), "<h1>home</h1>");
put(join(assets, "lib/core.src.0123456789abcdef.json"), "{}");
put(join(assets, "dup1.txt"), "same");
put(join(assets, "dup2.txt"), "same");
put(join(assets, "_headers"), "/*\n  X-A: 1\n");
const eng = join(rel, "engine", ENGINE);
put(join(eng, "manifest.json"), "{}");
put(join(eng, "sagebrush-engine.wasm"), new Uint8Array(3000).fill(1));
put(join(eng, "sagebrush-worker.js"), "worker();");
put(join(eng, "lib/x.json"), "{\"x\":1}");
put(join(eng, "sagebrush-notebook.js"), "nb();");
// ---- a stand-in binary, with its provenance as compile.ts writes it
const bin = join(run, "bin", "sagebrush-server");
put(bin, new Uint8Array(5000).fill(9));
const SERVER_CLOUD = "c".repeat(40), SERVER_CORE = "d".repeat(40);
writeFileSync(`${bin}.build.json`, JSON.stringify({ cloud: SERVER_CLOUD, core: SERVER_CORE, bun: Bun.version, compile: { target: "bun" } }));
put(join(run, "RUNBOOK.md"), "# q");
put(join(run, "LICENSE.md"), "l");
const out = join(run, "out");
mkdirSync(out);
const a = spawnSync(process.execPath, [join(here, "build/assemble.ts"), "--release", rel, "--binary", bin, "--runbook", join(run, "RUNBOOK.md"), "--license", join(run, "LICENSE.md"), "--out", out], { encoding: "utf8" });
ok(a.status === 0, `assemble.ts on the fixture (${a.stderr.slice(-300)})`);
const tarball = readdirSync(out).find((f) => f.endsWith(".tar.zst"))!;
// ---- extracted, as a user would
const x = join(run, "x");
mkdirSync(x);
writeFileSync(join(run, "a.tar"), Bun.zstdDecompressSync(readFileSync(join(out, tarball))));
ok(spawnSync("tar", ["-xf", join(run, "a.tar"), "-C", x]).status === 0, "the download extracts");
const root = join(x, readdirSync(x)[0]);
let walkFiles = 0, walkBytes = 0;
const walk = (d: string) => {
  for (const n of readdirSync(d)) {
    const f = join(d, n), st = statSync(f);
    if (st.isDirectory()) walk(f);
    else {
      walkFiles++;
      walkBytes += st.size;
    }
  }
};
walk(root);
const figures = join(run, "figures.json");
writeFileSync(figures, JSON.stringify({ coldReadyMs: 1 }));
const baseline = join(run, "baseline");
writeFileSync(baseline, new Uint8Array(4000));
const p = spawnSync(process.execPath, [join(here, "build/size-packet.ts"), "--artifact", join(out, tarball), "--extracted", root, "--baseline", baseline, "--figures", figures], { encoding: "utf8" });
ok(p.status === 0, `size-packet.ts runs (${p.stderr.slice(-300)})`);
const pk = JSON.parse(p.stdout);
ok(pk.sizes.files === walkFiles && pk.sizes.extracted_bytes === walkBytes, `the packet's files and bytes are the extracted tree's, MANIFEST.json included (${pk.sizes.files}/${walkFiles} files, ${pk.sizes.extracted_bytes}/${walkBytes} bytes)`);
ok(pk.sizes.groups["docs and MANIFEST"].files === 4, "MANIFEST.json counted once, with LICENSE.md, RUNBOOK.md and install-site.sh");
ok((statSync(join(root, "install-site.sh")).mode & 0o777) === 0o755 && readFileSync(join(root, "install-site.sh"), "utf8") === readFileSync(join(here, "install-site.sh"), "utf8"), "the site installer is in the download, as it is here, and can be run");
ok(pk.sizes.engines_by_part.adds_up_to_group && pk.sizes.engines_by_part.parts.wasm.bytes === 3000 && pk.sizes.engines_by_part.parts.lib.objects === 1 && pk.sizes.engines_by_part.parts.workers.objects === 1, `the engines by part add up to their group (${JSON.stringify(pk.sizes.engines_by_part.parts)})`);
ok(pk.provenance.server.cloud === SERVER_CLOUD && pk.provenance.server.core === SERVER_CORE && pk.provenance.assets.cloud === ASSET_CLOUD && pk.provenance.assets.core === ASSET_CORE, "the server's own commits and the assets' are recorded apart");
ok(pk.duplicates.list.some((d: { paths: string[] }) => d.paths.includes("share/site/dup1.txt") && d.paths.includes("share/site/dup2.txt")), "duplicate content is listed");
ok(pk.sizes.binary_bytes === 5000 && pk.sizes.empty_entry_compile_baseline_bytes === 4000, "the binary beside the baseline");
console.log(`${count - failures}/${count} checks passed`);
process.exit(failures ? 1 : 0);
