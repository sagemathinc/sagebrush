# test_cyclotomic_compositum: recorded deviations from Sage 10.10

Every line of test_cyclotomic_compositum.out is Sage 10.10's output. The inputs below are not in that file; test/b101-followup.test.ts pins ours.

An element x of Q(zeta_m) belongs to Q(zeta_n), under the standard embeddings zeta_m = zeta_N^(N/m) and zeta_n = zeta_N^(N/n) with N = lcm(m, n), exactly when it lies in their intersection Q(zeta_gcd(m, n)) (Washington, Introduction to Cyclotomic Fields, chapter 2). Sage 10.10 refuses such an x unless one of the two fields contains the other.

- `CyclotomicField(12)(CyclotomicField(8).gen()^2)`. Sage: TypeError. Ours: `zeta12^3`. Proof: zeta_8^2 = zeta_4 = zeta_12^3.
- `CyclotomicField(20)(CyclotomicField(30).gen()^3)`. Sage: TypeError. Ours: `zeta20^2`. Proof: zeta_30^3 = zeta_10 = zeta_20^2.
- `CyclotomicField(3)(CyclotomicField(4)(-1))` and `CyclotomicField(3)(DirichletGroup(5).gen()(2)^2)`. Sage: TypeError. Ours: `-1`. Proof: the element is the rational number -1.
- `len({CyclotomicField(3).gen(), CyclotomicField(6).gen()^2, CyclotomicField(12).gen()^4, CyclotomicField(12).gen()})`. Sage: 3. Ours: 2. Proof: the first three are equal, in Sage too (`==` is True), and zeta_12 is not; equal elements must have equal hashes.
