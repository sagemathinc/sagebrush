# The coercion model: parents, elements, conversion and coercion

**The principle (William, Dec 2, 2026).** *"These basics are tricky. We did work them out in sagemath as correctly as
we could and our decisions stood the test of time."* So for the basics (types, parents, `int` against `Integer`,
division, coercion), SageMath's behaviour is the default. Sagebrush deviates only where Sage was technically
constrained, such as X7 (Cython can't subclass `int`), or silently wrong, such as Sage's misrounded conversion of
algebraic numbers (sage-tests/test_b104_p1.deviations.md). Each deviation is recorded with its reason: in the
exceptions table below, or in a test's deviations file.

Status: draft r4 for review by ENGINE and NUMERIC (Nov 29, 2026). r2 answers ENGINE's E1-E7 on r1, r3 NUMERIC's
N1-N5, and r4 the Codex review's seven items on r1 (K1-K6; K7, cache lifecycle, is r2's E1 and E2), both lanes' notes
on r3, the numpy question, and NUMERIC's N6 on r4 (the embedded-field precision wording). r5 answers the Codex review's K5 and K7 on r4
(terminal negatives, the exception table, the registration lifecycle) and K6's wording, with ENGINE's E8 (no lookup
before a parent's freeze). It is a design. No
code lands with it.

**Goal.** Sagebrush's Sage layer has one framework that decides, for any two objects, whether and where they can be
combined. This replaces the per-family special cases it has today. Magma mode shares the same elements.

**Method.** Sage's behaviour here comes from its documentation (the reference manual's coercion chapter, `sage.structure.coerce`,
`sage.categories.pushout`) and from running Sage 10.10 as a black box . It never comes from Sage's
source: Sagebrush shares no code with Sage.

**The specification** is the B12 coercion audit (Codex) at master 1f82aba3, report SHA256
`8b943d8b86655a5f9b52a2104e3758149974c0d8e0679d464d5001f0693adc54`. Its evidence holds:
- a 45-parent by 45-parent grid, 4,050 rows and 12,150 observations against Sage 10.10;
- every disagreement as a B12-C record;
- a census of today's dispatch sites.

Its representative families C1 to C13 are this design's acceptance rows. Each must come out right from the general rules
below, not from a case written for it.

## 1. What is wrong today

There is no `Parent` or `Element` base. `parent(x)` (`lib/sage_all.py:481`) is an `isinstance` ladder. The 50
`lib/_sage*.py` modules contain 1,282 `isinstance` calls. B12's census counts 1,164 dispatch references in 1,142
handlers across 123 groups. Each family decides mixed arithmetic for itself:
- four separate polynomial implementations each promote bases locally;
- matrices, finite fields, p-adics and power series each have their own `_coerce` or `_pushout`.

Only `_sage_mpoly.py` has `has_coerce_map_from` and `coerce` (lines 717 and 737).

Symptoms, from 40 Sage 10.10 rows run through Sagebrush at e61da3a1. 20 of the 40 differ:
- **The coercion API is absent.** `ZZ.has_coerce_map_from(QQ)`, `QQ.coerce(2)`, `K.coerce(L(3))` and `QQ['x'].construction()`
  all raise `AttributeError`.
- **Silent wrong answers.** `x + a`, with x in $\mathbb{Q}[x]$ and $a^2 = 2$ in $K$, returns `2*a`: the polynomial is
  evaluated at $a$ (B12 C5). Sage gives `x + a` in $K[x]$. B12 lists 232 such P2 observations, for example C1
  (`QQ(2) + t` stays in $\mathbb{Z}[t]$), C3 (`ComplexField(100) + CC` keeps 100 bits) and C11 (a matrix built from a
  polynomial constant has the wrong shape).
- **Refusals with other texts.** `x + y` (different variables) gives "unsupported operation on polynomials in x and y".
  Sage gives `unsupported operand parent(s) for +: 'Univariate Polynomial Ring in x over Integer Ring' and 'Univariate
  Polynomial Ring in y over Rational Field'`.
- **The Magma layer loses parents** (#2535). Integral rationals collapse to `int`, so in Magma mode
  `IsUnit(Coefficient(2*x, 1))` is false where Magma says true.

Rows: the probe scripts rows1 to rows10 and their outputs (Sage 10.10, and Sagebrush at e61da3a1) are in
`design/coercion-rows/`.

## 2. Concepts, as Sage defines them

- **Parent:** a set with structure (ZZ, QQ, RR, $\mathbb{Q}[x]$, a number field, a matrix space). Every element
  knows its parent. Parents are unique: constructing the same parent twice gives the same object (`ZZ['x'] is ZZ['x']`).
- **Conversion** `R(x)`: make sense of x in R if at all possible, a cast. It can lose information, can depend on the
  value, and is never applied implicitly.
  - `ZZ(4/2)` is `2`, and `ZZ(1/2)` raises `TypeError: no conversion of this rational to integer`.
  - `K(L(3))` is `3` in $K$ for unrelated number fields (the lesson note on conversion vs coercion).
- **Coercion:** a map $S \to R$ that is unique, natural and structure-preserving, defined for every element of $S$, and
  compatible with all other coercions (the diagram commutes). Arithmetic uses only coercions.
  - `ZZ.coerce(4/2)` raises `TypeError: no canonical coercion from Rational Field to Integer Ring` even though the value is integral.
  - `K.has_coerce_map_from(L)` is False.
- **The coercion model** decides binary operations between elements of different parents, in the order of §6:
  - for a multiplicative operator, an **action** first, such as scalar multiplication;
  - then a direct coercion in one direction;
  - otherwise a **pushout**, the smallest parent both coerce into, found from their constructions;
  - otherwise a `TypeError`.
- **Construction functor:** how a parent is built from a simpler one, for example $\mathbb{Q}[t] =
  \text{Poly}[t](\mathbb{Q})$ and $\mathbb{Q} = \text{Frac}(\mathbb{Z})$. Each functor has a rank, and pushouts merge two
  towers of functors by rank (§5).

## 3. The base classes (`lib/_parents.py`, mode-neutral)

One new module, imported by `lib/sage_all.py` and `lib/_magma.py` and by nothing mode-specific in reverse. It defines:

```python
class Parent:
    # conversion
    def __call__(self, x, *args, **kw):   # R(x)
        if not args and not kw:
            P = parent_of(x)
            if P is self: return x
            mor = self.coerce_map_from(P)
            if mor is not None: return mor(x)
        return self._element_constructor_(x, *args, **kw)   # family code: may raise TypeError

    # coercion: discovery, cached per (self, S)
    def _coerce_map_from_(self, S): return None   # family hook: True, a Map, or None/False
    def has_coerce_map_from(self, S) -> bool
    def coerce_map_from(self, S) -> Map | None
    def coerce(self, x)                            # TypeError: no canonical coercion from {S} to {self}
    def construction(self) -> (ConstructionFunctor, Parent) | None
    def register_embedding(self, mor)              # a coercion from self into an ambient parent (§7); only while the
                                                   # parent is being constructed (§4, the lifecycle)
    def _repr_(self) -> str                        # the parent's Sage name, used in error texts

class Element:
    __slots__ = ("_parent",)
    def parent(self): return self._parent
    def __add__(self, other):   # likewise for sub, mul, truediv, floordiv, mod, pow (exponent: §6), and comparisons
        if parent_of(other) is self._parent: return self._add_(other)
        return coercion_model.bin_op(self, other, operator.add)
    def __radd__(self, other): return coercion_model.bin_op(other, self, operator.add)
    def _add_(self, other): ...   # family code: both operands have the same parent
```

**Family code implements only:**
- `_element_constructor_` (conversion);
- `_coerce_map_from_` (which parents coerce in);
- `construction()`;
- the same-parent operations (`_add_`, `_mul_`, ...).

Nothing else in a family looks at the other operand's type. That is how the `isinstance` dispatch goes away.

**Python numbers:**
- `parent_of(x)` gives ZZ for `int` (and `bool`, as `True + ZZ(1) == 2` in ZZ shows);
- a `float` or `complex` is its own parent, the Python type, as in Sage: `float(1) + QQ(1)` is a `float`, `float(1) +
  RR(1)` is in RR, and `float(2.5) + ZZ['x'].gen()` is in $\mathrm{RDF}[x]$.
- The rules live in the model's table for Python types, so families never test for `int`.

**Rationals keep their parent** (#2535): the QQ element is `sage_all.Rational`, today a `Fraction` subclass, moved into
`_parents.py` as `Element`'s QQ case.
- An integral rational stays in QQ: `QQ(2).parent() is QQ`. Only explicit conversion `ZZ(q)` changes the parent.
- ZZ elements are `Integer`.
- Magma mode maps these parents to its categories: QQ to the Rational Field (`FldRatElt`), ZZ to `RngIntElt`.
- Interim, before the migration: `_qelt()` in `lib/_magma.py` already returns this type.

## 4. Discovery and caching

`R.coerce_map_from(S)` is computed once per pair and cached in `R._coerce_cache`, keyed by S.

**The cache key (E6).** Each parent computes, once, a **construction key**: a hash of its construction arguments, for
example `("Poly", base_key, ("t",))` or `("NF", defining polynomial, generator name, embedding)`.
- Lookups compare identity first, then the construction key's hash. `__eq__` runs only on a hash match.
- So a mixed operation never pays for comparing two number fields' polynomials, even before every family's parents are
  unique (§12.2).

Discovery, in order:
1. `S is R`: the identity.
2. `R._coerce_map_from_(S)`: the family's direct rule, for example "QQ from ZZ", "$\mathbb{Q}[x]$ from anything that
   coerces into QQ", "RealField(q) from RealField(p) when $p \ge q$", "Zmod(m) from Zmod(n) when $m \mid n$". It answers
   in three ways (K5):
   - a Map, or True: there is a coercion;
   - **False: a terminal negative.** There is none, and discovery stops: steps 3 and 4 never look for a composite. SR
     answers False for an unembedded number field, so $SR \leftarrow \mathbb{Q}(t) \leftarrow K$ never composes into $SR
     \leftarrow K$, although both of its edges exist, as in Sage 10.10 (the exception table, §12.5);
   - None: no direct rule, and steps 3 and 4 may look.
3. **S's registered embeddings** (§7): if S embeds into some T, and R coerces from T, the composite is a coercion.
4. **Composites through R's declared coercion sources:** a short list per parent, searched depth-first with a depth
   bound of 4 and a visited set. A composite is accepted only if no parent on its path answers the terminal negative
   for its own pair with S.

A negative answer is cached too, False and None alike. **Never cached:** a typed `CoercionException` from the depth
bound or a reentrancy guard (§9). Such an answer is a refusal of this search, not a fact about the pair, so the next
lookup searches again.

**The lifecycle (K7).** A parent's coercion data is everything discovery reads about it: its
`_coerce_map_from_`, its registered embeddings and its declared sources.
- **The registration phase.** A constructor registers all of it first, then calls `_freeze_coercion_()`, before anything
  else it does can reach the model. `register_embedding` and declaring a source work only before the freeze, and raise
  afterwards (`RuntimeError: coercion data of <R> is frozen`).
- **No lookup before the freeze (E8).** Any discovery, action or pushout lookup that involves a parent not yet frozen
  raises a typed `CoercionException("<R> is still being constructed")`, which is never cached. So no cache entry can
  ever be computed from incomplete data.
- **What a constructor can still do before its freeze:** build its own elements (`_element_constructor_`), use
  same-parent arithmetic (the fast path, which never enters the model), and call an explicit Map it holds (checking an
  embedding by applying the map it was given). None of these touch discovery.
- A number field's embedding is given to its constructor (`NumberField(f, embedding=r)`), so this costs nothing in use.
- Consequence: no registration can come after a lookup that involved the parent. A cached answer, positive or negative,
  for a map, an action or a pushout is therefore never stale, and no cache needs invalidating or an epoch.
- Rows:
  - before and after: the constructor registers the embedding, and the first lookup sees it;
  - late: `register_embedding` after construction raises, and every earlier and later answer is the same;
  - after eviction: an evicted entry recomputes to the same answer;
  - a depth-bound refusal is not cached: the next lookup, with a higher bound in the test, succeeds;
  - a constructor that triggers a lookup on itself before its freeze raises the typed CoercionException, and after
    construction the same lookup gives the frozen data's answer (E8).

**Determinism (E2).** The answer for (R, S) is a function of the declared rules alone. It never depends on session
history or search order:
- **Declared rules only.** Discovery uses only `R._coerce_map_from_`, S's registered embeddings and R's declared
  coercion sources. It never uses another pair's cache entry as an edge, so a warm cache can't find a composite a cold
  one doesn't.
- **A fixed choice.** When several composites or several embeddings apply, the model takes the first in declaration
  order. The declaration order is part of each family's code, not of registration time. A debug check (on in tests)
  evaluates all candidates on a fixed, seeded sample of elements, so that a disagreement reproduces, and fails if they
  disagree.
- **Consequence:** clearing or evicting any cache entry can't change an answer, which is what makes E1's eviction safe.

**Termination (E3).**
- Discovery never calls `pushout` or `get_action`, and never performs arithmetic. Family hooks
  (`_coerce_map_from_`, `construction`) must be pure lookups on parent data, and must not call `bin_op` or build
  elements of other parents.
- `pushout` may call `has_coerce_map_from` (step 5). `get_action` may call `pushout` for a base change (§6). Neither
  calls back into `bin_op`.
- Every entry point (discovery, pushout, get_action, the compatibility hook of §9) carries a depth counter. Past its
  bound it raises a typed `CoercionException("coercion search too deep: R, S")`, never a `RecursionError`. In wasm a
  native stack overflow is a trap, not an exception.

**Memory (E1).** Parents are created implicitly and in loops: `Zmod(n)` over a range, `RealField(prec)` for a computed
precision, matrix spaces per dimension, every pushout's result. So the pair caches can't hold strong references.
- They are **weakly keyed**: an entry dies with either parent. Where the runtime has no usable weak references, each
  parent's cache is a bounded LRU (256 entries), under a global cap (65,536 entries) evicted oldest first.
- The caches only memoise (see Determinism), so eviction changes speed, never answers.
- **A cached Map must not hold its parents strongly**, or the weak keying never fires. A Map holds its domain (and
  codomain, when it is cached under it) weakly, or the cache keeps maps apart from the parents. M1 includes the
  $10^5$-parent test below, not a later PR.
- The pushout cache follows the same rule.
- Test: a loop that creates $10^5$ parents (`Zmod(n)` for $n < 10^5$, each mixed with ZZ) runs in bounded memory. Its peak
  must stay under a stated ceiling, measured on a spot VM.

## 5. Pushout

When neither `R.has_coerce_map_from(S)` nor the reverse holds, the model looks for the pushout $P$ of R and S.
1. **Towers.** Unwind each parent's `construction()` to its base: $R = F_k \circ \cdots \circ F_1(B_R)$. ZZ, AA and SR
   have no construction; they are towers of length 0.
2. **A common base.** Find a parent $B$ that both bases coerce into, usually ZZ. Only the two bases and their own
   declared coercion targets are tried, at most 8 candidates, using §4's discovery. If none works, fail.
3. **Merge the two towers**, from the base up, the way two sorted lists merge (K1). Each tower's own order is never
   changed: at each step compare the next functor of each tower, and take the one of smaller rank. A global sort of
   both towers by rank would be wrong, because a tower isn't ordered by rank. ZZ[[s]] is $\text{Completion}[s]$ (rank 4)
   applied above $\text{Poly}[s]$ (rank 9).
   - ZZ[[s]] and Zmod(6) (C7): Quotient (4.5) comes before Poly[s] (9), then Completion[s], giving (Z/6)[[s]].
   - Frac(QQ[t]) and RR (C9): the shared FractionField, then Completion (4) before Poly[t] (9), then FractionField,
     giving Frac(RR[t]).

   Where both towers' next functors are of the same kind, the two functors are asked to merge, for example:
   - two `Completion[+Infinity, prec]` merge to the smaller precision;
   - two quotient functors by $n\mathbb{Z}$ and $m\mathbb{Z}$ merge to $\gcd(n, m)\mathbb{Z}$;
   - two `Poly[t]` with the same variable merge to one.

   Functors that can't merge and have equal rank are ambiguous, so the pushout fails. Rows: C7 and C9, and a
   global-sort mutant (§11).
4. **Apply** the merged tower to $B$ to get $P$, always through each family's public constructor (`PolynomialRing`,
   `Zmod`, `RealField`, `MatrixSpace`, ...), never a private fast path. So building $P$ (a GF(q) table, a matrix space
   over a new base) passes the same admission checks and Stop polls as building it directly (E7).
   - The pushout itself is bounded: precision merges only shrink, quotient merges only take gcds, and the merged tower
     is no longer than the two towers together.
5. **Require coercions** from both R and S into $P$. This step is easy to miss: `pushout(GF(5), QQ)` exists (it is
   GF(5)), but QQ does not coerce into GF(5), so `GF(5)(3) + 1/2` is a `TypeError`. That is B12 C13, right by construction.

**Ranks and merges** are as Sage 10.10 reports them (rows2):

| Functor | Rank | Merges with the same functor by |
|---|---|---|
| `FractionField` | 5 | (identical) |
| `QuotientFunctor` | 4.5 | ideal sum (Zmod: gcd) |
| `Completion[p or +Infinity, prec]` | 4 | the same $p$; then for $+\infty$ the type precedence below and the **smaller** precision, and for a prime $p$ the **larger** cap with Sage's p-adic type merge (N1) |
| `AlgebraicExtensionFunctor` / `AlgebraicClosureFunctor` | 3 | (identical, or via the embeddings of §7) |
| `Poly[t]` / `MPoly[t,u]` | 9 | the same variable names |
| `MatrixFunctor` | 10 | the same dimensions |

**Real and complex completions (N2).** Two `Completion[+Infinity]` functors merge by type first, then precision.
The types are MPFR (RR, RealField(p)), double (RDF), interval (RIF), ball (RBF) and lazy (RLF). The **pushout's type
precedence** is: interval over MPFR (`pushout(RR, RIF)` is RIF), and MPFR over double (`pushout(RDF, RealField(100))`
is RealField(53)), then the smaller precision. Ball and lazy are reached through their own coercions, not through this
merge. That is the pushout's choice only. Direct coercions decide first, so `RDF + RealField(100)` is in RDF. Sage
10.10 gives:
- `pushout(RR, RIF)` is RIF, but `RR + RIF` is a TypeError, because RR doesn't coerce into RIF. It is a second C13-style
  row for §5 step 5.
- `pushout(RDF, RealField(100))` is RealField(53), yet `RDF + RealField(100)` is in RDF by direct coercion. This row
  witnesses that direct coercion comes before pushout.
- Ball fields: RR, RDF, CC, CDF and RIF + RBF are all TypeErrors. RLF + RBF and AA + RBF are in RBF, and QQbar + RBF is in CBF.
- Mixed real and complex:
  - RR + CDF and CDF + RR are in CDF;
  - RDF + CC and CC + RDF are in CC (53 bits);
  - RR + QQbar is in CC, and RDF + QQbar is in CDF;
  - RealField(24) + QQbar is in ComplexField(24), and RealField(100) + CDF is in CDF;
  - RLF + QQbar and RLF + SR are TypeErrors, while AA + SR is in SR.

The precedence table is taken from these rows, the NUMERIC review's full 19-parent grid against Sage 10.10. M3 encodes it as
the functor's merge and checks every pair.

**p-adic completions (N1).**
- `Zp(5,10) + Zp(5,20)` is in Zp(5,20) in both orders, and `Zp(5,20).has_coerce_map_from(Zp(5,10))` is True. Qp
  behaves the same way.
- Types merge as Sage's: capped-absolute 20 + capped-relative 10 is in capped-absolute 20, and fixed-mod + capped-relative
  is a TypeError.

**Expected pushouts,** each a Sage 10.10 row:

| Operands | Pushout | B12 row |
|---|---|---|
| QQ and ZZ[t] | QQ[t] | C1 |
| Zmod(6)[t] and Zmod(10) | Zmod(2)[t] | C6 |
| ZZ[[s]] and Zmod(6) | (Z/6)[[s]] | C7 |
| QQ[t,u] and RR | RR[t,u] | C8 |
| Frac(QQ[t]) and RR | Frac(RR[t]) | C9 |
| Zp(5) and QQ | Qp(5) | C12 |
| K and QQ[t] | K[t] | C5 |
| CF(100) and CC | CC (53 bits) | C3 |
| RealField(24) and RealField(100) | RealField(24) | |
| MatrixSpace(ZZ, 2) and QQ | MatrixSpace(QQ, 2) | |
| ZZ[x] and QQ[y] | none: "Ambiguous Base Extension" | |

The ZZ[x] and QQ[y] case surfaces to the user as `unsupported operand parent(s) for +: ...`.

**Direct coercions run before any pushout.** CC coerces into SR, so `CC(1,2) + SR(1/2)` is in SR (C4). ZZ coerces into
AA, so `AA(2).sqrt() + 1` stays in AA (C2). Neither needs a construction.

**Both directions.** RR and RDF coerce into each other, and so do CC and CDF. The **left operand's parent** wins:
`RR(1) + RDF(1)` is in RR and `RDF(1) + RR(1)` is in RDF (rows3). The model applies this rule only when both maps exist.

Pushout results are cached per `(R, S, op)`, with the operator kept because actions depend on it. The cache is weak
and bounded as in §4.

## 6. Actions

Some operations aren't "convert both, then operate", for example a module element times a ring element, or a matrix
times a scalar. `get_action(R, S, op)` returns an Action or None:
- **Scalar multiplication** on a module, matrix space or polynomial ring M over base $B$, by an element of $S$:
  - when S coerces into $B$, act directly, for example `matrix(ZZ, 2) * 2`;
  - otherwise change the base to $P$ = `pushout(B, S)` and act there. `matrix(ZZ,2,[1,2,3,4]) * (1/2)` is in
    `MatrixSpace(QQ, 2)`, and `vector(ZZ,[1,2]) * x` is in a module over ZZ[x] (rows1).
  - **The guard (K3):** the scalar's parent must have a real coercion into $P$. `pushout(GF(5), QQ)` is GF(5), but QQ
    has no coercion into GF(5), so the following are all TypeErrors in Sage 10.10 (rows7), as C13 is for `+`:
    - `Mat(GF(5),2) * (1/2)` and `(1/2) * Mat(GF(5),2)`;
    - `vector(GF(5),[1,2]) * (1/2)`;
    - `GF(5)[t].gen() * (1/2)` and `Zmod(6)[t].gen() * (1/2)`.
  - **The module's base does not need a coercion into $P$**, which differs from the Codex review's reading (K3). Sage
    10.10 base-changes it anyway (rows8):
    - `RIF.has_coerce_map_from(RR)` is False and `RR(1) * RIF(1)` is a TypeError;
    - yet `Mat(RR,2) * RIF(1)`, `RIF(1) * Mat(RR,2)`, `vector(RR,[1,2]) * RIF(1)` and `RR['t'].gen() * RIF(1)` are all
      over RIF;
    - while `Mat(RR,2) + RIF(1)` is a TypeError.

    So the action requires $S \to P$, and changes $M$'s base to $P$ by the module's own base change. This is one of the
    §12.3 reference exceptions, pinned by these rows.
  - Mutants: the guard dropped (the rows7 TypeErrors succeed), and a $B \to P$ requirement added (the rows8 actions
    fail). Both are multiplication rows, which the addition grid can't catch.
- **Powers:** an integer exponent is an action of ZZ, never a coercion of the exponent into the base, so `x^2` stays
  in $\mathbb{Z}[x]$.
- **Integer division and `%`:** they follow the left parent's ring structure after coercion. `x//2` stays in
  $\mathbb{Z}[x]$ (rows1), while `x/2` is in $\mathbb{Q}[x]$, through the fraction field's coercion of the result.

`bin_op(x, y, op)`, in order. Sage 10.10's `coercion_model.explain` pins it (rows4):
1. the same parent;
2. **for `*`, `/` and `^` only**, an action of either operand on the other:
   - `ZZ[x] * QQ` is "Action discovered" (right scalar multiplication by QQ), with the result in QQ[x];
   - `Zmod(6)[t] * Zmod(10)` is an action, with the result over Z/2;
   - `Mat(ZZ,2) * QQ[t]` is an action, with the result in matrices over QQ[t];
   - `Mat(ZZ,2) * QQ^2` is a left action, with the result in QQ^2.
3. a direct coercion (with the left-wins tie-break);
4. a pushout. **`+` and `-` never use actions**: `ZZ[x] + QQ` and `Mat(ZZ,2) + QQ[t]` coerce both operands into the
   pushout ("Arithmetic performed after coercions").
5. otherwise (`QQ[t] * Mat(GF(5),2)` is "Unknown result parent") `TypeError: unsupported operand parent(s) for {op}: '{R}' and '{S}'`, with Sage's operator symbols `+`, `-`,
   `*`, `/`, `//`, `%` and `**` or `^` as Sage prints them.

Comparison `==`:
- with a common parent, compare there;
- with none, the answer is **False, not an error**: `a == L(3)` is False and `GF(5)(1) == QQ(1)` is False (rows1, rows3).

**Two conversions the rules must give, not special cases (K4):**
- **C10: `GF(5)(SR(1/2))` is 3.** A symbolic constant is converted structurally:
  - if it is a rational constant, its QQ value is extracted (numerator and denominator, never through `int()` or a
    float);
  - then QQ to GF(p) conversion takes the denominator's inverse mod $p$, and refuses (ZeroDivisionError, as Sage's) a
    denominator divisible by $p$;
  - an SR element that isn't a constant of a parent with a conversion into the target is a TypeError.
- **C11: `MatrixSpace(QQ, 2)(f)`, for a constant polynomial f = 2, is $2I$.** A matrix space's `_element_constructor_`
  decides "scalar or entries" by parent, not by iterability: an element whose parent converts into the base ring is a
  scalar, giving that multiple of the identity (a square space), before any attempt to read it as a sequence of entries.
  The shape is always the space's own. Sage 10.10: `MatrixSpace(QQ,2)(QQ['t,u'](2))` and `MatrixSpace(QQ,2)(QQ['t'](3))`
  are $2I$ and $3I$, and `MatrixSpace(QQ,2)([1,2,3,4])` reads entries (rows7).

## 7. Embeddings and number fields

- `NumberField(f, embedding=r)` registers a coercion $K \to$ **RLF** (the Real Lazy Field) through that root, or $K
  \to$ **CLF** for a complex root. This is never a map to a fixed RR or CC (K2): the lazy codomain keeps the exact
  element, so each target precision evaluates it there.
  - Sage evaluates the element's polynomial at the embedding by Horner in RealField(p). That is within a few ulps,
    not correctly rounded, and Sagebrush keeps parity with it (the #2439 ruling, N6).
  - Row (rows10): for $\sqrt 2$ in E, `c + RealField(100)(0)` is `1.4142135623730950488016887242108`, one ulp
    ($1.58 \cdot 10^{-30}$) above `RealField(100)(2).sqrt()`. M4 keeps this row, so the conversion can't silently become
    correctly rounded.
  - `E + AA` is exact. Sage's `coerce_embedding().codomain()` is RLF or CLF (N3). Everything else follows
  from RLF's and CLF's own coercions, and from AA and QQbar accepting embedded fields:
  - **a real-embedded E** goes into RR, RealField(100), RIF, RBF, AA, QQbar, RLF and SR, in both orders;
  - **a complex-embedded G**:
    - G + RR is in CC, and G + RealField(24) is in ComplexField(24);
    - G + RLF is in CLF, G + RIF in CIF, and G + QQbar in QQbar;
    - G + AA is a TypeError.
- An unembedded field has no embedding, so:
  - `RR.has_coerce_map_from(K)` is False and `a + RR(1)` is a TypeError, while `c + RR(1)` is in RR (rows1);
  - `pushout(K, RR)` fails with "No embedding into the complex numbers has been specified";
  - **except (N4) quadratic fields into RIF and CIF.** For $K = \mathbb{Q}(\sqrt 2)$ unembedded,
    `RIF.has_coerce_map_from(K)` is True, and `a + RIF(1)` is `2.414213562373095?`, the positive root. A cubic field gets
    a TypeError. This is Sage's quadratic-field behaviour, and M4 reproduces it with rows: a declared coercion source of
    RIF and CIF for quadratic fields, not a special case in the model.
- **Between unrelated number fields there is no coercion:** `a + b` is a TypeError. Conversion applies to rational values
  only: `K(L(3))` is 3, and `K(b)` is a TypeError (the lesson note).
- **A subfield with a known map** (relative extensions, `K.subfield()` results) registers that map as a coercion through
  the same mechanism.
- **Known differences kept:** the embedded-field cases tracked in #2437/#2448, and AA-to-double rounding (#2438), stay as
  documented exceptions with rows.

## 8. Error texts

These match Sage 10.10 exactly, and the rows check the full first line:

| Case | Text |
|---|---|
| no operation | `unsupported operand parent(s) for +: '<R>' and '<S>'` (R and S in Sage's parent names) |
| coerce | `no canonical coercion from <S> to <R>` |
| conversion refused | the family's text, for example `no conversion of this rational to integer` |
| pushout ambiguity | `CoercionException`: `('Ambiguous Base Extension', R, S)`, as `pushout()` raises it. Arithmetic turns it into the no-operation text. |

A parent's name is its `_repr_()`: "Univariate Polynomial Ring in x over Integer Ring", "Number Field in a with
defining polynomial x^2 - 2", "Real Field with 53 bits of precision".

## 9. Migration: one parent family per PR

Every PR does the same things:
- moves one family onto `Parent` and `Element`;
- deletes that family's own cross-family dispatch, **except its bridges to families not yet migrated** (K6). For
  example, the migrated polynomial side's lift of an inexact scalar (`_inexact`, the base-extension path for RealField
  operands) survives M2 until M3 migrates RealField. The legacy RealField side's `__add__` and `__radd__` return
  NotImplemented for a polynomial, so the polynomial side's bridge is the one that answers (B12 grid rows 950 and 2182);
- adds that family's B12 rows as acceptance tests;
- reports the change in `isinstance` count and in size (§10).

Families not yet moved keep working through a compatibility hook. When the model meets an operand whose parent isn't a
`Parent`, it calls the operand's existing `__add__`/`__radd__`, as today.

**A half-migrated tree can still change answers (E4),** in two ways, and the design handles both.
- **Inputs change shape.** From M1 on, an integral rational stays a QQ element and no longer becomes an `int`. Legacy
  code that branches on `isinstance(x, int)` takes other branches. That can fix wrong answers, and it can also turn
  right ones wrong.
  - M1 keeps `Rational` a `Fraction` subclass, so legacy `isinstance(x, Fraction)` paths still take it.
  - M1 lists every legacy `isinstance(..., int)` site that a QQ element can now reach, from B12's census, and checks
    each with a row.
- **Reentrancy.** The hook calls a legacy `__add__`, which may call `parent(other)` or `R(other)`, which now goes through
  `Parent.__call__` into the model, which delegates back to the legacy code.
  - The hook keeps a reentrancy guard per (type, type, op). A re-entry returns `NotImplemented`, giving Python's
    `TypeError` and then Sage's text, never a recursion.
  - The §4 depth counter backs it up.
- **Bridges between families (K6).** A pair of families keeps its legacy cross-family code until **both** have
  migrated. A family moved in M2 keeps calling a legacy partner through the hook, and the partner's legacy code stays in
  place until its own PR. Where two families must change together (a legacy partner that would call back into the
  model for that pair), they migrate in the same PR.
- **The check per PR is a per-observation diff, not a count, in both operand orders.** The B12 grid runs on the PR's
  build and on the previous PR's build, with every pair in both orders. Every changed observation is listed in the PR,
  and each must be a fix or be named and explained. The acceptance condition is "no new disagreement with Sage 10.10
  in either operand order". "The P2 count did not grow" is not enough: rows can move between wrong answers at a
  constant count.

| PR | Family | Acceptance rows | Notes |
|---|---|---|---|
| M1 | `_parents.py` core: Parent, Element, the model, Map, actions, pushout; ZZ, QQ, Python numbers | QQ/ZZ rows, error texts | Rationals keep their parent, which unblocks #2535's Magma migration. |
| M1b | ZZ's element as its own `Integer` type (design/integer.md): Python's `int` keeps Python's semantics in Sage mode | X6's rows (B22's 32), `int(2)/int(3)` | William's ruling on X6 (Nov 29) |
| M2 | univariate and multivariate polynomials over exact bases (the four implementations behind one Parent) | C1, C8, C5 (with M4), `x + y` text | `_sage_mpoly.py`'s `coerce` and `has_coerce_map_from` fold in. |
| M3 | RR, RealField(p), CC, ComplexField(p), RDF, CDF, RIF, CIF, RBF, CBF, RLF, CLF | C3, C4, the RR/RDF tie-break, the NUMERIC review's 19-parent grid (N2, N5), B77's P1s 3, 6, 7, 8 (`CC(0,1) + RIF(0,2)` a TypeError, `RR(1)/3 == QQ(1)/3`, mixed RealField/RealIntervalField sums a TypeError (`RealField(70)(2) + RealIntervalField(40)(1)`, as `RR + RIF`), `CC(1,1) + pi` symbolic) | completion type precedence, then precision |
| M4 | number fields, embeddings (through RLF/CLF), AA, QQbar | C2 with the E/G rows of §7, C5, the K/L conversion rows, the quadratic RIF/CIF rows, B100's P1s 1, 4, 5 and 6 (`a - x` with x in QQ[x] is `-x + a`, not 0; `NumberField(y^2-2,'a')` isn't the field in x; explicit embeddings `r` and `-r` give different fields; `QuadraticField(2,'u').gen() == QuadraticField(2,'v').gen()` is True and `K(1) == L(1)` False across unrelated fields) | §7 |
| M5 | Zmod, GF(q), extensions | C6, C10, C13 | quotient functor |
| M6 | power series, fraction fields | C7, C9, B91's P1s 6 to 9 (series arithmetic and composition across coefficient rings, a foreign variable never renamed, equality across rings) | |
| M7 | matrices and vectors (actions) | C11, the scalar-action rows, B80's P1s 2 and 3 (a solve's parent with a right-hand side over another ring: `matrix(GF(7), ...).solve_right(vector(GF(5), [1]))` a TypeError, `matrix(QQ, [[1]]).solve_right(vector(QQ, [1]))` over QQ) | MatrixFunctor |
| M8 | p-adics | C12, the precision and type merges of N1 | completion at p: the larger cap |
| M9 | SR | C4 and SR absorption | last: SR coerces from almost everything |
| Mp | permutation groups and their elements (the parent of a product across degrees, `SymmetricGroup(n)` into `SymmetricGroup(m)`) | B41's F2 to F4, B71's F8, B102's item 5 (`(SymmetricGroup(2)('(1,2)') * SymmetricGroup(3).one()).parent().degree()` is 3) | after M1; independent of M2 to M9 |

**Order:** M1, M1b, then M2, then M3, M4 and M5 in any order, then M6 to M9; Mp after M1, in any order with them. Each PR goes to ENGINE and NUMERIC review.
The B12 grid is rerun after each PR, with the per-observation diff above.

**The replay gate** (from M1). `scripts/coercion_replay_gate.py BASE NEW --allow ALLOW.json --changes OUT.jsonl`
compares two runs of the B22 corpus (50,688 ordered cases against Sage 10.10; its `replay.py` runs a build) row by row:
a row whose disagreement with Sage gains a category, or that agreed and now disagrees, fails the gate unless the
allow file names it with its reason. Every changed row goes to OUT for the pull request's list, and the counts of
rows agreeing with Sage are printed per parent. BASE is the previous step's run (for M1, B22's own corpus: master
b4988e10 replays it with zero drift). Each step commits its allow file as `design/coercion-rows/mN-gate-allow.json`.

**M1, as built.**
- `lib/_parents.py` holds the model; ZZ and QQ are its first parents (`lib/_sage_poly.py`), with Python's and NumPy's
  scalar types as parents of their own. `Rational` stays in `lib/sage_all.py` with its own operators (a `Fraction`
  subclass, so legacy paths still take it) and hands the model only what `Fraction` gives up on: a Python object that
  isn't a number. Its comparisons with a float are in RDF and with a complex in CDF, as Sage's pushouts.
- The caches are bounded LRUs (per parent and in all), because pyjs never clears a weak reference; maps hold their
  parents, within those bounds.
- Integral rationals already stayed in QQ in Sage mode before M1, so no legacy `isinstance(x, int)` site sees a new
  input shape.
- X6 (ZZ's element is `int`) is known wrong, not an exception: William ruled on Nov 29 that Sage mode keeps Python's `int`
  semantics, so M1b, a distinct Integer type with an int fast path, comes next. M1's gate admits its 32 rows only as known
  wrong, so that M1 doesn't wait on M1b.
- Left for other lanes: NumPy's own answers with a NumPy scalar on the left (or a NumPy bool or float on the right),
  and NumPy arrays times Sage's rationals (Sagebrush's NumPy scalars and arrays return NotImplemented for Sage's
  elements); pyjs's complex arithmetic giving `-0j` where CPython gives `+0j`.

## 10. Size and speed

**Baseline** at e8e7ef32:
- `lib/_sage*.py` total 2,971,163 bytes;
- `sage.src` 2,688,957 bytes and `sage.pre` 12,799,608 bytes (size-budget.json);
- `lib/sage_all.py` is 159 KB and `lib/_sage_mpoly.py` 171 KB.

**Expected cost:**
- `_parents.py` adds about 25 to 35 KB of source: the model, Map, actions, about 8 functors and the Python number table.
  That is about 1% of `sage.src`.
- Each migration PR deletes that family's cross-family dispatch (B12's census: 1,164 sites), so the total should go down
  by M5.
- Each PR reports the raw, gzip and brotli deltas of `sage.src` and `sage.pre`. The size gate decides, as for any change.
- No new chunk.

**Speed:**
- Same-parent operations take one identity check and one call, the fast path.
- Python `int` + `int` never enters the model.
- Mixed operations do one dictionary lookup after the first time.
- A benchmark row measures `sum(ZZ(i) for i in range(10**5))`, `(x+1)^50` in $\mathbb{Z}[x]$, and the mixed `QQ(1/2) +
  ZZ['x'].gen()` in a loop, before and after M1 and M2, on a spot VM (not in the project). The target is no slower than
  today on same-parent loops.

## 11. Testing

- **Acceptance:** B12's C1 to C13 rows and the grid rows for each family, as rows in `test/` with Sage 10.10's expected
  results.
  - The grid script reruns from B12's evidence directory against each PR's build.
  - Known differences are listed with their issue numbers.
- **Properties:**
  - coercion is transitive on the grid's parents, outside the exception table's patterns (§12.5): if R coerces from S
    and S from T, then R from T, and the composite
    agrees with the direct map on sample elements;
  - `bin_op(x, y)` is in a parent both operands coerce into;
  - `R(x) == R.coerce(x)` whenever the coercion exists.
- **Mutants** for each rule:
  - the pushout's "require coercions" step dropped (C13 must fail);
  - the tie-break reversed (the RR/RDF rows);
  - the embedding check removed (`a + RR(1)` must stay a TypeError);
  - the precision merge taking the max (C3), and the p-adic merge taking the min (N1);
  - discovery reading another pair's cache entry (a warm-vs-cold row must fail);
  - the hook's reentrancy guard removed (a legacy-reentry row must fail with CoercionException, not loop);
  - the action step applied to `+` (the `ZZ[x] + QQ` explain row);
  - the towers sorted globally by rank instead of merged in order (C7, C9);
  - the action guard dropped, and a $B \to P$ requirement added (rows7, rows8);
  - C10 through `int()` (gives 0, not 3), and C11 iterating a polynomial constant (gives a 1x2 matrix);
  - a terminal negative treated as None (X1's composite $SR \leftarrow K$ appears);
  - `register_embedding` allowed after construction (the late-registration row);
  - a depth-bound refusal cached as a negative (the higher-bound row then fails);
  - a lookup allowed, and cached, before a parent's freeze (the E8 row then caches a stale answer).

## 12. Open questions for review

1. **numpy scalars: settled (William: "do what sage does").** Sage 10.10 (rows6, both operand orders):
   - **Parents:** each numpy scalar type is its own parent: `parent(numpy.int64(3))` is `<class 'numpy.int64'>`.
   - **Coercions into ZZ:** ZZ coerces from `int64`, `int32` and `uint64` (`ZZ.has_coerce_map_from(numpy.int64)` is
     True), but not from `bool_` or `float64`.
   - **A Sage element on the left coerces the numpy one:** `ZZ(2) + int64(3)` is 5 in ZZ, `QQ(1/2) + int64` is 7/2 in
     QQ, and `RR(1) + int64` is in RR.
   - **numpy on the left keeps numpy's answer:** `int64(3) + ZZ(2)` is `np.int64(5)` and `int64 + QQ(1/2)` is
     `np.float64(3.5)`. That is numpy's own `__add__`, run first by Python. The model never takes over a left numpy
     operand.
   - **Polynomial rings take numpy scalars in either order:** `int64 + x` and `x + int64` are in $\mathbb{Z}[x]$, and
     `float64 + x` is in $\mathrm{RDF}[x]$.
   - **bool_ and float64:** `ZZ(bool_)` is a TypeError, and `ZZ(2) + bool_` and `ZZ(2) + float64` follow numpy.

   So Sagebrush's numpy scalar types are their own parents. The model's table for Python types declares coercions into
   ZZ for the integer types only, and the rows are M1's.
2. **The uniqueness of parents** needs a cache keyed by construction arguments. Some of today's parents compare equal
   without being identical. M1 adds a `UniqueFactory`, held through weak references (E1), and the families move to it
   in their own PRs. Until then, the model keys caches on identity plus the construction key (§4, E6).
3. **Exceptions to "never by special case":** the AA-to-double rounding difference (#2438) stays. The quadratic-field
   coercion into RIF and CIF (§7, N4) is reproduced as a declared source, so it is not an exception.
4. **Error-text operand order:** Sage names the operands in the order of its reflected attempt. `RR(1) + RIF(1)` says
   `... for +: 'Real Interval Field with 53 bits of precision' and 'Real Field with 53 bits of precision'`, with RIF
   first. §8 promises Sage's text, so M1 reproduces the order of the reflected attempt, with this row.
5. **Reference-exception policy (K5).** Sage's own map table isn't a lawful coercion system everywhere. **The exception
   table**, by pattern, each with its B12 rows:

   | # | Exception | Sage 10.10 | B12 rows |
   |---|---|---|---|
   | X1 | Not transitive | $SR \leftarrow \mathrm{Frac}(F[t]) \leftarrow K$ (for F = ZZ, QQ, GF(5), and K, L the unembedded fields), with both edges True, but $SR \leftarrow K$ False. 6 triples. | C4595, C1788, C1852, C4753, C4756 and the sixth triple's |
   | X2 | Partial maps: the Boolean is True, but coercing an element fails | fraction fields of NF polynomial rings and NF pairs (16 observations); positive characteristic into SR, such as `SR.has_coerce_map_from(GF(5))` True while coercing its unit fails (22) | C1741, C1742 and the 36 others in the findings file |
   | X3 | Both directions | RR and RDF, CC and CDF, with left-wins (§5) | rows3 |
   | X4 | Action base change without a coercion $B \to P$ | `Mat(RR,2) * RIF(1)` is over RIF (§6) | rows8 |
   | X5 | Comparison without a common parent | False, not an error (§6) | rows1, rows3 |
   | X6 | **Known wrong, not an accepted exception** (William, Nov 29: Python's `int` must keep Python's semantics in Sage mode, `int(2)/int(3)` is `0.6666666666666666` where `2/3` is a rational) | In pyjs `Integer` is `int` itself (its methods are installed on `int`), so `parent(int(2))` is ZZ, not `<class 'int'>`, `int(2)/int(3)` is `2/3`, and `ZZ(2) + numpy.int64(3)` is NumPy's reflected answer. M1b replaces this with a distinct Integer type. | B22's 32 `binary\|ZZ:*\|np*int*` add and mul rows (`design/coercion-rows/m1-gate-allow.json`, as known wrong until M1b) |
   | X7 | **A deliberate improvement over Sage** (William, Dec 1-2): `Integer` is a subclass of `int`, so `isinstance(ZZ(2), int)` is True where Sage gives False. William: *"in sagemath I WANTED to do that, but it's just not possible, because in sage Integer is a Cython extension type and it can't derive from built in types. So I'm glad we can do this in sagebrush."* | The 230 `isinstance(..., int)` checks of the library and Python's own APIs accept Sage's integers directly (design/integer.md §2, §6). | design/integer.md's operator rows |

   How the model reproduces them:
   - X1 by terminal negatives (§4 step 2): SR's rule answers False for unembedded fields;
   - X2 by a partial Map. `has_coerce_map_from` answers True, as Sage does, and applying the map to an element it
     doesn't cover raises Sage's TypeError. Arithmetic through such a map raises that same TypeError, so it never
     authorizes a result Sage refuses;
   - X3 to X5 as §5 and §6 state.

   The policy:
   - Sagebrush reproduces Sage 10.10's observable answers, the B12 grid and the rows here, even where they break
     totality or transitivity;
   - the model never infers a map Sage doesn't have, because discovery uses declared rules only (§4);
   - the §11 property tests (transitivity, agreement of composites) run on the grid's parents minus exactly this
     table's patterns X1 to X5;
   - each exception has its row and its reason, and a new one enters the list only with a Sage 10.10 row in the same
     PR.
