# The generic Factorization's printed form and LaTeX: a base whose text has a
# sign or a space is in parentheses, and a unit is shown (#1785).
R.<x> = ZZ[]
S.<a, b> = QQ[]
y = var('y')
K.<i> = QuadraticField(-1)
rows = [[(-x, 2)], [(-x, 1)], [(-x, 1), (x, 1)], [(-x, -1)], [(x + 1, 1)], [(x + 1, 2)],
        [(x, -1)], [(i + 1, 2)], [(-i, 2)], [(a - b, 1)], [(-y, 2)],
        [(y + 1, 2)]]
for row in rows:
    for unit in (1, -1, x + 1, -x, 1/2, -1/2):
        F = Factorization(row, unit=unit)
        print(F, '|', latex(F))
for row in ([(2, 3), (5, 1)], [(-3, 1)], [(2, 1), (3, -1)], []):
    for unit in (1, -1, 1/2, -1/2):
        F = Factorization(row, unit=unit)
        print(F, '|', latex(F))
