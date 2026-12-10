# A real infinity hashes as the equal float does, so a cache keyed by one finds the other (audit B1390 item 3)
for p in [24, 53, 100]:
    for v in [float('inf'), float('-inf')]:
        x = RealField(p)(v); y = float(x)
        print(p, v, x == y, hash(x) == hash(y))
@cached_function
def f(t): return 'miss'
x = RealField(24)(float('inf')).nextabove()
f.set_cache('seed', x)
print(f(float(x)), f(float('inf')))
