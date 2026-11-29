# scikit-learn is not in Sagebrush yet: importing sklearn fails as it does where
# it isn't installed (ModuleNotFoundError, so `except ImportError` still works),
# saying what there is instead. Sagebrush's decision-tree kernel, ported from
# scikit-learn 1.9.1, is sagebrush.skltree.
raise ModuleNotFoundError(
    "No module named 'sklearn': scikit-learn is not in Sagebrush yet. Its decision-tree kernel, "
    "ported from scikit-learn 1.9.1, is available as sagebrush.skltree (datasets for the trees).",
    name="sklearn",
)
