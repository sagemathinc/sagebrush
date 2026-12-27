"""FITS files: fitsread, fitswrite, fitsdisp and the functions of matlab.io.fits
(lib/_matlab_fn/__init__.py: a file for each area, loaded at its first call).

The format is the FITS Standard 4.0 (IAU FITS Working Group, 2018): header-data units of 2880-byte blocks, 80-character
header records, big-endian data, tables, and tiled images compressed with Rice's and gzip's algorithms (its section 10).

MathWorks' pages call matlab.io.fits an interface to NASA's CFITSIO library and leave the details to it.  What the
standard leaves to a writer (the comments of the records written, how a number is formatted, which columns of a table
move) follows CFITSIO 4.5.0: the texts of those comments, the number formats, the long-string splitting (_longstr), the
column types (_acode, _eqcode) and the Rice coder (_rice) were rewritten in Python from its putkey.c, fitscore.c,
editcol.c, checksum.c, imcompress.c and ricecomp.c.  Its licence:

    Copyright (Unpublished--all rights reserved under the copyright laws of the United States), U.S. Government as
    represented by the Administrator of the National Aeronautics and Space Administration.  No copyright is claimed in
    the United States under Title 17, U.S. Code.

    Permission to freely use, copy, modify, and distribute this software and its documentation without fee is hereby
    granted, provided that this copyright notice and disclaimer of warranty appears in all copies.

    DISCLAIMER: THE SOFTWARE IS PROVIDED 'AS IS' WITHOUT ANY WARRANTY OF ANY KIND, EITHER EXPRESSED, IMPLIED, OR
    STATUTORY, INCLUDING, BUT NOT LIMITED TO, ANY WARRANTY THAT THE SOFTWARE WILL CONFORM TO SPECIFICATIONS, ANY IMPLIED
    WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE, AND FREEDOM FROM INFRINGEMENT, AND ANY WARRANTY THAT
    THE DOCUMENTATION WILL CONFORM TO THE SOFTWARE, OR ANY WARRANTY THAT THE SOFTWARE WILL BE ERROR FREE.  IN NO EVENT
    SHALL NASA BE LIABLE FOR ANY DAMAGES, INCLUDING, BUT NOT LIMITED TO, DIRECT, INDIRECT, SPECIAL OR CONSEQUENTIAL
    DAMAGES, ARISING OUT OF, RESULTING FROM, OR IN ANY WAY CONNECTED WITH THIS SOFTWARE, WHETHER OR NOT BASED UPON
    WARRANTY, CONTRACT, TORT, OR OTHERWISE, WHETHER OR NOT INJURY WAS SUSTAINED BY PERSONS OR PROPERTY OR OTHERWISE, AND
    WHETHER OR NOT LOSS WAS SUSTAINED FROM, OR AROSE OUT OF THE RESULTS OF, OR USE OF, THE SOFTWARE OR SERVICES PROVIDED
    HEREUNDER.

A file opened here is a list of HDUs in memory: their header records, and their data, read when first needed.  A changed
file is written when it is closed, or when a function here reads it by name: always the file that was opened, whatever its
name leads to by then.  A file opened several times is one list,
of which each file pointer has a current HDU of its own, as the CFITSIO User's Guide says ("Multiple Access to the Same
FITS File"): what is written through one is there for the others.
"""

import os as _os
import re as _re
import struct as _struct
import time as _time

import numpy as np

import _matlab as _m
from _matlab import Cell, Char, Str, StrArr, NOVAL, _arr, _box, _dims, _err, _istext, _text
from _matlab_fn import _register, bi, bs
from _matlab_fn._files import identity, real

_BLOCK = 2880
# (the largest integer that Sagebrush's 64-bit integers hold, as a double)
_BIG = float(2 ** 53 - 1)


def _refuse(what):
    return _err(what[:-1] + " (not supported in Sagebrush)." if what.endswith(".") else what)


# ------------------------------------------------------------------ header records

_STD1 = "COMMENT   FITS (Flexible Image Transport System) format is defined in 'Astronomy"
_STD2 = "COMMENT   and Astrophysics', volume 376, page 359; bibcode: 2001A&A...376..359H"
_LONGWARN = ("COMMENT   This FITS file may contain long string keyword values that are",
             "COMMENT   continued over multiple keywords.  The HEASARC convention uses the &",
             "COMMENT   character at the end of each substring which is then continued",
             "COMMENT   on the next keyword which has the name CONTINUE.")
_LEGAL = _re.compile(r"[A-Z0-9_-]{1,8}\Z")


def _quoted(s, pad=True):
    s = s.replace("'", "''")
    return "'" + (s.ljust(8) if pad else s) + "'"


def _card(name, value, comment=""):
    """a header record: a value ends at column 30 or later, a string starts at 11, and the comment is cut at 80"""
    name = name.strip()
    if _LEGAL.match(name.upper()):
        s = name.upper().ljust(8) + "= "
    else:
        # (a name FITS has no room for: the ESO HIERARCH convention, registered with the IAU FITS Working Group)
        if name.upper().startswith("HIERARCH "):
            name = name[9:].strip()
        if not name or "=" in name:
            raise _err("'%s' is not a name for a FITS keyword." % name)
        s = "HIERARCH " + name.upper()
        s += "= " if len(s) + 3 + len(value) > 80 else " = "
    if value == "":
        return (s[:8] + "  " + comment)[:80].rstrip()
    if value[0] == "'":
        if len(s) > 77:
            raise _err("The FITS keyword '%s' is too long." % name)
        s = (s + value)[:80]
        if len(s) == 80:
            s = s[:79] + "'"
        if comment:
            s = s.ljust(30)
    else:
        if len(s) + len(value) > 80:
            raise _err("The FITS keyword '%s' and its value do not fit in a header record." % name)
        s += value.rjust(30 - len(s))
    if comment and len(s) < 77:
        s += " / " + comment[:77 - len(s)]
    return s.rstrip()


def _bare_name(name):
    """a keyword's name in capitals, without the HIERARCH a longer one is written after"""
    name = name.strip().upper()
    while name.startswith("HIERARCH "):
        name = name[9:].strip()
    return name


def _before(name):
    """how many characters of a record stand before its value, at least"""
    name = name.strip()
    return 10 if _LEGAL.match(name.upper()) else len(name) + (2 if name.upper().startswith("HIERARCH ") else 11)


def _name(card):
    if card.startswith("HIERARCH ") and "=" in card:
        return card[9:card.index("=")].strip().upper()
    return card[:8].rstrip().upper()


def _parse(card):
    """(value text, comment) of a record: a string's text keeps its quotes, and no value is ''"""
    if card.startswith("HIERARCH ") and "=" in card:
        t = card[card.index("=") + 1:]
    elif card.startswith("CONTINUE") or card[8:10] == "= ":
        t = card[10:]
    elif card[8:9] == "=" and not card[9:].strip():
        t = ""
    else:
        return "", card[8:].rstrip()
    t = t.lstrip(" ")
    if t.startswith("'"):
        k = 1
        while k < len(t):
            if t[k] == "'":
                if t[k + 1:k + 2] != "'":
                    break
                k += 1
            k += 1
        value, rest = t[:k + 1], t[k + 1:]
        if not value.endswith("'") or len(value) == 1:
            value += "'"
    elif t.startswith("("):
        k = t.find(")")
        value, rest = (t, "") if k < 0 else (t[:k + 1], t[k + 1:])
    else:
        k = _re.search(r"[ /]|$", t).start()
        value, rest = t[:k], t[k:]
    rest = rest.lstrip(" ")
    if rest.startswith("/"):
        rest = rest[1:]
        if rest.startswith(" "):
            rest = rest[1:]
        return value, rest.rstrip()
    return value, ""


def _unquote(v):
    return v[1:-1].replace("''", "'").rstrip(" ") if v.startswith("'") else v


def _number(v):
    """a value's text as a Python int or float, or None"""
    v = _unquote(v).strip()
    if _re.match(r"[+-]?\d+\Z", v):
        return int(v)
    if _re.match(r"[+-]?(\d+\.?\d*|\.\d+)([EeDd][+-]?\d+)?\Z", v):
        return float(v.replace("D", "E").replace("d", "e"))
    return None


def _real(x, decimals=None, digits=15):
    """a real number as a value: digits significant digits, or decimals places in exponential form"""
    if x != x or x in (float("inf"), float("-inf")):
        raise _err("A FITS keyword's value must be finite.")
    if decimals is not None:
        return "%.*E" % (decimals, x)
    s = "%.*G" % (digits, x)
    if "." not in s:
        s = "%.1E" % x if "E" in s else s + "."
    return s


def _longstr(name, value, comment):
    """the records of a string of any length: '&' ends each part but the last, and CONTINUE records follow (the
    standard's section 4.2.1.2; the comment's place as CFITSIO chooses it)"""
    room = 50
    name = name.strip()
    head = _before(name)
    most = 80 - head - 2
    if most < 4:
        raise _err("The FITS keyword '%s' is too long for a long text." % name)
    out = []
    rest, com, cont = value, comment, False
    while True:
        n = quotes = 0
        while n < len(rest) and n + quotes < most:
            quotes += rest[n] == "'"
            n += 1
        n = min(n, most - quotes)
        q = _quoted(rest[:n], not cont)
        space = 80 - (10 if cont else head) - len(q)
        if not cont and n == len(rest) and head + len(q) + len(com) + 3 < 81 and len(com) < room - 3:
            return [_card(name, q, com)]
        if space <= 0 and (com or len(rest) > n):
            n -= 1
            q = q[:-3] + "&'" if q[-2] == "'" else q[:-2] + "&'"
        elif space > 0 and n < len(rest) or com and (space < room or space - 3 < len(com) or len(com) > room - 3):
            q = q[:-1] + "&'"
        here = ""
        done = len(rest) <= n
        rest = rest[n:]
        if done and com and space >= room:
            here, com = com[:room - 3], com[room - 3:]
        out.append(_card("CONTINUE", q, here)[:8] + "  " + _card("CONTINUE", q, here)[10:] if cont else _card(name, q, here))
        cont = True
        most = 68
        if done:
            break
    while com:
        here, more = com[:room - 3], len(com) > room - 3
        q = "'&'".ljust(20) if more else "''".ljust(20)
        out.append(("CONTINUE  " + q + " / " + here).rstrip())
        com = com[room - 3:]
    return out


# (records that say how the data are laid out: changing one alone would make the file unreadable)
_LAYOUT = _re.compile(r"(SIMPLE|XTENSION|BITPIX|NAXIS\d*|PCOUNT|GCOUNT|GROUPS|TFIELDS|THEAP|END|CONTINUE|"
                      r"(TFORM|TBCOL)\d+|Z(IMAGE|BITPIX|CMPTYPE|NAXIS\d*|TILE\d+))\Z")


class HDU:
    """a header-data unit: its records without END and the blank ones before it, the room the file has for records, and
    its data (at an offset in the file until they are needed)"""

    def __init__(self, cards, room=0, data=b"", src=None):
        self.cards = cards
        self.room = room            # (the records its header blocks hold)
        self._data = data
        self.src = src              # (the open file, the offset and the number of bytes)
        self.open = False           # (a new header, whose blocks aren't written yet)
        self.scale = None           # (setBscale's scale and zero)
        self.tscale = {}            # (setTscale's, by column number)

    @property
    def data(self):
        if self.src is not None:
            fh, at, n = self.src
            fh.seek(at)
            d = fh.read(n)
            if len(d) < n:
                raise _err("The FITS file ends before the data its header describes.")
            self._data, self.src = d, None
        return self._data

    @data.setter
    def data(self, d):
        self._data, self.src = d, None

    def find(self, name):
        name = _bare_name(name)
        for i, c in enumerate(self.cards):
            if _name(c) == name:
                return i
        return -1

    def raw(self, name):
        i = self.find(name)
        return _parse(self.cards[i])[0] if i >= 0 else None

    def text(self, name):
        v = self.raw(name)
        return "" if v is None else _unquote(v)

    def num(self, name, default=None):
        v = self.raw(name)
        if v is None or v == "":
            return default
        v = _number(v)
        if v is None:
            raise _err("The FITS keyword %s is not a number." % name)
        return v

    def int(self, name, default=None):
        v = self.num(name, default)
        if v is None or v != int(v) or v < 0 and name != "BITPIX":
            raise _err("The FITS header has no valid %s keyword." % name)
        return int(v)

    def put(self, name, value, comment=None, add=True):
        """set a record's value, and its comment if one is given; a new one goes at the end"""
        i = self.find(name)
        if i < 0:
            if add:
                self.cards.append(_card(name, value, comment or ""))
            return
        if comment is None:
            comment = _parse(self.cards[i])[1]
        c = _card(name, value, comment)
        self.drop(i, True)
        self.cards[i] = c

    def drop(self, i, keep=False):
        """delete record i and the CONTINUE records of its value (keep: only those)"""
        if _parse(self.cards[i])[0].endswith("&'"):
            while i + 1 < len(self.cards) and self.cards[i + 1].startswith("CONTINUE"):
                more = _parse(self.cards[i + 1])[0].endswith("&'")
                del self.cards[i + 1]
                if not more:
                    break
        if not keep:
            del self.cards[i]

    @property
    def axes(self):
        """NAXIS1, NAXIS2, ..."""
        return [self.int("NAXIS%d" % (k + 1)) for k in range(self.int("NAXIS"))]

    @property
    def ext(self):
        return self.text("XTENSION")

    @property
    def packed(self):
        return self.ext in ("BINTABLE", "A3DTABLE") and self.raw("ZIMAGE") == "T"

    @property
    def type(self):
        if self.packed:
            return "IMAGE_HDU"
        return {"BINTABLE": "BINARY_TBL", "A3DTABLE": "BINARY_TBL", "TABLE": "ASCII_TBL"}.get(self.ext, "IMAGE_HDU")

    def nbytes(self):
        ax = self.axes
        n = 0
        if ax:
            groups = ax[0] == 0 and self.raw("GROUPS") == "T"
            n = 1
            for a in ax[1:] if groups else ax:
                n *= a
        pc, gc = self.int("PCOUNT", 0), self.int("GCOUNT", 1)
        return abs(self.int("BITPIX")) // 8 * gc * (pc + n) if ax else 0

    def header(self):
        need = (len(self.cards) + 1 + 35) // 36 * 36
        self.room = max(self.room, need)
        # (END is in the last block, after blank records if there is more room)
        at = max(len(self.cards), self.room - 36)
        t = "".join([c.ljust(80) for c in self.cards]) + " " * (80 * (at - len(self.cards))) + "END"
        return t.ljust(80 * self.room).encode("latin-1")

    def fill(self):
        return b" " if self.type == "ASCII_TBL" else b"\0"

    def body(self):
        d = bytes(self.data)
        return d + self.fill() * (-len(d) % _BLOCK)

    def settle(self):
        """before the header is written or read as a whole: the longest array of each variable-length column"""
        self.open = False
        if self.type == "BINARY_TBL" or self.packed:
            if self.int("PCOUNT", 0) > 0:
                for c in _columns(self):
                    if c.var and c.touched(self):
                        n = max([x for x, _ in c.descriptors(self)] or [0])
                        self.put("TFORM%d" % c.num, _quoted("%s(%d)" % (c.tform.split("(")[0], n)))
                self._touched = set()

    _touched = frozenset()


def _new_image(first, bitpix, axes):
    c = [_card("SIMPLE", "T", "file does conform to FITS standard") if first else
         _card("XTENSION", _quoted("IMAGE"), "IMAGE extension"),
         _card("BITPIX", str(bitpix), "number of bits per data pixel"), _card("NAXIS", str(len(axes)), "number of data axes")]
    c += [_card("NAXIS%d" % (k + 1), str(n), "length of data axis %d" % (k + 1)) for k, n in enumerate(axes)]
    if first:
        c += [_card("EXTEND", "T", "FITS dataset may contain extensions"), _STD1, _STD2]
    else:
        c += [_card("PCOUNT", "0", "required keyword; must = 0"), _card("GCOUNT", "1", "required keyword; must = 1")]
    h = HDU(c)
    h.data = bytes(h.nbytes())
    h.open = True
    return h


# ------------------------------------------------------------------ files

class File:
    """what a file pointer stands for: an open file, shared by all its pointers (all: the first of them), and the
    pointer's own current HDU"""

    def __init__(self, path, write, same=None):
        self.path = path
        self.write = write
        self._cur = 0
        self.all = same.all if same else self
        self.users = 1              # (how many pointers share it, counted in the first)
        if same:
            self.all.users += 1
            return
        self._hdus = []
        self.fh = None
        self.tail = b""
        self._dirty = False
        self._packing = None        # (setCompressionType's algorithm)
        self._tile = None           # (setTileDim's sizes)

    def _move(self, k):
        """the current HDU is number k"""
        if k != self._cur:
            self.leave()
        self._cur = k

    def leave(self):
        """another HDU is to be the current one: this one is finished, and the factors of setBscale and setTscale end"""
        if self._cur < len(self.hdus):
            h = self.hdus[self._cur]
            h.settle()
            h.scale, h.tscale = None, {}

    def state(self):
        """a function that makes the file again what it is now, for a call that changes the list or the current HDU"""
        a, k = self.all, self._cur
        hdus, was = list(a._hdus), (a._dirty, a._packing, a._tile)
        h = hdus[k] if k < len(hdus) else None
        had = h and {**h.__dict__, "cards": list(h.cards), "tscale": dict(h.tscale)}

        def back():
            a._hdus[:] = hdus
            a._dirty, a._packing, a._tile = was
            self._cur = k
            if h is not None:
                h.__dict__.clear()
                h.__dict__.update(had)
        return back

    cur = property(lambda self: self._cur, _move)
    hdus = property(lambda self: self.all._hdus)
    dirty = property(lambda self: self.all._dirty, lambda self, v: setattr(self.all, "_dirty", v))
    packing = property(lambda self: self.all._packing, lambda self, v: setattr(self.all, "_packing", v))
    tile = property(lambda self: self.all._tile, lambda self, v: setattr(self.all, "_tile", v))

    def here(self):
        """the current HDU"""
        if self.cur >= len(self.hdus):
            raise _err("The current HDU, number %d, was deleted through another file pointer: move to another one." % (self.cur + 1))
        return self.hdus[self.cur]

    def is_at(self, p):
        """whether the file at p is this one, open: by this or another name, or a link"""
        try:
            there = _os.stat(p)
        except OSError:
            return False
        if self.fh is None:
            return False
        mine = _os.fstat(self.fh.fileno())
        if not mine.st_ino:
            # (a file system without numbers for its files)
            return real(p) == real(self.path)
        return identity(mine) == identity(there)

    def load(self):
        try:
            self.fh = fh = open(self.path, "r+b" if self.write else "rb")
        except OSError as e:
            raise _err("Unable to open the file %s%s: %s." % (self.path, " for writing" if self.write else "", e.strerror or "it cannot be opened"))
        try:
            return self._read(fh)
        except Exception:
            fh.close()
            self.fh = None
            raise

    def create(self):
        """make the file, or empty the one that is there"""
        self.fh = open(self.path, "w+b")
        return self

    def _read(self, fh):
        end = fh.seek(0, 2)
        at = 0
        while at < end:
            fh.seek(at)
            cards, h = [], None
            while h is None:
                b = fh.read(_BLOCK)
                if len(cards) == 0 and not b.startswith(b"SIMPLE  =" if at == 0 else b"XTENSION"):
                    break
                if len(b) < _BLOCK:
                    raise _err("%s is not a FITS file, or it ends inside a header." % self.path)
                t = b.decode("latin-1")
                for k in range(0, _BLOCK, 80):
                    c = t[k:k + 80].rstrip()
                    if c == "END":
                        room = len(cards) // 36 * 36 + 36
                        while cards and not cards[-1]:
                            cards.pop()
                        h = HDU(cards, room)
                        break
                    cards.append(c)
            if h is None:
                if at == 0:
                    raise _err("%s is not a FITS file." % self.path)
                # (special records after the last HDU, which the standard's section 3.5 lets a file have: kept)
                fh.seek(at)
                self.tail = fh.read()
                break
            at = fh.tell()
            n = h.nbytes()
            h.src = (fh, at, n)
            self.hdus.append(h)
            at += (n + _BLOCK - 1) // _BLOCK * _BLOCK
        if not self.hdus:
            raise _err("%s is not a FITS file." % self.path)
        return self

    def flush(self):
        if self.all is not self:
            return self.all.flush()
        if not self.dirty:
            return
        out = []
        for h in self.hdus:
            h.settle()
            out += [h.header(), h.body()]
        try:
            fh = self.fh or self.create().fh
            gone = _os.fstat(fh.fileno()).st_nlink == 0 and not self.is_at(self.path)
        except OSError as e:
            raise _err("Unable to write file %s: %s." % (self.path, e.strerror or "it cannot be opened"))
        if gone:
            raise _err("The FITS file %s was deleted while it was open: what was changed can't be written." % self.path)
        try:
            # (into the file that was opened: its name may be another file's by now)
            fh.seek(0)
            for b in out:
                fh.write(b)
            fh.write(self.tail)
            fh.truncate()
            fh.flush()
        except OSError as e:
            raise _err("Unable to write file %s: %s." % (self.path, e.strerror or "it cannot be opened"))
        self.dirty = False

    def close(self):
        a = self.all
        a.users -= 1
        try:
            a.flush()
        finally:
            if not a.users and a.fh is not None:
                a.fh.close()
                a.fh = None

    def add(self, h, at=None):
        self.leave()
        self.hdus.insert(len(self.hdus) if at is None else at, h)
        self.cur = len(self.hdus) - 1 if at is None else at
        self.dirty = True


_open = {}
_next = [0]


def _file(p):
    if _istext(p) or not _m._isnumlike(p) or _m._numel(p) != 1 or np.iscomplexobj(_arr(p)):
        raise _err("The file pointer must be a scalar that openFile, openDiskFile or createFile returned.")
    f = _open.get(int(_m._scalar(p)))
    if f is None:
        raise _err("The file pointer is not one of an open FITS file.")
    return f


def _hdu(p, write=False, fresh=False):
    """the file and its current HDU (write: to change it; fresh: its header may be new and unfinished)"""
    f = _file(p)
    if write and not f.write:
        raise _err("The FITS file is open for reading only.")
    if not f.hdus:
        raise _err("The FITS file has no header-data unit yet.")
    h = f.here()
    if not fresh:
        h.settle()
    if write:
        f.dirty = True
    return f, h


def _alone(f, name):
    """an error where other file pointers would see what holds for this one only"""
    if f.all.users > 1:
        raise _refuse("%s for a file that another file pointer has open: close that one first." % name)


def _writable(p):
    f = _file(p)
    if not f.write:
        raise _err("The FITS file is open for reading only.")
    return f


def _may_write():
    if _m._latex[0]:
        raise _err("Code in a LaTeX document can't write files, and so not FITS files.")


def _pointer(f):
    _next[0] += 1
    k = (1 << 32) + 64 * _next[0]
    _open[k] = f
    return np.array([[k]], dtype=np.uint64)


def _filename(v):
    if not _istext(v):
        raise _err("The file name must be a character vector or a string scalar.")
    t = _text(v)
    if not t:
        raise _err("The file name is empty.")
    return t


def _find(name):
    p = _m._data_file(name)
    if p is None:
        raise _err("Unable to find file or directory '%s'." % name)
    p = _os.path.abspath(p)
    f = _opened(p)
    if f is not None:
        f.flush()
    return p


def _opened(p):
    """a pointer's file that is the one at p, by this or another name, or None"""
    return next((f for f in _open.values() if f.all.is_at(p)), None)


def _load(name):
    """a file read by name (fitsread, fitsdisp)"""
    return File(_find(_filename(name)), False).load()


def _open_file(name, mode, extended):
    name = _filename(name)
    mode = _word(mode, ("readonly", "readwrite"), "file access type")
    hdu = None
    if mode == "readwrite":
        _may_write()
    if extended:
        k = _re.match(r"([^\[\]{}]*)\[(\d+)\]\Z", name)
        if k:
            name, hdu = k.group(1), int(k.group(2))
        elif _re.search(r"[\[\]{}]|\+\d+\Z|\A\w+://|\)\Z|\A-|\A!", name):
            raise _refuse("openFile's extended file names other than a file's name and an extension's number in brackets, "
                          "as in 'a.fits[2]'. openDiskFile opens a file whose name has such characters.")
    p, write = _find(name), mode == "readwrite"
    f = _opened(p)
    if f is None:
        f = File(p, write).load()
    else:
        # (the library refuses this too; a reader beside a writer sees what is written)
        if write and not any([x.write for x in _open.values() if x.all is f.all]):
            raise _err("The file '%s' is open for reading only: close it before opening it for writing." % name)
        if not f.hdus:
            raise _err("%s is open and has no header-data unit yet." % p)
        if any([h.scale is not None or h.tscale for h in f.hdus]):
            raise _refuse("Opening a file again after setBscale or setTscale.")
        f = File(p, write, f)
    if hdu is not None:
        if hdu >= len(f.hdus):
            f.close()
            raise _err("The FITS file has no extension %d." % hdu)
        f.cur = hdu
    return _pointer(f)


# ------------------------------------------------------------------ arguments

def _word(v, words, what):
    t = _text(v).lower() if _istext(v) else None
    if t not in words:
        raise _err("The %s must be one of: %s." % (what, ", ".join('"%s"' % w for w in words)))
    return t


def _whole(v, what, low=1):
    if _istext(v) or not _m._isnumlike(v) or _m._numel(v) != 1 or np.iscomplexobj(_arr(v)):
        raise _err("The %s must be a real scalar." % what)
    x = float(_m._scalar(v))
    if not (abs(x) <= _BIG and x == int(x)) or low is not None and x < low:
        raise _err("The %s must be %s." % (what, "an integer" if low is None else "a positive integer" if low else "a nonnegative integer"))
    return int(x)


def _wholes(v, what, low=1):
    if _istext(v) or not _m._isnumlike(v) or np.iscomplexobj(_arr(v)):
        raise _err("The %s must be a numeric vector." % what)
    d = _dims(v)
    if _m._numel(v) and (len(d) > 2 or 1 not in d):
        raise _err("The %s must be a numeric vector." % what)
    return [_whole(float(x), what, low) for x in _arr(v).reshape(-1).tolist()]


def _factor(v, what):
    if _istext(v) or not _m._isnumlike(v) or _m._numel(v) != 1 or np.iscomplexobj(_arr(v)):
        raise _err("The %s must be a real scalar." % what)
    x = float(_m._scalar(v))
    if x != x or abs(x) == float("inf"):
        raise _err("The %s must be finite." % what)
    return x


def _strings(v, what):
    """a string array's or cell array's texts"""
    if _istext(v):
        return [_text(v)]
    if type(v) is StrArr and all(isinstance(x, str) for x in v.a):
        return list(v.a)
    if type(v) is Cell and all(_istext(x) for x in v.a):
        return [_text(x) for x in v.a]
    if _m._isnumlike(v) and _m._numel(v) == 0 or type(v) is Cell and not v.a:
        return []
    raise _err("The %s must be a string array or a cell array of character vectors." % what)


def _keyname(v):
    if not _istext(v) or not _text(v).strip():
        raise _err("The keyword's name must be a character vector or a string scalar.")
    return _text(v).strip()


def _plain(v, what):
    if not _istext(v):
        raise _err("The %s must be a character vector or a string scalar." % what)
    t = _text(v)
    if any(not 32 <= ord(c) < 127 for c in t):
        raise _err("The %s has a character that a FITS header can't hold: only ASCII ones from space to '~'." % what)
    return t


def _pairs(args, names, fname):
    if len(args) % 2:
        raise _err("%s: the name-value arguments must come in pairs." % fname)
    out = {}
    for k in range(0, len(args), 2):
        n = _text(args[k]).lower() if _istext(args[k]) else ""
        if n not in names:
            raise _err("%s: the names of its name-value arguments are %s." % (fname, ", ".join(names.values())))
        out[n] = args[k + 1]
    return out


def _outs(nargout, values):
    return values if nargout > 1 else values[0]


def _row(v):
    return _box(np.array([float(x) for x in v]).reshape((len(v), 1 if v else 0)))


def _cellrow(v):
    return Cell([Char(x) for x in v], (1, len(v)))


# ------------------------------------------------------------------ data

_BITPIX = {8: "u1", 16: "i2", 32: "i4", 64: "i8", -32: "f4", -64: "f8"}
_IMG = {"byte_img": 8, "uint8": 8, "short_img": 16, "int16": 16, "long_img": 32, "int32": 32, "longlong_img": 64,
        "int64": 64, "float_img": -32, "single": -32, "double_img": -64, "double": -64}
_IMGNAME = {8: "BYTE_IMG", 16: "SHORT_IMG", 32: "LONG_IMG", 64: "LONGLONG_IMG", -32: "FLOAT_IMG", -64: "DOUBLE_IMG"}
_RANGE = {"u1": (0, 255), "i2": (-32768, 32767), "i4": (-2147483648, 2147483647), "i8": (-_BIG, _BIG)}


def _native(raw, t):
    """big-endian bytes as an array"""
    if t == "u1":
        return np.frombuffer(bytes(raw), dtype="u1").copy()
    if t == "i8":
        w = np.frombuffer(bytes(raw), dtype=">i4").astype(np.float64)
        if np.any(np.abs(w[::2] * 4294967296.0 + np.where(w[1::2] < 0, w[1::2] + 4294967296.0, w[1::2])) > _BIG):
            raise _err("The FITS data have 64-bit integers beyond 2^53, which are not supported in Sagebrush.")
    return np.frombuffer(bytes(raw), dtype=">" + t).astype(np.dtype(t))


def _encode(a, t, scale=1.0, zero=0.0):
    """an array's values as big-endian bytes of type t, scaled backwards, as CFITSIO converts them: a fraction is
    dropped, or rounded after scaling"""
    scaled = scale != 1.0 or zero != 0.0
    if scaled:
        if scale == 0:
            raise _err("A scaling factor of 0 can't be used to write data.")
        a = (a.astype(np.float64) - zero) / scale
    if t[0] == "f":
        return a.astype(">" + t).tobytes()
    if a.dtype.kind == "f":
        a = a.astype(np.float64)
        if not np.all(np.isfinite(a)):
            raise _err("NaN and Inf can't be written as integers.")
        a = np.trunc(a + np.where(a >= 0, 0.5, -0.5)) if scaled else np.trunc(a)
    lo, hi = _RANGE[t]
    if a.size and (float(a.min()) < lo or float(a.max()) > hi):
        raise _err("A value is out of the range of the FITS data type.")
    return a.astype(t if t == "u1" else ">" + t).tobytes()


def _numeric(v, what):
    if type(v) is Char or not _m._isnumlike(v) or type(v) is _m.Sparse:
        raise _err("The %s must be a full numeric array." % what)
    return _arr(v)


def _swap(a):
    """FITS images have the column number first: the array between a file's order and MATLAB's"""
    n = a.ndim
    return a.transpose(tuple(range(n - 2)) + (n - 1, n - 2))


def _img_info(h):
    """(BITPIX, axes) of an image, a compressed one's too"""
    if h.type != "IMAGE_HDU":
        raise _err("The current HDU is not an image.")
    if h.packed:
        return int(h.num("ZBITPIX")), [h.int("ZNAXIS%d" % (k + 1)) for k in range(h.int("ZNAXIS"))]
    return int(h.num("BITPIX")), h.axes


def _image(h):
    """an image's stored values, in MATLAB's order"""
    bitpix, axes = _img_info(h)
    if bitpix not in _BITPIX:
        raise _err("The FITS header has an invalid BITPIX, %d." % bitpix)
    if len(axes) == 1:
        raise _refuse("Reading a FITS image with one axis only.")
    if not axes:
        return np.zeros((0, 0), dtype=_BITPIX[bitpix])
    if h.raw("GROUPS") == "T" and axes[0] == 0 or h.int("GCOUNT", 1) != 1 or not h.packed and h.int("PCOUNT", 0) != 0:
        raise _refuse("Reading a FITS image with groups or group parameters.")
    a = _unpack(h, bitpix, axes) if h.packed else _native(h.data, _BITPIX[bitpix])
    return _contig(_swap(a.reshape(tuple(reversed(axes)))))


def _contig(a):
    return np.ascontiguousarray(a)


def _region(a, parts):
    """the elements first:step:last (from 0, last included) along each of MATLAB's dimensions"""
    return _contig(a[tuple(slice(f, l + 1, s) for f, s, l in reversed(parts))])


# ------------------------------------------------------------------ compressed images

_RICE = {8: (3, 6), 16: (4, 14), 32: (5, 25)}


def _rice(v, bits, block=32):
    """Rice's algorithm on one tile's integers (the standard's section 10.4.1)"""
    fsbits, fsmax = _RICE[bits]
    mask, half = (1 << bits) - 1, 1 << (bits - 1)
    last = v[0]
    acc, n = last & mask, bits
    out = []
    for i in range(0, len(v), block):
        diff = []
        for x in v[i:i + block]:
            d = (x - last) & mask
            diff.append(2 * (mask - d) + 1 if d >= half else 2 * d)
            last = x
        m, total = len(diff), sum(diff)
        q = int(max(0.0, (total - m // 2 - 1) / m)) >> 1
        fs = q.bit_length()
        if fs >= fsmax:
            acc = acc << fsbits | fsmax + 1
            n += fsbits
            for d in diff:
                acc = acc << bits | d
            n += bits * m
        elif total == 0:
            acc <<= fsbits
            n += fsbits
        else:
            acc = acc << fsbits | fs + 1
            n += fsbits
            low = (1 << fs) - 1
            for d in diff:
                k = (d >> fs) + 1 + fs
                acc = acc << k | 1 << fs | d & low
                n += k
        k = n & 7
        out.append((acc >> k).to_bytes(n >> 3, "big"))
        acc &= (1 << k) - 1
        n = k
    if n:
        out.append(bytes([acc << (8 - n)]))
    return b"".join(out)


def _unrice(raw, count, bits, block):
    fsbits, fsmax = _RICE[bits]
    mask = (1 << bits) - 1
    pos, end = 0, 8 * len(raw)

    def get(k):
        nonlocal pos
        if k == 0:
            return 0
        if pos + k > end:
            raise _err("A compressed FITS image is damaged.")
        a, b = pos >> 3, (pos + k + 7) >> 3
        w = int.from_bytes(raw[a:b], "big") >> (8 * b - pos - k)
        pos += k
        return w & ((1 << k) - 1)

    last = get(bits)
    out = []
    while len(out) < count:
        m = min(block, count - len(out))
        fs = get(fsbits) - 1
        if fs < 0:
            out += [last] * m
            continue
        for _ in range(m):
            if fs == fsmax:
                d = get(bits)
            else:
                k = 0
                while True:
                    if pos >= end:
                        raise _err("A compressed FITS image is damaged.")
                    r = raw[pos >> 3] & (0xFF >> (pos & 7))
                    if r:
                        z = 8 - r.bit_length()
                        k += z - (pos & 7)
                        pos = (pos >> 3 << 3) + z + 1
                        break
                    k += 8 - (pos & 7)
                    pos = (pos >> 3 << 3) + 8
                d = k << fs | get(fs)
            last = (last + ((d >> 1) ^ (mask if d & 1 else 0))) & mask
            out.append(last)
    if bits > 8:
        half = 1 << (bits - 1)
        out = [x - mask - 1 if x >= half else x for x in out]
    return out


def _tiles(axes, tile):
    """each tile's slices, for an array of the axes in reverse (C order), the first axis's tiles first"""
    at = [0] * len(axes)
    if 0 in axes:
        return
    while True:
        yield tuple(slice(a, min(a + t, n)) for a, t, n in zip(reversed(at), reversed(tile), reversed(axes)))
        for k in range(len(axes)):
            at[k] += tile[k]
            if at[k] < axes[k]:
                break
            at[k] = 0
        else:
            return


def _shuffle(b, size, back=False):
    """gzip's variant 2: the bytes of the values in order of significance"""
    a = np.frombuffer(bytes(b), dtype=np.uint8)
    a = a.reshape((size, -1)) if back else a.reshape((-1, size))
    return _contig(a.transpose((1, 0))).tobytes()


def _pack(h, a, bitpix, axes):
    """write a compressed image's tiles: a has the axes in reverse"""
    import zlib
    how = h.text("ZCMPTYPE")
    tile = [h.int("ZTILE%d" % (k + 1)) for k in range(len(axes))]
    t = _BITPIX[bitpix]
    rows, heap = [], []
    at = most = 0
    for s in _tiles(axes, tile):
        b = _contig(a[s])
        if how == "RICE_1":
            c = _rice([int(x) for x in b.reshape(-1).tolist()], bitpix)
        else:
            c = b.astype(t if t == "u1" else ">" + t).tobytes()
            if how == "GZIP_2":
                c = _shuffle(c, bitpix // 8)
            if how != "NOCOMPRESS":
                z = zlib.compressobj(1, zlib.DEFLATED, 31)
                c = z.compress(c) + z.flush()
        rows.append(_struct.pack(">ii", len(c), at))
        heap.append(c)
        at += len(c)
        most = max(most, len(c))
    if at >= 2 ** 31:
        raise _refuse("A compressed FITS image of 2 GB or more.")
    h.data = b"".join(rows + heap)
    h.put("PCOUNT", str(at))
    h.put("TFORM1", _quoted("1PB(%d)" % most))


def _unpack(h, bitpix, axes):
    how = h.text("ZCMPTYPE")
    if how not in ("RICE_1", "RICE_ONE", "GZIP_1", "GZIP_2", "NOCOMPRESS") or bitpix not in (8, 16, 32):
        raise _refuse("Reading a FITS image compressed with %s from %s data." % (how, _IMGNAME.get(bitpix, "unknown")))
    if h.find("ZBLANK") >= 0:
        raise _refuse("Reading a compressed FITS image with undefined pixels.")
    cols = _columns(h)
    if len(cols) != 1 or cols[0].name.upper() != "COMPRESSED_DATA" or cols[0].letter != "B":
        raise _refuse("Reading a compressed FITS image with columns other than COMPRESSED_DATA.")
    import zlib
    n = len(axes)
    tile = [h.int("ZTILE%d" % (k + 1), axes[0] if k == 0 else 1) for k in range(n)]
    opts = {h.text("ZNAME%d" % k): h.num("ZVAL%d" % k) for k in (1, 2, 3) if h.find("ZNAME%d" % k) >= 0 and h.find("ZVAL%d" % k) >= 0}
    size = int(opts.get("BYTEPIX", 4))
    if how.startswith("RICE") and size not in (1, 2, 4) or min(tile + [1]) < 1:
        raise _err("The header of a compressed FITS image is not valid.")
    t = _BITPIX[bitpix]
    out = np.zeros(tuple(reversed(axes)), dtype=t)
    where = cols[0].descriptors(h)
    heap = bytes(h.data)[_theap(h):]
    k = -1
    for k, s in enumerate(_tiles(axes, tile)):
        if k >= len(where) or where[k][0] == 0:
            raise _refuse("Reading a compressed FITS image with tiles that COMPRESSED_DATA doesn't hold.")
        c = heap[where[k][1]:where[k][1] + where[k][0]]
        shape = tuple(x.stop - x.start for x in s)
        count = 1
        for x in shape:
            count *= x
        if how.startswith("RICE"):
            v = np.array(_unrice(c, count, 8 * size, int(opts.get("BLOCKSIZE", 32))), dtype=np.float64)
        else:
            if how != "NOCOMPRESS":
                try:
                    c = zlib.decompress(c, 31)
                except zlib.error:
                    raise _err("A compressed FITS image is damaged.")
            if len(c) != count * bitpix // 8:
                raise _err("A compressed FITS image is damaged.")
            v = _native(_shuffle(c, bitpix // 8, True) if how == "GZIP_2" else c, t)
        out[s] = v.reshape(shape).astype(t)
    return out


def _new_packed(f, bitpix, axes):
    how = {"RICE": "RICE_1", "GZIP": "GZIP_1", "GZIP2": "GZIP_2"}[f.packing]
    if bitpix not in (8, 16, 32):
        raise _refuse("Compressing FITS images of 64-bit integers or of real numbers.")
    if 0 in axes or len(axes) > 6:
        raise _refuse("Compressing an empty FITS image, or one with more than 6 axes.")
    if f.tile is None:
        tile = [axes[0]] + [1] * (len(axes) - 1)
    else:
        if len(f.tile) != len(axes):
            raise _err("setTileDim's sizes and the image's must be as many.")
        tile = [min(t, n) for t, n in zip(f.tile, axes)]
    n = 1
    for a, t in zip(axes, tile):
        n *= (a + t - 1) // t
    c = _bin_cards(n, ["COMPRESSED_DATA"], ["1PB"], [], "")
    c.append(_card("ZIMAGE", "T", "extension contains compressed image"))
    if not f.hdus:
        # (it stands for a primary image)
        c.append(_card("ZSIMPLE", "T", "file does conform to FITS standard"))
    c += [_card("ZBITPIX", str(bitpix), "data type of original image"),
          _card("ZNAXIS", str(len(axes)), "dimension of original image")]
    c += [_card("ZNAXIS%d" % (k + 1), str(x), "length of original image axis") for k, x in enumerate(axes)]
    c += [_card("ZTILE%d" % (k + 1), str(x), "size of tiles to be compressed") for k, x in enumerate(tile)]
    c.append(_card("ZCMPTYPE", _quoted(how), "compression algorithm"))
    if how == "RICE_1":
        c += [_card("ZNAME1", _quoted("BLOCKSIZE"), "compression block size"), _card("ZVAL1", "32", "pixels per block"),
              _card("ZNAME2", _quoted("BYTEPIX"), "bytes per pixel (1, 2, 4, or 8)"),
              _card("ZVAL2", str(bitpix // 8), "bytes per pixel (1, 2, 4, or 8)")]
    h = HDU(c)
    h.data = bytes(h.nbytes())
    h.open = True
    return h


# ------------------------------------------------------------------ tables

# (a binary table's letters: the type's name, its bytes, its numpy type, its comment)
_BIN = {"A": ("TSTRING", 1, None, "ASCII Character"), "B": ("TBYTE", 1, "u1", "BYTE"), "C": ("TCOMPLEX", 8, "f4", "COMPLEX"),
        "D": ("TDOUBLE", 8, "f8", "8-byte DOUBLE"), "E": ("TFLOAT", 4, "f4", "4-byte REAL"),
        "I": ("TSHORT", 2, "i2", "2-byte INTEGER"), "J": ("TLONG", 4, "i4", "4-byte INTEGER"),
        "K": ("TLONGLONG", 8, "i8", "8-byte INTEGER"), "L": ("TLOGICAL", 1, None, "1-byte LOGICAL"),
        "M": ("TDBLCOMPLEX", 16, "f8", "DOUBLE COMPLEX"), "X": ("TBIT", 1, None, "BIT")}
_CLASS = {"TBYTE": "u1", "TSBYTE": "i1", "TSHORT": "i2", "TUSHORT": "u2", "TLONG": "i4", "TULONG": "u4", "TLONGLONG": "i8",
          "TFLOAT": "f4", "TDOUBLE": "f8"}


def _bform(t):
    """(repeat, letter, width of a string, P or Q or '') of a binary table's format"""
    k = _re.match(r"(\d*)([PQ]?)([ABCDEIJKLMX])(\d*)(?:\(\d*\))?\Z", t.strip().upper())
    if not k or k.group(4) and k.group(3) != "A" or k.group(2) and k.group(1) not in ("", "0", "1"):
        raise _err("'%s' is not a format of a binary table's column that Sagebrush supports." % t)
    rep = int(k.group(1) or 1)
    return rep, k.group(3), int(k.group(4) or rep), k.group(2)


def _bwidth(t):
    rep, letter, _, var = _bform(t)
    if var:
        return rep * (8 if var == "P" else 16)
    return (rep + 7) // 8 if letter == "X" else rep * _BIN[letter][1]


def _aform(t):
    """(letter, width, decimals) of an ASCII table's format"""
    k = _re.match(r"(?:([AI])(\d+)|([FED])(\d+)(?:\.(\d+))?)\Z", t.strip().upper())
    w = int((k.group(2) or k.group(4)) if k else 0)
    if w == 0 or k.group(5) and int(k.group(5)) >= w:
        raise _err("'%s' is not a format of an ASCII table's column." % t)
    return k.group(1) or k.group(3), w, int(k.group(5) or 0)


def _acode(letter, w, d):
    if letter == "A":
        return "TSTRING"
    if letter == "I":
        return "TSHORT" if w <= 4 else "TLONG"
    if letter == "D" or letter == "F" and w > 7 or letter == "E" and d > 6:
        return "TDOUBLE"
    return "TFLOAT"


def _eqcode(code, s, z):
    """the type that holds a column's scaled values"""
    lim = {"TBYTE": (0, 255), "TSHORT": (-32768, 32767), "TLONG": (-2147483648, 2147483647),
           "TLONGLONG": (-9223372036854775808, 9223372036854775807)}.get(code)
    if lim is None or s == 1 and z == 0:
        return code
    if s != int(s) or z != int(z):
        return "TFLOAT" if code in ("TBYTE", "TSHORT") else "TDOUBLE"
    lo, hi = sorted((int(z) + int(s) * lim[0], int(z) + int(s) * lim[1]))
    if (lo, hi) == (-128, 127):
        return "TSBYTE"
    for name, a, b in (("TSHORT", -32768, 32767), ("TUSHORT", 0, 65535), ("TLONG", -2147483648, 2147483647),
                       ("TULONG", 0, 4294967295), ("TLONGLONG", -9223372036854775808, 9223372036854775807),
                       ("TULONGLONG", 0, 18446744073709551615)):
        if a <= lo and hi <= b:
            return name
    return "TDOUBLE"


class Col:
    """a table's column: its number from 1, its records, and its place in a row"""

    def __init__(self, h, num, at):
        k = str(num)
        self.num = num
        self.name = h.text("TTYPE" + k)
        self.tform = h.text("TFORM" + k).strip().upper()
        self.unit = h.text("TUNIT" + k)
        self.disp = h.text("TDISP" + k)
        self.scale, self.zero = h.tscale.get(num) or (float(h.num("TSCAL" + k, 1)), float(h.num("TZERO" + k, 0)))
        self.ascii = h.type == "ASCII_TBL"
        self.var = ""
        if self.ascii:
            self.letter, self.width, self.dec = _aform(self.tform)
            self.rep, self.size = 1, self.width
            self.at = h.int("TBCOL" + k) - 1
            self.code = _acode(self.letter, self.width, self.dec)
            self.null = h.text("TNULL" + k) if h.find("TNULL" + k) >= 0 else None
        else:
            self.rep, self.letter, self.width, self.var = _bform(self.tform)
            self.size, self.at = _bwidth(self.tform), at
            self.code = _BIN[self.letter][0]
            self.null = h.num("TNULL" + k)

    def touched(self, h):
        return self.num in h._touched

    def descriptors(self, h, rows=None):
        """(count, offset) of each row's variable-length array"""
        b = _bytes_of(h, self, *(rows or (0, h.int("NAXIS2"))))
        if self.var == "P":
            return list(_struct.iter_unpack(">ii", b)) if b else []
        return list(_struct.iter_unpack(">qq", b)) if b else []


def _table(h):
    if h.type == "IMAGE_HDU":
        raise _err("The current HDU is not a table.")
    return h


def _columns(h):
    out, at = [], 0
    for k in range(h.int("TFIELDS")):
        c = Col(h, k + 1, at)
        out.append(c)
        at += c.size
        if (c.at + c.size if c.ascii else at) > h.int("NAXIS1"):
            raise _err("The FITS table's columns are wider than its rows.")
    return out


def _column(h, v):
    n = _whole(v, "column number")
    cols = _columns(_table(h))
    if n > len(cols):
        raise _err("The column number must be at most %d, the table's number of columns." % len(cols))
    return cols[n - 1]


def _theap(h):
    return h.int("THEAP", h.int("NAXIS1") * h.int("NAXIS2"))


def _grid(h):
    """a table's rows as an array of bytes, rows by columns"""
    w, n = h.int("NAXIS1"), h.int("NAXIS2")
    return np.frombuffer(bytes(h.data[:w * n]), dtype=np.uint8).reshape((n, w))


def _bytes_of(h, c, first, count):
    """a column's bytes in some rows, together"""
    if not c.size or not count:
        return b""
    w = h.int("NAXIS1")
    d = h.data
    if w == c.size:
        return bytes(d[first * w:(first + count) * w])
    a = np.frombuffer(bytes(d[first * w:(first + count) * w]), dtype=np.uint8).reshape((count, w))
    return _contig(a[:, c.at:c.at + c.size]).tobytes()


def _put_bytes(h, c, first, b):
    w, n = h.int("NAXIS1"), h.int("NAXIS2")
    a = _grid(h).copy()
    a[first:first + len(b) // c.size, c.at:c.at + c.size] = np.frombuffer(b, dtype=np.uint8).reshape((-1, c.size))
    h.data = a.tobytes() + bytes(h.data[w * n:])


def _set_rows(h, main, rows, width=None):
    """the table with other rows (or another width), the heap after them unchanged"""
    w, n = h.int("NAXIS1"), h.int("NAXIS2")
    if h.find("THEAP") >= 0:
        h.put("THEAP", str(_theap(h) + len(main) - w * n))
    h.data = main + bytes(h.data[w * n:])
    h.put("NAXIS2", str(rows))
    if width is not None:
        h.put("NAXIS1", str(width))


def _ascii_numbers(c, b, count):
    """an ASCII table's numbers and which are undefined"""
    t = b.decode("latin-1")
    w = c.width
    null = None if c.null is None else c.null.ljust(w)[:w]
    vals, bad = [], []
    for k in range(count):
        f = t[k * w:(k + 1) * w]
        bad.append(null is not None and f == null)
        s = f.replace(" ", "")
        if bad[-1] or not s:
            vals.append(0.0)
            continue
        x = _number(s) if c.letter != "I" or _re.match(r"[+-]?\d+\Z", s) else None
        if x is None:
            raise _err("Column %d of the FITS table has text where its format promises a number." % c.num)
        if c.letter != "I" and "." not in s:
            # (a field without a decimal point has it before its last d digits: the standard's section 7.2.5)
            x = float(x) / 10.0 ** c.dec
        vals.append(float(x))
    return np.array(vals, dtype=np.float64), np.array(bad, dtype=bool)


def _numbers(h, c, first, count, plain=False):
    """a numeric column's stored values and which are undefined, row by row (plain: only NaN is, of real numbers)"""
    b = _bytes_of(h, c, first, count)
    if c.ascii:
        return _ascii_numbers(c, b, count)
    if c.letter == "X":
        a = np.frombuffer(b, dtype=np.uint8).reshape((count, c.size)) if c.size else np.zeros((count, 0), dtype=np.uint8)
        cols = [(a[:, k // 8] // (1 << (7 - k % 8))) % 2 for k in range(c.rep)]
        a = np.stack(cols, 1).reshape(-1) if cols else np.zeros((0,), dtype=np.uint8)
        return a, np.zeros((a.size,), dtype=bool)
    t = _BIN[c.letter][2]
    a = _native(b, t)
    if t[0] == "f":
        if plain:
            return a, np.isnan(a)
        # (as CFITSIO reads a column: Inf is undefined too, and a number below the normal ones is 0)
        size = np.abs(a.astype(np.float64))
        return np.where(size < (2.0 ** -126 if t == "f4" else 2.0 ** -1022), 0, a).astype(a.dtype), ~np.isfinite(a)
    return a, (a == c.null) if c.null is not None else np.zeros((a.size,), dtype=bool)


def _by_rows(a, count):
    """values given row by row as a MATLAB matrix of count rows"""
    return _contig(a.reshape((count, a.size // count if count else 0)).transpose((1, 0)))


def _strs(h, c, first, count):
    """a text column's strings: a NUL ends one (the standard's section 7.3.3.1)"""
    b = _bytes_of(h, c, first, count)
    return [b[k * c.size:(k + 1) * c.size].split(b"\0")[0].decode("latin-1") for k in range(count)]


def _bin_cards(rows, ttype, tform, tunit, extname):
    c = [_card("XTENSION", _quoted("BINTABLE"), "binary table extension"), _card("BITPIX", "8", "8-bit bytes"),
         _card("NAXIS", "2", "2-dimensional binary table"),
         _card("NAXIS1", str(sum([_bwidth(t) for t in tform])), "width of table in bytes"),
         _card("NAXIS2", str(rows), "number of rows in table"), _card("PCOUNT", "0", "size of special data area"),
         _card("GCOUNT", "1", "one data group (required keyword)"),
         _card("TFIELDS", str(len(tform)), "number of fields in each row")]
    for k, (n, t) in enumerate(zip(ttype, tform)):
        if n:
            c.append(_card("TTYPE%d" % (k + 1), _quoted(n), "label for field %3d" % (k + 1)))
        _, letter, _, var = _bform(t)
        c.append(_card("TFORM%d" % (k + 1), _quoted(t.strip().upper()),
                       "data format of field: " + ("variable length array" if var else _BIN[letter][3])))
        if tunit and tunit[k]:
            c.append(_card("TUNIT%d" % (k + 1), _quoted(tunit[k]), "physical unit of field"))
    if extname:
        c.append(_card("EXTNAME", _quoted(extname), "name of this binary table extension"))
    return c


def _ascii_cards(rowlen, rows, ttype, tbcol, tform, tunit, extname):
    c = [_card("XTENSION", _quoted("TABLE"), "ASCII table extension"), _card("BITPIX", "8", "8-bit ASCII characters"),
         _card("NAXIS", "2", "2-dimensional ASCII table"), _card("NAXIS1", str(rowlen), "width of table in characters"),
         _card("NAXIS2", str(rows), "number of rows in table"),
         _card("PCOUNT", "0", "no group parameters (required keyword)"),
         _card("GCOUNT", "1", "one data group (required keyword)"),
         _card("TFIELDS", str(len(tform)), "number of fields in each row")]
    for k, (n, t) in enumerate(zip(ttype, tform)):
        if n:
            c.append(_card("TTYPE%d" % (k + 1), _quoted(n), "label for field %3d" % (k + 1)))
        c.append(_card("TBCOL%d" % (k + 1), str(tbcol[k]), "beginning column of field %3d" % (k + 1)))
        c.append(_card("TFORM%d" % (k + 1), _quoted(t.strip().upper()), "Fortran-77 format of field"))
        if tunit and tunit[k]:
            c.append(_card("TUNIT%d" % (k + 1), _quoted(tunit[k]), "physical unit of field"))
    if extname:
        c.append(_card("EXTNAME", _quoted(extname), "name of this ASCII table extension"))
    return c


def _table_args(ttype, tform, tunit, extname):
    ttype, tform, tunit = _strings(ttype, "column names"), _strings(tform, "column formats"), _strings(tunit, "column units")
    if len(ttype) != len(tform) or tunit and len(tunit) != len(tform):
        raise _err("The columns' names, formats and units must be as many.")
    if len(tform) > 999:
        raise _err("A FITS table has at most 999 columns.")
    for t in ttype + tunit:
        _plain(Str(t), "column's name or unit")
    return ttype, tform, tunit, _plain(extname, "extension's name")


def _add_table(f, cards, at=None):
    if not f.hdus:
        f.add(_new_image(True, 16, []))
        f.hdus[0].open = False
        at = None
    h = HDU(cards)
    h.data = h.fill() * h.nbytes()
    h.open = True
    f.add(h, at)


def _ascii_layout(tform, tbcol=None, rowlen=0):
    """(the row's length, the columns' positions): one space between columns where none are given"""
    w = [_aform(t)[1] for t in tform]
    if tbcol is None:
        tbcol, at = [], 1
        for x in w:
            tbcol.append(at)
            at += x + 1
    need = max([p + x - 1 for p, x in zip(tbcol, w)] or [0])
    if rowlen and rowlen < need:
        raise _err("The row's length must be at least %d, where the last column ends." % need)
    return rowlen or need, tbcol


# ------------------------------------------------------------------ matlab.io.fits: files

@bs("matlab.io.fits.openFile")
def open_file(filename, fmode=Char("readonly")):
    """open a FITS file for reading, or for reading and writing; 'name[k]' moves to its k-th extension"""
    return _open_file(filename, fmode, True)


@bs("matlab.io.fits.openDiskFile")
def open_disk_file(filename, fmode=Char("readonly")):
    """open a FITS file whose name is taken as it is, brackets too"""
    return _open_file(filename, fmode, False)


@bs("matlab.io.fits.createFile")
def create_file(filename):
    """create a FITS file: an existing one is an error, or is overwritten if the name begins with '!'"""
    _may_write()
    t = _filename(filename)
    over = t.startswith("!")
    t = t[1:] if over else t
    if not t or _re.search(r"[\[\]{}]|\A\w+://|\)\Z|\A-|\.gz\Z", t):
        raise _refuse("createFile with a template, a compressed file or another extended file name.")
    p = _os.path.abspath(t)
    if _opened(p) is not None:
        raise _err("The file '%s' is open: close it first." % t)
    if _os.path.exists(p) and not over:
        raise _err("The file '%s' exists already. Put '!' before its name to overwrite it." % t)
    try:
        f = File(p, True).create()
    except OSError as e:
        raise _err("Unable to create the file '%s': %s." % (t, e.strerror or "it cannot be opened"))
    return _pointer(f)


def _forget(p):
    del _open[int(_m._scalar(p))]


@bs("matlab.io.fits.closeFile")
def close_file(fptr):
    """close a FITS file; what was changed is written"""
    f = _file(fptr)
    _forget(fptr)
    f.close()


@bs("matlab.io.fits.deleteFile")
def delete_file(fptr):
    """close a FITS file and delete it"""
    f = _writable(fptr)
    _alone(f, "deleteFile")
    if not f.all.is_at(f.path):
        raise _err("The FITS file was opened as %s, and that name is no longer its own: nothing is deleted." % f.path)
    _forget(fptr)
    f.dirty = False
    f.close()
    _os.remove(f.path)


@bs("matlab.io.fits.fileName")
def file_name(fptr):
    """the full path of an open FITS file"""
    return Char(_file(fptr).path)


@bs("matlab.io.fits.fileMode")
def file_mode(fptr):
    """'READONLY' or 'READWRITE'"""
    return Char("READWRITE" if _file(fptr).write else "READONLY")


@bs("matlab.io.fits.getOpenFiles")
def get_open_files():
    """the pointer of the open FITS file, or an empty array"""
    if not _open:
        return np.zeros((0, 0), dtype=np.uint64)
    if len(_open) > 1:
        raise _refuse("getOpenFiles with several open FITS files: the shape of its result isn't documented.")
    return np.array([[k for k in _open]], dtype=np.uint64)


_CONST = {"BYTE_IMG": 8, "SHORT_IMG": 16, "LONG_IMG": 32, "LONGLONG_IMG": 64, "FLOAT_IMG": -32, "DOUBLE_IMG": -64,
          "SBYTE_IMG": 10, "USHORT_IMG": 20, "ULONG_IMG": 40, "ULONGLONG_IMG": 80, "IMAGE_HDU": 0, "ASCII_TBL": 1,
          "BINARY_TBL": 2, "ANY_HDU": -1, "READONLY": 0, "READWRITE": 1, "RICE_1": 11, "GZIP_1": 21, "GZIP_2": 22,
          "PLIO_1": 31, "HCOMPRESS_1": 41, "NOCOMPRESS": -1, "TBIT": 1, "TBYTE": 11, "TSBYTE": 12, "TLOGICAL": 14,
          "TSTRING": 16, "TUSHORT": 20, "TSHORT": 21, "TUINT": 30, "TINT": 31, "TULONG": 40, "TLONG": 41, "TFLOAT": 42,
          "TULONGLONG": 80, "TLONGLONG": 81, "TDOUBLE": 82, "TCOMPLEX": 83, "TDBLCOMPLEX": 163}


@bs("matlab.io.fits.getConstantValue")
def get_constant_value(name):
    """the number of a named CFITSIO constant"""
    t = _text(name)
    if t not in _CONST:
        raise _err("'%s' is not a CFITSIO constant that Sagebrush knows (not supported)." % t)
    return float(_CONST[t])


@bs("matlab.io.fits.getVersion")
def get_version():
    """the version of CFITSIO whose rules these functions follow"""
    return 4.05


# ------------------------------------------------------------------ matlab.io.fits: HDUs

@bs("matlab.io.fits.getHDUnum")
def get_hdu_num(fptr):
    """the current HDU's number; the primary one is 1"""
    return float(_file(fptr).cur + 1)


@bs("matlab.io.fits.getHDUtype")
def get_hdu_type(fptr):
    """'IMAGE_HDU', 'ASCII_TBL' or 'BINARY_TBL'"""
    return Char(_hdu(fptr)[1].type)


@bs("matlab.io.fits.getNumHDUs")
def get_num_hdus(fptr):
    """the number of HDUs, without one just added whose header is still open"""
    f = _file(fptr)
    return float(len(f.hdus) - sum([h.open for h in f.hdus]))


def _move(f, k):
    if not 0 <= k < len(f.hdus):
        if f.cur < len(f.hdus):
            f.here().settle()
        raise _err("The FITS file has no HDU %d: it has %d." % (k + 1, len(f.hdus)))
    f.cur = k
    return Char(f.hdus[k].type)


@bs("matlab.io.fits.movAbsHDU")
def mov_abs_hdu(fptr, hdunum):
    """move to the HDU with a number, and return its type"""
    return _move(_file(fptr), _whole(hdunum, "HDU number") - 1)


@bs("matlab.io.fits.movRelHDU")
def mov_rel_hdu(fptr, nmove):
    """move forward or backward by a number of HDUs, and return the type"""
    f = _file(fptr)
    return _move(f, f.cur + _whole(nmove, "number of HDUs", None))


@bs("matlab.io.fits.movNamHDU")
def mov_nam_hdu(fptr, hdutype, extname, extver):
    """move to the first HDU with a type, name and version (0: any version)"""
    f = _file(fptr)
    kind = _word(hdutype, ("image_hdu", "ascii_tbl", "binary_tbl", "any_hdu"), "HDU type").upper()
    name, ver = _text(extname).strip().upper(), _whole(extver, "extension's version", 0)
    found = None
    for k, h in enumerate(f.hdus):
        if kind in ("ANY_HDU", h.type) and name and name in (h.text("EXTNAME").upper(), h.text("HDUNAME").upper()) and \
                not (ver and h.num("EXTVER", h.num("HDUVER", 1)) != ver):
            found = k
            break
    # (the search goes from the first HDU on, and back if there is no such HDU: the current one is left if either moves)
    if f.cur or found is None and len(f.hdus) > 1:
        f.leave()
    elif f.hdus:
        f.here().settle()
    if found is None:
        raise _err("The FITS file has no HDU of that type, name and version.")
    f.cur = found


@bs("matlab.io.fits.deleteHDU")
def delete_hdu(fptr):
    """delete the current HDU, or make the primary one empty, and return the type of the HDU that is then the current"""
    f, h = _hdu(fptr, True)
    if f.cur == 0:
        f.hdus[0] = HDU([_card("SIMPLE", "T", "file does conform to FITS standard"),
                         _card("BITPIX", "8", "number of bits per data pixel"), _card("NAXIS", "0", "number of data axes"),
                         _card("EXTEND", "T", "FITS dataset may contain extensions"), _STD1, _STD2])
    else:
        del f.hdus[f.cur]
        # (what was the next one is a different HDU, with no factors of its own)
        f.cur = min(f.cur, len(f.hdus) - 1)
    return Char(f.here().type)


@bs("matlab.io.fits.copyHDU")
def copy_hdu(infptr, outfptr):
    """append a copy of one file's current HDU to another file"""
    a, h = _hdu(infptr)
    f = _writable(outfptr)
    if a.all is f.all:
        raise _err("The two file pointers must be of different files.")
    c = list(h.cards)
    n = 3 + h.int("NAXIS")
    was, first = h.ext == "", not f.hdus
    if first and (h.type != "IMAGE_HDU" or h.packed):
        f.add(_new_image(True, 8, []))
        f.hdus[0].open = False
        first = False
    if was and not first:
        c = [_card("XTENSION", _quoted("IMAGE"), "IMAGE extension")] + c[1:n] + \
            [_card("PCOUNT", "0", "number of random group parameters"), _card("GCOUNT", "1", "number of random groups")] + \
            [x for x in c[n:] if _name(x) != "EXTEND" and not x.startswith((_STD1[:58], _STD2[:47]))]
        if h.raw("GROUPS") == "T":
            raise _refuse("Copying random groups to an extension.")
    elif first and not was:
        c = [_card("SIMPLE", "T", "file does conform to FITS standard")] + c[1:n] + \
            [_card("EXTEND", "T", "FITS dataset may contain extensions"), _STD1, _STD2] + \
            [x for x in c[n:] if _name(x) not in ("PCOUNT", "GCOUNT")]
    new = HDU(c, (len(c) + h.room - len(h.cards) + 35) // 36 * 36)
    new.data = h.data
    f.add(new)


@bs("matlab.io.fits.writeChecksum")
def write_checksum(fptr):
    """write the DATASUM and CHECKSUM keywords, or correct them"""
    f, h = _hdu(fptr, True)
    now = _time.strftime("%Y-%m-%dT%H:%M:%S", _time.gmtime())
    zero = "0" * 16
    if h.find("CHECKSUM") < 0:
        h.cards.append(_card("CHECKSUM", _quoted(zero), "HDU checksum updated " + now))
    old = None
    if h.find("DATASUM") < 0:
        h.cards.append(_card("DATASUM", _quoted("         0"), "data unit checksum updated " + now))
        h.put("CHECKSUM", _quoted(zero), "HDU checksum updated " + now)
    else:
        old = _number(h.raw("DATASUM"))
    data = _sum32(h.body(), 0)
    if data != (old or 0):
        h.put("DATASUM", _quoted(str(data)), "data unit checksum updated " + now)
        h.put("CHECKSUM", _quoted(zero), "HDU checksum updated " + now)
    if h.text("CHECKSUM") != zero:
        if _sum32(h.header(), data) in (0, 0xFFFFFFFF):
            return
        h.put("CHECKSUM", _quoted(zero), "HDU checksum updated " + now)
    h.put("CHECKSUM", _quoted(_checksum(_sum32(h.header(), data))))


def _sum32(b, start):
    """the 32-bit ones' complement sum of whole blocks (the standard's appendix J)"""
    if not b:
        return start
    a = np.frombuffer(b, dtype=">u4").astype(np.float64)
    s = start
    # (in parts whose sums a double holds exactly)
    for k in range(0, a.size, 1 << 20):
        s += int(a[k:k + (1 << 20)].sum())
    while s >> 32:
        s = (s & 0xFFFFFFFF) + (s >> 32)
    return s


def _checksum(s):
    """the complement of a sum as 16 letters and digits (the standard's appendix J)"""
    v = 0xFFFFFFFF - s
    out = [0] * 16
    for i in range(4):
        b = v >> (24 - 8 * i) & 255
        ch = [b // 4 + 48] * 4
        ch[0] += b % 4
        again = True
        while again:
            again = False
            for k in list(range(0x3A, 0x41)) + list(range(0x5B, 0x61)):
                for j in (0, 2):
                    if k in (ch[j], ch[j + 1]):
                        ch[j] += 1
                        ch[j + 1] -= 1
                        again = True
        for j in range(4):
            out[4 * j + i] = ch[j]
    return "".join([chr(out[(i + 15) % 16]) for i in range(16)])


# ------------------------------------------------------------------ matlab.io.fits: keywords

@bi("matlab.io.fits.getHdrSpace")
def get_hdr_space(nargout, fptr):
    """the number of records and the room for more in the header's blocks (-1: not written yet)"""
    h = _hdu(fptr, fresh=True)[1]
    n = len(h.cards)
    room = max(h.room, (n + 1 + 35) // 36 * 36)
    return _outs(nargout, [float(n), -1.0 if h.open else float(room - n - 1)])


def _record(h, name):
    i = h.find(name)
    if i < 0:
        raise _err("The current HDU has no keyword '%s'." % name)
    return i


@bs("matlab.io.fits.readCard")
def read_card(fptr, keyname):
    """a keyword's whole record"""
    h = _hdu(fptr, fresh=True)[1]
    return Char(h.cards[_record(h, _keyname(keyname))])


@bs("matlab.io.fits.readRecord")
def read_record(fptr, recnum):
    """the record with a number"""
    h = _hdu(fptr, fresh=True)[1]
    k = _whole(recnum, "record number")
    if k > len(h.cards):
        raise _err("The record number must be at most %d." % len(h.cards))
    return Char(h.cards[k - 1])


def _read(fptr, keyname):
    h = _hdu(fptr, fresh=True)[1]
    i = _record(h, _keyname(keyname))
    v, c = _parse(h.cards[i])
    if v == "":
        raise _err("The keyword '%s' has no value." % _keyname(keyname))
    return h, i, v, c


@bi("matlab.io.fits.readKey")
def read_key(nargout, fptr, keyname):
    """a keyword's value as text, and its comment"""
    _, _, v, c = _read(fptr, keyname)
    return _outs(nargout, [Char(_unquote(v)), Char(c)])


@bi("matlab.io.fits.readKeyLongStr")
def read_key_long_str(nargout, fptr, keyname):
    """a string value with the CONTINUE records after it, and its comment"""
    h, i, v, c = _read(fptr, keyname)
    s = _unquote(v)
    while v.startswith("'") and s.endswith("&") and i + 1 < len(h.cards) and h.cards[i + 1].startswith("CONTINUE  "):
        i += 1
        v, more = _parse(h.cards[i])
        s = s[:-1] + _unquote(v)
        c += more
    return _outs(nargout, [Char(s), Char(c)])


@bi("matlab.io.fits.readKeyDbl")
def read_key_dbl(nargout, fptr, keyname):
    """a keyword's value as a double, and its comment"""
    _, _, v, c = _read(fptr, keyname)
    x = {"T": 1, "F": 0}.get(v, _number(v))
    if x is None:
        raise _err("The keyword '%s' is not a real number." % _keyname(keyname))
    return _outs(nargout, [float(x), Char(c)])


@bi("matlab.io.fits.readKeyLongLong")
def read_key_long_long(nargout, fptr, keyname):
    """a keyword's value as an int64, and its comment"""
    _, _, v, c = _read(fptr, keyname)
    x = {"T": 1, "F": 0}.get(v, _number(v))
    if x is None:
        raise _err("The keyword '%s' is not a real number." % _keyname(keyname))
    if abs(x) > _BIG:
        raise _err("The keyword's value is beyond 2^53: such int64 values are not supported in Sagebrush.")
    return _outs(nargout, [np.array([[int(x)]], dtype=np.int64), Char(c)])


@bi("matlab.io.fits.readKeyCmplx")
def read_key_cmplx(nargout, fptr, keyname):
    """a keyword's value as a complex double, and its comment"""
    _, _, v, c = _read(fptr, keyname)
    p = [_number(x) for x in v[1:-1].split(",")] if v.startswith("(") and v.endswith(")") else []
    if len(p) != 2 or None in p:
        raise _err("The keyword '%s' is not a complex number." % _keyname(keyname))
    return _outs(nargout, [complex(p[0], p[1]), Char(c)])


@bs("matlab.io.fits.readKeyUnit")
def read_key_unit(fptr, keyname):
    """the units in brackets at the start of a keyword's comment"""
    _, _, _, c = _read(fptr, keyname)
    k = _re.match(r"\[([^\]]*)\]", c)
    return Char(k.group(1) if k else "")


@bs("matlab.io.fits.writeKeyUnit")
def write_key_unit(fptr, keyname, unit):
    """put units in brackets at the start of a keyword's comment"""
    _hdu(fptr, True, True)
    h, i, v, c = _read(fptr, keyname)
    u = _plain(unit, "unit")
    if len(u) > 45:
        raise _err("The unit is too long: it can have at most 45 characters.")
    c = _re.sub(r"\A\[[^\]]*\] *", "", c)
    h.cards[i] = _card(("HIERARCH " if h.cards[i].startswith("HIERARCH ") else "") + _name(h.cards[i]), v, ("[" + u + "] " if u else "") + c)


@bs("matlab.io.fits.writeKey")
def write_key(fptr, keyname, value, comment=None, decimals=None):
    """add a keyword with a value, or change an existing one's"""
    h = _hdu(fptr, True, True)[1]
    name = _keyname(keyname)
    _plain(Str(name), "keyword's name")
    if _LAYOUT.match(_bare_name(name)):
        raise _refuse("Writing the keyword %s, which says how the data are stored." % _bare_name(name))
    com = None if comment is None else _plain(comment, "comment")
    if decimals is not None:
        decimals = _whole(decimals, "number of decimals", 0)
    if _istext(value):
        s = _plain(value, "keyword's value")
        if _before(name) + len(_quoted(s)) > 80:
            i = h.find(name)
            if i >= 0 and com is None:
                com = _parse(h.cards[i])[1]
            new = _longstr(name, s, com or "")
            if h.find("LONGSTRN") < 0:
                h.cards.append(_card("LONGSTRN", _quoted("OGIP 1.0"), "The HEASARC Long String Convention may be used."))
                h.cards += _LONGWARN
            if i >= 0:
                h.drop(i)
            else:
                i = len(h.cards)
            h.cards[i:i] = new
            return
        v = _quoted(s)
    else:
        a = _numeric(value, "keyword's value")
        if a.size != 1:
            raise _err("The keyword's value must be text or a scalar.")
        if a.dtype.kind == "b":
            v = "T" if a.reshape(-1).tolist()[0] else "F"
        elif a.dtype.kind in "iu":
            v = str(int(a.reshape(-1).tolist()[0]))
        else:
            x = a.reshape(-1).tolist()[0]
            if a.dtype.kind == "c":
                # (without decimals the page's example has none, and so one significant digit)
                v = "(%s, %s)" % (_real(x.real, decimals or 0), _real(x.imag, decimals or 0))
            else:
                v = _real(x, decimals, 7 if a.dtype.itemsize == 4 else 15)
    h.put(name, v, com)


def _lines(fptr, key, text, what):
    h = _hdu(fptr, True, True)[1]
    t = _plain(text, what)
    h.cards += [(key + t[k:k + 72]).rstrip() for k in range(0, len(t), 72)]


@bs("matlab.io.fits.writeComment")
def write_comment(fptr, comment):
    """append COMMENT records with a text"""
    _lines(fptr, "COMMENT ", comment, "comment")


@bs("matlab.io.fits.writeHistory")
def write_history(fptr, history):
    """append HISTORY records with a text"""
    _lines(fptr, "HISTORY ", history, "history")


@bs("matlab.io.fits.writeDate")
def write_date(fptr):
    """write the DATE keyword with the time now, UTC"""
    h = _hdu(fptr, True, True)[1]
    h.put("DATE", _quoted(_time.strftime("%Y-%m-%dT%H:%M:%S", _time.gmtime())), "file creation date (YYYY-MM-DDThh:mm:ss UT)")


def _drop(h, i):
    n = _name(h.cards[i])
    if _LAYOUT.match(n):
        raise _refuse("Deleting the keyword %s, which says how the data are stored." % n)
    h.drop(i)


@bs("matlab.io.fits.deleteKey")
def delete_key(fptr, keyname):
    """delete the first record of a keyword"""
    h = _hdu(fptr, True, True)[1]
    _drop(h, _record(h, _keyname(keyname)))


@bs("matlab.io.fits.deleteRecord")
def delete_record(fptr, keynum):
    """delete the record with a number"""
    h = _hdu(fptr, True, True)[1]
    k = _whole(keynum, "record number")
    if k > len(h.cards):
        raise _err("The record number must be at most %d." % len(h.cards))
    _drop(h, k - 1)


# ------------------------------------------------------------------ matlab.io.fits: images

def _axes(naxes):
    """MATLAB's sizes (rows, columns, ...) as NAXIS1, NAXIS2, ..."""
    n = _wholes(naxes, "image's sizes", 0)
    return [n[1], n[0]] + n[2:] if len(n) > 1 else n


def _bitpix(v):
    t = _text(v).lower() if _istext(v) else ""
    if t not in _IMG:
        raise _err("The image's type must be one of: %s." % ", ".join('"%s"' % x for x in _IMG))
    return _IMG[t]


@bs("matlab.io.fits.createImg")
def create_img(fptr, bitpix, naxes):
    """append an image, the primary one in an empty file"""
    f = _writable(fptr)
    b, n = _bitpix(bitpix), _axes(naxes)
    if f.packing and n:
        h = _new_packed(f, b, n)
        if not f.hdus:
            f.add(_new_image(True, 16, []))
            f.hdus[0].open = False
    else:
        h = _new_image(not f.hdus, b, n)
    if f.hdus:
        f.here()
    f.add(h)


@bs("matlab.io.fits.insertImg")
def insert_img(fptr, bitpix, naxes):
    """insert an image after the current HDU"""
    f = _writable(fptr)
    if f.packing:
        raise _refuse("insertImg with a compression algorithm set.")
    b, n = _bitpix(bitpix), _axes(naxes)
    if f.hdus:
        f.here()
        f.add(_new_image(False, b, n), f.cur + 1)
    else:
        f.add(_new_image(True, b, n))


@bs("matlab.io.fits.getImgSize")
def get_img_size(fptr):
    """an image's sizes: rows, columns, ..."""
    n = _img_info(_hdu(fptr)[1])[1]
    return _row([n[1], n[0]] + n[2:] if len(n) > 1 else n)


@bs("matlab.io.fits.getImgType")
def get_img_type(fptr):
    """an image's type, 'BYTE_IMG' and so on"""
    return Char(_IMGNAME[_img_info(_hdu(fptr)[1])[0]])


def _bscale(h):
    if h.scale is not None:
        return h.scale
    return float(h.num("BSCALE", 1)), float(h.num("BZERO", 0))


@bs("matlab.io.fits.setBscale")
def set_bscale(fptr, bscale, bzero):
    """scale the image's values with these factors from now on, whatever its header says"""
    f, h = _hdu(fptr)
    _alone(f, "setBscale")
    _img_info(h)
    s = _factor(bscale, "scale")
    if s == 0:
        raise _err("The scale must not be 0.")
    h.scale = (s, _factor(bzero, "zero"))


@bs("matlab.io.fits.readImg")
def read_img(fptr, fpixel=None, lpixel=None, inc=None):
    """an image, or its part from one pixel to another in steps, scaled"""
    h = _hdu(fptr)[1]
    if (fpixel is None) != (lpixel is None):
        raise _err("readImg needs both the first pixel and the last one.")
    a = _image(h)
    s, z = _bscale(h)
    if (s != 1 or z != 0) and a.dtype.kind != "f":
        raise _refuse("readImg of an integer image with scaling factors: the class of its result isn't documented. fitsread "
                      "reads it as double, and setBscale(fptr, 1, 0) before readImg gives the stored integers.")
    if fpixel is not None:
        d = list(_axes_of(h))
        p, q = _wholes(fpixel, "first pixel"), _wholes(lpixel, "last pixel")
        i = _wholes(inc, "increment") if inc is not None else [1] * len(d)
        if not len(p) == len(q) == len(i) == len(d):
            raise _err("The pixels and the increment must have as many elements as the image has dimensions, %d." % len(d))
        if any(not x <= y <= n for x, y, n in zip(p, q, d)):
            raise _err("The last pixel must be at or after the first, and inside the image.")
        a = _region(a, [(x - 1, k, y - 1) for x, k, y in zip(p, i, q)])
    if s != 1 or z != 0:
        a = (a.astype(np.float64) * s + z).astype(a.dtype)
    return _box(a)


def _axes_of(h):
    n = _img_info(h)[1]
    return [n[1], n[0]] + n[2:]


@bs("matlab.io.fits.writeImg")
def write_img(fptr, data, fpixel=None):
    """write an image, or a part of it that begins at a pixel"""
    f, h = _hdu(fptr, True)
    a = _numeric(data, "image data")
    if a.dtype.kind not in "iuf":
        raise _err("The image data must be real numbers.")
    bitpix, axes = _img_info(h)
    if len(axes) < 2:
        raise _refuse("writeImg to an image with fewer than two axes.")
    d = _axes_of(h)
    have = list(_dims(data))
    s, z = _bscale(h)
    t = _BITPIX[bitpix]
    have += [1] * (len(d) - len(have))
    if fpixel is None:
        if have != d:
            raise _err("The data's size must be the image's, %s." % "-by-".join(map(str, d)))
    elif len(have) != len(d):
        raise _err("The data have more dimensions than the image.")
    p = _wholes(fpixel, "first pixel") if fpixel is not None else [1] * len(d)
    if len(p) != len(d):
        raise _err("The first pixel must have as many elements as the image has dimensions, %d." % len(d))
    if any(x - 1 + m > n for x, m, n in zip(p, have, d)):
        raise _err("The data must fit in the image, which is %s." % "-by-".join(map(str, d)))
    new = _contig(_swap(a.reshape(tuple(reversed(have)))))
    raw = _encode(new, t, s, z)
    if have != d:
        old = _image(h)
        old = _swap(old.reshape(tuple(reversed(d)))).copy()
        at = tuple(slice(x - 1, x - 1 + m) for x, m in zip([p[1], p[0]] + p[2:], [have[1], have[0]] + have[2:]))
        old[tuple(reversed(at))] = _native(raw, t).reshape(new.shape)
        raw = _encode(_contig(old), t)
    if h.packed:
        if h.find("ZBLANK") >= 0 or h.text("ZCMPTYPE") not in ("RICE_1", "GZIP_1", "GZIP_2"):
            raise _refuse("Writing to this compressed FITS image.")
        _pack(h, _native(raw, t).reshape(tuple(reversed(axes))), bitpix, axes)
    else:
        h.data = raw


@bs("matlab.io.fits.isCompressedImg")
def is_compressed_img(fptr):
    """whether the current HDU is a compressed image"""
    return _hdu(fptr)[1].packed


@bs("matlab.io.fits.setCompressionType")
def set_compression_type(fptr, comptype):
    """the algorithm that compresses the images created from now on"""
    f = _writable(fptr)
    t = _word(comptype, ("gzip", "gzip2", "rice", "plio", "hcompress", "nocompress"), "compression algorithm").upper()
    if t in ("PLIO", "HCOMPRESS"):
        raise _refuse("The compression algorithm %s." % t)
    f.packing = None if t == "NOCOMPRESS" else t


@bs("matlab.io.fits.setHCompScale")
def set_hcomp_scale(fptr, scale):
    """refused: Sagebrush doesn't have the HCOMPRESS algorithm"""
    raise _refuse("The compression algorithm HCOMPRESS, which setHCompScale is for.")


@bs("matlab.io.fits.setHCompSmooth")
def set_hcomp_smooth(fptr, smooth):
    """refused: Sagebrush doesn't have the HCOMPRESS algorithm"""
    raise _refuse("The compression algorithm HCOMPRESS, which setHCompSmooth is for.")


@bs("matlab.io.fits.imgCompress")
def img_compress(infptr, outfptr):
    """append a compressed copy of one file's current image to another file"""
    a, h = _hdu(infptr)
    f = _writable(outfptr)
    if a.all is f.all:
        raise _err("The two file pointers must be of different files.")
    if h.packed:
        raise _refuse("imgCompress of an image that is compressed already.")
    bitpix, axes = _img_info(h)
    if not axes:
        raise _err("The current HDU has no image to compress.")
    v = _image(h)
    was, f.packing = f.packing, f.packing or "RICE"
    try:
        new = _new_packed(f, bitpix, axes)
    finally:
        f.packing = was
    # (the image's own keywords, under the names a compressed image has for those of its data)
    c = [x for x in new.cards if _name(x) != "ZSIMPLE" and _name(x)[:7] != "ZBITPIX" and _name(x)[:6] != "ZNAXIS"]
    if h.find("EXTNAME") < 0:
        c.append("EXTNAME = 'COMPRESSED_IMAGE'".ljust(80))
    for x in h.cards:
        k = _name(x)
        if k in ("CHECKSUM", "DATASUM"):
            x = "ZH" + x[2:] if k == "CHECKSUM" else "ZDATASUM" + x[8:]
        elif k in ("SIMPLE", "XTENSION", "BITPIX", "EXTEND", "BLOCKED", "PCOUNT", "GCOUNT") or k[:5] == "NAXIS" and (k[5:].isdigit() or k == "NAXIS"):
            x = {"XTENSION": "ZTENSION"}.get(k, "Z" + k).ljust(8) + x[8:]
        c.append(x)
    new.cards = c
    _pack(new, _contig(_swap(v)), bitpix, axes)
    if not f.hdus:
        f.add(_new_image(True, 16, []))
        f.hdus[0].open = False
    f.here()
    f.add(new)
    # (the settings are for one image, as in the library)
    f.packing = f.tile = None


@bs("matlab.io.fits.setTileDim")
def set_tile_dim(fptr, tiledims):
    """the size of the tiles that compressed images created from now on have: rows, columns, ..."""
    f = _writable(fptr)
    n = _wholes(tiledims, "tile's sizes")
    f.tile = [n[1], n[0]] + n[2:] if len(n) > 1 else n


# ------------------------------------------------------------------ matlab.io.fits: tables

@bs("matlab.io.fits.createTbl")
def create_tbl(fptr, tbltype, nrows, ttype, tform, tunit=None, extname=Char("")):
    """append an ASCII or binary table"""
    f = _writable(fptr)
    kind = _word(tbltype, ("binary", "ascii"), "table's type")
    n = _whole(nrows, "number of rows", 0)
    ttype, tform, tunit, extname = _table_args(ttype, tform, Cell([], (0, 0)) if tunit is None else tunit, extname)
    if kind == "binary":
        c = _bin_cards(n, ttype, tform, tunit, extname)
    else:
        w, at = _ascii_layout(tform)
        c = _ascii_cards(w, n, ttype, at, tform, tunit, extname)
    if f.hdus:
        f.here()
    _add_table(f, c)
    return fptr


@bs("matlab.io.fits.insertBTbl")
def insert_btbl(fptr, nrows, ttype, tform, tunit, extname, pcount):
    """insert a binary table after the current HDU (its heap grows as needed, whatever pcount is)"""
    f = _writable(fptr)
    n = _whole(nrows, "number of rows", 0)
    _whole(pcount, "size of the heap", 0)
    c = _bin_cards(n, *_table_args(ttype, tform, tunit, extname))
    if f.hdus:
        f.here()
    _add_table(f, c, f.cur + 1)


@bs("matlab.io.fits.insertATbl")
def insert_atbl(fptr, rowlen, nrows, ttype, tbcol, tform, tunit, extname):
    """insert an ASCII table after the current HDU; a row length of 0 is where its last column ends"""
    f = _writable(fptr)
    w, n = _whole(rowlen, "row's length", 0), _whole(nrows, "number of rows", 0)
    ttype, tform, tunit, extname = _table_args(ttype, tform, tunit, extname)
    at = _wholes(tbcol, "columns' positions")
    if len(at) != len(tform):
        raise _err("The columns' positions and formats must be as many.")
    w, at = _ascii_layout(tform, at, w)
    if f.hdus:
        f.here()
    _add_table(f, _ascii_cards(w, n, ttype, at, tform, tunit, extname), f.cur + 1)


@bs("matlab.io.fits.insertRows")
def insert_rows(fptr, firstrow, nrows):
    """insert empty rows, the first of them at a row's number"""
    h = _table(_hdu(fptr, True)[1])
    at, n, w, have = _whole(firstrow, "first row") - 1, _whole(nrows, "number of rows", 0), h.int("NAXIS1"), h.int("NAXIS2")
    if at > have:
        raise _err("The first row must be at most %d, one after the table's last." % (have + 1))
    d = bytes(h.data[:w * have])
    _set_rows(h, d[:w * at] + h.fill() * (w * n) + d[w * at:], have + n)


@bs("matlab.io.fits.deleteRows")
def delete_rows(fptr, firstrow, nrows):
    """delete rows, the first of them at a row's number"""
    h = _table(_hdu(fptr, True)[1])
    at, n, w, have = _whole(firstrow, "first row") - 1, _whole(nrows, "number of rows", 0), h.int("NAXIS1"), h.int("NAXIS2")
    if at + n > have:
        raise _err("The rows to delete must be in the table, which has %d." % have)
    d = bytes(h.data[:w * have])
    _set_rows(h, d[:w * at] + d[w * (at + n):], have - n)
    _compact(h)


_INDEXED = _re.compile(r"(T(?:BCOL|FORM|TYPE|SCAL|UNIT|NULL|ZERO|DISP|LMIN|LMAX|DMIN|DMAX|CTYP|CRPX|CRVL|CDLT|CROT|CUNI|DIM))(\d+)\Z")


def _renumber(h, num, by):
    """the records of the columns from num on, for columns that move by one (by -1: column num's are deleted)"""
    out = []
    for c in h.cards:
        k = _INDEXED.match(c[:8].rstrip())
        if k and int(k.group(2)) >= num:
            if by < 0 and int(k.group(2)) == num:
                continue
            c = (k.group(1) + str(int(k.group(2)) + by)).ljust(8) + c[8:]
        out.append(c)
    h.cards = out
    h._touched = {k + by if k >= num else k for k in h._touched if by > 0 or k != num}


def _shift(h, at, by):
    """the positions of an ASCII table's columns after a character, moved"""
    for k in range(h.int("TFIELDS")):
        p = h.int("TBCOL%d" % (k + 1))
        if p > at:
            h.put("TBCOL%d" % (k + 1), str(p + by))


@bs("matlab.io.fits.deleteCol")
def delete_col(fptr, colnum):
    """delete a table's column"""
    h = _hdu(fptr, True)[1]
    c = _column(h, colnum)
    cols = _columns(h)
    at, n = c.at, c.size
    if c.ascii:
        # (and one space beside it, if there is one)
        if c.num < len(cols):
            n += cols[c.num].at - c.at - n > 0
        elif c.num > 1 and c.at - cols[-2].at - cols[-2].size > 0:
            at, n = at - 1, n + 1
        if any(x.num != c.num and x.at < at + n and x.at + x.size > at for x in cols):
            raise _refuse("Deleting a column that overlaps another one.")
    a = _grid(h)
    keep = np.concatenate([a[:, :at], a[:, at + n:]], axis=1)
    _set_rows(h, _contig(keep).tobytes(), a.shape[0], a.shape[1] - n)
    if c.ascii:
        _shift(h, at, -n)
    h.put("TFIELDS", str(len(cols) - 1))
    h.tscale = {}  # (as the library, which reads the columns' records again)
    _renumber(h, c.num, -1)


@bs("matlab.io.fits.insertCol")
def insert_col(fptr, colnum, ttype, tform):
    """insert an empty column at a column's number, or after the last"""
    h = _table(_hdu(fptr, True)[1])
    cols = _columns(h)
    num = min(_whole(colnum, "column number"), len(cols) + 1)
    name, form = _plain(ttype, "column's name"), _plain(tform, "column's format").strip().upper()
    ascii_ = h.type == "ASCII_TBL"
    n = _aform(form)[1] + 1 if ascii_ else _bwidth(form)
    if ascii_ and [c.at for c in cols] != sorted(c.at for c in cols):
        raise _refuse("Inserting a column in an ASCII table whose columns are not in order.")
    a = _grid(h)
    last = num > len(cols)
    at = a.shape[1] if last else cols[num - 1].at
    new = np.full((a.shape[0], n), 32 if ascii_ else 0, dtype=np.uint8)
    _set_rows(h, _contig(np.concatenate([a[:, :at], new, a[:, at:]], axis=1)).tobytes(), a.shape[0], a.shape[1] + n)
    if ascii_:
        _shift(h, at, n)
    h.put("TFIELDS", str(len(cols) + 1))
    h.tscale = {}
    if not last:
        _renumber(h, num, 1)
    h.cards += [_card("TTYPE%d" % num, _quoted(name), "label for field"), _card("TFORM%d" % num, _quoted(form), "format of field")]
    if ascii_:
        h.cards.append(_card("TBCOL%d" % num, str(at + (2 if last else 1)), "beginning column of field"))


@bs("matlab.io.fits.getNumCols")
def get_num_cols(fptr):
    """a table's number of columns"""
    return float(_table(_hdu(fptr)[1]).int("TFIELDS"))


@bs("matlab.io.fits.getNumRows")
def get_num_rows(fptr):
    """a table's number of rows"""
    return float(_table(_hdu(fptr)[1]).int("NAXIS2"))


@bi("matlab.io.fits.getColName")
def get_col_name(nargout, fptr, templt, casesen=False):
    """the numbers and names of the columns whose names match a template with * ? and #, or of the column with a number"""
    cols = _columns(_table(_hdu(fptr)[1]))
    t = _text(templt).rstrip()
    how = 0 if _m._scalar(casesen) else _re.I
    same = [c for c in cols if c.name == t or how and c.name.upper() == t.upper()]
    if not same:
        p = "".join([{"*": ".*", "?": ".", "#": "[0-9]+"}.get(x) or _re.escape(x) for x in t])
        same = [c for c in cols if _re.match(p + r"\Z", c.name, how)]
    if not same and _re.match(r"\d+\Z", t) and 1 <= int(t) <= len(cols):
        same = [cols[int(t) - 1]]
    if not same:
        raise _err("The table has no column whose name matches '%s'." % t)
    return _outs(nargout, [_row([c.num for c in same]), _cellrow([c.name for c in same])])


def _coltype(c, eq):
    if c.var:
        raise _refuse("The type of a variable-length column: how it is named isn't documented.")
    return [Char(_eqcode(c.code, c.scale, c.zero) if eq else c.code), float(c.rep), float(c.width if c.letter == "A" or c.ascii else _BIN[c.letter][1])]


@bi("matlab.io.fits.getColType")
def get_col_type(nargout, fptr, colnum):
    """a column's type, repeat count and width in bytes"""
    return _outs(nargout, _coltype(_column(_hdu(fptr)[1], colnum), False))


@bi("matlab.io.fits.getEqColType")
def get_eq_col_type(nargout, fptr, colnum):
    """the type that holds a column's scaled values, its repeat count and width in bytes"""
    return _outs(nargout, _coltype(_column(_hdu(fptr)[1], colnum), True))


def _head(fptr, kind):
    h = _hdu(fptr)[1]
    if h.type != kind or h.packed:
        raise _err("The current HDU is not %s table." % ("an ASCII" if kind == "ASCII_TBL" else "a binary"))
    return h


@bi("matlab.io.fits.getAColParms")
def get_acol_parms(nargout, fptr, colnum):
    """an ASCII table's column: name, position, unit, format, scale, zero, undefined value's text and display format"""
    c = _column(_head(fptr, "ASCII_TBL"), colnum)
    if c.null is None and nargout >= 7:
        raise _refuse("getAColParms' text of undefined values for a column without one: it isn't documented.")
    return _outs(nargout, [Char(c.name), float(c.at + 1), Char(c.unit), Char(c.tform), c.scale, c.zero, Char(c.null or ""), Char(c.disp)])


@bi("matlab.io.fits.getBColParms")
def get_bcol_parms(nargout, fptr, colnum):
    """a binary table's column: name, unit, type's letter, repeat count, scale, zero, undefined value and display format"""
    c = _column(_head(fptr, "BINARY_TBL"), colnum)
    if c.null is None and nargout >= 7:
        raise _refuse("getBColParms' undefined value for a column without one: it isn't documented.")
    if c.var == "Q":
        raise _refuse("getBColParms of a column with 64-bit descriptors.")
    if c.null is not None and abs(c.null) > _BIG:
        raise _refuse("getBColParms of a column whose undefined value is beyond 2^53.")
    return _outs(nargout, [Char(c.name), Char(c.unit), Char(c.var + c.letter), float(c.rep), c.scale, c.zero,
            np.array([[int(c.null or 0)]], dtype=np.int64), Char(c.disp)])


@bi("matlab.io.fits.readATblHdr")
def read_atbl_hdr(nargout, fptr):
    """an ASCII table's row length, number of rows, columns' names, positions, formats and units, and name"""
    h = _head(fptr, "ASCII_TBL")
    c = _columns(h)
    return _outs(nargout, [float(h.int("NAXIS1")), float(h.int("NAXIS2")), _cellrow([x.name for x in c]), _row([x.at + 1 for x in c]),
            _cellrow([x.tform for x in c]), _cellrow([x.unit for x in c]), Char(h.text("EXTNAME"))])


@bi("matlab.io.fits.readBTblHdr")
def read_btbl_hdr(nargout, fptr):
    """a binary table's number of rows, columns' names, formats and units, name, and heap's size"""
    h = _head(fptr, "BINARY_TBL")
    c = _columns(h)
    return _outs(nargout, [float(h.int("NAXIS2")), _cellrow([x.name for x in c]), _cellrow([x.tform for x in c]),
            _cellrow([x.unit for x in c]), Char(h.text("EXTNAME")), float(h.int("PCOUNT", 0))])


@bs("matlab.io.fits.setTscale")
def set_tscale(fptr, colnum, tscale, tzero):
    """scale a column's values with these factors from now on, whatever the header says"""
    f, h = _hdu(fptr)
    _alone(f, "setTscale")
    c = _column(h, colnum)
    s = _factor(tscale, "scale")
    if s == 0:
        raise _err("The scale must not be 0.")
    h.tscale[c.num] = (s, _factor(tzero, "zero"))


def _rows(h, first, count):
    n = h.int("NAXIS2")
    if first is None:
        return 0, n
    if count is None:
        raise _err("readCol needs both the first row and the number of rows.")
    a, k = _whole(first, "first row") - 1, _whole(count, "number of rows", 0)
    if a + k > n:
        raise _err("The rows must be in the table, which has %d." % n)
    return a, k


# (what CFITSIO leaves where a real value is undefined, its FLOATNULLVALUE and DOUBLENULLVALUE)
_UNDEF = {"f4": -9.11912E-36, "f8": -9.1191291391491E-36}


_LIMITS = {"u1": (0, 255), "i1": (-128, 127), "i2": (-32768, 32767), "u2": (0, 65535), "i4": (-2147483648, 2147483647),
           "u4": (0, 4294967295), "f4": (-3.4028234663852886e38, 3.4028234663852886e38)}
_INTNAME = {"u1": "uint8", "i1": "int8", "i2": "int16", "u2": "uint16", "i4": "int32", "u4": "uint32", "i8": "int64"}


@bi("matlab.io.fits.readCol")
def read_col(nargout, fptr, colnum, firstrow=None, numrows=None):
    """a column's values, scaled, a row of them for each of the table's rows, and which are undefined"""
    h = _hdu(fptr)[1]
    c = _column(h, colnum)
    first, count = _rows(h, firstrow, numrows)
    if c.var:
        raise _refuse("readCol of a variable-length column: the form of its result isn't documented.")
    if c.letter == "A":
        raise _refuse("readCol of a text column: the form of its result isn't documented. fitsread reads it in a cell array.")
    if c.letter == "L":
        b = np.frombuffer(_bytes_of(h, c, first, count), dtype=np.uint8)
        return _outs(nargout, [_box(_by_rows(b == 84, count)), _box(_by_rows((b != 84) & (b != 70), count))])
    a, bad = _numbers(h, c, first, count)
    if c.letter == "X":
        return _outs(nargout, [_box(_by_rows(a.astype(np.int8), count)), _box(_by_rows(bad, count))])
    s, z = c.scale, c.zero
    if c.letter in "CM" and not c.ascii:
        if s != 1 or z != 0:
            raise _refuse("readCol of a complex column with scaling factors.")
        a = a[::2] + 1j * a[1::2].astype(np.float64)
        bad = bad[::2] | bad[1::2]
        a = a.astype(np.complex64 if c.letter == "C" else np.complex128)
        if np.any(bad):
            raise _refuse("readCol of a complex column with undefined values: what it gives for them isn't documented.")
        return _outs(nargout, [_box(_by_rows(a, count)), _box(_by_rows(bad, count))])
    t = _CLASS.get(_eqcode(c.code, s, z))
    if t is None:
        raise _refuse("readCol of unsigned 64-bit integers.")
    if s != 1 or z != 0:
        a = a.astype(np.float64) * s + z
        real = t[0] == "f"
        a = np.where(bad, _UNDEF[t] if c.letter in "DE" and not c.ascii else 0.0, a)
        if real is False:
            a = np.rint(a)
    elif t[0] == "f" and not c.ascii:
        a = np.where(bad, _UNDEF[t], a)
    if c.ascii or s != 1 or z != 0:
        # (an I12 field may hold more than the int32 its format stands for)
        size = np.where(bad, 0.0, np.abs(a.astype(np.float64)))
        lo, hi = _LIMITS.get(t, (-np.inf, np.inf))
        if a.size and (size.max() > hi if t[0] == "f" else bool(np.any(~bad & ((a < lo) | (a > hi))))):
            raise _err("Column %d has a value that %s, the type of its format %s, can't hold. fitsread reads it as double."
                       % (c.num, {"f4": "single", "f8": "double"}.get(t) or _INTNAME[t], c.tform))
    return _outs(nargout, [_box(_by_rows(a.astype(np.dtype(t)), count)), _box(_by_rows(bad, count))])


def _compact(h):
    """the heap without what no row refers to, as rows are deleted"""
    var = [c for c in _columns(h) if c.var]
    if not var or h.int("PCOUNT") == 0:
        return
    at = _theap(h)
    d = bytes(h.data)
    new, n = [], 0
    for c in var:
        size, rows = (_BIN[c.letter][1] if c.letter != "X" else None), []
        for k, p in c.descriptors(h):
            m = k * size if size else (k + 7) // 8
            rows.append(_struct.pack(">ii" if c.var == "P" else ">qq", k, n if m else 0))
            new.append(d[at + p:at + p + m])
            n += m
        if rows and c.size:
            _put_bytes(h, c, 0, b"".join(rows))
        h._touched = set(h._touched) | {c.num}
    h.data = bytes(h.data[:at]) + b"".join(new)
    h.put("PCOUNT", str(n))


def _need_rows(h, n):
    have, w = h.int("NAXIS2"), h.int("NAXIS1")
    if n > have:
        _set_rows(h, bytes(h.data[:w * have]) + h.fill() * (w * (n - have)), n)


def _to_column(c, v, letter):
    """a value's rows as a binary column's bytes: v is a MATLAB matrix, or a vector for one row of a variable column"""
    a = _numeric(v, "column's data")
    k = a.dtype.kind
    flat = _contig(a.transpose((1, 0)) if a.ndim == 2 else a).reshape(-1)
    if letter == "L":
        if k != "b":
            raise _err("A logical column's data must be logical.")
        return np.where(flat, 84, 70).astype(np.uint8).tobytes()
    if k == "b":
        raise _refuse("Writing logical values to a column that isn't logical.")
    if letter in "CM":
        if k != "c":
            raise _refuse("Writing real numbers to a complex column.")
        t = _BIN[letter][2]
        if c.scale != 1 or c.zero != 0:
            raise _refuse("Writing to a complex column with scaling factors.")
        both = np.stack([flat.real, flat.imag], 1)
        return _encode(_contig(both).reshape(-1), t)
    if k == "c":
        raise _err("Complex values can't be written to a column of real numbers.")
    return _encode(flat, _BIN[letter][2], c.scale, c.zero)


def _ascii_text(c, v):
    """a column vector as an ASCII table's fields"""
    a = _numeric(v, "column's data")
    if a.dtype.kind == "b":
        raise _refuse("Writing logical values to a column that isn't logical.")
    if a.dtype.kind == "c":
        raise _err("Complex values can't be written to a column of real numbers.")
    out = []
    for x in a.reshape(-1).tolist():
        if x != x or abs(x) == float("inf"):
            raise _err("NaN and Inf can't be written to an ASCII table.")
        if c.scale != 1 or c.zero != 0:
            x = (x - c.zero) / c.scale
        f = "%*d" % (c.width, int(x)) if c.letter == "I" else ("%*.*f" if c.letter == "F" else "%*.*E") % (c.width, c.dec, x)
        if len(f) > c.width:
            raise _err("A value is too wide for the column's format, %s." % c.tform)
        out.append(f)
    return "".join(out).encode("latin-1")


@bs("matlab.io.fits.writeCol")
def write_col(fptr, colnum, firstrow, coldata):
    """write rows of a column from a row's number on; the table grows as needed"""
    h = _hdu(fptr, True)[1]
    c = _column(h, colnum)
    first = _whole(firstrow, "first row") - 1
    if c.var:
        if type(coldata) is not Cell or len(coldata.shape) != 2 or 1 not in coldata.shape and coldata.a:
            raise _err("A variable-length column's data must be a cell array, with a cell for each row.")
        if c.letter not in "BCDEIJKLM":
            raise _refuse("Writing variable-length arrays of text or bits.")
        size = _BIN[c.letter][1]
        parts = []
        for v in coldata.a:
            d = _dims(v)
            if len(d) > 2 or _m._numel(v) and 1 not in d:
                raise _err("Each cell of a variable-length column's data must be a vector.")
            parts.append(_to_column(c, v, c.letter) if _m._numel(v) else b"")
        _need_rows(h, first + len(parts))
        at = len(h.data) - _theap(h)
        rows = []
        for b in parts:
            if c.var == "P" and at + len(b) >= 2 ** 31:
                raise _err("The table's variable-length arrays are 2 GB or more: they need a 'Q' format.")
            rows.append(_struct.pack(">ii" if c.var == "P" else ">qq", len(b) // size, at if b else 0))
            at += len(b)
        _put_bytes(h, c, first, b"".join(rows))
        new = b"".join(parts)
        if new:
            h.data = bytes(h.data) + new
            h.put("PCOUNT", str(h.int("PCOUNT") + len(new)))
        h._touched = set(h._touched) | {c.num}
        return
    if c.letter == "A":
        if type(coldata) is not Char:
            raise _err("A text column's data must be a character array, with a row for each of the table's rows; char makes "
                       "one of a string array or a cell array.")
        if c.width != c.rep and not c.ascii:
            raise _refuse("Writing a column with several strings in a row.")
        fill = " " if c.ascii else "\0"
        rows = [r[:c.width].ljust(c.width, fill) for r in coldata.rows()]
        if any(ord(x) > 126 for r in rows for x in r):
            raise _err("A FITS table's text must be ASCII.")
        b, n = "".join(rows).encode("latin-1"), len(rows)
    else:
        if type(coldata) is Cell or not _m._isnumlike(coldata):
            raise _err("The column's data must be a numeric or logical matrix, with a row for each of the table's rows.")
        d = _dims(coldata)
        if len(d) > 2 or d[1] != c.rep:
            raise _err("The column's data must have a row for each of the table's rows, and %d column%s." % (c.rep, "" if c.rep == 1 else "s"))
        n = d[0]
        if c.ascii:
            b = _ascii_text(c, coldata)
        elif c.letter == "X":
            a = _arr(coldata)
            if _m.class_(coldata) != "int8" or not np.all((a == 0) | (a == 1)):
                raise _err("A bit column's data must be int8 zeros and ones.")
            a = a.transpose((1, 0)).astype(np.float64)
            out = np.zeros((n, c.size))
            for k in range(c.rep):
                out[:, k // 8] += a[:, k] * (1 << (7 - k % 8))
            b = out.astype(np.uint8).tobytes()
        else:
            b = _to_column(c, coldata, c.letter)
    if n and c.size:
        _need_rows(h, first + n)
        _put_bytes(h, c, first, b)


# ------------------------------------------------------------------ fitsread, fitswrite, fitsdisp

def _span(v, n):
    """a PixelRegion vector as (first, step, last) from 0"""
    p = _wholes(v, "PixelRegion's vectors")
    if not 1 <= len(p) <= 3:
        raise _err("fitsread: a vector of PixelRegion is [start], [start stop] or [start increment stop].")
    a, s, b = (p[0], 1, n) if len(p) == 1 else (p[0], 1, p[1]) if len(p) == 2 else p
    if not a <= b <= n:
        raise _err("fitsread: PixelRegion must be inside the image.")
    return a - 1, s, b - 1


def _choose(v, n, what):
    if v is None:
        return list(range(n))
    k = _wholes(v, what)
    if any(x >= y for x, y in zip(k, k[1:])) or k and k[-1] > n:
        raise _err("fitsread: %s must be increasing and at most %d." % (what, n))
    return [x - 1 for x in k]


def _cells(h, cols, rows):
    out = []
    every = _columns(h)
    n = h.int("NAXIS2")
    pick = _choose(rows, n, "TableRows")
    some = np.array([float(x) for x in pick]).astype(np.int64) if len(pick) != n else None
    for k in _choose(cols, len(every), "TableColumns"):
        c = every[k]
        if c.var or c.letter == "L" and not c.ascii:
            raise _refuse("fitsread of a table's variable-length or logical column (column %d): the form of its result isn't "
                          "documented. TableColumns chooses others." % c.num)
        if c.letter == "A":
            t = _strs(h, c, 0, n)
            t = [t[i] for i in pick]
            if any(len(x) < c.size or x.endswith(" ") for x in t):
                raise _refuse("fitsread of a text column with values shorter than its width (column %d): whether their "
                              "blanks are kept isn't documented. TableColumns chooses others." % c.num)
            out.append(Cell([Char(x) for x in t], (len(t), 1)))
            continue
        a, bad = _numbers(h, c, 0, n, True)
        a = a.astype(np.float64)
        if c.scale != 1 or c.zero != 0:
            a = a * c.scale + c.zero
        a = np.where(bad, float("nan"), a)
        if c.letter in "CM" and not c.ascii:
            if np.any(bad) or c.scale != 1 or c.zero != 0:
                raise _refuse("fitsread of a complex column with undefined values or scaling factors (column %d)." % c.num)
            a = a[::2] + 1j * a[1::2]
        a = a.reshape((n, a.size // n if n else c.rep))
        if some is not None:
            a = a[some]
        out.append(_box(_contig(a.transpose((1, 0)))))
    return Cell(out, (1, len(out)))


@bs("fitsread")
def fitsread_(filename, *args):
    """an image of a FITS file as double, scaled and with NaN for undefined values, or a table's columns in a cell array"""
    args = list(args)
    names = {"info": "Info", "pixelregion": "PixelRegion", "tablecolumns": "TableColumns", "tablerows": "TableRows"}
    kinds = ("primary", "asciitable", "binarytable", "image", "unknown")
    raw, kind, index = False, "primary", 1
    if args and _istext(args[0]) and _text(args[0]).lower() not in names:
        t = _word(args.pop(0), kinds + ("raw",), "extension's name")
        if t == "raw":
            raw = True
            if args and not (_istext(args[0]) and _text(args[0]).lower() in names):
                raise _refuse("fitsread with 'raw' and an extension.")
        else:
            kind = t
            if args and not _istext(args[0]):
                index = _whole(args.pop(0), "extension's index")
            if args and _istext(args[0]) and _text(args[0]).lower() == "raw":
                raise _refuse("fitsread with 'raw' and an extension.")
    o = _pairs(args, names, "fitsread")
    if "info" in o:
        raise _refuse("fitsread's Info argument: Sagebrush has no fitsinfo, and reads the file's headers itself.")
    if kind in ("asciitable", "binarytable"):
        if "pixelregion" in o:
            raise _err("fitsread: PixelRegion is for images.")
    elif "tablecolumns" in o or "tablerows" in o:
        raise _err("fitsread: TableColumns and TableRows are for tables.")
    f = _load(filename)
    try:
        if kind == "primary":
            found = f.hdus[:1]
        else:
            ext = {"asciitable": ("TABLE",), "binarytable": ("BINTABLE", "A3DTABLE"), "image": ("IMAGE",)}.get(kind)
            found = [h for h in f.hdus[1:] if (h.ext in ext if ext else h.ext not in ("TABLE", "BINTABLE", "A3DTABLE", "IMAGE"))]
        if kind == "image" and any(h.packed for h in f.hdus):
            raise _refuse("fitsread's 'image' for a file with compressed images: matlab.io.fits.readImg reads them.")
        if index > len(found):
            raise _err("fitsread: the file has %d extension%s of that kind." % (len(found), "" if len(found) == 1 else "s"))
        h = found[index - 1]
        if kind in ("asciitable", "binarytable"):
            if h.packed:
                raise _refuse("fitsread of a compressed image: matlab.io.fits.readImg reads it.")
            return _cells(h, o.get("tablecolumns"), o.get("tablerows"))
        a = _image(h)
        blank = h.num("BLANK")
        s, z = _bscale(h)
        if "pixelregion" in o:
            r = o["pixelregion"]
            d = _axes_of(h) if h.axes else []
            if type(r) is not Cell or len(r.a) != len(d):
                raise _err("fitsread: PixelRegion must be a cell array with a vector for each of the image's %d dimensions." % len(d))
            a = _region(a, [_span(v, n) for v, n in zip(r.a, d)])
        if raw:
            return _box(a)
        bad = a == blank if blank is not None and a.dtype.kind != "f" else None
        a = a.astype(np.float64)
        if s != 1 or z != 0:
            a = a * s + z
        return _box(a if bad is None else np.where(bad, float("nan"), a))
    finally:
        f.close()


@bs("fitswrite")
def fitswrite_(imagedata, filename, *args):
    """write an array as a FITS file's image, or append it to a file"""
    _may_write()
    o = _pairs(args, {"writemode": "WriteMode", "compression": "Compression"}, "fitswrite")
    mode = _word(o.get("writemode", Char("overwrite")), ("overwrite", "append"), "WriteMode")
    how = _word(o.get("compression", Char("none")), ("none", "gzip", "rice", "hcompress", "plio"), "Compression")
    if how in ("hcompress", "plio"):
        raise _refuse('fitswrite with Compression "%s".' % how)
    a = _numeric(imagedata, "image data")
    if _m.class_(imagedata) not in _IMG:
        raise _refuse("fitswrite of %s%s data: convert them to uint8, int16, int32, int64, single or double." %
                      ("complex " if a.dtype.kind == "c" else "", _m.class_(imagedata)))
    if a.dtype.kind == "c":
        raise _err("fitswrite: the image data must be real.")
    if not a.size:
        raise _refuse("fitswrite of an empty array.")
    b = _IMG[_m.class_(imagedata)]
    p = _os.path.abspath(_filename(filename))
    there = _os.path.exists(p)
    if _opened(p) is not None:
        raise _err("fitswrite: the file is open: close it first.")
    f = File(p, True)
    if there and mode == "append":
        f.load()
    try:
        axes = list(reversed(_swap(a).shape))
        if how == "none":
            h = _new_image(not f.hdus, b, axes)
            h.data = _encode(_contig(_swap(a)), _BITPIX[b])
        else:
            f.packing = how.upper()
            h = _new_packed(f, b, axes)
            _pack(h, _contig(_swap(a)), b, axes)
            if not f.hdus:
                f.add(_new_image(True, 16, []))
        f.add(h)
    except Exception:
        f.dirty = False
        f.close()
        raise
    f.close()


# (the keywords the FITS Standard 4.0 defines, without the deprecated ones, BLOCKED and EPOCH among them)
_STANDARD = _re.compile(
    r"(SIMPLE|XTENSION|BITPIX|NAXIS\d*|EXTEND|PCOUNT|GCOUNT|GROUPS|END|DATE(-OBS|-BEG|-AVG|-END|REF)?|ORIGIN|TELESCOP|"
    r"INSTRUME|OBSERVER|OBJECT|AUTHOR|REFERENC|COMMENT|HISTORY|CONTINUE|BSCALE|BZERO|BUNIT|BLANK|DATAMAX|DATAMIN|EXTNAME|"
    r"EXTVER|EXTLEVEL|INHERIT|CHECKSUM|DATASUM|TFIELDS|THEAP|P(TYPE|SCAL|ZERO)\d+|"
    r"T(BCOL|FORM|SCAL|ZERO|NULL|TYPE|UNIT|DISP|DIM|DMIN|DMAX|LMIN|LMAX)\d+|"
    r"WCSAXES[A-Z]?|WCSNAME[A-Z]?|C(TYPE|UNIT|RPIX|RVAL|DELT|ROTA|RDER|SYER)\d+[A-Z]?|(PC|CD|PV|PS)\d+_\d+[A-Z]?|"
    r"(LON|LAT)POLE[A-Z]?|RADESYS[A-Z]?|EQUINOX[A-Z]?|(REST(FRQ|WAV)|SPECSYS|SSYSOBS|SSYSSRC|VELOSYS|ZSOURCE|VELANGL)[A-Z]?|"
    r"MJD(REF[IF]?|-OBS|-BEG|-AVG|-END)|JDREF[IF]?|TIMESYS|TREFPOS|TREFDIR|PLEPHEM|TIMEUNIT|TIMEOFFS|TIMESYER|TIMERDER|"
    r"TIMEDEL|TIMEPIXR|TSTART|TSTOP|TELAPSE|XPOSURE|OBSGEO-[BLHXYZ]|"
    r"Z(IMAGE|CMPTYPE|BITPIX|NAXIS\d*|TILE\d+|NAME\d+|VAL\d+|MASKCMP|QUANTIZ|DITHER0|SIMPLE|EXTEND|BLOCKED|TENSION|PCOUNT|"
    r"GCOUNT|HECKSUM|DATASUM|TABLE|FORM\d+|CTYP\d+|TILELEN|BLANK))\Z")


@bs("fitsdisp")
def fitsdisp_(filename, *args):
    """display a FITS file's headers, of all HDUs or of those with some numbers"""
    o = _pairs(args, {"index": "Index", "mode": "Mode"}, "fitsdisp")
    mode = _word(o.get("mode", Char("standard")), ("standard", "min", "full"), "Mode")
    f = _load(filename)
    try:
        for k in _wholes(o["index"], "Index") if "index" in o else range(1, len(f.hdus) + 1):
            if k > len(f.hdus):
                raise _err("fitsdisp: the file has %d HDU%s." % (len(f.hdus), "" if len(f.hdus) == 1 else "s"))
            h = f.hdus[k - 1]
            if mode == "min":
                if h.type == "IMAGE_HDU":
                    b, n = _img_info(h)
                    n = [n[1], n[0]] + n[2:] if len(n) > 1 else n
                    what = "%s IMAGE_HDU" % _IMGNAME.get(b, "BITPIX %d" % b)
                else:
                    n, what = [h.int("NAXIS2"), h.int("TFIELDS")], h.type
                _m._write("HDU %d:  %s [ %s ]\n" % (k, what, " ".join(map(str, n))))
                continue
            _m._write("HDU:  %d %s\n" % (k, "(Primary HDU)" if k == 1 else ""))
            shown = True
            for c in h.cards:
                # (a CONTINUE record belongs to the one before it)
                if not c.startswith("CONTINUE"):
                    shown = c and (mode == "full" or _STANDARD.match(_name(c)))
                if shown:
                    _m._write("\t%s\n" % c)
            _m._write("\n")
    finally:
        f.close()


# ------------------------------------------------------------------ refused calls

def _whole_or_not(fn):
    """a built-in that changes a file: a call that ends with an error leaves the file, or both files, as they were"""
    def call(nargout, *args):
        files = [_open.get(_m._scalar(p)) for p in args[:2] if not _istext(p) and _m._isnumlike(p) and _m._numel(p) == 1]
        back = [f.state() for f in files if f]
        try:
            return fn(nargout, *args)
        except BaseException:
            for b in back:
                b()
            raise
    call.__doc__ = fn.__doc__
    return call


for _n in ("writeKeyUnit", "writeKey", "writeComment", "writeHistory", "writeDate", "deleteKey", "deleteRecord", "createImg", "insertImg",
           "writeImg", "imgCompress", "createTbl", "insertBTbl", "insertATbl", "insertRows", "deleteRows", "deleteCol", "insertCol",
           "writeCol", "deleteHDU", "copyHDU", "writeChecksum"):
    _b = _m._B["matlab.io.fits." + _n]
    _register((_b.name,), _whole_or_not(_b.f), (_b.lo, _b.hi), False)
