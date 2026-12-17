x,a=var("x a")
def show(label, f):
    forget()
    try:
        r = repr(f())
    except Exception as err:
        r = type(err).__name__
    forget()
    print(label, r)
def _c1():
    assume(x,'real')
    assume(a>0)
    return solve(x**2==a,x)
show("real1", _c1)
def _c2():
    assume(x,'real')
    assume(a>0)
    return solve(x**2==a,x,algorithm='maxima')
show("real2", _c2)
def _c3():
    assume(x,'real')
    assume(a>0)
    return solve(x==pi*a,x)
show("real3", _c3)
def _c4():
    return solve(x*sin(a)==0,x)
show("special4", _c4)
def _c5():
    return solve(sin(a)*x**2+x==1,x)
show("special5", _c5)
def _c6():
    return solve(sin(x)/(x-2*pi)==0,x,solution_dict=True)
show("pole6", _c6)
def _c7():
    assume(x>0)
    return solve(arctan(x)==0,x,algorithm='maxima')
show("fallback7", _c7)
def _c8():
    assume(x>0)
    return solve(arcsin(x)==0,x,algorithm='maxima')
show("fallback8", _c8)
def _c9():
    assume(x,'real')
    return solve(exp(2*x)+exp(x)==0,x)
show("realexp9", _c9)
def _c10():
    return solve((exp(x)-1)**2==0,x,multiplicities=True)
show("mult10", _c10)
def _c11():
    assume(x,'real')
    assume(a>0)
    return solve(x**2==-a,x)
show("neg11", _c11)
def _c12():
    assume(x,'real')
    assume(a>0)
    return solve(x**2==-a,x,algorithm='maxima')
show("neg12", _c12)
def _c13():
    assume(x,'real')
    assume(a>0)
    return solve(x==I*a,x)
show("neg13", _c13)
def _c14():
    assume(x,'real')
    assume(a>0)
    return solve(x==I*a,x,algorithm='maxima')
show("neg14", _c14)
def _c15():
    assume(x,'real')
    assume(a>0)
    return solve(x**2+a**2==0,x)
show("neg15", _c15)
def _c16():
    assume(x,'real')
    assume(a>0)
    return solve(x**2+a**2==0,x,algorithm='maxima')
show("neg16", _c16)
def _c17():
    assume(x,'real')
    assume(a>0)
    return solve(x**2+1+a**2==0,x)
show("neg17", _c17)
def _c18():
    assume(x,'real')
    assume(a>0)
    return solve(x==a+I,x)
show("neg18", _c18)
def _c19():
    assume(x,'real')
    assume(a>0)
    return solve(x**2==-a,x,solution_dict=True)
show("neg19", _c19)
def _c20():
    assume(x,'real')
    assume(a>0)
    return solve((x-1)*(x**2+a)==0,x)
show("neg20", _c20)
def _c21():
    assume(x,'real')
    assume(a>0)
    return solve(x**2+2*a*x+2*a**2==0,x)
show("neg21", _c21)
def _c22():
    assume(x,'real')
    assume(a<0)
    return solve(x**2==a,x)
show("sign22", _c22)
def _c23():
    assume(x,'real')
    assume(a<0)
    return solve(x==sqrt(a),x)
show("sign23", _c23)
def _c24():
    assume(x,'real')
    assume(a<0)
    return solve(x**2==-a,x)
show("sign24", _c24)
def _c25():
    assume(x,'real')
    assume(a<0)
    return solve(x==log(a),x)
show("sign25", _c25)
def _c26():
    assume(x,'real')
    assume(a>0)
    return solve(x**3==a,x)
show("roots26", _c26)
def _c27():
    assume(x,'real')
    assume(a>0)
    return solve(x**4==a,x)
show("roots27", _c27)
def _c28():
    assume(x,'real')
    assume(a>0)
    return solve(x**2==a**2,x)
show("roots28", _c28)
def _c29():
    assume(x,'real')
    assume(a>0)
    return solve(x**2==a+1,x)
show("roots29", _c29)
def _c30():
    assume(x,'real')
    assume(a>0)
    return solve(x==log(a),x)
show("roots30", _c30)
def _c31():
    assume(x,'real')
    assume(a>0)
    return solve(a*x==pi,x)
show("roots31", _c31)
def _c32():
    assume(x,'real')
    assume(a>0)
    return solve(x==sqrt(-a),x)
show("roots32", _c32)
def _c33():
    assume(x,'real')
    assume(a>0)
    return solve(x==sqrt(a),x)
show("roots33", _c33)
def _c34():
    assume(x,'real')
    assume(a>0)
    return solve(x**2==-1,x)
show("roots34", _c34)
def _c35():
    assume(x,'real')
    assume(a,'real')
    return solve(x==a+I,x)
show("reals35", _c35)
def _c36():
    assume(x,'real')
    assume(a,'real')
    return solve(x**2==-a**2-1,x)
show("reals36", _c36)
def _c37():
    assume(x,'real')
    assume(a,'real')
    return solve(x**2==a**2+1,x)
show("reals37", _c37)
def _c38():
    assume(x,'real')
    assume(a,'real')
    return solve(x==exp(a),x)
show("reals38", _c38)
def _c39():
    assume(x,'real')
    assume(a,'real')
    return solve(x==sin(a),x)
show("reals39", _c39)
def _c40():
    assume(x,'real')
    assume(a,'real')
    return solve(x==pi*a,x)
show("reals40", _c40)
def _c41():
    assume(x,'real')
    assume(a,'real')
    return solve(x==a,x)
show("reals41", _c41)
def _c42():
    assume(x>0)
    assume(a>0)
    return solve(x**2==a,x)
show("positive42", _c42)
def _c43():
    assume(x>0)
    assume(a>0)
    return solve(x**2==-a,x)
show("positive43", _c43)
def _c44():
    assume(x>0)
    assume(a>0)
    return solve(x==-a,x)
show("positive44", _c44)
def _c45():
    assume(x>0)
    assume(a>0)
    return solve(x==pi*a,x)
show("positive45", _c45)
def _c46():
    assume(x,'real')
    assume(a>0)
    assume(x>0)
    return solve(x**2==a,x)
show("both46", _c46)
def _c47():
    assume(x,'real')
    assume(a>0)
    assume(x>0)
    return solve(x**2==-a,x)
show("both47", _c47)
def _c48():
    assume(x,'real')
    assume(a>0)
    assume(x>0)
    return solve(x==-a,x)
show("both48", _c48)
def _c49():
    assume(x,'real')
    assume(a>0)
    assume(x>0)
    return solve(x==pi*a,x)
show("both49", _c49)
def _c50():
    assume(x,'integer')
    assume(a>0)
    return solve(x**2==a,x)
show("ints50", _c50)
def _c51():
    assume(x,'integer')
    assume(a>0)
    return solve(x**2==4,x)
show("ints51", _c51)
def _c52():
    assume(x,'integer')
    assume(a>0)
    return solve(x**2==2,x)
show("ints52", _c52)
def _c53():
    assume(x,'integer')
    assume(a>0)
    return solve(x==pi*a,x)
show("ints53", _c53)
def _c54():
    assume(x,'real')
    assume(a,'integer')
    return solve(x==pi*a,x)
show("intparam54", _c54)
def _c55():
    assume(x,'real')
    assume(a,'integer')
    return solve(x==I+a,x)
show("intparam55", _c55)
def _c56():
    assume(x,'real')
    assume(a,'integer')
    return solve(x**2==a**2+1,x)
show("intparam56", _c56)
def _c57():
    assume(x,'real')
    assume(a,'integer')
    return solve(x**2==-a**2-1,x)
show("intparam57", _c57)
def _c58():
    return solve(arg(a)*x==0,x)
show("coef58", _c58)
def _c59():
    return solve(arg(a)*x**2+x==1,x)
show("coef59", _c59)
def _c60():
    return solve(x*real_part(a)==0,x)
show("coef60", _c60)
def _c61():
    return solve(x*imag_part(a)==0,x)
show("coef61", _c61)
def _c62():
    assume(x,'real')
    return solve(arg(a)*x==0,x)
show("coefreal62", _c62)
def _c63():
    assume(x,'real')
    return solve(arg(a)*x**2+x==1,x)
show("coefreal63", _c63)
def _c64():
    assume(x,'real')
    return solve(x*sin(a)==0,x)
show("coefreal64", _c64)
def _c65():
    assume(x,'real')
    assume(a>0)
    assume(x>0)
    return solve(x==-pi*a,x)
show("coord65", _c65)
def _c66():
    assume(x,'real')
    assume(a>0)
    assume(x>0)
    return solve(x==-pi*a,x,algorithm='maxima')
show("coord66", _c66)
def _c67():
    assume(x,'real')
    assume(a>0)
    return solve(sqrt(x)==-pi*a,x)
show("coordsqrt67", _c67)
def _c68():
    assume(x,'real')
    assume(a>0)
    return solve(sqrt(x)==-pi*a,x,algorithm='maxima')
show("coordsqrt68", _c68)
def _c69():
    assume(x>0)
    return solve(sin(x)==0,x)
show("coordsin69", _c69)
def _c70():
    return solve(sqrt(x)==a,x)
show("generic70", _c70)
def _c71():
    return solve(a*x==1,x)
show("generic71", _c71)
