// ci: web-sync.15 order=248
// Files listed in a browser without their contents: random runs of two browsers, and single cases (marks-model.mjs says what
// they do and what must hold), in memory, the same every time for a seed. The real workspace in Chromium:
// test-cloud-marks-page.mjs.
//
//   node web/cloud/sync/test-cloud-marks.mjs [--plant]     (then, or with --plant only: each fault planted in the code must
//                                                           be found)
//   SEED=<n> ROUNDS=1 LOG=1 node web/cloud/sync/test-cloud-marks.mjs
//
// Each run starts from the same seed, which it prints. To look where nobody has: SEED=$(date +%s), after each change of the
// sync (cloud-volume.ts, my-files*). What is found there becomes a row of its own here.
import { createHash } from "node:crypto";
import { buildEntry } from "./test-harness.mjs";
import { cases, KINDS, moments, round } from "./marks-model.mjs";

const source = buildEntry("test-cloud-volume-entry.ts");
const shaOf = (b) => createHash("sha256").update(b).digest("hex");
const load = async (code) => ({ ...(await import("data:text/javascript," + encodeURIComponent(code))), shaOf });
const names = "VolumeSync CloudError CoreError mockCore myFilesFiles volumeFetch tokenOf mergeBoth".split(" ");
const ROUNDS = Number(process.env.ROUNDS ?? 400), first = Number(process.env.SEED ?? 1);
/** rounds in which a file is moved to a name it had, just as another comes there */
const MOVED = [438540085, 1612003390];
/** …and one in which a file is moved away as it is listed, and its old name is let go of, then asked for */
const AWAY = 314102156;
/** …and a round that is run every time */
const LATE = 495287770;
/** …and two more of those */
const BETWEEN = 502349735;
const TAKEN = 502400576;
/** …and one in which a file is fetched just as a sync takes it off, which is cut off then, and is put back elsewhere */
const OFF = 930002369;
// (a file d there, and here a folder d with a file put back in it that waits to be sent: neither stops the other files)
const STUCK = 950000060;
// (a conflict copy renamed to the file's own name, deleted, and put back as a sync runs that brings another there)
const PUT_BACK = 855573965;
/** …and of the rounds with little else than that (`BACK` of them are run, from there on) */
const BACK = Number(process.env.BACK ?? 100), BACKS = [70, 4000383, 8000041, 8000335, 11000117, 12000258, 23001030, 24000372, 30000609, 30000648, 54000572, 91004847, 92002223, 94000977, 312000509, 857188693, 120040913, 830016130];
const run = async (M, seed, rounds, count, back) => {
  for (const n of names) if (!M[n]) throw new Error("no " + n);
  for (let i = 0; i < rounds; i++) {
    const r = await Promise.race([round(M, seed + i, count, undefined, back).catch((e) => ({ what: e.stack, seed: seed + i, log: [] })), new Promise((ok) => setTimeout(() => ok({ what: "it never ends", seed: seed + i, log: [] }), 20000).unref())]);
    if (r) return { ...r, rounds: i + 1 };
  }
  return null;
};
const backs = async (M) => { for (const s of BACKS) { const r = await run(M, s, 1, {}, true); if (r) return r; } return run(M, first, BACK, {}, true); };
if (!process.argv.includes("--plant")) {
  const count = {}, M = await load(source), bad = (await cases(M)) ?? (await moments(M, Number(process.env.EVERY ?? 3), { seed: first })) ?? (await run(M, MOVED[0], 1, {})) ?? (await run(M, MOVED[1], 1, {})) ?? (await run(M, AWAY, 1, {})) ?? (await run(M, LATE, 1, {})) ?? (await run(M, BETWEEN, 1, {})) ?? (await run(M, TAKEN, 1, {})) ?? (await run(M, OFF, 1, {})) ?? (await run(M, STUCK, 1, {})) ?? (await run(M, PUT_BACK, 1, {})) ?? (await backs(M)) ?? (await run(M, first, ROUNDS, count));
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
// (each fault, and a seed near which it is found: the cases, then rounds from there on until it is (true: those with many moves;
//  "together": of those, as they are, with two versions put together), or the stories so called first. Two versions stay apart in
//  these rounds: the seeds are from before the sync put any together)
const PLANTS = [
  ["one file's own error stops the sync", "if (this.leaveOut(e))", "if (false)", 1],
  ["…or it is left out again and again without a pause", "this.trouble].filter(([, t]) => t.at > performance.now())", "this.trouble].filter(() => false)", 1],
  ["…or many files are, one after another", "if (++this.met > FEW)", "if (false)", 1],
  ["…or the old name of one moved goes, though the new one isn't sent", "if (p in agreed && !backNow.has(p) && (instead.size || mayBe(p, still, outNow)))", "if (false)", 1],
  ["…or one that went to such a name, and waits with it, goes", "instead.size || mayBe(p, still, outNow)", "mayBe(p, still, outNow)", 1],
  ["…or is written over there by another file at it", "if (await swaps(p, is, bytes))", "if (false)", 1],
  ["…or goes here, though the new one hasn't come", 'kind !== "removed" || ours.has(p) || !coming.size || !((p in agreed) || local.has(p))', "true", 1],
  ["…or only one of an unfinished pull goes", "!((p in agreed) || local.has(p))", "!(p in agreed)", 1],
  ["…or what the volume has of it by now is forgotten", 'later(p, kind === "removed" ? GOES : LATER);', "ours.delete(p);", 1],
  ["…or another file at its old name is written over the only one here", "!isToken(now) && await onlyHere(p, bytes)", "false", 1],
  ["…or is where it comes before one that can't be read", "!late.has(p) && local.has(p) && !isToken", "false && local.has(p) && !isToken", 1],
  ["one whose contents can't be read as the files are listed stops the sync", "bad.set(rel, x);", "throw x;", 1],
  ["…or the version two changes are put together from does", "await bothOf(p, now, bytes, sha).catch(its(p))", "await bothOf(p, now, bytes, sha)", 1],
  ["…or one that isn't here is asked about again", "if (leftOut.has(p) || local.has(p) ||", "if (local.has(p) ||", 1],
  ["…or what is at the old name of one that is sent under a new one", "from !== undefined && of === undefined && leftOut.has(from)", "false", 1],
  ["…or one that made way for it is taken for deleted here", "...this.leftOut, ...Object.keys(base.unread ?? {}).filter((p) => isLater(base.unread[p]))", "...this.leftOut", 1],
  ["…or its mark isn't said any more", "this.unmarked.has(p)", "true", 1],
  ["an older version put back there is deleted for the newer one that was deleted here", "ours.get(p) === null && journal.brought(p, sha)", "false", 1],
  ["a page lets go of contents before a sync of its own", "|| !this.rested", "", 1],
  ["…or after one that was cut short", "this.rested = false;\n    try {", "try {", 1],
  ["…or whose record the store refused", "if (refused)\n        throw refused.error;\n      await this.record.kept();\n      if (s.state === \"idle\")\n        this.rested = true;", "if (s.state === \"idle\")\n        this.rested = true;\n      if (refused)\n        throw refused.error;", 1],
  ["…or of one a commit without an answer was to delete", "!unanswered.has(p) && ", "", 1],
  ["a cleared list's record keeps the sum of all its marks", "marks.filter((m) => m.trashed || m.path !== m.mark.at)", "marks", 1],
  ["a path whose entry this sync moved counts as a loss", "await this.journal.moving(left.filter((m) => agreed[m.at] === tokenOf(m)).map((m) => [m.at, tokenOf(m), null, true]));", "", 1],
  ["…or its name here for the volume's own", "tokenOf(m), null, true]", "tokenOf(m), null]", 1],
  ["…or that the volume has it is forgotten", "files[at] = was;", "void 0;", 501006038],
  ["what a file's contents fetched since are isn't known for the volume's", "states.includes(t) && !states.includes(sha) ? [...states, sha] : states", "states", 1],
  ["the marks aren't compared with the record's sum", 'sumOf(tokens.values()) === (base?.cloud ?? "")', "true", 1],
  ["a sync that begins again knows nothing of what it listed", "await journal.moving([[p, now, sha]]);", "", 1],
  ["…or of what it listed many at a time", "await journal.moving(some.map(({ path, mark }) => [path, null, tokenOf(mark)]));", "", 1],
  ["what is missing where the list and the record don't belong together is taken for deleted", "if (agree || !headSnap)", "if (true)", 1],
  ["…or is left missing", "!redo.has(p) && !missed.has(p) && ", "!redo.has(p) && ", 1],
  ["what was fetched here is the account's only at the path it was listed at", "took.get(identOf(e))", "(changes.some((c) => c.was.id === identOf(e) && at(c.was.path) === e.path) ? took.get(identOf(e)) : undefined)", 1],
  ["a copy with marks and no record can't be let go of", "if (p in (base?.owed", "if (p in (base.owed", 1],
  ["the marks aren't changed once a commit is made", "marks.length || by.size ? await this.stamp(sent) : []", "[]", 1],
  ["…or once one is found to have landed", "await this.stamp(landed.sent, were, marked.agree ? undefined : landed.since)", "[]", 1],
  ["…or are changed again by a commit already told", " && was.mark.v !== sent.snapshot", "", 1],
  ["a mark goes on standing for what the volume has changed", "await this.outdated(marks.some(({ mark: m }) => !m.out && !(m.at in agreed)) ? null : marks, agreed, undefined, new Set(drop));", "", 1],
  // (either of the two is enough by itself)
  ["…or for one it took away, moved here since the sync looked", "marks.some(({ mark: m }) => !m.out && !(m.at in agreed)) ? null : marks, agreed, undefined, new Set(drop)", "marks, agreed", 1],
  ["…or for what was deleted here as the volume let go of it", "if (back.size)", "if (false)", 1],
  ["…or for one whose contents came in just then", "m.sha !== undefined && !m.out && tokenOf(m) === local.get(path)", "false", 1],
  ["one deleted from Trash too goes on standing for a file listed again since", "by.get(m.mark.at)?.trashed === false)", "false)", 32100557],
  ["a commit found landed takes marks later than it for outdated", "marked.agree ? undefined : landed.since", "undefined", 1],
  ["a commit found landed is taken for sure though the marks aren't", "marked.agree ? undefined : UNSURE", "undefined", 1499],
  // (a move sent without its old path is no fault any more: the journal says that it was sent, and the next push takes that)
  ["a move takes what is at the old path by now", "...there ? {} : { of: v }", "...{}", 1],
  ["one held back for its name is taken off its old path", "pushed[c.path] === agreed[c.from] ?", "false ?", 1],
  ["contents are let go of before the record says so", "this.saveBase({ ...base, files: next }, () => {});\n    await this.record.kept();\n    const gone", "const gone", 1],
  ["…or is kept", "await this.record.kept();\n    const gone", "const gone", 1],
  ["a sync goes on while contents are let go of", "await this.letting?.catch(() => {});", "", 1],
  ["…or they are while a sync runs", "while (this.running ?? this.letting)\n      await (this.running ?? this.letting).catch(() => {});\n    const now", "const now", 1],
  ["what was deleted from Trash too isn't told to the sync", "if (m.mark.vid === o.scope && !there.has(m.id))", "if (false)", 1],
  // (where not all is listed)
  ["a new file isn't looked up in the volume", "const f = sha === null ? null : await meets(p);", "const f = null;", 1],
  ["…nor where a folder has just room again", " || of(wasOver, f) ?", " ?", 60000000],
  ["…or is taken to meet what was deleted here", "if (f in agreed)\n          continue;", "", 1],
  ["what a pull cut off wrote where not all is listed is taken for gone from the volume", " || of(wasOver, p) && await this.node(headSnap, p) ?", " ?", 1],
  ["a full folder is given one more for a copy", "if (f !== p && !tops.has(f) && await packed(as(f)))", "if (false)", 1],
  ["…or where there is no room for more at all", " || !!await this.files.full?.(EVERY)", "", 1],
  ["the files of a folder that makes way are parted", "first ?? copyName", "copyName", 1],
  ["a folder is said to have no room where nothing has", 'over.has(EVERY) ? "all" : "full"', '"full"', 1],
  ["one there is no room for is said by itself where files are only listed", "this.o.listOnly || (this.files.fits?.(p) ?? true)", "this.files.fits?.(p) ?? true", 1],
  ["…or as well as its folder", "delete agreed[p];\n        delete unread[p];\n        twins.delete(p);\n        ours.delete(p);\n      };", "delete agreed[p];\n        twins.delete(p);\n        ours.delete(p);\n      };", 1],
  ["a copy's name that is taken is tried for ever", "if (await this.files.sha(p) !== sha)\n          break;", "break;", 1],
  ["what is at the old name of a move that waits is sent", "pushed[m.path] !== agreed[p])", "false)", 1],
  ["a file not listed for want of room isn't said", 'isOver(how === "all" ? EVERY : dirOf(p));', "", 1],
  ["two that stand for one file are not told apart", "if (was)\n              await this.outdated(", "if (false)\n              await this.outdated(", 1],
  ["a file made here as another was to be listed isn't seen", "if (now === null)\n                await again();\n              continue;", "continue;", 1],
  ["a file put back from Trash, its removal not answered, goes on standing for its old path", "!since?.has(was.mark.v)", "!since", 1],
  ["one put back, its removal not found among the last commits, is taken off the list", "c.files[p] === null)", "false)", 1],
  ["files are let go of though the record couldn't be kept a moment ago", "this.rested = false;\n    this.from", "this.from", 1],
  ["a file moved to a name it had before is taken for an earlier version of the one there", "isToken(now) || await movedHere(p, now, true)", "isToken(now)", 1],
  ["…or put back there since the sync listed what is here", "fresh && first.get(p) !== id ? await this.marks()", "false ? await this.marks()", 1],
  ["…or for just what the volume had there", "known(p).includes(now) && await movedHere(p, now)", "false", 1],
  // (for one the volume let go of, `wasMoved` is asked twice by now: `replaced`, as it is about to go, finds it too)
  ["…or for what makes way for a file with its folder's name", "&& !await wasMoved(q)", "", 1, /file d$/],
  ["…or isn't known by the record", "if (q in baseFiles)\n          add(", "if (false)\n          add(", 1],
  ["…or by what this sync made", "ident === undefined ? ids : [ident]", "ident === undefined ? ids : []", 1, /of its own$/],
  ["…or by what it wrote into a file that was there", "isHome(p, is, ids, now);", "", 1, /of its own$/],
  ["…or by what it found there", "whose.set(p, [sha, id]);\n            isHome(p, sha, ids);", "whose.set(p, [sha, id]);", 1, /^b moved x to w$/],
  ["…or, where files have no identity, by what it put there", "for (const key of this.files.which ? ids : [sha])", "for (const key of ids)", 1, /^b moved x to w and made another x, a's first sync, with w of its own, without identities$/],
  ["…or by what a sync that was cut short had put there", "if (journal.did.size)", "if (false)", 1, /^b moved x to w and made another x, a's first sync, with w of its own, closed$/],
  ["…or by what it put aside", "isHome(copy, sha, whose.has(p) ? [whose.get(p)[1]] : []);", "void 0;", 1],
  ["…or by the copy it wrote", "isHome(copy, sha, ident === undefined ? [] : [ident], was);", "", 1],
  ["…or by where a sync that was cut short had made it", 'isHome(q, "", [ident]);', "void 0;", 1],
  ["…or, where files have no identity, by where those contents were", "if (q !== p && await this.files.sha(q) !== id)", "if (false)", 1, /with w and other of its own, without identities$/],
  ["another file with the same contents, at that name before the sync, is taken for the volume's", "unsure.add(p);\n      journal.settle(p, [STRANGER], []);", "", 1],
  ["…or one put there since it was listed", "return !!x && x[0] === local.get(p) && !!this.files.which &&", "return false &&", 1],
  ["one that the volume has and no file here stands for is taken for deleted here", "if (agree && headSnap && this.moves.get(p)?.sent && !by.has(p))", "if (false)", 328405103, "together"],
  ["…or by its mark", "if (m.id && !m.trashed && !m.mark.out)", "if (false)", 1],
  ["…or for that name's own, though its removal at the other is still to be sent", "return [...at, ...beganAt(id)].some((q) => q !== p && (ours.has(q) || whose.get(q)?.[1] === id) && (q in baseFiles) && !offThere.has(q)) ||", "return ", 1, /^then b deleted w$/],
  ["…or stays though each of its two names was deleted there", "(q in baseFiles) && !offThere.has(q)) ||", "(q in baseFiles)) ||", 1],
  ["a file that a sync took off as it was fetched, and was cut off, counts as deleted by the person", "await journal.change(path, [sha], null, () => this.files.remove(path, sha, is), () => true);", "await this.files.remove(path, sha, is);", 930002369],
  ["…or one of them that the person put back goes once more", "this.taking([[path, is]]);", "", 1],
  ["…or one the person deleted just then counts as the volume's still", "this.files.remove(path, sha, is), () => true)", "this.files.remove(path, sha, is), (r) => r)", 1],
  ["…or though another version was put at the other name there", "gone.has(p) || changed.has(p)", "gone.has(p)", 1],
  ["the journal isn't asked for a sent file's old name", "if (was !== null && files[p] === undefined && !Object.hasOwn(landed.sent.files, p))", "if (false)", 502349735],
  ["…or a file in Trash is looked at without what the journal says", "if (q === undefined && was.at(-1) === null)", "if (false)", 502400576],
  ["…or goes where another file is put at its old name", "(ours.has(q) || whose.get(q)?.[1] === id) && (q in baseFiles)", "(ours.get(q) === null || whose.get(q)?.[1] === id) && (q in baseFiles)", 1],
  ["…or for that name's own, though it was listed at the other and came back since", "(ours.has(q) || whose.get(q)?.[1] === id)", "ours.has(q)", 1],
  ["a file at a name that is left out isn't known for the one that is gone from another", "id && l.length ? l.includes(id) : asListed.get(q) !== agreed[q]", "asListed.get(q) !== agreed[q] && (!id || !l.length || l.includes(id))", 1],
  ["…or where the record has the same contents for both, and not which file", "|| !l.length && agreed[q] === agreed[p]", "", 120040913, true],
  ["…or where it came to that name since this sync began", "[...leftOut].filter((q) => skipped.has(q) || pending.has(q))", "out", 120040913, true],
  ["a file that was listed at another name as this began counts for the one the volume had where it is now", "[...at, ...beganAt(id)]", "at", 1],
  ["a file is written over another with the same text, moved there since it was looked at", "ids.length === 1 ? ids[0] : ident", "ids.length === 1 ? undefined : ident", 1],
  ["a file moved to and fro is taken off at both names, where the record doesn't know which file it had at the other", "(alike().get(baseFiles[p]) ?? [])", "[]", 830016130, "together"],
  ["another file with the same text, put where one was listed, counts for that one once the names are listed again", "for (const q of local.keys()) {\n          const x = had.get(q);", "for (const q of []) {\n          const x = had.get(q);", 1],
  ["of the names a file was moved and copied to only the last is known", "[...moved.get(from) ?? [], c.path]", "[c.path]", 1],
  ["what a page that was closed had read for an earlier version stays", "past = true;\n  looks()", "past = false;\n  looks()", 1],
  ["…or for one listed here without its contents", "if (id && await isFrom(p, id))", "if (false)", 1, /^then b deleted w, and a had let go of it$/],
  ["an older version that the person put back is taken for one that the volume's follows", "wasAway.has(p) || !baseSnap || !await this.held(baseSnap.id, p)", "true", 1],
  ["…or for good by where a sync before had it", "this.homes.clear();", "", 1],
];
const span = Number(process.env.SPAN ?? 3000);
let missed = 0;
const own = await load(source);
// (PART=1/4 …: every fourth of them)
const [part, parts] = (process.env.PART ?? "1/1").split("/").map(Number);
for (const [i, [what, find, put, seed, back]] of PLANTS.entries()) {
  if (i % parts !== part - 1) continue;
  if (process.env.ONLY && !what.includes(process.env.ONLY)) continue;
  if (source.split(find).length !== 2) { console.log(`FAIL not one place to plant: ${what}`); missed++; continue; }
  const M = await load(source.replace(find, () => put)), from = Number(process.env.SEED ?? seed), many = back === true || back === "together", apart = back !== "together";
  let bad = await cases(M);
  const shut = back instanceof RegExp && /closed/.test(back), some = (m, k) => (back instanceof RegExp ? moments(m, shut ? 1 : 7, { only: back, near: shut ? 8 : Infinity, seed: 59 * k }) : null);
  bad ??= await some(M, 0);
  // (some of the moments, and if none of those shows it, others)
  for (let k = 1; !bad && !shut && back instanceof RegExp && k < 12; k++) bad = await some(M, k);
  // (a round that goes wrong without the fault too says nothing about it)
  for (let at = from; !bad && at < from + span; at++) {
    const r = await run({ ...M, apart }, at, from + span - at, {}, many);
    if (!r) break;
    at = r.seed;
    if (await run({ ...own, apart }, at, 1, {}, many)) console.log(`   (seed ${at} goes wrong without it too: ${what})`);
    else bad = r;
  }
  console.log(bad ? `ok ${what}: found at seed ${bad.seed}: ${bad.what.split("\n")[0].slice(0, 160)}` : `FAIL not found: ${what}`);
  if (!bad) missed++;
}
process.exit(missed ? 1 : 0);
