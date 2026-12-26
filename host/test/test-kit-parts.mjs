// The test kit's parts (kit.mjs part() and once()): a suite's independent sections, each in a process of its own, side by
// side. Every row of every part is said and counted; a part that fails, throws, ends early, hangs, says nothing or was never
// reached makes the suite fail; what the parts share is made once; and a part stopped at its limit, or with its suite,
// leaves nothing running and no folder, even one that's blocked.
//   bun host/test/test-kit-parts.mjs
// ci: checks.1 order=57 runner=bun
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { check, spawnTracked, tempHome, until } from "./kit.mjs";

const { ok, done } = check("kit-parts");
const home = tempHome(), kit = new URL("./kit.mjs", import.meta.url).pathname;
let k = 0;
const start = (body, more = "") => {
  const f = join(home, `suite${++k}.mjs`), tmp = join(home, `tmp${k}`);
  mkdirSync(tmp);
  writeFileSync(f, `import { spawn } from "node:child_process";\nimport { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";\nimport { check, once, spawnTracked, tempHome, until } from ${JSON.stringify(kit)};\nconst sleep = (ms) => new Promise((r) => setTimeout(r, ms)), NOTES = ${JSON.stringify(join(home, "notes"))} + "${k}";\nconst { ok, done, part } = check("s", { atOnce: 3${more} });\n${body}\nawait done();\n`);
  const p = spawn(process.execPath, [f], { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, TMPDIR: tmp } });
  let out = "";
  p.stdout.on("data", (d) => { out += d; }); p.stderr.on("data", (d) => { out += d; });
  return { p, tmp, notes: join(home, `notes${k}`), over: new Promise((r) => p.on("close", (code) => r({ code, out }))) };
};
const notes = (s) => (existsSync(s.notes) ? readFileSync(s.notes, "utf8").trim().split("\n") : []);
const suite = async (body, more) => { const s = start(body, more), r = await s.over; return { ...r, notes: notes(s), kept: readdirSync(s.tmp), last: r.out.trim().split("\n").at(-1) }; };
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

const [good, bad, threw, left, empty, unread, twice, none, hung, deaf, many, code, signal, other, nested, caught, timer, promise] = await Promise.all([
  suite(`const x = await once("made", () => { appendFileSync(NOTES, "made\\n"); return { n: 7 }; });
    ok(true, "outside");
    const got = [];
    for (const n of [1, 2, 3, 4, 5, 6, 7, 8]) got.push((await part("p" + n, async () => { ok(x.n === 7, "row " + n); for (let i = 1; i < n; i++) ok(true, "more " + n); ok(!process.env.SB_SUITE_PART && tempHome() !== tempHome(), "its own " + n); process.env.MINE = n; await sleep(200); return process.env.MINE; })).value);
    ok((await Promise.all(got)).join() === "1,2,3,4,5,6,7,8", "what they returned");`),
  suite(`await part("a", () => { ok(true, "fine"); }); await part("b", () => { ok(false, "wrong", { why: 1 }); ok(true, "after"); });`),
  suite(`await part("a", () => { ok(true, "fine"); throw new Error("oh no"); });`),
  suite(`await part("a", () => { ok(true, "fine"); process.exit(0); });`),
  suite(`await part("a", () => {}); ok(true, "outside");`),
  suite(`if (!process.argv[1] || Number(process.env.SEEN)) await part("a", () => { ok(true, "x"); }); else { process.env.SEEN = "0"; await part(String(process.pid), () => { ok(true, "x"); }); }`),
  suite(`await part("a", () => { ok(true, "x"); }); await part("a", () => { ok(true, "y"); });`),
  suite(`ok(true, "one"); ok(true, "two");`),
  // (the limit is long enough for a part that's well to end within it on a busy machine)
  suite(`await part("a", async () => { ok(true, "fine"); await sleep(60_000); }); await part("b", () => { ok(true, "other"); });`, ", limitMs: 10_000"),
  suite(`await part("a", async () => { process.removeAllListeners("SIGTERM"); process.on("SIGTERM", () => {}); ok(true, "fine"); while (true) await sleep(50); });`, ", limitMs: 10_000"),
  // (each says when it begins and ends; the first wait until as many run as may, then a while for one too many)
  suite(`const now = () => readFileSync(NOTES, "utf8").trim().split("\\n");
    for (let n = 1; n <= 7; n++) await part("p" + n, async () => { appendFileSync(NOTES, "+\\n"); if (n <= 3) { await until(() => now().filter((x) => x === "+").length >= 3, 20_000); await sleep(1000); } ok(true, "row"); appendFileSync(NOTES, "-\\n"); });`),
  suite(`await part("a", () => { process.on("exit", () => process.exit(3)); ok(true, "fine"); });`),
  suite(`await part("a", () => { process.on("exit", () => process.kill(process.pid, "SIGKILL")); ok(true, "fine"); });`),
  // (the second part ends with no result of its own, once the first has left one in its place)
  suite(`const share = process.env.TMPDIR + "/" + readdirSync(process.env.TMPDIR).find((d) => d.startsWith("sbparts-")), its = share + "/part-2.json";
    await part("a", () => { ok(true, "fine"); writeFileSync(its, JSON.stringify({ part: "a", n: 5, failed: 0 })); });
    await part("b", async () => { await until(() => existsSync(its)); process.exit(0); });
    await part("c", () => { ok(true, "after"); });`),
  suite(`await part("a", async () => { ok(true, "fine"); await part("b", () => { ok(true, "inner"); }); ok(true, "after"); });`),
  suite(`await part("a", async () => { ok(true, "fine"); part("b", () => { ok(true, "inner"); }).catch(() => {}); });`),
  suite(`await part("a", async () => { ok(true, "fine"); setTimeout(() => { throw new Error("in a timer"); }, 20); await sleep(200); ok(true, "after"); });`),
  suite(`await part("a", () => { ok(true, "fine"); Promise.reject(new Error("by nobody")); });`),
]);
ok(good.code === 0 && good.last === "s: all 46 passed" && [1, 2, 3, 4, 5, 6, 7, 8].every((n) => good.out.split(`ok   row ${n}\n`).length === 2 && good.out.split(`ok   more ${n}\n`).length === n) && good.out.split("ok   outside\n").length === 2, "every part's rows, and those outside them, said and counted once (more parts than run at once)", good);
ok(good.notes.join() === "made", "what the parts share: made once", good.notes);
ok(bad.code === 1 && bad.last === "s: 1 of 3 FAILED" && /FAIL wrong {2}\{"why":1\}/.test(bad.out), "a part with a failing row: the suite fails", bad);
ok(threw.code === 1 && threw.last === "s: 1 of 2 FAILED" && /oh no/.test(threw.out), "a part that throws: the suite fails, saying what", threw);
ok(left.code === 1 && /FAIL the part "a" didn't run to its end \(0\)/.test(left.out), "a part that ends before its end, with exit 0: the suite fails", left);
ok(hung.code === 1 && /FAIL the part "a" didn't run to its end \(stopped after 10 s\)/.test(hung.out) && /ok {3}fine/.test(hung.out) && /ok {3}other/.test(hung.out), "a part that hangs: stopped at its limit, the suite fails, the others are said", hung);
ok(deaf.code === 1 && /FAIL the part "a" didn't run to its end \(stopped after 10 s\)/.test(deaf.out), "…also one that won't end when asked", deaf);
ok(empty.code === 1 && /FAIL the part "a" didn't run to its end/.test(empty.out), "a part with no row: the suite fails", empty);
ok(unread.code === 1 && /FAIL no part named "\d+" was reached/.test(unread.out), "a part its own process never reaches: the suite fails", unread);
ok(twice.code !== 0 && /two parts named "a"/.test(twice.out), "two parts of one name: refused", twice);
ok(none.code === 0 && none.last === "s: all 2 passed", "a suite without parts: as before", none);

let most = 0, at = 0;
for (const x of many.notes) most = Math.max(most, at += x === "+" ? 1 : -1);
ok(many.code === 0 && many.last === "s: all 7 passed" && many.notes.length === 14 && most === 3, "parts run at once, as many as may and never more", { most, ...many });
ok(code.code === 1 && /FAIL the part "a" didn't run to its end \(3\)/.test(code.out), "a part that said its result and then ends with another code: the suite fails", code);
ok(signal.code === 1 && /FAIL the part "a" didn't run to its end \(SIGKILL\)/.test(signal.out), "…or by a signal", signal);
ok(other.code === 1 && other.last === "s: 1 of 3 FAILED" && /FAIL the part "b" didn't run to its end \(0\)/.test(other.out) && /ok {3}after/.test(other.out), "another part's result in a part's place: not taken, the suite fails, the others are said", other);
ok(nested.code === 1 && /FAIL a part inside a part: "b"/.test(nested.out) && / is a part inside the part /.test(nested.out) && !/inner|after/.test(nested.out), "a part inside a part: an error, the suite fails", nested);
ok(caught.code === 1 && caught.last === "s: 1 of 2 FAILED" && /FAIL a part inside a part: "b"/.test(caught.out), "…also when the error is caught", caught);
ok(timer.code === 1 && timer.last === "s: 1 of 3 FAILED" && /in a timer/.test(timer.out), "an error thrown in a timer: the suite fails, saying what", timer);
ok(promise.code === 1 && promise.last === "s: 1 of 2 FAILED" && /by nobody/.test(promise.out), "a rejected promise nobody waits for: the suite fails, saying what", promise);
const all = { good, bad, threw, left, empty, unread, twice, none, hung, deaf, many, code, signal, other, nested, caught, timer, promise };
ok(Object.values(all).every((r) => !r.kept.length), "none of these leaves a folder", Object.entries(all).filter(([, r]) => r.kept.length).map(([n, r]) => [n, r.kept]));

// (stopped, by its limit or with its suite, while it's blocked and handles no signal. It has started: a child through the
//  kit; one that ended and left another in its group; and one that has a group of its own and nothing of the part's
//  environment. It has a folder, read-only by now; and it noted a number that's another process's since)
const passerBy = spawnTracked("sleep", ["120"], { stdio: "ignore" });
const blocked = `await part("a", async () => {
  const a = spawnTracked("sleep", ["60"], { stdio: "ignore" }), b = spawnTracked("sh", ["-c", "sleep 60 & echo $!"], { stdio: ["ignore", "pipe", "ignore"] }), c = spawn("env", ["-i", "sleep", "60"], { detached: true, stdio: "ignore" });
  let said = ""; b.stdout.on("data", (d) => { said += d; });
  await until(() => /\\n/.test(said) && b.exitCode !== null);
  const d = tempHome(); mkdirSync(d + "/x"); writeFileSync(d + "/x/y", ""); chmodSync(d + "/x", 0o500);
  const share = process.env.TMPDIR + "/" + readdirSync(process.env.TMPDIR).find((n) => n.startsWith("sbparts-"));
  appendFileSync(share + "/part-1.notes", JSON.stringify({ group: [${passerBy.pid}, "1"] }) + "\\n");
  ok(true, "fine");
  appendFileSync(NOTES, [process.pid, a.pid, Number(said), c.pid].join("\\n") + "\\n");
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0);
});`;
await Promise.all([["its limit", null, 1], ["its suite cancelled (SIGTERM)", "SIGTERM", 143], ["its suite cancelled (SIGINT)", "SIGINT", 130]].map(async ([what, sig, want]) => {
  const s = start(blocked, sig ? "" : ", limitMs: 10_000");
  await until(() => notes(s).length === 4, 15_000);
  const pids = notes(s).map(Number), ran = pids.length === 4 && pids.every(alive), had = readdirSync(s.tmp).length;
  if (sig) s.p.kill(sig);
  const r = await s.over;
  // (macOS doesn't show whose the third is, its group's first process gone: it's left alone there)
  const on = () => pids.filter((pid, i) => (i !== 2 || process.platform === "linux") && alive(pid));
  await until(() => !on().length, 5000);
  ok(ran && had >= 2 && r.code === want && !on().length && !readdirSync(s.tmp).length, `a part that's blocked, stopped by ${what}: it ends, with all it started, and its folder is gone`, { pids, on: on(), ran, had, kept: readdirSync(s.tmp), ...r });
}));
ok(alive(passerBy.pid), "…and a process that has the number of one that's gone isn't touched");

// (killed: it ends nothing itself, and its child has nothing of its environment)
const killed = await suite(`await part("a", () => { const c = spawnTracked("env", ["-i", "sleep", "60"], { stdio: "ignore" }); ok(true, "fine"); appendFileSync(NOTES, c.pid + "\\n"); process.kill(process.pid, "SIGKILL"); });`), its = Number(killed.notes[0]);
ok(killed.code === 1 && /didn't run to its end \(SIGKILL\)/.test(killed.out) && its > 0 && await until(() => !alive(its), 5000) && !killed.kept.length, "a part that's killed: the suite fails, and what it started ends", killed);

// (stopped: its parts end, and what they started)
const s = start(`await part("a", async () => { const { spawnTracked } = await import(${JSON.stringify(kit)}); const c = spawnTracked("sleep", ["60"]); appendFileSync(NOTES, process.pid + "\\n" + c.pid + "\\n"); await sleep(60_000); });`);
await until(() => notes(s).length === 2, 15_000);
const pids = notes(s).map(Number), ran = pids.length === 2 && pids.every(alive);
s.p.kill("SIGTERM");
const r = await s.over;
ok(ran && r.code === 143 && await until(() => !pids.some(alive), 10_000), "a suite that's stopped: its parts end, and what they started", { pids, ran, code: r.code });
done();
