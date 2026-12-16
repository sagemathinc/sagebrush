// ci: web-browser/board-unit.1 order=55 runner=bun
// kernel-session.js, a notebook's shared kernel session key (design/shared-kernel-session.md §1):
// - the key: the full sha256 of the canonical path, base32 lowercase without padding, 52 characters, matching the
//   spec's pattern; the same as an independent implementation (Python's hashlib + base64.b32encode) for two paths;
// - the canonical path: NFC, `/`-separated, no leading `/` or `./`, no `.` segments; `..` or nothing: no key;
// - two spellings of one path share a key, two paths don't; the title is a trimmed label of at most 64 UTF-16 code
//   units (as the host counts), with no control characters and no half of a surrogate pair.
//   bun web/notebook/test-kernel-session.mjs
import { sessionKey, canonicalPath, sessionTitle, SESSION_KEY_RE, TITLE_MAX } from "./kernel-session.js";

let fails = 0;
const check = (ok, what) => { console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) fails++; };

// (from Python: base64.b32encode(hashlib.sha256(path.encode()).digest()).decode().lower().rstrip("="))
const VECTORS = [
  ["notebooks/Analysis.ipynb", "thtpr2lemqm7ulptkkzfuunruzjs7go52s5pshdxz5hisi3ww5pa"],
  ["résumé/é.ipynb", "cddioihiqxy3feljjofuutk2hhqumzevbqc2amsh4vazmyjoruxa"],
];
for (const [path, want] of VECTORS) {
  const k = await sessionKey(path);
  check(k === want && SESSION_KEY_RE.test(k), `the key of ${JSON.stringify(path)} is the independent one (${k})`);
}

// (the canonical path)
const same = [
  "notebooks/Analysis.ipynb",
  "/notebooks/Analysis.ipynb",
  "./notebooks/Analysis.ipynb",
  "notebooks//Analysis.ipynb",
  "notebooks/./Analysis.ipynb",
];
const keys = await Promise.all(same.map((p) => sessionKey(p)));
check(keys.every((k) => k === VECTORS[0][1]), `one path, however it is spelled, one key (${same.filter((_, i) => keys[i] !== VECTORS[0][1]).join(", ") || "all"})`);
// (NFD spelled, the same as NFC)
check(await sessionKey("résumé/é.ipynb") === VECTORS[1][1], "a path in NFD is the same notebook as in NFC");
check(await sessionKey("notebooks/analysis.ipynb") !== VECTORS[0][1] && await sessionKey("other/Analysis.ipynb") !== VECTORS[0][1],
  "another path (case, folder) is another session");
for (const bad of ["", "/", ".", "./", "../x.ipynb", "a/../b.ipynb", "a/..", null, undefined, 7]) {
  check(canonicalPath(bad) === null && (await sessionKey(bad)) === null, `no key for ${JSON.stringify(bad)}`);
}
check(canonicalPath("/a//./b/") === "a/b", "canonicalPath drops leading, empty and . segments");
// (not well-formed Unicode: a lone surrogate has no key, so two paths differing only there can't collide)
for (const bad of ["x\uD800.ipynb", "x\uD801.ipynb", "x\uDC00.ipynb", "a/\uDBFF", "\uDFFFb.ipynb", "x\uDC00\uD800.ipynb"]) {
  check(canonicalPath(bad) === null && (await sessionKey(bad)) === null, `no key for a lone surrogate (${JSON.stringify(bad)})`);
}
const k1 = await sessionKey("x\uD800.ipynb"), k2 = await sessionKey("x\uD801.ipynb");
check(!(k1 !== null && k1 === k2), "two paths differing only in a lone surrogate never share a key");
const pair = await sessionKey("x\uD83D\uDE00.ipynb");
check(pair !== null && SESSION_KEY_RE.test(pair), "a well-formed pair (an emoji) has a key");

// (the title: a label, trimmed)
check(sessionTitle("  My   notebook  ") === "My notebook", "the title collapses and trims spaces");
const long = sessionTitle("x".repeat(100));
check([...long].length === TITLE_MAX && long.endsWith("…"), `a long title is cut to ${TITLE_MAX} characters`);
check([...sessionTitle("é".repeat(64))].length === 64 && sessionTitle(null) === "", "64 characters are kept; no name: empty");
// (the host counts UTF-16 code units: 32 emoji (64 units) are kept, 33 are cut without splitting a pair)
const emoji = "\u{1F600}";
check(sessionTitle(emoji.repeat(32)) === emoji.repeat(32), "32 emoji (64 code units) are kept whole");
const cut = sessionTitle(emoji.repeat(33));
check(cut.length <= TITLE_MAX && cut.endsWith(emoji + "…") && !/[\uD800-\uDBFF]…$/.test(cut), `33 emoji are cut to at most ${TITLE_MAX} units, never half a pair (${cut.length})`);
check(sessionTitle("x".repeat(65)).length === TITLE_MAX, "65 units are cut to 64");
// (what a host refuses: control characters (C0, DEL, C1) and lone surrogates are dropped; only those: empty)
check(sessionTitle("a\u0001 \u0007b\tc\u007f\u009f") === "a b c" && sessionTitle("\u0001\u0002") === "" && sessionTitle("x\uD800y") === "xy",
  "control characters and lone surrogates are dropped; a name of nothing else is an empty title");

console.log(fails ? `${fails} failed` : "all passed");
process.exit(fails ? 1 : 0);
