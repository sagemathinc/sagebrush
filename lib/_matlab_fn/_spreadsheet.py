"""Excel workbooks for MATLAB mode's spreadsheet functions (files_spreadsheet.py): .xlsx/.xlsm (Office Open XML,
ECMA-376) and .xls (BIFF8), read and written here without Excel.

Written from the published formats: ECMA-376 for the XML parts, PKWARE's APPNOTE for the zip container, and Microsoft's
open specifications [MS-XLS] (records) and [MS-CFB] (the compound file around them).

open_book(bytes) and new_book(kind, names) give a workbook: names, kinds ('worksheet' or another), cells(i), put(i, ...),
add(name), save().  A cell's value is a float, a str, a bool, or one of the classes below; an empty cell isn't there, nor
one that holds an empty text (a formula's result for a cell to look empty): cells(i, blank) puts those in the dict blank,
{(row, column): whether a formula is there}.
A file is changed by replacing cells in it: everything else in it is kept as it is, and what a change would break (an
array formula, a table, a macro project in an .xls file) is refused.
"""

import math
import re
import struct
import zlib

from _matlab import _err


class ErrorValue:
    """#N/A, #DIV/0!, ..."""
    __slots__ = ("text",)

    def __init__(self, text):
        self.text = text


class DateValue:
    """a number whose cell has a date or time format: Excel's serial number"""
    __slots__ = ("x",)

    def __init__(self, x):
        self.x = x


class NotCalculated:
    """a formula whose value isn't in the file, or is marked there as out of date"""
    __slots__ = ()


NA = ErrorValue("#N/A")
NOT_CALCULATED = NotCalculated()


def _bad(why):
    return _err("The spreadsheet file is damaged or not in a format Sagebrush reads (%s)." % why)


# ------------------------------------------------------------------ cell names

def col_name(c):
    """0 -> A, 25 -> Z, 26 -> AA"""
    s = ""
    c += 1
    while c:
        c, r = divmod(c - 1, 26)
        s = chr(65 + r) + s
    return s


def col_index(s):
    n = 0
    for ch in s.upper():
        n = n * 26 + ord(ch) - 64
    return n - 1


_CELL = re.compile(r"\$?([A-Za-z]{1,3})\$?([1-9][0-9]*)")


def cell_index(s):
    """'B3' -> (2, 1), or None"""
    m = _CELL.fullmatch(s)
    return (int(m.group(2)) - 1, col_index(m.group(1))) if m else None


def _ref(s):
    """'A1:C3' or 'A1' -> (r1, c1, r2, c2)"""
    a, _, b = s.partition(":")
    p, q = cell_index(a), cell_index(b or a)
    if p is None or q is None:
        raise _bad("a cell range")
    return min(p[0], q[0]), min(p[1], q[1]), max(p[0], q[0]), max(p[1], q[1])


# (the built-in number formats that show a date or a time: ECMA-376 part 1, SpreadsheetML's numFmt, with
# those of the East Asian locales; 45 to 47 are times)
_DATE_IDS = frozenset(list(range(14, 23)) + list(range(27, 37)) + list(range(45, 48)) + list(range(50, 59)))


def _is_date_format(code):
    # (outside quoted text, escaped characters and [colours, conditions]; [h], [m] and [s] are elapsed times)
    code = re.sub(r'"[^"]*"|\\.|_.|\*.', "", code)
    if re.search(r"\[(h+|m+|s+)\]", code, re.I):
        return True
    code = re.sub(r"\[[^\]]*\]", "", code)
    return not re.search(r"general", code, re.I) and re.search(r"[dmyhs]", code, re.I) is not None


def check_sheet_name(name):
    """the rules of [MS-XLS] 2.4.28 (BoundSheet8)"""
    if not 1 <= len(name) <= 31 or re.search(r"[\x00\x03:\\*?/\[\]]", name) or name[0] == "'" or name[-1] == "'":
        raise _err("'%s' can't be the name of a worksheet: a name has 1 to 31 characters, none of : \\ / ? * [ ], and "
                   "no ' at its ends." % name)


def check_number(x, fn):
    """refuses the finite numbers that a cell doesn't hold: Microsoft's "Excel specifications and limits" has 2.2251E-308 as
    the least positive one, so the denormalized doubles are none"""
    if 0 < abs(x) < 2.2250738585072014e-308:
        raise _err("%s: %g is closer to 0 than the numbers a spreadsheet's cell holds (at least 2.2251e-308): write 0 instead of it."
                   % (fn, x))


def _too_long(v):
    if len(v) > 32767:
        raise _err("A cell of a spreadsheet holds at most 32767 characters, not %d." % len(v))


class Book:
    limits = (1048576, 16384)

    def check(self, r, c):
        if r >= self.limits[0] or c >= self.limits[1]:
            raise _err("The data don't fit: a worksheet of this file format has %d rows and %d columns." % self.limits)

    def find(self, name):
        return self.names.index(name) if name in self.names else None


# ------------------------------------------------------------------ zip

def _unzip(b):
    """[(name, method, crc, size, raw bytes)] by the central directory"""
    end = b.rfind(b"PK\x05\x06")
    if end < 0 or end + 22 > len(b):
        raise _bad("no zip directory")
    n, _, at = struct.unpack("<HII", b[end + 10:end + 20])
    out = []
    for _ in range(n):
        if b[at:at + 4] != b"PK\x01\x02":
            raise _bad("the zip directory")
        flags, method = struct.unpack("<HH", b[at + 8:at + 12])
        crc, csize, size, ln, lx, lc = struct.unpack("<IIIHHH", b[at + 16:at + 34])
        lho = struct.unpack("<I", b[at + 42:at + 46])[0]
        name = b[at + 46:at + 46 + ln]
        try:
            name = name.decode("utf-8")
        except UnicodeDecodeError:
            name = name.decode("latin-1")
        if flags & 1:
            raise _err("The spreadsheet file is encrypted, which is not supported in Sagebrush.")
        if 0xFFFFFFFF in (csize, size, lho) or method not in (0, 8):
            raise _bad("a zip feature it uses")
        a, x = struct.unpack("<HH", b[lho + 26:lho + 30])
        p = lho + 30 + a + x
        out.append((name, method, crc, size, b[p:p + csize]))
        at += 46 + ln + lx + lc
    return out


def _zip(entries):
    # (every entry has the zip format's first date, 1980-01-01: the same cells give the same file)
    body, central, at = [], [], 0
    for name, method, crc, size, raw in entries:
        nm = name.encode("utf-8")
        head = struct.pack("<HHHHHIIIHH", 20, 0x800, method, 0, 33, crc, len(raw), size, len(nm), 0)
        body += [b"PK\x03\x04", head, nm, raw]
        central.append(b"PK\x01\x02" + struct.pack("<H", 20) + head + struct.pack("<HHHII", 0, 0, 0, 0, at) + nm)
        at += 4 + len(head) + len(nm) + len(raw)
    c = b"".join(central)
    n = len(entries)
    return b"".join(body) + c + b"PK\x05\x06" + struct.pack("<HHHHIIH", 0, 0, n, n, len(c), at, 0)


# ------------------------------------------------------------------ XML

_ATTR = re.compile(r"""([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')""")
_IN_TAG = r"""((?:[^>"']|"[^"]*"|'[^']*')*?)"""


def _element(name):
    """a regular expression of an element without another of its name in it: its attributes and content"""
    return re.compile(r"<(?:\w+:)?%s(?=[\s/>])%s(?:/>|>(.*?)</(?:\w+:)?%s\s*>)" % (name, _IN_TAG, name), re.S)


_ROW, _C, _V, _F, _IS, _T, _SI, _RPH = [_element(n) for n in ("row", "c", "v", "f", "is", "t", "si", "rPh")]
_ENT = {"lt": "<", "gt": ">", "amp": "&", "quot": '"', "apos": "'"}


def _attrs(s):
    return {m.group(1): _unxml(m.group(2) if m.group(2) is not None else m.group(3)) for m in _ATTR.finditer(s or "")}


def _entity(m):
    e = m.group(1)
    if e[0] == "#":
        return chr(int(e[2:], 16) if e[1] in "xX" else int(e[1:]))
    return _ENT.get(e, m.group(0))


def _unxml(s):
    return re.sub(r"&(#[xX][0-9a-fA-F]+|#[0-9]+|\w+);", _entity, s) if "&" in s else s


def _string(s):
    """a cell's text: _xHHHH_ stands for a character (ECMA-376 part 1, 22.9.2.19)"""
    s = _unxml(s.replace("\r\n", "\n"))
    return re.sub(r"_x([0-9a-fA-F]{4})_", lambda m: chr(int(m.group(1), 16)), s) if "_x" in s else s


def _xml(s):
    s = s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace('"', "&quot;")
    return s


def _xml_string(s):
    s = re.sub(r"_(?=x[0-9a-fA-F]{4}_)", "_x005F_", s)
    s = re.sub(r"[\x00-\x08\x0b-\x1f\ufffe\uffff]", lambda m: "_x%04X_" % ord(m.group(0)), s)
    return _xml(s)


def _runs(s):
    """the text of an <si> or <is>: its <t>s, without the phonetic ones"""
    if "rPh" in s:
        s = _RPH.sub("", s)
    return _string("".join(m.group(2) or "" for m in _T.finditer(s)))


def _decode(b):
    if b[:2] in (b"\xff\xfe", b"\xfe\xff"):
        t = b.decode("utf-16")
    else:
        m = re.match(rb"""\s*<\?xml[^>]*encoding\s*=\s*["']([\w.-]+)""", b)
        t = b.decode(m.group(1).decode() if m else "utf-8")
    t = t.lstrip("\ufeff")
    if "<!--" in t:
        t = re.sub(r"<!--.*?-->", "", t, flags=re.S)
    if "<![CDATA[" in t:
        t = re.sub(r"<!\[CDATA\[(.*?)\]\]>", lambda m: _xml(m.group(1)), t, flags=re.S)
    return t


_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
_MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
_PREL = "http://schemas.openxmlformats.org/package/2006/relationships"
_CT = "application/vnd.openxmlformats-officedocument.spreadsheetml."
_SHEET_CT = _CT + "worksheet+xml"
_EMPTY_SHEET = _HEAD + '<worksheet xmlns="%s"><sheetData/></worksheet>' % _MAIN


def _number(x):
    return "%d" % x if x == int(x) and abs(x) < 1e15 and (x or str(x)[0] != "-") else repr(x)


class Xlsx(Book):
    def __init__(self, entries):
        self.entries = entries
        self.new = {}        # part -> its text, where it was read or changed
        self.changed = set()
        self.at = {e[0]: k for k, e in enumerate(entries)}
        self.lower = {e[0].lower(): e[0] for e in entries}
        rels = self._rels("")
        wb = [t for ty, t, _ in rels.values() if ty.endswith("/officeDocument")]
        if not wb:
            raise _bad("no workbook in it")
        self.wb = self._part(wb[0])
        if self.wb.lower().endswith(".bin"):
            raise _err("Binary workbooks (.xlsb) are not supported in Sagebrush.")
        text = self._text(self.wb)
        self.rels = self._rels(self.wb)
        self.names, self.kinds, self.parts = [], [], []
        for m in re.finditer(r"<(?:\w+:)?sheet(?=\s)" + _IN_TAG + r"/?>", text):
            a = _attrs(m.group(1))
            rid = [v for k, v in a.items() if k.endswith(":id")]
            if not rid or rid[0] not in self.rels:
                raise _bad("a sheet without its file")
            ty, target, _ = self.rels[rid[0]]
            self.names.append(a.get("name", ""))
            self.kinds.append(ty.rsplit("/", 1)[-1])
            self.parts.append(target)
        self._strings = self._dates = None
        m = re.search(r"<(?:\w+:)?calcPr(?=[\s/>])" + _IN_TAG + "/?>", text)
        self.stale = bool(m) and _attrs(m.group(1)).get("fullCalcOnLoad") in ("1", "true")

    def _part(self, name):
        p = self.lower.get(name.lower())
        if p is None:
            raise _bad("its part %s is missing" % name)
        return p

    def _bytes(self, name):
        _, method, crc, size, raw = self.entries[self.at[name]]
        try:
            b = zlib.decompress(raw, -15) if method else raw
        except zlib.error:
            raise _bad("the part %s" % name)
        if len(b) != size or zlib.crc32(b) != crc:
            raise _bad("the part %s" % name)
        return b

    def _text(self, name):
        if name not in self.new:
            self.new[name] = _decode(self._bytes(name))
        return self.new[name]

    def _set(self, name, text):
        if name not in self.at:
            self.at[name] = len(self.entries)
            self.lower[name.lower()] = name
            self.entries.append(None)
        self.new[name] = text
        self.changed.add(name)

    def _drop(self, name):
        self.changed.discard(name)
        self.entries[self.at.pop(name)] = None
        self.lower.pop(name.lower(), None)
        self.new.pop(name, None)

    @staticmethod
    def _rels_name(part):
        d, _, f = part.rpartition("/")
        return (d + "/" if d else "") + "_rels/" + f + ".rels"

    def _rels(self, part):
        """{id: (type, the part's name, whether it is outside the file)}"""
        rn = self.lower.get(self._rels_name(part).lower())
        out = {}
        if rn is None:
            return out
        base = part.rpartition("/")[0].split("/") if "/" in part else []
        for m in re.finditer(r"<(?:\w+:)?Relationship(?=\s)" + _IN_TAG + "/?>", self._text(rn)):
            a = _attrs(m.group(1))
            t, ext = a.get("Target", ""), a.get("TargetMode") == "External"
            if not ext:
                p = [] if t.startswith("/") else list(base)
                for s in t.split("/"):
                    if s == "..":
                        p = p[:-1]
                    elif s not in ("", "."):
                        p.append(s)
                t = "/".join(p)
            out[a.get("Id", "")] = (a.get("Type", ""), t, ext)
        return out

    def _related(self, kind):
        """the workbook's part of a kind ('/styles'), or None"""
        for ty, t, _ in self.rels.values():
            if ty.endswith(kind) and t.lower() in self.lower:
                return self.lower[t.lower()]

    def _load_shared(self):
        if self._strings is None:
            p = self._related("/sharedStrings")
            self._strings = [_runs(m.group(2) or "") for m in _SI.finditer(self._text(p))] if p else []
            self._dates = set()
            p = self._related("/styles")
            if p:
                t = self._text(p)
                custom = {}
                for m in re.finditer(r"<(?:\w+:)?numFmt(?=\s)" + _IN_TAG + "/?>", t):
                    a = _attrs(m.group(1))
                    custom[a.get("numFmtId")] = _is_date_format(a.get("formatCode", ""))
                xfs = _element("cellXfs").search(t)
                k = 0
                for m in re.finditer(r"<(?:\w+:)?xf(?=[\s/>])" + _IN_TAG + "/?>", xfs.group(2) or "") if xfs else ():
                    f = _attrs(m.group(1)).get("numFmtId", "0")
                    if custom.get(f, int(f) in _DATE_IDS):
                        self._dates.add(str(k))
                    k += 1

    def _sheet(self, i):
        if self.kinds[i] != "worksheet":
            raise _err("The sheet '%s' is not a worksheet: it has no cells." % self.names[i])
        return self._part(self.parts[i])

    def cells(self, i, blank=None):
        text = self._text(self._sheet(i))
        blank = {} if blank is None else blank
        self._load_shared()
        strings, dates, out, r = self._strings, self._dates, {}, -1
        data = _element("sheetData").search(text)
        for row in _ROW.finditer(data.group(2) or "") if data else ():
            r = int(_attrs(row.group(1)).get("r", r + 2)) - 1
            c = -1
            for m in _C.finditer(row.group(2) or ""):
                a = _attrs(m.group(1))
                c = cell_index(a["r"])[1] if "r" in a else c + 1
                body = m.group(2)
                if not body:
                    continue
                t = a.get("t", "n")
                f = _F.search(body)
                at = _attrs(f.group(1)) if f else {}
                if "ref" in at and at.get("t") in ("array", "dataTable"):
                    # (all its cells are the formula's)
                    blank[_ref(at["ref"])[2:]] = True
                if t == "inlineStr":
                    s = _IS.search(body)
                    v = _runs(s.group(2) or "") if s else ""
                else:
                    v = _V.search(body)
                    v = (v.group(2) or "") if v else None
                    # (an empty value is a text's only: for a number it says that there is none)
                    none = v is None or t != "str" and not v.strip()
                    if f and (self.stale or none):
                        out[r, c] = NOT_CALCULATED
                        continue
                    if none:
                        continue
                    if t == "s":
                        v = strings[int(v)]
                    elif t == "str":
                        v = _string(v)
                    elif t == "b":
                        v = v.strip() in ("1", "true")
                    elif t == "e":
                        v = ErrorValue(_unxml(v))
                    elif t == "n":
                        try:
                            v = float(v)
                        except ValueError:
                            raise _bad("the number '%s'" % v[:40])
                        if not math.isfinite(v):
                            raise _err("The spreadsheet's cell %s%d has a number that Sagebrush can't hold." % (col_name(c), r + 1))
                        if a.get("s", "0") in dates:
                            v = DateValue(v)
                    else:
                        raise _err("The spreadsheet has a cell of the type '%s', which is not supported in Sagebrush." % t)
                if v != "" or type(v) is not str:
                    out[r, c] = v
                else:
                    blank[r, c] = f is not None
        for p in [p for p in blank if p in out]:
            del blank[p]
        return out

    def put(self, i, cells, clear=False):
        """sets the cells {(row, column): value, None for an empty one}; clear: the sheet has no others"""
        part = self._sheet(i)
        text = self._text(part)
        if any(ty.endswith(("/table", "/pivotTable")) for ty, _, _ in self._rels(part).values()):
            raise _err("The worksheet '%s' has a table: writing to it is not supported in Sagebrush." % self.names[i])
        m = re.search(r"<sheetData(?:\s[^>]*?)?(?:/>|>(.*?)</sheetData\s*>)", text, re.S)
        if not m:
            raise _err("Writing to this spreadsheet file is not supported in Sagebrush (its XML has a namespace prefix).")
        before, after, inner = text[:m.start()], text[m.end():], m.group(1) or ""
        if clear:
            inner = ""
            after = _element("mergeCells").sub("", after)
        else:
            for f in _F.finditer(inner):
                a = _attrs(f.group(1))
                if "ref" in a and a.get("t") in ("array", "dataTable", "shared"):
                    r1, c1, r2, c2 = _ref(a["ref"])
                    # (of a shared formula, only the cell that has its text matters)
                    if a["t"] == "shared":
                        hit = any(k in cells for k in [(r1, c1)]) and (r1, c1) != (r2, c2)
                    else:
                        hit = any(r1 <= r <= r2 and c1 <= c <= c2 for r, c in cells)
                    if hit:
                        raise _err("Cells of an array or shared formula (%s) can't be overwritten in Sagebrush." % a["ref"])
            for f in re.finditer(r"<mergeCell(?=\s)" + _IN_TAG + "/?>", after):
                r1, c1, r2, c2 = _ref(_attrs(f.group(1))["ref"])
                _merged(cells, r1, c1, r2, c2)
        by_row = {}
        for (r, c), v in cells.items():
            by_row.setdefault(r, {})[c] = v
        rows, r = {}, -1
        for x in _ROW.finditer(inner):
            r = int(_attrs(x.group(1)).get("r", r + 2)) - 1
            if r not in by_row:
                rows[r] = x.group(0) if "r=" in x.group(1) else '<row r="%d"%s>%s</row>' % (r + 1, x.group(1), x.group(2) or "")
                continue
            have, c = {}, -1
            for y in _C.finditer(x.group(2) or ""):
                a = _attrs(y.group(1))
                c = cell_index(a["r"])[1] if "r" in a else c + 1
                have[c] = (a.get("s"), y.group(0) if "r" in a else '<c r="%s%d"%s>%s</c>' % (col_name(c), r + 1, y.group(1), y.group(2) or ""))
            for c, v in by_row.pop(r).items():
                have[c] = (None, self._cell(r, c, v, have[c][0] if c in have else None))
            # (spans is an optional hint of the row's columns)
            attrs = re.sub(r"""\s(?:spans|r)\s*=\s*(?:"[^"]*"|'[^']*')""", "", x.group(1)).rstrip()
            rows[r] = '<row r="%d"%s>%s</row>' % (r + 1, attrs, "".join([have[c][1] for c in sorted(have)]))
        for r, cs in by_row.items():
            t = "".join([self._cell(r, c, cs[c], None) for c in sorted(cs)])
            if t:
                rows[r] = '<row r="%d">%s</row>' % (r + 1, t)
        used = [k for k, v in cells.items() if v is not None]
        d = re.search(r"<dimension\s[^>]*?/>", before)
        if d:
            if used:
                box = [min(r for r, _ in used), min(c for _, c in used), max(r for r, _ in used), max(c for _, c in used)]
                old = _attrs(d.group(0)).get("ref")
                if old and not clear:
                    o = _ref(old)
                    box = [min(box[0], o[0]), min(box[1], o[1]), max(box[2], o[2]), max(box[3], o[3])]
                ref = '<dimension ref="%s%d:%s%d"/>' % (col_name(box[1]), box[0] + 1, col_name(box[3]), box[2] + 1)
                before = before[:d.start()] + ref + before[d.end():]
            elif clear:
                before = before[:d.start()] + '<dimension ref="A1"/>' + before[d.end():]
        self._set(part, "".join([before, "<sheetData>"] + [rows[r] for r in sorted(rows)] + ["</sheetData>", after]))

    @staticmethod
    def _cell(r, c, v, style):
        at = '<c r="%s%d"%s' % (col_name(c), r + 1, "" if style is None else ' s="%s"' % _xml(style))
        if v is None:
            return at + "/>" if style is not None else ""
        if type(v) is str:
            _too_long(v)
            return at + ' t="inlineStr"><is><t xml:space="preserve">%s</t></is></c>' % _xml_string(v)
        if type(v) is ErrorValue:
            return at + ' t="e"><v>%s</v></c>' % _xml(v.text)
        return at + "><v>%s</v></c>" % _number(v)

    def add(self, name):
        """a new empty worksheet at the end"""
        n = 1
        folder = self.wb.rpartition("/")[0]
        folder = folder + "/" if folder else ""
        while (folder + "worksheets/sheet%d.xml" % n).lower() in self.lower:
            n += 1
        part = folder + "worksheets/sheet%d.xml" % n
        wb, rn = self._text(self.wb), self._part(self._rels_name(self.wb))
        ids = [int(_attrs(m.group(1)).get("sheetId", 0)) for m in re.finditer(r"<(?:\w+:)?sheet(?=\s)" + _IN_TAG + "/?>", wb)]
        k = 1
        while "rId%d" % k in self.rels:
            k += 1
        rid = "rId%d" % k
        end = re.search(r"</((?:\w+:)?)sheets\s*>", wb)
        types = self._part("[Content_Types].xml")
        rt, ct = self._text(rn), self._text(types)
        rend, cend = re.search(r"</((?:\w+:)?)Relationships\s*>", rt), re.search(r"</((?:\w+:)?)Types\s*>", ct)
        if not (end and rend and cend):
            raise _bad("its list of sheets")
        self._set(self.wb, wb[:end.start()] + '<%ssheet xmlns:r="%s" name="%s" sheetId="%d" r:id="%s"/>'
                  % (end.group(1), _REL, _xml(name), max(ids + [0]) + 1, rid) + wb[end.start():])
        self._set(rn, rt[:rend.start()] + '<%sRelationship Id="%s" Type="%s/worksheet" Target="/%s"/>'
                  % (rend.group(1), rid, _REL, part) + rt[rend.start():])
        self._set(types, ct[:cend.start()] + '<%sOverride PartName="/%s" ContentType="%s"/>'
                  % (cend.group(1), part, _SHEET_CT) + ct[cend.start():])
        self._set(part, _EMPTY_SHEET)
        self.rels[rid] = (_REL + "/worksheet", part, False)
        self.names.append(name)
        self.kinds.append("worksheet")
        self.parts.append(part)

    def _formulas(self):
        """the values in the file of its formulas may no longer be right: the file says that they are to be calculated"""
        if not any(k == "worksheet" and _F.search(self._text(self._part(p))) for k, p in zip(self.kinds, self.parts)):
            return
        wb = self._text(self.wb)
        m = re.search(r"<((?:\w+:)?)calcPr(?=[\s/>])" + _IN_TAG + r"(/?>)", wb)
        if m:
            a = re.sub(r"""\sfullCalcOnLoad\s*=\s*(?:"[^"]*"|'[^']*')""", "", m.group(2)).rstrip()
            wb = wb[:m.start()] + '<%scalcPr%s fullCalcOnLoad="1"%s' % (m.group(1), a, m.group(3)) + wb[m.end():]
        else:
            # (calcPr's place in CT_Workbook is after these)
            ends = list(re.finditer(r"</((?:\w+:)?)(?:sheets|functionGroups|externalReferences|definedNames)\s*>", wb))
            e = ends[-1]
            wb = wb[:e.end()] + '<%scalcPr fullCalcOnLoad="1"/>' % e.group(1) + wb[e.end():]
        self._set(self.wb, wb)
        # (the order in which Excel calculates, which it makes again: it must not name a cell without a formula)
        chain = self._related("/calcChain")
        if chain:
            self._drop(chain)
            rn = self._part(self._rels_name(self.wb))
            self._set(rn, re.sub(r"<(?:\w+:)?Relationship(?=\s)" + _IN_TAG + "/>",
                                 lambda m: "" if _attrs(m.group(1)).get("Type", "").endswith("/calcChain") else m.group(0),
                                 self._text(rn)))
            types = self._part("[Content_Types].xml")
            self._set(types, re.sub(r"<(?:\w+:)?Override(?=\s)" + _IN_TAG + "/>",
                                    lambda m: "" if _attrs(m.group(1)).get("PartName", "").lower() == "/" + chain.lower() else m.group(0),
                                    self._text(types)))

    def save(self):
        self._formulas()
        out = []
        order = {k: n for n, k in self.at.items()}
        for k, e in enumerate(self.entries):
            n = order.get(k)
            if n is None:
                continue
            if n in self.changed:
                t = re.sub(r"^\s*<\?xml.*?\?>\s*", _HEAD, self.new[n], count=1, flags=re.S)
                b = t.encode("utf-8")
                z = zlib.compressobj(6, zlib.DEFLATED, -15)
                e = (n, 8, zlib.crc32(b), len(b), z.compress(b) + z.flush())
            out.append(e)
        return _zip(out)


def _merged(cells, r1, c1, r2, c2):
    if any(v is not None and r1 <= r <= r2 and c1 <= c <= c2 and (r, c) != (r1, c1) for (r, c), v in cells.items()):
        raise _err("The cells %s%d:%s%d are merged: writing to others of them than the first is not supported in Sagebrush."
                   % (col_name(c1), r1 + 1, col_name(c2), r2 + 1))


def _new_xlsx(names, macro):
    main = "application/vnd.ms-excel.sheet.macroEnabled.main+xml" if macro else _CT + "sheet.main+xml"
    parts = [
        ("[Content_Types].xml", '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
         '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
         '<Default Extension="xml" ContentType="application/xml"/>'
         '<Override PartName="/xl/workbook.xml" ContentType="%s"/>'
         '<Override PartName="/xl/styles.xml" ContentType="%sstyles+xml"/></Types>' % (main, _CT)),
        ("_rels/.rels", '<Relationships xmlns="%s"><Relationship Id="rId1" Type="%s/officeDocument" '
         'Target="xl/workbook.xml"/></Relationships>' % (_PREL, _REL)),
        ("xl/workbook.xml", '<workbook xmlns="%s"><sheets></sheets></workbook>' % _MAIN),
        ("xl/_rels/workbook.xml.rels", '<Relationships xmlns="%s"><Relationship Id="rId1" Type="%s/styles" '
         'Target="styles.xml"/></Relationships>' % (_PREL, _REL)),
        ("xl/styles.xml", '<styleSheet xmlns="%s"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>'
         '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'
         '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
         '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
         '<cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs>'
         '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>' % _MAIN),
    ]
    entries = []
    for n, t in parts:
        b = (_HEAD + t).encode("utf-8")
        entries.append((n, 0, zlib.crc32(b), len(b), b))
    book = Xlsx(entries)
    for n in names:
        book.add(n)
    book.changed.update(n for n, _ in parts)
    for n, _ in parts:
        book._text(n)
    return book


# ------------------------------------------------------------------ compound files ([MS-CFB])

_CFB = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"
_FREE, _END, _FATSECT, _DIFSECT = 0xFFFFFFFF, 0xFFFFFFFE, 0xFFFFFFFD, 0xFFFFFFFC


def _cfb_read(b):
    """(the streams {name: bytes}, whether there are storages in it, the root's class id)"""
    try:
        size = 1 << struct.unpack("<H", b[30:32])[0]
        mini = 1 << struct.unpack("<H", b[32:34])[0]
        nfat, first_dir = struct.unpack("<II", b[44:52])
        cutoff, first_mini, _, at, _ = struct.unpack("<IIIII", b[56:76])

        def sector(k):
            s = b[(k + 1) * size:(k + 2) * size]
            if not s:
                raise _bad("a sector")
            return s

        def ints(s):
            return struct.unpack("<%dI" % (len(s) // 4), s[:len(s) // 4 * 4])

        difat = list(ints(b[76:512]))
        seen = set()
        while at < _DIFSECT and at not in seen:
            seen.add(at)
            s = ints(sector(at))
            difat += s[:-1]
            at = s[-1]
        fat = []
        for k in difat[:nfat]:
            fat += ints(sector(k))

        def chain(k, table, get):
            out, n = [], 0
            while k < _DIFSECT:
                out.append(get(k))
                k = table[k]
                n += 1
                if n > len(table):
                    raise _bad("a chain of sectors")
            return b"".join(out)

        d = chain(first_dir, fat, sector)
        entries = []
        for k in range(0, len(d) - 127, 128):
            e = d[k:k + 128]
            ln, kind = struct.unpack("<HB", e[64:67])
            start, n = struct.unpack("<II", e[116:124])
            entries.append((e[:max(ln - 2, 0)].decode("utf-16-le"), kind, start, n, e[80:96]))
        root = entries[0]
        minis = chain(root[2], fat, sector) if root[3] else b""
        minifat = ints(chain(first_mini, fat, sector))
        streams = {}
        for name, kind, start, n, _ in entries:
            if kind == 2:
                s = chain(start, minifat, lambda k: minis[k * mini:(k + 1) * mini]) if n < cutoff else chain(start, fat, sector)
                if len(s) < n:
                    raise _bad("a stream")
                streams[name] = s[:n]
        return streams, any(e[1] == 1 for e in entries), root[4]
    except (struct.error, IndexError, UnicodeDecodeError):
        raise _bad("the compound file")


def _cfb_write(streams, clsid):
    """a version 3 compound file (512-byte sectors) of streams in its root"""
    pad = lambda s, n: s + b"\0" * (-len(s) % n)
    body, fat, mini, minifat, where = [], [], [], [], {}

    def put(s):
        if not s:
            return _END
        first, n = len(fat), (len(s) + 511) // 512
        body.append(pad(s, 512))
        fat.extend(range(first + 1, first + n))
        fat.append(_END)
        return first

    for name, s in streams.items():
        if len(s) >= 4096:
            where[name] = put(s)
        elif s:
            first, n = len(minifat), (len(s) + 63) // 64
            mini.append(pad(s, 64))
            minifat += list(range(first + 1, first + n)) + [_END]
            where[name] = first
        else:
            where[name] = _END
    ministream = b"".join(mini)
    mini_at = put(ministream)
    n_mini = (len(minifat) + 127) // 128
    minifat_at = put(struct.pack("<%dI" % (n_mini * 128), *(minifat + [_FREE] * (n_mini * 128 - len(minifat)))))
    # (the directory: siblings are a binary tree by the length of the name, then its upper-case letters; 2.6.4 allows
    # every node to be black)
    order = sorted(streams, key=lambda n: (len(n), n.upper()))
    child = {}

    def tree(a, z):
        if a >= z:
            return _FREE
        k = (a + z) // 2
        child[k] = (tree(a, k), tree(k + 1, z))
        return k + 1

    def entry(name, kind, left, right, down, cls, start, size):
        nm = name.encode("utf-16-le")
        return nm + b"\0" * (64 - len(nm)) + struct.pack("<HBBIII", len(nm) + 2 if nm else 0, kind, 1, left, right, down) + cls + b"\0" * 20 + struct.pack("<IQ", start, size)

    top = tree(0, len(order))
    d = [entry("Root Entry", 5, _FREE, _FREE, top, clsid, mini_at, len(ministream))]
    for k, n in enumerate(order):
        d.append(entry(n, 2, child[k][0], child[k][1], _FREE, b"\0" * 16, where[n], len(streams[n])))
    while len(d) % 4:
        d.append(entry("", 0, _FREE, _FREE, _FREE, b"\0" * 16, 0, 0))
    dir_at = put(b"".join(d))
    nfat = ndif = 0
    while True:
        total = len(fat) + nfat + ndif
        f = (total + 127) // 128
        x = (max(f - 109, 0) + 126) // 127
        if (f, x) == (nfat, ndif):
            break
        nfat, ndif = f, x
    fat_at = len(fat)
    dif_at = fat_at + nfat
    fat += [_FATSECT] * nfat + [_DIFSECT] * ndif
    fat += [_FREE] * (nfat * 128 - len(fat))
    difat = list(range(fat_at, fat_at + nfat))
    more = difat[109:]
    body.append(struct.pack("<%dI" % len(fat), *fat))
    for k in range(ndif):
        s = more[k * 127:(k + 1) * 127]
        body.append(struct.pack("<128I", *(s + [_FREE] * (127 - len(s)) + [dif_at + k + 1 if k + 1 < ndif else _END])))
    head = _CFB + b"\0" * 16 + struct.pack("<HHHHH", 0x3E, 3, 0xFFFE, 9, 6) + b"\0" * 6
    head += struct.pack("<IIIIIIIII", 0, nfat, dir_at, 0, 4096, minifat_at, n_mini, dif_at if ndif else _END, ndif)
    head += struct.pack("<109I", *(difat[:109] + [_FREE] * (109 - len(difat[:109]))))
    return head + b"".join(body)


# ------------------------------------------------------------------ BIFF8 ([MS-XLS])

_ERRORS = {0x00: "#NULL!", 0x07: "#DIV/0!", 0x0F: "#VALUE!", 0x17: "#REF!", 0x1D: "#NAME?", 0x24: "#NUM!", 0x2A: "#N/A",
           0x2B: "#GETTING_DATA"}
_BOF, _EOF, _CONTINUE, _BOUNDSHEET, _SST_ID, _EXTSST, _XF, _FORMAT, _TABID = 0x809, 0x0A, 0x3C, 0x85, 0xFC, 0xFF, 0xE0, 0x41E, 0x13D
_DIMENSIONS, _ROW_ID, _INDEX, _DBCELL, _UNCALCED, _MERGE = 0x200, 0x208, 0x20B, 0xD7, 0x5E, 0xE5
_BLANK, _MULBLANK, _RK, _MULRK, _BOOLERR, _NUMBER, _LABELSST, _LABEL, _FORMULA, _STRING = (
    0x201, 0xBE, 0x27E, 0xBD, 0x205, 0x203, 0xFD, 0x204, 0x06, 0x207)
# (what may follow a formula: its text, and the records that a shared or array formula or a data table adds)
_AFTER_FORMULA = (_STRING, 0x4BC, 0x221, 0x236, _CONTINUE)
_TABLE_RECORDS = frozenset((_ROW_ID, _DBCELL, _BLANK, _MULBLANK, _RK, _MULRK, _BOOLERR, _NUMBER, _LABELSST, _LABEL, 0xD6,
                            _FORMULA) + _AFTER_FORMULA)


def _rec(k, data=b""):
    return struct.pack("<HH", k, len(data)) + data


def _records(b, at):
    """[(type, data)] of the substream at a position, its embedded ones (charts) with it"""
    out, depth, n = [], 0, len(b)
    while at + 4 <= n:
        k, ln = struct.unpack("<HH", b[at:at + 4])
        out.append((k, b[at + 4:at + 4 + ln]))
        at += 4 + ln
        if k == _BOF:
            depth += 1
        elif k == _EOF:
            depth -= 1
            if depth == 0:
                return out
    raise _bad("the workbook ends too early")


def _short_text(b, at, wide_count=False):
    """(a ShortXLUnicodeString's, or an XLUnicodeString's, text)"""
    n = struct.unpack("<H", b[at:at + 2])[0] if wide_count else b[at]
    at += 2 if wide_count else 1
    return b[at + 1:at + 1 + 2 * n].decode("utf-16-le", "replace") if b[at] & 1 else b[at + 1:at + 1 + n].decode("latin-1")


def _text_bytes(s):
    """(the count of characters, the flag byte and the characters) of a string"""
    try:
        return len(s), b"\0" + s.encode("latin-1")
    except UnicodeEncodeError:
        w = s.encode("utf-16-le", "surrogatepass")
        return len(w) // 2, b"\1" + w


def _sst(parts):
    """the strings of an SST record and its Continue records: a string that goes on in the next record has a new flag
    byte there (2.5.293)"""
    if not parts:
        return []
    total = struct.unpack("<I", parts[0][4:8])[0]
    k, at, out = 0, 8, []

    def skip(n):
        nonlocal k, at
        while n:
            if at >= len(parts[k]):
                k, at = k + 1, 0
            m = min(n, len(parts[k]) - at)
            at += m
            n -= m

    for _ in range(total):
        if at >= len(parts[k]):
            k, at = k + 1, 0
        p = parts[k]
        n, flags = struct.unpack("<HB", p[at:at + 3])
        at += 3
        runs = ext = 0
        if flags & 8:
            runs = struct.unpack("<H", p[at:at + 2])[0]
            at += 2
        if flags & 4:
            ext = struct.unpack("<I", p[at:at + 4])[0]
            at += 4
        wide, chars = flags & 1, []
        while n:
            if at >= len(parts[k]):
                k, at = k + 1, 1
                wide = parts[k][0] & 1
            p = parts[k]
            m = min(n, (len(p) - at) // (2 if wide else 1))
            if m == 0:
                raise _bad("a text")
            raw = p[at:at + m * (2 if wide else 1)]
            chars.append(raw if wide else raw.decode("latin-1").encode("utf-16-le"))
            at += len(raw)
            n -= m
        out.append(b"".join(chars).decode("utf-16-le", "replace"))
        skip(4 * runs + ext)
    return out


def _sst_records(strings):
    """strings as the data of SST and Continue records (at most 8224 bytes each), without the SST's two counts"""
    out = []
    limit, pieces, size = 8216, [], 0
    for s in strings:
        n, b = _text_bytes(s)
        head, chars, flag = struct.pack("<HB", n, b[0]), b[1:], b[:1]
        if size + 3 + min(len(chars), 4) > limit:
            out.append(b"".join(pieces))
            pieces, size = [], 0
        pieces.append(head)
        size += 3
        while chars:
            m = limit - size
            if flag == b"\1":
                m -= m % 2
                if m < len(chars) and 0xD8 <= chars[m - 1] <= 0xDB:
                    # (never between the two halves of a surrogate pair: some readers decode the pieces one by one)
                    m -= 2
            pieces.append(chars[:m])
            size += len(chars[:m])
            chars = chars[m:]
            if chars:
                out.append(b"".join(pieces))
                pieces, size = [flag], 1
    out.append(b"".join(pieces))
    return out


class Xls(Book):
    limits = (65536, 256)

    def __init__(self, streams, storages, clsid):
        self.streams, self.storages, self.clsid = streams, storages, clsid
        if "EncryptedPackage" in streams:
            raise _err("The spreadsheet file is encrypted, which is not supported in Sagebrush.")
        self.stream = [n for n in streams if n.lower() == "workbook"]
        if not self.stream:
            raise _err("Excel 95 and older .xls files are not supported in Sagebrush." if any(n.lower() == "book" for n in streams)
                       else "The file is not an Excel workbook.")
        b = streams[self.stream[0]]
        self.globals = _records(b, 0)
        if struct.unpack("<H", self.globals[0][1][:2])[0] != 0x600:
            raise _err("Excel 95 and older .xls files are not supported in Sagebrush.")
        if any(k == 0x2F for k, _ in self.globals):
            raise _err("The spreadsheet file is encrypted, which is not supported in Sagebrush.")
        self.names, self.kinds, self.sheets, self.heads = [], [], [], []
        formats, xfs, self.sst = {}, [], []
        last = None
        for k, d in self.globals:
            if k == _BOUNDSHEET:
                self.names.append(_short_text(d, 6))
                self.kinds.append({0: "worksheet", 1: "macrosheet", 2: "chartsheet"}.get(d[5], "module"))
                self.sheets.append(_records(b, struct.unpack("<I", d[:4])[0]))
            elif k == _FORMAT:
                formats[struct.unpack("<H", d[:2])[0]] = _is_date_format(_short_text(d, 2, True))
            elif k == _XF:
                xfs.append(struct.unpack("<H", d[2:4])[0])
            elif k == _SST_ID or k == _CONTINUE and last == _SST_ID:
                self.sst.append(d)
                k = _SST_ID
            last = k
        self.dates = {k for k, f in enumerate(xfs) if formats.get(f, f in _DATE_IDS)}
        self.strings = _sst(self.sst)
        self.count = len(self.strings)
        self.known = {}
        self.dirty = False

    def _sheet(self, i):
        if self.kinds[i] != "worksheet":
            raise _err("The sheet '%s' is not a worksheet: it has no cells." % self.names[i])
        return self.sheets[i]

    @staticmethod
    def _table(recs):
        """the positions between which the sheet's cells are: from its first record of one, or where that would be, before
        the drawings (0xEC, 0x5D, 0x1B6), the notes (0x1C) and the window (0x23E)"""
        depth = 0
        for k, (t, _) in enumerate(recs):
            depth += (t == _BOF) - (t == _EOF)
            if depth == 1 and t in _TABLE_RECORDS and t != _CONTINUE:
                z = k
                while recs[z][0] in _TABLE_RECORDS:
                    z += 1
                return k, z
            if depth == 0 or depth == 1 and t in (0xEC, 0x5D, 0x1B6, 0x1C, 0x23E):
                return k, k

    def cells(self, i, blank=None):
        recs = self._sheet(i)
        blank = {} if blank is None else blank
        stale = any(k == _UNCALCED for k, _ in recs)
        a, z = self._table(recs)
        out, dates, strings = {}, self.dates, self.strings
        text_at = None

        def number(r, c, xf, v):
            out[r, c] = DateValue(v) if xf in dates else v

        for k, d in recs[a:z]:
            if k == _NUMBER:
                r, c, xf, v = struct.unpack("<HHHd", d[:14])
                number(r, c, xf, v)
            elif k == _RK:
                r, c, xf, v = struct.unpack("<HHHI", d[:10])
                number(r, c, xf, _rk(v))
            elif k == _MULRK:
                r, c = struct.unpack("<HH", d[:4])
                for j in range((len(d) - 6) // 6):
                    xf, v = struct.unpack("<HI", d[4 + 6 * j:10 + 6 * j])
                    number(r, c + j, xf, _rk(v))
            elif k == _LABELSST:
                r, c, _, v = struct.unpack("<HHHI", d[:10])
                if v >= len(strings):
                    raise _bad("a text")
                out[r, c] = strings[v]
            elif k in (_LABEL, 0xD6):
                r, c = struct.unpack("<HH", d[:4])
                out[r, c] = _short_text(d, 6, True)
            elif k == _BOOLERR:
                r, c, _, v, e = struct.unpack("<HHHBB", d[:8])
                out[r, c] = _error(v) if e else bool(v)
            elif k == _FORMULA:
                r, c, xf = struct.unpack("<HHH", d[:6])
                v = d[6:14]
                if stale:
                    out[r, c] = NOT_CALCULATED
                elif v[6:] != b"\xff\xff":
                    number(r, c, xf, struct.unpack("<d", v)[0])
                elif v[0] == 0:
                    # (its text is in the String record after it)
                    out[r, c] = NOT_CALCULATED
                    text_at = (r, c)
                elif v[0] == 1:
                    out[r, c] = bool(v[2])
                elif v[0] == 2:
                    out[r, c] = _error(v[2])
                elif v[0] == 3:
                    # (an empty text, by FormulaValue)
                    blank[r, c] = True
                else:
                    out[r, c] = NOT_CALCULATED
            elif k == _STRING and text_at is not None:
                n = struct.unpack("<H", d[:2])[0]
                if len(d) < 3 + n * (1 + (d[2] & 1)):
                    raise _err("A formula's text in this .xls file is too long for Sagebrush.")
                out[text_at] = _short_text(d, 0, True)
                if not out[text_at]:
                    blank[text_at] = True
                text_at = None
        for p in [p for p, v in out.items() if type(v) is str and v == ""]:
            del out[p]
            blank.setdefault(p, False)
        return out

    def _text_index(self, s):
        if not self.known:
            for k, t in enumerate(self.strings):
                self.known.setdefault(t, k)
        k = self.known.get(s)
        if k is None:
            k = self.known[s] = len(self.strings)
            self.strings.append(s)
        return k

    def put(self, i, cells, clear=False):
        recs = self._sheet(i)
        if self.storages:
            raise _err("This .xls file has macros or embedded objects: writing to it is not supported in Sagebrush.")
        a, z = self._table(recs)
        table, tail = recs[a:z], recs[z:]
        rows, have, cur = {}, {}, None
        if clear:
            table = []
            tail = [x for x in tail if x[0] != _MERGE]
        for k, d in tail:
            if k == _MERGE:
                for j in range(struct.unpack("<H", d[:2])[0]):
                    r1, r2, c1, c2 = struct.unpack("<HHHH", d[2 + 8 * j:10 + 8 * j])
                    _merged(cells, r1, c1, r2, c2)
        for k, d in table:
            if k == _ROW_ID:
                rows[struct.unpack("<H", d[:2])[0]] = d
            elif k in (_DBCELL,):
                pass
            elif k in _AFTER_FORMULA:
                if cur is None:
                    raise _bad("a cell")
                cur.append((k, d))
            elif k in (_MULRK, _MULBLANK):
                r, c = struct.unpack("<HH", d[:4])
                w = 6 if k == _MULRK else 2
                for j in range((len(d) - 6) // w):
                    have.setdefault(r, {})[c + j] = [(_RK if w == 6 else _BLANK, struct.pack("<HH", r, c + j) + d[4 + w * j:4 + w * (j + 1)])]
            else:
                r, c = struct.unpack("<HH", d[:4])
                cur = have.setdefault(r, {})[c] = [(k, d)]
        for (r, c), v in cells.items():
            row = have.setdefault(r, {})
            old = row.get(c)
            xf = 15
            if old:
                k, d = old[0]
                xf = struct.unpack("<H", d[4:6])[0]
                # (a formula that begins with PtgExp or PtgTbl is one of an array's, a shared formula's or a data table's)
                if k == _FORMULA and (len(old) > 1 and any(x[0] in (0x4BC, 0x221, 0x236) for x in old) or d[22:23] in (b"\1", b"\2")):
                    raise _err("Cells of an array or shared formula (%s%d) can't be overwritten in Sagebrush." % (col_name(c), r + 1))
            at = struct.pack("<HHH", r, c, xf)
            if v is None:
                if xf == 15:
                    row.pop(c, None)
                else:
                    row[c] = [(_BLANK, at)]
            elif type(v) is str:
                _too_long(v)
                row[c] = [(_LABELSST, at + struct.pack("<I", self._text_index(v)))]
            elif type(v) is ErrorValue:
                row[c] = [(_BOOLERR, at + bytes([[n for n, t in _ERRORS.items() if t == v.text][0], 1]))]
            else:
                row[c] = [(_NUMBER, at + struct.pack("<d", v))]
        # (row blocks: the Row records of 32 rows, then their cells; 2.2.1)
        have = {r: cs for r, cs in have.items() if cs}
        out = []
        every = sorted(set(rows) | set(have))
        blocks = {}
        for r in every:
            blocks.setdefault((r - every[0]) // 32, []).append(r)
        for b in sorted(blocks):
            for r in blocks[b]:
                cs = have.get(r)
                lo, hi = (min(cs), max(cs) + 1) if cs else (0, 0)
                d = rows.get(r)
                # (a new row: 255 twips high, no format of its own)
                d = struct.pack("<HHH", r, lo, hi) + (d[6:] if d else struct.pack("<HHHHH", 255, 0, 0, 0x100, 15))
                out.append((_ROW_ID, d))
            for r in blocks[b]:
                for c in sorted(have.get(r, ())):
                    out += have[r][c]
        used = [r for r in every if r in have]
        size = (used[0], used[-1] + 1, min(min(have[r]) for r in used), max(max(have[r]) for r in used) + 1) if used else (0, 0, 0, 0)
        size = (_DIMENSIONS, struct.pack("<IIHHH", *size, 0))
        self.sheets[i] = [size if x[0] == _DIMENSIONS else x for x in recs[:a]] + out + tail
        self.dirty = True

    def add(self, name):
        n, b = _text_bytes(name)
        at = max([k for k, (t, _) in enumerate(self.globals) if t == _BOUNDSHEET] + [-1])
        if at < 0:
            at = len(self.globals) - 2
        self.globals.insert(at + 1, (_BOUNDSHEET, b"\0" * 6 + bytes([n]) + b))
        for k, (t, d) in enumerate(self.globals):
            if t == _TABID:
                ids = struct.unpack("<%dH" % (len(d) // 2), d)
                self.globals[k] = (t, d + struct.pack("<H", max(ids + (0,)) + 1))
        first = not self.names
        self.names.append(name)
        self.kinds.append("worksheet")
        self.sheets.append([
            (_BOF, _bof(0x10)), (0x81, struct.pack("<H", 0x04C1)), (_DIMENSIONS, b"\0" * 14),
            (0x23E, struct.pack("<HHHIHHI", 0x06B6 if first else 0x00B6, 0, 0, 64, 0, 0, 0)), (_EOF, b"")])
        self.dirty = True

    def save(self):
        if self.storages:
            raise _err("This .xls file has macros or embedded objects: writing to it is not supported in Sagebrush.")
        sheets = []
        for recs in self.sheets:
            # (Index and DBCell are positions in the file, there only to make reading faster)
            depth, out = 0, []
            formulas = any(k == _FORMULA for k, _ in recs)
            for k, d in recs:
                if k in (_INDEX, _DBCELL, _UNCALCED) and depth == 1:
                    continue
                out.append(_rec(k, d))
                depth += (k == _BOF) - (k == _EOF)
                if len(out) == 1 and formulas:
                    # (the formulas' values in the file may no longer be right: Excel calculates them when it opens it)
                    out.append(_rec(_UNCALCED, b"\0\0"))
            sheets.append(b"".join(out))
        new = self.strings[self.count:]
        head, last, done = [], None, False
        for k, d in self.globals:
            if k == _SST_ID or k == _CONTINUE and last == _SST_ID:
                last = _SST_ID
                continue
            last = k
            if k == _EXTSST:
                continue
            if k == _EOF and (self.sst or new):
                head += [("sst", None)]
            head.append((k, d))
        # (the texts' place is before ExtSST and what follows it: where they were, else before Country's followers' end)
        if self.sst:
            at = [k for k, _ in self.globals].index(_SST_ID)
            pos = sum(1 for k, _ in self.globals[:at] if k != _EXTSST)
            head = [x for x in head if x[0] != "sst"]
            head.insert(pos, ("sst", None))
        flat = []
        for k, d in head:
            if k != "sst":
                flat.append((k, d))
                continue
            counts = struct.pack("<II", self._uses(), len(self.strings))
            data = _sst_records(new) if new else []
            if self.count:
                flat.append((_SST_ID, counts + self.sst[0][8:]))
                flat += [(_CONTINUE, x) for x in self.sst[1:]] + [(_CONTINUE, x) for x in data]
            else:
                flat.append((_SST_ID, counts + (data[0] if data else b"")))
                flat += [(_CONTINUE, x) for x in data[1:]]
        at = sum(4 + len(d) for _, d in flat)
        out, n = [], 0
        for k, d in flat:
            if k == _BOUNDSHEET:
                d = struct.pack("<I", at) + d[4:]
                at += len(sheets[n])
                n += 1
            out.append(_rec(k, d))
        streams = dict(self.streams)
        streams[self.stream[0]] = b"".join(out + sheets)
        return _cfb_write(streams, self.clsid)

    def _uses(self):
        return sum(1 for s in self.sheets for k, _ in s if k == _LABELSST)


def _rk(v):
    x = float((v >> 2) - (1 << 30 if v & 0x80000000 else 0)) if v & 2 else struct.unpack("<d", struct.pack("<II", 0, v & 0xFFFFFFFC))[0]
    return x / 100 if v & 1 else x


def _error(code):
    return ErrorValue(_ERRORS.get(code, "#N/A"))


def _bof(kind):
    return struct.pack("<HHHHII", 0x600, kind, 0x0DBB, 0x07CC, 0x41, 6)


def _new_xls(names):
    name = "Arial"
    font = struct.pack("<HHHHHBBBB", 200, 0, 0x7FFF, 400, 0, 0, 0, 0, 0) + bytes([len(name), 1]) + name.encode("utf-16-le")
    # (fLocked, fStyle and no parent; then a cell's own, whose parent is the style 0)
    style = struct.pack("<HHHBBBBIIH", 0, 0, 0xFFF5, 0x20, 0, 0, 0, 0, 0, 0x20C0)
    cell = struct.pack("<HHHBBBBIIH", 0, 0, 0x0001, 0x20, 0, 0, 0, 0, 0, 0x20C0)
    recs = [(_BOF, _bof(5)), (0x42, struct.pack("<H", 1200)),
            (0x3D, struct.pack("<hhhhHHHHH", 0, 0, 20000, 12000, 0x38, 0, 0, 1, 600)),
            (0x22, b"\0\0"), (0x0E, b"\1\0")]
    recs += [(0x31, font)] * 4 + [(_XF, style)] * 15 + [(_XF, cell), (0x293, struct.pack("<HBB", 0x8000, 0, 0xFF)), (_EOF, b"")]
    book = Xls({"Workbook": b"".join(_rec(k, d) for k, d in recs)}, False, b"\x20\x08\x02\0\0\0\0\0\xc0\0\0\0\0\0\0\x46")
    for n in names:
        book.add(n)
    return book


# ------------------------------------------------------------------

def new_book(ext, names):
    """a workbook with these empty worksheets, for a file with this extension"""
    return _new_xls(names) if ext == ".xls" else _new_xlsx(names, ext == ".xlsm")


def open_book(b):
    """the workbook in a file's bytes, or None where it is no spreadsheet"""
    if b[:4] == b"PK\x03\x04":
        return Xlsx(_unzip(b))
    if b[:8] == _CFB:
        return Xls(*_cfb_read(b))
    return None
