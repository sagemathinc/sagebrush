# Sources

Papers and documentation read for this pack:

- [G] R. Tibshirani, G. Walther, T. Hastie, *Estimating the number of clusters in a data set via the gap statistic*, J. R. Statist. Soc. B 63
  (2001) 411-423. Formulas (1)-(3); section 4: reference distributions (a) and (b), steps 1-3, the rule. https://hastie.su.domains/Papers/gap.pdf
- [M] S. Monti, P. Tamayo, J. Mesirov, T. Golub, *Consensus clustering*, Machine Learning 52 (2003) 91-118, authors' version. Sections 3.2,
  3.2.2, 3.3.1 (formulas (1)-(7), Figure 3), 4.1.3 (average linkage of the consensus matrix).
  https://pubs.broadinstitute.org/mpr/projects/Bioinformatics/consensus4pdflatex.pdf
- [S] Y. Senbabaoglu, G. Michailidis, J. Z. Li, *Critical limitations of consensus clustering in class discovery*, Scientific Reports 4 (2014)
  6207. Section "Proportion of ambiguous clustering" and Methods (PAC, thresholds 0.1 and 0.9). Read as text from Europe PMC (PMC4145288).
- S. Dudoit, J. Fridlyand, *A prediction-based resampling method for estimating the number of clusters in a dataset*, Genome Biology 3 (2002)
  research0036, Background: the gap rule relative to the global maximum. The formula itself is an image there; ours follows the wording in the next item.
- Documentation page of `clusGap` and `maxSE` (R package cluster), https://stat.ethz.ch/R-manual/R-devel/library/cluster/html/clusGap.html:
  the descriptions of the rules globalmax, firstmax, firstSEmax, globalSEmax and of `d.power`. Documentation only; no R source was read, R was not run.
- Documentation pages of `evalclusters` and `GapEvaluation` (MATLAB, Statistics and Machine Learning Toolbox, R2026b), for MERGE.md only: options and rules.
  https://www.mathworks.com/help/stats/evalclusters.html, https://www.mathworks.com/help/stats/clustering.evaluation.gapevaluation.html
- D. Muellner, *Modern hierarchical, agglomerative clustering algorithms*, arXiv:1109.2378, sections 2.4 and 3.1: average linkage, and the generic
  algorithm with stored nearest neighbours (ours: `linkage.rs`, simplified, without a priority queue).
- Z. Drmac, K. Veselic, *New fast and accurate Jacobi SVD algorithm: I*, LAPACK Working Note 169: one-sided Jacobi after a QR factorization
  (ours: `reference.rs`, without pivoting or their preconditioning).

Our own, with proofs or definitions in SPEC.md and no source claimed: the zero test for W, the sign rule of the axes, `maximin_starts` and its
statement on far blobs, the statements on a converged k-means result, the comparison of the two areas, the integer linkage.

Textbook steps, written here from their defining equations; no code was followed:

- Lloyd's iteration (`kmeans.rs`): S. P. Lloyd, *Least squares quantization in PCM*, IEEE Trans. Inform. Theory 28 (1982) 129-137, the method
  called "Method I" (p. 132): centres of mass and nearest-centre sets in turn. https://www.stat.cmu.edu/~rnugent/PCMI2016/papers/LloydKMeans.pdf
- Householder reflections (`triangularise`): R. van de Geijn, lecture notes, chapter 8, section 8.3 *Householder QR factorization*,
  https://www.cs.utexas.edu/~rvdg/books/HQR.pdf
- The plane rotation (`principal_rows`): the one-sided Jacobi method of the working note above.
- Summation by a balanced tree (`dot`): E. Hallman, I. C. F. Ipsen, *Precision-aware deterministic and probabilistic error bounds for floating
  point summation*, arXiv:2203.15928, section 2 (the tree and its height). The size of the blocks is ours.

No source code of any other program was read or adapted, so no licence text is needed. There are no tables of constants.

Black boxes asked (only their results were used): NumPy 2.5.1 (`linalg.svd`, `std`), SciPy 1.18.1 (`linkage`, `fcluster`),
scikit-learn 1.9.1 (`KMeans`), mpmath 1.3.0 (60-digit arithmetic and `eigsy`, for the fixed numbers of the tests). Not available here: MATLAB, ConsensusClusterPlus.
The generator in tests/common.rs, with its constants, is `mix64variant13` with the golden gamma of G. L. Steele, D. Lea, C. H. Flood, *Fast splittable
pseudorandom number generators*, OOPSLA 2014, Figure 16, https://gee.cs.oswego.edu/dl/papers/oopsla14.pdf. It is used for test data only.
