"""form: the names of a small part, registered only in the tests' copy of lib/ (test/rill-parts.test.ts)."""
from .. import add


def load():
    from ..form import joined
    return joined


add("form", load, "clamp written twice mark mark<- settings hidden cell forces shows idle", methods="print.marked mark<-.marked summary.marked",
    values="golden")
