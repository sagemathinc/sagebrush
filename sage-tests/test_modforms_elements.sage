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
z = f - f
print(0 == z, f == 0, 0 == f, f != 0, f == 1, z == 1)
print(f + 0 == f, 0 + f == f, f - 0 == f, 0 - f == -f, sum([f, g, f]) == 2*f + g)
show("f + 1", lambda: f + 1)
show("1 + f", lambda: 1 + f)
show("1 - f", lambda: 1 - f)
show("f + 0.0", lambda: f + 0.0)
show("0.0 == z", lambda: 0.0 == z)
show("None", lambda: C(23).gen(None))
show("f == None", lambda: (f == None, z == None, z == '', z == []))

# a form of one level in the space of another: a form of the space when it is equal to one, though it is not "in" it
f = C(11).gen(0); g = C(33)(f)
print(C(22)(f), C(22)(f).parent() == C(22), f in C(22), g in C(11), C(22)(f) == f)
print(C(22)(f).q_expansion(12) == f.q_expansion(12), C(22)(g).q_expansion(12) == f.q_expansion(12), C(11)(g) == f)
print(C(44)(f) == C(44)(C(22)(f)), C(121)(f), ModularForms(22)(ModularForms(11).gen(1)))
E4 = ModularForms(1, 4).gen(0); print(ModularForms(4, 4)(E4), ModularForms(1, 4)(ModularForms(4, 4)(E4)) == E4)
show("level 23", lambda: C(23)(f))
show("weight 4", lambda: C(11, 4)(f))
show("not old", lambda: C(11)(C(22).gen(0)))
show("not new", lambda: C(22).new_subspace()(f))
show("not Eisenstein", lambda: ModularForms(22).eisenstein_subspace()(f))
print(C(11)(C(23)(0)), C(11, 4)(C(11)(0)))
