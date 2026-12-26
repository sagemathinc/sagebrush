# Sources
- E. Schubert, P. J. Rousseeuw, Fast and eager k-medoids clustering: O(k) runtime improvement of the PAM, CLARA, and CLARANS algorithms, Information Systems 101 (2021) 101804, doi:10.1016/j.is.2021.101804;
  read as arXiv 2008.05171, sections 1 to 3.3 and appendix A. Algorithm 1 is `build`, equations (4) and (5) with Algorithm 2 `pam`, Algorithm 3 with equations (9) to (11) `fast_pam1`, Algorithm 4 `faster_pam`;
  section 2.2 describes `alternate`, section 2.1 CLARA. Differences: tie rules (the pseudocode of Algorithm 2 prefers the smallest medoid position, then x); `build` also adds a point that lowers TD by 0;
  a missing second medoid (k = 1); exact sums.
- E. Schubert, P. J. Rousseeuw, Faster k-Medoids Clustering, SISAP 2019, arXiv 1810.05691: the PDF was fetched, not used.

# Own work, no source opened
- Exact sums in fixed point (src/num.rs) and their rounding; the bound and order of the exact search; the fixed rules of `alternate`; the scaling in `distances`.
- `line`: the inequality and its proof in SPEC.md were worked out here. Dynamic programming over sorted points and divide and conquer over monotone cuts are known techniques; no paper on them was opened.
- tests/data/fixed.rs: written by tools/fixed.py, exact fractions from the definitions in SPEC.md, Python's standard library only.
- check/ was written from SPEC.md: sums from the definition in its own big numbers, enumeration, and a plain dynamic programme.

# Black boxes
- Python package kmedoids 0.5.5: run, and its documentation strings and signatures printed. Its source was not opened. The definition of the medoid gap (1 for 0/0 and for k = 1) follows what it returned on a matrix of 4 points.
- R's cluster 2.1.6: one call of `pam` on 4 points and the printed signatures of `pam` and `clara`, nothing taken from them: no number, text or rule in the pack comes from R, and no comparison with R was made. The rules for this work now exclude running R; it was not run again, and nothing here needs it.
- MATLAB: not available.

# Documentation read for MERGE.md only
- R documentation of the package cluster, pages `pam` and `clara` (stat.ethz.ch/R-manual/R-devel/library/cluster/html). No source.
- MATLAB's page on `kmedoids` could not be opened from here. The two defaults named in MERGE.md are from a search engine's summary of it.
