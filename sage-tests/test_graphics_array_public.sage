import sys
sys.tracebacklimit = 0
a, b = point((1,1)), line([(0,1),(1,2)])
for data in [[],[[]],[a,b],((a,b),(b,a)),[[a],[b,a]],[None]]:
    try:
        g = graphics_array(data)
        print(g,len(g),g.nrows(),g.ncols())
    except Exception as e:
        print(type(e).__name__, str(e))
try:
    g = graphics_array([a,b,a], ncols=2)
    print(g,len(g[-1]),g[1] is b,g[2] is a)
    g[0] = b
    print(g[0] is b,len(g[:2]))
    print(g[4])
except Exception as e:
    print(type(e).__name__, str(e))
try:
    g.append(a)
except Exception as e:
    print(type(e).__name__, str(e))
