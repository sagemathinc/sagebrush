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
import { cases, KINDS, round } from "./marks-model.mjs";

const source = buildEntry("test-cloud-volume-entry.ts");
const shaOf = (b) => createHash("sha256").update(b).digest("hex");
const load = async (code) => ({ ...(await import("data:text/javascript," + encodeURIComponent(code))), shaOf });
const names = "VolumeSync CloudError CoreError mockCore myFilesFiles volumeFetch tokenOf mergeBoth".split(" ");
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
  // (the rarest of them comes about eight times in a thousand rounds)
  const never = ROUNDS < 400 ? [] : KINDS.filter((k) => !count[k] && (ROUNDS >= 2000 || k !== "in Trash again"));
  if (never.length) { console.log(`FAIL no round came to: ${never.join("; ")}`); process.exit(1); }
  console.log(`ok ${ROUNDS} rounds`);
  if (process.env.SEED) process.exit(0);
}
// (each fault, and a seed near which it is found: the cases, then rounds from there on until it is. Two versions stay apart in
//  these rounds: the seeds are from before the sync put any together)
const PLANTS = [
  ["a page lets go of contents before a sync of its own", "|| !this.rested", "", 1],
  ["…or after one that was cut short", "this.rested = false;\n    try {", "try {", 1],
  ["…or whose record the store refused", "if (refused)\n        throw refused.error;\n      await this.record.kept();\n      if (s.state === \"idle\")\n        this.rested = true;", "if (s.state === \"idle\")\n        this.rested = true;\n      if (refused)\n        throw refused.error;", 1],
  ["…or of one a commit without an answer was to delete", "!unanswered.has(p) && ", "", 1],
  ["a cleared list's record keeps the sum of all its marks", "marks.filter((m) => m.trashed || m.path !== m.mark.at)", "marks", 1],
  ["a path whose entry this sync moved counts as a loss", "this.moved(m.at, tokenOf(m), null, true);", "void 0;", 1],
  ["…or its name here for the volume's own", "tokenOf(m), null, true)", "tokenOf(m), null)", 1],
  ["…or that the volume has it is forgotten", "files[at] = was;", "void 0;", 233462771],
  ["…or is, once the record is kept again", "if (!m.sent || m.was === null || b.files[at] !== m.was)", "", 366013102],
  ["what a file's contents fetched since are isn't known for the volume's", "states.includes(t) && !states.includes(sha) ? [...states, sha] : states", "states", 1],
  ["the marks aren't compared with the record's sum", 'sumOf(tokens.values()) === (base?.cloud ?? "")', "true", 1],
  ["a sync that begins again knows nothing of what it listed", "this.moved(p, now, sha);", "", 1],
  ["one put back from Trash is still taken for the volume's", "|| !!drop && !(m.at in agreed) && !drop.has(m.at)", "", 586178819],
  ["what is missing where the list and the record don't belong together is taken for deleted", "if (agree || !headSnap)", "if (true)", 1],
  ["…or is left missing", "!redo.has(p) && !missed.has(p) && ", "!redo.has(p) && ", 1],
  ["what was fetched here is the account's only at the path it was listed at", "took.has(identOf(e))", "changes.some((c) => c.was.id === identOf(e) && at(c.was.path) === e.path)", 1],
  ["a copy with marks and no record can't be let go of", "if (p in (base?.owed", "if (p in (base.owed", 1],
  ["the marks aren't changed once a commit is made", "marks.length || by.size ? await this.stamp(sent) : []", "[]", 1],
  ["…or once one is found to have landed", "await this.stamp(landed.sent, were, marked.agree ? undefined : landed.since)", "[]", 1],
  ["…or are changed again by a commit already told", " && was.mark.v !== sent.snapshot", "", 1],
  ["a mark goes on standing for what the volume has changed", "await this.outdated(marks.some(({ mark: m }) => !m.out && !(m.at in agreed)) ? null : marks, agreed, undefined, new Set(drop));", "", 1],
  // (either of the two is enough by itself)
  ["…or for one it took away, moved here since the sync looked", "marks.some(({ mark: m }) => !m.out && !(m.at in agreed)) ? null : marks, agreed, undefined, new Set(drop)", "marks, agreed", 1],
  ["…or for what was deleted here as the volume let go of it", "if (back.size)", "if (false)", 1],
  ["…or for one whose contents came in just then", "m.sha !== undefined && !m.out && tokenOf(m) === local.get(path)", "false", 1],
  ["…and were written since", "(away || of) && agreed", "away && agreed", 1],
  ["…or takes marks later than it for outdated", "marked.agree ? undefined : landed.since", "undefined", 1],
  ["a commit found landed is taken for sure though the marks aren't", "marked.agree ? undefined : UNSURE", "undefined", 498265265],
  ["a move and what becomes of its source are sent apart", "c.from === undefined || c.of !== undefined ? undefined :", "true ? undefined :", 1],
  ["…or the move alone, its old path gone since the sync looked", "|| await this.files.sha(from) !== null)", "|| true)", 1],
  ["a move takes what is at the old path by now", "...there ? {} : { of: v }", "...{}", 1],
  ["a file that isn't here is to be put together with the volume's, line by line", "if (isToken(now))", "if (false)", 1],
  ["one held back for its name is taken off its old path", "pushed[c.path] === agreed[c.from] ?", "false ?", 1],
  ["what is at the old name of a move that waits is sent", "staying.add(p);", "", 1],
  ["contents are let go of before the record says so", "this.saveBase({ ...base, files: next }, () => {});\n    await this.record.kept();\n    const gone", "const gone", 1],
  ["…or is kept", "await this.record.kept();\n    const gone", "const gone", 1],
  ["a file put back from Trash, its removal not answered, goes on standing for its old path", "!since?.has(was.mark.v)", "!since", 1],
  ["one put back, its removal not found among the last commits, is taken off the list", "c.files[p] === null)", "false)", 1],
  ["files are let go of though the record couldn't be kept a moment ago", "this.rested = false;\n    this.from", "this.from", 1],
];
const span = Number(process.env.SPAN ?? 3000);
let missed = 0;
for (const [what, find, put, seed] of PLANTS) {
  if (process.env.ONLY && !what.includes(process.env.ONLY)) continue;
  if (source.split(find).length !== 2) { console.log(`FAIL not one place to plant: ${what}`); missed++; continue; }
  const M = await load(source.replace(find, () => put)), bad = (await cases(M)) ?? (await run({ ...M, apart: true }, Number(process.env.SEED ?? seed), span, {}));
  console.log(bad ? `ok ${what}: found at seed ${bad.seed}: ${bad.what.split("\n")[0].slice(0, 160)}` : `FAIL not found: ${what}`);
  if (!bad) missed++;
}
process.exit(missed ? 1 : 0);
