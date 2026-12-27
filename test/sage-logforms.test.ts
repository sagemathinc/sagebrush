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
print(inverse_mod(floor(pi), 7), inverse_mod(Integer(log(243)/log(3)), 7))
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

test("an error bound that underflows certifies no integer", () => {
  // The rows Sage refuses, or answers and Sagebrush does not: test_integer_symbolic.deviations.md.
  // The two values are the proved signs of 1/u and of h*10^400, both positive.
  const output = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", `
h = Ei(SR(2)); u = h/10^400; d = 1/10^400
print([Integer(ceil(u)), Integer(floor(-u)), Integer(sgn(u))])
for f in [lambda: Integer(floor(5+u)), lambda: Integer(ceil(5+u)), lambda: Integer(floor(5-u)), lambda: Integer(ceil(5-u)),
          lambda: Integer(sgn(1/u)), lambda: Integer(sgn(h*10^400)), lambda: Integer(ceil(exp(-h*200))),
          lambda: Integer(ceil(u+1/10^400)), lambda: Integer(ceil(max_symbolic(u,-u))), lambda: ZZ(ceil(u)),
          lambda: Integer(floor((1+u)*(1-u))), lambda: round(pi, SR(1.0))]:
    try: print("a value", f())
    except TypeError: pass
print(Integer(log((1+2*d)^2)/log(1+2*d)), round(log(1+3*d)/log(1+2*d)), floor(log(1-d)/log(1+d)))
`], { encoding: "utf8", timeout: 120000 });
  assert.deepEqual(output.trim().split("\n"), ["[1, -1, 1]", "a value 1", "a value 1", "2 1 -2"]);
});

test("a sign the double's rounding error can change is not an integer by that double", () => {
  // a is about 8.3e-20 and b about 2.2e-12; their doubles are negative, and Sage 10.10 gives -1 for the second sign.
  const output = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", `
a = log_gamma(SR(12)/7) - SR(-927477919239894954)/SR(10)^19
b = (gamma(SR(68)/11)-gamma(SR(89)/9))*zeta(SR(30)/4) - SR(-28422277127197437)/SR(10)^11
for w, s in [(a, 1), (-a, -1), (b, 1), (-b, -1)]:
    for f, v in [(lambda: Integer(sgn(w)), s), (lambda: ZZ(3+2*sgn(w)), 3+2*s)]:
        try: print("ok" if f() == v else "wrong")
        except TypeError: print("ok")
    print([int(sgn(w)) == s, Integer(floor(w)) == min(s, 0), Integer(ceil(w)) == max(s, 0)])
`], { encoding: "utf8", timeout: 120000 });
  assert.deepEqual(output.trim().split("\n"), Array(4).fill(["ok", "ok", "[True, True, True]"]).flat());
});

test("a function sampled at the ends of a large error decides no integer", () => {
  // Values at 700 digits (mpmath). Of the first six, Sage 10.10 has 9 and 1 for the fourth and fifth, the wrong -1
  // for the third, and refuses the others.
  // The last rows: a logarithm, an exponential integral and psi next to a pole that a double cannot place.
  const output = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", `
h = Ei(SR(2)); P = polylog(3, SR(1/3))
d = P - 348827861154840084214251935386992855366245374526549909880307/10^60
c = h - 348623249993691/70368744177664
for f, v in [(lambda: sgn(cos(10^20*h)), -1), (lambda: sgn(sin(h^23)), 1), (lambda: sgn(sin(2^56*h)), 1),
             (lambda: floor(10*cos(10^23*P)), 9), (lambda: ceil(tan(9497726916278963818730*P)), 1),
             (lambda: 5+sgn(cos(1847007092574568*h)), 6), (lambda: sgn(real_part(exp(I*10^20*h))), -1),
             (lambda: sgn(log(e^(I*h))/I), -1), (lambda: sgn(log_gamma(SR(-15)/2)), None), (lambda: sgn(lambert_w(SR(-7))), None),
             (lambda: sgn(e^(I*40436210554680288414*c)+e^(-I*40436210554680288414*c)), -1),
             (lambda: sgn(2^(I*8*10^18*c)+2^(-I*8*10^18*c)), -1), (lambda: ZZ(floor(h)), None), (lambda: ZZ(sgn(h)), 1), (lambda: sgn(log(d)), -1), (lambda: floor(1/2+Ei(d)/500), 0), (lambda: floor(psi(-10^16*P)), 29)]:
    try: print("ok" if Integer(f()) == v else "wrong")
    except TypeError: print("ok")
print([Integer(floor(10*sin(100*h))), Integer(ceil(tan(1000*P))), Integer(floor(log(10^15*h))), Integer(floor(h^10))])
`], { encoding: "utf8", timeout: 120000 });
  assert.deepEqual(output.trim().split("\n"), [...Array(17).fill("ok"), "[-9, 1, 36, 8907697]"]);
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
    if time.time() - t > ${30 * scale}: print("slow", time.time() - t)
try: print("a ring", Zmod(coth(SR(300))))
except TypeError: print("done")
`], { encoding: "utf8", timeout: 120000 * scale });
  assert.equal(output, "[]\ndone\n");
});

test("erf, gamma, arg, parts and saturating functions: the integers Sage 10.10 misses, in bounded time", () => {
  // Each value is proved in test_integer_symbolic.deviations.md; Sage refuses the input or rounds it.
  const scale = Number(process.env.SAGEBRUSH_TIME_SCALE) || 1;
  const rows: [string, number | string][] = [
    ["Integer(floor(erfc(-SR(10^2))))", 1],
    ["floor(erf(SR(10^20)))", 0],
    ["ceil(1/cosh(SR(10^30)))", 1],
    ["int(erf(SR(10^30)))", 0],
    ["int(5*tanh(SR(10^30)))", 4],
    ["ceil(erfc(-pi)+erfc(pi)+(-2))", 0],
    ["int(erf(SR(10^2)))", 0],
    ["floor(erfc(-SR(10^6)))", 1],
    ["int(erfc(-SR(10^20)))", 1],
    ["floor(erf(SR(12))+exp(SR(-200)))", 0],
    ["ceil(sech(SR(10^30)))", 1],
    ["ceil(erfc(SR(2)/3)+erf(SR(2)/3)-1+(-3))", -3],
    ["ceil(erfc(SR(2)/3)+erf(SR(2)/3)-1+(0))", 0],
    ["ceil(erfc(SR(2)/3)+erf(SR(2)/3)-1+(4))", 4],
    ["floor(erf(SR(10^6)))", 0],
    ["floor(erfc(-SR(10^30)))", 1],
    ["floor(erfc(-SR(10^2)))", 1],
    ["floor(erf(SR(10^30)))", 0],
    ["floor(5*tanh(SR(10^30)))", 4],
    ["ceil(erf(sqrt(2))+erfc(sqrt(2)))", 1],
    ["floor(2*erf(e)+2*erfc(e))", 2],
    ["floor(erf(SR(10^2)))", 0],
    ["floor(erfc(-SR(10^20)))", 1],
    ["ceil(erfc(SR(2)/3)+erf(SR(2)/3)-1+(-7))", -7],
    ["ceil(erfc(SR(2)/3)+erf(SR(2)/3)-1+(-2))", -2],
    ["ceil(erfc(SR(2)/3)+erf(SR(2)/3)-1+(1))", 1],
    ["ceil(erfc(SR(2)/3)+erf(SR(2)/3)-1+(9))", 9],
    ["Integer(erf(SR(1))+erfc(SR(1))+-7)", -6],
    ["Integer(erf(SR(1))+erfc(SR(1))+-2)", -1],
    ["Integer(erf(SR(1))+erfc(SR(1))+1)", 2],
    ["ZZ(erf(SR(1))+erfc(SR(1))+4)", 5],
    ["Integer(erf(SR(1))+erfc(SR(1))+9)", 10],
    ["ceil(erfc(SR(100))+erf(SR(100)))", 1],
    ["Integer(gamma(SR(1)/3+1)/gamma(SR(1)/3)*3)", 1],
    ["Integer(gamma(SR(1)/4-2)/gamma(SR(1)/4)*21)", 16],
    ["Integer(gamma(SR(3)/7+3)/gamma(SR(3)/7)*343)", 510],
    ["ceil(gamma(SR(5)/6)*gamma(1-SR(5)/6)*sin(pi*5/6)/pi)", 1],
    ["Integer(factorial(SR(5)/6)/gamma(SR(5)/6)*6)", 5],
    ["floor(gamma(SR(1)/6)*gamma(1-SR(1)/6)*sin(pi*1/6)/pi)", 1],
    ["ZZ(gamma(SR(1)/6-2)/gamma(SR(1)/6)*55)", 36],
    ["Integer(gamma(SR(3)/4)*gamma(1-SR(3)/4)*sin(pi*3/4)/pi)", 1],
    ["Integer(gamma(SR(2)/3+1)/gamma(SR(2)/3)*3)", 2],
    ["Integer(gamma(SR(1)/10-2)/gamma(SR(1)/10)*171)", 100],
    ["Integer(gamma(pi+1)/gamma(pi)/pi)", 1],
    ["Integer(imag_part(log(-I*pi))/arg(-I*pi))", 1],
    ["Integer(arg(exp(2*I)))", 2],
    ["Integer(real_part(exp(I))^2+imag_part(exp(I))^2)", 1],
    ["floor(sqrt(3+2*sqrt(2))-sqrt(2))", 1],
    ["Integer(ceil(tanh(-SR(10^2))))", 0],
    ["Integer(floor(-2-exp(-SR(10^6))))", -3],
    ["floor(tanh(SR(10^6))^3)", 0],
    ["ceil(sqrt(1+exp(-SR(10^6))))", 2],
    ["Integer(floor(tanh(SR(10^20))))", 0],
    ["Integer(ceil(coth(SR(10^20))))", 2],
    ["ceil(erfc(SR(10^20)))", 1],
    ["int(tanh(-SR(10^20)))", 0],
    ["floor(5*tanh(SR(10^20)))", 4],
    ["ceil(2-3*erfc(SR(10^20)))", 2],
    ["int(tanh(SR(10^20))^3)", 0],
    ["Integer(ceil(exp(exp(-SR(10^20)))))", 2],
    ["Integer(floor(erfc(SR(10^30))))", 0],
    ["floor(csch(-SR(10^30)))", -1],
    ["ceil(3+exp(-SR(10^30)))", 4],
    ["Integer(floor(2-3*erfc(SR(10^30))))", 1],
    ["Integer(2*erf(e)+2*erfc(e))", 2],
    ["Integer(gamma(SR(1)/4+1)/gamma(SR(1)/4)*4)", 1],
    ["Integer(gamma(SR(2)/5-2)/gamma(SR(2)/5)*24)", 25],
    ["Integer(gamma(SR(5)/6+3)/gamma(SR(5)/6)*216)", 935],
    ["ceil(gamma(SR(1)/6)*gamma(1-SR(1)/6)*sin(pi*1/6)/pi)", 1],
    ["Integer(factorial(SR(1)/6)/gamma(SR(1)/6)*6)", 1],
    ["floor(gamma(SR(3)/4)*gamma(1-SR(3)/4)*sin(pi*3/4)/pi)", 1],
    ["ZZ(gamma(SR(3)/4-2)/gamma(SR(3)/4)*5)", 16],
    ["Integer(gamma(SR(1)/7)*gamma(1-SR(1)/7)*sin(pi*1/7)/pi)", 1],
    ["Integer(gamma(SR(1)/10+1)/gamma(SR(1)/10)*10)", 1],
    ["Integer(imag_part(log(I*e))/arg(I*e))", 1],
    ["Integer(arg(sqrt(3)+I)*6/pi)", 1],
    ["Integer(exp(log(SR(-3))))", -3],
    ["ceil(sqrt(3+2*sqrt(2))-sqrt(2))", 1],
    ["Integer(cosh(SR(2))^2-sinh(SR(2))^2)", 1],
    ["Integer(sum(cos(2*pi*k/11) for k in range(11)))", 0],
    ["int(5*tanh(SR(10^2)))", 4],
    ["ceil(tanh(-SR(10^6)))", 0],
    ["floor(1/(1+exp(-SR(10^6))))", 0],
    ["Integer(ceil(sech(SR(10^20))))", 1],
    ["floor(-2-exp(-SR(10^20)))", -3],
    ["int(1/(1+exp(-SR(10^20))))", 0],
    ["Integer(ceil(sqrt(1+exp(-SR(10^20)))))", 2],
    ["ceil(coth(SR(10^30)))", 2],
    ["ceil(exp(exp(-SR(10^30))))", 2],
    ["Integer(erf(SR(-1))+erf(SR(1))+(-7))", -7],
    ["Integer(erf(SR(-1))+erf(SR(1))+(-2))", -2],
    ["Integer(erf(SR(-1))+erf(SR(1))+(1))", 1],
    ["Integer(erf(SR(-1))+erf(SR(1))+(9))", 9],
    ["Integer(gamma(SR(1)/3)*gamma(1-SR(1)/3)*sin(pi*1/3)/pi)", 1],
    ["Integer(gamma(SR(2)/5+1)/gamma(SR(2)/5)*5)", 2],
    ["Integer(gamma(SR(3)/7-2)/gamma(SR(3)/7)*44)", 49],
    ["Integer(gamma(SR(1)/6+3)/gamma(SR(1)/6)*216)", 91],
    ["ceil(gamma(SR(3)/4)*gamma(1-SR(3)/4)*sin(pi*3/4)/pi)", 1],
    ["Integer(factorial(SR(3)/4)/gamma(SR(3)/4)*4)", 3],
    ["floor(gamma(SR(1)/7)*gamma(1-SR(1)/7)*sin(pi*1/7)/pi)", 1],
    ["ZZ(gamma(SR(1)/7-2)/gamma(SR(1)/7)*78)", 49],
    ["Integer(gamma(SR(2)/3)*gamma(1-SR(2)/3)*sin(pi*2/3)/pi)", 1],
    ["Integer(gamma(SR(1)/4)*gamma(SR(3)/4)/(pi*sqrt(2)))", 1],
    ["ZZ(arg(1+I*sqrt(3))*3/pi)", 1],
    ["Integer(arg(-pi)/pi)", 1],
    ["floor(exp(log(SR(-3))))", -3],
    ["Integer(sqrt(SR(2))*sqrt(SR(3))-sqrt(SR(6))+4)", 4],
    ["floor(sum(cos(2*pi*k/11) for k in range(11)))", 0],
    ["floor(tanh(SR(10^2)))", 0],
    ["ceil(coth(SR(10^2)))", 2],
    ["int(tanh(SR(10^6)))", 0],
    ["Integer(ceil(3+exp(-SR(10^6))))", 4],
    ["Integer(ceil(exp(-SR(10^20))))", 1],
    ["ceil(1/sinh(SR(10^20)))", 1],
    ["Integer(floor(-2-exp(-SR(10^30))))", -3],
    ["ceil(sqrt(1+exp(-SR(10^30))))", 2],
    ["Integer(erfc(-pi)+erfc(pi)+(-3))", -1],
    ["Integer(erfc(-pi)+erfc(pi)+(0))", 2],
    ["Integer(erfc(-pi)+erfc(pi)+(4))", 6],
    ["Integer((erf(SR(3))+erfc(SR(3)))^5)", 1],
    ["floor(gamma(SR(1)/3)*gamma(1-SR(1)/3)*sin(pi*1/3)/pi)", 1],
    ["ZZ(gamma(SR(1)/3-2)/gamma(SR(1)/3)*10)", 9],
    ["Integer(gamma(SR(1)/4)*gamma(1-SR(1)/4)*sin(pi*1/4)/pi)", 1],
    ["Integer(gamma(SR(3)/7+1)/gamma(SR(3)/7)*7)", 3],
    ["Integer(gamma(SR(5)/6-2)/gamma(SR(5)/6)*7)", 36],
    ["Integer(gamma(SR(3)/4+3)/gamma(SR(3)/4)*64)", 231],
    ["ceil(gamma(SR(1)/7)*gamma(1-SR(1)/7)*sin(pi*1/7)/pi)", 1],
    ["Integer(factorial(SR(1)/7)/gamma(SR(1)/7)*7)", 1],
    ["floor(gamma(SR(2)/3)*gamma(1-SR(2)/3)*sin(pi*2/3)/pi)", 1],
    ["ZZ(gamma(SR(2)/3-2)/gamma(SR(2)/3)*4)", 9],
    ["Integer(gamma(SR(1)/10)*gamma(1-SR(1)/10)*sin(pi*1/10)/pi)", 1],
    ["floor(gamma(SR(1)/4)*gamma(SR(3)/4)/(pi*sqrt(2)))", 1],
    ["Integer(2*arg(-I*pi)/pi)", -1],
    ["Integer(imag_part(log(-I*sqrt(2)))/arg(-I*sqrt(2)))", 1],
    ["Integer(arg(exp(I)))", 1],
    ["Integer(conjugate(sqrt(2)+I)*(sqrt(2)+I))", 3],
    ["ceil(exp(log(SR(-3))))", -3],
    ["Integer((log(SR(-e))-1)/(I*pi))", 1],
    ["ceil(sum(cos(2*pi*k/11) for k in range(11)))", 0],
    ["Integer((2+sqrt(3))^4+(2-sqrt(3))^4)", 194],
    ["Integer((7+5*sqrt(2))^(SR(1)/3)-sqrt(2))", 1],
    ["floor(tanh(SR(10^2))^3)", 0],
    ["Integer(ceil(coth(SR(10^6))))", 2],
    ["floor(5*tanh(SR(10^6)))", 4],
    ["Integer(ceil(exp(exp(-SR(10^6)))))", 2],
    ["ceil(1/cosh(SR(10^20)))", 1],
    ["floor(csch(-SR(10^20)))", -1],
    ["ceil(3+exp(-SR(10^20)))", 4],
    ["ceil(exp(-SR(10^30)))", 1],
    ["Integer(ceil(1/sinh(SR(10^30))))", 1],
    ["floor(1/(1+exp(-SR(10^30))))", 0],
    ["Integer(erf(SR(1))+erfc(SR(1))+-3)", -2],
    ["Integer(erf(SR(1))+erfc(SR(1))+0)", 1],
    ["floor((erf(SR(3))+erfc(SR(3)))^5)", 1],
    ["ceil(gamma(SR(1)/3)*gamma(1-SR(1)/3)*sin(pi*1/3)/pi)", 1],
    ["Integer(factorial(SR(1)/3)/gamma(SR(1)/3)*3)", 1],
    ["floor(gamma(SR(1)/4)*gamma(1-SR(1)/4)*sin(pi*1/4)/pi)", 1],
    ["Integer(gamma(SR(2)/5)*gamma(1-SR(2)/5)*sin(pi*2/5)/pi)", 1],
    ["Integer(gamma(SR(5)/6+1)/gamma(SR(5)/6)*6)", 5],
    ["Integer(gamma(SR(1)/7+3)/gamma(SR(1)/7)*343)", 120],
    ["ceil(gamma(SR(2)/3)*gamma(1-SR(2)/3)*sin(pi*2/3)/pi)", 1],
    ["Integer(factorial(SR(2)/3)/gamma(SR(2)/3)*3)", 2],
    ["floor(gamma(SR(1)/10)*gamma(1-SR(1)/10)*sin(pi*1/10)/pi)", 1],
    ["ceil(gamma(SR(1)/4)*gamma(SR(3)/4)/(pi*sqrt(2)))", 1],
    ["Integer(2*arg(I*e)/pi)", 1],
    ["Integer((sqrt(5)+1)*(sqrt(5)-1))", 4],
    ["floor((7+5*sqrt(2))^(SR(1)/3)-sqrt(2))", 1],
    ["ceil(tanh(-SR(10^2)))", 0],
    ["floor(-2-exp(-SR(10^6)))", -3],
    ["floor(tanh(SR(10^20)))", 0],
    ["ceil(coth(SR(10^20)))", 2],
    ["ceil(exp(exp(-SR(10^20))))", 2],
    ["floor(erfc(SR(10^30)))", 0],
    ["floor(2-3*erfc(SR(10^30)))", 1],
    ["Integer(gamma(SR(1)/3+3)/gamma(SR(1)/3)*27)", 28],
    ["ceil(gamma(SR(1)/4)*gamma(1-SR(1)/4)*sin(pi*1/4)/pi)", 1],
    ["Integer(factorial(SR(1)/4)/gamma(SR(1)/4)*4)", 1],
    ["floor(gamma(SR(2)/5)*gamma(1-SR(2)/5)*sin(pi*2/5)/pi)", 1],
    ["Integer(gamma(SR(3)/7)*gamma(1-SR(3)/7)*sin(pi*3/7)/pi)", 1],
    ["Integer(gamma(SR(1)/6+1)/gamma(SR(1)/6)*6)", 1],
    ["Integer(gamma(SR(2)/3+3)/gamma(SR(2)/3)*27)", 80],
    ["ceil(gamma(SR(1)/10)*gamma(1-SR(1)/10)*sin(pi*1/10)/pi)", 1],
    ["Integer(factorial(SR(1)/10)/gamma(SR(1)/10)*10)", 1],
    ["Integer(gamma(SR(1)/3)*gamma(SR(2)/3)*sqrt(3)/pi)", 2],
    ["ceil((7+5*sqrt(2))^(SR(1)/3)-sqrt(2))", 1],
    ["ceil(sech(SR(10^20)))", 1],
    ["floor(tanh(SR(10^20))^3)", 0],
    ["ceil(sqrt(1+exp(-SR(10^20))))", 2],
    ["ceil(erfc(SR(10^30)))", 1],
    ["ceil(2-3*erfc(SR(10^30)))", 2],
    ["Integer(erf(SR(-1))+erf(SR(1))+(-3))", -3],
    ["Integer(erf(SR(-1))+erf(SR(1))+(0))", 0],
    ["Integer(erf(SR(-1))+erf(SR(1))+(4))", 4],
    ["Integer(gamma(SR(1)/4+3)/gamma(SR(1)/4)*64)", 45],
    ["ceil(gamma(SR(2)/5)*gamma(1-SR(2)/5)*sin(pi*2/5)/pi)", 1],
    ["Integer(factorial(SR(2)/5)/gamma(SR(2)/5)*5)", 2],
    ["floor(gamma(SR(3)/7)*gamma(1-SR(3)/7)*sin(pi*3/7)/pi)", 1],
    ["Integer(gamma(SR(3)/4+1)/gamma(SR(3)/4)*4)", 3],
    ["Integer(gamma(SR(1)/10+3)/gamma(SR(1)/10)*1000)", 231],
    ["Integer(gamma(1+sqrt(2))/gamma(sqrt(2))/sqrt(2))", 1],
    ["floor(gamma(SR(1)/3)*gamma(SR(2)/3)*sqrt(3)/pi)", 2],
    ["Integer(2*arg(-I*sqrt(2))/pi)", -1],
    ["Integer(sin(SR(1))^2+cos(SR(1))^2)", 1],
    ["Integer((1+sqrt(5))^3/8-((1+sqrt(5))/2*2+1)+0)", 0],
    ["Integer(max_symbolic(SR(3),e))", 3],
    ["floor(5*tanh(SR(10^2)))", 4],
    ["ceil(3+exp(-SR(10^6)))", 4],
    ["ceil(exp(-SR(10^20)))", 1],
    ["ceil(tanh(-SR(10^20)))", 0],
    ["floor(1/(1+exp(-SR(10^20))))", 0],
    ["floor(-2-exp(-SR(10^30)))", -3],
    ["Integer(erfc(-pi)+erfc(pi)+(-7))", -5],
    ["Integer(erfc(-pi)+erfc(pi)+(1))", 3],
    ["Integer(erfc(-pi)+erfc(pi)+(9))", 11],
    ["Integer(gamma(SR(2)/5+3)/gamma(SR(2)/5)*125)", 168],
    ["ceil(gamma(SR(3)/7)*gamma(1-SR(3)/7)*sin(pi*3/7)/pi)", 1],
    ["Integer(factorial(SR(3)/7)/gamma(SR(3)/7)*7)", 3],
    ["floor(gamma(SR(5)/6)*gamma(1-SR(5)/6)*sin(pi*5/6)/pi)", 1],
    ["Integer(gamma(SR(1)/7+1)/gamma(SR(1)/7)*7)", 1],
    ["ceil(gamma(SR(1)/3)*gamma(SR(2)/3)*sqrt(3)/pi)", 2],
    ["floor(tanh(SR(10^6)))", 0],
    ["ceil(coth(SR(10^6)))", 2],
    ["ceil(exp(exp(-SR(10^6))))", 2],
    ["floor(erfc(SR(10^20)))", 0],
    ["floor(2-3*erfc(SR(10^20)))", 1],
    ["ceil(1/sinh(SR(10^30)))", 1],
    ["Integer(arctan(SR(2))+arctan(SR(1)/2)-pi/2)", 0],
    ["Integer((arctan(SR(1)/2)+arctan(SR(1)/3))*4/pi)", 1],
    ["Integer(arctan(SR(2))/pi+arctan(SR(1)/2)/pi+1/2)", 1],
    ["Integer(arctan(tan(SR(1))))", 1],
    ["Integer(floor(imag_part(gamma(2+I))*10^8))", "TypeError"],
    ["Integer(abs((-1)^(SR(1)/3)+(-1)^(-SR(1)/3)))", 1],
    ["Integer(floor((sqrt(3+2*sqrt(2))-sqrt(2))*(gamma(SR(1)/3)*gamma(SR(2)/3)*sqrt(3)/pi)))", 2],
    ["Integer(arctan(SR(1)/2)*4/pi+arctan(SR(1)/3)*4/pi+log(3+2*sqrt(2))/log(1+sqrt(2)))", 3],
    ["Integer(arctanh(tanh(SR(2))))", 2],
    ["Integer((arctan(SR(2))+arctan(SR(3)))*4/pi)", 3],
    ["floor((arctan(SR(2))+arctan(SR(3)))*4/pi)", 3],
    ["Integer((16*arctan(SR(1)/5)-4*arctan(SR(1)/239))/pi)", 1],
    ["ceil((16*arctan(SR(1)/5)-4*arctan(SR(1)/239))/pi)", 1],
    ["floor((arctan(SR(2))+arctan(SR(3)))*4/pi-exp(-SR(60)))", 2],
    ["Integer((48*arctan(SR(1)/18)+32*arctan(SR(1)/57)-20*arctan(SR(1)/239))/pi)", 1],
    ["Integer((arctan(SR(2))+arctan(SR(3))+2*pi)*4/pi)", 11],
    ["Integer(log_gamma(SR(1)/2)*2/log(pi))", 1],
    ["ceil(log_gamma(SR(1)/2)*2/log(pi))", 1],
    ["Integer(16*sin(pi/9)*sin(2*pi/9)*sin(4*pi/9)/sqrt(3)*2)", 4],
    ["int(16*sin(pi/9)*sin(2*pi/9)*sin(4*pi/9)/sqrt(3)*2)", 4],
    ["Integer(8*sin(pi/7)*sin(2*pi/7)*sin(3*pi/7)/sqrt(7))", 1],
    ["Integer(32*sin(pi/11)*sin(2*pi/11)*sin(3*pi/11)*sin(4*pi/11)*sin(5*pi/11)/sqrt(11))", 1],
    ["Integer(prod(2*sin(pi*k/13) for k in range(1,7))/sqrt(13))", 1],
    ["Integer((tan(3*pi/11)+4*sin(2*pi/11))/sqrt(11))", 1],
    ["Integer(beta(SR(1)/3,SR(2)/3)*sqrt(3)/(2*pi))", 1],
    ["Integer(beta(SR(1)/2,SR(1)/2)/pi)", 1],
    ["Integer(beta(SR(-1)/2,SR(3)/2)/pi)", -1],
    ["floor(zeta(SR(900)))", 1],
    ["ceil(zeta(SR(900)))", 2],
    ["int(3-(zeta(SR(900))-1))", 2],
    ["Integer(floor(sum(erf(SR(k)/7) for k in range(1,98))))", 93],
    ["Integer(exp(SR(1)/2*log(zeta(SR(3))^2))/zeta(SR(3)))", 1],
    ["Integer(gamma(SR(-1)/3)^2/exp(SR(1)/2*log(gamma(SR(-1)/3)^4)))", 1],
    ["Integer(beta(SR(-1)/2,SR(-1)/2))", 0],
    ["beta(SR(1)/2,SR(-1)/2)", 0],
    ["round(zeta(SR(3))/2/zeta(SR(3))+zeta(SR(5)/3)-zeta(SR(5)/3))", 0],
    ["Integer(floor(zeta(SR(5)/2)-zeta(SR(5)/2)+zeta(SR(3))))", 1],
    // (an infinite value stays symbolic; round() needs more than a double)
    ["floor(tan(pi/2))", "floor(Infinity)"],
    ["ceil(tan(pi/2))", "ceil(Infinity)"],
    ["floor(x+tan(pi/2))", "floor(Infinity)"],
    ["int(tan(pi/2))", "ValueError"],
    ["round(tan(pi/2))", "ValueError"],
    ["Integer(tan(pi/2))", "TypeError"],
    ["floor(sec(pi/2))", "floor(Infinity)"],
    ["floor(cot(SR(0)))", "floor(Infinity)"],
    ["floor(csc(pi))", "floor(Infinity)"],
    ["floor(gamma(SR(0)))", "floor(Infinity)"],
    ["ceil(zeta(SR(1)))", "ceil(Infinity)"],
    ["[floor(tan(k*pi/4)) for k in range(4)]", "[0, 1, floor(Infinity), -1]"],
    ["floor(tan(x)).subs(x=pi/2)", "floor(Infinity)"],
    ["round(SR(10)^11*elliptic_kc(SR(999999)/SR(1000000)))", "ValueError"],
    ["round(SR(10)^10*elliptic_kc(1-SR(10)^(-9)))", "ValueError"],
    ["round(psi(-3+SR(10)^(-9)))", "ValueError"],
    ["math.floor(x)", "TypeError"],
    ["round(x)", "ValueError"],
    ["math.trunc(10^17*zeta(SR(3)))", "120205690315959428"],
    ["Integer(abs(2*exp(I*log(SR(2)))))", 2],
    // (the parts of a complex constant are doubles; Sage 10.10 says False for every comparison of this one)
    ["[bool(real_part(gamma(1+I))>0),bool(real_part(gamma(1+I))<1/2),bool(real_part(gamma(1+I))>=1)]", "[True, True, False]"],
    ["sorted([SR(3),real_part(gamma(1+I)),SR(-3)]).index(SR(3))", 2],
    // (an integer by its form is the nearest one to its double, 23.999999999999996)
    ["Integer(factorial(abs(floor(Ei(SR(2))))))", 24],
    ["int(factorial(abs(floor(Ei(SR(2))))))", 24],
    // (int, math.floor and math.ceil by proof, where Sage 10.10 rounds: 1, 3, 4, 4, 4, 1, 1, -4, -3)
    ["math.floor(log((SR(9)/7)^2)/log(SR(9)/7))", 2],
    ["math.ceil(log((SR(6)/5)^2)/log(SR(6)/5))", 2],
    ["int(3+erf(SR(9)))", 3],
    ["math.floor(3+erf(SR(9)))", 3],
    ["floor(3+erf(SR(9)))", 3],
    ["math.ceil(coth(SR(27)))", 2],
    ["math.ceil(zeta(SR(81)))", 2],
    ["math.floor(arg(sinh(conjugate(log(SR(-2))))))", 3],
    ["math.ceil(arg(sinh(conjugate(log(SR(-2))))))", 4],
    // (0: the parts of a constant are exact, though the double of this one is -1.2e-17; a float is no integer here)
    ["ZZ(floor(imag_part(tanh(log(SR(-5)))))^2)", 0],
    ["ZZ(floor(imag_part(coth(log(SR(-5))))))", 0],
    ["ZZ(SR(2.0))", "TypeError"],
    ["Integer(SR(2.0))", "TypeError"],
    ["Integer(floor(imag_part(tanh(log(SR(-5))))))", 0],
    ["Zmod(SR(5.0)).order()", 5],
    ["Mod(3,7)^SR(5.0)", 5],
    ["Zmod(SR(5.5))", "TypeError"],
    // (a product: its error bound is the product rule's)
    ["Integer(floor(polylog(3,SR(1)/2)*1000))", 537],
    ["Integer(floor(4-polylog(3,SR(1)/2)/10^16))", "TypeError"],
    ["power_mod(3, abs(floor((psi(pi+1)-psi(pi))*pi)), 11)", "TypeError"],
    ["inverse_mod(5, floor(lambert_w(7*exp(SR(7)))))", "TypeError"],
    ["Mod(3, 12) % floor(Ei(SR(2)))", "TypeError"],
    ["GF(floor(Ei(SR(2))), 'a')", "TypeError"],
    // (0 and 15!, as in Sage: the parts are exact)
    ["Integer(imag_part(exp(SR(7) + 7*I*pi)))", 0],
    ["Integer(factorial(floor(imag_part(exp(SR(7)/5 + 9*I*pi)) + 15)))", 1307674368000],
    ["Integer(SR(2.5))", "TypeError"],
    ["Integer(SR(2.9999999))", "TypeError"],
  ];
  // (the first two ran for minutes, the others are near misses and values without a proof;
  // the parts in the third and fourth are the double 3.0, which is refused,
  // and the seventh is a function of a complex number, with doubles only)
  const timed = ["Integer(floor(gamma(SR(1)/3)*gamma(SR(2)/3)*sqrt(3)/pi))", "Integer(ceil(gamma(SR(1)/4)*gamma(SR(3)/4)/(pi*sqrt(2))))",
    "Integer(real_part(3+exp(SR(-90))))", "Integer(imag_part(I*(3-exp(SR(-90)))))", "Integer(gamma(SR(1)/3)*gamma(SR(2)/3)*sqrt(3)/pi+exp(SR(-100)))",
    "Integer(cos(SR(10)^-9)^1000)", "Integer(floor(abs(gamma(1+I))^2*sinh(pi)/pi))",
    "Integer(sum(zeta(SR(k)+1/2)-zeta(SR(k)+1/2)*(1+exp(-SR(300))) for k in range(1,20)))", "int(abs(gamma(1+I))^2*sinh(pi)/pi)", "Integer(sum(cos(SR(i)) for i in range(1, 41))^2)",
    "Integer(tan(arctanh(log(SR(-6))+pi)))", "Integer(1/(I^(log(SR(1)/243)/log(SR(3)))+I))"];
  const output = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", `
import time, math
def value(f):
    try: return str(f())
    except (TypeError, ValueError) as e: return type(e).__name__
print([(l, value(f)) for l, f, n in [${rows.map(([s, n]) => `("${s}", lambda: ${s}, "${n}")`).join(", ")}] if value(f) != n])
times = []
for f in [${timed.map(s => `lambda: ${s}`).join(", ")}]:
    t = time.time()
    v = value(f)
    times.append(time.time() - t)
    print(v)
# the bound is a count: no conversion does more than one budget of work, whatever the clock says
import _sage_constants as c
spend, most = c._Reader.spend, 0
def counted(self, n):
    global most
    try: spend(self, n)
    finally: most = max(most, self.work - n)
c._Reader.spend = counted
evaluations = 0
call = c._call
def counted_call(*a):
    global evaluations
    evaluations += a[0] == "enclose_ball"
    return call(*a)
c._call = counted_call
for f in [${timed.map(s => `lambda: ${s}`).join(", ")}]:
    evaluations = 0
    value(f)
    if evaluations > 400: print("evaluations", evaluations)
print("counted" if 0 < most <= c._WORK else most)
print("slow" if max(times) > ${15 * scale} else "in time")
import mpmath
for f in [lambda: Zmod(mpmath.mpf(7)), lambda: Integers(mpmath.mpf(7)), lambda: Zmod(mpmath.mpf(7.5)), lambda: GF(mpmath.mpf(7))]: print(value(f))
`], { encoding: "utf8", timeout: 120000 * scale });
  assert.equal(output, ["[]", "2", "1", ...Array(6).fill("TypeError"), "1", ...Array(3).fill("TypeError"), "counted", "in time",
    "Ring of integers modulo 7", "Ring of integers modulo 7", "TypeError", "TypeError", ""].join("\n"));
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
