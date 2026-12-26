// The test kit's parts (kit.mjs part() and once()): a suite's independent sections, each in a process of its own, side by
// side. Every row of every part is said and counted; a part that fails, throws, ends early, hangs, says nothing or was never
// reached makes the suite fail; what the parts share is made once; and a suite that's stopped leaves none running.
//   bun host/test/test-kit-parts.mjs
// ci: checks.1 order=57 runner=bun
import { spawn } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done } = check("kit-parts");
const home = tempHome(), kit = new URL("./kit.mjs", import.meta.url).pathname;
let k = 0;
const start = (body, more = "") => {
  const f = join(home, `suite${++k}.mjs`);
  writeFileSync(f, `import { appendFileSync, writeFileSync } from "node:fs";\nimport { check, once, tempHome } from ${JSON.stringify(kit)};\nconst sleep = (ms) => new Promise((r) => setTimeout(r, ms)), NOTES = ${JSON.stringify(join(home, "notes"))} + "${k}";\nconst { ok, done, part } = check("s", { atOnce: 3${more} });\n${body}\nawait done();\n`);
  const p = spawn(process.execPath, [f], { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, TMPDIR: home } });
  let out = "";
  p.stdout.on("data", (d) => { out += d; }); p.stderr.on("data", (d) => { out += d; });
  return { p, notes: join(home, `notes${k}`), over: new Promise((r) => p.on("close", (code) => r({ code, out }))) };
};
const notes = (s) => (existsSync(s.notes) ? readFileSync(s.notes, "utf8").trim().split("\n") : []);
const suite = async (body, more) => { const s = start(body, more), r = await s.over; return { ...r, notes: notes(s), last: r.out.trim().split("\n").at(-1) }; };
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

const [good, bad, threw, left, empty, unread, twice, none, hung, deaf] = await Promise.all([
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
  suite(`await part("a", async () => { ok(true, "fine"); await sleep(60_000); }); await part("b", () => { ok(true, "other"); });`, ", limitMs: 1500"),
  suite(`await part("a", async () => { process.removeAllListeners("SIGTERM"); process.on("SIGTERM", () => {}); ok(true, "fine"); while (true) await sleep(50); });`, ", limitMs: 1500"),
]);
ok(good.code === 0 && good.last === "s: all 46 passed" && [1, 2, 3, 4, 5, 6, 7, 8].every((n) => good.out.split(`ok   row ${n}\n`).length === 2 && good.out.split(`ok   more ${n}\n`).length === n) && good.out.split("ok   outside\n").length === 2, "every part's rows, and those outside them, said and counted once (more parts than run at once)", good);
ok(good.notes.join() === "made", "what the parts share: made once", good.notes);
ok(bad.code === 1 && bad.last === "s: 1 of 3 FAILED" && /FAIL wrong {2}\{"why":1\}/.test(bad.out), "a part with a failing row: the suite fails", bad);
ok(threw.code === 1 && threw.last === "s: 1 of 2 FAILED" && /oh no/.test(threw.out), "a part that throws: the suite fails, saying what", threw);
ok(left.code === 1 && /FAIL the part "a" didn't run to its end \(0\)/.test(left.out), "a part that ends before its end, with exit 0: the suite fails", left);
ok(hung.code === 1 && /FAIL the part "a" didn't run to its end \(stopped after 1\.5 s\)/.test(hung.out) && /ok {3}fine/.test(hung.out) && /ok {3}other/.test(hung.out), "a part that hangs: stopped at its limit, the suite fails, the others are said", hung);
ok(deaf.code === 1 && /FAIL the part "a" didn't run to its end \(stopped after 1\.5 s\)/.test(deaf.out), "…also one that won't end when asked", deaf);
ok(empty.code === 1 && /FAIL the part "a" didn't run to its end/.test(empty.out), "a part with no row: the suite fails", empty);
ok(unread.code === 1 && /FAIL no part named "\d+" was reached/.test(unread.out), "a part its own process never reaches: the suite fails", unread);
ok(twice.code !== 0 && /two parts named "a"/.test(twice.out), "two parts of one name: refused", twice);
ok(none.code === 0 && none.last === "s: all 2 passed", "a suite without parts: as before", none);

// (stopped: its parts end, and what they started)
const s = start(`await part("a", async () => { const { spawnTracked } = await import(${JSON.stringify(kit)}); const c = spawnTracked("sleep", ["60"]); appendFileSync(NOTES, process.pid + "\\n" + c.pid + "\\n"); await sleep(60_000); });`);
await until(() => notes(s).length === 2, 15_000);
const pids = notes(s).map(Number), ran = pids.length === 2 && pids.every(alive);
s.p.kill("SIGTERM");
const r = await s.over;
ok(ran && r.code === 143 && await until(() => !pids.some(alive), 10_000), "a suite that's stopped: its parts end, and what they started", { pids, ran, code: r.code });
done();
