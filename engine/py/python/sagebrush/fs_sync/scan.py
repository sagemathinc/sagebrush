"""fs-sync's scan of LOCAL_DIR (read-only but for its clock probe) (design/fs-sync.md §1, §2.2, §4.1, §4.4, §4.5).

`scan(root, workspace_path, known)` walks the folder depth first, without following any link and without writing
anything but its clock probe (`fs_now`, below). LOCAL_DIR itself is opened one component at a time from `/`, each with `O_NOFOLLOW`, and checked to be the
folder `refuse_overlap` resolved. Every later step is relative to an open directory handle (`os.open(..., dir_fd=...)`
with `O_NOFOLLOW`, `os.scandir(fd)`, `os.stat(..., dir_fd=..., follow_symlinks=False)`), so a folder swapped for a
link during the walk makes that step fail, never escape. A folder is opened only when it is walked and closed when it
is done: the open descriptors are two per level of the current path (the folder's handle and the copy
os.scandir(fd) makes of it to read the listing), plus the one file being hashed.

It returns the files (by NFC relative path) with their stat key, SHA-256 and on-disk spelling, and what it skipped
and why. A file whose stat key equals the one in `known` (the base) keeps the known hash and isn't read: a planning
shortcut only, never what allows a local file to be replaced or deleted (§2.2, §4.1).

A stat key is only kept (recorded in the base) once it is safe to: a file whose mtime or ctime is within RACY_NS of the
moment its bytes were read (`racy`) may still be edited within the same timestamp tick, keeping its key while its
bytes change, and filesystems with coarse timestamps (ext4's ctime at the kernel's tick, FAT's 2 s, an NFS server's)
make that tick long. Such a file's row has no key, so the next scan hashes it, and a later run records its key once its
timestamps are old enough (apply's key refresh). Git's index has the same "racy clean" rule. "That moment" is read
from the file's own filesystem clock, not this computer's (`fs_now`: a probe file's timestamps, as git compares
with its index file's mtime; one probe per filesystem the walk enters, a mount inside LOCAL_DIR included), so a
server clock behind this one can't make a fresh key look old. The probe is the one
thing the scan writes: a TMP_PREFIX file, created and removed at once (and swept if a crash leaves it). Where it
can't be made (a read-only folder), no key is recorded and every run hashes every file. Nor is one on a memory
filesystem (tmpfs, ramfs: UNKEYED_FS), where a store through a shared writable mapping can change the bytes long after
the window with no timestamp moving: there every run hashes every file, and no key is trusted.

Bounds (§4.5): past 200,000 entries visited or 100,000 files, the scan stops before planning (TooMany, exit 1). A
path deeper than 64 folders or longer than 1,024 bytes is skipped and listed (§4.5's "a deeper or longer path is
skipped and listed"; @sagebrush's ruling on #882), as is a file over 95 MiB (from its stat, never opened).

Also here, because they come before any scan or pairing: the refusals of a LOCAL_DIR overlapping fs-sync's own
folders and of native Windows (§1)."""

import errno
import hashlib
import os
import re
import stat
import sys
import unicodedata
from dataclasses import dataclass, field

from .plan import _name_key

# ---- bounds (§4.5, and the workspace's own path rules, web/workspace/paths.ts)
MAX_ENTRIES = 200_000       # directory entries visited, of any kind: past it, stop before planning
MAX_FILES = 100_000         # files kept (the account's index maximum): past it, stop before planning
MAX_DEPTH = 64              # folders deep under LOCAL_DIR: deeper is skipped and listed
MAX_PATH_BYTES = 1024       # a local relative path, in UTF-8: longer is skipped and listed
MAX_FILE_BYTES = 95 * 2**20  # the single-PUT limit: larger files are skipped from their stat, never opened
MAX_IGNORE_BYTES = 2**20    # .sagebrushignore: larger stops the run
MAX_IGNORE_LINES = 10_000   # and more lines than this
WS_MAX_PATH, WS_MAX_DEPTH, WS_MAX_NAME = 1024, 32, 255      # a workspace path (UTF-16 units, names, units)
HASH_CHUNK = 2**20
RACY_NS = 2 * 10**9         # a key with a timestamp this close to its hash isn't kept (FAT's 2 s granularity)



def _probe_name():
    """The clock probe's name: a temp name as move.sweep_temps takes one (TMP_PREFIX, a tag, a decimal number), so a
    probe a crash left is swept by the next run."""
    return "%sclock-%d" % (TMP_PREFIX, int.from_bytes(os.urandom(6), "big"))


#: filesystems whose files can change with no timestamp moving: Linux's memory filesystems have no writeback, so msync
#: doesn't write-protect a shared writable mapping's pages again, and later stores through it, msync'ed or not, leave
#: mtime and ctime as they were (#6649). No key is kept there.
UNKEYED_FS = frozenset(("tmpfs", "ramfs", "devtmpfs"))


_MOUNTINFO = "/proc/self/mountinfo"     # (a seam for tests)


def fs_type(dev):
    """The type of the filesystem mounted as device `dev` (an st_dev), from /proc/self/mountinfo (Linux), or None."""
    want = b"%d:%d" % (os.major(dev), os.minor(dev))
    try:
        with open(_MOUNTINFO, "rb") as f:
            for line in f:
                # (split at ASCII spaces only, the kernel's separator: it escapes a space, tab, newline or backslash
                # in a path as \ooo and no other byte, so a mount point such as "/m/a\u2003-\u2003b" is one field;
                # every path field starts with "/", so the first bare "-" after the six fixed fields ends the
                # optional ones)
                parts = line.rstrip(b"\n").split(b" ")
                if len(parts) > 2 and parts[2] == want and b"-" in parts[6:]:
                    i = parts.index(b"-", 6)
                    return parts[i + 1].decode("utf-8", "replace") if i + 1 < len(parts) else None
    except OSError:
        pass
    return None


def keys_kept(dev):
    """Whether a stat key may be kept (recorded, or trusted) for a file on device `dev`: not on an UNKEYED_FS."""
    return fs_type(dev) not in UNKEYED_FS


def fs_now(dfd):
    """The time (ns) on the clock of the filesystem holding the folder `dfd`, as a lower bound: the earlier of the
    timestamps of a probe file created in it (named TMP_PREFIX..., so ignored, and swept if left) and removed at once.
    None if it can't be made (a read-only folder, no space), or if no key may be kept there (`keys_kept`): then every
    key there is racy, never recorded."""
    try:
        if not keys_kept(os.fstat(dfd).st_dev):
            return None
    except OSError:
        return None
    name = _probe_name()
    try:
        fd = os.open(name, os.O_WRONLY | os.O_CREAT | os.O_EXCL | _NOFOLLOW | getattr(os, "O_CLOEXEC", 0), 0o600,
                     dir_fd=dfd)
    except OSError:
        return None
    try:
        st = os.fstat(fd)
        return min(st.st_mtime_ns, st.st_ctime_ns)
    except OSError:
        return None
    finally:
        os.close(fd)
        try:
            os.unlink(name, dir_fd=dfd)
        except OSError:
            pass


_now = fs_now               # (a seam for tests: folder fd -> time_ns or None)


def _clock(clocks, dev, dfd, probe=True):
    """The time on device `dev`'s filesystem clock for a file in the folder `dfd`, from `clocks` (st_dev -> time):
    one probe per filesystem, in the folder of its first file, taken before that file is read, so a mount inside
    LOCAL_DIR has its own clock. A file on another device than its folder (a file mounted on its own) has none, as
    has every file when `probe` is False."""
    if dev not in clocks:
        try:
            same = os.fstat(dfd).st_dev == dev
        except OSError:
            same = False
        clocks[dev] = _now(dfd) if probe and same else None
    return clocks[dev]


def racy(mtime_ns, ctime_ns, t0):
    """Whether a stat key with these timestamps, taken from a file whose bytes were read after `t0` (ns, on the file's
    own filesystem's clock; None: unknown), may belong to a later edit too: one within RACY_NS of t0 (or after it) may
    share its timestamps with an edit made in the same tick, after the read."""
    return t0 is None or max(mtime_ns, ctime_ns) >= t0 - RACY_NS

#: ignored both ways and never deleted (§4.4); a `!` line in .sagebrushignore can't un-ignore these
DEFAULT_IGNORES = (".git/", "node_modules/", "__pycache__/", ".DS_Store", "Thumbs.db", "desktop.ini", "*.swp", "*~",
                   "~$*", ".sagebrush-tmp-*")
IGNORE_FILE = ".sagebrushignore"
TMP_PREFIX = ".sagebrush-tmp-"     # a download's temporary file: ignored, and swept by a later run (move.sweep_temps)

# ---- why a path was skipped
IGNORED = "ignored"
SYMLINK = "symlink"
SPECIAL = "special"             # a socket, device or FIFO
TOO_BIG = "too-big"
TOO_DEEP = "too-deep"
TOO_LONG = "too-long"           # the local path over MAX_PATH_BYTES
NAME_REFUSED = "name-refused"   # the workspace's path rules refuse it (length, depth, control characters)
NFC_CLASH = "nfc-clash"         # two names here that are one name in NFC
UNREADABLE = "unreadable"       # vanished, or couldn't be opened or listed
CHANGED = "changed-while-reading"   # changed, grew or was replaced while it was hashed (left for the next run)

_NOFOLLOW = getattr(os, "O_NOFOLLOW", 0)
_CLOEXEC = getattr(os, "O_CLOEXEC", 0)
_DIR_FLAGS = os.O_RDONLY | getattr(os, "O_DIRECTORY", 0) | _NOFOLLOW | _CLOEXEC


class Refused(Exception):
    """fs-sync won't run: `message` says why, word for word (§1.2), and `code` is the exit code (§1.3)."""

    def __init__(self, message, code=2):
        super().__init__(message)
        self.message, self.code = message, code


class TooMany(Refused):
    """The entries or files bound was passed: fs-sync stops before planning (exit 1, §4.5)."""

    def __init__(self, message):
        super().__init__(message, 1)


@dataclass(frozen=True)
class LocalFile:
    sha256: str
    size: int
    mtime_ns: int
    ctime_ns: int
    ino: int
    dev: int
    raw: str = None             # the relative path as spelled on disk (it may differ from its NFC key)
    racy: bool = False          # its timestamps too close to its hash for its key to be recorded (`racy`)

    @property
    def key(self):
        return (self.size, self.mtime_ns, self.ctime_ns, self.ino, self.dev)

    @property
    def recorded_key(self):
        """The key to record in the base: none (ino 0 matches no file) while it is racy."""
        return (0, 0, 0, 0, 0) if self.racy else self.key


@dataclass
class ScanResult:
    files: dict = field(default_factory=dict)       # NFC relative path -> LocalFile
    skipped: list = field(default_factory=list)     # (path, why)
    #: NFC relative path -> whether it is a folder, for every other entry met: folders, empty or skipped ones too, and
    #: skipped or ignored files. Each holds its name on this disk (plan's `names`)
    names: dict = field(default_factory=dict)
    case_insensitive: bool = False
    hashed: int = 0                                 # files whose contents were read (the rest kept a known hash)
    temps: list = field(default_factory=list)       # download temps met (on-disk spelling), for move.sweep_temps
    #: NFC relative path -> the on-disk spelling, for every folder walked: a new file in one goes there, not into a second
    #: folder that is the same name composed
    folders: dict = field(default_factory=dict)

    def raw(self, path):
        """Where `path` is, or would be made, as spelled on disk: a file or folder here by its own spelling, else the deepest
        of its folders that is here by its own, and the rest as `path` has it (NFC)."""
        if path in self.files:
            return self.files[path].raw or path
        i = self._here(path)
        return self.folders[path[:i]] + path[i:] if i > 0 else path

    def _here(self, path):
        """Where in `path` the deepest folder the scan walked ends: `path` itself or one above it; 0 or less if none is."""
        i = len(path)
        while i > 0 and path[:i] not in self.folders:
            i = path.rfind("/", 0, i)
        return i

    def folders_here(self, path):
        """How many of the folders above `path`, from the top, the scan walked: they were here, so one of them missing now
        was moved, removed or respelled since, and isn't made again (that could be a second folder of the same name)."""
        i = self._here(path.rpartition("/")[0])
        return path.count("/", 0, i) + 1 if i > 0 else 0

    def known(self, side, rows=False):
        """`side` ({path: anything}: this computer's files, the workspace's, or with `rows` the base's) without what the scan
        skipped and everything under it (design/fs-sync.md §2.2: skipped here means unknown, never deleted). Each of the
        three goes through this before it is given to `plan`. On a case-insensitive filesystem a row is also left out if it
        has a skipped name in another case: it may be from before a rename. (Such a name in the workspace is a clash, which
        `plan` lists.)"""
        skipped = {p.rstrip("/") for p, _ in self.skipped}
        if not skipped:
            return dict(side)
        here = self._names_here() if rows and self.case_insensitive else lambda p: (p,)

        def is_known(p):
            while p not in skipped:
                p = p.rpartition("/")[0]
                if not p:
                    return True
            return False
        return {p: v for p, v in side.items() if all(map(is_known, here(p)))}

    def _names_here(self):
        """A function from a path to those here that are the same name without case, folder by folder: only itself if it is
        here so spelled (two such names are two files to this disk), else each of them, as the scan can't tell which one
        the path was; a name that isn't here is as spelled, in each folder it may be in."""
        ours, by_key, memo = set(self.files) | set(self.names), {}, {"": ("",)}
        for p in ours:
            folder, _, name = p.rpartition("/")
            by_key.setdefault((folder, _name_key(name)), []).append(p)

        def here(p):
            if p not in memo:
                folder, _, name = p.rpartition("/")
                key, found = _name_key(name), [p] if p in ours else []
                for up in () if found else here(folder):
                    found += by_key.get((up, key)) or [up + "/" + name if up else name]
                memo[p] = tuple(found)
            return memo[p]
        return here


# ---------------------------------------------------------------------------- refusals before anything (§1)

def _home_short(p):
    home = os.path.expanduser("~")
    return "~" + p[len(home):] if home and (p == home or p.startswith(home + os.sep)) else p


def refuse_platform():
    """Native Windows isn't supported in v1 (§1, §4.4): exit 2, before pairing or reading anything."""
    if os.name == "nt":
        raise Refused("fs-sync doesn't run on native Windows yet. Use it from WSL (Windows Subsystem for Linux).", 2)


@dataclass(frozen=True)
class Root:
    """LOCAL_DIR as `refuse_overlap` accepted it: its real path and its identity, which `scan` checks again."""
    path: str
    dev: int
    ino: int


def refuse_overlap(local_dir, private_dirs):
    """LOCAL_DIR may not be, contain, or be inside one of fs-sync's own folders (the config and state folders), all
    resolved to real paths through any symlinks (§1). Raises Refused (exit 2) with §1's message; returns the accepted
    Root otherwise."""
    root = os.path.realpath(local_dir)
    try:
        st = os.stat(root, follow_symlinks=False)
    except OSError:
        st = None
    if st is None or not stat.S_ISDIR(st.st_mode):
        raise Refused("%s isn't a folder on this computer." % _home_short(os.path.abspath(local_dir)), 2)
    for d in private_dirs:
        own = os.path.realpath(d)
        if root == own or root.startswith(own + os.sep):
            raise Refused("%s can't be synced: it is inside fs-sync's own files. Choose a folder outside %s."
                          % (_home_short(root), _home_short(own)), 2)
        if own.startswith(root.rstrip(os.sep) + os.sep):
            raise Refused("%s can't be synced: it contains fs-sync's own files (%s). Choose a folder that doesn't."
                          % (_home_short(root), _home_short(own)), 2)
    return Root(root, st.st_dev, st.st_ino)


def open_root(root):
    """A directory handle on `root` (a Root), opened one path component at a time from `/`, each with O_NOFOLLOW, so
    no link anywhere on the path is followed; then checked to be the folder that was accepted. Refused (exit 2) if it
    isn't (the path changed since): §4.1."""
    if not root.path.startswith(os.sep):
        raise Refused("fs-sync needs an absolute folder path.", 2)
    fd = os.open(os.sep, _DIR_FLAGS)
    try:
        for part in [p for p in root.path.split(os.sep) if p]:
            nxt = os.open(part, _DIR_FLAGS, dir_fd=fd)
            os.close(fd)
            fd = nxt
        st = os.fstat(fd)
    except OSError:
        os.close(fd)
        raise Refused("%s changed while fs-sync was starting (a folder on its path was moved or replaced by a link). "
                      "Run it again." % _home_short(root.path), 2)
    if (st.st_dev, st.st_ino) != (root.dev, root.ino):
        os.close(fd)
        raise Refused("%s changed while fs-sync was starting (a folder on its path was moved or replaced by a link). "
                      "Run it again." % _home_short(root.path), 2)
    return fd


# ---------------------------------------------------------------------------- ignore rules (§4.4)

class Ignore:
    """`.gitignore` syntax, the part fs-sync uses: one pattern a line; `#` starts a comment; `!` negates (the last
    matching pattern wins); `\\#`, `\\!` and `\\` before any character make it literal; a leading `/` (or a `/` in the
    middle) anchors to LOCAL_DIR; a trailing `/` matches folders only; `*` and `?` within a name, `**` across folders,
    and `[...]` classes (`[!...]` negated). A malformed class (such as `[z-a]`) matches its characters literally,
    never an error. A folder that is ignored isn't entered, so nothing under it can be un-ignored (as git)."""

    def __init__(self, lines):
        self.rules = []
        for raw in lines:
            line = raw.rstrip("\n")         # (CRs are the reader's: only one just before an LF is dropped)
            if not line.strip() or line.startswith("#"):
                continue
            # (trailing spaces are dropped unless escaped)
            while line.endswith(" ") and not line.endswith("\\ "):
                line = line[:-1]
            neg = line.startswith("!")
            if neg:
                line = line[1:]
            if line.endswith("\\/"):
                continue                    # (an escaped "/" is a "/" within a name, which no name has: like git, no match)
            dir_only = line.endswith("/")
            line = line.rstrip("/")
            if not line:
                continue
            anchored = "/" in line
            line = line.lstrip("/")
            self.rules.append((neg, dir_only, re.compile(self._regex(line, anchored))))

    @staticmethod
    def _class(body):
        """`[body]` as a regex class, or None if it isn't a valid one. Its single characters are taken in NFC, as the paths
        are; the ends of a range are as written (another end would be another range)."""
        neg, body = ("^", body[1:]) if body[:1] in ("!", "^") else ("", body)
        out, run, i = [], [], 0
        while i < len(body):
            if body[i + 1:i + 2] == "-" and i + 2 < len(body):
                out += [unicodedata.normalize("NFC", "".join(run)), body[i:i + 3]]
                run, i = [], i + 3
            else:
                run.append(body[i])
                i += 1
        rx = "[" + neg + ("".join(out) + unicodedata.normalize("NFC", "".join(run))).replace("\\", "\\\\") + "]"
        try:
            re.compile(rx)
        except re.error:
            return None
        return rx

    @classmethod
    def _regex(cls, pat, anchored):
        """`pat` as a regex. Its literal characters are taken in NFC, as the paths it is matched against are: an accent
        typed or copied decomposed matched nothing."""
        out, lit, i, last = [], [], 0, pat.rfind("]")

        def add(rx, n):
            if lit:
                out.append(re.escape(unicodedata.normalize("NFC", "".join(lit))))
                lit.clear()
            out.append(rx)
            return i + n
        while i < len(pat):
            c = pat[i]
            if c == "\\" and i + 1 < len(pat):
                lit.append(pat[i + 1])
                i += 2
            elif pat.startswith("**/", i):
                i = add("(?:.*/)?", 3)
            elif pat.startswith("/**", i) and i + 3 == len(pat):
                i = add("/.*", 3)
            elif pat.startswith("**", i):
                i = add(".*", 2)
            elif c == "*":
                i = add("[^/]*", 1)
            elif c == "?":
                i = add("[^/]", 1)
            else:
                j = pat.find("]", i + 2) if c == "[" and i + 2 <= last else -1
                rx = cls._class(pat[i + 1:j]) if j >= 0 else None
                if rx is None:
                    lit.append(c)
                    i += 1
                else:
                    i = add(rx, j + 1 - i)
        add("$", 0)
        return ("^" if anchored else "^(?:.*/)?") + "".join(out)

    def ignored(self, path, is_dir):
        hit = False
        for neg, dir_only, rx in self.rules:
            if dir_only and not is_dir:
                continue
            if rx.match(path):
                hit = not neg
        return hit


_DEFAULTS = Ignore(DEFAULT_IGNORES)


def read_ignore_file(root_fd):
    """LOCAL_DIR/.sagebrushignore's lines (§4.4), read fail closed: no rules only if there is none; otherwise it must
    be a regular file (a no-follow, non-blocking handle, checked by fstat) of at most 1 MiB and 10,000 lines, and
    never more than 1 MiB + 1 byte is read. Anything else stops before planning (Refused, exit 1) with §4.4's words."""
    try:
        fd = os.open(IGNORE_FILE, os.O_RDONLY | os.O_NONBLOCK | _NOFOLLOW | _CLOEXEC, dir_fd=root_fd)
    except FileNotFoundError:
        return []
    except OSError as e:
        if e.errno in (errno.ELOOP, errno.EISDIR, errno.ENXIO, errno.ENOTDIR):
            raise Refused(_NOT_PLAIN, 1)
        raise Refused("Stopped before planning: %s couldn't be read (%s)." % (IGNORE_FILE, e.strerror or e), 1)
    try:
        st = os.fstat(fd)
        if not stat.S_ISREG(st.st_mode):
            raise Refused(_NOT_PLAIN, 1)
        before = (st.st_size, st.st_mtime_ns, st.st_ctime_ns, st.st_ino, st.st_dev)
        # (one pass of at most 1 MiB + 1 byte, stopping at the first byte of a 10,001st line, whichever comes first:
        # any byte after the 10,000th newline begins a 10,001st line)
        too_many = Refused("Stopped before planning: %s has more than %s lines (the limit)."
                           % (IGNORE_FILE, format(MAX_IGNORE_LINES, ",")), 1)
        data, n, newlines = [], 0, 0
        while n <= MAX_IGNORE_BYTES:
            try:
                b = os.read(fd, min(64 * 1024, MAX_IGNORE_BYTES + 1 - n))
            except OSError as e:
                raise Refused("Stopped before planning: %s couldn't be read (%s)." % (IGNORE_FILE, e.strerror or e), 1)
            if not b:
                break
            need = MAX_IGNORE_LINES - newlines         # (0 once the limit is reached: then any byte is too many)
            if b.count(b"\n") < need:
                newlines += b.count(b"\n")
            else:
                j = -1
                for _ in range(need):
                    j = b.find(b"\n", j + 1)
                if j + 1 < len(b):
                    raise too_many
                newlines = MAX_IGNORE_LINES
            data.append(b)
            n += len(b)
        if n > MAX_IGNORE_BYTES:
            raise Refused("Stopped before planning: %s is over 1 MiB (the limit)." % IGNORE_FILE, 1)
        st2 = os.fstat(fd)
        if (st2.st_size, st2.st_mtime_ns, st2.st_ctime_ns, st2.st_ino, st2.st_dev) != before or n != st.st_size:
            raise Refused("Stopped before planning: %s couldn't be read (it changed while being read)." % IGNORE_FILE, 1)
        # (lines end at LF only, as counted above: one CR just before an LF is dropped, so CRLF files read the same;
        # any other CR, a lone one or one ending a last line with no LF, is part of its line: §4.4)
        try:
            text = b"".join(data).decode("utf-8")      # (strict: a rule changed by decoding would silently match nothing)
        except UnicodeDecodeError:
            raise Refused("Stopped before planning: %s couldn't be read (it isn't UTF-8 text)." % IGNORE_FILE, 1)
        lines = text.split("\n")
        last = lines.pop()                              # (what follows the last LF: "" if the file ends in one)
        lines = [line[:-1] if line.endswith("\r") else line for line in lines]
        if last:
            lines.append(last)
        return lines
    finally:
        os.close(fd)


_NOT_PLAIN = ("Stopped before planning: %s isn't a plain file (a link, folder or special file has that name). Replace it "
              "with a plain file, or remove it." % IGNORE_FILE)


# ---------------------------------------------------------------------------- the walk

def _units(s):
    return len(s.encode("utf-16-le")) // 2


_CONTROL = re.compile("[\u0000-\u001f\u007f]")


def workspace_refuses(rel, workspace_path):
    """Why the workspace would refuse `workspace_path/rel` (paths.ts normPath), or None."""
    full = workspace_path.rstrip("/") + "/" + rel
    if _units(full) > WS_MAX_PATH:
        return "a workspace path is at most %d characters" % WS_MAX_PATH
    names = full.strip("/").split("/")
    if len(names) > WS_MAX_DEPTH:
        return "a workspace path is at most %d folders deep" % WS_MAX_DEPTH
    for n in names:
        if n in ("", ".", ".."):
            return "not a name in a path"
        if _units(n) > WS_MAX_NAME:
            return "a name is at most %d characters" % WS_MAX_NAME
        if _CONTROL.search(n):
            return "a name can't hold control characters"
    return None


def _ascii_swap(name):
    return "".join(c.swapcase() if c.isascii() else c for c in name)


#: the other letters NTFS, exFAT, HFS+ and APFS all pair (their tables compared): Latin, Greek, Cyrillic, Armenian. Not
#: Georgian, Cherokee or the later Cyrillic and Latin ones: some of the four have no pairs for those
_PAIRED = (("\u00c0", "\u017e"), ("\u0386", "\u03ce"), ("\u0400", "\u0481"), ("\u0531", "\u0586"))


def _pair_swap(name):
    """`name` with each _PAIRED letter that has a one-to-one partner in the other case swapped (not sharp s, dotless i)."""
    return "".join(o if len(o) == 1 and o.swapcase() == c and any(a <= c <= b for a, b in _PAIRED) else c
                   for c in name for o in (c.swapcase(),))


def _case_insensitive(root_fd, names):
    """Whether this filesystem matches names without regard to case, found without writing anything (so `--dry-run`
    writes nothing): an existing name with letters, looked up with its case swapped, names the same file. With no such
    name, the platform's default (macOS: insensitive). So on Linux, a case-insensitive filesystem (exFAT on a USB
    drive, ext4 casefold) with no top-level name that has letters is taken as case-sensitive: two workspace names that
    differ only in case aren't then listed as a clash, and the second download's no-replace install refuses instead
    (§4.1), so nothing is overwritten.
    Only letters every such filesystem pairs are swapped (#14514: `Straße` was looked up as `sTRASSE`, which NTFS doesn't
    match, so it read as case-sensitive): the ASCII letters of any name first, then _PAIRED ones."""
    for swap in (_ascii_swap, _pair_swap):
        for n in names:
            s = swap(n)
            if s == n:
                continue
            try:
                a = os.stat(n, dir_fd=root_fd, follow_symlinks=False)
                b = os.stat(s, dir_fd=root_fd, follow_symlinks=False)
            except OSError:
                return False                # the swapped name isn't there: this filesystem tells case apart
            return (a.st_ino, a.st_dev) == (b.st_ino, b.st_dev)
    return sys.platform == "darwin"


def _drop_renamed(out, inodes):
    """A file (or its folder) renamed only in case during the walk can be listed under both names: one file, though the
    plan takes two names here as two files (plan._keys). Both are skipped as changed, and the next run reads the one. Of
    what isn't synced (`names`; `inodes`: path -> its device and inode), the name met last is kept."""
    last = {}
    for p in list(out.names):
        k = (inodes[p], _name_key(p))
        if k in last:
            del out.names[last[k]]
        last[k] = p
    seen = {}
    for p, f in out.files.items():
        seen.setdefault((f.dev, f.ino, _name_key(p)), []).append(p)
    for g in seen.values():
        if len(g) > 1:
            for p in g:
                del out.files[p]
                out.skipped.append((p, CHANGED))


def _hash(dir_fd, name, st):
    """The SHA-256 of `name` in `dir_fd`, read through a no-follow handle checked to be the file just stated, reading
    never more than its stated size + 1 byte: a file that grew, shrank or changed while it was read is refused."""
    # (O_NONBLOCK: a file swapped for a FIFO after its stat can't hang the open; regular files ignore the flag)
    fd = os.open(name, os.O_RDONLY | os.O_NONBLOCK | _NOFOLLOW | _CLOEXEC, dir_fd=dir_fd)
    try:
        st2 = os.fstat(fd)
        if not stat.S_ISREG(st2.st_mode) or (st2.st_ino, st2.st_dev) != (st.st_ino, st.st_dev):
            raise OSError(errno.ESTALE, "changed while it was read")
        h, n = hashlib.sha256(), 0
        while True:
            # (never past the stated size + 1 byte: one extra byte says it grew, and the check below refuses it)
            b = os.read(fd, min(HASH_CHUNK, st.st_size + 1 - n))
            if not b:
                break
            n += len(b)
            h.update(b)
        st3 = os.fstat(fd)
        if n != st.st_size or (st3.st_size, st3.st_mtime_ns, st3.st_ctime_ns) != (st.st_size, st.st_mtime_ns,
                                                                                  st.st_ctime_ns):
            raise OSError(errno.ESTALE, "changed while it was read")
        return h.hexdigest()
    finally:
        os.close(fd)


def scan(root, workspace_path="/", known=None, limits=None, probe=True):
    """Walk LOCAL_DIR (`root`, the Root `refuse_overlap` returned), read-only but for its clock probe, depth first. `known`: NFC relative
    path -> (stat key, sha256) from the base, for the hashing shortcut. `limits` overrides the bounds (tests). Raises
    TooMany past the entries or files bound, and Refused if LOCAL_DIR changed since it was accepted or its
    .sagebrushignore can't be read. `probe=False`: nothing at all is written (not even the clock probe), and so no
    file's key may be recorded (all racy): for a scan whose result isn't applied."""
    lim = dict(entries=MAX_ENTRIES, depth=MAX_DEPTH, files=MAX_FILES, path_bytes=MAX_PATH_BYTES,
               file_bytes=MAX_FILE_BYTES)
    lim.update(limits or {})
    known = known or {}
    clocks = {}                     # st_dev -> its filesystem's time, probed before its first file is read (`racy`)
    kept = {}                       # st_dev -> whether a key may be kept on its filesystem (`keys_kept`)

    def clock(dev, dfd):
        return _clock(clocks, dev, dfd, probe)
    out = ScanResult()
    visited = [0]
    top_names = []
    inodes = {}                     # path -> (st_dev, st_ino) of what goes in out.names
    shown = _home_short(root.path)

    clashes = set()                 # NFC paths with two spellings here: neither is synced, nor anything under them
    spelled = {}                    # NFC path -> the on-disk spelling first seen

    def clash(rel):
        """A second spelling of `rel` (as NFC): drop what the first one brought, and list both."""
        clashes.add(rel)
        for d in (out.files, out.folders):
            for p in [p for p in d if p == rel or p.startswith(rel + "/")]:
                del d[p]
        out.names.setdefault(rel, False)                # (a file that was kept left it: the name is still in use)
        out.skipped.append((rel, NFC_CLASH))
        out.skipped.append((rel, NFC_CLASH))

    def unlistable(rel_dir, err):
        """A folder whose listing failed, at its start or partway: skipped whole (listed once as `folder/`, and
        whatever it already added dropped), so the plan leaves everything under it alone (§2.2, §4.4). LOCAL_DIR
        itself unlistable stops the run: with nothing read, every recorded file would look deleted here."""
        if not rel_dir:
            raise Refused("Stopped before planning: %s couldn't be listed (%s)." % (shown, err.strerror or err), 1)
        for p in [p for p in out.files if p.startswith(rel_dir + "/")]:
            del out.files[p]
        out.skipped[:] = [(p, why) for p, why in out.skipped if not p.startswith(rel_dir + "/")]
        out.skipped.append((rel_dir + "/", UNREADABLE))

    def walk(dfd, rel_dir, raw_dir, depth, ignore):
        # (streamed: nothing is sorted and no folder's listing is held; a subfolder is entered as soon as it is read,
        # while this folder's listing waits, so the open handles are one per level of the current path)
        try:
            it = os.scandir(dfd)
        except OSError as err:
            unlistable(rel_dir, err)
            return
        with it:
            while True:
                try:
                    e = next(it)
                except StopIteration:
                    break
                except OSError as err:
                    unlistable(rel_dir, err)
                    return
                visited[0] += 1
                if visited[0] > lim["entries"]:
                    raise TooMany("Stopped before planning: %s has more than %s entries (the limit for one sync)."
                                  % (shown, format(lim["entries"], ",")))
                entry(dfd, e.name, rel_dir, raw_dir, depth, ignore)

    def entry(dfd, name, rel_dir, raw_dir, depth, ignore):
        if depth == 0:
            top_names.append(name)
        nfc = unicodedata.normalize("NFC", name)
        rel = rel_dir + "/" + nfc if rel_dir else nfc
        raw = raw_dir + "/" + name if raw_dir else name
        if rel in clashes:
            return
        if rel in spelled and spelled[rel] != raw:
            clash(rel)
            return
        spelled[rel] = raw
        try:
            st = os.stat(name, dir_fd=dfd, follow_symlinks=False)
        except OSError:
            out.skipped.append((rel, UNREADABLE))
            out.names[rel], inodes[rel] = False, rel        # (what it is isn't known, only that the name is in use)
            return
        is_dir = stat.S_ISDIR(st.st_mode)
        # (taken out again if it is a file that is kept)
        out.names[rel], inodes[rel] = is_dir, (st.st_dev, st.st_ino)
        if name.startswith(TMP_PREFIX) and stat.S_ISREG(st.st_mode):
            out.temps.append(raw)
        if _DEFAULTS.ignored(rel, is_dir) or ignore.ignored(rel, is_dir):
            out.skipped.append((rel + ("/" if is_dir else ""), IGNORED))
            return
        if stat.S_ISLNK(st.st_mode):
            out.skipped.append((rel, SYMLINK))
            return
        if len(rel.encode("utf-8")) > lim["path_bytes"]:
            out.skipped.append((rel, TOO_LONG))
            return
        if is_dir:
            if depth + 1 > lim["depth"]:
                out.skipped.append((rel + "/", TOO_DEEP))
                return
            try:
                sub = os.open(name, _DIR_FLAGS, dir_fd=dfd)
            except OSError:
                out.skipped.append((rel + "/", UNREADABLE))
                return
            out.folders[rel] = raw
            try:
                walk(sub, rel, raw, depth + 1, ignore)
            finally:
                os.close(sub)
            return
        if not stat.S_ISREG(st.st_mode):
            out.skipped.append((rel, SPECIAL))
            return
        if workspace_refuses(rel, workspace_path):
            out.skipped.append((rel, NAME_REFUSED))
            return
        if st.st_size > lim["file_bytes"]:
            out.skipped.append((rel, TOO_BIG))
            return
        if len(out.files) >= lim["files"]:
            raise TooMany("Stopped before planning: %s has more than %s files (the limit for one sync)."
                          % (shown, format(lim["files"], ",")))
        key = (st.st_size, st.st_mtime_ns, st.st_ctime_ns, st.st_ino, st.st_dev)
        t0 = clock(st.st_dev, dfd)
        k = known.get(rel)
        if st.st_dev not in kept:
            kept[st.st_dev] = keys_kept(st.st_dev)
        # (on an UNKEYED_FS even a key a base kept before #6649 isn't trusted)
        if k is not None and tuple(k[0]) == key and kept[st.st_dev]:
            sha = k[1]
        else:
            try:
                sha = _hash(dfd, name, st)
            except OSError as err:
                out.skipped.append((rel, CHANGED if err.errno == errno.ESTALE else UNREADABLE))
                return
            out.hashed += 1
        del out.names[rel]
        out.files[rel] = LocalFile(sha, *key, raw=raw,
                                   racy=racy(st.st_mtime_ns, st.st_ctime_ns, t0) or not kept[st.st_dev])

    root_fd = open_root(root)
    try:
        walk(root_fd, "", "", 0, Ignore(read_ignore_file(root_fd)))
        out.case_insensitive = _case_insensitive(root_fd, top_names)
        if out.case_insensitive:
            _drop_renamed(out, inodes)
    finally:
        os.close(root_fd)
    return out
