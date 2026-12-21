// The one-line installer (host/install.sh) against a local release folder: the manifest's signature checked against the
// release key (OpenSSL 3), the executable refused unless the signed manifest names its sha256, then `sagebrush-host
// install --update-url B` run with the person's options. The release key in a copy of the script is the test's own.
//   bun host/test/test-install-sh.mjs
// ci: checks.1 order=69 runner=bun
import { generateKeyPairSync, createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { RELEASE_PUBLIC_KEY } from "../src/release/key.ts";
import { FORMAT, signManifest } from "../src/release/upgrade.ts";
import { check, tempHome } from "./kit.mjs";

const { ok, done } = check("install-sh");
const keyOf = () => { const { privateKey, publicKey } = generateKeyPairSync("ed25519"); return { privateKey, raw: Buffer.from(publicKey.export({ format: "jwk" }).x, "base64url").toString("base64") }; };
const K = keyOf(), OTHER = keyOf();
const src = readFileSync(new URL("../install.sh", import.meta.url), "utf8");
ok(src.includes(`RELEASE_KEY=${RELEASE_PUBLIC_KEY}\n`), "the script's release key is the host's");
const home = tempHome("sbinst-");
const script = join(home, "install.sh");
writeFileSync(script, src.replace(`RELEASE_KEY=${RELEASE_PUBLIC_KEY}`, `RELEASE_KEY=${K.raw}`));
const arch = { x64: "x64", arm64: "arm64" }[process.arch], plat = `${process.platform}-${arch}`, E = `sagebrush-host-${plat}`;
// (a stand-in executable: it records how it was run)
const stub = Buffer.from(`#!/bin/sh\necho "$@" > "$HOME/install-args"\n`);
const sha = (b) => createHash("sha256").update(b).digest("hex");
const release = {};
const publish = ({ exe = stub, named = exe, key = K, name = E } = {}) => {
  const m = Buffer.from(JSON.stringify({ format: FORMAT, version: "0.1.4", created: "2026-12-21T00:00:00Z", files: { [plat]: { name, sha256: sha(named), size: named.length } } }, null, 1) + "\n");
  Object.assign(release, { "manifest.json": m, "manifest.sig": signManifest(m, key.privateKey) + "\n", [E]: exe });
};
const srv = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(req) { const n = new URL(req.url).pathname.slice(1); return n in release ? new Response(release[n]) : new Response("no", { status: 404 }); } });
const B = `http://127.0.0.1:${srv.port}`;
// (async: the release folder is served by this same process)
const run = async (args = [], env = {}) => {
  rmSync(join(home, "install-args"), { force: true });
  const p = Bun.spawn(["sh", script, ...args], { env: { HOME: home, PATH: process.env.PATH, ...env }, stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  return { code, out: out + err, args: existsSync(join(home, "install-args")) ? readFileSync(join(home, "install-args"), "utf8").trim() : null };
};
publish();
let r = await run([B, "--no-start", "--relay", "wss://relay.example/x"]);
ok(r.code === 0 && /signature OK/.test(r.out) && /sha256 OK/.test(r.out), "a signed release: the signature and the sha256 check out", r.out);
ok(r.args === `install --update-url ${B} --no-start --relay wss://relay.example/x`, "it runs install with the release URL and the person's options", r.args);
publish({ key: OTHER });
r = await run([B, "--no-start"]);
ok(r.code !== 0 && /signature doesn't match/.test(r.out) && r.args === null, "a manifest signed by another key: refused, nothing run", r.out);
publish({ named: Buffer.from("other bytes") });
r = await run([B, "--no-start"]);
ok(r.code !== 0 && /isn't the manifest's/.test(r.out) && r.args === null, "an executable whose sha256 the manifest doesn't name: refused, nothing run", r.out);
publish({ name: "sagebrush-host-other" });
r = await run([B, "--no-start"]);
ok(r.code !== 0 && /names no/.test(r.out) && r.args === null, "a manifest without this platform's executable: refused");
publish();
release["manifest.sig"] = "AAAA\n";
r = await run([B, "--no-start"]);
ok(r.code !== 0 && r.args === null, "a broken signature: refused", r.out);
publish();
r = await run([B.replace("127.0.0.1", "example.invalid")]);
ok(r.code !== 0 && /must be https/.test(r.out), "a plain-http release URL that isn't this computer: refused");
r = await run([]);
ok(r.code !== 0 && /usage/.test(r.out), "no release URL: the usage");
// (no OpenSSL that checks Ed25519: a PATH without openssl)
const bin = join(home, "bin");
mkdirSync(bin, { recursive: true });
for (const t of ["sh", "curl", "uname", "sha256sum", "shasum", "cut", "grep", "mktemp", "rm", "chmod", "cat", "wc", "date", "base64", "od", "printf"]) {
  const p = Bun.which(t); if (p) symlinkSync(p, join(bin, t));
}
r = await run([B, "--no-start"], { PATH: bin });
ok(r.code === 0 && /relying on HTTPS/.test(r.out) && r.args?.startsWith("install"), "no OpenSSL: it says it relies on HTTPS for this first download, and goes on", r.out);
r = await run([B, "--no-start"], { PATH: bin, SB_REQUIRE_SIGNATURE: "1" });
ok(r.code !== 0 && /SB_REQUIRE_SIGNATURE/.test(r.out) && r.args === null, "unless SB_REQUIRE_SIGNATURE=1: then it refuses");
srv.stop(true);
done();
