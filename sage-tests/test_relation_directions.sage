# rewritten from public sources: Sage 10.10 printed answers, ordered field axioms
import sys
sys.tracebacklimit = 0
x, y = var('x y')
for s in ['(x<3)*y', '(x<3)*(-2)', '(x<3)*0', '(x<3)/y', '(x<3)^2',
          '(x<3)^3', '(x<3)^0', '(x<3)^(-1)', '1/(x<3)', '(x<3)-(y<2)',
          '(x==3)-(y<2)', '(x<3)*(y<2)', '(x<3)*(y==-2)', '(x<3)*(y==x)',
          '(x==2)/(y<2)', '(x<3)*I', '-(x<3)', '(x!=2)*0', '(x!=2)*y',
          '(x!=2)^2', '(x!=2)+(y!=1)', '(x!=2)/y', '(x!=2)^0', '0*(x>=2)',
          'y*(x>1)', '(x>=4)/(y==x)', '(x<3)/(y<=4)', '(x<=3)/(y==-3)',
          '(y==-2)*(x>=1)', '(x>=3)*(-pi)', '2-(x<=5)', '(x<3)+oo',
          '(x<3)+I', '(x<3)/I', '(x<3)*(y==0)', '(x<=3)^1', '(x>2)-(y<1)',
          '(RIF(-1,2)<SR(5))^2', '(SR(0)<RIF(1,2))^2', '(RIF(1,2)<x)^2',
          '(RIF(1,2)<SR(4))^(-2)', '(RIF(1,2)<SR(4))^(1/2)',
          '(x<1)+RR(2)^60', '(x<3)*oo', '(x!=4)-(y!=5)', '(x>=3)*(-1/2)',
          '(RIF(2,3)<SR(4))*(-2)', '(RIF(2,3)<SR(4))*y', '(RIF(2,3)<SR(4))/y',
          '(RIF(2,3)<SR(4))*0', '(x<3)/(y==x)', '(x<3)*(SR(-2)==y)']:
    try:
        print(s, '|', sage_eval(s, locals={'x':x,'y':y}))
    except Exception as e:
        print(s, '|', type(e).__name__, str(e))
try:
    close = RIF(1, 1+2^-52) < SR(1+2^-52+2^-100)
    print('close endpoints |', bool(close), bool(close^2))
except Exception as e:
    print('close endpoints |', type(e).__name__)
