"""The functions of Rill's parts (design/rill.md §6.1), as R's start knows them: by name only.

A part is a folder here, parts/<part>/, and a lazy group of its own, rill-<part>.  Its small file names/<part>.py gives
add() the names of its functions, S3 methods and values, and how its joined.py is imported.  joined.py has the
signatures and says which arguments are evaluated; it is read when one of the names is first used, and the part's
modules at the first call.  adapt.py does both.  Nothing in R's start imports any of them at module level.
"""

# R name -> Joined, for functions; "generic.class" -> Joined, for S3 methods; R name -> Joined, for values
FUNCTIONS, METHODS, OBJECTS = {}, {}, {}
# part -> what its names file's load() gives, joined.py's module, to be called when a name of the part is first used
PARTS = {}
# the parts whose functions may ask for the calls that run around them, with what those were given (eval.Session.keeps_args)
LOOKING = []


class Joined:
    """A name of a part, as base's tables hold it: called as a builtin is."""
    __slots__ = ("name", "part", "method", "function")
    joined = True

    def __init__(self, name, part, method):
        self.name, self.part, self.method, self.function = name, part, method, None

    def __call__(self, sess, call, args):
        from ..adapt import run, run_method, settled, view
        if not self.method:
            return run(self, sess, call, args)
        # (by hand, outside the evaluator's loop: its value)
        return settled(view(sess).rill, run_method(self, sess, call, args), call)


def add(part, load, functions="", methods="", values="", looks=True):
    """Make a part's names known: each a string of names with spaces between them.  looks: False for a part that never asks
    for the calls around its own; while there is no other, a call's arguments are freed as soon as nothing needs them."""
    PARTS[part] = load
    if looks and (functions or methods):
        LOOKING.append(part)
    for table, names in ((FUNCTIONS, functions), (METHODS, methods), (OBJECTS, values)):
        for name in names.split():
            if name in table:
                raise ValueError("%s is in two parts" % name)
            table[name] = Joined(name, part, table is METHODS)


class Table(dict):
    """base's FORMALS or VALUES with the parts' names in it (theirs), each read from its part when it is asked for."""

    def __contains__(self, name):
        return dict.__contains__(self, name) or name in self.theirs

    def __missing__(self, name):
        from ..adapt import entry
        value = self[name] = entry(self.theirs[name])
        return value

    def get(self, name, default=None):
        # (every call of a function asks for its signature: base's own are found at once)
        value = dict.get(self, name, self)
        return value if value is not self else self[name] if name in self.theirs else default

    def __iter__(self):
        return iter({**dict.fromkeys(self.keys()), **self.theirs})


def table(own, theirs):
    if not theirs:
        return own
    out = Table((name, v) for name, v in own.items() if name not in theirs)
    out.theirs = theirs
    return out


# (the group Ops; here and not in dispatch.py for R's start)
OPS = frozenset("+ - * / ^ %% %/% == != < <= > >= & | !".split())


def generics(methods):
    """The functions these methods ("generic.class") can be for: what stands before any of a name's dots, and for one
    of the group Ops each operator.  No other function has to look for a method (eval.Session._apply)."""
    out = {key[:i] for key in methods for i, c in enumerate(key) if c == "."}
    return out | OPS if "Ops" in out else out
