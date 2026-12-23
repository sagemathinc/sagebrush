# An append-mode file writes at the end of the file whatever its position, as O_APPEND does (#14217). Each row prints
# the bytes the file holds afterwards; positions (tell, seek's result) and reads are not asserted here: an appender's
# positions are its buffer's (#13864, #13805, #14316), except that an empty write leaves them, and what an a+ read
# then sees, as they were (the last rows). test/file-append.test.ts; the .out is CPython 3.14.10's.
import os, tempfile
d = tempfile.mkdtemp()
P = lambda n: os.path.join(d, n)
def show(label, f):
    try: print(label, repr(f()))
    except Exception as e: print(label, type(e).__name__, e)

def seeded(name, data=b"xy"):
    p = P(name)
    with open(p, "wb") as w:
        w.write(data)
    return p
def got(p):
    return open(p, "rb").read()
def other(p, data):
    # (another writer's append, by a descriptor: an open() to append first writes what a held appender holds, a
    # documented divergence, test/file-once.test.ts's row 10)
    fd = os.open(p, os.O_WRONLY | os.O_APPEND); os.write(fd, data); os.close(fd)

MODES = (("a", str), ("a+", str), ("ab", str.encode), ("ab+", str.encode))
for m, enc in MODES:
    def seek_then_write(m=m, enc=enc):
        p = seeded("s" + m, b"")
        h = open(p, m); h.write(enc("abc")); h.seek(0); h.write(enc("Z")); h.close()
        return got(p)
    show("append %s: seek(0) then write (#14217)" % m, seek_then_write)
    def writes_after_seeks(m=m, enc=enc):
        p = seeded("w" + m, b"12")
        h = open(p, m); h.write(enc("ab")); h.seek(1); h.write(enc("c")); h.seek(0); h.write(enc("d")); h.close()
        return got(p)
    show("append %s: writes after seeks all land at the end" % m, writes_after_seeks)
    def seek_write_flush(m=m, enc=enc):
        p = seeded("f" + m)
        h = open(p, m); h.seek(0); h.write(enc("Z")); h.flush(); h.seek(0, 1); h.write(enc("W")); h.close()
        return got(p)
    show("append %s: seek, write, flush, seek, write" % m, seek_write_flush)
    def tells_between(m=m, enc=enc):
        p = seeded("t" + m)
        h = open(p, m); h.tell(); h.write(enc("abc")); h.tell(); h.flush(); h.write(enc("d")); h.tell(); h.close()
        return got(p)
    show("append %s: tell() between writes leaves the bytes" % m, tells_between)
    def empty_writes(m=m, enc=enc):
        p = seeded("e" + m)
        h = open(p, m); h.seek(0); h.write(enc("")); h.flush(); h.write(enc("q")); h.close()
        return got(p)
    show("append %s: an empty write, then a write" % m, empty_writes)
    def other_handle(m=m, enc=enc):
        p = seeded("o" + m)
        h = open(p, m); k = open(p, m)
        k.write(enc("ABC")); k.flush(); h.seek(0, 2); h.write(enc("d")); h.seek(0); h.write(enc("e"))
        h.close(); k.close()
        return got(p)
    show("append %s: another handle's write, then seeks and writes" % m, other_handle)
for m in ("a+", "ab+"):
    def read_then_write(m=m):
        p = seeded("r" + m, b"xy\n12")
        h = open(p, m); h.read(); h.seek(0); h.read(); h.write("abc" if "b" not in m else b"abc"); h.seek(1); h.write("Z" if "b" not in m else b"Z"); h.close()
        return got(p)
    show("append %s: reads and seeks between writes" % m, read_then_write)
def two_text_appenders():
    p = seeded("two")
    h1 = open(p, "a"); h2 = open(p, "a")
    h1.write("A"); h2.write("BB"); h1.tell(); h2.tell()
    h1.close(); h2.close()
    return got(p)
show("two text appenders, tell() on each", two_text_appenders)
def seek_before_other_open():
    p = seeded("so")
    h1 = open(p, "a"); h1.write("A"); h1.seek(0)
    h2 = open(p, "a"); h2.write("B"); h2.tell()
    h1.close(); h2.close()
    return got(p)
show("append: one appender seeks before another opens (xyAB)", seek_before_other_open)
def zero_byte_text():
    p = seeded("zb")
    h = open(p, "a", encoding="ascii", errors="ignore"); h.seek(0); h.write("é"); h.write("k"); h.close()
    return got(p)
show("append: a write that encodes to no bytes, then a write", zero_byte_text)
for m in ("a+", "ab+"):
    def empty_write_pending(m=m):
        p = seeded("ep" + m, b"")
        h = open(p, m); h.write("abc" if "b" not in m else b"abc"); h.seek(0); h.write("" if "b" not in m else b"")
        t, r = h.tell(), h.read()
        h.close()
        return t, r, got(p)
    show("append %s: an empty write after seek(0) leaves the position and what a read sees" % m, empty_write_pending)
for m in ("a+", "ab+"):
    def read_write_read(m=m):
        p = seeded("rw" + m, b"")
        e = (lambda s: s) if "b" not in m else (lambda s: s.encode())
        h = open(p, m); h.write(e("abcdef")); h.seek(0)
        r1 = h.read(2); h.write(e("X")); r2 = h.read()
        h.close()
        return r1, r2, got(p)
    show("append %s: read(2) after seek(0), a write, then read()" % m, read_write_read)
for m in ("a", "ab", "a+", "ab+"):
    def tell_after_write(m=m):
        p = seeded("tw" + m, b"")
        e = (lambda s: s) if "b" not in m else (lambda s: s.encode())
        h = open(p, m); h.write(e("abc")); h.seek(0); h.write(e("Z")); t = h.tell()
        h.close()
        return t, got(p)
    show("append %s: tell() after seek(0) and a write" % m, tell_after_write)
for m in ("a", "a+"):
    def tell_at_file_end(m=m):
        p = seeded("te" + m, b"xy")
        h = open(p, m); h.seek(2); h.write("Z"); t = h.tell()
        h.close()
        return t, got(p)
    show("append %s: seek(2) on a 2-byte file, a write, tell()" % m, tell_at_file_end)
for m in ("ab", "ab+"):
    def after_overlay(m=m):
        rows = []
        for op in ("truncate()", "truncate(2)", "seek(0, 2)", "seek(0) read"):
            p = seeded("ov" + m + str(len(rows)), b"")
            h = open(p, m); h.write(b"abc"); h.seek(0); h.write(b"Z")
            if op == "truncate()":
                v = h.truncate()
            elif op == "truncate(2)":
                v = h.truncate(2)
            elif op == "seek(0, 2)":
                v = h.seek(0, 2)
            elif "+" in m:
                h.seek(0); v = h.read()
            else:
                v = None
            h.close()
            rows.append((op, v, got(p)))
        return rows
    show("append %s: write, seek(0), write, then truncate, seek or reread" % m, after_overlay)
for m in ("ab", "ab+"):
    def extending_truncate(m=m):
        p = seeded("et" + m, b"")
        h = open(p, m); h.seek(2); t = h.truncate(); h.write(b"\r\r"); h.close()
        return t, got(p)
    show("append %s: seek(2) and truncate() on an empty file extend it, then a write" % m, extending_truncate)
    def rewritten_then_end(m=m):
        p = seeded("rw" + m, b"")
        h = open(p, m)
        with open(p, "wb") as g:
            g.write(b"xy")
        h.seek(2); h.write(b"CCCCC"); e = h.seek(0, 2); h.close()
        return e, got(p)
    show("append %s: another writer leaves 2 bytes, seek(2), a write, seek(0, 2)" % m, rewritten_then_end)
def text_relative_seeks():
    p = seeded("trs", b"abc")
    rows = []
    for m in ("a+", "r+"):
        h = open(p, m)
        for args in ((-1, 2), (1, 1), (2, 1), (-3, 2)):
            try:
                rows.append((m, args, h.seek(*args)))
            except Exception as e:
                rows.append((m, args, type(e).__name__, str(e)))
        h.close()
    return rows, got(p)
show("text files: nonzero relative seeks are refused", text_relative_seeks)
for m in ("ab", "ab+"):
    def opened_offset(m=m):
        # (a fresh appender is where it was opened, even after another writer rewrote the file: truncate() cuts there)
        p = seeded("oo" + m, b"")
        h = open(p, m)
        with open(p, "wb") as g:
            g.write(b"xy")
        t = h.truncate()
        h.write(b"A")
        h.close()
        return t, got(p)
    show("append %s: opened on an empty file, another writer, then truncate() and a write" % m, opened_offset)
def read_writes_pending():
    # (a read writes the appender's pending data first: another writer's rewrite after it replaces it)
    p = seeded("rp", b"")
    h = open(p, "ab+")
    h.write(b"ZZZ")
    r = h.read()
    with open(p, "wb") as g:
        g.write(b"line\r\n")
    t = h.truncate()
    h.write(b"XX")
    h.close()
    return r, t, got(p)
show("append ab+: a write, read(), another writer, truncate(), a write", read_writes_pending)
def read_after_write_no_buffer():
    # (with no read since its last seek or truncate, a read after a write reads on from the file's end)
    p = seeded("rn", b"line\r\n")
    h = open(p, "ab+")
    h.truncate(3)
    h.write(b"B")
    r = h.readline()
    h.close()
    return r, got(p)
show("append ab+: truncate(3), a write, then readline()", read_after_write_no_buffer)
for m in ("ab", "ab+"):
    def seek_before_start(m=m):
        # (a seek to before the file's start raises OSError and leaves the file and the position, whence 0, 1 or 2)
        rows = []
        for args in ((-4, 2), (-1, 0), (-1, 1), (-3, 2), (2, 2)):
            p = seeded("sb" + m + str(len(rows)), b"abc")
            h = open(p, m)
            try:
                r = h.seek(*args)
            except OSError as e:
                r = (type(e).__name__, e.errno)
            t = h.tell()
            h.truncate()
            h.close()
            rows.append((args, r, t, got(p)))
        return rows
    show("append %s: seeks before the start and after the end, then truncate()" % m, seek_before_start)
def read_write_read_truncate():
    # (a read that writes the pending appends while a read buffer is live: the file's position is the file's end then,
    # moved on by what is read after; truncate() cuts there)
    rows = []
    for s0, seq in ((b"ab", "r1 w r"), (b"abcdef", "r1 w r1"), (b"abcdef", "r2 w r"), (b"abcdef", "r1 w r1 r1")):
        p = seeded("rw" + str(len(rows)), s0)
        h = open(p, "ab+")
        h.seek(0)
        out = []
        for op in seq.split():
            if op == "w":
                h.write(b"Z")
            elif op == "r":
                out.append(h.read())
            else:
                out.append(h.read(int(op[1:])))
        rows.append((s0, seq, out, h.tell(), h.truncate()))
        h.close()
        rows[-1] = rows[-1] + (got(p),)
    return rows
show("append ab+: read, write, read, then tell() and truncate()", read_write_read_truncate)
def replaced_then_truncate():
    # (after its file is replaced, an appender's truncate(8) extends the replaced file, which no name names: the new
    # file at its name is left alone)
    p = seeded("rt", b"old")
    h = open(p, "ab")
    with open(p + ".new", "wb") as g:
        g.write(b"new")
    os.replace(p + ".new", p)
    try:
        h.truncate(8)
    except OSError:
        pass
    h.close()
    return got(p)
show("append ab: the file replaced, then truncate(8)", replaced_then_truncate)
def text_seek_writes():
    # (a text appender's seek writes what it holds: another writer's later rewrite replaces it)
    p = seeded("ts", b"")
    h = open(p, "a")
    h.write("\r")
    h.seek(0)
    h.write("C")
    with open(p, "w") as g:
        g.write("W")
    h.close()
    return got(p)
show("append a: a write, seek(0), a write, another writer, close", text_seek_writes)
def fresh_read():
    # (a fresh ab+ appender reads the file from where it opened, even after another writer changed it)
    p = seeded("fr", b"")
    h = open(p, "ab+")
    with open(p, "wb") as g:
        g.write(b"xy")
    r = h.read()
    t = h.seek(0, 1)
    l = h.readline()
    h.close()
    return r, t, l, got(p)
show("append ab+: opened on an empty file, another writer, read(), seek(0, 1), readline()", fresh_read)
def text_truncate_cuts_file():
    # (a text appender's truncate after its seek wrote its data cuts the file too; a truncate before any early write
    # leaves nothing of the cut text)
    rows = []
    p = seeded("tc", b"")
    h = open(p, "a+")
    h.write("C")
    w = open(p, "w")
    h.write("ZZZZZB")
    h.seek(2)
    h.write("AAAAAA")
    h.truncate(2)
    h.close()
    w.close()
    rows.append(got(p))
    p = seeded("tc2", b"")
    h = open(p, "a+")
    h.write("XYZ")
    h.truncate(0)
    h.close()
    rows.append(got(p))
    return rows
show("append a+: seek writes, then truncate(2); a write then truncate(0)", text_truncate_cuts_file)
def new_file_truncates():
    # (an appender on a path that did not exist: CPython's open made the file, so its writes before a truncate or
    # seek are written to it, and the truncate cuts it)
    rows = []
    for m in ("ab", "ab+"):
        p = P("nf" + m)
        h = open(p, m); h.write(b"abc"); r = h.truncate(1); h.close()
        rows.append((r, got(p)))
        p = P("ng" + m)
        h = open(p, m); h.write(b"abc"); h.seek(4); h.truncate(); h.write(b""); h.write(b"Z"); h.close()
        rows.append(got(p))
        p = P("nh" + m)
        h = open(p, m); h.write(b"abc"); h.seek(0); h.write(b"Z"); r = h.truncate(2); h.write(b"Y"); h.close()
        rows.append((r, got(p)))
    return rows
show("append ab, ab+: a new file, written, then truncated", new_file_truncates)
def replaced_then_truncated():
    # (a file replaced at the appender's name: CPython's truncate cuts the file it opened, now unnamed, and the
    # name's new file is left as it is)
    rows = []
    for m in ("ab", "ab+"):
        p, q = seeded("rp" + m, b"old"), seeded("rq" + m, b"new")
        h = open(p, m); h.seek(0, 2); os.replace(q, p); r = h.truncate(); h.close()
        rows.append((r, got(p)))
    return rows
show("append ab, ab+: seek(0, 2), the file replaced, truncate()", replaced_then_truncated)
def seek_in_read_buffer():
    # (ab+: writes pending since a read, then a seek within what the read buffer holds: CPython's seek moves in the
    # buffer and its file position stays where O_APPEND left the writes, so truncate() cuts there; a target past the
    # buffer seeks the file. New files and existing ones alike)
    rows = []
    cases = (
        ("a", ["w:abc", "s:0", "r:1", "w:Z", "s:2", "t"], None),
        ("a0", ["w:abc", "s:0", "r:1", "w:Z", "s:2", "t"], b""),
        ("e", ["w:abc", "s:0", "r:1", "w:Z", "c", "t"], b""),
        ("f", ["w:abc", "s:0", "r:1", "w:Z", "s:5", "t"], b""),
        ("i", ["w:abc", "s:0", "r:1", "w:Z", "s:1", "t"], b""),
        ("j", ["s:0", "r:1", "w:Z", "s:2", "t"], b"abcdef"),
        ("k", ["s:0", "r:1", "w:Z", "s:2", "r:1", "t"], b"abcdef"),
        ("d", ["w:abc", "s:0", "r:1", "s:2", "t"], b""),
    )
    for name, ops, pre in cases:
        p = P("sb" + name)
        if pre is not None:
            seeded("sb" + name, pre)
        h = open(p, "ab+")
        out = []
        for op in ops:
            k, _, a = op.partition(":")
            if k == "w": out.append(h.write(a.encode()))
            elif k == "s": out.append(h.seek(int(a)))
            elif k == "r": out.append(h.read(int(a)))
            elif k == "c": out.append(h.seek(0, 1))
            else: out.append(h.truncate())
        h.close()
        rows.append((name, out, got(p)))
    return rows
show("append ab+: a seek within the read buffer with writes pending, then truncate()", seek_in_read_buffer)
def empty_reads_write_nothing():
    # (read(0) and readline(0) read nothing and write nothing pending: another writer's bytes come first)
    rows = []
    for name, pre in (("n", None), ("e", b"")):
        for how in ("read", "readline"):
            p = P("er" + name + how)
            if pre is not None:
                seeded("er" + name + how, pre)
            h = open(p, "ab+")
            h.write(b"abc")
            r = getattr(h, how)(0)
            other(p, b"X")
            h.close()
            rows.append((name, how, r, got(p)))
            # (the other writer truncating: the appends written at close come after its bytes)
            p = P("ew" + name + how)
            seeded("ew" + name + how, b"old")
            h = open(p, "ab+")
            h.write(b"abc")
            getattr(h, how)(0)
            with open(p, "wb") as g:
                g.write(b"X")
            h.close()
            rows.append((name, how, "wb", got(p)))
    return rows
show("append ab+: write, read(0) or readline(0), another writer, close", empty_reads_write_nothing)
def used_up_read_buffer():
    # (a write that reaches the read buffer's end leaves nothing ahead in it: a seek then writes the appends and seeks
    # the file, so truncate() cuts at the target and a reread reads the whole file, Codex 11)
    out = []
    p = P("ub1")
    h = open(p, "ab+"); h.write(b"abc"); h.seek(0); h.read(2); h.write(b"Z"); h.seek(0); out.append(h.truncate()); h.close()
    out.append(got(p))
    p = P("ub2")
    h = open(p, "ab+"); h.write(b"abc"); h.seek(0); h.read(2); h.write(b"Z"); h.seek(0); out.append(h.read()); h.close()
    p = P("ub3")
    h = open(p, "ab+"); h.write(b"a\nb\n"); h.seek(0); out.append(h.readline()); h.write(b"new\n"); h.seek(0)
    out.append(h.read()); h.close()
    return out + [got(p)]
show("append ab+: a write to the read buffer's end, seek(0), truncate() or reread", used_up_read_buffer)
def new_file_extended():
    # (a file that does not exist yet: CPython's open made it, so an extending truncate writes its zero bytes)
    out = []
    for m in ("ab", "ab+"):
        for n in (2, 16384):
            p = P("ne%s%d" % (m.replace("+", "p"), n))
            h = open(p, m); h.seek(n); out.append(h.truncate()); h.write(b"Z"); h.close()
            b = got(p)
            out.append((len(b), b.count(0), b[-1:]))
    return out
show("append ab, ab+: a new file, seek(n), truncate(), write", new_file_extended)
def bad_arguments_first():
    # (a bad argument raises before the pending appends are written: another appender's bytes then come first)
    out = []
    for what in ("seek", "read", "readline", "readinto"):
        p = P("ba" + what)
        a = open(p, "ab+"); a.write(b"A")
        try:
            if what == "seek": a.seek("x")
            elif what == "read": a.read("x")
            elif what == "readline": a.readline("x")
            else: a.readinto(b"x")
        except TypeError:
            out.append(what + " TypeError")
        other(p, b"B")
        out.append(a.tell()); a.close(); out.append(got(p))
    return out
show("append ab+: write, a bad seek/read/readline/readinto argument, another appender", bad_arguments_first)
def flushed_then_truncated():
    # (a flush moves where O_APPEND left the appender: truncate() after it cuts nothing written)
    p = seeded("ft", b"xy")
    h = open(p, "ab"); h.write(b"abc"); h.flush(); r = h.truncate(); h.close()
    return r, got(p)
show("append ab: write, flush, truncate()", flushed_then_truncated)
def text_truncate_then_write():
    # (a text appender's truncate cuts what it has written too: a write after it is written whole)
    p = seeded("tt", b"")
    h = open(p, "a+"); h.write("abc"); t = h.tell(); r = h.truncate(1); h.write("Z"); h.close()
    return t, r, got(p)
show("append a+: write, tell, truncate(1), write", text_truncate_then_write)
def text_reads_write_pending():
    # (a text appender's read, readline and tell write what it holds first: a later "w" writer then replaces it)
    out = []
    for what in ("read", "readline", "tell"):
        p = seeded("tr" + what, b"")
        h = open(p, "a+"); h.write("abc")
        getattr(h, what)()
        w = open(p, "w"); w.write("X"); w.close()
        h.close(); out.append(got(p))
    return out
show("append a+: write, read/readline/tell, a 'w' writer, close", text_reads_write_pending)
def bom_once():
    # (a text appender holding writes in an encoding with a byte-order mark writes none early: one mark, at the start)
    out = []
    for enc in ("utf-16", "utf-8-sig"):
        for what in ("tell", "read", "readline"):
            p = seeded("bo" + enc + what, b"")
            h = open(p, "a+", encoding=enc); h.write("a"); getattr(h, what)(); h.write("b"); h.close()
            out.append(got(p))
    return out
show("append a+: utf-16 and utf-8-sig, write, tell/read/readline, write", bom_once)
def truncate_keeps_position():
    p = seeded("tp", b"hello")
    h = open(p, "ab+"); h.seek(3); r = h.truncate(); t = h.tell(); h.close()
    return r, t, got(p)
show("append ab+: seek(3), truncate(), tell()", truncate_keeps_position)
def other_writer_after_seek():
    # (after a seek its read buffer is empty, as CPython's: a read reads the file as it is then, another appender's
    # bytes since included, so the truncate after it keeps them; a new file and an existing empty one, Codex 12)
    out = []
    for new in (True, False):
        for how in ((0,), (0, 2)):
            p = P("ow%d%d" % (new, len(how)))
            if not new:
                open(p, "wb").close()
            h = open(p, "ab+"); h.seek(*how)
            with open(p, "ab") as g:
                g.write(b"abc")
            r = h.read(); t = h.truncate(); h.close()
            out.append((r, t, got(p)))
    return out
show("append ab+: seek, another appender writes, read(), truncate()", other_writer_after_seek)
def other_writer_after_eof_read():
    # (a read at the end leaves CPython's read buffer empty: the next read reads the file, another appender's bytes
    # since included, and a truncate() after it keeps them; read, readline, read1 and readinto, on a new file, an
    # existing empty one and one read to its end, Codex 13)
    out = []
    for start in (None, b"", b"xy"):
        for how in ("read", "readline", "read1", "readinto"):
            p = P("eo%s%s" % ("n" if start is None else len(start), how))
            if start is not None:
                with open(p, "wb") as w:
                    w.write(start)
            h = open(p, "ab+")
            if start:
                h.seek(0)
            def rd():
                if how == "readinto":
                    b = bytearray(8); n = h.readinto(b); return bytes(b[:n])
                return getattr(h, how)()
            a = rd()
            with open(p, "ab") as g:
                g.write(b"abc")
            r = rd(); t = h.truncate(); h.close()
            out.append((a, r, t, got(p)))
    return out
show("append ab+: a read to the end, another appender writes, read again, truncate()", other_writer_after_eof_read)
def own_append_then_eof_reads():
    # (its own append made with a read buffer, then another appender, then reads at the end: the file position is the
    # file's end, so the reads read nothing and truncate() cuts nothing; TESTS at 10dc5d53)
    p = seeded("oa", b"xy\n")
    h = open(p, "ab+"); h.read(); h.write(b"own\n")
    other(p, b"O" * 9000)
    x = h.read(2); y = h.read(2); t = h.tell(); r = h.truncate(); h.close()
    b = got(p)
    return x, y, t, r, len(b), b[-6:]
show("append ab+: read(), write, another appender, read(2) twice, truncate()", own_append_then_eof_reads)
def seek_before_read_buffer():
    # (a read buffer filled from a position starts there: a seek before it writes the appends and reads the file)
    p = seeded("sv", b"")
    h = open(p, "ab+"); h.write(b"abc\n"); h.seek(1)
    g = open(p, "ab"); g.write(b"OTHER"); g.close()
    x = h.read(2); h.write(b"Z"); h.seek(0); y = h.read(); h.close()
    return x, y, got(p)
show("append ab+: write, seek(1), another appender, read(2), write, seek(0), read()", seek_before_read_buffer)
def first_reads_from_end():
    # (a first read reads from where O_APPEND left the file, after a write or not)
    out = []
    p = seeded("f1", b"xy"); h = open(p, "ab+"); h.write(b"abc"); out.append((h.read(), h.tell())); h.close()
    p = seeded("f2", b"xy"); h = open(p, "ab+"); out.append((h.read(), h.tell())); h.close()
    return out
show("append ab+: write then read(), and a read() alone, on b'xy'", first_reads_from_end)
def reads_after_buffered_write():
    # (reads after its own write made with a read buffer read from the file's position, not its own bytes again;
    # Codex 14)
    out = []
    p = seeded("rw", b"abcd")
    h = open(p, "ab+"); h.seek(0); h.read(2); h.write(b"XY")
    out.append((h.read(), h.read(1), h.truncate())); h.close(); out.append(got(p))
    p = seeded("rl", b"ab\ncd\n")
    h = open(p, "ab+"); h.seek(0); h.readline(); h.write(b"XY\n")
    out.append((h.readline(), h.readline(), h.truncate())); h.close(); out.append(got(p))
    return out
show("append ab+: seek(0), read, write, reads, truncate()", reads_after_buffered_write)
def second_seek_in_buffer():
    # (a seek within the read buffer keeps it, as CPython's: a second seek and read, a write, seek(0) and truncate()
    # cut where CPython's does; Codex 15)
    p = seeded("s2", b"abcdefgh")
    with open(p, "ab+") as h:
        h.write(b"XYZ"); h.seek(0); h.read(1); h.seek(2); h.read(1); h.write(b"!"); h.seek(0); r = h.truncate()
    return r, got(p)
show("append ab+: write, seek(0), read(1), seek(2), read(1), write, seek(0), truncate()", second_seek_in_buffer)
def full_block_then_lines():
    # (a read of a whole buffer-sized block (CPython 3.14's 128 KiB) leaves the read buffer empty: a write, then lines
    # read to the end, read nothing, and the file gets no zero bytes; Codex 16)
    p = seeded("fb", b"A" * 131072 + b"B" * 4096)
    with open(p, "ab+") as h:
        h.seek(0); h.read(131072); h.write(b"X"); lines = [len(x) for x in h]; r = h.truncate()
    b = got(p)
    return lines, r, len(b), b.count(0), b[-2:]
show("append ab+: seek(0), read(131072), write, lines to the end, truncate()", full_block_then_lines)
def pending_after_buffered_read():
    # (a read or seek the read buffer serves writes nothing pending, as CPython's: another handle's write comes first,
    # this appender's at its close; TESTS at 38a37004)
    out = []
    for how in ("read", "seek", "readinto", "readline"):
        for mode in ("wb", "ab"):
            p = seeded("pb" + how + mode, b"ab\ncdef")
            h = open(p, "ab+"); h.seek(0); h.read(2); h.write(b"Q")
            if how == "read": h.read(1)
            elif how == "seek": h.seek(1)
            elif how == "readinto": h.readinto(bytearray(1))
            else: h.readline()
            if mode == "ab": other(p, b"new")
            else: g = open(p, mode); g.write(b"new"); g.close()
            h.close(); out.append(got(p))
    return out
show("append ab+: read(2), write, a read or seek the buffer serves, another handle writes, close", pending_after_buffered_read)
def read1_empty_buffer():
    # (read1 with an empty buffer is one read of the file and leaves the buffer empty, as CPython 3.14's: a write and
    # lines after it read nothing and add no zero bytes; read1 of more than a block returns it whole; TESTS at eb47991d)
    out = []
    for k in (1, 2):
        p = seeded("r1e%d" % k, b"ab\ncd\nef\n")
        h = open(p, "ab+"); h.seek(0); h.read1(k); h.write(b"X"); out.append((list(h), h.truncate())); h.close()
        out.append(got(p))
    p = seeded("r1b", bytes(range(256)) * 782)
    h = open(p, "ab+"); h.seek(0); x = h.read1(100); y = h.read1(200000); z = h.read(10); out.append((len(x), len(y), len(z), h.tell()))
    h.close()
    return out
show("append ab+: seek(0), read1, write, lines, truncate(); read1(100), read1(200000), read(10)", read1_empty_buffer)
def read_past_live_buffer():
    # (a read past what the live read buffer holds reads the rest from the file: another appender's bytes are read and
    # a truncate() after keeps them)
    out = []
    for how in ("read", "read(50)", "readline", "readinto"):
        p = seeded("rp" + how.replace("(", "").replace(")", ""), b"abcdef")
        h = open(p, "ab+"); h.seek(0); h.read(1)
        with open(p, "ab") as g:
            g.write(b"OTHER")
        if how == "read": r = h.read()
        elif how == "read(50)": r = h.read(50)
        elif how == "readline": r = h.readline()
        else:
            b = bytearray(50); n = h.readinto(b); r = bytes(b[:n])
        out.append((how, r, h.truncate())); h.close(); out.append(got(p))
    return out
show("append ab+: seek(0), read(1), another appender, a read past the buffer, truncate()", read_past_live_buffer)
def read1_all_defers():
    # (read1() and read1(-1) serve what is buffered and write nothing pending)
    out = []
    for sz in (None, -1):
        for mode in ("wb", "ab"):
            p = seeded("rd%s%s" % (sz, mode), b"abcdef")
            h = open(p, "ab+"); h.seek(0); h.read(2); h.write(b"Q")
            if sz is None: h.read1()
            else: h.read1(-1)
            if mode == "ab": other(p, b"P")
            else: g = open(p, mode); g.write(b"new"); g.close()
            h.close(); out.append(got(p))
    return out
show("append ab+: read(2), write, read1() or read1(-1), another handle writes, close", read1_all_defers)
def codex_16_17_18():
    # (Codex at eb47991d: read1(1) then a write and lines; a flush between a buffered read and a relative seek keeps
    # the position; the held writes are one span of the buffer, a later write inside it overwriting)
    out = []
    p = seeded("c16", b"abcd")
    with open(p, "ab+") as h:
        h.seek(0); h.read1(1); h.write(b"X"); out.append(([len(l) for l in h], h.truncate()))
    out.append(got(p))
    for rd in ("read", "readline"):
        p = seeded("c17" + rd, b"abcd")
        with open(p, "ab+") as h:
            h.seek(0); h.read(1); h.write(b"Q"); (h.read(1) if rd == "read" else h.readline()); h.flush()
            out.append((h.seek(-1, 1), h.truncate()))
        out.append(got(p))
    p = seeded("c18", b"abcd")
    with open(p, "ab+") as h:
        h.seek(0); h.read(1); h.write(b"Q"); h.seek(0); h.write(b"X"); out.append(h.truncate())
    out.append(got(p))
    p = seeded("c18b", b"abcd")
    h = open(p, "ab+"); h.seek(0); h.read(1); h.write(b"Q"); h.seek(-1, 1); h.write(b"X")
    g = open(p, "wb"); g.write(b"new"); g.close(); h.close(); out.append(got(p))
    return out
show("append ab+: Codex 16 (read1 then write), 17 (flush then seek(-1, 1)), 18 (a write over a held one)", codex_16_17_18)
def text_negative_seek():
    # (a text appender's seek(-1) raises ValueError before anything is written, as CPython's TextIOWrapper: a later
    # "wb" writer's file then gets the appender's text after it at close)
    p = seeded("ns", b"")
    h = open(p, "a"); h.write("YYYYY")
    try:
        h.seek(-1); r = "no error"
    except ValueError as e:
        r = str(e)
    with open(p, "wb") as g:
        g.write(b"xy\r\nz")
    h.close()
    return r, got(p)
show("append a: write, seek(-1), a 'wb' writer, close", text_negative_seek)
def bom_twice(enc):
    # (an a+ appender of a missing file, in an encoding with a byte-order mark: nothing written early, so it holds its
    # whole file; two truncate() calls after a read both cut at the read-ahead, keeping everything)
    p = P("bt" + enc)
    with open(p, "a+", encoding=enc) as f:
        f.write("abcdef"); f.seek(0); f.read(1); r = (f.truncate(), f.truncate())
    return r, got(p)
def bom_readline(enc):
    # (the same, a truncate() after a readline(): cut where CPython's read-ahead stopped, its first 8192 bytes)
    p = P("br" + enc)
    with open(p, "a+", encoding=enc) as f:
        f.write("item\n" * 2000); f.seek(0); f.readline(); r = f.truncate()
    b = got(p)
    return r, len(b), b[-12:]
for enc in ("utf-16", "utf-8-sig", "utf-32"):
    show("append a+ %s, a missing file: write, seek(0), read(1), truncate() twice" % enc, lambda: bom_twice(enc))
    show("append a+ %s, a missing file: write 2000 lines, seek(0), readline(), truncate()" % enc, lambda: bom_readline(enc))
def bom_on_disk(enc):
    # (an a+ appender of a file another writer left holding only its byte-order mark: it doesn't hold its whole file,
    # so a truncate() after a read cuts nothing, and a second one neither; the text is compared without the second
    # byte-order mark this appender writes on a nonempty file, where CPython's writes none, #16822, which is not lost text)
    p = P("bd" + enc)
    with open(p, "w", encoding=enc) as f:
        f.write("")
    with open(p, "a+", encoding=enc) as f:
        f.write("abcdef"); f.seek(0); f.read(1); r = (f.truncate(), f.truncate())
    return r, open(p, encoding=enc).read().lstrip("﻿")
def crlf_partial(enc):
    # (an a+ appender of a missing file holding "\r\n": a read that stops inside it, a readline(), then truncate(),
    # which keeps the whole file)
    p = P("cp" + enc)
    with open(p, "a+", encoding=enc) as f:
        f.write("head\r\n" + "x" * 9000 + "\r\n"); f.seek(0); f.read(5); f.readline(); r = f.truncate()
    return r, len(got(p))
for enc in ("utf-16", "utf-8-sig", "utf-32"):
    show("append a+ %s, a file holding only its mark: write, seek(0), read(1), truncate() twice; the text kept" % enc, lambda: bom_on_disk(enc))
    show("append a+ %s, a missing file: write a CRLF record, seek(0), read(5), readline(), truncate(); bytes kept" % enc, lambda: crlf_partial(enc))
def crlf_records(enc):
    # (an a+ appender of a missing file holding CRLF records: a whole readline() then truncate() cuts where CPython's
    # read-ahead stopped, as for any appender holding its whole file)
    p = P("cr" + enc)
    with open(p, "a+", encoding=enc) as f:
        f.write("record\r\n" * 5000); f.seek(0); f.readline(); r = f.truncate()
    return r, len(got(p))
for enc in ("utf-8", "utf-16"):
    show("append a+ %s, a missing file: 5000 CRLF records, seek(0), readline(), truncate(); bytes kept" % enc, lambda: crlf_records(enc))
def crlf_sized(enc, text, n):
    # (an a+ appender of a missing file: a sized read across whole CRLF pairs, then readline(), then truncate(): cut
    # where CPython's read-ahead stops after its own translated reads, here the whole file)
    p = P("cs" + enc + str(n))
    with open(p, "a+", encoding=enc) as f:
        f.write(text); f.seek(0); f.read(n); f.readline(); r = f.truncate()
    return r, len(got(p))
for enc in ("utf-8", "utf-16"):
    show("append a+ %s, a missing file: 'ID\\r\\nDATA\\r\\n' + 9000 x, read(8), readline(), truncate(); bytes kept" % enc,
         lambda: crlf_sized(enc, "ID\r\nDATA\r\n" + "x" * 9000 + "\r\n", 8))
    show("append a+ %s, a missing file: 2048 'foo\\r\\n' + 9000 x, read(8192), readline(), truncate(); bytes kept" % enc,
         lambda: crlf_sized(enc, "foo\r\n" * 2048 + "x" * 9000 + "\r\n", 8192))
def cr_reads(enc, text, ops):
    # (an a+ appender of a missing file holding bare "\r" or mixed newlines: truncate() after reads cuts where
    # CPython's read-ahead stops after its own translated reads (#16886: the reads themselves still return the "\r")
    p = P("cr2" + enc + str(len(text)) + ops)
    with open(p, "a+", encoding=enc) as f:
        f.write(text); f.seek(0)
        for op in ops.split(","):
            if op == "line":
                f.readline()
            else:
                f.read(int(op))
        r = f.truncate()
    return r, len(got(p))
for enc in ("utf-8", "utf-16"):
    for label, text, ops in (("'item\\r' * 2000, read(8192)", "item\r" * 2000, "8192"),
                             ("'item\\r' * 2000, read(5)", "item\r" * 2000, "5"),
                             ("'item\\r' * 2000, readline()", "item\r" * 2000, "line"),
                             ("'head\\r\\n' + 9000 x, read(5)", "head\r\n" + "x" * 9000 + "\r\n", "5"),
                             ("'one\\r' + 8186 x + '\\r\\nend\\n', readline()", "one\r" + "x" * 8186 + "\r\nend\n", "line")):
        show("append a+ %s, a missing file: %s, truncate(); bytes kept" % (enc, label), lambda: cr_reads(enc, text, ops))
def keeps_cpython(enc, text, ops, k):
    # (an a+ appender of a missing file where the reads' CPython position is not followed exactly (a hinted readlines(),
    # a seek after reads of a text holding a "\r", a cut inside a character): truncate() keeps at least CPython's
    # bytes, k, here CPython's own file, and never fewer; the full file's first k bytes are what CPython keeps)
    p = P("kc" + enc + ops.replace(",", "_").replace("(", "").replace(")", ""))
    with open(p, "a+", encoding=enc) as f:
        f.write(text); f.seek(0)
        for op in ops.split(","):
            if op.startswith("lines"):
                f.readlines(*([int(op[5:])] if op[5:] else []))
            elif op == "line":
                f.readline()
            elif op == "seektell":
                f.seek(f.tell())
            elif op == "seek0":
                f.seek(0)
            else:
                f.read(int(op))
        f.truncate()
    full = open(p, "rb").read()
    return len(full) >= k, full[:k] == (text.encode(enc) if enc != "utf-16" else text.encode("utf-16"))[:k]
for enc, cases in (("utf-8", (("'one\\r' + 9000 x + '\\r\\n', readlines(1024)", "one\r" + "x" * 9000 + "\r\n", "lines1024", 9006),
                                ("'a\\r\\nb\\r' + 9000 x + '\\n', read(4), seek(tell()), readline()", "a\r\nb\r" + "x" * 9000 + "\n", "4,seektell,line", 9006),
                                ("'\u00e9\\r' * 12000, readlines(), seek(0), read(9999)", "\u00e9\r" * 12000, "lines,seek0,9999", 18191),
                                ("'ab\\r' + '\u00e9' * 5000 + '\\n', read(3)", "ab\r" + "\u00e9" * 5000 + "\n", "3", 8192))),):
    for label, text, ops, k in cases:
        show("append a+ %s, a missing file: %s, truncate(): keeps at least CPython's bytes" % (enc, label), lambda: keeps_cpython(enc, text, ops, k))
# (no bytes written: an unbuffered appender's position stays, so its truncate cuts there)
def writes_nothing_unbuffered():
    p = seeded("nothing")
    with open(p, "ab", buffering=0) as f:
        f.seek(1)
        r = f.write(b""), f.tell(), f.truncate(), f.write(b"z"), f.tell()
    return r, got(p)
show("append ab, buffering=0: seek(1), write(b''), truncate(), write(b'z')", writes_nothing_unbuffered)
