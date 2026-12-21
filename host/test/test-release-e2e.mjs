// A release, end to end, with real executables (host/build.ts, this computer's platform, trusting a test key): adopt
// 0.1.1 into a host folder; run it under a stand-in service (restart on exit, SB_HOST_SERVICE=1, as the units and the
// Docker entrypoint do); publish 0.1.2 with a signed manifest; `sagebrush-host upgrade --check` downloads it, `upgrade
// --now` restarts into it and the new version marks itself healthy; `rollback` goes back to 0.1.1.
//   bun host/test/test-release-e2e.mjs
// ci: checks.1 order=70 runner=bun
import { generateKeyPairSync, createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { buildHost } from "../build.ts";
import { FORMAT, exeOf, linkVersion, layout, platformKey, readNote, readPending, signManifest } from "../src/release/upgrade.ts";
import { check, spawnTracked, tempHome, until } from "./kit.mjs";

const { ok, done } = check("release-e2e");
const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const testKey = Buffer.from(publicKey.export({ format: "jwk" }).x, "base64url").toString("base64");
const recovery = Buffer.from(generateKeyPairSync("ed25519").publicKey.export({ format: "jwk" }).x, "base64url").toString("base64");
const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
const home = tempHome("sbrel-"), out = join(home, "build"), dir = join(home, "host");
const keys = { active: testKey, recovery };
const [v1] = buildHost({ version: "0.1.1", out: join(out, "1"), targets: [platformKey()], keys });
const [v2] = buildHost({ version: "0.1.2", out: join(out, "2"), targets: [platformKey()], keys });
const exec = async (bin, args, env = {}) => {
  const p = Bun.spawn([bin, ...args], { env: { HOME: home, PATH: process.env.PATH, ...env }, stdout: "pipe", stderr: "pipe" });
  const [o, e, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  return { code, out: o + e };
};
let r = await exec(v1, ["version"]);
ok(r.out.trim() === "0.1.1", "the build is stamped with its version", r.out);
r = await exec(v1, ["adopt", "--dir", dir]);
ok(r.code === 0 && linkVersion(layout(dir).current) === "0.1.1" && existsSync(exeOf(dir, "0.1.1")), "adopt copies the executable into the host's folder and makes it current", r.out);
r = await exec(v1, ["adopt", "--dir", dir, "--if-newer"]);
ok(r.code === 0 && /isn't newer/.test(r.out), "adopt --if-newer: not again over the same version", r.out);

// (the release folder)
const bytes = readFileSync(v2), name = `sagebrush-host-${platformKey()}`;
const m = Buffer.from(JSON.stringify({ format: FORMAT, channel: "dev", version: "0.1.2", created: iso(Date.now() - 60_000), valid_until: iso(Date.now() + 86_400_000), files: { [platformKey()]: { name, sha256: createHash("sha256").update(bytes).digest("hex"), size: bytes.length } } }, null, 1) + "\n");
const release = { "manifest.json": m, "manifest.sig": signManifest(m, privateKey), [name]: bytes };
const srv = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(req) { const n = new URL(req.url).pathname.slice(1); return n in release ? new Response(release[n]) : new Response("no", { status: 404 }); } });
const B = `http://127.0.0.1:${srv.port}`;

// (a stand-in service: bin/current run, started again whenever it exits, as Restart=always does)
const starts = [];
let stopping = false, child = null;
const start = () => {
  child = spawnTracked(layout(dir).current, ["run", "--dir", dir, "--port", "0", "--update-url", B], { env: { HOME: home, PATH: process.env.PATH, SB_HOST_SERVICE: "1" } });
  let text = "";
  child.stdout.on("data", (d) => { text += d; });
  child.stderr.on("data", (d) => { text += d; });
  starts.push({ get text() { return text; } });
  child.on("exit", (code) => { starts.at(-1).code = code; if (!stopping) setTimeout(start, 200); });
};
start();
const status = async () => (await exec(layout(dir).current, ["upgrade", "--status", "--dir", dir])).out;
await until(async () => /0\.1\.1 on/.test(await status()), 15000, 200);
ok(/sagebrush-host 0\.1\.1 on .*under its service/.test(await status()), "0.1.1 is running under the service", await status());
ok(/agents\/#pair=/.test(starts[0].text), "it printed its pairing link, the pairing in the fragment", starts[0].text.slice(0, 300));
r = await exec(layout(dir).current, ["upgrade", "--check", "--dir", dir]);
ok(/ready 0\.1\.2/.test(r.out) && existsSync(exeOf(dir, "0.1.2")), "upgrade --check: the signed 0.1.2 is downloaded and ready", r.out);
ok(linkVersion(layout(dir).current) === "0.1.1", "and nothing is installed yet");
r = await exec(layout(dir).current, ["upgrade", "--now", "--no-wait", "--dir", dir]);
ok(r.code === 0 && /Upgrading 0\.1\.1 → 0\.1\.2/.test(r.out), "upgrade --now: the host drains and restarts", r.out);
await until(async () => /0\.1\.2 on/.test(await status()), 20000, 250);
ok(/sagebrush-host 0\.1\.2 on/.test(await status()) && starts[0].code === 75, "the service started 0.1.2 after the old one's exit 75", { code: starts[0].code });
await until(() => !readPending(dir), 10000, 100);
ok(!readPending(dir) && readNote(dir)?.kind === "upgraded" && /from 0\.1\.1 to 0\.1\.2/.test(readNote(dir).text), "0.1.2 came up healthy: the pending upgrade ended with a note");
ok(linkVersion(layout(dir).current) === "0.1.2" && linkVersion(layout(dir).previous) === "0.1.1", "current is 0.1.2, previous 0.1.1");
r = await exec(layout(dir).current, ["rollback", "--now", "--no-wait", "--dir", dir]);
ok(r.code === 0 && /Rolling back 0\.1\.2 → 0\.1\.1/.test(r.out), "rollback --now", r.out);
await until(async () => /0\.1\.1 on/.test(await status()), 20000, 250);
ok(/sagebrush-host 0\.1\.1 on/.test(await status()) && linkVersion(layout(dir).current) === "0.1.1", "0.1.1 runs again");
r = await exec(layout(dir).current, ["upgrade", "--check", "--dir", dir]);
ok(/ready 0\.1\.2/.test(r.out), "the newer release is still offered (a person's rollback isn't a failed upgrade)", r.out);
stopping = true;
child?.kill("SIGTERM");
await until(() => starts.at(-1).code !== undefined, 5000);
srv.stop(true);
done();
