# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0
x, y = var('x y')
for s in ['(x<3)/0', '(x<3)-(y==2)', '(x<3)*(y==2)', '(x==2)^0',
          '(x==1)^oo', '(x<oo)^0', '(x==2)+(y!=2)', '(x<3)+(y>2)',
          '(x<=7)+(y<3)', '(x>=-3)+(y>=2)', '(x!=2)*(-5)', '(x!=2)/3',
          '(x<2)/(y==0)', '(x>4)*(y==3)', '(y==3)*(x>4)', '(x>=1)/pi',
          '(x<=2)/sqrt(2)', '(x!=5)-y', '(x==oo)^0', '(x==oo)^0.0',
          '(x==5)^(-oo)', '(x==4)^RDF(0)', '(x==3)^0.0', '(x==1)^(-1)',
          '(RIF(2,3)<SR(5))^2', '(SR(4)>RIF(1,2))^3', '(RIF(1,2)<=SR(3))^4',
          '(SR(2)<RIF(3,4))^1', '(RIF(3,4)>=SR(2))^2',
          '(x!=3)^3', '(x!=2)^1', '(x!=2)/0', '(RIF(2,3)<SR(4))^SR(2)',
          '(RIF(2,3)==x)^2', '(RIF(2,3)<SR(4))*2', '(RIF(2,3)<SR(4))/0',
          '(RIF(2,3)<SR(4))+1', '(SR(5)>RIF(1,2))/2', '(x<3)+sin(y)',
          '(x<2)/RDF(0)', '(x<2)/(SR(0)==y)', '(x==oo)^RDF(0)',
          '(x!=3)*I', '(x!=3)/I', '(x!=3)+I', '(x!=2)*(1+I)', '(x!=2)/SR(CC(0))']:
    try:
        print(s, sage_eval(s, locals={'x':x, 'y':y}))
    except Exception as e:
        print(s, type(e).__name__)
