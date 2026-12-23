# test_integer_symbolic: recorded deviations from Sage 10.10

test_integer_symbolic.out is Sage 10.10's output, verbatim. The inputs below
were left out of it. `test/sage-logforms.test.ts` pins
them.

`Integer(x)` of an exact constant returns n only when x - n is proved to be
zero; the numerical value only proposes n. An unproved integer is a
TypeError, with two exceptions that use a double, as `int(float(x))` did:
a `floor`, `ceil` or `sgn` of a constant that has no enclosure here
(`Integer(floor(Ei(SR(2)))^2)` is 16), and a constant that contains a float.
When the rounding error of such a double could change its floor, ceiling or
sign, the input is converted as a whole, by the same `int(float(x))`.
`ZZ(x)`, and a symbolic exponent or modulus of `power_mod`, `inverse_mod` and
`%`, never use a double: `ZZ(SR(2.0))` is a TypeError, and 2 in Sage.

| input | Sage 10.10 | Sagebrush | proof |
|---|---|---|---|
| `Integer(log(b^k)/log(b))`: b=6, k=12; b=7 and 8, k=11,12; b=9 and 10, k=10,11,12; b=11 and 12, k=2..12 (33 of the 132 pairs with b=2..12, k=1..12) | TypeError | k | log(b^k) = k*log(b) for b > 0, and log(b) is not 0 |
| `Integer(log(2^1000)/log(2))` | TypeError | 1000 | the same |
| `Integer(log(1/8)/log(2))`, `Integer(log(8)/log(1/2))` | TypeError | -3 | 1/8 = 2^-3 and 8 = (1/2)^-3 |
| `Integer(log(9)/log(sqrt(3)))` | TypeError | 4 | 9 = sqrt(3)^4 |
| `Integer(log(6)/log(2) - log(3)/log(2))` | TypeError | 1 | log(6) = log(2) + log(3) |
| `Integer(log(6) - log(2) - log(3))` | TypeError | 0 | the same |
| `Integer((sqrt(2)+1)*(sqrt(2)-1))` | TypeError | 1 | 2 - 1 = 1 |
| `Integer(sqrt(3+2*sqrt(2)) - sqrt(2))` | TypeError | 1 | (1+sqrt(2))^2 = 3+2*sqrt(2), and 1+sqrt(2) > 0 |
| `Integer((1+sqrt(5))/2*(sqrt(5)-1)/2)` | TypeError | 1 | (5 - 1)/4 = 1 |
| `Integer(sin(1)^2 + cos(1)^2)` | TypeError | 1 | the Pythagorean identity |

## Nested forms

A subexpression that is proved to be a rational number is replaced by it, and
the whole is compared as a quotient of sums of powers of e, exp(I), roots of
integers, pi and logarithms. Sage refuses the inputs below. Each value follows
from the identities named.

| identities | inputs and values |
|---|---|
| sin^2 + cos^2 = 1, cosh^2 - sinh^2 = 1, sec^2 - tan^2 = 1, double angles, reciprocals | `tanh(arctanh(SR(1)/3))*3` = 1, `cosh(SR(1))^2-sinh(SR(1))^2` = 1, `cosh(SR(30))^2-sinh(SR(30))^2` = 1, `cosh(SR(3))^2-sinh(SR(3))^2` = 1, `(cosh(SR(2))+sinh(SR(2)))/exp(SR(2))` = 1, `tanh(SR(1))*coth(SR(1))` = 1, `sin(SR(2))/(sin(SR(1))*cos(SR(1)))` = 2, `cos(SR(2))+2*sin(SR(1))^2` = 1, `sec(SR(1))^2-tan(SR(1))^2` = 1, `sec(SR(1))*cos(SR(1))` = 1, `csc(SR(1))*sin(SR(1))` = 1, `sin(pi/12)*sin(5*pi/12)*4` = 1 |
| log and exp of positive numbers: log(a*b) = log(a) + log(b), log(a^k) = k*log(a), b^(log(a)/log(b)) = a | `exp(log(2)+log(3))` = 6, `4^(log(3)/log(2))` = 9, `9^(log(2)/log(3))` = 4, `27^(log(2)/log(3))` = 8, `(1/2)^(log(1/3)/log(2))` = 3, `log(sqrt(8))/log(sqrt(2))` = 3, `log(sqrt(27))*2/log(3)` = 3, `log(4*sqrt(2))*2/log(2)` = 5, `log(pi^5)/log(pi)` = 5, `log(pi^2)-2*log(pi)` = 0, `log(5*e)-log(5)` = 1, `log(e^2/3)+log(3)` = 2, `log(6)/log(2)-log(3)/log(2)` = 1, `log(12)/log(2)-log(3)/log(2)` = 2, `log(10^20)/log(10)` = 20, `log(3^50)/log(9)` = 25, `log((10^20+39)^3)/log(10^20+39)` = 3 |
| I^2 = -1, exp(I*pi) = -1 | `abs(1+I*sqrt(3))` = 2, `(1+I*sqrt(3))^3` = -8, `exp(I*pi/3)^3` = -1, `exp(2*I*pi/5)^5` = 1 |
| the sign of a real number decides abs, max and the unit step | `abs(1-sqrt(SR(2)))+1-sqrt(SR(2))` = 0, `abs(pi-4)+pi` = 4, `abs(3-pi)-pi` = -3, `max_symbolic(pi,3)-pi` = 0, `max_symbolic(3,e)` = 3, `heaviside(pi-3)` = 1 |
| products of radicals, and polynomial identities in pi and e | `sqrt(2)*sqrt(3)*sqrt(6)` = 6, `(sqrt(3)+sqrt(2))*(sqrt(3)-sqrt(2))` = 1, `sqrt(7+4*sqrt(3))-sqrt(3)` = 2, `sqrt(4+2*sqrt(3))-sqrt(3)` = 1, `(pi+1)^2-pi^2-2*pi` = 1, `(pi+e)*(pi-e)-pi^2+e^2` = 0, `(pi^2-1)/(pi-1)-pi` = 1, `1/(1+pi)+pi/(1+pi)` = 1, `(e^2-1)/(e-1)-e` = 1 |

The same holds with any proved integer in place of a subexpression, as
`(log(8)/log(2))*(sqrt(2)+1)*(sqrt(2)-1)` = 3 and
`(log(8)/log(2))*(log(1/8)/log(2))` = -9.

Two inputs have a value in Sage and not here:

| input | Sage 10.10 | Sagebrush | why ours is right |
|---|---|---|---|
| `Integer((-8)^(log(4)/log(8)))`, `Integer(SR(-8)^(SR(2)/3))` | 4 | TypeError | the principal power, which both systems print for `.n()` of the first, is -2 + 2*sqrt(3)*I |

`sgn(coth(SR(50))^3 - coth(SR(50)))` is 1: coth(50) > 1. Sage gives 0.

`GF` and `Zmod` of a constant polynomial, an `RIF` or a p-adic integer are a
TypeError here (a finite field or ring in Sage), as before.

## erf, gamma, arg and the parts of a constant

Each value below is an identity of the functions named; Sage refuses the
input, or returns a rounded value.

| identities | inputs and values |
|---|---|
| erfc(x) = 1 - erf(x), erf(-x) = -erf(x) | `Integer(erf(SR(1))+erfc(SR(1)))` = 1, `Integer(erfc(-pi)+erfc(pi))` = 2, `ceil(erf(sqrt(2))+erfc(sqrt(2)))` = 1 (Sage 2), `ceil(erfc(SR(2)/3)+erf(SR(2)/3)-1)` = 0 (Sage 1) |
| gamma(x+1) = x*gamma(x) | `Integer(gamma(SR(1)/3+1)/gamma(SR(1)/3)*3)` = 1, `Integer(gamma(SR(5)/6-2)/gamma(SR(5)/6)*7)` = 36 |
| gamma(x)*gamma(1-x) = pi/sin(pi*x) | `Integer(floor(gamma(SR(1)/3)*gamma(SR(2)/3)*sqrt(3)/pi))` = 2, `Integer(ceil(gamma(SR(1)/4)*gamma(SR(3)/4)/(pi*sqrt(2))))` = 1 |
| the argument of a number on an axis or a multiple of pi/60, z*conjugate(z) = abs(z)^2 | `Integer(arg(1+I*sqrt(3))*3/pi)` = 1, `Integer(conjugate(sqrt(2)+I)*(sqrt(2)+I))` = 3 |

## Functions that never reach their limit

For real x > 0: 0 < exp(-x), 1/cosh(x), 1/sinh(x), erfc(x); tanh(x) < 1,
erf(x) < 1 and coth(x) > 1, all strictly. The floor, ceiling and truncation
follow from the strict inequality however close the value is. Sage refuses
most of these (it stops at 256 bits, or cannot compute them), and rounds:

| input | Sage 10.10 | Sagebrush |
|---|---|---|
| `floor(erf(SR(100)))`, `int(erf(SR(100)))`; the same at 10^6, 10^20 and 10^30 | 1 | 0 |
| `floor(erfc(-SR(100)))`; the same at 10^6, 10^20 and 10^30 | 2 | 1 |
| `floor(erf(SR(12))+exp(SR(-200)))` | 1 | 0, since erfc(12) > exp(-200) |
| `ceil(1/cosh(SR(10^30)))`, `ceil(sech(SR(10^30)))` | 0 | 1 |
| `floor(5*tanh(SR(10^30)))` | 0 | 4 |
| `int(erfc(-pi)+erfc(pi)-2)` | 1 | 0 |

`math.floor`, `math.ceil` and `int` of a constant are decided by proof too,
where Sage rounds a double and is off by one:

| input | Sage 10.10 | Sagebrush | proof |
|---|---|---|---|
| `math.floor(log((SR(9)/7)^2)/log(SR(9)/7))` | 1 | 2 | log(b^2) = 2*log(b) for b > 0, and log(b) is not 0: the quotient is 2 |
| `math.ceil(log((SR(6)/5)^2)/log(SR(6)/5))` | 3 | 2 | the same |
| `int(3+erf(SR(9)))`, `math.floor(3+erf(SR(9)))`, `floor(3+erf(SR(9)))` | 4 | 3 | 0 < erf(x) < 1 for x > 0, since erfc(x) is an integral of a positive function |
| `math.ceil(coth(SR(27)))` | 1 | 2 | 1 < coth(x) < 2 for x >= 1: coth(x) = 1 + 2/(exp(2*x) - 1) |
| `math.ceil(zeta(SR(81)))` | 1 | 2 | zeta(s) = 1 + 2^-s + ... > 1, and zeta(s) < 2 for s >= 2 |
| `math.floor(arg(sinh(conjugate(log(SR(-2))))))` | -4 | 3 | log(-2) = log(2) + I*pi, and sinh(log(2) - I*pi) = -sinh(log(2)) = -3/4, whose argument is pi |
| `math.ceil(arg(sinh(conjugate(log(SR(-2))))))` | -3 | 4 | the same |

## The parts of a complex constant

`real_part` and `imag_part` of a constant are doubles where Sage keeps an
expression: `real_part(exp(I))` is 0.540302305868140, and cos(1) in Sage;
`imag_part(log(SR(-1)))` is 3.14159265358979, and pi in Sage. What is built
from them is a double too, with its error:

| input | Sage 10.10 | Sagebrush |
|---|---|---|
| `Integer(floor(imag_part(I*(3-exp(SR(-90))))))` | 2 | 3 |
| `Integer(ceil(real_part(5+I+10^-40*pi)))` | 6 | 5 |
| `Integer(real_part(3+exp(SR(-90))))`, `Integer(imag_part(I*(3-exp(SR(-90)))))` | TypeError | 3 |
| `Integer(real_part(tanh(SR(60))))` | TypeError | 1 |
| `floor(imag_part(log(SR(-1)))/pi)` | 1 | `floor(3.14159265358979/pi)` |
| `round(imag_part(log(I))/arg(I))`, `round(SR(2.5))` | 1, 2 | TypeError |
| `Integer(floor(imag_part(tanh(log(SR(-5)))))^2)` (the part is 0) | 0 | 1 |
| `ZZ(floor(imag_part(tanh(log(SR(-5)))))^2)`, `ZZ(floor(imag_part(zeta(1/2+I))*10)^2)` | 0, 64 | TypeError |
| `Integer(imag_part(exp(SR(30)+9*I*pi)))` (the part is 0, its double 0.0118) | 0 | TypeError |
| `real_part(I^I)`, `Integer(imag_part(I^I))` | e^(-1/2*pi), 0 | NotImplementedError |

The double keeps no record of its error, so `Integer` takes one that lies at
most 2^-20 (or 2^-40 of its size, if that is more) above an integer:
`Integer(imag_part(exp(SR(7)+7*I*pi)))` is 0, as in Sage, from 9.4e-13.
`Integer(SR(2.5))` is a TypeError, as in Sage.

The square of a zero double is the exact 0, in Sage too (`SR(0.0)^2`). So for
v = `imag_part(sinh(log(-(SR(5)/3))))-1`, which is -1 with a double just above
it, `ceil(v)^2` is 0 (Sage 1), `ZZ(ceil(v)^2)` is 0, and
`power_mod(3, ceil(v)^2, 11)` is 1 (Sage 3).

`bool(real_part(gamma(1+I)) > 0)` is True (the value is 0.498...); Sage 10.10
answers False to `>`, `<`, `>=` and `<=` of this part and any number, so its
rows are in `test/sage-logforms.test.ts` and not in the fixture.
`Integer(factorial(abs(floor(real_part(gamma(1+I))*10))))` is 24, a TypeError
in Sage.

## Sums of logarithms, square roots in cyclotomic fields, beta and zeta

Sage refuses these inputs.

| proof | inputs and values |
|---|---|
| exp(t) = 1 for t = 4*k*I*(x - n)*pi with an integer k, and an enclosure gives abs(t) < 2*pi, so t = 0 | `Integer((arctan(SR(2))+arctan(SR(3)))*4/pi)` = 3, `Integer((16*arctan(SR(1)/5)-4*arctan(SR(1)/239))/pi)` = 1 (Machin), `Integer((48*arctan(SR(1)/18)+32*arctan(SR(1)/57)-20*arctan(SR(1)/239))/pi)` = 1 (Gauss), `Integer(arctan(SR(2))+arctan(SR(1)/2)-pi/2)` = 0, `Integer((arctan(SR(1)/2)+arctan(SR(1)/3))*4/pi)` = 1, `Integer(arctan(SR(2))/pi+arctan(SR(1)/2)/pi+1/2)` = 1, `Integer(arctan(tan(SR(1))))` = 1, `Integer(arctanh(tanh(SR(2))))` = 2 |
| sqrt(p) is a sum of roots of unity (Gauss) | `Integer(16*sin(pi/9)*sin(2*pi/9)*sin(4*pi/9)/sqrt(3)*2)` = 4, `Integer(8*sin(pi/7)*sin(2*pi/7)*sin(3*pi/7)/sqrt(7))` = 1, `Integer((tan(3*pi/11)+4*sin(2*pi/11))/sqrt(11))` = 1 |
| beta(a, b) = gamma(a)*gamma(b)/gamma(a + b), gamma(1/2) = sqrt(pi) | `Integer(beta(SR(1)/2,SR(1)/2)/pi)` = 1, `Integer(beta(SR(-1)/2,SR(3)/2)/pi)` = -1, `Integer(log_gamma(SR(1)/2)*2/log(pi))` = 1 |
| 1 < zeta(s) < 1 + 3*2^-s for s >= 2 | `floor(zeta(SR(900)))` = 1, `ceil(zeta(SR(900)))` = 2 |

## Constants with a function that has no enclosure here

`floor`, `ceil`, `round` and `int` of a constant such as `100*zeta(3)` are not
decided by proof.  They come from its values with 384 and 768 bits, which must
agree to 320.  Where only doubles exist (polylog, elliptic integrals, `Ei`,
`lambert_w`, functions of a complex number) `int`, `math.floor` and
`Integer(floor(...))` use the double, as they did before this file, so an
integer closer than its error is not seen: `Integer(floor(4-polylog(3,SR(1)/2)/10^16))`
is 4, and 3 in Sage.  `round` is then a ValueError, also where Sage has the
value: `round(SR(10)^11*elliptic_kc(SR(999999)/SR(1000000)))` is 829405146362.
`Integer(floor(imag_part(gamma(2+I))*10^8))` is 34306583, a TypeError in Sage.

`floor` and `ceil` of a constant that is infinite, as `tan(pi/2)`, stay
symbolic; Sage raises a ValueError.
`math.trunc` of a constant is its `int`, a TypeError in Sage.

`Zmod(mpmath.mpf(7))` and `Integers(mpmath.mpf(7))` are the ring modulo 7,
where Sage has a TypeError; an mpf that is not an integer is a TypeError.
