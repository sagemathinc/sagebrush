"""The answer for a name outside Sagebrush's sklearn subset: one of scikit-learn's public names (_sk_names, from the
oracle) is a NotImplementedError naming it; any other an AttributeError, as for any module."""

from ._sk_names import MODULES


def missing(module, name):
    if name in MODULES.get(module, ()):
        hint = ""
        if module == "sklearn.datasets" and name.startswith("fetch_"):
            # (scikit-learn's fetch_* download a dataset over the network into a local cache: say what works here)
            hint = ("; it downloads its data from the internet. Load the data from a file instead (numpy.loadtxt or "
                    "pandas.read_csv), or use a bundled dataset: load_iris, load_wine, load_breast_cancer, load_digits")
        raise NotImplementedError("%s.%s is not in Sagebrush's sklearn 0.x subset%s" % (module, name, hint))
    raise AttributeError("module %r has no attribute %r" % (module, name))


def module_names(module):
    """The public names scikit-learn 1.9.1's module has."""
    return MODULES.get(module, ())
