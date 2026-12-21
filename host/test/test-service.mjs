// The host as a service (host/src/release/service.ts): the systemd unit and the LaunchAgent made from a spec (quoting
// and escaping, the service marker, restarts, a private umask, never a secret), and the command line's options.
//   bun host/test/test-service.mjs
// ci: checks.1 order=67 runner=bun
import { DEFAULT_NAME, PASS_ENV, launchdLabel, launchdPlist, plistPath, systemdQuote, systemdUnit, takeOpts, unitPath } from "../src/release/service.ts";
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
done();
