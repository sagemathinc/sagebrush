"""numba.experimental: jitclass, as a no-op: the class is returned unchanged
and its spec (the fields' numba types) is accepted and not checked."""

__all__ = ["jitclass"]


def jitclass(cls_or_spec=None, spec=None):
    """@jitclass, @jitclass(spec) or jitclass(cls, spec): the class itself."""
    if isinstance(cls_or_spec, type):
        _nb_check_spec(spec)
        return cls_or_spec
    if spec is not None:
        raise TypeError("jitclass: spec is given twice")
    _nb_check_spec(cls_or_spec)

    def wrap(cls):
        if not isinstance(cls, type):
            raise TypeError("jitclass: expected a class, got %s" % type(cls).__name__)
        return cls
    return wrap


def _nb_check_spec(spec):
    # (numba's spec: None, a list of (name, type) pairs or a dict of name -> type)
    if spec is not None and not isinstance(spec, (list, tuple, dict)):
        raise TypeError("spec must be a list or a dict, not %s" % type(spec).__name__)
