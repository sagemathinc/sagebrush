# Sage 10.10's finite field elements have to_integer and no longer the
# integer_representation alias (audit B1903 #19).
K = GF(4, 'a'); a = K.gen()
print(a.to_integer())
print(hasattr(a, 'integer_representation'))
