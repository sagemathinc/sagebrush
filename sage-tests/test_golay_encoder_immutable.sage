# A Golay code's encoder matrix is immutable, its generator_matrix() a fresh mutable copy: setting an entry of
# either never changes the code's encodings (audit B1337 #3: a mutated encoder matrix corrupted encoding)
def show(label, f):
    try:
        print(label, "|", f())
    except Exception as e:
        print(label, "| ERR", type(e).__name__)
for F, ext in [(GF(2), True), (GF(2), False), (GF(3), True), (GF(3), False)]:
    C = codes.GolayCode(F, ext)
    H = C.parity_check_matrix()
    E = C.encoder()
    show("%s %s encoder matrix immutable" % (F, ext), lambda: E.generator_matrix().is_immutable())
    def set_encoder():
        E.generator_matrix()[0, 0] = 0
        return "set"
    show("%s %s set encoder entry" % (F, ext), set_encoder)
    G = C.generator_matrix()
    show("%s %s generator_matrix mutable" % (F, ext), lambda: not G.is_immutable())
    G[0, 0] = 0
    c = E.encode(vector(F, [1] + [0] * (C.dimension() - 1)))
    show("%s %s encoding after mutation" % (F, ext), lambda: (c.hamming_weight(), H * c == 0, c in C, c == C.generator_matrix()[0]))
