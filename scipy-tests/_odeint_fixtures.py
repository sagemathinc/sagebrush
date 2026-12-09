"""Frozen synthetic fixtures for design/odeint-lsoda.md, sections 3 and 8.

These public numerical programs contain no course inputs. Literal arithmetic,
state order, grids and argument types are part of the fixture identity.
"""
import math
import json
import os
import numpy as np

F19_MATRIX = None


def course(Y, t, s, r, b):
    x, y, z = Y
    return [s*(y - x), x*(r - y) - x*z, x*y - b*z]


def lorenz(Y, t, s, r, b):
    x, y, z = Y
    return [s*(y - x), x*(r - z) - y, x*y - b*z]


def robertson(Y, t):
    a, b, c = Y
    return [-0.04*a + 1e4*b*c, 0.04*a - 1e4*b*c - 3e7*b*b, 3e7*b*b]


def vdp(Y, t, mu):
    return [Y[1], mu*((1 - Y[0]**2)*Y[1]) - Y[0]]


def decay(Y, t):
    return [-Y[0]]


def decay100(Y, t):
    return [-Y[0]] + [0.0]*99


def stiff_on(Y, t):
    return [-(10.**t)*(Y[0] - math.cos(t)) - math.sin(t)]


def stiff_off(Y, t):
    return [-(10.**(6 - t))*(Y[0] - math.cos(t)) - math.sin(t)]


def stiff_bump(Y, t):
    return [-(1 + 1e6*math.exp(-((t - 3)/0.5)**8))*(Y[0] - math.cos(t)) - math.sin(t)]


def prothero(Y, t):
    return [-1e4*(Y[0] - math.cos(t)) - math.sin(t)]


def oscillator(Y, t):
    return [Y[1], -Y[0]]


_S, _B = 10.0, 8/3


def tight_lorenz(Y, t, r):
    z, x, y = Y
    return [x*y - _B*z, _S*(y - x), r*x - y - z*x]


def matrix19():
    global F19_MATRIX
    if F19_MATRIX is not None:
        return F19_MATRIX
    with open(os.path.join(os.path.dirname(__file__), 'data', 'odeint-f19.json')) as f:
        record = json.load(f)
    F19_MATRIX = [[float.fromhex(v) for v in row] for row in record['matrix_hex']]
    return F19_MATRIX


def coupled(Y, t):
    c = math.cos(t)
    A = matrix19()
    out = []
    for i in range(12):
        acc = 0.0
        for k in range(12):
            acc = acc + A[i][k]*(Y[k] - c)
        out.append(acc)
    return out


def fixture(name):
    """Return RHS, initial state, output times, args, options and G2 mode."""
    if name in ('F1', 'F2') or name.startswith('F3r'):
        r = 28.0 if name == 'F1' else 10.0 if name == 'F2' else int(name[3:])
        return course, [1., 1., 1.], np.linspace(0, 1000, 100001), (10.0, r, 8/3), {}, 'tolerant'
    if name == 'F4':
        return robertson, [1., 0., 0.], np.concatenate([[0.], np.logspace(-6, 5, 200)]), (), {}, 'tolerant'
    if name in ('F5', 'F5dense', 'F6'):
        tight = name != 'F6'
        return vdp, [2., 0.], np.linspace(0, 3000 if tight else 20, 300001 if name == 'F5dense' else 3001 if tight else 2001), (1000.0 if tight else 1.0,), {}, 'tolerant' if tight else 'exact'
    if name in ('F7', 'F8'):
        return lorenz, [1., 1., 1.], np.linspace(0, 15 if name == 'F7' else 1000, 1501 if name == 'F7' else 100001), (10., 28., 8/3), {}, 'exact'
    if name in ('F9', 'F10'):
        return (decay if name == 'F9' else decay100), ([1.] if name == 'F9' else [1.] + [0.]*99), np.linspace(0, 10, 101), (), {}, 'exact'
    # F11-F14: CR sin/cos versus glibc's last-bit RHS differences. The
    # core is exact under CPython; Sagebrush uses the owner-approved
    # terminal-count bands and unchanged value ceilings.
    if name in ('F11', 'F12', 'F13'):
        return {'F11':stiff_on,'F12':stiff_off,'F13':stiff_bump}[name], [1.], np.linspace(0, 6, 60001), (), {}, 'tolerant'
    if name == 'F14':
        return prothero, [1.], np.linspace(0, 10, 101), (), {}, 'tolerant'
    if name == 'F15':
        return oscillator, [0., 1.], np.linspace(0, 20, 201), (), {}, 'exact'
    if name.startswith('F18r'):
        r = int(name[4:])
        return tight_lorenz, [0.01, 0.1, -6.], np.linspace(0, 1000, 100001), (r,), dict(rtol=1e-9, atol=1e-11, mxstep=5000), 'exact' if r == 23 else 'tolerant'
    if name == 'F19':
        return coupled, [0.]*12, np.linspace(0, 10, 11), (), dict(mxstep=100000), 'kernel-band'
    raise ValueError('Unknown fixture: '+name)


SHORT = ['F1','F2','F4','F5','F6','F7','F9','F10','F11','F12','F13','F14','F15','F16dt1','F16dt01','F17','F19']
LONG = ['F3r10','F3r23','F3r24','F3r25','F5dense','F8','F18r10','F18r23','F18r24','F18r25']
ALL = SHORT + LONG


def solve(name, odeint, observe):
    """Run one frozen fixture, calling observe for every actual solve.

    observe receives (RHS, y0, t, args, options), executes the solve and returns
    its output. The restarting fixtures retain every solve's measurements.
    """
    if name.startswith('F16'):
        dt = 1.0 if name == 'F16dt1' else 0.1
        hist_t, hist_y = [-18.0, 0.0], [1.2, 1.2]
        def rhs(y, t):
            yd = float(np.interp(t - 17.0, hist_t, hist_y))
            return [0.2*yd/(1.0 + yd**10.0) - 0.1*y[0]]
        y = [1.2]
        grid = np.arange(0.0, 300.0 + dt/2, dt)
        for a, b in zip(grid[:-1], grid[1:]):
            sol = observe(rhs, y, [float(a), float(b)], (), {})
            y = [float(sol[-1, 0])]
            hist_t.append(float(b))
            hist_y.append(y[0])
    elif name == 'F17':
        for _ in range(2000):
            observe(decay, [1.0], [0.0, 0.1], (), {})
    else:
        fun, y0, t, args, kw, mode = fixture(name)
        observe(fun, y0, t, args, kw)
