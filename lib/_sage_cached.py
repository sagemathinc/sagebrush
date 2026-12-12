"""Sage's cached_function and cached_method: a function or method whose
results are kept, by its arguments (loaded on first use from sage_all).

A call's key is the tuple of its positional parameters, the defaults filled
in, and the tuple of the remaining keyword arguments, sorted: f(2), f(2, 1)
and f(2, k=1) are one entry ((2, 1), ()) of f.cache.  A method's results are
kept per instance; a method with no arguments keeps just its value."""

_NODEFAULT = object()


def _probe(a, *b, c):
    pass


# (where the *args name sits among the code's variable names: after the
# keyword-only ones in CPython, before them in some runtimes)
_VARARGS_FIRST = _probe.__code__.co_varnames[1] == "b"


class _Signature:
    """How a function's arguments become a cache key, as Sage 10.10 keys
    them (observed as a black box, audit B1390), with one ruled exception:

    - the parameters are the positional ones (positional-only included) and
      then the keyword-only ones; each positional parameter's default comes
      from the function's __defaults__, read at call time (not when it was
      wrapped); keyword-only defaults are not used, as Sage's;
    - with no keyword arguments: the positional arguments, then the defaults
      of the missing parameters that have one (the others skipped);
    - with keyword arguments: every parameter in order takes the next
      positional argument, else its keyword argument, else its default, else
      it is a KeyError (raised wherever Sage raises one: where Sage's
      alignment, below, leaves the parameter without a default); the
      positional arguments beyond them follow, and the keyword arguments left
      over are the second part, sorted.

    The exception: Sage aligns __defaults__ to the end of the positional AND
    keyword-only parameters, so for def f(a=1, b=2, /, *, c=None) its f(0)
    and f(0, 1) share the key ((0, 1, 2), ()) and the second call returns the
    first's value. Here each positional parameter is keyed by its own default
    (f(0) is ((0, 2), ()), f(0, 1) ((0, 1), ())): no two different calls
    share an entry (engine review of #9306, the coordinator's rule of
    correctness over Sage's warts).

    EXAMPLES::

        sage: @cached_function
        ....: def f(a=1, b=2, /, *, c=None):
        ....:     return (a, b)
        sage: f(0), f(0, 1), f.get_key(0), f.get_key(0, 1)  # sagebrush only
        ((0, 2), (0, 1), ((0, 2), ()), ((0, 1), ()))
    """

    def __init__(self, f, skip_self=False):
        self.f = f
        self.skip = 1 if skip_self else 0
        code = getattr(f, "__code__", None)
        self.pos, self.all_names, self.nkw = [], [], 0
        if code is None:
            return
        n = code.co_argcount
        nk = getattr(code, "co_kwonlyargcount", 0) or 0
        pos = list(code.co_varnames[:n])
        at = n + (1 if (code.co_flags & 4) and _VARARGS_FIRST else 0)
        kwonly = list(code.co_varnames[at:at + nk])
        self.all_names = pos + kwonly
        self.nkw = len(kwonly)
        self.pos = pos[self.skip:]
        self.varargs = bool(code.co_flags & 4)

    varargs = True

    @property
    def names(self):
        return self.all_names[self.skip:]

    def _defs(self):
        # (the function's __defaults__ as at the first key computed, then fixed, as Sage: defaults set
        # after wrapping but before the first call are used, later ones are not; Codex review of #9306)
        d = getattr(self, "_defs_snapshot", None)
        if d is None:
            d = self._defs_snapshot = tuple(getattr(self.f, "__defaults__", None) or ())
        return d

    def _defaults(self):
        # (aligned to the positional parameters, each its own, so keys are injective; keyword-only ones
        # have none here)
        defs = self._defs()
        npos = len(self.all_names) - self.nkw
        d = [_NODEFAULT] * max(0, npos - len(defs)) + list(defs[max(0, len(defs) - npos):])
        d += [_NODEFAULT] * self.nkw
        return d[self.skip:]

    def _sage_defaults(self):
        # (Sage's alignment, across the keyword-only parameters too: used only to decide where Sage raises
        # a KeyError, never as a key's value, so keys stay injective)
        defs = self._defs()
        n = len(self.all_names)
        d = [_NODEFAULT] * max(0, n - len(defs)) + list(defs[max(0, len(defs) - n):])
        return d[self.skip:]

    def key(self, args, kwds):
        names, defaults = self.names, self._defaults()
        if not kwds:
            vals = list(args)
            for i in range(len(args), len(names)):
                if defaults[i] is not _NODEFAULT:
                    vals.append(defaults[i])
            return (tuple(vals), ())
        kw = dict(kwds)
        vals = []
        sage_defaults = self._sage_defaults()
        for i, name in enumerate(names):
            if i < len(args):
                vals.append(args[i])
            elif name in kw:
                vals.append(kw.pop(name))
            elif defaults[i] is not _NODEFAULT and sage_defaults[i] is not _NODEFAULT:
                vals.append(defaults[i])
            else:
                # (as Sage: the first parameter given neither way, with no default by Sage's alignment (or
                # none of its own), by name: def q4(a, k=0, *, b=2, **kw) raises KeyError 'k' for
                # q4.get_key(1, z=7), as Sage does; engine review of #9306)
                raise KeyError(name)
        vals.extend(args[len(names):])
        return (tuple(vals), tuple(sorted(kw.items())))


def _check_arity(f, sig, args, skip):
    # too many positional arguments: Python's own TypeError, from the function
    if not sig.varargs and len(args) > len(sig.pos):
        f(*((None,) * skip + tuple(args)))


class CachedFunction:
    """A function whose results are kept by their arguments (Sage's
    cached_function).

    EXAMPLES::

        sage: @cached_function
        ....: def f(n, k=1):
        ....:     return n^k
        sage: f(2), f(2, k=1), sorted(f.cache.items())
        (2, 2, [(((2, 1), ()), 2)])
        sage: f.is_in_cache(3), f.get_key(3, k=2)
        (False, ((3, 2), ()))

    No two different calls share an entry: each positional parameter is keyed
    by its own default (Sage aligns them across keyword-only parameters, so
    its f(0) and f(0, 1) below share one; see _Signature)::

        sage: @cached_function
        ....: def g(a=1, b=2, /, *, c=None):
        ....:     return (a, b)
        sage: g(0), g(0, 1), g.get_key(0), g.get_key(0, 1)  # sagebrush only
        ((0, 2), (0, 1), ((0, 2), ()), ((0, 1), ()))
    """

    def __init__(self, f, key=None):
        self.f = f
        self.cache = {}
        self._key = key
        self._sig = _Signature(f)
        self.__name__ = getattr(f, "__name__", "f")
        self.__qualname__ = getattr(f, "__qualname__", self.__name__)
        self.__module__ = getattr(f, "__module__", None)
        self.__doc__ = getattr(f, "__doc__", None)
        self.__wrapped__ = f

    def get_key(self, *args, **kwds):
        """The key of the cache entry for these arguments."""
        k = self._sig.key(args, kwds)
        if self._key is not None:
            # (a custom key gets the arguments as the key has them, positional: f(x=1) and f(x=2) were one
            # entry for key=lambda *a, **kw: a; audit B1390)
            return self._key(*k[0], **dict(k[1]))
        return k

    def __call__(self, *args, **kwds):
        _check_arity(self.f, self._sig, args, 0)
        k = self.get_key(*args, **kwds)
        hash(k)  # (an unhashable argument: Python's own TypeError, as Sage)
        try:
            return self.cache[k]
        except KeyError:
            pass
        v = self.f(*args, **kwds)
        self.cache[k] = v
        return v

    def is_in_cache(self, *args, **kwds):
        """Whether the result for these arguments is kept."""
        return self.get_key(*args, **kwds) in self.cache

    def set_cache(self, value, *args, **kwds):
        """Keep value as the result for these arguments."""
        self.cache[self.get_key(*args, **kwds)] = value

    def clear_cache(self):
        """Forget every kept result."""
        self.cache.clear()

    def precompute(self, arglist, num_processes=1):
        """Compute and keep the results for each entry of arglist: a tuple is
        the arguments, anything else the one argument."""
        for a in arglist:
            if isinstance(a, tuple):
                self(*a)
            else:
                self(a)

    def __repr__(self):
        return "Cached version of %r" % (self.f,)

    def __get__(self, obj, cls=None):
        # (a cached function stored as a class attribute stays a function)
        return self


def cached_function(f=None, key=None, **options):
    """Sage's decorator: the function's results are kept by their arguments.

    EXAMPLES::

        sage: @cached_function
        ....: def sq(n):
        ....:     return n^2
        sage: sq(4), sq.is_in_cache(4), sq.is_in_cache(5)
        (16, True, False)
    """
    if f is None:
        return lambda g: CachedFunction(g, key=key)
    return CachedFunction(f, key=key)


class CachedMethodCaller(CachedFunction):
    """A cached method bound to an instance (or to its class): the results
    are kept per instance."""

    def __init__(self, method, inst, owner=None):
        self._method = method
        self._inst = inst
        self._owner = owner
        self._fallback = None
        self.f = method.f
        self._key = method._key
        self._sig = method._sig
        self.__name__ = method.__name__
        self.__qualname__ = method.__qualname__
        self.__module__ = method.__module__
        self.__doc__ = method.__doc__
        self.__wrapped__ = method.f

    @property
    def cache(self):
        return self._method._store(self._inst, self)

    def get_key(self, *args, **kwds):
        """The key of the cache entry for these arguments (a key function
        receives the instance first, as Sage)."""
        k = self._sig.key(args, kwds)
        if self._key is not None:
            return self._key(self._inst, *k[0], **dict(k[1]))
        return k

    def __call__(self, *args, **kwds):
        if self._inst is None:
            # (through the class with an instance first: that instance's cache, as Sage's A.f(a, 0) is a.f(0),
            # audit B1390; otherwise the plain function, so A.g(3) is Python's own missing-argument error)
            if args:
                # (whatever the receiver's class, as Sage's: Sub.f(a, 0) with a an A uses a's cache;
                # Codex review of #9306)
                return self._method.__get__(args[0], self._owner)(*args[1:], **kwds)
            return self.f(*args, **kwds)
        _check_arity(self.f, self._sig, args, 1)
        c = self.cache
        k = self.get_key(*args, **kwds)
        hash(k)
        try:
            return c[k]
        except KeyError:
            pass
        v = self.f(self._inst, *args, **kwds)
        c[k] = v
        return v

    def clear_cache(self):
        self.cache.clear()


class CachedMethodCallerNoArgs(CachedMethodCaller):
    """A cached method with no arguments bound to an instance: it keeps its
    one value (its cache is that value, None before the first call). As
    Sage's, None is never a kept value: set_cache(None) forgets it (audit
    B1390)."""

    @property
    def cache(self):
        return self._method._store(self._inst, self).get(((), ()))

    def __call__(self, *args):
        if args:
            # (as Sage's: a no-argument method takes none, also through the class, A.f(a); Codex review of #9306)
            raise TypeError("__call__() takes exactly 0 positional arguments (%d given)" % len(args))
        # (through the class, the receiver is None and the value is kept in this caller, so a retained
        # A.f keeps a value set_cache gave it, as Sage's)
        c = self._method._store(self._inst, self)
        v = c.get(((), ()))
        if v is not None:
            return v
        v = self.f(self._inst)
        c[((), ())] = v
        return v

    def is_in_cache(self):
        return self._method._store(self._inst, self).get(((), ())) is not None

    def set_cache(self, value):
        c = self._method._store(self._inst, self)
        if value is None:
            c.pop(((), ()), None)
        else:
            c[((), ())] = value

    def clear_cache(self):
        self._method._store(self._inst, self).clear()


class CachedMethod:
    """A method whose results are kept per instance (Sage's cached_method)."""

    def __init__(self, f, key=None, name=None):
        self.f = f
        self._key = key
        # (an explicit name is the cache's: two methods named alike share it, as Sage's; audit B1390)
        self._cache_name = name
        self._sig = _Signature(f, skip_self=True)
        self.__name__ = getattr(f, "__name__", "m")
        self.__qualname__ = getattr(f, "__qualname__", self.__name__)
        self.__module__ = getattr(f, "__module__", None)
        self.__doc__ = getattr(f, "__doc__", None)
        # (as Sage: a method with no arguments keeps its one value even with
        # key=, which it does not use)
        self._noargs = not self._sig.names and not self._sig.varargs

    def _store(self, inst, caller=None):
        # the instance's own dictionary, so the results live exactly as long
        # as the instance (astra's C1 on #912: no table outside it); an
        # instance with no __dict__ keeps them in the caller, so a retained
        # caller (g = a.f) keeps its entries, as Sage's (audit B1390)
        if self._cache_name is not None and not self._noargs and caller is not None:
            # (an explicitly named method's caller is the instance attribute of that name, holding its cache)
            if caller._fallback is None:
                caller._fallback = {}
            return caller._fallback
        name = "_cache__" + self.__name__
        d = getattr(inst, "__dict__", None)
        if d is None:
            if caller is None:
                return {}
            if caller._fallback is None:
                caller._fallback = {}
            return caller._fallback
        c = d.get(name)
        if c is None:
            c = d[name] = {}
        return c

    def __get__(self, inst, cls=None):
        name = self._cache_name
        d = getattr(inst, "__dict__", None) if inst is not None else None
        if name is not None and isinstance(d, dict):
            # (Sage's explicit name: the bound caller is the instance attribute of that name, so a method
            # whose name it is, or another method named alike, finds it: name='g' routes a.g to f's caller,
            # and a no-argument method named alike finds another's caller; Codex review of #9306)
            existing = d.get(name)
            if isinstance(existing, CachedMethodCaller):
                return existing
        caller = CachedMethodCallerNoArgs(self, inst, cls) if self._noargs else CachedMethodCaller(self, inst, cls)
        if name is not None:
            caller.__name__ = name
            if not self._noargs and isinstance(d, dict):
                try:
                    d[name] = caller
                except TypeError:
                    pass
        return caller


def cached_method(f=None, key=None, *, name=None, **options):
    """Sage's decorator: a method's results are kept per instance, by its
    arguments.

    EXAMPLES::

        sage: class A:
        ....:     def __init__(self, v): self.v = v
        ....:     @cached_method
        ....:     def twice(self):
        ....:         return 2*self.v
        sage: a = A(5); a.twice(), a.twice.is_in_cache(), type(a.twice).__name__
        (10, True, 'CachedMethodCallerNoArgs')
    """
    if name is not None and not isinstance(name, str):
        # (Sage's TypeError at decoration; Codex review of #9306)
        raise TypeError("Argument 'name' has incorrect type (expected str, got %s)" % type(name).__name__)
    if f is None:
        return lambda g: CachedMethod(g, key=key, name=name)
    return CachedMethod(f, key=key, name=name)
