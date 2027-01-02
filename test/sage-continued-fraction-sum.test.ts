import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Continued fractions are tuples of quotients inside, but + and * don't join or repeat them: both are refused in words
// that name the way through the values, in either order and with a number on either side.  (Real Sage 10.9 has a TypeError
// for a sum of two and for 2*c as well.)

const src = `
a, b = continued_fraction(7/3), continued_fraction(1/2)
r, p = continued_fraction(sqrt(2)), continued_fraction([[1], [2]])
def add(c, d): c += d
def mul(c, d): c *= d
x = var('x')
sums = [lambda: a + b, lambda: b + a, lambda: a + r, lambda: r + a, lambda: r + r, lambda: p + a, lambda: b + 1, lambda: 1 + b, lambda: 1 + r, lambda: r + 1,
        lambda: b + 1/2, lambda: 1/2 + b, lambda: b + 1.5, lambda: 1.5 + b, lambda: x + b, lambda: b + x, lambda: b + (1,), lambda: (1,) + b,
        lambda: sum([a, b, a]), lambda: sum([r, r]), lambda: sum([a, b], a), lambda: add(a, b)]
products = [lambda: a * b, lambda: a * r, lambda: r * a, lambda: 2 * b, lambda: b * 2, lambda: 0 * b, lambda: int(2) * b, lambda: True * b, lambda: 2 * r, lambda: r * 2,
            lambda: b * 1/2, lambda: b * 1.5, lambda: b * x, lambda: 2 * p, lambda: prod([a, b]), lambda: mul(a, 2)]
def said(f):
    try:
        return "no error: %r" % (f(),)
    except TypeError as e:
        return str(e)
for name, group in (("+", sums), ("*", products)):
    texts = [said(f) for f in group]
    print(len(texts), sorted(set(texts)))
# these need one refusal each, in whoever's words: a number that isn't a plain one asks its own type first
print([said(f).startswith("no error") for f in (lambda: 1/2 * b, lambda: x * b, lambda: x + r, lambda: Mod(1, 2) * b, lambda: vector([1, 2]) * b, lambda: b * matrix([[1]]))])
# the way that the words name, and what tuples are still good for
print(a.value() + b.value(), a.value() * b.value(), continued_fraction(a.value() + b.value()), 2 * r.value(), sum(c.value() for c in (a, b, a)))
print(tuple(a) + tuple(b), list(a) + [1], 2 * list(b), a[:1], a == continued_fraction([2, 3]), a, b)
`;

test("+ and * of continued fractions are refused in words that name the way", () => {
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src], { encoding: "utf8" });
  assert.equal(out, [
    `22 ["continued fractions aren't added here: add their values, a.value() + b.value()"]`,
    `16 ["continued fractions aren't multiplied here: multiply their values, a.value() * b.value()"]`,
    "[False, False, False, False, False, False]",
    "17/6 7/6 [2; 1, 5] 2*sqrt(2) 31/6",
    "(2, 3, 0, 2) [2, 3, 1] [0, 2, 0, 2] [2] True [2; 3] [0; 2]",
    "",
  ].join("\n"));
});
