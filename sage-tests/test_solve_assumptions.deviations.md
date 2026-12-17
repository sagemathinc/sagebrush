# test_solve_assumptions: recorded deviations from Sage 10.10
The default-path `solve` under assumptions: Codex's grid from the final-round review of the solve PR (its 64 cases, rebuilt from its case generator), plus the coordinator's round-2 cases and two generic ones (71 in all). Each case starts from `forget()` and prints the `repr` of the result (Sage's `solve` returns a `Sequence`, whose `str` spans lines; the `repr` is one line, as Sagebrush's). test_solve_assumptions.out is the local Sage 10.10's output, with each line listed below replaced by Sagebrush's; every other line is Sage's, verbatim.

## Roots checked against the assumptions (ruling, @sagebrush, Dec 17 2026: approved)
Under `assume(x, 'real')` (or `x > 0`), a root that is not real is not a solution; Sage returns it anyway, which is false under the assumption. Sagebrush checks every root against the assumptions on x: a root proved non-real (or failing `x > 0`) is dropped, so `x^2 == a` with `a < 0` is `[]`, and `x^3 == a` with `a > 0` keeps the real root only.
- Line 11 (`neg11`), `assume(x,'real'); assume(a>0); solve(x**2==-a,x)`: Sage 10.10 `[x == -sqrt(-a), x == sqrt(-a)]`; Sagebrush `[]`.
- Line 12 (`neg12`), `assume(x,'real'); assume(a>0); solve(x**2==-a,x,algorithm='maxima')`: Sage 10.10 `[x == -sqrt(-a), x == sqrt(-a)]`; Sagebrush `[]`.
- Line 13 (`neg13`), `assume(x,'real'); assume(a>0); solve(x==I*a,x)`: Sage 10.10 `[x == I*a]`; Sagebrush `[]`.
- Line 14 (`neg14`), `assume(x,'real'); assume(a>0); solve(x==I*a,x,algorithm='maxima')`: Sage 10.10 `[x == I*a]`; Sagebrush `[]`.
- Line 15 (`neg15`), `assume(x,'real'); assume(a>0); solve(x**2+a**2==0,x)`: Sage 10.10 `[x == -I*a, x == I*a]`; Sagebrush `[]`.
- Line 16 (`neg16`), `assume(x,'real'); assume(a>0); solve(x**2+a**2==0,x,algorithm='maxima')`: Sage 10.10 `[x == -I*a, x == I*a]`; Sagebrush `[]`.
- Line 17 (`neg17`), `assume(x,'real'); assume(a>0); solve(x**2+1+a**2==0,x)`: Sage 10.10 `[x == -sqrt(-a^2 - 1), x == sqrt(-a^2 - 1)]`; Sagebrush `[]`.
- Line 18 (`neg18`), `assume(x,'real'); assume(a>0); solve(x==a+I,x)`: Sage 10.10 `[x == a + I]`; Sagebrush `[]`.
- Line 19 (`neg19`), `assume(x,'real'); assume(a>0); solve(x**2==-a,x,solution_dict=True)`: Sage 10.10 `[{x: -sqrt(-a)}, {x: sqrt(-a)}]`; Sagebrush `[]`.
- Line 21 (`neg21`), `assume(x,'real'); assume(a>0); solve(x**2+2*a*x+2*a**2==0,x)`: Sage 10.10 `[x == -(I + 1)*a, x == (I - 1)*a]`; Sagebrush `[]`.
- Line 22 (`sign22`), `assume(x,'real'); assume(a<0); solve(x**2==a,x)`: Sage 10.10 `[x == -sqrt(a), x == sqrt(a)]`; Sagebrush `[]`.
- Line 23 (`sign23`), `assume(x,'real'); assume(a<0); solve(x==sqrt(a),x)`: Sage 10.10 `[x == sqrt(a)]`; Sagebrush `[]`.
- Line 25 (`sign25`), `assume(x,'real'); assume(a<0); solve(x==log(a),x)`: Sage 10.10 `[x == log(a)]`; Sagebrush `[]`.
- Line 26 (`roots26`), `assume(x,'real'); assume(a>0); solve(x**3==a,x)`: Sage 10.10 `[x == 1/2*a^(1/3)*(I*sqrt(3) - 1), x == -1/2*a^(1/3)*(I*sqrt(3) + 1), x == a^(1/3)]`; Sagebrush `[x == a^(1/3)]`.
- Line 27 (`roots27`), `assume(x,'real'); assume(a>0); solve(x**4==a,x)`: Sage 10.10 `[x == I*a^(1/4), x == -a^(1/4), x == -I*a^(1/4), x == a^(1/4)]`; Sagebrush `[x == -a^(1/4), x == a^(1/4)]`.
- Line 32 (`roots32`), `assume(x,'real'); assume(a>0); solve(x==sqrt(-a),x)`: Sage 10.10 `[x == sqrt(-a)]`; Sagebrush `[]`.
- Line 35 (`reals35`), `assume(x,'real'); assume(a,'real'); solve(x==a+I,x)`: Sage 10.10 `[x == a + I]`; Sagebrush `[]`.
- Line 36 (`reals36`), `assume(x,'real'); assume(a,'real'); solve(x**2==-a**2-1,x)`: Sage 10.10 `[x == -sqrt(-a^2 - 1), x == sqrt(-a^2 - 1)]`; Sagebrush `[]`.
- Line 43 (`positive43`), `assume(x>0); assume(a>0); solve(x**2==-a,x)`: Sage 10.10 `[x == -sqrt(-a), x == sqrt(-a)]`; Sagebrush `[]`.
- Line 47 (`both47`), `assume(x,'real'); assume(a>0); assume(x>0); solve(x**2==-a,x)`: Sage 10.10 `[x == -sqrt(-a), x == sqrt(-a)]`; Sagebrush `[]`.
- Line 55 (`intparam55`), `assume(x,'real'); assume(a,'integer'); solve(x==I+a,x)`: Sage 10.10 `[x == a + I]`; Sagebrush `[]`.
- Line 57 (`intparam57`), `assume(x,'real'); assume(a,'integer'); solve(x**2==-a**2-1,x)`: Sage 10.10 `[x == -sqrt(-a^2 - 1), x == sqrt(-a^2 - 1)]`; Sagebrush `[]`.
- Line 67 (`coordsqrt67`), `assume(x,'real'); assume(a>0); solve(sqrt(x)==-pi*a,x)`: Sage 10.10 `[sqrt(x) == -pi*a]`; Sagebrush `[]`.
- Line 68 (`coordsqrt68`), `assume(x,'real'); assume(a>0); solve(sqrt(x)==-pi*a,x,algorithm='maxima')`: Sage 10.10 `[sqrt(x) == -pi*a]`; Sagebrush `[]`.

## Conditions kept exactly (ruling, @sagebrush, Dec 17 2026: approved)
An undecided branch condition stays on the default path (dropping it, as Sage's answer does, can give a false root); a family under `x > 0` keeps that condition (Sage's principal answer is `[]`, incomplete).
- Line 69 (`coordsin69`), `assume(x>0); solve(sin(x)==0,x)`: Sage 10.10 `[]`; Sagebrush `[x == pi*z4 if pi*z4 > 0]`.
- Line 70 (`generic70`), `solve(sqrt(x)==a,x)`: Sage 10.10 `TypeError`; Sagebrush `[x == a^2 if -1/2*pi < arg(a) <= 1/2*pi]`.

## Refusals (Codex round 2 of the solve PR, Dec 17 2026)
Where a family's realness or multiplicity isn't proved, the equation stays unsolved (never a wrong family or multiplicity).
- Line 9 (`realexp9`), `assume(x,'real'); solve(exp(2*x)+exp(x)==0,x)`: Sage 10.10 `[]`; Sagebrush `[0 == e^(2*x) + e^x]`.
- Line 10 (`mult10`), `solve((exp(x)-1)**2==0,x,multiplicities=True)`: Sage 10.10 `([x == 0], [2])`; Sagebrush `([0 == e^(2*x) - 2*e^x + 1], [1])`.

## Form, families and dictionaries (rulings R1 and the solve PR)
The same solutions in another form (Sage's factored form; `(1/a)`, the relation-print PR's parentheses), and a family with its pole excluded in the dictionary (R1: complete families; Sage gives the principal `x == 0`).
- Line 5 (`special5`), `solve(sin(a)*x**2+x==1,x)`: Sage 10.10 `[x == -1/2*(sqrt(4*sin(a) + 1) + 1)/sin(a), x == 1/2*(sqrt(4*sin(a) + 1) - 1)/sin(a)]`; Sagebrush `[x == -1/2*sqrt(4*sin(a) + 1)/sin(a) - 1/2/sin(a), x == 1/2*sqrt(4*sin(a) + 1)/sin(a) - 1/2/sin(a)]`.
- Line 6 (`pole6`), `solve(sin(x)/(x-2*pi)==0,x,solution_dict=True)`: Sage 10.10 `[{x: 0}]`; Sagebrush `[{x: pi*z1} if z1 != 2]`.
- Line 71 (`generic71`), `solve(a*x==1,x)`: Sage 10.10 `[x == (1/a)]`; Sagebrush `[x == 1/a]`.

## Unchanged by the solve PR (Sagebrush gaps, backlog)
These give the same output at the PR's base: `arg` is not defined in Sage mode, `real_part`/`imag_part` of a symbolic expression with variables raise NotImplementedError, `integer` on a symbolic solution is refused, a cubic factor is left unsolved after its rational root, the roots of `x^2 == -a` print as `1/2*sqrt(-4*a)`, and a list of integer roots prints as equations. Backlog: #17867 (`arg`), #17868 (`real_part`/`imag_part`), #17869 (`integer` refusals), #17870 (the cubic), #17871 (forms).
- Line 20 (`neg20`), `assume(x,'real'); assume(a>0); solve((x-1)*(x**2+a)==0,x)`: Sage 10.10 `[x == -sqrt(-a), x == sqrt(-a), x == 1]`; Sagebrush `[x == 1, 0 == x^3 + a*x - x^2 - a]`.
- Line 24 (`sign24`), `assume(x,'real'); assume(a<0); solve(x**2==-a,x)`: Sage 10.10 `[x == -sqrt(-a), x == sqrt(-a)]`; Sagebrush `[x == -1/2*sqrt(-4*a), x == 1/2*sqrt(-4*a)]`.
- Line 50 (`ints50`), `assume(x,'integer'); assume(a>0); solve(x**2==a,x)`: Sage 10.10 `[x == -sqrt(a), x == sqrt(a)]`; Sagebrush `NotImplementedError`.
- Line 51 (`ints51`), `assume(x,'integer'); assume(a>0); solve(x**2==4,x)`: Sage 10.10 `[-2, 2]`; Sagebrush `[x == -2, x == 2]`.
- Line 53 (`ints53`), `assume(x,'integer'); assume(a>0); solve(x==pi*a,x)`: Sage 10.10 `[x == pi*a]`; Sagebrush `NotImplementedError`.
- Line 58 (`coef58`), `solve(arg(a)*x==0,x)`: Sage 10.10 `[x == 0]`; Sagebrush `NameError`.
- Line 59 (`coef59`), `solve(arg(a)*x**2+x==1,x)`: Sage 10.10 `[x == -1/2*(sqrt(4*arctan2(0, a) + 1) + 1)/arctan2(0, a), x == 1/2*(sqrt(4*arctan2(0, a) + 1) - 1)/arctan2(0, a)]`; Sagebrush `NameError`.
- Line 60 (`coef60`), `solve(x*real_part(a)==0,x)`: Sage 10.10 `[x == 0]`; Sagebrush `NotImplementedError`.
- Line 61 (`coef61`), `solve(x*imag_part(a)==0,x)`: Sage 10.10 `[x == r1]`; Sagebrush `NotImplementedError`.
- Line 62 (`coefreal62`), `assume(x,'real'); solve(arg(a)*x==0,x)`: Sage 10.10 `[x == 0]`; Sagebrush `NameError`.
- Line 63 (`coefreal63`), `assume(x,'real'); solve(arg(a)*x**2+x==1,x)`: Sage 10.10 `[x == -1/2*(sqrt(4*arctan2(0, a) + 1) + 1)/arctan2(0, a), x == 1/2*(sqrt(4*arctan2(0, a) + 1) - 1)/arctan2(0, a)]`; Sagebrush `NameError`.
