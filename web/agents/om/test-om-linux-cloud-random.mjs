// ci: web-runner order=617 runner=bun
// My files at /cloud in Claude's and Codex's Linux (linux-cloud.ts), at random: programs and the person change the same
// files at the same time. Every line has a word of its own, and nobody here takes a line away on purpose, so at the end
// each finished one must be in some file, whoever wrote it. Programs add to a file, read it and write it anew, read it and
// write in its middle, write beside and rename over (closed or still open), rename what they made, keep files open; and are
// stopped in the middle of a file. The person changes any file, those beside too, and renames some. Then the same with a fault
// planted in it, which must be found.
//   bun web/agents/om/test-om-linux-cloud-random.mjs           (SEED=300347 SECS=45: from there on, for so long)
import { enc, files, J, M, open, SETTLE, sleep } from "./linux-cloud-rig.mjs";

const bad = (r) => typeof r === "string" && /^E[A-Z]+$/.test(r);
const PAD = "-".repeat(20), PATHS = ["/a.txt", "/d/b.txt", "/n.txt"], LOG = "/log.txt";
const line = (w) => `${w}${PAD}\n`;

/** One turn or two of a few programs and the person; what went wrong in it. */
async function round(seed, plant) {
  const rnd = () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
  const int = (n) => Math.floor(rnd() * n), B = files({ "/a.txt": line("a0_"), "/d/b.txt": line("b0_"), [LOG]: line("l0_") });
  const alive = new Set(["a0_", "b0_", "l0_"]), log = [], wrong = [], held = [];
  if (rnd() < 0.5) for (const m of ["read", "list", "writeIfUnchanged", "create", "rename", "trash"]) { const f = B[m]; B[m] = async (...x) => { await sleep(int(6)); const r = await f(...x); await sleep(int(6)); return r; }; }
  const { c, op, told } = open(B), off = B.onChange(() => c.fresh());
  plant?.(c);
  let n = 0, changed = 0;
  const word = (w) => `${w}${++n}_`, note = (...x) => log.push(x.join(" "));
  const text = async (h) => { let t = ""; for (;;) { const b = await op("read", { h, pos: t.length, max: 60 + int(200) }); if (bad(b)) return null; if (!b) return t; t += b; if (rnd() < 0.1) await sleep(int(4)); } };
  const cat = async (p) => { const x = await op("open", { path: M + p, write: false, trunc: false }); if (bad(x)) return null; const t = await text(x.h); await op("close", { h: x.h }); return t; };
  const write = async (h, t, pos = 0, sync = rnd() < 0.1) => { for (const b = enc.encode(t); pos < b.length;) { const k = 20 + int(200); if (bad(await op("write", { h, pos }, b.slice(pos, pos + k)))) return false; pos += k; if (rnd() < 0.2) await sleep(int(5)); } if (sync) await op("sync", { h }); return true; };
  // (added to at the end, as Linux does: nobody else writes there between the two)
  let turn = Promise.resolve();
  const add = (h, t) => (turn = turn.then(async () => { const s = await op("fstat", { h }); return !bad(s) && !bad(await op("write", { h, pos: s.size }, enc.encode(t))); }));
  // (the person may have changed it before it was replaced, or have changed the file beside that it is now: their lines more)
  const same = (now, had) => { const l = new Set(had.split("\n")), m = now?.split("\n") ?? []; return [...l].every((x) => m.includes(x)) && m.every((x) => l.has(x) || /^P/.test(x)); };
  const files_ = () => B.all().map(([p]) => p);

  /** A program that is stopped in the middle of writing `p`: nothing it writes counts. */
  const half = async (p) => { const old = await cat(p), x = old !== null && (await op("open", { path: M + p, write: true, trunc: rnd() < 0.7 })); if (!x || bad(x)) return null; if (rnd() < 0.7) await write(x.h, old.slice(0, int(old.length)), 0, false); note("half", p); return x.h; };
  const steps = {
    async add(p, w) { const x = await op("open", { path: M + p, write: true, trunc: false }); if (bad(x)) return false; const r = await add(x.h, line(w)); await op("close", { h: x.h }); return r; },
    async anew(p, w) { const old = await cat(p); if (old === null) return false; const x = await op("open", { path: M + p, write: true, trunc: true }); if (bad(x)) return false; const r = await write(x.h, old + line(w)); await op("close", { h: x.h }); return r; },
    // (into the room a line has at its end)
    async inPlace(p, w) { const old = await cat(p), i = old?.indexOf(PAD) ?? -1; if (i < 0) return false; if (rnd() < 0.3) await sleep(int(60)); const x = await op("open", { path: M + p, write: true, trunc: false }); if (bad(x)) return false; const r = !bad(await op("write", { h: x.h, pos: i }, enc.encode(w))); await op("close", { h: x.h }); return r; },
    async over(p, w) {
      const old = await cat(p); if (old === null) return false;
      const x = await op("create", { path: `${M}${p}.tmp` }); if (bad(x)) return false;
      const late = rnd() < 0.3, all = old + line(w);
      let r = await write(x.h, late ? all.slice(0, int(all.length)) : all, 0, !late && rnd() < 0.1);
      if (!late) await op("close", { h: x.h });
      if (rnd() < 0.3) await sleep(int(90));
      // (another program has the old one open, read once this text was made: it keeps that, if the person didn't change it
      //  just then; and what it read says nothing of what this one knew)
      const e = late ? "EAGAIN" : await op("open", { path: M + p, write: false, trunc: false }), v = changed, had = bad(e) ? null : await text(e.h);
      if (bad(await op("rename", { from: `${M}${p}.tmp`, to: M + p }))) r = false;
      else if (had !== null && v === changed) held.push([e.h, had, p]);
      if (late) { r = (await write(x.h, all)) && r; await op("close", { h: x.h }); }
      return r;
    },
    async make(p, w) { const q = `/m${n}.txt`, x = await op("create", { path: M + q }); if (bad(x)) return false; const r = await write(x.h, line(w)); await op("close", { h: x.h }); if (rnd() < 0.5) await sleep(int(90)); const e = await op("open", { path: M + q, write: false, trunc: false }), v = changed, had = bad(e) ? null : await text(e.h); const m = await op("rename", { from: M + q, to: `${M}/r${n}.txt` }); if (!bad(m) && had !== null) { const now = await text(e.h); if (v === changed && !same(now, had)) wrong.push(`renamed while open: read ${J(now)}, had ${J(had)}`); } return r; },
    async create(p, w) { const x = await op("create", { path: `${M}/n.txt` }); if (bad(x)) return false; const r = await write(x.h, line(w)); await op("close", { h: x.h }); return r; },
    async cut(p) { const h = await half(p); if (h === null) return false; if (rnd() < 0.5) await sleep(int(SETTLE * 2)); c.stopping(true); await op("close", { h }); c.stopping(false); return false; },
  };
  const programs = async () => {
    for (let i = 4 + int(6); i > 0; i--) {
      const how = Object.keys(steps)[int(7)], p = how === "add" || how === "inPlace" ? [...PATHS, LOG][int(4)] : PATHS[int(3)], w = word("L");
      const done = await steps[how](p, w);
      note(how, p, w, done ? "" : "(no)");
      if (done) alive.add(w);
      await sleep(int(4) ? int(12) : int(120));
    }
  };
  // (one that has its log open all the time)
  const logger = async () => {
    const x = await op("open", { path: M + LOG, write: true, trunc: false });
    if (bad(x)) return;
    const mine = [];
    for (let i = int(5); i > 0; i--) { const w = word("L"); if (await add(x.h, line(w))) mine.push(w); note("log", w); if (rnd() < 0.4 && !bad(await op("sync", { h: x.h }))) for (const m of mine.splice(0)) alive.add(m); await sleep(int(60)); }
    if (rnd() < 0.7) { await op("close", { h: x.h }); for (const m of mine) alive.add(m); note("log closed"); }
  };
  const person = async () => {
    for (let i = 2 + int(6); i > 0; i--) {
      await sleep(int(90));
      const p = rnd() < 0.8 ? [...PATHS, LOG][int(4)] : files_()[int(files_().length)], was = B.now(p), w = word("P");
      if (was === null && rnd() < 0.5) continue;
      changed++;
      if (was !== null && rnd() < 0.1) { B.theirMove(p, `/moved${n}.txt`); note("person renamed", p); continue; }
      B.theirs(p, was === null ? line(w) : rnd() < 0.5 ? was + line(w) : line(w) + was);
      alive.add(w);
      note("person", p, w);
    }
  };
  await Promise.all([programs(), logger(), person()]);
  for (const [h, had, p] of held) { const now = await text(h); if (!same(now, had)) wrong.push(`${p} replaced while open: read ${J(now)}, had ${J(had)}`); }
  if (rnd() < 0.3) await c.flush();
  const stop = rnd() < 0.5;
  if (stop) { await half(PATHS[int(3)]); await sleep(int(SETTLE * 1.5)); }
  await c.end(stop);
  off();
  const all = B.all(), lost = [...alive].filter((t) => !all.some(([, x]) => x.includes(t))), beside = all.filter(([p]) => /from Linux/.test(p)).length;
  if (lost.length) wrong.push(`lost: ${lost.join()}`);
  if (beside && !told.length) wrong.push("kept beside, and nobody told");
  return { wrong: wrong.length ? `${wrong.join("; ")}\n  ${log.join("\n  ")}\n  ${told.join("\n  ")}\n  ${J(all).slice(0, 1500)}` : "", lines: alive.size, beside, person: lost.some((t) => /^P/.test(t)) };
}
/** Rounds from `seed` on, some at a time; `until`: the first that is wrong is enough. */
async function rounds(seed, many, plant, until = false) {
  const sum = { rounds: 0, lines: 0, beside: 0, wrong: [], person: 0 };
  let next = seed;
  await Promise.all(Array.from({ length: 24 }, async () => {
    while (many(sum) && !(until && sum.wrong.length)) {
      const s = next; next += 1009;
      const r = await round(s, plant).catch((e) => ({ wrong: `threw ${e?.stack ?? e}`, lines: 0, beside: 0 }));
      sum.rounds++; sum.lines += r.lines; sum.beside += r.beside; if (r.person) sum.person++;
      if (r.wrong) sum.wrong.push(`seed ${s}: ${r.wrong}`);
    }
  }));
  return sum;
}

if (process.env.SECS) {
  const end = Date.now() + 1000 * Number(process.env.SECS), r = await rounds(Number(process.env.SEED ?? 1), () => Date.now() < end);
  for (const w of r.wrong.slice(0, Number(process.env.SHOW ?? 3))) console.log("WRONG " + w);
  console.log(J({ ...r, wrong: r.wrong.length }));
  process.exit(r.wrong.length ? 1 : 0);
}
let fails = 0;
const ok = (c, what, detail) => { if (!c) fails++; console.log(`${c ? "ok  " : "FAIL"} ${what}${c || detail === undefined ? "" : "  " + detail}`); };
for (const seed of [300347, 202925, 7]) {
  const r = await rounds(seed, (s) => s.rounds < 200);
  ok(!r.wrong.length && r.beside > 20, `from seed ${seed}: ${r.rounds} rounds, ${r.lines} lines, ${r.beside} files beside: nothing lost`, r.wrong[0]?.slice(0, 4000));
}
// ---- each with one part of linux-cloud.ts taken out
const PLANTS = {
  "what is written over isn't looked at": (c) => { c.overwritten = () => {}; },
  "a complete text isn't kept while the next one is written": (c) => { c.begin = () => {}; },
  "what was written on isn't taken along beside": (c) => { const f = c.goOn; c.goOn = function (p, to, ...x) { if (to !== p) this.cut(p); return f.call(this, p, to, ...x); }; },
  "an fsync goes by the name the file had": (c) => { c.sync = function (h) { const p = h.path; return this.inLine(async () => { if (h.write && !h.gone) await this.save1(p, true); }); }; },
  "a replaced file's bytes aren't kept for who has it open": (c) => { const f = c.cut; c.cut = function (p) { return f.call(this, p, enc.encode("")); }; },
  "a stopped program's half text is the file": (c) => { c.asItWas = function (p) { this.kept.get(p).half = false; }; },
  "what another program read later counts for an earlier text": (c) => { const f = c.known; c.known = function (p) { return f.call(this, p); }; },
  "what went beside counts as the version that is there": (c) => { const f = c.know; c.know = function (p, sha) { if (this.asides.get(p)?.sha === sha) this.seen.delete(p); else f.call(this, p, sha); }; },
};
for (const [what, plant] of Object.entries(PLANTS)) {
  const r = await rounds(300347, (s) => s.rounds < 6000, plant, true);
  ok(r.wrong.length > 0, `planted: ${what}: found (${r.rounds} rounds)`);
}
console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);
