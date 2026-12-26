# Integer functions: pow, ~, arguments that are not integers, gcd/xgcd, factor(limit=), finite logarithms
def show(f):
    try:
        print(repr(f()))
    except Exception as e:
        print(type(e).__name__, str(e)[:150].replace("\n", " "))


# pow
show(lambda: [pow(2,-1), pow(4,-2), pow(-2,-1), pow(2,3), pow(2/3,2), pow(1/2,-3), pow(0,0)])
show(lambda: [pow(2,3,-5), pow(2,3,5), pow(-2,3,5), pow(2,3,0), pow(2,-1,5), pow(2,-1,-5), pow(7,2,-5), pow(5,1,-5), pow(3,0,1), pow(3,0,-1)])
show(lambda: [pow(b,e,m) for b in (-3,0,2,7) for e in (0,1,5) for m in (-9,-1,1,4,9)])
show(lambda: [pow(b,-1,m) for b in (-3,2,7) for m in (-11,11,1,-1)])
show(lambda: pow(2,-1,4))
show(lambda: pow(2,-1,0))
show(lambda: pow(0,-1))
show(lambda: [parent(pow(2,-1)), parent(pow(2,3)), parent(pow(2,3,5))])
show(lambda: [pow(Mod(3,10),-2), pow(GF(7)(2),-1), pow(2,1/2), pow(2.0,-1), pow(matrix([[1,1],[0,1]]),-1)])
show(lambda: [power_mod(2,3,-5), power_mod(2,0,-5), power_mod(2,-1,-5), power_mod(2,0,1), power_mod(2,3,5), power_mod(2,-2,5), power_mod(2,-2,-5)])
show(lambda: power_mod(2,3,0))
show(lambda: power_mod(4,-1,6))
show(lambda: [2.powermod(3,-5), 2.powermod(-1,5), 2.powermod(3,5)])

# ~n is 1/n
show(lambda: [~2, ~-3, ~(1/3), ~1, ~QQ(4), ~QQ(-2/5)])
show(lambda: ~0)
show(lambda: ~QQ(0))
show(lambda: [~(2/3)^2, -~3, ~~5, ~2^2, 2*~2, ~(1+1)])
show(lambda: [parent(~1), parent(~~5)])
show(lambda: [~Mod(2,7), ~GF(5)(3), ~matrix([[1,2],[3,4]])])

# integer arguments are not truncated
show(lambda: [next_prime(10), next_prime(-5), next_prime(QQ(4)), next_prime(7.0), next_prime(float(7))])
show(lambda: next_prime(7/2))
show(lambda: next_prime(7.5))
show(lambda: next_prime(sqrt(5)))
show(lambda: [previous_prime(10), previous_prime(QQ(10))])
show(lambda: previous_prime(7/2))
show(lambda: previous_prime(7.5))
show(lambda: isqrt(-1/2))
show(lambda: isqrt(-0.5))
show(lambda: [isqrt(17), isqrt(7/2), isqrt(17.5), isqrt(0)])
show(lambda: [sigma(7.0), sigma(6/1), sigma(12,3)])
show(lambda: sigma(7/2))
show(lambda: sigma(7.5))
show(lambda: fibonacci(7/2))
show(lambda: fibonacci(7.5))
show(lambda: [fibonacci(7.0), bernoulli(4.0), bernoulli(4/1), primitive_root(7.0)])
show(lambda: bernoulli(7/2))
show(lambda: primitive_root(7/2))
show(lambda: number_of_divisors(7/2))
show(lambda: [number_of_divisors(12), number_of_divisors(6.0), number_of_divisors(6/1)])
show(lambda: [prime_range(7/2,20), prime_range(2,7/2), prime_range(2,11/2), prime_range(7.5), prime_range(-3/2,8), prime_range(3.0,8), prime_range(10.0)])

# gcd, lcm and xgcd of a list, of one rational and of real numbers
show(lambda: [xgcd([-1]), xgcd([]), xgcd([-6]), xgcd([4]), xgcd([-4,-6]), xgcd([0]), xgcd([0,-3]), xgcd([12,18,27]), xgcd([1/2,1/3])])
show(lambda: [gcd(1/2), gcd(-1/2), gcd([-12]), gcd([])])
show(lambda: [xgcd(0.5,1), xgcd(2.0,4), xgcd(0,0.5), xgcd(0.0,0.0), xgcd(-3.0,0), xgcd(-0.5,0), xgcd(6,4.0)])
show(lambda: [xgcd(float(0.5),1), xgcd(RDF(-2),4), xgcd(RealField(100)(6),4)])
show(lambda: [gcd(0.5,1), gcd(2.0,4), gcd(-2.0,4), gcd(6.0,9.0), gcd([6.0,9.0]), gcd([0.5,1.0]), gcd(1/2,0.5), gcd(6.0,1/2), gcd(float(6),4), gcd(RDF(6),4)])
show(lambda: [parent(gcd(float(6),4)), parent(gcd(2.0,4)), parent(gcd(6,RDF(4)))])
show(lambda: [lcm(2.0,4), lcm(0.5,1), lcm(RDF(4),6)])

# factor with a limit
show(lambda: [factor(49,limit=2), factor(2^3*49,limit=5), factor(12,limit=1), factor(-98,limit=3), factor(98,limit=2), factor(7*11*13,limit=7), factor(7*11*13,limit=10), factor(101*103,limit=50), factor(97,limit=5), factor(97*97,limit=100), factor(1,limit=5), factor(-1,limit=10)])
show(lambda: [factor(35,limit=2), factor(21,limit=2), factor(25*49,limit=3), factor(49*11,limit=6), factor(100,limit=4)])
show(lambda: [factor(2^64+1,limit=1000), factor(2^64+1,limit=274177), factor((10^9+7)*(10^9+9),limit=10^4)])
show(lambda: factor(12,limit=0))
show(lambda: factor(12,algorithm="xx"))
show(lambda: factor(49,algorithm="ecm"))

# log of an element of a finite field or of Z/nZ
show(lambda: [log(GF(7)(2),GF(7)(4)), log(GF(7)(6),GF(7)(3)), log(Mod(3,7),Mod(5,7)), log(Mod(3,7),5), log(GF(7)(6),3), log(GF(7)(2),base=GF(7)(4)), log(Mod(5,9),Mod(2,9)), log(GF(101)(5),2)])
show(lambda: [log(GF(9,"a").gen()^3,GF(9,"a").gen()), log(GF(9,"a")(2),GF(9,"a").gen()), log(GF(2^20,"a").gen()^7,GF(2^20,"a").gen())])
show(lambda: log(GF(7)(3),GF(7)(2)))
show(lambda: [log(8,2), log(100,10), log(RR(8),2)])
show(lambda: GF(4,"a").gen().nth_root(3/2))
show(lambda: GF(9,"a").gen().nth_root(3))
