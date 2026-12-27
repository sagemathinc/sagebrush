import sys
sys.tracebacklimit = 0
import numpy as np
def check(make, **kw):
    try:
        g = matrix_plot(make(), **kw)
        print(len(g),g[0],sorted(g.get_minmax_data().items()))
        print(sorted(g[0].get_minmax_data().items()))
    except Exception as e:
        print(type(e).__name__,str(e))
for field in [ZZ, QQ, RR, RDF, CC, GF(5)]:
    check(lambda:matrix(field,[[1,2],[3,4]]))
check(lambda:matrix(CC,[[I]]))
check(lambda:matrix(ZZ,2,3,{(1,2):1},sparse=True))
check(lambda:np.array([[1.,2.,3.],[4.,5.,6.]]),xrange=(-1,1),yrange=(2,5))
check(lambda:[[float('inf'),float('nan')]])
check(lambda:[1,2])
check(lambda:[[1],[2,3]])
check(lambda:[[]])
check(lambda:[[1]],subdivisions=True)
for opts in [{},dict(flip_y=False,cmap=['red','blue'],colorbar=True,colorbar_orientation='horizontal',norm='value',vmin=0,vmax=1),dict(subdivisions=True,subdivision_boundaries=[[1],[1]],subdivision_style={'color':'red'})]:
    try:
        g = matrix_plot([[1,2],[3,4]],**opts)
        print(sorted(g._extra_kwds.items()))
        for key,value in sorted(g[0].options().items()):
            print(key,sorted(value.items()) if isinstance(value,dict) else value)
    except Exception as e:
        print(type(e).__name__,str(e))
