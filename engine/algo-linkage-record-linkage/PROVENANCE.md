# Provenance

No code of others was read or adapted. The Rust code and the programs in `check/` were written from SPEC.md and these sources.

| Used for | Source | How read |
|---|---|---|
| model, weights, rule and theorem, three components needed; frequency formulas (29) and (32) only for comparison, ours is derived in SPEC.md 4 | I. P. Fellegi, A. B. Sunter, A theory for record linkage, JASA 64 (1969) 1183-1210: sections 2, 2.1 (theorem, corollaries), 3.3.1, 3.3.2, 3.7 | the IRS reprint (irs.gov, 1985preprintar28.pdf), text by OCR |
| Jaro's comparator, Winkler's prefix bonus, statement of the theorem | W. E. Winkler, String comparator metrics and enhanced decision rules in the Fellegi-Sunter model of record linkage, Proc. Survey Research Methods, ASA (1990) 354-359: sections 2.1, 2.4 | read |
| table 2.1 (test values), one-to-one matching against greedy | W. E. Winkler, Advanced methods for record linkage, Census Bureau report RR94/05 (1994): sections 2, 4 | read |
| EM with missing fields, start values with m > u | T. Enamorado, B. Fifield, K. Imai, Using a probabilistic model to assist merging of large-scale administrative records, APSR 113 (2019) 353-371 | only the online appendix, sections S1, S2, S3.2; the article itself could not be reached |
| penalty (d/2) ln N in `DegenerateClass` | G. Schwarz, Estimating the dimension of a model, Annals of Statistics 6 (1978) 461-464: the procedure of section 1 | read |
| rank of the Jacobian matrix as criterion of local identifiability | J. Ouyang, G. Xu, Identifiability of latent class models with covariates, arXiv:2103.14885: introduction and the section on Goodman's condition; they cite L. A. Goodman, Biometrika 61 (1974) 215-231 | the arXiv paper in part; Goodman was not reached. The reduction to the directions m - u and the limit are ours |
| compensated sum (`Sum`) | S. M. Rump, T. Ogita, S. Oishi, Accurate floating-point summation, part I (tuhh.de/ti3/paper/rump/RuOgOi07I.pdf): introduction and Algorithm 2.5 (exact error of an addition, Dekker); they name A. Neumaier, ZAMM 54 (1974) 39-51 for adding the errors up | that paper in part; Neumaier was not reached |
| shortest augmenting paths, duals, their update | R. Jonker, A. Volgenant, A shortest augmenting path algorithm for dense and sparse linear assignment problems, Computing 38 (1987) 325-340: sections 1 to 6 | read; the variant with unmatched rows is ours, proof in SPEC.md 9.5 |
| sorted neighbourhood | M. A. Hernandez, S. J. Stolfo, Real-world data is dirty: data cleansing and the merge/purge problem, Data Mining and Knowledge Discovery 2 (1998) 9-37: description of the window | read |
| Levenshtein distance | definition as in M. Suzgun, S. Shieber, D. Jurafsky, string2string, arXiv:2304.14395, which cites R. A. Wagner, M. J. Fischer, J. ACM 21 (1974) 168-173 | the arXiv paper; Wagner and Fischer could not be reached |
| Soundex | US National Archives, The Soundex Indexing System, archives.gov/research/census/soundex (January 9, 2024) | read |
| exchanged day and month as a level | documentation of Python Record Linkage Toolkit, `recordlinkage.compare.Date` | documentation only |

Only for the comparison in MERGE.md, nothing taken: the documentation pages of MATLAB's `matchpairs`, `graph/conncomp` and `editDistance` (R2026b), of R's `utils::adist` and of the R packages RecordLinkage 0.4-12.4 (`jarowinkler`, `levenshteinSim`) and fastLink 0.6.1 (`fastLink`). SciPy 1.18.1 and scikit-learn 1.9.1 were called on small examples.

Not reached, and nothing taken from them: Newcombe et al. 1959, Jaro 1989, Christen 2012 (of the entry's list), McCallum, Nigam, Ungar 2000 (canopies, therefore not provided).

Constants: start values 0.1 and 9^l are our choice (SPEC.md 4). The day number counts whole years, months and days by the definition of the calendar; a test walks through all 3 652 059 days. The limit 1e-4 of `NotIdentifiable` was chosen by trials (RESULTS.md). The cache of comparisons takes the remainder by its size, the tests take hashes of the standard library as random numbers and `examples/stress.rs` multiples of a square root, so no constants come from elsewhere.

## Black boxes
Installed from PyPI into a separate environment (round 1, again in round 3), only called, source not read: jellyfish 1.3.0, recordlinkage 0.16 (with its FEBRL data sets), Splink 5.0.0 (with duckdb 2.0.1). In the given Python: SciPy 1.18.1 (`linear_sum_assignment`, `linprog`), mpmath 1.3.0. R was not used, so RecordLinkage and fastLink were not compared.
