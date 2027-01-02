"""Magma mode: try ... catch, and the error objects it gives (type Err).  Loaded when a program first uses one.

rewritten from public sources: the Magma Handbook's chapter on statements (Try statements, Error objects), and
the printed answers of Magma 2.18-5.

A refusal of Sagebrush's own (something it doesn't have yet, a bound it sets) is no error of the program's: catch
doesn't take it, as the program would then go on with an answer Magma doesn't give."""

import re as _re

import _magma as _m


class MErr:
    """An error object: what the program sees of a caught error, or Error(x).  Assigning it to another variable
    shares it, as in Magma.  position and traceback are None when unassigned."""

    def __init__(self, obj, type="Err", position=None, traceback=None, raised=None):
        self.obj, self.type, self.position, self.traceback = obj, type, position, traceback
        self.raised = raised  # (whether an error statement gave it: its text starts "Runtime error: ")

    def _magma_parent(self):
        return _PowerStructure()

    def _text(self):
        """The error as it prints: the calls it ended, its line, and its words."""
        words = _m._str(self.obj)
        return (self.traceback or "") + (self.position or "") + ("Runtime error: " if self.raised else "") + words

    def _get(self, name, pos):
        _attribute(name, "`", pos)
        v = {"Object": self.obj, "Position": self.position, "Traceback": self.traceback, "Type": self.type}[name]
        if v is None:
            raise _m.MagmaError("Attribute '%s' for this object is valid but not assigned" % name, "`", True, pos)
        return v

    def _set(self, name, v, pos):
        if v is _m._DELETE:
            raise _m.MagmaError("LHS is not a record or structure", "delete", False, pos)
        if name not in _ATTRIBUTES:
            raise _m.MagmaError("Bad LHS for indexed assign", ":=", False, pos)
        if name != "Object":
            raise _m.MagmaError("Cannot set this attribute", None, True, pos)
        self.obj = v

    def _assigned(self, name):
        _attribute(name, "assigned ... ` ...", None)
        return name in ("Object", "Type") or (self.position if name == "Position" else self.traceback) is not None


class _PowerStructure:
    """Parent(e), of which Magma shows the name alone."""

    def _magma_str(self):
        return "Power Structure of Err"

    def __eq__(self, other):
        return isinstance(other, _PowerStructure)

    def __hash__(self):
        return 1


_ATTRIBUTES = ("Object", "Position", "Traceback", "Type")


def _attribute(name, where, pos):
    if not isinstance(name, str):
        raise _m.MagmaError("Bad argument types", where, True, pos)
    if name not in _ATTRIBUTES:
        raise _m.MagmaError("Invalid attribute '%s' for this object" % name, where, True, pos)


def error_object(args):
    """Error(x)."""
    if len(args) != 1:
        raise _m._bad_types("Error", args, _m._located("Error"))
    return MErr(args[0], "ErrUser")


# (the kind of an error decides: _m._Fault is taken, _m._Refusal isn't.  Of a plain MagmaError, the older form, its words
# do: what Sagebrush says in its own; Magma's errors begin with a capital and are none of these)
_OWN_WORDS = _re.compile(
    r"not (?:yet )?(?:supported|implemented)|Sagebrush|waits for|unknown structure|too (?:large|many|deep|big|long)"
    r"|more than \d|limit of|not (?:yet|made|known|computed|decided) |can't|bytes|budget|^[a-z]|^\w+: |of a boolean")


# (Magma's own errors that hold such words: numbers past its bounds, and a program's string said back)
_MAGMAS = _re.compile(r"(?:Integer is|Limits are|Argument \d+ \(-?\d+\) is) too large|String \".*\" does not represent an? .*|Unknown verbose flag \".*\"", _re.S)
# (and the two of Magma's that begin with a small letter)
_GRAPH = _re.compile(r"argument \d+ does not yield a pair or a set or sequence of pairs in the map's graph|x cannot be coerced into coefficient ring")
# (what a message quotes is the program's: a name, a string)
_QUOTED = _re.compile(r"\"[^\"]*\"|(?<![A-Za-z])'[^'\n]*'")


def _own(text):
    """Whether text is a refusal in Sagebrush's words, not an error of Magma's."""
    return (_MAGMAS.fullmatch(text) or _GRAPH.fullmatch(text)) is None and _OWN_WORDS.search(_QUOTED.sub("''", text)) is not None


def _words(e):
    """The text of a caught error with the word "Runtime error" (as the report says it), or None for one that catch
    doesn't take."""
    if isinstance(e, UnboundLocalError):
        m = _re.search(r"local variable '([A-Za-z_][A-Za-z0-9_]*)'", str(e))
        return None if m is None else "Runtime error: Variable '%s' has not been initialized\n" % _m._spelled(m.group(1))
    if type(e) is NameError:
        m = _re.search(r"free variable '([A-Za-z_][A-Za-z0-9_]*)'", str(e))  # (read in a sequence's or set's constructor)
        if m:
            return "Runtime error: Variable '%s' has not been initialized\n" % _m._spelled(m.group(1))
        m = _re.match(r"name '([A-Za-z_][A-Za-z0-9_]*)' is not defined", str(e))
        return "Runtime error: Variable '%s' has not been initialized\n" % _m._spelled(m.group(1)) if m and m.group(1) in _m._LOST else None
    if type(e) is not _m._Fault and (type(e) is not _m.MagmaError or getattr(e, "_memory_refusal", False) or _own(str(e))):
        return None
    return "Runtime error%s: %s%s" % (" in " + e.where if e.where else "", e, "\n" if e.blank else "")


def caught(e, pos, f, values):
    """The error object for the exception e that ended a try's statements (pos: its last statement's start; f and
    values: the function the try is in, and its variables), or None if it goes on."""
    if isinstance(e, _m._UserError) and e.at is None:
        return MErr(e.obj, "Err", "", None, True)
    raised = isinstance(e, _m._UserError)
    words = None if raised else _words(e)
    if words is None and not raised:
        return None
    if f is not None:
        _m._frame(e, f, values, pos)
    frames, body, lines = _m._frames(e)
    line, col = e.at if raised else getattr(e, "pos", None) or getattr(e, "_mpos", None) or body or pos
    position = _m._where(line, col, "", lines if frames else None)[1:]
    calls = _m._frames_text(frames)
    return MErr(e.obj if raised else words, e.kind if raised else "Err", position, calls if raised else "\n" + calls, raised)
