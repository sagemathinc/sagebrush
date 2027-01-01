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

## try ... catch

A refusal of Sagebrush's own (an intrinsic, a type or a form it doesn't have yet, a bound on memory or depth) is not an error of the program's: `catch` doesn't take it, and it is reported as outside a `try`. Going on in the handler would give an answer that Magma, which has the function, doesn't give.

``e`Traceback`` of an error caught inside a function lists the calls from that function on. Magma's lists the calls around it too: with `h` catching the error and `k` calling `h`, Magma shows `k`, `h`, and Sagebrush `h`.

An undeclared name in a `try` is reported when it is reached, after what the statements before it printed; Magma rejects the whole statement before it runs.

## The quadratic twist and the generators that Magma chooses at random

`QuadraticTwist(E)` twists by a non-square, and `Generators(E)` gives points that generate the group of `E`. Magma 2.18-5 chooses both at random: two calls can give different answers. Sagebrush gives the same answer on every call. Both are right answers.

| Input, with `E := EllipticCurve([GF(7) \| 1, 3])` | Magma 2.18-5 | Sagebrush |
|---|---|---|
| `Generators(E);` | `[ (4 : 1 : 1) ]` or `[ (4 : 6 : 1) ]` | `[ (4 : 6 : 1) ]` |
| `#QuadraticTwist(E); IsIsomorphic(E, QuadraticTwist(E));` | `10`, `false` | the same |

`QuadraticTwist(E, d)`, with `d` given, and `AbelianGroup(E)` print the same in both, with one exception: over a field of characteristic 2 larger than GF(2), when the trace of `d` is 1, Magma 2.18-5 adds an element of trace 1 to the equation that it chooses at random. Sagebrush adds `d` itself. The two curves are isomorphic.

| | Magma 2.18-5 | Sagebrush |
| --- | --- | --- |
| `K<w> := GF(4); Eltseq(QuadraticTwist(EllipticCurve([K \| 1, 0, 0, 0, 1]), w));` | `[ 1, w, 0, 0, 1 ]` or `[ 1, w^2, 0, 0, 1 ]` | `[ 1, w, 0, 0, 1 ]` |

## The number of indexes of an associative array after Remove

`#A` is the number of indexes the array has now, always the same as `#Keys(A)`. Magma 2.18-5 still counts an index that was removed:

| After `A := AssociativeArray(); A["x"] := 5; Remove(~A, "x");` | Magma 2.18-5 | Sagebrush |
| --- | --- | --- |
| `#A;` | `1` | `0` |
| `Keys(A);` | `{}` | `{}` |
| `IsDefined(A, "x");` | `false` | `false` |
| `A["y"] := 1; #A;` | `1` | `1` |

Magma's own `#A` and `Keys(A)` disagree there, and `#A` stays `1` when another index is added.

## The elements of an abelian group

`for a in A` lists the elements of a finite abelian group, the multiples of the first generator first. This is Magma 2.18-5's order when each of the given orders divides the next. For other orders Magma's list follows a second set of generators that it chooses itself.

| Input | Magma 2.18-5 | Sagebrush |
|---|---|---|
| `A := AbelianGroup([2,4]); [a : a in A];` | `[ 0, A.1, A.2, A.1 + A.2, ...` | the same |
| `A := AbelianGroup([2,3]); [a : a in A];` | `[ 0, A.1 + A.2, 2*A.2, A.1, A.2, A.1 + 2*A.2 ]` | `[ 0, A.1, A.2, A.1 + A.2, 2*A.2, A.1 + 2*A.2 ]` |

## Computed permutation groups: generators, cosets and the list of the elements

A subgroup that is computed has many sets of generators, and a coset many representatives. Magma 2.18-5 doesn't say how it chooses them. Sagebrush makes its own choice, and the answers are the same groups and the same cosets.

- `NormalClosure`, `ncl< ... >`, `Core`, `CommutatorSubgroup`, `DerivedSeries`, `LowerCentralSeries`, `SolubleResidual` and the `Kernel` of a homomorphism print Sagebrush's generators, as `DerivedSubgroup` does.
- `hom< G -> H | ... >` refuses images that don't define a homomorphism. Magma 2.18-5 accepts them: with `S := Sym(4)`, `hom<S->S | [S!(1,2), Id(S)]>` is printed there as an endomorphism, though the product of the two generators has order 3 and its image has order 2.
- `Transversal(G, H)` lists representatives found from `H` by the generators of `G`, breadth first. For many small groups the first ones are Magma's.
- `CosetAction` and `CosetImage` refuse to print the action: Magma numbers the cosets in at least two different orders, for a reason that isn't documented. Orders, products, the map, the kernel, `IsPrimitive` and `Transitivity` work.
- `for g in G` lists the elements by the images of the least point that `G` moves, found by the generators and then their inverses; elements with the same image differ by the stabilizer of the point. Magma's order is not a rule: in two sessions of Magma 2.18-5, `[g : g in DihedralGroup(5)]` began `Id($), (1, 2, 3, 4, 5), (1, 5)(2, 4)` and `Id($), (1, 2, 3, 4, 5), (1, 5, 4, 3, 2)`. Sagebrush's list is the same every time.

| Input | Magma 2.18-5 | Sagebrush |
|---|---|---|
| `[g : g in Alt(4)][1..5];` | `[ Id($), (1, 2)(3, 4), (1, 3, 2), (1, 4, 3), (2, 3, 4) ]` | the same, then `(2, 4, 3)` |
| `#[g : g in Alt(4) \| Order(g) eq 3];` | `8` | `8` |

## Square roots modulo a prime that is 1 modulo 8

An element of `GF(p)` has two square roots. For `p` = 3 modulo 4 and 5 modulo 8 `Sqrt`, and the second value of `IsSquare`, are the root that Magma 2.18-5 gives. For `p` = 1 modulo 8 its choice changes from one session to the next: two runs of `GF(17)` gave different roots. Sagebrush returns the root with the smaller integer there, the same every time.

| Input | Magma 2.18-5 | Sagebrush |
|---|---|---|
| `Sqrt(GF(13)!-1);` | `8` | `8` |
| `Sqrt(GF(1009)!9);` | `3` or `1006` | `3` |

## Power and Laurent series: how much of an answer is known

Magma 2.18-5 sometimes states more terms of a series than its input determines, and sometimes the exact value where only some terms are known. Sagebrush gives the terms that are determined. With `P<t> := PowerSeriesRing(Rationals())` and `G<v> := PowerSeriesRing(GF(3))`:

| Input | Magma 2.18-5 | Sagebrush |
|---|---|---|
| `Evaluate(t^3 + O(t^5), t^2);` | `t^6 + O(t^11)` | `t^6 + O(t^10)` |
| `Evaluate(t + O(t^2), t + t^2 + O(t^5));` | `t + t^2 + O(t^3)` | `t + O(t^2)` |
| `Evaluate(O(t^3), t^2);` | `O(t^9)` | `O(t^6)` |
| `Reversion(v + O(v^6));` | `v` | `v + O(v^6)` |

The first line shows the reason: `t^5` may be a term of the series, and it becomes `t^10`.

- In a ring of fixed precision 4, `Derivative(1 + u + u^3)` is `1 + 3*u^2 + O(u^3)`. Magma gives `O(u^4)`, though a term in `u^4` of the series would contribute one in `u^3`.
- Over the integers, `(2*z) div 2` is `z`; Magma gives `4*z`. `IsUnit` of the series `2` and of `0` is `false`; Magma gives `true`.
- `Integral(2*z)` over the integers is `z^2`; Magma 2.18-5 stops with an internal error.
- `Root(8 + t, 3)` is refused. Magma says that there is no solution, but there is one, which begins with `2`.
