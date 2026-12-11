# A finite field element's coefficients by index and by iteration, and the
# vector constructor on an element (and on a relative extension's element)
# (audit B1903 #7, #8).
K = GF(4, 'a'); a = K.gen()
print(a[1])
print(list(a))
print(vector(a))
L = GF(4).over(GF(2))
print(vector(L.gen()))
