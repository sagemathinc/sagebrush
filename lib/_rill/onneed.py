"""Builtins that are closures in R and evaluate each argument where their body first reads it (eval.PROMISED_ARGS gives
them their arguments as promises): setdiff(NULL, stop("y")) is NULL, R 4.5.3."""

from .eval import Callback, NotSupported, RError
from .values import MISSING, user_marked


def on_need(name, body):
    """The builtin name whose steps are body(sess, call, args), a generator that reads each argument with value()."""
    def run(sess, call, args):
        return Callback(_steps(name, call, body(sess, call, args)), frame_call=call, frame_names=(name,))
    return run


def _steps(name, call, steps):
    from .apply import _own_errors
    return (yield from _own_errors(call, name, steps))


def value(promise, name, own=False):
    """promise's value; one with attributes or a class of the user's own only when the builtin takes it (own)."""
    v = yield promise
    if not own and user_marked(v):
        # (these arguments don't pass Session._apply's own check: s3.checked)
        raise NotSupported("%s() of a value with attributes or a class of its own" % name)
    return v


def needed(given, formal, name, call, own=False):
    """given[formal]'s value, or the error of a missing argument."""
    p = given.get(formal, MISSING)
    if p is MISSING:
        raise RError('argument "%s" is missing, with no default' % formal, call)
    return (yield from value(p, name, own))
