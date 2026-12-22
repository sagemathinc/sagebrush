# Forms as elements, as Sage 10.10's: scalars, truth, membership, and the newforms among them.
def show(label, fn):
    try:
        print(label, '|', fn())
    except Exception as e:
        print(label, '| ERR', type(e).__name__)
C = CuspForms
f, g = C(23).gens()
N = Newforms(37, names='a')[1]
print(f/2, f - g/3, bool(C(23)(0)), bool(f), C(23).gen(-1))
print([f in C(23), f in ModularForms(23), ModularForms(23).gen(2) in C(23), f in C(11), N in C(37), Newforms(11)[0] == C(11).gen(0), N == C(37).gen(0), N == C(37).gen(1)])
print(C(37)(N))
show("f * 0.5", lambda: f * 0.5)
show("f / 0", lambda: f / 0)
show("gen 5", lambda: C(23).gen(5))
