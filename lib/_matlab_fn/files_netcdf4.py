"""netCDF-4 files: the part of HDF5's file format that netCDF needs, read and written, and the functions about the
library that holds them (netcdf.getChunkCache, setChunkCache and inqLibVers).

Written from The HDF Group's "HDF5 File Format Specification Version 3.0" and Unidata's "NetCDF-4 Format" (its file
format specifications); the checksum of version 2 metadata is Bob Jenkins' lookup3 (hashlittle, public domain).

Read: superblocks 0 to 3; object headers 1 and 2; groups as symbol tables, as links and as dense links; attributes in
the header and dense; compact, contiguous and chunked (version 1 B-tree) data; the filters shuffle, deflate and
Fletcher32.  Other types (compound, enum, variable length), storage and filters are recognised and refused.

Written: superblock 2, version 2 headers with creation order, chunks under version 1 B-trees, and the dimension scales
by which netCDF-4 files share dimensions.  A change writes all of the metadata again, at the file's end; the data stay
where they are.  The metadata Sagebrush wrote last are followed by a trailer (their place and checksum), so that the
next change can use their space; after another program has changed the file, the trailer no longer fits, and the new
metadata go behind everything.
"""

import struct as _struct
import zlib as _zlib

import numpy as np

from _matlab import Char, _err, _prod
from _matlab_fn import bi, bs
from _matlab_fn.files_netcdf import (
    BYTE, CHAR, DOUBLE, FLOAT, INT, INT64, NONCOORD as _NONCOORD, SHORT, STRING, TYPES, UBYTE, UINT, UINT64, USHORT, Att, Dim, Disk, Grp,
    NcFile, Var,
    _corrupt, fail, read_block, swapped, whole, write_block, write_fill)

UNDEF = 0xffffffffffffffff
_SMALL = 1 << 26        # (contiguous data up to this size are kept in memory until they are written)
_PENDING = 1 << 27      # (chunks waiting in memory are written when they are more than this)
_MAGIC = b"SGBRNC4\n"
_NODIM = "This is a netCDF dimension but not a netCDF variable."
_HIDDEN = ("CLASS", "NAME", "REFERENCE_LIST", "DIMENSION_LIST", "_Netcdf4Dimid", "_Netcdf4Coordinates", "_nc3_strict",
           "_NCProperties")
# (a string that was never written, in the array of references)
_NOWHERE = b"\xff" * 16


def lookup3(data):
    """Bob Jenkins' hashlittle(data, 0)"""
    n = len(data)
    a = b = c = (0xdeadbeef + n) & 0xffffffff
    if n == 0:
        return c
    k = 0
    words = _struct.unpack("<%dI" % ((n + 3) // 4), bytes(data) + bytes(-n % 4))
    M = 0xffffffff
    while n > 12:
        a = (a + words[k]) & M
        b = (b + words[k + 1]) & M
        c = (c + words[k + 2]) & M
        a = ((a - c) & M) ^ ((c << 4) & M | c >> 28)
        c = (c + b) & M
        b = ((b - a) & M) ^ ((a << 6) & M | a >> 26)
        a = (a + c) & M
        c = ((c - b) & M) ^ ((b << 8) & M | b >> 24)
        b = (b + a) & M
        a = ((a - c) & M) ^ ((c << 16) & M | c >> 16)
        c = (c + b) & M
        b = ((b - a) & M) ^ ((a << 19) & M | a >> 13)
        a = (a + c) & M
        c = ((c - b) & M) ^ ((b << 4) & M | b >> 28)
        b = (b + a) & M
        k += 3
        n -= 12
    w = words[k:] + (0, 0, 0)
    a = (a + w[0]) & M
    b = (b + w[1]) & M
    c = (c + w[2]) & M
    c = ((c ^ b) - ((b << 14) & M | b >> 18)) & M
    a = ((a ^ c) - ((c << 11) & M | c >> 21)) & M
    b = ((b ^ a) - ((a << 25) & M | a >> 7)) & M
    c = ((c ^ b) - ((b << 16) & M | b >> 16)) & M
    a = ((a ^ c) - ((c << 4) & M | c >> 28)) & M
    b = ((b ^ a) - ((a << 14) & M | a >> 18)) & M
    c = ((c ^ b) - ((b << 24) & M | b >> 8)) & M
    return c


def fletcher32(b):
    """the checksum of HDF5's Fletcher32 filter: the bytes as big-endian 16-bit words, a last odd byte the high one"""
    if len(b) % 2:
        b = b + b"\0"
    w = np.frombuffer(b, dtype=np.uint8).astype(np.float64).reshape((-1, 2))
    w = w[:, 0] * 256.0 + w[:, 1]
    n = w.size
    s1 = float(np.sum(w))
    if s1 == 0:
        return 0
    back = np.arange(n, 0, -1).astype(np.float64) % 65535.0
    s2 = float(np.sum((w * back) % 65535.0))
    return (int((s2 - 1) % 65535.0) + 1) << 16 | (int((s1 - 1) % 65535.0) + 1)


def shuffled(raw, size):
    a = np.frombuffer(raw, dtype=np.uint8)
    n = a.size // size
    return a[:n * size].reshape((n, size)).T.tobytes() + raw[n * size:]


def unshuffled(raw, size):
    a = np.frombuffer(raw, dtype=np.uint8)
    n = a.size // size
    return a[:n * size].reshape((size, n)).T.tobytes() + raw[n * size:]


class Store:
    """where a variable's data are: at addr in one block (or mem, not yet written), or in chunks: {index: [address,
    bytes, filter mask]}, with those in dirty not yet written; for NC_STRING, strs is the whole variable once changed"""
    __slots__ = ("addr", "mem", "chunks", "dirty", "strs", "strshape", "big", "fill", "filters")

    def __init__(self):
        self.addr = self.mem = self.strs = self.strshape = self.fill = self.filters = None
        self.chunks, self.dirty = {}, {}
        self.big = False


class Unsupported(Exception):
    pass


# ------------------------------------------------------------------ reading


class _Reader:
    """HDF5 objects of an open file"""

    def __init__(self, path, fh):
        self.path, self.fh = path, fh
        self.end = fh.seek(0, 2)
        self.heaps = {}
        b = self.at(0, 96, True)
        v = b[8]
        if v in (2, 3):
            if b[9] != 8 or b[10] != 8:
                raise self.odd("addresses that aren't 8 bytes long")
            self.root = _struct.unpack("<Q", b[36:44])[0]
            base = _struct.unpack("<Q", b[12:20])[0]
        elif v in (0, 1):
            if b[13] != 8 or b[14] != 8:
                raise self.odd("addresses that aren't 8 bytes long")
            p = 24 + (4 if v == 1 else 0)
            base = _struct.unpack("<Q", b[p:p + 8])[0]
            self.root = _struct.unpack("<Q", b[p + 40:p + 48])[0]
        else:
            raise self.odd("a superblock of version %d" % v)
        if base:
            raise self.odd("a base address")

    def odd(self, what):
        return _err("Sagebrush does not read this kind of HDF5 file yet: '%s' has %s." % (self.path, what))

    def bad(self, what="its HDF5 structure is damaged"):
        return _corrupt(self.path, what)

    def at(self, addr, n, short=False):
        if addr >= self.end or n > self.end:
            raise self.bad()
        self.fh.seek(addr)
        b = self.fh.read(n)
        if len(b) != n:
            if not short:
                raise self.bad()
            b += bytes(n - len(b))
        return b

    def header(self, addr):
        """an object's messages: [(type, flags, creation order, body)]"""
        out = []
        b = self.at(addr, 16, True)
        two = b[:4] == b"OHDR"
        if two:
            flags = b[5]
            p = 6 + (16 if flags & 32 else 0) + (4 if flags & 16 else 0)
            k = 1 << (flags & 3)
            size = int.from_bytes(self.at(addr + p, k), "little")
            blocks = [(addr + p + k, size)]
            order = 2 if flags & 4 else 0
        else:
            if b[0] != 1:
                raise self.bad()
            blocks = [(addr + 16, _struct.unpack("<I", b[8:12])[0])]
        seen = set()
        while blocks:
            a, size = blocks.pop(0)
            if a in seen:
                raise self.bad()
            seen.add(a)
            d = self.at(a, size)
            p = 0
            while p + (4 + order if two else 8) <= size:
                if two:
                    t, n, fl = d[p], d[p + 1] | d[p + 2] << 8, d[p + 3]
                    co = d[p + 4] | d[p + 5] << 8 if order else None
                    p += 4 + order
                else:
                    t, n, fl = _struct.unpack("<HHB", d[p:p + 5])
                    co = None
                    p += 8
                body = d[p:p + n]
                if len(body) != n:
                    raise self.bad()
                p += n
                if t == 16:
                    ca, cn = _struct.unpack("<QQ", body[:16])
                    if two:
                        if self.at(ca, 4) != b"OCHK":
                            raise self.bad()
                        ca, cn = ca + 4, cn - 8
                    blocks.append((ca, cn))
                elif t:
                    out.append((t, fl, co, body))
        return out

    # (version 2 B-trees and fractal heaps: links and attributes stored densely)

    def records(self, addr):
        """the records of a version 2 B-tree"""
        b = self.at(addr, 38)
        if b[:4] != b"BTHD":
            raise self.bad()
        node, rec, depth = _struct.unpack("<IHH", b[6:14])
        root, nroot = _struct.unpack("<QH", b[16:26])
        if rec == 0 or node < 10 + rec:
            raise self.bad()

        def width(n):
            return (n.bit_length() - 1) // 8 + 1

        most = [(node - 10) // rec]
        total = [most[0]]
        ptr = [0]
        for d in range(1, depth + 1):
            ptr.append(8 + width(most[0]) + (width(total[d - 1]) if d > 1 else 0))
            most.append((node - 10 - ptr[d]) // (rec + ptr[d]))
            total.append((most[d] + 1) * total[d - 1] + most[d])
        out = []
        todo = [(root, nroot, depth)] if root != UNDEF and nroot else []
        seen = set()
        while todo:
            a, n, d = todo.pop()
            if a in seen or n > most[d]:
                raise self.bad()
            seen.add(a)
            b = self.at(a, node, True)
            if b[:4] != (b"BTIN" if d else b"BTLF"):
                raise self.bad()
            out += [b[6 + i * rec:6 + (i + 1) * rec] for i in range(n)]
            p = 6 + n * rec
            for i in range(n + 1 if d else 0):
                q = p + i * ptr[d]
                w = width(most[0])
                todo.append((_struct.unpack("<Q", b[q:q + 8])[0], int.from_bytes(b[q + 8:q + 8 + w], "little"), d - 1))
        return out

    def heap(self, addr):
        """a function that gives a fractal heap's object of an ID"""
        h = self.at(addr, 142)
        if h[:4] != b"FRHP":
            raise self.bad()
        idlen, filt = _struct.unpack("<HH", h[5:9])
        if filt:
            raise self.odd("compressed metadata")
        maxman = _struct.unpack("<I", h[10:14])[0]
        wide, first, direct, bits, _, root, rows = _struct.unpack("<HQQHHQH", h[110:142])
        olen = (bits + 7) // 8
        llen = min(((direct - 1).bit_length() + 7) // 8, (maxman.bit_length() - 1) // 8 + 1)
        if not (wide and first and direct):
            raise self.bad()

        def row_size(r):
            return first if r < 2 else first << (r - 1)

        def block(off):
            """(address, heap offset) of the direct block that holds the heap offset off"""
            a, n, base = root, rows, 0
            for _ in range(64):
                if n == 0:
                    return a, base
                p = base
                for r in range(n):
                    if off < p + wide * row_size(r):
                        break
                    p += wide * row_size(r)
                else:
                    raise self.bad()
                c = (off - p) // row_size(r)
                b = self.at(a, 13 + olen + 8 * (r * wide + c + 1))
                if b[:4] != b"FHIB":
                    raise self.bad()
                a = _struct.unpack("<Q", b[-8:])[0]
                base = p + c * row_size(r)
                n = 0 if row_size(r) <= direct else (row_size(r) // (first * wide)).bit_length()
            raise self.bad()

        def get(ident):
            kind = ident[0] >> 4 & 3
            if kind == 2:
                n = (ident[0] & 15) + 1
                return ident[1:1 + n]
            if kind:
                raise self.odd("an attribute of more than 64 KB")
            off = int.from_bytes(ident[1:1 + olen], "little")
            n = int.from_bytes(ident[1 + olen:1 + olen + llen], "little")
            a, base = block(off)
            return self.at(a + off - base, n)
        return get

    def links(self, msgs):
        """a group's members: [(name, address)] in creation order, or by name where the file keeps none"""
        out = []
        ordered = True
        for t, _, _, b in msgs:
            if t == 6:
                out.append(self.link(b))
            elif t == 2 and b[1:2]:
                p = 2 + (8 if b[1] & 1 else 0)
                fheap, names = _struct.unpack("<QQ", b[p:p + 16])
                if fheap != UNDEF:
                    get = self.heap(fheap)
                    out += [self.link(get(r[4:])) for r in self.records(names)]
            elif t == 17:
                out += self.symbols(*_struct.unpack("<QQ", b[:16]))
        for x in out:
            if x[0] is None:
                ordered = False
        out.sort(key=lambda x: x[0] if ordered else x[1])
        return [(n, a) for _, n, a in out]

    def link(self, b):
        fl = b[1]
        p = 2
        kind = 0
        order = None
        if fl & 8:
            kind = b[p]
            p += 1
        if fl & 4:
            order = _struct.unpack("<Q", b[p:p + 8])[0]
            p += 8
        if fl & 16:
            p += 1
        k = 1 << (fl & 3)
        n = int.from_bytes(b[p:p + k], "little")
        p += k
        name = b[p:p + n].decode("utf-8", "replace")
        return order, name, _struct.unpack("<Q", b[p + n:p + n + 8])[0] if kind == 0 else None

    def symbols(self, tree, heap):
        """a group of the older kind: a version 1 B-tree of symbol table nodes, with the names in a local heap"""
        h = self.at(heap, 32)
        if h[:4] != b"HEAP":
            raise self.bad()
        size, _, data = _struct.unpack("<QQQ", h[8:32])
        names = self.at(data, size)
        out = []
        for a in self.leaves(tree, 0, 8):
            b = self.at(a[1], 8)
            if b[:4] != b"SNOD":
                raise self.bad()
            n = b[6] | b[7] << 8
            b = self.at(a[1] + 8, 40 * n)
            for i in range(n):
                off, addr, cache = _struct.unpack("<QQI", b[40 * i:40 * i + 20])
                out.append((None, names[off:names.index(b"\0", off)].decode("utf-8", "replace"), addr if cache != 2 else None))
        return out

    def leaves(self, addr, kind, key):
        """a version 1 B-tree's leaf entries: [(key, child)]"""
        out, todo, seen = [], [addr], set()
        while todo:
            a = todo.pop()
            if a in seen:
                raise self.bad()
            seen.add(a)
            b = self.at(a, 24)
            if b[:4] != b"TREE" or b[4] != kind:
                raise self.bad()
            n = b[6] | b[7] << 8
            d = self.at(a + 24, n * (key + 8))
            kids = [(d[i * (key + 8):i * (key + 8) + key], _struct.unpack("<Q", d[i * (key + 8) + key:(i + 1) * (key + 8)])[0])
                    for i in range(n)]
            if b[5]:
                todo += [c for _, c in reversed(kids)]
            else:
                out += kids
        return out

    # (messages)

    def space(self, b):
        """(sizes, largest sizes) of a dataspace, None for a null one"""
        if b[0] == 1:
            n, p, kind = b[1], 8, 1
        elif b[0] == 2:
            n, p, kind = b[1], 4, b[3]
        else:
            raise self.bad()
        if kind == 2:
            return None
        dims = _struct.unpack("<%dQ" % n, b[p:p + 8 * n])
        return dims, _struct.unpack("<%dQ" % n, b[p + 8 * n:p + 16 * n]) if b[2] & 1 else dims

    def datatype(self, b, shared=False):
        """(netCDF's type, bytes, whether big-endian); fixed-length text gives (CHAR, its length, None)"""
        if shared:
            a = _struct.unpack("<Q", b[8:16] if b[0] == 1 else b[2:10])[0]
            for t, fl, _, body in self.header(a):
                if t == 3 and not fl & 2:
                    return self.datatype(body)
            raise self.bad()
        c = b[0] & 15
        size = _struct.unpack("<I", b[4:8])[0]
        if c == 0:
            t = {(1, True): BYTE, (1, False): UBYTE, (2, True): SHORT, (2, False): USHORT, (4, True): INT, (4, False): UINT,
                 (8, True): INT64, (8, False): UINT64}.get((size, bool(b[1] & 8)))
            if t is not None and _struct.unpack("<HH", b[8:12]) == (0, 8 * size):
                return t, size, bool(b[1] & 1)
        elif c == 1:
            if size in (4, 8) and not b[1] & 64 and b[8:20] in (_FLOAT_PROPS[4], _FLOAT_PROPS[8]):
                return FLOAT if size == 4 else DOUBLE, size, bool(b[1] & 1)
        elif c == 3:
            return CHAR, size, None
        elif c == 9 and b[1] & 15 == 1:
            return STRING, 16, False
        raise Unsupported("the type %s" % {2: "time", 4: "bitfield", 5: "opaque", 6: "compound", 7: "reference", 8: "enum",
                                           9: "variable length (NC_VLEN)", 10: "array"}.get(c, "of a number that netCDF lacks"))

    def attributes(self, msgs):
        """[(name, type message, whether it is shared, dataspace, data)] in creation order"""
        out = []
        for t, _, co, b in msgs:
            if t == 12:
                out.append((co, b))
            elif t == 21:
                p = 2 + (2 if b[1] & 1 else 0)
                fheap, names = _struct.unpack("<QQ", b[p:p + 16])
                if fheap != UNDEF:
                    get = self.heap(fheap)
                    for r in self.records(names):
                        if r[8] & 2:
                            raise self.odd("shared attributes")
                        out.append((_struct.unpack("<I", r[9:13])[0], get(r[:8])))
        if all(x[0] is not None for x in out):
            out.sort(key=lambda x: x[0])
        res = []
        for _, b in out:
            v = b[0]
            nn, nt, ns = _struct.unpack("<HHH", b[2:8])
            p = 9 if v == 3 else 8
            pad = (lambda n: (n + 7) // 8 * 8) if v == 1 else (lambda n: n)
            name = b[p:p + nn].split(b"\0")[0].decode("utf-8", "replace")
            p += pad(nn)
            dt = b[p:p + nt]
            p += pad(nt)
            ds = b[p:p + ns]
            if v > 1 and b[1] & 2:
                raise self.odd("shared dataspaces")
            res.append((name, dt, bool(v > 1 and b[1] & 1), self.space(ds), b[p + pad(ns):]))
        return res

    def heap_object(self, addr, index):
        """an object of a global heap collection"""
        c = self.heaps.get(addr)
        if c is None:
            h = self.at(addr, 16)
            size = _struct.unpack("<Q", h[8:16])[0]
            if h[:4] != b"GCOL":
                raise self.bad()
            d = self.at(addr, size)
            c, p = {}, 16
            while p + 16 <= size:
                i, _, _, n = _struct.unpack("<HHIQ", d[p:p + 16])
                if i == 0:
                    break
                c[i] = d[p + 16:p + 16 + n]
                p += 16 + (n + 7) // 8 * 8
            self.heaps[addr] = c
        if index not in c:
            raise self.bad()
        return c[index]

    def sequence(self, ref):
        """what a 16-byte variable-length reference names: (length, bytes)"""
        n, a, i = _struct.unpack("<IQI", ref)
        return (n, self.heap_object(a, i)) if n and a not in (0, UNDEF) else (0, b"")

    def string(self, ref):
        n, b = self.sequence(ref)
        b = b[:n].split(b"\0")[0]
        try:
            return b.decode("utf-8")
        except UnicodeDecodeError:
            return b.decode("latin-1")

    def attribute(self, name, dt, shared, space, data):
        """an attribute as netCDF has it"""
        typ, size, big = self.datatype(dt, shared)
        n = 0 if space is None else _prod(space[0])
        if typ == STRING:
            return Att(name, STRING, [self.string(data[16 * i:16 * i + 16]) for i in range(n)])
        if big is None:
            if space is not None and len(space[0]) and n > 1 and size > 1:
                return Att(name, STRING, [data[size * i:size * (i + 1)].split(b"\0")[0].decode("utf-8", "replace") for i in range(n)])
            return Att(name, CHAR, data[:size * n])
        b = data[:size * n]
        if len(b) != size * n:
            raise self.bad()
        return Att(name, typ, np.frombuffer(b, dtype=np.uint8).reshape((-1, size))[:, ::-1].tobytes() if big and b else bytes(b))


# (the properties of the IEEE types: bit offset, precision, exponent and mantissa, exponent bias)
_FLOAT_PROPS = {4: _struct.pack("<HHBBBBI", 0, 32, 23, 8, 0, 23, 127), 8: _struct.pack("<HHBBBBI", 0, 64, 52, 11, 0, 52, 1023)}


# ------------------------------------------------------------------ writing: messages


def _dt(typ):
    """the datatype message of a netCDF type"""
    size = TYPES[typ][3]
    if typ in (FLOAT, DOUBLE):
        return bytes([0x11, 0x20, 8 * size - 1, 0]) + _struct.pack("<I", size) + _FLOAT_PROPS[size]
    if typ == CHAR:
        return _dt_text(1)
    if typ == STRING:
        return bytes([0x19, 1, 1, 0]) + _struct.pack("<I", 16) + _dt(UBYTE)
    return bytes([0x10, 8 if typ in (BYTE, SHORT, INT, INT64) else 0, 0, 0]) + _struct.pack("<IHH", size, 0, 8 * size)


def _dt_text(n, utf8=False):
    return bytes([0x13, 0x10 if utf8 else 0, 0, 0]) + _struct.pack("<I", n)


_DT_REF = bytes([0x17, 0, 0, 0]) + _struct.pack("<I", 8)
_DT_REFS = bytes([0x19, 0, 0, 0]) + _struct.pack("<I", 16) + _DT_REF


def _member(name, off, dt):
    b = name + b"\0"
    return b + bytes(-len(b) % 8) + _struct.pack("<IB3xII4I", off, 0, 0, 0, 0, 0, 0, 0) + dt


_DT_BACK = bytes([0x16, 2, 0, 0]) + _struct.pack("<I", 16) + _member(b"dataset", 0, _DT_REF) + _member(b"dimension", 8, _dt(INT))


def _ds(dims=None, most=None):
    """a dataspace message: scalar without sizes"""
    if dims is None:
        return bytes([2, 0, 0, 0])
    return bytes([2, len(dims), 1 if most else 0, 1]) + _struct.pack("<%dQ" % len(dims), *dims) + \
        (_struct.pack("<%dQ" % len(most), *most) if most else b"")


def _attr(name, dt, ds, data):
    n = name.encode("utf-8") + b"\0"
    b = _struct.pack("<BBHHHB", 3, 0, len(n), len(dt), len(ds), 0 if len(n) == len(name) + 1 else 1) + n + dt + ds + data
    if len(b) > 65000:
        raise _err("Sagebrush does not write attributes of more than 64 KB to netCDF-4 files yet ('%s')." % name)
    return b


def _object(msgs, atts):
    """a version 2 object header with these messages, and attributes in their order"""
    n = len(atts)
    msgs = msgs + [(21, 0, _struct.pack("<BBHQQQ", 0, 3, n, UNDEF, UNDEF, UNDEF), 0)] + [(12, 0, a, k) for k, a in enumerate(atts)]
    body = b"".join([_struct.pack("<BHBH", t, len(b), fl, k) + b for t, fl, b, k in msgs])
    head = b"OHDR" + bytes([2, 2 | 4 | 8 | (16 if n > 8 else 0)]) + (_struct.pack("<HH", 65535, 0) if n > 8 else b"") + \
        _struct.pack("<I", len(body)) + body
    return head + _struct.pack("<I", lookup3(head))


class _Heap:
    """global heap collections, one after another from an address on"""

    def __init__(self, base):
        self.base, self.done, self.now, self.size, self.n = base, [], [], 16, 0

    def add(self, b):
        """a string's or list's bytes: (collection, index)"""
        need = 16 + (len(b) + 7) // 8 * 8
        if self.n >= 65000 or self.n and self.size + need > 1 << 20:
            self.close()
        self.n += 1
        self.now.append(_struct.pack("<HHIQ", self.n, 1, 0, len(b)) + b + bytes(-len(b) % 8))
        self.size += need
        return self.base, self.n

    def close(self):
        if self.n:
            size = max(4096, self.size + 16)
            b = b"GCOL" + _struct.pack("<IQ", 1, size) + b"".join(self.now) + _struct.pack("<HHIQ", 0, 0, 0, size - self.size)
            self.done.append(b + bytes(size - len(b)))
            self.base += size
            self.now, self.size, self.n = [], 16, 0

    def refer(self, s):
        """the 16-byte reference to a string; an empty one is stored as its null character, as the library does it"""
        b = s.encode("utf-8") or b"\0"
        return _struct.pack("<IQI", len(b), *self.add(b))


def _tree(entries, cdims, pos):
    """the version 1 B-tree of chunks, [(offsets, bytes, mask, address)] in order: (its bytes from pos on, its root)"""
    if not entries:
        return b"", UNDEF
    nd = len(cdims)
    key = 8 + 8 * (nd + 1)
    size = 24 + 64 * 8 + 65 * key
    level = 0
    level_items = [(_struct.pack("<II%dQ" % (nd + 1), n, m, *off, 0), a) for off, n, m, a in entries]
    last = _struct.pack("<II%dQ" % (nd + 1), 0, 0, *[o + c for o, c in zip(entries[-1][0], cdims)], 0)
    out = []
    while True:
        nodes = [level_items[i:i + 64] for i in range(0, len(level_items), 64)]
        first = pos
        up = []
        for i, nd_items in enumerate(nodes):
            left = first + (i - 1) * size if i else UNDEF
            right = first + (i + 1) * size if i + 1 < len(nodes) else UNDEF
            end = nodes[i + 1][0][0] if i + 1 < len(nodes) else last
            b = b"TREE" + _struct.pack("<BBHQQ", 1, level, len(nd_items), left, right) + \
                b"".join([k + _struct.pack("<Q", a) for k, a in nd_items]) + end
            out.append(b + bytes(size - len(b)))
            up.append((nd_items[0][0], first + i * size))
        pos += size * len(nodes)
        if len(nodes) == 1:
            return b"".join(out), first
        level_items = up
        level += 1


# ------------------------------------------------------------------ the file


class Nc4(NcFile):
    """a netCDF-4 file"""

    def __init__(self, path, fmt, writable):
        NcFile.__init__(self, path, fmt, writable)
        self.changed = False   # (data or lengths not yet written)
        self.h5 = None         # (the reader, for what is in the file)
        self.cache, self.cached = {}, 0
        self.pending = 0
        self.eof = 48
        self.meta = None       # (where the metadata that this program wrote last begin)
        self.version = 0       # (counts the times the structure was written)
        self.writer = None     # (reading: the file open for writing here that is the same one, and its version when read)
        self.seen = 0

    def dimlen(self, d):
        return d.size

    # ---------------- reading the structure

    @staticmethod
    def load(path, writable):
        f = Nc4(path, "netcdf4", writable)
        f.fh = Disk(path, writable)
        try:
            f._load()
        except BaseException:
            f.fh.close()
            raise
        return f

    def resync(self):
        """reading, while the same file is open for writing here: what was written since, as in the library, where both
        share the open HDF5 file.  Definitions show when they are ended"""
        w = self.writer
        if w is None:
            return
        self.fh.nearby = b""
        if w.fh is not None and w.changed and not w.define:
            w.flush()
        if w.version == self.seen:
            return
        self.seen = w.version
        old = [g.path() for g in self.groups]
        self.groups, self.ndims = [], 0
        self.root = Grp(self, None, "/")
        self.unwritable = None
        self.cache, self.cached = {}, 0
        self._load()
        # (the groups' identifiers stay what they were)
        self.groups.sort(key=lambda g: (old.index(g.path()) if g.path() in old else len(old), g.id))
        for k, g in enumerate(self.groups):
            g.id = k

    def _load(self):
        h5 = self.h5 = _Reader(self.path, self.fh)
        self.eof = (h5.end + 7) // 8 * 8
        scales = {}      # {address: Dim}
        later = []       # (variables whose dimensions are named by addresses or IDs)
        named = []       # (dimension, its _Netcdf4Dimid)
        seen = set()

        def walk(g, addr):
            if addr in seen:
                raise h5.bad("its groups form a cycle")
            seen.add(addr)
            msgs = h5.header(addr)
            self._attributes(g, h5.attributes(msgs))
            subs = []
            for name, a in h5.links(msgs):
                if a is None:
                    self.unwritable = "it has a soft or external link, '%s'" % name
                    continue
                m = h5.header(a)
                kinds = {t for t, _, _, _ in m}
                if 8 in kinds:
                    self._dataset(g, name, a, m, scales, later, named)
                elif kinds & {2, 6, 17}:
                    subs.append((name, a))
                else:
                    self.unwritable = "it has a user-defined type, '%s'" % name
            for name, a in subs:
                s = Grp(self, g, name)
                g.grps.append(s)
                walk(s, a)

        walk(self.root, h5.root)
        if named and all(k is not None for _, k in named) and len({k for _, k in named}) == len(named):
            for d, k in named:
                d.id = k
            self.ndims = max(k for _, k in named) + 1
            for g in self.groups:
                g.dims.sort(key=lambda d: d.id)
        by_id = {d.id: d for d, _ in named}
        for v, shape, most, refs, ids in later:
            if ids is not None and len(ids) == len(shape) and all(i in by_id for i in ids):
                v.dims = [by_id[i] for i in ids]
            elif refs is not None and len(refs) == len(shape) and all(r in scales for r in refs):
                v.dims = [scales[r] for r in refs]
            elif shape:
                raise h5.odd("the variable '%s' without netCDF dimensions" % v.name)
            for d, n, m in zip(v.dims, shape, most):
                if d.unlim:
                    d.size = max(d.size, n)
                elif d.size != n:
                    raise h5.bad("the sizes of the variable '%s' and of its dimensions differ" % v.name)
        self._trailer()

    def _attributes(self, obj, atts):
        """an object's own attributes; those of the format are returned: {name: (type, shared, space, data)}"""
        special = {}
        for name, dt, shared, space, data in atts:
            if name in _HIDDEN:
                special[name] = (dt, shared, space, data)
                if name == "_nc3_strict" and obj is self.root:
                    self.fmt = "netcdf4_classic"
                if name in ("CLASS", "NAME") and (type(obj) is Grp or not any(
                        a[0] == "CLASS" and a[4].startswith(b"DIMENSION_SCALE") for a in atts)):
                    # (hidden, and it would be lost)
                    self.unwritable = "it has an attribute '%s', a name that netCDF-4 files use for themselves" % name
                continue
            try:
                obj.atts.append(self.h5.attribute(name, dt, shared, space, data))
            except Unsupported as e:
                self.unwritable = "the attribute '%s' has %s" % (name, e)
        return special

    def _dataset(self, g, name, addr, msgs, scales, later, named):
        h5 = self.h5
        v = Var(g, name[len(_NONCOORD):] if name.startswith(_NONCOORD) else name, 0, [], len(g.vars))
        v.fixed = True
        st = v.store = Store()
        sp = self._attributes(v, h5.attributes(msgs))
        shape, most, esize = (), (), 0
        for t, fl, _, b in msgs:
            if t == 1:
                s = h5.space(b)
                if s is None:
                    v.unread = "it has a null dataspace"
                else:
                    shape, most = s
            elif t == 3:
                try:
                    v.type, esize, big = h5.datatype(b, bool(fl & 2))
                    st.big = bool(big)
                    if big is None and esize != 1:
                        raise Unsupported("fixed-length text")
                except Unsupported as e:
                    v.unread = "it has %s, which Sagebrush does not support yet" % e
        for t, fl, _, b in msgs:
            if t == 5:
                self._fill(v, b, esize)
            elif t == 11:
                st.filters = self._pipeline(b)
                for i, cd in st.filters:
                    if i == 1:
                        v.deflate = cd[0] if cd else 0
                    elif i == 2:
                        v.shuffle = True
                    elif i == 3:
                        v.fletcher = True
                    else:
                        v.unread = "it is compressed with a filter (number %d) that Sagebrush does not support yet" % i
            elif t == 8:
                self._layout(v, b, len(shape))
        if v.unread:
            self.unwritable = "the variable '%s' can't be read (%s)" % (v.name, v.unread)
        isscale = "CLASS" in sp and sp["CLASS"][3].startswith(b"DIMENSION_SCALE")
        ids = None
        if "_Netcdf4Coordinates" in sp:
            a = h5.attribute("", *sp["_Netcdf4Coordinates"])
            ids = _struct.unpack("<%di" % a.count(), a.data) if a.type == INT else None
        if isscale:
            if not shape:
                raise h5.odd("the dimension '%s' without a length" % name)
            d = Dim(g, v.name, shape[0], most[0] == UNDEF, self.ndims)
            self.ndims += 1
            g.dims.append(d)
            scales[addr] = d
            k = None
            if "_Netcdf4Dimid" in sp:
                a = h5.attribute("", *sp["_Netcdf4Dimid"])
                k = _struct.unpack("<i", a.data)[0] if a.type == INT and a.count() == 1 else None
            named.append((d, k))
            if "NAME" in sp and sp["NAME"][3].startswith(_NODIM.encode()):
                if v.unread:
                    self.unwritable = None
                return
            if len(shape) == 1:
                v.dims = [d]
                ids = None
        g.vars.append(v)
        if not v.dims:
            refs = None
            if "DIMENSION_LIST" in sp and shape:
                data = sp["DIMENSION_LIST"][3]
                refs = []
                for i in range(len(data) // 16):
                    n, b = h5.sequence(data[16 * i:16 * i + 16])
                    refs.append(_struct.unpack("<Q", b[:8])[0] if n else None)
            later.append((v, shape, most, refs, ids))

    def _fill(self, v, b, esize):
        value = None
        if b[0] == 3:
            v.nofill = b[1] >> 2 & 3 == 1
            if b[1] & 32:
                n = _struct.unpack("<I", b[2:6])[0]
                value = b[6:6 + n]
        elif b[0] in (1, 2):
            v.nofill = b[2] == 1
            if b[3]:
                n = _struct.unpack("<I", b[4:8])[0]
                value = b[8:8 + n]
        if v.type and v.type != STRING:
            if value is not None and len(value) == esize:
                v.store.fill = bytes(value[::-1]) if v.store.big else bytes(value)
            else:
                v.store.fill = bytes(esize)

    def _pipeline(self, b):
        out = []
        p = 8 if b[0] == 1 else 2
        for _ in range(b[1]):
            i = b[p] | b[p + 1] << 8
            p += 2
            nn = 0
            if b[0] == 1 or i >= 256:
                nn = b[p] | b[p + 1] << 8
                p += 2
            n = b[p + 2] | b[p + 3] << 8
            p += 4 + (nn if b[0] != 1 else (nn + 7) // 8 * 8)
            out.append((i, list(_struct.unpack("<%dI" % n, b[p:p + 4 * n]))))
            p += 4 * n + (4 if b[0] == 1 and n % 2 else 0)
        return out

    def _layout(self, v, b, nd):
        st = v.store
        if b[0] == 3 and b[1] == 0 or b[0] == 4 and b[1] == 0:
            n = b[2] | b[3] << 8
            st.mem = bytes(b[4:4 + n])  # (shaped when it is used: _memory)
        elif b[0] in (3, 4) and b[1] == 1:
            a = _struct.unpack("<Q", b[2:10])[0]
            st.addr = None if a == UNDEF else a
        elif b[0] == 3 and b[1] == 2 and b[2] == nd + 1:
            a = _struct.unpack("<Q", b[3:11])[0]
            v.chunks = _struct.unpack("<%dI" % nd, b[11:11 + 4 * nd])
            if 0 in v.chunks:
                raise self.h5.bad()
            st.addr = a  # (the B-tree, read at the first use: _index)
            st.chunks = None
        else:
            v.unread = "its storage is of a kind that Sagebrush does not support yet"

    def _index(self, v):
        """a chunked variable's chunks"""
        st = v.store
        if st.chunks is None:
            st.chunks = {}
            if st.addr != UNDEF:
                nd = len(v.chunks)
                for k, a in self.h5.leaves(st.addr, 1, 8 + 8 * (nd + 1)):
                    x = _struct.unpack("<II%dQ" % (nd + 1), k)
                    st.chunks[tuple(o // c for o, c in zip(x[2:], v.chunks))] = [a, x[0], x[1]]
            st.addr = None
        return st.chunks

    def _trailer(self):
        """finds the metadata that this program wrote last, if nothing has changed them"""
        n = self.h5.end
        if n < 96:
            return
        b = self.h5.at(n - 32, 32)
        start, root, crc = _struct.unpack("<QQQ", b[8:])
        if b[:8] == _MAGIC and root == self.h5.root and 48 <= start < n - 32 and \
                _zlib.crc32(self.h5.at(start, n - 32 - start)) == crc:
            self.meta = start

    # ---------------- data

    def _filler(self, v):
        return v.store.fill if v.store is not None and v.store.fill is not None else v.fill_bytes()

    def _filled(self, v, count):
        size = TYPES[v.type][3]
        n = _prod(count)
        e = self._filler(v)
        if e == bytes(size):
            return np.zeros(tuple(count) + (size,), dtype=np.uint8)
        return np.frombuffer(e * n, dtype=np.uint8).copy().reshape(tuple(count) + (size,))

    def _store(self, v):
        if v.store is None:
            v.store = Store()
        return v.store

    def _filters(self, v):
        if v.store.filters is None:
            v.store.filters = ([(2, [TYPES[v.type][3]])] if v.shuffle else []) + ([(1, [v.deflate])] if v.deflate else []) + \
                ([(3, [])] if v.fletcher else [])
        return v.store.filters

    def _decode(self, v, b, mask):
        size = TYPES[v.type][3]
        n = _prod(v.chunks) * size
        fs = self._filters(v)
        for k in range(len(fs) - 1, -1, -1):
            if mask >> k & 1:
                continue
            i = fs[k][0]
            if i == 3:
                if len(b) < 4 or _struct.unpack("<I", b[-4:])[0] != fletcher32(b[:-4]):
                    raise self.h5.bad("a checksum of the variable '%s' is wrong" % v.name)
                b = b[:-4]
            elif i == 1:
                try:
                    b = _zlib.decompressobj().decompress(b, n + 4)
                except _zlib.error:
                    raise self.h5.bad("compressed data of the variable '%s' are damaged" % v.name)
            else:
                b = unshuffled(b, size)
        if len(b) != n:
            raise self.h5.bad("a chunk of the variable '%s' has a wrong size" % v.name)
        a = np.frombuffer(b, dtype=np.uint8).reshape(tuple(v.chunks) + (size,))
        return swapped(a) if v.store.big else a

    def _encode(self, v, a):
        size = TYPES[v.type][3]
        b = (swapped(a) if v.store.big else a).tobytes()
        for i, cd in self._filters(v):
            if i == 2:
                b = shuffled(b, size)
            elif i == 1:
                b = _zlib.compress(b, cd[0])
            else:
                b += _struct.pack("<I", fletcher32(b))
        return b

    def _chunk(self, v, idx):
        """a chunk's elements, or None where there is none; not to be changed"""
        st = v.store
        if idx in st.dirty:
            return st.dirty[idx]
        where = self._index(v).get(idx)
        if where is None:
            return None
        key = (v.grp.id, v.id, idx)
        a = self.cache.get(key)
        if a is None:
            self.fh.seek(where[0])
            b = self.fh.read(where[1])
            if len(b) != where[1]:
                raise _corrupt(self.path, "it ends before its data do")
            a = self._decode(v, b, where[2])
            if self.cached > 1 << 26:
                self.cache, self.cached = {}, 0
            self.cache[key] = a
            self.cached += a.size
        return a

    def _crossed(self, v, start, count, stride):
        """the chunks a region meets: (index, the slices in the chunk, the slices in the region)"""
        axes = []
        for c, s, n, t in zip(v.chunks, start, count, stride):
            ax = []
            i = 0
            while i < n:
                p = s + i * t
                k = p // c
                m = min(n - i, ((k + 1) * c - 1 - p) // t + 1)
                q = p - k * c
                ax.append((k, slice(q, q + (m - 1) * t + 1, t), slice(i, i + m)))
                i += m
            axes.append(ax)
        at = [0] * len(axes)
        while True:
            pick = [ax[i] for ax, i in zip(axes, at)]
            yield tuple(p[0] for p in pick), tuple(p[1] for p in pick), tuple(p[2] for p in pick)
            k = len(at) - 1
            while k >= 0:
                at[k] += 1
                if at[k] < len(axes[k]):
                    break
                at[k] = 0
                k -= 1
            if k < 0:
                return

    def _memory(self, v):
        """the data kept in memory, if they are"""
        st = v.store
        if type(st.mem) is bytes:
            size = TYPES[v.type][3]
            sh = self.shape(v)
            if len(st.mem) < size * _prod(sh):
                raise self.h5.bad()
            a = np.frombuffer(st.mem[:size * _prod(sh)], dtype=np.uint8).copy().reshape(sh + (size,))
            st.mem = swapped(a) if st.big else a
        return st.mem

    def _read(self, v, start, count, stride):
        st = self._store(v)
        if v.type == STRING:
            return self._read_strings(v, start, count, stride)
        size = TYPES[v.type][3]
        if v.chunks is None:
            if self._memory(v) is not None:
                return st.mem[tuple(slice(s, s + (n - 1) * t + 1, t) for s, n, t in zip(start, count, stride))].copy()
            if st.addr is None:
                return self._filled(v, count)
            a = read_block(self.fh, st.addr, self.shape(v), size, start, count, stride, self.path)
            return swapped(a) if st.big else a
        out = self._filled(v, count)
        for idx, there, here in self._crossed(v, start, count, stride):
            a = self._chunk(v, idx)
            if a is not None:
                out[here] = a[there]
        return out

    def _write(self, v, raw, start, count, stride):
        if self.unwritable:
            raise _err("Sagebrush cannot change the file '%s' yet: %s." % (self.path, self.unwritable))
        st = self._store(v)
        old = self.shape(v)
        if v.type == STRING:
            self._strings(v)
        for d, s, n, t in zip(v.dims, start, count, stride):
            if d.unlim and s + (n - 1) * t + 1 > d.size:
                d.size = s + (n - 1) * t + 1
                self.changed = True
        if v.type == STRING:
            self._write_strings(v, raw, start, count, stride, old)
            return
        size = TYPES[v.type][3]
        if v.chunks is None:
            sh = self.shape(v)
            if self._memory(v) is None and st.addr is None:
                if _prod(sh) * size <= _SMALL:
                    st.mem = self._filled(v, sh)
                else:
                    st.addr = self._room(_prod(sh) * size)
                    write_fill(self.fh, st.addr, _prod(sh) * size, self._filler(v)[::-1] if st.big else self._filler(v))
                    self.changed = True
            if st.mem is not None:
                st.mem[tuple(slice(s, s + (n - 1) * t + 1, t) for s, n, t in zip(start, count, stride))] = raw
                self.changed = True
            else:
                write_block(self.fh, st.addr, sh, size, start, count, stride, swapped(raw) if st.big else raw)
            return
        self.changed = True
        full = _prod(v.chunks) * size
        for idx, there, here in self._crossed(v, start, count, stride):
            part = raw[here]
            a = st.dirty.get(idx)
            if a is None:
                if part.size == full:
                    a = part.copy()
                else:
                    a = self._chunk(v, idx)
                    a = self._filled(v, v.chunks) if a is None else a.copy()
                self.cache.pop((v.grp.id, v.id, idx), None)
                st.dirty[idx] = a
                self.pending += full
                if part.size == full:
                    continue
            a[there] = part
            if self.pending > _PENDING:
                self._spill()

    def _room(self, n):
        """n bytes at the file's end, outside the metadata: those keep their place until flush() writes new ones"""
        self.meta = None
        a = self.eof
        self.eof += (n + 7) // 8 * 8
        return a

    def _spill(self):
        """writes the chunks that wait in memory"""
        for g in self.groups:
            for v in g.vars:
                if v.store is not None and v.store.dirty:
                    for idx in sorted(v.store.dirty):
                        self._put_chunk(v, idx, None)
                    v.store.dirty = {}
        self.pending = 0

    def _put_chunk(self, v, idx, tail):
        """a chunk where it was, if it still fits there, else at the end (tail: [its bytes, and those before it])"""
        b = self._encode(v, v.store.dirty[idx])
        chunks = self._index(v)
        was = chunks.get(idx)
        if was is not None and len(b) <= was[1]:
            at = was[0]
        elif tail is not None:
            at = tail[0] + tail[1]
            tail[2].append(b + bytes(-len(b) % 8))
            tail[1] += (len(b) + 7) // 8 * 8
            chunks[idx] = [at, len(b), 0]
            return
        else:
            at = self._room(len(b))
        self.fh.seek(at)
        self.fh.write(b)
        chunks[idx] = [at, len(b), 0]

    # (NC_STRING: references into global heaps, which are metadata here: a change keeps the whole variable in memory)

    def _read_strings(self, v, start, count, stride):
        st = v.store
        if st.strs is not None:
            sh = self.shape(v)
            if st.strshape != sh:
                self._reshape(v, st.strshape, sh)
            if not sh:
                return list(st.strs)
            pick = np.arange(_prod(sh)).reshape(sh)[tuple(slice(s, s + (n - 1) * t + 1, t) for s, n, t in zip(start, count, stride))]
            return [st.strs[int(i)] for i in pick.reshape(-1).tolist()]
        if st.chunks == {} and st.addr is None and st.mem is None:
            return [self._string_fill(v)] * _prod(count)
        v.type = UINT64  # (the references, read as plain bytes of 16)
        keep = TYPES[UINT64]
        TYPES[UINT64] = keep[:3] + (16,)
        try:
            st.fill = _NOWHERE
            raw = self._read(v, start, count, stride).tobytes()
        finally:
            TYPES[UINT64] = keep
            v.type = STRING
            st.fill = None
        none = self._string_fill(v)
        return [self.h5.string(raw[i:i + 16]) if raw[i:i + 16] != _NOWHERE else none for i in range(0, len(raw), 16)]

    def _string_fill(self, v):
        a = v.att("_FillValue")
        return a.data[0] if a is not None and a.type == STRING and len(a.data) == 1 else ""

    def _strings(self, v):
        st = self._store(v)
        sh = self.shape(v)
        if st.strs is None:
            st.strs = self._read_strings(v, [0] * len(sh), list(sh), [1] * len(sh)) if 0 not in sh else []
            st.strshape = sh
        return st.strs

    def _reshape(self, v, old, new):
        st = v.store
        out = [self._string_fill(v)] * _prod(new)
        if 0 not in old:
            at = np.arange(_prod(new)).reshape(new)[tuple(slice(0, n) for n in old)].reshape(-1).tolist()
            for i, s in zip(at, st.strs):
                out[int(i)] = s
        st.strs, st.strshape = out, new

    def _write_strings(self, v, raw, start, count, stride, old):
        st = v.store
        sh = self.shape(v)
        if st.strshape != sh:
            self._reshape(v, st.strshape, sh)
        if not sh:
            st.strs = list(raw)
        else:
            pick = np.arange(_prod(sh)).reshape(sh)[tuple(slice(s, s + (n - 1) * t + 1, t) for s, n, t in zip(start, count, stride))]
            for i, s in zip(pick.reshape(-1).tolist(), raw):
                st.strs[int(i)] = s
        self.changed = True

    # ---------------- writing the structure

    def flush(self):
        if not (self.dirty or self.changed):
            if self.writable and self.fh is not None:
                self.fh.flush()
            return
        for g in self.groups:
            for v in g.vars:
                self._store(v)
                if v.type == STRING:
                    # (read before their place is used again)
                    self._strings(v)
                elif v.chunks is not None:
                    self._index(v)
        if self.fh is None:
            self.fh = Disk(self.path, True)
        size = self.fh.seek(0, 2)
        start = self.meta if self.meta is not None else self.eof
        self.fh.seek(0)
        head = self.fh.read(48)
        self.fh.seek(start)
        saved = self.fh.read(size - start) if size > start else b""
        try:
            meta, root = self._save(start)
        except BaseException:
            # (the file as it was: the new metadata aren't in use before the superblock says so)
            self.fh.seek(start)
            self.fh.write(saved)
            self.fh.truncate(max(size, start) if size > 0 else 0)
            self.fh.seek(0)
            self.fh.write(head)
            self.fh.flush()
            raise
        self.meta = meta
        self.version += 1
        self.dirty = self.changed = False
        self.pending = 0
        self.h5 = _Reader(self.path, self.fh)
        for g in self.groups:
            for v in g.vars:
                v.fixed = True

    def _save(self, start):
        tail = [start, 0, []]
        done = []
        for g in self.groups:
            for v in g.vars:
                st = v.store
                if v.type == STRING:
                    continue
                if v.chunks is not None:
                    for idx in sorted(st.dirty):
                        self._put_chunk(v, idx, tail)
                    done.append((v, None))
                elif st.mem is not None and _prod(self.shape(v)):
                    b = (swapped(self._memory(v)) if st.big else self._memory(v)).tobytes()
                    done.append((v, tail[0] + tail[1]))
                    tail[2].append(b + bytes(-len(b) % 8))
                    tail[1] += (len(b) + 7) // 8 * 8
        moved = {id(v): a for v, a in done if a is not None}
        meta = start + tail[1]
        body, root = self._metadata(meta, moved)
        end = meta + len(body)
        body += _MAGIC + _struct.pack("<QQQ", meta, root, _zlib.crc32(body))
        self.fh.seek(start)
        for b in tail[2]:
            self.fh.write(b)
        self.fh.write(body)
        end += 32
        self.fh.truncate(end)
        b = b"\x89HDF\r\n\x1a\n" + bytes([2, 8, 8, 0]) + _struct.pack("<QQQQ", 0, UNDEF, end, root)
        self.fh.seek(0)
        self.fh.write(b + _struct.pack("<I", lookup3(b)))
        self.fh.flush()
        self.eof = end
        for v, a in done:
            v.store.dirty = {}
            if a is not None:
                v.store.addr, v.store.mem = a, None
        return meta, root

    def _metadata(self, pos, moved):
        """everything but the data, as bytes from pos on, and the root group's address"""
        out = []
        layouts = {}
        for g in self.groups:
            for v in g.vars:
                if v.chunks is not None and v.type != STRING:
                    ch = v.store.chunks
                    b, a = _tree([(tuple(i * c for i, c in zip(idx, v.chunks)),) + (ch[idx][1], ch[idx][2], ch[idx][0])
                                  for idx in sorted(ch)], v.chunks, pos)
                    out.append(b)
                    pos += len(b)
                    layouts[id(v)] = a
                elif v.type != STRING:
                    layouts[id(v)] = moved.get(id(v), v.store.addr if v.store.addr is not None else UNDEF)
        # (the strings: their heaps, then the references)
        heap = _Heap(pos)
        refs = []
        for g in self.groups:
            for v in g.vars:
                if v.type == STRING:
                    sh = self.shape(v)
                    if v.store.strshape != sh:
                        self._reshape(v, v.store.strshape, sh)
                    if v.store.strs:
                        refs.append((v, b"".join([heap.refer(s) for s in v.store.strs]),
                                     heap.refer(self._string_fill(v)) if v.chunks is not None else b""))
                    layouts[id(v)] = UNDEF
        heap.close()
        out += heap.done
        pos = heap.base
        for v, b, e in refs:
            if v.chunks is None:
                layouts[id(v)] = pos
                out.append(b)
                pos += len(b)
                continue
            sh = self.shape(v)
            a = np.frombuffer(b, dtype=np.uint8).reshape(sh + (16,))
            entries = []
            n = [0] * len(sh)
            for idx, there, here in self._crossed(v, n, sh, [1] * len(sh)):
                # (beyond the variable's end too, where it may grow)
                c = np.frombuffer(e * _prod(v.chunks), dtype=np.uint8).copy().reshape(tuple(v.chunks) + (16,))
                c[there] = a[here]
                out.append(c.tobytes())
                entries.append((tuple(i * k for i, k in zip(idx, v.chunks)), c.size, 0, pos))
                pos += c.size
            b, layouts[id(v)] = _tree(entries, v.chunks, pos)
            out.append(b)
            pos += len(b)
        # (the objects, twice: first for their lengths, which don't depend on the addresses in them)
        self._objects = {}
        for d in self.dims():
            v = d.grp.var(d.name)
            d.coord = v if v is not None and v.dims and v.dims[0] is d else None
        first = self._emit(layouts, {}, _Heap(0))
        where = {}
        for k, b in first:
            where[k] = pos
            pos += (len(b) + 7) // 8 * 8
        heap = _Heap(pos)
        for k, b in self._emit(layouts, where, heap):
            out.append(b + bytes(-len(b) % 8))
        heap.close()
        out += heap.done
        return b"".join(out), where[("g", 0)]

    def _emit(self, layouts, where, heap):
        """every object's header: [(key, bytes)]"""
        back = {}   # (which variables use a dimension: REFERENCE_LIST)
        for g in self.groups:
            for v in g.vars:
                if not any(d.coord is v for d in v.dims):
                    for k, d in enumerate(v.dims):
                        back.setdefault(d.id, []).append((("v", g.id, v.id), k))

        def scale(d):
            return ("d", d.id) if d.coord is None else ("v", d.coord.grp.id, d.coord.id)

        def scale_atts(d, name):
            t = name.encode("utf-8")
            a = [_attr("CLASS", _dt_text(16), _ds(), b"DIMENSION_SCALE\0"), _attr("NAME", _dt_text(len(t) + 1), _ds(), t + b"\0")]
            b = back.get(d.id)
            if b and len(b) < 3900:
                a.append(_attr("REFERENCE_LIST", _DT_BACK, _ds((len(b),)), b"".join([_struct.pack("<QiI", where.get(k, 0), i, 0) for k, i in b])))
            a.append(_attr("_Netcdf4Dimid", _dt(INT), _ds(), _struct.pack("<i", d.id)))
            return a

        out = []
        for g in self.groups:
            links = []
            for d in g.dims:
                if d.coord is None:
                    links.append((d.name, ("d", d.id)))
                    ds = _ds((d.size,), (UNDEF if d.unlim else d.size,))
                    lay = bytes([3, 2, 2]) + _struct.pack("<QII", UNDEF, 1024, 4) if d.unlim else \
                        bytes([3, 1]) + _struct.pack("<QQ", UNDEF, 4 * d.size)
                    dt = _dt(FLOAT)
                    msgs = [(1, 0, ds, 0), (3, 1, bytes([dt[0], 0x21]) + dt[2:], 0),
                            (5, 1, bytes([3, 3 if d.unlim else 2]) , 0), (8, 0, lay, 0)]
                    out.append((("d", d.id), _object(msgs, scale_atts(d, _NODIM + "%10d" % d.size))))
            taken = {d.name for d in g.dims}
            for v in g.vars:
                key = ("v", g.id, v.id)
                mine = next((d for d in v.dims[:1] if d.coord is v), None)
                links.append((_NONCOORD + v.name if v.name in taken and mine is None else v.name, key))
                atts = []
                if mine is not None:
                    atts += scale_atts(mine, v.name)
                    if len(v.dims) > 1:
                        atts.append(_attr("_Netcdf4Coordinates", _dt(INT), _ds((len(v.dims),)),
                                          b"".join([_struct.pack("<i", d.id) for d in v.dims])))
                elif v.dims:
                    data = b"".join([_struct.pack("<IQI", 1, *heap.add(_struct.pack("<Q", where.get(scale(d), 0)))) for d in v.dims])
                    atts.append(_attr("DIMENSION_LIST", _DT_REFS, _ds((len(v.dims),)), data))
                atts += [self._att(a, heap) for a in v.atts]
                out.append((key, _object(self._describe(v, layouts[id(v)], heap), atts)))
            for s in g.grps:
                links.append((s.name, ("g", s.id)))
            atts = []
            if g.parent is None:
                t = b"version=2,sagebrush=1"
                atts.append(_attr("_NCProperties", _dt_text(len(t)), _ds(), t))
                if self.fmt == "netcdf4_classic":
                    atts.append(_attr("_nc3_strict", _dt(INT), _ds(), _struct.pack("<i", 1)))
            atts += [self._att(a, heap) for a in g.atts]
            n = len(links)
            msgs = [(2, 0, _struct.pack("<BBQQQQ", 0, 3, n, UNDEF, UNDEF, UNDEF), 0),
                    (10, 1, bytes([0, 0]) if n <= 8 else _struct.pack("<BBHH", 0, 1, 65535, 0), 0)]
            for i, (name, k) in enumerate(links):
                b = name.encode("utf-8")
                msgs.append((6, 0, bytes([1, 0x15]) + _struct.pack("<QBH", i, 1, len(b)) + b + _struct.pack("<Q", where.get(k, 0)), 0))
            out.append((("g", g.id), _object(msgs, atts)))
        return out

    def _att(self, a, heap):
        if a.type == STRING:
            return _attr(a.name, _dt(STRING), _ds((len(a.data),)) if a.data else bytes([2, 0, 0, 2]), b"".join([heap.refer(s) for s in a.data]))
        n = a.count()
        if a.type == CHAR:
            return _attr(a.name, _dt_text(max(n, 1), any(c > 127 for c in a.data)), _ds() if n else bytes([2, 0, 0, 2]), bytes(a.data))
        return _attr(a.name, _dt(a.type), _ds((n,)) if n else bytes([2, 0, 0, 2]), bytes(a.data))

    def _describe(self, v, addr, heap):
        """a variable's messages: its sizes, type, fill value, storage and filters"""
        size = TYPES[v.type][3]
        sh = self.shape(v)
        big = v.store.big
        dt = _dt(v.type)
        if big:
            dt = bytes([dt[0], dt[1] | 1]) + dt[2:]
        ds = _ds(sh, tuple(UNDEF if d.unlim else n for d, n in zip(v.dims, sh))) if sh else _ds()
        when = (3 if v.chunks is not None else 2) | ((1 if v.nofill else 2) << 2)
        if v.type == STRING:
            # (what the library fills with when it makes the variable longer)
            a = v.att("_FillValue")
            fill = bytes([3, when]) if a is None else bytes([3, when | 32]) + _struct.pack("<I", 16) + heap.refer(self._string_fill(v))
        else:
            e = self._filler(v)
            fill = bytes([3, when | 32]) + _struct.pack("<I", size) + (e[::-1] if big else e)
        if v.chunks is None:
            lay = bytes([3, 1]) + _struct.pack("<QQ", addr, size * _prod(sh))
        else:
            lay = bytes([3, 2, len(sh) + 1]) + _struct.pack("<Q%dI" % (len(sh) + 1), addr, *v.chunks, size)
        msgs = [(1, 0, ds, 0), (3, 1, dt, 0), (5, 1, fill, 0), (8, 0, lay, 0)]
        fs = self._filters(v) if v.chunks is not None else []
        if fs:
            msgs.append((11, 1, bytes([2, len(fs)]) + b"".join(
                [_struct.pack("<HHH%dI" % len(cd), i, 0 if i == 3 else 1, len(cd), *cd) for i, cd in fs]), 0))
        return msgs

    def close(self):
        try:
            if self.writable and (self.dirty or self.changed):
                self.flush()
        finally:
            if self.fh is not None:
                self.fh.close()
                self.fh = None


# ------------------------------------------------------------------ functions about the library

# (what nc_get_chunk_cache gives in the library's version 4.9.3; Sagebrush's own cache doesn't depend on it)
_cache = [67108864.0, 1000.0, 0.75]


@bi("netcdf.getChunkCache")
def getchunkcache_(nargout):
    """[csize, nelems, premp]: the default chunk cache settings"""
    return list(_cache[:max(1, nargout)]) if nargout > 1 else _cache[0]


@bs("netcdf.setChunkCache")
def setchunkcache_(csize, nelems, premp):
    """keeps the default chunk cache settings, which change no result"""
    a = whole(csize, "csize", "netcdf.setChunkCache")
    b = whole(nelems, "nelems", "netcdf.setChunkCache")
    from _matlab import _real_scalar
    p = float(_real_scalar(premp, "premp"))
    if len(a) != 1 or len(b) != 1 or a[0] < 1 or b[0] < 1 or not 0 <= p <= 1:
        raise fail("NC_EINVAL")
    _cache[:] = [float(a[0]), float(b[0]), p]


@bs("netcdf.inqLibVers")
def inqlibvers_():
    """the version of the netCDF library whose behaviour these functions follow"""
    return Char("4.9.3")
