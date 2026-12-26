"""IPython's magics in Sagebrush's notebooks, kernel and console: the
supported ones, and an error for every other.  src/magic-syntax.ts turns
`%name args` into __pyjs_magic__("name", "args"), and puts the code that
%time, %timeit, %%time and %%timeit run into the cell itself, calling API
below.

Line magics:
    %matplotlib [inline]      figures are shown inline already
    %config InlineBackend.figure_format = 'svg'   (or 'png', or figure_formats = {'png', 'svg'}): how figures
                              are shown (sagebrush.figures; the default is "auto")
    %config Sagebrush.compile_loops = True   (or False; without a value it is shown): whether functions with loops
                              over arrays and numbers are compiled without @njit
    %load_ext autoreload, %reload_ext autoreload, %unload_ext autoreload
    %autoreload [0|1|2|off|explicit|all|now], %aimport [mod, -mod]
    %time STATEMENT           the wall time (Sagebrush cannot measure CPU time)
    %timeit [-n N -r R -p P -q -o] STATEMENT
Cell magics: %%time (nothing after it on its line), %%timeit [options] [setup].
Shell commands (!cmd, %system, ...) are errors: Sagebrush runs in the
browser and has no shell or package installer.  pip install (%pip, !pip or
`pip install` at a statement's start) installs nothing: read as pip reads its
line, it says which requirements Sagebrush already has.

%autoreload reloads the changed modules of your files before each cell, as
importlib.reload does.  A class keeps its identity: the class first loaded
gets the new version's attributes, so existing instances, and every name
bound to it, follow the new code (as IPython's does).  Unlike IPython,
Sagebrush cannot change a function's code in place; it rebinds the names in
your notebook and in your other modules that referred to the old function,
but an old function kept elsewhere (in a list, a closure, a default
argument) keeps its old code, and a class whose code may use the __class__
cell (found in the parsed source: super() without arguments, any use of
super other than super(Name, obj), or the name __class__) is not updated:
autoreload says so."""
import math
import sys
import time

__all__ = ["UsageError", "run_line_magic", "run_cell_magic", "get_ipython"]


# Sagebrush's library (this file's directory): never reloaded
_LIB = __file__.rsplit("/", 1)[0] + "/"


class UsageError(Exception):
    """A magic used wrongly, or one Sagebrush does not have (IPython's UsageError)."""


def _user_ns():
    import __main__
    return __main__.__dict__


# ---------------------------------------------------------------- times, as IPython prints them

def _format_time(seconds, precision=3):
    if seconds >= 60.0:
        parts = []
        left = seconds
        for suffix, length in (("d", 86400), ("h", 3600), ("min", 60), ("s", 1)):
            value = int(left / length)
            if value > 0:
                left = left % length
                parts.append("%d%s" % (value, suffix))
            if left < 1:
                break
        return " ".join(parts)
    units = ["s", "ms", "µs", "ns"]
    order = min(-int(math.floor(math.log10(seconds)) // 3), 3) if seconds > 0.0 else 3
    return "%.*g %s" % (precision, seconds * (1, 1e3, 1e6, 1e9)[order], units[order])


class _Timer:
    """`with` this: the wall time of the block, printed as it ends (also when it raises)."""

    def __enter__(self):
        self.t0 = time.perf_counter()
        return self

    def __exit__(self, *exc):
        print("Wall time: %s" % _format_time(time.perf_counter() - self.t0))
        return False


_kept = [None]


def _keep(value):
    """%time EXPR and %%time: the value, shown after the time (kept()).
    Kept inside the timed block, so the expression stays in its own scope."""
    _kept[0] = value


def _take_kept():
    v = _kept[0]
    _kept[0] = None
    return v


class TimeitResult:
    """%timeit -o's result: loops, repeat, best, worst, all_runs, timings, average, stdev."""

    def __init__(self, loops, repeat, best, worst, all_runs, precision):
        self.loops = loops
        self.repeat = repeat
        self.best = best
        self.worst = worst
        self.all_runs = all_runs
        self.timings = [t / loops for t in all_runs]
        self._precision = precision
        self.average = math.fsum(self.timings) / len(self.timings)
        self.stdev = math.sqrt(math.fsum([(t - self.average) ** 2 for t in self.timings]) / len(self.timings))

    def __str__(self):
        p = self._precision
        runs = "%d run%s" % (self.repeat, "" if self.repeat == 1 else "s")
        loops = "{:,} loop{}".format(self.loops, "" if self.loops == 1 else "s")
        return "%s ± %s per loop (mean ± std. dev. of %s, %s each)" % (
            _format_time(self.average, p), _format_time(self.stdev, p), runs, loops)

    def __repr__(self):
        return "<TimeitResult : " + str(self) + ">"


def _timeit_options(line):
    """(number, repeat, precision, quiet, ret, rest) from %timeit's line
    (src/magic-syntax.ts splitTimeit splits it the same way)."""
    number, repeat, precision, quiet, ret = 0, 7, 3, False, False
    words = line.split(" ")
    i = 0
    while i < len(words):
        w = words[i]
        if w == "":
            i += 1
            continue
        if not (len(w) > 1 and w[0] == "-" and w[1].isalpha()):
            break
        flag, val = w[:2], w[2:]
        if flag in ("-n", "-r", "-p"):
            if val == "":
                i += 1
                if i >= len(words):
                    raise UsageError("%%timeit: option %s needs a value" % flag)
                val = words[i]
            try:
                v = int(val)
            except ValueError:
                raise UsageError("%%timeit: option %s needs an integer, not %r" % (flag, val)) from None
            if v < 1:
                raise UsageError("%%timeit: option %s must be at least 1" % flag)
            if flag == "-n":
                number = v
            elif flag == "-r":
                repeat = v
            else:
                precision = v
        elif w == "-q":
            quiet = True
        elif w == "-o":
            ret = True
        else:
            raise UsageError("%%timeit: option %s is not supported in Sagebrush (it has -n, -r, -p, -q and -o)" % w)
        i += 1
    return number, repeat, precision, quiet, ret, " ".join(words[i:])


def _timeit_run(opts, inner, top=False):
    """%timeit: inner(iterable, clock) runs the statement once per item and
    returns the time taken; as IPython, -n's default is the smallest power of
    10 taking at least 0.2 s.  top: inner was bound in the cell's namespace,
    under a fresh name (src/magic-syntax.ts): the binding is removed if it is
    still inner."""
    try:
        number, repeat, precision, quiet, ret, rest = _timeit_options(opts)
        if rest:
            raise UsageError("%%timeit: unexpected %r among its options" % rest)
        return _measure(inner, number, repeat, precision, quiet, ret)
    finally:
        if top:
            g = inner.__globals__
            if g.get(inner.__name__) is inner:
                del g[inner.__name__]


def _measure(inner, number, repeat, precision, quiet, ret):
    timer = time.perf_counter
    if number == 0:
        for k in range(10):
            number = 10 ** k
            if inner(range(number), timer) >= 0.2:
                break
    runs = [inner(range(number), timer) for _ in range(repeat)]
    best, worst = min(runs) / number, max(runs) / number
    result = TimeitResult(number, repeat, best, worst, runs, precision)
    if not quiet:
        if worst > 4 * best and best > 0 and worst > 1e-6:
            print("The slowest run took %0.2f times longer than the fastest. This could mean that an "
                  "intermediate result is being cached." % (worst / best))
        print(result)
    return result if ret else None


class API:
    """What the expanded %time and %timeit code calls (__pyjs_magic_api__)."""
    timer = _Timer
    keep = staticmethod(_keep)
    kept = staticmethod(_take_kept)
    timeit_run = staticmethod(_timeit_run)


# %time and %timeit by name (get_ipython().run_line_magic("time", ...), or a
# magic whose code does not parse: the error is the compiler's), in the
# notebook's namespace

def _compile_either(code, name):
    """(code object, whether it is an expression)"""
    # (a last line of only spaces, an unexpected indent in eval mode, is dropped; no newline is added, which would end a
    # line continued by the last backslash)
    head, sep, last = code.rpartition("\n")
    expr = head + sep if sep and not last.strip(" \t\f") and head[-1:] != "\\" else code
    try:
        return compile(expr, name, "eval"), True
    except SyntaxError:
        return compile(code, name, "exec"), False


def _time(line, body=None):
    if body is not None and line.strip():
        raise UsageError("Can't use statement directly after '%%time'!")
    code = line if body is None else body
    if not code.strip():
        raise UsageError("%time needs a statement to time" if body is None else "%%time needs a cell body")
    if body is not None or "\n" not in code:
        # (a %time line of more than one line is wrong in itself, never incomplete: IPython's SyntaxError)
        __pyjs_check_incomplete__(code, "<timed eval>" if body is None else "<cell>")
    obj, is_expr = _compile_either(code, "<timed eval>" if body is None else "<cell>")
    ns = _user_ns()
    with _Timer():
        out = eval(obj, ns) if is_expr else exec(obj, ns)
    return out


def _timeit(line, body=None):
    number, repeat, precision, quiet, ret, rest = _timeit_options(line)
    setup, stmt = ("pass", rest) if body is None else (rest or "pass", body)
    if not stmt.strip():
        raise UsageError("%timeit needs a statement to time" if body is None else "%%timeit needs a cell body")
    if body is not None or "\n" not in stmt:
        __pyjs_check_incomplete__(stmt, "<magic-timeit>")
    # (each on its own first, as IPython compiles them: return, yield, break or continue there is a SyntaxError, not
    # the timing function's)
    compile(setup, "<magic-timeit>", "exec")
    compile(stmt, "<magic-timeit>", "exec")
    lines = ["def _pyjs_timeit(_pyjs_it, _pyjs_clock):"]
    lines += ["    " + l for l in setup.split("\n")]
    lines += ["    _pyjs_t0 = _pyjs_clock()", "    for _pyjs_i in _pyjs_it:"]
    lines += ["        " + l for l in stmt.strip("\n").split("\n")]
    lines += ["        pass", "    return _pyjs_clock() - _pyjs_t0"]
    local = {}
    exec(compile("\n".join(lines) + "\n", "<magic-timeit>", "exec"), _user_ns(), local)
    return _measure(local["_pyjs_timeit"], number, repeat, precision, quiet, ret)


# ---------------------------------------------------------------- autoreload

def _class_report(src):
    """{name: whether autoreload may update it} for the module's top-level
    classes, from its parsed source (src/magic-syntax.ts classCellReport): a
    class whose code may use the __class__ cell (super() without arguments,
    __class__) may not.  None if the source does not parse."""
    import json
    return json.loads(__pyjs_class_cells__(src))


def _refusal(mod, k, after, report):
    """None if the new class `after` (bound to k in mod) may replace the old
    one's methods: it is the one top-level class statement named k, which
    does not use the __class__ cell.  Else why not."""
    if report is None:
        return "its source does not parse here"
    if not (after.__name__ == k and getattr(after, "__qualname__", None) == k
            and getattr(after, "__module__", None) == mod.__name__ and k in report):
        return ("class %s cannot be tied to a class statement of %s (its name, qualified name or module differ), "
                "so Sagebrush does not move its methods" % (k, mod.__name__))
    if not report[k]:
        return ("class %s uses super() without arguments (or __class__), which Sagebrush cannot move to the "
                "existing class" % k)
    return None


class _Autoreload:
    def __init__(self):
        self.mode = 0          # 0 off, 1 only %aimport'ed modules, 2 all but the excluded
        self.mtimes = {}       # module name -> mtime when last loaded or seen
        self.aimported = set()
        self.skipped = set()

    @staticmethod
    def user_modules():
        """sys.modules' modules loaded from the user's files (not Sagebrush's library)"""
        out = []
        for name, m in list(sys.modules.items()):
            f = getattr(m, "__file__", None)
            if name == "__main__" or not isinstance(f, str) or not f.endswith(".py") or f.startswith(_LIB):
                continue
            out.append((name, m, f))
        return out

    @staticmethod
    def mtime(path):
        import os
        try:
            return os.stat(path).st_mtime
        except OSError:
            return None

    def record(self):
        for name, m, f in self.user_modules():
            if name not in self.mtimes:
                self.mtimes[name] = self.mtime(f)

    def check(self, force=False):
        if self.mode == 0 and not force:
            return
        for name, m, f in self.user_modules():
            if self.mode == 1 and not force and name not in self.aimported:
                continue
            if name in self.skipped:
                continue
            t = self.mtime(f)
            old = self.mtimes.get(name)
            if old is None:
                self.mtimes[name] = t
                continue
            if t is None or t <= old:
                continue
            self.mtimes[name] = t
            try:
                notes = _reload(m, f)
            except BaseException:
                import traceback
                print("[autoreload of %s failed: %s]" % (name, traceback.format_exc()), file=sys.stderr)
                continue
            for n in notes:
                print("[autoreload of %s: %s]" % (name, n), file=sys.stderr)


def _reload(mod, path):
    """Run the module's file in its cleared namespace, restoring the old
    bindings if execution fails, then keep its classes (updated) and rebind
    names bound to its old functions.  Returns notes on what could not be
    updated."""
    # (read as an import reads it, in the codec its coding declaration names; a byte order mark, which a str source may
    # not have, taken off)
    from _pyjs_ast import source
    with open(path, "rb") as fh:
        src = source(fh.read(), path).removeprefix("\ufeff")
    code = compile(src, path, "exec")
    ns = mod.__dict__
    old = dict(ns)
    notes = []
    functions = {}
    report = _class_report(src)
    # Keep the import machinery's bindings, including a package's path.
    ns.clear()
    ns.update((k, old[k]) for k in _IMPORT_ATTRS if k in old)
    # (as a fresh module's: None until the source's docstring sets it)
    ns["__doc__"] = None
    try:
        exec(code, ns)
    except BaseException:
        # As IPython's superreload, restore prior bindings over the attempted ones.
        ns.update(old)
        raise
    for k, before in old.items():
        after = mod.__dict__.get(k, before)
        if after is before:
            continue
        if isinstance(before, type) and isinstance(after, type) and getattr(after, "__module__", None) == mod.__name__:
            why = _refusal(mod, k, after, report)
            if why:
                notes.append("%s: its existing instances keep the old methods, and %s.%s is the new class"
                             % (why, mod.__name__, k))
                functions[id(before)] = (before, after)
                continue
            _update_class(before, after)
            # (the class first loaded stays the module's: its instances and names follow)
            mod.__dict__[k] = before
            functions[id(after)] = (after, before)
        elif callable(before) and not isinstance(before, type):
            functions[id(before)] = (before, after)
    if functions:
        # names bound to the old objects, in the notebook and in the user's modules
        spaces = [_user_ns()] + [m.__dict__ for _, m, _ in _Autoreload.user_modules() if m is not mod]
        for d in spaces:
            for k, v in list(d.items()):
                hit = functions.get(id(v))
                if hit is not None and hit[0] is v:
                    d[k] = hit[1]
    return notes


_IMPORT_ATTRS = ("__name__", "__file__", "__package__", "__path__", "__spec__",
                 "__loader__", "__cached__", "__builtins__")


_SKIP_CLASS_ATTRS = {"__dict__", "__weakref__", "__module__", "__qualname__"}


def _update_class(old, new):
    """Give the old class the new one's attributes (IPython's update_class)."""
    for k in list(old.__dict__):
        if k not in _SKIP_CLASS_ATTRS and k not in new.__dict__:
            try:
                delattr(old, k)
            except (AttributeError, TypeError):
                pass
    for k, v in list(new.__dict__.items()):
        if k in _SKIP_CLASS_ATTRS:
            continue
        try:
            setattr(old, k, v)
        except (AttributeError, TypeError):
            pass


_autoreload = None

# (callables run before each cell or command, after autoreload's check: Sage's
# attach() registers its reload of changed attached files)
pre_run_hooks = []


def _need_autoreload(magic):
    if _autoreload is None:
        raise UsageError("Line magic function `%%%s` not found (load it first: %%load_ext autoreload)." % magic)
    return _autoreload


def _autoreload_magic(line):
    ar = _need_autoreload("autoreload")
    arg = line.strip()
    modes = {"": 2, "0": 0, "off": 0, "1": 1, "explicit": 1, "2": 2, "all": 2}
    if arg == "now":
        ar.check(force=True)
    elif arg in modes:
        ar.mode = modes[arg]
        ar.record()
    elif arg in ("3", "complete"):
        raise UsageError("%autoreload 3 (complete) is not supported in Sagebrush: use %autoreload 2")
    else:
        raise UsageError("%%autoreload: %r is not supported in Sagebrush (it has 0, 1, 2, off, explicit, all and now)"
                         % arg)


def _aimport(line):
    ar = _need_autoreload("aimport")
    names = [n.strip() for n in line.replace(",", " ").split() if n.strip()]
    if not names:
        print("Modules to reload:\n%s\n\nModules to skip:\n%s"
              % (" ".join(sorted(ar.aimported)) if ar.mode != 2 else "all-except-skipped",
                 " ".join(sorted(ar.skipped))))
        return
    ns = _user_ns()
    for n in names:
        if n.startswith("-"):
            ar.skipped.add(n[1:])
            ar.aimported.discard(n[1:])
        else:
            ar.skipped.discard(n)
            ar.aimported.add(n)
            top = __import__(n)
            ns[n.split(".")[0]] = top
    ar.record()


def _load_ext(line, reload=False):
    global _autoreload
    name = line.strip()
    if name != "autoreload":
        raise UsageError("%%%s %s: Sagebrush has only the autoreload extension"
                         % ("reload_ext" if reload else "load_ext", name or "(no name)"))
    if _autoreload is None:
        _autoreload = _Autoreload()
        _autoreload.record()
    elif not reload:
        print("The autoreload extension is already loaded. To reload it, use:\n  %reload_ext autoreload")


def _unload_ext(line):
    global _autoreload
    if line.strip() != "autoreload":
        raise UsageError("%%unload_ext %s: Sagebrush has only the autoreload extension" % line.strip())
    _autoreload = None


def _matplotlib(line):
    gui = line.strip()
    if gui not in ("", "inline"):
        raise UsageError("%%matplotlib %s is not supported in Sagebrush: figures are shown inline (%%matplotlib inline)"
                         % gui)



# (%config: Jupyter's InlineBackend.figure_format(s), as the way figures are shown, lib/_graphics.py figures: 'svg'
# is "svg", 'png' or 'retina' (or 'png2x') is "png", a PNG always being drawn at twice the size, and both are "both".
# As IPython's: the value is evaluated in the notebook's namespace, and a format it can't show or another
# configurable isn't an error, only said)
_FORMAT_NAMES = {"png": "png", "svg": "svg", "retina": "png", "png2x": "png"}


def _config(line):
    import re
    import _graphics
    m = re.match(r"\s*Sagebrush\.compile_loops\s*(?:=\s*(.+?)\s*)?$", line, re.S)
    if m is not None:
        import _njit
        if m.group(1) is None:
            print(_njit.unmarked())
            return
        v = eval(m.group(1), _user_ns())
        if v is not True and v is not False:
            raise UsageError("%%config Sagebrush.compile_loops: give True or False, not %r" % (v,))
        _njit.unmarked(v)
        return
    m = re.match(r"\s*InlineBackend\.(figure_formats?)\s*=\s*(.+?)\s*$", line, re.S)
    if m is None:
        print("Sagebrush's %%config sets InlineBackend.figure_formats (or InlineBackend.figure_format), how "
              "figures are shown, and Sagebrush.compile_loops only; %s is not used." % (line.strip() or "(nothing)"), file=sys.stderr)
        return
    v = eval(m.group(2), _user_ns())
    names = [v] if isinstance(v, str) else list(v) if isinstance(v, (list, tuple, set, frozenset)) else None
    if not names or not all(isinstance(n, str) for n in names):
        raise UsageError("%%config InlineBackend.%s: give 'png', 'retina' or 'svg' (or a set of them), not %r"
                         % (m.group(1), v))
    bad = [n for n in names if n.lower() not in _FORMAT_NAMES]
    if bad:
        print("Sagebrush shows figures as 'png', 'retina' or 'svg', not %s: how they are shown is unchanged."
              % ", ".join(repr(n) for n in bad), file=sys.stderr)
        return
    kinds = {_FORMAT_NAMES[n.lower()] for n in names}
    _graphics.figures("both" if len(kinds) == 2 else kinds.pop())


def _no_shell(line):
    raise UsageError("shell commands are not available in Sagebrush: Python runs in the browser, with no shell")


def _no_install(line):
    raise UsageError("packages cannot be installed in Sagebrush: Python runs in the browser, compiled to JavaScript, "
                     "with the modules it comes with")


# (pip install, as %pip, !pip or IPython's automagic `pip install`: pip's own options and requirement syntax, PEP 508
# and 440, so that Sagebrush answers only what pip would; nothing is installed.  A distribution's name, normalized
# as PEP 503's (lowercase, runs of - _ . as -) -> the module it is imported as, where they differ)
_IMPORT_NAMES = {"scikit-learn": "sklearn", "scikit-image": "skimage", "pillow": "PIL", "pyyaml": "yaml",
                 "beautifulsoup4": "bs4", "python-dateutil": "dateutil", "opencv-python": "cv2", "ipython": "IPython",
                 "attrs": "attr", "pyzmq": "zmq"}

# (pip install's options, pip 26.3's parser: the ones that take a value, then the flags; aliases share a group)
_PIP_VALUE = ("abi all-releases build-constraint cache-dir cert client-cert exists-action extra-index-url group "
              "implementation keyring-provider log|log-file|local-log no-binary only-binary only-final platform prefix "
              "progress-bar proxy python python-version refresh-package report requirements-from-script "
              "resume-retries retries root root-user-action src|source|source-dir|source-directory "
              "timeout|default-timeout trusted-host upgrade-strategy uploaded-prior-to use-deprecated use-feature "
              "C:config-settings c:constraint e:editable f:find-links i:index-url|pypi-url r:requirement t:target")
_PIP_FLAG = ("break-system-packages check-build-dependencies compile debug disable-pip-version-check dry-run "
             "force-reinstall ignore-requires-python isolated no-build-isolation no-cache-dir no-clean no-color "
             "no-compile no-deps|no-dependencies no-index no-input no-proxy-env no-python-version-warning "
             "no-require-hashes no-user no-warn-conflicts no-warn-script-location only-deps|only-dependencies pre "
             "prefer-binary require-hashes require-virtualenv|require-venv use-pep517 user I:ignore-installed "
             "U:upgrade h:help q:quiet v:verbose")
# (installing from a file, a folder or elsewhere, constrained by a file, or reinstalling: what Sagebrush can't answer
# for its own modules)
_PIP_REFUSED = {"requirement", "constraint", "editable", "group", "requirements-from-script", "target", "force-reinstall",
                "ignore-installed", "only-deps", "python"}


def _pip_table():
    longs, shorts = {}, {}
    for spec, takes in ((_PIP_VALUE, True), (_PIP_FLAG, False)):
        for item in spec.split():
            short, _, names = item.rpartition(":")
            names = names.split("|")
            for n in names:
                longs[n] = (takes, names[0])
            if short:
                shorts[short] = (takes, names[0])
    return longs, shorts


class _PipError(Exception):
    """pip's own error for a line: said as pip says it, and the cell goes on (pip's exit status is not an error in
    IPython)."""


def _sh_words(line, magic=True):
    """A pip line's words as the shell gives them to pip: POSIX quoting (quotes, backslashes), a # at a word's start
    begins a comment.  The line is first expanded as IPython expands it: once for !pip (system's var_expand), twice
    for %pip (run_line_magic's var_expand, then the magic's own call to system).  What would be evaluated is refused
    rather than read unexpanded: IPython's {expression} and $name anywhere in the line, the comment included, and the
    shell's $ and `command` before the comment."""
    import re
    import string

    def refuse():
        raise NotImplementedError("pip in Sagebrush: $name, {expression} and `command` in a pip line are not "
                                  "expanded, as IPython and the shell would: %s" % line.strip())

    def var_expand(text):
        # (IPython 9's var_expand with its DollarFormatter: str.format's parser read lazily, as FullEvalFormatter's
        # vformat reads it, each {field} and each $name / $a.b outside single quotes evaluated as it is reached;
        # $$name is a literal $name, {{ and }} literal braces.  A field reached before a malformed part is still
        # evaluated (vformat raises only there, and var_expand then keeps the line as it was), so any field reached
        # is refused; a line whose parse fails before any field is kept as it is)
        out = []
        try:
            for literal, field, _spec, _conv in string.Formatter().parse(text):
                txt, cont = "", 0
                for m in re.finditer(r"(.*?)\$(\$?[\w\.]+)(?=([^']*'[^']*')*[^']*$)", literal):
                    if not m.group(2).startswith("$"):
                        refuse()
                    txt += m.group(1) + m.group(2)
                    cont = m.end()
                if field is not None:
                    refuse()
                out.append(txt + literal[cont:])
        except ValueError:
            return text
        return "".join(out)

    text = var_expand(line)
    if magic:
        text = var_expand(text)
    try:
        words, end = _sh_split(text)
    except (_PipError, UsageError):
        if re.search(r"[$`]", text):
            refuse()
        raise
    if re.search(r"[$`]", text[:end]):
        refuse()
    return words


def _sh_split(line):
    """_sh_words's reading -> (the words, where the comment begins or the line's length)."""
    words, word, inword, i, n = [], [], False, 0, len(line)
    while i < n:
        c = line[i]
        if c in " \t\r\n":
            if inword:
                words.append("".join(word))
                word, inword = [], False
        elif c == "#" and not inword:
            break
        elif c == "'":
            j = line.find("'", i + 1)
            if j < 0:
                raise _PipError("Syntax error: Unterminated quoted string")
            word.append(line[i + 1:j])
            inword, i = True, j
        elif c == '"':
            i += 1
            while i < n and line[i] != '"':
                if line[i] == "\\" and i + 1 < n and line[i + 1] in '$`"\\\n':
                    i += 1
                word.append(line[i])
                i += 1
            if i >= n:
                raise _PipError("Syntax error: Unterminated quoted string")
            inword = True
        elif c == "\\":
            # (a backslash quotes the next character; one at the end stays itself)
            if i + 1 == n:
                word.append(c)
                inword = True
            elif line[i + 1] != "\n":
                word.append(line[i + 1])
                inword = True
            i += 1
        elif c in ";&|<>()":
            raise UsageError("shell commands are not available in Sagebrush: a pip line is pip's words only, not %r "
                             "and what follows it" % c)
        else:
            word.append(c)
            inword = True
        i += 1
    if inword:
        words.append("".join(word))
    return words, min(i, n)


_PIP_CHOICES = {"upgrade-strategy": "only-if-needed eager", "progress-bar": "auto on off raw",
                "root-user-action": "warn ignore", "keyring-provider": "auto disabled import subprocess",
                "exists-action": "s i w b a", "use-deprecated": "legacy-resolver legacy-certs",
                "use-feature": "fast-deps inprocess-build-deps venv-isolation truststore no-binary-enable-wheel-cache "
                               "build-constraint"}


def _pip_value(name, opt, value):
    """An option's value checked as pip checks it (its choices, numbers and formats)."""
    import re
    if name in _PIP_CHOICES:
        choices = _PIP_CHOICES[name].split()
        if value not in choices:
            raise _PipError("option %s: invalid choice: %r (choose from %s)"
                            % (opt, value, ", ".join(repr(c) for c in choices)))
    elif name in ("retries", "resume-retries"):
        # (optparse's integers: 0x, 0b and a leading 0 give the base)
        v = value.lower()
        base = 16 if v[:2] == "0x" else 2 if v[:2] == "0b" else 8 if v[:1] == "0" and v != "0" else 10
        try:
            int(value[{16: 2, 2: 2, 8: 1}.get(base, 0):] if base != 10 else value, base)
        except ValueError:
            raise _PipError("option %s: invalid integer value: %r" % (opt, value)) from None
    elif name == "timeout":
        try:
            float(value)
        except ValueError:
            raise _PipError("option %s: invalid floating-point value: %r" % (opt, value)) from None
    elif name == "config-settings":
        if "=" not in value:
            raise _PipError("Arguments to %s must be of the form KEY=VAL" % opt)
    elif name == "python-version" and value:
        parts = value.split(".")
        if len(parts) > 3:
            raise _PipError("--python-version error: invalid --python-version value: %r: at most three version "
                            "parts are allowed" % value)
        if not all(re.fullmatch(r"\s*[-+]?[0-9]+(?:_[0-9]+)*\s*", p) for p in
                   (parts if len(parts) > 1 or len(value) < 2 else [value[0], value[1:]])):
            raise _PipError("--python-version error: invalid --python-version value: %r: each version part must "
                            "be an integer" % value)
    elif name in ("no-binary", "only-binary", "all-releases", "only-final", "refresh-package") \
            and value.startswith("-"):
        raise _PipError("ERROR: %s option requires 1 argument." % {
            "no-binary": "--no-binary / --only-binary", "only-binary": "--no-binary / --only-binary",
            "all-releases": "--all-releases / --only-final", "only-final": "--all-releases / --only-final",
            "refresh-package": "--refresh-package"}[name])
    elif name == "uploaded-prior-to" and not re.fullmatch(r"P[0-9]+D", value):
        import datetime
        try:
            datetime.datetime.fromisoformat(value)
        except ValueError as e:
            raise _PipError("--uploaded-prior-to error: invalid value: %r: %s. Expected an ISO 8601 datetime string "
                            "(e.g., '2023-01-01' or '2023-01-01T00:00:00Z') or a duration in days (e.g., 'P3D')"
                            % (value, e)) from None


def _pip_args(words):
    """pip install's arguments -> its requirements, as pip's option parser (optparse) reads them: an option that
    takes a value takes it (attached, after = or the next word), short flags combine, a long option may be
    abbreviated while it is unambiguous, and -- ends the options."""
    longs, shorts = _pip_table()
    reqs, i = [], 0

    def use(name, given):
        if name in _PIP_REFUSED:
            raise UsageError("pip install %s: Sagebrush installs nothing; it can only say which of its own modules "
                             "a name is" % given)
        if name == "help":
            raise NotImplementedError("pip install %s: pip's help is not available in Sagebrush" % given)

    while i < len(words):
        w = words[i]
        i += 1
        if w == "--":
            reqs.extend(words[i:])
            break
        if w.startswith("--"):
            opt, eq, value = w[2:].partition("=")
            if opt in longs:
                hits = [opt]
            else:
                hits = sorted(k for k in longs if k.startswith(opt))
            if not hits:
                raise _PipError("no such option: --%s" % opt)
            if len(hits) > 1:
                raise _PipError("ambiguous option: --%s (%s?)" % (opt, ", ".join("--" + h for h in hits)))
            takes, name = longs[hits[0]]
            use(name, w if not eq else "--" + opt)
            if takes and not eq:
                if i >= len(words):
                    raise _PipError("--%s option requires 1 argument" % hits[0])
                value = words[i]
                i += 1
            elif eq and not takes:
                raise _PipError("--%s option does not take a value" % hits[0])
            if takes:
                _pip_value(name, "--" + hits[0], value)
        elif w.startswith("-") and w != "-":
            for k in range(1, len(w)):
                if w[k] not in shorts:
                    raise _PipError("no such option: -%s" % w[k])
                takes, name = shorts[w[k]]
                use(name, w)
                if takes:
                    if k + 1 == len(w):
                        if i >= len(words):
                            raise _PipError("-%s option requires 1 argument" % w[k])
                        i += 1
                    _pip_value(name, "-" + w[k], w[k + 1:] or words[i - 1])
                    break
        else:
            reqs.append(w)
    return reqs


# (PEP 440's version, its canonical regular expression)
_VERSION = (r"v?(?:(?P<epoch>[0-9]+)!)?(?P<release>[0-9]+(?:\.[0-9]+)*)"
            r"(?:[-_.]?(?P<pre_l>alpha|a|beta|b|preview|pre|c|rc)[-_.]?(?P<pre_n>[0-9]+)?)?"
            r"(?P<post>-(?P<post_n1>[0-9]+)|[-_.]?(?:post|rev|r)[-_.]?(?P<post_n2>[0-9]+)?)?"
            r"(?P<dev>[-_.]?dev[-_.]?(?P<dev_n>[0-9]+)?)?")
_LOCAL = r"(?:\+(?P<local>[a-z0-9]+(?:[-_.][a-z0-9]+)*))?"


def _strip0(release):
    rel = list(release)
    while len(rel) > 1 and rel[-1] == 0:
        rel.pop()
    return tuple(rel)


class _Version:
    """A PEP 440 version, ordered as PEP 440 orders them (packaging's ordering)."""

    def __str__(self):
        """As packaging writes it (its normal form)."""
        out = ("%d!" % self.epoch if self.epoch else "") + ".".join(map(str, self.release))
        if self.pre is not None:
            out += ("a", "b", "rc")[self.pre[0]] + str(self.pre[1])
        if self.post is not None:
            out += ".post%d" % self.post
        if self.dev is not None:
            out += ".dev%d" % self.dev
        if self.local is not None:
            out += "+" + ".".join(str(p[1]) if p[0] else p[2] for p in self.local)
        return out

    def __init__(self, s):
        import re
        m = re.fullmatch(r"\s*" + _VERSION + _LOCAL + r"\s*", s, re.I)
        if m is None:
            raise ValueError(s)
        self.epoch = int(m.group("epoch") or 0)
        self.release = tuple(int(x) for x in m.group("release").split("."))
        letter = m.group("pre_l")
        self.pre = None if letter is None else ({"alpha": 0, "a": 0, "beta": 1, "b": 1}.get(letter.lower(), 2),
                                                int(m.group("pre_n") or 0))
        self.post = None if m.group("post") is None else int(m.group("post_n1") or m.group("post_n2") or 0)
        self.dev = None if m.group("dev") is None else int(m.group("dev_n") or 0)
        local = m.group("local")
        self.local = None if local is None else tuple(
            (1, int(p), "") if p.isdigit() else (0, 0, p.lower()) for p in re.split(r"[-_.]", local))

    def key(self, local=True, **fields):
        """The ordering key, of this version or of it with some of its parts replaced (pre, post, dev)."""
        pre, post, dev = (fields.get(k, getattr(self, k)) for k in ("pre", "post", "dev"))
        pre = (-1, 0, 0) if pre is None and post is None and dev is not None else \
            (1, 0, 0) if pre is None else (0,) + pre
        return (self.epoch, _strip0(self.release), pre, (0, 0) if post is None else (1, post),
                (1, 0) if dev is None else (0, dev), (self.local or ()) if local and not fields else ())


def _prefix_match(v, epoch, release):
    """v == epoch!release.*: v's epoch and release (padded with zeros) begin with these."""
    rel = v.release + (0,) * max(0, len(release) - len(v.release))
    return v.epoch == epoch and rel[:len(release)] == release


def _satisfies(v, op, text):
    """Whether version v satisfies the specifier `op text` (PEP 440; an installed pre-release counts, as pip's)."""
    if op == "===":
        # (pip 26.3 compares the installed version as packaging writes it: `===1.2` holds for v1.2, `===v1.2` not)
        return str(v).lower() == text.lower()
    if text.endswith(".*"):
        spec = _Version(text[:-2])
        hit = _prefix_match(v, spec.epoch, spec.release)
        return hit if op == "==" else not hit
    spec = _Version(text)
    if op in ("==", "!="):
        hit = v.key(spec.local is not None) == spec.key()
        return hit if op == "==" else not hit
    if op == "~=":
        return v.key(False) >= spec.key() and _prefix_match(v, spec.epoch, spec.release[:-1])
    if op == "<=":
        return v.key(False) <= spec.key()
    if op == ">=":
        return v.key(False) >= spec.key()
    if op == "<":
        # (<V allows no pre-release of V unless V is one: nothing from V's earliest pre-release, V.dev0, on)
        if not v.key() < spec.key():
            return False
        return not (spec.pre is None and spec.dev is None and (v.pre is not None or v.dev is not None)
                    and v.key() >= spec.key(dev=0))
    # (">": >V allows no post-release of V unless V is one, and no local version of V)
    if not v.key() > spec.key():
        return False
    if spec.post is None and v.post is not None and v.key(post=None, dev=None) == spec.key():
        return False
    return not (v.local is not None and v.key(False) == spec.key())


def _requirement(req):
    """A requirement as pip parses it (PEP 508) -> (name, extras, [(op, version)]); None where pip says it is
    invalid.  A file, a folder, a URL or an environment marker is refused."""
    import re
    if "://" in req or re.match(r"(git|hg|svn|bzr)\+", req) or "/" in req or "\\" in req or req.startswith(".") \
            or re.search(r"\.(whl|zip|tar|tgz|tar\.gz|tar\.bz2|tar\.xz|tbz)$", req, re.I) \
            or re.match(r"\s*[A-Za-z0-9][A-Za-z0-9._-]*\s*(\[[^\]]*\])?\s*@", req):
        raise UsageError("pip install %s: Sagebrush installs nothing from a file, a folder or a URL; it can only say "
                         "which of its own modules a name is" % req)
    # (a name or an extra: packaging's \b[a-zA-Z0-9][a-zA-Z0-9._-]*\b)
    ident = r"[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9_])?"
    m = re.fullmatch(r"\s*(%s)\s*(?:\[\s*(%s(?:\s*,\s*%s)*)?\s*\])?\s*([^;]*?)\s*(;.*)?" % (ident, ident, ident), req, re.S)
    if m is None:
        return None
    name, extras, specs, marker = m.groups()
    if marker is not None:
        raise NotImplementedError("pip install %r: environment markers (after ;) are not evaluated in Sagebrush"
                                  % req)
    if specs.startswith("(") and specs.endswith(")"):
        specs = specs[1:-1].strip()
    out = []
    if specs:
        rel = r"[0-9]+(?:\.[0-9]+)*"
        pieces = specs.split(",")
        if len(pieces) > 1 and not pieces[-1].strip():
            pieces.pop()
        for one in pieces:
            s = re.fullmatch(r"\s*(===|==|!=|~=|<=|>=|<|>)\s*(\S*)\s*", one)
            if s is None:
                return None
            op, ver = s.groups()
            ok = op == "===" and re.fullmatch(r"[^\s;)]*", ver) \
                or op in ("==", "!=") and (re.fullmatch(r"v?(?:[0-9]+!)?%s\.\*" % rel, ver, re.I)
                                           or re.fullmatch(_VERSION + _LOCAL, ver, re.I)) \
                or op == "~=" and re.fullmatch(_VERSION, ver, re.I) and "." in re.match(
                    r"v?(?:[0-9]+!)?(%s)" % rel, ver, re.I).group(1) \
                or op in ("<=", ">=", "<", ">") and re.fullmatch(_VERSION, ver, re.I)
            if not ok:
                return None
            out.append((op, ver))
    extras = sorted({e.strip().lower() for e in extras.split(",")}) if extras else []
    return name, extras, out


def _pip(line, magic=True):
    """pip install REQ... (as %pip, magic, or as !pip): no packages are installed; checking importability may load
    bundled modules.  A
    requirement Sagebrush already has (its module imports, at a version its specifiers allow) is said to be
    satisfied, as pip says it, with where it is and its version; one it hasn't gets an honest line, and the next
    requirement goes on.  pip's own errors (an option it hasn't, an invalid requirement) are said as pip says them.
    Installing from a requirements file, a folder or a URL, an uninstall and pip's other commands are refused."""
    import re
    try:
        words = _sh_words(line, magic)
        if not words or words[0] != "install":
            if words and words[0] == "uninstall":
                raise UsageError("Sagebrush can't uninstall packages: the modules it has come with it")
            _no_install(line)
        reqs = _pip_args(words[1:])
        if not reqs:
            raise _PipError("ERROR: You must give at least one requirement to install (see \"pip help install\")")
        parsed = []
        for req in reqs:
            p = _requirement(req)
            if p is None:
                raise _PipError("ERROR: Invalid requirement: %r" % req)
            parsed.append((req, p))
    except _PipError as e:
        print(e, file=sys.stderr)
        return
    # (one line a distribution, as pip's: its first spelling; every specifier given for it must hold)
    seen = {}
    for req, (name, extras, specs) in parsed:
        norm = re.sub(r"[-_.]+", "-", name).lower()
        if norm in seen:
            seen[norm][2].extend(specs)
        else:
            seen[norm] = [req, (name, extras, specs), list(specs)]
    for norm, (req, (name, extras, first), specs) in seen.items():
        mods = [_IMPORT_NAMES[norm]] if norm in _IMPORT_NAMES else \
            list(dict.fromkeys([re.sub(r"[-.]", "_", name), norm.replace("-", "_")]))
        module, mod = None, mods[-1]
        for mod in mods:
            try:
                module = __import__(mod)
                break
            except ModuleNotFoundError as e:
                if e.name != mod:
                    print("Sagebrush has %s, but importing it failed: %s: %s" % (mod, type(e).__name__, e),
                          file=sys.stderr)
                    break
            except Exception as e:
                print("Sagebrush has %s, but importing it failed: %s: %s" % (mod, type(e).__name__, e),
                      file=sys.stderr)
                break
        else:
            print("Sagebrush can't install %s: Python here comes with its own modules, and nothing is downloaded; "
                  "%s is not one of them." % (req, mod), file=sys.stderr)
            continue
        if module is None:
            continue
        shown = name + ("[%s]" % ",".join(extras) if extras else "") + ",".join(sorted(op + v for op, v in first))
        version = getattr(module, "__version__", None)
        version = version if isinstance(version, str) else None
        if specs:
            try:
                v = _Version(version) if version is not None else None
            except ValueError:
                v = None
            if v is None:
                print("Sagebrush has %s, but %s, so whether it is %s can't be said; nothing is downloaded."
                      % (mod, "not its version" if version is None else "its version %r is not PEP 440's" % version,
                         shown), file=sys.stderr)
                continue
            if not all(_satisfies(v, op, t) for op, t in specs):
                print("Sagebrush can't install %s: it has %s %s, and nothing is downloaded." % (shown, mod, version),
                      file=sys.stderr)
                continue
        where = getattr(module, "__file__", None)
        where = where.rsplit("/", 2)[0] if where and where.endswith("/__init__.py") else (where.rsplit("/", 1)[0] if where else "Sagebrush")
        print("Requirement already satisfied: %s in %s%s" % (shown, where, " (%s)" % version if version else ""))


def _estimate(line):
    """%estimate f(args): sagebrush.estimate(f, args) for the outermost call
    only, when its arguments are names or literals (design-estimates-progress
    r4 §3); it never runs a nested call, so anything else is declined.  (A
    small parser of its own: the runtime has no ast module.)"""
    import re
    code = line.strip()
    m = re.match(r"^([A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*)\s*\((.*)\)$", code, re.S)
    if not m:
        raise UsageError("%estimate needs a call, f(args)")
    func, inner = m.group(1), m.group(2)
    decline = UsageError("%estimate estimates only the outermost call, with names or literals as its "
                         "arguments: evaluate the arguments first")
    # the top-level arguments: split at commas outside string literals; any
    # bracket outside one is a nested expression, declined
    parts, cur, quote = [], "", None
    for ch in inner:
        if quote:
            cur += ch
            if ch == "\\":
                raise decline
            if ch == quote:
                quote = None
        elif ch in "'\"":
            quote = ch
            cur += ch
        elif ch in "()[]{}":
            raise decline
        elif ch == ",":
            parts.append(cur)
            cur = ""
        else:
            cur += ch
    if quote:
        raise decline
    parts.append(cur)
    parts = [p.strip() for p in parts]
    if parts == [""]:
        parts = []
    elif parts and parts[-1] == "":
        parts.pop()
    ns = _user_ns()

    def value(t):
        if re.match(r"^[A-Za-z_][A-Za-z0-9_]*$", t):
            if t in ("True", "False", "None"):
                return {"True": True, "False": False, "None": None}[t]
            if t in ns:
                return ns[t]
            import builtins
            if hasattr(builtins, t):
                return getattr(builtins, t)
            raise NameError("name '%s' is not defined" % t)
        if re.match(r"^-?[0-9]+$", t):
            return int(t)
        if re.match(r"^-?([0-9]+\.[0-9]*|\.[0-9]+|[0-9]+)([eE][-+]?[0-9]+)?$", t):
            return float(t)
        if len(t) >= 2 and t[0] == t[-1] and t[0] in "'\"" and t[0] not in t[1:-1]:
            return t[1:-1]
        raise decline

    args, kwds = [], {}
    for p in parts:
        k = re.match(r"^([A-Za-z_][A-Za-z0-9_]*)\s*=(?!=)\s*(.*)$", p, re.S)
        if k:
            # (as Python's call: a keyword given twice is an error, never
            # the last one silently)
            if k.group(1) in kwds:
                raise UsageError("%%estimate: keyword argument repeated: %s" % k.group(1))
            kwds[k.group(1)] = value(k.group(2).strip())
        elif kwds:
            raise decline
        else:
            args.append(value(p))
    names = func.split(".")
    f = value(names[0])
    for n in names[1:]:
        f = getattr(f, n)
    import _sagebrush_lib as sagebrush
    return sagebrush.estimate(f, *args, **kwds)


_LINE = {
    "estimate": _estimate,
    "matplotlib": _matplotlib,
    "config": _config,
    "load_ext": _load_ext,
    "reload_ext": lambda line: _load_ext(line, True),
    "unload_ext": _unload_ext,
    "autoreload": _autoreload_magic,
    "aimport": _aimport,
    "time": _time,
    "timeit": _timeit,
}
_NO_SHELL = {"system", "sx", "sc", "cd", "ls", "pwd", "env", "set_env", "bash", "sh", "script"}
_NO_INSTALL = {"pip", "conda", "mamba", "micromamba", "uv"}
_CELL = {"time": _time, "timeit": _timeit}


def run_line_magic(name, line):
    """Run the line magic %name with its argument line (IPython's run_line_magic)."""
    # (pip, as %pip or !pip, says which requirements Sagebrush already has: lib's _pip)
    if name in ("pip", "pip3"):
        return _pip(line)
    if name == "system" and line.split()[:1] in (["pip"], ["pip3"]):
        return _pip(line.lstrip()[len(line.split()[0]):], magic=False)
    if name in _NO_SHELL:
        _no_shell(line)
    if name in _NO_INSTALL:
        _no_install(line)
    f = _LINE.get(name)
    if f is None:
        raise UsageError("Line magic function `%%%s` not found (Sagebrush has %s)."
                         % (name, ", ".join("%" + k for k in sorted(_LINE))))
    return f(line)


def run_cell_magic(name, line, body=None):
    """Run the cell magic %%name with its line and body (IPython's run_cell_magic)."""
    if name in _NO_SHELL:
        _no_shell(line)
    f = _CELL.get(name)
    if f is None:
        raise UsageError("Cell magic `%%%%%s` not found (Sagebrush has %s)."
                         % (name, ", ".join("%%" + k for k in sorted(_CELL))))
    return f(line, body if body is not None else "")


def pre_run_cell():
    """Before a cell runs: autoreload's check, then pre_run_hooks."""
    if _autoreload is not None:
        _autoreload.check()
    for hook in list(pre_run_hooks):
        hook()


def post_run_cell():
    """After a cell ran: the mtimes of modules it imported."""
    if _autoreload is not None:
        _autoreload.record()


class _Shell:
    """What get_ipython() returns: the magics' entry points."""

    def run_line_magic(self, magic_name, line, _stack_depth=1):
        return run_line_magic(magic_name, line)

    def run_cell_magic(self, magic_name, line, cell):
        return run_cell_magic(magic_name, line, cell)

    def system(self, cmd):
        _no_shell(cmd)

    @property
    def user_ns(self):
        return _user_ns()

    @property
    def displayhook(self):
        """The output cache (_, __, ___, and the kernel's _N and Out): its cache_size, as IPython's displayhook's."""
        import builtins
        return getattr(builtins, "__pyjs_record_output__", None)


_shell = _Shell()


def get_ipython():
    """The shell object, for get_ipython().run_line_magic(...) as Jupyter exports write it."""
    return _shell
