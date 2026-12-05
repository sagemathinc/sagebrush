"""numba.experimental: jitclass, as numba 0.68.1's with its JIT disabled
(NUMBA_DISABLE_JIT=1): the class itself, its spec (the fields' numba types)
accepted and not checked."""

__all__ = ["jitclass"]


def jitclass(cls_or_spec=None, spec=None):
    """@jitclass, @jitclass(spec), @jitclass(spec=spec) or jitclass(cls, spec): the class itself."""
    if cls_or_spec is not None and spec is None and not isinstance(cls_or_spec, type):
        # (@jitclass([("x", intp)]): the first argument is the spec)
        spec = cls_or_spec
        cls_or_spec = None

    def wrap(cls):
        return cls

    if cls_or_spec is None:
        return wrap
    return wrap(cls_or_spec)
