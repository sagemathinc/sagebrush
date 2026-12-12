# A finite field element from a vector: its coordinates over the prime field,
# from a vector of GF(p)^n only (audit B1903 #10).
def t(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__)
F = GF(2); K = GF(4, 'a')
t(lambda: K(vector(F, [0, 1])))
t(lambda: K(vector(F, [1, 1])))
t(lambda: K(vector(ZZ, [0, 1])))
t(lambda: K(vector(F, [1])))
