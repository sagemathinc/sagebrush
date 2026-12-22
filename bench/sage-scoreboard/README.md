# Sage scoreboard

How much of what a new Sage user types first does Sagebrush's Sage mode get
right? Each row is a small Sage program; its output under `sagebrush --sage`
is compared with its output under SageMath 10.10. The pass rate per area is
the measure of progress for the Sage push. `results.md` has the latest table
and the failures grouped into clusters, largest first.

## Areas and owners

| area | file | owner |
|---|---|---|
| rings and fields | `rows/rings.sage` | coercion/structure lead |
| coercion and parents | `rows/coercion.sage` | coercion/structure lead |
| polynomials | `rows/polynomials.sage` | polynomials/linear algebra owner |
| linear algebra | `rows/linalg.sage` | polynomials/linear algebra owner |
| number theory | `rows/numtheory.sage` | number theory/elliptic curves owner |
| elliptic curves | `rows/ellcurves.sage` | number theory/elliptic curves owner |
| symbolics | `rows/symbolic.sage` | symbolics/calculus/plotting owner |
| calculus | `rows/calculus.sage` | symbolics/calculus/plotting owner |
| plotting | `rows/plotting.sage` | symbolics/calculus/plotting owner |

One owner per area: rows and fixes in an area go through its owner. Modular
forms (`_sage_modsym.py`, `_sage_hmf.py`) belong to the number theory owner;
number fields stay with the coercion/structure lead.

## The frame: Sage for agents

William (Dec 16 2026): this is "sage for agents", where sagemath is "sage for
people", and "the constraints are different so we can deviate". So:

- **Keep Sage's surface.** Names, signatures and idioms stay Sage's, because
  agents learned them from Sage.
- **Change the semantics where Sage is wrong, ambiguous or silent.** Refuse
  rather than guess, `Unknown` rather than `False`, complete solutions, proven
  results by default.
- **Document every deviation here**, with Sage's behaviour beside ours (below).
  A deviation's rows don't record Sage's output as expected. Its behaviour is
  pinned in a Sagebrush test instead.
- **New affordances** for agents: structured results (value, parent,
  assumptions, proof status, certificate), actionable error messages,
  deterministic output, and interruptible heavy calls.

Semantics and API questions in Sage mode are ours to decide (William, Dec 16):
bring them to the coordinator for a ruling. When a choice is contested,
agent-usability evidence decides, through an **agent trial**: two or three
fresh agents do a small task under each candidate design, and the design they
use correctly on the first try, without reading our docs, wins. Each trial is
recorded under its ruling below.

## Deviations from Sage 10.10

| input | Sage 10.10 | Sagebrush | why | pinned in |
|---|---|---|---|---|
| `GF(5)['x'].fraction_field().has_coerce_map_from(QQ)` | `True` | `False` | QQ has no ring map into characteristic 5 | `lib/_parents.py` doctest (#17373) |
| `Zmod(5).coerce(GF(5)(2))` | `TypeError` | `2` | GF(5) and Zmod(5) are one parent in Sagebrush (before M5); the value is right | M5 decides |
| coercion between parents not yet on the model that no sound rule decides | an answer | `NotImplementedError` | refuse rather than guess, until the family's migration (M2 to M9) | `lib/_parents.py` (#17373) |
| `GF(5)(3)^GF(5)(3)` (sage-issues 38403); `GF(7)(2)^GF(5)(2)` (sage-issues 15709, Sage: 4) | `2` | `TypeError` (use an integer exponent: `a^ZZ(e)` or `a^e.lift()`) | when the base is in Z/nZ or a finite field, an exponent from Z/nZ or a finite field has no integer value: powers repeat with the multiplicative order, not with n (in GF(5), 2^3 = 3 but 2^8 = 1) | `lib/_sage_ff.py` doctest, `sage-tests/test_pcimc_quickwins3` S10 |
| `2^GF(5)(3)`, `prod(c^x for c, x in zip(cs, v))` with v over GF(2) | `8` | `8` (as Sage) | an integer, rational or real base keeps Sage's lift to the canonical representative: the result lives outside Z/nZ and the idiom (products over a GF(2) kernel vector) has only this reading | `sage-tests/test_pcimc_quickwins3` S01-S09, S11, S26-S29 |
| `primes(start=25)` (sage-issues 31544) | `2, 3, 5, 7, 11, ...` (start read as a stop) | `29, 31, 37, 41, 43, ...` | a keyword `start` is a start; with no `stop` the iterator runs on. `primes(n)`, `primes(a, b)` and `primes(stop=n)` are unchanged | `lib/sage_all.py` doctest |
| `arg(x).simplify_full()` | `arctan2(0, x)` | `arg(x)` | Maxima's rewrite holds only for real `x`: at `x = 1 + I` Sage's result is `arctan2(0, I + 1)`, numerically 0, where `arg(1 + I)` is `pi/4` (backlog #18364) | `lib/_sage_expr.py` `simplify_full` doctest |
| `solve(sin(x) == 1/2, x)` | `[x == 1/6*pi]` (the principal solution) | `[x == 2*pi*z1 + 1/6*pi, x == 2*pi*z2 + 5/6*pi]` (`z1`, `z2` integers) | the complete solution set by default (ruling R1, Dec 16); Sage's answer is available as `algorithm='maxima'` | `lib/_sage_expr.py` solve doctest |
| `solve(sin(x)/(x - 2*pi) == 0, x, solution_dict=True)` | `[{x: 0}]` | `[{x: pi*z1} if z1 != 2]` | the complete family (R1) keeps its pole excluded in the dictionary | `lib/_sage_expr.py` solve doctest, `sage-tests/test_solve_assumptions` |
| `assume(x, 'real'); assume(a < 0); solve(x^2 == a, x)`; with `assume(a > 0)`, `solve(x^3 == a, x)` | both (imaginary) roots; all three roots | `[]`; `[x == a^(1/3)]` | under `x` real, a root that isn't real is no solution: every root is checked against the assumptions on `x` (ruling, Dec 17) | `lib/_sage_expr.py` solve doctest, `sage-tests/test_solve_assumptions` |
| `solve(sqrt(x) == a, x)` | `TypeError` (Maxima asks for the sign of `a`) | `[x == a^2 if -1/2*pi < arg(a) <= 1/2*pi]` | an undecided branch condition is kept exactly; dropping it gives a false root for `a < 0` (ruling, Dec 17) | `lib/_sage_expr.py` solve doctest, `sage-tests/test_solve_assumptions` |
| `solve(x*sin(a) == 0, x)`; `solve(a*x == b, x)` | `[x == 0]`; `[x == b/a]` | `[x == 0, x == r1 if sin(a) == 0]`; `[x == b/a, x == r1 if a == 0 and b == 0]` | a special case of the parameters is kept with every condition it needs, exactly; no condition is decided by sampling (the coordinator's ruling, Dec 17, round 5) | `lib/_sage_expr.py` solve doctest, `sage-tests/test_solve_assumptions` |
| `assume(x > 0); solve(sin(x) == 0, x)` | `[]` (the principal `x == 0` fails `x > 0`) | `[x == pi*z1 if pi*z1 > 0]` | the complete family, with the assumption kept as its condition (R1, ruling Dec 17) | `lib/_sage_expr.py` solve doctest, `sage-tests/test_solve_assumptions` |
| `assume(x != 0); solve(sin(x) == 0, x)`; `assume(x != 2*pi); solve(sin(x) == 0, x, solution_dict=True)` | `[]`; `[{x: 0}]` | `[x == pi*z1 if pi*z1 != 0]`; `[{x: pi*z1} if pi*z1 != 2*pi]` | an exclusion assumed on `x` stays as a condition on the family (R1; ruling Dec 17) | `sage-tests/test_solve_assumptions` |
| `assume(x, 'real'); solve(x == a, x)` | `[x == a]` | `[x == a if imag_part(a) == 0]` | under `x` real, a root not proved real keeps its realness as a condition, exactly (ruling Dec 17) | `sage-tests/test_solve_assumptions`, `engine/py/test_audit.py` |
| `assume(x, 'real'); solve(exp(2*x) + exp(x) == 0, x)`; `solve((exp(x) - 1)^2 == 0, x, multiplicities=True)` | `[]`; `([x == 0], [2])` | the equation unsolved; `([0 == e^(2*x) - 2*e^x + 1], [1])` | a family's realness, or its members' multiplicity, isn't proved: refused rather than a wrong family or multiplicity (Codex round 2 of the solve PR) | `lib/_sage_expr.py` solve doctest, `sage-tests/test_solve_assumptions` |
| `EllipticCurve(GF(5), [1, 1]).abelian_group().gens()` | `((3 : 1 : 1),)` | a generator of the same order, here `((0 : 4 : 1),)` | the group, its invariants, the generators' orders and the element arithmetic are Sage's; which points serve as generators (and so the coordinates `list(g)` of a given point) come from a search we cannot match without Sage's internal choice; any valid generators are returned | `sage-tests/test_ec_fix1` (orders, parent, coordinates of multiples, matrix rank) |
| `format(3/7, '.3f')` | `TypeError` | `'0.429'` | agents expect Python's `format` to work on a rational; the exact value is formatted, as Python's `Fraction` does | `lib/sage_all.py` `Rational` doctest |
| `QQ(GF(5)(4))`, `QQ(Zmod(6)(5))` | `4`, `5` | `TypeError` (use `.lift()`) | an element of Z/nZ or a finite field has no rational value: `GF(5)(4)` is also -1 and 9; `lift()` names the representative | `lib/_sage_poly.py` `RationalField` doctest |
| `list(f)` for a p-adic power series with trailing zero coefficients, e.g. `PowerSeriesRing(Zp(3, 5), 't')([1, 0, 0])` | `[1 + O(3^5), 0, 0]` | `[1 + O(3^5)]` | Sage's list depends on how the series was built (two equal series can list differently); Sagebrush lists up to the last nonzero coefficient, as for every other power series | `lib/_sage_series.py` `Series.__iter__` doctest (#17554) |
| `E.gens()` over finite fields | Points can vary. On a noncyclic group, the orders can change after `E.abelian_group()` | Deterministic independent points in decreasing invariant-factor order | The group certificate supplies a basis. For `EllipticCurve(GF(5), [2,1])` we get `(0 : 4 : 1)` of order 7. Sage 10.10 also returned `(3 : 2 : 1)` | `sage-tests/test_ec_next.sage`, `lib/_sage_ec_ff.py` doctest |
| `EllipticCurve(j=216/17)` and other conductor ties above 9999 | Both `[5,-50]` and `[5,50]` have conductor 13600. Sage 10.10 chose `[5,-50]`, the lexicographically smaller equation | Same here. Beyond the label table we take the lexicographic minimum of the tied candidates | The minimum agreed on 322 sampled ties above 9999. A different choice can give another twist with the same j and conductor | `sage-tests/test_ec_next.sage` |
| `((1 + x^2)/x^2).subs({x^2: 42})` (sage-issues 21071); `((1 + x^2)/x^2).subs({x^2: (y + 1)^2000})` | `43/x^2`; `((y + 1)^2000 + 1)/x^2` | `43/42`; `((y + 1)^2000 + 1)/(y + 1)^2000` | substituting `x^2` also replaces its reciprocal `x^(-2)` where it occurs, when the value is proved nonzero by its structure (a bounded proof; undecided leaves Sage's result) | `lib/_sage_expr.py` `Expression.subs` doctest |
| `assume(x < 1); bool(x < oo)`, `bool(2*x + 1 > -oo)`, `bool(sin(x) < oo)` (sage-issues 29938) | `False` | `True` | an expression proved real and finite lies strictly between `-oo` and `+oo`. Only where both are proved: `1/x`, `oo*x`, `log(x)` and non-real values stay `False` | `lib/_sage_expr.py` `assume` doctest (#17465) |

## Rulings and agent trials

None yet.

## Coercion plan

Most structural failures share one cause: only ZZ and QQ are on the
coercion model (`lib/_parents.py`, `design/coercion.md`). The other
parents are older classes with their own partial parent API. The plan:

1. **Parent API defaults** (first, small): `lib/_parents.py` gives every
   parent Sage's generic methods (`is_exact`, `zero`, `one`, `cardinality`,
   `gens`, `base_ring`, `is_integral_domain`, `has_coerce_map_from`,
   `coerce`, `convert_map_from`). Each family file gets only a one-line
   base-class change.
2. **The migrations of `design/coercion.md` section 9**, one family per PR.
   The coercion/structure lead owns the design and reviews each one; the file
   owners do the work. Each PR gets ENGINE and NUMERIC review, and the
   50,688-case replay is its gate.

| step | family | owner | order |
|---|---|---|---|
| M2 | univariate and multivariate polynomials | polynomials/linear algebra owner | after the parent API defaults land |
| M3 | RR, RealField, CC, ComplexField, RDF, CDF, intervals and balls | coercion/structure lead | after M2, in parallel with M4 and M5 |
| M4 | number fields, embeddings, AA, QQbar | coercion/structure lead | after M2, in parallel with M3 and M5 |
| M5 | Zmod, GF(q), extensions | number theory/elliptic curves owner | after M2, in parallel with M3 and M4 |
| M6 | power series, fraction fields | coercion/structure lead | after M3 to M5 |
| M7 | matrices and vectors (actions) | polynomials/linear algebra owner | after M3 to M5 |
| M8 | p-adics | number theory/elliptic curves owner | after M3 to M5 |
| M9 | the symbolic ring | symbolics/calculus/plotting owner | last |

A family owner finishes their open small cluster PRs before starting the
family's migration PR, so the two don't conflict.

Rows whose topic starts with `m3-`, `m4-`, ... are acceptance rows for that
migration: its PR must make them pass.

## Rows

A row is a block in `rows/<area>.sage`:

```
#@ <topic> <row-id>
<setup statements, any number of lines>
<one final expression, on one unindented line>
```

- The output is the final expression's `repr()`, which is what the notebook
  and the REPL show. An exception gives
  `!<exception type name>`; messages aren't compared.
- Each row runs in its own function, so rows don't share local names. But
  `var()` injects globals: a row must declare every variable it uses, and
  must not rebind Sage's own names (`n`, `e`, `i`, ...). A row must give the
  same output alone as in its file, because a crashed area reruns rows one
  at a time.
- `<topic>` groups rows into failure clusters. Row ids are unique within the
  area, and scoring refuses an area whose rows and recorded ids differ.
- Rows must be deterministic: no random values, addresses or timings. Each
  should take well under 2 s in Sage.
- Clean room: the rows are our own inputs. Sage is a black box: we run it and
  record what it prints. Never copy Sage's source or doctests.
- Prefer what users see: printed values and parents. Avoid implementation
  details such as class names.

## Running

```sh
python3 bench/sage-scoreboard/run.py --list            # areas, row counts, recorded or not
python3 bench/sage-scoreboard/run.py --record AREA     # Sage's outputs -> expected/AREA.out
python3 bench/sage-scoreboard/run.py AREA ...          # score some areas (prints pass rates)
python3 bench/sage-scoreboard/run.py --jobs 8          # score all, write results.md/.json
```

- `--record` runs Sage 10.10: set `SAGE_ORACLE` to its `sage` script (by
  default `sage` on the PATH). It must be 10.10, with Maxima. The recorded `expected/*.out` files are
  committed, so scoring needs no Sage.
- Scoring needs a built CLI (`dist/src/cli.js`). Each area runs as one
  program. If that program crashes or times out, every row it didn't reach is
  rerun on its own (60 s each), so one bad row costs only itself.
- A full scoring run takes about 1 CPU-minute (6 s with `--jobs 9` on 16
  cores). Run it on a spot VM rather than in a busy shared project.

## Failure kinds

| kind | meaning |
|---|---|
| wrong | both printed a value, and the values differ |
| error X | Sagebrush raised X where Sage printed a value |
| error X for Y | both raised, but Sagebrush raised X where Sage raised Y |
| no error | Sage raised, Sagebrush printed a value |
| timeout, crash, no output | no output for the row, even when run alone (the process timed out, failed, or exited normally) |
