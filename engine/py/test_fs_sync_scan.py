#!/usr/bin/env python3
"""fs-sync's read-only scan (sagebrush/fs_sync/scan.py; design/fs-sync.md §1, §4.1, §4.4, §4.5): the refusals before
anything, links never followed, special files, ignore rules, the workspace's name rules, NFC clashes, the bounds, the
hashing shortcut and its ctime guard, and that a scan changes nothing."""

import hashlib
import os
import resource
import shutil
import stat
import tempfile
import time
import unicodedata

from sagebrush.fs_sync import scan as S


def sha(b):
    return hashlib.sha256(b).hexdigest()


def tree(root, files):
    for rel, data in files.items():
        p = os.path.join(root, rel)
        os.makedirs(os.path.dirname(p), exist_ok=True)
        with open(p, "wb") as f:
            f.write(data)


def snapshot(root):
    """Everything about the tree a scan could change: names, kinds, sizes, mtimes, ctimes."""
    out = []
    for d, dirs, files in os.walk(root, followlinks=False):
        for n in sorted(dirs + files):
            st = os.lstat(os.path.join(d, n))
            out.append((os.path.relpath(os.path.join(d, n), root), st.st_mode, st.st_size, st.st_mtime_ns, st.st_ctime_ns))
    st = os.lstat(root)
    return sorted(out), (st.st_mtime_ns, st.st_ctime_ns)


def tmp():
    return tempfile.mkdtemp(prefix="sb-fs-scan-")


def test_refuse_overlap():
    base = tmp()
    try:
        state, config, work = (os.path.join(base, x) for x in ("state/sagebrush/fs-sync", "config/sagebrush/fs-sync", "work"))
        for d in (state, config, work):
            os.makedirs(d)
        assert S.refuse_overlap(work, [config, state]).path == os.path.realpath(work)
        for bad, word in ((state, "inside"), (os.path.join(base, "state"), "contains"), (base, "contains"),
                          (config, "inside")):
            try:
                S.refuse_overlap(bad, [config, state])
                raise AssertionError("not refused: %s" % bad)
            except S.Refused as e:
                assert e.code == 2 and ("it is %s fs-sync's own files" % word in e.message or
                                        "it %s fs-sync's own files" % word in e.message), e.message
        os.makedirs(os.path.join(state, "trash"))
        try:
            S.refuse_overlap(os.path.join(state, "trash"), [config, state])
            raise AssertionError("trash not refused")
        except S.Refused as e:
            assert e.message == "%s can't be synced: it is inside fs-sync's own files. Choose a folder outside %s." % (
                S._home_short(os.path.realpath(os.path.join(state, "trash"))), S._home_short(os.path.realpath(state))), e.message
        # a symlink into fs-sync's own folder is resolved first
        link = os.path.join(base, "innocent")
        os.symlink(state, link)
        try:
            S.refuse_overlap(link, [config, state])
            raise AssertionError("a link into the state folder was not refused")
        except S.Refused as e:
            assert e.code == 2
        # fs-sync's own folder named through a symlink is resolved too
        cfg_link = os.path.join(base, "cfg-link")
        os.symlink(config, cfg_link)
        try:
            S.refuse_overlap(config, [cfg_link, state])
            raise AssertionError("the config folder named through a link was not refused")
        except S.Refused as e:
            assert e.code == 2
        # not a folder
        try:
            S.refuse_overlap(os.path.join(base, "missing"), [config, state])
            raise AssertionError("a missing folder was accepted")
        except S.Refused as e:
            assert e.code == 2 and "isn't a folder" in e.message
    finally:
        shutil.rmtree(base)


def test_refuse_platform():
    saved = os.name
    try:
        S.refuse_platform()                         # here: no refusal
        os.name = "nt"
        try:
            S.refuse_platform()
            raise AssertionError("native Windows was not refused")
        except S.Refused as e:
            assert e.code == 2 and e.message == "fs-sync doesn't run on native Windows yet. Use it from WSL (Windows Subsystem for Linux)."
    finally:
        os.name = saved


def test_scan_files_links_specials():
    root, outside = tmp(), tmp()
    try:
        tree(root, {"a.txt": b"one", "d/b.bin": b"\x00two", "d/e/c.md": b"three"})
        tree(outside, {"secret.txt": b"not yours"})
        os.symlink(os.path.join(outside, "secret.txt"), os.path.join(root, "link.txt"))
        os.symlink(outside, os.path.join(root, "linkdir"))
        os.mkfifo(os.path.join(root, "pipe"))
        before = snapshot(root)
        r = S.scan(S.refuse_overlap(root, []), probe=False)
        assert snapshot(root) == before                         # read-only
        assert all(f.racy for f in r.files.values())            # (no clock: no key may be recorded)
        r = S.scan(S.refuse_overlap(root, []))
        files = lambda snap: [e for e in snap[0] if not stat.S_ISDIR(e[1])]
        assert files(snapshot(root)) == files(before)           # (the clock probe: gone; only a folder's times moved)
        assert {p: f.sha256 for p, f in r.files.items()} == {"a.txt": sha(b"one"), "d/b.bin": sha(b"\x00two"), "d/e/c.md": sha(b"three")}, r.files
        skipped = dict(r.skipped)
        assert skipped == {"link.txt": S.SYMLINK, "linkdir": S.SYMLINK, "pipe": S.SPECIAL}, r.skipped
        assert not any("secret" in p for p in r.files) and r.hashed == 3
        f = r.files["a.txt"]
        st = os.lstat(os.path.join(root, "a.txt"))
        assert f.key == (st.st_size, st.st_mtime_ns, st.st_ctime_ns, st.st_ino, st.st_dev)
        assert r.case_insensitive is False                       # (Linux's filesystems tell case apart)
    finally:
        shutil.rmtree(root)
        shutil.rmtree(outside)


def test_ignore_rules():
    root = tmp()
    try:
        tree(root, {".git/config": b"x", "node_modules/m/i.js": b"x", "src/__pycache__/a.pyc": b"x", "x.swp": b"x",
                    "notes.txt~": b"x", "~$doc.docx": b"x", ".DS_Store": b"x", "keep.txt": b"k",
                    "build/out.o": b"x", "src/build/keep.c": b"k", "logs/a.log": b"x", "logs/important.log": b"k",
                    "deep/x/y.tmp": b"x", "top.tmp": b"x", "docs/only/here.md": b"x", "other/docs/only/here.md": b"k",
                    S.IGNORE_FILE: b"# comment\n/build/\n*.log\n!important.log\n**/*.tmp\ndocs/only/\n\n"})
        r = S.scan(S.refuse_overlap(root, []))
        assert sorted(r.files) == sorted(["keep.txt", "src/build/keep.c", "logs/important.log", "other/docs/only/here.md",
                                          S.IGNORE_FILE]), sorted(r.files)
        ign = sorted(p for p, why in r.skipped if why == S.IGNORED)
        assert ".git/" in ign and "node_modules/" in ign and "src/__pycache__/" in ign and "build/" in ign, ign
        assert "docs/only/" in ign and "top.tmp" in ign and "deep/x/y.tmp" in ign and "logs/a.log" in ign, ign
        # the parser on its own
        ig = S.Ignore(["a/**/b", "[!x]y", "\\#lit", "dir/"])
        assert ig.ignored("a/b", False) and ig.ignored("a/q/r/b", False) and not ig.ignored("z/a/b", False)
        assert ig.ignored("zy", False) and not ig.ignored("xy", False)
        assert ig.ignored("dir", True) and not ig.ignored("dir", False)
    finally:
        shutil.rmtree(root)


def test_workspace_name_rules_and_nfc():
    root = tmp()
    try:
        tree(root, {"bad\x01name.txt": b"x"})
        nfd, nfc = unicodedata.normalize("NFD", "é.txt"), unicodedata.normalize("NFC", "é.txt")
        tree(root, {nfd: b"1", nfc: b"2", "ok.txt": b"ok"})
        r = S.scan(S.refuse_overlap(root, []))
        why = dict(r.skipped)
        assert why.get("bad\x01name.txt") == S.NAME_REFUSED, r.skipped
        assert [w for p, w in r.skipped if p == nfc] == [S.NFC_CLASH, S.NFC_CLASH], r.skipped
        assert nfc not in r.files and "ok.txt" in r.files
        # depth: a workspace folder 31 deep leaves room for one level
        assert S.workspace_refuses("a.txt", "/" + "/".join(["d"] * 31)) is None
        assert S.workspace_refuses("x/a.txt", "/" + "/".join(["d"] * 31))
        assert S.workspace_refuses("a" * 256, "/") and S.workspace_refuses("a" * 255, "/") is None
        assert S.workspace_refuses("x" * 1020, "/abc") and not S.workspace_refuses("x" * 250, "/abc")
        # the whole path's limit on its own (names short, depth small): 1,024 characters fit, 1,025 don't
        rel = "/".join(["y" * 250] * 4) + "/"
        assert S.workspace_refuses(rel + "z" * 15, "/abc") is None and len("/abc/" + rel + "z" * 15) == 1024
        assert S.workspace_refuses(rel + "z" * 16, "/abc")
    finally:
        shutil.rmtree(root)


def test_bounds():
    root = tmp()
    try:
        tree(root, {"a/b/c/d.txt": b"deep", "big.bin": b"x" * 2000, "f1.txt": b"1", "f2.txt": b"2"})
        # depth, path length and size: skipped and listed (§4.5), not a stop
        r = S.scan(S.refuse_overlap(root, []), limits={"depth": 2, "file_bytes": 1000})
        why = dict(r.skipped)
        assert why.get("a/b/c/") == S.TOO_DEEP and why.get("big.bin") == S.TOO_BIG, r.skipped
        assert "a/b/c/d.txt" not in r.files and "big.bin" not in r.files
        assert "a/b/c/d.txt" in S.scan(S.refuse_overlap(root, []), limits={"depth": 3}).files     # at the bound
        r = S.scan(S.refuse_overlap(root, []), limits={"path_bytes": 5})
        assert dict(r.skipped).get("big.bin") == S.TOO_LONG, r.skipped
        assert "a/b/c/d.txt" not in S.scan(S.refuse_overlap(root, []), limits={"path_bytes": len("a/b/c/d.txt") - 1}).files
        assert "a/b/c/d.txt" in S.scan(S.refuse_overlap(root, []), limits={"path_bytes": len("a/b/c/d.txt")}).files
        # entries and files: stop before planning (exit 1), the number written as §1.2 does
        for lim, word in (({"entries": 3}, "more than 3 entries"), ({"files": 2}, "more than 2 files"),
                          ({"entries": 6}, "more than 6 entries"), ({"files": 3}, "more than 3 files")):
            try:
                S.scan(S.refuse_overlap(root, []), limits=lim)
                raise AssertionError("no stop at %s" % lim)
            except S.TooMany as e:
                assert e.code == 1 and e.message == "Stopped before planning: %s has %s (the limit for one sync)." % (
                    S._home_short(os.path.realpath(root)), word), e.message
        # at the bounds exactly: no stop (4 files, 7 entries)
        S.scan(S.refuse_overlap(root, []), limits={"files": 4, "entries": 7})
        # thousands separators (the copy review's S1): "1,000", as §1.2 writes "200,000"
        many = tmp()
        try:
            tree(many, {"m/f%04d" % i: b"" for i in range(1001)})
            for lim, word in (({"files": 1000}, "more than 1,000 files"), ({"entries": 1000}, "more than 1,000 entries")):
                try:
                    S.scan(S.refuse_overlap(many, []), limits=lim)
                    raise AssertionError("no stop at %s" % lim)
                except S.TooMany as e:
                    assert word in e.message, e.message
        finally:
            shutil.rmtree(many)
    finally:
        shutil.rmtree(root)


def test_one_handle_per_level():
    # (the sync client review's F1) a folder with many subfolders: open handles stay one per level of the current path, so a low
    # descriptor limit doesn't make subfolders unreadable
    root = tmp()
    soft, hard = resource.getrlimit(resource.RLIMIT_NOFILE)
    try:
        tree(root, {"wide/d%03d/f.txt" % i: b"%d" % i for i in range(120)})
        tree(root, {"deep/" + "/".join("l%d" % i for i in range(30)) + "/end.txt": b"end"})
        # (two descriptors per level: the folder's handle and the copy os.scandir(fd) makes of it; 30 levels plus the
        # root fit in 2 * 31 + a margin, while 120 sibling folders opened at once would not. The limit counts from the
        # highest descriptor already open: under test_pairing.py's runpy, earlier suites hold many.)
        top = max(int(n) for n in os.listdir("/dev/fd"))
        resource.setrlimit(resource.RLIMIT_NOFILE, (top + 1 + 2 * 31 + 16, hard))
        r = S.scan(S.refuse_overlap(root, []))
        resource.setrlimit(resource.RLIMIT_NOFILE, (soft, hard))
        assert not [p for p, why in r.skipped if why == S.UNREADABLE], r.skipped[:5]
        assert len([p for p in r.files if p.startswith("wide/")]) == 120 and any(p.endswith("end.txt") for p in r.files)
    finally:
        resource.setrlimit(resource.RLIMIT_NOFILE, (soft, hard))
        shutil.rmtree(root)


def test_hash_never_blocks():
    # a file swapped for a FIFO between its stat and its open: the open doesn't wait for a writer, and the hash refuses
    root = tmp()
    try:
        p = os.path.join(root, "f")
        tree(root, {"f": b"data"})
        st = os.stat(p)
        os.unlink(p)
        os.mkfifo(p)
        fd = os.open(root, os.O_RDONLY | os.O_DIRECTORY)
        try:
            S._hash(fd, "f", st)
            raise AssertionError("a FIFO was hashed")
        except OSError:
            pass
        finally:
            os.close(fd)
    finally:
        shutil.rmtree(root)


def test_open_root_checks_identity():
    # (the correctness review 1) LOCAL_DIR is opened component by component without following links, and must be the folder accepted
    base = tmp()
    try:
        a, other = os.path.join(base, "a"), os.path.join(base, "other")
        tree(base, {"a/sub/f.txt": b"x", "other/sub/g.txt": b"y"})
        accepted = S.refuse_overlap(os.path.join(a, "sub"), [])
        assert "f.txt" in S.scan(accepted).files
        # an ancestor replaced by a link after the refusal: not followed
        os.rename(a, a + ".moved")
        os.symlink(other, a)
        for fn in (lambda: S.scan(accepted), lambda: S.open_root(accepted)):
            try:
                fn()
                raise AssertionError("an ancestor link was followed")
            except S.Refused as e:
                assert e.code == 2 and "changed while fs-sync was starting" in e.message, e.message
        # the folder itself replaced by another of the same name: its identity differs
        os.unlink(a)
        os.rename(a + ".moved", a)
        # (the old folder kept, renamed, while its replacement is made: deleted first, its inode number could be given
        # straight back, as on CI, and an equal identity is rightly taken as the same folder)
        os.rename(os.path.join(a, "sub"), os.path.join(a, "sub.old"))
        os.makedirs(os.path.join(a, "sub"))
        assert os.stat(os.path.join(a, "sub")).st_ino != os.stat(os.path.join(a, "sub.old")).st_ino
        try:
            S.scan(accepted)
            raise AssertionError("a replaced folder was scanned")
        except S.Refused as e:
            assert e.code == 2
        # an ancestor swapped for a link to the very same folder: the identity matches, but no link is followed
        shutil.rmtree(a)
        tree(base, {"a/sub/f.txt": b"x"})
        accepted = S.refuse_overlap(os.path.join(a, "sub"), [])
        os.rename(a, a + ".moved")
        os.symlink(a + ".moved", a)
        try:
            S.scan(accepted)
            raise AssertionError("an ancestor link to the same folder was followed")
        except S.Refused as e:
            assert e.code == 2
    finally:
        shutil.rmtree(base)


NOT_PLAIN = ("Stopped before planning: .sagebrushignore isn't a plain file (a link, folder or special file has that name). "
             "Replace it with a plain file, or remove it.")


def test_ignore_file_read_safely():
    # (the correctness review 2, the hardening review E3; §4.4's words) absent is no rules; anything else that isn't a plain readable file within
    # the limits stops before planning (exit 1)
    cases = {"link": NOT_PLAIN, "dir": NOT_PLAIN, "fifo": NOT_PLAIN,
             "huge": "Stopped before planning: .sagebrushignore is over 1 MiB (the limit).",
             "lines": "Stopped before planning: .sagebrushignore has more than 10,000 lines (the limit)."}
    if os.geteuid() != 0:
        cases["unreadable"] = "Stopped before planning: .sagebrushignore couldn't be read (Permission denied)."
    for kind, want in cases.items():
        root = tmp()
        try:
            tree(root, {"keep.txt": b"k", "target": b"*.txt\n"})
            p = os.path.join(root, S.IGNORE_FILE)
            if kind == "link":
                os.symlink(os.path.join(root, "target"), p)
            elif kind == "dir":
                os.mkdir(p)
            elif kind == "fifo":
                os.mkfifo(p)
            elif kind == "huge":
                with open(p, "wb") as f:
                    f.write(b"#" * (S.MAX_IGNORE_BYTES + 1))
            elif kind == "lines":
                with open(p, "wb") as f:
                    f.write(b"x\n" * (S.MAX_IGNORE_LINES + 1))
            else:
                with open(p, "wb") as f:
                    f.write(b"*.txt\n")
                os.chmod(p, 0)
            try:
                S.scan(S.refuse_overlap(root, []))
                raise AssertionError("a %s ignore file was taken as no rules" % kind)
            except S.Refused as e:
                assert e.code == 1 and e.message == want, (kind, e.message)
        finally:
            shutil.rmtree(root)
    root = tmp()
    try:
        tree(root, {"keep.txt": b"k", S.IGNORE_FILE: b"#" * S.MAX_IGNORE_BYTES})       # exactly 1 MiB: read
        assert "keep.txt" in S.scan(S.refuse_overlap(root, [])).files
        tree(root, {S.IGNORE_FILE: b"#\n" * S.MAX_IGNORE_LINES})                       # exactly 10,000 lines: read
        assert "keep.txt" in S.scan(S.refuse_overlap(root, [])).files
    finally:
        shutil.rmtree(root)


def test_ignore_lines_at_a_read_boundary():
    # the 10,000th newline as the last byte of one 64 KiB read: a 10,001st line starting in the next read still stops
    body = b"a" * 5541 + b"\n" + b"aaaaa\n" * 9999
    assert len(body) == 64 * 1024 and body.count(b"\n") == 10_000
    for extra, stops in ((b"", False), (b"x\n", True), (b"x", True)):
        root = tmp()
        try:
            tree(root, {"keep.txt": b"k", S.IGNORE_FILE: body + extra})
            try:
                S.scan(S.refuse_overlap(root, []))
                assert not stops, "no stop with %r after 10,000 lines" % extra
            except S.Refused as e:
                assert stops and e.message == "Stopped before planning: .sagebrushignore has more than 10,000 lines (the limit).", e.message
        finally:
            shutil.rmtree(root)


def test_ignore_file_lines_and_stability():
    # (the correctness review a) lines are LF-separated, for the limit and for the rules alike: CRLF reads as LF, a lone CR is in its line
    root = tmp()
    try:
        tree(root, {"keep.txt": b"k", "a.log": b"x", "b.tmp": b"x", S.IGNORE_FILE: b"*.log\r\n*.tmp\r\n"})
        r = S.scan(S.refuse_overlap(root, []))
        assert "a.log" not in r.files and "b.tmp" not in r.files and "keep.txt" in r.files, sorted(r.files)
        tree(root, {S.IGNORE_FILE: b"#c\r" * (S.MAX_IGNORE_LINES + 5)})       # CR only: one line, not 10,005
        assert "keep.txt" in S.scan(S.refuse_overlap(root, [])).files
        assert S.Ignore(["a\rb"]).ignored("a\rb", False)
        tree(root, {S.IGNORE_FILE: b"a.log\rb.tmp\n"})                       # a lone CR: one rule
        r = S.scan(S.refuse_overlap(root, []))
        assert "a.log" in r.files and "b.tmp" in r.files, sorted(r.files)
        # (the correctness review b) a change while it is read: refused before any rule is used
        tree(root, {S.IGNORE_FILE: b"#" * 200000 + b"\n*.txt\n"})
        real_read, calls = os.read, [0]

        def changing_read(fd, n):
            calls[0] += 1
            b = real_read(fd, n)
            if calls[0] == 1:
                with open(os.path.join(root, S.IGNORE_FILE), "ab") as f:
                    f.write(b"more\n")
            return b
        os.read = changing_read
        try:
            S.scan(S.refuse_overlap(root, []))
            raise AssertionError("an ignore file changed while read was used")
        except S.Refused as e:
            assert e.code == 1 and e.message == "Stopped before planning: .sagebrushignore couldn't be read (it changed while being read).", e.message
        finally:
            os.read = real_read
        # (the test review G11) a same-size rewrite between reads: only its times show it, and it still stops
        p = os.path.join(root, S.IGNORE_FILE)
        tree(root, {S.IGNORE_FILE: b"#" * 200000 + b"\n*.txt\n"})
        calls[0] = 0

        def rewriting_read(fd, n):
            calls[0] += 1
            b = real_read(fd, n)
            if calls[0] == 1:
                st = os.stat(p)
                with open(p, "r+b") as f:
                    f.write(b"!")
                os.utime(p, ns=(st.st_atime_ns, st.st_mtime_ns - 10**10))   # (a time apart, whatever the clock's grain)
                assert os.stat(p).st_size == st.st_size
            return b
        os.read = rewriting_read
        try:
            S.scan(S.refuse_overlap(root, []))
            raise AssertionError("a same-size rewrite while read was used")
        except S.Refused as e:
            assert e.code == 1 and e.message.endswith("(it changed while being read)."), e.message
        finally:
            os.read = real_read
        # (the test review G1) an ignore file far over the limit: never more than 1 MiB + 1 byte read
        tree(root, {S.IGNORE_FILE: b"#" * (S.MAX_IGNORE_BYTES + 300000)})
        got = [0]

        def counting_read(fd, n):
            b = real_read(fd, n)
            got[0] += len(b)
            return b
        os.read = counting_read
        try:
            S.scan(S.refuse_overlap(root, []))
            raise AssertionError("an ignore file over 1 MiB was used")
        except S.Refused as e:
            assert e.message.endswith("is over 1 MiB (the limit)."), e.message
        finally:
            os.read = real_read
        assert got[0] <= S.MAX_IGNORE_BYTES + 1, got[0]
    finally:
        shutil.rmtree(root)


def test_local_dir_a_file():
    # (the test review S6) a plain file given as LOCAL_DIR: §1's words, exit 2
    root = tmp()
    try:
        p = os.path.join(root, "notes.txt")
        tree(root, {"notes.txt": b"x"})
        try:
            S.refuse_overlap(p, [])
            raise AssertionError("a file was taken as LOCAL_DIR")
        except S.Refused as e:
            assert e.code == 2 and e.message == "%s isn't a folder on this computer." % S._home_short(p), e.message
    finally:
        shutil.rmtree(root)


def test_ignore_file_must_be_utf8():
    # (the coordinator's ruling; the correctness review, the sync client review) a malformed byte: refused, never a rule silently changed by decoding
    root = tmp()
    try:
        tree(root, {"keep.txt": b"k", "secret\xe9.txt": b"s", S.IGNORE_FILE: b"*.log\nsecret\xe9.txt\n"})
        try:
            S.scan(S.refuse_overlap(root, []))
            raise AssertionError("an ignore file that isn't UTF-8 was used")
        except S.Refused as e:
            assert e.code == 1 and e.message == "Stopped before planning: .sagebrushignore couldn't be read (it isn't UTF-8 text).", e.message
        tree(root, {S.IGNORE_FILE: "café.tmp\n".encode("utf-8")})                # valid UTF-8: read
        assert "keep.txt" in S.scan(S.refuse_overlap(root, [])).files
    finally:
        shutil.rmtree(root)


def test_ignore_cr_exactly_as_designed():
    # (the coordinator's ruling, the sync client review) one CR just before an LF is dropped; any other CR stays in its line (§4.4)
    root = tmp()
    try:
        tree(root, {"x": b""})
        cases = ((b"a\r\n", ["a"]), (b"a\r\r\n", ["a\r"]), (b"a\r", ["a\r"]),
                 (b"a\nb", ["a", "b"]), (b"a\n\n", ["a", ""]), (b"", []))
        for data, want in cases:
            tree(root, {S.IGNORE_FILE: data})
            fd = os.open(root, os.O_RDONLY | os.O_DIRECTORY)
            try:
                got = S.read_ignore_file(fd)
            finally:
                os.close(fd)
            assert got == want, (data, got, want)
        # and a CR the reader kept is part of its rule: "a\r" matches only a name ending in a CR
        ig = S.Ignore(["a\r"])
        assert ig.ignored("a\r", False) and not ig.ignored("a", False)
    finally:
        shutil.rmtree(root)


def test_ignore_syntax_edges():
    ig = S.Ignore(["[z-a]x", "\\#lit", "\\!bang", "a\\*b", "[unclosed", "#comment", "a*c", "a?d", "sp.txt   ", "esc\\ "])
    assert not ig.ignored("#comment", False)                                    # (the test review I1) a comment is no rule
    assert ig.ignored("abc", False) and not ig.ignored("a/x/c", False)          # (I6) * stays within a name
    assert ig.ignored("axd", False) and not ig.ignored("a/d", False)            # (I7) ? too
    assert ig.ignored("sp.txt", False) and not ig.ignored("sp.txt   ", False)  # (I9) trailing spaces dropped
    assert ig.ignored("esc ", False)                                            # unless escaped
    assert ig.ignored("[z-a]x", False) and not ig.ignored("zx", False)          # a malformed class: literal, no error
    assert ig.ignored("#lit", False) and ig.ignored("!bang", False)
    assert ig.ignored("a*b", False) and not ig.ignored("axb", False)
    assert ig.ignored("[unclosed", False)
    # (the test review G9) an escaped trailing slash names a "/" within a name: it matches nothing, file or folder
    ig = S.Ignore(["foo\\/"])
    assert not [n for n in ("foo", "foo\\") for d in (False, True) if ig.ignored(n, d)]
    # the defaults can't be un-ignored
    root = tmp()
    try:
        tree(root, {".git/config": b"x", "keep.txt": b"k", S.IGNORE_FILE: b"!.git/\n!*.swp\n", "a.swp": b"x"})
        r = S.scan(S.refuse_overlap(root, []))
        assert ".git/config" not in r.files and "a.swp" not in r.files and "keep.txt" in r.files, sorted(r.files)
    finally:
        shutil.rmtree(root)


def test_bounded_work():
    # (the correctness review 3) entries are counted as they are read, so a huge folder stops near the bound, not after listing it all
    root = tmp()
    real_scandir, real_read = os.scandir, os.read
    try:
        tree(root, {"f%03d" % i: b"" for i in range(300)})
        consumed = [0]

        class Counting:
            def __init__(self, it):
                self.it = it

            def __enter__(self):
                return self

            def __exit__(self, *a):
                return self.it.__exit__(*a)

            def __iter__(self):
                return self

            def __next__(self):
                e = next(self.it)
                consumed[0] += 1
                return e

        os.scandir = lambda fd: Counting(real_scandir(fd))
        try:
            S.scan(S.refuse_overlap(root, []), limits={"entries": 10})
            raise AssertionError("no stop")
        except S.TooMany:
            pass
        finally:
            os.scandir = real_scandir
        assert consumed[0] <= 11, consumed[0]
        # a file that grows while it is hashed is refused after reading at most its stated size + 1 byte
        p = os.path.join(root, "grow")
        with open(p, "wb") as f:
            f.write(b"a" * 1000)
        st = os.stat(p)
        with open(p, "ab") as f:
            f.write(b"b" * (3 * S.HASH_CHUNK))
        read = [0]

        def counting_read(fd, n):
            b = real_read(fd, n)
            read[0] += len(b)
            return b
        os.read = counting_read
        fd = os.open(root, os.O_RDONLY | os.O_DIRECTORY)
        try:
            S._hash(fd, "grow", st)
            raise AssertionError("a grown file was hashed")
        except OSError:
            pass
        finally:
            os.read = real_read
            os.close(fd)
        assert read[0] <= 1001, read[0]
    finally:
        os.scandir, os.read = real_scandir, real_read
        shutil.rmtree(root)


def test_raw_spelling_kept():
    root = tmp()
    try:
        nfd = unicodedata.normalize("NFD", "café.txt")
        tree(root, {nfd: b"x"})
        r = S.scan(S.refuse_overlap(root, []))
        f = r.files[unicodedata.normalize("NFC", "café.txt")]
        assert f.raw == nfd and f.raw != unicodedata.normalize("NFC", "café.txt")
    finally:
        shutil.rmtree(root)


def test_grader_gaps():
    base = tmp()
    saved_home, saved_platform = os.environ.get("HOME"), S.sys.platform
    try:
        # (S2) a sibling whose name starts with the state folder's is no overlap
        state, sib = os.path.join(base, "state"), os.path.join(base, "state2")
        os.makedirs(state)
        os.makedirs(sib)
        assert S.refuse_overlap(sib, [state]).path == os.path.realpath(sib)
        # LOCAL_DIR given as a link into the state folder: refused as inside, the link resolved first
        link = os.path.join(base, "lnk")
        os.symlink(state, link)
        try:
            S.refuse_overlap(link, [state])
            raise AssertionError("not refused")
        except S.Refused as e:
            assert "can't be synced: it is inside fs-sync's own files" in e.message, e.message
        # (S8) messages shorten the home folder to ~
        os.environ["HOME"] = os.path.realpath(base)
        try:
            S.refuse_overlap(state, [state])
            raise AssertionError("not refused")
        except S.Refused as e:
            assert e.message.startswith("~/state can't be synced"), e.message
        # (C3) a filesystem holding both Notes and nOTES tells case apart
        cs = os.path.join(base, "cs")
        tree(cs, {"Notes": b"1", "nOTES": b"2"})
        assert S.scan(S.refuse_overlap(cs, [])).case_insensitive is False
        # (C2) no name with letters: the platform's default
        nl = os.path.join(base, "nl")
        tree(nl, {"123": b"1"})
        S.sys.platform = "darwin"
        assert S.scan(S.refuse_overlap(nl, [])).case_insensitive is True
        S.sys.platform = "linux"
        assert S.scan(S.refuse_overlap(nl, [])).case_insensitive is False
        S.sys.platform = saved_platform
        # (SC7) the size limit exactly: kept; one byte over: skipped
        sz = os.path.join(base, "sz")
        tree(sz, {"b.bin": b"x" * 2000})
        assert "b.bin" in S.scan(S.refuse_overlap(sz, []), limits={"file_bytes": 2000}).files
        assert dict(S.scan(S.refuse_overlap(sz, []), limits={"file_bytes": 1999}).skipped).get("b.bin") == S.TOO_BIG
        # (SC13) an ignored symlink is listed as ignored
        ln = os.path.join(base, "ln")
        tree(ln, {"t.txt": b"t"})
        os.symlink(os.path.join(ln, "t.txt"), os.path.join(ln, "x.swp"))
        assert dict(S.scan(S.refuse_overlap(ln, [])).skipped).get("x.swp") == S.IGNORED
        # (H4) a file changed while it is hashed is listed as changed, not hashed
        ch = os.path.join(base, "ch")
        tree(ch, {"c.bin": b"z" * (3 * S.HASH_CHUNK)})
        real_read, calls = os.read, [0]

        def changing_read(fd, n):
            calls[0] += 1
            if calls[0] == 2:
                with open(os.path.join(ch, "c.bin"), "r+b") as f:
                    f.write(b"CHANGED")
            return real_read(fd, n)
        os.read = changing_read
        try:
            r = S.scan(S.refuse_overlap(ch, []))
        finally:
            os.read = real_read
        assert dict(r.skipped).get("c.bin") == S.CHANGED and "c.bin" not in r.files, r.skipped
    finally:
        S.sys.platform = saved_platform
        if saved_home is None:
            os.environ.pop("HOME", None)
        else:
            os.environ["HOME"] = saved_home
        shutil.rmtree(base)


def test_nfc_clash_folders():
    # two folders that are one name in NFC: nothing under either is synced, both are listed, siblings still scanned
    root = tmp()
    try:
        nfd, nfc = unicodedata.normalize("NFD", "résumé"), unicodedata.normalize("NFC", "résumé")
        tree(root, {nfd + "/a.txt": b"1", nfc + "/b.txt": b"2", "z-after.txt": b"z", "a-before.txt": b"a"})
        r = S.scan(S.refuse_overlap(root, []))
        assert sorted(r.files) == ["a-before.txt", "z-after.txt"], sorted(r.files)
        assert [w for p, w in r.skipped if p == nfc] == [S.NFC_CLASH, S.NFC_CLASH], r.skipped
    finally:
        shutil.rmtree(root)


def test_listing_fails_partway():
    # (the sync client review's S-a) a folder whose listing fails after some entries is skipped whole: nothing under it in files,
    # listed once as "folder/"; the root's listing failing stops the run
    root = tmp()
    real = os.scandir
    try:
        tree(root, {"sub/a.txt": b"a", "sub/b.txt": b"b", "sub/boom": b"x", "sub/z.txt": b"z", "sub/deeper/c.txt": b"c",
                    "sub/a.swp": b"s", "sub/deeper/x.swp": b"s", "other.txt": b"o", "sub2/x.txt": b"x"})
        os.symlink("x.txt", os.path.join(root, "sub2", "link"))    # (the test review U4/U7) a sibling sharing the prefix, walked first

        class Failing:
            def __init__(self, it):
                self.real = it
                self.it = iter(sorted(it, key=lambda e: e.name, reverse=True))   # (sub2 before sub, every time)

            def __enter__(self):
                return self

            def __exit__(self, *a):
                return self.real.__exit__(*a)

            def __iter__(self):
                return self

            def __next__(self):
                # (sub's listing fails at its end, after every entry, skipped ones included, has been handled)
                try:
                    e = next(self.it)
                except StopIteration:
                    if self.boom:
                        raise OSError(5, "Input/output error")
                    raise
                if e.name == "boom":
                    self.boom = True
                return e

            boom = False

        os.scandir = lambda fd: Failing(real(fd))
        try:
            r = S.scan(S.refuse_overlap(root, []))
        finally:
            os.scandir = real
        assert not [p for p in r.files if p.startswith("sub/")], sorted(r.files)
        assert [p for p, w in r.skipped if p.startswith("sub/")] == ["sub/"], r.skipped   # (the hardening review) nothing else under it
        assert "other.txt" in r.files
        assert "sub2/x.txt" in r.files and [p for p, w in r.skipped if p.startswith("sub2")] == ["sub2/link"], r.skipped
        # the root unlistable: stop before planning
        os.scandir = lambda fd: (_ for _ in ()).throw(OSError(13, "Permission denied"))
        try:
            S.scan(S.refuse_overlap(root, []))
            raise AssertionError("an unlistable root was scanned")
        except S.Refused as e:
            assert e.code == 1 and e.message.endswith("couldn't be listed (Permission denied)."), e.message
        finally:
            os.scandir = real
    finally:
        os.scandir = real
        shutil.rmtree(root)


class clock:
    """scan._now (the filesystem's clock) set to `ns` for the scans inside."""

    def __init__(self, ns):
        self.ns = ns

    def __enter__(self):
        self.real = S._now
        S._now = lambda dfd: self.ns

    def __exit__(self, *exc):
        S._now = self.real


def recorded(r):
    """{path: (key, sha256)} as the base records a scan's files: no key for a racy one."""
    return {p: (f.recorded_key, f.sha256) for p, f in r.files.items()}


def test_hash_shortcut_and_ctime_guard():
    root = tmp()
    try:
        tree(root, {"a.txt": b"aaaa", "b.txt": b"bbbb"})
        # (a) files whose timestamps are well before the scan: their keys are recorded, and a second run of the
        # unchanged folder reads no contents
        with clock(time.time_ns() + 10 * 10**9):
            r1 = S.scan(S.refuse_overlap(root, []))
            assert not any(f.racy for f in r1.files.values())
            known = recorded(r1)
            r2 = S.scan(S.refuse_overlap(root, []), known=known)
        assert r2.hashed == 0 and r2.files == r1.files
        # a same-size edit with its mtime put back (touch -r), its ctime later than the recorded one: hashed again
        p = os.path.join(root, "a.txt")
        st = os.stat(p)
        with open(p, "r+b") as f:
            f.write(b"AAAA")
        os.utime(p, ns=(st.st_atime_ns, st.st_mtime_ns))
        if os.stat(p).st_ctime_ns != st.st_ctime_ns:                # (else the ctime didn't move: see the racy tests)
            r3 = S.scan(S.refuse_overlap(root, []), known=known)
            assert r3.files["a.txt"].sha256 == sha(b"AAAA") and r3.hashed == 1, (r3.files, r3.hashed)
        # a known hash with a stale key is never trusted
        known["b.txt"] = ((0, 0, 0, 0, 0), "f" * 64)
        assert S.scan(S.refuse_overlap(root, []), known=known).files["b.txt"].sha256 == sha(b"bbbb")
    finally:
        shutil.rmtree(root)


def test_racy_files_get_no_key():
    # (b) files written just before the scan: racy, their recorded key none, so the next scan hashes them
    root = tmp()
    try:
        tree(root, {"a.txt": b"aaaa", "b.txt": b"bbbb"})
        r1 = S.scan(S.refuse_overlap(root, []))
        assert all(f.racy and f.recorded_key == (0, 0, 0, 0, 0) for f in r1.files.values())
        assert all(f.key[3] != 0 for f in r1.files.values())        # (the scan's own key stays exact)
        r2 = S.scan(S.refuse_overlap(root, []), known=recorded(r1))
        assert r2.hashed == 2 and r2.files == r1.files
    finally:
        shutil.rmtree(root)


def test_same_tick_edit_after_the_hash_is_seen():
    # (c) the bug: a same-size edit just after the scan read the file, its mtime put back, on a filesystem whose
    # ctime is coarse enough not to move (the key unchanged): the next scan hashes it, whatever the granularity
    root = tmp()
    try:
        tree(root, {"a.txt": b"aaaa"})
        p = os.path.join(root, "a.txt")
        r1 = S.scan(S.refuse_overlap(root, []))
        st = os.stat(p)
        with open(p, "r+b") as f:
            f.write(b"AAAA")
        os.utime(p, ns=(st.st_atime_ns, st.st_mtime_ns))
        r2 = S.scan(S.refuse_overlap(root, []), known=recorded(r1))
        assert r2.files["a.txt"].sha256 == sha(b"AAAA") and r2.hashed == 1
        # (and had its key been recorded, as before this rule, a key that didn't move would have hidden the edit)
        if r2.files["a.txt"].key == r1.files["a.txt"].key:
            stale = {"a.txt": (r1.files["a.txt"].key, r1.files["a.txt"].sha256)}
            assert S.scan(S.refuse_overlap(root, []), known=stale).files["a.txt"].sha256 == sha(b"aaaa")
    finally:
        shutil.rmtree(root)


def test_racy_rule():
    # (d) the rule, with an injected clock: a key is racy when its later timestamp is within RACY_NS of the read
    t0 = 1_800_000_000 * 10**9
    R = S.RACY_NS
    assert S.racy(t0, 0, t0) and S.racy(0, t0 + 5, t0)               # (at or after the read: a clock behind the disk)
    assert S.racy(t0 - R, 0, t0) and S.racy(0, t0 - R, t0)           # (the window's edge is in it)
    assert not S.racy(t0 - R - 1, t0 - R - 1, t0)
    assert S.racy(t0 - R - 1, t0 - 1, t0)                            # (either timestamp: the later counts)
    root = tmp()
    try:
        tree(root, {"a.txt": b"aaaa"})
        st = os.stat(os.path.join(root, "a.txt"))
        last = max(st.st_mtime_ns, st.st_ctime_ns)
        for now, want in ((last + R, True), (last + R + 1, False)):
            with clock(now):
                f = S.scan(S.refuse_overlap(root, [])).files["a.txt"]
            assert f.racy == want and (f.recorded_key == f.key) == (not want), (now - last, f)
    finally:
        shutil.rmtree(root)



def test_the_clock_is_the_filesystems():
    # the racy rule's "now" is the folder's filesystem's clock (a probe file's timestamps), never this computer's: a
    # client clock far ahead of the filesystem's (a server behind it) can't make a fresh key look old
    root = tmp()
    try:
        tree(root, {"a.txt": b"aaaa"})
        before = os.stat(os.path.join(root, "a.txt"))
        fd = os.open(root, os.O_RDONLY)
        try:
            t = S.fs_now(fd)
        finally:
            os.close(fd)
        tree(root, {"b.txt": b"bbbb"})
        after = os.stat(os.path.join(root, "b.txt"))
        assert before.st_mtime_ns <= t <= max(after.st_mtime_ns, after.st_ctime_ns), (before, t, after)
        assert sorted(os.listdir(root)) == ["a.txt", "b.txt"]          # (the probe removed)
        from sagebrush.fs_sync import move as M
        assert all(M._TMP.fullmatch(S._probe_name()) for _ in range(100))  # (and one a crash left is swept)
        real = time.time_ns
        time.time_ns = lambda: real() + 3600 * 10**9                    # (this computer an hour ahead)
        try:
            r = S.scan(S.refuse_overlap(root, []))
        finally:
            time.time_ns = real
        assert all(f.racy for f in r.files.values()), r.files
        # (a folder where no probe can be made: no clock, so no key is recorded)
        os.chmod(root, 0o555)
        try:
            if not os.access(root, os.W_OK):                            # (root ignores the mode)
                fd = os.open(root, os.O_RDONLY)
                try:
                    assert S.fs_now(fd) is None
                finally:
                    os.close(fd)
                with clock(None):
                    assert all(f.racy for f in S.scan(S.refuse_overlap(root, [])).files.values())
        finally:
            os.chmod(root, 0o755)
    finally:
        shutil.rmtree(root)


def test_one_clock_per_filesystem():
    # one probe per device, in the folder of its first file and before that file is read; a file on another device
    # than its folder gets no clock (no key); a mount inside LOCAL_DIR is probed in its own folder
    root = tmp()
    try:
        tree(root, {"a.txt": b"a", "d/b.txt": b"b", "d/e/c.txt": b"c"})
        calls, real = [], S._now
        S._now = lambda dfd: calls.append(os.fstat(dfd).st_dev) or real(dfd)
        try:
            r = S.scan(S.refuse_overlap(root, []))
        finally:
            S._now = real
        assert calls == [os.stat(root).st_dev] and r.hashed == 3, calls     # (one filesystem: one probe)
        fd = os.open(root, os.O_RDONLY)
        try:
            dev = os.fstat(fd).st_dev
            clocks = {}
            with clock(123):
                assert S._clock(clocks, dev, fd) == 123 and S._clock(clocks, dev + 1, fd) is None
                assert S._clock({}, dev, fd, probe=False) is None
            assert clocks == {dev: 123, dev + 1: None}
        finally:
            os.close(fd)
    finally:
        shutil.rmtree(root)


def test_mountinfo_fields():
    # fs_type reads /proc/self/mountinfo's fields split at ASCII spaces only (the kernel escapes a space, tab, newline
    # and backslash in a path as \ooo, nothing else): a mount point with U+2003 spaces around a "-" is one field, not
    # the separator; any number of optional fields
    lines = ["22 1 8:1 / / rw,relatime shared:1 - ext4 /dev/sda1 rw",
             "40 22 0:99 / /mnt/memory\u2003disk\u2003-\u2003folder rw,relatime shared:5 - tmpfs tmpfs rw",
             "41 22 0:100 / /mnt/a\\040-\\040b rw - ramfs ramfs rw",
             "42 22 0:101 /- /- rw shared:2 master:3 propagate_from:4 - devtmpfs udev rw",
             "43 22 0:102 / /mnt/\u00e9t\u00e9 rw shared:6 - fuse.sshfs host:/x rw",
             "44 22 0:103 / /mnt/cut rw"]
    path = os.path.join(tmp(), "mountinfo")
    with open(path, "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")
    real = S._MOUNTINFO
    S._MOUNTINFO = path
    try:
        got = {mn: S.fs_type(os.makedev(0, mn)) for mn in (99, 100, 101, 102, 103, 104)}
        assert got == {99: "tmpfs", 100: "ramfs", 101: "devtmpfs", 102: "fuse.sshfs", 103: None, 104: None}, got
        assert S.fs_type(os.makedev(8, 1)) == "ext4" and not S.keys_kept(os.makedev(0, 99))
        assert S.keys_kept(os.makedev(8, 1)) and S.keys_kept(os.makedev(0, 104))
        S._MOUNTINFO = path + ".missing"                                   # (no /proc: no type, a key kept)
        assert S.fs_type(os.makedev(0, 99)) is None
    finally:
        S._MOUNTINFO = real
        shutil.rmtree(os.path.dirname(path))


def test_no_key_on_a_memory_filesystem():
    # #6649: on tmpfs, a store through a shared writable mapping, msync'ed, long after the racy window moves no
    # timestamp, so a kept key would hide it for good: there no key is recorded (racy), none is trusted, and apply's
    # read-back gets no clock (fs_now None, no probe written)
    import mmap
    assert S.fs_type(os.makedev(4095, 1048575)) is None                 # (no such mount: no type, a key kept)
    real = S.fs_type
    try:                                        # (the rule, on any filesystem, with an injected type and clock)
        root = tmp()
        try:
            tree(root, {"a.txt": b"aaaa"})
            S.fs_type = lambda dev: "tmpfs"
            with clock(time.time_ns() + 10 * 10**9):
                r1 = S.scan(S.refuse_overlap(root, []))
                assert r1.files["a.txt"].racy and r1.files["a.txt"].recorded_key == (0, 0, 0, 0, 0)
                stale = {"a.txt": (r1.files["a.txt"].key, "f" * 64)}         # (a key kept before this rule)
                r2 = S.scan(S.refuse_overlap(root, []), known=stale)
                assert r2.hashed == 1 and r2.files["a.txt"].sha256 == sha(b"aaaa")
            fd = os.open(root, os.O_RDONLY)
            try:
                assert S.fs_now(fd) is None
            finally:
                os.close(fd)
            S.fs_type = lambda dev: "ext4"
            with clock(time.time_ns() + 10 * 10**9):
                r3 = S.scan(S.refuse_overlap(root, []))
            assert not r3.files["a.txt"].racy and r3.files["a.txt"].recorded_key == r3.files["a.txt"].key
            assert sorted(os.listdir(root)) == ["a.txt"]
        finally:
            shutil.rmtree(root)
    finally:
        S.fs_type = real
    # (the issue's steps, on a real tmpfs where there is one: /dev/shm on Linux, told by statfs (GNU stat -f), not
    # by the lookup under test, which must then name it)
    import subprocess
    try:
        kind = subprocess.run(["stat", "-f", "-c", "%T", "/dev/shm"], capture_output=True, text=True).stdout.strip()
    except OSError:
        kind = ""
    if not (kind == "tmpfs" and os.access("/dev/shm", os.W_OK)):
        print("skip: no writable tmpfs at /dev/shm")
        return
    assert S.fs_type(os.stat("/dev/shm").st_dev) == "tmpfs"
    root = tempfile.mkdtemp(prefix="sb-fs-scan-", dir="/dev/shm")
    try:
        p = os.path.join(root, "f.txt")
        tree(root, {"f.txt": b"aaaa"})
        fd = os.open(p, os.O_RDWR)
        m = mmap.mmap(fd, 4, mmap.MAP_SHARED)
        try:
            m[:] = b"bbbb"
            m.flush()
            with clock(time.time_ns() + 10 * 10**9):                      # (as if well past the racy window)
                r1 = S.scan(S.refuse_overlap(root, []))
                assert r1.files["f.txt"].sha256 == sha(b"bbbb") and r1.files["f.txt"].racy
                key = r1.files["f.txt"].key
                m[:] = b"BBBB"
                m.flush()
                r2 = S.scan(S.refuse_overlap(root, []), known=recorded(r1))
                assert r2.hashed == 1 and r2.files["f.txt"].sha256 == sha(b"BBBB"), r2.files
                r3 = S.scan(S.refuse_overlap(root, []), known={"f.txt": (key, sha(b"bbbb"))})
                assert r3.hashed == 1 and r3.files["f.txt"].sha256 == sha(b"BBBB"), r3.files
            fd2 = os.open(root, os.O_RDONLY)
            try:
                assert S.fs_now(fd2) is None and sorted(os.listdir(root)) == ["f.txt"]
            finally:
                os.close(fd2)
        finally:
            m.close()
            os.close(fd)
    finally:
        shutil.rmtree(root)


def test_case_probe_letters_without_a_pair():
    # #14514: sharp s and dotless i are swapped to letters most disks don't match them with ("STRASSE" for "stra\u00dfe"),
    # so a first name with one read as "tells case apart", and the whole case rule was off for the run
    class St:
        def __init__(self, ino):
            self.st_ino, self.st_dev = ino, 1

    def probe(names, fold):
        def stat(name, dir_fd=None, follow_symlinks=True):
            for i, n in enumerate(names):
                if fold(n) == fold(name):
                    return St(i)
            raise FileNotFoundError(name)
        real = S.os.stat
        S.os.stat = stat
        try:
            return S._case_insensitive(0, names)
        finally:
            S.os.stat = real
    # (NTFS's rule: one letter to one capital, neither of these two has one, nor has Georgian)
    upcase = lambda s: "".join(c.upper() if len(c.upper()) == 1 and c.upper().lower() == c and not "\u10d0" <= c <= "\u10ff" else c for c in s)
    for names in (["Stra\u00dfe"], ["\u0131s\u0131"], ["\u0131", "a"], ["\u00df", "\u0434\u043e\u043c"], ["\u10d3", "a"], ["abc"],
                  ["1", "\u0434\u043e\u043c"], ["\u10e1\u10d0\u10e5\u10d0\u10e0\u10d7\u10d5\u10d4\u10da\u10dd", "\u0434\u043e\u043c"]):
        assert probe(names, upcase) is True, names
        assert probe(names, lambda s: s) is False, names
    saved = S.sys.platform
    try:
        for S.sys.platform, default in (("darwin", True), ("linux", False)):    # (nothing to go by: the platform's)
            assert probe(["1", "\u0131"], upcase) is default
            assert probe(["\u10e1\u10d0\u10e5\u10d0\u10e0\u10d7\u10d5\u10d4\u10da\u10dd"], upcase) is default
    finally:
        S.sys.platform = saved


def test_renamed_in_case_while_scanned():
    # a file (or its folder) renamed in case during the walk is listed under both names, though it is one: skipped, as
    # changed, never taken for two files that this disk tells apart
    f = lambda ino: S.LocalFile("a" * 64, 1, 0, 0, ino, 1)
    out = S.ScanResult(files={"FOO": f(1), "foo": f(1), "Docs/x": f(2), "docs/x": f(2), "Masse": f(3), "Ma\u00dfe": f(4),
                              "one": f(5), "link": f(5)})
    # (and what isn't synced, an empty folder as much: one name, the last)
    out.names = {"Docs": True, "Pics": True, "pics": True, "docs": True, "Stra\u00dfe": True, "Strasse": True}
    S._drop_renamed(out, {"Docs": (1, 6), "docs": (1, 6), "Pics": (1, 7), "pics": (1, 7), "Stra\u00dfe": (1, 8), "Strasse": (1, 9)})
    assert sorted(out.names) == sorted(["docs", "pics", "Stra\u00dfe", "Strasse"]), out.names
    assert sorted(out.files) == sorted(["Masse", "Ma\u00dfe", "one", "link"]), out.files
    assert sorted(out.skipped) == [(p, S.CHANGED) for p in ("Docs/x", "FOO", "docs/x", "foo")], out.skipped
    # the scan asks it only where case is ignored
    base = os.path.realpath(tempfile.mkdtemp(prefix="sb-fs-scan-"))
    real = S._case_insensitive
    try:
        with open(os.path.join(base, "FOO"), "w") as fh:
            fh.write("x")
        os.link(os.path.join(base, "FOO"), os.path.join(base, "foo"))
        for ci in (True, False):
            S._case_insensitive = lambda fd, names: ci
            assert sorted(S.scan(S.refuse_overlap(base, [])).files) == ([] if ci else ["FOO", "foo"])
    finally:
        S._case_insensitive = real
        shutil.rmtree(base)


def test_known_and_raw():
    out = S.ScanResult(files={"\u00e9/x": S.LocalFile("a" * 64, 1, 0, 0, 1, 1, raw="e\u0301/X"), "bare": S.LocalFile("a" * 64, 1, 0, 0, 2, 1)},
                       folders={"\u00e9": "e\u0301", "\u00e9/\u00e9": "e\u0301/\u00e9", "f": "f"},
                       skipped=[("d/", S.UNREADABLE), ("e/big", S.TOO_BIG)])
    for p, raw in (("\u00e9/x", "e\u0301/X"), ("bare", "bare"), ("\u00e9/new", "e\u0301/new"), ("\u00e9/\u00e9/n", "e\u0301/\u00e9/n"),
                   ("\u00e9/b/\u00e9/n", "e\u0301/b/\u00e9/n"), ("\u00e9", "e\u0301"), ("\u00e9/\u00e9", "e\u0301/\u00e9"), ("g/\u00e9/n", "g/\u00e9/n"), ("n", "n")):
        assert out.raw(p) == raw, (p, out.raw(p))
    for p, n in (("n", 0), ("f", 0), ("f/n", 1), ("f/g/n", 1), ("g/n", 0), ("ff/n", 0), ("\u00e9/\u00e9/n", 2), ("\u00e9/\u00e9/b/n", 2),
                 ("\u00e9/b/\u00e9/n", 1), ("\u00e9/\u00e9", 1)):
        assert out.folders_here(p) == n, (p, out.folders_here(p))
    side = {p: 1 for p in ("d", "d/a", "d/b/c", "dd", "dd/a", "e", "e/big", "e/bigger", "e/big/x", "a/d", "a/d/x")}
    assert sorted(out.known(side)) == ["a/d", "a/d/x", "dd", "dd/a", "e", "e/bigger"], out.known(side)
    out.skipped = []
    assert out.known(side) == side and out.known(side) is not side
    # the folders of a scan: each by its spelling, and none under a name spelled twice
    base = os.path.realpath(tempfile.mkdtemp(prefix="sb-fs-scan-"))
    try:
        for d in ("e\u0301/e\u0301", "two/\u00fc/in", "two/u\u0308/in", "node_modules/x"):
            os.makedirs(os.path.join(base, d), exist_ok=True)     # (a disk may take the two spellings as one folder)
        got = S.scan(S.refuse_overlap(base, []))
        # (on a disk that keeps one of the two spellings only, there is no clash)
        if len(os.listdir(os.path.join(base, "two"))) == 2:
            assert got.folders == {"\u00e9": "e\u0301", "\u00e9/\u00e9": "e\u0301/e\u0301", "two": "two"}, got.folders
    finally:
        shutil.rmtree(base)


def test_known_without_case():
    # where names are compared without case, what the scan skipped is unknown under its old spelling too (the base's row
    # from before a rename in case), but not a name that is here as well (two files to this disk)
    one = S.LocalFile("a" * 64, 1, 0, 0, 1, 1)
    side = {p: 1 for p in ("N.txt", "n.txt", "Docs/a", "docs", "Ma\u00dfe", "Masse", "Other/a", "x")}
    out = S.ScanResult(files={"Masse": one, "x": one}, names={"n.txt": False, "docs": True, "ma\u00dfe": False, "Other": True, "other": True},
                       skipped=[("n.txt", S.TOO_BIG), ("docs/", S.UNREADABLE), ("ma\u00dfe", S.TOO_BIG), ("other/", S.IGNORED)])
    exact = sorted(set(side) - {"n.txt", "docs"})
    assert sorted(out.known(side)) == sorted(out.known(side, rows=True)) == exact
    out.case_insensitive = True
    assert sorted(out.known(side)) == exact                 # (the workspace's: a clash, for `plan` to list)
    assert sorted(out.known(side, rows=True)) == ["Masse", "Other/a", "x"], out.known(side, rows=True)
    # a row's old folder may be any of several here that are one name without case: unknown if the scan skipped it in one
    # of them, whichever comes first (50 names each way, as the order of a set of strings differs from run to run)
    for k in range(50):
        for skipped in ("Masse%d/x" % k, "Ma\u00dfe%d/x" % k):
            out = S.ScanResult(names={"Masse%d" % k: True, "Ma\u00dfe%d" % k: True, skipped: False}, skipped=[(skipped, S.TOO_BIG)], case_insensitive=True)
            side = {p % k: 1 for p in ("masse%d/x", "MASSE%d/X", "masse%d/y", "masse%d")}
            assert sorted(out.known(side, rows=True)) == sorted(("masse%d" % k, "masse%d/y" % k)), (skipped, out.known(side, rows=True))


def test_ignore_lines_in_either_form():
    # (an accent in .sagebrushignore as one character or as two: what it names is kept here either way)
    for line in ("\u00e9t/", "e\u0301t/", "/e\u0301*", "[e\u0301]t"):
        assert S.Ignore([line]).ignored("\u00e9t", True), ascii(line)
    # (a range that ends in a character NFC replaces stays the range it is)
    assert S.Ignore(["[\u0900-\u095f]*"]).ignored("\u0939\u093f.txt", False)
    assert S.Ignore(["[\u0370-\u037e]*"]).ignored("\u0371.txt", False) and not S.Ignore(["[\uf900-\ufad9]*"]).ignored("\u9000.txt", False)
    ig = S.Ignore(["*.txt", "!e\u0301.txt"])
    assert ig.ignored("e.txt", False) and not ig.ignored("\u00e9.txt", False)
    # (a combining mark that begins a range isn't an accent on what comes before it: two ranges stay two)
    ig = S.Ignore(["[!A-Z\u0301-\u0308]*.txt"])
    assert ig.ignored("a.txt", False) and not ig.ignored("B.txt", False) and ig.ignored("\u0179.txt", False)
    # (an escaped bracket is a character, so what follows is no class; an escaped letter takes its accent)
    for line, name in (("\\[\u212b].txt", "[\u00c5].txt"), ("[\u212b", "[\u00c5"), ("\\e\u0301", "\u00e9"), ("[\u212bx]", "\u00c5")):
        assert S.Ignore([line]).ignored(name, False), ascii(line)
    # (classes as they were: a dash at an end, a bracket first, a backslash, both negations, a malformed one)
    for line, yes, no in (("[a-]", "a-", "b"), ("[-a]", "a-", "b"), ("[]a]", "]a", "b"), ("[\\a]", "\\a", "b"), ("[!a-c]", "dZ", "abc"), ("[^a-c]", "dZ", "abc"),
                          ("[a-cx-z]", "abcxyz", "dw-"), ("[a-c-e]", "abc-e", "d")):
        assert all(S.Ignore([line]).ignored(c, False) for c in yes) and not any(S.Ignore([line]).ignored(c, False) for c in no), line
    assert S.Ignore(["[z-a]\u212b"]).ignored("[z-a]\u00c5", False)


def test_ignore_many_brackets():
    # (a line of nothing but "[" reads on to its end once, not once for each: 1,000,000 of them, in a pattern and in a comment)
    class Counted(str):
        finds = 0

        def find(self, *a):
            Counted.finds += 1
            return str.find(self, *a)
    assert S.Ignore._regex(Counted("[" * 1000), True) == "^" + "\\[" * 1000 + "$" and Counted.finds == 0
    assert S.Ignore._regex(Counted("[a]" + "[" * 1000), True) == "^[a]" + "\\[" * 1000 + "$" and Counted.finds == 1
    ig = S.Ignore(["#" + "[" * 1000000, "[" * 1000000])
    assert len(ig.rules) == 1 and not ig.ignored("[", False)


def test_names_of_what_is_not_synced():
    # every entry that isn't one of the files is in `names`: folders, empty, ignored and unreadable ones too, ignored
    # files, links and files over the size limit
    base = os.path.realpath(tempfile.mkdtemp(prefix="sb-fs-scan-"))
    try:
        for d in ("Empty", "Finder", "docs/Deep", "node_modules/in", "Mine"):
            os.makedirs(os.path.join(base, d))
        for p, n in (("Finder/.DS_Store", 1), ("docs/a", 1), ("Big", 9), ("node_modules/x", 1), ("Mine/x", 1), (".sagebrushignore", 0)):
            with open(os.path.join(base, p), "w") as fh:
                fh.write("Mine/\n" if n == 0 else "x" * n)
        os.symlink("docs", os.path.join(base, "Link"))
        out = S.scan(S.refuse_overlap(base, []), limits=dict(file_bytes=8))
        assert "docs/a" in out.files and not set(out.files) & set(out.names), out
        want = {"Empty": True, "Finder": True, "Finder/.DS_Store": False, "docs": True, "docs/Deep": True, "node_modules": True,
                "Mine": True, "Big": False, "Link": False}
        got = {p: d for p, d in out.names.items() if p != ".sagebrushignore"}
        assert got == want, got
        real, S.os.stat = os.stat, None
        S.os.stat = lambda p, *a, **k: (_ for _ in ()).throw(PermissionError(13, "no")) if p == "a" else real(p, *a, **k)
        try:
            out = S.scan(S.refuse_overlap(base, []))
        finally:
            S.os.stat = real
        assert out.names["docs/a"] is False and ("docs/a", S.UNREADABLE) in out.skipped, out
    finally:
        shutil.rmtree(base)


if __name__ == "__main__":
    for name, f in list(globals().items()):
        if name.startswith("test_") and callable(f):
            f()
            print("ok", name)
    print("all fs-sync scan tests passed")
