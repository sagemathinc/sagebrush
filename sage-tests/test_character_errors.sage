# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0
for n in range(3, 8):
    try:
        A = AlternatingGroup(n)
        for images in ([1,3,2] + list(range(4,n+1)), list(range(1,n+1)), [2,3,1] + list(range(4,n+1))):
            try:
                print(A.conjugacy_class(Permutation(images)).cardinality())
            except Exception as e:
                print(n, images, type(e).__name__)
        print(A.conjugacy_class(SymmetricGroup(n)('(1,2)')).cardinality())
    except Exception as e:
        print(type(e).__name__, str(e))

for n in range(2, 14):
    try:
        v = [n, (-1 if n % 2 == 0 else 0), 0]
        print(v, SymmetricGroup(3).character(v).determinant_character().values())
    except Exception as e:
        print(v, type(e).__name__)
