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
