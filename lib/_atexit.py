"""allow programmer to define multiple exit functions to be executed
upon normal program termination.

Two public functions, register and unregister, are defined.
"""

# The atexit module, as CPython 3.14's (a C module there, Modules/atexitmodule.c): this is its code in Python, made
# the builtin module atexit by src/runtime/modules.ts (so a script named atexit.py hides it from no one, logging
# included).  The CLI calls _run_exitfuncs at the end of a program, after its last line or its SystemExit.
#
# As CPython's: the callbacks are a list, the last registered first; _run_exitfuncs calls a copy of it, so a
# callback registered while they run is not called, and clears the list after the last one (_ncallbacks counts them
# all until then); a callback's exception is reported as sys.unraisablehook's default reports it, and the rest run.

_callbacks = []


def register(*args, **kwargs):
    """Register a function to be executed upon normal program termination

    func - function to be called at exit
    args - optional arguments to pass to func
    kwargs - optional keyword arguments to pass to func

    func is returned to facilitate usage as a decorator."""
    # (func by position only: a keyword named func is one of the callback's)
    if not args:
        raise TypeError("register() takes at least 1 argument (0 given)")
    func = args[0]
    if not callable(func):
        raise TypeError("the first argument must be callable")
    # (a list, not a tuple: unregister finds an entry again by its identity)
    _callbacks.insert(0, [func, args[1:], kwargs if kwargs else None])
    return func


def unregister(*args, **kwargs):
    """Unregister an exit function which was previously registered using
atexit.register

    func - function to be unregistered"""
    if kwargs:
        raise TypeError("atexit.unregister() takes no keyword arguments")
    if len(args) != 1:
        raise TypeError("atexit.unregister() takes exactly one argument (%d given)" % len(args))
    func = args[0]
    # (from the last entry to the first, each compared as PyObject_RichCompareBool(func, registered, Py_EQ): the
    # same object, else func == registered, from func's side; a match is found again by identity, as a comparison
    # may have changed the list)
    cbs = _callbacks
    i = len(cbs) - 1
    while i >= 0:
        entry = cbs[i]
        other = entry[0]
        if other is func or func == other:
            j = min(len(cbs) - 1, i)
            while j >= 0:
                if cbs[j] is entry:
                    del cbs[j]
                    i = j
                    break
                j -= 1
        if i >= len(cbs):
            i = len(cbs)
        i -= 1
    return None


def _run_exitfuncs(*args, **kwargs):
    """Run all registered exit functions.

If a callback raises an exception, it is logged with sys.unraisablehook."""
    if kwargs:
        raise TypeError("atexit._run_exitfuncs() takes no keyword arguments")
    if args:
        raise TypeError("atexit._run_exitfuncs() takes no arguments (%d given)" % len(args))
    for func, fargs, fkwargs in _callbacks[:]:
        try:
            if fkwargs is None:
                func(*fargs)
            else:
                func(*fargs, **fkwargs)
        except BaseException as e:
            _report(func, e)
    del _callbacks[:]
    return None


def _clear(*args, **kwargs):
    """Clear the list of previously registered exit functions."""
    if kwargs:
        raise TypeError("atexit._clear() takes no keyword arguments")
    if args:
        raise TypeError("atexit._clear() takes no arguments (%d given)" % len(args))
    del _callbacks[:]
    return None


def _ncallbacks(*args, **kwargs):
    """Return the number of registered exit functions."""
    if kwargs:
        raise TypeError("atexit._ncallbacks() takes no keyword arguments")
    if args:
        raise TypeError("atexit._ncallbacks() takes no arguments (%d given)" % len(args))
    return len(_callbacks)


def _report(func, exc):
    """A callback's exception, written to sys.stderr as CPython's default sys.unraisablehook writes it
    (write_unraisable_exc_file): "Exception ignored in atexit callback <repr>:" (no line at all when the repr
    raises), the traceback from the callback's frame inward as PyTraceBack_Print prints it (none for a builtin's
    error, as CPython's has no frame at exit), and "Type: message", the exception alone, without its chain.
    Nothing when sys.stderr is missing or None.  An error while writing or formatting it (the stream's write, or a
    str subclass's __str__ for the type's __module__ or __qualname__) ends the report there, and that error is
    reported as CPython reports its hook's failure: "Exception ignored in sys.unraisablehook: <built-in function
    unraisablehook>", its traceback and "Type: message" (nothing more when that fails too); the next callback runs.
    (Not CPython's: a sys.unraisablehook of the program's own is not called.)"""
    import sys
    try:
        try:
            msg = "Exception ignored in atexit callback %r" % (func,)
        except BaseException:
            msg = None
        file = getattr(sys, "stderr", None)
        if file is None:
            return
        if msg is not None:
            file.write(msg)
            file.write(":\n")
        frames = _frames(exc)
        if not frames:
            # (an exception with no Python frame, a builtin's: CPython gives it the running frame's, the one that
            # called _run_exitfuncs, if Python code did; at the program's end there is none)
            try:
                caller = sys._getframe(2)
            except (ValueError, RuntimeError, AttributeError):
                caller = None
            if caller is not None:
                import traceback
                frames = _limited(traceback.format_stack(caller, limit=1))
        if frames:
            file.write("Traceback (most recent call last):\n")
            for item in frames:
                file.write(item)
        # (the type as write_unraisable_exc_file writes it: its __module__ when that is a str other than "builtins"
        # and "__main__", compared as str, not with its own __eq__; "<unknown>" when it isn't a str or can't be read;
        # the module and the qualname each str()'d, as PyFile_WriteObject(..., Py_PRINT_RAW) does, so a str
        # subclass's own __str__ is called, and that result passed to write as it is)
        tp = type(exc)
        try:
            mod = tp.__module__
        except BaseException:
            mod = None
        if not isinstance(mod, str):
            file.write("<unknown>")
        elif not str.__eq__(mod, "builtins") and not str.__eq__(mod, "__main__"):
            file.write(str(mod))
            file.write(".")
        file.write(str(tp.__qualname__))
        file.write(": ")
        # (str(exc), once, as PyFile_WriteObject(exc, Py_PRINT_RAW): a SyntaxError's too, its str() and not
        # format_exception_only's lines; nothing before this has called it; its result passed to write as it is,
        # a str subclass too)
        try:
            text = str(exc)
        except BaseException:
            text = "<exception str() failed>"
        file.write(text)
        file.write("\n")
        file.flush()
    except BaseException as err:
        _hook_failed(err)


def _hook_failed(err):
    """The default sys.unraisablehook's own failure, as CPython's _PyErr_WriteUnraisableMsg falls back on it: the
    hook's error written by write_unraisable_exc_file to sys.stderr (looked up again) under "Exception ignored in
    sys.unraisablehook: " and the hook's repr; its traceback from the failing Python code inward (this module's
    frames, which stand for CPython's C hook, left out); "Type: message".  An error in this is cleared, as CPython's."""
    import sys
    try:
        file = getattr(sys, "stderr", None)
        if file is None:
            return
        file.write("Exception ignored in sys.unraisablehook")
        file.write(": ")
        file.write("<built-in function unraisablehook>")
        file.write("\n")
        frames = _frames(err, hook=True)
        if frames:
            file.write("Traceback (most recent call last):\n")
            for item in frames:
                file.write(item)
        tp = type(err)
        try:
            mod = tp.__module__
        except BaseException:
            mod = None
        if not isinstance(mod, str):
            file.write("<unknown>")
        elif not str.__eq__(mod, "builtins") and not str.__eq__(mod, "__main__"):
            file.write(str(mod))
            file.write(".")
        file.write(str(tp.__qualname__))
        file.write(": ")
        try:
            text = str(err)
        except BaseException:
            text = "<exception str() failed>"
        file.write(text)
        file.write("\n")
        file.flush()
    except BaseException:
        pass


def _frames(exc, hook=False):
    """The traceback entries of a callback's exception as PyTraceBack_Print writes them: its frames from the
    callback inward (this module's _run_exitfuncs, which stands for CPython's C caller, left out), each
    '  File "name", line N, in func' and its line; the last sys.tracebacklimit of them (1000 when it isn't an int;
    none when it is 0 or less), and a line repeated more than 3 times in a row as "[Previous line repeated N more
    times]".  The exception itself is not formatted here (no str() of it: _report's is the one call, as CPython's).
    hook: the error of the report itself (_hook_failed's), its frames from the failing Python code inward, all of
    this module's (which stand for CPython's C hook) left out."""
    import sys
    try:
        frames = sys._sagebrush_tb_entries(exc)
    except NotImplementedError as e:
        # (the frames can't be told here: said, rather than a traceback that isn't CPython's)
        return ["  (Sagebrush: this exception's frames are unknown: %s)\n" % (e,)]
    if frames and frames[0].startswith('  File "%s", line ' % (__file__,)) and ", in _run_exitfuncs\n" in frames[0]:
        frames = frames[1:]
    while hook and frames and frames[0].startswith('  File "%s", line ' % (__file__,)):
        frames = frames[1:]
    return _limited(frames)


def _limited(frames):
    """(PyTraceBack_Print's limit and repeats, on traceback entries)"""
    import sys
    limit = getattr(sys, "tracebacklimit", None)
    if isinstance(limit, int):
        if limit <= 0:
            return []
    else:
        limit = 1000
    frames = frames[-limit:]
    out = []
    last = None
    count = 0
    for item in frames:
        if item != last:
            if count > 3:
                n = count - 3
                out.append("  [Previous line repeated %d more time%s]\n" % (n, "s" if n > 1 else ""))
            last = item
            count = 0
        count += 1
        if count <= 3:
            out.append(item)
    if count > 3:
        n = count - 3
        out.append("  [Previous line repeated %d more time%s]\n" % (n, "s" if n > 1 else ""))
    return out
