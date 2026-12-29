// The sagebrush program installed by the host for notebooks (host/src/kernels/program.ts, kernel.install), over the real
// transport, from a stand-in release address: offered when there's none, begun only by the person's yes, checked against
// its pinned size and SHA-256 before anything runs it, and in the host's own folder only.
//   bun host/test/test-kernel-install.mjs      (REAL=1: also the pinned release itself, about 37 MB downloaded)
// ci: checks.1 order=89 runner=bun
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { badOverride, commandHere, openKernels, sagebrushCommand } from "../src/kernels/kernels.ts";
import { isOlder, olderVersion, ownCopy } from "../src/kernels/copy.ts";
import { notebookProgram } from "../src/kernels/program.ts";
import PINNED from "../src/kernels/program.json";
import { startedAt } from "../src/kernels/started.ts";
import { startHost } from "../src/main.ts";
import { ERR } from "../src/protocol.ts";
import { ownEntries } from "../src/release/own.ts";
import { newDevice, pairedClient } from "./client.mjs";
import { fakeRelease } from "./fake-release.mjs";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done } = check("kernel-install");
const root = tempHome("sbkinst-"), home = join(root, "home"), dir = join(home, ".sagebrush-host"), nb = join(home, "work", "a.ipynb");
mkdirSync(join(home, "work"), { recursive: true });
const STUBS = new URL("./stubs/", import.meta.url).pathname, R = await fakeRelease();
const ran = join(root, "ran");
const program = (v) => `#!/bin/sh\necho "$1" >> '${ran}'\n[ "$1" = --version ] && { echo "sagebrush ${v}"; exit 0; }\nexec '${process.execPath}' '${join(STUBS, "sagebrush")}' "$@"\n`;
const pin = R.put("9.8.7", program("9.8.7"));
const H = startHost({ dir, name: "Box", work: join(home, "work"), home, port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, kernels: { command: () => sagebrushCommand(dir, {}, () => null, home), program: pin }, log: () => {} });
const at = { url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw };
const page = async (kind = "browser") => (await pairedClient({ ...at, device: newDevice() }, { kind, code: H.pairingLink().code })).client;
const A = await page();

const no = await A.call("kernel.start", { id: "k", path: nb });
ok(no.error?.data?.reason === "no_program" && no.error.data.offer?.version === "9.8.7" && no.error.data.offer.size === pin.pinned.files[Object.keys(pin.pinned.files)[0]].size, "without the program: no_program, with what the host can install", no);
ok((await A.call("kernel.install", {})).result?.state === "none" && (await A.call("kernel.install", { start: false })).result?.state === "none" && !R.asked.length, "asking how it goes begins nothing");
ok((await A.call("kernel.install", { start: "yes" })).error?.code === ERR.BAD_PARAMS, "start is true or false");
ok((await (await page("cli")).call("kernel.install", { start: true })).error?.code === ERR.NOT_ALLOWED && !R.asked.length, "only the person's browser can begin it");
const both = await Promise.all([A.call("kernel.install", { start: true }), A.call("kernel.install", { start: true })]);
ok(both.every((r) => r.result?.state === "installing"), "begun with start: true", both);
const over = async () => { let r; await until(async () => (r = (await A.call("kernel.install", {})).result)?.state !== "installing", 10_000); return r; };
const got = await over();
ok(got?.state === "installed" && got.got === got.size && R.asked.length === 1, "downloaded once, and installed", [got, R.asked]);
ok(ownCopy(dir) === join(dir, "agents", "sagebrush-9.8.7", "sagebrush") && readdirSync(join(dir, "agents")).join() === "sagebrush-9.8.7" && readdirSync(join(dir, "agents", "sagebrush-9.8.7")).join() === "sagebrush", "in the host's own folder, nothing left over", readdirSync(join(dir, "agents")));
ok(ownEntries(dir).own.includes(join(dir, "agents")) && !existsSync(join(home, ".local")), "a folder uninstall knows, and nothing of the person's touched", ownEntries(dir).other);
const s = await A.call("kernel.start", { id: "k", path: nb });
await A.call("kernel.send", { id: "k", m: { id: 1, code: "echo hello" } });
ok(!s.error && !!(await until(() => A.notes.some((m) => m.params?.m?.text === "hello"), 8000)), "a notebook runs with it", s);
await A.call("kernel.install", { start: true });
ok(R.asked.length === 1, "once it's there it isn't downloaded again");
H.stop();

// what isn't the pinned program is never run, and nothing of it stays
const tries = async (o, d = mkdtempSync(join(root, "d-"))) => { const p = notebookProgram({ dir: d, log: () => {}, ...o }); writeFileSync(ran, ""); p.install(true); await until(() => p.install(false).state !== "installing", 10_000); return { ...p.install(false), left: existsSync(join(d, "agents")) ? readdirSync(join(d, "agents")) : [], ran: readFileSync(ran, "utf8"), p }; };
let r = await tries(R.put("1.0.1", program("1.0.1"), (b) => { const c = Buffer.from(b); c[c.length >> 1] ^= 1; return c; }));
ok(r.state === "failed" && /sha256/.test(r.error) && !r.ran && !r.left.length, "one byte changed: refused by its SHA-256, never run", r);
r = await tries(R.put("1.0.2", program("1.0.2"), (b) => Buffer.concat([b, b])));
ok(r.state === "failed" && !r.ran && !r.left.length, "larger than its pin: refused, never run", r);
r = await tries(R.put("1.0.3", program("1.0.4")));
ok(r.state === "failed" && /doesn't run here/.test(r.error) && !r.left.length, "a program that says another version: not installed", r);
r = await tries(R.put("1.0.6", `#!/bin/sh\necho "sagebrush needs 1.0.6 of its library" >&2\necho "other 1.0.6"\n`));
ok(r.state === "failed" && /doesn't run here/.test(r.error) && !r.left.length, "one that only mentions the version: not installed", r);

// what's at its place already
{
  const v = R.put("2.0.0", program("2.0.0")), at2 = (d) => join(d, "agents", "sagebrush-2.0.0"), fresh = () => { const d = mkdtempSync(join(root, "p-")); mkdirSync(join(d, "agents"), { recursive: true }); return d; };
  let d = fresh(); mkdirSync(at2(d)); writeFileSync(join(at2(d), "notes.txt"), "mine"); writeFileSync(join(at2(d), "sagebrush"), "x");
  let n = R.asked.length; r = await tries(v, d);
  ok(r.state === "failed" && /something else at .*sagebrush-2\.0\.0: move it/.test(r.error) && readFileSync(join(at2(d), "notes.txt"), "utf8") === "mine" && R.asked.length === n, "a folder there with something else in it: said, left as it is, and nothing downloaded", r);
  ok(ownEntries(d).other.includes(at2(d)), "…and not uninstall's to remove");
  d = fresh(); writeFileSync(at2(d), "a file"); r = await tries(v, d);
  ok(r.state === "failed" && readFileSync(at2(d), "utf8") === "a file", "a file there: left as it is", r);
  d = fresh(); const away = fresh(); writeFileSync(join(away, "sagebrush"), "theirs"); symlinkSync(away, at2(d)); r = await tries(v, d);
  ok(r.state === "failed" && readFileSync(join(away, "sagebrush"), "utf8") === "theirs" && ownEntries(d).other.includes(at2(d)), "a link there: what it leads to is left as it is", r);
  d = fresh(); mkdirSync(at2(d)); writeFileSync(join(at2(d), "sagebrush"), program("2.0.0")); chmodSync(join(at2(d), "sagebrush"), 0o600);
  ok(ownCopy(d) === null && sagebrushCommand(d, {}, () => "/usr/bin/sagebrush")?.[0] === "/usr/bin/sagebrush" && notebookProgram({ dir: d, log: () => {}, ...v }).install(false).state === "none", "a copy that can't be run isn't the program: the PATH's is used");
  r = await tries(v, d);
  ok(r.state === "installed" && ownCopy(d) === join(at2(d), "sagebrush"), "…and installing puts a good one in its place", r);
  // the folder came from another computer: a copy of the same version for another platform isn't the program here
  {
    const text = program("2.0.0") + "# for another platform\n", exe = { sha256: createHash("sha256").update(text).digest("hex"), size: Buffer.byteLength(text) };
    const w = { ...v, pinned: { ...v.pinned, files: { ...v.pinned.files, "plan9-mips": { ...Object.values(v.pinned.files)[0], exe } } } };
    d = fresh(); mkdirSync(at2(d)); writeFileSync(join(at2(d), "sagebrush"), text, { mode: 0o700 }); writeFileSync(ran, "");
    const p = notebookProgram({ dir: d, log: () => {}, ...w });
    ok(p.install(false).state === "none" && ownCopy(d) === null && sagebrushCommand(d, {}, () => "/usr/bin/sagebrush")?.[0] === "/usr/bin/sagebrush" && !readFileSync(ran, "utf8"), "a copy for another platform isn't installed here, nor run", p.install(false));
    ok(ownEntries(d).own.includes(join(d, "agents")), "…it's the host's own still, for uninstall", ownEntries(d));
    ok(notebookProgram({ dir: d, log: () => {}, ...w, platform: "plan9-mips" }).install(false).state === "installed", "…and is the program on its own platform");
    r = await tries(w, d);
    ok(r.state === "installed" && readFileSync(join(at2(d), "sagebrush"), "utf8") === program("2.0.0") && ownCopy(d) === join(at2(d), "sagebrush"), "…and installing puts this platform's in its place", r);
  }
  // a file of the person's that has the program's name: told by what's in it, so never run, replaced or named for deleting
  const path = join(root, "path-sagebrush"), word = (c) => spawnSync(c[0], [...c.slice(1), "x"], { encoding: "utf8" }).stdout;
  writeFileSync(path, "#!/bin/sh\necho works\n", { mode: 0o755 });
  const uses = (d) => word(sagebrushCommand(d, {}, () => path)) === "works\n", state = (d) => notebookProgram({ dir: d, log: () => {}, ...v }).install(false).state, uninstall = (d) => ownEntries(d).other.join() === at2(d);
  for (const [what, text, mode, more] of [["a text of theirs", "my words", 0o600], ["a program of theirs", "#!/bin/sh\nexit 3\n", 0o700], ["one beside their notes", "#!/bin/sh\nexit 3\n", 0o700, "notes.txt"], ["one that can't start", "#!/no/such/interpreter\n", 0o700], ["the program with a byte changed", program("2.0.0").replace("exit 0", "exit 1"), 0o700]]) {
    d = fresh(); mkdirSync(at2(d)); const f = join(at2(d), "sagebrush"); writeFileSync(f, text, { mode }); if (more) writeFileSync(join(at2(d), more), "mine");
    n = R.asked.length; r = await tries(v, d);
    ok(uses(d) && r.state === "failed" && /something else at/.test(r.error) && R.asked.length === n && readFileSync(f, "utf8") === text && uninstall(d), `${what} at the program's place: the PATH's runs, nothing is downloaded or changed, and uninstall leaves it`, r);
  }
  d = fresh(); const mine = fresh(); writeFileSync(join(mine, "sagebrush"), program("2.0.0"), { mode: 0o700 }); symlinkSync(mine, at2(d)); n = R.asked.length; r = await tries(v, d);
  ok(uses(d) && r.state === "failed" && R.asked.length === n && uninstall(d), "a link to a folder of theirs, even with the program in it: the same", r);
  for (const [what, make] of [["a folder", (p) => mkdirSync(p)], ["a link", (p) => symlinkSync(path, p)], ["a link to nothing", (p) => symlinkSync("/no/such", p)]]) {
    d = fresh(); mkdirSync(at2(d)); make(join(at2(d), "sagebrush")); n = R.asked.length; r = await tries({ ...v, url: `${R.url}/none` }, d);
    ok(r.state === "failed" && /something else at/.test(r.error) && R.asked.length === n && uninstall(d), `${what} named sagebrush in it: said before anything is downloaded`, r);
  }
  d = fresh(); symlinkSync("/no/such", at2(d)); n = R.asked.length; r = await tries(v, d);
  ok(r.state === "failed" && /something else at/.test(r.error) && R.asked.length === n, "a link to nothing in its place: said before anything is downloaded", r);
  if (process.getuid?.() !== 0) {
    d = fresh(); mkdirSync(at2(d)); writeFileSync(join(at2(d), "notes.txt"), "mine"); chmodSync(at2(d), 0o300); r = await tries(v, d); const left = uninstall(d); chmodSync(at2(d), 0o700);
    ok(left && r.state === "failed" && readFileSync(join(at2(d), "notes.txt"), "utf8") === "mine", "a folder there that can't be read isn't uninstall's to remove, nor the installer's", r);
    d = fresh(); writeFileSync(join(d, "agents", "notes.txt"), "mine"); chmodSync(join(d, "agents"), 0o300); const o = ownEntries(d); chmodSync(join(d, "agents"), 0o700);
    ok(o.other.join() === join(d, "agents") && !o.own.length, "…nor is a folder of the host's own that can't be read", o);
    d = fresh(); const recs = join(d, "global", "records"); mkdirSync(recs, { recursive: true }); chmodSync(recs, 0o300); const g = ownEntries(d); chmodSync(recs, 0o700);
    ok(g.other.join() === recs && !g.own.some((p) => p.includes("global")), "…nor its records for every host", g);
  }
  // (the person's own program, put there while it's being downloaded)
  let go; const slow = () => { const wait = new Promise((ok) => { go = ok; }); R.hold(wait); };
  slow(); d = fresh(); let p = notebookProgram({ dir: d, log: () => {}, ...v }); p.install(true); await until(() => p.install(false).got > 0, 5000);
  mkdirSync(at2(d)); writeFileSync(join(at2(d), "sagebrush"), "theirs", { mode: 0o700 }); go(); await until(() => p.install(false).state !== "installing", 10_000);
  ok(p.install(false).state === "failed" && /something else at/.test(p.install(false).error) && readFileSync(join(at2(d), "sagebrush"), "utf8") === "theirs" && readdirSync(join(d, "agents")).length === 1, "one put there during the download: left as it is", p.install(false));
  // another host on the same folder, started meanwhile
  slow(); d = fresh(); p = notebookProgram({ dir: d, log: () => {}, ...v }); p.install(true); await until(() => p.install(false).got > 0, 5000);
  notebookProgram({ dir: d, log: () => {}, ...v }); go(); await until(() => p.install(false).state !== "installing", 10_000);
  ok(p.install(false).state === "installed" && sagebrushCommand(d, {}, () => path)[0] === ownCopy(d), "a second host starting on the folder leaves a download that's going on", p.install(false));
  // …told by its process and that process's start, not by its number alone
  d = fresh(); const live = spawn("sleep", ["60"], { stdio: "ignore" }), ended = new Promise((r) => live.on("exit", r)), at3 = (pid, by, i) => { const q = join(d, "agents", `.install-sagebrush-${pid}-${i}`); mkdirSync(q); writeFileSync(join(q, "by"), by); return q; };
  const going = at3(live.pid, startedAt(live.pid), 1), again = at3(live.pid, "another start", 2), old = at3(process.pid, "another start", 3);
  notebookProgram({ dir: d, log: () => {}, ...v }); live.kill(); await ended;
  ok(existsSync(going) && !existsSync(again) && !existsSync(old), "a folder whose process is running stays; one whose process's number was given to another goes", readdirSync(join(d, "agents")));
  // left when the host ended while it was installing
  d = fresh(); const part = join(d, "agents", ".install-sagebrush-4194999-1700000000000"), kept = join(d, "agents", ".install-sagebrush-4194999-1700000000001"), others = [".install-claude-1", "sagebrush-2.0.0.backup"];
  mkdirSync(part); writeFileSync(join(part, "sagebrush.xz.part"), "half"); mkdirSync(kept); writeFileSync(join(kept, "other.txt"), "mine");
  for (const o of others) mkdirSync(join(d, "agents", o));
  notebookProgram({ dir: d, log: () => {}, ...v });
  ok(!existsSync(part) && readFileSync(join(kept, "other.txt"), "utf8") === "mine" && others.every((o) => existsSync(join(d, "agents", o))), "a half-done install is cleared at the next start, and nothing else", readdirSync(join(d, "agents")));
  ok(ownEntries(d).other.includes(join(d, "agents", "sagebrush-2.0.0.backup")), "a folder with a name like it isn't uninstall's to remove");
}
// the oldest version notebooks run with
{
  const d = mkdtempSync(join(root, "o-")), v = R.put("3.0.0", program("3.0.0")), own = join(d, "agents", "sagebrush-3.0.0", "sagebrush"), h = mkdtempSync(join(root, "oh-"));
  r = await tries(v, d);
  ok(r.state === "installed" && ownCopy(d, "3.0.0") === own && ownCopy(d, "3.0.1") === null, "the host's own copy runs from the oldest version on, and an older one doesn't", r);
  ok(ownEntries(d).own.includes(join(d, "agents")), "…which is uninstall's still", ownEntries(d));
  const put = (name, v) => { const p = join(h, name); mkdirSync(join(p, ".."), { recursive: true }); writeFileSync(p, `#!/bin/sh\npwd >> '${h}/asked'\necho 'sagebrush ${v}'\n`, { mode: 0o755 }); return p; };
  const theirs = put("theirs", "3.0.0"), local = put(".local/bin/sagebrush", "3.0.2"), use = (oldest, w = theirs) => sagebrushCommand(d, {}, () => w, h, oldest)?.[0] ?? null;
  ok(use("3.0.0") === own && use("3.0.1") === local && use("3.0.3") === null, "older ones on the PATH and in ~/.local/bin are passed by", [use("3.0.0"), use("3.0.1"), use("3.0.3")]);
  put("theirs", "3.10.0");
  ok(use("3.0.3") === theirs, "…and used once they're updated");
  const asked = () => readFileSync(join(h, "asked"), "utf8").trim().split("\n"), src = join(h, "real.js"), real = join(h, "real");
  writeFileSync(src, `require("fs").appendFileSync(${JSON.stringify(join(h, "asked"))}, process.cwd() + "\\n"); console.log("sagebrush 3.10.0");`);
  spawnSync(process.execPath, ["build", "--compile", src, "--outfile", real], { cwd: h });
  const n = asked().length;
  ok(use("3.0.3", real) === real && use("3.0.3", real) === real && asked().length === n + 1 && asked().every((x) => x === "/"), "a program new enough is asked its version once, and none in a folder of the person's", asked());
  // (a script, a starter, or a command of several words may run another one the next time)
  const other = join(h, "other-one"), cmds = [[put("theirs", "3.10.0")], ["/bin/sh", put("by-sh", "3.10.0")]];
  const before = cmds.map((c) => olderVersion(c, "3.0.3")); put("theirs", "3.0.0"); put("by-sh", "3.0.1");
  ok(before.every((x) => x === null) && cmds.map((c) => olderVersion(c, "3.0.3")).join() === "is 3.0.0,is 3.0.1", "a script, or one a shell runs, that becomes an older one later isn't run then", before);
  symlinkSync(real, other); const n2 = asked().length; olderVersion([other], "3.0.3"); olderVersion([other], "3.0.3");
  ok(asked().length === n2 + 2, "…and one by a link of another name is asked each time");
  put("theirs", "3.10.0");
  ok(olderVersion([put("other", "of theirs")], "3.0.0") === null && olderVersion([join(h, "none")], "3.0.0") === null, "one that doesn't say a version is used as it was");
  const slow = join(h, "slow"); writeFileSync(slow, "#!/bin/sh\nexec sleep 30\n", { mode: 0o755 });
  const t0 = Date.now(), said = olderVersion([slow], "3.0.0");
  ok(/didn't say its version within 5 seconds/.test(said) && Date.now() - t0 < 9000, "one that hangs isn't run, and the host waits 5 seconds for it at most", said);
  // (nothing it started is left: neither of one that takes too long, nor of one that's over itself)
  const kids = join(h, "kids"), left = () => readFileSync(kids, "utf8").trim().split("\n").filter((p) => { try { process.kill(Number(p), 0); return !/^State:\s+Z/m.test(existsSync(`/proc/${p}/status`) ? readFileSync(`/proc/${p}/status`, "utf8") : ""); } catch { return false; } });
  writeFileSync(kids, ""); writeFileSync(slow, `#!/bin/sh\nsleep 31 &\necho $! >> '${kids}'\nwait\n`);
  const waits = join(h, "waits"); writeFileSync(waits, `#!/bin/sh\nsleep 31 &\necho $! >> '${kids}'\necho 'sagebrush 3.0.0'\n`, { mode: 0o755 });
  const t1 = Date.now(), gone = [olderVersion([slow], "3.0.0"), olderVersion([waits], "3.0.0")];
  ok(/within 5 seconds/.test(gone[0]) && gone[1] === null && Date.now() - t1 < 14_000 && readFileSync(kids, "utf8").trim().split("\n").length === 2 && !!(await until(() => !left().length, 3000)), "nothing a question of its version started is left running", [gone, left(), Date.now() - t1]);
  // (found by two names, the PATH's and where the installer puts it: one file, asked once, and again at the next start)
  const twice = join(h, "twice"), quiet = join(h, ".local", "bin", "sagebrush"); symlinkSync(quiet, twice);
  writeFileSync(quiet, `#!/bin/sh\necho x >> '${h}/silent'\nexec sleep 30\n`);
  const t2 = Date.now(), none = use("3.0.3", twice), took = Date.now() - t2, times = () => readFileSync(join(h, "silent"), "utf8").trim().split("\n").length, first = times();
  ok(none === null && first === 1 && took < 9000 && use("3.0.3", twice) === null && times() === 2, "a silent one found by two names is asked once each time it's looked for", [none, first, took, times()]);
  rmSync(twice);
  // (what the person set by a path that isn't whole would be another file in each folder: it's never run)
  const odd = ["../bin/sagebrush", "bin/sagebrush", "~/bin/sagebrush", "bun build/pyjs.cjs", '["bun","./x"]', '["bun","pyjs.cjs"]'], whole = ["sagebrush", "bun /x/y.cjs", '["/a b/sage","--flag","a:b"]', "npx sagebrush@1.2"];
  ok(odd.every((v) => sagebrushCommand(d, { SB_SAGEBRUSH: v }, () => theirs, h) === null && /SB_SAGEBRUSH=.* isn't a whole path/.test(badOverride({ SB_SAGEBRUSH: v }))) && whole.every((v) => sagebrushCommand(d, { SB_SAGEBRUSH: v }, () => null, h) && badOverride({ SB_SAGEBRUSH: v }) === null), "SB_SAGEBRUSH with a path that isn't whole: refused, and that's said", odd.map((v) => badOverride({ SB_SAGEBRUSH: v })));
  {
    const was = [process.env.SB_SAGEBRUSH, process.env.PATH], e3 = mkdtempSync(join(root, "e3-")), pageOf = { id: "p", device: "d", notify: () => {} }, book = join(home, "work", "c.ipynb");
    writeFileSync(join(home, "work", "sagebrush"), program("3.0.0"), { mode: 0o755 }); writeFileSync(ran, ""); put("by-name", "3.10.0");
    const K3 = openKernels({ dir: e3, home: h, log: () => {}, place: { whyNot: () => null }, program: { pinned: { ...v.pinned, oldest: "3.0.1" }, url: v.url } });
    process.env.SB_SAGEBRUSH = "./sagebrush";
    let no = null; try { K3.start(pageOf, "o", book); } catch (x) { no = x; }
    ok(no?.reason === "no_program" && /isn't a whole path/.test(no.message) && !no.more?.offer && readFileSync(ran, "utf8") === "", "…by a notebook too, whose folder has an older one: nothing runs", no?.message);
    process.env.SB_SAGEBRUSH = "by-name"; process.env.PATH = `${h}:${was[1]}`;
    const by = commandHere(e3, h, "3.0.1").cmd;
    ok(by?.[0] === join(h, "by-name"), "a bare name is looked up on the PATH once: the file that was asked is the one that runs", by);
    K3.stopAll();
    if (was[0] === undefined) delete process.env.SB_SAGEBRUSH; else process.env.SB_SAGEBRUSH = was[0]; process.env.PATH = was[1];
  }
  r = await tries(R.put("3.0.1", program("3.0.1")), d);
  ok(r.state === "installed" && ownCopy(d, "3.0.1") === join(d, "agents", "sagebrush-3.0.1", "sagebrush"), "the version this host names installs beside the older copy, and is the one that runs", r);
  // the person's own setting is never passed by: it's said, and nothing is offered
  const e = mkdtempSync(join(root, "e-")), bin = join(e, "bin", "sagebrush"), page = { id: "p", device: "d", notify: () => {} }, nb2 = join(home, "work", "b.ipynb");
  mkdirSync(join(e, "bin")); writeFileSync(bin, program("3.0.0"), { mode: 0o755 });
  const K = openKernels({ dir: e, home: h, log: () => {}, place: { whyNot: () => null }, program: { pinned: { ...v.pinned, oldest: "3.0.1" }, url: v.url } });
  const refused = () => { try { K.start(page, "o", nb2); return null; } catch (x) { return x; } };
  const x = refused();
  ok(x?.reason === "no_program" && x.message.includes("need sagebrush 3.0.1 or later, and this is 3.0.0") && x.message.includes(bin) && !x.more?.offer, "an older one the person set: refused, with its version and where it is", [x?.message, x?.more]);
  writeFileSync(bin, program("3.0.1"));
  ok(refused() === null, "…and a newer one put there runs without a restart of the host");
  K.stopAll();
  // …nor by an agent's checks and builds, which run it in the person's folder too
  const e2 = join(home, "older-host"), bin2 = join(e2, "bin", "sagebrush"), tex = join(home, "work", "a.tex");
  mkdirSync(join(e2, "bin"), { recursive: true }); writeFileSync(bin2, program("3.0.0"), { mode: 0o755 }); writeFileSync(tex, "x"); writeFileSync(nb2, "{}");
  const H2 = startHost({ dir: e2, name: "Box2", work: join(home, "work"), home, port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {}, kernels: { program: { pinned: { ...v.pinned, oldest: "3.0.1" }, url: v.url } } });
  const chat = H2.chats.create("claude", "work").id, call = async (n, path) => H2.tools.call(chat, n, { path: `box2:${path}` });
  writeFileSync(ran, "");
  const two = [await call("notebook_check", nb2), await call("latex_build", tex)], did = readFileSync(ran, "utf8").trim().split("\n");
  ok(two.every((t) => t.isError && t.text.includes("need sagebrush 3.0.1 or later, and this is 3.0.0") && t.text.includes(bin2)) && did.every((l) => l === "--version"), "an agent's notebook_check and latex_build refuse it in the same words, and only its version was asked", [two, did]);
  H2.stop();
}
ok(PINNED.oldest === undefined ? PINNED.version === "0.10.10" : /^\d+\.\d+\.\d+$/.test(PINNED.oldest) && !isOlder(PINNED.version, PINNED.oldest), "the pin says the oldest version notebooks run with, and it isn't above its own", [PINNED.version, PINNED.oldest]);
r = await tries({ ...R.put("1.0.5", program("1.0.5")), url: `${R.url}/none` });
ok(r.state === "failed" && /404/.test(r.error), "not at its address: said", r);
r.p.install(true);
ok(r.p.install(false).state === "installing", "…and begun again when the person tries again");
await until(() => r.p.install(false).state !== "installing", 10_000);
ok(notebookProgram({ dir: root, log: () => {}, platform: "plan9-mips" }).offer() === null && notebookProgram({ dir: root, log: () => {}, platform: "plan9-mips" }).install(true) === null, "a host it isn't built for: nothing offered");
ok(["linux-x64", "linux-arm64", "darwin-arm64", "darwin-x64"].every((k) => { const f = PINNED.files[k]; return f && /^[0-9a-f]{64}$/.test(f.sha256) && /^[0-9a-f]{64}$/.test(f.exe.sha256) && f.exe.sha256 !== f.sha256 && f.exe.size > f.size && f.size > 1e7 && f.size < 1e8 && f.name.endsWith(".xz"); }), "the pinned release has Linux and macOS, on both processors");

if (process.env.REAL) {
  const d = mkdtempSync(join(root, "real-")), p = notebookProgram({ dir: d, log: console.log });
  p.install(true);
  await until(() => p.install(false).state !== "installing", 100_000);
  ok(p.install(false).state === "installed" && !!ownCopy(d), "REAL: the pinned release installs", p.install(false));
}
R.close();
done();
