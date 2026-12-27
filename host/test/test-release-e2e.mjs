// A release, end to end, with real executables (host/build.ts, this computer's platform, trusting a test key): adopt
// 0.1.1 into a host folder; run it under a stand-in service (restart on exit, SB_HOST_SERVICE=1, as the units and the
// Docker entrypoint do); publish 0.1.2 with a signed manifest; `sagebrush-host upgrade --check` downloads it, `upgrade
// --now` restarts into it and the new version marks itself healthy; `rollback` goes back to 0.1.1. Then install,
// uninstall and pair as a person runs them, over a host already running too, systemd's part played by stand-ins; the
// release channel: one build for both, dev's release promoted to stable as it is, followed by the hosts whose install
// said stable; and new versions that die at once, or some seconds after they came up: the one before runs again, with
// what it had.
//   bun host/test/test-release-e2e.mjs
// ci: checks.1 order=70 runner=bun
import { createHash, createPrivateKey, generateKeyPairSync } from "node:crypto";
import { appendFileSync, copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildHost } from "../build.ts";
import { readSide } from "../src/link/direct-offer.ts";
import { frame, Frames, KIND } from "../src/link/direct-pipe.ts";
import { installScript } from "../release/install-sh.ts";
import { unsignedManifest } from "../release/manifest.ts";
import { promote } from "../release/promote.mjs";
import { PLATFORMS, exeName } from "../release/publish.mjs";
import { FORMAT, addFailed, exeOf, linkVersion, layout, platformKey, readFailed, readNote, readPending, signManifest, switchTo, writePending } from "../src/release/upgrade.ts";
import { adminCall } from "../src/release/ask.ts";
import { startRelay } from "../src/relay/relay.ts";
import { serviceOwner, unitPath } from "../src/release/service.ts";
import { newDevice, pairedClient } from "./client.mjs";
import { badCommands, check, freePort, once, spawnTracked, tempHome, until } from "./kit.mjs";

const { ok, done, part } = check("release-e2e", { atOnce: 6 });
// (the builds, for every part of the suite, and the test's own key, made for this run)
const { pem, keys, v1, v2, v2b, mac } = await once("builds", () => {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519"), out = join(tempHome("sbrel-"), "build");
  const raw = (k) => Buffer.from(k.export({ format: "jwk" }).x, "base64url").toString("base64");
  const keys = { active: raw(publicKey), recovery: raw(generateKeyPairSync("ed25519").publicKey) };
  const build = (name, version, more = {}) => buildHost({ version, out: join(out, name), targets: [platformKey()], keys, ...more })[0];
  return { pem: privateKey.export({ type: "pkcs8", format: "pem" }), keys, v1: build("1", "0.1.1"), v2: build("2", "0.1.2"),
    v2b: build("2b", "0.1.2", { entry: new URL("./stubs/other-build.ts", import.meta.url).pathname }), mac: build("mac", "0.1.1", { entry: new URL("./stubs/mac-cli.ts", import.meta.url).pathname }) };
});
const privateKey = createPrivateKey(pem);
const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
const home = tempHome("sbrel-"), out = join(home, "build"), dir = join(home, "host");
await part("the program's own direct connections", async () => {
  // (the process of the direct connections is this same program: it has the WebRTC library in it, and needs nothing else)
  const got = [], p = Bun.spawn([v1, "direct-link"], { env: {}, cwd: tmpdir(), stdin: "pipe", stdout: "pipe", stderr: "ignore" });
  const frames = new Frames([KIND.answer, KIND.ended], (f) => got.push(f));
  void (async () => { for await (const b of p.stdout) frames.take(b); })().catch((e) => got.push(String(e)));
  p.stdin.write(frame(KIND.offer, 1, JSON.stringify({ stun: false, side: { ufrag: "abcd", pwd: "x".repeat(24), fingerprint: Array(32).fill("AB").join(":"), candidates: [] } }))); p.stdin.flush();
  ok(await until(() => got.length > 0, 10_000) && got[0].kind === KIND.answer && readSide(JSON.parse(new TextDecoder().decode(got[0].body))).candidates.length > 0, "the packaged host answers an offer of a direct connection", got);
  p.stdin.end();
  ok(await until(() => p.exitCode !== null, 3000), "…and that process ends with the one that started it", p.exitCode);
});
const linkOf = (out) => { const l = /https:\/\/\S+\/agents\/#\S+/g; return [...out.matchAll(l)].at(-1)?.[0]; };
let basePath = process.env.PATH;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const exec = async (bin, args, env = {}, cwd = undefined, input = undefined) => {
  const p = Bun.spawn([bin, ...args], { cwd, stdin: input === undefined ? "ignore" : Buffer.from(input), env: { HOME: home, PATH: basePath, ...env }, stdout: "pipe", stderr: "pipe" });
  const [o, e, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  return { code, out: o + e };
};
let r;
await part("an upgrade and a rollback, with real executables", async () => {
r = await exec(v1, ["version"]);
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

// (a stand-in service: bin/start run, started again whenever it exits, as Restart=always does. A trial is short here)
const starts = [];
let stopping = false, child = null;
const start = () => {
  child = spawnTracked(layout(dir).start, ["run", "--dir", dir, "--port", "0", "--update-url", B], { env: { HOME: home, PATH: process.env.PATH, SB_HOST_SERVICE: "1", SB_TRIAL_SECONDS: "20" } });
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
ok(/is running/.test(starts[0].text) && !/#pair=/.test(starts[0].text) && starts[0].text.includes(`\n  ${layout(dir).current} pair --dir ${dir}\n`), "it says it runs, and how to get a pairing link: none is in the log", starts[0].text.slice(0, 300));
r = await exec(layout(dir).current, ["pair"]);
ok(r.code === 0 && linkOf(r.out), "pair prints one (the folder's own executable needs no --dir)", r.out);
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
});

// ---- the program of an agent outside on a computer with no host (outside/install.ts)
await part("an agent outside's program, installed by install.sh and brought up to date by itself", async () => {
  const me = join(home, "agent-only"), prog = join(me, ".sagebrush-outside", ".program"), cmd = join(me, ".local", "bin", "sagebrush-outside"), release = {}, E = (v) => `sagebrush-host-${v}-${platformKey()}`;
  mkdirSync(me, { recursive: true });
  const srv = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(req) { const n = new URL(req.url).pathname.slice(1); return n in release ? new Response(release[n]) : new Response("no", { status: 404 }); } }), B = `http://127.0.0.1:${srv.port}`;
  const publish = (version, file) => { const bytes = readFileSync(file), m = Buffer.from(JSON.stringify({ format: FORMAT, channel: "dev", version, created: iso(Date.now() - 60_000), valid_until: iso(Date.now() + 86_400_000), files: { [platformKey()]: { name: E(version), sha256: createHash("sha256").update(bytes).digest("hex"), size: bytes.length } } })); Object.assign(release, { "manifest.json": m, "manifest.sig": signManifest(m, privateKey), [E(version)]: bytes }); };
  // (it looks for a newer version every second; its site is nobody's, as nothing here is let in)
  const env = { HOME: me, SB_OUTSIDE_LOOK_MS: "1000", SAGEBRUSH_SITE: "http://127.0.0.1:9" }, script = join(me, "install.sh"), runs = async () => /its program runs \((\S+)\)/.exec((await exec(cmd, ["doctor"], env)).out)?.[1];
  writeFileSync(script, installScript(keys)); publish("0.1.1", v1);
  let r = await exec("sh", [script, B, "--outside", "connect", "docs-bot"], env);
  ok(r.code === 0 && linkVersion(layout(prog).current) === "0.1.1" && r.out.includes(`Run it as ${cmd}`) && /^http:\S+#outside=docs-bot&/m.test(r.out), "one line installs it and asks to be let in", r.out);
  ok(!existsSync(join(me, ".sagebrush-host")) && !existsSync(join(me, ".config")) && (await runs()) === "0.1.1", "…with no host and no service; and it runs");
  ok((await exec(cmd, ["help"], env)).out.includes("\n  ~/.local/bin/sagebrush-outside connect NAME") && (await exec(cmd, ["help"], { ...env, PATH: `${join(me, ".local", "bin")}:${process.env.PATH}` })).out.includes("\n  sagebrush-outside connect NAME") && (await exec(v1, ["outside", "help"], env)).out.includes(`${v1} outside connect NAME`), "it's named as it can be typed there: on the PATH or not, or as a host's program");
  const next = r.out.split("\n").find((l) => /^ {4}\S/.test(l)).trim(), typed = await exec("sh", ["-c", next.replace("--wait", "--no-wait")], env);
  ok(next === "~/.local/bin/sagebrush-outside connect docs-bot --site http://127.0.0.1:9 --wait" && typed.code === 0 && typed.out.includes(/^http:\S+$/m.exec(r.out)[0]), "the line it says to run next works as it stands", [next, typed.out]);
  // (a second agent, that no command is run for any more; and a command of the version now, for the first, that goes on while the next one comes)
  await exec(cmd, ["connect", "quiet-bot", "--no-wait"], env); env.SAGEBRUSH_OUTSIDE = "docs-bot";
  const quiet = () => readFileSync(join(me, ".sagebrush-outside", "quiet-bot", "program.log"), "utf8");
  const waits = exec(cmd, ["connect", "docs-bot", "--wait"], env), log = () => readFileSync(join(me, ".sagebrush-outside", "docs-bot", "program.log"), "utf8"), starts = () => log().match(/ started \(/g).length;
  publish("0.1.2", v2);
  ok(await until(() => / started \(0\.1\.2\)/.test(log()), 30_000, 200) && linkVersion(layout(prog).current) === "0.1.2" && (await runs()) === "0.1.2", "a new version: the program is that one", log().slice(-1500));
  ok(await until(() => / started \(0\.1\.2\)/.test(quiet()), 20_000, 200), "…by itself, with no command run", quiet().slice(-1500));
  const n = starts();
  await exec(cmd, ["status"], env); await sleep(3000);
  ok((await runs()) === "0.1.2" && starts() === n, "…the command that waited since before goes on with it: neither puts the other out", log().slice(-1500));
  publish("0.1.3", v2); await until(() => /0\.1\.3 doesn't run here|0\.1\.3 is here/.test(log()), 20_000, 200);
  ok(linkVersion(layout(prog).current) === "0.1.2" && /0\.1\.3 doesn't run here/.test(log()), "a release that isn't what it says it is, or doesn't run: not used", linkVersion(layout(prog).current));
  r = await exec(cmd, ["update"], env);
  ok(/0\.1\.3 came, but it doesn't run on this computer: this stays 0\.1\.2/.test(r.out), "…and asked for by hand, that's said", r.out);
  publish("0.1.2", v2);
  r = await exec("sh", [script, B, "--outside"], env); publish("0.1.1", v1); const r2 = await exec("sh", [script, B, "--outside"], env);
  ok(r.code === 0 && r2.code === 0 && /newer than this 0\.1\.1: kept/.test(r2.out) && linkVersion(layout(prog).current) === "0.1.2", "installed again: fine, and an older release doesn't take its place", [r.out, r2.out]);
  // (from a site with no signed releases, as a preview: no updates by itself; and another build of the same version takes the place of the one that runs)
  const told = await exec(v2, ["outside", "install", "status"], env), upd = await exec(cmd, ["update"], env), doc = await exec(cmd, ["doctor"], env);
  ok(told.out.includes("0.1.2 is installed") && /Run the line that installed it again/.test(upd.out) && !/NOT +newer versions/.test(doc.out), "installed with no release folder: it says so, and nothing is wrong with that", [told.out.slice(0, 200), upd.out, doc.out]);
  const again = join(me, "again"), m = starts(), bytes = readFileSync(v2), word = Buffer.from("what works, what doesn't, and what to do"); bytes.write("WHAT", bytes.indexOf(word)); writeFileSync(again, bytes, { mode: 0o755 });
  r = await exec(again, ["outside", "install", "status"], env);
  ok(await until(() => starts() > m, 10_000, 100), "another build of the version that's here: the program starts anew as that", [r.out, r.err, log().slice(-600)]);
  await exec(cmd, ["stop"], env); await exec(cmd, ["stop", "--as", "quiet-bot"], env); void waits; srv.stop(true);
});

// ---- install and uninstall (systemd --user; no service started: --no-start, and a stand-in systemctl)
if (process.platform === "linux") await part("install and uninstall", async () => {
  const caller = join(home, "caller"), dirI = join(home, "inst"), unit = unitPath("sagebrush-host", home), stubs = join(home, "stubs");
  mkdirSync(caller, { recursive: true }); mkdirSync(stubs, { recursive: true });
  writeFileSync(join(stubs, "systemctl"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  writeFileSync(join(stubs, "loginctl"), "#!/bin/sh\necho no\n", { mode: 0o755 });
  basePath = `${stubs}:${process.env.PATH}`;
  r = await exec(v1, ["install", "--no-start", "--dir", "inst", "--work", "./project"], {}, home);
  const cfgOf = (d) => JSON.parse(readFileSync(join(d, "config.json"), "utf8"));
  ok(r.code === 0 && existsSync(unit) && serviceOwner(readFileSync(unit, "utf8")) === dirI, "install: the unit is written for its host folder (a relative --dir from where it ran)", r.out);
  r = await exec(v1, ["install", "--no-start", "--dir", dirI, "--work", "./project"], { SB_CALLER_CWD: caller }, home);
  const args = cfgOf(dirI).data?.service?.args ?? [];
  ok(r.code === 0 && args.includes(`--work=${join(caller, "project")}`), "a relative --work is from the caller's folder (SB_CALLER_CWD), made absolute for the service", { args, out: r.out });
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
  // (a folder in use for something else: refused by what's in it, not by names a host's files have too)
  const mine = { "accounts.json": "my bank", "bin/current": "a file of mine", "versions/1.2.3/notes.txt": "a diary", "state/relay-token": "x", "state/install.lock": JSON.stringify({ owner: "something else" }), "config.json": JSON.stringify({ v: 1, data: {} }) };
  for (const [f, text] of Object.entries(mine)) {
    const d = join(home, `held-${f.replace(/\W/g, "-")}`);
    mkdirSync(join(d, f, ".."), { recursive: true }); writeFileSync(join(d, f), text);
    utimesSync(join(d, f), new Date(Date.now() - 3600_000), new Date(Date.now() - 3600_000));
    r = await exec(v1, ["install", "--no-start", "--dir", d, "--name", "held"]);
    ok(r.code !== 0 && /Nothing was changed/.test(r.out) && r.out.includes(f.split("/")[0]) && readFileSync(join(d, f), "utf8") === text && readdirSync(d).join() === f.split("/")[0] && !existsSync(unitPath("held", home)), `install into a folder with ${f}, that isn't a host's: refused, nothing in it changed`, r.out);
  }
  // (a lock that's a number alone may be any program's: kept, also when the options are wrong)
  for (const [i, extra] of [[1, []], [2, ["--site", "https://sage.test/a/path"]]]) {
    const d = join(home, `held-lock${i}`), f = join(d, "state", "install.lock");
    mkdirSync(join(d, "state"), { recursive: true }); writeFileSync(f, "9999999999"); utimesSync(f, new Date(Date.now() - 60_000), new Date(Date.now() - 60_000));
    r = await exec(v1, ["install", "--no-start", "--dir", d, "--name", "held", ...extra]);
    ok(r.code !== 0 && readFileSync(f, "utf8") === "9999999999" && readdirSync(d).join() === "state", `install into a folder whose install.lock is another program's${extra.length ? ", with a wrong --site" : ""}: refused, the lock kept`, r.out);
  }
  // (nor is anything read that isn't a plain file: a pipe would hold the command for good)
  for (const f of ["versions/0.1.1/manifest.json", "versions/0.1.1/manifest.sig", "host-keys.json", "config.json", "state/install.lock", "state/relay-token"]) {
    const d = join(home, `held-pipe-${f.replace(/\W/g, "-")}`);
    mkdirSync(join(d, f, ".."), { recursive: true }); mkdirSync(join(d, "versions", "0.1.1"), { recursive: true });
    copyFileSync(v1, exeOf(d, "0.1.1"));
    ok((await exec("/usr/bin/mkfifo", [join(d, f)])).code === 0, "(a pipe made)");
    r = await exec("/usr/bin/timeout", ["20", v1, "install", "--no-start", "--dir", d, "--name", "held"]);
    ok(r.code === 1 && lstatSync(join(d, f)).isFIFO(), `install into a folder whose ${f} is a pipe: refused at once, not waited on`, { code: r.code, out: r.out });
  }
  // (a link into another host's folder isn't this one's)
  const dirL = join(home, "held-link"), toI = join(dirI, "versions", "0.1.1", "sagebrush-host");
  mkdirSync(join(dirL, "bin"), { recursive: true }); symlinkSync(toI, join(dirL, "bin", "current"));
  r = await exec(v1, ["install", "--no-start", "--dir", dirL, "--name", "held"]);
  ok(r.code !== 0 && /Nothing was changed/.test(r.out) && readlinkSync(join(dirL, "bin", "current")) === toI && readdirSync(dirL).join() === "bin", "install into a folder whose bin/current leads into another host's: refused, the link as it was", r.out);
  // (nor a bin, or another of its folders, that's another host's)
  const shot = () => ["current", "previous"].map((n) => { try { return readlinkSync(join(dirI, "bin", n)); } catch { return null; } }).join();
  for (const n of ["bin", "versions", "state"]) {
    const d = join(home, `held-shared-${n}`), was = shot();
    mkdirSync(d); symlinkSync(join(dirI, n), join(d, n));
    r = await exec(v2, ["install", "--no-start", "--dir", d, "--name", "held"]);
    ok(r.code !== 0 && /is a link, and leads to /.test(r.out) && /Nothing was changed/.test(r.out) && shot() === was && !existsSync(join(dirI, "versions", "0.1.2")) && !existsSync(join(dirI, "state", "install.lock")) && readdirSync(d).join() === n && !existsSync(unitPath("held", home)), `install into a folder whose ${n} is a link to another host's: refused, that host's links and versions as they were`, r.out);
    if (n === "bin") { let e = ""; mkdirSync(join(d, "versions", "0.1.2"), { recursive: true }); copyFileSync(v2, exeOf(d, "0.1.2")); try { switchTo(d, "0.1.2"); } catch (x) { e = x.message; } ok(/not a folder of its own/.test(e) && shot() === was, "…and no link is ever written there", e); }
  }
  // (nor one that lies in this very folder)
  {
    const d = join(home, "held-nest"), inner = join(d, "inner"), at = () => readlinkSync(join(inner, "bin", "current"));
    r = await exec(v1, ["install", "--no-start", "--dir", inner, "--name", "nest"]);
    symlinkSync(join("inner", "bin"), join(d, "bin"));
    const was = at(), r2 = await exec(v2, ["install", "--no-start", "--dir", d, "--name", "outer"]);
    let e = ""; mkdirSync(join(d, "versions", "0.1.2"), { recursive: true }); copyFileSync(v2, exeOf(d, "0.1.2")); try { switchTo(d, "0.1.2"); } catch (x) { e = x.message; }
    ok(r.code === 0 && r2.code !== 0 && /Nothing was changed/.test(r2.out) && /not a folder of its own/.test(e) && at() === was && !existsSync(unitPath("outer", home)), "a folder whose bin is a link to a host's inside it: refused, that host's links as they were", { out: r.out + r2.out, e });
  }
  // (what an install that was killed left isn't in the way of the next)
  const dirQ = join(home, "quit");
  mkdirSync(join(dirQ, "versions", "0.1.1"), { recursive: true }); mkdirSync(join(dirQ, "state"));
  copyFileSync(v1, exeOf(dirQ, "0.1.1")); writeFileSync(`${exeOf(dirQ, "0.1.1")}.part-0123abcd`, "half"); writeFileSync(join(dirQ, "state", "install.lock"), "sagebrush-host 999999999\n"); writeFileSync(join(dirQ, "config.json"), JSON.stringify({ v: 1, data: {} }));
  r = await exec(v1, ["install", "--no-start", "--dir", dirQ, "--name", "quit"]);
  ok(r.code === 0 && linkVersion(layout(dirQ).current) === "0.1.1", "install where an install before was killed half way: goes on", r.out);
  // (a lock that can't be one: said at once, never waited on or spun on)
  for (const [what, make, undo] of [["a folder", (f) => mkdirSync(f), (f) => rmSync(f, { recursive: true })], ["someone else's", (f) => { writeFileSync(f, "held by backup\n"); utimesSync(f, new Date(0), new Date(0)); }, (f) => { ok(readFileSync(f, "utf8") === "held by backup\n", "(it's still there, as it was)"); rmSync(f); }], ["a link to nothing", (f) => symlinkSync("nowhere", f), (f) => rmSync(f)]]) {
    const f = join(dirQ, "state", "install.lock"), t0 = Date.now();
    make(f);
    r = await exec("/usr/bin/timeout", ["20", v1, "install", "--no-start", "--dir", dirQ, "--name", "quit"]);
    ok(r.code === 1 && /install\.lock: (it isn't a file|sagebrush-host didn't write it)/.test(r.out) && Date.now() - t0 < 10_000, `an install.lock that's ${what}: refused at once`, { code: r.code, out: r.out });
    undo(f);
  }
  // (a host installed before config.json kept its PATH: the unit's stays)
  {
    const cf = join(dirQ, "config.json"), qu = unitPath("quit", home), j = JSON.parse(readFileSync(cf, "utf8"));
    delete j.data.service.env;
    writeFileSync(cf, JSON.stringify(j));
    const odd = `${stubs}:/opt/a 100% "b" c\\d/bin:/usr/bin:/bin`, q = `Environment="PATH=${odd.replace(/%/g, "%%").replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
    writeFileSync(qu, readFileSync(qu, "utf8").replace(/^Environment="PATH=.*$/m, () => q));
    r = await exec(v1, ["install", "--no-start", "--dir", dirQ, "--name", "quit"], { PATH: `${stubs}:/usr/bin:/bin:/other` });
    ok(r.code === 0 && readFileSync(qu, "utf8").split("\n").includes(q) && cfgOf(dirQ).data.service.env.PATH === odd && /keeps the PATH/.test(r.out), "installed over a host whose config has no PATH: the one in its unit stays", { out: r.out, unit: readFileSync(qu, "utf8") });
    r = await exec(v1, ["install", "--no-start", "--dir", dirQ, "--name", "quit", "--new-path"], { PATH: `${stubs}:/usr/bin:/bin:/other` });
    ok(r.code === 0 && cfgOf(dirQ).data.service.env.PATH === `${stubs}:/usr/bin:/bin:/other`, "…and --new-path takes this shell's", r.out);
  }
  // (uninstall: only a host installed from that folder; a service that won't stop is left installed)
  r = await exec(v1, ["uninstall", "--dir", join(home, "nowhere")]);
  ok(r.code !== 0 && existsSync(unit), "uninstall from a folder with no host installed: refused, the default host's unit untouched", r.out);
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
  // (a second host's own executable, without --dir: its own host, never the usual one)
  const dirM = join(home, "mine"), unitM = unitPath("mine", home);
  r = await exec(v1, ["install", "--no-start", "--dir", dirM, "--name", "mine"], { PATH: `${stubs}:${process.env.PATH}` });
  r = await exec(layout(dirM).current, ["uninstall"], { PATH: `${stubs}:${process.env.PATH}` });
  ok(r.code === 0 && !existsSync(unitM) && existsSync(unit) && cfgOf(dirI).data.service, "a second host's own bin/current uninstall, without --dir: its own service, not the first's", r.out);
  // (three first installs at once: one after the other, each whole. The agents' folder inside the host's: made before it's
  //  a host's, so the others meet it half done)
  const dirP = join(home, "atonce");
  const three = await Promise.all([1, 2, 3].map(() => exec(v1, ["install", "--no-start", "--dir", dirP, "--name", "atonce", "--work", join(dirP, "work")], { PATH: `${stubs}:${process.env.PATH}` })));
  ok(three.every((x) => x.code === 0) && linkVersion(layout(dirP).current) === "0.1.1" && readdirSync(join(dirP, "versions", "0.1.1")).join() === "sagebrush-host" && !existsSync(join(dirP, "state", "install.lock")), "three installs at once on a new folder: each works, one after the other", three.map((x) => x.out));
  mkdirSync(join(dirP, "state"), { recursive: true }); writeFileSync(join(dirP, "state", "install.lock"), "sagebrush-host 4194305\n");
  r = await exec(v1, ["uninstall", "--dir", dirP], { PATH: `${stubs}:${process.env.PATH}` });
  ok(r.code === 0 && !existsSync(join(dirP, "state", "install.lock")), "a lock left by one that was killed doesn't hold the next", r.out);
  // (one that's still running does: nothing is made meanwhile)
  writeFileSync(join(dirP, "state", "install.lock"), `sagebrush-host ${process.pid}\n`);
  const held = exec(v1, ["install", "--no-start", "--dir", dirP, "--name", "atonce"], { PATH: `${stubs}:${process.env.PATH}` });
  await sleep(2000);
  const early = existsSync(unitPath("atonce", home));
  rmSync(join(dirP, "state", "install.lock"));
  r = await held;
  ok(!early && r.code === 0 && existsSync(unitPath("atonce", home)) && r.out.includes(`Waiting for another install on ${dirP} to end (process ${process.pid})`), "an install while another runs on the folder: it says so, waits, and goes on after it", { early, out: r.out });
  // (a line break in an option, or in the environment)
  const dirB = join(home, "breaks");
  for (const [what, opts, env] of [["--name-host", ["--name-host", "a\nExecStartPost=/bin/evil"], {}], ["SB_CLAUDE", [], { SB_CLAUDE: "/bin/x\nExecStartPost=/bin/evil" }]]) {
    r = await exec(v1, ["install", "--no-start", "--dir", dirB, "--name", "breaks", ...opts], { PATH: `${stubs}:${process.env.PATH}`, ...env });
    ok(r.code !== 0 && r.out.includes(`${what} has a line break`) && !existsSync(dirB) && !existsSync(unitPath("breaks", home)), `a line break in ${what}: refused before the folder is made, by its name`, r.out);
  }
  // (a copy that fails leaves nothing of itself, and what was there as it was)
  mkdirSync(join(dirI, "versions", "0.1.2", "sagebrush-host"), { recursive: true });
  const cfgI = readFileSync(join(dirI, "config.json"), "utf8"), unitI = readFileSync(unit, "utf8");
  r = await exec(v2, ["install", "--no-start", "--dir", dirI, "--port", "20001"], { PATH: `${stubs}:${process.env.PATH}` });
  ok(r.code !== 0 && /as it was/.test(r.out) && readdirSync(join(dirI, "versions", "0.1.2")).join() === "sagebrush-host" && readFileSync(join(dirI, "config.json"), "utf8") === cfgI && readFileSync(unit, "utf8") === unitI && linkVersion(layout(dirI).current) === "0.1.1", "an executable that can't be put in place: nothing of the copy is left, the config and the unit as they were", r.out);
  rmSync(join(dirI, "versions", "0.1.2"), { recursive: true });
  // (folders a host can't have)
  const docs = join(home, "docs");
  mkdirSync(docs); writeFileSync(join(docs, "thesis.tex"), "mine");
  for (const d of [home, "/", docs]) {
    r = await exec(v1, ["install", "--no-start", "--dir", d, "--name", "bad"], { PATH: `${stubs}:${process.env.PATH}` });
    ok(r.code !== 0 && /Nothing was changed/.test(r.out) && !existsSync(unitPath("bad", home)) && !existsSync(join(d, "versions")), `--dir ${d === docs ? "a folder with other things in it" : d === home ? "the home folder" : d}: refused, nothing changed`, r.out);
  }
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
});

// (what a stand-in service manager is asked for: written whole, and taken before it's read, so never half written, and one
//  that comes meanwhile isn't lost)
const wanted = (sd) => { try { renameSync(join(sd, "want"), join(sd, "asked")); return readFileSync(join(sd, "asked"), "utf8").trim(); } catch { return null; } };
let servicePrinted = [];
// ---- installing over a running host, its port, and pairing links (the service manager's part played by stand-ins: a
//      systemctl, or a launchctl, that only leaves notes, which this suite acts on as the real one would; loginctl and
//      journalctl too, so nothing here reaches this computer's own)
if (process.platform === "linux") {
  const h = join(home, "svc"), sd = join(h, "sd"), bin = join(h, "bin"), D = join(h, ".sagebrush-host"), hold = join(h, "hold");
  for (const d of [sd, bin, join(h, "work")]) mkdirSync(d, { recursive: true });
  const stub = (name, body) => writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  stub("systemctl", `cd "${sd}"; echo "$*" >> calls
want() { echo $1 > want.$$; mv want.$$ want; }
[ -e nobus ] && { echo "Failed to connect to bus: No medium found" >&2; exit 1; }
case $2 in
  daemon-reload) cp "${h}/.config/systemd/user/sagebrush-host.service" loaded ;;
  enable) [ "$3" != --now ] || { want r; while [ ! -e active ]; do sleep 0.05; done; } ;; # (as systemd: once it's started)
  restart) want r ;;
  disable) want s ;;
  stop) want s; while [ -e want ] || [ -e active ]; do sleep 0.05; done ;;
  is-active) if [ -e active ]; then echo active; else echo inactive; exit 3; fi ;;
esac`);
  stub("loginctl", `if [ "$1" = enable-linger ]; then echo yes > "${sd}/linger"; else cat "${sd}/linger"; fi`);
  stub("sudo", `exec "$@"`);
  stub("journalctl", `cat "${sd}/journal"`);
  writeFileSync(join(sd, "linger"), "no\n");
  // (an agent whose "slow" turns last as long as the file \`hold\` is there)
  const agent = join(bin, "agent");
  const plain = readFileSync(new URL("./stubs/claude", import.meta.url), "utf8"), SLOW = 'if (text.startsWith("slow")) await sleep(text.startsWith("slower") ? 5000 : 1500)';
  if (plain.split(SLOW).length !== 2) throw new Error("stubs/claude: its slow turn isn't written as this suite knows it");
  writeFileSync(agent, plain.replace(SLOW, `if (text.startsWith("slow")) while (existsSync(${JSON.stringify(hold)})) await sleep(50)`), { mode: 0o755 });
  const PATH = `${bin}:${process.env.PATH}`, unitF = unitPath("sagebrush-host", h), printed = [];
  const inst = async (exe, args = [], env = {}) => { const r = await exec(exe, args, { HOME: h, PATH, SB_CLAUDE: agent, DISPLAY: ":0", ...env }); printed.push(r.out); return r; };
  // (systemd's part: the unit as it was at the last daemon-reload, started again 100 ms after any exit)
  let kid = null, on = true, extra = () => [], atExit = () => {};
  const say = (d) => appendFileSync(join(sd, "journal"), d);
  const unitOf = () => { const t = readFileSync(join(sd, "loaded"), "utf8"); return { words: /^ExecStart=(.*)$/m.exec(t)[1].split(" "), env: Object.fromEntries([...t.matchAll(/^Environment="([^=]+)=(.*)"$/gm)].map((m) => [m[1], m[2]])) }; };
  const run1 = () => {
    const u = unitOf();
    const p = kid = spawnTracked(u.words[0], [...u.words.slice(1), ...extra(u.words)], { env: { HOME: h, SB_TRIAL_SECONDS: "20", ...u.env } });
    writeFileSync(join(sd, "active"), "");
    p.stdout.on("data", say); p.stderr.on("data", say);
    p.on("exit", () => { atExit(); rmSync(join(sd, "active"), { force: true }); if (kid === p) kid = null; if (on) setTimeout(() => { if (on && !kid) run1(); }, 100); });
  };
  const poll = setInterval(() => {
    const w = wanted(sd); if (w === null) return;
    on = w === "r";
    if (kid) kid.kill("SIGTERM"); else if (on) run1();
  }, 30);
  const halt = async () => { on = false; kid?.kill("SIGTERM"); await until(() => !kid, 5000); };
  const st = () => adminCall(D, "status");
  const port = () => JSON.parse(readFileSync(join(D, "state", "loopback-port.json"), "utf8")).data.port;
  const cfg = () => readFileSync(join(D, "config.json"), "utf8");
  const args = () => JSON.parse(cfg()).data.service.args.join(" ");
  const files = () => [cfg(), readFileSync(unitF, "utf8"), linkVersion(layout(D).current)].join("\n");
  const pairWith = async (link, device = newDevice()) => {
    const q = new URLSearchParams(new URL(link).hash.slice(1));
    const c = await pairedClient({ url: `ws://127.0.0.1:${q.get("port")}/sagebrush`, hostId: q.get("host"), hostKey: new Uint8Array(Buffer.from(q.get("key"), "base64url")), device }, { kind: "browser", code: q.get("pair") });
    return { ...c, device, at: { hostId: q.get("host"), hostKey: new Uint8Array(Buffer.from(q.get("key"), "base64url")) } };
  };
  const H = join(D, "bin", "current");
  const calls = () => readFileSync(join(sd, "calls"), "utf8");

  const C0 = () => calls().split("\n").filter((l) => /restart|reload/.test(l)).length;
  let s;
  /** A host for a part to begin with, as an install leaves it: `exe`'s (over 0.1.1, for a newer one), running. */
  const begin = async (exe, origin = "https://two.example") => {
    r = await inst(v1, ["install", "--work", join(h, "work"), "--origin", origin, "--channel", "dev", "--update-url", "http://127.0.0.1:9/none"]);
    const link = linkOf(r.out);
    if (exe !== v1) r = await inst(exe, ["install"]);
    s = await st();
    if (r.code !== 0 || !link || s?.version !== (exe === v1 ? "0.1.1" : "0.1.2")) throw new Error(`the host this part begins with didn't start: ${r.out}`);
    return { link, port: port() };
  };
  // (what each part's commands printed)
  const all = [], service = async (what, fn) => all.push((await part(`as a service: ${what}`, async () => { await fn(); await halt(); return printed; })).value);

  await service("installed, paired, its release channel", async () => {
  // (no user session: nothing starts, and it says what works; what it prints, pasted whole, does)
  writeFileSync(join(sd, "nobus"), "");
  r = await inst(v1, ["install", "--work", join(h, "work"), "--origin", "https://one.example/"]);
  const user = Bun.spawnSync(["id", "-un"]).stdout.toString().trim();
  ok(r.code === 1 && /NOT STARTED/.test(r.out) && !/Started:|#pair=/.test(r.out) && r.out.includes(`\n  sudo loginctl enable-linger ${user} && sudo systemctl start user@${process.getuid()}.service\n`) && r.out.includes(`\n  export XDG_RUNTIME_DIR=/run/user/${process.getuid()}\n`), "install with no user session bus: exit 1, not \"Started\", and what works", r.out);
  rmSync(join(sd, "nobus"));
  const blocks = r.out.split(/\n(?!  )/).map((b) => b.split("\n").filter((l) => /^  \S/.test(l)).join("\n")).filter(Boolean);
  const here = blocks.find((b) => /export XDG/.test(b));
  r = await exec("/bin/sh", ["-c", blocks.find((b) => /^  sudo/.test(b))], { HOME: h, PATH });
  ok(r.code === 0 && readFileSync(join(sd, "linger"), "utf8") === "yes\n", "…the first of its commands, pasted", r.out);
  r = await exec("/bin/sh", [], { HOME: h, PATH, DISPLAY: ":0" }, undefined, here + "\n");
  ok(r.code === 0 && linkOf(r.out), "…and the rest pasted at once: the host starts, and pair, waiting for it, prints a link", [here, r.out]);
  writeFileSync(join(sd, "linger"), "no\n");
  await halt();

  // (a start over ssh, no lingering)
  r = await inst(v1, ["install", "--work", join(h, "work"), "--origin", "https://one.example", "--update-url", "http://127.0.0.1:9/none"], { DISPLAY: "", SSH_CONNECTION: "192.0.2.1 5 192.0.2.2 22" });
  const P1 = port();
  ok(r.code === 0 && /Started: sagebrush-host 0\.1\.1 \(process \d+\)/.test(r.out) && linkOf(r.out)?.endsWith(`port=${P1}`) && P1 >= 20000 && P1 < 32768, "installed: the host answers, then \"Started\" and its link; its port chosen (below the OS's outgoing ports) and kept", { out: r.out.slice(-350), P1 });
  ok(/works only in a browser on THIS computer/.test(r.out) && r.out.includes(`\n  ssh -L ${P1}:127.0.0.1:${P1} ${user}@ADDRESS\n`), "over ssh with no relay: the link works only here, with the ssh port forward for the kept port", r.out);
  ok(/STOP when you log out/.test(r.out) && /won't start at boot/.test(r.out) && r.out.includes(`\n  loginctl enable-linger ${user}\n`), "lingering off: it says the host stops at logout, won't start at boot, and the command", r.out);
  ok(r.out.includes(`\n  ${H} upgrade`) && existsSync(H) && /--site.*isn't one of the pages/.test(r.out), "commands name the executable by its path; a --site with no --origin for it is warned of", r.out);

  // (pairing links from the running host)
  const first = await pairWith(linkOf(r.out));
  ok(first.reply?.result?.paired === "new", "the link install printed pairs", first.reply ?? first.failed);
  first.client?.close();
  const pid0 = (await st()).pid;
  const L1 = linkOf((await inst(H, ["pair"])).out), r2 = await inst(H, ["pair"]), L2 = linkOf(r2.out);
  ok(L1 && L2 && L1 !== L2 && r2.code === 0 && (await st()).pid === pid0, "pair, twice: two different links, from the host as it runs (no restart)", { L1, L2 });
  let c = await pairWith(L1);
  ok(!c.reply?.result && /`~\/\.sagebrush-host\/bin\/current pair`/.test(c.reply?.error?.message ?? ""), "the first of them died with the second; the refusal names the command", c.reply);
  c = await pairWith(L2);
  ok(c.reply?.result?.paired === "new", "the second pairs", c.reply); c.client?.close();
  c = await pairWith(L2);
  ok(!c.reply?.result && /already used/.test(c.reply?.error?.message ?? ""), "…once", c.reply);
  const L3 = linkOf((await inst(H, ["pair"])).out), wrong = L3.replace(/pair=[A-Z2-7]+/, "pair=AAAAAAAAAAAAAAAAAAAAAAAAAA");
  for (let i = 0; i < 5; i++) c = await pairWith(wrong);
  const shut = await pairWith(L3);
  ok(/locked/.test(c.reply?.error?.message ?? "") && /locked/.test(shut.reply?.error?.message ?? ""), "five wrong codes lock pairing: the right link is refused too", shut.reply);
  c = await pairWith(linkOf((await inst(H, ["pair"])).out));
  ok(c.reply?.result?.paired === "new", "a link made on the host with pair ends the lock", c.reply); c.client?.close();
  ok(!/#pair=/.test(readFileSync(join(sd, "journal"), "utf8")), "no pairing link is ever in the host's log, at its starts either");

  // (the port kept: a crash, then an install over it, from a shell with another PATH)
  kid.kill("SIGKILL");
  await until(async () => { const s = await st(); return s && s.pid !== pid0; }, 15000, 100);
  ok(port() === P1 && linkOf((await inst(H, ["pair"])).out)?.endsWith(`port=${P1}`), "killed, and started again: the same port, and its new socket is found");
  const pid1 = (await st()).pid, unit1 = readFileSync(unitF, "utf8");
  r = await inst(v1, ["install"], { PATH: `${bin}:/usr/bin:/bin:/opt/other`, SB_CLAUDE: undefined, LANG: "C" });
  ok(r.code === 0 && /Already running/.test(r.out) && !/Started:/.test(r.out) && (await st()).pid === pid1 && linkOf(r.out) && readFileSync(unitF, "utf8") === unit1 && unit1.includes(`SB_CLAUDE=${agent}`) && r.out.includes(`\n  ${H} install --new-path\n`), "installed again with nothing new, from a shell with another PATH: not restarted, the PATH and programs it had kept, and it says so", r.out);
  // (a relay that asks for a token, and none given: said as it's installed, with the link, and by pair later)
  const RP = await freePort(), relay = startRelay({ origin: `ws://127.0.0.1:${RP}`, port: RP, hostname: "127.0.0.1", admit: ({ token }) => (token === "s3cret-token" ? { account: "a" } : null), log: () => {} });
  const R = `ws://127.0.0.1:${RP}`, refused = `The relay at ${R} refuses this host: it has no relay token. The link works only in a browser on this machine.`;
  r = await inst(v1, ["install", `--relay=${R}`]);
  ok(r.code === 0 && /^No relay token/m.test(r.out) && r.out.includes(refused) && r.out.includes(`\n  ${H} install\n`) && linkOf(r.out) && !badCommands(r.out).length, "a relay that refuses it for want of a token: install says so, with the link that then works only there, and what to do", r.out);
  r = await inst(H, ["pair"]);
  ok(r.code === 0 && r.out.includes(refused), "…and pair, later, too", r.out);
  r = await inst(v1, ["install"], { SB_RELAY_TOKEN: "s3cret-token" });
  ok(linkOf(r.out)?.includes("&relay=ws") && !/relay token|The relay at/.test(r.out), "…with the token: the relay takes it, and nothing is said of it", r.out);
  ok(r.code === 0 && /Started:/.test(r.out) && (await st()).pid !== pid1 && readFileSync(join(D, "state", "relay-token"), "utf8") === "s3cret-token\n" && !readFileSync(unitF, "utf8").includes("s3cret") && !cfg().includes("s3cret"), "a new relay token: the host restarts to use it (it's in its own private file only)", r.out);
  relay.stop();
  r = await inst(H, ["pair"]);
  ok(r.code === 0 && r.out.includes(`The relay at ${R} can't be reached. Until it can be, the link works only in a browser on this machine.`), "the relay gone: pair says so", r.out);
  r = await inst(v1, ["install", "--relay="]);
  ok(r.code === 0 && !/The relay at/.test(r.out), "…and with no relay again, nothing of it", r.out);
  // (a new release folder, the same version: used without a restart)
  let hits = 0;
  const folder = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch() { hits++; return new Response("no", { status: 404 }); } });
  const pidU = (await st()).pid;
  r = await inst(v1, ["install", "--update-url", `http://127.0.0.1:${folder.port}/new/`]);
  await inst(H, ["upgrade", "--check"]);
  ok(r.code === 0 && /Already running/.test(r.out) && /from its next check on/.test(r.out) && hits > 0 && (await st()).pid === pidU, "another --update-url: the running host checks there from then on, with no restart", { out: r.out, hits });
  folder.stop(true);

  // (the release channel. dev publishes 0.1.2; stable gets it by promote: the same files, another manifest)
  {
    const at = {}, asked = [], put = (channel, d) => { for (const n of readdirSync(d)) at[`${channel}/${n}`] = readFileSync(join(d, n)); at[`${channel}/manifest.sig`] = Buffer.from(signManifest(at[`${channel}/manifest.json`], privateKey) + "\n"); at[`${channel}/install.sh.sig`] = Buffer.from(signManifest(at[`${channel}/install.sh`], privateKey) + "\n"); at[`${channel}/install.sh.sha256`] = Buffer.from(`${createHash("sha256").update(at[`${channel}/install.sh`]).digest("hex")}  install.sh\n`); };
    const web = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(req) { const n = new URL(req.url).pathname.slice(1); asked.push(n); return n in at ? new Response(at[n]) : new Response("no", { status: 404 }); } });
    const W = `http://127.0.0.1:${web.port}`, d1 = join(home, "rel-dev"), d2 = join(home, "rel-stable");
    mkdirSync(d1);
    const files = Object.fromEntries(PLATFORMS.map((p) => [p, join(d1, exeName("0.1.2", p))]));
    for (const p of PLATFORMS) if (p === platformKey()) copyFileSync(v2, files[p]); else writeFileSync(files[p], `${p}'s\n`);
    writeFileSync(join(d1, "install.sh"), installScript(keys));
    writeFileSync(join(d1, "manifest.json"), JSON.stringify(unsignedManifest({ version: "0.1.2", channel: "dev", validDays: 45, files, script: readFileSync(join(d1, "install.sh")) })) + "\n");
    put("dev", d1);
    await promote({ version: "0.1.2", base: W, out: d2, keys, log: () => {} });
    put("stable", d2);
    const conf = (d = D) => { const c = JSON.parse(readFileSync(join(d, "config.json"), "utf8")).data; return [c.channel, c.update_url?.replace(W, "")].join(); };
    const kept = () => { try { return JSON.parse(readFileSync(join(D, "versions", "0.1.2", "manifest.json"), "utf8")).channel; } catch { return null; } };
    const look = async () => { await inst(H, ["upgrade", "--check"]); return st(); };

    await inst(v1, ["install", "--update-url", `${W}/dev`]);
    let s = await look();
    ok(conf() === ",/dev" && s.ready === "0.1.2" && kept() === "dev", "a host whose install named no channel follows dev", { conf: conf(), s });
    r = await inst(v1, ["install", "--update-url", `${W}/stable`]);
    s = await look();
    ok(conf() === ",/stable" && /stable channel, not this host's dev/.test(s.status), "…and refuses stable's releases, whatever folder it looks in", s);
    {
      // (as an install of 0.1.2 for stable leaves it while it waits to restart the host, dev's 0.1.2 downloaded before: a check then)
      const f = join(D, "config.json"), text = readFileSync(f, "utf8"), c = JSON.parse(text);
      Object.assign(c.data, { channel: "stable", update_url: `${W}/nowhere` });
      c.data.service.version = "0.1.2";
      writeFileSync(f, JSON.stringify(c));
      s = await look();
      ok(!s.ready && kept() === "dev" && existsSync(exeOf(D, "0.1.2")), "a check while an install for the other channel is under way: the version it's installing stays", s);
      writeFileSync(f, text.slice(0, 20));
      r = await inst(H, ["upgrade", "--check"]);
      s = await st();
      ok(r.code !== 0 && /config\.json can't be read/.test(r.out) && !s.ready && existsSync(exeOf(D, "0.1.2")), "config.json cut short: the check says so and fails, nothing is offered, nothing removed", { r, s });
      writeFileSync(f, text);
    }
    r = await inst(v1, ["install", "--update-url", `${W}/stable`, "--channel", "stable"]);
    ok(r.code === 0 && /Already running/.test(r.out) && /follows the stable channel from now on \(it was dev\)/.test(r.out) && conf() === "stable,/stable" && (await st()).pid === pidU, "installed again for stable: it follows stable, with no restart", r.out);
    asked.length = 0;
    s = await look();
    ok(s.ready === "0.1.2" && kept() === "stable" && asked.includes(`stable/${exeName("0.1.2", platformKey())}`) && readFileSync(exeOf(D, "0.1.2")).equals(readFileSync(v2)), "…at its next check: dev's download dropped, stable's taken, the very program dev has", { s, asked });
    r = await inst(v1, ["install", "--update-url", `${W}/dev`]);
    s = await look();
    ok(conf() === "stable,/dev" && /dev channel, not this host's stable \(to change it, run the dev channel's install line\)/.test(s.status), "a host on stable refuses dev's releases, and says how to change", s);
    kid.kill("SIGKILL");
    await until(async () => { const x = await st(); return x && x.pid !== s.pid; }, 15000, 100);
    s = await look();
    ok(conf() === "stable,/dev" && /not this host's stable/.test(s.status), "…started again too: its channel is its install's, not its program's", s);
    // (install.sh itself, stable's: a new host)
    const D3 = join(h, "second");
    writeFileSync(join(home, "stable-install.sh"), at["stable/install.sh"]);
    r = await exec("sh", [join(home, "stable-install.sh"), `${W}/stable`, "--no-start", "--dir", D3, "--name", "second"], { HOME: h, PATH });
    ok(r.code === 0 && /signature OK/.test(r.out) && conf(D3) === "stable,/stable" && linkVersion(layout(D3).current) === "0.1.2", "stable's own install.sh: a host that follows stable", { out: r.out, conf: existsSync(join(D3, "config.json")) && conf(D3) });
    rmSync(unitPath("second", h), { force: true });
    // (back to dev, with nothing downloaded, as the rest of this suite begins)
    delete at["dev/manifest.json"];
    r = await inst(v1, ["install", "--update-url", `${W}/dev`, "--channel", "dev"]);
    s = await look();
    ok(conf() === "dev,/dev" && !s.ready && kept() === null, "back to dev: what was downloaded from stable is dropped", s);
    web.stop(true);
  }
  });
  await service("a newer version, an older one, a turn, a port", async () => {
  const { link, port: P1 } = await begin(v1, "https://one.example"), pidU = s.pid, first = await pairWith(link);
  // (and others after it: the one that comes back below isn't the last one saved)
  const later = []; for (let i = 0; i < 2; i++) later.push(await pairWith(linkOf((await inst(H, ["pair"])).out)));
  for (const c of [first, ...later]) { if (c.reply?.result?.paired !== "new") throw new Error("not paired"); c.client?.close(); }

  // (what can't work is found before anything is touched)
  const F0 = files(), c0 = C0(), busyPort = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
  const tries = [["a channel that isn't one", ["--channel", "beta"], /--channel: dev or stable/], ["a port another program has", ["--port", String(busyPort.port)], /is taken/], ["a port 0", ["--port", "0"], /1 to 65535/], ["a relay that's no relay", ["--relay", "https://r.example"], /--relay/], ["a relay address the host can't use", ["--relay", "wss://r.example/relay?x=1"], /--relay .*no query/], ["a site with a path", ["--site", "https://one.example/course"], /--site: the site's address with nothing after/], ["a work folder it can't make", ["--work", "/proc/none/x"], /can't work in/], ["a work folder that's a file", ["--work", agent], /can't work in/], ["an origin with a path", ["--origin", "https://a.example/x"], /--origin/], ["a site that's no address", ["--site", "sage.example.edu"], /--site/], ["a line break in an option", ["--name-host", "a\nb"], /line break/], ["a wait that's no number", ["--wait", "soon"], /--wait/]];
  const eacces = (() => { try { Bun.listen({ hostname: "127.0.0.1", port: 1, socket: { data() {} } }).stop(true); return false; } catch (e) { return e.code === "EACCES"; } })();
  if (eacces) tries.push(["a port this user can't have", ["--port", "1"], /isn't this user's/]);
  for (const [what, opts, why] of tries) {
    r = await inst(v2, ["install", ...opts]);
    ok(r.code !== 0 && why.test(r.out) && !/own host may be running/.test(r.out) && files() === F0 && C0() === c0 && (await st())?.pid === pidU, `${what}: refused, and nothing was touched`, r.out);
  }
  busyPort.stop(true);

  // (a newer version)
  writeFileSync(join(sd, "linger"), "yes\n");
  r = await inst(v2, ["install"]);
  s = await st();
  ok(r.code === 0 && /Started: sagebrush-host 0\.1\.2/.test(r.out) && s.version === "0.1.2" && s.pid !== pidU && linkVersion(layout(D).current) === "0.1.2" && linkVersion(layout(D).previous) === "0.1.1", "a newer version installed over a running host: it restarts into it", { out: r.out, s });
  ok(args() === `--dir=${D} --origin=https://one.example --work=${join(h, "work")}` && /Options kept.*--origin=https:\/\/one\.example/.test(r.out) && port() === P1, "…keeping the options and the port it had", { args: args(), out: r.out });
  ok(/lingering is on/.test(r.out) && !/STOP when you log out/.test(r.out), "lingering on: it says the host keeps running", r.out);
  const back = await pairedClient({ url: `ws://127.0.0.1:${P1}/sagebrush`, ...first.at, device: first.device }, { kind: "browser" });
  ok(back.reply?.result?.paired === "known", "a browser paired before the upgrade finds the host where it was", back.reply ?? back.failed);
  // (an older one)
  const F1 = files(), pidD = s.pid;
  r = await inst(v1, ["install"]);
  ok(r.code !== 0 && /older than the 0\.1\.2/.test(r.out) && /--allow-downgrade/.test(r.out) && files() === F1 && (await st()).pid === pidD, "an older version: refused, nothing touched, and it says how to go back anyway", r.out);

  r = await inst(v1, ["install", "--channel", "stable"]);
  ok(r.code !== 0 && /older than the 0\.1\.2/.test(r.out) && /still follows the dev channel/.test(r.out) && /once stable has 0\.1\.2 or newer/.test(r.out) && files() === F1 && (await st()).pid === pidD, "…nor for another channel whose version is older: the host stays on its own channel, and it says what to wait for", r.out);

  // (installing during a turn)
  const cl = back.client, chat = (await cl.call("chat.create", { agent: "claude", title: "t" })).result?.conversation?.id;
  let cl2 = cl;
  const turn = async (id) => { writeFileSync(hold, ""); await cl2.call("chat.send", { conversation: chat, id, text: "slow one" }); return until(async () => (await st())?.turns === 1, 8000, 50); };
  const again = async () => { cl2 = (await pairedClient({ url: `ws://127.0.0.1:${P1}/sagebrush`, ...first.at, device: first.device }, { kind: "browser" })).client; };
  ok(await turn("t1"), "(a turn is running)");
  const pid2 = (await st()).pid;
  const down = inst(v1, ["install", "--allow-downgrade", "--name-host", "later"]);
  await until(async () => (await st())?.draining, 15000, 50);
  s = await st();
  ok(s.draining.to === "0.1.1" && s.draining.waiting === 1 && s.pid === pid2 && linkVersion(layout(D).current) === "0.1.2", "an install during a turn: the turn goes on, and bin/current stays the running version's until it ends", s);
  r = await inst(H, ["upgrade", "--cancel"]);
  r = await down;
  s = await st();
  ok(r.code === 1 && /waiting for 1 running turn/.test(r.out) && r.out.includes(`\n  ${H} upgrade --now\n`) && r.out.includes(`\n  ${H} upgrade --cancel\n`) && !/Started:/.test(r.out) && !s.draining && s.pid === pid2 && s.turns === 1 && files() === F1, "upgrade --cancel: the host goes on as it was, and the install puts back the options it had", { out: r.out, s });
  r = await inst(H, ["install", "--origin", "https://two.example", "--wait", "3"]);
  s = await st();
  ok(r.code === 1 && /still will, once its turns end/.test(r.out) && s.pid === pid2 && s.turns === 1, "--wait over with the turn still running: it says the host still will restart, and claims no start", { out: r.out, s });
  // (one waits; the same run again meanwhile, one that asks for more, and one that doesn't wait)
  const waiting = inst(H, ["install"]);
  await until(() => existsSync(join(D, "state", "install.lock")), 15_000, 20);
  await sleep(1000); // (its files written)
  let t0 = Date.now(), r2 = await inst(H, ["install"]);
  ok(r2.code === 0 && Date.now() - t0 < 8000 && /is in place already\. The host is waiting for 1 turn\(s\), and then restarts by itself: there's nothing more to do\. What's sent to it meanwhile is kept/.test(r2.out) && r2.out.includes(`\n  ${H} upgrade --now\n`) && !/NOT |rror|nother install/.test(r2.out) && (await st()).pid === pid2, "install run a second time while the first waits: it says what the host waits for, at once, and it's no failure", { ms: Date.now() - t0, r2 });
  { const F = files(); r2 = await inst(H, ["install", "--name-host", "other"]);
    ok(r2.code === 1 && /asks for something else, so it changed nothing: run it again once that's done/.test(r2.out) && files() === F && (await st()).pid === pid2, "…one that asks for another option: nothing changed, and it says to run it again after", r2); }
  r2 = await inst(H, ["install", "--new-path"]);
  ok(r2.code === 0 && /is in place already\. The host is waiting for 1 turn/.test(r2.out) && (await st()).draining?.when === "idle", "…with --new-path, where the PATH is the one it has: the same install, and no failure", r2);
  { const F = files(); r2 = await inst(H, ["install", "--new-path"], { PATH: `${PATH}:/opt/more` });
    ok(r2.code === 1 && /asks for something else/.test(r2.out) && files() === F && (await st()).pid === pid2, "…where it's another: something else", r2); }
  await cl2.call("chat.send", { conversation: chat, id: "t1b", text: "sent as it waits" });
  rmSync(hold);
  r = await waiting; s = await st();
  ok(r.code === 0 && /Started: sagebrush-host 0\.1\.2/.test(r.out) && s.pid !== pid2 && args().includes("--origin=https://two.example") && !args().includes("one.example") && kid.spawnargs.includes("--origin=https://two.example"), "install again: once the turn ends it restarts, with the new options (new origins replace the old)", { out: r.out, args: args() });
  await again();
  const log = async () => (await cl2.call("chat.events", { conversation: chat, after: 0, max: 1000 })).result.events.map((e) => e.params);
  ok(await until(async () => (await log()).some((e) => e.event?.type === "text_delta" && /reply to: sent as it waits$/.test(e.event.text)), 10_000, 100) && (await log()).filter((e) => e.state === "started" && e.id === "t1b").length === 1, "…and what was sent meanwhile has its answer after, once", (await log()).filter((e) => e.event?.type === "text_delta" || e.state || e.text).map((e) => e.event?.text ?? e.state ?? e.text));
  await until(async () => (await st())?.turns === 0, 8000, 50);
  ok(await turn("t2"), "(another turn)");
  await cl2.call("chat.send", { conversation: chat, id: "t3", text: "what waits" });
  const pid3 = (await st()).pid;
  { const first1 = inst(H, ["install", "--name-host", "-desk"]);
    await until(async () => (await st())?.draining, 15_000, 50);
    r2 = await inst(H, ["install", "--now", "--new-path"]);
    r = await first1; s = await st();
    ok(r2.code === 0 && /It doesn't wait any more: the host restarts now/.test(r2.out), "a second install with --now, while the first waits: the turn is stopped", r2); }
  ok(r.code === 0 && s.pid !== pid3 && args().includes("--name=-desk"), "with --now: the turn is stopped and the host restarts at once (a name that starts with a dash is a name)", { out: r.out, s });
  rmSync(hold, { force: true });
  await again();
  const ran = await until(async () => { const l = await log(); return l.some((e) => e.event?.type === "text_delta" && /reply to: what waits$/.test(e.event.text)) && l.at(-1).event?.type === "turn_finished" && l; }, 10_000, 100);
  ok(ran && ran.filter((e) => e.event?.type === "turn_error").map((e) => e.event.code).join() === "host_stopped" && !ran.some((e) => e.state === "dropped"), "…its turn says that the host stopped, and what waited behind it runs once the host is back", (ran || await log()).slice(-8));

  // (a port given is kept)
  const P2 = await freePort();
  r = await inst(H, ["install", "--port", String(P2)]);
  ok(r.code === 0 && linkOf(r.out)?.endsWith(`port=${P2}`) && port() === P2, "--port N: the host moves to it", r.out);
  r = await inst(H, ["install", "--port="]);
  ok(r.code === 0 && !args().includes("--port") && linkOf(r.out)?.endsWith(`port=${P2}`), "…and keeps it, even once the option is dropped (--port=)", { out: r.out, args: args() });

  // (a site whose name isn't in Latin letters: as a browser sends it, in the origin and in the link)
  r = await inst(H, ["install", "--site", "https://bücher.example", "--origin", "https://bücher.example/"]);
  ok(r.code === 0 && linkOf(r.out)?.startsWith("https://xn--bcher-kva.example/agents/#pair=") && args().includes("--site=https://xn--bcher-kva.example") && !/WARNING/.test(r.out), "an internationalized --site and --origin: the link works", { out: r.out, args: args() });
  await inst(H, ["install", "--site=", "--origin", "https://two.example"]);

  });
  await service("a start that fails, another build", async () => {
  const { port: P2 } = await begin(v2);
  // (a start that fails after the new port was kept: the port before is put back too)
  const P3 = await freePort(), F4 = files(), om = join(h, "sagebrush-open-models");
  rmSync(om, { recursive: true, force: true }); writeFileSync(om, "");
  r = await inst(H, ["install", "--work=", "--port", String(P3), "--wait", "6"]);
  rmSync(om);
  s = await st();
  ok(r.code === 1 && /it runs again: sagebrush-host 0\.1\.2/.test(r.out) && files() === F4 && port() === P2 && s?.port === P2 && linkOf((await inst(H, ["pair"])).out)?.endsWith(`port=${P2}`), "a host that doesn't come up after it kept another port: the port paired browsers know is put back", { out: r.out, port: port(), s });

  // (another build of the same version)
  const sum = (f) => createHash("sha256").update(readFileSync(f)).digest("hex"), inPlace = () => sum(exeOf(D, "0.1.2")), parts = () => readdirSync(join(D, "versions", "0.1.2")).filter((n) => /part/.test(n)).length;
  const p7 = (await st()).pid;
  writeFileSync(join(sd, "nobus"), "");
  r = await inst(v2b, ["install"]);
  rmSync(join(sd, "nobus"));
  ok(sum(v2) !== sum(v2b) && r.code === 1 && /NOT INSTALLED/.test(r.out) && inPlace() === sum(v2) && files() === F4 && (await st()).pid === p7 && parts() === 0, "another build of the running version, with no user session: not installed, and the executable from before is put back", r.out);
  r = await inst(v2b, ["install"]);
  const p8 = (await st()).pid;
  ok(r.code === 0 && /Started:/.test(r.out) && p8 !== p7 && inPlace() === sum(v2b) && parts() === 0, "…again with one: the host restarts into it", r.out);
  await sleep(50);
  rmSync(exeOf(D, "0.1.2")); copyFileSync(v2, exeOf(D, "0.1.2"));
  r = await inst(v2, ["install"]);
  ok(r.code === 0 && !/Already running/.test(r.out) && (await st()).pid !== p8, "…and one put there by an install that was stopped before it said so: the next install restarts the host into it", r.out);

  });
  await service("options or a version it won't start with", async () => {
  const { port: P2 } = await begin(v2);
  // (new options the host won't start with after all: the ones before come back)
  extra = (words) => (words.includes("--name=broken") ? ["--no-such-option"] : []);
  const F2 = files();
  r = await inst(H, ["install", "--name-host", "broken", "--wait", "6"]);
  s = await st();
  ok(r.code === 1 && /NOT STARTED/.test(r.out) && /no-such-option/.test(r.out) && /it runs again: sagebrush-host 0\.1\.2/.test(r.out) && !/Started:/.test(r.out) && files() === F2 && s?.version === "0.1.2" && s.port === P2, "options the host doesn't come up with: the unit and config from before are put back, and the host runs again", { out: r.out, s });
  // (a new version that won't start: rolled back, its reason in the note, and the options before it back too)
  extra = (words) => (linkVersion(layout(D).current) === "0.1.2" && words.includes("--name=new") ? ["--no-such-option"] : []);
  await inst(H, ["rollback", "--now"]);
  s = await st();
  ok(s?.version === "0.1.1", "(back on 0.1.1)", s);
  const A1 = args();
  // (a newer one in place for the next start: an older one isn't put over it, though it's the one that runs)
  r = await inst(v2, ["install", "--no-start"]);
  const F5 = files(), staged = r.code;
  r = await inst(v1, ["install"]);
  ok(staged === 0 && r.code !== 0 && /older than the 0\.1\.2/.test(r.out) && files() === F5 && linkVersion(layout(D).current) === "0.1.2", "an older version over a newer one installed with --no-start: refused, though the older one is running", r.out);
  switchTo(D, "0.1.1");
  r = await inst(v2, ["install", "--name-host", "new"]);
  s = await st();
  ok(r.code === 1 && /back on 0\.1\.1/.test(r.out) && /failed: Unknown option '--no-such-option'/.test(r.out) && !/Started:/.test(r.out) && s.version === "0.1.1" && args() === A1 && !kid.spawnargs.includes("--name=new"), "a version that won't start: rolled back, with the real reason; install says which one runs, puts its options back and exits 1", { out: r.out, s, args: args() });
  // (the same with the host stopped first: --now over one that can't be asked goes this way too)
  await halt();
  r = await inst(v2, ["install", "--name-host", "new"]);
  s = await st();
  ok(r.code === 1 && /back on 0\.1\.1/.test(r.out) && s?.version === "0.1.1" && args() === A1, "…and one installed over a stopped host is rolled back the same way", { out: r.out, s, args: args() });
  extra = () => [];

  });
  await service("its port taken during an upgrade", async () => {
  // (0.1.2 rolled back before: an install puts it on all the same)
  const { port: P2 } = await begin(v1);
  addFailed(D, "0.1.2");
  // (its port taken while it restarts into a new version: it waits, the version isn't blamed, and it starts by itself)
  let sq = null;
  atExit = () => { sq ??= Bun.listen({ hostname: "127.0.0.1", port: P2, socket: { data() {} } }); };
  const t0 = Date.now();
  r = await inst(v2, ["install"]);
  atExit = () => {};
  s = await st();
  ok(r.code === 1 && r.out.includes(`port ${P2} on 127.0.0.1 is taken`) && /starts by itself once it can/.test(r.out) && !/Started:|#pair=/.test(r.out) && s.version === "0.1.2" && s.waiting?.port === P2 && Date.now() - t0 < 40_000, "its port taken during an upgrade: it waits for it, and install says so", { out: r.out, s });
  const lines = readFileSync(join(sd, "journal"), "utf8").split(`port ${P2} on 127.0.0.1 is taken`).length - 1;
  r = await inst(H, ["pair"]);
  const r4 = await inst(H, ["install"]);
  ok(r.code === 1 && /isn't up yet: port/.test(r.out) && r4.code === 1 && /is taken/.test(r4.out) && r4.out.includes(`\n  ${H} install --port N`) && lines === 1, "…pair and install say why, and how to move it; the log says it once", { pair: r.out, install: r4.out, lines });
  sq.stop(true);
  s = await until(async () => { const x = await st(); return x && !x.waiting && x; }, 10000, 100);
  ok(s?.version === "0.1.2" && s.port === P2 && await until(() => !readPending(D), 10_000, 100) && !readFailed(D).includes("0.1.3") && linkVersion(layout(D).current) === "0.1.2", "the port free again: the new version starts, on it", s);
  });
  await service("its port taken for a moment, or before it starts", async () => {
  const { port: P2 } = await begin(v2), first = await pairWith(linkOf((await inst(H, ["pair"])).out));
  if (first.reply?.result?.paired !== "new") throw new Error("not paired"); first.client?.close();
  // (its port taken only until the new process waits for it, which then can't start for another reason: rolled back)
  {
    const odd = join(h, "sagebrush-open-models"), F = files(), had = existsSync(odd), p = s.pid;
    if (had) renameSync(odd, `${odd}.aside`);
    writeFileSync(odd, "a file in the way");
    let sq2 = null, waited = false;
    atExit = () => { if (!waited) sq2 ??= Bun.listen({ hostname: "127.0.0.1", port: P2, socket: { data() {} } }); };
    const go = inst(v2, ["install", "--work=", "--wait", "7"]);
    waited = !!(await until(async () => (await st())?.waiting?.port === P2, 20000, 50));
    sq2?.stop(true);
    r = await go;
    atExit = () => {};
    s = await until(async () => { const x = await st(); return x && !x.waiting && x; }, 10000, 100);
    ok(waited && r.code === 1 && /NOT STARTED: the host didn't come up/.test(r.out) && /it runs again/.test(r.out) && !/^NOT STARTED: port/m.test(r.out) && files() === F && s?.port === P2 && s.pid !== p, "its port free again as the new process waits, which then can't start: the options from before are put back, and the host runs", { out: r.out, s, waited });
    rmSync(odd);
    if (had) renameSync(`${odd}.aside`, odd);
  }
  // (a new version that comes up, and ends some seconds later, each time; it wrote the paired devices in a newer format)
  {
    ok(await until(() => !readPending(D), 10_000, 100), "(0.1.2's own trial is over)");
    const [late, dead] = [["0.1.3", "late"], ["0.1.4", "dead"]].map(([version, n]) => buildHost({ version, out: join(out, n), targets: [platformKey()], keys, entry: new URL(`./stubs/${n}-build.ts`, import.meta.url).pathname })[0]);
    const devices = () => { const f = JSON.parse(readFileSync(join(D, "sessions.json"), "utf8")); return [f.v, ...f.data.devices.map((d) => d.key)].join(); }, had = devices(), unit = readFileSync(unitF, "utf8");
    r = await inst(late, ["install"]);
    const v2 = devices();
    s = await until(async () => { const x = await st(); return x?.version === "0.1.2" && !x.waiting && x; }, 40_000, 100);
    ok(/Started: sagebrush-host 0\.1\.3/.test(r.out) && v2.startsWith("2,") && s?.version === "0.1.2" && readFailed(D).includes("0.1.3") && /upgrade to 0\.1\.3 failed/.test(s.note?.text ?? ""), "a new version that comes up and ends some seconds later, each time: the one before runs again, and says so", { out: r.out, v2, s });
    ok(devices() === had && had.startsWith("1,") && JSON.parse(readFileSync(join(D, "state", "newer-0.1.3", "sessions.json"), "utf8")).data.since === 2, "…with the devices it had, though the new version had put them in a format of its own, which is kept", { had, now: devices() });
    const c5 = await pairedClient({ url: `ws://127.0.0.1:${P2}/sagebrush`, ...first.at, device: first.device }, { kind: "browser" });
    ok(c5.reply?.result?.paired === "known", "…so a paired browser gets in again", c5.reply ?? c5.failed); c5.client?.close();
    // (under a service from before bin/start: the host has made it run that by now)
    writeFileSync(unitF, unit.replace("/bin/start ", "/bin/current ")); await exec(join(bin, "systemctl"), ["--user", "daemon-reload"], { PATH });
    const p = s.pid;
    kid.kill("SIGTERM");
    s = await until(async () => { const x = await st(); return x?.pid !== p && x?.port && x; }, 10_000, 100);
    ok(unit.includes("/bin/start ") && kid.spawnargs[0].endsWith("/bin/current") && await until(() => readFileSync(unitF, "utf8") === unit && readFileSync(join(sd, "loaded"), "utf8") === unit, 5000), "a service from before bin/start, which runs the host itself: made to run bin/start from the next start on", readFileSync(unitF, "utf8").match(/ExecStart.*/)?.[0]);
    // (one that ends at once, whatever it's asked: nothing of the host's own code in it)
    mkdirSync(join(exeOf(D, "0.1.4"), ".."), { recursive: true }); copyFileSync(dead, exeOf(D, "0.1.4"));
    const at = Date.now();
    const go = await adminCall(D, "restart", { to: "0.1.4", when: "now" });
    s = await until(async () => { const x = await st(); return x && x.pid !== s.pid && x; }, 30_000, 100);
    ok(go?.ok && s?.version === "0.1.2" && readFailed(D).includes("0.1.4") && linkVersion(layout(D).current) === "0.1.2" && Date.now() - at < 15_000 && readFileSync(join(sd, "journal"), "utf8").split("this version never comes up").length === 3, "a new version whose program ends at once: tried twice, and the one before runs again within seconds", { go, s, ms: Date.now() - at });
    // (the version before is one that knows nothing of copies, as hosts are today: the new one puts its files back itself.
    //  By the host's own update, under a service that runs bin/current; then by an install, which writes bin/start first)
    const [today, late6] = [["0.1.5", "today"], ["0.1.6", "late"]].map(([version, n]) => buildHost({ version, out: join(out, `${n}-${version}`), targets: [platformKey()], keys, entry: new URL(`./stubs/${n}-build.ts`, import.meta.url).pathname })[0]);
    r = await inst(today, ["install"]);
    ok(r.code === 0 && (await st())?.version === "0.1.5" && await until(() => !readPending(D), 15_000, 100), "(a version from before the copies runs)", r.out);
    const direct = unit.replace("/bin/start ", "/bin/current "), now = devices();
    writeFileSync(unitF, direct); await exec(join(bin, "systemctl"), ["--user", "daemon-reload"], { PATH });
    { const q = kid.pid; kid.kill("SIGTERM"); await until(async () => kid && kid.pid !== q && (await st())?.port, 10_000, 100); }
    mkdirSync(join(exeOf(D, "0.1.6"), ".."), { recursive: true }); copyFileSync(late6, exeOf(D, "0.1.6"));
    for (const [what, go] of [["its own update, its service running bin/current", () => adminCall(D, "restart", { to: "0.1.6", when: "now" })], ["an install, its service running bin/start", () => inst(late6, ["install"])]]) {
      const pid = kid.pid, runs = [], see = setInterval(() => { try { const v = devices()[0]; if (runs.at(-1) !== v) runs.push(v); } catch {} }, 50);
      await go();
      s = await until(async () => { const x = await st(); return x?.version === "0.1.5" && x.pid !== pid && !x.waiting && x.port && x; }, 60_000, 100);
      clearInterval(see);
      ok(s && runs.includes("2") && devices() === now && now.startsWith("1,") && linkVersion(layout(D).current) === "0.1.5" && existsSync(join(D, "state", "newer-0.1.6", "sessions.json")), `a new version that fails, over one from before the copies (${what}): that one can read its files again, and runs`, { s, runs, now, is: devices(), text: readFileSync(join(sd, "journal"), "utf8").slice(-1500) });
      if (what.startsWith("its own")) ok(readFileSync(unitF, "utf8") === direct, "…and a version on trial leaves its service as it is", readFileSync(unitF, "utf8").match(/ExecStart.*/)?.[0]);
    }
    // (over a stopped host, one that hangs: it counts no second start, so the install that waited for it puts the files back)
    await halt(); rmSync(join(D, "state", "newer-0.1.6"), { recursive: true }); writeFileSync(`${D}.hang`, "");
    r = await inst(late6, ["install"]);
    rmSync(`${D}.hang`); s = await st();
    ok(r.code === 1 && /the host didn't come up within/.test(r.out) && /it runs again: sagebrush-host 0\.1\.5/.test(r.out) && s?.version === "0.1.5" && devices() === now && existsSync(join(D, "state", "newer-0.1.6", "sessions.json")), "…and one that hangs once it has changed them: the install puts them back", { out: r.out, s, now, is: devices() });
  }
  r = await inst(v2, ["install", "--allow-downgrade"]);
  ok(r.code === 0 && (await st())?.version === "0.1.2" && await until(() => !readPending(D), 15_000, 100), "(back on 0.1.2)", r.out);
  await halt();

  // (its port taken, the host stopped: known at once)
  const sq = Bun.listen({ hostname: "127.0.0.1", port: P2, socket: { data() {} } });
  const t1 = Date.now(), F3 = files();
  r = await inst(v2, ["install"]);
  ok(r.code === 1 && r.out.includes(`port ${P2} on 127.0.0.1 is taken`) && r.out.split("never moves").length === 2 && !/Started:/.test(r.out) && files() === F3 && Date.now() - t1 < 8000, "its port taken before it starts: said at once, nothing changed, never on another", r.out);
  sq.stop(true);

  });
  await service("a host that can't be asked, uninstall", async () => {
  await begin(v2); await halt();
  const F3 = files();
  // (a host that can't be asked: nothing is done to it unasked)
  let asked = 0;
  const old = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => { asked++; return Response.json({ version: "0.1.0", pid: 1, service: true, dir: D }); } });
  writeFileSync(join(sd, "active"), "");
  const c1 = C0();
  // (its file is there a moment later: it has only just been started)
  setTimeout(() => writeFileSync(layout(D).admin, JSON.stringify({ port: old.port, token: "t", pid: process.pid }), { mode: 0o600 }), 1500);
  r = await inst(v2, ["install", "--name-host", "x"]);
  ok(r.code !== 0 && /too old to be asked/.test(r.out) && /--now/.test(r.out) && r.out.includes(`${H} upgrade --check && ${H} upgrade --no-wait`) && C0() === c1 && files() === F3 && asked === 0, "a running host from before the socket: left alone, nothing changed, and how to force it; its port is never asked anything", r.out);
  r = await inst(v2, ["pair"]);
  ok(r.code !== 0 && /from before/.test(r.out) && !linkOf(r.out) && asked === 0, "pair with such a host: no link, and it isn't asked for one", r.out);
  old.stop(true);
  rmSync(layout(D).admin, { force: true });
  r = await inst(v2, ["install", "--name-host", "x"]);
  ok(r.code !== 0 && /its host doesn't answer/.test(r.out) && C0() === c1 && files() === F3, "a service that runs with a host that doesn't answer: left alone too", r.out);
  rmSync(join(sd, "active"));
  const t2 = Date.now();
  r = await inst(H, ["pair"]);
  ok(r.code !== 0 && Date.now() - t2 < 8000 && /no sagebrush-host is running/.test(r.out) && r.out.includes(`\n  ${H} install`), "pair with no host running: it says so at once, and how to start it", r.out);
  // (its service just started, the host not up yet)
  writeFileSync(join(sd, "active"), "");
  const early = inst(H, ["pair"]);
  await sleep(1500);
  on = true; run1();
  r = await early;
  ok(r.code === 0 && linkOf(r.out) && /Waiting for the host to start/.test(r.out), "pair while the service starts: it waits for the host, then prints a link", r.out);
  await halt();
  // (one run by hand on the same folder)
  const own = spawnTracked(H, ["run", "--dir", D], { env: { HOME: h, PATH, SB_CLAUDE: agent }, stdio: "ignore" });
  await until(async () => (await st())?.port, 10000, 100);
  r = await inst(v2, ["install"]);
  ok(r.code !== 0 && /by itself, not as its service/.test(r.out) && C0() === c1 && files() === F3, "a host running by itself, not as the service: refused, nothing changed", r.out);
  own.kill("SIGTERM");
  await until(() => own.exitCode !== null, 5000);

  // (uninstall names what it leaves)
  for (const d of [".sagebrush-host-private", "sagebrush-open-models"]) mkdirSync(join(h, d), { recursive: true });
  r = await inst(H, ["uninstall"]);
  ok(r.code === 0 && [D, join(h, ".sagebrush-host-private"), join(h, "sagebrush-open-models")].every((d) => existsSync(d) && r.out.includes(`- ${d}:`)) && r.out.includes(`\n  rm -rf ${D} ${join(h, ".sagebrush-host-private")}`), "uninstall: every folder it leaves is named, with how to delete the host's own, and none is deleted", r.out);
  });
  clearInterval(poll);
  servicePrinted = all;
}

// ---- a Mac's launchd (a stand-in launchctl; the executable thinks it's on a Mac: stubs/mac-cli.ts). launchd starts a
//      service again with the plist it loaded, whatever the file says since
if (process.platform === "linux") {
  const h = join(home, "mac"), sd = join(h, "sd"), bin = join(h, "bin"), D = join(h, ".sagebrush-host");
  for (const d of [sd, bin, join(h, "work")]) mkdirSync(d, { recursive: true });
  writeFileSync(join(bin, "launchctl"), `#!/bin/sh
cd "${sd}"; echo "$*" >> calls
want() { echo $1 > want.$$; mv want.$$ want; }
case $1 in
  bootstrap) cp "$3" loaded; want r ;;
  bootout) [ -e pid ] || { echo "Boot-out failed: 3: No such process" >&2; exit 3; }; want s; while [ -e pid ]; do sleep 0.05; done ;;
  print) [ -e loaded ] || exit 113; [ -e pid ] && echo "	pid = $(cat pid)"; exit 0 ;;
esac
`, { mode: 0o755 });
  let kid = null, on = false, atExit = () => {};
  const run1 = () => {
    const t = readFileSync(join(sd, "loaded"), "utf8"), un = (x) => x.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
    const words = [.../<key>ProgramArguments<\/key>\s*<array>([\s\S]*?)<\/array>/.exec(t)[1].matchAll(/<string>(.*?)<\/string>/g)].map((m) => un(m[1]));
    const env = Object.fromEntries([.../<key>EnvironmentVariables<\/key>\s*<dict>([\s\S]*?)<\/dict>/.exec(t)[1].matchAll(/<key>(.*?)<\/key><string>(.*?)<\/string>/g)].map((m) => [un(m[1]), un(m[2])]));
    const p = kid = spawnTracked(words[0], words.slice(1), { env: { HOME: h, SB_TRIAL_SECONDS: "20", ...env }, stdio: "ignore" });
    writeFileSync(join(sd, "pid"), String(p.pid));
    p.on("exit", () => { atExit(); rmSync(join(sd, "pid"), { force: true }); if (kid === p) kid = null; if (on) setTimeout(() => { if (on && !kid) run1(); }, 100); });
  };
  const poll = setInterval(() => {
    const w = wanted(sd); if (w === null) return;
    on = w === "r";
    if (on && !kid) run1(); else if (!on) kid?.kill("SIGTERM");
  }, 30);
  const go = (args, env = {}) => exec(mac, args, { HOME: h, PATH: `${bin}:${process.env.PATH}`, ...env });
  const st = () => adminCall(D, "status"), H = join(D, "bin", "current");
  const plist = join(h, "Library", "LaunchAgents", "space.sagebrush.host.plist");
  const begin = async () => { r = await go(["install", "--work", join(h, "work")]); if (r.code !== 0 || !(await st())?.port) throw new Error(`the host this part begins with didn't start: ${r.out}`); };
  await part("a Mac's service", async () => {
  r = await go(["install", "--work", join(h, "work")]);
  ok(r.code === 0 && /Started:/.test(r.out) && linkOf(r.out) && kid?.spawnargs.includes(`--dir=${D}`), "macOS: a first install loads the LaunchAgent, and the host answers", r.out);
  const p0 = (await st()).pid;
  r = await go(["install"]);
  ok(r.code === 0 && /Already running/.test(r.out) && (await st()).pid === p0, "…again with nothing new: not restarted", r.out);
  r = await go(["install", "--name-host", "one"]);
  ok(r.code === 0 && kid.spawnargs.includes("--name=one"), "…with new options: loaded again, and the host has them", kid?.spawnargs);
  // (an install stopped while it waited: the plist is written, launchd still has the one before)
  const cf = join(D, "config.json"), j = JSON.parse(readFileSync(cf, "utf8"));
  writeFileSync(plist, readFileSync(plist, "utf8").replace("--name=one", "--name=two"));
  j.data.service.args = j.data.service.args.map((a) => a.replace("--name=one", "--name=two"));
  writeFileSync(cf, JSON.stringify(j));
  r = await go(["install"]);
  ok(r.code === 0 && !/Already running/.test(r.out) && /Started:/.test(r.out) && kid.spawnargs.includes("--name=two"), "macOS: a plist written but never loaded (an install interrupted): the next install loads it, and doesn't say its options run before they do", { out: r.out, args: kid?.spawnargs });
  // (a plist from before bin/start)
  {
    const t = readFileSync(plist, "utf8"), old = t.replace("/bin/start</string>", "/bin/current</string>"), p = kid.pid;
    writeFileSync(plist, old); writeFileSync(join(sd, "loaded"), old);
    const c = JSON.parse(readFileSync(cf, "utf8"));
    c.data.service.loaded = createHash("sha256").update(old).digest("hex");
    writeFileSync(cf, JSON.stringify(c));
    kid.kill("SIGTERM");
    ok(old !== t && await until(() => kid && kid.pid !== p && readFileSync(plist, "utf8") === t, 10_000, 100), "macOS: a plist from before bin/start, which runs the host itself: made to run bin/start, once it's loaded again", readFileSync(plist, "utf8"));
    r = await go(["install"]);
    ok(r.code === 0 && kid.spawnargs[0].endsWith("/bin/start"), "macOS: …which an install does", kid.spawnargs);
  }
  });
  await part("a Mac's service: its port taken", async () => {
  await begin();
  // (its port taken, the host waiting for it: moved to a free one)
  const M1 = (await st()).port, M2 = await freePort();
  let sq = null;
  atExit = () => { sq ??= Bun.listen({ hostname: "127.0.0.1", port: M1, socket: { data() {} } }); };
  kid.kill("SIGTERM");
  ok(await until(async () => (await st())?.waiting?.port === M1, 15000, 100), "(macOS: the host waits for its port)");
  r = await go(["install", "--port", String(M2), "--wait", "5"]);
  ok(r.code === 0 && (await st())?.port === M2 && !(await st()).waiting && linkOf(r.out)?.endsWith(`port=${M2}`), "macOS: a host that waits for its port, installed with --port N: it's loaded again and runs on N", { out: r.out, args: kid?.spawnargs });
  atExit = () => {}; sq?.stop(true);
  });
  await part("a Mac's service: a host that doesn't answer, uninstall", async () => {
  await begin();
  // (a running host that doesn't answer isn't restarted unasked)
  const am = readFileSync(layout(D).admin, "utf8"), p1 = kid.pid;
  rmSync(layout(D).admin);
  r = await go(["install", "--name-host", "three"]);
  ok(r.code !== 0 && /doesn't answer/.test(r.out) && kid.pid === p1 && !readFileSync(plist, "utf8").includes("three"), "macOS: a running host that doesn't answer is left alone without --now", r.out);
  writeFileSync(layout(D).admin, am, { mode: 0o600 });
  r = await exec(H, ["uninstall"], { HOME: h, PATH: `${bin}:${process.env.PATH}` });
  ok(r.code === 0 && !existsSync(plist) && !kid, "macOS: uninstall unloads and removes it", r.out);
  });
  clearInterval(poll);
}
if (process.platform === "linux") {
  const printed = (await Promise.all(servicePrinted)).flat().filter(Boolean), wrongs = printed.flatMap(badCommands);
  ok(wrongs.length === 0 && printed.length > 40, "every command printed in this section is on a line of its own, and every block of them is shell", wrongs);
}
await done();
