"""Format letters: a writer (day to text) and a reader (text to day). Steps W and R of BASIS.md."""
import fractions
import re

from ...adapt import NotSupported, RError, reserve
from . import daycount

DAYS = ("Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday")
MONTHS = ("January", "February", "March", "April", "May", "June", "July", "August",
          "September", "October", "November", "December")
MAX_BYTES = 2048
_WHOLE = {"F": "%Y-%m-%d", "T": "%H:%M:%S", "R": "%H:%M"}


_DIGITS = "0123456789"


class Each:
    """J15: make(format) for each of these formats, made when it is asked for. Only the last few different ones are kept, so
    a vector of formats takes no more memory than one long one. A format with an error in it is found at once."""
    KEPT = 1024  # characters

    def __init__(self, formats, make, zone=""):
        self.formats, self.make, self.zone = formats, make, zone
        self.kept, self.size = {}, 0
        # (measured: a letter of a format is a function of some 300 bytes, and %c is seven of them)
        self.held = 1200 * max((len(f) for f in formats if f is not None), default=0)
        with reserve(0, "logical", extra_bytes=self.held):
            for i in range(len(formats)):
                self[i]

    def __len__(self):
        return len(self.formats)

    def __getitem__(self, i):
        f = self.formats[i]
        if f is None:
            return None
        if f not in self.kept:
            self.size += len(f)
            if self.size > self.KEPT:
                self.kept.clear()
                self.size = len(f)
            self.kept[f] = self.make(f)
        return self.kept[f]

    def beyond(self, n):
        """The bytes that n texts written with these formats in turn take beside those of n short strings."""
        many = len(self.formats)
        return self.held + sum(_beyond(f, self.zone) * ((n - i - 1) // many + 1) for i, f in enumerate(self.formats[:n]))


_FIELD = re.compile(r"%[_\-0^#]*([0-9]*)[EO]?(.?)", re.S)
_LONGEST = {"c": 32, "s": 20}


def _beyond(fmt, zone):
    """What the longest text of this format takes beside the reservation of a short string, in bytes."""
    if len(fmt) < 8 and not any("1" <= c <= "9" for c in fmt) and "c" not in fmt and "Z" not in fmt:
        return 0
    size = min(MAX_BYTES, len(fmt) + len(zone) + sum(max(int(width[:4] or 0), len(zone) if letter == "Z" else _LONGEST.get(letter, 11))
                                                     for width, letter in _FIELD.findall(fmt)))
    top = max(fmt, default="")
    return max(0, size - 64 if top < "\x80" else (2 if top < "\U00010000" else 4) * size - 48)


# ---------------------------------------------------------------- writer

class _Day:
    __slots__ = ("n", "y", "m", "d", "k")

    def __init__(self, n):
        self.n = n
        self.y, self.m, self.d, self.k = daycount.civil(n)


# W2-W6, letter: (value, digits, filler). Years before 0: the short year counts up from the century below.
_NUMBERS = {
    "Y": (lambda r: r.y, 1, "0"), "G": (lambda r: daycount.iso_week(r.n)[0], 1, "0"),
    "y": (lambda r: r.y % 100, 2, "0"), "g": (lambda r: daycount.iso_week(r.n)[0] % 100, 2, "0"),
    "C": (lambda r: r.y // 100, 1, "0"),
    "m": (lambda r: r.m, 2, "0"), "d": (lambda r: r.d, 2, "0"), "e": (lambda r: r.d, 2, " "),
    "j": (lambda r: r.k + 1, 3, "0"),
    "u": (lambda r: (r.n + 3) % 7 + 1, 1, "0"), "w": (lambda r: daycount.weekday(r.n), 1, "0"),
    "U": (lambda r: daycount.week_from(r.n, r.k, 0), 2, "0"), "W": (lambda r: daycount.week_from(r.n, r.k, 1), 2, "0"),
    "V": (lambda r: daycount.iso_week(r.n)[1], 2, "0"),
    "H": (lambda r: 0, 2, "0"), "I": (lambda r: 12, 2, "0"), "M": (lambda r: 0, 2, "0"),
    "S": (lambda r: 0, 2, "0"), "k": (lambda r: 0, 2, " "), "l": (lambda r: 12, 2, " "),
    "s": (lambda r: r.n * 86400, 1, " "),
}
_WORDS = {
    "a": lambda r: DAYS[daycount.weekday(r.n)][:3], "A": lambda r: DAYS[daycount.weekday(r.n)],
    "b": lambda r: MONTHS[r.m - 1][:3], "h": lambda r: MONTHS[r.m - 1][:3], "B": lambda r: MONTHS[r.m - 1],
    "p": lambda r: "AM", "P": lambda r: "am",
    "%": lambda r: "%", "n": lambda r: "\n", "t": lambda r: "\t",
}
_SHORTHAND = dict(_WHOLE, D="%m/%d/%y", c="%a %b %e %H:%M:%S %Y", x="%m/%d/%y", X="%H:%M:%S", r="%I:%M:%S %p")
_WITH_E = frozenset("cnprstuxyzCPRTXYZ%")
_WITH_O = frozenset("bdeghjklmnprstuwyzBCGHIMPRSTUVWZ%")
_PIECE = re.compile(r"%([_\-0^#]*)([0-9]*)([EO]?)(.?)", re.S)


def _number_text(n, size, filler):
    """A number in a field; zeros go between the minus sign and the digits."""
    if filler == "0" and n < 0:
        return "-" + str(-n).rjust(size - 1, "0")
    return str(n).rjust(size, filler)


def compile_writer(fmt, zone="UTC"):
    """A list of strings and of functions of a _Day."""
    return [p for p in _writer_pieces(fmt, zone) if p != ""]


def _writer_pieces(fmt, zone):
    out = []
    at = 0
    while True:
        mark = fmt.find("%", at)
        if mark < 0:
            out.append(fmt[at:])
            return out
        out.append(fmt[at:mark])
        hit = _PIECE.match(fmt, mark)
        at = hit.end()
        flags, width, other, letter = hit.groups()
        if len(width) > 4 or int(width or 0) > MAX_BYTES:
            raise RError("a field in the format is wider than 2048", None)
        if other + letter == "OS":
            text, at = _seconds_with_places(fmt, at, flags + width)
            out.append(text)
            continue
        size = int(width or 0)
        # W7: the last of the flags _ - 0 counts; ^ and # stand apart from them.
        fill = next((f for f in reversed(flags) if f in "_-0"), "")
        blank = " " if fill in ("_", "-") else fill
        turn = _low_or_up(flags, letter)
        known = not other or letter in (_WITH_E if other == "E" else _WITH_O)
        if known and letter in _SHORTHAND:
            inner = [p for p in _writer_pieces(_SHORTHAND[letter], zone) if p != ""]
            if "^" in flags:
                inner = [_changed(p, str.upper) for p in inner]
            if size:  # W22: the whole is put into a field
                inner = [lambda r, p=inner, n=size, f=blank or " ": "".join(q if type(q) is str else q(r) for q in p).rjust(n, f)]
            out.extend(inner)
        elif known and letter in _NUMBERS:
            value, digits, usual = _NUMBERS[letter]
            least = size if fill == "-" else max(size, digits)
            out.append(lambda r, v=value, n=least, f=blank or usual: _number_text(v(r), n, f))
        elif known and letter == "z":
            # W9: the sign and the four digits are two fields of their own.
            digits = "0".rjust(size if fill == "-" else max(size, 4), blank or "0")
            out.append("+".rjust(size, blank or " ") + digits)
        elif known and (letter in _WORDS or letter == "Z"):
            word = (lambda r: zone) if letter == "Z" else _WORDS[letter]
            out.append(lambda r, w=word, n=size, f=blank or " ", t=turn: t(w(r)).rjust(n, f))
        else:
            # W12: what isn't a letter of a format stays as it is written.
            text = hit.group(0).upper() if "^" in flags or "#" in flags and letter and letter in "bBh" else hit.group(0)
            out.append(text.rjust(size, blank or " "))


def _seconds_with_places(fmt, at, before):
    """W11: the seconds of midnight with the digits asked for behind %OS, and the place after them."""
    end = at
    while end < len(fmt) and fmt[end] in _DIGITS:
        end += 1
    places = fmt[at:end]
    if before or len(places) > 1 or places > "6":
        raise NotSupported("%OS with anything but one digit from 0 to 6 behind it")
    return "00" + ("." + "0" * int(places) if places not in ("", "0") else ""), end


def _low_or_up(flags, letter):
    """W8."""
    if "#" in flags and letter in ("p", "P", "Z"):
        return str.lower
    return str.upper if letter not in ("P", "Z") and ("^" in flags or "#" in flags) else str


def _changed(piece, turn):
    return turn(piece) if type(piece) is str else lambda r: turn(piece(r))


def write_day(day, pieces):
    r = _Day(day)
    text = "".join(p if type(p) is str else p(r) for p in pieces)
    if len(text) * 4 >= MAX_BYTES:
        size = len(text.encode("utf-8", "surrogatepass"))
        if size > MAX_BYTES:
            raise RError("a formatted date may not be longer than 2048 bytes", None)
    return text


def iso_text(day):
    y, m, d, _ = daycount.civil(day)
    return "%d-%02d-%02d" % (y, m, d)


# ---------------------------------------------------------------- reader

class _NoFit(Exception):
    """The text doesn't fit the format, or a part is out of its range."""


_BLANKS = " \t\n\r\f\v"


def _past_spaces(text, at):
    while text[at:at + 1] == " ":
        at += 1
    return at


def _number(key, most, low, high):
    """R2: spaces, then up to `most` digits; a part that comes twice counts the second time (R22)."""
    def step(text, at, found, notes):
        at = _past_spaces(text, at)
        end = at
        while end < len(text) and end - at < most and text[end] in _DIGITS:
            end += 1
        if end == at or not low <= int(text[at:end]) <= high:
            raise _NoFit
        found.update(key(int(text[at:end])))
        return end
    return step


def _iso_year(text, at, found, notes):
    """R6: all the digits there are, and nothing is done with them."""
    end = at
    while end < len(text) and text[end] in _DIGITS:
        end += 1
    if end == at:
        raise _NoFit
    return end


def _just(name):
    return lambda n: {name: n}


def _full_year(n):
    return {"Y": n, "of_century": None}


def _short_year(n):
    return {"Y": n + (2000 if n <= 68 else 1900), "of_century": n}


def _name(key, table):
    choices = []
    for i, full in enumerate(table):
        choices.append((full.lower(), i))
        choices.append((full[:3].lower(), i))
    choices.sort(key=lambda c: -len(c[0]))

    def step(text, at, found, notes):
        here = text[at:at + 9].lower()
        for word, i in choices:
            if here.startswith(word):
                found.update(key(i))
                return at + len(word)
        raise _NoFit
    return step


def _half(text, at, found, notes):
    word = text[at:at + 2].lower()
    if word not in ("am", "pm"):
        raise _NoFit
    found["half"] = word
    return at + 2


_DECIMAL = re.compile(r"[0-9]+(?:\.[0-9]*)?")


def _fine_seconds(text, at, found, notes):
    """R24: seconds with an optional part behind the point, kept as an exact fraction."""
    hit = _DECIMAL.match(text, _past_spaces(text, at))
    if not hit or not float(hit.group()) <= 61:
        raise _NoFit
    whole, _, part = hit.group().partition(".")
    part = part[:400]  # far below the last digit of a double
    found["S"] = int(whole[-2:]) + fractions.Fraction(int(part or 0), 10 ** len(part))
    return hit.end()


_OFFSET = re.compile(r"([+-])([0-9]{2})([0-9]{2})")


def _offset(text, at, found, notes):
    """R8."""
    hit = _OFFSET.match(text, _past_spaces(text, at))
    if not hit or int(hit.group(3)) > 59:
        raise _NoFit
    away = int(hit.group(2)) * 60 + int(hit.group(3))
    if away > 840:
        if notes is not None:
            notes.append("an offset of more than 14 hours from UTC; the date is missing")
        raise _NoFit
    found["z"] = away if hit.group(1) == "+" else -away
    return hit.end()


def _since_1970(text, at, found, notes):
    """R24."""
    at = end = _past_spaces(text, at)
    if text[at:at + 1] == "-":
        raise NotSupported("reading a negative number of seconds with %s")
    while end < len(text) and text[end] in _DIGITS:
        end += 1
    if end == at:
        raise _NoFit
    if end - at > 30:
        raise NotSupported("reading so long a number of seconds with %s")
    found.update(epoch=int(text[at:end]), by_s=True)
    return end


def _any_blanks(text, at, found, notes):
    while at < len(text) and text[at] in _BLANKS:
        at += 1
    return at


def _literal(ch):
    return _LITERALS.get(ch) or _new_literal(ch)


def _new_literal(ch):
    def step(text, at, found, notes):
        if text[at:at + 1] != ch:
            raise _NoFit
        return at + 1
    return step


_LITERALS = {chr(k): _new_literal(chr(k)) for k in range(33, 127)}  # every format shares them


def _never(text, at, found, notes):
    """R19: a piece of a format that isn't one for reading: no text fits."""
    raise _NoFit


def _zone_name(text, at, found, notes):
    raise RError("%Z can't be used for reading a date", None)


_READ = {
    "Y": _number(_full_year, 4, 0, 9999), "y": _number(_short_year, 2, 0, 99),
    "C": _number(_just("C"), 2, 0, 99),
    "m": _number(lambda n: {"m": n}, 2, 1, 12), "d": _number(lambda n: {"d": n}, 2, 1, 31), "e": _number(lambda n: {"d": n}, 2, 1, 31),
    "j": _number(_just("j"), 3, 1, 366), "M": _number(_just("M"), 2, 0, 59), "S": _number(_just("S"), 2, 0, 61),
    "u": _number(lambda n: {"weekday": n % 7}, 1, 1, 7), "w": _number(_just("weekday"), 1, 0, 6),
    "U": _number(_just("U"), 2, 0, 53), "W": _number(_just("W"), 2, 0, 53),
    "G": _iso_year, "g": _number(lambda n: {}, 2, 0, 99), "V": _number(lambda n: {}, 2, 0, 53),
    "a": _name(_just("weekday"), DAYS), "b": _name(lambda i: {"m": i + 1}, MONTHS),
    "p": _half, "z": _offset, "n": _any_blanks, "t": _any_blanks, "s": _since_1970, "Z": _zone_name, "%": _literal("%"),
}
for _new, _old in ("Aa", "Bb", "hb"):
    _READ[_new] = _READ[_old]
for _new, _tag, _low, _high in (("H", "H", 0, 24), ("k", "H", 0, 24), ("I", "I", 1, 12), ("l", "I", 1, 12)):
    _READ[_new] = _number(lambda n, t=_tag: {"hour": (t, n), "by_" + t: True}, 2, _low, _high)
_READ_WHOLE = dict(_WHOLE, D="%m/%d/%y", x="%y/%m/%d", X="%H:%M:%S", c="%a %b %e %H:%M:%S %Y", r="%I:%M:%S %p")


def compile_reader(fmt):
    """Steps for reading: functions of (text, place, parts found, notes) that return the next place."""
    out = []
    at = 0
    while at < len(fmt):
        ch = fmt[at]
        if ch != "%":
            out.append(_any_blanks if ch in _BLANKS else _literal(ch))
            at += 1
            continue
        letter = fmt[at + 1:at + 2]
        at += 2
        if letter in ("E", "O"):
            allowed = "cCyYxX" if letter == "E" else "deHImMSUVwWy"
            both = letter + fmt[at:at + 1]
            letter = both[1:] if both[1:] in allowed else ""
            at += 1
            if both == "OS":
                if fmt[at:at + 1] and fmt[at] in _DIGITS:
                    raise NotSupported("a digit after %OS in a format for reading")
                out.append(_fine_seconds)
                continue
        if letter in _READ_WHOLE:
            out.extend(compile_reader(_READ_WHOLE[letter]))
        else:
            out.append(_READ.get(letter, _never))
    return out


def scan(text, steps, notes=None):
    """The parts found, or None when the text doesn't fit."""
    found = {}
    at = 0
    try:
        for step in steps:
            at = step(text, at, found, notes)
    except _NoFit:
        return None
    return found


def clock(found):
    """R7: seconds since midnight, or None when there is no such time."""
    letter, h = found.get("hour", ("H", 0))
    m, s = found.get("M", 0), found.get("S", 0)
    if letter == "I":
        h = h % 12 + (12 if found.get("half") == "pm" else 0)
    if h == 24 and (m or s):
        return None
    if s >= 61:  # for %S and %OS alike: the text fits, but a minute has only the seconds 0 to 60
        return None
    return h * 3600 + m * 60 + s


def today():
    """J1: Rill has no clock, so what needs today's date is refused."""
    raise NotSupported("a date that needs today's date (the current clock is nondeterministic)")


def _calendar_day(found):
    """R15, R17, R18, R21-R23: the day that the parts of the date describe, or None when it doesn't exist."""
    y, m, d = found.get("Y"), found.get("m"), found.get("d")
    if "C" in found:
        if found.get("of_century") is None:
            raise NotSupported("the century (%C) without a year of two digits (%y)")
        y = 100 * found["C"] + found["of_century"]
    if y is None or m is None or d is None:
        this = today()[0] if y is None else y
        if "j" in found:
            return _in_year(this, found["j"] - 1)
        weeks = [(found[k], first) for k, first in (("U", 0), ("W", 1)) if k in found]
        if weeks and y is None:
            raise NotSupported("a week (%U, %W) without a year")
        if weeks and "weekday" in found:
            days = {_day_of_week(y, week, found["weekday"], first) for week, first in weeks}
            return days.pop() if len(days) == 1 else None
        if m is not None and d is None:
            return None
        y = this
        d = today()[2] if d is None else d
        m = today()[1] if m is None else m
    return daycount.day_number(y, m, d) if d <= daycount.month_length(y, m) else None


def _in_year(y, k):
    """The day k (from 0) of the year y, or None when the year is shorter or k is before it."""
    return daycount.day_number(y, 1, 1) + k if 0 <= k < 365 + daycount.is_leap(y) else None


def _day_of_week(y, week, weekday, first):
    """R18: week 1 begins on the first weekday `first` of the year; the week before it is week 0."""
    begin = (first - daycount.weekday(daycount.day_number(y, 1, 1))) % 7
    return _in_year(y, begin + 7 * (week - 1) + (weekday - first) % 7)


def _epoch(found):
    """R24."""
    if set(found) - {"epoch", "by_s"}:
        raise NotSupported("seconds since 1970 (%s) beside other parts of a date")
    if found["epoch"] // 86400 > daycount.LAST_DAY:
        raise NotSupported("so many seconds since 1970 (%s)")
    return found["epoch"]


def moment(found):
    """Seconds since 1970 (of UTC) of a text with a time of day, or None."""
    if "z" in found:  # R20: beside an offset the hour decides the day, and only these two ways of giving it are described
        by = [k for k in ("by_H", "by_I", "by_s") if k in found]
        if by not in ([], ["by_H"], ["by_I"]) or ("half" in found) != (by == ["by_I"]):
            raise NotSupported("an offset (%z) beside this way of giving the hour")
    if "epoch" in found:
        return _epoch(found)
    secs = clock(found)
    day = None if secs is None else _calendar_day(found)
    return None if day is None else day * 86400 + secs - found.get("z", 0) * 60


_TIME_ONLY = {"hour", "by_H", "by_I", "M", "S", "half"}


def since_midnight(found):
    """D4, J1: seconds since today's midnight, or None. A text with a time and nothing else needs no date for it."""
    if set(found) <= _TIME_ONLY:
        return clock(found)
    at = moment(found)
    return None if at is None else at - daycount.day_number(*today()) * 86400


def find_day(found):
    """The day that the parts describe, or None when it doesn't exist."""
    if "z" in found or "epoch" in found:
        secs = moment(found)
        return None if secs is None else int(secs // 86400)
    if clock(found) is None:
        return None
    day = _calendar_day(found)
    return None if day is None else day + (found.get("hour") == ("H", 24))
