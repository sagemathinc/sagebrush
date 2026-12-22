# The order of a finite field's elements: Sage's givaro fields (fewer than
# 2^16 elements) list 0 and then the generator's powers; from 2^16 elements
# on, its fields list them in the order of to_integer (audit B1903 #3).
from itertools import islice
print(list(GF(4, 'b')))
N = GF(2**16, 'b')
print([x.to_integer() for x in islice(N, 4)])
print(list(islice(N, 6)))
