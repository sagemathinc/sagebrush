"""What an error or a warning needs, loaded at the first of them: the call R shows it under, the frames its "Calls:"
line lists, its text, and the report of an error whose exit expressions a jump leaves."""

import contextlib

from . import fmt
from .eval import (HOLDING, INSIDE_R, MASKS, NESTED_TOO_DEEPLY, PLAIN, Embraced, EnvFrame, MaskScope, NotSupported, RError, Shortened, ValuesCall, _aliased,
                   _AliasCall, _DefaultCall, _is_forcing, is_plain, method_call, plain_error)
from .values import ANONYMOUS, HIDDEN, HIDDEN_CALL, INNER, UNKNOWN, HiddenCall, Lang, RClosure, RVector, ShownCall, Sym

# (the classes of stop()'s error)
ERROR = ("simpleError", "error", "condition")
# the calls the evaluator keeps condition handlers and restarts for (conditions.py)
HANDLING = frozenset(("tryCatch", "withCallingHandlers", "withRestarts"))


def _later(name, sess=None):
    """For a name R, or a package sess (else the running session) has attached, has and Rill doesn't implement yet, the note
    that says so."""
    from .r_names import NAMES
    if name in NAMES:
        return " (R has it: not implemented in Sagebrush yet)"
    if sess is None:
        from . import _RUNNING
        sess = _RUNNING[0][-1] if _RUNNING and _RUNNING[0] else None
    p = package_with(name, sess) if sess is not None else None
    if not p:
        return ""
    from .dplyr.exports import LATER
    return " (%s has it: %s in Sagebrush yet)" % (p, "not implemented" if name in LATER.get(p, ()) else
                                                  "not outside a selection")


def package_with(name, sess):
    """The attached package that exports name where Rill lacks it; None without one."""
    if any(p in ("dplyr", "tidyr", "tibble") for p in sess.attached if isinstance(p, str)):
        from .dplyr.exports import HELPERS, LATER
        for p in sess.attached:
            if isinstance(p, str) and (name in LATER.get(p, ()) or name in HELPERS and p in ("dplyr", "tidyr")):
                return p
    return None


def _lacking(message, name, call=None, sess=None):
    """The error for a name found nowhere.  Where R has it and Rill doesn't, no handler catches the error, as none
    catches a refusal: tryCatch(tapply(1, 1, sum), error = function(e) "no") is a value in R, never "no" here."""
    note = _later(name, sess)
    from .r_names import NAMES
    if note and name not in NAMES and call is not None and message.startswith("could not find function "):
        # (a package's name, so it's attached: another function's error doesn't load dplyr)
        from .dplyr.exports import HELPERS
        if name in HELPERS and (name != "all_of" or not call.args and not is_plain(call)):
            from .dplyr.rlang import outside_selection
            return outside_selection(sess, name, call)
    err = RError(message + note, call)
    err.lacking = bool(note)
    return err


# "Error in <call> : <message>" stays on one line up to this many columns (R 4.5.3,
# rill-tests/errfmt/test_1.R); longer, the message goes on the next line, indented
ERROR_LINE = 73
# "In <call> : <message>", a warning's line, the same up to this many (rill-tests/errfmt/test_2.R)
WARNING_LINE = 75


def _columns(s):
    """The columns of s, one for a character print() would escape (R 4.5.3, rill-tests/str/test_10.R)."""
    return len(s) if s.isascii() else sum(1 if ord(c) < 127 else 1 if fmt.width(c) > 2 else fmt.width(c) for c in s)


def _error_text(message, call, frames=None, scipen=None):
    """R's wording of an error, without the final newline.  frames: the R functions on the stack, outermost
    first; R lists them on a "Calls:" line unless the only one is the call the header names.  A line that would name
    a function R's own code calls (INNER) is left out, as the recorder leaves it out."""
    if frames and HIDDEN in frames or is_hidden(call):
        raise NotSupported("reporting an error inside callCC() as R does (%s)" % message)
    if call is None or is_plain(call):
        return "Error: " + message
    if frames and UNKNOWN in frames:
        raise NotSupported("an error in a handler of an error R's own code raised")
    if fmt.warning_call(call) is None:
        # (a call of values, do.call(data.frame, list(1:2, 1:3)): R shows the function's own source there)
        raise NotSupported("an error in a call made with values")
    head = "Error in %s : " % fmt.deparse_call_line(call, scipen=scipen)
    first = message.split("\n", 1)[0]
    text = head + "\n  " + message if _columns(head + first) > ERROR_LINE else head + message
    if frames and INNER not in frames and not (len(frames) == 1 and getattr(getattr(getattr(call, "shown", None) or call, "fn", None), "name", None) == frames[0]):
        text += "\nCalls: " + (_calls_line(frames) or " -> ".join(frames))
    return text


# (more than a "Calls:" line has room for: each takes four bytes at least)
KEPT_FRAMES = 32
# R's "Calls:" line is elided past this many bytes (options("showNCalls"), 50 by default)
SHOW_N_CALLS = 50


def _calls_line(frames):
    """The frames as R's "Calls:" line lists them (R 4.5.3, observed): taken from the innermost outward while the
    line so far is at most SHOW_N_CALLS bytes; past it, the outermost and " ... " (a -> b -> g -> h -> j -> [<- ->
    [<-.Date -> .Date -> NextMethod is "a ... g -> h -> j -> [<- -> [<-.Date -> .Date -> NextMethod"), even when
    nothing is left out ("with ... with.default -> eval -> eval -> read.csv -> read.table").  A frame already
    shortened by the code that raised the error (a Shortened, "as.Date ... as.Date.numeric", which knew the frames
    it leaves out) begins the line whole when it is the outermost, and gives the line its outermost name when the
    line is shortened further; under other frames (with()'s) only its inner name is listed, and None when the line
    would need the frames it left out.  Any other name is one frame, " ... " in it or not (`a ... b`)."""
    line = ""
    for i in range(len(frames) - 1, -1, -1):
        if len(line.encode("utf-8")) > SHOW_N_CALLS:
            outer = frames[0].split(" ... ", 1)[0] if isinstance(frames[0], Shortened) else frames[0]
            return outer + " ... " + line
        f = frames[i]
        if i and isinstance(f, Shortened):
            f = f.split(" ... ", 1)[1]
        line = f + " -> " + line if line else f
        if i and isinstance(frames[i], Shortened) and len(line.encode("utf-8")) <= SHOW_N_CALLS:
            return None
    return line


def _shown_message(e):
    """The message as the top-level error report shows it: its own final newline ends the line (R 4.5.3: stop("a\\n")
    prints one), and a long one is cut, on a character, to 1000 bytes with "Error: ", or 991 under a call."""
    m = e.message
    if len(m) > 240:
        limit = 993 if e.call is None or is_plain(e.call) else 991
        # (a character is a byte at least)
        b = m[:limit + 1].encode("utf-8", "surrogatepass")
        if len(b) > limit:
            return b[:limit].decode("utf-8", "ignore")
    return m.removesuffix("\n")


def _warning_lines(sess):
    """R's report of a statement's warnings (R 4.5.3): one as "Warning message:", up to ten numbered under "Warning
    messages:", and more than ten only counted (50 or more as "50 or more")."""
    warnings, scipen = sess.warnings, sess.options["scipen"]
    # R's default nwarnings is 50. Quiet statements leave the last reported batch intact.
    # A synthetic call (e.g. do.call with a vector) may have no complete
    # deparse. Keep the warning but omit that call from both reports.
    sess.last_warnings = [(fmt.warning_call(c), m) for c, m in warnings[:50]]
    n = len(warnings)
    if n >= 50:
        return "There were 50 or more warnings (use warnings() to see the first 50)\n"
    if n > 10:
        return "There were %d warnings (use warnings() to see them)\n" % n
    warnings = sess.last_warnings
    if n == 1:
        call, message = warnings[0]
        if call is None:
            return "Warning message:\n%s \n" % message
        head = "In %s : " % fmt.deparse_call_line(call, scipen=scipen)
        if fmt.width(head) + fmt.width(message.split("\n", 1)[0]) > WARNING_LINE:
            return "Warning message:\n%s\n  %s\n" % (head.rstrip(), message)
        return "Warning message:\n%s%s\n" % (head, message)
    out = ["Warning messages:\n"]
    for i, (call, message) in enumerate(warnings, 1):
        if call is None:
            out.append("%d: %s \n" % (i, message))
            continue
        head = "In %s : " % fmt.deparse_call_line(call, scipen=scipen)
        # (a numbered warning wraps 4 columns sooner: fitted to R 4.5.3, "2: In sqrt(<46 letters>) : NaNs produced"
        # stays on one line and one letter more wraps)
        # (display width, not characters: R 4.5.3 keeps "2: In 猫猫猫:3 : <56 chars>" (width 70) on one line)
        # (only the message's first line counts, as for an error: rill-tests/ctrl/test_2.R#switch-factor-no-alternatives)
        if fmt.width(head) + fmt.width(message.split("\n", 1)[0]) > WARNING_LINE - 4:
            out.append("%d: %s\n  %s\n" % (i, head.rstrip(), message))
        else:
            out.append("%d: %s%s\n" % (i, head, message))
    return "".join(out)


def is_hidden(call):
    return call is HIDDEN_CALL or getattr(call, "shown", None) is HIDDEN_CALL


def _alias_frames(e, err):
    if err.frames:
        err.frames = _aliased(e, err.frames)


def _as_method(e, err):
    """An error in a builtin R writes as a dispatching function: its header names the method, and its frames
    are the function's and the method's (R's "Calls: seq -> seq.default")."""
    from .base import METHODS
    frames = METHODS.get(getattr(getattr(e, "fn", None), "name", None))
    if frames is None or getattr(err, "frames", None) is not None:
        return
    if type(e) is _DefaultCall:
        # (called by the user's method, or by the user's own generic: only its own frame)
        frames = frames[-1:]
    if err.call is e:
        err.call = method_call(e, frames[-1])
    err.frames = frames


def warn(sess, message, call, caller):
    """Session.warn(), of a warning suppressWarnings() doesn't drop."""
    if caller is not False and call is None and sess.scopes and not sess.masked():
        from .withdata import in_function, warning_call
        call = None if in_function(sess, sess.scopes) else warning_call(sess)
    if caller is not False and call is None:
        call = context_call(sess, explicit=caller)
        if call is INSIDE_R:
            call = None
    # R 4.5.3 drops a split character in warning(). Builtin diagnostics
    # (e.g. sprintf) fill its remaining bytes with the start of the suffix.
    if len(message) > 250 and len(message.encode("utf-8")) > 1000:
        kept = message.encode("utf-8")[:1000].decode("utf-8", "ignore")
        cut = 1000 - len(kept.encode("utf-8")) if caller is None else 0
        full, message = message, kept + " [... truncated]"[:cut] + " [... truncated]"
    else:
        full = message
    if sess.handlers is not None:
        from .conditions import warned
        if warned(sess, message if caller is None else clipped(full), call, caller is False):
            return
    sess.queue_warning(message, call)


@contextlib.contextmanager
def signalled_after(sess):
    """For a step whose warnings Rill's code puts in R's order, drops or renames in sess.warnings after raising them: a
    handler is given them as they are left there, when the step is done, and before an R error that ends it.  Any other
    end (Stop, a memory limit, a refusal, a function Rill lacks, a jump) goes on as it is: no handler runs after it."""
    if sess.handlers is None:
        yield
        return
    handlers, queued = sess.handlers, sess.warnings
    sess.handlers, sess.warnings = None, []
    error = None
    try:
        yield
    except RError as err:
        if err.lacking:
            raise
        error = err
    finally:
        raised = sess.warnings
        sess.handlers, sess.warnings = handlers, queued
    # (reached only when the step ended, or with an R error: not in the finally above)
    if not handlers[0].suppresses():
        from .conditions import warned
        for call, message in raised:
            if not warned(sess, message, call, False):
                sess.queue_warning(message, call)
    if error is not None:
        raise error


def _running(sess, frame):
    """Whether frame's function is still running, which a promise made in it can outlive (R 4.5.3: f <- function()
    delayedAssign("x", nope, assign.env = globalenv()); f(); x is "Error: object 'nope' not found")."""
    return isinstance(frame, EnvFrame) or any(k[0] in ("closure", "closure_exit") and k[1] is frame
                                              for konts in reversed(sess.stacks) for k in reversed(konts))


# (what a promise's or ..1's error is raised under: the innermost function running, the promise's forcing included, not
# the one the promise was made in: R 4.5.3, g <- function(x) x; f <- function(x = x) g(x); f() is "Error in g(x)",
# rill-tests/closures/test_7803.R)
_INNERMOST = ("promise already under evaluation", "the ... list contains fewer than ")


def call_context(sess, err, konts):
    err.contextualized = True
    err.scipen = sess.options["scipen"]
    if err.message == NESTED_TOO_DEEPLY:
        return
    if err.call is None and not err.no_call and not err.callless and not err.bare:
        if not err.message.startswith("object '") and not (sess.frame is not None and err.message.endswith(
                '" is missing, with no default')):
            # (a missing argument is its own function's: R 4.5.3)
            err.call = _handling_call(konts)
        if err.call is None and err.message.startswith(_INNERMOST) and not sess._in_eval():
            err.call = context_call(sess) or callback_call(sess)
        if err.call is None and sess._in_eval():
            from .evalenv import own_context
            err.call = own_context(sess).call
        elif err.call is None and sess.frame is not None and not sess.frame.left and _running(sess, sess.frame):
            err.call = sess.frame.call
    if isinstance(err.call, ShownCall) and isinstance(err.call.shown, HiddenCall):
        err.call = err.call.shown
    # (the evaluations a builtin tells the frames of, up to the first that doesn't: nested)
    first = last = len(sess.stacks) - 1
    while first in sess.nested:
        first -= 1
    frames = []
    for i in range(max(first, 0), last + 1):
        if i > first:
            frames += sess.nested[i]
        names, whole = frame_names(sess, sess.stacks[i], err if i == last else None)
        frames += names
        if whole:
            # (nor the frames of the code that raised it)
            err.frames = None
            break
    if any(HIDDEN in frame_names(sess, s)[0] for s in sess.stacks[:max(first, 0)]):
        frames.insert(0, HIDDEN)
    if frames:
        frames += err.frames or ()
        if len(frames) > KEPT_FRAMES:
            # (a "Calls:" line shows the outermost and the innermost; each of many errors, raised one in another's exit
            # expression, keeps its own list)
            left = frames[1:-KEPT_FRAMES]
            frames = frames[:1] + [m for m in (HIDDEN, UNKNOWN, INNER) if m in left] + frames[-KEPT_FRAMES:]
        err.frames = frames


def frame_names(sess, konts, err=None):
    """The names of the frames of R's on konts, as its "Calls:" line lists them, and whether it lists none that
    come after."""
    masked = sess._masked(konts)
    frames = []
    outside = None
    for k in konts:
        if k[0] == "environment" and k[2]:
            outside = k
        elif k[0] == "promise" and outside is not None and err is not None and err.call is None:
            # (a promise forced inside with(), without its data: R names no call for a name not found there)
            err.outside = True
        if k[0] in ("closure", "closure_exit"):
            frame = k[1]
            if frame.via_recall:
                frames.append("Recall")
            if frame.s3 is not None:
                frames.extend(frame.s3.via)
            frames.append(getattr((getattr(frame.call, "shown", None) or frame.call).fn, "name", "<Anonymous>"))
        elif k[0] == "recall":
            frames.append("Recall")
        elif masked and _is_forcing(k):
            # (with() places it among the pending calls: pending_calls)
            continue
        elif k[0] == "callback" and k[1].frame_call is not None:
            names = k[1].frame_names
            if names == () and (k[1].frame_call is ANONYMOUS or k[1].frame_call is PLAIN):
                # suppressWarnings hides the handler and everything below it on the Calls line; so do an error
                # and a warning whose calling handler is running (conditions.py).
                return frames, True
            if names is None:
                names = (getattr(k[1].frame_call.fn, "name", "<Anonymous>"),)
            frames.extend(_aliased(k[1].frame_call, names))
    return frames, False


def _handling_call(konts):
    """The frame call of tryCatch(), withCallingHandlers() or withRestarts() running innermost, above any closure:
    the call an error without one of its own names there; or None."""
    for k in reversed(konts):
        if k[0] in ("closure", "closure_exit"):
            return None
        if k[0] == "callback" and k[1].frame_call is not None:
            c = k[1].frame_call
            return c if c is ANONYMOUS or k[1].frame_names and getattr(c.fn, "name", None) in HANDLING else None
    return None


def stop_call(sess):
    """The call stop() names: as R's sys.call(-1), the innermost function running, a promise's forcing included,
    so g <- function(x) x; g(stop("boom")) is "Error in g(stop(\"boom\"))", not the frame the promise is
    evaluated in (R 4.5.3, #16776)."""
    c = context_call(sess, body=False)
    if c is None:
        c = callback_call(sess)
    if c is None and sess.scopes and sess.handlers is not None:
        # (with()'s eval(), which a handler's condition names)
        return ANONYMOUS
    if c is not None:
        # (sapply() and Map() call it from the lapply() or mapply() of their own)
        top = sess.stacks[-1][-1] if sess.stacks[-1] else ("",)
        if top[0] == "callback" and top[1].frame_call is c and top[1].frame_names in (("sapply", "lapply"),
                                                                                     ("Map", "mapply")):
            return ANONYMOUS
        return c
    return sess.frame.call if sess.frame is not None and not sess.frame.left else None


def _mask_depth():
    """The depth of Session.stacks where the running dplyr verb's argument began, 0 outside one."""
    return MASKS[-1][1] if MASKS and MASKS[-1] is not None else 0


def context_call(sess, explicit=False, body=True):
    """The call a builtin's call-less warning is under, as R names it (R 4.5.3, rill-tests/errfmt/test_5.R): the
    innermost function running, a promise's forcing included (f(as.integer("a")) is under f's call), a builtin
    that is a closure in R while its arguments run (mean(as.integer("a"))), or a closure-in-R builtin's frame
    call; None at top level.  A function or builtin a builtin called (lapply()'s FUN,
    do.call("as.integer", ...)) R names by that builtin's own call, which Rill doesn't keep: None there too."""
    if body and not explicit and sess._bodies and sess._bodies[-1] == len(sess.stacks):
        # (a closure-in-R builtin's body is running, with no evaluation inside it since: its warning is its own;
        # stop()'s own body, body False, is looked past)
        return None
    base = sess.scopes[-1][1] if sess.scopes else _mask_depth() if explicit is not False or sess.masked() else 0
    # (a warning in a selection inside a verb's argument is under a call of tidyselect's own)
    selection = explicit is not False and len(HOLDING) > 1 and HOLDING[-1][1] is None
    if selection:
        base = HOLDING[-1][2]
    for i in range(len(sess.stacks) - 1, -1, -1):
        if i < base:
            break
        konts, inner = sess.stacks[i], None
        for k in reversed(konts):
            if explicit is not False and k[0] == "environment" and k[2] and inner == "promise":
                # (a promise forced inside with(): a warning in it is under the call one beside it would be)
                scope, depth = k[2][-1]
                if type(scope) is MaskScope:
                    # (in a dplyr verb's argument: under no call from outside it)
                    base, inner = max(base, depth), k[0]
                    continue
                from .withdata import in_function, warning_call
                if not in_function(sess, k[2]):
                    return warning_call(sess, k[2])
            if k[0] == "environment" and isinstance(k[4], Embraced):
                return k[4].expr if isinstance(k[4].expr, Lang) else None
            inner = k[0]
            if k[0] in ("closure", "closure_exit"):
                # (the call as written: f(), (function() x)(), fs$f(), (h)(), mk()(); a call a builtin made
                # for a callback has a function value, not an expression, and isn't named)
                c = k[1].call
                if isinstance(c, ShownCall) and isinstance(c.shown, HiddenCall):
                    # (a condition's handler, a restart or callCC()'s f: a call R's own code makes)
                    return c.shown
                # (a string: Tailcall("g", 1)'s call, "g"(1))
                if explicit and not isinstance(c.fn, (Sym, Lang, RVector)):
                    # warning() in lapply's FUN names FUN(X[[i]], ...).
                    if isinstance(c, ShownCall) and c.shown is not None:
                        return c.shown
                    raise NotSupported("warning() inside a callback without a recorded call")
                if explicit is not False and isinstance(c.fn, RClosure) and type(c) is not ValuesCall and _mask_depth():
                    # (a dplyr verb's warning names lapply's FUN(X[[i]], ...), and none for across()'s own; the call
                    # another builtin makes isn't known)
                    if type(getattr(c, "shown", None)) is Lang:
                        return c.shown
                    from .dplyr.across import UNNAMED
                    return None if any(c is a for a in UNNAMED) else PLAIN
                return c if isinstance(c.fn, (Sym, Lang, RVector)) else None
            if k[0] == "args" and isinstance(k[1].fn, Sym) and sess._r_closure(k[1].fn.name):
                # (an argument of a builtin that is a closure in R runs in that closure's context: R 4.5.3,
                # f <- function() mean(as.integer("a")) warns in mean(as.integer("a")), sum(...) in f(); through
                # another name, the call as written, g(as.integer("a")))
                if k[1].fn.name == "stop":
                    at = k[5][k[6][k[4] - 1]]
                    if at == "domain" or at is None and k[5].count(None) > 1:
                        return INSIDE_R
                if k[1].fn.name == "warning":
                    _, _, _, _, i, plan, order = k
                    if plan[order[i - 1]] is None and plan.count(None) > 1:
                        return PLAIN
                return getattr(k[1], "written", k[1])
            if k[0] == "args" and isinstance(k[1].fn, Sym) and k[1].fn.name.startswith("dplyr::\0"):
                from .dplyr.mask import forcing_call
                c = forcing_call(k[1], k[6][k[4] - 1], _mask_depth())
                if c is not None:
                    return c
            # Both explicit and coercion warnings name a call of R's own code: none shown. A
            # stop() still names the enclosing call of try itself.
            if explicit is not False and k[0] == "catching" and k[2] is not None:
                return k[2]
            if k[0] == "callback":
                if k[1].frame_call is None and k[1].jump_call is not None:
                    # (a primitive's argument: substitute()'s env, under what is around)
                    continue
                # (a closure-in-R builtin's frame call; another builtin running callbacks, lapply() or do.call()
                # calling as.integer, R names by its own call, which Rill doesn't keep (#11572): no call)
                if explicit is not False and _mask_depth() and (k[1].frame_call is None or len(k[1].frame_names or ()) > 1):
                    # (a dplyr verb's warning, which would name what the builtin calls inside itself: sapply()'s, Map()'s,
                    # Filter()'s)
                    return PLAIN
                return k[1].frame_call
    return PLAIN if selection else None


def callback_call(sess):
    """The frame call of a closure-in-R builtin's callback running innermost, above any closure: or None."""
    for k in reversed(sess.stacks[-1] if sess.stacks else ()):
        if k[0] in ("closure", "closure_exit"):
            return None
        if k[0] == "callback" and k[1].frame_call is not None:
            return k[1].frame_call
    return None


def abandoned(signal):
    """An error, or a jump, whose exit expressions a new error or a jump in one of them leaves: an error nothing
    was to catch has been reported (report_first), where Rill could."""
    if isinstance(signal, RError) and signal.target is None and not signal.reported:
        raise NotSupported("leaving this error's exit expressions by a jump")


def report_first(sess, err):
    """Write an error nothing catches: R does before it runs the exit expressions (R 4.5.3: f <- function() {
    on.exit(message("bye")); stop("a") }; f() writes the error, then bye)."""
    if sess.report is not None and not err.reported and all(i in sess.nested for i in range(1, len(sess.stacks))):
        err.reported = True
        sess.report(err)


def report(sess, err, fail):
    """The top level's (Session.report): err's text, with the warnings pending, to fail(message, text)."""
    # (a package's rlang-style error: its own header and bullets, dplyr/rlang.py's RlangError)
    if err.refusal is not None:
        raise err.refusal
    scipen = sess.options["scipen"] if err.scipen is None else err.scipen
    text = (err.top_level() if hasattr(err, "top_level") else _error_text(_shown_message(err), err.call, err.frames, scipen)) + "\n"
    sess.error_message = text
    if sess.warnings:
        # (a warning raised before the error is reported after it, R 4.5.3: "In addition: Warning message:")
        text += "In addition: " + _warning_lines(sess)
        sess.warnings = []
    return fail(err.message, text)


def own_frame(call):
    """stop()'s frame on the "Calls:" line, which R leaves off when it is named stop, and no other: s <- stop,
    lapply(x, stop)."""
    alias = getattr(call, "alias", "stop")
    return None if alias == "stop" else (alias,)


def stop(sess, call, args):
    """stop(): its arguments' text the message of an error, under the call of the function stop() is called from; a
    condition alone is signalled itself, and ends the program as an error whatever its classes."""
    parts = [v for tag, v in args if tag not in ("call.", "domain")]
    if len(parts) == 1 and type(parts[0]) is not RVector:
        from .conditions import is_condition, stop_condition
        if is_condition(parts[0]):
            raise stop_condition(sess, call, args, parts[0])
    if all(name is None and type(v) is RVector and v.type == "character" and not v.attrs and len(v.data) == 1
           and v.data[0] is not None for name, v in args):
        # (plain strings, the usual call)
        from . import mem
        from .strings import CHAR_BYTES
        with mem.reserve(1, "character", extra_bytes=CHAR_BYTES * sum(len(v.data[0]) for _, v in args)):
            raise _stop_error(sess, call, "".join([v.data[0] for _, v in args]), True)
    from .rare import stop_error
    raise stop_error(sess, call, args)


def clipped(text):
    """The message of stop(text)'s or warning(text)'s condition: its first 8190 bytes, whole characters (R 4.5.3)."""
    if len(text) > 2047 and len(text.encode("utf-8", "surrogatepass")) > 8190:
        return text.encode("utf-8", "surrogatepass")[:8190].decode("utf-8", "ignore")
    return text


def _stop_error(sess, call, text, show_call):
    text = clipped(text)
    where = stop_call(sess) if show_call else None
    if not show_call or where is INSIDE_R or where is ANONYMOUS:
        err = plain_error(text)
        err.no_call = not show_call
    else:
        err = RError(text, where)
    err.depth, err.kind = 2, ERROR
    err.frames = own_frame(call)
    return err


ENTRIES = {"stop": stop}
