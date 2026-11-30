import sys
sys.tracebacklimit = 0

print(Zmod(2187)(9).sqrt(all=True))
print(Zmod(2187)(9).sqrt(), Zmod(2187)(9).is_square())
print(Zmod(3**8)(3).sqrt(extend=False, all=True), Zmod(3**8)(3).is_square())
print(Zmod(3**30)(0).sqrt(), Zmod(3**30)(0).is_square())
print(Zmod(2**20)(1).sqrt(all=True))
print(Zmod(2**20)(4).sqrt(all=True), Zmod(2**20)(5).is_square())
print(log(GF(7)(2), GF(7)(4)), log(GF(7)(2), base=GF(7)(4)))
print(is_square(GF(7)(2)), is_square(GF(7)(3)), is_square(GF(4,'a').gen()))
