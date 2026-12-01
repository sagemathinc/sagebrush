"""Rill: an R-language mode (design/rill.md).

`run(src)` runs an R program as Rscript does: one top-level statement at a
time, printing each visible value; an error prints R's message on stderr and
stops with exit status 1, after the statements before it have run.
`run_cell(src)` runs an input at the prompt or a notebook cell the same way,
in the one session they share, which keeps its variables between inputs
(`reset()` starts a new one); `is_incomplete(src)` says whether an input ends
inside a statement, so a prompt reads another line.
`run_cases(cases)` runs corpus cases, each in a fresh session (design §7.5).

The modules load on first use: lex and parse, values, eval and base, fmt,
mem.  A1.1 holds the core; later PRs add the rest (design §3).
"""

import sys

import _memguard

from . import mem
from .eval import NotSupported, RError, Session
from .parse import ParseError, Parser

# "Error in <call> : <message>" stays on one line up to this many characters (R 4.5.3,
# rill-tests/errfmt/test_1.R); longer, the message goes on the next line, indented
ERROR_LINE = 73
# "In <call> : <message>", a warning's line, the same up to this many (rill-tests/errfmt/test_2.R)
WARNING_LINE = 75


def _error_text(message, call, frames=None):
    """R's wording of an error, without the final newline.  frames: the R functions on the stack, outermost
    first; R lists them on a "Calls:" line unless the only one is the call the header names."""
    from . import fmt
    if call is None:
        return "Error: " + message
    head = "Error in %s : " % fmt.deparse_call_line(call)
    first = message.split("\n", 1)[0]
    text = head + "\n  " + message if len(head) + len(first) > ERROR_LINE else head + message
    if frames and not (len(frames) == 1 and getattr(call.fn, "name", None) == frames[0]):
        text += "\nCalls: " + " -> ".join(frames)
    return text


def _warning_lines(warnings):
    """R's report of a statement's warnings (R 4.5.3): one as "Warning message:", up to ten numbered under "Warning
    messages:", and more than ten only counted (50 or more as "50 or more")."""
    from . import fmt
    n = len(warnings)
    if n >= 50:
        return "There were 50 or more warnings (use warnings() to see the first 50)\n"
    if n > 10:
        return "There were %d warnings (use warnings() to see them)\n" % n
    if n == 1:
        call, message = warnings[0]
        if call is None:
            return "Warning message:\n%s \n" % message
        head = "In %s : " % fmt.deparse_call_line(call)
        if fmt.width(head) + fmt.width(message) > WARNING_LINE:
            return "Warning message:\n%s\n  %s\n" % (head.rstrip(), message)
        return "Warning message:\n%s%s\n" % (head, message)
    out = ["Warning messages:\n"]
    for i, (call, message) in enumerate(warnings, 1):
        if call is None:
            out.append("%d: %s \n" % (i, message))
            continue
        head = "In %s : " % fmt.deparse_call_line(call)
        # (a numbered warning wraps 4 columns sooner: fitted to R 4.5.3, "2: In sqrt(<46 letters>) : NaNs produced"
        # stays on one line and one letter more wraps)
        # (display width, not characters: R 4.5.3 keeps "2: In 猫猫猫:3 : <56 chars>" (width 70) on one line)
        if fmt.width(head) + fmt.width(message) > WARNING_LINE - 4:
            out.append("%d: %s\n  %s\n" % (i, head.rstrip(), message))
        else:
            out.append("%d: %s%s\n" % (i, head, message))
    return "".join(out)


def _not_supported(what):
    return "Error: Sagebrush's R doesn't support %s yet" % what


# (the prompt's and notebook's session: made at the first input)
_SESSION = None


def session():
    """The session inputs and cells share; its output goes to sys.stdout and sys.stderr as they are at each write."""
    global _SESSION
    if _SESSION is None:
        _SESSION = Session(lambda t: sys.stdout.write(t), lambda t: sys.stderr.write(t))
    return _SESSION


def reset():
    """A new session for the next input: no variables."""
    global _SESSION
    _SESSION = None


# (whether the last input or cell ended in an error: cell_failed)
_FAILED = [False]


def run_cell(src):
    """Run one input or cell in the shared session, as run does a program; returns 0, or 1 after an error, which
    stops the rest of the input but not the session."""
    sess = session()
    try:
        with mem.reserve(0, "character", extra_bytes=len(src) * mem.PARSE_BYTES_PER_CHAR):
            status = _run(sess, src, sess.write_err)
    except _memguard.SagebrushMemoryError as e:
        sess.write_err(_memory_text(e) + "\n")
        status = 1
    _FAILED[0] = status != 0
    return status


def cell_failed():
    """Whether the last run_cell ended in an error (a notebook marks the cell failed); reading it forgets it."""
    failed, _FAILED[0] = _FAILED[0], False
    return failed


def is_incomplete(src):
    """Whether src ends inside a statement."""
    from . import parse
    return parse.is_incomplete(src)


def run(src, write_out=None, write_err=None):
    """Run R source as Rscript does; returns the exit status."""
    write_out = write_out or sys.stdout.write
    write_err = write_err or sys.stderr.write
    sess = Session(write_out, write_err)
    try:
        with mem.reserve(0, "character", extra_bytes=len(src) * mem.PARSE_BYTES_PER_CHAR):
            return _run(sess, src, write_err)
    except _memguard.SagebrushMemoryError as e:
        write_err(_memory_text(e) + "\n")
        return 1


def _run(sess, src, write_err):
    parser = Parser(src)
    while True:
        try:
            expr = parser.statement()
        except ParseError as e:
            write_err(_error_text(e.message, e.call) + "\n")
            return 1
        except NotSupported as e:
            write_err(_not_supported(e.what) + "\n")
            return 1
        if expr is None:
            return 0
        sess.warnings = [(None, w) for w in parser.warnings]
        try:
            value = sess.evaluate(expr)
            if sess.visible:
                from .base import print_value
                print_value(sess, value)
        except RError as e:
            text = _error_text(e.message, e.call, e.frames) + "\n"
            if sess.warnings:
                # (a warning raised before the error is reported after it, R 4.5.3: "In addition: Warning
                # message:")
                try:
                    text += "In addition: " + _warning_lines(sess.warnings)
                except NotSupported as n:
                    text = _not_supported(n.what) + "\n"
            write_err(text)
            return 1
        except NotSupported as e:
            write_err(_not_supported(e.what) + "\n")
            return 1
        except _memguard.SagebrushMemoryError as e:
            write_err(_memory_text(e) + "\n")
            return 1
        if sess.warnings:
            try:
                write_err(_warning_lines(sess.warnings))
            except NotSupported as e:
                write_err(_not_supported(e.what) + "\n")
                return 1


def _memory_text(e):
    """A memory guard's refusal: R's allocation error, then Sagebrush's sentence."""
    from . import mem
    r_bytes = getattr(e, "r_bytes", None)
    if r_bytes is None:
        return "Error: " + str(e)
    return "Error: cannot allocate vector of size %s\n%s" % (mem.r_size(r_bytes), str(e))


def run_cases(cases):
    """Run corpus cases [(id, source)], each in a fresh session; returns
    [{"id", "stdout", "stderr", "status"}] (test/rill-corpus-*.test.ts)."""
    results = []
    for cid, src in cases:
        out, err = [], []
        status = run(src, out.append, err.append)
        results.append({"id": cid, "stdout": "".join(out), "stderr": "".join(err), "status": status})
    return results
