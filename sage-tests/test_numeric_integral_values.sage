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
