"""copyfile, movefile, fileattrib and recycle: a person's own files, changed only as the command says.

The rules are those of the functions' documentation pages.  Everything that can be known to fail is checked for every
source before the first file is touched (_check_copies, _may_move)."""

import _fs
import errno as _errno
import os as _os
import shutil as _shutil

import _matlab as _m
from _matlab import Char, Struct, _err, _istext, _text
from _matlab_fn import bi
from _matlab_fn._files import expand, full, identity, name_of, option, real

_W = 0o222


class _Failed(Exception):
    """why an item was not copied, moved or changed"""


def _why(e):
    return str(e) if isinstance(e, _Failed) else (getattr(e, "strerror", None) or str(e))


def _no_latex(name):
    if _m._latex[0]:
        raise _err("%s changes files, and code in a LaTeX document can't change files or folders. It works in a .m file "
                   "or a notebook." % name)


def _result(nargout, fname, problems, kind="Failed"):
    """status, message and identifier; without outputs, a failure is an error"""
    text = "\n".join(problems)
    ident = "Sagebrush:%s:%s" % (fname, kind) if problems else ""
    if nargout == 0:
        if problems:
            raise _err(text, ident)
        return _m.NOVAL
    out = [not problems, Char(text), Char(ident)]
    return out[0] if nargout == 1 else out[:nargout]


def _mode(p):
    return _os.stat(p).st_mode & 0o7777


def _read_only(p):
    """whether p is marked read-only, or this person can't write to it"""
    return not _mode(p) & _W or not _os.access(p, _os.W_OK)


class _Opened:
    """a read-only file or folder made writable for the 'f' option, and given its own mode back"""

    def __init__(self, p, force):
        self.p = p if force and _os.path.exists(p) and _read_only(p) else None

    def __enter__(self):
        if self.p is not None:
            self.mode = _mode(self.p)
            _os.chmod(self.p, self.mode | (0o300 if _os.path.isdir(self.p) else 0o200))

    def __exit__(self, *exc):
        if self.p is not None:
            _os.chmod(self.p, self.mode)
        return False


def _same(a, b):
    try:
        return _os.path.samefile(a, b)
    except OSError:
        return False


def _inside(p, folder):
    """whether p, which may not exist yet, is folder or in it"""
    a, d = real(p), real(folder)
    return a == d or a.startswith(d.rstrip("/") + "/")


def _parent(p):
    return _os.path.dirname(p.rstrip("/")) or "."


def _identity(p):
    """what tells the file at p, its links followed, from every other"""
    st = _os.stat(p)
    return identity(st) if st.st_ino else real(p)


def _may_add(folder, force):
    """an error where nothing can be made in, or taken out of, a folder that is there"""
    if not force and _os.path.isdir(folder) and not _os.access(folder, _os.W_OK | _os.X_OK):
        raise _Failed("the folder %s is read-only" % folder)


def _links_in(d):
    """a link in the folder d or below it, or None"""
    for top, dirs, files in _os.walk(d):
        for n in dirs + files:
            if _os.path.islink(_os.path.join(top, n)):
                return _os.path.join(top, n)
    return None


# ---- copying


def _may_copy(src, dst, force):
    """an error where src can't be copied to dst"""
    if not _os.path.isfile(src):
        raise _Failed("it is not a regular file" if _os.path.exists(src) else "it does not exist")
    if _os.path.isdir(dst):
        raise _Failed("%s is a folder" % dst)
    if not _os.path.lexists(dst):
        _may_add(_parent(dst), force)
    elif not _os.path.exists(dst):
        raise _Failed("%s is a link to nothing" % dst)
    elif not _os.path.isfile(dst):
        raise _Failed("%s is not a regular file" % dst)
    elif _same(src, dst):
        raise _Failed("source and destination are the same file")
    elif not force and _read_only(dst):
        raise _Failed("%s is read-only" % dst)
    if not _os.access(src, _os.R_OK):
        raise _Failed("it can't be read")


def _check_copies(pairs, force):
    """what stands in the way of the copies, files into folders below them too: checked before the first is made"""
    problems, files, folders = [], [], {}

    def look(a, b):
        try:
            if not _os.path.isdir(a):
                _may_copy(a, b, force)
                files.append((a, b))
                return
            if _os.path.lexists(b) and not _os.path.isdir(b):
                raise _Failed("%s is not a folder" % b)
            # (two folders into one, which links lead to: what they have in common would be lost)
            d = _identity(b) if _os.path.isdir(b) else real(b)
            if d in folders:
                raise _Failed("%s and %s are the same folder" % (b, folders[d]))
            folders[d] = b
            names = sorted(_os.listdir(a))
            if not _os.path.lexists(b):
                _may_add(_parent(b), force)
        except (OSError, _Failed) as e:
            problems.append("Unable to copy %s: %s." % (a, _why(e)))
            return
        for n in names:
            look(_os.path.join(a, n), _os.path.join(b, n))
    for a, b in pairs:
        look(a, b)
    # (a destination that is a link, or has another name: to a file that is copied too, or written to already)
    over = [(a, b, _identity(b)) for a, b in files if _os.path.exists(b)]
    if over:
        sources = {_identity(a): a for a, _ in files}
        written = {}
        for a, b, i in over:
            if i in sources:
                problems.append("Unable to copy %s: %s is the same file as %s, which is copied too." % (a, b, sources[i]))
            elif i in written:
                problems.append("Unable to copy %s: %s and %s are the same file." % (a, b, written[i]))
            written[i] = b
    return problems


def _copy_file(src, dst, force):
    """the contents, and the time of the last change; a new file gets the source's permissions, one that was there
    keeps its own"""
    _may_copy(src, dst, force)
    new = not _os.path.lexists(dst)
    # (read before the destination is opened, which empties it)
    with open(src, "rb"):
        pass
    with _Opened(_parent(dst), force and new), _Opened(dst, force):
        _shutil.copyfile(src, dst)
        st = _os.stat(src)
        _os.utime(dst, ns=(st.st_atime_ns, st.st_mtime_ns))
        if new:
            _os.chmod(dst, _mode(src))


def _copy_tree(src, dst, force, problems):
    """the contents of the folder src into the folder dst, which is made if it isn't there"""
    names = sorted(_os.listdir(src))
    made = not _os.path.isdir(dst)
    if made:
        if _os.path.lexists(dst):
            raise _Failed("%s is not a folder" % dst)
        with _Opened(_parent(dst), force):
            _os.mkdir(dst)
    with _Opened(dst, force):
        for n in names:
            a, b = _os.path.join(src, n), _os.path.join(dst, n)
            try:
                if _os.path.isdir(a):
                    _copy_tree(a, b, force, problems)
                else:
                    _copy_file(a, b, force)
            except (OSError, _Failed) as e:
                problems.append("Unable to copy %s: %s." % (a, _why(e)))
    if made:
        _os.chmod(dst, _mode(src))


def _cycle(d, above=()):
    """whether a link in d leads back to a folder it is in"""
    r = real(d)
    if r in above:
        return True
    return any(_cycle(_os.path.join(d, n), above + (r,)) for n in _os.listdir(d) if _os.path.isdir(_os.path.join(d, n)))


# ---- the arguments of both


def _plan(fname, args, linkname):
    """(sources, destination, whether they go into it, force, the link option) from the arguments"""
    args = list(args)
    link = None
    for k in range(1, len(args)):
        if _istext(args[k]) and _text(args[k]).lower() == linkname.lower() and len(args) >= k + 2:
            if len(args) != k + 2:
                raise _err("%s: %s and its value come last." % (fname, linkname))
            link = option(args[k + 1], fname, linkname,
                          ("osdefault", "preserve", "resolve") if fname == "copyfile" else ("preserve", "resolve"))
            args = args[:k]
            break
    if not args:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    if len(args) > 3:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    force = False
    if len(args) == 3:
        if not _istext(args[2]) or _text(args[2]) != "f":
            raise _err("%s: the third input can only be 'f'." % fname)
        force = True
    source = name_of(args[0], fname, "source")
    dest = name_of(args[1], fname, "destination") if len(args) > 1 else "."
    if not source or not dest:
        raise _err("%s: a file name can't be empty." % fname)
    if "*" in dest:
        raise _err("%s: the destination can't contain a wildcard (%s)." % (fname, dest))
    return source, dest, force, link


def _targets(fname, source, dest):
    """[(source, target)], and whether the destination is a folder to make; _Failed before anything is touched"""
    found = expand(source, fname)
    if not found:
        raise _Failed("No file or folder fits '%s'." % source)
    wild = "*" in source
    isdir = _os.path.isdir(dest)
    if len(found) == 1 and not isdir:
        if wild and not _os.path.lexists(dest):
            raise _err("%s: '%s' fits only %s, and whether '%s' is then its new name or a new folder for it is not "
                       "documented: make the folder first, or give the name without a wildcard."
                       % (fname, source, found[0], dest))
        if dest.endswith("/") and not _os.path.isdir(found[0]):
            raise _Failed("The folder '%s' does not exist." % dest)
        return [(found[0], dest.rstrip("/") or "/")], False
    if len(found) > 1 and not isdir and _os.path.lexists(dest):
        raise _Failed("Unable to put %d items into '%s': it is not a folder." % (len(found), dest))
    out, seen = [], {}
    for p in found:
        base = _os.path.basename(full(p))
        if base in seen:
            # (the second would replace the first)
            raise _Failed("Both '%s' and '%s' would become '%s'." % (seen[base], p, _os.path.join(dest, base)))
        seen[base] = p
        out.append((p, _os.path.join(dest, base)))
    return out, not isdir


def _fresh(pairs):
    """the destinations of several items that aren't there yet"""
    return {b for _, b in pairs if not _os.path.lexists(b)} if len(pairs) > 1 else ()


def _still(b, fresh):
    """an error where an item before made b, as on a disk that takes X.txt and x.txt for one name"""
    if b in fresh and _os.path.lexists(b):
        raise _Failed("another item was already put at %s" % b)


@bi("copyfile")
def copyfile_(nargout, *args):
    """copyfile(source, destination, 'f'): a file, a folder's contents, or all that a wildcard fits, copied; status, msg
    and msgID tell how it went"""
    _no_latex("copyfile")
    if nargout > 3:
        raise _err("Too many output arguments.", "MATLAB:maxlhs")
    source, dest, force, link = _plan("copyfile", args, "CopyLinkBehavior")
    if link == "preserve":
        raise _err('copyfile: CopyLinkBehavior="preserve" is not supported in Sagebrush, which can\'t make symbolic links.')
    try:
        if "*" not in source and _os.path.isdir(source):
            # (a folder: its contents go into the destination)
            pairs, make = [(source, dest)], False
        else:
            pairs, make = _targets("copyfile", source, dest)
        for a, b in pairs:
            if not _os.path.isdir(a):
                continue
            if _inside(b, a):
                raise _Failed("Unable to copy the folder '%s' into itself." % a)
            if link is None or link == "osdefault":
                p = _links_in(a)
                if p is not None:
                    raise _err('copyfile: the folder has a symbolic link in it (%s), and what the system\'s default does '
                               'with it is not documented: CopyLinkBehavior="resolve" copies what links lead to.' % p)
            elif _cycle(a):
                raise _Failed("A symbolic link in '%s' leads back to a folder it is in." % a)
        problems = _check_copies(pairs, force)
        if problems:
            return _result(nargout, "copyfile", problems)
        fresh = _fresh(pairs)
        if make:
            with _Opened(_parent(dest), force):
                _os.mkdir(dest)
    except (OSError, _Failed) as e:
        return _result(nargout, "copyfile", [_why(e) if isinstance(e, _Failed) else "Unable to copy '%s': %s." % (source, _why(e))])
    for a, b in pairs:
        try:
            _still(b, fresh)
            if _os.path.isdir(a):
                _copy_tree(a, b, force, problems)
            else:
                _copy_file(a, b, force)
        except (OSError, _Failed) as e:
            problems.append("Unable to copy %s: %s." % (a, _why(e)))
    _m._refresh_path()
    return _result(nargout, "copyfile", problems)


# ---- moving


def _other_spelling(src, dst):
    """whether dst names the very entry src in its folder, on a disk that takes Name and name for one: then no entry is
    spelled as dst is"""
    if real(_parent(src)) != real(_parent(dst)):
        return False
    return _os.path.basename(dst) not in _os.listdir(_parent(dst))


def _may_move(src, dst, force):
    """an error where src can't be moved to dst"""
    if _os.path.isdir(src) and not _os.path.islink(src) and _inside(dst, src) and not _same(src, dst):
        raise _Failed("a folder can't be moved into itself")
    if _os.path.lexists(dst):
        if _same(src, dst):
            # (two names of one file, by a link: the file would be lost to a link to itself)
            if not _other_spelling(src, dst):
                raise _Failed("source and destination are the same")
        else:
            if _os.path.isdir(dst) and not _os.path.islink(dst):
                raise _Failed("there is already a folder %s" % dst)
            if _os.path.isdir(src):
                raise _Failed("there is already a file %s" % dst)
            if not _os.path.exists(dst):
                raise _Failed("%s is a link to nothing" % dst)
            if not force and _read_only(dst):
                raise _Failed("%s is read-only" % dst)
    _may_add(_parent(src), False)
    _may_add(_parent(dst), force)
    # (a folder's own entry for the folder it is in changes)
    if _os.path.isdir(src) and not _os.path.islink(src) and real(_parent(src)) != real(_parent(dst)):
        _may_add(src, False)


def _links(p):
    """p if it is a link, and the links in a folder p and below it"""
    if _os.path.islink(p):
        yield p
    elif _os.path.isdir(p):
        for n in sorted(_os.listdir(p)):
            yield from _links(_os.path.join(p, n))


def _entry(p):
    """p's place: its folder with links followed, and its own name"""
    return _os.path.join(real(_parent(p)), _os.path.basename(p.rstrip("/")))


def _keep_targets(src, moves):
    """an error where a link that src is, or has in it, would lead elsewhere from its new place: its target is written
    relative to the folder it is in.  moves: {old place: new place} of all that is moved, targets among them"""
    old = _entry(src)
    new = moves[old]
    if old == new:
        return

    def after(q):
        for a, b in moves.items():
            if q == a or q.startswith(a + "/"):
                return b + q[len(a):]
        return q
    for p in _links(src):
        t = _fs.readlink(p)
        if t is None:
            raise _Failed("where the link %s leads can't be read" % p)
        if t.startswith("/"):
            continue
        at = old + p[len(src):]
        was, now = (_os.path.normpath(_os.path.join(_os.path.dirname(q), t)) for q in (at, new + p[len(src):]))
        if now != after(was) and not (after(was) == was and _os.path.exists(p) and _same(p, now)):
            raise _Failed("the link %s leads to %s, relative to the folder it is in, and would lead elsewhere from its new "
                          "place" % (p, t))


def _check_moves(pairs, dest, force):
    """what stands in the way of the moves, checked before the first is made"""
    problems = []
    moves = {_entry(a): _entry(b) for a, b in pairs}
    for a, b in pairs:
        try:
            _may_move(a, b, force)
            _keep_targets(a, moves)
            to = _parent(b) if _os.path.isdir(_parent(b)) else _parent(dest)
            if _os.path.isdir(to) and _os.lstat(a).st_dev != _os.stat(to).st_dev:
                # (to another file system: a copy)
                if _os.path.islink(a) or _os.path.isdir(a) and _links_in(a) is not None:
                    raise _Failed(_LINK_ACROSS)
                problems += _check_copies([(a, b + ".moving")], force)
        except (OSError, _Failed) as e:
            problems.append("Unable to move %s: %s." % (a, _why(e)))
    return problems


def _move(src, dst, force):
    _may_move(src, dst, force)
    keep = _mode(dst) if _os.path.exists(dst) and not _same(src, dst) and _read_only(dst) else None
    with _Opened(_parent(dst), force):
        try:
            _os.rename(src, dst)
        except OSError as e:
            if e.errno != _errno.EXDEV:
                raise
            _move_across(src, dst)
        if keep is not None:
            _os.chmod(dst, keep)


_LINK_ACROSS = "moving a symbolic link to another file system is not supported in Sagebrush"


def _move_across(src, dst):
    """to another file system: a copy, complete before the source goes"""
    if _os.path.islink(src) or _os.path.isdir(src) and _links_in(src) is not None:
        raise _Failed(_LINK_ACROSS)
    tmp = dst + ".moving"
    while _os.path.lexists(tmp):
        tmp += "_"
    problems = []
    try:
        if _os.path.isdir(src):
            _copy_tree(src, tmp, False, problems)
        else:
            _copy_file(src, tmp, False)
        if problems:
            raise _Failed(problems[0])
        _os.replace(tmp, dst)
    except BaseException:
        if _os.path.isdir(tmp):
            _shutil.rmtree(tmp, ignore_errors=True)
        elif _os.path.lexists(tmp):
            _os.remove(tmp)
        raise
    if _os.path.isdir(src):
        _shutil.rmtree(src)
    else:
        _os.remove(src)


@bi("movefile")
def movefile_(nargout, *args):
    """movefile(source, destination, 'f'): a file or folder, or all that a wildcard fits, moved or renamed; status, msg
    and msgID tell how it went"""
    _no_latex("movefile")
    if nargout > 3:
        raise _err("Too many output arguments.", "MATLAB:maxlhs")
    source, dest, force, link = _plan("movefile", args, "MoveLinkBehavior")
    if link == "resolve":
        raise _err('movefile: MoveLinkBehavior="resolve" is not supported in Sagebrush: move the link\'s target by its name.')
    source = source.rstrip("/") or "/"
    try:
        pairs, make = _targets("movefile", source, dest)
        for a, b in pairs:
            # (a folder among them that is the destination, or holds it, before anything has moved)
            if _os.path.isdir(a) and not _os.path.islink(a) and _inside(b, a) and not _same(a, b):
                raise _Failed("Unable to move the folder '%s' into itself." % a)
        problems = _check_moves(pairs, dest, force)
        if problems:
            return _result(nargout, "movefile", problems)
        fresh = _fresh(pairs)
        if make:
            with _Opened(_parent(dest), force):
                _os.mkdir(dest)
    except (OSError, _Failed) as e:
        return _result(nargout, "movefile", [_why(e) if isinstance(e, _Failed) else "Unable to move '%s': %s." % (source, _why(e))])
    for a, b in pairs:
        try:
            _still(b, fresh)
            _move(a, b, force)
        except (OSError, _Failed) as e:
            problems.append("Unable to move %s: %s." % (a, _why(e)))
    _m._refresh_path()
    return _result(nargout, "movefile", problems)


# ---- fileattrib

_FIELDS = ["Name", "archive", "system", "hidden", "directory", "UserRead", "UserWrite", "UserExecute", "GroupRead",
           "GroupWrite", "GroupExecute", "OtherRead", "OtherWrite", "OtherExecute"]


def _attributes(p):
    st = _os.stat(p).st_mode
    nan = float("nan")
    v = [Char(full(p)), nan, nan, nan, float(_os.path.isdir(p))] + [float(st >> k & 1) for k in range(8, -1, -1)]
    return dict(zip(_FIELDS, v))


def _changes(text, users):
    """(the bits to set, the bits to clear)"""
    who = 0
    for c in users:
        if c == " ":
            continue
        if c not in "augo":
            raise _err("fileattrib: the users are 'a' (all), 'u' (the owner), 'g' (the group) and 'o' (others), not '%s'." % users)
        who |= {"a": 0o111, "u": 0o100, "g": 0o010, "o": 0o001}[c]
    # (none named: the owner, the narrowest change)
    who = who or 0o100
    on = off = 0
    words = text.split()
    for w in words:
        if len(w) != 2 or w[0] not in "+-" or w[1] not in "wx":
            return None
        bits = who * (2 if w[1] == "w" else 1)
        if w[0] == "+":
            on |= bits
        else:
            off |= bits
    return (on, off) if words and not on & off else None


def _change(p, on, off, deep, problems):
    """the permissions of p, and with deep of all below it (links are left as they are): what is given before going
    in, what is taken after coming out"""
    try:
        if on:
            _os.chmod(p, _mode(p) | on)
        if deep and _os.path.isdir(p):
            for n in sorted(_os.listdir(p)):
                q = _os.path.join(p, n)
                if not _os.path.islink(q):
                    _change(q, on, off, True, problems)
        if off:
            _os.chmod(p, _mode(p) & ~off)
    except OSError as e:
        problems.append("Unable to change %s: %s." % (p, _why(e)))


@bi("fileattrib")
def fileattrib_(nargout, *args):
    """[status, values] = fileattrib(name): a file's or folder's attributes; [status, msg, msgID] = fileattrib(name,
    attribs, users, 's') sets them ('+w', '-w', '+x', '-x')"""
    if len(args) > 4:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    if nargout > 3:
        raise _err("Too many output arguments.", "MATLAB:maxlhs")
    name = name_of(args[0], "fileattrib") if args else "."
    found = expand(name, "fileattrib")
    if len(args) > 1:
        _no_latex("fileattrib")
    missing = ["No file or folder fits '%s'." % name]
    if len(args) < 2:
        problems = [] if found else missing
        try:
            items = [_attributes(p) for p in found]
        except OSError as e:
            problems = ["Unable to read the attributes of '%s': %s." % (name, _why(e))]
        if problems:
            return _result(nargout, "fileattrib", problems)
        s = Struct(items, (1, len(items)), list(_FIELDS))
        return s if nargout == 0 else True if nargout == 1 else [True, s, Char("")][:nargout]
    for a in args[1:]:
        if not _istext(a):
            raise _err("fileattrib: the attributes, the users and 's' must be text.")
    if len(args) == 4 and _text(args[3]) not in ("s", ""):
        raise _err("fileattrib: the fourth input can only be 's'.")
    c = _changes(_text(args[1]), _text(args[2]) if len(args) > 2 else "")
    if c is None:
        # (the message and identifier of the page; archive, hidden and system are attributes of Windows)
        msg, ident = "Illegal file mode characters on the current platform.", "MATLAB:FILEATTRIB:ModeSyntaxError"
        if nargout == 0:
            raise _err(msg, ident)
        return False if nargout == 1 else [False, Char(msg), Char(ident)][:nargout]
    problems = [] if found else missing
    for p in found:
        _change(p, c[0], c[1], len(args) == 4 and _text(args[3]) == "s", problems)
    return _result(nargout, "fileattrib", problems)


# ---- recycle

_trash_folder = [None]


def _to_trash(p):
    """delete's step for one file while recycling is on: into a folder MATLAB_Files_... of the temporary folder"""
    if _os.path.isdir(p) and not _os.path.islink(p):
        raise IsADirectoryError(_errno.EISDIR, "Is a directory", p)
    _os.lstat(p)
    import time
    d = _trash_folder[0]
    base = _os.path.basename(p)
    if d is None or not _os.path.isdir(d) or _os.path.lexists(_os.path.join(d, base)):
        # (never over a file recycled before: another folder)
        top = _text(_m._B["tempdir"].call(1, []))
        stem = _os.path.join(top, "MATLAB_Files_" + time.strftime("%d-%b-%Y_%H-%M-%S", time.localtime()))
        d, k = stem, 1
        while True:
            try:
                _os.mkdir(d, 0o700)
                break
            except FileExistsError:
                k += 1
                d = "%s_%d" % (stem, k)
        _trash_folder[0] = d
    try:
        _move(p, _os.path.join(d, base), False)
    except _Failed as e:
        raise OSError(_errno.EIO, str(e), p)


@bi("recycle")
def recycle_(nargout, *args):
    """state = recycle: whether delete keeps the files it removes ('on') or not ('off'); previous = recycle(state) sets it"""
    if len(args) > 1:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    old = "on" if _m._remove[0] is _to_trash else "off"
    if not args:
        return Char(old)
    new = option(args[0], "recycle", "the state", ("on", "off"))
    _m._remove[0] = _to_trash if new == "on" else _os.remove
    return Char(old) if nargout >= 1 else _m.NOVAL
