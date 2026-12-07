# a symbolic rational in a prime-field matrix converts by its value (SR(1/2) is 2 in GF(3)), never truncated to 0
A = matrix(GF(3), [[SR(QQ(1)/2)]])
print(A.det(), A.rank(), A.inverse().list())
print(GF(7)(SR(QQ(3)/4)), GF(7)(SR(5)), Integers(12)(SR(QQ(1)/5)))
for v in (SR(pi), SR(QQ(1)/3)):
    try:
        print(GF(3)(v))
    except Exception as e:
        print(type(e).__name__)
k = GF(9, 'a')
try:
    print(k(SR(QQ(1)/2)))
except Exception as e:
    print(type(e).__name__)
# an extension field refuses every symbolic value, even an integer one (Sage 10.10)
for v in (SR(2), SR(pi), SR(x)):
    try:
        print(k(v))
    except Exception as e:
        print(type(e).__name__)
# a user's own class named Expression converts as any integer-like object (the symbolic branch is Sagebrush's Expression only)
class Expression:
    def _integer_(self, ring):
        return ring(4)
    def __int__(self):
        return int(4)
print(GF(7)(Expression()), Integers(12)(Expression()))
# ... and so does one that also has pyobject(): Sage converts it by _integer_, never by pyobject() (Codex, #5351)
class Expression:
    def _integer_(self, ring):
        return ring(4)
    def __int__(self):
        return int(4)
    def pyobject(self):
        return int(6)
print(GF(7)(Expression()), Integers(12)(Expression()))
try:
    print(k(Expression()))
except Exception as e:
    print(type(e).__name__)
