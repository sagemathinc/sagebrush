#!/usr/bin/env node
// ci: checks.6 order=62
// scripts/bun-runtimes.mjs: a Bun that isn't the pinned one is refused before it is used. No network, no Bun needed.
//   node scripts/test-bun-runtimes.mjs
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { checkBun, executableIn, runtime, RUNTIMES, VERSION } from "./bun-runtimes.mjs";

const here = fileURLToPath(new URL(".", import.meta.url)), dir = mkdtempSync(join(tmpdir(), "sb-runtimes-"));
const sum = (b) => createHash("sha256").update(b).digest("hex");
let n = 0;
const ok = (c, what) => { assert.ok(c, what); n++; };
try {
  // a .tgz like npm's, its Bun a small text
  const pack = (text) => {
    const at = mkdtempSync(join(dir, "p-"));
    mkdirSync(join(at, "package", "bin"), { recursive: true });
    writeFileSync(join(at, "package", "README.md"), "x".repeat(700));
    writeFileSync(join(at, "package", "bin", "bun"), text);
    return execFileSync("tar", ["czf", "-", "-C", at, "package"]);
  };
  const good = pack("#!/bin/sh\necho hello\n"), name = "bun-test", asked = [];
  ok(executableIn(good).toString() === "#!/bin/sh\necho hello\n", "the executable of the package");
  RUNTIMES[name] = [sum(good), sum(executableIn(good))];
  const from = (b) => async (url) => (asked.push(url), b);
  const r = await runtime(name, from(good));
  ok(readFileSync(r.file, "utf8") === "#!/bin/sh\necho hello\n" && execFileSync(r.file, { encoding: "utf8" }) === "hello\n", "the pinned one is given, and starts");
  ok(asked[0] === `https://registry.npmjs.org/@oven/bun-test/-/bun-test-${VERSION}.tgz`, asked[0]);
  r.remove();
  ok(!existsSync(r.file), "and goes");
  const left = () => readdirSync(tmpdir()).filter((f) => f.startsWith("sagebrush-bun-runtime-")).length, before = left();
  await assert.rejects(runtime(name, from(pack("#!/bin/sh\necho other\n"))), /isn't the file whose sha256 is/); n++;
  // (one byte changed: in the file as it comes, and in the executable of a file whose own sum is the pinned one)
  const flip = (b, at) => { const c = Buffer.from(b); c[at] ^= 1; return c; };
  for (const at of [0, 9, good.length >> 1, good.length - 1]) { await assert.rejects(runtime(name, from(flip(good, at))), /isn't the file whose sha256 is/); n++; }
  RUNTIMES[name] = [sum(good), sum(flip(executableIn(good), 12))];
  await assert.rejects(runtime(name, from(good)), /the Bun in .* isn't the one/); n++;
  await assert.rejects(runtime("bun-linux-mips"), /no sums/); n++;
  ok(left() === before, "nothing of a refused one is written");
  // the Bun on the PATH: refused without being started
  const bin = join(dir, "bin"), ran = join(dir, "ran");
  mkdirSync(bin);
  writeFileSync(join(bin, "bun"), `#!/bin/sh\ntouch ${ran}\necho ${VERSION}\n`, { mode: 0o755 });
  assert.throws(() => checkBun(bin), /isn't Bun .* as released/); n++;
  assert.throws(() => checkBun(join(dir, "none")), /no bun on the PATH/); n++;
  const cli = spawnSync(process.execPath, [join(here, "bun-runtimes.mjs")], { env: { PATH: bin }, encoding: "utf8" });
  ok(cli.status === 1 && /as released/.test(cli.stderr) && !existsSync(ran), "the command says so and fails, and it wasn't started");
  const build = spawnSync(process.execPath, [join(here, "build-cli.mjs"), "--bun"], { env: { PATH: `${bin}:/usr/bin:/bin` }, encoding: "utf8" });
  ok(build.status !== 0 && /as released/.test(build.stderr) && !existsSync(ran), "build-cli.mjs --bun stops before it uses it");
  RUNTIMES[name] = [sum(good), sum(readFileSync(join(bin, "bun")))];
  ok(checkBun(bin).endsWith("/bun"), "a pinned one passes");
  // a program for a release has its native engine
  const none = spawnSync(process.execPath, [join(here, "build-cli.mjs"), "--bun", "--target=x86_64-pc-windows-msvc"], { env: { PATH: bin + ":/usr/bin:/bin" }, encoding: "utf8" });
  ok(none.status !== 0, "no program for Windows, which has no native engine");
  // every target build-cli.mjs makes has its sums, and nothing there fetches a Bun by itself
  const cliText = readFileSync(join(here, "build-cli.mjs"), "utf8");
  for (const t of cliText.match(/"bun-[a-z0-9-]+"/g)) ok(RUNTIMES[t.slice(1, -1).replace("arm64", "aarch64")]?.every((s) => /^[0-9a-f]{64}$/.test(s)), `${t} has its sums`);
  ok(Object.keys(RUNTIMES).filter((t) => t !== name).length === 4 && /`--compile-executable-path=\$\{carried\.file\}`/.test(cliText), "four of them, and each program's is given");
  for (const w of ["release.yml", "native-addons.yml"]) {
    const text = readFileSync(join(here, "..", ".github", "workflows", w), "utf8");
    for (const [i, part] of text.split("oven-sh/setup-bun@").slice(1).entries()) {
      const first = part.split("\n").find((l) => /^\s*(- run: |run: )?(node scripts\/bun-runtimes\.mjs|.*\b(bun|bunx) |.*build-cli\.mjs)/.test(l) && !/^\s*(- name|#|bun-version)/.test(l));
      ok(/node scripts\/bun-runtimes\.mjs/.test(first ?? ""), `${w}, setup-bun ${i + 1}: checked before it is used (${first?.trim()})`);
    }
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log(`bun runtimes: ${n} checks pass`);
