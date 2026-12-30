# The optimization problems that test/packs/quadprog_ipm.py ("the multipliers and their signs") and test/matlab-optim.test.ts
# (fmincon's first three) solve, built from their answers: a fixed seed draws the solution, which constraints hold with
# equality there and their positive multipliers, and the linear term and the right-hand sides follow from
#     grad f(x) + A'*ineqlin + Aeq'*eqlin + J'*ineqnonlin - lower + upper = 0
# in exact arithmetic. Every objective is strictly convex and every feasible set convex, so that point is the only minimum.
#   python3 test/optim_examples.py            the problems and their answers, as the two tests have them
#   python3 test/optim_examples.py --check    and whether they do
import random, sys
from fractions import Fraction as Q
from pathlib import Path

R = random.Random(20261230)
dot = lambda a, b: sum((x * y for x, y in zip(a, b)), Q(0))
rows = lambda M, v: [dot(r, v) for r in M]
back = lambda M, v: [dot(c, v) for c in zip(*M)]
nonzero = lambda k: R.choice([i for i in range(-k, k + 1) if i])


def num(v):
    v = Q(v)
    s = str(v.numerator) if v.denominator == 1 else repr(float(v))
    assert Q(s) == v
    return s


def shown(v, digits=5):
    s = "%.*f" % (digits, float(v))
    return s.lstrip("-") if not float(s) else s


def quadratic(n):
    """H = M'M + I with whole numbers, and no zero in it."""
    while True:
        M = [[R.randint(-2, 2) for _ in range(n)] for _ in range(n)]
        H = [[dot(a, b) + (i == j) for j, b in enumerate(zip(*M))] for i, a in enumerate(zip(*M))]
        if all(v for r in H for v in r):
            return H


matrix = lambda M: "[" + ", ".join("[" + ", ".join(num(v) for v in r) + "]" for r in M) + "]"
vector = lambda v: "[" + ", ".join(num(x) for x in v) + "]"
lines = []                      # (file, the text it has)

# ---- quadprog: two variables, three inequalities, two of them met with equality
H = quadratic(2)
x = [Q(nonzero(6), 2) for _ in range(2)]
while True:
    A = [[nonzero(4), nonzero(4)] for _ in range(3)]
    if all(A[i][0] * A[j][1] != A[i][1] * A[j][0] for i in range(3) for j in range(i)):
        break
lam = [Q(R.randint(1, 8), 2) for _ in range(3)]
free = R.randrange(3)
lam[free] = Q(0)
b = [v + (R.randint(1, 5) if i == free else 0) for i, v in enumerate(rows(A, x))]
f = [-(g + a) for g, a in zip(rows(H, x), back(A, lam))]
value = dot(x, rows(H, x)) / 2 + dot(f, x)
lines.append(("packs/quadprog_ipm.py", "H, f, A, b = %s, %s, %s, %s" % (matrix(H), vector(f), matrix(A), vector(b))))
lines.append(("packs/quadprog_ipm.expected", "inequalities 1 " + " ".join(shown(v) for v in [value, *x])))
lines.append(("packs/quadprog_ipm.expected", "{'ineqlin': %s, 'eqlin': [], 'lower': [0.0, 0.0], 'upper': [0.0, 0.0]}" % [float(v) for v in lam]))

# ---- quadprog: three variables, an equality, one variable at its lower bound and one at its upper
H = quadratic(3)
x = [Q(nonzero(6), 2) for _ in range(3)]
low, high, inside = R.sample(range(3), 3)
lb, ub = [v - R.randint(1, 3) for v in x], [v + R.randint(1, 3) for v in x]
lb[low], ub[high] = x[low], x[high]
aeq = [nonzero(3) for _ in range(3)]
pull = [Q(0)] * 3
pull[low], pull[high] = -Q(R.randint(1, 6), 2), Q(R.randint(1, 6), 2)
eq = Q(nonzero(6), 2)
f = [-(g + a * eq + p) for g, a, p in zip(rows(H, x), aeq, pull)]
value = dot(x, rows(H, x)) / 2 + dot(f, x)
lines.append(("packs/quadprog_ipm.py", "H3, f3, bounds = %s, %s, dict(Aeq=[%s], beq=[%s], lb=%s, ub=%s)" % (matrix(H), vector(f), vector(aeq), num(dot(aeq, x)), vector(lb), vector(ub))))
lines.append(("packs/quadprog_ipm.expected", "bounds 1 " + " ".join(shown(v) for v in [value, *x])))

# ---- fmincon: bowl(x) + c*x, with bowl(x) = (p*x)^4 + (q*x)^2
while True:
    p, q = [nonzero(2), nonzero(2)], [nonzero(3), nonzero(3)]
    if p[0] * q[1] != p[1] * q[0]:
        break
bowl = lambda x: dot(p, x) ** 4 + dot(q, x) ** 2
slope = lambda x: [4 * dot(p, x) ** 3 * a + 2 * dot(q, x) * b for a, b in zip(p, q)]
TS = "matlab-optim.test.ts"


def terms(c, names=("x(1)", "x(2)")):
    out = ""
    for v, name in zip(c, names):
        if v:
            size = "" if abs(v) == 1 else num(abs(v)) + "*"
            out += (" - " if v < 0 else " + ") + size + name
    return out


def linear(c):
    out = terms(c)
    return "-" + out[3:] if out.startswith(" - ") else out[3:]


def point(step, reach):
    while True:
        x = [Q(nonzero(reach), step) for _ in range(2)]
        if Q(1, 2) <= abs(dot(p, x)) <= 2:
            return x


row = lambda v: "[" + " ".join(num(x) for x in v) + "]"
objective = lambda c: "@(x) bowl(x)" + terms(c)
lines.append((TS, "bowl = @(x) (%s)^4 + (%s)^2;" % (linear(p), linear(q))))
# (one inequality, met)
x, a, m = point(4, 7), [nonzero(4), nonzero(4)], Q(R.randint(1, 6))
c = [-(g + m * v) for g, v in zip(slope(x), a)]
start = [v - 2 * w for v, w in zip([Q(round(v)) for v in x], a)]
lines.append((TS, "x = fmincon(%s, %s, %s, %s, [], [], [], [], [], o);" % (objective(c), row(start), row(a), num(dot(a, x)))))
lines.append((TS, '"%s      1     2"' % " ".join(shown(v, 4) for v in x)))
# (an equality, and an inequality that isn't met; from a point off both)
x, a, e, m = point(4, 7), [nonzero(4), nonzero(4)], [nonzero(3), nonzero(3)], Q(nonzero(6))
c = [-(g + m * v) for g, v in zip(slope(x), e)]
start = [Q(round(v)) + 3 * w for v, w in zip(x, a)]
lines.append((TS, "x = fmincon(%s, %s, %s, %s, %s, %s, [], [], [], o);" % (objective(c), row(start), row(a), num(dot(a, x) + R.randint(1, 4)), row(e), num(dot(e, x)))))
lines.append((TS, '"%s"' % " ".join(shown(v, 4) for v in x)))
# (the points of a disc, inside bounds: at its edge, in the direction 3:4)
while True:
    centre, r = [Q(nonzero(15), 10) for _ in range(2)], Q(R.randint(1, 4), 2)
    way = [Q(3, 5) * R.choice((-1, 1)), Q(4, 5) * R.choice((-1, 1))]
    x = [v + r * w for v, w in zip(centre, way)]
    if Q(1, 2) <= abs(dot(p, x)) <= 2:
        break
m = Q(R.randint(1, 4))
c = [-(g + 2 * m * (v - w)) for g, v, w in zip(slope(x), x, centre)]
lb, ub = [v - Q(R.randint(2, 9), 10) for v in x], [v + Q(R.randint(2, 9), 10) for v in x]
minus = lambda v: (" - " if v > 0 else " + ") + num(abs(v))
lines.append((TS, "disc = @(x) deal((x(1)%s)^2 + (x(2)%s)^2 - %s, []);" % (minus(centre[0]), minus(centre[1]), num(r * r))))
lines.append((TS, "[x, f, k] = fmincon(%s, %s, [], [], [], [], %s, %s, disc, o);" % (objective(c), row(centre), row(lb), row(ub))))
lines.append((TS, '"%s 1"' % " ".join(shown(v, 4) for v in [*x, bowl(x) + dot(c, x)])))

here, missing = Path(__file__).parent, 0
for name, text in lines:
    there = text in (here / name).read_text() if "--check" in sys.argv else True
    missing += not there
    print(name + ":", text, "" if there else "   <- NOT THERE")
sys.exit(1 if missing else 0)
