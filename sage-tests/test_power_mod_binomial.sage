# power_mod with a negative modulus, exponents 0 and -1 (B34 F1), and binomial with a rational lower
# argument (B34 F2): each row as Sage 10.10 prints it, a refusal as its type and message.
def show(label, f):
    try:
        r = f()
        print(label, "|", r, "|", parent(r))
    except Exception as e:
        print(label, "|", type(e).__name__, "|", e)

for a in [0, 1, 2, 3, -2, 7, 10, 12, -13, 2^70 + 1]:
    for m in [-1, 1, -2, 2, -5, 5, -7, -12, 12, -(2^61 - 1), 2^64]:
        for k in [0, -1, -2, -3, 1, 2, 5]:
            show("power_mod(%d,%d,%d)" % (a, k, m), lambda: power_mod(a, k, m))
for a, k in [(2, 0), (2, -1), (2, 3)]:
    show("power_mod(%d,%d,0)" % (a, k), lambda: power_mod(a, k, 0))

ns = [QQ(3)/2, QQ(-3)/2, QQ(1)/2, QQ(5)/2, QQ(-1)/2, QQ(7)/3, QQ(1)/3, QQ(-5)/3, 0, 1, 3, -3, 10, QQ(4), QQ(-2)]
ks = [QQ(1)/2, QQ(-1)/2, QQ(3)/2, QQ(5)/2, QQ(-5)/2, QQ(9)/2, QQ(1)/3, QQ(4)/3, QQ(7)/3, QQ(-2)/3, QQ(2), QQ(0), QQ(-1), 0, 2, -1, 5]
for n in ns:
    for k in ks:
        show("binomial(%s,%s)" % (n, k), lambda: binomial(n, k))
