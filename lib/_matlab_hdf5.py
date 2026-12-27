"""HDF5 files, read and written in Python, for MATLAB's h5* functions and H5* packages (lib/_matlab_fn/files_hdf5.py and
files_hdf5lib.py).  Nothing here knows MATLAB values: data comes and goes as numpy arrays of raw file elements.

Written from The HDF Group's "HDF5 File Format Specification Version 3.0" (public documentation); the metadata checksum
is Bob Jenkins's public domain lookup3 (hashlittle).

Reading: superblocks 0 to 3, object headers 1 and 2, groups of every kind (symbol tables, link messages, fractal heaps),
compact, contiguous and chunked data (B-trees 1 and 2, single chunk, implicit and fixed array indexes), the filters
deflate, shuffle and fletcher32.  Not read, and refused in words: extensible array indexes, virtual datasets, data in
external files, szip, n-bit, scale-offset and plug-in filters, shared message heaps, split files.

Writing: a new file has superblock 2 and object headers 2 (HDF5 1.8 and later read it).  A change keeps every object's
address, so that links and references to it stay right: the messages that no longer fit move to a continuation block at
the end of the file, new data is appended, and messages this module doesn't know are kept byte for byte.
"""

import os
import struct
import sys
import zlib

import numpy as np

UNDEF = (1 << 64) - 1
SIGNATURE = b"\x89HDF\r\n\x1a\n"

# datatype classes
INT, FLOAT, TIME, STRING, BITFIELD, OPAQUE, COMPOUND, REFERENCE, ENUM, VLEN, ARRAY = range(11)
CLASS_NAMES = ["H5T_INTEGER", "H5T_FLOAT", "H5T_TIME", "H5T_STRING", "H5T_BITFIELD", "H5T_OPAQUE", "H5T_COMPOUND",
               "H5T_REFERENCE", "H5T_ENUM", "H5T_VLEN", "H5T_ARRAY"]
# messages of an object header
M_NIL, M_SPACE, M_LINKINFO, M_TYPE, M_OLDFILL, M_FILL, M_LINK, M_EXTERNAL, M_LAYOUT = range(9)
M_GROUPINFO, M_FILTERS, M_ATTR, M_COMMENT, M_CONT, M_SYMTAB = 0x0A, 0x0B, 0x0C, 0x0D, 0x10, 0x11
M_BTREEK, M_DRIVER, M_ATTRINFO, M_REFCOUNT, M_FSINFO = 0x13, 0x14, 0x15, 0x16, 0x17
# storage layouts
COMPACT, CONTIGUOUS, CHUNKED, VIRTUAL = range(4)
DEFLATE, SHUFFLE, FLETCHER32, SZIP, NBIT, SCALEOFFSET = 1, 2, 3, 4, 5, 6
FILTER_NAMES = {DEFLATE: "deflate", SHUFFLE: "shuffle", FLETCHER32: "fletcher32", SZIP: "szip", NBIT: "nbit", SCALEOFFSET: "scaleoffset"}


class H5Error(Exception):
    """what is wrong with a file or a request, in words for the person"""


def _corrupt(what):
    return H5Error("the file is damaged, or not as the HDF5 format describes (%s)" % what)


def checksum(data):
    """lookup3's hashlittle(data, 0), the checksum of version 2 metadata"""
    M = 0xFFFFFFFF
    n = len(data)
    a = b = c = (0xDEADBEEF + n) & M
    p = 0
    if n > 12:
        blocks = (n - 1) // 12
        w = struct.unpack_from("<%dI" % (3 * blocks), data, 0)
        for i in range(0, 3 * blocks, 3):
            a = (a + w[i]) & M
            b = (b + w[i + 1]) & M
            c = (c + w[i + 2]) & M
            a = ((a - c) & M) ^ (((c << 4) & M) | (c >> 28))
            c = (c + b) & M
            b = ((b - a) & M) ^ (((a << 6) & M) | (a >> 26))
            a = (a + c) & M
            c = ((c - b) & M) ^ (((b << 8) & M) | (b >> 24))
            b = (b + a) & M
            a = ((a - c) & M) ^ (((c << 16) & M) | (c >> 16))
            c = (c + b) & M
            b = ((b - a) & M) ^ (((a << 19) & M) | (a >> 13))
            a = (a + c) & M
            c = ((c - b) & M) ^ (((b << 4) & M) | (b >> 28))
            b = (b + a) & M
        p = 12 * blocks
    if p == n:
        return c
    w = struct.unpack("<3I", bytes(data[p:]) + b"\0" * (12 - (n - p)))
    a = (a + w[0]) & M
    b = (b + w[1]) & M
    c = (c + w[2]) & M
    for x, y, r in ((2, 1, 14), (0, 2, 11), (1, 0, 25), (2, 1, 16), (0, 2, 4), (1, 0, 14), (2, 1, 24)):
        v = [a, b, c]
        v[x] = ((v[x] ^ v[y]) - (((v[y] << r) & M) | (v[y] >> (32 - r)))) & M
        a, b, c = v
    return c


def _pad8(b):
    return b + b"\0" * (-len(b) % 8)


def _uint(b, p, n):
    if p < 0 or p + n > len(b):
        raise _corrupt("a field runs past its block")
    return int.from_bytes(b[p:p + n], "little")


def _enc_size(n):
    """the bytes that hold values up to n"""
    return max(1, (int(n).bit_length() + 7) // 8)


def _prod(d):
    r = 1
    for x in d:
        r *= x
    return r


# ------------------------------------------------------------------ datatypes


class Type:
    """a datatype: cls, size in bytes, and what its class has"""
    __slots__ = ("cls", "size", "order", "signed", "offset", "prec", "lsb", "msb", "fl", "inpad", "norm", "strpad", "cset",
                 "members", "base", "dims", "vstr", "tag", "ref", "names", "values", "locked", "addr")

    def __init__(self, cls, size, **k):
        self.cls = cls
        self.size = size
        self.order = "<"
        self.signed = False
        self.offset = 0
        self.prec = 8 * size
        self.lsb = self.msb = self.inpad = 0
        self.fl = None          # (sign position, exponent position and size, mantissa position and size, exponent bias)
        self.norm = 2           # (as the file has it: 0 none, 1 the first bit is set, 2 implied)
        self.strpad = 0         # (0 null terminated, 1 null padded, 2 space padded)
        self.cset = 0           # (0 ASCII, 1 UTF-8)
        self.members = []       # (compound: name, offset, type)
        self.base = None
        self.dims = ()
        self.vstr = False       # (a variable-length string rather than a sequence)
        self.tag = b""
        self.ref = 0            # (0 object, 1 dataset region)
        self.names = []         # (enum)
        self.values = []        # (enum: the raw values)
        self.locked = False
        self.addr = None        # (a named datatype's object header)
        for a, v in k.items():
            setattr(self, a, v)

    def copy(self):
        t = Type(self.cls, self.size)
        for a in Type.__slots__:
            setattr(t, a, getattr(self, a))
        t.members = [(n, o, m.copy()) for n, o, m in self.members]
        t.base = self.base.copy() if self.base is not None else None
        t.names, t.values = list(self.names), list(self.values)
        t.locked, t.addr = False, None
        return t

    def key(self):
        """equal for equal datatypes"""
        c = self.cls
        k = (c, self.size)
        if c in (INT, FLOAT, BITFIELD):
            k += (self.order, self.offset, self.prec, self.lsb, self.msb)
            k += (self.signed,) if c == INT else (self.fl, self.norm, self.inpad) if c == FLOAT else ()
        elif c == STRING:
            k += (self.strpad, self.cset)
        elif c == OPAQUE:
            k += (self.tag,)
        elif c == COMPOUND:
            k += tuple(sorted((n, o, m.key()) for n, o, m in self.members))
        elif c == REFERENCE:
            k += (self.ref,)
        elif c == ENUM:
            k += (self.base.key(),) + tuple(sorted(zip(self.names, self.values)))
        elif c == VLEN:
            k += (self.vstr,) + ((self.strpad, self.cset) if self.vstr else (self.base.key(),))
        elif c == ARRAY:
            k += (self.dims, self.base.key())
        return k

    def detect(self, cls):
        if self.cls == cls or (cls == STRING and self.vstr):
            return True
        return any(m.detect(cls) for _, _, m in self.members) or (self.base is not None and not self.vstr and self.base.detect(cls))


F64 = (63, 52, 11, 0, 52, 1023)
F32 = (31, 23, 8, 0, 23, 127)
F16 = (15, 10, 5, 0, 10, 15)


def int_type(size, signed, order="<"):
    return Type(INT, size, signed=signed, order=order)


def float_type(size, order="<"):
    return Type(FLOAT, size, order=order, fl={8: F64, 4: F32, 2: F16}[size])


def string_type(size, cset=0, strpad=0):
    """a fixed-length string, or (size None) a variable-length one"""
    if size is None:
        return Type(VLEN, 16, vstr=True, cset=cset, strpad=strpad, base=string_type(1))
    return Type(STRING, size, cset=cset, strpad=strpad)


def decode_type(d, p=0):
    """(the datatype at d[p:], the position after it)"""
    if p + 8 > len(d):
        raise _corrupt("a datatype is cut short")
    ver, cls = d[p] >> 4, d[p] & 15
    bits = _uint(d, p + 1, 3)
    size = _uint(d, p + 4, 4)
    p += 8
    if cls > ARRAY:
        raise H5Error("a datatype of class %d is not supported in Sagebrush" % cls)
    t = Type(cls, size)
    if cls in (INT, BITFIELD, FLOAT):
        t.order = ">" if bits & 1 else "<"
        t.lsb, t.msb = bits >> 1 & 1, bits >> 2 & 1
        t.offset, t.prec = _uint(d, p, 2), _uint(d, p + 2, 2)
        p += 4
        if cls == INT:
            t.signed = bool(bits & 8)
        elif cls == FLOAT:
            if bits & 0x40:
                t.order = "vax"
            t.inpad = bits >> 3 & 1
            t.norm = bits >> 4 & 3
            t.fl = (bits >> 8 & 255, _uint(d, p, 1), _uint(d, p + 1, 1), _uint(d, p + 2, 1), _uint(d, p + 3, 1), _uint(d, p + 4, 4))
            p += 8
    elif cls == TIME:
        t.order = ">" if bits & 1 else "<"
        t.prec = _uint(d, p, 2)
        p += 2
    elif cls == STRING:
        t.strpad, t.cset = bits & 15, bits >> 4 & 15
    elif cls == OPAQUE:
        n = bits & 255
        t.tag = bytes(d[p:p + n]).split(b"\0")[0]
        p += n
    elif cls == REFERENCE:
        t.ref = bits & 15
        if ver > 3 or t.ref > 1:
            raise H5Error("references of HDF5 1.12's kind (H5T_STD_REF) are not supported in Sagebrush")
    elif cls == COMPOUND:
        for _ in range(bits & 0xFFFF):
            name, p = _type_name(d, p, ver)
            if ver >= 3:
                w = _enc_size(size)
                off = _uint(d, p, w)
                p += w
            else:
                off = _uint(d, p, 4)
                p += 4
            dims = ()
            if ver == 1:
                nd = _uint(d, p, 1)
                dims = tuple(_uint(d, p + 12 + 4 * i, 4) for i in range(min(nd, 4)))
                p += 28
            m, p = decode_type(d, p)
            if dims:
                m = Type(ARRAY, m.size * _prod(dims), dims=dims, base=m)
            t.members.append((name, off, m))
    elif cls == ENUM:
        t.base, p = decode_type(d, p)
        for _ in range(bits & 0xFFFF):
            name, p = _type_name(d, p, ver)
            t.names.append(name)
        for _ in t.names:
            t.values.append(bytes(d[p:p + t.base.size]))
            p += t.base.size
    elif cls == VLEN:
        t.vstr = (bits & 15) == 1
        t.strpad, t.cset = bits >> 4 & 15, bits >> 8 & 15
        t.base, p = decode_type(d, p)
    elif cls == ARRAY:
        nd = _uint(d, p, 1)
        p += 4 if ver < 3 else 1
        t.dims = tuple(_uint(d, p + 4 * i, 4) for i in range(nd))
        p += 4 * nd * (2 if ver < 3 else 1)
        t.base, p = decode_type(d, p)
    if size == 0:
        raise _corrupt("a datatype of no bytes")
    return t, p


def _type_name(d, p, ver):
    q = bytes(d).find(b"\0", p)
    if q < 0:
        raise _corrupt("a name without an end")
    name = bytes(d[p:q]).decode("utf-8", "replace")
    n = q + 1 - p
    return name, p + (n if ver >= 3 else n + -n % 8)


def encode_type(t):
    c = t.cls
    ver, bits, props = 1, 0, b""
    if c in (INT, BITFIELD, FLOAT):
        bits = (1 if t.order != "<" else 0) | t.lsb << 1 | t.msb << 2
        props = struct.pack("<HH", t.offset, t.prec)
        if c == INT:
            bits |= 8 if t.signed else 0
        elif c == FLOAT:
            s, ep, es, mp, ms, bias = t.fl
            bits |= (0x40 if t.order == "vax" else 0) | t.inpad << 3 | t.norm << 4 | s << 8
            props += struct.pack("<BBBBI", ep, es, mp, ms, bias)
    elif c == TIME:
        bits = 1 if t.order == ">" else 0
        props = struct.pack("<H", t.prec)
    elif c == STRING:
        bits = t.strpad | t.cset << 4
    elif c == OPAQUE:
        props = _pad8(t.tag + b"\0") if t.tag else b""
        bits = len(props)
    elif c == REFERENCE:
        bits = t.ref
    elif c == COMPOUND:
        ver, bits = 3, len(t.members)
        w = _enc_size(t.size)
        props = b"".join([n.encode() + b"\0" + o.to_bytes(w, "little") + encode_type(m) for n, o, m in t.members])
    elif c == ENUM:
        ver, bits = 3, len(t.names)
        props = encode_type(t.base) + b"".join([n.encode() + b"\0" for n in t.names]) + b"".join(t.values)
    elif c == VLEN:
        bits = (1 if t.vstr else 0) | t.strpad << 4 | t.cset << 8
        props = encode_type(t.base)
    elif c == ARRAY:
        ver = 3
        props = struct.pack("<B%dI" % len(t.dims), len(t.dims), *t.dims) + encode_type(t.base)
    return bytes([ver << 4 | c]) + bits.to_bytes(3, "little") + struct.pack("<I", t.size) + props


# ------------------------------------------------------------------ dataspaces


class Space:
    """an extent: dims () for a scalar, None for a null dataspace; maxdims with None for unlimited (or None: dims)"""
    __slots__ = ("dims", "maxdims")

    def __init__(self, dims, maxdims=None):
        self.dims = None if dims is None else tuple(dims)
        self.maxdims = self.dims if maxdims is None else tuple(maxdims)

    def count(self):
        return 0 if self.dims is None else _prod(self.dims)

    def shape(self):
        """dims as an array's shape: a scalar is one element"""
        return self.dims or ((1,) if self.dims is not None else (0,))


def decode_space(d, sl):
    ver, rank, flags = d[0], d[1], d[2]
    if ver == 1:
        p = 8
    elif ver == 2:
        if d[3] == 2:
            return Space(None)
        p = 4
    else:
        raise _corrupt("a dataspace of version %d" % ver)
    dims = [_uint(d, p + sl * i, sl) for i in range(rank)]
    mx = None
    if flags & 1:
        p += sl * rank
        mx = [_uint(d, p + sl * i, sl) for i in range(rank)]
        mx = [None if x == (1 << 8 * sl) - 1 else x for x in mx]
    return Space(dims, mx)


def encode_space(s, sl):
    if s.dims is None:
        return b"\x02\x00\x00\x02"
    more = s.maxdims != s.dims
    out = bytes([2, len(s.dims), 1 if more else 0, 1 if s.dims else 0]) + b"".join([x.to_bytes(sl, "little") for x in s.dims])
    if more:
        out += b"".join([((1 << 8 * sl) - 1 if x is None else x).to_bytes(sl, "little") for x in s.maxdims])
    return out


# ------------------------------------------------------------------ attributes, links, fill values, filters


class Attr:
    __slots__ = ("name", "type", "space", "raw", "cset", "order")

    def __init__(self, name, type_, space, raw, cset=1, order=None):
        self.name, self.type, self.space, self.raw, self.cset, self.order = name, type_, space, raw, cset, order


class Link:
    """kind "hard" (target: an object header's address), "soft" (a path) or "external" (file, path)"""
    __slots__ = ("name", "kind", "target", "order", "cset", "entry")

    def __init__(self, name, kind, target, order=None, cset=0, entry=None):
        self.name, self.kind, self.target, self.order, self.cset, self.entry = name, kind, target, order, cset, entry


def decode_filters(d):
    ver, n = d[0], d[1]
    p = 8 if ver == 1 else 2
    out = []
    for _ in range(n):
        fid = _uint(d, p, 2)
        p += 2
        nl = 0
        if ver == 1 or fid >= 256:
            nl = _uint(d, p, 2)
            p += 2
        flags, ncd = _uint(d, p, 2), _uint(d, p + 2, 2)
        p += 4
        name = bytes(d[p:p + nl]).split(b"\0")[0].decode("utf-8", "replace")
        p += nl + (-nl % 8 if ver == 1 else 0)
        cd = [_uint(d, p + 4 * i, 4) for i in range(ncd)]
        p += 4 * ncd + (4 if ver == 1 and ncd % 2 else 0)
        out.append((fid, flags, name or FILTER_NAMES.get(fid, ""), cd))
    return out


def encode_filters(fs):
    out = bytes([2, len(fs)])
    for fid, flags, name, cd in fs:
        nm = name.encode() + b"\0" if fid >= 256 and name else b""
        out += struct.pack("<H", fid) + (struct.pack("<H", len(nm)) if fid >= 256 else b"") + struct.pack("<HH", flags, len(cd))
        out += nm + struct.pack("<%dI" % len(cd), *cd)
    return out


def _fold(s):
    # (a sum folded to 16 bits as the filter does: 0 only for 0)
    return (s - 1) % 65535 + 1 if s else 0


def fletcher32(data):
    if len(data) % 2:
        data = bytes(data) + b"\0"
    w = np.frombuffer(data, dtype=">u2").astype(np.float64)
    n = len(w)
    s1 = s2 = 0
    for i in range(0, n, 1 << 20):
        part = w[i:i + (1 << 20)]
        s1 += int(part.sum())
        # (word k counts n - k times; its weight reduced modulo 65535 keeps the products exact in doubles)
        s2 += int((part * ((n - i - np.arange(len(part), dtype=np.float64)) % 65535)).sum())
    if s1 and not s2:
        s2 = 65535
    return _fold(s2) << 16 | _fold(s1)


def inflate(data, size):
    """a zlib stream's contents, which are size bytes: no more is ever expanded"""
    try:
        if hasattr(zlib, "_decompress_limited"):
            out = zlib._decompress_limited(bytes(data), size)[0]
        else:
            out = zlib.decompressobj().decompress(bytes(data), size + 1)
    except zlib.error as e:
        raise _corrupt("compressed data: %s" % e)
    if len(out) != size:
        raise _corrupt("a chunk's compressed data has another size than the chunk")
    return out


def decode_chunk(data, size, filters, mask):
    """a stored chunk's bytes through the filters, last one first"""
    for i in range(len(filters) - 1, -1, -1):
        if mask >> i & 1:
            continue
        fid, _, name, cd = filters[i]
        if fid == FLETCHER32:
            body = data[:-4]
            if len(data) < 4 or fletcher32(body) != _uint(data, len(data) - 4, 4):
                raise H5Error("a chunk's data doesn't match its checksum: part of the file may be damaged")
            data = body
        elif fid == DEFLATE:
            # (a checksum taken before the compression is in what it holds)
            inner = sum(4 for j in range(i) if filters[j][0] == FLETCHER32 and not mask >> j & 1)
            data = inflate(data, size + inner)
        elif fid == SHUFFLE:
            data = _shuffled(data, cd[0] if cd else 1, True)
        else:
            raise H5Error("data stored with the filter %s is not supported in Sagebrush" % (name or fid))
    if len(data) != size:
        raise _corrupt("a chunk of another size than its dataset's")
    return data


def _shuffled(data, k, back):
    n = len(data) // k
    if k <= 1 or n <= 1:
        return data
    a = np.frombuffer(bytes(data[:n * k]), dtype=np.uint8).reshape((k, n) if back else (n, k))
    return np.array(a.T, order="C").tobytes() + bytes(data[n * k:])


def encode_chunk(data, filters):
    for fid, _, name, cd in filters:
        if fid == SHUFFLE:
            data = _shuffled(data, cd[0] if cd else 1, False)
        elif fid == DEFLATE:
            data = zlib.compress(data, cd[0] if cd else 6)
        elif fid == FLETCHER32:
            data = data + struct.pack("<I", fletcher32(data))
        else:
            raise H5Error("writing data with the filter %s is not supported in Sagebrush" % (name or fid))
    return data


# ------------------------------------------------------------------ objects


class Object:
    """an object header: its messages as [type, flags, data, creation index]"""

    def __init__(self, f, addr):
        self.f = f
        self.addr = addr
        self.msgs = []
        self.blocks = []            # (continuation blocks: address, size)
        self._links = self._attrs = self._chunks = None
        self.gone = False           # (no hard link leads to it any more: it lives as long as an identifier does)

    # -- the header itself

    def load(self):
        f = self.f
        head = f.read(self.addr, 16)
        if head[:4] == b"OHDR":
            self.ver = 2
            self.flags = fl = head[5]
            if head[4] != 2:
                raise _corrupt("an object header of version %d" % head[4])
            n = 6 + (16 if fl & 0x20 else 0) + (4 if fl & 0x10 else 0)
            w = 1 << (fl & 3)
            pre = f.read(self.addr, n + w)
            self.size0 = _uint(pre, n, w)
            self.prefix = pre
            whole = f.read(self.addr, n + w + self.size0 + 4)
            f.verify(whole)
            todo = [whole[n + w:-4]]
        elif head[0] == 1:
            self.ver, self.flags = 1, 0
            self.size0 = _uint(head, 8, 4)
            self.prefix = head
            todo = [f.read(self.addr + 16, self.size0)]
        else:
            raise _corrupt("no object at address %d" % self.addr)
        hs = 8 if self.ver == 1 else 6 if self.flags & 4 else 4
        while todo:
            d = todo.pop(0)
            p = 0
            while p + hs <= len(d):
                if self.ver == 1:
                    t, n, mf = _uint(d, p, 2), _uint(d, p + 2, 2), d[p + 4]
                    co = None
                else:
                    t, n, mf = d[p], _uint(d, p + 1, 2), d[p + 3]
                    co = _uint(d, p + 4, 2) if hs == 6 else None
                p += hs
                if p + n > len(d):
                    raise _corrupt("a header message runs past its block")
                body = bytes(d[p:p + n])
                p += n
                if t == M_CONT:
                    a, sz = _uint(body, 0, f.so), _uint(body, f.so, f.sl)
                    if (a, sz) in self.blocks:
                        raise _corrupt("an object header that continues in itself")
                    self.blocks.append((a, sz))
                    b = f.read(a, sz)
                    if self.ver == 2:
                        if b[:4] != b"OCHK":
                            raise _corrupt("no continuation block at address %d" % a)
                        f.verify(b)
                        b = b[4:-4]
                    todo.append(b)
                elif t != M_NIL:
                    self.msgs.append([t, mf, body, co])
        return self

    def _pack(self, msgs, room):
        """the messages' bytes, and null messages up to room"""
        out = []
        n = 0
        hs = 8 if self.ver == 1 else 6 if self.flags & 4 else 4
        for t, mf, body, co in msgs:
            if self.ver == 1:
                body = _pad8(body)
            if len(body) > 65535:
                raise H5Error("an attribute or another part of an object's header of more than 64 KB can't be written")
            out.append(self._mhead(t, len(body), mf, co) + body)
            n += hs + len(body)
        while room - n >= hs:
            k = min(room - n - hs, 65528)
            if 0 < room - n - hs - k < hs:
                k -= 8
            out.append(self._mhead(M_NIL, k, 0, 0) + b"\0" * k)
            n += hs + k
            self.nils += 1
        return b"".join(out) + b"\0" * (room - n)

    def _mhead(self, t, n, mf, co):
        if self.ver == 1:
            return struct.pack("<HHB3x", t, n, mf)
        return struct.pack("<BHB", t, n, mf) + (struct.pack("<H", co or 0) if self.flags & 4 else b"")

    def save(self):
        """write the messages back: the header keeps its place"""
        f = self.f
        hs = 8 if self.ver == 1 else 6 if self.flags & 4 else 4
        need = sum(hs + (len(m[2]) + (-len(m[2]) % 8 if self.ver == 1 else 0)) for m in self.msgs)
        self.nils = 0
        extra = 0
        if need <= self.size0:
            first = self._pack(self.msgs, self.size0)
            self.blocks = []
        else:
            over = 0 if self.ver == 1 else 8
            if hs + f.so + f.sl > self.size0:
                raise H5Error("an object's header in this file has no room for a change")
            # (pointers to a longer block: the longest one there is, or a new one with room to grow)
            self.blocks.sort(key=lambda b: -b[1])
            if self.blocks and self.blocks[0][1] >= need + over:
                a, sz = self.blocks[0]
            else:
                sz = 2 * need + over + 64
                sz += -sz % 8
                a = f.alloc(sz)
            self.blocks = [(a, sz)]
            body = self._pack(self.msgs, sz - over)
            if self.ver == 2:
                body = b"OCHK" + body
                body += struct.pack("<I", checksum(body))
            f.write(a, body)
            extra = 1
            first = self._pack([[M_CONT, 0, a.to_bytes(f.so, "little") + sz.to_bytes(f.sl, "little"), 0]], self.size0)
        if self.ver == 2:
            out = self.prefix + first
            f.write(self.addr, out + struct.pack("<I", checksum(out)))
        else:
            count = len(self.msgs) + self.nils + extra
            if count > 65535:
                raise H5Error("this group's or dataset's header can't hold more entries")
            self.prefix = self.prefix[:2] + struct.pack("<H", count) + self.prefix[4:]
            f.write(self.addr, self.prefix + first)

    def find(self, t):
        for m in self.msgs:
            if m[0] == t:
                return self.f.shared(m) if m[1] & 2 else m[2]
        return None

    def put(self, t, body, mf=0):
        """replace the message of type t, or add it"""
        for m in self.msgs:
            if m[0] == t:
                m[1], m[2] = mf, body
                return
        self.msgs.append([t, mf, body, 0])

    def drop(self, *types):
        self.msgs = [m for m in self.msgs if m[0] not in types]

    @property
    def kind(self):
        ts = [m[0] for m in self.msgs]
        if M_LAYOUT in ts:
            return "dataset"
        if M_SYMTAB in ts or M_LINKINFO in ts or M_LINK in ts or M_GROUPINFO in ts:
            return "group"
        return "datatype" if M_TYPE in ts else "group"

    def refcount(self):
        """the hard links to it, and for a named datatype also the datasets and attributes that have it"""
        if self.gone:
            return 0
        if self.ver == 1:
            return _uint(self.prefix, 4, 4)
        d = self.find(M_REFCOUNT)
        return _uint(d, 1, 4) if d else 1

    def count_link(self, delta):
        """one hard link more or fewer"""
        if self.gone:
            # (the header still has the 1 of the last link)
            self.gone = delta < 1
            return
        n = self.refcount() + delta
        if n < 1:
            self.gone = True
            if not self.f.using.get(self.addr):
                self.f.free(self)
            return
        if self.ver == 1:
            self.prefix = self.prefix[:4] + struct.pack("<I", n) + self.prefix[8:]
        elif n == 1:
            self.drop(M_REFCOUNT)
        else:
            self.put(M_REFCOUNT, b"\0" + struct.pack("<I", n))
        self.save()

    # -- attributes

    def attrs(self):
        """the attributes, by name"""
        if self._attrs is None:
            out = [self._attr(m[2], m[3], m[1]) for m in self.msgs if m[0] == M_ATTR]
            info = self.find(M_ATTRINFO)
            if info is not None:
                f = self.f
                p = 2 + (2 if info[1] & 1 else 0)
                heap, names = _uint(info, p, f.so), _uint(info, p + f.so, f.so)
                if heap != f.undef:
                    h = Heap(f, heap)
                    for r in f.btree2(names):
                        if r[8] & 2:
                            raise H5Error("attributes in a shared message heap are not supported in Sagebrush")
                        out.append(self._attr(h.get(r[:8]), _uint(r, 9, 4), 0))
            self._attrs = sorted(out, key=lambda a: a.name.encode("utf-8", "surrogateescape"))
        return self._attrs

    def _attr(self, d, order, mf):
        f = self.f
        if mf & 2:
            raise H5Error("attributes in a shared message heap are not supported in Sagebrush")
        ver = d[0]
        n, tn, sn = _uint(d, 2, 2), _uint(d, 4, 2), _uint(d, 6, 2)
        p = 9 if ver == 3 else 8
        pad = (lambda k: k + -k % 8) if ver == 1 else (lambda k: k)
        name = bytes(d[p:p + n]).split(b"\0")[0].decode("utf-8", "surrogateescape")
        p += pad(n)
        t = d[p:p + tn]
        p += pad(tn)
        s = d[p:p + sn]
        p += pad(sn)
        sh = d[1] if ver > 1 else 0
        if sh & 2:
            raise H5Error("shared dataspaces are not supported in Sagebrush")
        t = f.named_type(t) if sh & 1 else decode_type(t)[0]
        s = decode_space(s, f.sl)
        size = s.count() * t.size
        if p + size > len(d):
            raise _corrupt("the attribute %s is cut short" % name)
        return Attr(name, t, s, bytes(d[p:p + size]), d[8] if ver == 3 else 0, order)

    def attr(self, name):
        for a in self.attrs():
            if a.name == name:
                return a
        return None

    def set_attr(self, a):
        """add the attribute, or replace the one of its name"""
        old = [x for x in self.attrs() if x.name != a.name]
        same = self.attr(a.name)
        if same is not None and same.type.addr is a.type.addr is None and same.type.key() == a.type.key() and \
                same.space.dims == a.space.dims and same.cset == a.cset:
            # (what has it open reads the new value)
            self.change_attr(same, a.raw)
            return
        a.order = same.order if same is not None else self._next_order(self.attrs())
        self._write_attrs(old + [a])
        self.f.count_type(a.type, 1)
        if same is not None:
            self.f.count_type(same.type, -1)

    def change_attr(self, a, raw):
        """another value for one of the attributes"""
        old, a.raw = a.raw, raw
        try:
            self._write_attrs(self.attrs())
        except BaseException:
            a.raw = old
            raise

    def delete_attr(self, name):
        a = self.attr(name)
        self._write_attrs([x for x in self.attrs() if x is not a])
        self.f.count_type(a.type, -1)

    def _next_order(self, attrs):
        """the creation order that the next attribute gets: it never goes back"""
        info = self.find(M_ATTRINFO)
        return max([_uint(info, 2, 2) if info is not None and info[1] & 1 else 0] + [a.order + 1 for a in attrs if a.order is not None])

    def _attr_info(self, attrs):
        """[the Attribute Info message] for these attributes, all in the header.  A version 2 header that has attributes
        has it (the format's section IV.A.2.v): the library takes their number to be 0 without it"""
        old = next((m for m in self.msgs if m[0] == M_ATTRINFO), None)
        if old is None and (self.ver == 1 or not attrs):
            return []
        un = self.f.undef.to_bytes(self.f.so, "little")
        info = self.find(M_ATTRINFO) if old else bytes([0, self.flags >> 2 & 3])
        fl = info[1]
        n = struct.pack("<H", min(self._next_order(attrs), 65535)) if fl & 1 else b""
        return [[M_ATTRINFO, old[1] & ~2 if old else 0, bytes([0, fl]) + n + un * (3 if fl & 2 else 2), old[3] if old else 0]]

    def _write_attrs(self, attrs):
        f = self.f
        f.want_write()
        keep, attrs = self.msgs, sorted(attrs, key=lambda a: a.name.encode("utf-8", "surrogateescape"))
        info = self._attr_info(attrs)
        self.drop(M_ATTR, M_ATTRINFO)
        self.msgs += info
        for a in attrs:
            name = a.name.encode("utf-8", "surrogateescape") + b"\0"
            if a.type.addr is not None:
                t, sh = f.shared_ref(a.type.addr), 1
            else:
                t, sh = encode_type(a.type), 0
            s = encode_space(a.space, f.sl)
            body = struct.pack("<BBHHHB", 3, sh, len(name), len(t), len(s), a.cset) + name + t + s + a.raw
            if len(body) > 65535:
                self.msgs = keep
                raise H5Error("the attribute %s has more than 64 KB of data, which Sagebrush can't write" % a.name)
            self.msgs.append([M_ATTR, 0, body, (a.order or 0) & 0xFFFF])
        try:
            self.save()
        except H5Error:
            self.msgs = keep
            raise
        self._attrs = attrs

    # -- groups

    def links(self):
        """the links, by name"""
        if self._links is None:
            f = self.f
            out = [self._link(m[2]) for m in self.msgs if m[0] == M_LINK]
            st, info = self.find(M_SYMTAB), self.find(M_LINKINFO)
            if st is not None:
                out += f.symbols(_uint(st, 0, f.so), _uint(st, f.so, f.so))
            if info is not None:
                p = 2 + (8 if info[1] & 1 else 0)
                heap, names = _uint(info, p, f.so), _uint(info, p + f.so, f.so)
                if heap != f.undef:
                    h = Heap(f, heap)
                    out += [self._link(h.get(r[4:])) for r in f.btree2(names)]
            self._links = {k.name: k for k in out}
        return self._links

    def _link(self, d):
        f = self.f
        fl = d[1]
        p = 2
        kind = 0
        order, cset = None, 0
        if fl & 8:
            kind = d[p]
            p += 1
        if fl & 4:
            order = _uint(d, p, 8)
            p += 8
        if fl & 16:
            cset = d[p]
            p += 1
        w = 1 << (fl & 3)
        n = _uint(d, p, w)
        p += w
        name = bytes(d[p:p + n]).decode("utf-8", "surrogateescape")
        p += n
        if kind == 0:
            return Link(name, "hard", _uint(d, p, f.so), order, cset)
        n = _uint(d, p, 2)
        v = bytes(d[p + 2:p + 2 + n])
        if kind == 1:
            return Link(name, "soft", v.decode("utf-8", "surrogateescape"), order, cset)
        if kind == 64:
            parts = v[1:].split(b"\0")
            return Link(name, "external", tuple(x.decode("utf-8", "surrogateescape") for x in parts[:2]), order, cset)
        return Link(name, "user", v, order, cset)

    def sorted_links(self):
        return sorted(self.links().values(), key=lambda k: k.name.encode("utf-8", "surrogateescape"))

    def _pack_link(self, k, tracked):
        name = k.name.encode("utf-8", "surrogateescape")
        w = _enc_size(len(name))
        w = {1: 0, 2: 1}.get(w, 2)
        code = {"hard": 0, "soft": 1, "external": 64}.get(k.kind)
        if code is None:
            raise H5Error("a group with user-defined links can't be changed in Sagebrush")
        out = bytes([1, w | (4 if tracked else 0) | (8 if code else 0) | (16 if k.cset else 0)])
        if code:
            out += bytes([code])
        if tracked:
            out += struct.pack("<Q", k.order or 0)
        if k.cset:
            out += bytes([k.cset])
        out += len(name).to_bytes(1 << w, "little") + name
        if code == 0:
            return out + k.target.to_bytes(self.f.so, "little")
        if code == 1:
            v = k.target.encode("utf-8", "surrogateescape")
        else:
            v = b"\0" + b"".join([x.encode("utf-8", "surrogateescape") + b"\0" for x in k.target])
        return out + struct.pack("<H", len(v)) + v

    def _modern(self):
        """the links as messages of the header, whatever the group had; whether creation order is tracked"""
        f = self.f
        links = self.links()
        info = self.find(M_LINKINFO)
        tracked = bool(info is not None and info[1] & 1)
        dense = info is not None and _uint(info, 2 + (8 if tracked else 0), f.so) != f.undef
        if info is None or dense:
            packed = [[M_LINK, 0, self._pack_link(k, tracked), 0] for k in links.values()]
            old = self.find(M_SYMTAB) is not None
            self.drop(M_SYMTAB, M_LINK, M_LINKINFO)
            fl = info[1] if info is not None else 0
            un = f.undef.to_bytes(f.so, "little")
            self.msgs.append([M_LINKINFO, 0, bytes([0, fl]) + (info[2:10] if tracked else b"") + un * (3 if fl & 2 else 2), 0])
            if self.find(M_GROUPINFO) is None:
                self.msgs.append([M_GROUPINFO, 0, b"\0\0", 0])
            self.msgs += packed
            if old:
                f.forget_symbols(self)
        return tracked

    def add_link(self, k):
        f = self.f
        f.want_write()
        if k.name in self.links():
            raise H5Error("the name %s already exists" % k.name)
        tracked = self._modern()
        if tracked:
            for m in self.msgs:
                if m[0] == M_LINKINFO:
                    k.order = _uint(m[2], 2, 8)
                    m[2] = m[2][:2] + struct.pack("<Q", k.order + 1) + m[2][10:]
        self.msgs.append([M_LINK, 0, self._pack_link(k, tracked), 0])
        self._links[k.name] = k
        self.save()

    def remove_link(self, name):
        self.f.want_write()
        self._modern()
        del self._links[name]
        self.msgs = [m for m in self.msgs if m[0] != M_LINK or self._link(m[2]).name != name]
        self.save()

    # -- datasets

    @property
    def type(self):
        for m in self.msgs:
            if m[0] == M_TYPE:
                return self.f.named_type(m[2]) if m[1] & 2 else decode_type(m[2])[0]
        raise _corrupt("a dataset without a datatype")

    @property
    def space(self):
        d = self.find(M_SPACE)
        if d is None:
            raise _corrupt("a dataset without a dataspace")
        return decode_space(d, self.f.sl)

    @property
    def filters(self):
        d = self.find(M_FILTERS)
        return decode_filters(d) if d else []

    def fill(self):
        """the fill value's bytes, "default" (zeros), or None for a dataset without one"""
        d = self.find(M_FILL)
        if d is None:
            d = self.find(M_OLDFILL)
            n = _uint(d, 0, 4) if d else 0
            return bytes(d[4:4 + n]) if n else None
        if d[0] == 3:
            if d[1] & 0x10:
                return None
            if not d[1] & 0x20:
                return "default"
            n = _uint(d, 2, 4)
            return bytes(d[6:6 + n]) if n else "default"
        if not d[3]:
            return None
        n = _uint(d, 4, 4)
        return bytes(d[8:8 + n]) if n else "default"

    def alloc_time(self):
        """when the data get their place in the file: 1 at the creation, 2 all at the first write, 3 chunk by chunk"""
        d = self.find(M_FILL)
        k = 0 if d is None else d[1] & 3 if d[0] == 3 else d[1]
        return k or {COMPACT: 1, CONTIGUOUS: 2}.get(self.layout()[0], 3)

    def layout(self):
        """(class, a dictionary of what the class has)"""
        cls, r = self._layout()
        if "chunk" in r and (0 in r["chunk"] or len(r["chunk"]) != len(self.space.shape())):
            raise _corrupt("the size of a chunk")
        return cls, r

    def _layout(self):
        f = self.f
        d = self.find(M_LAYOUT)
        ver = d[0]
        if ver in (1, 2):
            nd, cls = d[1], d[2]
            p = 8
            addr = f.undef
            if cls != COMPACT:
                addr = _uint(d, p, f.so)
                p += f.so
            dims = [_uint(d, p + 4 * i, 4) for i in range(nd)]
            p += 4 * nd
            if cls == COMPACT:
                n = _uint(d, p, 4)
                return cls, {"data": bytes(d[p + 4:p + 4 + n])}
            if cls == CONTIGUOUS:
                return cls, {"addr": addr, "size": self.space.count() * self.type.size}
            return cls, {"chunk": tuple(dims[:-1]), "index": 0, "addr": addr, "edges": False}
        if ver not in (3, 4):
            raise H5Error("a dataset with a storage layout of version %d is not supported in Sagebrush" % ver)
        cls = d[1]
        if cls == COMPACT:
            n = _uint(d, 2, 2)
            return cls, {"data": bytes(d[4:4 + n])}
        if cls == CONTIGUOUS:
            return cls, {"addr": _uint(d, 2, f.so), "size": _uint(d, 2 + f.so, f.sl)}
        if cls == VIRTUAL:
            return cls, {}
        if ver == 3:
            nd = d[2]
            p = 3 + f.so
            return cls, {"chunk": tuple(_uint(d, p + 4 * i, 4) for i in range(nd - 1)), "index": 0, "addr": _uint(d, 3, f.so), "edges": False}
        fl, nd, w = d[2], d[3], d[4]
        p = 5
        chunk = tuple(_uint(d, p + w * i, w) for i in range(nd - 1))
        p += w * nd
        r = {"chunk": chunk, "index": d[p], "edges": bool(fl & 1)}
        p += 1
        if r["index"] == 1:
            if fl & 2:
                r["size"], r["mask"] = _uint(d, p, f.sl), _uint(d, p + f.sl, 4)
                p += f.sl + 4
        else:
            p += {2: 0, 3: 1, 4: 5, 5: 6}.get(r["index"], 0)
        r["addr"] = _uint(d, p, f.so)
        return cls, r

    def chunks(self):
        """the stored chunks: {position in chunks: (address, stored size, filter mask)}"""
        if self._chunks is not None:
            return self._chunks
        f = self.f
        cls, lay = self.layout()
        chunk, addr, kind = lay["chunk"], lay["addr"], lay["index"]
        nd = len(chunk)
        out = {}
        self.nodes = []
        size = _prod(chunk) * self.type.size
        if addr == f.undef:
            pass
        elif kind == 0:
            self._tree1(addr, chunk, out, None)
        elif kind == 1:
            out[(0,) * nd] = (addr, lay.get("size", size), lay.get("mask", 0))
        elif kind in (2, 3):
            sp = self.space
            # (numbered row by row through the largest extent)
            top = [-(-(m if m is not None else d) // c) for m, d, c in zip(sp.maxdims, sp.dims, chunk)]
            n = _prod(top)
            rows = f.fixed_array(addr, n, size) if kind == 3 else [(addr + i * size, size, 0) for i in range(n)]
            now = [-(-d // c) for d, c in zip(sp.dims, chunk)]
            for i, r in enumerate(rows):
                if r[0] == f.undef:
                    continue
                at = []
                for t in reversed(top):
                    at.append(i % t)
                    i //= t
                at = tuple(reversed(at))
                if all(a < b for a, b in zip(at, now)):
                    out[at] = r
        elif kind == 5:
            for r in f.btree2(addr):
                w = len(r) - 8 * nd - f.so
                at = tuple(_uint(r, len(r) - 8 * (nd - i), 8) for i in range(nd))
                out[at] = (_uint(r, 0, f.so), size, 0) if not w else (_uint(r, 0, f.so), _uint(r, f.so, w - 4), _uint(r, f.so + w - 4, 4))
        else:
            raise H5Error("a dataset whose chunks are in an extensible array (written with the newest HDF5 format) is not supported in Sagebrush")
        self._chunks = out
        return out

    def _tree1(self, addr, chunk, out, level):
        f = self.f
        nd = len(chunk)
        ks = 8 + 8 * (nd + 1)
        h = f.read(addr, 8 + 2 * f.so)
        if h[:4] != b"TREE" or h[4] != 1 or level is not None and h[5] != level:
            raise _corrupt("no chunk index at address %d" % addr)
        self.nodes.append(addr)
        n = _uint(h, 6, 2)
        d = f.read(addr + 8 + 2 * f.so, n * (ks + f.so))
        for i in range(n):
            p = i * (ks + f.so)
            child = _uint(d, p + ks, f.so)
            if h[5]:
                self._tree1(child, chunk, out, h[5] - 1)
            else:
                at = struct.unpack_from("<%dQ" % nd, d, p + 8)
                out[tuple(a // c for a, c in zip(at, chunk))] = (child, _uint(d, p, 4), _uint(d, p + 4, 4))

    def _save_chunks(self):
        """the index of the chunks, as a version 1 B-tree, and the layout message that names it"""
        f = self.f
        chunk = self.layout()[1]["chunk"]
        es = self.type.size
        nd, cap = len(chunk), 2 * f.chunk_k
        size = 8 + 2 * f.so + cap * f.so + (cap + 1) * (16 + 8 * nd)
        old, self.nodes = self.nodes, []

        def key(at, n, mask, last):
            return struct.pack("<II%dQ" % (nd + 1), n, mask, *([a * c for a, c in zip(at, chunk)] + [last]))
        items = sorted(self._chunks.items())
        root = f.undef
        if items:
            level = [(key(at, r[1], r[2], 0), r[0]) for at, r in items]
            end = key([a + 1 for a in items[-1][0]], 0, 0, es)
            lev = 0
            un = f.undef.to_bytes(f.so, "little")
            while True:
                parts = [level[i:i + cap] for i in range(0, len(level), cap)]
                at = [old.pop() if old else f.alloc(size) for _ in parts]
                self.nodes += at
                for i, part in enumerate(parts):
                    b = b"TREE" + struct.pack("<BBH", 1, lev, len(part))
                    b += at[i - 1].to_bytes(f.so, "little") if i else un
                    b += at[i + 1].to_bytes(f.so, "little") if i + 1 < len(parts) else un
                    b += b"".join([k + a.to_bytes(f.so, "little") for k, a in part])
                    b += parts[i + 1][0][0] if i + 1 < len(parts) else end
                    f.write(at[i], b + b"\0" * (size - len(b)))
                level = [(p[0][0], a) for p, a in zip(parts, at)]
                lev += 1
                if len(level) == 1:
                    root = level[0][1]
                    break
        self.put(M_LAYOUT, encode_layout(CHUNKED, f, chunk=chunk, addr=root, elem=es))
        self.save()

    # -- a dataset's elements: arrays of the elements as stored, of the dtype carrier() gives

    def _start(self):
        t = self.type
        dt, k = carrier(t)
        v = self.fill()
        if v is not None and v != "default" and len(v) == t.size and any(v):
            v = np.frombuffer(v, dtype=dt)
            v = v[0] if k == 1 else v
        else:
            v = 0
        return t, dt, k, v

    def _blank(self, shape, dt, k, v):
        a = np.zeros(tuple(shape) + ((k,) if k > 1 else ()), dtype=dt)
        if not (type(v) is int):
            a[...] = v
        return a

    def read_box(self, lo, hi):
        """the elements from lo up to hi (not included), of a dataset's shape()"""
        f = self.f
        t, dt, k, v = self._start()
        full = self.space.shape()
        shape = tuple(h - s for s, h in zip(lo, hi))
        more = (k,) if k > 1 else ()
        if _prod(shape) == 0:
            return np.zeros(shape + more, dtype=dt)
        cls, lay = self.layout()
        if cls == VIRTUAL:
            raise H5Error("virtual datasets are not supported in Sagebrush")
        if self.find(M_EXTERNAL) is not None:
            raise H5Error("datasets with their data in external files are not supported in Sagebrush")
        if cls != CHUNKED:
            row = _prod(full[1:]) * t.size
            n = shape[0] * row
            if cls == COMPACT:
                b = lay["data"][lo[0] * row:lo[0] * row + n]
            elif lay["addr"] == f.undef:
                return self._blank(shape, dt, k, v)
            else:
                b = f.read(lay["addr"] + lo[0] * row, n)
            if len(b) != n:
                raise _corrupt("a dataset's data is cut short")
            a = np.frombuffer(b, dtype=dt).reshape((shape[0],) + tuple(full[1:]) + more)
            if shape[1:] != tuple(full[1:]):
                a = a[(slice(None),) + tuple(slice(s, h) for s, h in zip(lo[1:], hi[1:]))]
            return a
        chunk = lay["chunk"]
        out = self._blank(shape, dt, k, v)
        have = self.chunks()
        filters = self.filters
        for at in self._cover(lo, hi, chunk, have):
            c = self._chunk(at, have[at], chunk, full, filters, t.size, dt, more, lay["edges"])
            src, dst = _overlap(at, chunk, lo, hi)
            out[dst] = c[src]
        return out

    def _cover(self, lo, hi, chunk, have=None):
        """the chunks that meet the box (of those stored, when given)"""
        rng = [(s // c, (h - 1) // c + 1) for s, h, c in zip(lo, hi, chunk)]
        if have is not None and len(have) < _prod([b - a for a, b in rng]):
            return [at for at in have if all(a <= x < b for x, (a, b) in zip(at, rng))]
        out = [()]
        for a, b in rng:
            out = [t + (i,) for t in out for i in range(a, b)]
        return out if have is None else [at for at in out if at in have]

    def _chunk(self, at, rec, chunk, full, filters, es, dt, more, edges):
        b = self.f.read(rec[0], rec[1])
        if edges and any((a + 1) * c > n for a, c, n in zip(at, chunk, full)):
            filters = []
        return np.frombuffer(decode_chunk(b, _prod(chunk) * es, filters, rec[2]), dtype=dt).reshape(tuple(chunk) + more)

    def allocate(self):
        """a place in the file for all of the data that have none, filled with the fill value"""
        f = self.f
        t, dt, k, v = self._start()
        full = self.space.shape()
        cls, lay = self.layout()
        if self.space.count() == 0:
            return
        if cls == CONTIGUOUS and lay["addr"] == f.undef:
            size = _prod(full) * t.size
            addr = f.alloc(size)
            f.fill(addr, size, None if type(v) is int else self._blank((1,), dt, k, v).tobytes())
            self.put(M_LAYOUT, encode_layout(CONTIGUOUS, f, addr=addr, size=size))
            self.save()
        elif cls == CHUNKED:
            have = self.chunks()
            b = None
            for at in self._cover((0,) * len(full), full, lay["chunk"]):
                if at not in have:
                    b = b or encode_chunk(self._blank(lay["chunk"], dt, k, v).tobytes(), self.filters)
                    have[at] = (f.alloc(len(b)), len(b), 0)
                    f.write(have[at][0], b)
            if b is not None:
                self._save_chunks()

    def write_box(self, lo, a, pick=None):
        """write the array of elements a from lo on; pick, of a's sizes, says which of them are new: the others are
        what the dataset has there, and a chunk with nothing new isn't stored for them"""
        f = self.f
        f.want_write()
        t, dt, k, v = self._start()
        more = (k,) if k > 1 else ()
        full = self.space.shape()
        shape = a.shape[:len(full)]
        hi = tuple(s + n for s, n in zip(lo, shape))
        if _prod(shape) == 0:
            return
        cls, lay = self.layout()
        if cls == VIRTUAL or self.find(M_EXTERNAL) is not None:
            raise H5Error("writing a virtual dataset, or one with its data in external files, is not supported in Sagebrush")
        if cls != CHUNKED:
            row = _prod(full[1:]) * t.size
            if shape[1:] != tuple(full[1:]):
                rows = np.array(self.read_box((lo[0],) + (0,) * (len(full) - 1), (hi[0],) + tuple(full[1:])))
                rows[(slice(None),) + tuple(slice(s, h) for s, h in zip(lo[1:], hi[1:]))] = a
                a = rows
            b = np.array(a, dtype=dt, order="C").tobytes()
            if cls == COMPACT:
                d = lay["data"] or self._blank(full, dt, k, v).tobytes()
                self.put(M_LAYOUT, encode_layout(COMPACT, f, data=d[:lo[0] * row] + b + d[lo[0] * row + len(b):]))
                self.save()
                return
            addr = lay["addr"]
            size = _prod(full) * t.size
            if addr == f.undef and len(b) == size:
                addr = f.alloc(size)
                f.write(addr, b)
                self.put(M_LAYOUT, encode_layout(CONTIGUOUS, f, addr=addr, size=size))
                self.save()
                return
            if addr == f.undef:
                self.allocate()
                addr = self.layout()[1]["addr"]
            f.write(addr + lo[0] * row, b)
            return
        chunk = lay["chunk"]
        have = self.chunks()
        if not have and self.alloc_time() == 2:
            self.allocate()
            lay = self.layout()[1]
        filters = self.filters
        moved = lay["index"] != 0
        for at in self._cover(lo, hi, chunk):
            dst, src = _overlap(at, chunk, lo, hi)
            if pick is not None and not pick[src].any():
                continue
            old = have.get(at)
            whole = all(s.start == 0 and (s.stop == c or p * c + s.stop == n) for s, c, p, n in zip(dst, chunk, at, full))
            if old is not None and not whole:
                c = np.array(self._chunk(at, old, chunk, full, filters, t.size, dt, more, lay["edges"]))
            else:
                c = self._blank(chunk, dt, k, v)
            c[dst] = a[src]
            b = encode_chunk(c.tobytes(), filters)
            if old is not None and len(b) <= old[1]:
                rec = (old[0], len(b), 0)
            else:
                rec = (f.alloc(len(b)), len(b), 0)
            f.write(rec[0], b)
            if rec != old:
                have[at] = rec
                moved = True
        if moved:
            if lay["edges"]:
                self._whole_edges(have, chunk, full, filters, t.size, dt, more)
            self._save_chunks()

    def _whole_edges(self, have, chunk, full, filters, es, dt, more):
        """store with their filters the chunks at the edge that the newest format leaves without"""
        for at, rec in list(have.items()):
            if any((a + 1) * c > n for a, c, n in zip(at, chunk, full)) and rec[1] == _prod(chunk) * es and filters:
                b = encode_chunk(self.f.read(rec[0], rec[1]), filters)
                have[at] = (self.f.alloc(len(b)), len(b), 0)
                self.f.write(have[at][0], b)

    def set_extent(self, dims):
        """another size, up to the largest one"""
        f = self.f
        f.want_write()
        sp = self.space
        dims = tuple(dims)
        if sp.dims is None or len(dims) != len(sp.dims) or not dims:
            raise H5Error("the new size must have as many dimensions as the dataset")
        cls, lay = self.layout()
        if cls != CHUNKED:
            raise H5Error("only a dataset stored in chunks can change its size")
        if any(m is not None and d > m for d, m in zip(dims, sp.maxdims)):
            raise H5Error("the new size is beyond the dataset's largest size")
        if dims == sp.dims:
            return
        have = self.chunks()
        if lay["index"] or any(d < o for d, o in zip(dims, sp.dims)):
            t, dt, k, v = self._start()
            more = (k,) if k > 1 else ()
            chunk, filters = lay["chunk"], self.filters
            if lay["edges"]:
                self._whole_edges(have, chunk, sp.dims, filters, t.size, dt, more)
            for at in list(have):
                if any(p * c >= d for p, c, d in zip(at, chunk, dims)):
                    del have[at]
                elif any(p * c + c > d and d < o for p, c, d, o in zip(at, chunk, dims, sp.dims)):
                    # (what is cut off reads as the fill value when the dataset grows again)
                    c = self._blank(chunk, dt, k, v)
                    keep = tuple(slice(0, min(c0, d - p * c0)) for p, c0, d in zip(at, chunk, dims))
                    c[keep] = self._chunk(at, have[at], chunk, sp.dims, filters, t.size, dt, more, False)[keep]
                    b = encode_chunk(c.tobytes(), filters)
                    rec = (have[at][0] if len(b) <= have[at][1] else f.alloc(len(b)), len(b), 0)
                    f.write(rec[0], b)
                    have[at] = rec
            self.put(M_SPACE, encode_space(Space(dims, sp.maxdims), f.sl))
            self._save_chunks()
        else:
            self.put(M_SPACE, encode_space(Space(dims, sp.maxdims), f.sl))
            self.save()
        if self.alloc_time() == 1:
            self.allocate()

    def storage_size(self):
        cls, lay = self.layout()
        if cls == COMPACT:
            return len(lay["data"])
        if cls == CONTIGUOUS:
            return 0 if lay["addr"] == self.f.undef else lay["size"]
        return sum(r[1] for r in self.chunks().values()) if cls == CHUNKED else 0


def _overlap(at, chunk, lo, hi):
    """where a chunk and a box meet: slices of the chunk, slices of the box"""
    a, b = [], []
    for p, c, s, h in zip(at, chunk, lo, hi):
        o = p * c
        x, y = max(o, s), min(o + c, h)
        a.append(slice(x - o, y - o))
        b.append(slice(x - s, y - s))
    return tuple(a), tuple(b)


def carrier(t):
    """(dtype, how many of them make an element): bytes as they are, never through a conversion that could change them"""
    if t.cls == FLOAT and t.size == 8 and t.order == "<":
        return np.dtype("<f8"), 1
    n = t.size
    return (np.dtype("<u4"), n // 4) if n % 4 == 0 else (np.dtype("<u2"), n // 2) if n % 2 == 0 else (np.dtype("u1"), n)


def encode_layout(cls, f, data=b"", addr=None, size=0, chunk=(), elem=0):
    if cls == COMPACT:
        if len(data) > 65000:
            raise H5Error("a compact dataset can hold at most 64 KB")
        return struct.pack("<BBH", 3, 0, len(data)) + data
    addr = f.undef if addr is None else addr
    if cls == CONTIGUOUS:
        return b"\x03\x01" + addr.to_bytes(f.so, "little") + size.to_bytes(f.sl, "little")
    return struct.pack("<BBB", 3, 2, len(chunk) + 1) + addr.to_bytes(f.so, "little") + struct.pack("<%dI" % (len(chunk) + 1), *(tuple(chunk) + (elem,)))


class Heap:
    """a fractal heap: the links or attributes of an object that has many"""

    def __init__(self, f, addr):
        self.f = f
        so, sl = f.so, f.sl
        d = f.read(addr, 26 + 3 * so + 12 * sl)
        if d[:4] != b"FRHP":
            raise _corrupt("no heap at address %d" % addr)
        if _uint(d, 7, 2):
            raise H5Error("a compressed heap of links or attributes is not supported in Sagebrush")
        self.checked = bool(d[9] & 2)
        big = _uint(d, 10, 4)
        p = 14 + sl + so + sl + so + 8 * sl
        self.width = _uint(d, p, 2)
        self.start = _uint(d, p + 2, sl)
        self.direct = _uint(d, p + 2 + sl, sl)
        bits = _uint(d, p + 2 + 2 * sl, 2)
        p += 6 + 2 * sl
        self.root = _uint(d, p, so)
        self.rows = _uint(d, p + so, 2)
        self.ow = (bits + 7) // 8
        self.lw = min(_enc_size(self.direct), _enc_size(big))

    def get(self, hid):
        """the object with this heap identifier"""
        kind = hid[0] >> 4 & 3
        if kind == 2:
            if len(hid) > 17:
                return bytes(hid[2:2 + ((hid[0] & 15) << 8 | hid[1]) + 1])
            return bytes(hid[1:2 + (hid[0] & 15)])
        if kind:
            raise H5Error("an attribute of more than 64 KB is not supported in Sagebrush")
        off, n = _uint(hid, 1, self.ow), _uint(hid, 1 + self.ow, self.lw)
        addr, rows, base = self.root, self.rows, 0
        while rows:
            # (an indirect block: width blocks a row; the sizes of the first two rows are start, then they double)
            r, rel, size = 0, off - base, self.start
            first = 0
            while rel >= first + self.width * size:
                first += self.width * size
                r += 1
                if r > 1:
                    size *= 2
            if r >= rows:
                raise _corrupt("a heap identifier outside its heap")
            col = (rel - first) // size
            f = self.f
            slot = 5 + f.so + self.ow + (r * self.width + col) * f.so
            addr = _uint(f.read(addr + slot, f.so), 0, f.so)
            base += first + col * size
            if size <= self.direct:
                break
            rows = (size // (self.start * self.width)).bit_length()
        return self.f.read(addr + off - base, n)


# ------------------------------------------------------------------ files


class _Reading:
    """a file open for reading by its descriptor, which tells it from every other one (open(path, "rb") has none here)"""

    def __init__(self, path):
        self.fd = os.open(path, os.O_RDONLY)
        self.pos = 0
        self.near, self.nearby = 0, b""     # (what was read last around a small read, and where it begins)

    def fileno(self):
        return self.fd

    def seek(self, pos, whence=0):
        self.pos = pos if whence == 0 else os.fstat(self.fd).st_size + pos

    def tell(self):
        return self.pos

    def _get(self, n):
        os.lseek(self.fd, self.pos, 0)
        out = []
        while n > 0:
            b = os.read(self.fd, min(n, 1 << 26))
            if not b:
                break
            out.append(b)
            n -= len(b)
        return out[0] if len(out) == 1 else b"".join(out)

    def read(self, n):
        k = self.pos - self.near
        if n > 4096:
            b = self._get(n)
        else:
            if not 0 <= k <= len(self.nearby) - n:
                self.near, self.nearby = self.pos, self._get(65536)
                k = 0
            b = self.nearby[k:k + n]
        self.pos += len(b)
        return b

    def close(self):
        os.close(self.fd)


class File:
    """an HDF5 file, open for reading or (write) changes, which go to the file at once"""

    def __init__(self, path, write=False, create=False):
        self.path = path
        self.write_ok = write or create
        self.objects = {}
        self.heaps = {}
        self.users = 0          # (the identifiers and running functions that have it open)
        self.using = {}         # (the same for its objects, by address)
        self.fh = None
        self.length = 0
        try:
            self.fh = open(path, "w+b" if create else "r+b") if self.write_ok else _Reading(path)
        except OSError as e:
            raise H5Error("%s: %s" % (path, e.strerror or "it can't be opened"))
        try:
            if create:
                self._create()
            else:
                self._open()
        except BaseException:
            self.close()
            raise

    def close(self):
        if self.fh is not None:
            self.fh.close()
            self.fh = None

    def flush(self):
        self.sync()
        self.fh.flush()

    def _create(self):
        self.base, self.so, self.sl, self.ver = 0, 8, 8, 2
        self.undef = UNDEF
        self.chunk_k = 32
        self.locked = None
        self.eof = self.synced = 48
        self.sbx = UNDEF
        self.root_addr = self.new_object(group_messages()).addr
        self.sync(True)

    def _open(self):
        fh = self.fh
        fh.seek(0, 2)
        self.length = end = fh.tell()
        self.base = 0
        at = 0
        while True:
            fh.seek(at)
            if fh.read(8) == SIGNATURE:
                break
            at = at * 2 if at else 512
            if at >= end:
                raise H5Error("%s is not an HDF5 file" % self.path)
        # (what comes before the signature is a block of the person's own)
        self.sb = at
        fh.seek(at)
        d = fh.read(144)
        self.ver = ver = d[8]
        self.locked = None
        self.chunk_k = 32
        if ver < 2:
            self.so, self.sl = d[13], d[14]
            p = 24
            if ver == 1:
                self.chunk_k = _uint(d, 24, 2)
                p = 28
            self._widths()
            a = [_uint(d, p + i * self.so, self.so) for i in range(4)]
            # (the end of the file is an offset in the file; every other address counts from the base)
            self.base, self.eof, driver = a[0], a[2] - a[0], a[3]
            self.sbx = self.undef
            self.eof_at = at + p + 2 * self.so
            self.entry_at = at + p + 4 * self.so
            self.root_addr = _uint(d, p + 5 * self.so, self.so)
            if driver != self.undef:
                raise H5Error("HDF5 files of several parts (the family, multi and split drivers) are not supported in Sagebrush")
        elif ver in (2, 3):
            self.so, self.sl = d[9], d[10]
            self._widths()
            n = 12 + 4 * self.so
            if checksum(d[:n]) != _uint(d, n, 4):
                raise _corrupt("the superblock's checksum")
            self.base, self.sbx, self.eof, self.root_addr = (_uint(d, 12 + i * self.so, self.so) for i in range(4))
            self.eof -= self.base
            if d[11] & 1:
                self.locked = "the file is marked as open for writing by another program"
        else:
            raise H5Error("HDF5 files with a superblock of version %d are not supported in Sagebrush" % ver)
        self.synced = self.eof
        if self.base + self.eof > self.length and not self.locked:
            self.locked = "it is cut short"
        if self.sbx != self.undef:
            x = self.object(self.sbx)
            k = x.find(M_BTREEK)
            if k is not None:
                self.chunk_k = _uint(k, 1, 2)
            if x.find(M_DRIVER) is not None:
                raise H5Error("HDF5 files of several parts (the family, multi and split drivers) are not supported in Sagebrush")
            s = x.find(M_FSINFO)
            if s is not None and (s[0] != 1 or s[1] == 1 or s[2]):
                self.locked = "the file keeps a list of its free space, which Sagebrush can't update"

    def _widths(self):
        if self.so not in (2, 4, 8) or self.sl not in (2, 4, 8):
            raise _corrupt("addresses of %d bytes" % self.so)
        self.undef = (1 << 8 * self.so) - 1

    # -- bytes

    def read(self, addr, n):
        if addr >= self.undef:
            raise _corrupt("an address outside the file")
        if self.base + addr + n > self.length:
            self.length = self.size()
            if self.base + addr + n > self.length:
                raise _corrupt("the file is cut short")
        self.fh.seek(self.base + addr)
        b = self.fh.read(n)
        if len(b) != n:
            raise _corrupt("the file is cut short")
        return b

    def write(self, addr, b):
        if addr > self.eof:
            raise _corrupt("an address outside the file")
        self.fh.seek(self.base + addr)
        self.fh.write(b)

    def fill(self, addr, n, element):
        """n bytes of a repeated element at addr, None for zeros"""
        if element is None:
            if self.base + addr >= self.size():
                # (a file reads as zeros where it was made longer)
                return
            element = b"\0"
        b = element * (min(n, 1 << 24) // len(element) + 1)
        b = b[:len(b) - len(b) % len(element)]
        while n > 0:
            self.write(addr, b if n >= len(b) else b[:n])
            addr += len(b)
            n -= len(b)

    def size(self):
        self.fh.seek(0, 2)
        return self.fh.tell()

    def want_write(self):
        if not self.write_ok:
            raise H5Error("the file is open for reading only")
        if self.locked:
            raise H5Error("the file can't be changed: " + self.locked)

    def alloc(self, n):
        a = self.eof + -self.eof % 8
        self.eof = a + n
        return a

    def sync(self, force=False):
        """the superblock's end of the file, after changes"""
        if self.eof == self.synced and not force or not self.write_ok:
            return
        if self.base + self.eof > self.size():
            self.fh.seek(self.base + self.eof - 1)
            self.fh.write(b"\0")
        if self.ver < 2:
            self.fh.seek(self.eof_at)
            self.fh.write((self.base + self.eof).to_bytes(self.so, "little"))
        else:
            b = SIGNATURE + bytes([self.ver, self.so, self.sl, 0])
            b += b"".join([x.to_bytes(self.so, "little") for x in (self.base, self.sbx, self.base + self.eof, self.root_addr)])
            self.fh.seek(getattr(self, "sb", 0))
            self.fh.write(b + struct.pack("<I", checksum(b)))
        self.synced = self.eof

    def verify(self, b):
        if checksum(b[:-4]) != _uint(b, len(b) - 4, 4):
            raise _corrupt("a checksum of its metadata")

    # -- objects

    def object(self, addr):
        o = self.objects.get(addr)
        if o is None:
            o = self.objects[addr] = Object(self, addr).load()
        return o

    @property
    def root(self):
        return self.object(self.root_addr)

    def new_object(self, msgs, room=0):
        """an object with these messages, not linked yet; room for more in its header"""
        o = Object(self, 0)
        o.ver, o.flags = 2, 2
        o.msgs = [[t, mf, b, 0] for t, mf, b in msgs]
        need = sum(4 + len(m[2]) for m in o.msgs)
        o.size0 = max(need + 64, 192, need + room)
        o.prefix = b"OHDR\x02\x02" + struct.pack("<I", o.size0)
        o.addr = self.alloc(len(o.prefix) + o.size0 + 4)
        o.save()
        self.objects[o.addr] = o
        return o

    def count_type(self, t, delta):
        """a dataset or attribute more or fewer that has the datatype, when that is a named one"""
        if t.addr is not None:
            self.object(t.addr).count_link(delta)

    def free(self, o):
        """an object that nothing leads to goes, and with it its links to others.  Its header is marked, so that a
        reference left somewhere finds nothing"""
        kind = o.kind
        if kind == "datatype":
            return
        try:
            for k in o.links().values() if kind == "group" else ():
                if k.kind == "hard":
                    self.object(k.target).count_link(-1)
            if kind == "dataset":
                self.count_type(o.type, -1)
            for a in o.attrs():
                self.count_type(a.type, -1)
        except H5Error:
            # (a part that can't be read: what it leads to keeps its count)
            pass
        self.write(o.addr, b"\0\0\0\0")
        self.objects.pop(o.addr, None)

    def shared_ref(self, addr):
        """the message that stands for a named datatype"""
        return b"\x03\x02" + addr.to_bytes(self.so, "little")

    def shared_addr(self, d):
        ver, kind = d[0], d[1]
        if ver == 3 and kind == 1:
            raise H5Error("shared message heaps are not supported in Sagebrush")
        return _uint(d, 8 if ver == 1 else 2, self.so)

    def shared(self, m):
        return self.object(self.shared_addr(m[2])).find(m[0])

    def named_type(self, d):
        a = self.shared_addr(d)
        t = decode_type(self.object(a).find(M_TYPE) or b"")[0]
        t.addr, t.locked = a, True
        return t

    # -- old groups

    def symbols(self, tree, heap):
        """the links of a symbol table"""
        so, sl = self.so, self.sl
        h = self.read(heap, 8 + 2 * sl + so)
        if h[:4] != b"HEAP":
            raise _corrupt("no names at address %d" % heap)
        names = self.read(_uint(h, 8 + 2 * sl, so), _uint(h, 8, sl))

        def text(p):
            return names[p:names.find(b"\0", p)].decode("utf-8", "surrogateescape")
        out = []

        def node(addr, level):
            d = self.read(addr, 8 + 2 * so)
            if d[:4] != b"TREE" or d[4] != 0 or level is not None and d[5] != level:
                raise _corrupt("no group at address %d" % addr)
            n = _uint(d, 6, 2)
            kids = self.read(addr + 8 + 2 * so, n * (sl + so))
            for i in range(n):
                a = _uint(kids, i * (sl + so) + sl, so)
                if d[5]:
                    node(a, d[5] - 1)
                    continue
                s = self.read(a, 8)
                if s[:4] != b"SNOD":
                    raise _corrupt("no names of a group at address %d" % a)
                m = _uint(s, 6, 2)
                es = 2 * so + 24
                body = self.read(a + 8, m * es)
                for j in range(m):
                    q = j * es
                    name = text(_uint(body, q, so))
                    if _uint(body, q + 2 * so, 4) == 2:
                        out.append(Link(name, "soft", text(_uint(body, q + 2 * so + 8, 4))))
                    else:
                        out.append(Link(name, "hard", _uint(body, q + so, so), entry=a + 8 + q))
        node(tree, None)
        return out

    def forget_symbols(self, o):
        """a group that had a symbol table has links now: the copies of the table's address in the file go"""
        at = []
        if o.addr == self.root_addr and self.ver < 2:
            at.append(self.entry_at - self.base)
        for x in self.objects.values():
            for k in (x._links or {}).values():
                if k.entry is not None and k.target == o.addr:
                    at.append(k.entry)
        for a in at:
            self.write(a + 2 * self.so, b"\0" * 24)

    # -- version 2 B-trees and fixed arrays

    def btree2(self, addr):
        """the records, in order"""
        so = self.so
        d = self.read(addr, 22 + so + self.sl)
        if d[:4] != b"BTHD":
            raise _corrupt("no B-tree at address %d" % addr)
        node, rs, depth = _uint(d, 6, 4), _uint(d, 10, 2), _uint(d, 12, 2)
        root, n = _uint(d, 16, so), _uint(d, 16 + so, 2)
        most = [(node - 10) // rs]
        cum = [most[0]]
        nw = _enc_size(most[0])
        ptr = [0]
        for i in range(1, depth + 1):
            ptr.append(so + nw + (_enc_size(cum[i - 1]) if i > 1 else 0))
            most.append((node - 10 - ptr[i]) // (rs + ptr[i]))
            cum.append((most[i] + 1) * cum[i - 1] + most[i])
        out = []

        def walk(a, n, level):
            size = 6 + n * rs + ((n + 1) * ptr[level] if level else 0)
            b = self.read(a, size)
            if b[:4] != (b"BTIN" if level else b"BTLF"):
                raise _corrupt("no B-tree node at address %d" % a)
            recs = [b[6 + i * rs:6 + (i + 1) * rs] for i in range(n)]
            if not level:
                out.extend(recs)
                return
            for i in range(n + 1):
                p = 6 + n * rs + i * ptr[level]
                walk(_uint(b, p, so), _uint(b, p + so, nw), level - 1)
                if i < n:
                    out.append(recs[i])
        if root != self.undef and n:
            walk(root, n, depth)
        return out

    def fixed_array(self, addr, n, size):
        so = self.so
        d = self.read(addr, 8 + self.sl + so)
        if d[:4] != b"FAHD":
            raise _corrupt("no array of chunks at address %d" % addr)
        filtered, es, page = d[5], d[6], 1 << d[7]
        block = _uint(d, 8 + self.sl, so)
        if block == self.undef:
            return []
        p = block + 6 + so
        rows = []
        if n > page:
            pages = -(-n // page)
            there = self.read(p, (pages + 7) // 8)
            p += len(there) + 4
            for i in range(pages):
                k = min(page, n - i * page)
                if there[i // 8] >> (7 - i % 8) & 1:
                    rows.append(self.read(p, k * es))
                else:
                    rows.append(b"\xff" * (k * es))
                p += k * es + 4
        else:
            rows.append(self.read(p, n * es))
        d = b"".join(rows)
        if not filtered:
            return [(_uint(d, i * es, so), size, 0) for i in range(n)]
        w = es - so - 4
        return [(_uint(d, i * es, so), _uint(d, i * es + so, w), _uint(d, i * es + so + w, 4)) for i in range(n)]

    # -- variable-length data

    def heap_object(self, addr, idx):
        c = self.heaps.get(addr)
        if c is None:
            h = self.read(addr, 8 + self.sl)
            if h[:4] != b"GCOL":
                raise _corrupt("no variable-length data at address %d" % addr)
            d = self.read(addr, _uint(h, 8, self.sl))
            c = {}
            p = 8 + self.sl
            while p + 8 + self.sl <= len(d):
                i, n = _uint(d, p, 2), _uint(d, p + 8, self.sl)
                if i == 0:
                    break
                p += 8 + self.sl
                c[i] = bytes(d[p:p + n])
                p += n + -n % 8
            self.heaps[addr] = c
        if idx not in c:
            raise _corrupt("variable-length data that isn't there")
        return c[idx]

    def vlen_get(self, raw, es=1):
        """the bytes a variable-length element's reference stands for"""
        n = _uint(raw, 0, 4) * es
        if n == 0:
            return b""
        return self.heap_object(_uint(raw, 4, self.so), _uint(raw, 4 + self.so, 4))[:n]

    def vlen_put(self, items, es=1):
        """store the byte strings; the elements that refer to them, one after the other"""
        self.want_write()
        sl = self.sl
        out = []
        i = 0
        while i < len(items):
            body, idx, n0 = [], 0, 8 + sl
            size = n0
            refs = []
            while i < len(items) and idx < 65000 and size < 1 << 24:
                b = items[i]
                i += 1
                if not b:
                    refs.append(None)
                    continue
                idx += 1
                body.append(struct.pack("<HH4x", idx, 1) + len(b).to_bytes(sl, "little") + _pad8(b))
                size += len(body[-1])
                refs.append((len(b) // es, idx))
            addr = 0
            if idx:
                total = max(4096, size + 8 + sl)
                total += -total % 8
                d = b"GCOL\x01\0\0\0" + total.to_bytes(sl, "little") + b"".join(body)
                d += struct.pack("<HH4x", 0, 0) + (total - size).to_bytes(sl, "little")
                addr = self.alloc(total)
                self.write(addr, d + b"\0" * (total - len(d)))
            for r in refs:
                out.append(b"\0" * (8 + self.so) if r is None else struct.pack("<I", r[0]) + addr.to_bytes(self.so, "little") + struct.pack("<I", r[1]))
        return b"".join(out)

    # -- paths

    def lookup(self, start, path, follow=True, seen=0):
        """(the group, the link) path names from the object start, following soft links on the way; (None, None) for
        the start or the root itself; None where a part isn't there"""
        parts = components(path)
        o = self.root if path.startswith("/") else start
        group = link = None
        for i, p in enumerate(parts):
            if o is None or o.kind != "group":
                return None
            k = o.links().get(p)
            if k is None:
                return None
            group, link = o, k
            if i + 1 < len(parts) or follow:
                o = self.follow(group, k, seen)
            if o is None and i + 1 < len(parts):
                return None
        return group, link

    def follow(self, group, k, seen=0):
        """the object a link leads to, or None"""
        if k.kind == "hard":
            return self.object(k.target)
        if k.kind == "soft":
            if seen > 40:
                raise H5Error("soft links that lead to each other")
            return self.resolve(group, k.target, seen + 1)
        raise H5Error("the link %s leads to another file, which Sagebrush doesn't follow" % k.name)

    def resolve(self, start, path, seen=0):
        """the object at path, or None"""
        r = self.lookup(start, path, False, seen)
        if r is None:
            return None
        group, k = r
        if k is None:
            return self.root if path.startswith("/") else start
        return self.follow(group, k, seen)


def components(path):
    """the names in a path: "." is where one is, and ".." a name like another"""
    return [p for p in path.split("/") if p and p != "."]


def names_itself(path):
    """whether a path ends with ".", which no link is"""
    return path.rstrip("/").split("/")[-1] == "."


def new_name(path):
    """the names in the path of something new"""
    parts = components(path)
    if not parts:
        raise H5Error("the new object needs a name")
    if names_itself(path):
        raise H5Error("the name '%s' already exists: a last '.' is the group itself" % path)
    return parts


def group_messages(tracked=False):
    info = bytes([0, 1]) + b"\0" * 8 if tracked else b"\0\0"
    return [(M_LINKINFO, 0, info + b"\xff" * 16), (M_GROUPINFO, 0, b"\0\0")]


def dataset_messages(f, t, space, layout=CONTIGUOUS, chunk=(), filters=(), fill="default", alloc=None, when=2):
    """the messages of a new dataset; its data isn't stored before it is written"""
    if alloc is None:
        alloc = {COMPACT: 1, CONTIGUOUS: 2, CHUNKED: 3}[layout]
    fl = alloc | when << 2
    if fill is None:
        fv = bytes([3, fl | 0x10])
    elif fill == "default":
        fv = bytes([3, fl])
    else:
        fv = bytes([3, fl | 0x20]) + struct.pack("<I", len(fill)) + fill
    tm = (M_TYPE, 2, f.shared_ref(t.addr)) if t.addr is not None else (M_TYPE, 1, encode_type(t))
    lm = {"cls": layout, "f": f}
    if layout == CHUNKED:
        lm.update(chunk=chunk, elem=t.size)
    elif layout == CONTIGUOUS:
        lm.update(size=space.count() * t.size)
    else:
        lm.update(data=(fill if type(fill) is bytes else b"\0" * t.size) * space.count())
    out = [(M_SPACE, 0, encode_space(space, f.sl)), tm, (M_FILL, 1, fv), (M_LAYOUT, 0, encode_layout(**lm))]
    if filters:
        out.append((M_FILTERS, 1, encode_filters(filters)))
    return out


def is_hdf5(path):
    """whether the file has HDF5's signature where a superblock may be"""
    with open(path, "rb") as fh:
        fh.seek(0, 2)
        end = fh.tell()
        at = 0
        while at < end:
            fh.seek(at)
            if fh.read(8) == SIGNATURE:
                return True
            at = at * 2 if at else 512
    return False


# ------------------------------------------------------------------ open files


# (one File for a real file, whatever name it is opened by and however often, as in the HDF5 library)
_open = []
# (closes the identifiers that no variable holds any more, files_hdf5lib.py's sweep)
leftover = [None]


def _ident(st):
    return st.st_dev, st.st_ino


def _opened(path):
    """the open File that the path leads to, or None: a link leads to it too, a new file in the old one's place doesn't"""
    try:
        at = _ident(os.stat(path))
    except OSError:
        return None
    for f in _open:
        if _ident(os.fstat(f.fh.fileno())) == at:
            return f
    return None


def acquire(path, write=False, create=False):
    """the file, shared by everything of this session that has it open; release it when done.  As in the library, an open
    file can't be created anew, nor one open for reading only be opened for writing"""
    f = _opened(path)
    if f is not None and (create or write and not f.write_ok) and leftover[0] is not None:
        leftover[0]()
        f = _opened(path)
    if f is not None and create:
        raise H5Error("the file '%s' is open, so it can't be created anew: close its identifiers first" % path)
    if f is not None and write and not f.write_ok:
        raise H5Error("the file '%s' is already open for reading only, so it can't be opened for writing: close its identifiers first" % path)
    if f is None:
        nc = sys.modules.get("_matlab_fn.files_netcdf")
        mode = nc.open_mode(path) if nc is not None else None
        if mode == "write" or mode and (write or create):
            raise H5Error("the file '%s' is open as a netCDF file: close it with netcdf.close first" % path)
        f = File(path, write, create)
        _open.append(f)
    f.users += 1
    return f


def open_mode(path):
    """"read" or "write" for an open file, None for another"""
    f = _opened(path)
    return None if f is None else "write" if f.write_ok else "read"


def hold(f, o=None):
    """one more user of an open file, and of an object of it"""
    f.users += 1
    if o is not None:
        f.using[o.addr] = f.using.get(o.addr, 0) + 1


def settle():
    """every change is in the files"""
    for f in list(_open):
        if f.write_ok:
            f.flush()


def release(f, o=None):
    if o is not None:
        f.using[o.addr] -= 1
        if not f.using[o.addr]:
            del f.using[o.addr]
            if o.gone:
                f.free(o)
    f.users -= 1
    if f.write_ok:
        f.flush()
    if f.users <= 0:
        _open[:] = [x for x in _open if x is not f]
        f.close()
