// Cloud into the monorepo (plan r1 §1): a moved directory is the cloud repository's at one named commit, byte for byte,
// apart from the edits a move needs.  Run by the author and the reviewers against their own clone of the cloud
// repository (CI has no access to it):
//
//   node web/cloud/check-move.mjs <cloud-clone> <sha> <from> <to> [--allow <allow.json>] [--emit-allow]
//   node web/cloud/check-move.mjs <cloud-clone> <sha> --move <from>=<to> ... [--map <from>=<to> ...] [--shared <shared.json>]
//     [--scrub <rules.json>] [--allow <allow.json> ...]
//   e.g. node web/cloud/check-move.mjs <clone> fed41fb web/support web/cloud/support
//
// Several directories may move together (--move, one each), and a cloud file equal to the MIT file at its own path
// may stay shared instead of moving (--shared: a JSON list of those paths).  The trees must list the same files, but
// for the shared ones, which must be absent from the new tree and byte for byte this checkout's file at that path.
// Each other file must be equal once both are normalised by the move's own edits:
//   - a quoted relative path ("./x", "../x", "." or ".."), in an import or anywhere, compares as one placeholder;
//   - a moved directory's path written in the text (not inside a longer one, and not right after "core's ", which
//     names core's own copy) compares as where it went (a shared file's path as itself);
//   - each file's leading `// ci:` header lines (those before any other line: where CI runs it, which a move
//     changes) and the new file's import of miniflare-dispatch.mjs, where the move added it, are dropped;
//   - `dispatch(m, ` compares as a call of Miniflare's dispatch method on m (its whole receiver, `R.mf` too),
//     `m.dispatch<Name>(`, which the move
//     replaces with core's helper (scripts/test-dispatch-census.mjs; the census keeps the method's name out of this file).
// --anchor <anchors.json>: paths under a moved directory that references keep naming at their old place (core's copy,
// e.g. web/site/package.json, which tests resolve their installs from), though the file moved too.
// --map <from>=<to> names a directory an earlier move took, whose trees aren't compared here: its paths map as a moved
// directory's do.  Every relative path in a compared line must also resolve, from the new file, to where the move puts
// the old file's target (a moved or mapped directory's file where it went; a shared or any other file where it is):
// paths with "${", "*" or only "." and ".." segments are left to the line comparison.  Several --allow files may be given.
// With --scrub, a JSON {"rules": [[pattern, replacement], ...], "keep": [new paths]}, the cloud side of every file but
// those kept is first rewritten by the rules (JavaScript patterns, every match): words a public tree doesn't carry, which
// the move rewrote the same way.  The rules file isn't part of this tree; its reviewers get it with the move.
// Any other line that differs must be listed in the allow file, [{file, from, to}] with the exact old and new
// lines (no normalisation), each used exactly once.  --emit-allow prints, as an allow file, the lines no listed edit
// covers (for the PR's own list, which its reviewers read).  Exit 0: equal; 1: a difference, each one printed; 2: usage.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join, posix, relative } from "node:path";

const usage = () => { console.error("usage: check-move.mjs <cloud-clone> <sha> (<from> <to> | --move <from>=<to> ...) [--map <from>=<to> ...] [--shared <shared.json>] [--anchor <anchors.json>] [--scrub <rules.json>] [--allow <allow.json> ...] [--emit-allow]"); process.exit(2); };
const args = process.argv.slice(2);
const take = (flag) => { const out = []; for (let i; (i = args.indexOf(flag)) >= 0; ) { if (i + 1 >= args.length) usage(); out.push(args.splice(i, 2)[1]); } return out; };
const ei = args.indexOf("--emit-allow");
const emit = ei >= 0 && args.splice(ei, 1).length === 1;
const allows = take("--allow"), shareds = take("--shared"), moveArgs = take("--move"), scrubs = take("--scrub"), mapArgs = take("--map"), anchorArgs = take("--anchor");
if (shareds.length > 1 || scrubs.length > 1 || anchorArgs.length > 1) usage();
const strip = (p) => p.replace(/\/+$/, "");
let clone, sha, moves;
if (moveArgs.length) {
  if (args.length !== 2) usage();
  [clone, sha] = args;
  moves = moveArgs.map((m) => { const [f, t, ...rest] = m.split("="); if (!f || !t || rest.length) usage(); return [strip(f), strip(t)]; });
} else {
  if (args.length !== 4) usage();
  [clone, sha] = args;
  moves = [[strip(args[2]), strip(args[3])]];
}
const shared = new Set(shareds.length ? JSON.parse(readFileSync(shareds[0], "utf8")) : []);
const anchors = new Set(anchorArgs.length ? JSON.parse(readFileSync(anchorArgs[0], "utf8")) : []);
const maps = mapArgs.map((m) => { const [f, t, ...rest] = m.split("="); if (!f || !t || rest.length) usage(); return [strip(f), strip(t)]; });
const scrub = scrubs.length ? JSON.parse(readFileSync(scrubs[0], "utf8")) : { rules: [], keep: [] };
if (!Array.isArray(scrub.rules) || !scrub.rules.every((r) => Array.isArray(r) && r.length === 2 && r.every((x) => typeof x === "string")) || !Array.isArray(scrub.keep ?? [])) usage();
const scrubRules = scrub.rules.map(([p, r]) => [new RegExp(p, "g"), r]), scrubKeep = new Set(scrub.keep ?? []);
// (the cloud side of a moved file, rewritten by the scrub rules unless the file is kept)
const scrubbed = (to, buf) => { if (!scrubRules.length || scrubKeep.has(to)) return buf; let t = buf.toString("utf8"); for (const [re, r] of scrubRules) t = t.replace(re, () => r); return Buffer.from(t, "utf8"); };
const git = (...a) => execFileSync("git", ["-C", clone, ...a], { encoding: "buffer", maxBuffer: 1 << 28 });

const commit = git("rev-parse", "--verify", `${sha}^{commit}`).toString().trim();
const under = (p, d) => p === d || p.startsWith(d + "/");
for (const s of shared) if (![...moves, ...maps].some(([f]) => under(s, f))) { console.error(`--shared names ${s}, under no moved or mapped directory`); process.exit(2); }

const allow = allows.flatMap((a) => JSON.parse(readFileSync(a, "utf8")));
const used = new Array(allow.length).fill(0);
const problems = [], unlisted = [];

// (a path as the old layout names it, where the move puts it)
const mapped = (p) => { if (shared.has(p) || anchors.has(p)) return p; for (const [f, t] of [...moves, ...maps]) if (under(p, f)) return t + p.slice(f.length); return p; };
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const PATH = new RegExp(`(?<!core's )(?<![\\w/.-])(${[...moves, ...maps].map(([f]) => esc(f)).join("|")})(?![\\w-])((?:/[\\w.@*{},-]+)*)`, "g");
// (a sentence's closing dots after a path stay outside it, as the move writes them)
// A text path maps only as a path: a bare directory name with no "/" in it ("design") is a word unless a path follows it, and a
// path the cloud commit hasn't but core has (core's own note, seen through the overlay) names core's file and stays.
let oldPaths = null;
const atCommit = (p) => {
  if (!oldPaths) {
    oldPaths = new Set();
    for (const f of git("ls-tree", "-r", "-z", "--name-only", commit).toString().split("\0").filter(Boolean)) for (let q = f; q && !oldPaths.has(q); q = posix.dirname(q) === "." ? "" : posix.dirname(q)) oldPaths.add(q);
  }
  return oldPaths.has(p);
};
const mapText = (a, b) => {
  const w = a + b, c = w.replace(/[./]+$/, "");
  if (!b && !a.includes("/")) return w;
  if (!/[*{}]/.test(c) && !atCommit(c) && existsSync(c)) return w;
  return mapped(c) + w.slice(c.length);
};
const REL = /(["'`])\.{1,2}(?:\/[^"'`\s]*)?\1/g;
const normOld = (line) => line.replace(PATH, (_, a, b) => mapText(a, b)).replace(/(?<![\w$.])([\w$]+(?:\.[\w$]+)*)\.dispatch[A-Z]\w*\(/g, "dispatch($1, ").replace(REL, "$1<rel>$1");
const normNew = (line) => line.replace(/(?<![\w$.])([\w$]+(?:\.[\w$]+)*)\.dispatch[A-Z]\w*\(/g, "dispatch($1, ").replace(REL, "$1<rel>$1");
// (each relative path of a compared line pair must resolve, from the new file, to where the move puts the old one's)
const RELS = /(["'`])(\.{1,2}(?:\/[^"'`\s]*)?)\1/g;
const rels = (line) => [...line.matchAll(RELS)].map((m) => m[2]);
const BARE = /^\.{1,2}(?:\/\.{1,2})*\/?$/;
const checkable = (r) => !/[$*]/.test(r) && !/^\.{1,2}(?:\/\.{1,2})*\/?$/.test(r);
const resolves = (oldFile, newFile, a, b) => {
  const ra = rels(a), rb = rels(b);
  if (ra.length !== rb.length) return `${ra.length} relative paths at the old line, ${rb.length} here`;
  for (let k = 0; k < ra.length; k++) {
    // (a dot-only literal, "." "..", "../..": a path part or a word (p === "..", join(dirname(process.execPath), "..")), never a path to a
    // target, so the move never rewrites it; a join from the file's own directory that must change is a listed edit)
    if ((BARE.test(ra[k]) || BARE.test(rb[k])) && ra[k] !== rb[k]) return `a dot-only "${ra[k]}" became "${rb[k]}": a path part, never rewritten (list it if it must change)`;
    if (!checkable(ra[k]) || !checkable(rb[k])) continue;
    const want = mapped(posix.normalize(posix.join(posix.dirname(oldFile), ra[k]))), got = posix.normalize(posix.join(posix.dirname(newFile), rb[k]));
    if (want !== got) return `"${rb[k]}" resolves to ${got}, the move puts "${ra[k]}"'s target at ${want}`;
  }
  return null;
};
const lead = (lines) => { let k = 0; while (k < lines.length && /^\/\/ ci: /.test(lines[k])) k++; return k; };
const HELPER = /^import \{ dispatch \} from ["'][./]+miniflare-dispatch\.mjs["'];$/;
// (the helper's import is dropped only where the move added it: a cloud file that already imported it keeps its line)
const dropNew = (lines, old) => { const rest = lines.slice(lead(lines)); return old.some((l) => HELPER.test(l)) ? rest : rest.filter((l) => !HELPER.test(l)); };

let total = 0, rewritten = 0;
for (const [FROM, TO] of moves) {
  const oldFiles = git("ls-tree", "-r", "-z", "--name-only", commit, "--", FROM).toString().split("\0").filter(Boolean).map((f) => relative(FROM, f)).sort();
  total += oldFiles.length;
  // (the new tree as this checkout has it: tracked files and untracked ones git doesn't ignore, that exist)
  const newFiles = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", TO], { encoding: "utf8" })
    .split("\0").filter((f) => f && existsSync(f)).map((f) => relative(TO, f)).sort();
  for (const f of oldFiles) {
    const old = `${FROM}/${f}`;
    if (shared.has(old)) {
      if (newFiles.includes(f)) problems.push(`${TO}/${f}: listed as shared, but moved too`);
      else if (!existsSync(old) || !git("show", `${commit}:${old}`).equals(readFileSync(old))) problems.push(`${old}: listed as shared, but this checkout's isn't the cloud's byte for byte`);
    } else if (!newFiles.includes(f)) problems.push(`${old}: not in ${TO}`);
  }
  for (const f of newFiles.filter((x) => !oldFiles.includes(x))) problems.push(`${TO}/${f}: not in ${FROM} at ${commit.slice(0, 12)}`);

  for (const f of oldFiles.filter((x) => newFiles.includes(x) && !shared.has(`${FROM}/${x}`))) {
    const a = scrubbed(`${TO}/${f}`, git("show", `${commit}:${FROM}/${f}`)), b = readFileSync(join(TO, f));
    // (a file the move rewrote as a whole, for the new layout (its harness, say): listed with the sha256 of the
    // reviewed text, {file, rewritten: <sha256>}; any other text of it is a difference)
    const rw = allow.findIndex((x, j) => !used[j] && x.file === `${TO}/${f}` && typeof x.rewritten === "string");
    if (rw >= 0) {
      used[rw]++;
      if (createHash("sha256").update(b).digest("hex") !== allow[rw].rewritten) problems.push(`${TO}/${f}: listed as rewritten, but its text isn't the reviewed one (sha256 ${allow[rw].rewritten.slice(0, 12)})`);
      rewritten++;
      continue;
    }
    if (a.equals(b)) {
      // (a file the move didn't edit still has its relative paths resolved: unchanged, each must still reach its target)
      a.toString("utf8").split("\n").forEach((l, i) => { const bad = resolves(`${FROM}/${f}`, `${TO}/${f}`, l, l); if (bad) problems.push(`${TO}/${f}:${i + 1}: ${bad}`); });
      continue;
    }
    const a0 = a.toString("utf8").split("\n"), al = a0.slice(lead(a0)), bl = dropNew(b.toString("utf8").split("\n"), al);
    // (line for line after the drops: a move adds and removes no other line, so the counts must agree)
    if (al.length !== bl.length) { problems.push(`${TO}/${f}: ${al.length} lines at ${FROM}, ${bl.length} here (after the headers and the dispatch import)`); continue; }
    for (let i = 0; i < al.length; i++) {
      if (al[i] === bl[i]) {
        // (a line kept as it was keeps its relative paths: they must still resolve where the move puts their targets)
        const bad = resolves(`${FROM}/${f}`, `${TO}/${f}`, al[i], bl[i]);
        if (bad) problems.push(`${TO}/${f}:${i + 1}: ${bad}`);
        continue;
      }
      // (a listed edit is the pair as written: it passes whatever the normalization or resolution would say)
      const k = allow.findIndex((x, j) => !used[j] && x.file === `${TO}/${f}` && x.from === al[i] && x.to === bl[i]);
      if (k >= 0) { used[k]++; continue; }
      if (normOld(al[i]) === normNew(bl[i])) {
        const bad = resolves(`${FROM}/${f}`, `${TO}/${f}`, al[i], bl[i]);
        if (bad) problems.push(`${TO}/${f}:${i + 1}: ${bad}`);
        continue;
      }
      problems.push(`${TO}/${f}:${i + 1}:\n  - ${al[i]}\n  + ${bl[i]}`);
      unlisted.push({ file: `${TO}/${f}`, from: al[i], to: bl[i] });
    }
  }
}
allow.forEach((x, j) => { if (!used[j]) problems.push(`allow entry ${j} (${x.file}) matched no line`); });
if (emit) { console.log(JSON.stringify(unlisted, null, 1)); process.exit(problems.length ? 1 : 0); }
for (const p of problems) console.log(p);
const what = moves.map(([f, t]) => `${t} is ${f}`).join(", ");
console.log(problems.length ? `FAILED: ${problems.length} difference(s)` : `ok: ${what} at ${commit} (${total} files, ${shared.size} shared; ${scrubRules.length} scrub rules; ${allow.length - rewritten} listed edits${rewritten ? `, ${rewritten} rewritten files` : ""})`);
process.exit(problems.length ? 1 : 0);
