// What the service runs (host/src/release/starter.ts: <dir>/bin/start, in sh) when a new version doesn't come up, however
// little of it runs: one that dies at once, isn't for this processor, isn't a program at all, or hangs. Each start is
// counted before it, the version from before runs again after two, and a power cut between any two steps changes
// nothing. The state files a new version brought up to a newer format are put back, and the newer ones kept.
// Run with every sh there is here (dash, bash, busybox), as systems have different ones.
//   bun host/test/test-starter.mjs
// ci: checks.1 order=71 runner=bun
import { appendFileSync, chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { check, tempHome, until } from "./kit.mjs";
import { startAdmin } from "../src/release/admin.ts";
import { PUT_BACK_STARTS, STARTER_ENV, placeStarter } from "../src/release/starter.ts";
import { beginTrial, endTrial, exeOf, keepOlder, layout, linkVersion, markHealthy, onTrial, readFailed, readNote, readPending, recount, starts, startupCheck, switchTo, trialWaits, writePending } from "../src/release/upgrade.ts";
import { ownEntries } from "../src/release/own.ts";
import { beforeMigration, readState, writeState } from "../src/state-file.ts";
import { VERSION } from "../src/release/version.ts";
import { Sessions } from "../src/sessions.ts";

const { ok, done } = check("starter");
const shells = [["dash"], ["bash"], ["busybox", "sh"], ["sh"]].filter(([s]) => Bun.which(s));
const OLD = `#!/bin/sh\necho "old $$ $*"\n`;
/** A host folder with version 0.1.1 running and 0.1.2 (the program `text`) put in its place by an upgrade. */
const host = (text, mode = 0o755, name = "a host $x") => {
  const D = join(tempHome("sbstart-"), name), put = (v, t, m = 0o755) => { mkdirSync(join(exeOf(D, v), ".."), { recursive: true }); writeFileSync(exeOf(D, v), t, { mode: m }); chmodSync(exeOf(D, v), m); };
  put("0.1.1", OLD); switchTo(D, "0.1.1"); placeStarter(D, true);
  if (text !== undefined) { put("0.1.2", text, mode); beginTrial(D, "0.1.1", "0.1.2"); switchTo(D, "0.1.2"); }
  return D;
};
const start = (D, sh = ["sh"], env = {}, args = ["run", "--dir", D, "a b"]) => {
  const cmd = [Bun.which(sh[0]), ...sh.slice(1), layout(D).start, ...args], t0 = Date.now();
  const p = Bun.spawnSync(cmd, { env: { PATH: process.env.PATH, HOME: dirname(D), ...env }, stdout: "pipe", stderr: "pipe", timeout: 20_000 });
  return { out: p.stdout.toString() + p.stderr.toString(), code: p.exitCode, signal: p.signalCode, pid: p.pid, ms: Date.now() - t0 };
};
/** (what the version from before does first when it runs again) */
const asHost = (D, v, f = startupCheck) => { process.env[STARTER_ENV] = "1"; try { return f(D, v); } finally { delete process.env[STARTER_ENV]; } };

// runHost installs signal handlers and exits on a stop. Give each run its own process and home.
for (const remove of [true, false]) {
  const D = host(), L = layout(D);
  mkdirSync(dirname(exeOf(D, VERSION)), { recursive: true });
  writeFileSync(exeOf(D, VERSION), OLD, { mode: 0o755 });
  beginTrial(D, "0.1.1", VERSION);
  switchTo(D, VERSION);
  appendFileSync(L.starts, VERSION + "\n");
  const child = Bun.spawnSync([process.execPath, "-e", `
    import { runHost } from "../src/main.ts";
    import { onTrial } from "../src/release/upgrade.ts";
    import { VERSION } from "../src/release/version.ts";
    const dir = process.env.DIR;
    const h = await runHost(["--dir", dir, "--port", "0", "--direct", "off"]);
    if (!onTrial(dir, VERSION)) process.exit(2);
    if (process.env.REMOVE) {
      const s = h.transport.sessions, key = "A".repeat(42) + "E";
      s.hello(key, { code: s.newCode().code, kind: "browser" });
      if (!s.removeHere(key)) process.exit(3);
    }
    process.kill(process.pid, "SIGTERM");
  `], { cwd: import.meta.dir, env: { HOME: dirname(D), DIR: D, PATH: process.env.PATH, SB_HOST_SERVICE: "1", [STARTER_ENV]: "1", REMOVE: remove ? "1" : "" }, timeout: 15000 });
  const detail = { code: child.exitCode, err: child.stderr.toString(), pending: readPending(D), count: starts(D, VERSION) };
  if (remove) ok(child.exitCode === 0 && !existsSync(L.pending) && !existsSync(L.starts), "runHost ends the trial when a device is removed", detail);
  else ok(child.exitCode === 0 && onTrial(D, VERSION) && detail.pending.attempts === 0 && detail.count === 0, "runHost stopped on purpose keeps the trial but cancels this start", detail);
}

for (const sh of shells) {
  const s = sh.join(" ");
  let D = host(), r = start(D, sh);
  ok(r.code === 0 && r.out === `old ${r.pid} run --dir ${D} a b\n` && !existsSync(layout(D).starts), `${s}: no upgrade: the program takes its place (the same process), with each argument as it was`, r);

  D = host(`#!/bin/sh\necho "new $$ $${STARTER_ENV} $PATH"; exit 1\n`);
  r = start(D, sh);
  ok(r.code === 1 && r.out === `new ${r.pid} 1 ${process.env.PATH}\n` && starts(D, "0.1.2") === 1 && linkVersion(layout(D).current) === "0.1.2", `${s}: a new version's first start: counted, and run with the PATH it's given`, r);
  start(D, sh);
  r = start(D, sh);
  ok(/^old /m.test(r.out) && !/^new/m.test(r.out) && r.code === 0 && linkVersion(layout(D).current) === "0.1.1", `${s}: one that dies at once each time: the third start runs the version from before`, r);
  r = start(D, sh);
  ok(r.out.startsWith("old ") && readPending(D)?.to === "0.1.2", `${s}: …and so does the next, though that one hasn't noted it yet (a power cut just then)`, r);
  const b = asHost(D, "0.1.1");
  ok(b.action === "back" && b.to === "0.1.2" && !readPending(D) && !existsSync(layout(D).starts) && readFailed(D).join() === "0.1.2" && readNote(D).kind === "rolled-back" && /the upgrade to 0\.1\.2 failed.*rolled back to 0\.1\.1/.test(readNote(D).text), `${s}: the version from before says so, and never offers that one again`, readNote(D));

  // (files that aren't a program here)
  const elf = Buffer.alloc(64); elf.set([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1]); elf[16] = 2; elf[18] = 0x3e;
  const other = Buffer.from(elf); other[18] = 0xb7;
  for (const [what, bytes, mode] of [["for another processor", other, 0o755], ["that can't be run", "x", 0o644]]) {
    D = host(Buffer.concat([Buffer.from(bytes), Buffer.from(`\ntouch "${dirname(host())}/x"\ntouch "$HOME/ran"\n`)]), mode);
    writeFileSync(exeOf(D, "0.1.1"), elf);
    r = start(D, sh);
    const two = start(D, sh);
    writeFileSync(exeOf(D, "0.1.1"), OLD);
    const three = start(D, sh);
    ok(r.code !== 0 && two.code !== 0 && three.out.includes("old ") && !existsSync(join(dirname(D), "ran")), `${s}: a file ${what}: never run as a script, and the version from before is back at the third start`, [r, two, three]);
  }

  // (a hung one)
  D = host(`#!/bin/sh\necho hangs\nexec sleep 60\n`);
  const env = { SB_TRIAL_SECONDS: "2" };
  r = start(D, sh, env);
  const r2 = start(D, sh, env), r3 = start(D, sh, env);
  ok(r.signal === "SIGKILL" && r.ms > 1500 && r.ms < 10_000 && /isn't up after/.test(r.out) && r2.signal === "SIGKILL" && r3.out.includes("old "), `${s}: one that hangs is ended each time, and gone back from`, [r, r2, r3]);
  // (one that waits for its port isn't hung; and one whose trial is over is never ended)
  for (const [what, act] of [["that waits for its port", `sed "s/^ \\"waits\\": 0/ \\"waits\\": $$/" "$3/upgrade-pending.json" > "$3/p" && mv "$3/p" "$3/upgrade-pending.json"`], ["whose trial is over", `rm "$3/upgrade-pending.json"`]]) {
    D = host(`#!/bin/sh\n${act}\nsleep 5\necho done\n`);
    r = start(D, sh, env);
    ok(r.code === 0 && r.out === "done\n", `${s}: one ${what}: left alone`, r);
  }

  // (a power cut)
  D = host();
  mkdirSync(join(exeOf(D, "0.1.2"), ".."), { recursive: true }); writeFileSync(exeOf(D, "0.1.2"), `#!/bin/sh\necho new\n`, { mode: 0o755 });
  beginTrial(D, "0.1.1", "0.1.2");
  r = start(D, sh);
  ok(r.out.startsWith("old ") && !starts(D, "0.1.2") && asHost(D, "0.1.1").action === "none" && !readPending(D) && !readFailed(D).length, `${s}: cut after the upgrade was recorded, before the switch: the old version runs, and nothing is held against the new one`, r);
  D = host(`#!/bin/sh\necho new\nexit 1\n`);
  start(D, sh); start(D, sh);
  symlinkSync("../versions/0.1.1/sagebrush-host", `${layout(D).current}.tmp-77`);
  appendFileSync(layout(D).starts, "0.1.");
  r = start(D, sh);
  ok(r.out.includes("old ") && linkVersion(layout(D).current) === "0.1.1", `${s}: a link and a count half written: gone back all the same`, r);
  // (nothing to go back to)
  D = host(`#!/bin/sh\necho new\nexit 1\n`);
  rmSync(exeOf(D, "0.1.1"));
  start(D, sh); start(D, sh); start(D, sh);
  r = start(D, sh);
  ok(r.out === "new\n" && linkVersion(layout(D).current) === "0.1.2", `${s}: the version from before isn't there: the new one goes on being started`, r);
  // (its starts can't be written down, as on a full disk: the program is told, and counts them itself)
  if (process.getuid?.() !== 0) {
    D = host(`#!/bin/sh\necho "new $${STARTER_ENV}"\n`);
    chmodSync(layout(D).starts, 0o400);
    r = start(D, sh);
    process.env[STARTER_ENV] = "0";
    const each = [1, 2, 3].map(() => { const x = startupCheck(D, "0.1.2"); return [x.action, x.attempts]; });
    delete process.env[STARTER_ENV];
    ok(/^new 0$/m.test(r.out) && each.join() === "trial,1,trial,2,rolled-back," && linkVersion(layout(D).current) === "0.1.1", `${s}: a start that can't be written down is counted by the program, and gone back from all the same`, [r, each]);
  }
  // (counts of an earlier try of the same version)
  D = host(`#!/bin/sh\necho new\nexit 1\n`);
  start(D, sh); start(D, sh); start(D, sh); asHost(D, "0.1.1");
  beginTrial(D, "0.1.1", "0.1.2"); switchTo(D, "0.1.2");
  ok(start(D, sh).out === "new\n" && starts(D, "0.1.2") === 1, `${s}: installed again after it failed: counted afresh`);
}

// ---- the host's side
{
  process.env[STARTER_ENV] = "1";
  const D = host("x");
  appendFileSync(layout(D).starts, "0.1.2\n");
  let s = startupCheck(D, "0.1.2");
  ok(s.action === "trial" && s.attempts === 1 && readPending(D).attempts === 0, "a start the starter counted isn't counted twice", s);
  trialWaits(D, "0.1.2", true);
  ok(starts(D, "0.1.2") === 0 && readPending(D).waits === process.pid && new RegExp(`^ "waits": ${process.pid},$`, "m").test(readFileSync(layout(D).pending, "utf8")), "waiting for its port: not counted, and the starter can see which process waits", readFileSync(layout(D).pending, "utf8"));
  trialWaits(D, "0.1.2", false);
  ok(starts(D, "0.1.2") === 1 && readPending(D).waits === 0, "…and counted again once it goes on");
  recount(D, "0.1.2", -1);
  ok(starts(D, "0.1.2") === 0, "a host that was up, and stopped when asked to: not a failed start");
  ok(markHealthy(D, "0.1.2", 300) && onTrial(D, "0.1.2") && readNote(D).kind === "upgraded", "up: it says so, and is on trial a while longer");
  await new Promise((r) => setTimeout(r, 600));
  ok(!readPending(D) && !existsSync(layout(D).starts), "…until it has stayed up");
  beginTrial(D, "0.1.1", "0.1.2");
  const told = [];
  markHealthy(D, "0.1.2", 300, () => told.push(onTrial(D, "0.1.2")));
  const early = told.length;
  await new Promise((r) => setTimeout(r, 600));
  markHealthy(D, "0.1.2", 300, () => told.push("at once"));
  ok(early === 0 && told.join() === "false,at once", "what's for after the trial (its service made to run bin/start) waits for that, and is done at once without one", told);
  // (a second upgrade while the first is on trial: back to the one known to work)
  beginTrial(D, "0.1.1", "0.1.2");
  writeFileSync(exeOf(D, "0.1.1"), OLD);
  beginTrial(D, "0.1.2", "0.1.3");
  ok(readPending(D).from === "0.1.1", "an upgrade from a version still on trial itself: a failure goes back to the last one known to work", readPending(D));
  writePending(D, { from: "0.1.1", to: "0.1.2", attempts: 0, at: 1 });
  beginTrial(D, "0.1.2", "0.1.1");
  ok(readPending(D).from === "0.1.2" && readPending(D).to === "0.1.1", "a person's rollback during the trial: the other way round");
  delete process.env[STARTER_ENV];
}

// ---- state files a new version brought up to its own format
{
  const F1 = { name: "thing", version: 1, initial: () => null, check: (d) => { if (typeof d?.text !== "string") throw new Error("no text"); return d; } };
  const F2 = { name: "thing", version: 2, initial: () => null, migrations: { 1: (d) => ({ words: [d.text] }) } };
  const all = ["sessions.json", "chats/abc/meta.json", "gone.json", "same.json"];
  const set = () => {
    const D = host("x");
    for (const f of all) { mkdirSync(dirname(join(D, f)), { recursive: true }); writeState(join(D, f), F1, { text: f }); }
    beforeMigration((p, v) => keepOlder(D, "0.1.2", p, v));
    return D;
  };
  const texts = (D) => all.map((f) => { try { return readState(join(D, f), F1)?.text ?? null; } catch { return "unreadable"; } }).join();
  const migrate = (D) => { for (const f of all.slice(0, 3)) readState(join(D, f), F2); };
  const want = "sessions.json,chats/abc/meta.json,,changed";
  let D = set();
  migrate(D);
  writeState(join(D, "sessions.json"), F2, { words: ["written", "since"] });
  writeState(join(D, "same.json"), F1, { text: "changed" });
  rmSync(join(D, "gone.json"));
  const broken = texts(D);
  appendFileSync(layout(D).starts, "0.1.2\n0.1.2\n"); switchTo(D, "0.1.1");
  const said = [];
  asHost(D, "0.1.1", (d, v) => startupCheck(d, v, (s) => said.push(s)));
  ok(broken.startsWith("unreadable,unreadable") && texts(D) === want, "gone back: the files the new version brought up are as the old one had them; one it only wrote in keeps that, and a deleted one stays deleted", { broken, now: texts(D) });
  const kept = JSON.parse(readFileSync(join(D, "state", "newer-0.1.2", "sessions.json"), "utf8"));
  ok(kept.v === 2 && kept.data.words.join() === "written,since" && existsSync(join(D, "state", "newer-0.1.2", "chats", "abc", "meta.json")) && !existsSync(join(D, "state", "before-0.1.1")) && said.some((s) => /newer ones are in .*newer-0\.1\.2/.test(s)), "…what the new version had written is kept, and the log says where", { kept, said });
  ok(!ownEntries(D).other.some((p) => p.startsWith(join(D, "state")) || p.startsWith(join(D, "bin"))), "…and all of it is known as the host's own", ownEntries(D).other);
  // (the version before is one that knows nothing of the copies: the new one, which counted its own starts, puts them
  //  back before it switches)
  D = set(); migrate(D);
  for (let i = 0; i < 2; i++) startupCheck(D, "0.1.2");
  const at2 = linkVersion(layout(D).current), third = startupCheck(D, "0.1.2");
  ok(at2 === "0.1.2" && third.action === "rolled-back" && linkVersion(layout(D).current) === "0.1.1" && texts(D) === "sessions.json,chats/abc/meta.json,gone.json,same.json", "a new version that goes back by itself: every file is as the old one had it before that one starts", { third, now: texts(D) });
  // (and under bin/start, whose count is full: the new one is started once more for it, if it had brought files up)
  D = set(); migrate(D); appendFileSync(layout(D).starts, "0.1.2\n0.1.2\n");
  writeFileSync(exeOf(D, "0.1.2"), "#!/bin/sh\necho new\n", { mode: 0o755 }); chmodSync(exeOf(D, "0.1.2"), 0o755);
  ok(start(D).out === "new\n" && linkVersion(layout(D).current) === "0.1.2" && asHost(D, "0.1.2").action === "rolled-back" && linkVersion(layout(D).current) === "0.1.1" && texts(D).startsWith("sessions.json,chats/abc/meta.json,gone.json"), "under bin/start too: it's started once more, only to put them back and go back", texts(D));
  // (…but one that can't even do that is gone back from all the same)
  D = set(); migrate(D); appendFileSync(layout(D).starts, "0.1.2\n".repeat(2 + PUT_BACK_STARTS));
  ok(start(D).out.includes("old ") && linkVersion(layout(D).current) === "0.1.1", "…and not for ever: after that the version before runs");
  // (a rollback the person asks for while the new one is on trial)
  D = set(); migrate(D);
  const codes = [], admin = startAdmin({ dir: D, version: "0.1.2", chats: { paused: null, busy: () => 0, interruptAll() {} }, updater: null, service: true, exit: (c) => codes.push([c, texts(D)]) });
  const asked = admin.upgrade({ when: "now", rollback: true });
  await until(() => codes.length, 5000);
  ok(asked.ok && asked.to === "0.1.1" && codes[0]?.[0] === 75 && codes[0][1] === "sessions.json,chats/abc/meta.json,gone.json,same.json" && linkVersion(layout(D).current) === "0.1.1", "a person's rollback during the trial: every file is as the old one had it before this one ends", { asked, codes });
  admin.stop();
  // (a file that can't be put back now)
  D = set(); migrate(D); mkdirSync(join(D, "state"), { recursive: true }); writeFileSync(join(D, "state", "newer-0.1.2"), "in the way");
  const acts = [];
  for (let i = 0; i < 5; i++) { acts.push(startupCheck(D, "0.1.2").action); if (i === 2) acts.push(linkVersion(layout(D).current)); }
  ok(acts.join() === "trial,trial,again,0.1.2,again,rolled-back" && existsSync(join(D, "state", "before-0.1.1", "sessions.json")), "a file that can't be put back: tried at two more starts before it goes back without it, the copy still there", acts);
  D = set(); migrate(D); mkdirSync(join(D, "state"), { recursive: true }); writeFileSync(join(D, "state", "newer-0.1.2"), "in the way");
  for (let i = 0; i < 3; i++) startupCheck(D, "0.1.2");
  rmSync(join(D, "state", "newer-0.1.2"));
  ok(startupCheck(D, "0.1.2").action === "rolled-back" && texts(D).startsWith("sessions.json,chats/abc/meta.json,"), "…and once it can, everything is back", texts(D));
  // (cut half way: one file back, the other not)
  D = set(); migrate(D);
  switchTo(D, "0.1.1"); appendFileSync(layout(D).starts, "0.1.2\n0.1.2\n");
  mkdirSync(join(D, "state", "newer-0.1.2"), { recursive: true });
  renameSync(join(D, "state", "before-0.1.1", "sessions.json"), join(D, "sessions.json"));
  asHost(D, "0.1.1");
  ok(texts(D) === "sessions.json,chats/abc/meta.json,gone.json,same.json", "a power cut half way through that: the next start does the rest", texts(D));
  // (its first start cut, its second brings the rest up; an even newer version after it)
  D = set(); readState(join(D, "sessions.json"), F2); migrate(D);
  beginTrial(D, "0.1.2", "0.1.3");
  beforeMigration((p, v) => keepOlder(D, "0.1.3", p, v));
  readState(join(D, "sessions.json"), { ...F2, version: 3, migrations: { 2: (d) => d } });
  switchTo(D, "0.1.1"); asHost(D, "0.1.1");
  ok(texts(D) === "sessions.json,chats/abc/meta.json,gone.json,same.json", "two new versions, neither ever known to work: back to what the first one found", texts(D));
  // (a copy that can't be made: the file isn't brought up)
  D = set(); mkdirSync(join(D, "state"), { recursive: true }); writeFileSync(join(D, "state", "before-0.1.1"), "in the way");
  let threw = false; try { readState(join(D, "sessions.json"), F2); } catch { threw = true; }
  ok(threw && texts(D).startsWith("sessions.json,"), "no copy could be made (a full disk): the file stays as it is");
  // (the trial over: the copies go, and later ones aren't made)
  D = set(); migrate(D); endTrial(D);
  readState(join(D, "same.json"), F2);
  ok(!existsSync(join(D, "state", "before-0.1.1")), "the trial over: no old copies are left, nor made any more");
  D = set(); migrate(D); rmSync(layout(D).pending); asHost(D, "0.1.2");
  ok(!existsSync(join(D, "state", "before-0.1.1")), "…also after a power cut just then");
  // (a device removed during the trial never comes back)
  D = set(); rmSync(join(D, "sessions.json"));
  const S = new Sessions({ path: join(D, "sessions.json"), beforeRemove: () => { if (onTrial(D, "0.1.2")) endTrial(D); } });
  const [mine, theirs, out] = ["A", "B", "C"].map((c) => c.repeat(42) + "E");
  for (const k of [mine, theirs]) S.hello(k, { code: S.newCode().code, kind: "browser" });
  const copy = join(D, "state", "before-0.1.1", "sessions.json");
  keepOlder(D, "0.1.2", join(D, "sessions.json"), 1);
  const had = existsSync(copy);
  S.remove(mine, theirs);
  switchTo(D, "0.1.1"); asHost(D, "0.1.1");
  const again = new Sessions({ path: join(D, "sessions.json") }).hello(theirs, { kind: "browser" });
  ok(had && !existsSync(copy) && again.reason === "removed", "a device removed while a new version is on trial: no older copy can bring it back", again);
  D = set(); rmSync(join(D, "sessions.json"));
  const S2 = new Sessions({ path: join(D, "sessions.json"), beforeRemove: () => { if (onTrial(D, "0.1.2")) endTrial(D); } });
  S2.hello(out, { code: S2.newCode().code, kind: "browser" });
  const copy2 = join(D, "state", "before-0.1.1", "sessions.json");
  keepOlder(D, "0.1.2", join(D, "sessions.json"), 1);
  const had2 = existsSync(copy2);
  S2.leave(out);
  switchTo(D, "0.1.1"); asHost(D, "0.1.1");
  const back = new Sessions({ path: join(D, "sessions.json") }).hello(out, { kind: "browser" });
  ok(had2 && !existsSync(copy2) && !back.ok, "…nor one that signed out then", back);
  // (what only has such a name isn't the updater's: never deleted, put back or written over)
  const mineIn = (D, ...fs) => { for (const f of fs) { mkdirSync(dirname(join(D, "state", f)), { recursive: true }); writeFileSync(join(D, "state", f), `mine: ${f}`); } };
  const whole = (D, ...fs) => fs.every((f) => { try { return readFileSync(join(D, "state", f), "utf8") === `mine: ${f}`; } catch { return false; } });
  const backups = ["before-0.1.1/sessions.json", "before-0.1.1/notes/a.txt", "before-0.1.0/letter.txt", "newer-0.1.2/sessions.json"];
  D = host("#!/bin/sh\necho new\nexit 1\n"); mineIn(D, ...backups);
  const tries = Array.from({ length: 5 }, () => start(D).out.split(/\s/)[0]);
  ok(tries.join() === "new,new,new,new,old" && whole(D, ...backups), "a personal before-0.1.1 folder gives the starter two extra attempts and stays untouched", tries);
  D = host(); mineIn(D, ...backups);
  for (let i = 0; i < 2; i++) startupCheck(D, "0.1.1");
  ok(whole(D, ...backups), "a person's own files in state/before-<version> are still there after a start, with no upgrade");
  ok(ownEntries(D).other.filter((p) => /before-|newer-/.test(p)).length === 3 && !ownEntries(D).own.some((p) => /before-|newer-/.test(p) || p === join(D, "state")), "…and aren't among what uninstalling names for deleting", ownEntries(D));
  D = set(); mineIn(D, ...backups); migrate(D);
  const during = whole(D, ...backups);
  switchTo(D, "0.1.1"); appendFileSync(layout(D).starts, "0.1.2\n0.1.2\n"); asHost(D, "0.1.1");
  ok(during && whole(D, ...backups) && texts(D) === "sessions.json,chats/abc/meta.json,gone.json,same.json" && JSON.parse(readFileSync(join(D, "state", "newer-0.1.2+2", "sessions.json"), "utf8")).v === 2, "…nor touched by a trial that's gone back from: the updater's own copies go beside them", [during, whole(D, ...backups), texts(D), readdirSync(join(D, "state"))]);
  D = set(); mineIn(D, ...backups); migrate(D); endTrial(D);
  ok(whole(D, ...backups) && !existsSync(join(D, "state", "before-0.1.1", "chats")) && !existsSync(join(D, "state", "before-0.1.1+2")) && !existsSync(join(D, "state", "kept-files")), "…nor by one that's over, whose own copies all go", readdirSync(join(D, "state"), { recursive: true }));
  // The list of copies can itself have the name of a person's file, even one listing a backup.
  for (const rollback of [false, true]) {
    D = set();
    const state = join(D, "state"), list = join(state, "kept-files"), personal = "before-0.1.1/letter.txt\n";
    mineIn(D, "before-0.1.1/letter.txt", "kept-files+2");
    writeFileSync(list, personal);
    const intact = () => existsSync(list) && readFileSync(list, "utf8") === personal && whole(D, "before-0.1.1/letter.txt", "kept-files+2") && ownEntries(D).other.includes(list);
    migrate(D);
    const during = intact();
    if (rollback) { switchTo(D, "0.1.1"); asHost(D, "0.1.1"); } else endTrial(D);
    ok(during && intact() && !existsSync(join(state, "before-0.1.1", "sessions.json")) &&
      (rollback ? texts(D) === "sessions.json,chats/abc/meta.json,gone.json,same.json" : readdirSync(state).every((f) => !f.startsWith("kept-files+") || f === "kept-files+2")),
      `the person's kept-files and its entries stay untouched during migration and ${rollback ? "rollback" : "cleanup"}`, readdirSync(state));
  }
  // (the same version fails twice: what each trial wrote is kept)
  D = set();
  const fails = (word) => {
    readState(join(D, "sessions.json"), F2); if (word) writeState(join(D, "sessions.json"), F2, { words: [word] });
    appendFileSync(layout(D).starts, "0.1.2\n0.1.2\n"); switchTo(D, "0.1.1"); asHost(D, "0.1.1");
    return readState(join(D, "sessions.json"), F1).text;
  };
  const once = fails("written in the first trial"), was2 = ["0.1.1", "0.1.2"]; beginTrial(D, ...was2); switchTo(D, "0.1.2");
  const twice = fails(null); beginTrial(D, ...was2); switchTo(D, "0.1.2"); const thrice = fails("written in the third");
  const newer = readdirSync(join(D, "state")).filter((n) => n.startsWith("newer-")).sort().map((n) => JSON.parse(readFileSync(join(D, "state", n, "sessions.json"), "utf8")).data.words.join());
  ok([once, twice, thrice].join() === "sessions.json,sessions.json,sessions.json" && newer.join("|") === "written in the first trial|sessions.json|written in the third", "a version tried again that fails again: the file is as it was before, and what was written in each trial is kept", { once, twice, thrice, newer });
  ok(!ownEntries(D).other.some((p) => p.startsWith(join(D, "state"))), "…all of it known as the host's own", ownEntries(D).other);
  beforeMigration(null);
  // (a bin/start that isn't the host's: a script of the person's, a link, a folder)
  for (const [what, make, same] of [
    ["a script", (f) => writeFileSync(f, "#!/bin/sh\n# mine\nexec ./current\n", { mode: 0o700 }), (f) => readFileSync(f, "utf8").includes("# mine")],
    ["a link", (f) => symlinkSync("../mine.sh", f), (f) => readlinkSync(f) === "../mine.sh"],
    ["a folder", (f) => mkdirSync(f), (f) => lstatSync(f).isDirectory()],
  ]) {
    const D = host(), f = layout(D).start; rmSync(f); make(f);
    let e = ""; for (const again of [true, false]) try { placeStarter(D, again); } catch (x) { e += x.message; }
    ok(same(f) && !e, `a bin/start that's ${what} of the person's own is left as it is`, e);
  }
  {
    const D = host(), f = layout(D).start, now = readFileSync(f, "utf8"); writeFileSync(f, now.replace("exec ", "# (an older one)\nexec "));
    placeStarter(D, true); const newer = readFileSync(f, "utf8") === now; writeFileSync(f, ""); placeStarter(D, true);
    ok(newer && readFileSync(f, "utf8") === now, "…the host's own, of another version or half written, is written again");
  }
}
done();
