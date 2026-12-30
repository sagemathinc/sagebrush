# The twin of examples/ec_nf_lines.rs with the exact Python version: the same curves, the same lines.
# Run with Sagebrush's Sage mode (or Sage itself): COUNT, SLICE and SLICES from the environment.
import os
count, sl, slices = int(os.environ["COUNT"]), int(os.environ.get("SLICE", 0)), int(os.environ.get("SLICES", 1))
FIELDS = [[1, 0, 1], [-5, 0, 1], [5, 0, 1], [-6, 0, 1], [3, 0, 1], [7, 0, 1], [-2, 0, 0, 1], [-8, -2, -1, 1],
          [1, 0, 0, 0, 1], [-2, 0, 0, 0, 1]]
x = polygen(QQ, 'x')
state = [0]
def rnd(n):
    state[0] = (state[0]*6364136223846793005 + 1442695040888963407) % 2^64
    return (state[0] >> 33) % n
for fi, f in enumerate(FIELDS):
    K = NumberField(sum(c*x^j for j, c in enumerate(f)), 'a'); g = K.gen(); n = len(f) - 1
    state[0] = 2026 + fi
    for i in range(count):
        a = []
        for w in (1, 2, 3, 4, 6):
            num = [rnd(9) - 4 for _ in range(n)]
            m = 2^rnd(w + 2) * 3^rnd(w // 2 + 2)
            a.append(sum(c*m*g^j for j, c in enumerate(num)))
        if i % slices != sl:
            continue
        try:
            E = EllipticCurve(K, a)
        except ArithmeticError:
            print(fi, i, "singular"); continue
        rows = sorted("%s.%s.%s:%s:%s:%s:%s" % (d.prime().smallest_integer(), d.prime().residue_class_degree(),
                      d.prime().ramification_index(), d.kodaira_symbol(), d.conductor_valuation(), d.tamagawa_number(),
                      d.discriminant_valuation()) for d in E.local_data())
        print(fi, i, E.conductor().norm(), " ".join(rows), flush=True)
