# Coordinates: a list is read on an order's basis, a vector in powers of the generator, as in Sage 10.10; elements of an
# order in quotient rings.
x = polygen(QQ, 'x'); K.<e> = QuadraticField(5); O = K.ring_of_integers(); f = x^2 - 5; Q = x.parent().quotient(f, 'w')
print(O([1, 2]), O(vector([1, 2])), O(vector(QQ, [1/2, 1/2])), K(vector([1, 2])), K([1, 2]))
R = K.order(2*e); print(R([1, 1]), R(vector([1, 2])), O(vector([1, 2])).parent() is O)
for v in (vector([1/3, 1]), [1/2, 1], vector([1, 2, 3])):
    try: print(O(v))
    except (TypeError, ValueError) as z: print(type(z).__name__)
print(O(2) in Q, O(2) == Q(2), O(e) in x.parent().quotient(x^2 - 7, 'w'), O(3) in O, O(e) in R, K.ideal(6).factor() == K.ideal(6).factor(), K.ideal(2).factor() < K.ideal(3).factor())
