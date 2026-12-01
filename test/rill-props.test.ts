import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import test from "node:test";

const CLI = join(__dirname, "..", "src", "cli.js");
const SEED = 0x71b3c4d5;
const TRIALS = 128;

// xorshift32, reseeded per property so a change to one generator leaves the others reproducible.
function generator() {
  let state = SEED;
  return (limit: number) => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) % limit;
  };
}

function batch<T>(sources: string[], body: string): T[] {
  const script = `import json
from _rill.eval import Session
from _rill.parse import parse
from _rill.values import NULL
def evaluate(src):
    def unexpected(text):
        raise AssertionError(text)
    session = Session(unexpected, unexpected)
    values = []
    for expr in parse(src):
        session.warnings = []
        value = session.evaluate(expr)
        if session.warnings:
            raise AssertionError(str(session.warnings))
        values.append(value)
    return values
${body}
results = []
for src in json.loads(${JSON.stringify(JSON.stringify(sources))}):
    try:
        results.append(check(src))
    except Exception as exc:
        raise AssertionError("%r: %s: %s" % (src, type(exc).__name__, exc)) from None
print(json.dumps(results))
`;
  const r = spawnSync(process.execPath, [CLI, "-c", script], { encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr || String(r.error));
  const results: T[] = JSON.parse(r.stdout);
  assert.equal(results.length, sources.length);
  return results;
}

function expressions(next: (limit: number) => number, depth: number): string {
  if (!depth) {
    const atoms = ["x", "z2", "`if`", "`a b`", "TRUE", "NA_integer_", "NULL", '"a\\t\\"b"', `${next(200)}L`, `${next(200)}.25`];
    return atoms[next(atoms.length)];
  }
  const sub = () => expressions(next, depth - 1);
  switch (next(7)) {
    case 0: return `(${sub()}) ${["+", "-", "*", "/", "^", "<"][next(6)]} (${sub()})`;
    case 1: return `-(${sub()})`;
    case 2: return `f(${sub()}, , \`arg name\` = ${sub()})`;
    case 3: return `(${sub()})[, ${sub()}]`;
    case 4: return `{ x <- ${sub()}; ${sub()} }`;
    case 5: return `function(a = ${sub()}, b) ${sub()}`;
    default: return `if (x) { ${sub()} } else { ${sub()} }`;
  }
}

test("Rill properties: deparse and reparse preserve the generated expression trees", () => {
  const next = generator();
  // Default R deparse rounds doubles to 15 digits. The generator uses literals it can preserve exactly.
  // Use internal language objects while the public parse() and deparse() functions are pending.
  const sources = ["function(x) x", ...Array.from({ length: TRIALS }, () => expressions(next, 1 + next(3)))];
  const results = batch<{ text: string; same: boolean }>(sources, `
from _rill.fmt import deparse
from _rill.values import Formals, Lang, MISSING, RVector, Sym
def shape(expr):
    if expr is NULL or expr is MISSING:
        return expr
    if isinstance(expr, RVector):
        return ("vector", expr.type, expr.data)
    if isinstance(expr, Sym):
        return ("symbol", expr.name)
    if isinstance(expr, Formals):
        return ("formals", [(name, shape(default)) for name, default in expr.items])
    if isinstance(expr, Lang):
        return ("call", shape(expr.fn), [(name, shape(arg)) for name, arg in expr.args])
    raise AssertionError(type(expr).__name__)
def check(src):
    before = parse(src)
    text = "\\n".join(deparse(expr) for expr in before)
    return {"text": text, "same": [shape(e) for e in before] == [shape(e) for e in parse(text)]}
`);
  results.forEach(({ same, text }, i) => assert.ok(same, `${sources[i]} deparsed as ${text}`));
});

test("Rill properties: quoted formal names reparse", { skip: "A1.3: quoted-formal deparse remains KNOWN in props/test_1.R" }, () => {
  const result = batch<boolean>(["function(`x y`) `x y`"], `
from _rill.fmt import deparse
def check(src):
    text = deparse(parse(src)[0])
    return deparse(parse(text)[0]) == text
`);
  assert.deepEqual(result, [true]);
});

test("Rill properties: format(digits = 17) round-trips doubles", { skip: "PR #2677 owns format precision; enable after it lands" }, () => {
  const next = generator();
  const bits = new DataView(new ArrayBuffer(8));
  const numbers = [0, -0, 1 / 3, Number.MIN_VALUE, 2 ** -1022, Number.MAX_VALUE];
  while (numbers.length < TRIALS) {
    bits.setUint32(0, next(2 ** 32));
    bits.setUint32(4, next(2 ** 32));
    const x = bits.getFloat64(0);
    if (Number.isFinite(x)) numbers.push(x);
  }
  const groups = numbers.map(x => [x]);
  for (let i = 0; i < numbers.length; i += 8) groups.push(numbers.slice(i, i + 8));
  const literal = (x: number) => Object.is(x, -0) ? "-0" : String(x);
  const sources = groups.map(xs => `x <- c(${xs.map(literal)}); s <- format(x, digits = 17); as.numeric(s)`);
  const results = batch<[number[], number[], string[]]>(sources, `
def check(src):
    original, formatted, parsed = evaluate(src)
    return original.data, parsed.data, formatted.data
`);
  // R numeric equality regards both signs of zero as equal.
  const normalizeZero = (xs: number[]) => xs.map(x => x === 0 ? 0 : x);
  results.forEach(([original, parsed, formatted], i) => {
    assert.deepEqual(normalizeZero(original), normalizeZero(groups[i]), sources[i]);
    assert.deepEqual(normalizeZero(parsed), normalizeZero(original),
      `${sources[i]} formatted as ${JSON.stringify(formatted)}`);
  });
});

function integers(next: (limit: number) => number, size: number): number[] {
  return Array.from({ length: size }, () => next(19) - 9);
}

function vector(xs: number[]): string {
  return xs.length ? `c(${xs.map(x => `${x}L`)})` : "integer(0)";
}

type Atom = number | string | null;
function vectors(sources: string[]): [Atom[], Atom[] | null][][] {
  return batch(sources, `
def check(src):
    return [(list(v.data), list(v.attrs["names"].data) if v.attrs and "names" in v.attrs else None)
            for v in evaluate(src)]
`);
}

test("Rill properties: addition recycles exact multiples in either direction", () => {
  const next = generator();
  const pairs = Array.from({ length: TRIALS }, () => {
    const n = 1 + next(6);
    return [integers(next, n), integers(next, n * (1 + next(5)))];
  });
  pairs.push([[], [1, 2]], [[], []]);
  const sources = pairs.map(([x, y]) => `x <- ${vector(x)}; y <- ${vector(y)}; x + y; y + x`);
  vectors(sources).forEach(([, , [xy], [yx]], i) => {
    const [x, y] = pairs[i];
    const expected = x.length ? y.map((value, j) => value + x[j % x.length]) : [];
    assert.deepEqual(xy, expected, sources[i]);
    assert.deepEqual(yx, expected, sources[i]);
  });
});

test("Rill properties: sort is ordered and order supplies a permutation indexing it", () => {
  const next = generator();
  const inputs = Array.from({ length: TRIALS }, (_, i) => ({
    x: integers(next, i % 23), descending: i % 2 === 1,
  }));
  const sources = inputs.map(({ x, descending }) => {
    const flag = descending ? "TRUE" : "FALSE";
    return `x <- ${vector(x)}; sort(x, decreasing = ${flag}); order(x, decreasing = ${flag})`;
  });
  const results = batch<[string, number[]][]>(sources, `
def check(src):
    return [(v.type, list(v.data)) for v in evaluate(src)]
`);
  results.forEach(([, [sortedType, sorted], [orderType, order]], i) => {
    const { x, descending } = inputs[i];
    const expected = [...x].sort((a, b) => descending ? b - a : a - b);
    const indices = order as number[];
    assert.equal(sortedType, "integer", sources[i]);
    assert.equal(orderType, "integer", sources[i]);
    assert.deepEqual(sorted, expected, sources[i]);
    assert.deepEqual([...indices].sort((a, b) => a - b), x.map((_, j) => j + 1), sources[i]);
    assert.deepEqual(indices.map(j => x[j - 1]), sorted, sources[i]);
  });
});

test("Rill properties: rev reverses values and names and is an involution", () => {
  const next = generator();
  const xs = Array.from({ length: TRIALS }, (_, i) => integers(next, i % 17));
  const names = xs.map(x => x.map((_, j) => `n${j}`));
  const sources = xs.map((x, i) => {
    const src = x.length ? `c(${x.map((v, j) => `${names[i][j]} = ${v}L`)})` : vector(x);
    return `x <- ${src}; rev(x); rev(rev(x))`;
  });
  vectors(sources).forEach(([, reversed, twice], i) => {
    const x = xs[i], nm = x.length ? names[i] : null;
    assert.deepEqual(reversed, [[...x].reverse(), nm && [...nm].reverse()], sources[i]);
    assert.deepEqual(twice, [x, nm], sources[i]);
  });
});

test("Rill properties: c preserves names through coercion and prefixes tagged arguments", { skip: "PR #3248 owns tagged concatenation names; enable after it lands" }, () => {
  const next = generator();
  const xs = Array.from({ length: TRIALS }, (_, i) => integers(next, 1 + i % 13));
  const names = xs.map(x => x.map((_, j) => ["", null, `n${j}`][next(3)]));
  const sources = xs.map((x, i) => {
    const nm = names[i].map(n => n === null ? "NA_character_" : JSON.stringify(n));
    return `x <- ${vector(x)}; names(x) <- c(${nm}); c(x, 0.5); c(tag = x, tail = 0.5)`;
  });
  vectors(sources).forEach(([, , plain, tagged], i) => {
    const x = xs[i], nm = names[i];
    assert.deepEqual(plain, [[...x, 0.5], [...nm, ""]], sources[i]);
    const prefixed = nm.map((n, j) => n === "" ? (x.length === 1 ? "tag" : `tag${j + 1}`) : `tag.${n ?? "NA"}`);
    assert.deepEqual(tagged, [[...x, 0.5], [...prefixed, "tail"]], sources[i]);
  });
});
