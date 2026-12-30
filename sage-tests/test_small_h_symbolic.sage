import sys
sys.tracebacklimit = 0

def show(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__, str(e))

try:
    from sage.misc.html import MathJax,MathJaxExpr
    for v in [1,-4/3,RR(2),RDF(1),RealField(100)(5/2),CC(1,2),ComplexField(100)(1,2)]:
        z=SR(v).pyobject()
        print(z,parent(z))
    y=var('y')
    print((x==2)+1,(x<3)*2,(x==2)**2, (x<3)+(y<=2))
    show(lambda:(x<1)+(y>2))
    print(solve(sin(x)==2,sin(x))[0])
    m=MathJax()
    print(m(ZZ),m('a b'),m.eval((x,1),mode='inline',combine_all=True))
    print(m.eval(x,mode='plain'),m.eval(x,mode='display_left'))
    print('before'+m(x)+MathJaxExpr('after'))
    latex.blackboard_bold(True)
    print(m(ZZ))
    latex.blackboard_bold(False)
    show(lambda:m.eval(x,mode='bad'))
except Exception as e:
    print(type(e).__name__, str(e))
