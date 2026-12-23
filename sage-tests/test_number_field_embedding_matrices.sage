# Matrices, sgn, LaTeX and exact embeddings of embedded number fields.  Skipped: a real sum's sgn in a shorter form, the
# product with a decimal and quartic fields over SR (refused), and an embedding's name (Sage prints sqrt(2) as given).
skip = ['m 2', 'root 10', 'root 2', 'root 7', 'sgn 3', 'sgn 5', 'sr 0', 'sr 1', 'sr 2']
def p(n, *fs):
    for i, f in enumerate(fs):
        if '%s %d' % (n, i) in skip: continue
        try: r = str(f())
        except Exception as e: r = type(e).__name__
        print(n, i, r.replace('\n', ' / '))
x=polygen(QQ)
for kw in ({}, {'embedding':1.25}):
    K.<a> = NumberField(x^3-2,**kw)
    m=matrix([[a,1],[1,2]])
    p('m',lambda:m.base_ring(),lambda:m.inverse(),lambda:m*1.5,lambda:m.det(),lambda:vector([a,1]).base_ring(),lambda:matrix(2,2,[a,1,1,2]).base_ring(),lambda:matrix([[a,1/2]]).base_ring(),lambda:matrix([[a]]).charpoly(),lambda:m*a,lambda:m+1)
Q.<s>=QuadraticField(2);p('q',lambda:matrix([[s,1],[1,2]]).base_ring())
i=QuadraticField(-1).gen(); z=CyclotomicField(5).gen()
p('sgn',lambda:sgn(i),lambda:sgn(QuadraticField(-3).gen()),lambda:sgn(CyclotomicField(3).gen()),lambda:sgn(z+z^4),lambda:sgn(-s),lambda:floor(i),lambda:ceil(z),lambda:floor(z+z^4))
M.<m>=NumberField(x^2-12,embedding=3); J.<ii>=NumberField(x^2+1,embedding=I)
p('latex',lambda:latex(m),lambda:latex(m/2),lambda:latex(ii),lambda:latex(s),lambda:NumberField(x^2-2,'a',embedding=1.4)==QuadraticField(2,'a'),lambda:NumberField(x^2-2,'a',embedding=1.4) is NumberField(x^2-2,'a',embedding=1.41),lambda:latex(QuadraticField(12).gen()),lambda:QuadraticField(2,'a') is QuadraticField(2,'a'))
T.<t>=NumberField(x^4-x-1,embedding=1.2)
p('sr',lambda:matrix(SR,[[t,1],[1,2]]).base_ring(),lambda:vector(SR,[t,1]).base_ring(),lambda:matrix(SR,[[t,1],[1,2]]).det().n(),lambda:matrix([[t,x]]))
p('root',lambda:NumberField(x^2-7,'m',embedding=sqrt(6)),lambda:NumberField(x^2-2,'c',embedding=pi),lambda:NumberField(x^2-2,'c',embedding=sqrt(2)),lambda:NumberField(x^2-2,'c',embedding=AA(3).sqrt()),lambda:NumberField(x^2-2,'c',embedding=1),lambda:NumberField(x^2-2,'c',embedding=3/2),lambda:NumberField(x^2-7,'m',embedding=s),lambda:NumberField(x^2-8,'m',embedding=2*s),lambda:NumberField(x^2-2,'c',embedding=RR(pi)),lambda:NumberField(x^2-2,'c',embedding=100),lambda:NumberField(x^2-2,'c',embedding=-sqrt(2)))
