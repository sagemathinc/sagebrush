# test_integer_symbolic: recorded deviations from Sage 10.10

test_integer_symbolic.out is Sage 10.10's output, verbatim. The inputs below
were left out of it. `test/sage-logforms.test.ts` pins
them.

`Integer(x)` of an exact constant returns n only when x - n is proved to be
zero; the numerical value only proposes n. An unproved integer is a
TypeError, never a rounded value.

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
