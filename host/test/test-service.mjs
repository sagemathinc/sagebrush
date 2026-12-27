// The host as a service (host/src/release/service.ts): the systemd unit and the LaunchAgent made from a spec (quoting
// and escaping, the service marker, restarts, a private umask, never a secret), and the command line's options;
// what it tells the person to do next (advice.ts), and the port the host keeps (link/port.ts).
//   bun host/test/test-service.mjs
// ci: checks.1 order=67 runner=bun
import { DEFAULT_NAME, PASS_ENV, expand, launchdLabel, launchdPlist, plistPath, serviceOwner, systemdQuote, systemdUnit, takeOpts, unitPath } from "../src/release/service.ts";
import * as svc from "../src/release/service.ts";
import { awayFrom, command, containerId, lingerText, lingering, linkText, noBusText, noUserBus, shellWord, siteText } from "../src/release/advice.ts";
import { checkPair } from "../src/release/ask.ts";
import { choosePort, keepPort, keptPort, portFile, portHelp, portTaken, portWhy } from "../src/link/port.ts";
import { originOf, runOptions, siteNotAllowed } from "../src/options.ts";
import { folderProblem, ownEntries } from "../src/release/own.ts";
import { FORMAT, defaultDir } from "../src/release/upgrade.ts";
import { join } from "node:path";
import { badCommands, check, tempHome } from "./kit.mjs";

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
// (and gives back the variables it was made with)
for (const env of [{ PATH: "/usr/bin:/bin", LANG: "C.UTF-8" }, { PATH: `/a b:/c%d:/e"f:/g\\h:/i$j:/k%%l:/<m>&n;` }]) {
  const with1 = JSON.stringify({ ...env, SB_HOST_SERVICE: "1" });
  ok(JSON.stringify(svc.serviceEnv(systemdUnit({ ...spec, env }))) === with1 && JSON.stringify(svc.serviceEnv(launchdPlist({ ...spec, env }))) === with1, "the variables in a unit and in a plist, read back", [svc.serviceEnv(systemdUnit({ ...spec, env })), svc.serviceEnv(launchdPlist({ ...spec, env }))]);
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
// (an install again: each option given now, else as it was; an empty one drops it)
{
  const before = ["--dir", "/h", "--relay", "wss://r.example", "--origin", "https://a.example", "--origin", "https://b.example", "--port", "4000", "--work", "/w", "--name", "desk"];
  const j = (x) => JSON.stringify(x);
  let a = svc.serviceArgs("/h", {}, before);
  ok(j(a.args) === j(["--dir=/h", "--relay=wss://r.example", "--origin=https://a.example", "--origin=https://b.example", "--port=4000", "--work=/w", "--name=desk"]) && a.kept.includes("--name-host=desk") && a.kept.includes("--relay=wss://r.example"), "installed again with no options: all kept, and named (the host's name as install spells it)", a);
  ok(j(svc.serviceArgs("/h", {}, a.args).args) === j(a.args), "…from either spelling");
  a = svc.serviceArgs("/h", { "--port": ["5000"], "--origin": ["https://c.example"], "--relay": [""] }, before);
  ok(j(a.args) === j(["--dir=/h", "--origin=https://c.example", "--port=5000", "--work=/w", "--name=desk"]) && j(a.kept) === j(["--work=/w", "--name-host=desk"]), "a new value replaces the old (all the old origins too); an empty one drops the option", a);
  ok(j(svc.serviceArgs("/h", {}, svc.serviceArgs("/h", { "--direct": ["off"] }, []).args).args) === j(["--dir=/h", "--direct=off"]), "direct connections off: still off as it's installed again");
  ok(j(svc.serviceArgs("/h", { "--port": ["1", "2"] }, []).args) === j(["--dir=/h", "--port=2"]), "an option given twice: the last one");
  a = svc.serviceArgs("/h", { "--name-host": ["-x"], "--origin": ["https://Site.example/", "https://site.example:443"] }, []);
  const o = runOptions(a.args);
  ok(o.name === "-x" && j(o.origins) === '["https://site.example"]' && o.dir === "/h", "a value that starts with a dash is the host's value, not an option; an origin is as a browser sends it, once", { a, o });
  const no = (f) => { try { f(); return null; } catch (e) { return e.message; } };
  ok(/--origin/.test(no(() => svc.serviceArgs("/h", { "--origin": ["https://a.example/page"] }, []))) && originOf("https://a.example/page") === null && originOf("sagebrush.space") === null && originOf("http://localhost:9/") === "http://localhost:9", "an origin with a path, or with no https://: refused");
  ok(/--port/.test(no(() => runOptions(["--port=x"]))) && /--relay/.test(no(() => runOptions(["--relay=https://r"]))) && /--site/.test(no(() => runOptions(["--site=sagebrush.space"]))) && /nope/.test(no(() => runOptions(["--nope"]))), "the host's own parser: each bad option named");
  ok(["wss://r.example/relay?x=1", "wss://r.example/a/../b", "wss://u:p@r.example/relay"].every((u) => /--relay/.test(no(() => runOptions([`--relay=${u}`])) ?? "")) && runOptions(["--relay=wss://r.example/relay"]).relay === "wss://r.example/relay", "a relay address its own link couldn't use: refused with the options");
  ok(runOptions(["--site=https://bücher.example/"]).site === "https://xn--bcher-kva.example" && runOptions(["--site=https://a.example/course/x"]).site === "https://a.example", "the site is its origin, as a browser writes it");
  ok(runOptions(["--site=http://[::1]:8787"]).site === "http://[::1]:8787" && runOptions(["--site=http://127.0.0.1:8787"]).site === "http://127.0.0.1:8787" && /--site/.test(no(() => runOptions(["--site=http://[fe80::1]:8787"])) ?? ""), "a site on this computer's loopback, IPv6's too; http: to any other address is refused");
  ok(siteNotAllowed(runOptions(["--site=https://a.example"])) === "https://a.example" && siteNotAllowed(runOptions(["--site=https://a.example/", "--origin=https://a.example/"])) === null && siteNotAllowed(runOptions([])) === null, "a --site whose page couldn't connect over loopback (no --origin for it) is noticed");
  { const odd = siteNotAllowed(runOptions(["--site=https://a$(b)'c.example"])); ok(siteText("https://a.example", ["https://b.example"]).endsWith("give --origin=https://a.example too") && siteText(odd, []).includes(shellWord(`--origin=${odd}`)) && shellWord(`--origin=${odd}`).startsWith("'"), "…and the option that lets it in is given as one word for a shell", siteText(odd, [])); }
}
// (the end of a log that install shows: never a link, never the same line twice, nothing a terminal would act on)
{
  const t = svc.lastLines("a\nOpen:\n  https://s.example/agents/#pair=SECRET&host=x\nsagebrush-host.service: Main process exited\nb\x1b[2J\nb\x1b[2J\nStarted x\na\n");
  ok(!t.includes("SECRET") && !/\x1b/.test(t) && t.split("\n").length === 3 && /\| a$/.test(t) && !/Main process/.test(t), "the end of the log: without pairing links, control characters, repeats and systemd's own lines", t);
}
// (the folder an executable is installed in is its host's; the host's own files told from others; folders never taken)
{
  const { mkdirSync, rmSync, writeFileSync, symlinkSync } = await import("node:fs");
  const t = tempHome("sbown-"), d = join(t, "proj"), exe = join(d, "versions", "0.1.2", "sagebrush-host");
  mkdirSync(join(d, "versions", "0.1.2"), { recursive: true }); mkdirSync(join(d, "bin"));
  writeFileSync(exe, ""); symlinkSync("../versions/0.1.2/sagebrush-host", join(d, "bin", "current"));
  const SB = process.env.SB_HOST_DIR;
  delete process.env.SB_HOST_DIR;
  const real = (await import("node:fs")).realpathSync(d);
  ok(defaultDir(join(d, "bin", "current")) === real && defaultDir(exe) === real && !defaultDir("/tmp/x/sagebrush-host").startsWith("/tmp"), "without --dir, an executable in a host's folder means that folder (through bin/current too); another, the usual one", defaultDir(exe));
  if (SB !== undefined) process.env.SB_HOST_DIR = SB;
  for (const f of ["config.json", "host-keys.json", "sessions.json", "pool-claude.json"]) writeFileSync(join(d, f), "{}");
  for (const f of ["state", "chats", "memory/notes", "messages", "xchat", "watches", "sensors/approved", "sensors/state", "agents/claude-2.1.0", "logs", "clones"]) mkdirSync(join(d, f), { recursive: true });
  for (const f of ["logs/host.log", "memory/changes.json", "memory/undone.json", "messages/agents.json", "messages/rates.json", "xchat/settings.json", "watches/watches.json", "watches/budget.json", "sensors/sensors.json", `sensors/approved/s0123abcd.${"a".repeat(64)}.json`, "sensors/state/s0123abcd.json", "clones/clones.json", `clones/brief-${"a2".repeat(8)}.txt`]) writeFileSync(join(d, f), "");
  let o = ownEntries(d);
  ok(o.other.length === 0 && ["versions", "bin", "state", "chats", "memory", "messages", "xchat", "watches", "sensors", "agents", "logs", "clones", "config.json"].every((n) => o.own.includes(join(d, n))), "a host's folder: all its own", o);
  writeFileSync(join(d, "sensors/state/notes.txt"), "mine"); o = ownEntries(d); rmSync(join(d, "sensors/state/notes.txt"));
  ok(o.other.join() === join(d, "sensors/state") && !o.own.includes(join(d, "sensors")), "…a file of the person's among its sensors': not its own", o);
  const home = join(t, "home"), priv = join(home, ".sagebrush-host-private");
  mkdirSync(priv, { recursive: true }); mkdirSync(join(home, "sagebrush-open-models"));
  // (its folder saved in the person's cloud: src/drive)
  const without = svc.leftText(d, home), sealed = "b".repeat(64);
  mkdirSync(join(d, "drive", "cache"), { recursive: true });
  for (const f of ["drive.json", "saved.sqlite", "saved.sqlite-wal", "saved.sqlite-shm", "start.json", `cache/${sealed}`, `cache/${sealed}.part`]) writeFileSync(join(d, "drive", f), "");
  o = ownEntries(d);
  ok(o.other.length === 0 && o.own.includes(join(d, "drive")) && /drive\/drive\.json/.test(svc.leftText(d, home)) && !/saved in Cloud/.test(without), "a folder saved in the cloud: what the host keeps for it is its own, and uninstall says the copy's key is there", o);
  writeFileSync(join(d, "drive", "cache", "notes.txt"), "mine"); o = ownEntries(d); rmSync(join(d, "drive", "cache", "notes.txt"));
  ok(o.other.join() === join(d, "drive", "cache") && !o.own.includes(join(d, "drive")), "…a file of the person's among it: not its own", o);
  // (TimeTravel's versions of the files edited there: src/history)
  {
    const id = "c".repeat(32), at = `history/doc/cc/cc/${id}`;
    const snaps = `history/snap/cc/cc/${id}`;
    for (const f of [at, snaps, "history/names/h/cc/c", "history/names/moves"]) mkdirSync(join(d, f), { recursive: true });
    for (const f of ["history/state.json", "history/last.jsonl", "history/given.jsonl", "history/.given.jsonl.0123456789ab.tmp", `${snaps}/3.120.300.000my57jle5.${id}.snap.gz`, `${at}/${id}.0.jsonl.gz`, `${at}/${sealed}.big.gz`, `${at}/.0123456789ab.part`, `history/names/h/cc/c/${id}.1.jsonl.gz`, `history/names/moves/${id}.2.jsonl.gz`]) writeFileSync(join(d, f), "");
    o = ownEntries(d);
    ok(o.other.length === 0 && o.own.includes(join(d, "history")) && /TimeTravel's versions of files edited on this computer/.test(svc.leftText(d, home)), "the versions of files are the host's own, and uninstall says they're there", o);
    writeFileSync(join(d, at, "notes.txt"), "mine"); o = ownEntries(d); rmSync(join(d, at, "notes.txt"));
    ok(o.other.join() === join(d, "history", "doc") && !o.own.includes(join(d, "history")), "…a file of the person's among them: not its own", o);
  }
  const all = svc.leftText(d, home);
  ok(all.includes(`\n  rm -rf ${d} ${priv}`) && !/rm -rf.*open-models/.test(all) && all.includes("open-models: files open models worked on") && !badCommands(all).length, "uninstall: the host's folder and the private one, in one command; the open models' folder only named", all);
  writeFileSync(join(d, "thesis.tex"), "mine"); writeFileSync(join(d, "bin", "myscript"), ""); mkdirSync(join(d, "chats", "holiday"));
  o = ownEntries(d);
  const mixed = svc.leftText(d, home), cmd = /^  rm -rf (.*)$/m.exec(mixed)?.[1].split(" ") ?? [];
  ok(["thesis.tex", "bin/myscript", "chats/holiday"].every((n) => o.other.includes(join(d, n))) && !cmd.includes(d) && !cmd.includes(join(d, "bin")) && !cmd.includes(join(d, "chats")) && cmd.includes(join(d, "bin", "current")) && cmd.includes(join(d, "versions")) && !/^  .*(thesis|myscript|holiday)/m.test(mixed) && /thesis\.tex/.test(mixed), "a folder with other things in it: only the host's own entries are in the command, and it says what stays", mixed);
  // (by what they are, not only by name: a version's folder with something else in it, a bin/current that's no link)
  {
    const { rmSync } = await import("node:fs"), x = (...f) => { const q = join(t, "looks"); rmSync(q, { recursive: true, force: true }); for (const [n, text] of f) { mkdirSync(join(q, n, ".."), { recursive: true }); if (text === null) mkdirSync(join(q, n)); else if (text[0] === ">") symlinkSync(text.slice(1), join(q, n)); else writeFileSync(join(q, n), text); } return q; };
    const ours = (version) => JSON.stringify({ format: FORMAT, version });
    const E = ["versions/0.1.2/sagebrush-host", ""], bad = (q) => folderProblem(q, q, home), rest = (q) => ownEntries(q).other.map((p) => p.slice(q.length + 1)).join();
    ok(rest(x(["versions/1.2.3/diary.txt", "mine"], E)) === "versions/1.2.3" && rest(x(["bin/current", "mine"])) === "bin/current" && rest(x(["bin/current", ">/opt/tool/current"])) === "bin/current" && rest(x(["bin/current", `>${join(t, "proj", "versions", "0.1.2", "sagebrush-host")}`])) === "bin/current" && rest(x(E, ["bin/current", `>${join(t, "looks", "versions", "0.1.2", "sagebrush-host")}`])) === "" && rest(x(["accounts.json", null])) === "accounts.json" && rest(x(["versions/0.1.2/manifest.json", ours("0.1.2")], ["versions/0.1.2/manifest.sig", `${"A".repeat(86)}==\n`], ["versions/0.1.2/sagebrush-host.part", ""], ["versions/0.1.2/sagebrush-host.part-01234567", ""], E)) === "", "the host's own files are told by what they are, not only by their names");
    for (const [what, ...f] of [["accounts.json", ["accounts.json", "x"]], ["config.json", ["config.json", "{}"]], ["a file named bin/current", ["bin/current", "x"]], ["a link of someone's named bin/current", ["bin/current", ">/opt/tool/current"]], ["a link into another host's folder", ["bin/current", `>${join(t, "proj", "versions", "0.1.2", "sagebrush-host")}`]], ["the same with an executable of that version here", E, ["bin/current", `>${join(t, "proj", "versions", "0.1.2", "sagebrush-host")}`]], ["the same in a host's folder", ["bin/current", ">/opt/tool/current"], ["host-keys.json", '{"v":1}']], ["a document in versions/1.2.3", ["versions/1.2.3/diary.txt", "x"]], ["one beside an executable", E, ["versions/1.2.3/diary.txt", "x"]], ["a conversation-like folder", ["chats/abcdefghijklmnop/meta.json", "{}"]], ["accounts.json beside an executable", E, ["accounts.json", "x"]], ["a log", E, ["logs/host.log", "x"]], ["a lock of something else's", ["state/install.lock", '{"owner":"apt"}']], ["one beside an executable of a host", E, ["state/install.lock", "held by backup\n"]], ["one put aside", ["state/install.lock.tmp-01234567", "x"]], ["a manifest of something else's", ["versions/1.2.3/manifest.json", "{}"]]])
      ok(bad(x(...f)) !== null, `never a new host's folder: one with ${what}`, f);
    ok([[["versions/1.2.3/manifest.json", "{}"]], [["versions/1.2.3/manifest.sig", "x"]], [["versions/1.2.3/sagebrush-host", ""], ["versions/1.2.3/manifest.json", ours("1.2.4")]], [["versions/1.2.3/sagebrush-host", ""], ["versions/1.2.3/manifest.json", '{"name":"my package"}']]].every((f) => rest(x(...f)) === "versions/1.2.3") && rest(x(["state/install.lock", '{"owner":"apt"}'])) === "state/install.lock" && rest(x(["state/install.lock", "sagebrush-host 123\n"])) === "", "a manifest without its executable, or of another version, and a lock that names no process: not the host's, so uninstall leaves them out of its command");
    // (a name of the host's on something of another kind: a folder with a document in it, a pipe)
    for (const n of ["versions/0.1.2/manifest.sig", "versions/0.1.2/manifest.json", "versions/0.1.2/manifest.json.tmp-01234567", "versions/0.1.2/sagebrush-host.part", "state/admin.json", "state/admin-01234567.sock", "state/relay-token", "logs/host.log", "memory/changes.json", "messages/rates.json", "state/.admin.json.0123456789ab.tmp"]) {
      const q = x(E, [`${n}/letter.txt`, "mine"]), at = n.startsWith("versions") ? "versions/0.1.2" : n;
      ok(rest(q) === at && bad(q) !== null && !ownEntries(q).own.includes(join(q, at.split("/")[0])), `a folder named ${n} isn't the host's: never in uninstall's command, and no new host there`, ownEntries(q));
    }
    for (const n of ["agents/claude-2 notes.txt", "memory/notes", "chats/.removed"]) ok(rest(x(E, [n, "mine"])) === n, `a file named ${n} isn't the host's`);
    for (const text of ["my signature", "", "A".repeat(2000)]) ok(rest(x(E, ["versions/0.1.2/manifest.sig", text])) === "versions/0.1.2", "a manifest.sig that holds no signature isn't the host's", text.slice(0, 20));
    for (const text of ["123\n", "9999999999", "sagebrush-host 5", "sagebrush-host 5\nmore"]) ok(rest(x(E, ["state/install.lock", text])) === "state/install.lock" && bad(x(["state/install.lock", text])) !== null, "a lock sagebrush-host didn't write isn't the host's", text);
    for (const [what, ...f] of [["a lock just made", ["state/install.lock", ""]], ["an empty one", ["versions", null]], ["a lock alone", ["state/install.lock", "sagebrush-host 5\n"]], ["an executable half copied", ["versions/0.1.2/sagebrush-host.part-01234567", "x"], ["state/install.lock", "sagebrush-host 5\n"]], ["everything an install writes before its links", E, ["state/install.lock", "sagebrush-host 5\n"], ["state/relay-token", "t"], ["config.json", "{}"], [".config.json.0123456789ab.tmp", "{}"]], ["a file system's own", ["lost+found", null], [".DS_Store", "x"]]])
      ok(bad(x(...f)) === null, `an install that didn't finish isn't in the next one's way: ${what}`, bad(x(...f)));
  }
  const udir = join(home, ".config", "systemd", "user");
  mkdirSync(udir, { recursive: true }); writeFileSync(join(udir, "two.service"), systemdUnit({ ...spec, dir: join(t, "second") }));
  const shared = svc.leftText(d, home);
  ok(!/^  rm -rf.*host-private/m.test(shared) && shared.includes(join(t, "second")), "another host of this user's is installed: the folder they share isn't in the command", shared);
  mkdirSync(join(t, "docs")); writeFileSync(join(t, "docs", "a.txt"), ""); mkdirSync(join(t, "empty")); symlinkSync(home, join(t, "tohome"));
  const why = (x, r = x) => folderProblem(x, r, home);
  ok(/holds your home folder/.test(why(join(t, "tohome"), home)), "a link to the home folder is refused as the home folder, not for what happens to be in it", why(join(t, "tohome"), home));
  ok(why("/") && why(home) && why(t) && why(join(t, "tohome"), home) && why(join(t, "docs")) && why(join(t, "empty")) === null && why(join(t, "new")) === null && why(d) === null, "a host's folder can't be /, the home folder (or a link to it), what holds it, or one with other things in it; an empty or new one, or a host's already, can", [why("/"), why(home), why(t), why(join(t, "docs"))]);
}
// (the port the host keeps)
{
  const { rmSync, writeFileSync } = await import("node:fs");
  const d = tempHome("sbport-");
  ok(keptPort(d) === null, "before its first start a host keeps no port");
  const p = choosePort();
  ok(p >= 20000 && p < 32768, "the port chosen is below the ones the OS gives outgoing connections", p);
  keepPort(d, p);
  ok(keptPort(d) === p, "kept: read back by the next start");
  for (const bad of ["not json", JSON.stringify({ v: 1, data: { port: 70000 } }), JSON.stringify({ v: 9, data: {} })]) {
    writeFileSync(portFile(d), bad);
    let e = null; try { keptPort(d); } catch (x) { e = x; }
    ok(e && /left as it is/.test(e.message), `a port file it can't read (${bad.slice(0, 12)}): said, never another port chosen quietly`, e?.message);
  }
  rmSync(portFile(d));
  const why = `${portWhy(d, 23456, "EADDRINUSE")}\n${portHelp(d, 23456, "EADDRINUSE", "linux")}`;
  ok(/port 23456 on 127\.0\.0\.1 is taken/.test(why) && /never moves/.test(why) && why.includes("\n  ss -ltnp 'sport = :23456'\n") && /\n  sagebrush-host install --dir \S+ --port N$/.test(why) && !badCommands(why).length, "the port taken: which, what has it, and how to choose another", why);
  ok(portHelp(d, 23456, "EADDRINUSE", "darwin").includes("\n  lsof -nP -iTCP:23456 -sTCP:LISTEN\n") && /isn't this user's to use/.test(portWhy(d, 80, "EACCES")), "…on a Mac, with lsof; a port that isn't this user's to use");
  const sq = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
  ok(portTaken(sq.port) === "EADDRINUSE", "a port tried: taken");
  sq.stop(true);
  ok(portTaken(sq.port) === null && portTaken(sq.port) === null, "…free, and free again after the try");
}
// (what to do next)
{
  ok(shellWord("/a/b") === "/a/b" && shellWord("a b") === "'a b'" && shellWord("it's") === `'it'\\''s'`, "a word for a shell, quoted when it needs it");
  ok(command("/x y", "pair") === "sagebrush-host pair --dir '/x y'", "a command for a folder that isn't the default one names it", command("/x y", "pair"));
  ok(awayFrom({ SSH_CONNECTION: "a", DISPLAY: ":10" }, "linux") === "ssh" && awayFrom({}, "linux") === "no display" && awayFrom({ DISPLAY: ":0" }, "linux") === null && awayFrom({ WAYLAND_DISPLAY: "w" }, "linux") === null && awayFrom({}, "darwin") === null && awayFrom({ SSH_TTY: "/dev/ttys1" }, "darwin") === "ssh", "away: over ssh (its forwarded display too), or a Linux with no display");
  process.env.SB_HOST_CONTAINER = "1";
  ok(containerId(`1 2 0:3 /var/lib/docker/containers/${"0123456789abcdef".repeat(4)}/hostname /etc/hostname rw`) === "0123456789ab" && containerId("nothing here") === "CONTAINER", "in a container: its own id, from what the runtime mounts, else a word to fill in");
  const inDocker = [command("/x", "pair"), linkText({ link: "L", relay: false, port: 5 }, { dir: "/x", user: "agent", away: awayFrom() }), portHelp("/x", 5, "EADDRINUSE", "linux")];
  delete process.env.SB_HOST_CONTAINER;
  ok(/^docker exec [0-9a-zA-Z]+ sagebrush-host pair --dir \/x$/.test(inDocker[0]) && /YOU@ADDRESS/.test(inDocker[1]) && inDocker.slice(1).every((t) => /run the container again/.test(t) && !/ install /.test(t) && !badCommands(t).length), "in the Docker image: commands go through docker exec, options where the container is run (there's no service to install)", inDocker);
  const at = { dir: "/h", user: "ann" }, link = "https://s.example/agents/#pair=X";
  const local = linkText({ link, relay: false, port: 23456 }, { ...at, away: null });
  ok(local.includes(link) && /only in a browser on this machine/.test(local) && /allow it/.test(local) && !/ssh -L/.test(local), "a loopback link, at the computer: it says where it works", local);
  const none = linkText({ link, relay: false, port: 23456 }, { ...at, away: "no display" });
  ok(/no display/.test(none) && none.includes("ssh -L 23456:127.0.0.1:23456 ann@ADDRESS") && /--relay=wss:/.test(none) && !badCommands(none).length, "…with no display: the port forward, or a relay", none);
  ok(!/only in a browser|ssh -L/.test(linkText({ link, relay: true, port: 23456 }, { ...at, away: "ssh" })), "a link with a relay works from anywhere: nothing to add");
  // (a relay that doesn't bring anyone here: never handed out as a link that works anywhere)
  const off = (o, port = 23456, away = null) => linkText({ link, relay: true, port, off: { at: "wss://r.example", why: "refuses this host: it has no relay token", token: true, down: false, ...o } }, { ...at, away });
  const no = off({}, 23456, "ssh"), down = off({ why: "can't be reached", token: false, down: true }), full = off({ why: "refuses this host: too many hosts", token: false });
  ok(no.includes(link) && /The relay at wss:\/\/r\.example refuses this host: it has no relay token\. The link works only in a browser on this machine\./.test(no) && /set SB_RELAY_TOKEN/.test(no) && no.includes("\n  sagebrush-host install --dir /h\n") && !badCommands(no).length, "a relay that refuses this host for want of a token: the link works only here, and how to give it one", no);
  ok(/can't be reached\. Until it can be, the link works only in/.test(down) && !/SB_RELAY_TOKEN/.test(down) && /too many hosts\. The link works only/.test(full) && !/SB_RELAY_TOKEN/.test(full), "…one that doesn't answer, and one that refuses it otherwise: no word of a token", { down, full });
  ok(/The link works once it can be/.test(off({ why: "can't be reached", token: false, down: true }, null)), "…with no port of its own, a relay that's down: the link works once it's back");
  process.env.SB_HOST_CONTAINER = "1"; const inC = off({}); delete process.env.SB_HOST_CONTAINER;
  ok(/run the container again.*SB_RELAY_TOKEN/.test(inC) && !/ install/.test(inC), "…in the Docker image: a token is given where the container is run", inC);
  const A = { link: "https://s.example/agents/#pair=" + "A".repeat(26) + "&host=h&key=" + "k".repeat(43) + "&port=5", expires: 1, relay: true, port: 5 };
  ok(checkPair(A).off === undefined && JSON.stringify(checkPair({ ...A, off: { at: "wss://r\u001b[31m", why: "a\nb" + "x".repeat(900), token: 1, down: true } }).off) === JSON.stringify({ at: "wss://r [31m", why: "a b" + "x".repeat(197), token: false, down: true }), "the host's word on its relay: one plain line of it, cut, before it's printed");
  const said = (out, good = true) => () => ({ ok: good, out });
  const d = tempHome("sblinger-");
  ok(lingering("ann", said("yes"), d) === true && lingering("ann", said("no"), d) === false, "lingering, as loginctl says");
  ok(lingering("ann", said("not logged in", false), d) === false && lingering("ann", said("", false), join(d, "none")) === null, "loginctl can't say: systemd's own record of who lingers, else unknown");
  (await import("node:fs")).writeFileSync(join(d, "ann"), "");
  ok(lingering("ann", said("not logged in", false), d) === true, "…which names this user: on");
  ok(/STOP when you log out/.test(lingerText("ann", false)) && /enable-linger ann/.test(lingerText("ann", false)) && !/enable-linger/.test(lingerText("ann", true)) && /Couldn't tell/.test(lingerText("ann", null)) && [true, false, null].every((x) => !badCommands(lingerText("ann", x)).length), "each said, with the command where it's needed");
  ok(noUserBus("Failed to connect to bus: No medium found") && noUserBus("Failed to connect to bus: $DBUS_SESSION_BUS_ADDRESS and $XDG_RUNTIME_DIR not defined") && noUserBus("Failed to connect to user scope bus via local transport: No such file or directory") && !noUserBus("Unit x.service not found."), "a shell with no user session is told apart from other failures");
  const bus = noBusText("ann", 1001, ["run this"]);
  ok(bus.indexOf("sudo loginctl enable-linger ann && sudo systemctl start user@1001.service") > 0 && bus.indexOf("export XDG_RUNTIME_DIR=/run/user/1001") > bus.indexOf("sudo loginctl") && bus.lastIndexOf("run this") > bus.indexOf("export") && !badCommands(bus).length, "no user session: enable-linger with sudo, then XDG_RUNTIME_DIR, then the command, in that order", bus);
  ok(svc.leftText(join(d, "gone"), join(d, "home")) === "No files of the host's are left.", "uninstall with nothing left says so");
}
// the install lock, each time over one left by a process that's gone: never two at once, one that's held never moved, and
// never there without its text
{
  const d = tempHome("sblock-"), fs = await import("node:fs"), one = join(d, "one.mjs"), state = join(d, "host", "state"), file = join(state, "install.lock"), J = JSON.stringify;
  fs.mkdirSync(state, { recursive: true });
  fs.writeFileSync(one, `import { locked } from ${J(join(import.meta.dir, "../src/release/service.ts"))};
import { mkdirSync, readFileSync, renameSync, rmdirSync, utimesSync, writeFileSync } from "node:fs";
const file = ${J(file)}, inside = ${J(join(d, "in"))}, dead = ${J(join(d, "dead-"))} + process.pid;
for (let i = 0; i < 12; i++) await locked(${J(join(d, "host"))}, async () => {
  mkdirSync(inside);
  for (const until = Date.now() + 25; Date.now() < until; ) { let t = "none"; try { t = readFileSync(file, "utf8"); } catch {} if (t !== "sagebrush-host " + process.pid + "\\n") throw new Error("the lock held here: " + JSON.stringify(t)); }
  rmdirSync(inside);
  writeFileSync(dead, i % 2 ? "sagebrush-host 4194305\\n" : ""); utimesSync(dead, new Date(0), new Date(0)); renameSync(dead, file);
});`);
  fs.writeFileSync(file, "sagebrush-host 4194305\n");
  const look = Bun.spawn([process.execPath, "-e", `const fs = require("node:fs"); let n = 0; for (;;) { if (fs.existsSync(${J(join(d, "end"))})) break; for (let i = 0; i < 500; i++) try { const s = fs.statSync(${J(file)}); if (!s.size && s.mtimeMs > 1e12) n++; } catch {} } console.log(n);`], { stdout: "pipe" });
  const all = await Promise.all(Array.from({ length: 8 }, async () => { const p = Bun.spawn([process.execPath, one], { stdout: "ignore", stderr: "pipe" }); return { err: await new Response(p.stderr).text(), code: await p.exited }; }));
  fs.writeFileSync(join(d, "end"), "");
  const empty = Number(await new Response(look.stdout).text());
  ok(all.every((x) => x.code === 0) && fs.readdirSync(state).join() === "install.lock", "8 processes at once, 96 times over a lock left behind (its number, or empty): one at a time, and the one held stays in its place", all.map((x) => x.err.slice(-300)));
  ok(empty === 0, "…and a new lock is never seen empty", empty);
}
// ---- a host that's slow to start, on a busy machine, is waited for; one that keeps ending isn't
if (process.platform === "linux") {
  const fs = await import("node:fs"), d = tempHome(), path = process.env.PATH, pid = join(d, "pid");
  fs.writeFileSync(join(d, "systemctl"), `#!/bin/sh\ncat ${JSON.stringify(pid)}\n`, { mode: 0o755 });
  process.env.PATH = `${d}:${path}`;
  const s = { name: "sb-slow", file: "", log: "", dir: d };
  fs.writeFileSync(pid, "4242");
  let over = false;
  const slow = svc.waitUp(d, undefined, 900, s).then((r) => { over = true; return r; });
  await new Promise((r) => setTimeout(r, 4000));
  ok(!over, "its one process still starting after its time: waited for");
  fs.writeFileSync(pid, "0");
  ok((await slow) === null, "…till it ends");
  let n = 0; const t0 = Date.now(), crash = setInterval(() => fs.writeFileSync(pid, String(++n)), 200);
  ok((await svc.waitUp(d, undefined, 900, s)) === null && Date.now() - t0 < 3500, "a host that keeps ending and being started again: its time, and no more", Date.now() - t0);
  clearInterval(crash);
  process.env.PATH = path;
}
done();
