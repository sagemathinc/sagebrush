# Sage's Integer as its own type (coercion step M1b)

Status: draft r4, for William, ENGINE, NUMERIC and Codex (Nov 29, 2026). r2 answers NUMERIC's D1 to D4 on r1 (132 Sage 10.10 rows, `design/integer-rows/numeric-*.sage`); r3 its E1 and E2 on r2 (the merge order, mixed census observations); r4 answers the Codex review of r3 (the bool left operand, callbacks, the gate-time families, the `divmod` member types, the p-adic equality check and baseline; Dec 2). It is a design with measurements. No
product code lands with it.

**Why.** In the pyjs runtime, Sage mode has no `Integer` type. `lib/_sage_lang.py` installs Sage's integer methods on
Python's `int` itself (`_sbengine.extend_type`), and `Integer(x)` returns an `int`. So Sage mode can't tell `2` (an
element of ZZ) from `int(2)` (a Python int), and Python's own semantics are lost. William (Nov 29): *"I think it is
completely impossible for sage mode to not have python ints since the semantics are different (e.g., division).
int(2)/int(3) has to output "0.6666666666666666", where in sage mode 2/3 outputs 2/3 (the rational). Otherwise a lot
of sage code would just be fundamentally and silently broken in sagebrush ... this one is pretty serious."* The
coercion design had listed this as exception X6. It is now *known wrong*, and this step fixes it.

The CPython runtime already has a distinct `Integer` (`_sage_lang._integer_class`, an `int` subclass), but the library
returns plain ints there too. So both runtimes need the second half of this design (section 3).

## 1. What Sage does (Sage 10.10, `design/integer-rows/sem.sage`)

| Expression | Sage 10.10 | Sagebrush today |
|---|---|---|
| `int(2)/int(3)` | `0.6666666666666666` (float) | `2/3` |
| `len([1,2,3])/int(2)` | `1.5` | `3/2` |
| `len([1,2,3])/2` | `3/2` (the literal `2` is an Integer) | `3/2` |
| `factorial(5)/int(7)` | `120/7` | `120/7` |
| `type(factorial(5))`, `gcd`, `binomial`, `next_prime`, `det`, `numerator()` | `Integer` | `int` |
| `type([1,2][0])`, `type(srange(3)[0])`, `type(divisors(6)[0])`, `type(ZZ['x']([1,2])[0])`, `sum([1,2])` | `Integer` | `int` |
| `type(len([1]))`, `type(range(3)[0])` | `int` | `int` |
| `isinstance(ZZ(2), int)` | `False` | `True` |

So the rule is:
- Integer literals and most of Sage's library results are Integers, but not all: Sage returns Python ints from some
  APIs (`nrows`, `rank`, `exponents`, `nbits`, `randint`, ...: section 3), which keep Python's semantics too.
- Python's builtins (`len`, `range`, `int()`, `hash`) produce Python ints, which keep Python's semantics.
- Mixing the two follows the coercion model: `int` coerces into ZZ, so `Integer op int` is in ZZ (and `/` gives
  QQ), and `int op int` is Python's.

## 2. The type

`Integer` is a subclass of `int`, in both runtimes: the CPython runtime's class, moved into the mode-neutral
`lib/_parents.py` as ZZ's element. Comparison and hashing are `int`'s (`hash(ZZ(2)) == hash(2)`, `hash(Integer(-1))
== -2`, `ZZ(2) == 2`). `int(Integer)` is an `int`. `Integer.parent()` is ZZ, and the model's `parent_of` gives ZZ for
an Integer and `<class 'int'>` for an int (X6 resolved).

**The operators are a table of Sage 10.10 rows, not a rule** (D2, D4; `numeric-s.sage` and its output). M1b-1
pins every row:

| Expression | Sage 10.10 |
|---|---|
| `~Integer(2)`, `~int(2)` | `1/2` (the inverse, a Rational); `-3` (int's bitwise not) |
| `-Integer(2)`, `abs(Integer(-2))` | Integer |
| `Integer(2)**int(3)`, `Integer**Integer` | Integer; a negative exponent gives a Rational (`Integer(2)**int(-1)` is `1/2`) |
| `int(2)**Integer(3)`, `int(2)**Integer(-1)` | **int** `8`; **float** `0.5` (an int on the left keeps Python's power) |
| `Integer(4)**(1/2)`, `Integer(2)**(1/2)`, `Integer(2)**float(0.5)` | `2` (QQ), `sqrt(2)` (SR), float |
| `pow(Integer(3), int(4), int(5))`, `divmod(Integer(-7), int(2))` | Integer `1`; `(-4, 1)`, both members Integers (so `divmod(Integer(-7), int(2))[1]/int(2)` is `1/2`) |
| `Integer(-7) % int(3)`, `int(-7) % Integer(3)`, `Integer(-7) // int(2)` | Integer `2`, `2`, `-4` (floors as Python) |
| `Integer / Integer`, `Integer / int`, `int / Integer` | Rational |
| `Integer(7) / float(2)`, `Integer(7) // float(2)`, `Integer(7) + float(0.5)` | float `3.5`, `3.0`, `7.5` |
| `True + Integer(1)`, `Integer(1) + True`, `True / Integer(2)`, `Integer(3) / True` | Integer `2`, `2`; Rational `1/2`, `3` |
| `Integer(1) << int(70)`, `Integer(-8) >> int(1)`, `&`, `|`, xor with an int | Integer |
| `round(Integer(5))`, `round(Integer(15), int(-1))` | Integer `5`; RDF `20.0` (Sage's own) |
| `float(Integer(2)**1100)`, `Integer(2)**1100 / float(1)` | `inf` (not OverflowError: Integer owns this conversion) |
| `Integer(1)/0`, `int(1)/Integer(0)`, `Integer(1)//0`, `Integer(0)**int(-1)` | ZeroDivisionError |
| `Integer(2) + np.int64(3)`, `Integer(3) / np.int64(2)` | Integer `5`, Rational `3/2`: NumPy's integers are int-like to Integer's own operators |
| `np.int64(3) + Integer(2)`, `np.int64(3) / Integer(2)`, `Integer(2) * np.float64(1.5)` | NumPy's: `np.int64(5)`, `np.float64(1.5)`, `np.float64(3.0)` |
| `sum([])`, `sum([int(1)])`, `sum([Integer(1)])` | int `0`, int `1`, Integer `1` |
| `max(int(1), Integer(1))`, `max(Integer(1), int(1))` | the first: int, Integer (Python's rule) |

**A bool on the left.** Python calls the left operand's method first unless the right operand's type is a subclass of
the left's. Integer is not a subclass of `bool`, so in `True + Integer(1)` and `True / Integer(2)` Python runs
`bool`'s (that is, `int`'s) method, which gives `int` `2` and `float` `0.5`; an `int` subclass with reflected methods
can't reach Sage's Integer `2` and Rational `1/2`. So the Sage-mode compiler routes an arithmetic operator whose left
operand is a `bool` and whose right operand is an Integer through the model (as `Integer(left) op right`), in both
runtimes. Code that isn't compiled in Sage mode (a Python module the user imports) keeps Python's answer.

**A difference from Sage, by design (X7; William's rationale in section 6).** `isinstance(ZZ(2), int)` stays True, as the subclass makes it. Sage's Integer
isn't an `int` (it is a `numbers.Integral`). But 230 `isinstance(..., int)` checks in `lib/_sage*.py` and `sage_all`
accept Sage's integers today, and Python's own APIs take them through `__index__` either way. Making Integer a
non-`int` would break every one of those checks at once, for one row of parity. NUMERIC agrees, and William accepted it (section 6).

**Exact-type checks.** 33 `type(x) is int` / `== int` checks in `lib/` (14 files) no longer accept an Integer. Each
is listed in the implementing PR and given `isinstance` or an explicit Integer case, with a row.

## 3. Where Integers come from: the boundary, from a census of Sage

Integer literals are already preparsed to `Integer(...)`, which now returns the type. The hard part is the
**library's results**: hundreds of public functions and methods return ints today, often inside lists, and inside
the library they should keep computing with fast native ints.

**Sage doesn't always return an Integer** (D1). Sage 10.10 returns Python ints from, among others:
- `M.nrows()`, `M.ncols()`, `M.rank()`, `M.dimensions()`;
- `v.degree()`, `f.exponents()` and the keys of `f.dict()`;
- `n.nbits()`, `n.bit_length()`, `n.trailing_zero_bits()`;
- `randint()`;
- a graph's `order()`, `vertices()` and `degree()`.

So `M.nrows()/M.ncols()` is `1.0` in Sage, `f.exponents()[1]/f.exponents()[2]` is `0.2`, and `~M.rank()` is `-3`.
A blanket conversion would make those `1`, `1/5` and `1/2`: the same silent division errors this step removes, in the
other direction.

**The boundary table, from Sage.** The census runs the Sage-mode doctests and the sage-tests corpus under Sage 10.10,
instrumented to record, for each callable and each result position (the result itself, the elements of a returned
list or tuple, a dict's keys and values), whether Sage gives an `int` or an Integer. It writes
`lib/_integer_boundary.py`, a generated table (callable -> positions to convert), committed and checked like
`_sage_names.py` (`--write` and `--check`). A callable the census hasn't seen defaults to Integer, which is Sage's
common case, and every table entry has a row. **Mixed observations (E2):** where the census sees both `int` and
Integer at one (callable, position), for different inputs, `--check` fails until the entry has an explicit rule
(which input gives which, as Sage decides it) and a row for each case; the table never takes the first type it saw. The whole-corpus test (below) uses the same instrumentation, so the
census costs nothing extra, and it also shows which hot paths actually return ints.

**Where the table applies.** On the Sage-layer callables themselves: each callable in the table is wrapped where it is
defined, so its result is converted however it is called, including by the runtime (`map`, `sorted(key=...)`, `filter`,
`functools.reduce`). A conversion only at compiled call sites would miss those: `next(map(factorial, [Integer(5)])) /
int(7)` is `120/7` in Sage 10.10 and would be a float. Subscripts of Sage-layer objects (`P[0]`, `f[0]`) go through
their classes' `__getitem__`, as below. Python's builtins (`len`, `range`, `hash`, `int()`), Python
objects and values that are already Sage elements are never touched. `bool` stays `bool`.

**Iteration is the library's (D3).** Builtins that iterate (`list()`, `sorted()`, `sum()`, `max()`, `tuple()`,
unpacking, `set()`, `zip()`, ...) run inside the runtime, not in compiled Sage-mode code, so no compiler boundary
sees their elements. Sage gives Integers there: `list(Partition([3,1]))[0]/int(2)` is `3/2`, `sum(P)/int(5)` is
`4/5`. So the Sage-layer container classes yield Integers themselves: their `__iter__` and `__getitem__` (and the
elements they store, where they store Python lists) give the census's types. **A generic default first (E1):** the
Sage-layer container classes share a base whose `__iter__` and `__getitem__` turn an exact `int` into an Integer, so
every family yields Integers from the day `int` becomes Python's; a family then refines that by the census only
where Sage gives a Python int. The whole-corpus test sees it through `list()` of every Sage-layer iterable it meets.

**The check.** The whole-corpus test runs every Sage-mode doctest example and the sage-tests corpus under an
instrumented build. It fails on any value that reaches the top level, or an element reached through `list()`, whose
type (`int` or Integer) differs from Sage 10.10's at the same place. The B22 corpus's X6 rows,
`design/integer-rows/sem.sage` and NUMERIC's 132 rows are the fixed rows, both operand orders.

## 4. Speed: measured, and the native fast path

On the CI image VM: pyjs as built at b4988e10, and CPython 3.12 for comparison. The scripts are in
`design/integer-rows/`.

**One operation, `10^5` times** (`bench_int.py`):

| | pyjs | CPython |
|---|---|---|
| `int + int` | 0.03 µs | 0.06 µs |
| `Integer + Integer`, a Python-level `int` subclass | 0.65 µs (×20) | 0.30 µs (×5) |
| `Integer + int` | 0.57 µs | 0.31 µs |
| a bare `int` subclass (no overrides) | 0.28 µs (×9: a boxed subclass value) | 0.05 µs |
| bigint `3^200 * 3^200` | 0.2 µs → 0.8 µs | 0.2 µs → 0.4 µs |

**Loops written with Integers** (`bench_loops.py`):

| Loop | pyjs, native → Integer | CPython |
|---|---|---|
| sum of squares, `10^5` | 0.002 → 0.151 s (×79) | ×8 |
| Collatz, small ints with branching | 0.007 → 0.462 s (×62) | ×10 |
| Fibonacci to F(20000), big ints | 0.005 → 0.018 s (×3.4) | ×2.2 |
| `2999!` by a loop (the product over `range(1, 3000)`) | 0.003 → 0.005 s (×1.7) | ×1.9 |

**The boundary check**, `_w(r)` on a call's result: 0.25 µs a call in pyjs, 0.19 µs in CPython.

**What these mean.**
- Big-integer work barely notices, because the arithmetic dominates.
- Sage-mode user code is already dominated by library calls: `sum(ZZ(i) for i in range(10^5))` takes 3.0 s today,
  about 30 µs an iteration, of which an Integer add would be 0.6 µs.
- Tight loops of small-integer arithmetic in user code become 60–80× slower than today's native ints. Today's speed
  is the speed of the wrong semantics, but it is a real cost. In Sage itself an Integer operation costs about
  0.05–0.1 µs (Cython and GMP), against Python's int at about 0.03 µs.

**The native fast path** (phase 2, in the pyjs runtime). `Integer` becomes a builtin type of the runtime (TypeScript,
beside `int`), with its arithmetic native and closed, Rational's division through one hook, and no Python-level
dispatch.
- Lower bound for a boxed subclass value: the bare subclass's 0.28 µs, about 2.3× better than the Python-level class.
- Getting near native int (about 0.03 µs) needs an unboxed tag for Integer in the runtime's value representation.
  That is a larger change in `src/runtime` (`ops.ts`, `object.ts`): every fast path that tests "is this a small
  int" learns a second tag.
- Phase 1 alone is not shippable (William, section 6): phase 1 and the boxed native type land together, in one
  queue window. The unboxed tag follows only if the corpora timings show the boxed type's cost. Each step gets the
  same before-and-after table.

## 5. Plan and acceptance

1. **M1b-1** (`lib/_parents.py`, `lib/_sage_lang.py`, `lib/sage_all.py`):
   - the Integer type in both runtimes, with methods moved from the `int` installation onto Integer;
   - `Integer(x)` and `ZZ(x)` return it, and `parent_of` and `parent()` tell Integer from `int`;
   - the 33 exact-type checks;
   - rows: section 1's table, section 2's operator table, B22's X6 rows (the gate's allow file shrinks by those 32
     rows), and `int`'s Python semantics (`int(2)/int(3)`, `len(l)/int(2)`, `int(7)//2`);
   - p-adic comparison with an Integer (from #2609; backlog #2764). Sage first compares the operands at their common
     absolute precision: if they agree there they are equal, whatever the operand order. With
     `a = Zp(5, 6)(2, absprec=2)`, Sage 10.10 gives `(ZZ(27) == a, ZZ(27) > a, a > ZZ(27))` as `(True, False, False)`
     (27 and 2 agree modulo $5^2$). Only when they differ there does the operand order decide, the left operand being the
     greater: `(ZZ(26) < a, ZZ(26) > a, a < ZZ(26), a > ZZ(26))` is `(False, True, False, True)`. Sagebrush at the
     #2631 merge (65db010d) gives `(True, False, False, True)`: the rows with the p-adic on the left already match, and
     the two with the Integer on the left differ, because an Integer there is still Python's `int`, so the comparison
     reaches the p-adic's reflected method, which answers as if the p-adic were on the left. Integer gets the
     comparison hook that Rational has, so that an Integer on the left answers by `_cmp_scalar_left` in
     `lib/_sage_padic.py` (on master since #2609), and `test/padic-scalar-left-m1b.test.ts` (also from #2609),
     which then fails on purpose, flips to the Sage rows. All six rows are pinned, both operand orders.
2. **M1b-2**: the census under Sage 10.10 and the generated `lib/_integer_boundary.py`; the Sage-mode compiler's
   conversion at calls and subscripts by that table (`src/`); the generic container default of section 3; and the
   whole-corpus test of section 3.
3. **M1b-3, per family:** where the census says Sage yields a Python int, the family's containers refine the default.
   The families whose ints the whole-corpus test reaches refine **in the M1b-2 merge**, so the gate is green there:
   graphs (`[v / int(2) for v in graphs.PathGraph(3)]` is `[0.0, 0.5, 1.0]` in Sage 10.10, while the default would
   give `[0, 1/2, 1]`), matrices' `dimensions()` lists, and polynomials' `exponents()` and `dict()` keys. M1b-3 is the
   rest: families the corpus doesn't reach, each with its own rows.

**The merge order (E1).** Today the library's ints act as Integers, so `binomial(5,2)/factorial(3)` is `5/3`, as in
Sage. M1b-1 alone would make `int` Python's (`int/int` a float) before anything converts the library's results, and
that quotient, `divisors(6)[0]/divisors(6)[1]`, `list(Partition([3,1]))[0]/int(2)` and the like would become floats on
master: silent wrong values. So M1b-1 and M1b-2 land in one merge (one PR, or M1b-1 behind a switch, off, until M1b-2
turns it on), with the whole-corpus test green at that merge and these transition rows pinned in it. M1b-3 only
refines types the default already gets mostly right, so it has no such window.
4. **Phase 2, with M1b-1 (section 6):** the boxed native Integer type in pyjs, stacked with M1b-1 and M1b-2 and
   enqueued back to back in one window, under the merge gate of section 6.

Each PR runs the B22 replay gate, the full sage-tests, the doctests and section 4's benchmarks, before and after, and
goes to ENGINE, NUMERIC and Codex.

**Not affected:** Python mode (no preparser, no boundary) and Magma mode (its own integer type, `RngIntElt`, through
`_magma.py`).

## 6. William's decisions

1. `isinstance(ZZ(2), int)` stays True (X7): **decided (Dec 1, 2026).** Integer stays a subclass of `int`. It is a
   difference from Sage, and a deliberate improvement, not a compromise. William: *"in sagemath I WANTED to do that, but
   it's just not possible, because in sage Integer is a Cython extension type and it can't derive from built in types.
   So I'm glad we can do this in sagebrush."* It holds under option (a): the native box is an `int` subclass.
2. Phase 1's cost in tight small-integer user loops (60–80× today's int speed): **decided (Dec 2, 2026).** Phase 1
   (Integer as a Python-level class) does not ship on its own. M1b-1 lands only together with phase 2, the native
   Integer type in pyjs (section 4), in one queue window. Python's measured model puts the boxed native type at about
   2–3× on the small-integer loops and 1.1–1.3× on big-integer loops; an unboxed variant (about 1.2–1.5×) follows
   only if the corpora timings call for it. The phase-1+2 stack's merge gate shows, before and after:
   - (a) `bench_loops.py` under its budget, in a pinned before-and-after table;
   - (b) no timing regression in Python-mode code on plain ints: pyjs's own performance set and the corpora timings;
   - (c) every existing corpus and census green, including the NumPy, matplotlib, MATLAB and Sage corpora, which pass
     ints through the runtime;
   - (d) Python's `int` semantics unchanged: the operator table, `bool`, hash and dict keys, `json`, `pickle`,
     `isinstance` and the library's 230 `int` checks.
   William: the fix must not be "integer performance fixed, everything else broken because nobody looked".
3. Phase 2's form: **decided (Dec 2, 2026): option (a).** The prototype showed that an Integer check inside the
   shared operators slows plain Python ints (pyperformance +2.9% at the fastest variant), and placed last it leaves
   Integer at 5–11×. So Integer is a native box, a subclass of `int`, and only Sage-mode compiled code calls new
   operator functions that test it first (about 2.2–3.1× on the small-integer loops, at or below today's speed on
   big-integer loops). Python-mode code is untouched: its generated code is asserted byte-identical. William's
   conditions hold, as measured: `int(5)*int(7)` in Sage mode stays a plain int at plain-int speed, and `range()`
   yields plain ints, as in SageMath. The gate adds to (a)–(d):
   - Sage-mode rows on plain ints within about 5%, interleaved and repeated;
   - QQ, GF(p), Mod, RR, RDF, and polynomials and matrices over them: results byte-identical, with before-and-after
     timings in both directions (Integer op X and X op Integer). Those classes unwrap an Integer to `int` where they
     take it in (constructors, coercion maps), so their inner arithmetic stays on plain ints;
   - the full Sage corpora and doctests.
   The unboxed variant (about 1.2–1.5×) comes later, only if the corpora need it.
4. Exact rows (William, Dec 2, 2026, after trying sagebrush.space 0.10.2), Sage mode, pinned in the M1b gate, each as
   Sage 10.10 prints it:

   | Expression | Sage 10.10 | Owner |
   | --- | --- | --- |
   | `type(1)`, `repr(type(1))` | `<class 'sage.rings.integer.Integer'>` | the native type: `__module__` `sage.rings.integer`, qualname `Integer`, importable for pickle |
   | `parent(1)` | `Integer Ring` | coercion (M1b-1) |
   | `parent(int(1))`, `type(int(1))` | `<class 'int'>`, `<class 'int'>` | coercion (M1b-1): `parent()` of a plain `int` is its type |

   In Python mode `type(1)` stays `<class 'int'>`.
