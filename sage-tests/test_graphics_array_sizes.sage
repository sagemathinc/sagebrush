g = point((0,0))
def check(label,f):
    try:
        print(label,f())
    except Exception as e:
        print(label,type(e).__name__,str(e))
for n in (1,2,3,5,6):
    for kw in ({'nrows':1},{'nrows':2},{'nrows':4},{'ncols':1},{'ncols':2},{'ncols':3},{'nrows':2,'ncols':2},{'nrows':1,'ncols':4},{'nrows':3,'ncols':3}):
        check((n,sorted(kw.items())),lambda:graphics_array([g]*n,**kw))
T=[[g,g,g],[g,g,g]]
for kw in ({},{'nrows':1},{'nrows':3},{'ncols':2},{'ncols':4},{'nrows':2,'ncols':4},{'nrows':1,'ncols':2}):
    check(('table',sorted(kw.items())),lambda:graphics_array(T,**kw))
    check(('ragged',sorted(kw.items())),lambda:graphics_array([[g,g],[g]],**kw))
check('empty',lambda:graphics_array([]))
check('empty table',lambda:graphics_array([[]]))
check('empty sized',lambda:graphics_array([],nrows=2,ncols=2))
check('negative',lambda:graphics_array([g],nrows=-1))
check('positional',lambda:graphics_array([g,g,g],2,2))
check('mixed',lambda:graphics_array([[g,g],g]))
check('tuple',lambda:graphics_array((g,g)))
check('tuples',lambda:graphics_array(((g,g),(g,g))))
check('number',lambda:graphics_array([g,3]))
A=graphics_array([g]*3,nrows=2)
print(len(A), A.nrows(), A.ncols())
