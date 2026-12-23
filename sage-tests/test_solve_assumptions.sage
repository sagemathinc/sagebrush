x,a,b=var("x a b")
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
def _c72():
    assume(x,'real')
    assume(a>0)
    return solve(x**2==a,x)
show("round72", _c72)
def _c73():
    assume(x,'real')
    assume(a>0)
    return solve(x**2==a,x,algorithm='maxima')
show("round73", _c73)
def _c74():
    assume(x,'real')
    assume(a>0)
    return solve(x==pi*a,x)
show("round74", _c74)
def _c75():
    return solve(x*sin(a)==0,x)
show("round75", _c75)
def _c76():
    return solve(sin(a)*x**2+x==1,x)
show("round76", _c76)
def _c77():
    return solve(sin(x)/(x-2*pi)==0,x,solution_dict=True)
show("round77", _c77)
def _c78():
    assume(x>0)
    return solve(arctan(x)==0,x,algorithm='maxima')
show("round78", _c78)
def _c79():
    assume(x>0)
    return solve(arcsin(x)==0,x,algorithm='maxima')
show("round79", _c79)
def _c80():
    assume(x,'real')
    return solve(exp(2*x)+exp(x)==0,x)
show("round80", _c80)
def _c81():
    return solve((exp(x)-1)**2==0,x,multiplicities=True)
show("round81", _c81)
def _c82():
    assume(x,'real')
    assume(a>0)
    assume(x>0)
    return solve(x**2==a,x)
show("round82", _c82)
def _c83():
    assume(x,'real')
    assume(a>0)
    assume(x>0)
    return solve(x**2==a,x,algorithm='maxima')
show("round83", _c83)
def _c84():
    assume(x,'real')
    assume(a>0)
    assume(x>0)
    return solve(x==-pi*a,x)
show("round84", _c84)
def _c85():
    assume(x,'real')
    assume(a>0)
    assume(x>0)
    return solve(x==-pi*a,x,algorithm='maxima')
show("round85", _c85)
def _c86():
    assume(x,'real')
    assume(a>0)
    return solve(sqrt(x)==-pi*a,x)
show("round86", _c86)
def _c87():
    assume(x,'real')
    assume(a>0)
    return solve(sqrt(x)==-pi*a,x,algorithm='maxima')
show("round87", _c87)
def _c88():
    return solve(SR('x*real_part(a)')==0,x)
show("round88", _c88)
def _c89():
    assume(x,'real')
    assume(a<0)
    return solve(x**2==a,x)
show("round89", _c89)
def _c90():
    assume(x,'real')
    assume(a>0)
    return solve(x**3==a,x)
show("round90", _c90)
def _c91():
    assume(x>0)
    return solve(sin(x)==0,x)
show("round91", _c91)
def _c92():
    return solve(sqrt(x)==a,x)
show("round92", _c92)
def _c93():
    assume(x,'real')
    return solve(sin(x)==0,x)
show("round93", _c93)
def _c94():
    assume(x,'real')
    return solve(x==a,x)
show("round94", _c94)
def _c95():
    assume(x,'real')
    return solve(a*x==1,x,algorithm='maxima')
show("round95", _c95)
def _c96():
    assume(x,'real')
    return solve(abs(x)==2,x)
show("round96", _c96)
def _c97():
    return solve(SR('x*imag_part(a)')==0,x)
show("round97", _c97)
def _c98():
    return solve(SR('x*arg(a)')==0,x)
show("round98", _c98)
def _c99():
    assume(x,'real')
    assume(SR('imag_part(a)')>0)
    return solve(x==a,x)
show("round99", _c99)
def _c100():
    assume(x>0)
    return solve(x**2==-1,x)
show("round100", _c100)
def _c101():
    assume(x,'real')
    return solve(exp(x)==-1,x,algorithm='maxima')
show("round101", _c101)
def _c102():
    assume(x>0)
    return solve(sin(x)/(x-2*pi)==0,x,solution_dict=True)
show("round102", _c102)
def _c103():
    assume(x,'real')
    assume(a>0)
    return solve(sqrt(x)==a,x)
show("round103", _c103)
def _c104():
    assume(x!=0)
    return solve(sin(x)==0,x)
show("round104", _c104)
def _c105():
    assume(x!=2*pi)
    return solve(sin(x)==0,x,solution_dict=True)
show("round105", _c105)
def _c106():
    assume(x!=0)
    return solve(exp(x)==1,x)
show("round106", _c106)
def _c107():
    assume(x,'real')
    assume(a**2<0)
    return solve(x==a,x)
show("round107", _c107)
def _c108():
    return SR('x*arg(a)').subs({x:1,a:-1})
show("round108", _c108)
def _c109():
    return solve(sin(x)/(x-2*pi)==0,x)
show("round109", _c109)
def _c110():
    return solve(x*sin(a)==0,x)
show("rfour110", _c110)
def _c111():
    return solve(sin(a)*x**2+x==1,x)
show("rfour111", _c111)
def _c112():
    return solve(sin(x)/(x-2*pi)==0,x)
show("rfour112", _c112)
def _c113():
    return solve(sin(x)/(x-2*pi)==0,x,solution_dict=True)
show("rfour113", _c113)
def _c114():
    return solve((exp(x)-1)**2==0,x,multiplicities=True)
show("rfour114", _c114)
def _c115():
    return solve(sqrt(x)==a,x)
show("rfour115", _c115)
def _c116():
    return solve(a*x==1,x)
show("rfour116", _c116)
def _c117():
    return solve(x**a==2,x)
show("rfour117", _c117)
def _c118():
    return solve(x**a==1,x)
show("rfour118", _c118)
def _c119():
    return solve(arg(a)*x==0,x)
show("rfour119", _c119)
def _c120():
    return solve(arg(a)*x**2+x==1,x)
show("rfour120", _c120)
def _c121():
    return solve(x*real_part(a)==0,x)
show("rfour121", _c121)
def _c122():
    return solve(x*imag_part(a)==0,x)
show("rfour122", _c122)
def _c123():
    return solve(SR('x*real_part(a)')==0,x)
show("rfour123", _c123)
def _c124():
    return solve(SR('x*imag_part(a)')==0,x)
show("rfour124", _c124)
def _c125():
    return solve(SR('x*arg(a)')==0,x)
show("rfour125", _c125)
def _c126():
    return solve(SR('x*imag_part(a-b)')==0,x)
show("rfour126", _c126)
def _c127():
    return solve(SR('x*arg(a**2)')==0,x)
show("rfour127", _c127)
def _c128():
    return solve(SR('sin(x)*arg(b-a)')==0,x)
show("rfour128", _c128)
def _c129():
    return solve(SR('x*arg(b-a)')==0,x)
show("rfour129", _c129)
def _c130():
    return solve(SR('x*arg(b-a)')==0,x,solution_dict=True)
show("rfour130", _c130)
def _c131():
    assume(x,'real')
    return solve(exp(2*x)+exp(x)==0,x)
show("rfour131", _c131)
def _c132():
    assume(x,'real')
    return solve(arg(a)*x==0,x)
show("rfour132", _c132)
def _c133():
    assume(x,'real')
    return solve(arg(a)*x**2+x==1,x)
show("rfour133", _c133)
def _c134():
    assume(x,'real')
    return solve(x*sin(a)==0,x)
show("rfour134", _c134)
def _c135():
    assume(x,'real')
    return solve(sin(x)==0,x)
show("rfour135", _c135)
def _c136():
    assume(x,'real')
    return solve(x==a,x)
show("rfour136", _c136)
def _c137():
    assume(x,'real')
    return solve(a*x==1,x,algorithm='maxima')
show("rfour137", _c137)
def _c138():
    assume(x,'real')
    return solve(abs(x)==2,x)
show("rfour138", _c138)
def _c139():
    assume(x,'real')
    return solve(exp(x)==-1,x,algorithm='maxima')
show("rfour139", _c139)
def _c140():
    assume(x,'real')
    return solve(sin(x)**2==0,x,multiplicities=True)
show("rfour140", _c140)
def _c141():
    assume(x,'real')
    return solve(cos(x)**2==0,x,multiplicities=True)
show("rfour141", _c141)
def _c142():
    assume(x,'real')
    return solve(sin(x)==1,x,multiplicities=True)
show("rfour142", _c142)
def _c143():
    assume(x,'real')
    return solve(cos(x)==1,x,multiplicities=True)
show("rfour143", _c143)
def _c144():
    assume(x,'real')
    return solve(sin(x)==0,x,multiplicities=True)
show("rfour144", _c144)
def _c145():
    assume(x,'real')
    return solve(sin(x)**3==0,x,multiplicities=True)
show("rfour145", _c145)
def _c146():
    assume(x,'real')
    return solve(cos(x)**4==0,x,multiplicities=True)
show("rfour146", _c146)
def _c147():
    assume(x,'real')
    return solve((exp(I*x)-1)**2==0,x,multiplicities=True)
show("rfour147", _c147)
def _c148():
    assume(x,'real')
    return solve(sin(x)==1/2,x,multiplicities=True)
show("rfour148", _c148)
def _c149():
    assume(x,'real')
    return solve((sin(x)-1/2)**2==0,x,multiplicities=True)
show("rfour149", _c149)
def _c150():
    assume(x,'real')
    return solve(sin(x)**2==0,x,solution_dict=True,multiplicities=True)
show("rfour150", _c150)
def _c151():
    assume(x,'real')
    return solve(sin(x)==1/2,x)
show("rfour151", _c151)
def _c152():
    assume(x,'real')
    return solve(cos(x)==0,x)
show("rfour152", _c152)
def _c153():
    assume(x,'real')
    return solve(tan(x)==1,x)
show("rfour153", _c153)
def _c154():
    assume(x,'real')
    return solve(exp(x)==1,x)
show("rfour154", _c154)
def _c155():
    assume(x,'real')
    return solve(exp(I*x)==1,x)
show("rfour155", _c155)
def _c156():
    assume(x,'real')
    return solve(sin(x)/x==0,x)
show("rfour156", _c156)
def _c157():
    assume(x,'real')
    return solve(sin(x)/(x-pi)==0,x)
show("rfour157", _c157)
def _c158():
    assume(x,'real')
    return solve(sin(x)**2==1,x)
show("rfour158", _c158)
def _c159():
    assume(x,'real')
    return solve(cos(x)**2==1,x)
show("rfour159", _c159)
def _c160():
    assume(x,'real')
    return solve(sin(x)*cos(x)==0,x)
show("rfour160", _c160)
def _c161():
    assume(x,'real')
    return solve(sin(x)==cos(x),x)
show("rfour161", _c161)
def _c162():
    assume(x,'real')
    return solve(sin(x)==2,x)
show("rfour162", _c162)
def _c163():
    assume(x,'real')
    return solve(cos(x)==2,x)
show("rfour163", _c163)
def _c164():
    assume(x,'real')
    return solve(sin(x)==a,x)
show("rfour164", _c164)
def _c165():
    assume(x,'real')
    return solve(sin(x)==sin(a),x)
show("rfour165", _c165)
def _c166():
    assume(x,'real')
    return solve(sin(a*x)==0,x)
show("rfour166", _c166)
def _c167():
    assume(x,'real')
    return solve(sin(x**2)==0,x)
show("rfour167", _c167)
def _c168():
    assume(x,'real')
    return solve(sin(sqrt(x))==0,x)
show("rfour168", _c168)
def _c169():
    assume(x,'real')
    return solve(sin(2*x)/sin(x)==0,x)
show("rfour169", _c169)
def _c170():
    assume(x,'real')
    return solve(sin(x)/(cos(x)-1)==0,x)
show("rfour170", _c170)
def _c171():
    assume(x,'real')
    return solve(sin(x)/cos(x)==0,x)
show("rfour171", _c171)
def _c172():
    assume(x,'real')
    return solve(cos(x)*tan(x)==0,x)
show("rfour172", _c172)
def _c173():
    assume(x,'real')
    return solve(sin(x)*tan(x)==0,x)
show("rfour173", _c173)
def _c174():
    assume(x,'real')
    return solve(abs(x-1)==2,x)
show("rfour174", _c174)
def _c175():
    assume(x,'real')
    return solve(abs(x)==a,x)
show("rfour175", _c175)
def _c176():
    assume(x,'real')
    return solve(abs(x)==x,x)
show("rfour176", _c176)
def _c177():
    assume(x,'real')
    return solve(abs(x)==-x,x)
show("rfour177", _c177)
def _c178():
    assume(x,'real')
    return solve(abs(x)==x+1,x)
show("rfour178", _c178)
def _c179():
    assume(x,'real')
    return solve(abs(x-1)==x,x)
show("rfour179", _c179)
def _c180():
    assume(x,'real')
    return solve(abs(x)==0,x)
show("rfour180", _c180)
def _c181():
    assume(x,'real')
    return solve(abs(x**2-1)==1,x)
show("rfour181", _c181)
def _c182():
    assume(x,'real')
    return solve(SR('sin(x)*arg(b-a)')==0,x)
show("rfour182", _c182)
def _c183():
    assume(x,'real')
    return solve(SR('sin(x)*imag_part(b-a)')==0,x)
show("rfour183", _c183)
def _c184():
    assume(x,'real')
    return solve(SR('x*arg(b-a)')==0,x)
show("rfour184", _c184)
def _c185():
    assume(x,'real')
    return solve(SR('x*arg(b-a)')==0,x,solution_dict=True)
show("rfour185", _c185)
def _c186():
    assume(x,'real')
    return solve((abs(b-a)-(b-a))*sin(x)==0,x)
show("rfour186", _c186)
def _c187():
    assume(x,'real')
    return solve((abs(a)-a)*sin(x)==0,x)
show("rfour187", _c187)
def _c188():
    assume(x,'real')
    assume(a>0)
    return solve(x**2==a,x)
show("rfour188", _c188)
def _c189():
    assume(x,'real')
    assume(a>0)
    return solve(x**2==a,x,algorithm='maxima')
show("rfour189", _c189)
def _c190():
    assume(x,'real')
    assume(a>0)
    return solve(x==pi*a,x)
show("rfour190", _c190)
def _c191():
    assume(x,'real')
    assume(a>0)
    return solve(x**2==-a,x)
show("rfour191", _c191)
def _c192():
    assume(x,'real')
    assume(a>0)
    return solve(x**2==-a,x,algorithm='maxima')
show("rfour192", _c192)
def _c193():
    assume(x,'real')
    assume(a>0)
    return solve(x==I*a,x)
show("rfour193", _c193)
def _c194():
    assume(x,'real')
    assume(a>0)
    return solve(x==I*a,x,algorithm='maxima')
show("rfour194", _c194)
def _c195():
    assume(x,'real')
    assume(a>0)
    return solve(x**2+a**2==0,x)
show("rfour195", _c195)
def _c196():
    assume(x,'real')
    assume(a>0)
    return solve(x**2+a**2==0,x,algorithm='maxima')
show("rfour196", _c196)
def _c197():
    assume(x,'real')
    assume(a>0)
    return solve(x**2+1+a**2==0,x)
show("rfour197", _c197)
def _c198():
    assume(x,'real')
    assume(a>0)
    return solve(x==a+I,x)
show("rfour198", _c198)
def _c199():
    assume(x,'real')
    assume(a>0)
    return solve(x**2==-a,x,solution_dict=True)
show("rfour199", _c199)
def _c200():
    assume(x,'real')
    assume(a>0)
    return solve((x-1)*(x**2+a)==0,x)
show("rfour200", _c200)
def _c201():
    assume(x,'real')
    assume(a>0)
    return solve(x**2+2*a*x+2*a**2==0,x)
show("rfour201", _c201)
def _c202():
    assume(x,'real')
    assume(a>0)
    return solve(x**3==a,x)
show("rfour202", _c202)
def _c203():
    assume(x,'real')
    assume(a>0)
    return solve(x**4==a,x)
show("rfour203", _c203)
def _c204():
    assume(x,'real')
    assume(a>0)
    return solve(x**2==a**2,x)
show("rfour204", _c204)
def _c205():
    assume(x,'real')
    assume(a>0)
    return solve(x**2==a+1,x)
show("rfour205", _c205)
def _c206():
    assume(x,'real')
    assume(a>0)
    return solve(x==log(a),x)
show("rfour206", _c206)
def _c207():
    assume(x,'real')
    assume(a>0)
    return solve(a*x==pi,x)
show("rfour207", _c207)
def _c208():
    assume(x,'real')
    assume(a>0)
    return solve(x==sqrt(-a),x)
show("rfour208", _c208)
def _c209():
    assume(x,'real')
    assume(a>0)
    return solve(x==sqrt(a),x)
show("rfour209", _c209)
def _c210():
    assume(x,'real')
    assume(a>0)
    return solve(x**2==-1,x)
show("rfour210", _c210)
def _c211():
    assume(x,'real')
    assume(a>0)
    return solve(sqrt(x)==-pi*a,x)
show("rfour211", _c211)
def _c212():
    assume(x,'real')
    assume(a>0)
    return solve(sqrt(x)==-pi*a,x,algorithm='maxima')
show("rfour212", _c212)
def _c213():
    assume(x,'real')
    assume(a>0)
    return solve(sqrt(x)==a,x)
show("rfour213", _c213)
def _c214():
    assume(x,'real')
    assume(a>0)
    return solve(x==log(-a),x)
show("rfour214", _c214)
def _c215():
    assume(x,'real')
    assume(a>0)
    return solve(x**a==2,x)
show("rfour215", _c215)
def _c216():
    assume(x,'real')
    assume(a>0)
    return solve(x**a==1,x)
show("rfour216", _c216)
def _c217():
    assume(x,'real')
    assume(a>0)
    return solve(sin(a*x)==0,x)
show("rfour217", _c217)
def _c218():
    assume(x,'real')
    assume(a>0)
    return solve(sin(x)==sin(a),x)
show("rfour218", _c218)
def _c219():
    assume(x,'real')
    assume(a>0)
    return solve(abs(x)==a,x)
show("rfour219", _c219)
def _c220():
    assume(x,'real')
    assume(a>0)
    return solve(abs(x)==-a,x)
show("rfour220", _c220)
def _c221():
    assume(x,'real')
    assume(a>0)
    return solve(x==log(a)-I*pi,x)
show("rfour221", _c221)
def _c222():
    assume(x,'real')
    assume(a>0)
    return solve(SR('x*arg(a)')==1,x)
show("rfour222", _c222)
def _c223():
    assume(x,'real')
    assume(a>0)
    return solve(SR('x*imag_part(a)')==1,x)
show("rfour223", _c223)
def _c224():
    assume(x,'real')
    assume(a<0)
    return solve(x**2==a,x)
show("rfour224", _c224)
def _c225():
    assume(x,'real')
    assume(a<0)
    return solve(x==sqrt(a),x)
show("rfour225", _c225)
def _c226():
    assume(x,'real')
    assume(a<0)
    return solve(x**2==-a,x)
show("rfour226", _c226)
def _c227():
    assume(x,'real')
    assume(a<0)
    return solve(x==log(a),x)
show("rfour227", _c227)
def _c228():
    assume(x,'real')
    assume(a<0)
    return solve(x==log(a)-I*pi,x)
show("rfour228", _c228)
def _c229():
    assume(x,'real')
    assume(a,'real')
    return solve(x==a+I,x)
show("rfour229", _c229)
def _c230():
    assume(x,'real')
    assume(a,'real')
    return solve(x**2==-a**2-1,x)
show("rfour230", _c230)
def _c231():
    assume(x,'real')
    assume(a,'real')
    return solve(x**2==a**2+1,x)
show("rfour231", _c231)
def _c232():
    assume(x,'real')
    assume(a,'real')
    return solve(x==exp(a),x)
show("rfour232", _c232)
def _c233():
    assume(x,'real')
    assume(a,'real')
    return solve(x==sin(a),x)
show("rfour233", _c233)
def _c234():
    assume(x,'real')
    assume(a,'real')
    return solve(x==pi*a,x)
show("rfour234", _c234)
def _c235():
    assume(x,'real')
    assume(a,'real')
    return solve(x==a,x)
show("rfour235", _c235)
def _c236():
    assume(x,'real')
    assume(a,'real')
    return solve(SR('x*arg(a)')==1,x)
show("rfour236", _c236)
def _c237():
    assume(x,'real')
    assume(a,'real')
    return solve(SR('x*imag_part(a)')==1,x)
show("rfour237", _c237)
def _c238():
    assume(x,'real')
    assume(a,'integer')
    return solve(x==pi*a,x)
show("rfour238", _c238)
def _c239():
    assume(x,'real')
    assume(a,'integer')
    return solve(x==I+a,x)
show("rfour239", _c239)
def _c240():
    assume(x,'real')
    assume(a,'integer')
    return solve(x**2==a**2+1,x)
show("rfour240", _c240)
def _c241():
    assume(x,'real')
    assume(a,'integer')
    return solve(x**2==-a**2-1,x)
show("rfour241", _c241)
def _c242():
    assume(x>0)
    return solve(arctan(x)==0,x,algorithm='maxima')
show("rfour242", _c242)
def _c243():
    assume(x>0)
    return solve(arcsin(x)==0,x,algorithm='maxima')
show("rfour243", _c243)
def _c244():
    assume(x>0)
    return solve(sin(x)==0,x)
show("rfour244", _c244)
def _c245():
    assume(x>0)
    return solve(x**2==-1,x)
show("rfour245", _c245)
def _c246():
    assume(x>0)
    return solve(sin(x)/(x-2*pi)==0,x,solution_dict=True)
show("rfour246", _c246)
def _c247():
    assume(x>0)
    return solve(abs(x)==2,x)
show("rfour247", _c247)
def _c248():
    assume(x>0)
    return solve(x**2==4,x)
show("rfour248", _c248)
def _c249():
    assume(x>0)
    return solve(exp(x)==1,x)
show("rfour249", _c249)
def _c250():
    assume(x>0)
    assume(a>0)
    return solve(x**2==a,x)
show("rfour250", _c250)
def _c251():
    assume(x>0)
    assume(a>0)
    return solve(x**2==-a,x)
show("rfour251", _c251)
def _c252():
    assume(x>0)
    assume(a>0)
    return solve(x==-a,x)
show("rfour252", _c252)
def _c253():
    assume(x>0)
    assume(a>0)
    return solve(x==pi*a,x)
show("rfour253", _c253)
def _c254():
    assume(x>0)
    assume(a>0)
    return solve(x==I*a,x)
show("rfour254", _c254)
def _c255():
    assume(x>0)
    assume(a>0)
    return solve(x==log(-a),x)
show("rfour255", _c255)
def _c256():
    assume(x,'real')
    assume(a>0)
    assume(x>0)
    return solve(x**2==a,x)
show("rfour256", _c256)
def _c257():
    assume(x,'real')
    assume(a>0)
    assume(x>0)
    return solve(x**2==a,x,algorithm='maxima')
show("rfour257", _c257)
def _c258():
    assume(x,'real')
    assume(a>0)
    assume(x>0)
    return solve(x**2==-a,x)
show("rfour258", _c258)
def _c259():
    assume(x,'real')
    assume(a>0)
    assume(x>0)
    return solve(x==-a,x)
show("rfour259", _c259)
def _c260():
    assume(x,'real')
    assume(a>0)
    assume(x>0)
    return solve(x==pi*a,x)
show("rfour260", _c260)
def _c261():
    assume(x,'real')
    assume(a>0)
    assume(x>0)
    return solve(x==-pi*a,x)
show("rfour261", _c261)
def _c262():
    assume(x,'real')
    assume(a>0)
    assume(x>0)
    return solve(x==-pi*a,x,algorithm='maxima')
show("rfour262", _c262)
def _c263():
    assume(x,'integer')
    assume(a>0)
    return solve(x**2==a,x)
show("rfour263", _c263)
def _c264():
    assume(x,'integer')
    assume(a>0)
    return solve(x**2==4,x)
show("rfour264", _c264)
def _c265():
    assume(x,'integer')
    assume(a>0)
    return solve(x**2==2,x)
show("rfour265", _c265)
def _c266():
    assume(x,'integer')
    assume(a>0)
    return solve(x==pi*a,x)
show("rfour266", _c266)
def _c267():
    assume(x!=0)
    return solve(sin(x)==0,x)
show("rfour267", _c267)
def _c268():
    assume(x!=0)
    return solve(exp(x)==1,x)
show("rfour268", _c268)
def _c269():
    assume(x!=0)
    return solve(x**2==x,x)
show("rfour269", _c269)
def _c270():
    assume(x!=0)
    return solve(x==a,x)
show("rfour270", _c270)
def _c271():
    assume(x!=0)
    return solve(x**2==a,x)
show("rfour271", _c271)
def _c272():
    assume(x!=0)
    return solve(x==0,x,algorithm='maxima')
show("rfour272", _c272)
def _c273():
    assume(x!=2*pi)
    return solve(sin(x)==0,x,solution_dict=True)
show("rfour273", _c273)
def _c274():
    assume(x,'real')
    assume(x>0)
    return solve(sin(x)==0,x)
show("rfour274", _c274)
def _c275():
    assume(x,'real')
    assume(x>0)
    return solve(sin(x)/(x-2*pi)==0,x,solution_dict=True)
show("rfour275", _c275)
def _c276():
    assume(x,'real')
    assume(x>0)
    return solve(abs(x-1)==1,x)
show("rfour276", _c276)
def _c277():
    assume(x,'real')
    assume(x>0)
    return solve(x**2==1,x)
show("rfour277", _c277)
def _c278():
    assume(x,'real')
    assume(x!=0)
    return solve(sin(x)==0,x)
show("rfour278", _c278)
def _c279():
    assume(x,'real')
    assume(x!=0)
    return solve(sin(x)/(x-2*pi)==0,x,solution_dict=True)
show("rfour279", _c279)
def _c280():
    assume(x,'real')
    assume(x!=0)
    return solve(abs(x-1)==1,x)
show("rfour280", _c280)
def _c281():
    assume(x,'real')
    assume(x!=0)
    return solve(x**2==1,x)
show("rfour281", _c281)
def _c282():
    assume(x,'real')
    assume(x!=pi)
    return solve(sin(x)==0,x)
show("rfour282", _c282)
def _c283():
    assume(x,'real')
    assume(x!=pi)
    return solve(sin(x)/(x-2*pi)==0,x,solution_dict=True)
show("rfour283", _c283)
def _c284():
    assume(x,'positive')
    return solve(abs(x)==2,x)
show("rfour284", _c284)
def _c285():
    assume(x,'positive')
    return solve(x**2==4,x)
show("rfour285", _c285)
def _c286():
    assume(x,'positive')
    return solve(x**2==-1,x)
show("rfour286", _c286)
def _c287():
    assume(x,'positive')
    return solve(sin(x)==0,x)
show("rfour287", _c287)
def _c288():
    assume(x,'positive')
    return solve(exp(x)==1,x)
show("rfour288", _c288)
def _c289():
    assume(x,'positive')
    return solve(abs(x-1)==2,x)
show("rfour289", _c289)
def _c290():
    assume(x,'positive')
    return solve(abs(x)==1/2,x)
show("rfour290", _c290)
def _c291():
    assume(x,'positive')
    return solve(abs(x)==sqrt(2),x)
show("rfour291", _c291)
def _c292():
    assume(x,'integer')
    return solve(abs(x)==2,x)
show("rfour292", _c292)
def _c293():
    assume(x,'integer')
    return solve(x**2==4,x)
show("rfour293", _c293)
def _c294():
    assume(x,'integer')
    return solve(x**2==-1,x)
show("rfour294", _c294)
def _c295():
    assume(x,'integer')
    return solve(sin(x)==0,x)
show("rfour295", _c295)
def _c296():
    assume(x,'integer')
    return solve(exp(x)==1,x)
show("rfour296", _c296)
def _c297():
    assume(x,'integer')
    return solve(abs(x-1)==2,x)
show("rfour297", _c297)
def _c298():
    assume(x,'integer')
    return solve(abs(x)==1/2,x)
show("rfour298", _c298)
def _c299():
    assume(x,'integer')
    return solve(abs(x)==sqrt(2),x)
show("rfour299", _c299)
def _c300():
    assume(x!=2)
    return solve(x**2==4,x)
show("rfour300", _c300)
def _c301():
    assume(x!=2)
    return solve(abs(x)==2,x)
show("rfour301", _c301)
def _c302():
    assume(x!=a)
    return solve(x==a,x)
show("rfour302", _c302)
def _c303():
    assume(x!=a)
    return solve(x**2==a**2,x)
show("rfour303", _c303)
def _c304():
    assume(x!=a)
    return solve(x==1,x)
show("rfour304", _c304)
def _c305():
    assume(x>a)
    return solve(x==a,x)
show("rfour305", _c305)
def _c306():
    assume(x>a)
    return solve(x**2==a**2,x)
show("rfour306", _c306)
def _c307():
    assume(x>a)
    return solve(x==1,x)
show("rfour307", _c307)
def _c308():
    assume(x,'positive')
    assume(a>0)
    return solve(x==I*a,x)
show("rfour308", _c308)
def _c309():
    assume(x,'positive')
    assume(a>0)
    return solve(x**2==-a,x)
show("rfour309", _c309)
def _c310():
    assume(x,'positive')
    assume(a>0)
    return solve(x==log(-a),x)
show("rfour310", _c310)
def _c311():
    assume(a>0)
    return solve(SR('x*arg(a)')==0,x)
show("rfour311", _c311)
def _c312():
    assume(a>0)
    return solve(SR('x*imag_part(a)')==0,x)
show("rfour312", _c312)
def _c313():
    assume(a,'real')
    return solve(SR('x*arg(a)')==0,x)
show("rfour313", _c313)
def _c314():
    assume(a,'real')
    return solve(SR('x*imag_part(a)')==0,x)
show("rfour314", _c314)
def _c315():
    assume(a<0)
    return solve(SR('x*arg(a)')==0,x)
show("rfour315", _c315)
def _c316():
    assume(a<0)
    return solve(SR('x*imag_part(a)')==0,x)
show("rfour316", _c316)
def _c317():
    assume(a>0)
    return solve(SR('x*arg(a)')==1,x)
show("rfour317", _c317)
def _c318():
    assume(a>0)
    return solve(SR('x*imag_part(a)')==1,x)
show("rfour318", _c318)
def _c319():
    assume(a,'real')
    return solve(SR('x*arg(a)')==1,x)
show("rfour319", _c319)
def _c320():
    assume(a,'real')
    return solve(SR('x*imag_part(a)')==1,x)
show("rfour320", _c320)
def _c321():
    assume(a>0)
    return solve(x**a==2,x)
show("rfour321", _c321)
def _c322():
    assume(a>0)
    return solve(x**a==1,x)
show("rfour322", _c322)
def _c323():
    assume(x!=pi/2)
    return solve(cos(x)==0,x,solution_dict=True)
show("rfour323", _c323)
def _c324():
    assume(x!=pi/2)
    return solve(sin(x)==1,x)
show("rfour324", _c324)
def _c325():
    assume(x,'real')
    assume(SR('imag_part(a)')>0)
    return solve(x==a,x)
show("rfour325", _c325)
def _c326():
    assume(x,'real')
    assume(a**2<0)
    return solve(x==a,x)
show("rfour326", _c326)
def _c327():
    assume(x,'real')
    return solve(SR('real_part(b-a)')*x==SR('imag_part(b)-imag_part(a)'),x)
show("rfive327", _c327)
def _c328():
    assume(x,'real')
    assume(a,'real')
    return solve(sin(x)*(SR('imag_part(b)')-SR('imag_part(a)'))==0,x)
show("rfive328", _c328)
def _c329():
    assume(x,'real')
    assume(a,'real')
    return solve(sin(x)*(b-SR('conjugate(b)'))==0,x)
show("rfive329", _c329)
def _c330():
    return solve(1/(x-1)==a/(x-1),x)
show("rsix330", _c330)
def _c331():
    return solve(a/x==0,x)
show("rsix331", _c331)
def _c332():
    return solve(1/(x-1)==a/(x-1),x,algorithm='maxima')
show("rsix332", _c332)
def _c333():
    return solve(1/(x-1)==a/(x-1),x,solution_dict=True)
show("rsix333", _c333)
def _c334():
    assume(x>0)
    return solve(1/(x-1)==a/(x-1),x)
show("rsix334", _c334)
def _c335():
    return solve(a/x==0,x,algorithm='maxima')
show("rsix335", _c335)
def _c336():
    return solve(a*sin(x)==b,x,algorithm='maxima')
show("rsix336", _c336)
def _c337():
    return solve((sqrt(a**2)-a)*sin(x)==b,x,algorithm='maxima')
show("rseven337", _c337)
def _c338():
    return solve((abs(a+1)-a-1)*sin(x)==b,x,algorithm='maxima')
show("rseven338", _c338)
def _c339():
    return solve((abs(a+1)-a-1)*sin(x)**2+sin(x)==1,x,algorithm='maxima')
show("rseven339", _c339)
def _c340():
    return solve(a*arcsin(x)==b,x,algorithm='maxima')
show("rseven340", _c340)
def _c341():
    assume(a>0)
    assume(x,'real')
    return solve(SR('arg(a)')*sin(x)==b,x,algorithm='maxima')
show("rseven341", _c341)
# floor and ceil of a real argument are real (backlog #18018): with a assumed real, the root
# needs no realness condition, as in Sage 10.10
def _c342():
    assume(x,'real')
    assume(a,'real')
    return solve(x==floor(a),x)
show("floorceil342", _c342)
def _c343():
    assume(x,'real')
    assume(a,'real')
    return solve(x==ceil(a)+1,x)
show("floorceil343", _c343)
def _c344():
    assume(x,'real')
    assume(a,'real')
    return solve(2*x==floor(a),x)
show("floorceil344", _c344)
def _c345():
    assume(x,'real')
    assume(a,'real')
    return solve(x==floor(a)+ceil(a),x,solution_dict=True)
show("floorceil345", _c345)
