# Output cost for 100,001 requested times, n = 3, from a Nordsieck history of degree q = 5.
# Step layout like the course system's under LSODA: 326 short steps over [0, 6.84] (about 2
# output points each), then 12 long steps over [6.84, 1000] (about 8,300 points each).
import time, bisect
import numpy as np

n, q = 3, 5
T = np.linspace(0, 1000, 100001)
Tl = T.tolist()
ends = list(np.linspace(0, 6.84, 327)[1:]) + list(np.linspace(6.84, 1000.0, 13)[1:])
ends[-1] = 1000.0
rng = np.random.default_rng(0)
Z = [[[float(v) for v in rng.standard_normal(n)] for _ in range(q + 1)] for _ in ends]   # per step: z[j][i]
Za = [np.array(z) for z in Z]                                                              # (q+1, n) arrays
starts = [0.0] + ends[:-1]


def clock():
    return time.perf_counter(), time.process_time()


def report(name, w0c0, m):
    w, c = clock()
    print("%-58s wall %.3f s  cpu %.3f s  %.2f us/point (wall)" % (name, w - w0c0[0], c - w0c0[1], (w - w0c0[0]) / m * 1e6))


# A. per point, pure Python, rows appended, np.array at the end
s0 = clock()
rows = [Z[0][0][:]]
k = 0
for i in range(1, len(Tl)):
    while Tl[i] > ends[k]:
        k += 1
    z, h, tn = Z[k], ends[k] - starts[k], ends[k]
    s = (Tl[i] - tn) / h
    r = z[q][:]
    for j in range(q - 1, -1, -1):
        zj = z[j]
        r = [r[c] * s + zj[c] for c in range(n)]
    rows.append(r)
out = np.array(rows)
report("A per point, Python lists, then np.array", s0, len(Tl))

# B. per step, vectorized 2-D Horner on the step's batch, into a preallocated array
s0 = clock()
out = np.empty((len(Tl), n))
out[0] = Za[0][0]
i0 = 1
for k in range(len(ends)):
    i1 = bisect.bisect_right(Tl, ends[k], i0)
    if i1 > i0:
        s = (T[i0:i1] - ends[k]) / (ends[k] - starts[k])
        z = Za[k]
        y = np.multiply.outer(s, z[q]) + z[q - 1]
        for j in range(q - 2, -1, -1):
            y *= s[:, None]
            y += z[j]
        out[i0:i1] = y
    i0 = i1
report("B per step batch, 2-D Horner, preallocated (m,n)", s0, len(Tl))

# C. per step, per component 1-D Horner, into a preallocated (n, m) array, transposed copy at the end
s0 = clock()
outT = np.empty((n, len(Tl)))
outT[:, 0] = Za[0][0]
i0 = 1
for k in range(len(ends)):
    i1 = bisect.bisect_right(Tl, ends[k], i0)
    m = i1 - i0
    if m > 8:
        s = (T[i0:i1] - ends[k]) / (ends[k] - starts[k])
        z = Z[k]
        for c in range(n):
            y = s * z[q][c] + z[q - 1][c]
            for j in range(q - 2, -1, -1):
                y *= s
                y += z[j][c]
            outT[c, i0:i1] = y
    elif m:
        h, tn, z = ends[k] - starts[k], ends[k], Z[k]
        for i in range(i0, i1):
            s = (Tl[i] - tn) / h
            for c in range(n):
                v = z[q][c]
                for j in range(q - 1, -1, -1):
                    v = v * s + z[j][c]
                outT[c, i] = v
    i0 = i1
out = np.ascontiguousarray(outT.T)
report("C per step: 1-D Horner per comp (batch>8) else scalar; (n,m)", s0, len(Tl))

# D. like C but short batches go to a Python list of rows and are written once at the end
s0 = clock()
outT = np.empty((n, len(Tl)))
outT[:, 0] = Za[0][0]
short_idx, short_rows = [], []
i0 = 1
for k in range(len(ends)):
    i1 = bisect.bisect_right(Tl, ends[k], i0)
    m = i1 - i0
    if m > 8:
        s = (T[i0:i1] - ends[k]) / (ends[k] - starts[k])
        z = Z[k]
        for c in range(n):
            y = s * z[q][c] + z[q - 1][c]
            for j in range(q - 2, -1, -1):
                y *= s
                y += z[j][c]
            outT[c, i0:i1] = y
    elif m:
        h, tn, z = ends[k] - starts[k], ends[k], Z[k]
        for i in range(i0, i1):
            s = (Tl[i] - tn) / h
            r = z[q][:]
            for j in range(q - 1, -1, -1):
                zj = z[j]
                r = [r[c] * s + zj[c] for c in range(n)]
            short_idx.append(i)
            short_rows.append(r)
    i0 = i1
if short_idx:
    outT[:, short_idx] = np.array(short_rows).T
out = np.ascontiguousarray(outT.T)
report("D as C, short batches buffered and scattered once", s0, len(Tl))

# E. only the bookkeeping: bisect per step, no evaluation
s0 = clock()
i0 = 1
for k in range(len(ends)):
    i0 = bisect.bisect_right(Tl, ends[k], i0)
report("E bisect only", s0, len(Tl))

# F. fixed costs: np.empty((100001,3)) + ascontiguousarray of its transpose
s0 = clock()
a = np.empty((n, len(Tl))); b = np.ascontiguousarray(a.T)
report("F allocation + transpose copy only", s0, len(Tl))
