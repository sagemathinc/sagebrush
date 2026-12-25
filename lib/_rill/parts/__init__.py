"""The functions of Rill's parts (design/rill.md §6.1), as R's start knows them: by name only.

A part is a folder here, parts/<part>/, and a lazy group of its own, rill-<part>.  Its small file names/<part>.py gives
add() the names of its functions, S3 methods and values, and how its joined.py is imported.  joined.py has the
signatures and says which arguments are evaluated; it is read when one of the names is first used, and the part's
modules at the first call (adapt.py runs them).  Nothing R's start loads imports either at module level.
"""

# R name -> Joined, for functions; "generic.class" -> Method, for S3 methods; R name -> _Source, for values
FUNCTIONS, METHODS, OBJECTS = {}, {}, {}
# part -> _Source
PARTS = {}


class _Source:
    """A part's joined.py, imported at its first use."""
    __slots__ = ("part", "load", "module")

    def __init__(self, part, load):
        self.part, self.load, self.module = part, load, None

    def joined(self, name):
        """joined.py's module, asked for because of `name`."""
        if self.module is None:
            self.module = self.fetched(name, self.load)
        return self.module

    def item(self, name):
        """What joined.py's load() gives for an R name: its function, or its value."""
        module = self.joined(name)
        return self.fetched(name, lambda: module.load(name))

    @staticmethod
    def fetched(name, load):
        try:
            return load()
        except ImportError as e:
            # (the browser couldn't fetch the group, web/lib-lazy.ts: its sentence, naming the function)
            from ..eval import RError
            err = RError(str(e).replace("This function", name + "()", 1))
            err.contextualized = True
            raise err


class Joined:
    """A part's function as base.BUILTINS holds it."""
    __slots__ = ("name", "source", "function")
    joined = True

    def __init__(self, name, source):
        self.name, self.source, self.function = name, source, None

    @property
    def spec(self):
        """joined.py's adapt.Function for it: the signature, and how its arguments come."""
        return self.source.joined(self.name).JOINED[self.name]

    @property
    def unevaluated(self):
        return not self.spec.evaluated

    def found(self):
        if self.function is None:
            self.function = self.source.item(self.name)
        return self.function

    def __call__(self, sess, call, args):
        """Its value for arguments under their formal names (eval._named)."""
        from ..adapt import run
        return run(self, sess, call, args)

    def matched(self, sess, call, args):
        """Its value for evaluated arguments as a call gives them: a replacement's, or a method's."""
        from ..adapt import run_matched
        return run_matched(self, sess, call, args)


class Method(Joined):
    """A part's S3 method: called with the arguments its generic's call was given."""
    __slots__ = ()

    def __call__(self, sess, call, args):
        given = call.args if len(call.args) == len(args) else args
        return self.matched(sess, call, [(name, v) for (name, _), (_, v) in zip(given, args)])


def add(part, load, functions="", methods="", values=""):
    """Make a part's names known: each a string of names with spaces between them."""
    source = PARTS[part] = _Source(part, load)
    for table, names, make in ((FUNCTIONS, functions, Joined), (METHODS, methods, Method),
                               (OBJECTS, values, lambda name, source: source)):
        for name in names.split():
            if name in table:
                raise ValueError("%s is in two parts" % name)
            table[name] = make(name, source)


class Table(dict):
    """A table of base's with the parts' entries in it: an entry of theirs is read from the part when it is asked
    for."""
    __slots__ = ("theirs", "read")

    def __init__(self, own, theirs, read):
        dict.__init__(self, own)
        self.theirs, self.read = theirs, read
        for name in theirs:
            self.pop(name, None)

    def __contains__(self, name):
        return dict.__contains__(self, name) or name in self.theirs

    def __missing__(self, name):
        if name not in self.theirs:
            raise KeyError(name)
        value = self[name] = self.read(name)
        return value

    def get(self, name, default=None):
        return self[name] if name in self else default

    def __iter__(self):
        yield from dict.__iter__(self)
        for name in self.theirs:
            if not dict.__contains__(self, name):
                yield name


def signatures(own):
    """base.FORMALS with the parts' signatures (itself while there are none: each call of a builtin reads it)."""
    return Table(own, FUNCTIONS, lambda name: FUNCTIONS[name].spec.signature) if FUNCTIONS else own


def values(own):
    """base.VALUES with the parts' values."""
    return Table(own, OBJECTS, lambda name: OBJECTS[name].item(name)) if OBJECTS else own
