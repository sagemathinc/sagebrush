// ci: web-sync.10 order=48
// Files listed in a browser without their contents: random runs of two browsers, and single cases (marks-model.mjs says what
// they do and what must hold), in memory, the same every time for a seed. The real workspace in Chromium:
// test-cloud-marks-page.mjs.
//
//   node web/cloud/sync/test-cloud-marks.mjs [--plant]     (then, or with --plant only: each fault planted in the code must
//                                                           be found)
//   SEED=<n> ROUNDS=1 LOG=1 node web/cloud/sync/test-cloud-marks.mjs
import { createHash } from "node:crypto";
import { buildEntry } from "./test-harness.mjs";
import { cases, round } from "./marks-model.mjs";

const source = buildEntry("test-cloud-volume-entry.ts");
const shaOf = (b) => createHash("sha256").update(b).digest("hex");
const load = async (code) => ({ ...(await import("data:text/javascript," + encodeURIComponent(code))), shaOf });
const names = "VolumeSync CloudError CoreError mockCore myFilesFiles volumeFetch tokenOf".split(" ");
const ROUNDS = Number(process.env.ROUNDS ?? 400), first = Number(process.env.SEED ?? Date.now() % 1e9);
const run = async (M, seed, rounds, count) => {
  for (const n of names) if (!M[n]) throw new Error("no " + n);
  for (let i = 0; i < rounds; i++) {
    const r = await Promise.race([round(M, seed + i, count).catch((e) => ({ what: e.stack, seed: seed + i, log: [] })), new Promise((ok) => setTimeout(() => ok({ what: "it never ends", seed: seed + i, log: [] }), 20000).unref())]);
    if (r) return { ...r, rounds: i + 1 };
  }
  return null;
};
if (!process.argv.includes("--plant")) {
  const count = {}, M = await load(source), bad = (await cases(M)) ?? (await run(M, first, ROUNDS, count));
  console.log(`seeds from ${first}: ${JSON.stringify(count)}`);
  if (bad) {
    console.log(`FAIL seed ${bad.seed} (round ${bad.rounds}): ${bad.what}\n${JSON.stringify(bad.settings)}`);
    if (process.env.LOG) console.log(bad.log.join("\n"));
    process.exit(1);
  }
  console.log(`ok ${ROUNDS} rounds`);
  if (process.env.SEED) process.exit(0);
}
// (each fault, and a seed near which it is found: the cases, then rounds from there on until it is)
const PLANTS = [
  ["the marks aren't compared with the record's sum", 'agree: sumOf(tokens) === (base?.cloud ?? "")', "agree: true", 1],
  ["the marks aren't changed once a commit is made", "if (marks.length || by.size)", "if (false)", 1],
  ["…or once one is found to have landed", "await this.stamp(landed.sent, were);", "", 1],
  ["…or are changed again by a commit already told", " && was.mark.v !== sent.snapshot", "", 1],
  ["a mark goes on standing for what the volume has changed", "await this.outdated(drop.length ? null : marks, agreed);", "", 1],
  ["…or for what was deleted here as the volume let go of it", "if (back.size)", "if (false)", 1],
  ["a commit found landed is taken for sure though the marks aren't", "marked.agree ? undefined : UNSURE", "undefined", 3173],
  ["a move and what becomes of its source are sent apart", "c.from === undefined || c.of !== undefined ? undefined :", "true ? undefined :", 1],
  ["a move takes what is at the old path by now", "...there ? {} : { of: v }", "...{}", 1],
  ["contents are let go of before the record says so", "this.saveBase({ ...base, files: next }, () => {});\n    const gone", "const gone", 1],
  ["…with the journal still knowing them", "this.journal.leave(base, sure.map(([p]) => p));", "", 1],
  ["a sync goes on while contents are let go of", "await this.letting?.catch(() => {});", "", 1],
  ["…or they are while a sync runs", "while (this.running ?? this.letting)\n      await (this.running ?? this.letting).catch(() => {});\n    const now", "const now", 1],
  ["what was deleted from Trash too isn't told to the sync", "if (m.mark.vid === o.scope && !there.has(m.id))", "if (false)", 1],
  // (where not all is listed)
  ["a new file isn't looked up in the volume", "const f = sha === null ? null : await meets(p);", "const f = null;", 1],
  ["…nor where a folder has just room again", " || of(wasOver, f) ?", " ?", 60000000],
  ["…or is taken to meet what was deleted here", "if (f in agreed)\n          continue;", "", 1],
  ["a full folder is given one more for a copy", "if (f !== p && await packed(as(f)))", "if (false)", 1],
  ["a copy's name that is taken is tried for ever", "if (await this.files.sha(p) !== sha)\n          break;", "break;", 1],
  ["what is at the old name of a move that waits is sent", "staying.add(p);", "", 1],
  ["a file not listed for want of room isn't said", 'isOver(how === "all" ? EVERY : dirOf(p));', "", 1],
  ["two that stand for one file are not told apart", "if (was)\n              await this.outdated(", "if (false)\n              await this.outdated(", 1],
  ["what was moved or deleted here is told anew by a list read whole", "diff = diff.filter((d) => !still.has(d.path));", ";", 1],
  ["a file made here as another was to be listed isn't seen", "if (now === null)\n                await again();\n              continue;", "continue;", 1],
];
const span = Number(process.env.SPAN ?? 3000);
let missed = 0;
for (const [what, find, put, seed] of PLANTS) {
  if (process.env.ONLY && !what.includes(process.env.ONLY)) continue;
  if (source.split(find).length !== 2) { console.log(`FAIL not one place to plant: ${what}`); missed++; continue; }
  const M = await load(source.replace(find, () => put)), bad = (await cases(M)) ?? (await run(M, Number(process.env.SEED ?? seed), span, {}));
  console.log(bad ? `ok ${what}: found at seed ${bad.seed}: ${bad.what.split("\n")[0].slice(0, 160)}` : `FAIL not found: ${what}`);
  if (!bad) missed++;
}
process.exit(missed ? 1 : 0);
