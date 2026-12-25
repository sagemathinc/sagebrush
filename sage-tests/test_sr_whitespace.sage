# Text of a symbolic expression: Python's whitespace is a space, U+001C-U+001F and U+00A0 too (#22454: U+001F, the
# separator in the engine's requests, cut the rest off). Outputs from Sage 10.10.
def show(f):
    try:
        return str(f())
    except Exception as e:
        return "error"
for n in [0x9, 0xa, 0xb, 0xc, 0xd, 0x1c, 0x1d, 0x1e, 0x1f, 0x20, 0x85, 0xa0, 0x1680, 0x2003, 0x2028, 0x3000, 0x0, 0x1, 0x1b, 0x7f, 0x200b, 0xfeff]:
    c = chr(n)
    print(hex(n), [show(lambda: SR(s)) for s in ["x" + c + "+1", c + "x", "x+1" + c, "x+1" + c + "+y", "sin(x" + c + ")"]])
c = "\x1f"
x, y = var("x, y")
print(show(lambda: symbolic_expression("x" + c + "+ y")), show(lambda: SR("x" + c + "^2 + y").diff(x)), show(lambda: SR("x" + c + "- 1").subs(x=3)))
# (nor is a name cut there)
print(show(lambda: SR(PolynomialRing(QQ, "a" + c + "b").gen()) + 1))
