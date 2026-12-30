# Sources

## Papers (read Dec 25, 2026, as text)
- L. F. Shampine, Vectorized adaptive quadrature in MATLAB, J. Comput. Appl. Math. 211 (2008) 131-140. Read in the author's version of Oct 30, 2006 (faculty.smu.edu/shampine/rev2vadapt.pdf, from web.archive.org). Section 3: all subintervals at once, the two tests, 650. Section 4.1: the pair (7, 15). Section 4.2: the changes of variable. Section 5: breakpoints, Newton's method for the cubic, 10 subintervals. Section 6: 100 eps, infinite and NaN values. Sections 4.1 and 7: test problems and printed results.
- L. F. Shampine, Matlab program for quadrature in 2D, Appl. Math. Comput. 202 (2008) 266-274. Read in the author's version of Jan 28, 2008. Section 2: the transformations, sector. Section 3: the pair (3, 7), four rectangles for each call, the tolerances, the error estimate by the ratio on the parent. Sections 2 to 4: test problems and printed results. The only copy found is TwoD.pdf inside the author's archive TwoD.zip (web.archive.org), which also has nine `.m` files. Only the PDF was extracted; the `.m` files were listed by name, not extracted and not read. The archive was deleted afterwards.

Both papers show a few lines of MATLAB as part of their text. They were read as part of the papers; the code here has another structure (legs, a heap, reopening).

## Documentation
MathWorks' public pages for `quadgk`, `integral`, `quad2d` (copies of 2024) and `integral2`, `integral3` (2022), from web.archive.org: options, defaults, when `auto` is `tiled`. The tests have integrands of our own; none of the pages' examples. No text is copied. The live site refused our program (403) and wasn't asked again.

## Our own code
- `lib/_matlab_funfun.py` of Sagebrush was read (quadgk, integral, iterated integral2 and integral3). From it: x = t/(1 - t^2) for the whole line; cuts at 1, 8, 64, .. times a length beside waypoints; x reckoned from the nearer end; sharing the tolerances between nested levels. The Rust code was written anew.

## Tables
`src/rule.rs` is written by `check/nodes.py`: zeros of the Legendre polynomial and of the Stieltjes polynomial, weights from exactness, in 60 digits with mpmath. No table was read.

## Everything else
| where | what | source |
|---|---|---|
| `two_sum`, `Sum` | rounding error of an addition (Knuth), corrected sums | T. Ogita, S. M. Rump, S. Oishi, Accurate sum and dot product, SIAM J. Sci. Comput. 26 (2005), section 3, Algorithm 3.1 (TwoSum), and section 4, Algorithm 4.1 (Sum2s). Read Dec 25, 2026, in the authors' version (tuhh.de/ti3/paper/rump/OgRuOi05.pdf) |
| `graded`, legs, `home`, `along`, `place` from the nearest of three points, `product`, reopening, shares of the tolerance for inner integrals | | own, SPEC.md |
| random numbers in examples/battery.rs, examples/limits.rs, check/limits.py, examples/fuzz.rs | splitmix64, xorshift with the shifts 13, 7, 17 | G. L. Steele, D. Lea, C. H. Flood, Fast splittable pseudorandom number generators, OOPSLA 2014, 453-472, doi 10.1145/2660193.2660195; G. Marsaglia, Xorshift RNGs, J. Stat. Softw. 8 (14), 2003, doi 10.18637/jss.v008.i14. Titles and DOIs looked up Dec 26, 2026; the papers themselves were not read. Test data only |

## Not looked at
MATLAB's code, Octave's `quadgk.m` and `quad2d.m` (a web search listed them; not opened), any other program for these functions. MATLAB and Octave were not run. SciPy 1.18.1 was run for times (check/speed.py) and failure counts (check/limits.py), its source not read.
