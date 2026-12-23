# Slice assignment and deletion of lists: 300,000 items at once, and every small slice.
N = 300000
R = list(range(N))


class L(list):
    pass


def show(*xs):
    print(*xs)


a = []; a[:] = range(N); show(len(a), a[-1], sum(a))
a = [1, 2, 3]; a[1:2] = R; show(len(a), a[:3], a[-2:], sum(a))
a = list(range(10)); a[5:5] = R; show(len(a), a[4:7], a[-6:])
a = R[:]; a[2:2] = a; show(len(a), a[:5], a[N:N+4], a[-1])
a = R[:]; a[:] = a; show(a == R)
a = R[:]; a[1:3] = (x for x in range(N)); show(len(a), a[:4], a[-1])
a = R[:]; a[N:] = R; show(a == R + R)
a = R[:]; a[5:N-5] = [7]; show(a)
a = L(); a[:] = R; show(type(a).__name__, a == R)
a = R[:]; del a[::2]; show(a == list(range(1, N, 2)))
a = R[:]; del a[::-3]; show(len(a), a[:4], a[-4:])
a = R[:]; del a[7:N-7:5]; show(len(a), a[:12], a[-9:], sum(a))
a = R[:]; it = iter(a); next(it); a[:] = R; show(next(it))

ends = [None, -9, -7, -6, -3, -1, 0, 1, 2, 5, 6, 7, 9]
total = []
for i in ends:
    for j in ends:
        for k in (None, 1, 2, 3, 7, -1, -2, -3, -7):
            a = list("abcdef"); del a[i:j:k]
            total.append("".join(a))
            if k in (None, 1):
                a = list("abcdef"); a[i:j:k] = "XY"
                total.append("".join(a))
show(" ".join(total))
