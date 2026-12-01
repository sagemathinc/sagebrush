# Magma mode: known deviations from Magma

Magma mode follows Magma 2.18-5 as a black box, including behaviour that is odd but consistent. This list records the places where Sagebrush deliberately does not follow Magma, because Magma's answer there is inconsistent with itself, and Sagebrush refuses in words instead. Each entry has its evidence (Magma 2.18-5 runs), the review that decided it, and a backlog issue in case we ever decide to emulate Magma.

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

Decided in the review of #2642 (Nov 30 2026): the finding asking to match Magma's values was declined, and the coordinator upheld the decline. Tracked in #3117.
