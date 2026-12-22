# Third-party notices: @sagebrush/sklearn-datasets

## scikit-learn 1.9.1's bundled datasets

The modules `py/sklearn_datasets/{wine,iris,breast_cancer,digits}.py` embed scikit-learn 1.9.1's bundled data files and descriptions (`sklearn/datasets/data/`, `sklearn/datasets/descr/`), written by `optional/sklearn/tests/gen-data.py`. Each file's docstring gives the sha256 of the data file it embeds. The descriptions are scikit-learn's (BSD 3-Clause), whose license ships in `py/sklearn_datasets/__init__.py`'s docstring.

## The data (CC BY 4.0)

The data of the four datasets is from the UCI Machine Learning Repository, under the Creative Commons Attribution 4.0 International license (https://creativecommons.org/licenses/by/4.0/). It is shipped as scikit-learn ships it, unmodified (re-encoded as Python string literals):

- **Iris:** R. A. Fisher (1936). Iris. UCI Machine Learning Repository. https://doi.org/10.24432/C56C76. Used by `load_iris`.
- **Wine:** Stefan Aeberhard and M. Forina (1992). Wine. UCI Machine Learning Repository. https://doi.org/10.24432/C5PC7J. Used by `load_wine`.
- **Breast Cancer Wisconsin (Diagnostic):** William Wolberg, Olvi Mangasarian, Nick Street and W. Street (1993). UCI Machine Learning Repository. https://doi.org/10.24432/C5DW2B. Used by `load_breast_cancer`.
- **Optical Recognition of Handwritten Digits:** E. Alpaydin and C. Kaynak (1998). UCI Machine Learning Repository. https://doi.org/10.24432/C50P49. Used by `load_digits` (scikit-learn's copy: the test set's 1797 samples).
