# products modulo n whose integers are multiplied in parts, or made in parts; a power whose last products are
Z.<t> = ZZ[]
R.<z> = Zmod(10^2000)[]; a = R([-k^2 - 1 for k in range(3000)]); b = R([3*k - 2 for k in range(2200)]); c = a*b
print(c.degree(), c(1) == a(1)*b(1), c(3) == a(3)*b(3), c(-1) == a(-1)*b(-1), [ZZ(c[k]) % 10^9 for k in (0, 1, 1499, 1500, 1501, 3699, 5197, 5198)])
R.<z> = Zmod(10^20000)[]; a = R([-k^2 - 1 for k in range(1000)]); b = R([3*k - 2 for k in range(30)]); c = a*b
print(c.degree(), c(1) == a(1)*b(1), c(-1) == a(-1)*b(-1), [ZZ(c[k]) % 10^9 for k in (0, 1, 499, 500, 501, 528, 529, 1027, 1028)])
f = (3*t - 1)^8000; print(f.degree(), f(1) == 2^8000, f(-1) == 4^8000, f[8000] == 3^8000, f[1], [f[k] % 10^9 for k in (2, 3999, 4000, 4001, 7999)])
f = (t + 1)^11000; print(f.degree(), f(1) == 2^11000, f[5500] == f[5499]*5501/5500)
