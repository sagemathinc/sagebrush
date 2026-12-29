"""Units as library(units) writes them: a numerator and a denominator of symbols, [m^2/s], under UDUNITS-2's names.

Units are a pair (up, down), each a tuple of (symbol, power), power > 0 and no symbol twice: m^100000000 is one pair, and
its size is worked out only for a conversion.

A symbol is the text of one unit, "km", with a number before it where one was written, "1000 m", which then counts as one
unit, or a number alone.  What it measures and how large it is comes from lib/_units; its name
from names.py or from install_unit().  Nothing here knows R: what can't be done is a Refused, whose text R prints.

How an identifier is read is what the manual of install_unit() says of UDUNITS-2: as a name, whatever its case, then as a
symbol, then with a prefix taken off.
"""

import fractions
import math
import re

import _units

from .names import LOGARITHMIC, NAMES, PREFIXES


class Refused(Exception):
    """An operation on units that isn't defined, or that isn't done; its text is the error's."""


class Unknown(Refused):
    """A name that is no unit; .name is the name."""

    def __init__(self, name, message):
        Refused.__init__(self, message)
        self.name = name


# (what stands before "since": the length of a month or a year of a calendar isn't one)
_SINCE = re.compile(r"\s*(.*?)\s+(?:since|after|from|ref|@)\s+([+-]?\d{1,4}-\d{1,2}(?:-\d{1,2})?(?:[T\s].*)?)$", re.I | re.S)
_CLOCK = re.compile(r"([+-]?\d{1,4})-(\d{1,2})(?:-(\d{1,2}))?(?:(?:\s+|T)(\d{1,2}):(\d{1,2})(?::(\d{1,2}(?:\.\d*)?))?)?"
                    r"(?:\s*(Z|UTC|GMT|([+-])(\d{1,2})(?::?(\d{2}))?))?\s*$", re.I)
_NUMBER = re.compile(r"(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?")
_IDENTIFIER = re.compile(r"[^\W\d]\w*")
_SIGNS = "°'\"′″%‰℃℉"
_POWERS = {c: d for c, d in zip("⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺", "0123456789-+")}
_LOG2 = fractions.Fraction("0.301029995663981195213738894724493026768189881462108541310")      # (its logarithm to 10)
_LOG = re.compile(r"\b(?:lg|ln|lb|log)\s*\(\s*re\b", re.I)


_OFFSET = re.compile(r"(.*?)\s*(?:@|\b(?:from|after|since|ref)\b)\s*(.*)$", re.S)


# what UDUNITS-2 reads as a prefix and a symbol, the milliphot, the kilophot and the nanomile, and nobody means: refused
MEANT = {"mph": "mi/h", "kph": "km/h", "nmi": "nautical_mile"}


def plural(name):
    if name[-1] == "y" and name[-2:-1] not in ("a", "e", "i", "o", "u", ""):
        return name[:-1] + "ies"
    return name + ("es" if name[-1] in "sxz" or name[-2:] in ("ch", "sh") else "s")


class Entry:
    """One unit under all its names; .key is lib/_units' own for it."""
    __slots__ = ("key", "symbols", "names", "shown", "definition", "source")

    def __init__(self, key, symbols, names, shown, definition, source):
        self.key, self.symbols, self.names = key, symbols, names
        self.shown, self.definition, self.source = shown, definition, source


class _Core(_units.Units):
    """lib/_units' units, read under this session's names."""

    def __init__(self, session, names):
        # (what the database defines by numbers: rad and sr, a bit, the turns of a gilbert)
        _units.Units.__init__(self, names, plain=False, prefixes="all", equate={"A": {}, "S": {}, "D": {}, "W": {}})
        self.session = session

    def lookup(self, name):
        found = self.session.find(name)
        return None if found is None else (found[0], found[1].key)


def _logarithmic(name, byte=""):
    return Refused("%s is a logarithmic unit (a level: decibels, bels), and Sagebrush's units have none: %s"
                   % (name, "for bytes write %s" % byte if byte else
                      "convert the levels to ratios with 10^(x / 10) or 10^(x / 20) first"))


class Names:
    """The units of one R session."""

    def __init__(self):
        rows, source, texts, plain = [], "", {}, _units.Units()
        for line in NAMES.split("\n"):
            if line.startswith("# "):
                source = line[2:]
            elif line:
                text, symbols, names, shown = ([c.strip() for c in line.split("|")] + ["", ""])[:4]
                # (by the table's first name for it: by another one a scale would lose its zero)
                known = plain.lookup(text)
                texts["%s~" % len(rows)] = text if known is None or known[0] else known[1]
                rows.append((text, tuple(symbols.split()), tuple(names.split()), shown, source))
        self.core = _Core(self, texts)
        self.entries, self.by_name, self.by_symbol = [], {}, {}
        for i, (text, symbols, names, shown, source) in enumerate(rows):
            key = _units.Units.lookup(self.core, "%s~" % i)[1]
            pairs = [(n.partition("/")[0], n.partition("/")[2] if "/" in n else plural(n)) for n in names]
            self._add(Entry(key, symbols, tuple(pairs), shown or (symbols[0] if symbols else ""), text, source))
        words = PREFIXES.split()
        self.prefix_names = dict(zip(words[::2], words[::2]))
        self.prefix_symbols = dict(zip(words[1::2], words[::2]))
        self.logarithmic = frozenset(LOGARITHMIC.split())
        # (what install_unit() set aside; what it added: (kind, identifier) -> the entry before, or None)
        self.installed, self.count, self._scales = {}, 0, {}
        self.forget()

    def _add(self, entry):
        self.entries.append(entry)
        for s in entry.symbols:
            self.by_symbol[s] = entry
        for one, many in entry.names:
            for n in (one, many):
                if n:
                    self.by_name.setdefault(n.lower(), entry)

    def forget(self):
        """What was worked out with the names as they were."""
        self._found, self._units, self._opaque, self._kelvins = {}, {}, {}, {}

    # ---------------------------------------------------------------- identifiers

    def find(self, name):
        """(prefix, entry, how it was found: "name" or "symbol", the prefix as written) of an identifier, or None."""
        if name not in self._found:
            self._found[name] = self._find(name)
        return self._found[name]

    def _plain(self, name):
        entry = self.by_name.get(name.lower())
        if entry is not None:
            return entry, "name"
        entry = self.by_symbol.get(name)
        return None if entry is None else (entry, "symbol")

    def _find(self, name):
        here = self._plain(name)
        if here is not None:
            return "", here[0], here[1], ""
        if name in MEANT or name in self.logarithmic:
            return None
        lower = name.lower()
        for table, text in ((self.prefix_names, lower), (self.prefix_symbols, name)):
            for p in sorted(table, key=len, reverse=True):
                if text.startswith(p) and len(p) < len(name):
                    here = self._plain(name[len(p):])
                    if here is not None:
                        return table[p], here[0], here[1], name[:len(p)]
        return None

    def spelled(self, name, symbols=True):
        """The symbol an identifier is shown by: its own, or with symbols the usual one of a unit written by name."""
        found = self.find(name)
        if found is None or not symbols:
            return name
        if found[2] == "symbol" and found[3].lower() not in self.prefix_names:
            # (?install_unit: an alias is for input, the unit keeps its own symbol for output)
            if ("symbol", name[len(found[3]):]) not in self.installed or name[len(found[3]):] == found[1].shown:
                return name
        prefix, entry, _, _ = found
        for s in ((entry.shown,) if entry.shown else ()) + entry.symbols:
            shown = (next(k for k, p in self.prefix_symbols.items() if p == prefix) if prefix else "") + s
            # (a symbol that install_unit() gave another meaning stands for it no more)
            again = self.find(shown)
            if again is not None and (again[0], again[1].key) == (prefix, entry.key):
                return shown
        one = next((one for one, many in entry.names if name.lower().endswith((one.lower(), (many or one).lower()))), None)
        return name if one is None else found[3] + one

    def unknown(self, name, whole=None):
        if name == "pH":
            return Refused("pH is a logarithmic scale, and Sagebrush's units have none: a pH of 7 is an activity of 10^-7, "
                           "set_units(10^-7, mol/L) for the hydrogen ions (picohenries are written picohenry)")
        if name in self.logarithmic or any(name == p + s for p in self.prefix_symbols for s in self.logarithmic):
            return _logarithmic(name, name[:-1] + "byte" if name[-1:] == "B" and name[:-1] in ("", "k", "M", "G", "T", "P") else "")
        hint = ""
        if re.fullmatch(r"[A-Za-zµμ]{0,2}Wh", name):
            hint = " (watt hours are %s*h)" % name[:-1]
        elif name in MEANT:
            hint = " (write %s)" % MEANT[name]
        where = "" if whole is None or whole == name else "In '%s', " % whole
        return Unknown(name, "%s'%s' is not a unit%s; valid_udunits() lists the units, install_unit() defines one"
                       % (where, name, hint))

    # ---------------------------------------------------------------- what a symbol measures

    def unit(self, symbol):
        """lib/_units' Unit of one symbol."""
        if symbol not in self._units:
            self._units[symbol] = self._unit(symbol)
        return self._units[symbol]

    def _unit(self, symbol):
        m = _NUMBER.match(symbol)
        number, name = (_number(m.group()), symbol[m.end():].strip()) if m else (None, symbol)
        if not name:
            return _units.Unit(self.core, (), _units.Factor(number))
        found = self.find(name)
        if found is None:
            # (as_units(check_is_valid = FALSE): a unit of its own, equal to itself only)
            if name not in self._opaque:
                self._opaque[name] = self._define(name, "base")
            key = ("", self._opaque[name])
        else:
            key = found[0], found[1].key
        u = _units.Unit(self.core, [(name, key, 1)])
        return u if number is None else u * number

    def _define(self, name, text):
        self.count += 1
        name = "%s~%d" % (name, self.count)
        row = _units._Row(name, (), (), False, text, "", None)
        self.core._own[name] = row
        try:
            if text != "base":
                self.core._row_value(row)
        except BaseException:
            del self.core._own[name]
            raise
        return "=" + name

    def whole(self, up, down):
        """What a numerator and a denominator measure, a Measure."""
        key = up, down
        if key not in self._units:
            pairs = net(up, down)
            zero = fractions.Fraction(0)
            if self.scales(key):
                zero = self.unit(up[0][0]).zero if len(up) == 1 and not down and up[0][1] == 1 else None
            self._units[key] = Measure(self.size(pairs, key), self.dimension(pairs), zero)
        return self._units[key]

    def dimension(self, pairs):
        """The exponents of the base quantities of a product of powers, only those that aren't 0."""
        out = {}
        for s, n in pairs:
            for k, e in self.unit(s).dimension.items():
                out[k] = out.get(k, 0) + e * n
        return {k: e for k, e in out.items() if e}

    def scales(self, a):
        """The degrees of a scale with a zero of its own among these units, as written."""
        return [name for part in a for s, _ in part for name in self.unit(s).scales()]

    def size(self, pairs, a, b=None):
        """The size of a product of powers of symbols, a Factor; refused where no number of R is as large or as small, for a
        factor between two units where no number times it is one.  a, b: the units the refusal names."""
        sizes = [(self.unit(s).si, n) for s, n in pairs]
        # (exact where that is short; else to 200 binary digits, which round to the same double)
        if sum(abs(n) * (f.q.numerator.bit_length() + f.q.denominator.bit_length() + len(f.constants)) for f, n in sizes) < 1 << 16:
            out = _units.ONE
            for f, n in sizes:
                out = out * f ** n
            m, e = _raised(abs(out.q if out.rational is not None else out.approx()), 1, 64)
        else:
            sign, m, e = 1, 1, 0
            keep = 200 + 2 * max(abs(n).bit_length() for _, n in sizes)
            for f, n in sizes:
                q = f.approx(keep)
                sign = -sign if q < 0 and n % 2 else sign
                m, e = _times((m, e), _raised(abs(q) if n > 0 else 1 / abs(q), abs(n), keep), keep)
            out = None if abs(m.bit_length() + e) > 2200 else _units.Factor(sign * m * fractions.Fraction(2) ** e)
        top = m.bit_length() + e
        if not (-2200 < top < 2200 if b else -1021 < top <= 1024):
            tens = math.floor(top * _LOG2 + fractions.Fraction(math.log10(fractions.Fraction(m, 1 << m.bit_length())) + 1e-12))
            raise Refused("%s is a factor of about 1e%d, which is no number of R's" % (
                "1 [%s] in [%s]" % (write(a), write(b)) if b else "the size of [%s] in base units" % write(a), tens))
        return out

    # ---------------------------------------------------------------- conversion

    def conversion(self, a, b, difference=False):
        """(f, s): x in the units a are f*x + s in b.  difference: x is a difference (the step of seq())."""
        since = since_of(a), since_of(b)
        if since != (None, None):
            return self._between_clocks(a, b, *since)
        up, down = joined(a[0], b[1]), joined(a[1], b[0])
        pairs = net(up, down)
        if self.dimension(pairs):
            raise Refused("cannot convert %s into %s" % (write(a), write(b)))
        zeros = fractions.Fraction(0), fractions.Fraction(0)
        if not difference and (self.scales(a) or self.scales(b)):
            # (a temperature is a point on its scale)
            zeros = tuple(self.unit(c[0][0][0]).zero if c[0] and c[0][0][1] == 1 and len(c[0]) == 1 and not c[1] else
                          None if self.scales(c) else zeros[0] for c in (a, b))
            if None in zeros:
                for c in (a, b):
                    if self.scales(c) and self._mixes(c):
                        raise Refused("cannot convert %s into %s: it has degrees of a scale with a zero of its own (%s) beside "
                                      "another unit of temperature, so a temperature may have been multiplied that is not absolute; "
                                      "convert the temperatures to K before you subtract or multiply them" % (write(a), write(b), self.scales(c)[0]))
                # (degC/m, J/degC: a difference of temperature is all that has a meaning there)
                zeros = fractions.Fraction(0), fractions.Fraction(0)
        f = self.size(pairs, a, b)
        if not zeros[0]:
            return f, -zeros[1]
        if f.rational is None:
            raise Refused("cannot convert %s into %s exactly" % (write(a), write(b)))
        return f, zeros[0] * f.rational - zeros[1]

    def _mixes(self, a):
        """Whether units have two units of temperature, one of them with a zero of its own."""
        return len({key for part in a for s, _ in part for _, key, _ in self.unit(s).items if self.core._key_value(key)[1] == {"K": 1}}) > 1

    def convertible(self, a, b):
        since = [since_of(a) is None, since_of(b) is None]
        if False in since:
            return True not in since
        if self.dimension(net(joined(a[0], b[1]), joined(a[1], b[0]))):
            return False
        try:
            self.conversion(a, b)
        except Refused:
            # (by a factor that is no number of R's, still)
            return not self.scales(a) and not self.scales(b)
        return True

    def temperature(self, a):
        """Whether these measure temperature: K, mK or the degrees of a scale."""
        if a not in self._kelvins:
            never = any(" since " in s for part in a for s, _ in part)
            self._kelvins[a] = not never and self.dimension(net(*a)) == {"K": 1}
        return self._kelvins[a]

    def zero(self, a):
        """Whether these are the degrees of a scale with a zero of its own."""
        return since_of(a) is not None or bool(self.scales(a))

    def same_scale(self, a, b):
        """Whether values in a and b can be added: not temperatures of two scales."""
        return a == b or not (self.zero(a) or self.zero(b)) or self.conversion(a, b)[1] == 0 and self.conversion(a, b)[0] == 1

    def simplified(self, up, down):
        """(up, down, f): what is above and below in convertible units is taken out, and f is what remains of it."""
        a, above, below, out = (up, down), dict(up), dict(down), []

        def take(t, s):
            n = min(above[t], below[s])
            for part, k in ((above, t), (below, s)):
                part[k] -= n
                if not part[k]:
                    del part[k]
            return n
        for s in tuple(below):
            if s in above:
                take(s, s)
        for s in tuple(below):
            unit = self.unit(s)
            for t in () if unit.scales() else tuple(above):
                if s in below and self.unit(t).convertible(unit) and not self.unit(t).scales():
                    n = take(t, s)
                    out += [(t, n), (s, -n)]
        return tuple(above.items()), tuple(below.items()), self.size(net(out), a, (tuple(above.items()), tuple(below.items()))) if out else _units.ONE

    # ---------------------------------------------------------------- times since a moment

    def _between_clocks(self, a, b, since, until):
        if since is None or until is None:
            raise Refused("cannot convert %s into %s: one is a time since a moment, the other isn't" % (write(a), write(b)))
        (step, start), (to, end) = since, until
        f = self.unit(step).factor(self.unit(to))
        return f, (start - end) / self.unit(to).si.rational

    def since(self, text):
        """The symbol of "hours since 1970-01-01 00:00:00", or None for another text; refused where it has no meaning."""
        m = _SINCE.match(text)
        if m is None:
            return None
        step, moment = m.groups()
        up, down = self.read(step)
        if len(up) != 1 or down or self.dimension(up) != {"T": 1}:
            raise Refused("'%s' is no unit of time in '%s'" % (step, text))
        if self.unit(up[0][0]).si.rational is None or self.find(up[0][0]) and self.find(up[0][0])[1].source == "common" and \
                re.search("year|yr|month|eon", up[0][0], re.I):
            raise Refused("'%s' counts months or years, whose lengths differ: count days, or use seq() of a Date" % text)
        moment_of(moment, text)
        return " ".join((step, "since", moment.strip()))

    # ---------------------------------------------------------------- reading

    def read(self, text, strict=False, symbols=True, check=True):
        """(up, down) of a unit's text: m/s^2, kg m-2 s-1, 1000 m."""
        if _LOG.search(text):
            raise _logarithmic(text.strip())
        since = self.since(text)
        if since is not None:
            return one(since)
        return settle(_Reader(self, text, symbols, check).read(), strict)

    def single(self, name, symbols=True, check=True):
        """The symbol of one identifier, nothing of it read as a product."""
        if check and self.find(name) is None:
            raise self.unknown(name)
        return self.spelled(name, symbols)

    def scale(self, definition):
        """What a definition measures, a Measure: the text of a unit, or of a scale, "K @ 273.15", whose zero is so many of
        its own units above that of the unit before the @."""
        m = _OFFSET.match(definition)
        body, start = m.groups() if m else (definition, "0")
        if not re.fullmatch(r"[+-]?%s" % _NUMBER.pattern, start.strip()):
            raise Refused("cannot read the definition '%s'" % definition)
        unit, start = self.whole(*self.read(body)), _number(start.strip())
        if unit.zero is None and (start or unit.dimension == {"K": 1}):
            raise Refused("'%s' multiplies a temperature on a scale with a zero of its own; define the scale by K, as in "
                          "\"K @ 273.15\"" % definition)
        # (in J/degC a degree is a difference)
        return Measure(unit.si, unit.dimension, (unit.zero or 0) + start)

    def scale_symbol(self, text):
        """The symbol of a scale given by its definition, "K @ 273.15", for a conversion: the definition itself."""
        text = " ".join(text.split())
        if text not in self._units:
            unit = self.scale(text)
            key = unit.si, tuple(sorted(unit.dimension.items())), unit.zero
            if key not in self._scales:
                self._scales[key] = self._define("scale", "1")
                self.core._of_id(self._scales[key]).value = unit.si, unit.dimension, unit.zero
            self._units[text] = _units.Unit(self.core, [(text, ("", self._scales[key]), 1)])
        return text

    # ---------------------------------------------------------------- install_unit() and remove_unit()

    def install(self, symbols, definition, names, override=False):
        """install_unit(): the identifiers of the database that were set aside."""
        for n in symbols + names:
            if not (_IDENTIFIER.fullmatch(n) or n in _SIGNS):
                raise Refused("'%s' can't be the name of a unit: letters, digits and _, a letter first" % n)
            if n in ("since", "after", "from", "ref", "per", "PER", "lg", "ln", "lb", "log"):
                raise Refused("'%s' is a word of the unit syntax" % n)
        same = None
        if definition:
            if _LOG.search(definition):
                raise _logarithmic(definition.strip())
            unit = self.scale(definition) if definition.strip() != "unitless" else None
            found = self.find(definition.strip())
            if found is not None and not found[0] and found[1].shown and self._stands(found[1]):
                same = found[1]
            elif unit is not None and unit.dimension:
                same = next((e for e in self.entries if e.shown and self._stands(e) and self._equal(e, unit)), None)
        else:
            unit = None
        def meant(found):
            """Whether what an identifier is read as is what it is to be."""
            if found is None:
                return True
            if unit is None:
                return False
            u = _units.Unit(self.core, [("x", (found[0], found[1].key), 1)])
            return u.dimension == unit.dimension and u.si == unit.si and u.zero == unit.zero
        aside, taken = [], []
        for kind, some in (("symbol", symbols), ("name", names)):
            for n in some:
                found = self.find(n)
                if not meant(found):
                    if n in self.logarithmic and not override:
                        raise _logarithmic(n)
                    mine = found[0] == "" and self._installed_as(n)
                    if not override or mine:
                        size = "" if found[1].definition == "base" else " (%s)" % self.described(found)
                        raise Refused("'%s' is already a unit%s%s" % (n, size,
                                      "; remove it first, with remove_unit()" if mine else ", override = TRUE gives it another meaning"))
                    taken.append(n)
                    aside += [(k, i) for k, i in self._mappings(n) if (k, i) not in aside]
                if kind == "name":
                    # (a name is read whatever its case, and before any symbol: "KG" would stand before kg)
                    shadowed = next((s for s in self._symbols_like(n) if s != n and s not in symbols and not meant(self.find(s))), None)
                    if shadowed is not None:
                        raise Refused("the name '%s' would hide the symbol '%s' of another unit" % (n, shadowed))
        if same is not None:
            entry = same
        else:
            text = "base" if not definition else "1" if unit is None else None
            if text is None:
                # (the size now: what a later install_unit() does to the names in the definition leaves this unit alone)
                key = self._define((symbols + names)[0], "1")
                row = self.core._of_id(key)
                row.value = unit.si, unit.dimension, unit.zero
            else:
                key = self._define((symbols + names)[0], text)
            entry = Entry(key, tuple(symbols), tuple((n, plural(n)) for n in names), symbols[0] if symbols else "",
                          definition or "base", "user")
            self.entries.append(entry)
        for k, i in aside:
            self._put(k, i, None)
        for n in symbols:
            self._put("symbol", n, entry)
        for n in names:
            self._put("name", n.lower(), entry)
            if plural(n).lower() not in self.by_name and plural(n) not in names and self.find(plural(n)) is None:
                self._put("name", plural(n).lower(), entry, n.lower())
        self.forget()
        return taken

    def _put(self, kind, name, entry, of=None):
        table = self.by_name if kind == "name" else self.by_symbol
        if (kind, name) not in self.installed:
            self.installed[kind, name] = (table.get(name), of)
        if entry is None:
            table.pop(name, None)
        else:
            table[name] = entry

    def _take(self, kind, name):
        table = self.by_name if kind == "name" else self.by_symbol
        before, _ = self.installed.pop((kind, name))
        if before is None:
            table.pop(name, None)
        else:
            table[name] = before

    def _installed_as(self, n):
        return self.installed.get(("symbol", n)) is not None and n in self.by_symbol or \
            self.installed.get(("name", n.lower())) is not None and n.lower() in self.by_name

    def _mappings(self, n):
        """What the tables have under this identifier: as a symbol, and as a name with its plural."""
        out = [("symbol", n)] if n in self.by_symbol else []
        return out + ([("name", n.lower())] if n.lower() in self.by_name else [])

    def _symbols_like(self, n):
        lower = n.lower()
        for s in self.by_symbol:
            if lower.endswith(s.lower()):
                if len(s) == len(n):
                    yield s
                for p in self.prefix_symbols:
                    if (p + s).lower() == lower:
                        yield p + s

    def _stands(self, entry):
        return any(self.by_symbol.get(s) is entry for s in entry.symbols)

    def _equal(self, entry, unit):
        f, d, zero = self.core._key_value(("", entry.key))
        return d == unit.dimension and f == unit.si and zero == unit.zero

    def listed(self):
        """[(entry, its symbols, its names)] as they are now: with install_unit()'s aliases, without what was removed or set
        aside."""
        symbols, names = {}, {}
        for s, e in self.by_symbol.items():
            symbols.setdefault(id(e), []).append(s)
        for n, e in self.by_name.items():
            names.setdefault(id(e), set()).add(n)
        out = []
        for e in self.entries:
            mine, spelled = symbols.get(id(e), []), names.pop(id(e), set())
            own = [s for s in e.symbols if s in mine]
            pairs = [(a, b) for a, b in e.names if a.lower() in spelled]
            known = {n.lower() for pair in e.names for n in pair if n}
            # (a plural that install_unit() made of a name isn't one more name)
            more = [n for n in sorted(spelled - known) if self.installed.get(("name", n), (None, None))[1] is None]
            if mine or spelled:
                out.append((e, own + [s for s in mine if s not in own], pairs + [(n, plural(n)) for n in more]))
        return out

    def described(self, found):
        """A unit in base units, for a message: 0.01 m/s^2."""
        u = _units.Unit(self.core, [("x", (found[0], found[1].key), 1)])
        text = base_text(u, self)
        return text or found[1].definition

    def remove(self, symbols, names):
        """remove_unit(): the identifiers install_unit() didn't add."""
        left = []
        for kind, some in (("symbol", symbols), ("name", names)):
            for n in some:
                key = kind, n if kind == "symbol" else n.lower()
                if key not in self.installed or self._current(key) is None:
                    left.append(n)
                    continue
                entry = self._current(key)
                self._take(*key)
                for other in [k for k, (_, of) in self.installed.items() if of is not None and of == key[1] and k[0] == kind]:
                    self._take(*other)
                # (what was set aside for it: every spelling of a name)
                for other in [k for k in self.installed if self._current(k) is None and k[1].lower() == n.lower()]:
                    self._take(*other)
                if entry.source == "user" and entry not in self.by_symbol.values() and entry not in self.by_name.values():
                    self.entries.remove(entry)
        self.forget()
        return left

    def _current(self, key):
        return (self.by_name if key[0] == "name" else self.by_symbol).get(key[1])


# ---------------------------------------------------------------- products of powers

class Measure:
    """What units measure: si, their size in base units; dimension; zero, that of a scale of temperature, None where a
    point on a scale has no meaning."""
    __slots__ = ("si", "dimension", "zero")

    def __init__(self, si, dimension, zero):
        self.si, self.dimension, self.zero = si, dimension, zero


def one(symbol):
    """The units of one symbol."""
    return ((symbol, 1),), ()


def joined(*parts):
    """The product of products of powers, (symbol, power) in the order they come."""
    out = {}
    for part in parts:
        for s, n in part:
            out[s] = powered(out.get(s, 0) + n)
    return tuple(out.items())


def net(up, down=()):
    """[(symbol, power)] of up/down, what is above and below taken out."""
    return [(s, n) for s, n in joined(up, [(s, -n) for s, n in down]) if n]


def power_of(a, n):
    """Units to a whole power."""
    if not n:
        return (), ()
    up, down = (tuple((s, powered(k * abs(n))) for s, k in part) for part in a)
    return (up, down) if n > 0 else (down, up)


def _times(a, b, keep):
    """The product of two numbers m*2^e, m an integer, to `keep` binary digits."""
    m, e = a[0] * b[0], a[1] + b[1]
    more = max(0, m.bit_length() - keep)
    return m >> more, e + more


def _raised(q, n, keep):
    """q^n of a Fraction q > 0 and n >= 0, as m*2^e to about keep - log2(n) binary digits."""
    shift = keep - q.numerator.bit_length() + q.denominator.bit_length()
    base = (q.numerator << shift) // q.denominator if shift >= 0 else q.numerator // (q.denominator << -shift), -shift
    out = 1, 0
    while n:
        if n % 2:
            out = _times(out, base, keep)
        n //= 2
        if n:
            base = _times(base, base, keep)
    return out


# ---------------------------------------------------------------- moments

def moment_of(text, whole):
    """The seconds from 1970-01-01 00:00 UTC to a moment, as a Fraction (no leap seconds, as UDUNITS-2)."""
    m = _CLOCK.match(text.strip())
    if m is None:
        raise Refused("cannot read the moment '%s' in '%s'" % (text, whole))
    year, month, day, hour, minute, second, _, ahead, hours, minutes = m.groups()
    year, month, day, hour, minute = int(year), int(month), int(day or 1), int(hour or 0), int(minute or 0)
    second = fractions.Fraction(second or 0)
    leap = year % 4 == 0 and (year % 100 != 0 or year % 400 == 0)
    if not 1 <= month <= 12 or not 1 <= day <= (31, 29 if leap else 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31)[month - 1] or \
            hour > 23 or minute > 59 or second >= 61:
        raise Refused("'%s' is no date or time in '%s'" % (text, whole))
    if (year, month, day) < (1582, 10, 15):
        raise Refused("a moment before 1582-10-15, the first day of today's calendar, isn't converted: '%s'" % whole)
    # (+5:30, +05:30, +530 and +0530 are one zone)
    hours, minutes = int(hours or 0), int(minutes or 0)
    if hours > 23 or minutes > 59:
        raise Refused("'%s' has no time zone's offset in '%s'" % (text, whole))
    offset = (hours * 60 + minutes) * (-1 if ahead == "-" else 1)
    y, k = (year, month - 3) if month > 2 else (year - 1, month + 9)
    days = 365 * y + y // 4 - y // 100 + y // 400 + (153 * k + 2) // 5 + day - 719469
    return days * 86400 + (hour * 60 + minute - offset) * 60 + second


def since_of(a):
    """(the unit of time, the moment in seconds from 1970) of units like "days since 1970-01-01", or None."""
    up, down = a
    if len(up) != 1 or down or up[0][1] != 1:
        never_since(a)
        return None
    step, found, moment = up[0][0].partition(" since ")
    return (step, moment_of(moment, up[0][0])) if found else None


def never_since(*units):
    """Refuse a product or a power of times since a moment."""
    if any(" since " in s for a in units for part in a for s, _ in part):
        raise Refused("a time since a moment can't be multiplied or divided: subtract the moment first, or drop_units()")


# ---------------------------------------------------------------- writing

def _factor(symbol, n, alone=False):
    # (a number before a symbol belongs to it: (100 km)^2, L/(100 km))
    if " " in symbol and (n != 1 or not alone):
        symbol = "(%s)" % symbol
    return symbol if n == 1 else "%s^%d" % (symbol, n)


def write(a, negative=False, unitless="1"):
    """kg*m^2/s^2; negative: kg*m^2*s^-2."""
    up, down = a
    top = [_factor(s, n, i == 0) for i, (s, n) in enumerate(up)]
    if negative:
        return "*".join(top + [_factor(s, -n) for s, n in down]) or unitless
    below = [_factor(s, n) for s, n in down]
    if not below:
        return "*".join(top) or unitless
    return ("*".join(top) or "1") + "/" + (below[0] if len(below) == 1 else "(%s)" % "*".join(below))


def write_powers(a, unitless="1"):
    """m2 s-1: the powers right after their symbols, negative below the line."""
    out = []
    for symbols, sign in ((a[0], 1), (a[1], -1)):
        for s, n in symbols:
            n *= sign
            s = "(%s)" % s if " " in s and (n != 1 or out) and " since " not in s else s
            # (H2O-1, but H2O^2: a digit after a digit would be read as one number)
            out.append(s if n == 1 else "%s%s%d" % (s, "^" if n > 0 and not s[-1].isalpha() else "", n))
    return " ".join(out) or unitless


def base_text(unit, names):
    """A unit as a number of base units: 0.3048 m; a scale with its zero: K @ 273.15, 5/9 K @ 459.67."""
    number = float(unit.si)
    letters = {"L": "m", "M": "kg", "T": "s", "I": "A", "K": "K", "N": "mol", "J": "cd", "D": "bit", "E": "item", "W": "turn", "C": "euro"}
    up, down = [], []
    for k, e in unit.dimension.items():
        if e.denominator != 1:
            return ""
        (up if e > 0 else down).append((letters.get(k, k.lstrip("=").partition("~")[0]), abs(int(e))))
    text = write((tuple(up), tuple(down)), unitless="")
    size = repr(number)
    size = size[:-2] if size.endswith(".0") else size
    if unit.zero:
        q = unit.si.rational
        size = "" if q == 1 else size if q is None or fractions.Fraction(size) == q else str(q)
        return "%s @ %s" % ((size + " " + text).strip(), _digits(unit.zero))
    return text if number == 1 and text else size + text[1:] if text.startswith("1/") else (size + " " + text).strip()


# ---------------------------------------------------------------- reading

def _is_number(symbol):
    return isinstance(symbol, fractions.Fraction)


def settle(parts, strict=False):
    """(up, down) of [(symbol or number, exponent)] in the order written: a number goes with the symbol after it, unless
    strict."""
    out = []
    for symbol, e in parts:
        if e == 0:
            continue
        if not strict and out and _is_number(out[-1][0]) and not _is_number(symbol) and out[-1][1] == e and abs(e) == 1 and \
                not _NUMBER.match(symbol):
            number = out.pop()[0]
            symbol = symbol if number == 1 else "%s %s" % (_digits(number), symbol)
        elif _is_number(symbol) and symbol == 1:
            continue
        out.append((symbol, e))
    out = [(_digits(symbol) if _is_number(symbol) else symbol, e) for symbol, e in out]
    return joined([(s, e) for s, e in out if e > 0]), joined([(s, -e) for s, e in out if e < 0])


def _number(text):
    """A number as written, exactly."""
    digits, power = _scientific(text)
    if power:
        raise Refused("'%s' is no number of R's" % text)
    return digits


def _scientific(text):
    """(q, k) of a number as written, q*10^k: k is 0 but for a number no double is near to, 1e1000000000."""
    mantissa, _, k = text.lower().partition("e")
    try:
        k = int(k or 0)
        far = abs(k) > 400
        return fractions.Fraction(mantissa if far else text), k if far else 0
    except ValueError:
        raise Refused("cannot read a number of %d digits in a unit" % len(text))


def _whole(text):
    try:
        return powered(int(text))
    except ValueError:
        raise Refused("cannot read a power of %d digits" % len(text))


def powered(n):
    """n, the power of a unit; refused where it has more digits than the numbers of R's have, about."""
    if abs(n) >= 10 ** 300:
        raise Refused("a unit to a power of more than 300 digits")
    return n


def number_to(q, e):
    """[(symbol or number, exponent)] of a number to a power: multiplied out where the result is as short as a number of
    R's can be, else held as a power."""
    if q == 1 or not e:
        return []
    if abs(e) * max(q.numerator.bit_length(), q.denominator.bit_length()) <= 1100:
        return [(q ** e, 1)]
    return [(q, e)]


def _digits(q):
    """A number as text that is read back as the same number."""
    if q.denominator == 1 and abs(q) < 10 ** 15:
        return str(q.numerator)
    n, k = q.denominator, 0
    while n % 10 == 0:
        n, k = n // 10, k + 1
    while n % 2 == 0 or n % 5 == 0:
        n, k = (n // 2 if n % 2 == 0 else n // 5), k + 1
    if n != 1:
        raise Refused("%s in a unit can't be written as a decimal number" % q)
    digits = q * 10 ** k
    digits, k = digits.numerator, -k
    while digits % 10 == 0:
        digits, k = digits // 10, k + 1
    if -3 <= k + len(str(digits)) <= 15 and k <= 0:
        text = str(digits).rjust(1 - k, "0")
        return text[:k] + "." + text[k:] if k else text
    return "%de%d" % (digits, k)


class _Reader:
    """The unit syntax of UDUNITS-2's manual (section 6), without timestamps and logarithms: a product of powers, by
    blanks, *, ., - or ·, quotients by / or per, from left to right; a power is ^2, **2, ² or a number right after a
    symbol."""

    def __init__(self, names, text, symbols, check):
        self.names, self.s, self.i, self.symbols, self.check = names, text, 0, symbols, check

    def fail(self, why=""):
        if not why:
            why = " at character %d" % (self.i + 1) if self.i < len(self.s) else ", which ends too soon"
        raise Refused("cannot read the unit '%s'%s" % (self.s, why))

    def space(self):
        while self.s[self.i:self.i + 1].isspace():
            self.i += 1

    def read(self):
        self.space()
        if self.i == len(self.s):
            return []
        out = self.product()
        if self.i < len(self.s):
            self.fail()
        return out

    def product(self):
        out = self.power(1)
        while True:
            self.space()
            rest = self.s[self.i:]
            if not rest or rest[0] == ")":
                return out
            if rest[0] == "/":
                self.i += 1
                out = out + self.power(-1)
                continue
            if rest[:3].lower() == "per" and rest[3:4].isspace():
                self.i += 3
                out = out + self.power(-1)
                continue
            if rest[0] in "*.·⋅×" and rest[:2] != "**":
                self.i += 1
            elif rest[0] == "-" and rest[1:2].isalpha():
                self.i += 1
            out = out + self.power(1)

    def power(self, sign):
        self.space()
        base = self.basic()
        s, i = self.s, self.i
        while s[i:i + 1].isspace():
            i += 1
        if s[i:i + 2] == "**" or s[i:i + 1] == "^":
            self.i = i + (2 if s[i:i + 2] == "**" else 1)
            self.space()
            m = re.compile(r"\(\s*([+-]?\d+)\s*\)|([+-]?\d+)(?!\.?\d|\s*[eE]\d)").match(s, self.i)
            if m is None:
                self.fail(": a power is a whole number")
            self.i, e = m.end(), _whole(m.group(1) or m.group(2))
        else:
            m = re.compile("[%s]+" % "".join(_POWERS)).match(s, self.i)
            if m is None and s[self.i - 1] == ")":
                # ((100 km)-1, the power right after its base)
                m = re.compile(r"[+-]?\d+(?!\.?\d|\s*[eE]\d)").match(s, self.i)
                if m is None and s[self.i:self.i + 1].isdigit():
                    self.fail(": a power is a whole number")
            if m is None:
                return [(a, sign * e) for a, e in base]
            e = "".join(_POWERS.get(c, c) for c in m.group())
            if not re.fullmatch(r"[+-]?\d+", e):
                self.fail()
            e = _whole(e)
            self.i = m.end()
        out = []
        for a, k in base:
            out += [(q, sign * n) for q, n in number_to(a, k * e)] if _is_number(a) else [(a, sign * k * e)]
        return out

    def basic(self):
        s, i = self.s, self.i
        if s[i:i + 1] == "(":
            self.i += 1
            out = self.product()
            if s[self.i:self.i + 1] != ")":
                self.fail()
            self.i += 1
            # ((100 km) is one symbol)
            up, down = settle(out)
            if len(up) == 1 and not down and up[0][1] == 1 and _NUMBER.match(up[0][0]) and not _NUMBER.fullmatch(up[0][0]):
                return [(up[0][0], 1)]
            return out
        m = _NUMBER.match(s, i)
        if m is not None:
            self.i = m.end()
            q, k = _scientific(m.group())
            if not q:
                self.fail(": a unit can't be zero")
            return [(q, 1)] + ([(fractions.Fraction(10), k)] if k else [])
        if s[i:i + 1] and s[i] in _SIGNS:
            m = _IDENTIFIER.match(s, i + 1) if s[i] == "°" else None
            name = s[i:m.end()] if m and self.names.find(s[i:m.end()]) else s[i]
            self.i += len(name)
        else:
            m = _IDENTIFIER.match(s, i)
            if m is None:
                self.fail()
            name = m.group()
            for c in _POWERS:       # (a superscript digit is a letter to `re`)
                name = name.partition(c)[0]
            self.i += len(name)
        e, found = 1, self.names.find(name)
        if found is None:
            short = name.rstrip("0123456789")
            if short != name and short and (self.names.find(short) is not None or not self.check):
                name, e = short, _whole(name[len(short):])
                if re.match(r"\.\d", s[self.i:]):
                    self.fail()     # (m2.5: neither a product nor a power that can be told apart)
        if e == 1:
            m = re.compile(r"[+-]?\d+").match(s, self.i)
            if m is not None:
                self.i, e = m.end(), _whole(m.group())
        if self.names.find(name) is None and self.check:
            raise self.names.unknown(name, s.strip())
        return [(self.names.spelled(name, self.symbols), e)]
