# Numerical values of integrals whose integrand is complex, has a part past
# the doubles, or has a removable singularity at a sampled point.
x = var('x')

def close(v, w, eps=1e-6):
    return bool(abs(CC(v) - CC(w)) < eps)

print("complex integrands")
print(close(integrate(exp(I*x), x, 0, pi).n(), 2*I))
print(close(integrate(exp(I*x)/(x + 1), x, 0, 1).n(), integrate(cos(x)/(x + 1), x, 0, 1).n() + I*integrate(sin(x)/(x + 1), x, 0, 1).n()))
print(close(integrate(x^(1/3), x, -1, 1).n(), 9/8 + 3*sqrt(3)/8*I))
print(close(integrate(1/(x + I), x, -1, 1).n(), -I*pi/2))
print(close(integrate(log(x)*cos(x), x, -2, -1).n(), integrate(log(-x)*cos(x), x, -2, -1).n() + I*pi*(sin(2) - sin(1))))

print("a part past the doubles")
print(close(integrate(x/(exp(x) - 1), x, 0, oo).n(), pi^2/6), close(integrate(x^3/(exp(x) - 1), x, 0, oo).n(), pi^4/15))
print(close(numerical_integral(x^2/(exp(x) + 1), 0, 2000)[0], 3/2*zeta(3)))
print(close(numerical_integral(1/cosh(x), 0, 1500)[0], pi/2))

print("removable singularities")
print(close(numerical_integral(sin(x)/x, -1, 1)[0], 2*0.946083070367183))
print(close(numerical_integral((exp(x) - 1)/x, -1, 1)[0], 2.11450175075146))
print(close(numerical_integral((x^2 - 4)/(x - 2), 1, 3)[0], 8))
print(close(numerical_integral((1 - cos(x))/x^2, -1, 1)[0], 0.97277046))

print("a singular point inside")
print(close(integrate(log(abs(x))*cos(x), x, -1, 1).n(), 2*integrate(log(x)*cos(x), x, 0, 1).n()))
print(close(integrate(x^(-2/3), x, -1, 1).n(), 3/2 - 3*sqrt(3)/2*I, 1e-5))

print("tails, cancelling parts, scales, and C's infinities")
def refused(f):
    try:
        f(); return False
    except ValueError:
        return True
print(refused(lambda: integrate(1/(x + I), x, -oo, oo).n()))
print(close(integrate(10^6*x^3 + 1/sqrt(abs(x)), x, -1, 1).n(), 4))
print(close(integrate(1/cosh(x), x, 0, 10^6).n(), pi/2), close(integrate(exp(-x^2)*cosh(x), x, 0, 2000).n(), exp(1/4)*sqrt(pi)/2))
print(close(integrate(log(x), x, -1, 10).n(), 10*log(10) - 11 + I*pi, 3e-6), close(integrate(exp((I - 1)*x), x, 0, oo).n(), (1 + I)/2))
print(close(integrate(x/(exp(1.0*x) - 1), x, 0, oo).n(), pi^2/6), close(integrate(I*x*log(x + 1), x, 1, 2).n(), I*integrate(x*log(x + 1), x, 1, 2).n()))
print(numerical_integral(sin(x)/x, -1, 1, algorithm='qng'), numerical_integral(sin(x)/x, -1, 1, max_points=1))
print(close(numerical_integral(sin(x)/x, -1, 1, algorithm='qags')[0], 1.89216614073437), close(numerical_integral(x^2/(exp(x) + 1), 0, 2000)[0], 1.8030853547394137, 1e-13))
print("a narrow peak where a part is past the doubles")
print(close(integrate(exp(-100*(x - 900)^2)*cosh(x)/cosh(900), x, 0, 1000).n(), sqrt(pi)/10*exp(1/400), 1e-8))

print("a divisor past the doubles before the dividend")
for f, a, b, v in [(cosh(x)/(1 + cosh(x)*(1 + x^2)), 1, oo, 0.7355668755851), (exp(x)/(1 + exp(x)*(1 + x^2)), 0, oo, 1.2679747298526),
                   (exp(x)/(3 + exp(x)*(1 + x)), 0, 2000, 7.0848624819423), (exp(x^2)/(1 + x^2*exp(x^2)), 1, 30, 0.9143132700551),
                   (exp(-100*(x - 900)^2)*cosh(x)/cosh(900), 0, oo, 0.1776890529070), (exp(-x^2)/(exp(-x^2) + exp(-2*x^2))/(1 + x^2), 0, oo, 1.1868327207465),
                   (exp(I*x)*exp(x)/(3 + exp(x)*(1 + x)^2), 0, 2000, 0.1324040262033 + 0.2484145086853*I)]:
    print(close(integrate(f, x, a, b, hold=True).n(), v, 1e-7))

# across the branch cuts of the inverse functions: Sage's values on them
x = SR.var("x")
for f in [arcsin(x), arccos(x), arctanh(x), arccosh(x), log(x), arcsin(x)*x, arccos(x) + exp(x), arcsin(2*x - 1)]:
    for a, b in [(1, 2), (-3, -2), (3/2, 5/2), (-2, 2)]:
        if not (f == arctanh(x) and (a, b) != (3/2, 5/2) and a != -3 or f == arccosh(x) and a == -2):
            z = CDF(integrate(f, x, a, b).n())
            print(f, a, b, "%.5f %.5f" % (z.real() + 0.0, z.imag() + 0.0))

print("as a float, as a complex number, and as a whole number where that is decided")
import math
J = integrate(sin(sin(x)), x, 0, 1)
print(close(float(J), 0.430606103120691), close(RR(J), 0.430606103120691), close(RDF(2*J + 1), 1.86121220624138), close(CC(I*J), 0.430606103120691*I))
print(close(complex(integrate(exp(I*x)/(x + 1), x, 0, 1)), integrate(exp(I*x)/(x + 1), x, 0, 1).n()), int(10*J), math.floor(10*J), math.ceil(10*J))
def refuses(f):
    try:
        f(); return False
    except (TypeError, ValueError, NotImplementedError):
        return True
print(refuses(lambda: float(J*x)), refuses(lambda: float(I*J)), refuses(lambda: RR(integrate(1/(x + I), x, -oo, oo))))
W = integrate(sin(x), x, 0, pi, hold=True)
print(refuses(lambda: int(W)), refuses(lambda: int(10^17*J)), W.n() == float(W), close(W, 2))

print("ends that are near each other for their size")
a = 2^53
J = integrate(2*sin(sin(x/a)), x, a, a + 3, hold=True)
print(close(J.n(), 4.47374484999335), close(float(J), 4.47374484999335), close(RR(-J), -4.47374484999335), int(J), math.floor(J), math.ceil(J))
print(close(integrate(2*sin(sin(x/a)), x, a + 3, a, hold=True).n(), -4.47374484999335), close(integrate(sin(x), x, a, a + 4, hold=True).n(), cos(a) - cos(a + 4)))
print(refuses(lambda: float(integrate(sin(x), x, a, a + 1, hold=True))), close(integrate(abs(x - 10^7), x, 10^7 - 1, 10^7 + 1, hold=True).n(), 1))
print(refuses(lambda: int(integrate(x^(-2/3), x, 0, 1, hold=True))), int(10^6*integrate(sin(sin(x)), x, 0, 1)))
