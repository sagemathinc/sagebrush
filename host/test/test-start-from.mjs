// install.sh --start-from FILE (host/install.sh): a host on a Linux without systemd, started by a line in a file that the
// computer runs at its start, and kept running by the script `keep`. Against a local release folder, with a stand-in
// host: install, the line in FILE, several starts at once, an end and an update's restart, another option, a host that
// doesn't come up, a file that can't be written, the pairing link's screen, and taking it out again.
//   bun host/test/test-start-from.mjs
// ci: checks.1 order=69 runner=bun
import { createHash, generateKeyPairSync } from "node:crypto";
import { chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, readlinkSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { installScript } from "../release/install-sh.ts";
import { FORMAT, signManifest } from "../src/release/upgrade.ts";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done } = check("start-from");
if (process.platform !== "linux") { ok(true, "(only Linux has it)"); done(); process.exit(); }
// (a space and a quote: every path it writes is quoted)
const h = join(tempHome("sbkeep-"), "ho\\t me'"), dir = join(h, ".sagebrush-host"), S = `${dir}-start`, keep = join(S, "keep"), F = join(h, "init.sh");
mkdirSync(h);
// ---- the stand-in host: a program of its own (keep knows the host's processes by the program they run)
// (compiled in a folder with a plain name: bun build takes a backslash for a slash)
const plain = tempHome("sbkeep-build-"), src = join(plain, "stub.ts"), exe = join(plain, "stub");
writeFileSync(src, `
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
const a = process.argv.slice(2), d = a[a.indexOf("--dir") + 1], H = process.env.HOME, up = d + "/up";
const alive = () => { try { process.kill(Number(readFileSync(up, "utf8")), 0); return true; } catch { return false; } };
if (a[0] === "adopt") {
  appendFileSync(H + "/adopts", "x");
  if (!existsSync(d + "/bin/current")) { mkdirSync(d + "/versions/0.1.4", { recursive: true }); mkdirSync(d + "/bin"); copyFileSync(process.execPath, d + "/versions/0.1.4/sagebrush-host"); symlinkSync("../versions/0.1.4/sagebrush-host", d + "/bin/current"); }
} else if (a[0] === "upgrade") process.exit(alive() ? 0 : 1);
else if (a[0] === "pair") { if (existsSync(H + "/pair-once") && existsSync(H + "/pairs-one")) process.exit(1); if (existsSync(H + "/pair-once")) writeFileSync(H + "/pairs-one", ""); appendFileSync(H + "/pairs", "x"); console.log("LINK-" + readFileSync(H + "/pairs", "utf8").length); }
else if (a[0] === "wait") setInterval(() => {}, 1000);
else if (a[0] === "browsers") console.log("BROWSER-LIST");
else if (a[0] === "run") {
  appendFileSync(H + "/runs", JSON.stringify({ args: a, service: process.env.SB_HOST_SERVICE, token: process.env.SB_RELAY_TOKEN, path: process.env.PATH }) + "\\n");
  if (a.includes("--port=99999")) { console.log("a bad port"); process.exit(2); }
  writeFileSync(up, String(process.pid));
  process.on("SIGTERM", () => { rmSync(up); process.exit(0); });
  process.on("SIGUSR2", () => { rmSync(up); process.exit(75); });
  setInterval(() => {}, 1000);
}
`);
const built = Bun.spawnSync([process.execPath, "build", "--compile", src, "--outfile", exe], { cwd: plain, stdout: "pipe", stderr: "pipe" });
if (built.exitCode !== 0) throw new Error(built.stderr.toString());
const keyOf = () => { const { privateKey, publicKey } = generateKeyPairSync("ed25519"); return { privateKey, raw: Buffer.from(publicKey.export({ format: "jwk" }).x, "base64url").toString("base64") }; };
const K = keyOf(), R = keyOf(), body = readFileSync(exe), plat = `linux-${process.arch}`, E = `sagebrush-host-${plat}`;
const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
const m = Buffer.from(JSON.stringify({ format: FORMAT, channel: "dev", version: "0.1.4", created: iso(Date.now() - 1e6), valid_until: iso(Date.now() + 1e9), files: { [plat]: { name: E, sha256: createHash("sha256").update(body).digest("hex"), size: body.length } } }, null, 1) + "\n");
const release = { "manifest.json": m, "manifest.sig": signManifest(m, K.privateKey) + "\n", [E]: body };
const srv = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(q) { const n = new URL(q.url).pathname.slice(1); return n in release ? new Response(release[n]) : new Response("no", { status: 404 }); } });
const B = `http://127.0.0.1:${srv.port}`, script = join(h, "install.sh");
writeFileSync(script, installScript({ active: K.raw, recovery: R.raw }, readFileSync(new URL("../install.sh", import.meta.url), "utf8")));

const text = (f) => { try { return readFileSync(f, "utf8"); } catch { return ""; } };
const sh = async (args, env = {}) => {
  const p = Bun.spawn(args, { cwd: h, env: { HOME: h, PATH: process.env.PATH, ...env }, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  return { code, out: out + err };
};
const install = (args = [], env) => sh(["sh", script, B, "--start-from", "init.sh", ...args], env);
const runs = () => text(join(h, "runs")).split("\n").filter(Boolean).map((l) => JSON.parse(l));
/** this home's processes: the hosts, and the keepers */
const procs = () => {
  const host = [], keepers = [];
  for (const p of readdirSync("/proc")) {
    if (!/^\d+$/.test(p)) continue;
    try {
      if (readlinkSync(`/proc/${p}/exe`).startsWith(`${dir}/versions/`)) host.push(Number(p));
      else if (readFileSync(`/proc/${p}/cmdline`, "utf8").includes(`${keep}\0run`)) keepers.push(Number(p));
    } catch {}
  }
  return { host, keepers };
};
const one = () => until(() => { const p = procs(); return p.host.length === 1 && p.keepers.length === 1 && existsSync(join(dir, "up")) && p; }, 60_000);
const extra = [];
const MINE = "#!/bin/bash\nset -e\necho mine\nexec true";

try {
  let r = await sh(["sh", script, B, "--start-from", "init.sh", "--no-start"]);
  ok(r.code !== 0 && !existsSync(dir) && !existsSync(S) && !existsSync(F), "an option that doesn't go with it: refused, nothing made", r);
  r = await sh(["sh", script, B, "--start-from", "init.sh", "--dir", h]);
  ok(r.code !== 0 && /other things in it|can't be Sagebrush's folder/.test(r.out) && !existsSync(`${h}-start`), "the home folder as the host's folder: refused, nothing made", r);
  writeFileSync(F, "#!/usr/bin/env python3\n");
  r = await install();
  ok(r.code !== 0 && /isn't a shell script/.test(r.out) && !existsSync(S) && text(F) === "#!/usr/bin/env python3\n", "a FILE for another program: refused, and as it was", r);

  writeFileSync(F, MINE); chmodSync(F, 0o755);
  // (config.json as a host installed as a service has it: state-file.ts, compact)
  mkdirSync(join(dir, "bin"), { recursive: true }); symlinkSync("../versions/0.1.3/sagebrush-host", join(dir, "bin", "current"));
  writeFileSync(join(dir, "config.json"), '{"v":1,"data":{"channel":"dev","service":{"name":"sagebrush-host","args":[]}}}');
  r = await install();
  ok(r.code !== 0 && /installed as a service/.test(r.out) && !existsSync(S) && !existsSync(join(h, "adopts")) && text(F) === MINE, "a host that's installed as a service: refused, nothing touched", r);
  rmSync(dir, { recursive: true });
  mkdirSync(S); writeFileSync(join(S, "notes.txt"), "mine");
  r = await install();
  ok(r.code !== 0 && /other things in it/.test(r.out) && readdirSync(S).join() === "notes.txt" && !existsSync(dir), "a folder of the person's where keep's would be: refused, as it was", r);
  rmSync(S, { recursive: true });
  r = await install(["--port", "99999"], { SB_RELAY_TOKEN: "stand-in-token-first" });
  ok(r.code !== 0 && /NOT STARTED/.test(r.out) && !/runs again/.test(r.out) && !existsSync(keep) && !existsSync(join(dir, "state", "relay-token")) && text(F) === MINE && !procs().keepers.length, "a first install that doesn't come up: nothing runs, no token is left, FILE as it was", r);
  rmSync(join(h, "runs"));
  r = await install(["--relay", "wss://relay.example/a'b", "--name-host", "my\\thost"], { SB_RELAY_TOKEN: "stand-in-token-0123" });
  let p = await one();
  const first = runs()[0];
  ok(r.code === 0 && p && first.service === "1" && JSON.stringify(first.args) === JSON.stringify(["run", "--dir", dir, "--update-url", B, "--channel", "dev", "--relay=wss://relay.example/a'b", "--name=my\\thost"]), "installed: one host runs, with its options as given, and knows that it's started again", { r, first });
  ok(first.token === undefined, "the host has the relay token from its file, not from the installer's environment", first);
  ok(!/LINK/.test(r.out) && /in a terminal of their own/.test(r.out) && !existsSync(join(h, "pairs")), "run without a terminal: no pairing link is made", r.out);
  const token = join(dir, "state", "relay-token");
  ok(text(token) === "stand-in-token-0123\n" && (statSync(token).mode & 0o777) === 0o600 && !text(keep).includes("stand-in-token") && !r.out.includes("stand-in-token"), "the relay token is in its own file, private, and nowhere else");
  const lines = text(F).split("\n");
  ok(lines[0] === "#!/bin/bash" && /# sagebrush-host$/.test(lines[1]) && [lines[0], ...lines.slice(2)].join("\n").trimEnd() === MINE && (statSync(F).mode & 0o777) === 0o755, "FILE has one line more, after its first; the rest and its mode stay", lines);

  r = await install(["--relay", "wss://relay.example/a'b", "--name-host", "my\\thost"], { PATH: `${process.env.PATH}:/nowhere` });
  ok(r.code === 0 && /Already running/.test(r.out) && procs().host[0] === p.host[0] && text(F).split("\n").length === lines.length, "the same again, from a shell with another PATH: nothing restarted, no second line", r);
  r = await install(["--direct", "off"]);
  ok(r.code !== 0 && /--now/.test(r.out) && procs().host[0] === p.host[0], "other options while it runs: refused, the host goes on", r);
  r = await sh(["sh", script, B, "--start-from", "second.sh", "--now"]);
  ok(r.code !== 0 && /started from another file/.test(r.out) && !existsSync(join(h, "second.sh")) && procs().host[0] === p.host[0], "another FILE: refused, as the first would keep its line", r);
  r = await install(["--direct", "off", "--now"]);
  p = await one();
  ok(r.code === 0 && p && runs().at(-1).args.includes("--direct=off") && !runs().at(-1).args.some((x) => x.startsWith("--relay")) && runs().at(-1).path === first.path, "…with --now: it runs with the new ones, and the PATH of the first install", r);

  process.kill(p.host[0], "SIGUSR2");
  ok(await until(() => runs().length === 3, 60_000) && (p = await one()), "an update's restart (75): started again");
  process.kill(p.host[0], "SIGKILL");
  ok(await until(() => runs().length === 4, 60_000) && (p = await one()), "a host that was killed: started again");
  // (a program of the person's in a folder of theirs under the host's: the stand-in by another name, as a system's own
  // program may be one of many in one file, which goes by its name)
  mkdirSync(join(dir, "work")); copyFileSync(exe, join(dir, "work", "mine"));
  const theirs = Bun.spawn([join(dir, "work", "mine"), "wait"]);
  r = await sh([keep, "stop"]);
  ok(r.code === 0 && !procs().host.length && !procs().keepers.length, "keep stop: nothing of it runs", { r, p: procs() });
  ok(theirs.exitCode === null && theirs.signalCode === null, "…and a program of the person's in a folder under the host's goes on");
  theirs.kill("SIGKILL");
  await Promise.all([1, 2, 3, 4].map(() => sh([F])));
  p = await one();
  // (each start has ended or keeps the host once the lock is taken; those that didn't get it are gone)
  ok(p && runs().length === 5, "four starts at once by FILE: one host", { p: procs(), runs: runs().length });
  process.kill(p.keepers[0], "SIGKILL");
  await until(() => !procs().keepers.length);
  r = await sh([keep, "stop"]);
  ok(r.code === 0 && !procs().host.length, "a host whose keeper was killed is stopped too", { r, p: procs() });

  const was = text(keep);
  await sh([keep, "start"]); await one();
  const adopts = text(join(h, "adopts")), link = readlinkSync(join(dir, "bin", "current"));
  r = await install(["--port", "99999", "--now"], { SB_RELAY_TOKEN: "another-stand-in-456" });
  p = await one();
  ok(r.code !== 0 && /NOT STARTED/.test(r.out) && /a bad port/.test(r.out) && p && text(keep) === was && text(token) === "stand-in-token-0123\n" && runs().at(-1).args.includes("--direct=off") && runs().at(-1).token === undefined && /runs again as it was/.test(r.out), "a host that doesn't come up: its log is shown, and the options and token from before run again", r);
  ok(text(join(h, "adopts")) === adopts && readlinkSync(join(dir, "bin", "current")) === link, "…and a host that's there keeps its version, whatever the installer brings");
  await sh([keep, "stop"]); rmSync(token); await sh([keep, "start"]); await one();
  r = await install(["--port", "99999", "--now"], { SB_RELAY_TOKEN: "another-stand-in-456" });
  ok(r.code !== 0 && !existsSync(token) && (await one()) && runs().at(-1).token === undefined, "…a host that had no token has none again", r);

  if (Bun.which("script")) {
    const before = text(join(h, "pairs")).length;
    const atTerminal = async () => {
    const t = Bun.spawn(["script", "-qec", `sh -c '"$KEEP" pair'`, "/dev/null"], { cwd: h, env: { HOME: h, PATH: process.env.PATH, TERM: "xterm", KEEP: keep }, stdin: "pipe", stdout: "pipe", stderr: "ignore" });
    let seen = "";
    const reading = (async () => { for await (const c of t.stdout) seen += new TextDecoder().decode(c); })();
    const shown = await until(() => seen.includes("press Enter"), 60_000);
    t.stdin.write("\n"); t.stdin.flush();
    await t.exited; await reading;
    return { seen, shown, code: t.exitCode };
    };
    const { seen, shown, code } = await atTerminal();
    const at = (s) => seen.indexOf(s);
    ok(code === 0 && shown && at("\x1b[?1049h") >= 0 && at("\x1b[?1049h") < at("LINK-") && at("LINK-") < at("\x1b[?1049l") && at("LINK-") === seen.lastIndexOf("LINK-"), "at a terminal the link is on a screen of its own, cleared on Enter", seen);
    ok(at("BROWSER-LIST") > at("\x1b[?1049l"), "…then the browsers paired with the host are listed", seen);
    ok(text(join(h, "pairs")).length === before + 2, "…and a new link, shown to nobody, ends the one that was shown");
    writeFileSync(join(h, "pair-once"), "");
    const x = await atTerminal();
    ok(x.shown && x.code !== 0 && /Couldn't end the link/.test(x.seen), "a link that couldn't be ended: said, and not a success", x);
  }

  // (a folder nothing can be written to stands for a full disk; root can write anywhere)
  if (process.getuid() !== 0) {
    const ro = join(h, "ro"), G = join(ro, "real.sh"), was2 = text(F);
    mkdirSync(ro); writeFileSync(G, was2); chmodSync(ro, 0o500);
    writeFileSync(keep, text(keep).replace(/^from=.*$/m, () => `from='${G.replaceAll("'", `'\\''`)}'`));
    r = await sh([keep, "remove"]);
    ok(r.code !== 0 && /yourself/.test(r.out) && text(G) === was2 && existsSync(keep), "FILE can't be written: it's as it was, and what to do is said", r);
    chmodSync(ro, 0o700);
    writeFileSync(keep, text(keep).replace(/^from=.*$/m, () => `from='${F.replaceAll("'", `'\\''`)}'`));
  }
  writeFileSync(join(S, "notes.txt"), "mine");
  r = await sh([keep, "remove"]);
  ok(r.code === 0 && readdirSync(S).join() === "notes.txt" && r.out.includes("Left as it is"), "keep remove: a file of the person's in keep's folder stays, and is named", r);
  rmSync(S, { recursive: true });
  ok(!procs().host.length && !procs().keepers.length && existsSync(join(dir, "bin", "current")) && r.out.includes("rm -r "), "…stopped, and the host's folder left", r);
  ok(text(F).trimEnd() === MINE && (statSync(F).mode & 0o777) === 0o755, "…and FILE is as it was before", text(F));

  // (a FILE that isn't there, and one that's a link)
  symlinkSync(join(h, "real.sh"), join(h, "link.sh")); writeFileSync(join(h, "real.sh"), "echo mine\n");
  r = await sh(["sh", script, B, "--start-from", "link.sh"]);
  ok(r.code === 0 && readlinkSync(join(h, "link.sh")) === join(h, "real.sh") && /^\[.*# sagebrush-host\necho mine\n$/.test(text(join(h, "real.sh"))), "a FILE that's a link stays one; without a first line for a shell, the line is the first", text(join(h, "real.sh")));
  await sh([keep, "remove"]);
  r = await sh(["sh", script, B, "--start-from", "new.sh"]);
  ok(r.code === 0 && /^#!\/bin\/bash\n\[.*# sagebrush-host\n$/.test(text(join(h, "new.sh"))) && (statSync(join(h, "new.sh")).mode & 0o100), "a FILE that isn't there is made", text(join(h, "new.sh")));
  await sh([keep, "remove"]);

  // (a folder that isn't there yet, written with a slash at its end, through a link and with "..": one folder, one keep)
  mkdirSync(join(h, "real")); symlinkSync("real", join(h, "via"));
  const D = join(h, "real", "new"), K2 = `${D}-start/keep`;
  extra.push(K2, `${D}/-start/keep`);
  const at = (d) => sh(["sh", script, B, "--start-from", "slash.sh", "--dir", d]);
  r = await at(`${h}/via/new/`);
  ok(r.code === 0 && existsSync(K2) && readdirSync(join(h, "real")).sort().join() === "new,new-start" && !readdirSync(D).includes("-start"), "a new folder written with a slash at its end, under a link: keep is beside its real path", r);
  const again = [];
  for (const d of [`${h}/via/new/`, D, `${h}//via//new//`, "real/none/../new"]) again.push(await at(d));
  ok(again.every((x) => x.code === 0 && /Already running/.test(x.out)) && text(join(h, "slash.sh")).match(/# sagebrush-host$/gm).length === 1, "…again, written in four ways: the same host, and one line in FILE", again);
  r = await sh([K2, "remove"]);
  ok(r.code === 0 && !existsSync(`${D}-start`) && !/sagebrush-host/.test(text(join(h, "slash.sh"))) && readdirSync(join(h, "real")).join() === "new", "…and keep remove leaves no other keep and no line", r);
} finally {
  for (const k of [keep, ...extra]) if (existsSync(k)) await sh([k, "stop"]);
  for (const x of [...procs().keepers, ...procs().host]) try { process.kill(x, "SIGKILL"); } catch {}
  srv.stop(true);
}
done();
