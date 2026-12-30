# A point of variety() converts its keys to its own ring, for writes and removals too.
R.<x,y> = QQ[]
for F in (AA, QQbar):
    J = ideal(x^2 - 2, y - x)
    p = J.variety(F)[0]; p[x] = 5; print(len(p), p[x], x in p)
    p = J.variety(F)[0]; p.update({x: 9}); print(len(p), p[x])
    p = J.variety(F)[0]; del p[x]; print(len(p), x in p)
    p = J.variety(F)[0]; print(p.pop(x), len(p), p.pop(x, None))
    p = J.variety(F)[0]; print(p.setdefault(x, 9), len(p))
q = ideal(x^2 - 1/4, y - x).variety()[0]; g = AA['x,y'].gen(0)
print(q[g], g in q, q['y'], len(q))
# After a deletion or clear() the point still knows its ring.
p = ideal(x - 1, y - 2).variety(AA)[0]; g = AA['x,y'].gen(0)
del p[x]; p['x'] = 4; print(p.get(g), p.get('x'), len(p))
p.clear(); p[x] = 8; print(p.get(g), p[x], len(p))
