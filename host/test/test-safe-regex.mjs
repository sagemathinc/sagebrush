// The linear-time matcher for patterns agents give the host's watches (host/src/safe-regex.ts): the same answers as
// JS's RegExp on its syntax, its refusals, and no blow-up on patterns that make a backtracking engine take forever.
//   bun host/test/test-safe-regex.mjs
// ci: checks.1 order=55 runner=bun
import { safeRegex } from "../src/safe-regex.ts";
import { check } from "./kit.mjs";

const { ok, done } = check("safe-regex");
const patterns = ["abc", "^abc$", "a.c", "a[bc]d", "[^a-c]x", "\\d+", "\\w+@\\w+\\.com", "\\s\\S", "\\bword\\b", "\\Bor", "colou?r", "a{2,3}b", "a{2,}", "a{3}", "(ab|cd)+e", "(?:x|y)z", "(?<n>q)r", "x*?y", "\\.", "\\t", "\\x41", "\\u00e9", "[\\d.]+", "^$", "a|b|c", "a{", "a{,3}", "error: (\\d+) failed", "^(LGTM|HOLD)\\b", "[\\w-]+\\.ts$"];
const inputs = ["", "abc", "xabcx", "abd", "axc", "acd", "xx", "123", "a@b.com", " a", "word", "a word here", "sword", "for", "color", "colour", "aab", "aaab", "aaaab", "abcde", "abe", "cdabe", "xz", "yz", "qr", "y", "xxxy", ".", "\t", "A", "é", "1.5", "a{", "a{,3}", "error: 42 failed", "LGTM please", "HOLDING", "foo-bar.ts", "foo.tsx", "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa!"];
let agree = 0, total = 0, firstOff = null;
for (const p of patterns) {
  const s = safeRegex(p);
  if (!ok(s.ok, `compiles: ${p}`, s.why)) continue;
  const js = new RegExp(p);
  for (const x of inputs) { total++; if (s.value.test(x) === js.test(x)) agree++; else firstOff ??= { p, x }; }
}
ok(agree === total, `the same answer as RegExp on all ${total} (pattern, line) pairs`, firstOff);

for (const p of ["(a)\\1", "\\k<n>", "(?=a)", "(?!a)", "(?<=a)b", "(?<!a)b", "\\p{L}", "\\cA", "\\q", "*a", "a**", "(a{100}){100}", "a{1001}", "(", "a)", "[a", "a{5,2}"]) {
  const s = safeRegex(p);
  ok(!s.ok && typeof s.why === "string" && s.why.length > 0, `refused, with a reason: ${p}`, s.ok ? "accepted" : s.why);
}

// (one quantifier an atom; a counted one too: tests4's mutation sweep, Dec 20)
for (const p of ["a{2}{3}", "a{2,3}{1}", "a{2}*", "a*{2}"]) { const s = safeRegex(p); ok(!s.ok, `refused: two quantifiers on one atom, ${p}`, s.ok ? "accepted" : s.why); }
for (const [p, x, want] of [["a{2}{x", "aa{x", true], ["a{2}{", "aa{", true], ["a{2}{x", "a{x", false]]) { const s = safeRegex(p); ok(s.ok && s.value.test(x) === want && new RegExp(p).test(x) === want, `a { after a count that isn't a count is a literal: ${p} on ${x}`, s.ok ? s.value.test(x) : s.why); }

// (catastrophic for a backtracking engine; here linear)
for (const [p, x] of [["(a+)+$", "a".repeat(2000) + "!"], ["(a|aa)+$", "a".repeat(2000) + "!"], ["(\\w+\\s?)*$", "word ".repeat(400) + "!"], ["(.*a){12}", "a".repeat(2000)]]) {
  const s = safeRegex(p);
  if (!ok(s.ok, `compiles: ${p}`, s.why)) continue;
  const t0 = performance.now(); s.value.test(x); const ms = performance.now() - t0;
  ok(ms < 1000, `${p} on ${x.length} characters in linear time (${ms.toFixed(0)} ms)`);
}
done();
