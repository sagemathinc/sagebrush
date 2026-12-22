// The host as a service (host/src/release/service.ts): the systemd unit and the LaunchAgent made from a spec (quoting
// and escaping, the service marker, restarts, a private umask, never a secret), and the command line's options.
//   bun host/test/test-service.mjs
// ci: checks.1 order=67 runner=bun
import { DEFAULT_NAME, PASS_ENV, expand, launchdLabel, launchdPlist, plistPath, serviceOwner, systemdQuote, systemdUnit, takeOpts, unitPath } from "../src/release/service.ts";
import * as svc from "../src/release/service.ts";
import { join } from "node:path";
import { check } from "./kit.mjs";

const { ok, done } = check("service");
ok(systemdQuote("/home/a/bin/current") === "/home/a/bin/current", "a plain word stays as it is");
ok(systemdQuote("/home/a b/x") === '"/home/a b/x"', "a word with a space is quoted");
ok(systemdQuote('say "hi" \\ now') === '"say \\"hi\\" \\\\ now"', "quotes and backslashes are escaped inside quotes");
ok(systemdQuote("100%") === '"100%%"' && systemdQuote("$HOME") === '"$$HOME"', "% and $ can't expand: %% and $$");
let threw = false; try { systemdQuote("a\nExecStartPost=/bin/evil"); } catch { threw = true; }
ok(threw, "a line break can't be in a word (no line of its own in the unit)");
const spec = { exec: "/home/u/.sagebrush-host/bin/current", args: ["--dir", "/home/u/.sagebrush-host", "--relay", "wss://relay.example/x?a=1&b=%"], env: { PATH: "/usr/bin:/bin", LANG: "C.UTF-8" }, dir: "/home/u/.sagebrush-host", name: DEFAULT_NAME, log: "/home/u/.sagebrush-host/logs/host.log" };
const unit = systemdUnit(spec);
ok(/^ExecStart=\/home\/u\/\.sagebrush-host\/bin\/current --dir \/home\/u\/\.sagebrush-host --relay "wss:\/\/relay\.example\/x\?a=1&b=%%"$/m.test(unit), "ExecStart runs bin/current with the host's options, each a word", unit);
ok(/^Restart=always$/m.test(unit) && /^StartLimitIntervalSec=0$/m.test(unit), "it restarts whenever it ends (an upgrade's exit 75 too), with no limit");
ok(/^Environment="SB_HOST_SERVICE=1"$/m.test(unit), "the host knows it's under its service (an upgrade restarts only then)");
ok(/^UMask=0077$/m.test(unit), "files the host makes are private (umask 077)");
ok(/^Environment="PATH=\/usr\/bin:\/bin"$/m.test(unit) && /^WantedBy=default\.target$/m.test(unit), "the installing shell's PATH, and started at login");
threw = false; try { systemdUnit({ ...spec, env: { "A B": "x" } }); } catch { threw = true; }
ok(threw, "a variable name that isn't one: refused");
ok(!PASS_ENV.some((k) => /TOKEN|KEY|SECRET|PASSWORD/i.test(k)), "nothing secret is passed into a unit (units are readable by the user's other processes)");
const plist = launchdPlist({ ...spec, args: ["--name", "<a & b>"] });
ok(plist.includes("<string>&lt;a &amp; b&gt;</string>") && !plist.includes("<a & b>"), "the plist escapes its strings");
ok(plist.includes(`<key>Label</key><string>${launchdLabel(DEFAULT_NAME)}</string>`) && /<key>KeepAlive<\/key><true\/>/.test(plist) && /<key>RunAtLoad<\/key><true\/>/.test(plist), "the LaunchAgent: its label, started at login and kept alive");
ok(/<key>SB_HOST_SERVICE<\/key><string>1<\/string>/.test(plist) && /<key>Umask<\/key><integer>63<\/integer>/.test(plist), "the service marker and a private umask (63 = 0o77)");
ok(plist.includes("<key>StandardOutPath</key><string>/home/u/.sagebrush-host/logs/host.log</string>"), "its output goes to the host's log");
ok(launchdLabel("work") === "space.sagebrush.host.work" && unitPath("x", "/h") === "/h/.config/systemd/user/x.service" && plistPath(DEFAULT_NAME, "/h") === "/h/Library/LaunchAgents/space.sagebrush.host.plist", "names and paths of the unit and the plist");
const t = takeOpts(["--dir", "/d", "--origin=https://a", "--origin", "https://b", "--no-start", "extra"], ["--dir", "--origin"], ["--no-start"]);
ok(t.got["--dir"] === "/d" && JSON.stringify(t.multi["--origin"]) === '["https://a","https://b"]' && t.got["--no-start"] === true && JSON.stringify(t.rest) === '["extra"]', "options: values (either form), repeated ones, flags, and the rest", t);
threw = false; try { takeOpts(["--dir"], ["--dir"], []); } catch { threw = true; }
ok(threw, "an option missing its value: refused");
// (the executable's own path isn't expanded by systemd: a $ in it stays one; in an argument it's $$)
const dollar = systemdUnit({ ...spec, exec: "/home/u/a$b/bin/current", args: ["--dir", "/home/u/a$b"] });
ok(/^ExecStart="\/home\/u\/a\$b\/bin\/current" "--dir" "\/home\/u\/a\$\$b"$/m.test(dollar) || /^ExecStart="\/home\/u\/a\$b\/bin\/current" --dir "\/home\/u\/a\$\$b"$/m.test(dollar), "a $ in the executable's path stays a single $ (systemd doesn't expand it there); in an argument it's $$", dollar.split("\n").find((l) => l.startsWith("ExecStart")));
if (Bun.which("systemd-analyze")) {
  const { mkdtempSync, mkdirSync, writeFileSync } = await import("node:fs");
  const t = mkdtempSync("/tmp/sbsvc-"), d = join(t, "a$b");
  mkdirSync(join(d, "bin"), { recursive: true });
  writeFileSync(join(d, "bin", "current"), "#!/bin/sh\n", { mode: 0o755 });
  writeFileSync(join(t, "h.service"), systemdUnit({ ...spec, exec: join(d, "bin", "current"), args: ["--dir", d], dir: d }));
  const v = Bun.spawnSync(["systemd-analyze", "verify", join(t, "h.service")], { stdout: "pipe", stderr: "pipe" });
  const said = v.stdout.toString() + v.stderr.toString();
  ok(!/not executable|No such file/.test(said), "systemd-analyze verify finds the executable in a folder with a $ in its name", said);
  (await import("node:fs")).rmSync(t, { recursive: true, force: true });
}
// (each unit and plist names the host folder it's for; one without the mark isn't this installer's)
for (const d of ["/home/u/.sagebrush-host", "/home/u/a b--c%d/h", "/home/ü/x"]) {
  ok(serviceOwner(systemdUnit({ ...spec, dir: d })) === d && serviceOwner(launchdPlist({ ...spec, dir: d })) === d, `the unit and the plist name their host folder (${d})`);
}
ok(!launchdPlist({ ...spec, dir: "/a--b" }).includes("<!-- sagebrush-host dir=/a--b"), "the plist's mark has no -- in its comment");
ok(serviceOwner("[Unit]\nDescription=someone else's\n[Service]\nExecStart=/usr/bin/true\n") === null, "a unit without the mark: not this installer's");
// (a relative path is from where the person ran the command: install.sh says where, SB_CALLER_CWD)
const was = process.env.SB_CALLER_CWD;
process.env.SB_CALLER_CWD = "/home/u/projects";
ok(expand("work/x") === "/home/u/projects/work/x" && expand("/abs") === "/abs", "a relative path is from the caller's folder (SB_CALLER_CWD), an absolute one as it is", expand("work/x"));
process.env.SB_CALLER_CWD = "relative/nope";
ok(expand("w") === join(process.cwd(), "w"), "SB_CALLER_CWD that isn't absolute is ignored");
if (was === undefined) delete process.env.SB_CALLER_CWD; else process.env.SB_CALLER_CWD = was;
// (the same host folder however it's spelled: a symlink to it, a relative path with .., another case where the file
//  system ignores case; a genuinely different folder is still another one)
{
  const { mkdtempSync, mkdirSync, symlinkSync, rmSync, existsSync } = await import("node:fs");
  const same = svc.sameFolder ?? (() => undefined);
  const t = mkdtempSync("/tmp/sbsvc-"), real = join(t, "real", "host"), link = join(t, "link"), other = join(t, "other");
  mkdirSync(real, { recursive: true }); mkdirSync(other, { recursive: true });
  symlinkSync(real, link);
  ok(same(link, real) === true && same(real, link) === true, "the same folder through a directory symlink", { link, real });
  ok(same(join(link, "new"), join(real, "new")) === true, "a folder not there yet, under a symlinked spelling of its parent: the same one");
  process.env.SB_CALLER_CWD = other;
  ok(same(expand("../real/host"), link) === true && same(expand("../link"), real) === true, "the same folder through a relative path with .. (from the caller's folder)", expand("../real/host"));
  ok(same(real, other) === false && same(link, other) === false && same(join(t, "nowhere"), real) === false && same(join(t, "a"), join(t, "b")) === false, "a genuinely different folder (there or not): another one");
  const upper = join(t, "Case");
  mkdirSync(upper);
  if (existsSync(join(t, "case"))) ok(same(upper, join(t, "case")) === true, "the same folder in another case, where the file system ignores case");
  else {
    mkdirSync(join(t, "case"));
    ok(same(upper, join(t, "case")) === false, "another case where the file system tells case apart (Linux): another folder");
  }
  if (was === undefined) delete process.env.SB_CALLER_CWD; else process.env.SB_CALLER_CWD = was;
  rmSync(t, { recursive: true, force: true });
}
done();
