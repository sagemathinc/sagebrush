// The self-hosted server's download, laid out and packed from a release build (scripts/deploy/build-release.sh, the
// one the deploys use) and the compiled binary (compile.ts):
//   sagebrush-server-n<N>-linux-x64/
//     bin/sagebrush-server            the compiled server and CLI (Bun and SQLite inside)
//     share/site/                     the site's static assets: the release's prod/ build, unchanged
//     share/site-manifest.json        each asset's sha256, size and content type (assets.ts serves from it)
//     share/engines/                  the release's engine as the disk bucket the ENGINES binding reads (r2-disk.ts,
//                                     keys engine/<id>/<file>), filled through its own put and sealed, opened read-only
//     LICENSE.md, RUNBOOK.md, install-site.sh (RUNBOOK's short way: the steps by one command)
//     MANIFEST.json                   every other file's sha256 and size; the assets' release and commits; the server's
//                                     own commits and compile options; Bun's version; how it was packed
// then sagebrush-server-n<N>-linux-x64.tar.zst (a fixed order, owner and mtime) and its .sha256.
// Nothing is fetched: the release build already holds the engine and the site's package sets; a reference the
// artifact doesn't hold is found by the offline closure test (test/artifact-offline.ts), which fails the build.
//   bun web/cloud/portable/build/assemble.ts --release DIR --binary FILE --runbook FILE --license FILE --out DIR
import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, join, relative } from "node:path";
import { spawnSync } from "node:child_process";
import { buildAssetManifest } from "../asset-manifest.ts";
import { PortableDiskBucket } from "../r2-disk.ts";

const arg = (k: string) => {
  const i = process.argv.indexOf(`--${k}`);
  const v = i >= 0 ? process.argv[i + 1] : undefined;
  if (!v) throw new Error(`--${k} is required`);
  return v;
};
const release = arg("release"), binary = arg("binary"), outDir = arg("out");
// (the server's own provenance, from compile.ts; the release's fields below are the assets')
const server = JSON.parse(readFileSync(`${binary}.build.json`, "utf8")) as { cloud: string; core: string; bun: string };
if (server.bun !== Bun.version) throw new Error(`the binary was compiled with Bun ${server.bun}, this is ${Bun.version}`);
const rel = JSON.parse(readFileSync(join(release, "RELEASE.json"), "utf8")) as { n: number; core: string };
const rm = JSON.parse(readFileSync(join(release, "MANIFEST.json"), "utf8")) as { cloud: string; core: string; engine: string };
if (rm.core !== rel.core) throw new Error("the release's MANIFEST.json and RELEASE.json disagree on core");
const name = `sagebrush-server-n${rel.n}-linux-x64`;
const root = join(outDir, name);
if (existsSync(root)) throw new Error(`${root} exists`);
mkdirSync(join(root, "bin"), { recursive: true });
mkdirSync(join(root, "share"), { recursive: true });

// ---- the binary, the site, the engine
copyFileSync(binary, join(root, "bin", "sagebrush-server"));
spawnSync("chmod", ["0755", join(root, "bin", "sagebrush-server")]);
const assets = join(release, "prod", "output", "v0", "workers", "default", "assets");
cpSync(assets, join(root, "share", "site"), { recursive: true, verbatimSymlinks: true });
writeFileSync(join(root, "share", "site-manifest.json"), JSON.stringify(await buildAssetManifest(join(root, "share", "site"))));
{
  // (deterministic: the same release makes the same bucket, byte for byte, in every build)
  const engines = new PortableDiskBucket(join(root, "share", "engines"), { deterministic: { uploaded: 0 } });
  const src = join(release, "engine", rm.engine);
  const put = async (dir: string) => {
    for (const n of readdirSync(dir).sort()) {
      const f = join(dir, n);
      const st = lstatSync(f);
      if (st.isSymbolicLink()) throw new Error(`a symlink in the engine: ${f}`);
      if (st.isDirectory()) await put(f);
      else if (st.isFile()) await engines.put(`engine/${rm.engine}/${relative(src, f)}`, Bun.file(f).stream());
      else throw new Error(`not a file or a directory in the engine: ${f}`);
    }
  };
  await put(src);
  engines.seal();
}
copyFileSync(arg("license"), join(root, "LICENSE.md"));
copyFileSync(arg("runbook"), join(root, "RUNBOOK.md"));
copyFileSync(join(import.meta.dir, "..", "install-site.sh"), join(root, "install-site.sh"));
chmodSync(join(root, "install-site.sh"), 0o755);

// ---- MANIFEST.json: every file (no symlink, nothing but files and directories)
const files: Record<string, { sha256: string; size: number }> = {};
const walk = async (dir: string) => {
  for (const n of readdirSync(dir).sort()) {
    const f = join(dir, n);
    const st = lstatSync(f);
    if (st.isSymbolicLink()) throw new Error(`a symlink in the artifact: ${relative(root, f)}`);
    if (st.isDirectory()) await walk(f);
    else if (st.isFile()) {
      const h = createHash("sha256");
      for await (const c of Bun.file(f).stream()) h.update(c);
      files[relative(root, f)] = { sha256: h.digest("hex"), size: st.size };
    } else throw new Error(`not a file or a directory: ${relative(root, f)}`);
  }
};
await walk(root);
const zstdVersion = spawnSync("zstd", ["--version"], { encoding: "utf8" }).stdout?.trim() || null;
const manifest = {
  v: 1, name,
  /** the release build the site's assets and the engine come from (asset provenance) */
  assets: { n: rel.n, cloud: rm.cloud, core: rm.core, engine: rm.engine },
  /** the compiled server: its own source commits and compile options (compile.ts) */
  server,
  target: "linux-x64", bun: Bun.version,
  pack: { tar: "GNU tar --sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner --format=posix (atime/ctime dropped)", zstd: zstdVersion ? `${zstdVersion}, -19 -T0` : `Bun.zstdCompress level 19 (no zstd binary here)` },
  files,
};
writeFileSync(join(root, "MANIFEST.json"), JSON.stringify(manifest, null, 1) + "\n");

// ---- the tarball: fixed order, owner and mtime; then zstd
const tar = join(outDir, `${name}.tar`);
const t = spawnSync("tar", ["--sort=name", "--mtime=@0", "--owner=0", "--group=0", "--numeric-owner", "--format=posix", "--pax-option=exthdr.name=%d/PaxHeaders/%f,delete=atime,delete=ctime", "-C", outDir, "-cf", tar, name], { encoding: "utf8" });
if (t.status !== 0) throw new Error("tar failed: " + t.stderr);
const zst = `${tar}.zst`;
if (zstdVersion) {
  const z = spawnSync("zstd", ["-19", "-T0", "-q", "-f", tar, "-o", zst], { encoding: "utf8" });
  if (z.status !== 0) throw new Error("zstd failed: " + z.stderr);
} else writeFileSync(zst, Bun.zstdCompressSync(readFileSync(tar), { level: 19 }));
rmSync(tar);
const h = createHash("sha256");
for await (const c of Bun.file(zst).stream()) h.update(c);
const sum = h.digest("hex");
writeFileSync(`${zst}.sha256`, `${sum}  ${basename(zst)}\n`);
console.log(JSON.stringify({ artifact: zst, sha256: sum, bytes: lstatSync(zst).size, files: Object.keys(files).length + 1, assets: manifest.assets, server: { cloud: server.cloud, core: server.core }, bun: Bun.version }));
