# A polynomial over an inexact field with another ring (lib/_sage_rpoly.py; test/rpoly-mixed.test.ts): with a number
# field that has an embedding both meet in a common polynomial ring, as in Sage; t(w) goes through the real embedding;
# Zmod(1)[u] is outside the class families probed in Sage and gets sagebrush's own refusal.
def show(f):
    try:
        print(f())
    except Exception as e:
        print("%s: %s" % (type(e).__name__, e))
t = RR['t'].gen()
K.<w> = QuadraticField(2)
show(lambda: t + w * K['t'].gen())
show(lambda: K['t'].gen() + 1 == t + 1)
show(lambda: t(w))
show(lambda: (K['t'].gen() + 1)(t))
show(lambda: t / Zmod(1)['u'].gen())
