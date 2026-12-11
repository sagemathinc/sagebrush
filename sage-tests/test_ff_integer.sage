# A finite field element as an integer and back: from_integer, to_integer's
# reverse flag, int() of a prime-field value, and to_integer of a relative
# extension's element (audit B1903 #4, #5, #6, #12).
K = GF(4, 'a'); a = K.gen()
print(K.from_integer(2))
print(a.to_integer(reverse=True))
print(int(K(1)))
L = GF(4).over(GF(2))
print(L.gen().to_integer())
