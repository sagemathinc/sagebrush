# Provenance

## Papers and handbooks, with the text open
* NIST Digital Library of Mathematical Functions: 2.10.1 (Euler and Maclaurin's formula), 24.17.1 (Boole's formula), 3.5.7 and 3.5.8 (Simpson's rule and its error), 3.3.2 and 3.3.5 (Lagrange's interpolation and its error), 5.7.7 (the alternating sum of 1/(k + z) by psi; for a reference value).
* T. Ogita, S. M. Rump, S. Oishi, *Accurate sum and dot product*, SIAM J. Sci. Comput. 26 (2005): Algorithm 3.1 (TwoSum, by Knuth), Algorithm 4.1 (Sum2s), Section 4.

The entry's references (Takahasi and Mori 1974; Bailey, Jeyabalan and Li 2005) were read by the author of nu.quad-tanh-sinh, whose PROVENANCE.md says which sections; they enter this pack through its code only. Mori's history (2005) was not used.

## Code taken over
`src/dequad/` is src/ of the pack nu.quad-tanh-sinh, MIT OR Apache-2.0, this project's own, as a module: `lib.rs` is `mod.rs`, `shared/dd.rs` is `dd.rs`, `crate::` is `super::`, and `MAX_LEVEL` is 24 where it was 12. Its provenance is that pack's: maps from Takahasi and Mori, levels and terms 1 - x_j from Bailey, Jeyabalan and Li, estimate and second opinion its author's own; `shared/dd.rs` from the papers of Ogita, Rump, Oishi; Joldes, Muller, Popescu; Muller, Rideau; Lefevre, Louvet, Muller, Picot, Rideau. SHA-256 of the files it was made from:

```
3822f0dfcd4b225f06ae748e48230e75a5cae4fa19e1f4411e855e43eb85ac8d  estimate.rs
46f1efdc212aaca1029b8f00187add755d6394f33fe53cea0ae1a1b8debc90ac  lib.rs
4d0a164e640735e360242ec0adbe6b642fa18b317512d8c012fc1fbde3189ba8  map.rs
757fd19e33568d6daacafa1cdac2de4723fde8b45e61686d4457b0fd32d554f1  num.rs
5e4d09cb24f2b1413cad7e137ac49283cdad7803c09d1256157fece5e9a38b18  shared/dd.rs
df4b3b4b4eb54bb8934d909fb7aa6264be141f10810e4315b280935608017391  sum.rs
```

## Every loop
| where | source |
|---|---|
| `src/sum.rs` | Ogita, Rump, Oishi, Algorithms 3.1 and 4.1 |
| `quad.rs`: `cuts`, `total`, `integral`, `Tail` | own; SPEC.md, "Integrals", 1 to 3 (that the tolerance of the second round has to be relative was found by a reviewer; the divisor \|I\| + e is own) |
| `series.rs`: `Terms::to`, `direct`, `tails` | own; SPEC.md, "Series" |
| `Terms::corner` | own derivation there from DLMF 2.10.1 and 24.17.1; coefficients by `tools/coefficients.py` |
| `Terms::off`, `settle`, `corner_moved` | own; SPEC.md, "Rounded x_k": Taylor's formula to second order, with the derivatives of the parabola through three points (Lagrange's formula, DLMF 3.3.2, differentiated); that the shifts enter with the root of the sum of their squares too, and what is taken for two terms, are choices |
| `look` | Simpson's rule, DLMF 3.5.7, in ln k; what it is used for is own |
| `smooth` | Lagrange's formula, DLMF 3.3.2; the use is own |
| `rounded`, `Side::lost` | own; SPEC.md, "Rounded x_k" (Abel's summation by parts; TwoSum as above; the error of a product is an f64 itself, unless it underflows, and a fused multiply-add returns it) |
| `limit` | own; SPEC.md, "The limit of f" (reciprocal differences are Thiele's idea; the formula is derived there) |
| `in_logs`, `many.rs` | own; SPEC.md, "Logarithms", "Many at once" |
| `check/src/lib.rs` | own proofs in SPEC.md, "The check" (the two inequalities are Hermite and Hadamard's) |
| `examples/families.rs`: random numbers | x -> a x + 1 mod 2^64, a the rounded 2^64 (sqrt 5 - 1)/2; reasons in the file |

## Constants
`FAR` = 2^100, `min_level` 5 (quad.rs, lib.rs): SPEC.md, "Integrals". The distances 2^-40 and 2^-900 (`SHORT`) for split points, and 2^-900 for asking by x instead of by the offset: a piece must hold many f64, and dequad treats intervals below 2^-900 in another way. In series.rs: `FIRST` 256 and `GROWTH` 4: at 256 the first correction left out is negligible for powers of k and for exponentials that are not, and four times as many terms cost less than the integrals; `BLOCK` 2^16: memory; `QUIET` 16 and `TINY` 2^-60: dequad's threshold, and more terms than the differences use; `FAR` 2^32 and `DENSE`, `STEPS` 128: choices, with counts of what they miss in RESULTS.md; a sixteenth of the tolerance for the integral: so that it doesn't decide; `VANISHES` 2^-39: the default tolerance; `ROOM`, `TRIES`: SPEC.md, "Logarithms"; `BESIDE` 4: two other f64 beside a term, where terms meet in pairs; `WINDOW` 1024 and `GROUP` 1.0625 (1/16 of k, eight places of the look): choices, for a term that the estimate has and does not need (SPEC.md, "Rounded x_k"); `COUNT` 2^53: every whole number below it is an f64. In many.rs: `SIDE_BY_SIDE`, `LONG`, `CALLS`: choices, SPEC.md, "Many at once"; `POINT`: bytes counted beside it; 32 MB in `kept`: more than four times the tables of level 10; `room` (quad.rs): derived there; `MOST_TERMS` 2^51: SPEC.md, "Series".

## Black boxes
SciPy 1.18.1 `integrate.tanhsinh` and `nsum`: values, errors, statuses, counts and times (`tools/probe_scipy.py`, `tools/compare_scipy.py`), and their public documentation for the interface, the defaults and the status numbers. For the conventions in MERGE.md also the public documentation of MATLAB's `integral` (tolerances, `Waypoints`; as a web search quoted it, the page itself could not be fetched) and the help page of R's `integrate` (tolerances, values that aren't finite); neither program was run. mpmath 1.3.0 `zeta`, `polylog`, `quad` for a few reference values, `exp`, `expm1`, `psi`, `cos`, `sin`, `tanh`, `lerchphi` for those of `tools/exact_points.py`. No source of SciPy, mpmath, Boost or any other library was opened.
