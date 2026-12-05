"""numba.typed: List and Dict, numba's typed containers, as Python's list
and dict (Sagebrush's numba compiles nothing, so nothing needs their item
types): List(), List(iterable), List.empty_list(item_type), Dict() and
Dict.empty(key_type, value_type).  The item types are accepted and not
checked; the repr is list's and dict's, not numba's ListType[...]([...])."""

__all__ = ["List", "Dict"]


class List(list):
    """numba.typed.List, as a Python list."""

    def __init__(self, iterable=(), lsttype=None, allocated=None):
        list.__init__(self, iterable)

    @classmethod
    def empty_list(cls, item_type, allocated=None):
        """An empty list (numba's of items of item_type)."""
        return cls()


class Dict(dict):
    """numba.typed.Dict, as a Python dict."""

    def __init__(self, *args, **kwargs):
        dict.__init__(self, *args, **kwargs)

    @classmethod
    def empty(cls, key_type, value_type, n_keys=0):
        """An empty dict (numba's of key_type keys and value_type values)."""
        return cls()
