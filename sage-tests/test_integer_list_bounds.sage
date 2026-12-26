# Function and infinite bounds of integer lists, and the truth value of power sums.
def r(n,f):
    try: print(n, f())
    except Exception as e: print(n, type(e).__name__)
import warnings; warnings.simplefilter('ignore')
r('a',lambda:IntegerListsLex(3,length=2,ceiling=[oo,1]).list())
r('b',lambda:IntegerListsLex(3,length=2,floor=lambda i:i).list())
r('c',lambda:IntegerListsLex(3,length=2,floor=lambda i:i).cardinality())
r('d',lambda:IntegerListsLex(5,length=3,ceiling=lambda i:3-i).list())
r('f',lambda:IntegerListsLex(4,length=3,floor=[2,2,2]).cardinality())
r('g',lambda:IntegerListsLex(4,length=3,floor=[2,2,2]).list())
r('h',lambda:IntegerListsLex(4,max_length=3,min_part=1,ceiling=lambda i:2).list())
r('i',lambda:([1,2] in IntegerListsLex(3,length=2,floor=lambda i:i),[3,0] in IntegerListsLex(3,length=2,floor=lambda i:i)))
r('j',lambda:IntegerListsLex(3,length=2,floor=[oo]).list())
r('k',lambda:IntegerListsLex(3,length=2,ceiling=[-oo]).list())
p=SymmetricFunctions(QQ).powersum(); r('m',lambda:(bool(p.sum_of_terms([])),bool(p.sum_of_terms([(Partition([1]),1)])),bool(p.sum_of_terms([(Partition([]),1)]))))
f=lambda i:i
def e(n,mk):
    L,M=mk(),mk(); print(n,L==M,L!=M,L==L,L.first()==M.first(),L.rank(L.first()),L.rank(M.first()),len(set(L.list()+M.list())))
e('n',lambda:IntegerVectors(3,2,floor=f)); e('o',lambda:IntegerVectors(3,2,floor=lambda i:i))
for c in [[oo,1],[1,oo],[2,1],[oo]]: e('p',lambda:IntegerListsLex(3,length=2,ceiling=c))
e('q',lambda:IntegerListsLex(3,length=2,floor=f)); e('r',lambda:IntegerListsLex(3,length=2,floor=[1]))
e('s',lambda:IntegerListsLex(3,length=2,max_part=oo)); e('t',lambda:IntegerListsLex(3,length=2,max_slope=0))
