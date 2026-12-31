"""traceback's FrameSummary and StackSummary and the functions over them, as CPython 3.14's.

(The builtin module traceback, src/runtime/index.ts, takes them from here when one is first used.  They follow
CPython's Lib/traceback.py, PSF licence.  Not here: the columns of an entry from extract_tb, which this runtime doesn't
know, and so the ^^^ lines; colorize; TracebackException.)
"""
import sys

__all__ = ["FrameSummary", "StackSummary", "walk_tb", "walk_stack", "format_list", "print_list"]


def _file_line(filename, lineno):
    """The line of a file, '' when there is none."""
    if lineno < 1:
        return ""
    try:
        with open(filename, encoding="utf-8", errors="replace") as f:
            for i, line in enumerate(f, 1):
                if i == lineno:
                    return line
    except (OSError, ValueError, TypeError):
        pass
    return ""


def _repr(value):
    try:
        return repr(value)
    except Exception:
        return "<local repr() failed>"


class FrameSummary:
    """One entry of a traceback or a stack: filename, lineno, name, line (its text, stripped) and locals (the repr of
    each, or None).  It reads as the tuple (filename, lineno, name, line) too."""

    __slots__ = ("filename", "lineno", "name", "locals", "_line", "_end_lineno", "_colno", "_end_colno", "_unknown")

    def __init__(self, filename, lineno, name, *, lookup_line=True, locals=None, line=None, end_lineno=None, colno=None, end_colno=None, **kwargs):
        self.filename = filename
        self.lineno = lineno
        self.name = name
        self._end_lineno = lineno if end_lineno is None else end_lineno
        self._colno = colno
        self._end_colno = end_colno
        self._unknown = False
        self._line = line
        if lookup_line:
            self.line
        self.locals = {k: _repr(v) for k, v in locals.items()} if locals else None

    def _position(self, name, value):
        if self._unknown:
            raise NotImplementedError(f"{name} of an entry from extract_tb is not known in Sagebrush: only its line, lineno")
        return value

    @property
    def end_lineno(self):
        return self._position("end_lineno", self._end_lineno)

    @property
    def colno(self):
        return self._position("colno", self._colno)

    @property
    def end_colno(self):
        return self._position("end_colno", self._end_colno)

    @property
    def line(self):
        if self._line is None:
            if self.lineno is None:
                return None
            self._line = _file_line(self.filename, self.lineno)
        return self._line.partition("\n")[0].strip()

    def __eq__(self, other):
        if isinstance(other, FrameSummary):
            return self.filename == other.filename and self.lineno == other.lineno and self.name == other.name and self.locals == other.locals
        if isinstance(other, tuple):
            return (self.filename, self.lineno, self.name, self.line) == other
        return NotImplemented

    __hash__ = None

    def __getitem__(self, pos):
        return (self.filename, self.lineno, self.name, self.line)[pos]

    def __iter__(self):
        return iter([self.filename, self.lineno, self.name, self.line])

    def __len__(self):
        return 4

    def __repr__(self):
        return f"<FrameSummary file {self.filename}, line {self.lineno} in {self.name}>"


def walk_tb(tb):
    """The (frame, line number) of each entry of a traceback, the outermost first."""
    while tb is not None:
        yield tb.tb_frame, tb.tb_lineno
        tb = tb.tb_next


def walk_stack(f):
    """The (frame, line number) of a frame and of each one that called it; None: from the caller's."""
    if f is None:
        f = sys._getframe().f_back

    def walk(frame):
        while frame is not None:
            yield frame, frame.f_lineno
            frame = frame.f_back

    return walk(f)


_REPEATED = 3


class StackSummary(list):
    """A list of FrameSummary entries."""

    @classmethod
    def extract(klass, frame_gen, *, limit=None, lookup_lines=True, capture_locals=False):
        """The entries of (frame, line number) pairs, walk_tb's or walk_stack's: the first `limit`, or the last -limit."""
        if limit is None:
            limit = getattr(sys, "tracebacklimit", None)
            if limit is not None and limit < 0:
                limit = 0
        if limit is not None:
            if limit >= 0:
                import itertools
                frame_gen = itertools.islice(frame_gen, limit)
            else:
                import collections
                frame_gen = collections.deque(frame_gen, maxlen=-limit)
        result = klass()
        for f, lineno in frame_gen:
            code = f.f_code
            result.append(FrameSummary(code.co_filename, lineno, code.co_name, lookup_line=lookup_lines,
                                       locals=f.f_locals if capture_locals else None, line=sys._sagebrush_frame_line(f, lineno)))
        return result

    @classmethod
    def from_list(klass, a_list):
        """A StackSummary of FrameSummary entries or (filename, lineno, name, line) tuples."""
        result = StackSummary()
        for frame in a_list:
            if not isinstance(frame, FrameSummary):
                filename, lineno, name, line = frame
                frame = FrameSummary(filename, lineno, name, line=line)
            result.append(frame)
        return result

    def format_frame_summary(self, frame_summary, **kwargs):
        """The text of one entry."""
        if kwargs.get("colorize", False):
            raise NotImplementedError("StackSummary.format(colorize=True) is not supported here")
        filename = frame_summary.filename
        if filename.startswith("<stdin-") and filename.endswith(">"):
            filename = "<stdin>"
        row = [f'  File "{filename}", line {frame_summary.lineno}, in {frame_summary.name}\n']
        if frame_summary.line:
            row.append(f"    {frame_summary.line}\n")
        if frame_summary.locals:
            for name, value in sorted(frame_summary.locals.items()):
                row.append(f"    {name} = {value}\n")
        return "".join(row)

    def format(self, **kwargs):
        """The text of each entry; one repeated more than three times in a row is said once, with how often."""
        result = []
        last = None
        count = 0

        def repeated():
            if count > _REPEATED:
                more = count - _REPEATED
                result.append(f"  [Previous line repeated {more} more time{'s' if more > 1 else ''}]\n")

        for entry in self:
            text = self.format_frame_summary(entry, **kwargs)
            if text is None:
                continue
            this = (entry.filename, entry.lineno, entry.name)
            if None in this or last != this:
                repeated()
                last = this
                count = 0
            count += 1
            if count <= _REPEATED:
                result.append(text)
        repeated()
        return result


def format_list(extracted_list):
    """The text of each entry of a list of FrameSummary entries or tuples."""
    return StackSummary.from_list(extracted_list).format()


def print_list(extracted_list, file=None):
    """Print a list of FrameSummary entries or tuples, to sys.stderr or a file."""
    if file is None:
        file = sys.stderr
    for item in StackSummary.from_list(extracted_list).format():
        print(item, file=file, end="")


def _summary(entries):
    result = StackSummary()
    for filename, lineno, name, line in entries:
        entry = FrameSummary(filename, lineno, name, line=line)
        entry._unknown = True
        result.append(entry)
    return result


def _extract(tb, limit):
    return StackSummary.extract(walk_tb(tb), limit=limit)


for _c in (FrameSummary, StackSummary, walk_tb, walk_stack, format_list, print_list):
    _c.__module__ = "traceback"
del _c
