"""pandas.core.arrays.categorical: where Series.cat's class reports it lives, as pandas' does, so that pickle
finds it there (type(s.cat).__module__)."""

from ..._pd_category import CategoricalAccessor

__all__ = ["CategoricalAccessor"]
