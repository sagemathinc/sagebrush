# Matrices and vectors over ZZ, QQ and GF(q): the conversion of their entries (0.1 is 1/10 in QQ), the ring
# found from the entries, solving, stacking and augmenting over two rings, and subspaces.
# The expected output is Sage 10.10's.  Part of #2895, #2969 and #3081.


def show(text, f):
    try:
        r = repr(f())
    except Exception as e:
        r = type(e).__name__ + (": %s" % e if not (".augment(" in text or ".stack(" in text) else "")
    print(text, "->", r, flush=True)


show('matrix(QQ,2,2,lambda i,j: 0.1*i+j)', lambda: matrix(QQ,2,2,lambda i,j: 0.1*i+j))
show('[QQ(0.1+0),QQ(0.1*1),QQ(-(0.1+0)),QQ(sum([0.25]))]', lambda: [QQ(0.1+0),QQ(0.1*1),QQ(-(0.1+0)),QQ(sum([0.25]))])
show('vector(QQ,3)', lambda: vector(QQ,3))
show('vector([1,2],QQ).parent()', lambda: vector([1,2],QQ).parent())
show('vector(3)', lambda: vector(3))
show('vector(QQ,3,0)', lambda: vector(QQ,3,0))
show('vector(QQ,2,[1,2,3])', lambda: vector(QQ,2,[1,2,3]))
show('vector(QQ,3,{1:5})', lambda: vector(QQ,3,{1:5}))
show('vector({2:5})', lambda: vector({2:5}))
show('vector(QQ,-1)', lambda: vector(QQ,-1))
show('vector(GF(7),3).parent()', lambda: vector(GF(7),3).parent())
show('vector(GF(7),3,[8,9,1])', lambda: vector(GF(7),3,[8,9,1]))
show('vector(GF(7),2,{1:9})', lambda: vector(GF(7),2,{1:9}))
show('vector(SR,2)', lambda: vector(SR,2))
show('vector(RDF,2,[1,2])', lambda: vector(RDF,2,[1,2]))
show('vector(3,[1,2,3])', lambda: vector(3,[1,2,3]))
show('vector(QQ,2,{5:1})', lambda: vector(QQ,2,{5:1}))
show("vector(ZZ['x'],2)", lambda: vector(ZZ['x'],2))
show('vector({})', lambda: vector({}))
show('vector(QQ,{})', lambda: vector(QQ,{}))
show('vector(QQ,0)', lambda: vector(QQ,0))
show('vector(5,GF(7))', lambda: vector(5,GF(7)))
show('matrix(2,2,lambda i,j:QQ(i)).base_ring()', lambda: matrix(2,2,lambda i,j:QQ(i)).base_ring())
show('matrix(2,2,lambda i,j:i).base_ring()', lambda: matrix(2,2,lambda i,j:i).base_ring())
show('matrix(SR,[[1]]).stack(matrix(QQ,[[1/2]])).base_ring()', lambda: matrix(SR,[[1]]).stack(matrix(QQ,[[1/2]])).base_ring())
show('matrix(SR,[[1]]).augment(matrix(QQ,[[1/2]])).base_ring()', lambda: matrix(SR,[[1]]).augment(matrix(QQ,[[1/2]])).base_ring())
show('matrix(QQ,[[1,2],[2,4]]).solve_right(vector(QQ,[1,3]),check=False)', lambda: matrix(QQ,[[1,2],[2,4]]).solve_right(vector(QQ,[1,3]),check=False))
show('matrix(GF(7),[[1,2],[2,4]]).solve_right(vector(GF(7),[1,3]),check=False)', lambda: matrix(GF(7),[[1,2],[2,4]]).solve_right(vector(GF(7),[1,3]),check=False))
show('matrix(QQ,[[1,2],[2,4],[0,1]]).solve_right(matrix(QQ,[[1],[3],[5]]),check=False)', lambda: matrix(QQ,[[1,2],[2,4],[0,1]]).solve_right(matrix(QQ,[[1],[3],[5]]),check=False))
show('matrix(RR,[[1.5]]).augment(matrix(QQ,[[1/3]]))', lambda: matrix(RR,[[1.5]]).augment(matrix(QQ,[[1/3]])))
show('matrix(ZZ,[[1,2],[3,4]])/matrix(GF(7),[[1,2],[3,4]])', lambda: matrix(ZZ,[[1,2],[3,4]])/matrix(GF(7),[[1,2],[3,4]]))
show('matrix(QQ,[[1.5,2]]).rows()', lambda: matrix(QQ,[[1.5,2]]).rows())
show('vector(QQ,[1,2,3],2)', lambda: vector(QQ,[1,2,3],2))
show('vector([1/2,0.5]).parent()', lambda: vector([1/2,0.5]).parent())
show('matrix(QQ,1,2,["1/2",None])', lambda: matrix(QQ,1,2,["1/2",None]))
show('VectorSpace(QQ,2)([1,"1/2"])', lambda: VectorSpace(QQ,2)([1,"1/2"]))
show('matrix(QQ,[[1e400]])', lambda: matrix(QQ,[[1e400]]))
show('matrix(QQ,[[RR(2)^0.5]])', lambda: matrix(QQ,[[RR(2)^0.5]]))
show('vector(QQ,2,[1])', lambda: vector(QQ,2,[1]))
show('matrix(QQ,[[0.1,float("0.3"),RDF(0.7)],[RealField(100)("0.1"),1e-3,-0.25]])', lambda: matrix(QQ,[[0.1,float("0.3"),RDF(0.7)],[RealField(100)("0.1"),1e-3,-0.25]]))
show('matrix(QQ,[[pi.n(),sqrt(2.0),1e20]])', lambda: matrix(QQ,[[pi.n(),sqrt(2.0),1e20]]))
show('matrix(QQ,2,2,lambda i,j: 0.1*i+j)', lambda: matrix(QQ,2,2,lambda i,j: 0.1*i+j))
show('matrix(QQ,2,2,lambda i,j: None)', lambda: matrix(QQ,2,2,lambda i,j: None))
show('matrix(QQ,2,2,0.1)', lambda: matrix(QQ,2,2,0.1))
show('matrix(QQ,2,2,{(0,0):0.1})', lambda: matrix(QQ,2,2,{(0,0):0.1}))
show('vector(QQ,{1:0.1})', lambda: vector(QQ,{1:0.1}))
show('vector(QQ,3,[0.1,0.2,0.3])', lambda: vector(QQ,3,[0.1,0.2,0.3]))
show('VectorSpace(QQ,2)([0.1,0.2])', lambda: VectorSpace(QQ,2)([0.1,0.2]))
show('(QQ^2).subspace([[0.1,0.3],[1,3]])', lambda: (QQ^2).subspace([[0.1,0.3],[1,3]]))
show('matrix(QQ,[[float("nan")]])', lambda: matrix(QQ,[[float("nan")]]))
show('matrix(QQ,[[float("-inf")]])', lambda: matrix(QQ,[[float("-inf")]]))
show('matrix(QQ,[[CC(1,0)]])', lambda: matrix(QQ,[[CC(1,0)]]))
show('matrix(QQ,[[CC(1,1)]])', lambda: matrix(QQ,[[CC(1,1)]]))
show('matrix(QQ,[[CDF(0.5,0)]])', lambda: matrix(QQ,[[CDF(0.5,0)]]))
show('matrix(QQ,[[SR(1)/3,AA(2)]])', lambda: matrix(QQ,[[SR(1)/3,AA(2)]]))
show('matrix(QQ,[[sqrt(2)]])', lambda: matrix(QQ,[[sqrt(2)]]))
show('matrix(ZZ,[[2.0]])', lambda: matrix(ZZ,[[2.0]]))
show('matrix(ZZ,[[2.5]])', lambda: matrix(ZZ,[[2.5]]))
show('matrix(ZZ,[[float(2.5)]])', lambda: matrix(ZZ,[[float(2.5)]]))
show('matrix(ZZ,2,2,lambda i,j:2.0)', lambda: matrix(ZZ,2,2,lambda i,j:2.0))
show('matrix(ZZ,2,2,lambda i,j:2.5)', lambda: matrix(ZZ,2,2,lambda i,j:2.5))
show('vector(ZZ,[2.0,3])', lambda: vector(ZZ,[2.0,3]))
show('vector(ZZ,[2.5])', lambda: vector(ZZ,[2.5]))
show('matrix(ZZ,[[GF(5)(2),Mod(3,7)]])', lambda: matrix(ZZ,[[GF(5)(2),Mod(3,7)]]))
show('matrix(QQ,[[GF(5)(2),Mod(3,7)]])', lambda: matrix(QQ,[[GF(5)(2),Mod(3,7)]]))
show('matrix(ZZ,1,1,float(2))', lambda: matrix(ZZ,1,1,float(2)))
show('matrix(ZZ,2,2,2.5)', lambda: matrix(ZZ,2,2,2.5))
show('matrix(ZZ,1,1,0.5)', lambda: matrix(ZZ,1,1,0.5))
show('vector(QQ,[float("nan")])', lambda: vector(QQ,[float("nan")]))
show('vector(QQ,[CC(1,1)])', lambda: vector(QQ,[CC(1,1)]))
show("matrix(QQ,[[GF(4,'a').gen()]])", lambda: matrix(QQ,[[GF(4,'a').gen()]]))
show("matrix(QQ,[[GF(4,'a')(1)]])", lambda: matrix(QQ,[[GF(4,'a')(1)]]))
def f1():
    A=matrix(QQ,1,2,[0.1,0.2])
    A[0,0]=0.3
    return A
show('A=matrix(QQ,1,2,[0.1,0.2]); A[0,0]=0.3; A', f1)
show('matrix(QQ,[vector(RR,[0.1,0.2])])', lambda: matrix(QQ,[vector(RR,[0.1,0.2])]))
show('matrix(QQ,[[1,2]])*0.1', lambda: matrix(QQ,[[1,2]])*0.1)
show('matrix(QQ,matrix(RR,[[0.1]]))', lambda: matrix(QQ,matrix(RR,[[0.1]])))
show('matrix(ZZ,matrix(RR,[[2.0]]))', lambda: matrix(ZZ,matrix(RR,[[2.0]])))
show('MatrixSpace(QQ,1,2)([0.1,0.2])', lambda: MatrixSpace(QQ,1,2)([0.1,0.2]))
show('matrix(QQ,[[numerical_approx(1/3)]])', lambda: matrix(QQ,[[numerical_approx(1/3)]]))
show('(matrix(QQ,[[RIF(1,1)]]),1)', lambda: (matrix(QQ,[[RIF(1,1)]]),1))
show("matrix(QQ,[[ZZ['x'](2)]])", lambda: matrix(QQ,[[ZZ['x'](2)]]))
show('matrix(QQ,[["0.1"]])', lambda: matrix(QQ,[["0.1"]]))
show('matrix(QQ,[[True,1]])', lambda: matrix(QQ,[[True,1]]))
show('diagonal_matrix(QQ,[0.1,0.2])', lambda: diagonal_matrix(QQ,[0.1,0.2]))
show('vector(QQ,(0.1,1/3))', lambda: vector(QQ,(0.1,1/3)))
show('matrix(QQ,[[0.1]]).echelon_form()', lambda: matrix(QQ,[[0.1]]).echelon_form())
show('column_matrix(QQ,[[0.1,0.2]])', lambda: column_matrix(QQ,[[0.1,0.2]]))
def f2():
    A=matrix([[QQ(1),QQ(2)],[QQ(3),QQ(4)]])
    return (A.base_ring(),A.inverse(),A.det().parent())
show('A=matrix([[QQ(1),QQ(2)],[QQ(3),QQ(4)]]); (A.base_ring(),A.inverse(),A.det().parent())', f2)
show('matrix([[4/2,1]]).base_ring()', lambda: matrix([[4/2,1]]).base_ring())
show('vector([4/2,1]).base_ring()', lambda: vector([4/2,1]).base_ring())
show('matrix(2,2,[4/2,1,1,1]).base_ring()', lambda: matrix(2,2,[4/2,1,1,1]).base_ring())
show('matrix(2,2,4/2).base_ring()', lambda: matrix(2,2,4/2).base_ring())
show('matrix([[1,2],[3,4]]).base_ring()', lambda: matrix([[1,2],[3,4]]).base_ring())
show('matrix(2,2,lambda i,j:QQ(i)).base_ring()', lambda: matrix(2,2,lambda i,j:QQ(i)).base_ring())
show('matrix([vector(QQ,[1,2]),vector(QQ,[3,4])]).base_ring()', lambda: matrix([vector(QQ,[1,2]),vector(QQ,[3,4])]).base_ring())
show('matrix(1,2,{(0,0):QQ(2)}).base_ring()', lambda: matrix(1,2,{(0,0):QQ(2)}).base_ring())
show('diagonal_matrix([QQ(1),2]).base_ring()', lambda: diagonal_matrix([QQ(1),2]).base_ring())
show('matrix([[QQ(1),QQ(2)],[QQ(3),QQ(4)]]).echelon_form()', lambda: matrix([[QQ(1),QQ(2)],[QQ(3),QQ(4)]]).echelon_form())
show('matrix([[QQ(2)]]).elementary_divisors()', lambda: matrix([[QQ(2)]]).elementary_divisors())
show('block_matrix([[matrix(QQ,[[1]]),matrix(ZZ,[[1]])]]).base_ring()', lambda: block_matrix([[matrix(QQ,[[1]]),matrix(ZZ,[[1]])]]).base_ring())
show('matrix(QQ,[[1,2]]).rows()[0].base_ring()', lambda: matrix(QQ,[[1,2]]).rows()[0].base_ring())
show('matrix(matrix(QQ,[[1,2]]).rows()).base_ring()', lambda: matrix(matrix(QQ,[[1,2]]).rows()).base_ring())
show('matrix([vector(QQ,[1,2]),[1,2]]).base_ring()', lambda: matrix([vector(QQ,[1,2]),[1,2]]).base_ring())
show('matrix([[QQ(2)]]).is_invertible()', lambda: matrix([[QQ(2)]]).is_invertible())
show('matrix([]).base_ring()', lambda: matrix([]).base_ring())
show('matrix([[QQ(1),0.5]]).base_ring()', lambda: matrix([[QQ(1),0.5]]).base_ring())
show('matrix([[QQ(1),SR(2)]]).base_ring()', lambda: matrix([[QQ(1),SR(2)]]).base_ring())
show('column_matrix([vector(QQ,[1,2])]).base_ring()', lambda: column_matrix([vector(QQ,[1,2])]).base_ring())
show('matrix(2,[QQ(1),QQ(2)]).base_ring()', lambda: matrix(2,[QQ(1),QQ(2)]).base_ring())
show('matrix(QQ,[[1]]).stack(matrix(ZZ,[[2]])).base_ring()', lambda: matrix(QQ,[[1]]).stack(matrix(ZZ,[[2]])).base_ring())
show('matrix([QQ(1),QQ(2)]).base_ring()', lambda: matrix([QQ(1),QQ(2)]).base_ring())
show('matrix([QQ(1)/1,2,3]).base_ring()', lambda: matrix([QQ(1)/1,2,3]).base_ring())
show('matrix([[2/3*3, 1]]).hermite_form()', lambda: matrix([[2/3*3, 1]]).hermite_form())
show('vector([QQ(1),QQ(2)]).parent()', lambda: vector([QQ(1),QQ(2)]).parent())
show('(vector([QQ(1),QQ(2)])/2).parent()', lambda: (vector([QQ(1),QQ(2)])/2).parent())
show('matrix([[1,2],[3,4]]).kernel()', lambda: matrix([[1,2],[3,4]]).kernel())
def f3():
    r=matrix(QQ,[[2]]).solve_right(vector(GF(7),[1]))
    return (r,r.parent())
show('r=matrix(QQ,[[2]]).solve_right(vector(GF(7),[1])); (r,r.parent())', f3)
def f4():
    r=matrix(ZZ,[[2]]).solve_right(vector(GF(7),[1]))
    return (r,r.parent())
show('r=matrix(ZZ,[[2]]).solve_right(vector(GF(7),[1])); (r,r.parent())', f4)
def f5():
    r=matrix(ZZ,[[2,1],[1,1]]).solve_right(matrix(GF(7),[[1],[2]]))
    return (r,r.parent())
show('r=matrix(ZZ,[[2,1],[1,1]]).solve_right(matrix(GF(7),[[1],[2]])); (r,r.parent())', f5)
def f6():
    r=matrix(ZZ,[[2]]).solve_left(vector(GF(7),[1]))
    return (r,r.parent())
show('r=matrix(ZZ,[[2]]).solve_left(vector(GF(7),[1])); (r,r.parent())', f6)
def f7():
    r=matrix(GF(7),[[2]]).solve_right(vector(ZZ,[1]))
    return (r,r.parent())
show('r=matrix(GF(7),[[2]]).solve_right(vector(ZZ,[1])); (r,r.parent())', f7)
def f8():
    r=matrix(GF(7),[[2]]).solve_right(vector(QQ,[1]))
    return (r,r.parent())
show('r=matrix(GF(7),[[2]]).solve_right(vector(QQ,[1])); (r,r.parent())', f8)
def f9():
    r=matrix(GF(7),[[2]]).solve_right(vector(QQ,[1/2]))
    return (r,r.parent())
show('r=matrix(GF(7),[[2]]).solve_right(vector(QQ,[1/2])); (r,r.parent())', f9)
def f10():
    r=matrix(GF(7),[[2]]).solve_right(matrix(QQ,[[1]]))
    return (r,r.parent())
show('r=matrix(GF(7),[[2]]).solve_right(matrix(QQ,[[1]])); (r,r.parent())', f10)
def f11():
    r=matrix(GF(2),[[1,1],[0,1]]).solve_right(matrix(GF(4),[[GF(4).gen()],[1]]))
    return (r,r.parent())
show('r=matrix(GF(2),[[1,1],[0,1]]).solve_right(matrix(GF(4),[[GF(4).gen()],[1]])); (r,r.parent())', f11)
def f12():
    r=matrix(GF(4),[[1,1],[0,1]]).solve_right(vector(GF(2),[1,1]))
    return (r,r.parent())
show('r=matrix(GF(4),[[1,1],[0,1]]).solve_right(vector(GF(2),[1,1])); (r,r.parent())', f12)
def f13():
    r=matrix(GF(4),[[1,1],[0,1]]).solve_right(vector(GF(16),[1,GF(16).gen()]))
    return (r,r.parent())
show('r=matrix(GF(4),[[1,1],[0,1]]).solve_right(vector(GF(16),[1,GF(16).gen()])); (r,r.parent())', f13)
def f14():
    r=matrix(GF(4),[[1]]).solve_right(vector(GF(8),[1]))
    return (r,r.parent())
show('r=matrix(GF(4),[[1]]).solve_right(vector(GF(8),[1])); (r,r.parent())', f14)
show('matrix(GF(7),[[1]]).solve_right(matrix(GF(5),[[1]]))', lambda: matrix(GF(7),[[1]]).solve_right(matrix(GF(5),[[1]])))
show('matrix(GF(7),[[1]]).solve_left(vector(GF(5),[1]))', lambda: matrix(GF(7),[[1]]).solve_left(vector(GF(5),[1])))
show('matrix(GF(7),[[1]]).solve_left(matrix(GF(5),[[1]]))', lambda: matrix(GF(7),[[1]]).solve_left(matrix(GF(5),[[1]])))
def f15():
    r=matrix(ZZ,[[2]]).solve_right(vector(RDF,[1]))
    return (r,r.parent())
show('r=matrix(ZZ,[[2]]).solve_right(vector(RDF,[1])); (r,r.parent())', f15)
def f16():
    r=matrix(QQ,[[2]]).solve_right(vector(RR,[1]))
    return (r,r.parent())
show('r=matrix(QQ,[[2]]).solve_right(vector(RR,[1])); (r,r.parent())', f16)
def f17():
    r=matrix(QQ,[[2]]).solve_right(matrix(RR,[[1]]))
    return (r,r.parent())
show('r=matrix(QQ,[[2]]).solve_right(matrix(RR,[[1]])); (r,r.parent())', f17)
show('matrix(ZZ,[[7]]).solve_right(vector(GF(7),[1]))', lambda: matrix(ZZ,[[7]]).solve_right(vector(GF(7),[1])))
def f18():
    r=matrix(QQ,[[1/7]]).solve_right(vector(GF(7),[1]))
    return r
show('r=matrix(QQ,[[1/7]]).solve_right(vector(GF(7),[1])); r', f18)
def f19():
    r=matrix(Zmod(6),[[1]]).solve_right(vector(ZZ,[1]))
    return (r,r.parent())
show('r=matrix(Zmod(6),[[1]]).solve_right(vector(ZZ,[1])); (r,r.parent())', f19)
def f20():
    r=matrix(GF(7),[[1]]).solve_right(vector(Zmod(14),[1]))
    return (r,r.parent())
show('r=matrix(GF(7),[[1]]).solve_right(vector(Zmod(14),[1])); (r,r.parent())', f20)
def f21():
    r=matrix(QQ,[[2]]).solve_right(vector(QQbar,[1]))
    return (r,r.parent())
show('r=matrix(QQ,[[2]]).solve_right(vector(QQbar,[1])); (r,r.parent())', f21)
show('identity_matrix(QQ,2).solve_right(matrix(QQ,2,0)).dimensions()', lambda: identity_matrix(QQ,2).solve_right(matrix(QQ,2,0)).dimensions())
show('matrix(QQ,[[1,2],[2,4]]).solve_right(matrix(QQ,2,0)).dimensions()', lambda: matrix(QQ,[[1,2],[2,4]]).solve_right(matrix(QQ,2,0)).dimensions())
show('matrix(QQ,0,2).solve_right(matrix(QQ,0,3)).dimensions()', lambda: matrix(QQ,0,2).solve_right(matrix(QQ,0,3)).dimensions())
show('matrix(GF(7),[[1,2]]).solve_right(vector(GF(7),[3]),check=False)', lambda: matrix(GF(7),[[1,2]]).solve_right(vector(GF(7),[3]),check=False))
show('matrix(QQ,[[0]]).solve_right(vector(QQ,[1]),check=False)', lambda: matrix(QQ,[[0]]).solve_right(vector(QQ,[1]),check=False))
show('matrix(QQ,[[0]]).solve_right(vector(QQ,[1]),check=True)', lambda: matrix(QQ,[[0]]).solve_right(vector(QQ,[1]),check=True))
def f22():
    r=matrix(ZZ,[[1]]).stack(matrix(QQ,[[1/2]]))
    return r.parent()
show('r=matrix(ZZ,[[1]]).stack(matrix(QQ,[[1/2]])); r.parent()', f22)
def f26():
    r=matrix(QQ,[[1]]).augment(matrix(ZZ,[[2]]))
    return (r,r.parent())
show('r=matrix(QQ,[[1]]).augment(matrix(ZZ,[[2]])); (r,r.parent())', f26)
def f27():
    r=matrix(ZZ,[[1]]).stack(matrix(GF(7),[[9]]))
    return (r,r.parent())
show('r=matrix(ZZ,[[1]]).stack(matrix(GF(7),[[9]])); (r,r.parent())', f27)
def f28():
    r=matrix(ZZ,[[8]]).stack(vector(GF(7),[9]))
    return (r,r.parent())
show('r=matrix(ZZ,[[8]]).stack(vector(GF(7),[9])); (r,r.parent())', f28)
def f30():
    r=matrix(QQ,[[8]]).stack(matrix(GF(7),[[9]]))
    return (r,r.parent())
show('r=matrix(QQ,[[8]]).stack(matrix(GF(7),[[9]])); (r,r.parent())', f30)
def f31():
    r=matrix(GF(7),[[8]]).stack(matrix(ZZ,[[9]]))
    return (r,r.parent())
show('r=matrix(GF(7),[[8]]).stack(matrix(ZZ,[[9]])); (r,r.parent())', f31)
def f32():
    r=matrix(GF(7),[[8]]).augment(matrix(ZZ,[[9]]))
    return (r,r.parent())
show('r=matrix(GF(7),[[8]]).augment(matrix(ZZ,[[9]])); (r,r.parent())', f32)
def f33():
    r=matrix(GF(7),[[8]]).augment(matrix(QQ,[[1/2]]))
    return (r,r.parent())
show('r=matrix(GF(7),[[8]]).augment(matrix(QQ,[[1/2]])); (r,r.parent())', f33)
def f34():
    r=matrix(GF(4),[[1]]).stack(matrix(GF(2),[[1]]))
    return (r,r.parent())
show('r=matrix(GF(4),[[1]]).stack(matrix(GF(2),[[1]])); (r,r.parent())', f34)
def f37():
    r=matrix(GF(2),[[1]]).stack(matrix(GF(3),[[1]]))
    return (r,r.parent())
show('r=matrix(GF(2),[[1]]).stack(matrix(GF(3),[[1]])); (r,r.parent())', f37)
def f38():
    r=matrix(GF(2),[[1]]).augment(vector(GF(3),[2]))
    return (r,r.parent())
show('r=matrix(GF(2),[[1]]).augment(vector(GF(3),[2])); (r,r.parent())', f38)
def f39():
    r=matrix(GF(2),[[1]]).stack(vector(GF(3),[2]))
    return (r,r.parent())
show('r=matrix(GF(2),[[1]]).stack(vector(GF(3),[2])); (r,r.parent())', f39)
def f40():
    r=matrix(QQ,[[1]]).stack(matrix(RR,[[0.1]]))
    return (r,r.parent())
show('r=matrix(QQ,[[1]]).stack(matrix(RR,[[0.1]])); (r,r.parent())', f40)
def f41():
    r=matrix(QQ,[[1]]).augment(matrix(RR,[[0.1]]))
    return (r,r.parent())
show('r=matrix(QQ,[[1]]).augment(matrix(RR,[[0.1]])); (r,r.parent())', f41)
def f42():
    r=matrix(QQ,[[1]]).augment(vector(RR,[0.1]))
    return (r,r.parent())
show('r=matrix(QQ,[[1]]).augment(vector(RR,[0.1])); (r,r.parent())', f42)
def f43():
    r=matrix(QQ,[[1]]).stack(vector(RR,[0.1]))
    return (r,r.parent())
show('r=matrix(QQ,[[1]]).stack(vector(RR,[0.1])); (r,r.parent())', f43)
def f44():
    r=matrix(QQ,[[1]]).stack(vector(SR,[SR.var('x')]))
    return (r,r.parent())
show("r=matrix(QQ,[[1]]).stack(vector(SR,[SR.var('x')])); (r,r.parent())", f44)
def f45():
    r=matrix(QQ,[[1]]).augment(vector(SR,[SR.var('x')]))
    return (r,r.parent())
show("r=matrix(QQ,[[1]]).augment(vector(SR,[SR.var('x')])); (r,r.parent())", f45)
show('matrix(QQ,[[1]]).stack([2])', lambda: matrix(QQ,[[1]]).stack([2]))
show('matrix(QQ,[[1]]).augment([2])', lambda: matrix(QQ,[[1]]).augment([2]))
def f46():
    r=matrix(ZZ,[[1]]).stack(vector([1/2]))
    return r
show('r=matrix(ZZ,[[1]]).stack(vector([1/2])); r', f46)
def f47():
    r=matrix(Zmod(4),[[1]]).stack(matrix(Zmod(6),[[1]]))
    return (r,r.parent())
show('r=matrix(Zmod(4),[[1]]).stack(matrix(Zmod(6),[[1]])); (r,r.parent())', f47)
def f48():
    r=matrix(ZZ,0,1).stack(vector(QQ,[1/2]))
    return (r,r.parent())
show('r=matrix(ZZ,0,1).stack(vector(QQ,[1/2])); (r,r.parent())', f48)
def f49():
    r=matrix(AA,[[1]]).stack(matrix(QQbar,[[QQbar(I)]]))
    return (r,r.parent())
show('r=matrix(AA,[[1]]).stack(matrix(QQbar,[[QQbar(I)]])); (r,r.parent())', f49)
show('matrix(ZZ,[[1]]).stack(vector(QQ,[2])).parent()', lambda: matrix(ZZ,[[1]]).stack(vector(QQ,[2])).parent())
show('matrix(GF(7),[1,2,3])', lambda: matrix(GF(7),[1,2,3]))
show('matrix(GF(7),[])', lambda: matrix(GF(7),[]))
show('matrix(GF(7),(1,2,3))', lambda: matrix(GF(7),(1,2,3)))
show('matrix(GF(7),range(3))', lambda: matrix(GF(7),range(3)))
show('matrix(GF(7),[[1],[2]]).dimensions()', lambda: matrix(GF(7),[[1],[2]]).dimensions())
show('matrix(GF(7),[vector(GF(7),[1,2])]).dimensions()', lambda: matrix(GF(7),[vector(GF(7),[1,2])]).dimensions())
show('matrix(GF(7),vector(GF(7),[1,2])).dimensions()', lambda: matrix(GF(7),vector(GF(7),[1,2])).dimensions())
show('matrix(GF(7),2,[1,2,3,4])', lambda: matrix(GF(7),2,[1,2,3,4]))
show('matrix(GF(7),2,range(4))', lambda: matrix(GF(7),2,range(4)))
show('matrix(QQbar,[1,2])', lambda: matrix(QQbar,[1,2]))
show('matrix(RDF,[1,2])', lambda: matrix(RDF,[1,2]))
show('matrix(RR,[1,2])', lambda: matrix(RR,[1,2]))
show('matrix(Zmod(6),[1,2])', lambda: matrix(Zmod(6),[1,2]))
show('matrix(GF(4),[GF(4).gen(),1])', lambda: matrix(GF(4),[GF(4).gen(),1]))
show('matrix(GF(7),2,3,[1,2,3,4,5,6])', lambda: matrix(GF(7),2,3,[1,2,3,4,5,6]))
show('matrix(GF(7),2,1,[1,2])', lambda: matrix(GF(7),2,1,[1,2]))
show('matrix(QQ,2,[1,2,3,4])', lambda: matrix(QQ,2,[1,2,3,4]))
show('matrix(GF(7),3,[1,2,3]).dimensions()', lambda: matrix(GF(7),3,[1,2,3]).dimensions())
show('matrix(GF(7),3,vector(GF(7),[1,2,3])).dimensions()', lambda: matrix(GF(7),3,vector(GF(7),[1,2,3])).dimensions())
show('matrix(CDF,[1,I])', lambda: matrix(CDF,[1,I]))
show('matrix(GF(7),[1/2,3])', lambda: matrix(GF(7),[1/2,3]))
show('matrix(GF(7),0,[]).dimensions()', lambda: matrix(GF(7),0,[]).dimensions())
def f50():
    V=GF(7)^2
    U=V.subspace([[1,2]])
    return [z in U for z in [0,1,(1,2),[1,2],vector(GF(7),[1,2]),vector(ZZ,[1,2]),vector(ZZ,[1,3]),vector(QQ,[1,2]),V([2,4]),V([2,5]),vector(ZZ,[8,2]),V(0),GF(7)(0),QQ(0),0.0,None,'a']]
show("V=GF(7)^2; U=V.subspace([[1,2]]); [z in U for z in [0,1,(1,2),[1,2],vector(GF(7),[1,2]),vector(ZZ,[1,2]),vector(ZZ,[1,3]),vector(QQ,[1,2]),V([2,4]),V([2,5]),vector(ZZ,[8,2]),V(0),GF(7)(0),QQ(0),0.0,None,'a']]", f50)
def f51():
    V=QQ^2
    U=V.subspace([[1,2]])
    return [z in U for z in [0,1,(1,2),[1,2],vector(GF(7),[1,2]),vector(ZZ,[1,2]),vector(ZZ,[1,3]),vector(QQ,[1/2,1]),V([2,4]),V([2,5]),V(0),QQ(0),0.0,None,'a',vector(RR,[1,2])]]
show("V=QQ^2; U=V.subspace([[1,2]]); [z in U for z in [0,1,(1,2),[1,2],vector(GF(7),[1,2]),vector(ZZ,[1,2]),vector(ZZ,[1,3]),vector(QQ,[1/2,1]),V([2,4]),V([2,5]),V(0),QQ(0),0.0,None,'a',vector(RR,[1,2])]]", f51)
def f52():
    V=GF(7)^2
    return [z in V for z in [0,1,(1,2),[1,2],vector(GF(7),[1,2]),vector(ZZ,[1,2]),vector(QQ,[1,2]),vector(GF(7),[1]),None]]
show('V=GF(7)^2; [z in V for z in [0,1,(1,2),[1,2],vector(GF(7),[1,2]),vector(ZZ,[1,2]),vector(QQ,[1,2]),vector(GF(7),[1]),None]]', f52)
def f53():
    V=QQ^2
    return [z in V for z in [0,1,(1,2),[1,2],vector(GF(7),[1,2]),vector(ZZ,[1,2]),vector(QQ,[1,2]),vector(QQ,[1]),None]]
show('V=QQ^2; [z in V for z in [0,1,(1,2),[1,2],vector(GF(7),[1,2]),vector(ZZ,[1,2]),vector(QQ,[1,2]),vector(QQ,[1]),None]]', f53)
def f54():
    K=matrix(ZZ,[[1,2],[2,4]]).kernel()
    return [z in K for z in [0,1,(2,-1),[2,-1],vector(ZZ,[2,-1]),vector(QQ,[2,-1]),vector(QQ,[1,-1/2]),vector(ZZ,[1,0])]]
show('K=matrix(ZZ,[[1,2],[2,4]]).kernel(); [z in K for z in [0,1,(2,-1),[2,-1],vector(ZZ,[2,-1]),vector(QQ,[2,-1]),vector(QQ,[1,-1/2]),vector(ZZ,[1,0])]]', f54)
def f55():
    V=GF(7)^2
    return (V.subspace([[1,0],[0,1]])==V, V==V.subspace([[1,0],[0,1]]), V.subspace([[1,0]])==V, V!=V.subspace([[1,0],[0,1]]), V.subspace([])==GF(7)^0)
show('V=GF(7)^2; (V.subspace([[1,0],[0,1]])==V, V==V.subspace([[1,0],[0,1]]), V.subspace([[1,0]])==V, V!=V.subspace([[1,0],[0,1]]), V.subspace([])==GF(7)^0)', f55)
def f56():
    V=QQ^2
    return (V.subspace([[1,0],[0,1]])==V, V==V.subspace([[1,0],[0,1]]), V.subspace([[1,0]])==V, V!=V.subspace([[1,0],[0,1]]), V.subspace([])==QQ^0)
show('V=QQ^2; (V.subspace([[1,0],[0,1]])==V, V==V.subspace([[1,0],[0,1]]), V.subspace([[1,0]])==V, V!=V.subspace([[1,0],[0,1]]), V.subspace([])==QQ^0)', f56)
def f57():
    V=GF(7)^2
    return V.subspace([[1,0],[1,0,0]])
show('V=GF(7)^2; V.subspace([[1,0],[1,0,0]])', f57)
def f58():
    V=QQ^2
    return V.subspace([[1,0],[1,0,0]])
show('V=QQ^2; V.subspace([[1,0],[1,0,0]])', f58)
def f59():
    V=GF(7)^2
    return V.subspace([[1,0]]).subspace([[0,1]])
show('V=GF(7)^2; V.subspace([[1,0]]).subspace([[0,1]])', f59)
def f60():
    V=QQ^2
    return V.subspace([[1,0]]).subspace([[0,1]])
show('V=QQ^2; V.subspace([[1,0]]).subspace([[0,1]])', f60)
def f61():
    V=GF(7)^3
    return V.subspace([[1,0,0],[0,1,0]]).subspace([[1,1,0]])
show('V=GF(7)^3; V.subspace([[1,0,0],[0,1,0]]).subspace([[1,1,0]])', f61)
def f62():
    V=QQ^3
    return V.subspace([[1,0,0],[0,1,0]]).subspace([[1,1,0]])
show('V=QQ^3; V.subspace([[1,0,0],[0,1,0]]).subspace([[1,1,0]])', f62)
def f63():
    V=GF(7)^2
    return V.subspace([1,2])
show('V=GF(7)^2; V.subspace([1,2])', f63)
def f64():
    V=QQ^2
    return V.subspace([1,2])
show('V=QQ^2; V.subspace([1,2])', f64)
def f65():
    V=GF(7)^2
    return V.span([[1,0],[1,0,0]])
show('V=GF(7)^2; V.span([[1,0],[1,0,0]])', f65)
def f66():
    V=GF(7)^2
    return V.subspace([[1,0]]).span([[0,1]])
show('V=GF(7)^2; V.subspace([[1,0]]).span([[0,1]])', f66)
def f67():
    V=QQ^2
    return V.subspace([[1,0]]).span([[0,1]])
show('V=QQ^2; V.subspace([[1,0]]).span([[0,1]])', f67)
def f68():
    V=GF(7)^2
    return V.subspace([vector(GF(5),[1,0])])
show('V=GF(7)^2; V.subspace([vector(GF(5),[1,0])])', f68)
def f69():
    V=QQ^2
    return matrix(QQ,[[1,0],[0,1]]).row_space()==V
show('V=QQ^2; matrix(QQ,[[1,0],[0,1]]).row_space()==V', f69)
def f70():
    V=GF(7)^2
    U=V.subspace([[1,0]])
    return (U==U, U==V.subspace([[2,0]]), U==V.subspace([[0,1]]), U==1)
show('V=GF(7)^2; U=V.subspace([[1,0]]); (U==U, U==V.subspace([[2,0]]), U==V.subspace([[0,1]]), U==1)', f70)
show("matrix(GF(7),[[0,0,1]]).right_kernel_matrix(basis='pivot')", lambda: matrix(GF(7),[[0,0,1]]).right_kernel_matrix(basis='pivot'))
show("matrix(GF(7),[[1,0],[0,1]]).right_kernel_matrix(basis='pivot').dimensions()", lambda: matrix(GF(7),[[1,0],[0,1]]).right_kernel_matrix(basis='pivot').dimensions())
show("matrix(GF(4),[[1,GF(4).gen(),1]]).right_kernel_matrix(basis='pivot')", lambda: matrix(GF(4),[[1,GF(4).gen(),1]]).right_kernel_matrix(basis='pivot'))
show("matrix(GF(7),[[1,2]]).left_kernel_matrix(basis='pivot').dimensions()", lambda: matrix(GF(7),[[1,2]]).left_kernel_matrix(basis='pivot').dimensions())
show("matrix(QQ,[[1,2,3],[2,4,7]]).right_kernel_matrix(basis='bad')", lambda: matrix(QQ,[[1,2,3],[2,4,7]]).right_kernel_matrix(basis='bad'))
show('vector([1,2,3], 3)', lambda: vector([1,2,3], 3))
show('vector((1,2), 2)', lambda: vector((1,2), 2))
show('vector([1,2,3], QQ)', lambda: vector([1,2,3], QQ))
show("matrix(QQ,[[1,2,3],[4,5,6]]).right_kernel_matrix(basis='computed')", lambda: matrix(QQ,[[1,2,3],[4,5,6]]).right_kernel_matrix(basis='computed'))
show("matrix(QQ,[[1,2,3,1],[4,5,6,0]]).right_kernel_matrix(basis='computed')", lambda: matrix(QQ,[[1,2,3,1],[4,5,6,0]]).right_kernel_matrix(basis='computed'))
show("matrix(QQ,[[0,0,1/2]]).right_kernel_matrix(basis='computed')", lambda: matrix(QQ,[[0,0,1/2]]).right_kernel_matrix(basis='computed'))
show("matrix(QQ,2,2).right_kernel_matrix(basis='computed')", lambda: matrix(QQ,2,2).right_kernel_matrix(basis='computed'))
show('matrix(RR,[[0.1,0.2],[0.3,0.6]]).solve_right(vector(RR,[0.3,0.9]))', lambda: matrix(RR,[[0.1,0.2],[0.3,0.6]]).solve_right(vector(RR,[0.3,0.9])))
show('matrix(RR,[[0.1,0.2],[0.3,0.6],[0.7,1.4]]).solve_right(vector(RR,[0.3,0.9,2.1]))', lambda: matrix(RR,[[0.1,0.2],[0.3,0.6],[0.7,1.4]]).solve_right(vector(RR,[0.3,0.9,2.1])))
show('[QQ(t) for t in [0.1, 1/3.0, 2.5, 3.14159, -0.7]] == [QQ(RDF(t)) for t in [0.1, 1/3.0, 2.5, 3.14159, -0.7]]', lambda: [QQ(t) for t in [0.1, 1/3.0, 2.5, 3.14159, -0.7]] == [QQ(RDF(t)) for t in [0.1, 1/3.0, 2.5, 3.14159, -0.7]])
show('matrix(GF(7),[[1]]).augment(matrix(QQ,[[1/2]]))', lambda: matrix(GF(7),[[1]]).augment(matrix(QQ,[[1/2]])))
show('matrix(GF(7),[[1]]).augment(vector(QQ,[1/2]))', lambda: matrix(GF(7),[[1]]).augment(vector(QQ,[1/2])))
show('matrix(GF(7),[[1]]).augment(matrix(GF(5),[[1]]))', lambda: matrix(GF(7),[[1]]).augment(matrix(GF(5),[[1]])))
show('matrix(GF(2),[[1]]).augment(matrix(QQ,[[1/3]]))', lambda: matrix(GF(2),[[1]]).augment(matrix(QQ,[[1/3]])))
show('matrix(QQ,[[1]]).augment(matrix(GF(7),[[3]])).base_ring()', lambda: matrix(QQ,[[1]]).augment(matrix(GF(7),[[3]])).base_ring())
show('matrix(QQ,[[1/3]]).augment(matrix(RDF,[[1]]),subdivide=True)', lambda: matrix(QQ,[[1/3]]).augment(matrix(RDF,[[1]]),subdivide=True))
show('matrix(RDF,[[0.5]]).augment(vector(CC,[CC(0,1)])).base_ring()', lambda: matrix(RDF,[[0.5]]).augment(vector(CC,[CC(0,1)])).base_ring())
show('matrix(Zmod(6),[[2]]).augment(vector(GF(2),[1])).base_ring()', lambda: matrix(Zmod(6),[[2]]).augment(vector(GF(2),[1])).base_ring())
show('matrix(GF(5),[[1]]).augment(matrix(SR,[[x]]))', lambda: matrix(GF(5),[[1]]).augment(matrix(SR,[[x]])))
show('matrix(SR,[[x]]).stack(matrix(GF(5),[[1]]))', lambda: matrix(SR,[[x]]).stack(matrix(GF(5),[[1]])))
show('matrix(SR,[[x]]).augment(vector(GF(5),[1]))', lambda: matrix(SR,[[x]]).augment(vector(GF(5),[1])))
show('matrix(QQ,0,2).augment(matrix(RDF,0,3)).dimensions()', lambda: matrix(QQ,0,2).augment(matrix(RDF,0,3)).dimensions())
show('PolynomialRing(QQ,"t").gen()*matrix(2,2,[1,2,3,4])', lambda: PolynomialRing(QQ,"t").gen()*matrix(2,2,[1,2,3,4]))
show('matrix(QQ,[[PolynomialRing(QQ,"t").gen()]])', lambda: matrix(QQ,[[PolynomialRing(QQ,"t").gen()]]))
show('matrix(QQ,[[PolynomialRing(QQ,"t")(2)]])', lambda: matrix(QQ,[[PolynomialRing(QQ,"t")(2)]]))
show('(PolynomialRing(QQ,"t").gen()*identity_matrix(2)).change_ring(QQ)', lambda: (PolynomialRing(QQ,"t").gen()*identity_matrix(2)).change_ring(QQ))
show('matrix(QQ, 2, 0.1*1)', lambda: (matrix(QQ, 2, 0.1*1)))
show('matrix(QQ, 2, 1/3*1.0)', lambda: (matrix(QQ, 2, 1/3*1.0)))
show('matrix(QQ, 2, 1/2), matrix(QQ, 2, 4/2)', lambda: (matrix(QQ, 2, 1/2), matrix(QQ, 2, 4/2)))
show('matrix(ZZ, 2, 2.0)', lambda: (matrix(ZZ, 2, 2.0)))
show('matrix(ZZ, 2, 2.5)', lambda: (matrix(ZZ, 2, 2.5)))
show('matrix(RR, 2, 0.5), matrix(RDF, 2, 0.5), matrix(CC, 2, I)', lambda: (matrix(RR, 2, 0.5), matrix(RDF, 2, 0.5), matrix(CC, 2, I)))
show('matrix(GF(5), 2, 1/2), matrix(RR, 2, pi), matrix(RR, 2, SR(2))', lambda: (matrix(GF(5), 2, 1/2), matrix(RR, 2, pi), matrix(RR, 2, SR(2))))
show('matrix(RR, 2, "3"), matrix(RR, 2, None)', lambda: (matrix(RR, 2, "3"), matrix(RR, 2, None)))
show('matrix(ZZ, [[1, 2]])*QQbar(2).sqrt()', lambda: (matrix(ZZ, [[1, 2]])*QQbar(2).sqrt()))
show('QQbar(2).sqrt()*matrix(QQ, [[1, 1/2]])', lambda: (QQbar(2).sqrt()*matrix(QQ, [[1, 1/2]])))
show('matrix(ZZ, [[1, 2]])*RIF(2)', lambda: (matrix(ZZ, [[1, 2]])*RIF(2)))
show('matrix(ZZ, [[1, 2]])*Qp(5)(2)', lambda: (matrix(ZZ, [[1, 2]])*Qp(5)(2)))
show('matrix(ZZ, [[1, 2]])*PowerSeriesRing(QQ, "q").gen()', lambda: (matrix(ZZ, [[1, 2]])*PowerSeriesRing(QQ, "q").gen()))
show('matrix(QQ, [[1, 2]])*LaurentSeriesRing(QQ, "q").gen()', lambda: (matrix(QQ, [[1, 2]])*LaurentSeriesRing(QQ, "q").gen()))
show('matrix(ZZ, [[1, 2]])*QQ["x", "y"].gen(0)', lambda: (matrix(ZZ, [[1, 2]])*QQ["x", "y"].gen(0)))
show('matrix(QQ, [[RIF(2)]]), matrix(QQ, [[QQ["x", "y"](3)]]), vector(QQ, [QQ["x", "y"](3)])', lambda: (matrix(QQ, [[RIF(2)]]), matrix(QQ, [[QQ["x", "y"](3)]]), vector(QQ, [QQ["x", "y"](3)])))
show('matrix(QQ, [[QQ["x", "y"].gen(0)]])', lambda: (matrix(QQ, [[QQ["x", "y"].gen(0)]])))
show('matrix(QQ, [[PowerSeriesRing(QQ, "q").gen()]])', lambda: (matrix(QQ, [[PowerSeriesRing(QQ, "q").gen()]])))
show('vector(QQ, 4/2), vector(QQ, 1/2), vector(1/2), vector(ZZ, 4/2), vector(QQ, 2)', lambda: (vector(QQ, 4/2), vector(QQ, 1/2), vector(1/2), vector(ZZ, 4/2), vector(QQ, 2)))
def raised(f):
    try:
        return f()
    except Exception as e:
        return type(e).__name__
show('raised(lambda: matrix(RR, 2, "a")), raised(lambda: matrix(RR, 2, "1/2"))', lambda: (raised(lambda: matrix(RR, 2, "a")), raised(lambda: matrix(RR, 2, "1/2"))))
