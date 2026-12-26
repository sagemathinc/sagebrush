# rationals of more than 2^20 bits beside RR, RealField(100) and RDF (expected output: Sage 10.10)
def t(n, f):
    print(n, f(), parent(f()))
big=(2^(2^21)+1)/3; tiny=1/2^(2^21)
for n,x in (('RR',RR(2)),('R100',RealField(100)(2)),('RDF',RDF(2))):
    for o,f in (('*',lambda a,b:a*b),('+',lambda a,b:a+b),('/',lambda a,b:a/b),('^',lambda a,b:a^b)):
        t(n+o+'big',lambda:f(x,big)); t('big'+o+n,lambda:f(big,x)); t(n+o+'tiny',lambda:f(x,tiny))
t('RR()',lambda:RR(big)); t('R100()',lambda:RealField(100)(tiny)); t('RDF()',lambda:RDF(tiny))
