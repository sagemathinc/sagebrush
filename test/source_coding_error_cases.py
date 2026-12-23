# Python source given as bytes that is not plain UTF-8: what CPython's compile(), exec(), eval(), ast.parse and import
# make of a coding declaration, a BOM, bytes that can't be decoded, line endings and NULs: the text, or the
# SyntaxError's args and attributes.  Compared with CPython's output by test/source-coding.test.ts.
import ast
import importlib
import os
import shutil
import sys
import tempfile

sys.dont_write_bytecode = True
BOM = b"\xef\xbb\xbf"
SOURCES = {
    "latin": b"# coding: latin-1\nx = '\xe9'\n",
    "blank_first": b" \t\f\n# coding=latin-1\nx = '\xe9'\n",
    "code_first": b"y = 1\n# coding: latin-1\nx = '\xc3\xa9'\n",
    "code_first_bad": b"y = 1\n# coding: latin-1\nx = '\xe9'\n",
    "docstring_first": b"'''\n# coding: latin-1\n'''\nx = '\xc3\xa9'\n",
    "after_code": b"y = 1 # coding: latin-1\nx = '\xc3\xa9'\n",
    "continued": b"\\\n# coding: latin-1\nx = '\xc3\xa9'\n",
    "space_before_colon": b"# coding : latin-1\nx = '\xc3\xa9'\n",
    "upper_case_word": b"# CODING: latin-1\nx = '\xc3\xa9'\n",
    "two_on_a_line": b"# coding: latin-1 coding: utf-8\nx = '\xe9'\n",
    "two_lines": b"# coding: utf-8\n# coding: latin-1\nx = '\xc3\xa9'\n",
    "cp1252": b"# coding: windows-1252\nx = '\x80'\n",
    "cp1252_bad": b"# coding: cp1252\nx = '\x81'\n",
    "raw_escape": b"# coding: raw-unicode-escape\nx = '\xe9\\u00e8'\n",
    "ascii_ok": b"# coding: us-ascii\nx = 1\n",
    "ascii_bad": b"# coding: ascii\nx = '\xe9'\n",
    "ascii_bad_crlf": b"# coding: ascii\r\n\r\nx = '\xe9'\r\n",
    "utf8_sig": b"# coding: utf_8_sig\nx = '\xc3\xa9'\n",
    "utf16_declared": b"# coding: utf-16-le\nx = 1\n",
    "utf32_declared": b"# coding: utf-32\nx = 1\n",
    "crlf": b"# coding: latin-1\r\nx = '''\xe9\r\nb'''\r\n",
    "cr": b"#\r# coding: latin-1\rx = '''\xe9\rb'''\r",
    "mixed_ends": b"# coding: latin-1\nx = '''\xe9\r\nb\rc\nd'''\n",
    "no_last_newline": b"# coding: latin-1\nx = '\xe9'",
    "unknown": b"# coding: nope\nx = 1\n",
    "unknown_second": b"#!/x\n# coding: no-such-codec\nx = 1\n",
    "unknown_dot": b"# coding: .latin-1\nx = 1\n",
    "bom": BOM + b"x = '\xc3\xa9'\n",
    "bom_utf8": BOM + b"# coding: UTF_8\nx = '\xc3\xa9'\n",
    "bom_utf8_other_name": BOM + b"# coding: utf8\nx = 1\n",
    "bom_latin": BOM + b"# coding: latin-1\nx = 1\n",
    "bom_latin_second": BOM + b"#\n# coding: latin-1\nx = 1\n",
    "bom_unknown": BOM + b"# coding: nope\nx = 1\n",
    "bom_bad": BOM + b"x = '\xe9'\n",
    "bad": b"x = '\xe9'\n",
    "bad_third": b"y = 1\nz = 2\n  x = '\xc3\xa9\xff'\n",
    "bad_comment": b"x = 1\n# \xe9 there\n",
    "bad_after_syntax_error": b"x = = 1\ny = '\xe9'\n",
    "bad_cut": b"x = 1\n# \xe2\x82",
    "bad_surrogate": b"y = 1\nx = '\xed\xa0\x80'\n",
    "bad_overlong": b"x = '\xc0\x80'\n",
    "bad_crlf": b"y = 1\r\nz = 2\r\nx = '\xe9'\r\n",
    "bad_declared_utf8": b"# coding: utf-8\nx = '\xe9'\n",
    "bad_declared_utf8_alias": b"# coding: utf8\nx = '\xe9'\n",
    "utf16": "x = 1\n".encode("utf-16"),
    "nul": b"x = 1\n\0\n",
    "nul_latin": b"# coding: latin-1\nx = '\xe9\0'\n",
    "syntax_error_latin": b"# coding: latin-1\nx = '\xe9' +\n",
    # (names as codecs.lookup takes them: encodings.aliases', and no other spelling)
    "alias_1252": b"# coding: 1252\nx = '\x80'\n",
    "alias_iso8859": b"# coding: iso8859\nx = '\xe9'\n",
    "alias_utf8_ucs2": b"# coding: utf8_ucs2\nx = '\xc3\xa9'\n",
    "not_a_name_cp_1252": b"# coding: cp-1252\nx = 1\n",
    "not_a_name_utf8_sig": b"# coding: utf8-sig\nx = 1\n",
    "unknown_gb": b"# coding: gb-not-real\nx = 1\n",
    # (a lone surrogate the declared codec gives: not UTF-8 source)
    "surrogate": b"# coding: raw-unicode-escape\nx = '\\ud800'\n",
    "surrogate_third": b"# coding: raw-unicode-escape\ny = 1\nx = 'ab\\udc80'\n",
}


def show(label, f):
    try:
        print(label, ascii(f()))
    except (SyntaxError, ValueError) as e:
        # (the folder's own name differs from run to run)
        print(label, type(e).__name__, ascii(e.args).replace(folder, "FOLDER"))
        if isinstance(e, SyntaxError):
            where = [e.filename, e.lineno, e.offset, e.text, e.end_lineno, e.end_offset]
            print("   ", ascii(where).replace(folder, "FOLDER"), ascii(str(e)))


def run(source, how):
    ns = {}
    if how == "compile":
        source = compile(source, "<file>", "exec")
    exec(source, ns)
    return ns["x"]


folder = tempfile.mkdtemp()
sys.path.insert(0, folder)
try:
    for name, source in SOURCES.items():
        with open(os.path.join(folder, "sc_" + name + ".py"), "wb") as f:
            f.write(source)
    for name, source in SOURCES.items():
        show(name + ": compile", lambda: run(source, "compile"))
        show(name + ": exec", lambda: run(source, "exec"))
        show(name + ": bytearray", lambda: run(bytearray(source), "exec"))
        show(name + ": ast", lambda: ast.dump(ast.parse(source, "<tree>")))
        show(name + ": import", lambda: importlib.import_module("sc_" + name).x)
    # a str's declaration is a comment
    show("str: compile", lambda: run("# coding: latin-1\nx = 'é€'\n", "compile"))
    show("str: unknown", lambda: run("# coding: nope\nx = 'é€'\n", "compile"))
    show("eval", lambda: eval(b"# coding: latin-1\n'\xe9'\n"))
    show("eval: bad", lambda: eval(b"'\xe9'"))
    # a str subclass names the file as a str does
    class Name(str):
        pass
    show("str subclass filename", lambda: ast.parse(b"x = '\xe9'", Name("<named>")))
    # reload() reads the file as import does
    m = importlib.import_module("sc_latin")
    with open(m.__file__, "wb") as f:
        f.write(b"# coding: latin-1\nx = '\xc3\xa9 again'\n")
    show("reload", lambda: importlib.reload(m).x)
finally:
    shutil.rmtree(folder)
