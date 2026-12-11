# A finite field's constructor on None (0) and on a hexadecimal integer
# string (its integer) (audit B1903 #17, #18).
K = GF(4, 'a')
print(K(None))
print(K('0x3'))
