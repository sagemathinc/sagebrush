"""Small, deterministic operand domains. Only values of a known parent enter the live pool."""
from dataclasses import dataclass

PREC = (24, 53, 80, 200)
REAL = ("RR", "RDF", *(f"RealField({p})" for p in PREC))
COMPLEX = ("CC", "CDF", *(f"ComplexField({p})" for p in PREC))
FIELDS = REAL + COMPLEX
PRIME = ("GF(2)", "GF(3)", "GF(5)", "GF(7)", "GF(11)")
FINITE = PRIME + ("GF(4,'a')", "GF(9,'a')", "GF(25,'a')", "Zmod(8)", "Zmod(12)", "Zmod(15)")
BASE = ("ZZ", "QQ", "RR", "CC", *PRIME)
MIXED = ("ZZ", "QQ", *FIELDS, "AA", "QQbar", "GF(7)", "Zmod(8)", "QuadraticField(2,'b')",
         "SR", "float", "int", "complex", "np.int64", "np.float64", "np.complex128")
BINARY = ("+", "-", "*", "/", "^")
COMPARE = ("==", "<")
TRANS = ("sqrt", "exp", "log", "sin", "cos", "tan", "sinh", "cosh", "tanh",
         "arcsin", "arccos", "arctan", "arcsinh", "arccosh", "arctanh")
OPS = {
    "exact": ("literal", *BINARY, "//", "%", "gcd", "lcm", "xgcd", "factor", "divisors",
              "is_prime", "next_prime", "prime_range", "euler_phi", "moebius", "crt",
              "inverse_mod", "power_mod", "binomial", "factorial", "valuation", "digits",
              "isqrt", "is_square", "floor", "ceil", "round", "QQ", "ZZ"),
    "fields": ("literal", *BINARY, *TRANS, "n", "exact_rational", "simplest_rational",
               *COMPARE, "hash"),
    "coercion": (*BINARY, *COMPARE),
    "poly": ("list", "dict", "str", *BINARY, "gcd", "xgcd", "quo_rem", "factor", "roots",
             "resultant", "discriminant", "derivative", "call", "groebner_basis", "multi_factor"),
    "finite": ("convert", *BINARY, "sqrt", "nth_root", "multiplicative_order", "log",
               "minpoly", "iterate", "ZZ"),
}


@dataclass(frozen=True)
class Value:
    parent: str
    text: str


@dataclass(frozen=True)
class Statement:
    op: str
    template: str
    args: tuple[Value, ...]
    result: str = ""  # empty for terminal results whose parent depends on dispatch

    @property
    def expr(self):
        return self.template.format(*(a.text for a in self.args))


def literal(p, r):
    k = r.randint(-9, 9)
    if p in FIELDS:
        x = r.choice([str(k), f"{k}/3", repr(r.choice(["-0.0", "0.0", "NaN", "+inf", "-inf", "0.1"]))])
        if p in COMPLEX and r.randrange(2):
            x += f", {r.randint(-3, 3)}"
    elif p == "QQ":
        x = f"{k}/{r.randint(1, 8)}"
    elif p.startswith("GF(") and "," in p:
        x = f"[{k}, {r.randint(0, 4)}]"
    elif p.startswith("Quadratic"):
        return Value(p, f"({p}.gen() + {k})")
    else:
        x = str(k)
    return Value(p, f"{p}({x})")


def draw(area, op, r, live):
    pick = r.choice

    def val(p):
        if live.get(p) and r.randrange(2):
            return Value(p, pick(live[p]))
        return literal(p, r)

    def num(a=-16, b=16):
        return Value("ZZ", str(r.randint(a, b)))

    def stmt(template, *args, result=""):
        return Statement(area + "." + op, template, args, result)

    def binary(a, b, result=""):
        return stmt("({}) " + op + " ({})", a, b, result=result)

    if area == "coercion":
        p, q = r.sample(MIXED, 2)
        return binary(val(p), val(q))

    if area == "exact":
        p = pick(("ZZ", "QQ"))
        if op == "literal":
            a = pick([literal(p, r), num(0, 0), num(), Value("ZZ", str(pick([-1, 1]) * (2**pick([64, 127, 256]) + r.randrange(4))))])
            return stmt("{}", a, result=a.parent)
        if op in ("QQ", "ZZ"):
            x, y = num().text, num(1, 9).text
            a = pick([Value("str", repr(x)), Value("tuple", f"({x}, {y})"),
                      Value("float", f"float({x}/{y})"), literal("RR", r)])
            return stmt(op + "({})", a, result=op)
        if op == "^":
            return binary(val(p), pick([num(-5, 5), literal("QQ", r)]))
        if op in (*BINARY, "//", "%"):
            return binary(val(p), val(p), p if op in "+-*" else "")
        if op in ("gcd", "lcm", "xgcd"):
            return stmt(op + "({}, {})", val(p), val(p))
        if op == "crt":
            return stmt("crt({}, {}, {}, {})", num(), num(), num(2, 9), num(2, 9))
        if op == "power_mod":
            return stmt("power_mod({}, {}, {})", num(), num(-3, 8), num(2, 19))
        if op in ("inverse_mod", "binomial"):
            return stmt(op + "({}, {})", num(), num(1, 12))
        if op in ("digits", "valuation"):
            return stmt("({})." + op + "({})", num(), num(2, 10))
        if op in ("isqrt", "is_square"):
            return stmt("({})." + op + "()", num())
        if op in ("floor", "ceil", "round"):
            return stmt(op + "({})", val("QQ"))
        return stmt(op + "({})", num(-3, 30))

    if area == "fields":
        p = pick(REAL if op.endswith("rational") else FIELDS)
        a = val(p)
        if op == "literal":
            return stmt("{}", a, result=p)
        if op == "hash":
            q = pick(FIELDS + ("QQ", "ZZ"))
            b = val(q)
            if r.randrange(2):
                k = num(-2, 2).text
                a, b = Value(p, f"{p}({k})"), Value(q, f"{q}({k})")
            return stmt("len({{{}, {}}})", a, b)
        if op in BINARY + COMPARE:
            return binary(a, val(pick(FIELDS)))
        if op == "n":
            return stmt("n({}, digits={})", a, num(2, 50))
        if op.endswith("rational"):
            return stmt("({})." + op + "()", a)
        return stmt(op + "({})", a)

    if area == "finite":
        p = pick(FINITE)
        a = val(p)
        if op == "convert":
            return stmt("{}", literal(p, r), result=p)
        if op in BINARY:
            return binary(a, num(-4, 8) if op == "^" else val(p), p if op in "+-*" else "")
        if op == "iterate":
            return stmt("list({})", Value("ring", p))
        if op == "ZZ":
            return stmt("ZZ({})", a, result="ZZ")
        if op in ("log", "nth_root"):
            return stmt("({})." + op + "({})", a, val(p) if op == "log" else num(2, 5))
        return stmt("({})." + op + "()", a)

    if op in ("groebner_basis", "multi_factor"):
        ring = pick(("QQ", *PRIME)) + "['x','y']"
        f = Value(ring, f"{ring}('x^2 + {num(1, 7).text}*y')")
        if op == "multi_factor":
            return stmt("({}).factor()", f)
        g = Value(ring, f"{ring}('y^2 - {num(1, 7).text}*x')")
        return stmt(ring + ".ideal([{}, {}]).groebner_basis()", f, g)

    base = pick(BASE)
    ring = base + "['x']"

    def poly(shape="list"):
        if live.get(ring) and r.randrange(2) and op not in ("list", "dict", "str"):
            return Value(ring, pick(live[ring]))
        c = [r.randint(-4, 4) for _ in range(r.randint(2, 5))]
        arg = {"list": c, "dict": dict(enumerate(c)), "str": f"x^{len(c)-1} + {c[0]}"}[shape]
        return Value(ring, f"{ring}({arg!r})")

    if op in ("list", "dict", "str"):
        return stmt("{}", poly(op), result=ring)
    a = poly()
    if op in BINARY:
        return binary(a, num(0, 4) if op == "^" else poly(), ring if op in "+-*" else "")
    if op in ("gcd", "xgcd", "quo_rem", "resultant"):
        return stmt("({})." + op + "({})", a, poly())
    if op == "roots":
        return stmt("({}).roots(ring={}, multiplicities={})", a, Value("ring", pick((base, "CC", "RR"))),
                    Value("bool", pick(("True", "False"))))
    if op == "call":
        return stmt("({})({})", a, val(base))
    return stmt("({})." + op + "()", a)
