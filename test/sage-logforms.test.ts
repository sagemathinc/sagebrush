import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

test("Baker zero certificates, principal branches, hashes and simplification", () => {
  const output = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage",
    __dirname + "/../../test/sage_logforms.sage"], { encoding: "utf8", timeout: 120000 });
  assert.deepEqual(output.trim().split("\n"), [
    "matching zeros", "additional zeros", "nonzeros", "hashes", "simplify", "fallback",
  ]);
});

test("logarithm embeddings refine ambiguous disks and certify the real sign", () => {
  // Sage 10.10: sqrt(2) equals the positive root alone. Subtracting
  // its upper decimal bound makes the principal argument +pi.
  const output = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", `
import math
import _sage_logforms as forms
import _sage_qqbar as qb
r = AA(2).sqrt()
class Uncertain:
    def _ball(self, digits):
        if digits == 40:
            return (-1, 0, 3)  # contains both roots, closer to the wrong one
        return r._ball(digits)
for b in (r, -r):
    print(forms._embedding(Uncertain(), [-2, 0, 1], b))

D = 10^60
a = r - QQ(math.isqrt(2*D^2) + 1)/D
f = a._minpoly_coeffs()
roots = qb._roots
def wider(g, digits):
    disks = roots(g, digits)
    if g == f and digits == 40:
        # Keep the enclosure valid but put its centre across zero.
        return [(-x, y, e+2*abs(x)) if abs(x)<1 else (x,y,e) for x,y,e in disks]
    return disks
qb._roots = wider
print(forms._side(a))
`], { encoding: "utf8" });
  assert.equal(output, "True\nFalse\n1\n");
});

test("an exact constant converts to an integer only by proof", () => {
  // Sage 10.10 refuses all of the first list (and 33 of the 132 powers): test_integer_symbolic.deviations.md.
  const output = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", `
print(all(Integer(log(b^k)/log(b)) == k for b in range(2, 13) for k in range(1, 13)))
print([Integer(x) for x in [log(2^1000)/log(2), log(1/8)/log(2), log(8)/log(1/2), log(9)/log(sqrt(3)),
    log(6)/log(2) - log(3)/log(2), log(6) - log(2) - log(3), (sqrt(2)+1)*(sqrt(2)-1), sqrt(3+2*sqrt(2)) - sqrt(2),
    (1+sqrt(5))/2*(sqrt(5)-1)/2, sin(1)^2 + cos(1)^2, 4099*log(2)/log(2^4099)]])
print(inverse_mod(SR(3), 7), inverse_mod(log(243)/log(3), 7))
print(Integer(log(2^(10^6))/log(2)))
near = [pi*10^20, pi*10^30, log(2^1000+1)/log(2), log(2^(10^5)+1)/log(2), log(2^(10^5)+1)/log(2) + 1,
    log((1+1/10^30)^7+1/10^300)/log(1+1/10^30), 3 + exp(SR(-300)), 1 - exp(-exp(SR(20))), exp(exp(SR(50))),
    tanh(SR(100)), cos(1/SR(10)^30), erf(SR(30)), exp(pi*sqrt(163)), log(36)/log(216)]
for x in near:
    try: print("a value", Integer(x))
    except TypeError: pass
`], { encoding: "utf8", timeout: 120000 });
  assert.deepEqual(output.trim().split("\n"), [
    "True", "[1000, -3, -3, 4, 1, 0, 1, 1, 1, 1, 1]", "5 3", "1000000",
  ]);
});

test("nested constants are decided part by part, and refused within a work budget", () => {
  // Values Sage 10.10 refuses (test_integer_symbolic.deviations.md), then constants near an integer. The second list
  // ran past 240 s and 3 GB when the engine's simplification expanded e^60.
  const scale = Number(process.env.SAGEBRUSH_TIME_SCALE) || 1;
  const output = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", `
import time
rows = [(lambda: tanh(arctanh(SR(1)/3))*3, 1),
    (lambda: cosh(SR(1))^2-sinh(SR(1))^2, 1),
    (lambda: cosh(SR(30))^2-sinh(SR(30))^2, 1),
    (lambda: cosh(SR(3))^2-sinh(SR(3))^2, 1),
    (lambda: (cosh(SR(2))+sinh(SR(2)))/exp(SR(2)), 1),
    (lambda: tanh(SR(1))*coth(SR(1)), 1),
    (lambda: sin(SR(2))/(sin(SR(1))*cos(SR(1))), 2),
    (lambda: cos(SR(2))+2*sin(SR(1))^2, 1),
    (lambda: sec(SR(1))^2-tan(SR(1))^2, 1),
    (lambda: sec(SR(1))*cos(SR(1)), 1),
    (lambda: csc(SR(1))*sin(SR(1)), 1),
    (lambda: exp(log(2)+log(3)), 6),
    (lambda: 4^(log(3)/log(2)), 9),
    (lambda: 9^(log(2)/log(3)), 4),
    (lambda: 27^(log(2)/log(3)), 8),
    (lambda: (1/2)^(log(1/3)/log(2)), 3),
    (lambda: log(sqrt(8))/log(sqrt(2)), 3),
    (lambda: log(sqrt(27))*2/log(3), 3),
    (lambda: log(4*sqrt(2))*2/log(2), 5),
    (lambda: log(pi^5)/log(pi), 5),
    (lambda: log(pi^2)-2*log(pi), 0),
    (lambda: log(5*e)-log(5), 1),
    (lambda: log(e^2/3)+log(3), 2),
    (lambda: log(6)/log(2)-log(3)/log(2), 1),
    (lambda: log(12)/log(2)-log(3)/log(2), 2),
    (lambda: log(10^20)/log(10), 20),
    (lambda: log(3^50)/log(9), 25),
    (lambda: log((10^20+39)^3)/log(10^20+39), 3),
    (lambda: abs(1-sqrt(SR(2)))+1-sqrt(SR(2)), 0),
    (lambda: abs(pi-4)+pi, 4),
    (lambda: abs(3-pi)-pi, -3),
    (lambda: max_symbolic(pi,3)-pi, 0),
    (lambda: max_symbolic(3,e), 3),
    (lambda: abs(1+I*sqrt(3)), 2),
    (lambda: (1+I*sqrt(3))^3, -8),
    (lambda: exp(I*pi/3)^3, -1),
    (lambda: exp(2*I*pi/5)^5, 1),
    (lambda: sqrt(2)*sqrt(3)*sqrt(6), 6),
    (lambda: (sqrt(3)+sqrt(2))*(sqrt(3)-sqrt(2)), 1),
    (lambda: sqrt(7+4*sqrt(3))-sqrt(3), 2),
    (lambda: sqrt(4+2*sqrt(3))-sqrt(3), 1),
    (lambda: (pi+1)^2-pi^2-2*pi, 1),
    (lambda: (pi+e)*(pi-e)-pi^2+e^2, 0),
    (lambda: (pi^2-1)/(pi-1)-pi, 1),
    (lambda: 1/(1+pi)+pi/(1+pi), 1),
    (lambda: (e^2-1)/(e-1)-e, 1),
    (lambda: sin(pi/12)*sin(5*pi/12)*4, 1),
    (lambda: heaviside(pi-3), 1)]
print([n for f, n in rows if Integer(f()) != n])
C = sum(cos(SR(i)) for i in range(1, 98))
for f in [lambda: coth(SR(30)),
    lambda: coth(SR(100)),
    lambda: coth(SR(300)),
    lambda: cosh(SR(30))/sinh(SR(30)),
    lambda: 1+csch(SR(30)),
    lambda: 1/(1-exp(SR(-60))),
    lambda: sum(cos(SR(i)) for i in range(1,98)),
    lambda: C-QQ(C.n(200).exact_rational())+3,
    lambda: (1+exp(SR(-50))+sqrt(2)+pi)^30,
    lambda: sum(tanh(SR(i)) for i in range(60,90)),
    lambda: (1+exp(SR(-50))+exp(SR(-51)))^30,
    lambda: log(log(e^e+exp(SR(-90)))),
    lambda: sqrt(log(2^64+1)/log(2)),
    lambda: sin(arcsin(SR(1)/3))*3+pi/10^30,
    lambda: floor(log(2^200+1)/log(2))+tanh(SR(90)),
    lambda: gamma(3+exp(SR(-90)))]:
    t = time.time()
    try: print("a value", Integer(f()))
    except TypeError: pass
    if time.time() - t > ${10 * scale}: print("slow", time.time() - t)
try: print("a ring", Zmod(coth(SR(300))))
except TypeError: print("done")
`], { encoding: "utf8", timeout: 120000 * scale });
  assert.equal(output, "[]\ndone\n");
});

test("seed 1215 logarithm differential against Sage 10.10", async t => {
  // Each line pins both Sage zero tests followed by their common input.
  const root = __dirname + "/../../";
  const rows = readFileSync(root + "test/sage-logforms-1215.txt", "utf8").trim().split("\n").map(line => {
    const [sage, input] = line.split(" ");
    assert.match(sage, /^(True|False)$/);
    return { input, sage };
  });
  assert.equal(rows.length, 324);
  assert.equal(rows.filter(r => r.sage === "True").length, 11);
  const fallback = ["log(2)*log(3)", "log(1+sqrt(2))-10^100*log(1+sqrt(3))"];
  const inputs = [...rows.map(r => r.input), ...fallback];
  const src = `import _sage_logforms as forms
zeros = []
def probe(e):
    equal = bool(e == 0)
    if equal:
        assert hash(e) == hash(0) and len({e, 0}) == 1, e
        assert {e:1}.get(0) == 1 and {0:1}.get(e) == 1, e
        # Every pair of certificates for zero must also agree directly.
        for other in zeros:
            assert bool(e == other) and bool(other == e), (e, other)
        zeros.append(e)
    print(forms.decide(e), e.is_zero(), equal)
` + inputs.map(s => "probe(SR(" + s + "))").join("\n");
  const answers = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src],
    { encoding: "utf8" }).trim().split("\n");
  assert.equal(answers.length, inputs.length);

  await t.test("no Sage True becomes False", () => {
    rows.forEach(({ sage, input }, i) => {
      if (sage === "True") assert.equal(answers[i], "True True True", input);
    });
  });

  await t.test("every changed answer has a certificate and an exact table row", () => {
    const expected: string[][] = [];
    rows.forEach(({ input, sage }, i) => {
      const [proof, zero, equal] = answers[i].split(" ");
      assert.match(proof, /^(True|False)$/, input);
      assert.equal(zero, proof, input);
      assert.equal(equal, proof, input);
      if (zero !== sage) expected.push([input, sage, zero]);
    });
    assert.equal(expected.length, 156);
    fallback.forEach((input, i) => {
      assert.equal(answers[rows.length + i], "None False False", input);
      expected.push([input, "False", "False"]);
    });
    const doc = readFileSync(root + "design/sage-deviations.md", "utf8");
    const table = doc.split("| Input | Sage 10.10 | Sagebrush | why |")[1].split("\n\n")[0];
    const actual = table.trim().split("\n").slice(1).map(line => {
      const match = /^\| `([^`]+)` \| (True|False) \| (True|False) \| .+ \|$/.exec(line);
      assert.ok(match, line);
      return match.slice(1);
    });
    assert.deepEqual(actual, expected);
  });
});
