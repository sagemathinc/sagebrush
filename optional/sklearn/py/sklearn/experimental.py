"""sklearn.experimental: scikit-learn's modules that enable its experimental estimators. Those estimators are not in
Sagebrush's sklearn 0.x subset yet, so each of the enabling modules' names raises NotImplementedError."""

_sk_enablers = ("enable_halving_search_cv", "enable_hist_gradient_boosting", "enable_iterative_imputer")


def __getattr__(name):
    if name in _sk_enablers:
        raise NotImplementedError("sklearn.experimental.%s is not in Sagebrush's sklearn 0.x subset" % name)
    raise AttributeError("module 'sklearn.experimental' has no attribute %r" % name)
