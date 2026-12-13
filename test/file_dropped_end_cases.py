# What a run leaves on disk, for the dropped and held writers of test/file_dropped_cases.py and the review witnesses of
# #13680: each case in its own directory, no read back in the run. test/file-dropped.test.ts lists the files after the
# run (path, size, SHA-256 prefix); the .out is that list from CPython 3.14.10. (9 MiB: above CPython's write buffer on
# any file system, so the result is the same on every host)
import os, json, sys
root = sys.argv[1]
os.chdir(root)
def case(name, fn):
    os.mkdir(name); os.chdir(name)
    try:
        fn()
    except Exception as e:
        open("_raised", "w").write(type(e).__name__)
    os.chdir(root)
def json_rt(): json.dump({"a": 1}, open("p", "w"))
def a6():
    h = open("p", "w"); h.write("A"); open("p", "w").close(); h.close()
def a6_exit():
    global H; H = open("p", "w"); H.write("A"); open("p", "w").close()
def c6():
    h = open("p", "w"); h.write("A")
    try: open("p", "w").write(1/0)
    except ZeroDivisionError: pass
    h.close()
def app():
    h = open("p", "a"); h.write("A"); open("p", "w").close(); h.close()
def app_big():
    h = open("p", "a"); h.write("y" * 20000); open("p").close()
    with open("p", "w") as g: g.write("new")
    h.close()
def overwrite():
    f = open("p", "w"); f.write("xxxx"); del f; open("p", "w").write("s")
def row1():
    f = open("p", "w"); f.write("A"); open("p", "w").write("BBBB"); f.close()
def row10():
    f = open("p", "w"); f.write("AAAA"); open("p", "w").write("B"); f.close()
def two_spellings():
    os.mkdir("work"); os.chdir("work")
    json.dump(1, open("../s.json", "w")); json.dump(2, open(os.path.abspath("../s.json"), "w"))
    f = open("../b.bin", "wb"); f.write(b"first"); del f
    g = open(os.path.abspath("../b.bin"), "ab"); g.write(b"second"); del g
    os.chdir("..")
def dotdot_then_plain():
    os.mkdir("s"); f = open("s/../q", "w"); f.write("old"); del f
    with open("q", "w") as g: g.write("new")
def dir_renamed_remade():
    os.mkdir("old"); os.chdir("old"); f = open("item", "w"); f.write("item")
    os.rename("../old", "../new"); os.mkdir("../old")
    with open("../old/item", "w") as k: k.write("KEEP")
    f.write("+more"); f.close(); os.chdir("..")
def dir_renamed_alone():
    os.mkdir("o"); os.chdir("o"); f = open("item", "w"); f.write("a")
    os.rename("../o", "../n"); f.write("b"); f.close(); os.chdir("..")
def r1():
    h = open("p", "w"); h.write("old"); open("p").close()
    with open("tmp", "w") as t: t.write("NEW DATA")
    os.replace("tmp", "p"); h.close()
def r1b():
    h = open("p", "w"); h.write("old")
    with open("tmp", "w") as t: t.write("NEW DATA")
    os.replace("tmp", "p"); h.close()
def rm():
    h = open("p", "w"); h.write("a"); h.flush(); os.remove("p"); h.write("b"); h.close()
def rm2():
    h = open("p", "w"); h.write("a"); os.remove("p"); h.close()
def held_read():
    h = open("p", "w"); h.write("x"); open("p").read(); h.write("y"); h.close()
def drop_loop():
    for i in range(50): json.dump(i, open("p%d" % (i % 5), "w"))
def mv_flushed():
    f = open("a", "w"); f.write("1"); f.flush(); os.replace("a", "b"); f.write("2"); f.close()
def seq():
    h = open("p", "w"); h.write("A" * 9000); open("p").close(); h.write("B"); open("p", "w").close(); h.close()
def early_then_big():
    h = open("p", "wb"); h.write(b"A"); open("p", "rb").close(); h.write(b"X" * (1 << 20)); h.close()
def seek_rewrite():
    h = open("p", "wb"); h.write(b"abc"); h.flush(); h.seek(0); h.write(b"X"); open("p", "rb").close(); h.write(b"Y"); h.close()
def utf8_big():
    h = open("p", "w"); h.write("\u00e9" * (5 << 20)); open("p").close()
    with open("p", "w") as g: g.write("new")
    h.close()
def through_after_early():
    h = open("p", "wb"); h.write(b"X" * (9 << 20)); open("p", "rb").close()
    with open("p", "wb") as g: g.write(b"new")
    h.write(b"Y" * (9 << 20)); h.close()
def seek_flushes():
    h = open("p", "wb"); h.write(b"abc"); h.seek(3); open("p", "rb").close()
    with open("p", "wb") as g: g.write(b"new")
    h.close()
def seek_flushes_text():
    h = open("p", "w"); h.write("abc"); h.seek(3); open("p").close()
    with open("p", "w") as g: g.write("new")
    h.close()
def flushed_suffix_kept():
    h = open("p", "wb"); h.write(b"abc"); h.flush(); h.seek(0); h.write(b"X")
    with open("p", "wb") as g: g.write(b"XYZ")
    h.close()
def seek_discharges():
    h = open("p", "wb"); h.write(b"abc"); h.flush(); h.seek(0); h.write(b"X"); open("p", "rb").close(); h.seek(0)
    with open("p", "wb") as g: g.write(b"NEW")
    h.close()
def seek_after_replaced():
    os.mkdir("d"); os.chdir("d")
    open("p", "wb").close()
    a = open("q", "wb"); a.write(b"YYY"); open("q", "rb").close()
    os.rename("p", "q"); a.seek(0, 2); a.close()
    os.chdir("..")
def appender_then_longer():
    a = open("p", "a"); a.write("BBBB")
    open("p", "w").write("LONGERTEXT")
    a.close()
def appender_seek_flushes():
    a = open("p", "a"); a.write("ZZ"); a.seek(0, 2)
    open("p", "w").write("NEW")
    a.close()
def appender_big_through():
    a = open("p", "ab"); a.write(b"C" * (9 << 20))
    with open("p", "w") as g: g.write("W")
    a.close()
def appender_kept_after_truncate():
    a = open("p", "a"); a.write("AAA")
    with open("p", "w") as g: g.write("W")
    a.close()
def owed_until_closed():
    h = open("p", "w"); h.write("A"); open("p").close()
    with open("p", "w") as g: g.write("BBBB")
    h.flush(); h.write("C"); h.close()
def r3_big():
    h = open("p", "w"); h.write("x" * (9 << 20)); open("p").close()
    with open("p", "w") as g: g.write("new")
    h.close()
for f in (json_rt, a6, a6_exit, c6, app, app_big, overwrite, row1, row10, two_spellings, dotdot_then_plain, dir_renamed_remade, dir_renamed_alone, r1, r1b, rm, rm2, held_read, drop_loop, mv_flushed, seq, r3_big, early_then_big, seek_rewrite, utf8_big, through_after_early, seek_flushes, seek_flushes_text, flushed_suffix_kept, seek_discharges, seek_after_replaced, appender_then_longer, appender_seek_flushes, appender_big_through, appender_kept_after_truncate, owed_until_closed):
    case(f.__name__, f)
