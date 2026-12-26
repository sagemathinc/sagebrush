# Symbolic expressions with algebraic numbers in them are written out whatever is done to them: with a radical where the
# number has one, else as the number itself is written. M says which rows Sage 10.10 prints letter for letter the same
# (one bit for each operation): those are printed; the others only must give an answer.
x, y = SR.var('x'), SR.var('y'); t = polygen(QQ, 't')
W={'w':matrix(QQ,2,[0,2,1,0]).eigenvalues()[0],'wc':matrix(QQ,2,[0,-2,1,0]).eigenvalues()[0],'wg':matrix(QQ,2,[1,1,1,0]).eigenvalues()[0],'wd':matrix(QQ,2,[1,-3,1,0]).eigenvalues()[0],'s':QQbar(2).sqrt(),'a3':AA(3).sqrt(),'c2':AA(2)^(1/3),'cc':(t^3-2).roots(QQbar,multiplicities=False)[1],'w3':matrix(QQ,3,[0,0,1,1,0,1,0,1,0]).eigenvalues()[0],'w3c':matrix(QQ,3,[0,0,1,1,0,1,0,1,0]).eigenvalues()[1],'q5':(t^5-t-1).roots(QQbar,multiplicities=False)[0],'q5c':(t^5-t-1).roots(QQbar,multiplicities=False)[1]}
F={'1/(x-w)':lambda w:1/(x-w),'x/(x+w)':lambda w:x/(x+w),'x+w+I':lambda w:x+w+I,'(x+w)^3':lambda w:(x+w)^3,'w*x-w':lambda w:w*x-w,'x^2-w':lambda w:x^2-w,'sin(w*x)':lambda w:sin(w*x),'exp(x)/w':lambda w:exp(x)/w,'y/(x+w)^2':lambda w:y/(x+w)^2,'-(x+w)/(x-w)':lambda w:-(x+w)/(x-w),'sqrt(x+w)':lambda w:sqrt(x+w),'x^w':lambda w:x^w,'w*y+w*sin(x)-w^2*x*y-w/x':lambda w:w*y+w*sin(x)-w^2*x*y-w/x,'x-w*exp(y)':lambda w:x-w*exp(y),'(w*x+1)/(w*y-w)^2':lambda w:(w*x+1)/(w*y-w)^2,'(x+w)==w*y':lambda w:(x+w)==w*y}
O={'str':str,'repr':repr,'latex':latex,'diff':lambda e:diff(e,x),'d2':lambda e:diff(e,x,2),'int':lambda e:integrate(e,x),'expand':lambda e:e.expand(),'factor':lambda e:e.factor(),'full':lambda e:e.simplify_full(),'simp':lambda e:e.simplify(),'rat':lambda e:e.simplify_rational(),'ldiff':lambda e:latex(diff(e,x)),'sub':lambda e:e.subs(x=y+1),'num':lambda e:e.subs(x=2,y=3).n()}
M = {}
M['w'] = [14299, 14299, 10587, 14299, 2011, 8155, 12379, 14171, 6107, 14275, 5979, 12355, 8704, 12056, 8403, 8027]
M['s'] = [14299, 14299, 10587, 14299, 2011, 16347, 14171, 14171, 14299, 14299, 14171, 14155, 8704, 12056, 8915, 8027]
M['c2'] = [12763, 14299, 0, 14299, 8667, 14811, 14171, 14171, 14299, 12763, 14171, 14155, 8192, 10520, 8659, 8027]
M['cc'] = [12379, 12379, 14427, 12379, 91, 14427, 12379, 12379, 12379, 8256, 12379, 4187, 8192, 10264, 83, 6235]
M['w3c'] = [12379, 12379, 14427, 12379, 8283, 14427, 4187, 12379, 4187, 8256, 12379, 12379, 8192, 10264, 8275, 6235]
M['q5'] = [14559, 14559, 10331, 14559, 10463, 14559, 14431, 14431, 14559, 14559, 14431, 14415, 8192, 10264, 10455, 6239]
M['q5c'] = [12379, 12379, 14427, 12379, 8283, 14427, 4187, 12379, 12379, 8256, 12379, 12379, 8192, 10264, 8275, 6235]
refused = []
for w in M:
    for f, bits in zip(F, M[w]):
        try:
            e = F[f](W[w])
        except TypeError:   # (Sage: a real algebraic number plus I)
            assert not bits
            continue
        for i, o in enumerate(O):
            try:
                r = str(O[o](e))
            except Exception as error:
                refused.append((w, f, o, type(error).__name__))
                continue
            assert '@' not in r and 'aa:' not in r, r
            if bits >> i & 1:
                print(w, f, o, '=>', r)
print('refused:', refused)
