# Magma mode: known deviations from Magma

Magma mode follows Magma 2.18-5 as a black box, including behaviour that is odd but consistent. This list records the places where Sagebrush deliberately does not follow Magma, because Magma's answer there is inconsistent with itself, and Sagebrush refuses in words, or gives the consistent answer, instead. Each entry has its evidence (Magma 2.18-5 runs), the review that decided it, and a backlog issue in case we ever decide to emulate Magma. It also records known gaps that a review decided to keep for now.

## Valuation of an integer and a rational polynomial together

`Valuation(f, g)` with one polynomial over the integers and the other over the rationals is refused, in both directions: "Valuation of polynomials over the integers and over the rationals together is not supported yet". A pair converted explicitly into one ring is computed.

Magma 2.18-5's results for such a pair are not valuations. With `Z<t> := PolynomialRing(Integers())` and `P<x> := PolynomialRing(Rationals())`:

| Input | Magma 2.18-5 | The valuation |
|---|---|---|
| `Valuation(x^2, t+1)` | `2` | `0` (`IsDivisibleBy(x^2, t+1)` is `false` in Magma) |
| `Valuation(t^2, x)` | `0` | `2` |
| `Valuation(x^4+1, t^2)` | `2` | `0` |
| `Valuation(x^4+1, t)`, `Valuation(x^4+1, t+1)` | no result within 20 s | `0` |

`[Valuation(x^2, g) : g in [t, t^2, t+1, 2*t, t^2+1, t^3]]` gives `[ 2, 1, 2, 2, 0, 0 ]`. Only some entries agree with the valuation.

Decided in review (Nov 30 2026): the finding asking to match Magma's values was declined, and the decline was upheld; tracked in the backlog.

## The printed name of a structure inside a function

An unnamed structure, such as `PolynomialRing(Rationals())`, prints with the name of the oldest global variable that holds it: after `P := PolynomialRing(Rationals());`, `P.1` prints as `P.1`. Magma resolves that name in the scope where the print runs. Inside a function, Magma does not use the global's name.

| Input | Magma 2.18-5 | Sagebrush |
|---|---|---|
| `P := PolynomialRing(Rationals()); function F(g) print g; return 0; end function; z := F(P.1);` | `$.1` | `$.1` |
| `P := PolynomialRing(Rationals()); function G(g) Q := Parent(g); print g; return 0; end function; z := G(P.1);` | `Q.1` | `$.1` |

Sagebrush skips global names while a function of the Magma program is running, so it prints `$.1` there. It finds the running function as a best effort, from the Python frames. Where it cannot see the function, it falls back to the global's name (`P.1`, as at the top level), and the session continues. It never raises. The known contexts where it falls back are:

1. the notebook console;
2. Bun, where frames are not read;
3. a function defined in a script and called from the `-i` prompt;
4. `func< ... >`, which is a lambda, called where the frame walk finds no enclosing function frame it recognizes: `Show(P.1)` prints `P.1` at the top level, but `$.1` when called from inside a named function or an anonymous `function ... end function` expression.

A function's own local variable holding the structure (Magma's `Q.1` above) is not used either.

The proper fix is a function-depth counter emitted by the translator, so the printer knows the scope in every context. The function's own variables could then name the structure.

Decided in review (Dec 1 2026): the frame walk stays as a documented best effort, with a test that pins the clean fallback; tracked in the backlog.

## Equality of multisets whose integers coincide modulo p

With `J := Matrix(GF(3), [[1]])`, `{* J, J *} eq {* 1, 4 *}` is `true`. Magma 2.18-5's answer depends on the order of the operands:

| Input | Magma 2.18-5 | Sagebrush |
|---|---|---|
| `{* 1, 4 *} eq {* J, J *}` | `true` | `true` |
| `{* J, J *} eq {* 1, 4 *}` | `false` | `true` |
| `{* 4, 7 *} eq {* J, J *}` | `true` | `true` |
| `{* J, J *} eq {* 4, 7 *}` | `false` | `true` |
| `{* J, J *} eq {* 4, 4 *}` | `true` | `true` |

Equality is symmetric. In the common universe, the matrices over `GF(3)`, both 1 and 4 are `J`, so both multisets hold `J` twice, and `true` is the answer in either order. Sets and indexed sets follow Magma, which compares the lengths first: `{J} eq {1, 4}` is `false` in both orders.

## The order in which a set of sets, or of strings, prints

A set has no order. Magma 2.18-5 prints a set of sets, and a set of strings, in an order of its own that depends on how the set was built: two equal sets can print differently.

Sagebrush prints them in one order: sets by their number of elements and then by the elements, strings by their text. It is not Magma's order. It is the same on every run and does not depend on how the set was built, so equal sets print the same. A loop over such a set goes through it in that order too.

| Input | Magma 2.18-5 | Sagebrush |
|---|---|---|
| `{{1,2},{1},{}};` | `{ { 1 }, {}, { 1, 2 } }` | `{ {}, { 1 }, { 1, 2 } }` |
| `Subsets({1,2});` | an order of its own | `{ {}, { 1 }, { 2 }, { 1, 2 } }` |

Sets of numbers print in increasing order in both.

## The quadratic twist and the generators that Magma chooses at random

`QuadraticTwist(E)` twists by a non-square, and `Generators(E)` gives points that generate the group of `E`. Magma 2.18-5 chooses both at random: two calls can give different answers. Sagebrush gives the same answer on every call. Both are right answers.

| Input, with `E := EllipticCurve([GF(7) \| 1, 3])` | Magma 2.18-5 | Sagebrush |
|---|---|---|
| `Generators(E);` | `[ (4 : 1 : 1) ]` or `[ (4 : 6 : 1) ]` | `[ (4 : 6 : 1) ]` |
| `#QuadraticTwist(E); IsIsomorphic(E, QuadraticTwist(E));` | `10`, `false` | the same |

`QuadraticTwist(E, d)`, with `d` given, and `AbelianGroup(E)` print the same in both.
