// Check the cold basis and polynomial first, then time arithmetic on fresh
// spaces with the lazy modules loaded.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const cli = (...args: string[]) =>
  execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8", maxBuffer: 1 << 24 });

test("modular symbols: signed relations, rational coordinates and proven polynomials", () => {
  // Sage 10.10. T_3 at level 13 needs denominators and is immutable. At level 2, U_2
  // must not use the good-prime Eisenstein factor.
  const code = [
    "m = ModularSymbols(7, 6, sign=-1)",
    "print(m.basis())",
    "print(m.hecke_matrix(2).list())",
    "m = ModularSymbols(13, 4, sign=-1)",
    "a = m.hecke_matrix(3)",
    "print(a.list())",
    // Immutable, as in Sage: assignment raises and the matrix hashes.
    "try:",
    "    a[0, 2] = 0",
    "except ValueError:",
    "    print('immutable', a.is_immutable(), hash(a) == hash(m.hecke_matrix(3)), m.cuspidal_submodule().hecke_matrix(3).is_immutable(), m.T(3).matrix().is_immutable())",
    "print(m.hecke_matrix(3)[0, 2])",
    // A failed proof must not populate the polynomial cache.
    "from _sagebrush_lib import modsym",
    "m = ModularSymbols(37)",
    "saved = modsym.charpoly_exact",
    "def unproven(n, q):",
    "    result = saved(n, q)",
    "    result['status'] = 'inconsistent'",
    "    return result",
    "modsym.charpoly_exact = unproven",
    "try:",
    "    print(m.T(2).charpoly())",
    "except ArithmeticError:",
    "    print('refused', 2 in m._polys)",
    "modsym.charpoly_exact = saved",
    "print(m.T(2).charpoly().list())",
    "for n, s in [(11, -1), (23, 1), (2, 0)]:",
    "    print(ModularSymbols(n, 2, sign=s).T(2).charpoly().list())",
  ].join("\n");
  assert.deepEqual(cli("--sage", "-c", code).trim().split("\n"), [
    "([X^4,(1,1)], [X^4,(1,4)], [X^4,(1,5)])",
    "[10, 16, 0, -8, -1, -7, -20, -16, -10]",
    "[17, -32, 37/2, 18, -31, 31/2, 24, -32, 12]",
    "immutable True True True True",
    "37/2",
    "refused False",
    "[0, 0, -12, -8, 1, 1]",
    "[2, 1]",
    "[3, -4, -2, 1]",
    "[-1, 1]",
  ]);
});

test("modular symbols: first basis, cached basis, matrix and characteristic polynomial", () => {
  const code = [
    "import time",
    "w = ModularSymbols(389); t = time.time(); w.basis(); print(round(1000*(time.time()-t)))",
    "m = ModularSymbols(389); t = time.time(); f = m.T(2).charpoly(); t1 = time.time()",
    "print(f.degree(), round(1000*(t1-t)))",
    "w = ModularSymbols(11); w.hecke_matrix(2)",
    "for n, k in [(389, 2), (210, 4)]:",
    "    m = ModularSymbols(n, k)",
    "    t = time.time(); b = m.basis(); t1 = time.time(); b2 = m.basis(); t2 = time.time()",
    "    h = m.hecke_matrix(2); t3 = time.time()",
    "    print(len(b), b2 is b, h.nrows(), round(1000*(t1-t)), round(1000*(t2-t1), 3), round(1000*(t3-t2)))",
  ].join("\n");
  const rows = cli("--sage", "-c", code).trim().split("\n");
  const cold = Number(rows.shift());
  assert.ok(cold < 900, `cold basis() took ${cold} ms`);
  const [degree, ms] = rows.shift()!.split(" ");
  assert.equal(Number(degree), 65);
  assert.ok(Number(ms) < 150, `charpoly() took ${ms} ms`);
  for (const [i, dim, basisMs, matrixMs] of [[0, 65, 180, 200], [1, 288, 1200, 1800]]) {
    const [size, same, height, first, again, matrix] = rows[i].split(" ");
    assert.equal(Number(size), dim);
    assert.equal(same, "True");
    assert.equal(Number(height), dim);
    assert.ok(Number(first) < basisMs, `dim ${dim} first basis() took ${first} ms`);
    assert.ok(Number(again) < 10, `dim ${dim} repeated basis() took ${again} ms`);
    assert.ok(Number(matrix) < matrixMs, `dim ${dim} hecke_matrix(2) took ${matrix} ms`);
  }
});
