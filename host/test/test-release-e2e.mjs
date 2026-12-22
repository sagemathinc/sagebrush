// A release, end to end, with real executables (host/build.ts, this computer's platform, trusting a test key): adopt
// 0.1.1 into a host folder; run it under a stand-in service (restart on exit, SB_HOST_SERVICE=1, as the units and the
// Docker entrypoint do); publish 0.1.2 with a signed manifest; `sagebrush-host upgrade --check` downloads it, `upgrade
// --now` restarts into it and the new version marks itself healthy; `rollback` goes back to 0.1.1.
//   bun host/test/test-release-e2e.mjs
// ci: checks.1 order=70 runner=bun
import { generateKeyPairSync, createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildHost } from "../build.ts";
import { FORMAT, exeOf, linkVersion, layout, platformKey, readFailed, readNote, readPending, signManifest, switchTo, writePending } from "../src/release/upgrade.ts";
import { serviceOwner, unitPath } from "../src/release/service.ts";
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
const exec = async (bin, args, env = {}, cwd = undefined) => {
  const p = Bun.spawn([bin, ...args], { cwd, env: { HOME: home, PATH: process.env.PATH, ...env }, stdout: "pipe", stderr: "pipe" });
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

// ---- with no host running
r = await exec(layout(dir).current, ["rollback", "--status", "--dir", dir]);
ok(r.code !== 0 && /No sagebrush-host is running/.test(r.out) && linkVersion(layout(dir).current) === "0.1.1", "rollback --status with no host running: says so, read only (nothing switched)", r.out);
// (a new version that rejects the service's options still counts its starts, and is rolled back after the last)
switchTo(dir, "0.1.2");
writePending(dir, { from: "0.1.1", to: "0.1.2", attempts: 0, at: Date.now() });
for (let i = 1; i <= 3; i++) r = await exec(layout(dir).current, ["run", "--dir", dir, "--no-such-option"]);
ok(linkVersion(layout(dir).current) === "0.1.1" && readFailed(dir).includes("0.1.2") && !readPending(dir), "a pending version that exits on its options at every start is still rolled back on its third start, and remembered as failed", { current: linkVersion(layout(dir).current), failed: readFailed(dir), out: r.out });

// ---- install and uninstall (systemd --user; no service started: --no-start, and a stand-in systemctl)
if (process.platform === "linux") {
  const caller = join(home, "caller"), dirI = join(home, "inst"), unit = unitPath("sagebrush-host", home);
  mkdirSync(caller, { recursive: true });
  r = await exec(v1, ["install", "--no-start", "--dir", "inst", "--work", "./project"], {}, home);
  const cfgOf = (d) => JSON.parse(readFileSync(join(d, "config.json"), "utf8"));
  ok(r.code === 0 && existsSync(unit) && serviceOwner(readFileSync(unit, "utf8")) === dirI, "install: the unit is written for its host folder (a relative --dir from where it ran)", r.out);
  r = await exec(v1, ["install", "--no-start", "--dir", dirI, "--work", "./project"], { SB_CALLER_CWD: caller }, home);
  const args = cfgOf(dirI).data?.service?.args ?? [];
  ok(r.code === 0 && args.includes("--work") && args[args.indexOf("--work") + 1] === join(caller, "project"), "a relative --work is from the caller's folder (SB_CALLER_CWD), made absolute for the service", { args, out: r.out });
  // (a unit this installer didn't write, or another host's: refused, nothing changed)
  const foreign = join(home, ".config", "systemd", "user", "other.service"), theirs = "[Unit]\nDescription=someone else's\n[Service]\nExecStart=/usr/bin/true\n";
  writeFileSync(foreign, theirs);
  const dirJ = join(home, "inst2");
  r = await exec(v1, ["install", "--no-start", "--dir", dirJ, "--name", "other"]);
  ok(r.code !== 0 && readFileSync(foreign, "utf8") === theirs && !existsSync(dirJ), "install over a unit sagebrush-host didn't write: refused, the unit and the folder untouched", r.out);
  const before = readFileSync(unit, "utf8");
  r = await exec(v1, ["install", "--no-start", "--dir", dirJ]);
  ok(r.code !== 0 && /is the host in/.test(r.out) && readFileSync(unit, "utf8") === before && !existsSync(dirJ), "install over another host's unit (the same name): refused, nothing changed", r.out);
  // (a config.json that isn't one, or one a newer host wrote: refused, left as it is)
  const dirK = join(home, "inst3");
  mkdirSync(dirK, { recursive: true });
  for (const bad of ["not json {", JSON.stringify({ v: 99, data: { future: true } })]) {
    writeFileSync(join(dirK, "config.json"), bad);
    r = await exec(v1, ["install", "--no-start", "--dir", dirK, "--name", "k"]);
    ok(r.code !== 0 && readFileSync(join(dirK, "config.json"), "utf8") === bad && !existsSync(join(dirK, "versions")) && !existsSync(unitPath("k", home)), `install over a config.json it can't read (${bad.slice(0, 12)}): refused, left as it is`, r.out);
  }
  // (uninstall: only a host installed from that folder; a service that won't stop is left installed)
  r = await exec(v1, ["uninstall", "--dir", join(home, "nowhere")]);
  ok(r.code !== 0 && existsSync(unit), "uninstall from a folder with no host installed: refused, the default host's unit untouched", r.out);
  const stubs = join(home, "stubs");
  mkdirSync(stubs, { recursive: true });
  writeFileSync(join(stubs, "systemctl"), "#!/bin/sh\necho 'Failed to connect to bus' >&2\nexit 1\n", { mode: 0o755 });
  r = await exec(v1, ["uninstall", "--dir", dirI], { PATH: `${stubs}:${process.env.PATH}` });
  ok(r.code !== 0 && /didn't stop/.test(r.out) && existsSync(unit) && cfgOf(dirI).data?.service, "uninstall when the service won't stop: nothing removed, it says how to go on", r.out);
  writeFileSync(join(stubs, "systemctl"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  // (a wrong --name changes nothing: the installed service keeps its record, so it can still be uninstalled)
  r = await exec(v1, ["uninstall", "--dir", dirI, "--name", "sagebrush-hots"], { PATH: `${stubs}:${process.env.PATH}` });
  ok(r.code !== 0 && /installed as the service sagebrush-host/.test(r.out) && existsSync(unit) && cfgOf(dirI).data?.service?.name === "sagebrush-host", "uninstall with a name the folder isn't installed as: refused, the service and its record kept", r.out);
  // (one service per host folder: a second name while the first is installed would strand the first)
  r = await exec(v1, ["install", "--no-start", "--dir", dirI, "--name", "second"], { PATH: `${stubs}:${process.env.PATH}` });
  ok(r.code !== 0 && /already installed as the service sagebrush-host/.test(r.out) && !existsSync(unitPath("second", home)) && cfgOf(dirI).data?.service?.name === "sagebrush-host", "install of the same folder under a second name: refused, the first service and its record kept", r.out);
  r = await exec(v1, ["uninstall", "--dir", dirI], { PATH: `${stubs}:${process.env.PATH}` });
  ok(r.code === 0 && !existsSync(unit) && cfgOf(dirI).v === 1 && !cfgOf(dirI).data.service, "uninstall once it stops: the unit and the service's record removed", r.out);
  // (the same folder under another spelling is still the same folder: installed as work through a directory symlink,
  //  then again from inside it (--dir .) or through a relative path with .., under a second name: refused, work's
  //  record kept; work reinstalled and uninstalled through another spelling)
  const realL = join(home, "real", "hostL"), linkL = join(home, "hostL-link"), unitW = unitPath("work", home), PATH = `${stubs}:${process.env.PATH}`;
  mkdirSync(realL, { recursive: true });
  symlinkSync(realL, linkL);
  r = await exec(v1, ["install", "--no-start", "--dir", linkL, "--name", "work"], { PATH });
  ok(r.code === 0 && serviceOwner(readFileSync(unitW, "utf8")) === linkL && cfgOf(realL).data?.service?.name === "work", "install as work through a directory symlink", r.out);
  r = await exec(v1, ["install", "--no-start", "--dir", ".", "--name", "second"], { PATH }, linkL);
  ok(r.code !== 0 && /already installed as the service work/.test(r.out) && !existsSync(unitPath("second", home)) && cfgOf(realL).data?.service?.name === "work", "install again from inside it (--dir ., the real path) under a second name: refused, work's record kept", r.out);
  r = await exec(v1, ["install", "--no-start", "--dir", "../real/hostL", "--name", "second"], { PATH }, caller);
  ok(r.code !== 0 && /already installed as the service work/.test(r.out) && !existsSync(unitPath("second", home)) && cfgOf(realL).data?.service?.name === "work", "install again through a relative path with .. under a second name: refused, work's record kept", r.out);
  r = await exec(v1, ["uninstall", "--dir", realL, "--name", "second"], { PATH });
  ok(r.code !== 0 && existsSync(unitW) && cfgOf(realL).data?.service?.name === "work", "uninstall of the second name: refused, work's unit and record kept", r.out);
  r = await exec(v1, ["install", "--no-start", "--dir", realL, "--name", "work"], { PATH });
  ok(r.code === 0 && cfgOf(realL).data?.service?.name === "work" && existsSync(unitW), "install as work again through the real path: the same folder's own service, replaced", r.out);
  r = await exec(v1, ["uninstall", "--dir", "../hostL-link", "--name", "work"], { PATH }, caller);
  ok(r.code === 0 && !existsSync(unitW) && !cfgOf(realL).data.service, "uninstall of work through the symlink, by a relative path with ..: the unit and its record removed", r.out);
}
done();
