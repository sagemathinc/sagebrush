# Sources

The Python programs named here (tools/, check/*.py, examples/) compared the finished pack with other programs and were not brought into this tree.

The papers below were fetched and read for the first round of this pack, on Dec 25, 2026.

| Source | Used for |
|---|---|
| D. Sculley, *Web-Scale K-Means Clustering*, WWW 2010, 1177-1178, Section 2 and Algorithm 1 | `mini_batch`: running weights, rate 1/v |
| M. Steinbach, G. Karypis, V. Kumar, *A Comparison of Document Clustering Techniques*, Univ. of Minnesota TR 00-034, 2000, Section 5 | `bisecting`: the basic algorithm, trials, choice of the cluster to split |
| I. S. Dhillon, D. S. Modha, *Concept Decompositions for Large Sparse Text Data using Clustering*, author's copy at cs.utexas.edu (concept_mlj.pdf), Sections 3.2 to 3.4, (3), (7), (8), Lemma 3.1 | `spherical`, and the proof in SPEC.md, Section 6 |
| T. Ogita, S. M. Rump, S. Oishi, *Accurate Sum and Dot Product*, SIAM J. Sci. Comput. 26 (2005) 1955-1988, Algorithms 3.1 to 3.3, 4.1, 5.3, Propositions 4.5, 5.5 | `num.rs`: `two_sum`, `two_product`, `Sum` |

`data.rs`, `mean_variance`: the corrected two-pass algorithm. It rests on an identity that is checked in one line: with s = sum (x - m), sum (x - m)^2 - s^2/n = sum x^2 - (sum x)^2/n for every m.

The entry's own text gives the rules for sparse cases (equal points, fewer clusters, zero sums). The bar 2^-46 of the spherical form, the scales of values and weights, the limits of size and the order of sums in D are this pack's own choices, not from a source. The correction of a quotient by its residual (`Sum::over`) is worked out here, from the two algorithms of Ogita, Rump and Oishi; no error bound is claimed for it.

## Permissively licensed code

scikit-learn 1.9.1 (BSD-3-Clause, LICENSE-scikit-learn.txt). Rewritten in Rust; these functions follow its steps:
- `mini_batch.rs`, `mini_batch` and `State::{absorb, update, replace}`: adapted from sklearn/cluster/_kmeans.py, 1.9.1 (`_mini_batch_step`, `MiniBatchKMeans._mini_batch_convergence`, `._random_reassign`, `.fit`) and sklearn/cluster/_k_means_minibatch.pyx, 1.9.1 (`update_center_dense`).
- `bisecting.rs`, `bisecting`, `Work::two_means`, `Tree::predict`: adapted from sklearn/cluster/_bisect_k_means.py, 1.9.1 (`_BisectingTree`, `BisectingKMeans._bisect`, `.fit`, `._predict_recursive`).
- `_tolerance` of _kmeans.py: the definition of V; the computation is another one.
- tools/blackbox.py and check/fixed.py use the same definitions, in our own words.

splitmix64.c, S. Vigna 2015 (public domain, LICENSE-splitmix64.txt): the generator of tests/common/mod.rs follows it. The linear congruential generator of examples/cli.rs, check/fixed.py and a test in src/num.rs has the multiplier 6364136223846793005 and the increment 1442695040888963407 of D. Knuth's MMIX generator, as the table in the Wikipedia article *Linear congruential generator* gives them (read Dec 25, 2026; its source there is the file rsixfour.c of the MMIX Supplement, which we did not open). It only makes test data; nothing depends on its quality.

## Our own code

By their comments `num.rs`, much of `data.rs`, and `Exact` and `first_past` of check/src/lib.rs come from the pack al.l-kmeans by the earlier author. That pack was not on this machine, so this could not be compared. They were read line by line against the papers above.

## Black boxes

scikit-learn 1.9.1 and NumPy 2.5.1 were run (tools/). A draft of tools/blackbox.py had a section that called the R package skmeans. It was removed: R was not run for this pack by the present author, no result of it is used or reported, and no R source was read. MATLAB was not run and none of its code was read.

## Documentation read for MERGE.md

Only to say how the conventions differ; nothing in src/ rests on it. Read on Dec 26, 2026, in summary: the MathWorks help page *kmeans* (mathworks.com/help/stats/kmeans.html, R2026b), and the help page of the function `skmeans` of the CRAN package skmeans 0.2-16 (search.r-project.org/CRAN/refmans/skmeans/html/skmeans.html). No source of either was opened.
