# Number theory: what a new user tries first.  Starter rows; the area's
# owner extends them.

#@ primes next-prev-prime
(next_prime(1000), previous_prime(1000), next_prime(2^64))
#@ primes prime-range
prime_range(90, 130)
#@ primes primes-first-n
primes_first_n(12)
#@ primes nth-prime
nth_prime(1000)
#@ primes prime-pi
(prime_pi(1000), prime_pi(10^6))
#@ primes is-prime-big
(is_prime(2^61 - 1), is_prime(2^67 - 1), is_pseudoprime(2^89 - 1))
#@ primes is-prime-power
(is_prime_power(81), is_prime_power(12), ZZ(125).perfect_power())
#@ primes random-prime-in-range
p = random_prime(1000, lbound=900)
(is_prime(p), 900 <= p <= 1000)
#@ factor factor-int
factor(2^64 - 1)
#@ factor factor-negative
factor(-360)
#@ factor factor-rational
factor(QQ(-360)/77)
#@ factor factor-list
list(factor(1001))
#@ factor factor-expand
factor(720).expand()
#@ factor factor-zero
factor(0)
#@ factor prime-divisors
(prime_divisors(360), prime_factors(1001))
#@ factor trial-division
trial_division(91)
#@ factor factor-medium
factor(10^20 + 1)
#@ arithmetic-functions euler-phi
[euler_phi(n) for n in range(1, 21)]
#@ arithmetic-functions moebius
[moebius(n) for n in range(1, 21)]
#@ arithmetic-functions sigma
(sigma(60), sigma(60, 2), number_of_divisors(60))
#@ arithmetic-functions carmichael-lambda
carmichael_lambda(561)
#@ arithmetic-functions valuation
(valuation(720, 2), ZZ(720).valuation(3), valuation(QQ(9)/8, 2))
#@ arithmetic-functions gcd-lcm-list
(gcd([12, 18, 30]), lcm([4, 6, 10]), gcd(0, 0), lcm(0, 5))
#@ arithmetic-functions binomial
(binomial(10, 3), binomial(-3, 2), binomial(50, 25))
#@ arithmetic-functions factorial
(factorial(20), factorial(0))
#@ arithmetic-functions fibonacci
([fibonacci(n) for n in range(12)], fibonacci(100))
#@ arithmetic-functions bernoulli
[bernoulli(n) for n in range(9)]
#@ arithmetic-functions partitions
(number_of_partitions(100), Partitions(5).cardinality())
#@ arithmetic-functions squarefree
([n for n in range(1, 30) if ZZ(n).is_squarefree()], squarefree_part(360))
#@ modular inverse-mod
(inverse_mod(17, 101), ZZ(17).inverse_mod(101))
#@ modular inverse-mod-fail
inverse_mod(6, 15)
#@ modular crt-list
CRT_list([2, 3, 2], [3, 5, 7])
#@ modular crt-noncoprime
crt(1, 3, 4, 6)
#@ modular primitive-root
(primitive_root(23), primitive_root(2*3^4))
#@ modular primitive-root-none
primitive_root(8)
#@ modular discrete-log
discrete_log(Mod(13, 23), Mod(5, 23))
#@ modular legendre-kronecker
(legendre_symbol(5, 11), kronecker(5, 12), jacobi_symbol(7, 15))
#@ modular quadratic-residues
quadratic_residues(13)
#@ modular sqrt-mod
sorted(Mod(10, 13).sqrt(all=True))
#@ modular multiplicative-order
(Mod(2, 101).multiplicative_order(), Mod(3, 100).multiplicative_order())
#@ modular solve-mod
solve_mod([x^2 == 1], 15)
#@ diophantine two-squares
(two_squares(325), four_squares(15))
#@ diophantine sum-of-squares-fail
two_squares(3)
#@ diophantine continued-fraction-sqrt
continued_fraction(sqrt(13))
#@ diophantine convergents
continued_fraction(pi).convergents()[:5]
#@ diophantine pell
K.<a> = QuadraticField(13)
K.units()[0]
#@ diophantine xgcd-bezout
g, s, t = xgcd(1071, 462)
(g, s*1071 + t*462)
#@ diophantine rational-reconstruction
rational_reconstruction(ZZ(19), ZZ(101))
#@ number-fields-nt quadratic-class-group
QuadraticField(-47, 'a').class_group()
#@ number-fields-nt discriminant
(QuadraticField(5, 'a').discriminant(), QuadraticField(-3, 'a').discriminant())
#@ number-fields-nt prime-splitting
K.<i> = QuadraticField(-1)
[len(K.ideal(p).factor()) for p in [2, 3, 5, 7, 13]]
#@ number-fields-nt hilbert-symbol
(hilbert_symbol(-1, -1, 2), hilbert_symbol(2, 3, 5))
#@ p-adics padic-field
Qp(5)
#@ p-adics padic-elt
Zp(5, prec=8)(-1)
#@ p-adics padic-valuation
(Qp(3)(QQ(18)/5).valuation(), Qp(3)(QQ(18)/5).unit_part())
#@ p-adics padic-sqrt
Zp(7, 6)(2).sqrt()
#@ p-adics padic-log
Zp(5, 6)(6).log()
#@ sequences divisors-sum
sum(divisors(28)) == 2*28
#@ sequences oeis-free-collatz
n = 27
steps = 0
while n != 1:
    n = n // 2 if n % 2 == 0 else 3*n + 1
    steps += 1
steps
#@ sequences perfect-numbers
[n for n in range(2, 10000) if sigma(n) == 2*n]
#@ sequences digits-sum
sum(ZZ(2^1000).digits())
