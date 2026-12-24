"""SyntaxWarning for an invalid escape sequence in a str or bytes literal, as CPython 3.14.10 gives it: from compile(),
exec(), eval(), ast.literal_eval and an imported module's source; its message, filename and line; once per literal and
per compile; and, under an "error" filter, the SyntaxError CPython raises in its place.
syntax_warning_escapes_cases.out is CPython 3.14.10's output (python3 -I)."""
import ast
import io
import os
import sys
import tempfile
import warnings

BS = chr(92)  # (a backslash: this file has no invalid escapes of its own)


def src(s):
    return s.replace("|", BS)


def show(label, f):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            r = f()
            r = repr(r) if not hasattr(r, "co_filename") else "code"
        except SyntaxError as e:
            # (a decoding error's message only to its codec's name)
            r = "%s: %s" % (type(e).__name__, e.msg.split(" codec")[0])
    print(label, r)
    for x in w:
        print("   ", x.category.__name__, x.filename, x.lineno, str(x.message))


# (each kind of invalid escape, in str and bytes literals)
for s in ["'|z'", "'|Z'", "'| '", "'|8'", "'|9'", "b'|z'", "b'|N{DASH}'", "b'|u1234'", "'|" + chr(127) + "'",
          "'|400'", "'|777'", "b'|400'", "b'|777'", "'|0400'", "'|377'", "b'|377'", "u'|z'", "B'|z'", "'''|z'''"]:
    show("eval " + ascii(s), lambda: eval(src(s)))

# (no warning: valid escapes, raw strings, a non-ASCII character after the backslash, a literal that fails to decode)
for s in ["'|n|t|x41|u0041|N{EN DASH}|101|0|a|b|f|v|r|'|\"||'", "r'|z'", "rb'|z'", "R'|d'", "'|" + chr(233) + "'",
          "'|z|x1'", "b'|z|x1'"]:
    show("eval " + ascii(s), lambda: eval(src(s)))

# (the first invalid escape of a literal only; one warning per literal; f-strings, their format specs too)
for s in ["'|z|q'", "'|z|z'", "'|400|z'", "'|z|400'", "b'|400|z'", "'a' '|z' '|q'", "('|z', '|z')", "f'|z{1}'",
          "f'{1}|d'", "f'a|z{1:|q}'", "f'{1:|z}'", "f'|z' f'|q'", "f'{{|z}}'"]:
    show("compile " + ascii(s), lambda: compile(src(s), "<f>", "eval"))

# (the line: the escape's own, in a literal over several lines; an f-string's counted from its end, as CPython's)
for s in ["x = 1\ny = '''a\nb|z|q'''\n", "s = b'''a\nb\n|z'''\n", "x = ('|z'\n  '|q')\n", "f'''a\n|z{1}'''\n",
          "f'''a\n\nb|z{1}'''\n", "f'''a|z\nb'''\n", "x = 1\nf'''a\nb|z\nc'''\n", "f'''{1:\nb|z}'''\n",
          "def f():\n    return '|z'\n", "lambda: '|z'\n", "a = '|z'; b = '|z'\n"]:
    show("compile " + ascii(s), lambda: compile(src(s), "f.py", "exec"))

# (warned while parsing: a SyntaxError after the literal still has its warning, one before it none)
for s in ["'|z'\n1 +\n", "1 +\n'|z'\n", "'|z'\n'abc\n"]:
    show("compile " + ascii(s), lambda: compile(src(s), "f.py", "exec"))

# (the filename: ast.literal_eval's <unknown>, exec's and eval's <string>, compile()'s own)
show("literal_eval", lambda: ast.literal_eval(src("'|z'")))
show("literal_eval bytes", lambda: ast.literal_eval(src("[b'|q', '|400']")))
show("exec", lambda: exec(src("s = '|z'"), {}))
show("compile eval", lambda: compile(src("'|z'"), "g.py", "eval"))
show("compile single", lambda: compile(src("'|z'\n"), "<input>", "single"))

# (a code object compile() made was warned of then: running it warns no more)
with warnings.catch_warnings(record=True) as w:
    warnings.simplefilter("always")
    c = compile(src("x = '|z'"), "c.py", "exec")
    exec(c, {})
    exec(c, {})
    eval(c, {})
    eval(c, {})
    e = compile(src("'|q'"), "e.py", "eval")
    print("code object", eval(e), eval(e), [(x.filename, x.lineno) for x in w])

# (an imported module's source, warned of at its line)
d = tempfile.mkdtemp()
sys.dont_write_bytecode = True
with open(os.path.join(d, "escmod_6535.py"), "w") as fh:
    fh.write(src("x = 1\npattern = '|d+'\n"))
sys.path.insert(0, d)
with warnings.catch_warnings(record=True) as w:
    warnings.simplefilter("always")
    import escmod_6535
print("import", escmod_6535.pattern, [(os.path.basename(x.filename), x.lineno, x.category.__name__) for x in w])

# (the default filters show it on stderr, each compile again)
warnings.resetwarnings()
warnings.filterwarnings("default")
err, sys.stderr = sys.stderr, io.StringIO()
try:
    eval(src("'|z'"))
    eval(src("'|z'"))
    shown = sys.stderr.getvalue()
finally:
    sys.stderr = err
print("default", ascii(shown))
warnings.resetwarnings()

# (an "error" filter: the SyntaxError CPython raises in its place, at the escape, without "Such sequences will not
# work in the future")
for s, mode in [("x=1\ns='a|z'", "exec"), ("s=b'a|z'", "exec"), ("s=B'xy|z'", "exec"), ("s=u'a|z'", "exec"),
                ("s='''a|z'''", "exec"), ("s=b'''a|z'''", "exec"), ("s='|400'", "exec"), ("s=b'|400'", "exec"),
                ("x='''a\n  b|z'''", "exec"), ("s=b'''a\nb\n|z'''", "exec"), ("s=f'''a\n|z{1}'''", "exec"),
                ("s=f'{1:|z}'", "exec"), ("'|z'", "eval")]:
    with warnings.catch_warnings():
        warnings.simplefilter("error")
        try:
            compile(src(s), "g.py", mode)
            print("error", ascii(s), "compiled")
        except SyntaxError as e:
            print("error", ascii(s), type(e).__name__, e.msg, e.filename, e.lineno, e.offset, e.end_lineno, e.end_offset)
with warnings.catch_warnings():
    warnings.simplefilter("error", SyntaxWarning)
    try:
        ast.literal_eval(src("'|z'"))
    except SyntaxError as e:
        print("error literal_eval", e.msg, e.filename, e.lineno, e.offset)
    try:
        exec(src("s = 1\nt = '|q'"), {})
    except SyntaxError as e:
        print("error exec", e.msg, e.filename, e.lineno, e.offset)

# (review of #11101) the error's text: the escape's line, with its line end as CPython's modes give it (an f-string
# part's: its end's line); the offsets of an escape after a non-ASCII character of its literal, counted in CPython's
# bytes (the character as its \U escape's 10); a backslash before an f-string's brace, warned of by the tokenizer, first
for s, mode in [("'|z'", "eval"), ("'|z'\n", "eval"), ("1+||\n'|z'", "eval"), ("'''a\n|z'''", "eval"), ("x='|z'", "exec"),
                ("'|z'", "single"), ("'|z'\n", "single"), ("s=f'''a\nb|z\nc'''\n", "exec"), ("s=f'''a\nb|z\nc'''", "exec"),
                ("x = '\xe9|z'\n", "exec"), ("x='\xe9|z'", "exec"), ("x='\xe9'+'|z'", "exec"), ("\xe9='|z'", "exec"),
                ("x = '\xe9|z' + 'aaaaaaaaaaaaaaaaaaaaaaaaaa'", "exec"), ("x = '\xe9\xe9|z' + 'aaaaaaaaaaaaaaaaaaaaaaaaaa'", "exec"),
                ("x = '''a\n\xe9|z'''", "exec"), ("x = '''a\n\xe9|z'''+'aaaaaaaaaaaaaaaaaaaaaa'", "exec"),
                ("x = '|400\xe9|z'", "exec"), ("f'{1:\xe9|z}'", "exec"), ("f'{1:|z\xe9}'", "exec"),
                ("f'|z|{{'", "exec"), ("f'|z|}}'", "exec"), ("f'a|{{'", "exec"), ("f'|{{|z'", "exec"), ("f'|{{'\n", "exec"),
                ("x=1\nf'|{{'\n", "exec"), ("f'''a\n|{{'''", "exec"), ("f'\xe9|{{'", "exec"), ("f'|||{{'", "exec")]:
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            compile(src(s), "g.py", mode)
        except SyntaxError:
            pass
    shown = [(x.lineno, str(x.message)[:4]) for x in w]
    with warnings.catch_warnings():
        warnings.simplefilter("error")
        try:
            compile(src(s), "g.py", mode)
            print("text", ascii(s), mode, shown, "compiled")
        except SyntaxError as e:
            print("text", ascii(s), mode, shown, e.msg[:4], e.lineno, e.offset, e.end_lineno, e.end_offset, ascii(e.text))

# (review of #11101) no warning for a raw f-string's brace or an escaped backslash's; each part of an f-string warns
for s in ["rf'|{{'", "f'||{{'", "f'|z|{{|q|{{'", "f'''{1}\n{2}|z\n{3}|q'''", "f'''{1}|z\n{2}|z'''"]:
    show("compile " + ascii(s), lambda: compile(src(s), "<f>", "exec"))

# (review of #11101) "single" mode: the first statement's warnings only, before the error that there is a second
for s in ["pass\n'|z'\n", "'|z'\npass\n", "if 1:\n  '|z'\npass\n", "if 1:\n  pass\n'|z'\n", "x = 1; y = '|z'\n",
          "'|z'; '|q'\npass\n", "x = ('|z',\n'|q')\npass\n"]:
    show("single " + ascii(s), lambda: compile(src(s), "<input>", "single"))
    with warnings.catch_warnings():
        warnings.simplefilter("error")
        try:
            compile(src(s), "<input>", "single")
        except SyntaxError as e:
            print("    error", e.msg[:30], e.lineno, e.offset)

# (review of #11101) a module whose SyntaxWarning a filter makes an error isn't imported: imported again, it compiles
# again
with open(os.path.join(d, "escmod_retry_6535.py"), "w") as fh:
    fh.write(src("sentinel = 23\nvalue = '|z'\n"))
with warnings.catch_warnings():
    warnings.simplefilter("error", SyntaxWarning)
    try:
        import escmod_retry_6535
    except SyntaxError as e:
        print("import error", e.lineno, "escmod_retry_6535" in sys.modules)
with warnings.catch_warnings(record=True) as w:
    warnings.simplefilter("always")
    import escmod_retry_6535
print("import again", escmod_retry_6535.sentinel, [(x.lineno, x.category.__name__) for x in w])
