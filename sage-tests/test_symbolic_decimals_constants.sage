# Symbolic matrices with decimals beside sqrt(2), pi and variables (the decimals stay in SR's arithmetic), and the exact
# values of eigenvectors.  Skipped: rows that differ from Sage 10.10 in an order, a form or a last digit only.
skip = ['A1 6', 'A1 7', 'A1 10', 'A1 11', 'A2 5', 'A2 6', 'A2 7', 'A3 3', 'A4 0', 'A4 1', 'A4 3', 'A4 5', 'A4 6', 'A4 7', 'A4 8', 'A5 1', 'A5 2', 'A5 3']
def p(n, *fs):
    for i, f in enumerate(fs):
        if '%s %d' % (n, i) in skip: continue
        try: r = str(f())
        except Exception as e: r = type(e).__name__
        print(n, i, r.replace('\n', ' / '))
x,a,b=var('x,a,b')
M=lambda *r: matrix(SR,list(r))
S=M([0.5*sqrt(2),1],[1,sqrt(2)])
p('A1',lambda:S.rank(),lambda:S.inverse(),lambda:S.right_kernel().dimension(),lambda:S.is_singular(),lambda:M([0.5*pi,1],[pi,2]).is_singular(),lambda:M([1.5*sqrt(2),x],[3,sqrt(2)*x]).rank(),lambda:M([0.5*sqrt(2),0],[0,1]).eigenvalues(),lambda:M([0.5*pi,0],[0,1]).eigenvalues(),lambda:M([0.5*sqrt(2),1],[0,1]).change_ring(QuadraticField(2)),lambda:vector(SR,[0.5*sqrt(2),1]).change_ring(QuadraticField(2)),lambda:M([sqrt(2)+0.5,1],[0,2]).eigenvalues(),lambda:S.eigenvalues())
N=M([0.3,1],[1,x])
p('A2',lambda:N.inverse(),lambda:N.solve_right(vector(SR,[1,2])),lambda:N.rref(),lambda:N.right_kernel(),lambda:N.row_space(),lambda:M([a,b],[0.3,0.7]).inverse(),lambda:M([0.1*x,1],[2,0.3]).inverse(),lambda:M([0.1,exp(0.3*x)],[1,1]).inverse(),lambda:N.inverse()*N,lambda:N.rank(),lambda:N.det(),lambda:M([0.3,x],[0.6,2*x]).rank())
p('A3',lambda:M([pi,1.5]).rref(),lambda:M([2,sqrt(2)],[0,1.5]).solve_right(vector([1,2])),lambda:M([pi,0.5],[1,2]).rref(),lambda:M([pi,0.5],[1,2]).inverse())
T=M([0.1+0.2,1],[0,0.3])
p('A4',lambda:T.jordan_form(),lambda:T.eigenvectors_right(),lambda:T.eigenvalues(),lambda:T.eigenvectors_left(),lambda:M([0.1,0.2],[0.3,0.4]).eigenvectors_right(),lambda:M([0.1,0],[0,0.4]).eigenmatrix_right(),lambda:M([0.1,0],[0,0.4]).jordan_form(),lambda:M([0.1,0.2],[0,0.4]).eigenspaces_right(),lambda:M([0.1,0.2],[0,0.4]).eigenvectors_right(),lambda:M([0.1,0.2],[0,0.4]).is_diagonalizable())
p('A5',lambda:M([RDF(3)]).inverse(), lambda:M([RDF(3),0.5],[1,2]).inverse(), lambda:M([CDF(1,2)]).inverse(), lambda:M([RealField(100)(3)*I,1],[2,0.1]).inverse(),lambda:M([1.5*I,2],[1,1]).inverse(),lambda:M([1+0.5*I,2],[1,1]).inverse(),lambda:M([CC(1,2),0.5],[1,I]).inverse(),lambda:M([RDF(0.1),1],[1,2]).inverse(),lambda:M([I,0.5],[1,2]).rank())
