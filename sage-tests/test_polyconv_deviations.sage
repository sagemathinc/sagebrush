# Where Sagebrush converts an expression to a polynomial over a number field and Sage 10.10 refuses it: see
# test_polyconv_deviations.deviations.md.
def show(label, f):
    try:
        print(label, "|", f())
    except Exception as e:
        print(label, "| ERR", type(e).__name__)


w = SR.var('w')
for d in (2, 6, 3):
    K = QQ[sqrt(-d)]; P = K['w']; r = sqrt(d)
    show("I*sqrt(%s)*w" % d, lambda: P(I*r*w))
    show("2*I*sqrt(%s)*w" % d, lambda: P(2*I*r*w))
    show("w^2 - 3*I*sqrt(%s)*w + 1" % d, lambda: P(w^2 - 3*I*r*w + 1))
    show("I*sqrt(%s)*w is a*w" % d, lambda: P(I*r*w) == K.gen()*P.gen())
