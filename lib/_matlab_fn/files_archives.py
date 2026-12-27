"""zip, unzip, tar, untar, gzip and gunzip (lib/_matlab_fn/__init__.py: a file for each area, loaded at its first call).

The ZIP format is written and read from PKWARE's APPNOTE.TXT (section numbers below are its), the tar format from
FreeBSD's tar(5) manual page.  gzip and deflate are the gzip and zlib modules'.

What MathWorks' pages leave open is refused in words, or is one of these choices of ours:
- a pattern matches the names in one folder, hidden ones too, in sorted order; one that matches nothing is passed over
  as long as something else is found;
- a folder is stored as its files; only an empty one gets an entry of its own, so that nothing is lost;
- the archive being written is never one of its own files, and no file that was given is written over;
- entries that would land outside the output folder, and links, are refused before anything is extracted;
- a file is written beside its place and then put there, so a wrong password or a damaged archive replaces nothing.
"""

import os
import re
import struct
import time
import zlib

import _matlab as _m
from _matlab import Cell, Char, StrArr, _err, _istext, _text
from _matlab_fn import bi
from _matlab_fn._files import real

_CHUNK = 1 << 20
# (above these a size or offset, and a number of entries, go into ZIP64 fields: 4.5.3, 4.3.14)
_ZIP64_AT = [0xFFFFFFFF, 0xFFFF]
_URL = re.compile(r"[A-Za-z][A-Za-z0-9+.-]+://")


# ------------------------------------------------------------------ arguments

def _start(fn):
    if _m._latex[0]:
        raise _err("%s writes files, and code in a LaTeX document can't write files. It works in a .m file or a notebook." % fn)


def _one(fn, v, what):
    """a text argument"""
    if type(v) is Char and _m._dims(v)[0] > 1 or not (_istext(v) or type(v) is StrArr and len(v.a) == 1):
        raise _err("%s: the %s must be a character vector or a string scalar." % (fn, what))
    t = _text(v)
    if not t or "\0" in t:
        raise _err("%s: the %s must be nonempty text." % (fn, what))
    return t


def _path(fn, v, what):
    t = _one(fn, v, what)
    if _URL.match(t):
        raise _err("%s: Sagebrush does not download files: '%s' must be a file here." % (fn, t))
    return os.path.expanduser(t)


def _many(fn, v):
    """the file names: a character vector, a string array or a cell array of character vectors"""
    if type(v) is Cell:
        if not all(type(e) is Char for e in v.a):
            raise _err("%s: a cell array of file names must hold character vectors." % fn)
        items = v.a
    elif type(v) is StrArr:
        if None in v.a:
            raise _err("%s: a missing string is not a file name." % fn)
        items = [_m.Str(s) for s in v.a]
    else:
        items = [v]
    return [_path(fn, e, "file name") for e in items]


def _row(names):
    return Cell([Char(n) for n in names], (1, len(names)))


def _result(nargout, names):
    # (new .m files may be on the search path)
    _m._refresh_path()
    return _row(names) if nargout else _m.NOVAL


def _os_error(fn, e, path):
    return _err("%s: '%s': %s." % (fn, path, e.strerror or e))


def _spots(paths, read=False):
    """what tells the files of these names from others: each one's place, with links among its folders followed, and what
    the file system calls it (a name in other letters can be the same one).  read: the files are read, so for a link the
    file it leads to counts too; a file written there takes the link's own place"""
    out = _spots([real(p) for p in paths if os.path.islink(p)]) if read else set()
    for p in paths:
        folder, name = os.path.split(os.path.abspath(p))
        out.add(os.path.join(real(folder), name))
        try:
            st = os.lstat(p)
        except OSError:
            continue
        if st.st_ino:
            out.add((st.st_dev, st.st_ino))
    return out


def _keep(fn, given, new):
    """an error, before anything is written, if one of the new files would take the place of one of the given"""
    known = _spots(given, True)
    for p in new:
        if not known.isdisjoint(_spots([p])):
            raise _err("%s: '%s' is one of the files given, and would be written over. Nothing was written." % (fn, p))


# ------------------------------------------------------------------ the files to compress

def _collect(fn, names, root=None, skip=None):
    """[(path to open, name as given, how)] of the names' files, how being "file" (named, or matched by a pattern),
    "inside" (in a folder that was) or "empty" (an empty folder).  root is the parent of relative names, and skip the
    archive itself"""
    out = []
    own = os.path.basename(skip).lower() if skip else None
    itself = real(skip) if skip else None
    skip = _spots([skip]) if skip else set()

    def archive(path):
        return itself is not None and os.path.islink(path) and real(path) == itself or os.path.basename(path).lower() == own and not skip.isdisjoint(_spots([path]))

    def add(disk, given, how):
        if os.path.isdir(disk):
            inside = sorted(os.listdir(disk))
            if not inside:
                out.append((disk, given, "empty"))
            for n in inside:
                d = os.path.join(disk, n)
                if os.path.isdir(d) and os.path.islink(d):
                    raise _err("%s: '%s' is a link to a folder, inside a folder: this is not supported in Sagebrush." % (fn, d))
                if not archive(d):
                    add(d, os.path.join(given, n), "inside")
        elif os.path.isfile(disk):
            out.append((disk, given, how))
        else:
            raise _err("%s: '%s' is not a file or folder." % (fn, disk))

    for t in names:
        t = t.rstrip("/") or "/"
        folder, last = os.path.split(t)
        if "*" in folder or "**" in last:
            raise _err("%s: '%s': a * in the folder's part of a name, and **, are not supported in Sagebrush." % (fn, t))
        base = root if root is not None and not os.path.isabs(t) else ""
        if "*" in last:
            rx = re.compile(".*".join(re.escape(p) for p in last.split("*")), re.S)
            where = os.path.join(base, folder) or "."
            try:
                found = sorted(n for n in os.listdir(where) if rx.fullmatch(n))
            except OSError as e:
                raise _os_error(fn, e, where)
            for n in found:
                g = os.path.join(folder, n)
                if not archive(os.path.join(base, g)):
                    add(os.path.join(base, g), g, "file")
            continue
        disk = os.path.join(base, t)
        if root is None and not os.path.exists(disk):
            # (a file on the search path)
            disk = _m._data_file(t) or disk
        if archive(disk):
            raise _err("%s: '%s' is the archive itself." % (fn, t))
        add(disk, t, "file")
    if not out:
        raise _err("%s: no files were found." % fn)
    return out


def _entries(fn, files):
    """[(path, name in the archive)]: relative names stay, a file with a full path goes to the archive's root"""
    out, seen = [], {}
    for disk, given, how in files:
        if os.path.isabs(given):
            if how != "file":
                raise _err("%s: '%s' is in a folder given by its full path. How it would be stored isn't documented, so "
                           "this is not supported in Sagebrush: give the folder's name, and its parent as rootfolder." % (fn, given))
            name = os.path.basename(given)
        else:
            name = os.path.normpath(given)
        if name.split("/")[0] == "..":
            raise _err("%s: '%s' is outside the root folder, which is not supported in Sagebrush: give its full path, or "
                       "another rootfolder." % (fn, given))
        if name == ".":
            raise _err("%s: no files were found." % fn)
        if how == "empty":
            name += "/"
        at = os.path.abspath(disk)
        if name not in seen:
            seen[name] = at
            out.append((disk, name))
        elif seen[name] != at:
            raise _err("%s: '%s' and '%s' would have the same name in the archive, '%s'." % (fn, seen[name], at, name))
    return out


def _read_only(path):
    return os.path.exists(path) and not os.stat(path).st_mode & 0o222


def _write_beside(fn, path, write, mode=None, mtime=None):
    """write(file) into a new file, which then takes path's place"""
    if os.path.isdir(path):
        raise _err("%s: '%s' is a folder." % (fn, path))
    tmp = os.path.join(os.path.dirname(path), ".tmp-" + os.urandom(8).hex())
    try:
        with open(tmp, "w+b") as fh:
            r = write(fh)
        if mode is not None:
            os.chmod(tmp, mode)
        if mtime is not None:
            os.utime(tmp, (mtime, mtime))
        os.replace(tmp, path)
    except OSError as e:
        if e.errno is None:
            raise   # (gzip's BadGzipFile, for the caller)
        raise _os_error(fn, e, path)
    finally:
        if os.path.lexists(tmp):
            os.remove(tmp)
    return r


def _archive(fn, path, write):
    if _read_only(path):
        raise _err("%s: '%s' is read-only." % (fn, path))
    _write_beside(fn, path, write)


# ------------------------------------------------------------------ extracting

def _out_folder(fn, args):
    """the output folder given, or "" """
    return _path(fn, args[0], "output folder") if args else ""


def _make_folder(fn, d):
    if d:
        try:
            os.makedirs(d, exist_ok=True)
        except OSError as e:
            raise _os_error(fn, e, d)


def _inside(fn, name):
    """an entry's name without "." parts ("" for the folder itself); one that leads out of the folder is refused"""
    parts = [p for p in name.split("/") if p not in ("", ".")]
    if name.startswith("/") or ".." in parts or "\0" in name:
        raise _err("%s: the archive's entry '%s' would be written outside the output folder; nothing was extracted." % (fn, name))
    return "/".join(parts)


def _extract(fn, path, write, mode=None, mtime=None):
    """whether the file was written: a read-only file is kept, with a warning"""
    if _read_only(path):
        _m.warning_("%s: '%s' is read-only and was not replaced." % (fn, path))
        return False
    _make_folder(fn, os.path.dirname(path))
    _write_beside(fn, path, write, mode, mtime)
    return True


# ------------------------------------------------------------------ ZIP

class _ZipCrypto:
    """traditional PKWARE encryption (6.1)"""

    def __init__(self, password):
        self.keys = (305419896, 591751049, 878082192)
        self.run(password, None)

    def run(self, data, decrypt):
        """data encrypted (decrypt False) or decrypted (True); None only updates the keys with it"""
        a, b, c = self.keys
        crc = _crc_table()
        out = bytearray(data)
        i = 0
        for x in data:
            if decrypt is not None:
                t = c & 0xFFFF | 2
                y = x ^ (t * (t ^ 1) >> 8 & 255)
                out[i] = y
                i += 1
                if decrypt:
                    x = y
            a = crc[(a ^ x) & 255] ^ a >> 8
            b = ((b + (a & 255)) * 134775813 + 1) & 0xFFFFFFFF
            c = crc[(c ^ b >> 24) & 255] ^ c >> 8
        self.keys = (a, b, c)
        return bytes(out)


_table = []


def _crc_table():
    if not _table:
        for n in range(256):
            for _ in range(8):
                n = n >> 1 ^ (0xEDB88320 if n & 1 else 0)
            _table.append(n)
    return _table


def _dos_time(t):
    """(time, date) in MS-DOS format, local time, 1980 to 2107 (4.4.6)"""
    y, mo, d, h, mi, s = time.localtime(t)[:6]
    if y < 1980:
        y, mo, d, h, mi, s = 1980, 1, 1, 0, 0, 0
    elif y > 2107:
        y, mo, d, h, mi, s = 2107, 12, 31, 23, 59, 58
    return h << 11 | mi << 5 | min(s, 59) >> 1, y - 1980 << 9 | mo << 5 | d


def _from_dos(tm, date):
    y, mo, d = (date >> 9) + 1980, date >> 5 & 15, date & 31
    h, mi, s = tm >> 11, tm >> 5 & 63, (tm & 31) * 2
    if not (1 <= mo <= 12 and 1 <= d <= 31 and h < 24 and mi < 60 and s < 60):
        return None
    return time.mktime((y, mo, d, h, mi, s, 0, 0, -1))


def _chunks(fh):
    while True:
        b = fh.read(_CHUNK)
        if not b:
            return
        yield b


def _zip_add(out, disk, name, password):
    """writes one entry; its central directory record"""
    big, _ = _ZIP64_AT
    st = os.stat(disk)
    folder = name.endswith("/")
    raw = name.encode("utf-8")
    tm, date = _dos_time(st.st_mtime)
    flags = 0 if raw.isascii() else 0x800
    size = 0 if folder else st.st_size
    # (an empty file is not encrypted: zip's page)
    lock = password is not None and size > 0
    if lock:
        flags |= 1
    method = 8 if size else 0
    crc = 0
    if lock:
        # (the encryption header ends with the CRC's high byte, so the CRC comes first)
        with open(disk, "rb") as fh:
            for b in _chunks(fh):
                crc = zlib.crc32(b, crc)
    first = crc
    # (deflate can lengthen what it can't shorten, by far less than a hundredth)
    zip64 = size + size // 100 + 1000 >= big
    start = out.tell()

    def header(crc, csize, size):
        sizes = (0xFFFFFFFF, 0xFFFFFFFF) if zip64 else (csize, size)
        extra = struct.pack("<HHQQ", 1, 16, size, csize) if zip64 else b""
        return struct.pack("<IHHHHHIIIHH", 0x04034B50, 45 if zip64 else 20, flags, method, tm, date, crc, *sizes, len(raw), len(extra)) + raw + extra

    out.write(header(0, 0, 0))
    begin = out.tell()
    n = crc = 0
    if size:
        z = zlib.compressobj(6, zlib.DEFLATED, -15)
        put = out.write
        if lock:
            box = _ZipCrypto(password)
            put = lambda b: out.write(box.run(b, False))
            put(os.urandom(11) + bytes([first >> 24]))
        with open(disk, "rb") as fh:
            for b in _chunks(fh):
                n += len(b)
                crc = zlib.crc32(b, crc)
                put(z.compress(b))
        put(z.flush())
        if n != size or lock and crc != first:
            raise _err("zip: '%s' changed while it was read." % disk)
    end = out.tell()
    out.seek(start)
    out.write(header(crc, end - begin, n))
    out.seek(end)
    fields, values = [], []
    for v in (n, end - begin, start):
        # (in the central directory only the fields that don't fit move to the ZIP64 field)
        fields.append(0xFFFFFFFF if v >= big else v)
        if v >= big:
            values.append(v)
    extra = struct.pack("<HH%dQ" % len(values), 1, 8 * len(values), *values) if values else b""
    # (made by: 3, UNIX, whose mode is the external attributes' upper half; 0x10 is MS-DOS's bit for a folder)
    return struct.pack("<IHHHHHHIIIHHHHHII", 0x02014B50, 3 << 8 | 45, 45 if zip64 or values else 20, flags, method, tm, date, crc,
                       fields[1], fields[0], len(raw), len(extra), 0, 0, 0, (st.st_mode & 0xFFFF) << 16 | (0x10 if folder else 0),
                       fields[2]) + raw + extra


def _zip_write(out, entries, password):
    records = [_zip_add(out, disk, name, password) for disk, name in entries]
    start = out.tell()
    for r in records:
        out.write(r)
    end = out.tell()
    big, many = _ZIP64_AT
    n, size = len(records), end - start
    if n >= many or size >= big or start >= big:
        out.write(struct.pack("<IQHHIIQQQQ", 0x06064B50, 44, 3 << 8 | 45, 45, 0, 0, n, n, size, start))
        out.write(struct.pack("<IIQI", 0x07064B50, 0, end, 1))
        n, size, start = 0xFFFF, 0xFFFFFFFF, 0xFFFFFFFF
    out.write(struct.pack("<IHHHHIIH", 0x06054B50, 0, 0, n, n, size, start, 0))


def _bad_zip(path, why):
    return _err("unzip: '%s' is not a valid ZIP file (%s)." % (path, why))


def _unpack(fmt, b, path):
    if len(b) != struct.calcsize(fmt):
        raise _bad_zip(path, "it is cut short")
    return struct.unpack(fmt, b)


def _zip_directory(fh, path):
    """the entries of the central directory: (name, flags, method, time, date, crc, packed size, size, mode, offset)"""
    fh.seek(0, 2)
    total = fh.tell()
    back = min(total, 22 + 0xFFFF)
    fh.seek(total - back)
    tail = fh.read(back)
    at = len(tail) - 22
    while at >= 0 and not (tail[at:at + 4] == b"PK\5\6" and at + 22 + struct.unpack("<H", tail[at + 20:at + 22])[0] == len(tail)):
        at = tail.rfind(b"PK\5\6", 0, at + 3) if at else -1
    if at < 0:
        raise _bad_zip(path, "it has no central directory")
    _, disk, cd_disk, here, n, size, start, _ = struct.unpack("<IHHHHIIH", tail[at:at + 22])
    end = total - back + at
    if end >= 20:
        fh.seek(end - 20)
        sig, _, where, _ = struct.unpack("<IIQI", fh.read(20))
        if sig == 0x07064B50:
            # (the record is where the locator says, or right before it when something precedes the archive)
            for p in (where, end - 76):
                fh.seek(max(p, 0))
                b = fh.read(56)
                if len(b) == 56 and b[:4] == b"PK\6\6":
                    _, _, _, _, disk, cd_disk, here, n, size, start = struct.unpack("<IQHHIIQQQQ", b)
                    end = max(p, 0)
                    break
            else:
                raise _bad_zip(path, "its ZIP64 record is missing")
    if disk or cd_disk or here != n:
        raise _err("unzip: '%s' is one part of a split archive, which is not supported in Sagebrush." % path)
    # (what precedes the archive, such as a self-extractor's program, shifts every offset)
    shift = end - size - start
    if shift < 0:
        raise _bad_zip(path, "its central directory is damaged")
    fh.seek(start + shift)
    cd = fh.read(size)
    out, p = [], 0
    for _ in range(n):
        f = _unpack("<IHHHHHHIIIHHHHHII", cd[p:p + 46], path)
        if f[0] != 0x02014B50:
            raise _bad_zip(path, "its central directory is damaged")
        made, flags, method, tm, date, crc, csize, usize, ln, lx, lc = f[1], *f[3:13]
        attr, offset = f[15], f[16]
        raw = cd[p + 46:p + 46 + ln]
        extra = cd[p + 46 + ln:p + 46 + ln + lx]
        p += 46 + ln + lx + lc
        if p > len(cd):
            raise _bad_zip(path, "its central directory is damaged")
        while len(extra) >= 4:
            tag, k = struct.unpack("<HH", extra[:4])
            if tag == 1:
                body = extra[4:4 + k]
                got = []
                for v in (usize, csize, offset):
                    if v == 0xFFFFFFFF:
                        v, = _unpack("<Q", body[:8], path)
                        body = body[8:]
                    got.append(v)
                usize, csize, offset = got
            extra = extra[4 + k:]
        try:
            name = raw.decode("utf-8")
        except UnicodeDecodeError:
            raise _err("unzip: '%s' has a file name in an encoding other than UTF-8, which is not supported in Sagebrush." % path)
        out.append((name, flags, method, tm, date, crc, csize, usize, attr >> 16 if made >> 8 == 3 else 0, offset + shift))
    return out


def _zip_data(fh, path, e, password, put):
    """writes an entry's contents with put"""
    name, flags, method, tm, date, crc, csize, usize, mode, offset = e
    fh.seek(offset)
    h = _unpack("<IHHHHHIIIHH", fh.read(30), path)
    if h[0] != 0x04034B50:
        raise _bad_zip(path, "the header of '%s' is missing" % name)
    fh.seek(offset + 30 + h[9] + h[10])
    wrong = _err("unzip: the password doesn't match the one of '%s', or the file is damaged." % name) if flags & 1 else _bad_zip(path, "the data of '%s' is damaged" % name)
    left, box = csize, None
    if flags & 1:
        box = _ZipCrypto(password)
        head = box.run(fh.read(12), True)
        left -= 12
        if len(head) != 12 or left < 0 or head[11] != (tm >> 8 if flags & 8 else crc >> 24):
            raise wrong
    z = zlib.decompressobj(-15) if method == 8 else None
    n = got = 0
    try:
        while left:
            b = fh.read(min(left, _CHUNK))
            if not b:
                raise wrong
            left -= len(b)
            if box:
                b = box.run(b, True)
            if z:
                b = z.decompress(b)
            n += len(b)
            got = zlib.crc32(b, got)
            put(b)
        if z:
            b = z.flush()
            n += len(b)
            got = zlib.crc32(b, got)
            put(b)
    except zlib.error:
        raise wrong
    if got != crc or n != usize or z and not z.eof:
        raise wrong


def _options(fn, args, known):
    """(positional arguments, {name: value}) of the arguments after the required ones: an odd one out is the folder"""
    k = len(args) % 2
    rest = args[k:]
    out = {}
    for name, v in zip(rest[::2], rest[1::2]):
        t = _one(fn, name, "option's name")
        key = t.lower()
        if key not in known:
            raise _err("%s: there is no option '%s'." % (fn, t))
        out[key] = _one(fn, v, t)
    return args[:k], out


def _password(fn, opts):
    p = opts.get("password")
    if p is None:
        return None
    if not p.isascii():
        raise _err("%s: a password with characters outside ASCII is not supported in Sagebrush." % fn)
    return p.encode("ascii")


@bi("zip")
def zip_(nargout, zipfilename, filenames, *args):
    """entrynames = zip(zipfilename, filenames, rootfolder, Password=, EncryptionMethod=)"""
    _start("zip")
    folder, opts = _options("zip", args, ("password", "encryptionmethod"))
    path = _path("zip", zipfilename, "ZIP file's name")
    if not path.lower().endswith(".zip"):
        path += ".zip"
    root = _path("zip", folder[0], "root folder") if folder else None
    method = opts.get("encryptionmethod")
    if (method is None) != ("password" not in opts):
        raise _err("zip: Password and EncryptionMethod go together; without one of them this is not supported in Sagebrush.")
    if method is not None:
        if method.lower() in ("aes-128", "aes-256"):
            raise _err("zip: %s is not supported in Sagebrush, as in MATLAB on Linux: the method there is \"zipcrypto\", which is a weak "
                       "encryption." % method)
        if method.lower() != "zipcrypto":
            raise _err("zip: the encryption method must be \"aes-256\", \"aes-128\" or \"zipcrypto\", not '%s'." % method)
    password = _password("zip", opts)
    entries = _entries("zip", _collect("zip", _many("zip", filenames), root, path))
    if any(len(name.encode("utf-8")) > 0xFFFF for _, name in entries):
        raise _err("zip: a ZIP file has no room for a name of more than 65535 bytes.")
    _archive("zip", path, lambda fh: _zip_write(fh, entries, password))
    return _row([name for _, name in entries]) if nargout else _m.NOVAL


@bi("unzip")
def unzip_(nargout, zipfilename, *args):
    """filenames = unzip(zipfilename, outputfolder, Password=)"""
    _start("unzip")
    folder, opts = _options("unzip", args, ("password",))
    password = _password("unzip", opts)
    given = _path("unzip", zipfilename, "ZIP file's name")
    path = None
    if not os.path.splitext(given)[1]:
        path = _m._data_file(given + ".zip")
    path = path or _m._data_file(given)
    if path is None:
        raise _err("unzip: the ZIP file '%s' was not found." % given)
    out = _out_folder("unzip", folder)
    names = []
    with open(path, "rb") as fh:
        todo = []
        for e in _zip_directory(fh, path):
            name = _inside("unzip", e[0])
            flags, method, mode = e[1], e[2], e[8]
            if mode & 0o170000 not in (0, 0o100000, 0o040000):
                raise _err("unzip: the entry '%s' is a link or a special file, which is not supported in Sagebrush; nothing was extracted." % name)
            if flags & 0x2040 or method == 99:
                raise _err("unzip: '%s' is encrypted with AES or another method that is not supported in Sagebrush; nothing was extracted." % name)
            if method not in (0, 8):
                raise _err("unzip: '%s' has compression method %d, which is not supported in Sagebrush; nothing was extracted." % (name, method))
            if flags & 1 and password is None:
                raise _err("unzip: '%s' is encrypted: a password is needed; nothing was extracted." % name)
            todo.append((name, e))
        files = [name for name, e in todo if name and not e[0].endswith("/")]
        for name, after in zip(sorted(files), sorted(files)[1:]):
            if name == after:
                raise _err("unzip: the archive has two files with the name '%s', which is not supported in Sagebrush; nothing was extracted." % name)
        _keep("unzip", [path], [os.path.join(out, name) for name in files])
        _make_folder("unzip", out)
        for name, e in todo:
            to = os.path.join(out, name)
            if e[0].endswith("/") or not name:
                _make_folder("unzip", to)
            elif _extract("unzip", to, lambda f: _zip_data(fh, path, e, password, f.write), e[8] & 0o777 or None, _from_dos(e[3], e[4])):
                names.append(to)
    return _result(nargout, names)


# ------------------------------------------------------------------ tar

def _tar_header(name, size, mode, mtime, kind, prefix=b""):
    h = b"".join((name.ljust(100, b"\0"), b"%07o\0" % mode, b"0000000\0", b"0000000\0", b"%011o\0" % size, b"%011o\0" % mtime,
                  b" " * 8, kind, bytes(100), b"ustar\x0000", bytes(64), b"0000000\0", b"0000000\0", prefix.ljust(155, b"\0"), bytes(12)))
    return h[:148] + b"%06o\0 " % sum(h) + h[156:]


def _pax_line(key, value):
    body = b" %s=%s\n" % (key, value)
    n = len(body)
    while len(b"%d" % n) + len(body) != n:
        n = len(b"%d" % n) + len(body)
    return b"%d" % n + body


def _pad(n):
    return bytes(-n % 512)


def _tar_write(out, entries):
    limit = 8 ** 11   # (11 octal digits)
    total = 0
    for disk, name in entries:
        st = os.stat(disk)
        folder = name.endswith("/")
        raw, prefix, more = name.encode("utf-8"), b"", b""
        size, mtime = 0 if folder else st.st_size, int(st.st_mtime // 1)
        if not raw.isascii():
            more += _pax_line(b"path", raw)
            raw = raw.decode("utf-8").encode("ascii", "replace")[:100]
        elif len(raw) > 100:
            # (split at a "/" into the prefix field, when both parts fit)
            k = raw.find(b"/", len(raw) - 101, -1)
            if 0 < k <= 155:
                prefix, raw = raw[:k], raw[k + 1:]
            else:
                more += _pax_line(b"path", raw)
                raw = raw[:100]
        field, when = size, mtime
        if size >= limit:
            more += _pax_line(b"size", b"%d" % size)
            field = 0
        if not 0 <= mtime < limit:
            more += _pax_line(b"mtime", b"%d" % mtime)
            when = 0
        head = b""
        if more:
            head = _tar_header(b"PaxHeader", len(more), 0o644, 0, b"x") + more + _pad(len(more))
        head += _tar_header(raw, field, st.st_mode & 0o777, when, b"5" if folder else b"0", prefix)
        out.write(head)
        total += len(head)
        if not folder:
            n = 0
            with open(disk, "rb") as fh:
                for b in _chunks(fh):
                    n += len(b)
                    out.write(b)
            if n != size:
                raise _err("tar: '%s' changed while it was read." % disk)
            out.write(_pad(n))
            total += n + len(_pad(n))
    # (two empty records end it, and the whole is a multiple of 20 records)
    out.write(bytes(1024 + -(total + 1024) % 10240))


def _bad_tar(path, why):
    return _err("untar: '%s' is not a valid tar file (%s)." % (path, why))


def _tar_number(b, path):
    if b[0] & 0x80:
        n = int.from_bytes(b, "big")
        return n - (1 << 8 * len(b)) if b[0] & 0x40 else n - (1 << 8 * len(b) - 1)
    t = b.split(b"\0")[0].strip()
    if not t:
        return 0
    if t.strip(b"01234567"):
        raise _bad_tar(path, "a number in a header is damaged")
    return int(t, 8)


def _tar_entries(fh, path):
    """yields (name, whether a folder, mode, mtime, contents), contents a generator of its bytes, for each entry"""
    def data(n):
        while n:
            b = fh.read(min(n, _CHUNK))
            if not b:
                raise _bad_tar(path, "it is cut short")
            n -= len(b)
            yield b

    def pax(b):
        got = {}
        while b:
            n, _, rest = b.partition(b" ")
            if not n.isdigit() or not len(n) + 1 < int(n) <= len(b) or b[int(n) - 1:int(n)] != b"\n":
                raise _bad_tar(path, "an extended header is damaged")
            key, _, value = b[len(n) + 1:int(n) - 1].partition(b"=")
            if key.startswith(b"GNU.sparse") or key == b"hdrcharset" and value == b"BINARY":
                raise _err("untar: '%s' uses the extended header '%s', which is not supported in Sagebrush." % (path, key.decode("utf-8", "replace")))
            got[key] = value
            b = b[int(n):]
        return got

    common, own, long = {}, {}, None
    first = True
    while True:
        h = fh.read(512)
        if not h and not first or h and not h.strip(b"\0"):
            return
        if len(h) != 512:
            raise _bad_tar(path, "it is cut short")
        plain = h[:148] + b" " * 8 + h[156:]
        if _tar_number(h[148:156], path) not in (sum(plain), sum(plain) - 256 * sum(1 for x in plain if x > 127)):
            raise _bad_tar(path, "a header's checksum is wrong")
        first = False
        kind = h[156:157]
        size = _tar_number(h[124:136], path)
        if kind in b"xgLKV":
            b = b"".join(data(size))
            for _ in data(-size % 512):
                pass
            if kind == b"x":
                own = pax(b)
            elif kind == b"g":
                common.update(pax(b))
            elif kind == b"L":
                long = b.split(b"\0")[0]
            continue
        more = {k: v for k, v in {**common, **own}.items() if v}
        raw = h[:100].split(b"\0")[0]
        if h[257:263] == b"ustar\0" and h[345]:
            raw = h[345:500].split(b"\0")[0] + b"/" + raw
        raw = more.get(b"path", raw if long is None else long)
        try:
            name = raw.decode("utf-8")
            size = int(more.get(b"size", size))
            mtime = float(more[b"mtime"]) if b"mtime" in more else _tar_number(h[136:148], path)
        except UnicodeDecodeError:
            raise _err("untar: '%s' has a file name in an encoding other than UTF-8, which is not supported in Sagebrush." % path)
        except ValueError:
            raise _bad_tar(path, "an extended header is damaged")
        if size < 0:
            raise _bad_tar(path, "a size is negative")
        own, long = {}, None
        if kind not in (b"0", b"\0", b"7", b"5"):
            raise _err("untar: the entry '%s' is a link or a special file, which is not supported in Sagebrush; nothing was extracted." % name)
        folder = kind == b"5" or kind == b"\0" and name.endswith("/")
        if folder:
            size = 0
        body = data(size)
        yield name, folder, _tar_number(h[100:108], path) & 0o777, mtime, body
        for _ in body:
            pass
        for _ in data(-size % 512):
            pass


def _gzipped(path):
    return os.path.splitext(path)[1].lower() in (".tgz", ".gz")


@bi("tar")
def tar_(nargout, tarfilename, filenames, *args):
    """entrynames = tar(tarfilename, filenames, rootfolder)"""
    _start("tar")
    if len(args) > 1:
        raise _err("tar: too many input arguments.")
    path = _path("tar", tarfilename, "tar file's name")
    if not os.path.splitext(path)[1]:
        path += ".tar"
    root = _path("tar", args[0], "root folder") if args else None
    entries = _entries("tar", _collect("tar", _many("tar", filenames), root, path))

    def write(fh):
        if not _gzipped(path):
            return _tar_write(fh, entries)
        import gzip
        with gzip.GzipFile("", "wb", 6, fh) as z:
            _tar_write(z, entries)
    _archive("tar", path, write)
    return _row([name for _, name in entries]) if nargout else _m.NOVAL


@bi("untar")
def untar_(nargout, tarfilename, *args):
    """filenames = untar(tarfilename, outputfolder)"""
    import gzip
    _start("untar")
    if len(args) > 1:
        raise _err("untar: too many input arguments.")
    path = given = _path("untar", tarfilename, "tar file's name")
    if not os.path.splitext(given)[1]:
        found = [given + x for x in (".tgz", ".tar.gz", ".tar") if os.path.isfile(given + x)]
        if len(found) > 1:
            raise _err("untar: '%s' could be any of %s: give the extension." % (given, ", ".join(found)))
        path = found[0] if found else given
    if not os.path.isfile(path):
        raise _err("untar: the tar file '%s' was not found." % given)
    out = _out_folder("untar", args)
    names = []

    def opened():
        return gzip.open(path, "rb") if _gzipped(path) else open(path, "rb")
    try:
        # (once through to the end first, so that a damaged or refused archive changes nothing)
        with opened() as fh:
            known = _spots([path], True)
            for name, folder, *_ in _tar_entries(fh, path):
                name = _inside("untar", name)
                if name and not folder and not known.isdisjoint(_spots([os.path.join(out, name)])):
                    _keep("untar", [path], [os.path.join(out, name)])
            for _ in _chunks(fh):   # (to the end, where gzip's own checksum is)
                pass
        _make_folder("untar", out)
        with opened() as fh:
            for name, folder, mode, mtime, body in _tar_entries(fh, path):
                name = _inside("untar", name)
                to = os.path.join(out, name)
                if folder or not name:
                    _make_folder("untar", to)
                elif _extract("untar", to, lambda f: [f.write(b) for b in body] and None, mode or None, mtime):
                    names.append(to)
    except (gzip.BadGzipFile, EOFError, zlib.error):
        raise _bad_tar(path, "its gzip data is damaged")
    return _result(nargout, names)


# ------------------------------------------------------------------ gzip

def _gz_target(fn, given, how, folder):
    """where the file of a name goes: beside it, or in the output folder"""
    if folder is None:
        return given
    name = given if os.path.isabs(given) else os.path.normpath(given)
    if how != "file" or "/" in name and not os.path.isabs(name):
        raise _err("%s: '%s' is in a folder of its own. Its place in an output folder isn't documented, so this is not "
                   "supported in Sagebrush: leave the output folder out, or give the file's full path." % (fn, given))
    return os.path.join(folder, os.path.basename(name))


def _targets(fn, items, folder):
    """[(path, target)] for (path, name, how), each target once"""
    out, seen = [], {}
    for disk, given, how in items:
        to = _gz_target(fn, given, how, folder)
        at = os.path.abspath(disk)
        folder_, name = os.path.split(os.path.abspath(to))
        spot = os.path.join(real(folder_), name)
        if spot not in seen:
            seen[spot] = at
            out.append((disk, to))
        elif real(seen[spot]) != real(at):
            raise _err("%s: '%s' and '%s' would both be written to '%s'." % (fn, seen[spot], at, to))
    return out


@bi("gzip")
def gzip_(nargout, filenames, *args):
    """entrynames = gzip(filenames, outputfolder)"""
    import gzip
    _start("gzip")
    if len(args) > 1:
        raise _err("gzip: too many input arguments.")
    folder = _out_folder("gzip", args) if args else None
    items = []
    for disk, given, how in _collect("gzip", _many("gzip", filenames)):
        # (a file found on the search path is compressed there: "the same folder as the input file")
        if how != "empty":
            items.append((disk, disk if how == "file" and not os.path.lexists(given) else given, how))
    if not items:
        raise _err("gzip: no files were found.")
    todo = [(disk, to + ".gz") for disk, to in _targets("gzip", items, folder)]
    _keep("gzip", [disk for disk, _ in todo], [to for _, to in todo])
    _make_folder("gzip", folder)
    for disk, to in todo:
        def write(fh):
            with open(disk, "rb") as f, gzip.GzipFile(os.path.basename(disk), "wb", 6, fh, os.stat(disk).st_mtime) as z:
                for b in _chunks(f):
                    z.write(b)
        _archive("gzip", to, write)
    return _row([to for _, to in todo]) if nargout else _m.NOVAL


@bi("gunzip")
def gunzip_(nargout, gzipfilenames, *args):
    """filenames = gunzip(gzipfilenames, outputfolder)"""
    import gzip
    _start("gunzip")
    if len(args) > 1:
        raise _err("gunzip: too many input arguments.")
    folder = _out_folder("gunzip", args) if args else None
    items = []
    for t in _many("gunzip", gzipfilenames):
        if "*" not in t and not os.path.exists(t):
            raise _err("gunzip: '%s' was not found." % t)
        for disk, given, how in _collect("gunzip", [t], ""):
            if given.lower().endswith(".gz") and os.path.basename(given).lower() != ".gz":
                items.append((disk, given[:-3], how))
            elif how == "file":
                raise _err("gunzip: '%s' doesn't end in .gz. The name of its contents isn't documented, so this is not supported in Sagebrush." % given)
    if not items:
        raise _err("gunzip: no .gz files were found.")
    todo = _targets("gunzip", items, folder)
    _keep("gunzip", [disk for disk, _ in todo], [to for _, to in todo])
    _make_folder("gunzip", folder)
    names = []
    for disk, to in todo:
        def write(f):
            with gzip.open(disk, "rb") as z:
                for b in _chunks(z):
                    f.write(b)
        try:
            if _extract("gunzip", to, write):
                names.append(to)
        except (gzip.BadGzipFile, EOFError, zlib.error):
            raise _err("gunzip: '%s' is not a valid gzip file." % disk)
    return _result(nargout, names)
