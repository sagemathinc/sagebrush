# Mixed operands of real, complex, Z/n and matrix parents
def show(f):
    try:
        print(repr(f()))
    except Exception as e:
        print(type(e).__name__, str(e)[:150].replace("\n", " "))

# complex numbers with reals of another precision
show(lambda: ([parent(a) for a in (CC(1,1)+RealField(2)(1), RealField(2)(1)+CC(1,1), CC(1)*RealField(100)(1), CC(1)/RealField(20)(1), CC(1)+RealField(53)(1), ComplexField(100)(1)+RR(1), ComplexField(20)(1)-RealField(30)(1), RealField(30)(1)-ComplexField(20)(1))]))
show(lambda: ((CC(1/3,1)+RealField(2)(1), RealField(2)(1)-CC(1/3,1), CC(1/3,1)*RealField(20)(3), CC(1)/RealField(20)(3), RealField(20)(1)/CC(3))))

# Z/m with Z/n
show(lambda: ([(Zmod(a)(x)+Zmod(b)(y), parent(Zmod(a)(x)*Zmod(b)(y)), Zmod(a)(x)==Zmod(b)(y), Zmod(a)(x)*Zmod(b)(y)) for a,x,b,y in [(4,3,6,5),(6,5,4,3),(12,7,18,11),(10,3,15,8),(4,2,8,6)]]))
show(lambda: (Zmod(4)(1)/Zmod(6)(5), Zmod(4)(1)-Zmod(6)(5)))
show(lambda: (Zmod(4)(1)/Zmod(6)(2)))
show(lambda: (Zmod(4)(1)<Zmod(6)(3), Zmod(4)(1)!=Zmod(6)(3), Zmod(4)(1)<=Zmod(6)(3)))
show(lambda: (sum([Zmod(4)(1),Zmod(6)(1)]), GF(5)(1)==Zmod(10)(6), GF(5)(1)==GF(7)(1)))

# a matrix over an exact zero
show(lambda: (matrix(RR,[[1]])/0))
show(lambda: (matrix(RDF,[[1]])/0))
show(lambda: (matrix(CC,[[1]])/0))
show(lambda: (matrix(RealField(100),[[1]])/0))

# matrix indexing by lists
B=matrix(GF(5),[[7,8],[9,10]])
show(lambda: ([B[1,[0,1]], B[[0,1],1], B[[0],[1]], B[0,[1]], B[[1,0],[1,0]], B[1,(0,1)], B[-1,[0,-1]], B[[-1],0]]))
B=matrix(GF(5),[[7,8],[9,10]])
show(lambda: (B[0:0,[0]].dimensions(), B[[],[0]].dimensions(), B[[0],[]].dimensions(), B[[],0].dimensions(), B[0,[]].dimensions(), B[0:0,:].dimensions(), B[:,0:0].dimensions(), B[0:0,0].dimensions()))
B=matrix(RDF,[[7,8],[9,10]])
show(lambda: (B[1,[0,1]], B[[0],1], B[0:0,[0]].dimensions()))
B=matrix(RR,[[7,8],[9,10]])
show(lambda: (B[1,[0,1]], B[[0],1], B[0:0,[0]].dimensions()))
B=matrix(GF(4),[[7,8],[9,10]])
show(lambda: (B[1,[0,1]], B[[0],1], B[0:0,[0]].dimensions()))
show(lambda: (matrix(GF(5), [[7,8],[9,10]])[QQ(3)/2, [0,1]]))

# logarithms with a base 1, 0 or infinity, or below 1
show(lambda: ([RealField(100)(a).log(b) for a in (0,2,Infinity) for b in (1,2,1/2)]))
show(lambda: ([RealField(20)(a).log(b) for a in (0,Infinity) for b in (0,Infinity)]))
show(lambda: (RealField(100)(1).log(1.0)))
