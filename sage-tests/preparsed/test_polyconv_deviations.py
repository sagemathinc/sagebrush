# Generated from ../test_polyconv_deviations.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_2 = Integer(2); _sage_const_6 = Integer(6); _sage_const_3 = Integer(3); _sage_const_1 = Integer(1); _sage_const_14 = Integer(14); _sage_const_12 = Integer(12); _sage_const_5 = Integer(5); _sage_const_4 = Integer(4)# Where Sagebrush converts an expression to a polynomial over a number field and Sage 10.10 refuses it: see
# test_polyconv_deviations.deviations.md.
def show(label, f):
    try:
        print(label, "|", f())
    except Exception as e:
        print(label, "| ERR", type(e).__name__)


w = SR.var('w')
for d in (_sage_const_2 , _sage_const_6 , _sage_const_3 ):
    K = QQ[sqrt(-d)]; P = K['w']; r = sqrt(d)
    show("I*sqrt(%s)*w" % d, lambda: P(I*r*w))
    show("2*I*sqrt(%s)*w" % d, lambda: P(_sage_const_2 *I*r*w))
    show("w^2 - 3*I*sqrt(%s)*w + 1" % d, lambda: P(w**_sage_const_2  - _sage_const_3 *I*r*w + _sage_const_1 ))
    show("I*sqrt(%s)*w is a*w" % d, lambda: P(I*r*w) == K.gen()*P.gen())
# Factors over RDF: each root is the double nearest to the exact one.
t = polygen(RDF, 't')
for f in (t**_sage_const_2  - _sage_const_14 *t + _sage_const_12 , t**_sage_const_2  - _sage_const_5 *t + _sage_const_6 , t**_sage_const_2  - _sage_const_4 ):
    show(f, f.factor)