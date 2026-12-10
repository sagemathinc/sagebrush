# vectors over ZZ or QQ with a number field scalar (audit B1356 P1 item 2), against Sage
def t(label, fn):
    try:
        r = fn(); print(label, "|", r, "|", r.base_ring())
    except Exception as e:
        print(label, "| ERR", type(e).__name__)
x = polygen(QQ, 'x')
for nm, K in [("C5", CyclotomicField(5,'z')), ("C3", CyclotomicField(3,'z')), ("C4", CyclotomicField(4,'z')), ("Q-1", QuadraticField(-1,'i')), ("Q2", QuadraticField(2,'a')), ("NF2 noemb", NumberField(x^2-2,'b')), ("NF3", NumberField(x^3-3,'c'))]:
    g = K.gen()
    t(nm+" vQQ/g", lambda: vector(QQ,[1,2])/g)
    t(nm+" vQQ*g", lambda: vector(QQ,[1,2])*g)
    t(nm+" g*vQQ", lambda: g*vector(QQ,[1,2]))
    t(nm+" vZZ/g", lambda: vector(ZZ,[1,2])/g)
    t(nm+" vQQ/K(2)", lambda: vector(QQ,[1,2])/K(2))
