# The real part of the square root of a real constant f(1/7 + f(1/7 + ...)/3) nested 160 times (480 levels), and for
# some 300 times (900 levels), against the same steps in RealField(2000).  An argument evaluated twice at each level
# would double the time with each: the test has a time limit.
fs = dict(tanh=tanh, coth=coth, sech=sech, csch=csch, sinh=sinh, cosh=cosh, tan=tan, cot=cot, sec=sec, csc=csc, sin=sin,
          cos=cos, arctan=arctan, arcsinh=arcsinh, log=lambda t: log(3 + t))
R = RealField(2000)
for name in fs:
    f = fs[name]; v = SR(1); w = R(1); out = [name]
    steps = (160, 300) if name in ("tanh", "sech", "tan") else (160,)
    for i in range(max(steps)):
        v = f(1/7 + v/3); w = f(R(1)/7 + w/3)
        if i + 1 in steps:
            out.append(abs(sqrt(v).real_part().n(53) - sqrt(w).n(53)) < 1e-14)
    print(*out)
v = SR(1)
for i in range(160): v = tanh(1 + v)
print(sqrt(v).real_part().n(53))
# (a sum with multiples of pi*I/2, which make them real or imaginary)
for f in (tanh, coth, sech, csch, sinh, cosh):
    v = SR(1)/3
    for i in range(40): v = f(1/7 + v/3)
    print([bool(f(v + k*pi*I/2).real_part() == 0) for k in (1, 2, 3)], [bool(f(v + k*pi*I/2).imag_part() == 0) for k in (1, 2, 3)])
