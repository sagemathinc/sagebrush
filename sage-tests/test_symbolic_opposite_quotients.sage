# numerator() and denominator() of quotients that cancel up to the sign, and parts of powers, as Sage 10.10 answers.

x, y, z, a, b, n = var("x y z a b n")


def T(name, f):
    try:
        r = repr(f())
    except Exception as e:
        r = type(e).__name__
    print(name, '->', r)


# One of two differences over the other

def case():
    return ((x-y)/(y-x)).numerator()
T('((x-y)/(y-x)).numerator()', case)

def case():
    return ((x-y)/(y-x)).denominator()
T('((x-y)/(y-x)).denominator()', case)

def case():
    return ((y-x)/(x-y)).numerator()
T('((y-x)/(x-y)).numerator()', case)

def case():
    return ((y-x)/(x-y)).denominator()
T('((y-x)/(x-y)).denominator()', case)

def case():
    return ((x-y)/(2*y-2*x)).numerator()
T('((x-y)/(2*y-2*x)).numerator()', case)

def case():
    return ((x-y)/(2*y-2*x)).denominator()
T('((x-y)/(2*y-2*x)).denominator()', case)

def case():
    return ((x-y)/(y-x)/(x+1)).numerator()
T('((x-y)/(y-x)/(x+1)).numerator()', case)

def case():
    return ((x-y)/(y-x)/(x+1)).denominator()
T('((x-y)/(y-x)/(x+1)).denominator()', case)

def case():
    return ((x-y)/((y-x)*x)).numerator()
T('((x-y)/((y-x)*x)).numerator()', case)

def case():
    return ((x-y)/((y-x)*x)).denominator()
T('((x-y)/((y-x)*x)).denominator()', case)

def case():
    return (((x+1)*(y-x)/(x-y))^-1).numerator()
T('(((x+1)*(y-x)/(x-y))^-1).numerator()', case)

def case():
    return (((x+1)*(y-x)/(x-y))^-1).denominator()
T('(((x+1)*(y-x)/(x-y))^-1).denominator()', case)

def case():
    return ((x-y)/(y-x) + 1/x).numerator()
T('((x-y)/(y-x) + 1/x).numerator()', case)

def case():
    return ((x-y)/(y-x) + 1/x).denominator()
T('((x-y)/(y-x) + 1/x).denominator()', case)

def case():
    return ((x-y)/(y-x) + (x+1)/(x-1)).numerator()
T('((x-y)/(y-x) + (x+1)/(x-1)).numerator()', case)

def case():
    return ((x-y)/(y-x) + (x+1)/(x-1)).denominator()
T('((x-y)/(y-x) + (x+1)/(x-1)).denominator()', case)

def case():
    return ((x-y-1)/(y-x+1)).numerator()
T('((x-y-1)/(y-x+1)).numerator()', case)

def case():
    return ((x-y-1)/(y-x+1)).denominator()
T('((x-y-1)/(y-x+1)).denominator()', case)

def case():
    return ((a-b)/(b-a)).numerator()
T('((a-b)/(b-a)).numerator()', case)

def case():
    return ((a-b)/(b-a)).denominator()
T('((a-b)/(b-a)).denominator()', case)

def case():
    return ((x-pi)/(pi-x)).numerator()
T('((x-pi)/(pi-x)).numerator()', case)

def case():
    return ((x-pi)/(pi-x)).denominator()
T('((x-pi)/(pi-x)).denominator()', case)

def case():
    return ((x-sqrt(2))/(sqrt(2)-x)).numerator()
T('((x-sqrt(2))/(sqrt(2)-x)).numerator()', case)

def case():
    return ((x-sqrt(2))/(sqrt(2)-x)).denominator()
T('((x-sqrt(2))/(sqrt(2)-x)).denominator()', case)

def case():
    return ((x-y)/(y-x)).numerator_denominator()
T('((x-y)/(y-x)).numerator_denominator()', case)

def case():
    return ((y-x)/(x-y)).numerator_denominator()
T('((y-x)/(x-y)).numerator_denominator()', case)

def case():
    return ((x-y)/(2*y-2*x)).numerator_denominator()
T('((x-y)/(2*y-2*x)).numerator_denominator()', case)

def case():
    return ((x-y)/(y-x)/(x+1)).numerator_denominator()
T('((x-y)/(y-x)/(x+1)).numerator_denominator()', case)

def case():
    return ((x-y)/((y-x)*x)).numerator_denominator()
T('((x-y)/((y-x)*x)).numerator_denominator()', case)

def case():
    return (((x+1)*(y-x)/(x-y))^-1).numerator_denominator()
T('(((x+1)*(y-x)/(x-y))^-1).numerator_denominator()', case)

def case():
    return ((x-y)/(y-x) + 1/x).numerator_denominator()
T('((x-y)/(y-x) + 1/x).numerator_denominator()', case)

def case():
    return ((x-y)/(y-x) + (x+1)/(x-1)).numerator_denominator()
T('((x-y)/(y-x) + (x+1)/(x-1)).numerator_denominator()', case)

def case():
    return ((x-y-1)/(y-x+1)).numerator_denominator()
T('((x-y-1)/(y-x+1)).numerator_denominator()', case)

def case():
    return ((a-b)/(b-a)).numerator_denominator()
T('((a-b)/(b-a)).numerator_denominator()', case)

def case():
    return ((x-pi)/(pi-x)).numerator_denominator()
T('((x-pi)/(pi-x)).numerator_denominator()', case)

def case():
    return ((x-sqrt(2))/(sqrt(2)-x)).numerator_denominator()
T('((x-sqrt(2))/(sqrt(2)-x)).numerator_denominator()', case)

# Others

def case():
    return ((x-y)/(x-y)).numerator_denominator()
T('((x-y)/(x-y)).numerator_denominator()', case)

def case():
    return ((x-1)/(1-x)).numerator_denominator()
T('((x-1)/(1-x)).numerator_denominator()', case)

def case():
    return ((x^2-y^2)/(y-x)).numerator_denominator()
T('((x^2-y^2)/(y-x)).numerator_denominator()', case)

def case():
    return ((x-y)^2/(y-x)).numerator_denominator()
T('((x-y)^2/(y-x)).numerator_denominator()', case)

def case():
    return ((x-y)/(y-x)^2).numerator_denominator()
T('((x-y)/(y-x)^2).numerator_denominator()', case)

def case():
    return ((x-y)^2/(y-x)^3).numerator_denominator()
T('((x-y)^2/(y-x)^3).numerator_denominator()', case)

def case():
    return ((x-y)/(y^2-x^2)).numerator_denominator()
T('((x-y)/(y^2-x^2)).numerator_denominator()', case)

def case():
    return ((2*x-2*y)/(3*y-3*x)).numerator_denominator()
T('((2*x-2*y)/(3*y-3*x)).numerator_denominator()', case)

def case():
    return ((x-y)*(y-z)/((y-x)*(z-y))).numerator_denominator()
T('((x-y)*(y-z)/((y-x)*(z-y))).numerator_denominator()', case)

def case():
    return ((x-y)/(y-x)+(y-z)/(z-y)).numerator_denominator()
T('((x-y)/(y-x)+(y-z)/(z-y)).numerator_denominator()', case)

def case():
    return ((x-y)/z+(y-x)/z).numerator_denominator()
T('((x-y)/z+(y-x)/z).numerator_denominator()', case)

def case():
    return ((sin(x)-y)/(y-sin(x))).numerator_denominator()
T('((sin(x)-y)/(y-sin(x))).numerator_denominator()', case)

def case():
    return ((x-I)/(I-x)).numerator_denominator()
T('((x-I)/(I-x)).numerator_denominator()', case)

def case():
    return ((I*x-I*y)/(y-x)).numerator_denominator()
T('((I*x-I*y)/(y-x)).numerator_denominator()', case)

def case():
    return ((x-y)/(I*y-I*x)).numerator_denominator()
T('((x-y)/(I*y-I*x)).numerator_denominator()', case)

def case():
    return ((x/2-y/2)/(y-x)).numerator_denominator()
T('((x/2-y/2)/(y-x)).numerator_denominator()', case)

def case():
    return ((x-y)/(y/3-x/3)).numerator_denominator()
T('((x-y)/(y/3-x/3)).numerator_denominator()', case)

def case():
    return ((x^3-1)/(1-x)).numerator_denominator()
T('((x^3-1)/(1-x)).numerator_denominator()', case)

def case():
    return ((x*y-1)/(1-x*y)).numerator_denominator()
T('((x*y-1)/(1-x*y)).numerator_denominator()', case)

def case():
    return ((x-y+1)/(y-x+1)).numerator_denominator()
T('((x-y+1)/(y-x+1)).numerator_denominator()', case)

def case():
    return ((a*x-b*x)/(b*y-a*y)).numerator_denominator()
T('((a*x-b*x)/(b*y-a*y)).numerator_denominator()', case)

def case():
    return ((x-y)/(y-x)).numerator(), ((x-y)/(y-x)).denominator()
T('((x-y)/(y-x)).numerator(), ((x-y)/(y-x)).denominator()', case)

def case():
    return ((x^2-2*x*y+y^2)/(y-x)).numerator_denominator()
T('((x^2-2*x*y+y^2)/(y-x)).numerator_denominator()', case)

def case():
    return ((x-y)*(x+y)/((y-x)*(x+1))+1).numerator_denominator()
T('((x-y)*(x+y)/((y-x)*(x+1))+1).numerator_denominator()', case)

def case():
    return ((x^n-y)/(y-x^n)).numerator_denominator()
T('((x^n-y)/(y-x^n)).numerator_denominator()', case)

def case():
    return ((exp(x)-1)/(1-exp(x))).numerator_denominator()
T('((exp(x)-1)/(1-exp(x))).numerator_denominator()', case)

def case():
    return ((sqrt(x)-1)/(1-sqrt(x))).numerator_denominator()
T('((sqrt(x)-1)/(1-sqrt(x))).numerator_denominator()', case)

def case():
    return ((sqrt(2)*x-sqrt(2))/(1-x)).numerator_denominator()
T('((sqrt(2)*x-sqrt(2))/(1-x)).numerator_denominator()', case)

# Real and imaginary parts of powers

def case():
    return [bool(real(x^k)+I*imag(x^k)==x^k) for k in (2,3,12,17,25)]
T('[bool(real(x^k)+I*imag(x^k)==x^k) for k in (2,3,12,17,25)]', case)

def case():
    return bool(real((x+y)^5)+I*imag((x+y)^5)==(x+y)^5)
T('bool(real((x+y)^5)+I*imag((x+y)^5)==(x+y)^5)', case)

def case():
    return real(x^5)
T('real(x^5)', case)

def case():
    return imag(x^4)
T('imag(x^4)', case)
