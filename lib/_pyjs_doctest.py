"""Sage-style doctests for Sagebrush's library.

    sagebrush -m _pyjs_doctest [--long] [--optional=all|FEATURE,...] [--verbose] MODULE ...
    sagebrush -m _pyjs_doctest --coverage MODULE ...
    sagebrush -m _pyjs_doctest --open-problems MODULE ...

Every docstring's examples run, in order, in a fresh namespace: lines after
``sage:`` (continued by ``....:``) in Sage syntax in Sage mode's session
(sage_all's names, each domain loaded on first use, lib/_sage_lazy.py), lines after ``>>>`` (continued by ``...``) as Python.  The
expected output follows each example up to a blank line or the next prompt.
Sage output uses Sage's whitespace and ellipsis matching. Python output is
exact by default, with ``# doctest: +ELLIPSIS`` enabling a wildcard. Both
compare the exception type and full message for an expected traceback.

In Sage examples, ``# random`` on the first source line runs the example
without checking its output. On that line, ``# not tested`` skips it and
``# long time`` runs it only with --long, and ``# optional - FEATURE`` only with
--optional=all or an --optional= list naming each feature; a tag after "not" is
no tag (``# not long time`` runs always).  An --optional= list without ``sage``
runs only tagged examples, as Sage 10.10's runner does, and no --optional is the
list ``sage``; a feature Sage 10.10 finds present (``# needs sage.symbolic``,
the list _PRESENT) never blocks an example, nor does ``!name``.  ``--`` ends the options. ``# abs tol 1e-10`` and
``# rel tol 1e-10`` compare the numbers in the output with that tolerance.

A docstring section ``OPEN PROBLEM:`` describes an open problem that the
examples after it illustrate: --open-problems lists them all.  They are
ordinary, tested doctests: what they show (a numerical rank, an unproved
statement raising NotImplementedError) is checked like anything else.
"""

import sys


def _re():
    import re
    return re


# ------------------------------------------------------------------ source text

# These tokens locate comments and quoted strings without treating a hash in
# a literal (including a multiline string) as a directive.
_SOURCE_TOKEN = r"(?i)(?:(?<!\w)(?:br|rb|fr|rf|tr|rt|[brfut]))?['\"]|#"


def _string_end(source, quote_at, interpolated):
    quote = source[quote_at]
    if source.startswith(quote * 3, quote_at):
        quote *= 3
    i = quote_at + len(quote)
    while i < len(source):
        if source.startswith(quote, i):
            return i + len(quote)
        if source[i] == "\\":
            # A backslash does not escape a replacement field's opening brace.
            if not interpolated or source[i + 1:i + 2] not in ("{", "}"):
                i += 2
                continue
        if interpolated and source.startswith("{{", i):
            i += 2
        elif interpolated and source[i] == "{":
            i = _field_end(source, i + 1)
        else:
            i += 1
    return len(source)


def _field_end(source, i):
    depth = 0
    spec = False
    while i < len(source):
        c = source[i]
        if c == "}" and depth == 0:
            return i + 1
        if spec:
            i = _field_end(source, i + 1) if c == "{" else i + 1
            continue
        if c in "'\"":
            start = i
            while start and source[start - 1].isalpha():
                start -= 1
            i = _string_end(source, i, source[start:i].lower() in ("f", "fr", "rf", "t", "tr", "rt"))
            continue
        if c == "#":
            end = source.find("\n", i)
            i = len(source) if end == -1 else end + 1
            continue
        if c in "([{":
            depth += 1
        elif c in ")]}":
            depth -= 1
        elif c == ":" and depth == 0:
            spec = True
        i += 1
    return i


def _comments(source):
    token = _re().compile(_SOURCE_TOKEN)
    i = 0
    while True:
        m = token.search(source, i)
        if m is None:
            break
        if m.group() == "#":
            i = source.find("\n", m.end())
            if i == -1:
                yield source[m.end():]
                break
            yield source[m.end():i]
        else:
            prefix = m.group()[:-1].lower()
            i = _string_end(source, m.end() - 1, "f" in prefix or "t" in prefix)


# ------------------------------------------------------------------ collection


def _module_doc(mod):
    doc = getattr(mod, "__doc__", None)
    if doc is not None or "__doc__" not in mod.__dict__ or not getattr(mod, "__file__", None):
        return doc
    # The module emitter drops the leading string expression. Read it from
    # the source already loaded by the runtime, without executing the module
    # again. The expression passed to eval can only contain string literals
    # and grouping parentheses.
    # (Sagebrush's runtime has the loaded source; the CPython package, which keeps docstrings, never gets here
    # with one, and has no such builtin)
    source_lines = getattr(__import__("builtins"), "__pyjs_source_lines__", None)
    lines = source_lines(mod.__file__) if source_lines is not None else None
    if not lines:
        return None
    source = "\n".join(lines)
    re = _re()
    lead = re.match(r"(?:[ \t\f]*(?:#[^\n]*)?\n)*", source).end()
    gap = re.compile(r"[ \t\f]*(?:\\\n[ \t\f]*)*")
    grouped_gap = re.compile(r"(?:[ \t\f\n]|#[^\n]*|\\\n)*")
    literal = re.compile(r"(?i)[ru]?(?=['\"])")
    i, depth, found = lead, 0, False
    while i < len(source):
        if source[i] == "(" and not found:
            depth += 1
            i += 1
        elif source[i] == ")" and depth and found:
            depth -= 1
            i += 1
        else:
            m = literal.match(source, i)
            if m is None:
                break
            i = _string_end(source, m.end(), False)
            found = True
        i = (grouped_gap if depth else gap).match(source, i).end()
    if found and not depth and (i == len(source) or source[i] in ";#\n"):
        # This also rejects expressions like ('a') 'b', which the token
        # scan can admit but Python's grammar forbids.
        try:
            return eval(source[lead:i].strip(), {})
        except SyntaxError:
            pass
    return None


def _unwrap(v):
    """The function behind a method, staticmethod, classmethod or property."""
    for attr in ("__func__", "fget"):
        f = getattr(v, attr, None)
        if f is not None:
            return f
    return v


def _is_routine(v):
    return hasattr(_unwrap(v), "__code__")


def collect(modname):
    """[(qualname, docstring or None, kind)] for the public API defined in the
    module: its functions and classes, and their methods (also those of
    private classes, which users reach through public functions)."""
    mod = __import__(modname)
    for part in modname.split(".")[1:]:
        mod = getattr(mod, part)
    out = [(modname, _module_doc(mod), "module")]
    for name, v in sorted(mod.__dict__.items()):
        # (a class may show Sage's module name in its repr, and say where it
        # is defined in _defined_in)
        where = getattr(v, "__module__", None)
        if isinstance(v, type) and "_defined_in" in v.__dict__:
            where = v.__dict__["_defined_in"]
        if where != modname:
            continue
        if isinstance(v, type):
            if not name.startswith("_"):
                out.append((name, v.__doc__ if "__doc__" in v.__dict__ else None, "class"))
            for mname, m in sorted(v.__dict__.items()):
                if mname.startswith("_") and mname not in ("__call__",):
                    continue
                if _is_routine(m):
                    out.append(("%s.%s" % (name, mname), getattr(_unwrap(m), "__doc__", None), "method"))
        elif not name.startswith("_") and _is_routine(v):
            out.append((name, getattr(v, "__doc__", None), "function"))
    return out


# ------------------------------------------------------------------ parsing

class Example:
    def __init__(self, source, want, sage, line, flags):
        self.source, self.want, self.sage, self.line, self.flags = source, want, sage, line, flags


_MAGNITUDE = r"(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][-+]?[0-9]+)?"

# (CPython's doctest option names; any other name in a directive is a ValueError)
_OPTIONS = ("DONT_ACCEPT_TRUE_FOR_1", "DONT_ACCEPT_BLANKLINE", "NORMALIZE_WHITESPACE", "ELLIPSIS", "SKIP",
            "IGNORE_EXCEPTION_DETAIL", "REPORT_UDIFF", "REPORT_CDIFF", "REPORT_NDIFF", "REPORT_ONLY_FIRST_FAILURE",
            "FAIL_FAST")


def _skip_explanation(text, pos):
    """Past a parenthesized explanation at pos (blanks before it skipped), or None when there is none or it is unclosed."""
    n = len(text)
    while pos < n and text[pos].isspace():
        pos += 1
    if pos < n and text[pos] == "(":
        close = text.find(")", pos)
        return None if close < 0 else close + 1
    return None


def _features(text, pos=0):
    """(features, end): an optional clause's features from pos, as Sage 10.10 reads them (black box: its
    parse_optional_tags): words of letters, digits, "_", "." (and a leading "!"); a parenthesized explanation
    anywhere between them is skipped, separators inside it included, with or without blanks around it
    ("foo(slow)bar" is foo and bar); after a word, anything but a blank, "(" or "[" ends the list ("foo-bar" and
    "foo: why" are foo), as does an unclosed "(".  After the list, each "[needs a b]" adds its own words (read the
    same way) and other text is passed over ("foo [needs a] x [needs b]" is foo, a and b)."""
    re = _re()
    word = re.compile(r"!?[\w.]+")
    out, n = [], len(text)
    while True:
        while pos < n and text[pos].isspace():
            pos += 1
        if pos >= n or text[pos] == "[":
            break
        if text[pos] == "(":
            after = _skip_explanation(text, pos)
            if after is None:
                return out, n
            pos = after
            continue
        m = word.match(text, pos)
        if not m:
            return out, pos
        out.append(m.group(0))
        pos = m.end()
        if pos < n and not (text[pos].isspace() or text[pos] in "(["):
            return out, pos
    # (the brackets after the list: every "[needs ...]" to the end of the comment)
    for m in re.finditer(r"\[needs\b([^\]]*)\]?", text[pos:]):
        inner, _ = _features(m.group(1))
        out.extend(inner)
    return out, n


def _sage_tags(comment):
    """The tags of a Sage example's comment, as Sage 10.10's parser reads them (black box: its parse_optional_tags).
    Read left to right: a tag starts the comment or follows ",", ";", "#" or "(" ("# hello optional - foo" has
    none, "# hello (optional - foo)" is foo); "not tested" is one, any other clause after "not" is none; "long time"
    and "known bug" (the feature "bug") may carry an explanation; "optional - a b" (also "optional: a",
    "optional a", "needs a") reads its features with _features, explanations swallowing separators.  The features
    together are required (_runs_optional); none at all ("optional - (why)") is no optional tag."""
    re = _re()
    tags, features, pos, n = {}, [], 0, len(comment)
    boundary = re.compile(r"[,;#(]")
    while pos < n:
        while pos < n and comment[pos].isspace():
            pos += 1
        rest = comment[pos:]
        m = re.match(r"(?:optional|needs)\b\s*(?:-+|:)?", rest)
        if rest.startswith("not tested"):
            tags["not tested"] = True
            pos += len("not tested")
        elif re.match(r"not\s", rest):
            pos += 3
        elif rest.startswith("long time") or rest.startswith("known bug"):
            if rest.startswith("known bug"):
                features.append("bug")
            else:
                tags["long time"] = True
            pos += 9
            after = _skip_explanation(comment, pos)
            if after is not None:
                pos = after
        elif m:
            got, pos = _features(comment, pos + m.end())
            features.extend(got)
        b = boundary.search(comment, pos)
        if not b:
            break
        pos = b.end()
    if features:
        tags["optional"] = features
    return tags


def _flags(src, sage):
    re = _re()
    flags = {}
    if sage:
        # (the first line's comments: "random" anywhere in them, the other tags by clause, _sage_tags)
        c = next(_comments(src[0]), "").lower()
        if "random" in c:
            flags["random"] = True
        flags.update(_sage_tags(c))
        t = re.search(r"(abs|rel) tol(?:erance)?\s+(" + r"[-+]?" + _MAGNITUDE + r")", c)
        if t:
            flags[t.group(1) + " tol"] = t.group(2)
    else:
        # (as CPython's doctest: a directive is found anywhere in the source,
        # also after other comment text, and runs to the end of its line)
        for m in re.finditer(r"(?m)#\s*doctest:\s*([^\n'\"]*)$", "\n".join(src) + "\n"):
            for option in m.group(1).replace(",", " ").split():
                if option[0] not in "+-" or option[1:] not in _OPTIONS:
                    raise ValueError("invalid doctest option: %r" % option)
                flags[option[1:]] = option[0] == "+"
    return flags


def examples(doc):
    """The examples of a docstring, in order."""
    out = []
    if not isinstance(doc, str) or not doc:
        return out
    lines = doc.expandtabs().split("\n")
    i = 0
    while i < len(lines):
        s = lines[i].lstrip(" ")
        ind = len(lines[i]) - len(s)
        prompt = None
        if s.startswith("sage: ") or s == "sage:":
            prompt, cont, sage = "sage:", "....:", True
        elif s.startswith(">>> ") or s == ">>>":
            prompt, cont, sage = ">>>", "...", False
        elif s.startswith(">>>"):
            # (as CPython's doctest: a primary prompt must be followed by a blank)
            raise ValueError("doctest line %d lacks blank after >>>: %r" % (i + 1, s))
        if prompt is None:
            i += 1
            continue
        start = i
        src = [s[len(prompt) + 1:]]
        i += 1
        while i < len(lines):
            t = lines[i].lstrip(" ")
            if not t.startswith(cont):
                break
            if len(lines[i]) - len(t) != ind or (len(t) > len(cont) and t[len(cont)] != " "):
                raise ValueError("invalid doctest continuation on line %d" % (i + 1))
            src.append(t[len(cont) + 1:])
            i += 1
        want = []
        while i < len(lines):
            t = lines[i]
            ts = t.lstrip(" ")
            # (either prompt ends the output, so a docstring can mix the two)
            if not ts or ts.startswith(">>>") or ts.startswith("sage:"):
                break
            if len(t) - len(ts) < ind:
                raise ValueError("inconsistent doctest output indentation on line %d" % (i + 1))
            want.append(t[ind:])
            i += 1
        flags = _flags(src, sage)
        if len(src) > 1 or (src[0].strip() and not src[0].lstrip().startswith("#")):
            out.append(Example("\n".join(src), "\n".join(want), sage, start, flags))
        elif flags and not sage:
            # (as CPython's doctest: a directive needs an example on its line)
            raise ValueError("doctest line %d has an option directive with no example" % (start + 1))
    return out


def open_problem_sections(doc):
    """The text of each OPEN PROBLEM: section of a docstring."""
    re = _re()
    out = []
    if not doc:
        return out
    from _pyjs_help import _cleandoc
    lines = _cleandoc(doc).split("\n")
    i = 0
    while i < len(lines):
        if lines[i].strip().upper().startswith("OPEN PROBLEM"):
            j = i + 1
            body = []
            while j < len(lines):
                t = lines[j]
                if re.match(r"^[A-Z][A-Z ]+:+\s*$", t) or t.strip().startswith("sage:") or t.strip().startswith(">>>"):
                    break
                body.append(t.strip())
                j += 1
            head = lines[i].strip()
            head = head[head.index(":") + 1:].strip() if ":" in head else ""
            text = " ".join(x for x in [head] + body if x).rstrip(":")
            out.append(text)
            i = j
        else:
            i += 1
    return out


# ------------------------------------------------------------------ checking

def _ellipsis_match(want, got):
    head, *rest = want.split("...")
    if not rest:
        return want == got
    tail = rest.pop()
    end = len(got) - len(tail)
    if len(head) > end or not got.startswith(head) or not got.endswith(tail):
        return False
    start = len(head)
    for part in rest:
        start = got.find(part, start, end)
        if start == -1:
            return False
        start += len(part)
    return True


def _decimal_int(digits):
    # Read long coefficients without changing the process's int conversion
    # settings. Every intermediate has a size bounded by the input text.
    if len(digits) <= 256:
        return int(digits)
    mid = len(digits) // 2
    return _decimal_int(digits[:mid]) * 10 ** (len(digits) - mid) + _decimal_int(digits[mid:])


def _decimal(text):
    """A signed integer coefficient and a power of ten."""
    mantissa, _, exponent = text.lower().partition("e")
    sign = -1 if mantissa.startswith("-") else 1
    whole, _, fraction = mantissa.lstrip("+-").partition(".")
    e = _decimal_int(exponent.lstrip("+-") or "0")
    if exponent.startswith("-"):
        e = -e
    return sign * _decimal_int(whole + fraction), e - len(fraction)


def _nonnegative(terms):
    # Compare a sum of at most three decimal terms without constructing a
    # power whose size is determined by an exponent in the input. If the
    # next term is that far away, even both remaining terms cannot change
    # the sign. Otherwise the shift is bounded by the coefficients' size.
    terms = sorted(((e, n) for n, e in terms if n), reverse=True)
    total, exponent = 0, 0
    for i, (e, n) in enumerate(terms):
        if total:
            shift = exponent - e
            if shift > max(abs(v).bit_length() for _, v in terms[i:]):
                return total > 0
            total *= 10 ** shift
        total += n
        exponent = e
    return total >= 0


def _tol_match(want, got, ex):
    relative = "rel tol" in ex.flags
    tol, scale = _decimal(ex.flags["rel tol" if relative else "abs tol"])
    if not tol:
        return _output_match(want, got, ex)
    tol = abs(tol)
    # Sage treats spaces before the number and between its sign and digits
    # as part of the numeric token, e.g. in the imaginary part of a complex.
    # Start at most once per run of leading whitespace.
    pat = _re().compile(r"(?<!\s)\s*(?:[-+]\s*)?" + _MAGNITUDE)
    expected, actual = pat.findall(want), pat.findall(got)
    if len(expected) != len(actual) or not _output_match(pat.sub("#", want), pat.sub("#", got), ex):
        return False
    for a, b in zip(expected, actual):
        x, e = _decimal("".join(a.split()))
        y, f = _decimal("".join(b.split()))
        radius = (tol * abs(x), scale + e) if relative else (tol, scale)
        if not (_nonnegative([radius, (x, e), (-y, f)]) and _nonnegative([radius, (-x, e), (y, f)])):
            return False
    return True


def _output_match(want, got, ex):
    if want == got:
        return True
    if not ex.flags.get("DONT_ACCEPT_TRUE_FOR_1") and (want, got) in (("1\n", "True\n"), ("0\n", "False\n")):
        return True
    re = _re()
    if not ex.flags.get("DONT_ACCEPT_BLANKLINE"):
        want = re.sub(r"(?m)^<BLANKLINE>[^\S\n]*$", "", want)
        got = re.sub(r"(?m)^[^\S\n]+$", "", got)
    if ex.sage or ex.flags.get("NORMALIZE_WHITESPACE"):
        want, got = " ".join(want.split()), " ".join(got.split())
    return want == got or ((ex.sage or ex.flags.get("ELLIPSIS")) and _ellipsis_match(want, got))


def _exception_message(want):
    # Traceback frames are indented; the first unindented word starts the
    # exception, which can itself contain multiple lines.
    re = _re()
    head = re.match(r"Traceback \(most recent call last\):[^\S\n]*\n|Traceback \(innermost last\):[^\S\n]*\n", want)
    if head:
        message = re.search(r"(?m)^\w", want[head.end():])
        if message:
            return want[head.end() + message.start():]
    return None


def _exception_type(message):
    return message.split("\n", 1)[0].split(":", 1)[0].rsplit(".", 1)[-1]


def check(ex, got, err):
    """None if the example passed, else a description of the failure."""
    want = ex.want + "\n" if ex.want else ""
    if got and not got.endswith("\n"):
        got += "\n"
    message = _exception_message(want)
    if err is not None and message is not None:
        if _output_match(message, err, ex):
            return None
        if ex.flags.get("IGNORE_EXCEPTION_DETAIL") and _exception_type(message) == _exception_type(err):
            return None
        return "expected:\n%s\ngot:\n%s" % (message, err)
    if err is not None:
        return "unexpected exception:\n" + (got + err)
    if ex.flags.get("random"):
        return None
    if "abs tol" in ex.flags or "rel tol" in ex.flags:
        ok = _tol_match(want, got, ex)
    else:
        ok = _output_match(want, got, ex)
    return None if ok else "expected:\n%s\ngot:\n%s" % (want, got)


# ------------------------------------------------------------------ running

# Module names a Sage session keeps as its own (namespace machinery).
_SESSION_NAMES = frozenset(("__name__", "__builtins__", "__getattr__", "__dir__"))


def _fresh(sage, globs):
    ns = type(sys)("__main__")
    if sage:
        from _sage_lazy import session
        session(ns.__dict__)
        if globs is not None:
            # (as Sage 10.10: the module's names, dunder names like __all__
            # included, shadow Sage's; the session's __name__ stays __main__,
            # a module __builtins__ does not stop expression display, and the
            # module's __getattr__ and __dir__ are not hooks of __main__)
            ns.__dict__.update((k, v) for k, v in globs.items() if k not in _SESSION_NAMES)
    elif globs is not None:
        ns.__dict__.update(globs)
    return ns


def _display(value):
    import builtins
    if value is not None:
        builtins._ = None
        print(repr(value))
        builtins._ = value


def _safe_string(value, what, func=str):
    # (as CPython's traceback._safe_string: any exception, even SystemExit,
    # gives the placeholder)
    try:
        return func(value)
    except BaseException:
        return "<%s %s() failed>" % (what, func.__name__)


def _exception_text(exc):
    # (as CPython's traceback.format_exception_only, without a SyntaxError's
    # location lines, which doctest drops)
    cls = type(exc)
    kind = cls.__qualname__
    if cls.__module__ not in ("builtins", "__main__"):
        kind = cls.__module__ + "." + kind
    if isinstance(exc, SyntaxError):
        suffix = " (%s)" % exc.filename if exc.lineno is None and exc.filename is not None else ""
        text = "%s: %s%s\n" % (kind, exc.msg or "<no detail available>", suffix)
    else:
        message = _safe_string(exc, "exception")
        text = kind + (": " + message if message else "") + "\n"
    try:
        notes = getattr(exc, "__notes__", None)
    except Exception as e:
        notes = ["Ignored error getting __notes__: " + _safe_string(e, "__notes__", repr)]
    from collections.abc import Sequence
    if isinstance(notes, Sequence) and not isinstance(notes, (str, bytes)):
        text += "".join(line + "\n" for note in notes for line in _safe_string(note, "note").split("\n"))
    elif notes is not None:
        text += _safe_string(notes, "__notes__", repr) + "\n"
    return text


def _run_example(ex, ns):
    import builtins
    from io import StringIO

    # A comment-only doctest is a note. An empty prompt still goes
    # through single-input compilation and raises SyntaxError.
    if ex.source.lstrip().startswith("#") and all(
            not line.strip() or line.lstrip().startswith("#") for line in ex.source.splitlines()):
        return "", None

    err = None

    def execute():
        nonlocal err
        try:
            compiler = __pyjs_compile_sage__ if ex.sage else compile
            exec(compiler(ex.source + "\n", "<doctest>", "single"), ns.__dict__)
        except KeyboardInterrupt:
            raise
        except BaseException as exc:
            err = _exception_text(exc)

    saved_mode = getattr(builtins, "__sagebrush_doctest__", False)
    saved_main = sys.modules.get("__main__")
    sys.modules["__main__"] = ns
    builtins.__sagebrush_doctest__ = True
    try:
        if ex.sage:
            # Keep Sage's combined capture, including display helpers that
            # write directly to the runtime rather than through sys.stdout.
            got, runner_error = __pyjs_run__("execute()", {"execute": execute}, True)
            return got, err if runner_error is None else runner_error
        out = StringIO()
        saved_out, saved_hook = sys.stdout, builtins.__pyjs_displayhook__
        sys.stdout = out
        builtins.__pyjs_displayhook__ = _display
        try:
            execute()
        finally:
            sys.stdout = saved_out
            builtins.__pyjs_displayhook__ = saved_hook
        return out.getvalue(), err
    finally:
        sys.modules["__main__"] = saved_main
        builtins.__sagebrush_doctest__ = saved_mode


# (the "sage.*" features Sage 10.10's runner finds present, observed black box: "# needs NAME" under --optional=sage runs
# for these and is skipped for others, such as sage.rings.integer, sage.matrix and sage.categories)
_PRESENT = frozenset("""sage.combinat sage.geometry.polyhedron sage.graphs sage.groups sage.libs.flint sage.libs.gap
    sage.libs.linbox sage.libs.m4ri sage.libs.ntl sage.libs.pari sage.libs.singular sage.misc.cython sage.modular
    sage.modules sage.numerical.mip sage.plot sage.rings.complex_double sage.rings.finite_rings sage.rings.function_field
    sage.rings.number_field sage.rings.padics sage.rings.real_mpfr sage.schemes sage.symbolic""".split())


def _runs_optional(features, optional):
    """Whether an example marked optional (needing features) runs: --optional=all runs every one,
    --optional=a,b one whose features are all named; with no --optional, one that needs none (as a list of
    "sage").  A "!name" feature never counts, nor does one Sage 10.10's runner finds present (_PRESENT:
    "# needs sage.symbolic" runs, "# needs sage.rings.integer" doesn't)."""
    if optional is not None and "all" in optional:
        return True
    chosen = optional if optional is not None else {"sage"}
    return all(f in chosen for f in features if not (f.startswith("!") or f in _PRESENT))


def _runs_plain(optional):
    """Whether an example with no optional tag runs: always by default; with an --optional= list, only when it
    names "sage" (or "all"), as Sage 10.10's runner selects (--optional=foo runs only foo's examples)."""
    return optional is None or "sage" in optional or "all" in optional


def run_docstring(name, doc, long=False, verbose=False, report=None, globs=None, optional=None):
    """(tried, failures) for one docstring; report(name, ex, got, err, bad)
    is called for every example run.  optional: the features --optional= names (or None)."""
    exs = examples(doc)
    if not exs:
        return 0, []
    ns = {}
    tried, failed = 0, []
    for ex in exs:
        if ex.flags.get("not tested") or ex.flags.get("SKIP"):
            continue
        if "optional" in ex.flags:
            if not _runs_optional(ex.flags["optional"], optional):
                continue
        elif not (ex.flags.get("long time") or _runs_plain(optional)):
            # (a "long time" example is tagged: like an optional one, it doesn't need "sage" in the list)
            continue
        if ex.flags.get("long time") and not long:
            continue
        if ex.sage not in ns:
            ns[ex.sage] = _fresh(ex.sage, globs)
        # var() and friends define names in __main__: the example's namespace.
        got, err = _run_example(ex, ns[ex.sage])
        tried += 1
        bad = check(ex, got, err)
        if report is not None:
            report(name, ex, got, err, bad)
        if verbose:
            print("%s: %s" % (name, ex.source.split("\n")[0]), "ok" if bad is None else "FAILED")
        if bad is not None:
            failed.append((ex, bad))
    return tried, failed


def run_module(modname, long=False, verbose=False, optional=None):
    """Run every doctest of a module; print failures; (tried, failed)."""
    tried = nfail = 0
    for name, doc, kind in collect(modname):
        t, f = run_docstring(name, doc, long, verbose, globs=sys.modules[modname].__dict__, optional=optional)
        tried += t
        for ex, why in f:
            nfail += 1
            print("*" * 70)
            print("File %s, in %s (line %d of its docstring)" % (modname, name, ex.line + 1))
            print("Failed example:")
            for l in ex.source.split("\n"):
                print("    " + l)
            print("\n".join("    " + l for l in why.split("\n")))
    return tried, nfail


def run_json(modname, long=False, optional=None):
    """One JSON line per example run (for scripts/doctest-fix.py)."""
    import json

    real = {}

    def report(name, ex, got, err, bad):
        print(json.dumps({"module": modname, "name": real.get(name, name), "line": ex.line, "source": ex.source,
                          "want": ex.want, "got": got, "err": err, "ok": bad is None}))
    seen = set()
    for name, doc, kind in collect(modname):
        if kind == "method":
            # an alias (inverse = __invert__) reports its function's own name
            cls, _, meth = name.partition(".")
            mod = sys.modules[modname]
            f = _unwrap(getattr(mod, cls).__dict__.get(meth))
            q = getattr(f, "__qualname__", name)
            if q.split(".")[-1] != meth and q.count(".") == 1:
                real[name] = q
        key = real.get(name, name)
        if key in seen:
            continue
        seen.add(key)
        run_docstring(name, doc, long, False, report, sys.modules[modname].__dict__, optional)


def coverage(modname):
    """(with examples, total, [names without])."""
    items = [(n, d, k) for n, d, k in collect(modname) if k != "module"]
    missing = [n for n, d, k in items if not examples(d)]
    return len(items) - len(missing), len(items), missing


def open_problems(modname):
    out = []
    for name, doc, kind in collect(modname):
        for text in open_problem_sections(doc):
            out.append((modname + "." + name if kind != "module" else modname, text))
    return out


_FLAGS = ("--long", "--verbose", "--coverage", "--open-problems", "--json")


def main(argv):
    # (options end at "--": every argument after it is a module)
    end = argv.index("--") if "--" in argv else len(argv)
    opts, mods = argv[:end], [a for a in argv[:end] if not a.startswith("--")] + argv[end + 1:]
    long = "--long" in opts
    verbose = "--verbose" in opts
    optional = None
    for a in opts:
        if a.startswith("--optional="):
            names = [f.lower() for f in a[len("--optional="):].split(",")]
            for f in names:
                if not _re().fullmatch(r"!?[\w.]+", f):
                    # (as Sage 10.10's runner: an empty or malformed name is an error, not an empty selection)
                    sys.stderr.write("ValueError: invalid optional tag %r\n" % f)
                    return 1
            optional = set(names)
        elif a.startswith("--") and a not in _FLAGS:
            # (an option it doesn't know is an error, never silently ignored)
            sys.stderr.write("_pyjs_doctest: unknown option %s\n" % a)
            return 2
    if "--coverage" in opts:
        tot_have = tot_all = 0
        for m in mods:
            have, total, missing = coverage(m)
            tot_have += have
            tot_all += total
            print("%s: %d of %d have examples (%d%%)" % (m, have, total, 100 * have // max(total, 1)))
            if verbose and missing:
                print("    missing: " + ", ".join(missing))
        if len(mods) > 1:
            print("total: %d of %d (%d%%)" % (tot_have, tot_all, 100 * tot_have // max(tot_all, 1)))
        return 0
    if "--open-problems" in opts:
        for m in mods:
            for name, text in open_problems(m):
                print("%s\n    %s\n" % (name, text))
        return 0
    if "--json" in opts:
        for m in mods:
            run_json(m, long, optional)
        return 0
    total = fails = 0
    for m in mods:
        t, f = run_module(m, long, verbose, optional)
        print("%s: %d examples, %d failed" % (m, t, f))
        total += t
        fails += f
    if len(mods) > 1:
        print("total: %d examples, %d failed" % (total, fails))
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
