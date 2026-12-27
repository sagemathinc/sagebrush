# A SyntaxError's place and text in eval mode, whose source gets no final newline of its own (#17725), and str() of one
# whose filename is a str subclass (#23180). Recorded from CPython 3.14.10 (python3 -I test/syntaxerror_eval_cases.py).
import ast
import warnings

SRC = ["1 +", "x.", "1 +  # c", "(1", "", "  ", "# c", "\n", "1 +\n", "1 + \\", "1 + \\\n", "x y", "x +\n\n", "[1,", "f(", "'abc", "'''abc", "'''a\nb", "f'{", "f'{x", "f'{x!", "f'abc", "f'''a", "1 if x", "lambda", "lambda x", "not", "a b", "x = 1", "x\ny", "x;", "é +", "é.", "(é", "\t1 +", " 1 +", "  1", "1 +\r", "1 +\r\n", "1 +\n# c", "(1 +\n", "(1 +\n2", "{1:", "{1", "{", "a.b.", "x[", "x[1", "x[1:", "yield", "await", "*", "*a", "**a", "x :=", "(x :=", "1_", "0x", "1e", "1..", "'a' 'b", "@", "$", "?", "x!", "!", "x if y else", "x for", "[x for", "[x for x in", "x in", "x not", "x is", "-", "~", "...", "1,", ",", "if", "if x:", "pass", "import a", ")", "(1]", "\\", "\\\n", "\x0c1 +", "1 +;", "print 1", "None = 1", "f() = 1", "x ==", "x <", "x and", "b'é", "b'é'", "u'", "'\\", "'a\\", "\"", "0777", "1__0", "a?", "€", "x € y", "1 +\\\n  # c", "1 +\n  ", "1 +    ", "x.   ", "(  ", "f'{a b}'", "f'{a", "f'{a:", "f'{a:{", "f'{}'", "f'{a +}'", "t'{", "(a, b", "(a b", "[a b", "{a b", "{a: b c", "f(a b", "f(a, b", "f(a=", "f(**", "f(a for a in b, c"]


def show(label, f):
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        try:
            f()
            r = "ok"
        except SyntaxError as e:
            r = "%s %s | %r" % (type(e).__name__, e, e.args[1][1:])
        except Exception as e:
            r = "%s %s" % (type(e).__name__, e)
    print(label, "->", ascii(r), *[ascii((str(w.message), w.lineno)) for w in caught])


for s in SRC:
    show("compile " + ascii(s), lambda: compile(s, "<no file>", "eval"))
    show("ast " + ascii(s), lambda: ast.parse(s, "<no file>", "eval"))
print("== a bracket never closed, the tokenizer at the end of the source already")
for s in ["(a,\n $", "{\r**a+,", "(a,\n + b +,", "(\n)+ (\n,", "(a,\n b c", "(a,\n +", "(a,\n $\n", "(a, $", "a) $", "(a,\n b c 'x"]:
    show("eval " + ascii(s), lambda: ast.parse(s, "<no file>", "eval"))
    show("exec " + ascii(s), lambda: ast.parse(s, "<no file>"))
print("== exec: the text of an earlier line")
for s in ["(1 +\n2", "(1 +\n2\n", "x = [\n1,\n2", "f(a,\n  b c\n", "x = {1:\n2\n"]:
    show(ascii(s), lambda: ast.parse(s, "<no file>"))
print("== eval and literal_eval")
for s in ["1 +", " 1 +", "x.", "(1", "x y", "", "'a", "1 +\n", "'\\d' +", "'\\d'"]:
    show("eval " + ascii(s), lambda: eval(s, {}))
    show("literal_eval " + ascii(s), lambda: ast.literal_eval(s))
print("== a str subclass as the filename")


class S(str):
    def __str__(self):
        return "other"


for args in [(S("a/f.py"), 1, 1, "x", 1, 2), (S("f.py"), None, None, None), ("a/", 2, 1, "x"), (S(""), 3, 1, "x"), (b"f", 1, 1, "x")]:
    print(ascii(str(SyntaxError("m", args))))
print("== a code object runs in the mode it was compiled in")
for s in ["print(1)\n  ", "1+1\n  ", "1+1", "None", "pass", "pass\n  ", "x = 3; x", "x = 4\n", "for i in 1, 2: i\n", "'a'; 'b'", " 1+1", "print(1) # c", "1/0"]:
    for mode in "eval", "exec", "single":
        for run in eval, exec:
            ns = {}
            try:
                c = compile(s, "<no file>", mode)
                r = repr(run(c, ns))
            except Exception as e:
                r = type(e).__name__ + " " + str(e)
            print(ascii(s), mode, run.__name__, "->", r, ns.get("x"))
