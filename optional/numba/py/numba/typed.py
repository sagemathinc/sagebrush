"""numba.typed: List and Dict, numba's typed containers, as numba 0.68.1
makes them with its JIT disabled (NUMBA_DISABLE_JIT=1): List(...) is
list(...) and Dict() a new dict, List.empty_list(item_type) and
Dict.empty(key_type, value_type) an empty list and dict (Python's own; the
item types are not checked)."""

__all__ = ["List", "Dict"]


class List:
    """numba.typed.List: with numba's JIT disabled, Python's list."""

    def __new__(cls, *args, lsttype=None, meminfo=None, allocated=-1, **kwargs):
        return list(*args, **kwargs)

    @classmethod
    def empty_list(cls, item_type, allocated=-1):
        """An empty list (numba's of items of item_type)."""
        return list()


class Dict:
    """numba.typed.Dict: with numba's JIT disabled, an empty Python dict."""

    def __new__(cls, dcttype=None, meminfo=None, n_keys=0):
        return dict()

    @classmethod
    def empty(cls, key_type, value_type, n_keys=0):
        """An empty dict (numba's of key_type keys and value_type values)."""
        return dict()
