// The host's copy of a program's own record gets only what is new (agents/record-add.ts): what's written is what was added, the
// copy is the record all the same, another record is copied whole, and an adding cut short counts for nothing.
//   bun host/test/test-record-add.mjs
// ci: checks.1 order=66 runner=bun
import "../../web/own-home.mjs";
import { spawnSync } from "node:child_process";
import { appendFileSync, closeSync, existsSync, fstatSync, linkSync, mkdirSync, openSync, readFileSync, readdirSync, statSync, truncateSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { addTo, settled } from "../src/agents/record-add.ts";
import { recordCopy } from "../src/agents/record-packed.ts";
import { copyRecord, keepRecord } from "../src/agents/turn.ts";
import { findTranscript, placeTranscript } from "../src/agents/claude.ts";
import { check, tempHome } from "./kit.mjs";

const { ok, done, part } = check("record-add");
const d = join(tempHome(), "r"); mkdirSync(d);
const at = (n) => join(d, n), line = (i, n = 200) => `${JSON.stringify({ i, text: "x".repeat(n) })}\n`, lines = (from, to, n) => Array.from({ length: to - from }, (_, k) => line(from + k, n)).join("");
const same = (a, b) => readFileSync(a).equals(readFileSync(b)), time = (f) => Math.round(statSync(f).mtimeMs), old = (f, s) => utimesSync(f, s, s);

await part("what is new", () => {
  const a = at("a.jsonl"), b = at("b.jsonl"); writeFileSync(a, lines(0, 40_000)); old(a, 1.7e9);
  keepRecord(a, b, 0o600);
  ok(same(a, b) && time(b) === 1.7e12 && (process.platform === "win32" || (statSync(b).mode & 0o777) === 0o600), "the first time: whole, as old as the record, the host's alone");
  const ino = statSync(b).ino, size = statSync(a).size;
  appendFileSync(a, lines(40_000, 40_010)); old(a, 1.7e9 + 60);
  const wrote = () => (existsSync("/proc/self/io") ? Number(/wchar: (\d+)/.exec(readFileSync("/proc/self/io", "utf8"))[1]) : 0), w0 = wrote();
  keepRecord(a, b, 0o600); const w = wrote() - w0;
  ok(same(a, b) && statSync(b).ino === ino && time(b) === 1.7e12 + 60_000 && w < 10_000 && !existsSync(`${b}.adding`), "then what's new is added to it: a few kilobytes written, not all of it", [w, size]);
  const w1 = wrote(); keepRecord(a, b, 0o600); ok(same(a, b) && wrote() - w1 < 1000, "nothing new: nothing written");
  appendFileSync(a, '{"i":40010,"text":"not at its en'); keepRecord(a, b, 0o600); appendFileSync(a, 'd"}\n'); keepRecord(a, b, 0o600); ok(same(a, b) && statSync(b).ino === ino, "a line that wasn't at its end: the rest of it the next time");
});
await part("another record", () => {
  const a = at("c.jsonl"), b = at("d.jsonl"), put = () => { writeFileSync(a, lines(0, 3000)); keepRecord(a, b, 0o600); appendFileSync(a, lines(3000, 3010)); };
  put(); { const t = readFileSync(b); t[300_000] ^= 1; writeFileSync(at("e.jsonl"), t); const e = at("e.jsonl"); ok(!addTo(a, e) && readFileSync(e).equals(t) && !existsSync(`${e}.adding`), "one byte in its middle is another: nothing is added to it"); keepRecord(a, e, 0o600); ok(same(a, e), "…and it's copied whole"); }
  put(); writeFileSync(a, lines(5, 5000)); keepRecord(a, b, 0o600); ok(same(a, b), "the record was written anew: whole");
  put(); keepRecord(a, b, 0o600); writeFileSync(a, lines(0, 100)); keepRecord(a, b, 0o600); ok(same(a, b), "it's shorter than the copy: whole");
  writeFileSync(at("empty"), ""); keepRecord(a, at("empty"), 0o600); ok(same(a, at("empty")), "an empty copy: whole");
  linkSync(a, at("link")); ok(!addTo(a, at("link")) && !addTo(at("link"), b.replace("d.", "none.")), "the record's own second name, and none there: nothing is added");
});
await part("cut short", async () => {
  const a = at("f.jsonl"), b = at("g.jsonl"); writeFileSync(a, lines(0, 3000)); old(a, 1.7e9); keepRecord(a, b, 0o600); const was = readFileSync(b);
  // (as a host that was killed leaves it: some of it added, and its note)
  const cut = (note) => { appendFileSync(b, lines(3000, 3005).slice(0, 700)); writeFileSync(`${b}.adding`, note ?? JSON.stringify({ size: was.length, mtime: 1.7e12 })); };
  cut(); ok(recordCopy(b) === b && readFileSync(b).equals(was) && time(b) === 1.7e12 && !existsSync(`${b}.adding`), "who asks for the copy gets it as it was before, and as old");
  cut(); appendFileSync(a, lines(3000, 3010)); keepRecord(a, b, 0o600); ok(same(a, b) && !existsSync(`${b}.adding`), "…and the next turn adds all of it");
  writeFileSync(b, was); writeFileSync(`${b}.adding`, '{"size":12'); ok(settled(b) && readFileSync(b).equals(was), "a note that isn't whole: nothing was added yet");
  writeFileSync(b, was); writeFileSync(`${b}.adding`, JSON.stringify({ size: was.length + 5, mtime: 1 })); ok(!settled(b) && recordCopy(b) === null, "a copy shorter than its note says: it isn't used"); keepRecord(a, b, 0o600); ok(same(a, b) && existsSync(`${b}.adding`) === false && recordCopy(b) === b, "…and the next turn copies it whole, and that one is");
  // (a program really killed while it adds: at each thing it does to a file, in turn, a write half done. So the middle is met on a
  //  fast machine and on a slow one. The copy is always the record's beginning, at the end of a line)
  const big = at("h.jsonl"), copy = at("i.jsonl"), url = (x) => JSON.stringify(new URL(x, import.meta.url).href); writeFileSync(big, lines(0, 400)); keepRecord(big, copy, 0o600);
  writeFileSync(at("k.mjs"), `import { mock } from "bun:test"; import * as fs from "node:fs"; const real = { ...fs }, nth = Number(process.argv[2]); let n = 0, on = false;
    const die = () => { process.kill(process.pid, "SIGKILL"); for (;;); };
    const step = (name) => (...a) => { if (on && ++n === nth) { if (name === "writeSync" && typeof a[1] !== "string") real.writeSync(a[0], a[1], a[2], a[3] >> 1, a[4]); die(); } return real[name](...a); };
    mock.module("node:fs", () => ({ ...real, ...Object.fromEntries(["openSync", "writeSync", "fsyncSync", "fdatasyncSync", "utimesSync", "rmSync"].map((x) => [x, step(x)])) }));
    const { keepRecord } = await import(${url("../src/agents/turn.ts")}); on = true; keepRecord(${JSON.stringify(big)}, ${JSON.stringify(copy)}, 0o600);`);
  let mid = 0, part = 0, k = 1, last = 400, whole = false;
  for (; k < 60 && !whole; k++) {
    const had = statSync(copy).size; if (had === statSync(big).size) { appendFileSync(big, lines(last, last + 40_000, 60)); last += 40_000; }
    const r = spawnSync(process.execPath, [at("k.mjs"), String(k)], { encoding: "utf8", timeout: 30_000 }); whole = r.status === 0;
    if (!whole && r.signal !== "SIGKILL") { ok(false, "killed while it adds", [k, r.status, r.signal, r.stderr.slice(0, 400)]); return; }
    if (existsSync(`${copy}.adding`)) { mid++; if (statSync(copy).size > had) part++; }
    const f = recordCopy(copy), n = statSync(f).size;
    if (!(n === had || n === statSync(big).size) || (whole && n === had) || !readFileSync(big).subarray(0, n).equals(readFileSync(f))) { ok(false, "killed while it adds", [k, had, n]); return; }
  }
  ok(whole && mid > part && part > 1, `killed at each of the ${k - 2} things it does to a file, ${mid} times while it adds, ${part} with some of it written: the copy is as it was before, or whole`, [k, mid, part, whole]);
});
await part("a sign-in's folder", () => {
  // (a chat's transcript put there, and then more of it; the person goes on with it in a terminal; the host looks again)
  const conf = at("conf"), cwd = at("work"), id = "11111111-2222-3333-4444-555555555555", kept = at("kept.jsonl"); mkdirSync(cwd); writeFileSync(kept, lines(0, 1000)); old(kept, 1.7e9); placeTranscript(kept, cwd, id, conf);
  const f = findTranscript(id, conf, cwd), ino = statSync(f).ino, held = openSync(f, "r"); appendFileSync(kept, lines(1000, 1100)); old(kept, 1.7e9 + 60); const before = readFileSync(f).length; placeTranscript(kept, cwd, id, conf);
  ok(same(kept, f) && statSync(f).ino !== ino && fstatSync(held).size === before && !readdirSync(join(f, "..")).some((n) => n.endsWith(".adding")), "more of it comes there whole, under its name at once: the file there was isn't written in, and no note lies there"); closeSync(held);
  // (a note of another program's, or of whatever host: nothing there is ever cut back)
  writeFileSync(`${f}.adding`, JSON.stringify({ size: before, mtime: 1.7e12 })); appendFileSync(f, '{"own":"typed in a terminal"}\n'); const g = findTranscript(id, conf, cwd);
  ok(g === f && readFileSync(g, "utf8").endsWith('{"own":"typed in a terminal"}\n'), "what the person wrote there stays, whatever lies beside it");
});
await part("a disk that refuses to set a file's time", () => {
  const a = at("p.jsonl"), b = at("q.jsonl"), url = (x) => JSON.stringify(new URL(x, import.meta.url).href); writeFileSync(a, lines(0, 100)); keepRecord(a, b, 0o600); appendFileSync(a, lines(100, 110));
  writeFileSync(at("t.mjs"), `import { mock } from "bun:test"; import * as fs from "node:fs"; const real = { ...fs }; mock.module("node:fs", () => ({ ...real, utimesSync: () => { throw Object.assign(new Error("EPERM"), { code: "EPERM" }); } }));
    const { keepRecord } = await import(${url("../src/agents/turn.ts")}), { recordCopy } = await import(${url("../src/agents/record-packed.ts")}), [a, b] = ${JSON.stringify([a, b])}, is = () => recordCopy(b) === b && real.readFileSync(a).equals(real.readFileSync(b)) && !real.existsSync(b + ".adding");
    keepRecord(a, b, 0o600); const one = is(), n = real.statSync(b).size; real.appendFileSync(b, "half"); real.writeFileSync(b + ".adding", JSON.stringify({ size: n, mtime: 1 })); console.log(JSON.stringify([one, is()]));`);
  const r = spawnSync(process.execPath, [at("t.mjs")], { encoding: "utf8" }); ok(r.stdout.trim() === "[true,true]", "what's new is added all the same, and one cut short is taken back", [r.stdout, r.stderr.slice(0, 400)]);
});
done();
