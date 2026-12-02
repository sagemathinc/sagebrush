# Rational == an integer (Sage Integer or Python int), both orders, and !=.
for q in [QQ(5), QQ(5)/2, QQ(-5), QQ(0), QQ(2)^70, QQ(2)^70/3]:
    for n in [5, -5, 0, 2, int(5), int(-5), int(0), 2^70, int(2^70)]:
        print(q, n, q == n, n == q, q != n, n != q)
