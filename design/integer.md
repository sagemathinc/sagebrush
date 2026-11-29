# Sage's Integer as its own type (coercion step M1b)

Status: draft r1, for William, ENGINE, NUMERIC and Codex (Nov 29, 2026). It is a design with measurements. No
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
- Every integer that Sage's own code produces, a literal or a library result, is an Integer.
- Python's builtins (`len`, `range`, `int()`, `hash`) produce Python ints, which keep Python's semantics.
- Mixing the two follows the coercion model: `int` coerces into ZZ, so `Integer op int` is in ZZ (and `/` gives
  QQ), and `int op int` is Python's.

## 2. The type

`Integer` is a subclass of `int`, in both runtimes: the CPython runtime's class, moved into the mode-neutral
`lib/_parents.py` as ZZ's element.
- **Closed under its operations.** `+ - * // % ** (exponent >= 0)`, the unary operators, `&`, `|`, `^` (Python's xor;
  the preparser turns Sage's `^` into `**`), `<<` and `>>` all give Integers, with an `int` on either side.
- **Division.** `Integer / Integer`, `Integer / int` and `int / Integer` give a Rational, as do negative powers. `int /
  int` is untouched.
- **Shared with `int`.** Comparison and hashing are `int`'s (`hash(ZZ(2)) == hash(2)`, `ZZ(2) == 2`). `int(Integer)`
  is an `int`. `Integer.parent()` is ZZ, and the model's `parent_of` gives ZZ for an Integer and `<class 'int'>` for an
  int (X6 resolved).
- **A known difference from Sage.** `isinstance(ZZ(2), int)` stays True, as the subclass makes it. Sage's Integer
  isn't an `int`. But 230 `isinstance(..., int)` checks in `lib/_sage*.py` and `sage_all` accept Sage's integers
  today, and Python's own APIs (indexing, `range`, slicing) take them through `__index__` either way. Making Integer a
  non-`int` would break every one of those checks at once, for one row of parity. This goes in the exception table, as
  X6's successor (X7), with its row.
- **Exact-type checks.** 33 `type(x) is int` / `== int` checks in `lib/` (14 files) no longer accept an Integer. Each
  is listed in the implementing PR and given `isinstance` or an explicit Integer case, with a row.

## 3. Where Integers come from: the boundary

Integer literals are already preparsed to `Integer(...)`, which now returns the type. The hard part is the
**library's results**. Hundreds of public functions and methods return ints today, often inside lists, and internally
they should keep computing with fast native ints.

**The proposal:** convert at the boundary between Sage-mode user code and the Sage library, in the Sage-mode compiler,
never inside the library:
- **The result of a call to a Sage-layer callable** (a function or method defined in a Sage-layer module or class).
  An exact `int` becomes an Integer. A `list` or `tuple` of ints has its exact ints converted, one level deep.
- **Subscripts and iteration of Sage-layer objects** (`P[0]`, `for d in Partition(...)`, `f[0]` of a polynomial),
  converted the same way.
- **Never touched:** Python's builtins (`len`, `range`, `sum` of Python ints, `hash`), Python objects, and values
  that are already Sage elements. `bool` stays `bool`. In Sage mode, `sum` of Integers is an Integer by the
  closure in section 2.

Why the boundary:
- It fixes every public API at once, including ones not yet written, instead of an audit of hundreds of return sites
  that new code would keep missing.
- The library's internal loops keep native ints (section 4's cost applies only to user code).
- The rule is mechanical, so a test can check it everywhere.

The cost is one type check per call result (measured below). The rule's two edges:
- **A library function that should return a Python int.** Sage's own API has almost none (`__len__` and `__hash__`
  go through builtins). Any found is marked `@python_int` and given a row.
- **Ints inside other structures** (a dict of exponents, a matrix's list of lists). These are converted by the
  owning family's API when it migrates (M2 to M9), and listed meanwhile.

**The check.** A generated test runs every Sage-mode doctest example and the sage-tests corpus under an
instrumented build, and fails on any value that reaches the top level as an exact `int` where Sage 10.10 gives an
Integer. The B22 corpus's X6 rows and `design/integer-rows/sem.sage` are the rows, both operand orders.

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
| `3000!` by a loop | 0.003 → 0.005 s (×1.7) | ×1.9 |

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
- I propose phase 1 first, the Python-level class, which is correct everywhere and in both runtimes. Phase 2 follows
  only if real workloads (the tutorial and sagebook corpora, the sage-tests timings) show the cost, with the boxed
  native type before any unboxed tag. Each phase gets the same before-and-after table.

## 5. Plan and acceptance

1. **M1b-1** (`lib/_parents.py`, `lib/_sage_lang.py`, `lib/sage_all.py`):
   - the Integer type in both runtimes, with methods moved from the `int` installation onto Integer;
   - `Integer(x)` and `ZZ(x)` return it, and `parent_of` and `parent()` tell Integer from `int`;
   - the 33 exact-type checks;
   - rows: section 1's table, B22's X6 rows (the gate's allow file shrinks by those 32 rows), and `int`'s Python
     semantics (`int(2)/int(3)`, `len(l)/int(2)`, `int(7)//2`).
2. **M1b-2** (the Sage-mode compiler, `src/`): the boundary conversion for calls, subscripts and iteration, and the
   generated whole-corpus test of section 3.
3. **Phase 2, if measured to be needed:** the native Integer type.

Each PR runs the B22 replay gate, the full sage-tests, the doctests and section 4's benchmarks, before and after, and
goes to ENGINE, NUMERIC and Codex.

**Not affected:** Python mode (no preparser, no boundary) and Magma mode (its own integer type, `RngIntElt`, through
`_magma.py`).

## 6. Open questions for William

1. Is `isinstance(ZZ(2), int)` being True acceptable (X7)? The alternative breaks the 230 library checks for one row
   of parity.
2. Phase 1's cost in tight small-integer user loops (60–80× today's int speed, about 0.6 µs an operation): accept it
   until measured on real workloads, or require phase 2 before M1b-1 merges?
