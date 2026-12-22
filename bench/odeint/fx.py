"""Black-box probes for design/odeint-lsoda.md (oracle: SciPy 1.18.1; run with python -I).

Clean room: these scripts only call SciPy's public API and observe outputs, full_output info, warnings and call
counts. Scripts that also run under Sagebrush (node dist/src/cli.js SCRIPT) are marked [both].

  fx.py               the pinned fixtures F1-F10 (section 3.0), keyed C28, C10, ROB, VDP1000, VDP1, LZ15, LZ1000,
                      DECAY, DECAY100
  o_rows.py           section 6.1 counts            o_variants.py   F4 literal/grid sensitivity, dense F5
  o_fallback.py       section 5 (VODE, solve_ivp)   o_fallback_r.py F3 r=23,24,25 BDF-only counts
  o_vode_vdp.py       VODE BDF on F5 (about 50 s)   o_values.py     section 3.1 references and errors
  o_conv.py           analytic convergence, attractor statistics (3.1)
  o_switch.py         F11-F13 switching (3.3)       r3_counts.py    count reconciliation (6.1, 5)
  r3_refs.py          stored-point coverage, F3/F18 ceilings (3.1, 8.2)
  o_edge.py, o_edge2.py, o_edge3.py, o_tcrit2.py    time controls and failures (3.5, 3.6)
  dde.py [both]       F16      solve_overhead.py [both]  F17      f18.py [both]  F18 (-ref: tight reference)
  f18_bdf.py          BDF-only black boxes on F18   repro.py [both]  the F3 loop
  sb_rows.py [both]   section 6.2 rows (needs OUT=dir with o_values.py's ref_*.npy)
  out_bench.py [both] output designs (4.9)          lu_bench.py [both]  factor-and-solve paths (4.6)
  lorenz_w.py [both]  the 132 us reconciliation (6.2)   s10_types.py [both]  section 10's type semantics
"""
import numpy as np


def course(X, t, s, r, b):          # the course system (#4276): NOT chaotic Lorenz
    x, y, z = X
    return [s * (y - x), x * (r - y) - x * z, x * y - b * z]


def lorenz(X, t, s, r, b):          # standard chaotic Lorenz
    x, y, z = X
    return [s * (y - x), x * (r - z) - y, x * y - b * z]


def robertson(Y, t):
    a, b, c = Y
    return [-0.04 * a + 1e4 * b * c, 0.04 * a - 1e4 * b * c - 3e7 * b * b, 3e7 * b * b]


def vdp(Y, t, mu):
    return [Y[1], mu * ((1 - Y[0] ** 2) * Y[1]) - Y[0]]


def decay(Y, t):
    return [-Y[0]]


def decay100(Y, t):
    return [-Y[0]] + [0.0] * 99


ROB_T = np.concatenate([[0.0], np.logspace(-6, 5, 200)])

FIX = {
    "C28": (course, [1.0, 1.0, 1.0], np.linspace(0, 1000, 100001), (10.0, 28.0, 8 / 3)),
    "C10": (course, [1.0, 1.0, 1.0], np.linspace(0, 1000, 100001), (10.0, 10.0, 8 / 3)),
    "ROB": (robertson, [1.0, 0.0, 0.0], ROB_T, ()),
    "VDP1000": (vdp, [2.0, 0.0], np.linspace(0, 3000, 3001), (1000.0,)),
    "VDP1": (vdp, [2.0, 0.0], np.linspace(0, 20, 2001), (1.0,)),
    "LZ15": (lorenz, [1.0, 1.0, 1.0], np.linspace(0, 15, 1501), (10.0, 28.0, 8 / 3)),
    "LZ1000": (lorenz, [1.0, 1.0, 1.0], np.linspace(0, 1000, 100001), (10.0, 28.0, 8 / 3)),
    "DECAY": (decay, [1.0], np.linspace(0, 10, 101), ()),
    "DECAY100": (decay100, [1.0] + [0.0] * 99, np.linspace(0, 10, 101), ()),
}


def counted(f):
    c = [0]

    def g(*a):
        c[0] += 1
        return f(*a)
    return g, c
