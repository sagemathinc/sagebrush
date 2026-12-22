# sqrt() modulo a power of 2 or a composite n >= 12167: Sagebrush returns the least root, Sage 10.10 another one
# (design/sage-deviations.md, "Square roots modulo n"). Both square back to a.
for a, n in [(3295473920, 2**32), (63, 2 * 3**9), (18, 7**4 * 9)]:
    r = Mod(a, n).sqrt()
    print("Mod(%s, %s).sqrt() = %s, squares back: %s" % (a, n, r, r * r == Mod(a, n)))
