# Sage 10.10: i is a session binding, including after a loop or var().
print(i, i is I, i in QQ, i^2)
print([i^2 for i in range(4)], i is I)
def square(i):
    return i*i
print(square(5), i is I)
for i in range(6):
    pass
print(i, I)
print(reset('i'), i is I)
i = CC(i)
print(i == CC.0, i is I)
print(5/3 + 2/3*i)
restore('i')
print(i is I)
var('i')
print(i, i^2, i is I)
reset('i')
print(i is I)

# A named reset uses the original value even when I is shadowed.
i, I, extra = (3, 4, 5)
reset('i')
print(i, I, extra)
restore('i,I')
print(i is I, extra)
del i
reset('i')
print(i is I)
del Graph
restore('Graph')
print(Graph(3).order())
i = 'shadow'
restore(['i', 'extra'])
print(i is I, 'extra' in globals())
i, extra = (9, 10)
restore()
print(i is I, extra)
for i in range(3):
    pass
_private = 'kept'
reset()
print(i is I, 'extra' in globals(), _private)
