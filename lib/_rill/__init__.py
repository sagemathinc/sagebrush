"""Rill: an R-language mode (design/rill.md).

`run(src)` runs an R program as Rscript does: one top-level statement at a
time, printing each visible value; an error prints R's message on stderr and
stops with exit status 1, after the statements before it have run.
`run_cell(src)` runs an input at the prompt or a notebook cell the same way,
in the one session they share, which keeps its variables between inputs
(`reset()` starts a new one); `is_incomplete(src)` says whether an input ends
inside a statement, so a prompt reads another line; `cell_error()` gives the last
cell's error (message and R's text), which `host_shows_errors()` keeps from
stderr (the Jupyter kernel); `completions(prefix)` the names a prefix completes to.
`run_cases(cases)` runs corpus cases, each in a fresh session (design §7.5).

The modules load on first use: lex and parse, values, eval and base, fmt,
mem.  A1.1 holds the core; later PRs add the rest (design §3).
"""

import sys

import _memguard

from . import mem
from .eval import Exit, NotSupported, RError, Session
from .parse import ParseError, Parser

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


# (the sessions whose runs are under way, outermost first: an output callback can run another)
_RUNNING = [()]
# (whether the last input or cell ended in an error: cell_failed)
_FAILED = [False]
# (the last run_cell's error, [message, R's text of it], for cell_error; and whether the host shows it rather than
# stderr: host_shows_errors)
_ERROR = [None]
_HOST_SHOWS_ERRORS = [False]
# (whether the host shows figures, and whether as a console, its page kept from one input to the next:
# host_shows_figures)
_HOST_SHOWS_FIGURES = [False]
_HOST_CONSOLE = [False]


def run_cell(src):
    """Run one input or cell in the shared session, as run does a program; returns 0, or 1 after an error, which
    stops the rest of the input but not the session."""
    sess = session()
    _ERROR[0] = None
    write_err = _keep_error if _HOST_SHOWS_ERRORS[0] else sess.writers[1]
    sess.shows_figures = _HOST_SHOWS_FIGURES[0]
    # (a cell's value shown as IRkernel shows it: a notebook's or the Jupyter kernel's cell, never the prompt's)
    sess.shows_values = _HOST_SHOWS_FIGURES[0] and not _HOST_CONSOLE[0]
    try:
        status = _program(sess, src, write_err, _ERROR)
    finally:
        # (an open device without a page too: a first plot without room leaves its margins, not the next cell's)
        if _HOST_SHOWS_FIGURES[0] and getattr(sess, "graphics_open", False):
            from .graphics import end_cell, show_figure
            # (a console keeps its page, as R's does: a later input's points() draws on it, and shows it again)
            (show_figure if _HOST_CONSOLE[0] else end_cell)(sess)
    _FAILED[0] = status != 0
    return status


def _shown(sess, value):
    """A notebook's host shows a data frame or a plain list as IRkernel does (lib/_rill/irdisplay.py, loaded only
    then); True if it did, else the value is printed as before."""
    from .values import RList
    if not isinstance(value, RList):
        return False
    from .irdisplay import display
    return display(sess, value)


def _keep_error(text):
    """write_err when the host shows the error (cell_error): a warning still goes to stderr, the error is kept."""
    if _ERROR[0] is None:
        session().write_err(text)


def cell_failed():
    """Whether the last run_cell ended in an error (a notebook marks the cell failed); reading it forgets it."""
    failed, _FAILED[0] = _FAILED[0], False
    return failed


def host_shows_errors():
    """A cell's error is kept for cell_error() rather than written to stderr (the Jupyter kernel, which sends it as
    Jupyter's error)."""
    _HOST_SHOWS_ERRORS[0] = True


def host_shows_figures(console=False):
    """The host shows figures (the R notebook, the Jupyter kernel and the command line): the plot a cell draws is
    shown once, at the end of that cell (a program's, run: at its end), and a page a new plot() replaces when it is
    replaced.  A console (the command line's prompt) keeps its page from one input to the next, as R's console
    does, showing it at the end of each input that changed it; a notebook's cell ends its page (as IRkernel's).
    Without this, graphics draw nothing and print nothing."""
    _HOST_SHOWS_FIGURES[0] = True
    _HOST_CONSOLE[0] = bool(console)


def cell_error():
    """The last run_cell's error as [message, R's text of it (without the final newline)], or None; reading it
    forgets it."""
    e, _ERROR[0] = _ERROR[0], None
    return None if e is None else [e[0], e[1].rstrip("\n")]


def completions(prefix):
    """The names an identifier starting with prefix completes to, sorted: the session's variables, R's functions
    and values Rill implements, the datasets it has (mtcars: the ones a name gives a value, Session.lookup), and R's
    reserved words; a name starting with "." only for a prefix that does (ls() hides them)."""
    import re
    from .eval import FRAME_DATASETS
    from .lex import KEYWORDS
    sess = session()
    name = re.compile(r"(?:[A-Za-z]|\.(?![0-9]))[A-Za-z0-9._]*\Z")
    names = set(sess.globals) | set(sess.values) | set(sess.builtins) | set(KEYWORDS)
    if "data.frame" in sess.builtins:
        names |= FRAME_DATASETS
    return sorted(n for n in names if n.startswith(prefix) and name.match(n) and (prefix.startswith(".") or not n.startswith(".")))


def quit_status(src):
    """The status the prompt leaves with when src is a call of R's own q() or quit(), as R matches its arguments
    (q(save = "default", status = 0, runLast = TRUE): q("no", 7) is status 7); None for anything else, which then
    runs as R code: a q or quit the session binds (q <- function() 42L; q() is 42), a call that doesn't parse
    (q(save = "no" status = 7) is R's syntax error), or arguments it doesn't take."""
    from .parse import ParseError, parse
    from .values import Lang, RVector, Sym
    try:
        exprs = parse(src)
    except ParseError:
        return None
    if len(exprs) != 1:
        return None
    e = exprs[0]
    if not (isinstance(e, Lang) and isinstance(e.fn, Sym) and e.fn.name in ("q", "quit")):
        return None
    if e.fn.name in session().globals:
        return None
    formals = ["save", "status", "runLast"]
    got = {}
    rest = []
    for n, v in e.args:
        if n is None:
            rest.append(v)
            continue
        full = [f for f in formals if f == n] or [f for f in formals if f.startswith(n)]
        if len(full) != 1 or full[0] in got:
            return None
        got[full[0]] = v
    for v in rest:
        left = [f for f in formals if f not in got]
        if not left:
            return None
        got[left[0]] = v
    save = got.get("save")
    if save is not None and not (isinstance(save, RVector) and save.type == "character" and not save.attrs
                                 and len(save.data) == 1 and save.data[0] in ("no", "yes", "ask", "default")):
        return None
    # (every argument a constant of the kind q takes, checked before any is acted on: runLast = stop("boom") is
    # R's error, never ignored)
    run_last = got.get("runLast")
    if run_last is not None and not (isinstance(run_last, RVector) and run_last.type == "logical"
                                     and not run_last.attrs and len(run_last.data) == 1
                                     and run_last.data[0] is not None):
        return None
    status = got.get("status")
    if status is None:
        return 0
    # (a whole number 0 to 255: Inf, NaN or a fraction is R's warning, not modelled, so the call runs as R code)
    if not (isinstance(status, RVector) and status.type in ("integer", "double") and not status.attrs
            and len(status.data) == 1 and status.data[0] is not None and 0 <= status.data[0] <= 255
            and status.data[0] == int(status.data[0])):
        return None
    return int(status.data[0])


def is_incomplete(src):
    """Whether src ends inside a statement."""
    from . import parse
    return parse.is_incomplete(src)


def run(src, write_out=None, write_err=None):
    """Run R source as Rscript does; returns the exit status.  When the host shows figures (the command line:
    host_shows_figures), each page drawn is shown as R shows each, the last one when the program ends, an error's
    end too; where Rscript writes them all to Rplots.pdf."""
    write_out = write_out or sys.stdout.write
    write_err = write_err or sys.stderr.write
    sess = Session(write_out, write_err)
    sess.shows_figures = _HOST_SHOWS_FIGURES[0]
    # (a program prints its values as R's print() does, whatever its figures)
    sess.shows_values = False
    try:
        return _program(sess, src, write_err)
    finally:
        if sess.shows_figures and getattr(sess, "graphics_open", False):
            from .graphics import end_cell
            end_cell(sess)


def _program(sess, src, write_err, error=None):
    """A program or a cell (_run), the memory its parsing takes reserved.  It begins and ends in the state between two
    statements, whatever Stop, which can come in the middle of any clean-up, left undone in this run or the last."""
    running, held = _RUNNING[0], mem._open[0]
    state = sess.top_level()
    if not running:
        mem._open[0] = held = 0
    _RUNNING[0] = running + (sess,)
    try:
        with mem.reserve(0, "character", extra_bytes=len(src) * mem.PARSE_BYTES_PER_CHAR):
            return _run(sess, src, write_err, error)
    except _memguard.SagebrushMemoryError as e:
        text = _memory_text(e)
        if error is not None:
            error[0] = [text.split("\n", 1)[0][len("Error: "):], text]
        write_err(text + "\n")
        return 1
    finally:
        _RUNNING[0] = running
        mem._open[0] = held
        sess.top_level()
        if sess in running:
            sess.put_back(state)


def _run(sess, src, write_err, error=None):
    """error: a one-item list the error is put in, [message, R's text of it], before its text is written.  The
    formatter reads this session's options (scipen) while it runs, and the outer run's again after it, a nested run
    from an output callback included."""
    from . import fmt
    outer = fmt.SESSION_OPTIONS[0]
    fmt.SESSION_OPTIONS[0] = sess.options
    try:
        return _run_statements(sess, src, write_err, error)
    finally:
        fmt.SESSION_OPTIONS[0] = outer


def _run_statements(sess, src, write_err, error):
    def fail(message, text):
        if error is not None:
            error[0] = [message, text]
        write_err(text)
        return 1

    def report(e):
        from .errors import report
        return report(sess, e, fail)
    sess.report = report
    parser = Parser(src)
    while True:
        try:
            expr = parser.statement()
        except ParseError as e:
            from .errors import _error_text
            return fail(e.message, _error_text(e.message.removesuffix("\n"), e.call, scipen=sess.options["scipen"]) + "\n")
        except NotSupported as e:
            return fail(_not_supported(e.what)[len("Error: "):], _not_supported(e.what) + "\n")
        if expr is None:
            return 0
        sess.warnings = [(None, w) for w in parser.warnings]
        failed, aborted = None, False
        try:
            value = sess.evaluate(expr)
            if sess.visible and not (getattr(sess, "shows_values", False) and _shown(sess, value)):
                from .base import print_value
                print_value(sess, value)
        except RError as e:
            failed = e
            if not e.reported:
                try:
                    report(e)
                except NotSupported as n:
                    return fail(_not_supported(n.what)[len("Error: "):], _not_supported(n.what) + "\n")
        except NotSupported as e:
            return fail(_not_supported(e.what)[len("Error: "):], _not_supported(e.what) + "\n")
        except _memguard.SagebrushMemoryError as e:
            text = _memory_text(e)
            return fail(text.split("\n", 1)[0][len("Error: "):], text + "\n")
        except Exit as e:
            # (invokeRestart("abort"): the program ends without a word, but for the warnings pending)
            from .conditions import ABORT
            if e.token is not ABORT.token:
                raise
            aborted = True
        if sess.warnings:
            try:
                from .errors import _warning_lines
                write_err(_warning_lines(sess))
            except NotSupported as e:
                return fail(_not_supported(e.what)[len("Error: "):], _not_supported(e.what) + "\n")
        if failed is not None or aborted:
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
