import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// hist's bins and weights as NumPy's histogram takes them under matplotlib: each expected line is what CPython
// 3.14.10's Matplotlib 3.11.1 (NumPy 2.5.1) prints for the same program.
const run = (program: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", program], { encoding: "utf8" });

test("hist refuses what NumPy's histogram refuses (descending edges, weights of another length, an all-NaN sample with bins to place), takes a single edge, and sums weights over given edges as NumPy does (float32 and large dynamic range), as matplotlib's", () => {
  const out = run("import warnings\nimport matplotlib.pyplot as plt, numpy as np\nwarnings.simplefilter('ignore')\ndef t(name, f):\n    try: r=f(); print(name, [float(v) for v in np.asarray(r[0]).ravel()], [float(v) for v in r[1]])\n    except Exception as e: print(name, type(e).__name__, repr(str(e)))\n    plt.close('all')\nt('3994', lambda: plt.hist([.25,.5,2.5], bins=[0,3,1]))\nt('3994b', lambda: plt.hist([.25,.5,2.5], bins=[0,3,1], cumulative=True, density=True))\nt('4011', lambda: plt.hist([float('nan')]*2, bins=2, weights=[1,2]))\nt('4011b', lambda: plt.hist([float('nan')]*2, bins=2))\nt('4011c', lambda: plt.hist([float('nan')]*2, bins=[0,1]))\nt('4011d', lambda: plt.hist([], bins=2))\nt('4016a', lambda: plt.hist([0.5], bins=[0,1,2], weights=[2,3]))\nt('4016b', lambda: plt.hist([0.5, 3], bins=[0,1], weights=[2]))\nt('3995', lambda: plt.hist([.25,.5,2.5], bins=[.25]))\nt('3995b', lambda: plt.hist([.25,.5,2.5], bins=[.25], cumulative=-1, density=True))\nt('3998', lambda: plt.hist([.25, 1.25, 2.25], bins=[0, 1, 2, 3], weights=[1e16, 1, 1]))\nt('3999', lambda: plt.hist([.25, 1.25, 2.25], bins=[0, 1, 2, 3], weights=np.array([16777216, 1, -16777216], dtype=np.float32)))\nt('f32int', lambda: plt.hist([.25,1.25,2.25,2.5], bins=3, range=(0,3), weights=np.array([16777216, 1, -16777216, 0.1], dtype=np.float32)))\nt('f32edges', lambda: plt.hist([2.5,.25,1.25,2.25], bins=[0,1,2,3], weights=np.array([0.1, 16777216, 1, -16777216], dtype=np.float32)))\nt('f64edges', lambda: plt.hist([2.5,.25,1.25,2.25, float('nan')], bins=[0,1,2,3], weights=[0.1, 1e16, 1, 1, 5]))\nt('f64edges-dens', lambda: plt.hist([.25,1.25,2.25], bins=[0,1,2,3], weights=[1e16,1,1], density=True))\nt('intw', lambda: plt.hist([.25,1.25,2.25], bins=[0,1,2,3], weights=[2**60,1,3]))\nt('intw-np', lambda: plt.hist([.25,1.25,2.25], bins=[0,1,2,3], weights=np.array([2**60,1,3])))\nt('edge-incl', lambda: plt.hist([0, 1, 2, 3, 3, -1, 4], bins=[0,1,2,3], weights=[1,2,3,4,5,6,7]))\nt('rep-edges-w', lambda: plt.hist([0.5, 1, 1, 2.5], bins=[0,1,1,3], weights=[1.5, 2, 3, 4]))\nt('plain', lambda: plt.hist([1, 2, 2, 3, 7, 7.5], bins=4))\nt('plain-w', lambda: plt.hist([1, 2, 2, 3, 7, 7.5], bins=4, weights=[.1,.2,.3,.4,.5,.6]))\nt('cum-w', lambda: plt.hist([1, 2, 2, 3], bins=[0, 1.5, 2.5, 4], weights=[.1,.2,.3,.4], cumulative=True))");
  assert.equal(out,
    "3994 ValueError '`bins` must increase monotonically, when an array'\n" +
    "3994b ValueError '`bins` must increase monotonically, when an array'\n" +
    "4011 ValueError 'autodetected range of [nan, nan] is not finite'\n" +
    "4011b ValueError 'autodetected range of [nan, nan] is not finite'\n" +
    "4011c [0.0] [0.0, 1.0]\n" +
    "4011d [0.0, 0.0] [0.0, 0.5, 1.0]\n" +
    "4016a ValueError 'weights should have the same shape as x'\n" +
    "4016b ValueError 'weights should have the same shape as x'\n" +
    "3995 [] [0.25]\n" +
    "3995b [] [0.25]\n" +
    "3998 [1e+16, 0.0, 0.0] [0.0, 1.0, 2.0, 3.0]\n" +
    "3999 [16777216.0, 0.0, -16777216.0] [0.0, 1.0, 2.0, 3.0]\n" +
    "f32int [16777216.0, 1.0, -16777216.0] [0.0, 1.0, 2.0, 3.0]\n" +
    "f32edges [16777216.0, 0.0, -16777216.0] [0.0, 1.0, 2.0, 3.0]\n" +
    "f64edges [1e+16, 0.0, 0.0] [0.0, 1.0, 2.0, 3.0]\n" +
    "f64edges-dens [1.0, 0.0, 0.0] [0.0, 1.0, 2.0, 3.0]\n" +
    "intw [1.152921504606847e+18, 1.0, 3.0] [0.0, 1.0, 2.0, 3.0]\n" +
    "intw-np [1.152921504606847e+18, 1.0, 3.0] [0.0, 1.0, 2.0, 3.0]\n" +
    "edge-incl [1.0, 2.0, 12.0] [0.0, 1.0, 2.0, 3.0]\n" +
    "rep-edges-w [1.5, 0.0, 9.0] [0.0, 1.0, 1.0, 3.0]\n" +
    "plain [3.0, 1.0, 0.0, 2.0] [1.0, 2.625, 4.25, 5.875, 7.5]\n" +
    "plain-w [0.6000000000000001, 0.4, 0.0, 1.1] [1.0, 2.625, 4.25, 5.875, 7.5]\n" +
    "cum-w [0.1, 0.6000000000000001, 1.0] [0.0, 1.5, 2.5, 4.0]\n");
});

test("hist checks weights, bin counts and ranges as matplotlib and NumPy do (0-d, scalar, 2-D and None-holding weights; bins < 1; a reversed or infinite range; descending integer edges), keeps integer weights' type (int8 wraps, a density's total exact) and float32 scalars' type, and a density's total cancels as NumPy's does", () => {
  const out = run("import warnings\nimport matplotlib.pyplot as plt, numpy as np\nwarnings.simplefilter('ignore')\ndef t(n,f):\n    try: r=f(); print(n, [float(v) for v in np.asarray(r[0]).ravel()], [float(v) for v in r[1]])\n    except Exception as e: print(n, type(e).__name__, repr(str(e)))\n    plt.close('all')\nt('w0d', lambda: plt.hist([.25], bins=[0,1], weights=np.array(4.)))\nt('wscalar', lambda: plt.hist([.25], bins=[0,1], weights=3))\nt('w2d', lambda: plt.hist([.25,1.25], bins=[0,1,2], weights=np.array([[2,3]])))\nt('w2dcol', lambda: plt.hist([.25,1.25], bins=[0,1,2], weights=np.array([[2],[3]])))\nt('wlistlist', lambda: plt.hist([.25,1.25], bins=[0,1,2], weights=[[2,3]]))\nt('bneg', lambda: plt.hist([.25,1.25], bins=-1))\nt('b0', lambda: plt.hist([.25,1.25], bins=0))\nt('rrev', lambda: plt.hist([.25,1.25], bins=2, range=(2,0)))\nt('rinf', lambda: plt.hist([.25,float('inf')], bins=2))\nt('rinf2', lambda: plt.hist([.25,1], bins=2, range=(0, float('inf'))))\nt('none', lambda: plt.hist([.5], bins=[0,1], weights=[2,None]))\nt('int8', lambda: plt.hist([.25,.5,1.5], bins=[0,1,2], weights=np.array([100,100,1], dtype=np.int8)))\nt('int8u', lambda: plt.hist([.25,.5,1.5], bins=2, range=(0,2), weights=np.array([100,100,1], dtype=np.int8)))\nt('intdens', lambda: plt.hist([.25,1.25], bins=[0,1,2], weights=[2**60+1,-2**60], density=True))\nt('f32list', lambda: plt.hist([.25,1.25,2.25], bins=[0,1,2,3], weights=[np.float32(2**24),np.float32(1),np.float32(-2**24)]))\nt('dens1', lambda: plt.hist([i+.5 for i in range(8)], bins=8, range=(0,8), density=True, weights=np.array([2**24,0,1,1,0,0,-2**24,0], dtype=np.float32)))\nt('dens2', lambda: plt.hist([i+.5 for i in range(8)], bins=8, range=(0,8), density=True, weights=np.array([2.**53,0,1,1,0,0,-2.**53,0])))\nt('desc53', lambda: plt.hist([2**53], bins=[2**53+1, 2**53]))\nt('intcum', lambda: plt.hist([.25,1.25,1.5], bins=[0,1,2], weights=[2,3,4], cumulative=True))");
  assert.equal(out,
    "w0d TypeError 'len() of unsized object'\n" +
    "wscalar TypeError \"object of type 'int' has no len()\"\n" +
    "w2d ValueError 'weights should have the same shape as x'\n" +
    "w2dcol [2.0, 3.0] [0.0, 1.0, 2.0]\n" +
    "wlistlist [2.0, 3.0] [0.0, 1.0, 2.0]\n" +
    "bneg ValueError '`bins` must be positive, when an integer'\n" +
    "b0 ValueError '`bins` must be positive, when an integer'\n" +
    "rrev ValueError 'max must be larger than min in range parameter.'\n" +
    "rinf ValueError 'supplied range of [0.25, inf] is not finite'\n" +
    "rinf2 ValueError 'supplied range of [0, inf] is not finite'\n" +
    "none ValueError 'weights should have the same shape as x'\n" +
    "int8 [-56.0, 1.0] [0.0, 1.0, 2.0]\n" +
    "int8u [-56.0, 1.0] [0.0, 1.0, 2.0]\n" +
    "intdens [1.152921504606847e+18, -1.152921504606847e+18] [0.0, 1.0, 2.0]\n" +
    "f32list [16777216.0, 0.0, -16777216.0] [0.0, 1.0, 2.0, 3.0]\n" +
    "dens1 [8388608.0, 0.0, 0.5, 0.5, 0.0, 0.0, -8388608.0, 0.0] [0.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0]\n" +
    "dens2 [4503599627370496.0, 0.0, 0.5, 0.5, 0.0, 0.0, -4503599627370496.0, 0.0] [0.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0]\n" +
    "desc53 ValueError '`bins` must increase monotonically, when an array'\n" +
    "intcum [2.0, 9.0] [0.0, 1.0, 2.0]\n");
});

test("hist adds weights over a bin count in NumPy's blocks of 65536 (float32 and double), as matplotlib's", () => {
  const out = run("import matplotlib.pyplot as plt, numpy as np\na = plt.hist([.5]*65537, bins=1, range=(0,1), weights=np.array([2**24,1]+[0]*65534+[1], dtype=np.float32))[0]\nplt.close('all')\nb = plt.hist([.5]*65538, bins=1, range=(0,1), weights=[1e16]+[0]*65535+[-1e16,1])[0]\nprint([float(v) for v in a], [float(v) for v in b])");
  // (Matplotlib 3.11.1: [16777216.0] and [0.0])
  assert.equal(out, "[16777216.0] [0.0]\n");
});

// (its peak is between 92 and 96 MiB, too close to 96 for a loaded runner, where a late collection crossed it (run
//  47896105078); with a list of pairs per sample, the regression this guards, it doesn't fit 144 MiB)
test("hist of 1.1 million weighted values over given edges, with a NaN, fits a 128 MiB heap, as on master", () => {
  const { spawnSync } = require("node:child_process");
  const r = spawnSync(process.execPath, ["--max-old-space-size=128", __dirname + "/../src/cli.js", "-c", `
import matplotlib.pyplot as plt
x = [0.5] * 1_100_000
x[550_000] = float("nan")
print([float(v) for v in plt.hist(x, bins=[0, 1], weights=[2.0] * len(x))[0]])`], { encoding: "utf8", timeout: 300000 * (Number(process.env.SAGEBRUSH_TIME_SCALE) || 1) });
  assert.equal(r.status, 0, r.stderr);
  // (Matplotlib 3.11.1: [2199998.0])
  assert.equal(r.stdout, "[2199998.0]\n");
});

test("hist's integer weights as NumPy types and sums them: a narrow type's density total in 64 bits, blocks over a bin count cast to the type, Python integers as uint64 only when all are past int64 (else float64, or exact), and integer edges mixed with floats compared as floats, as matplotlib's", () => {
  const out = run("import warnings\nimport matplotlib.pyplot as plt, numpy as np\nwarnings.simplefilter('ignore')\ndef t(n,f):\n    try: r=f(); print(n, [float(v) for v in np.asarray(r[0]).ravel()])\n    except Exception as e: print(n, type(e).__name__, repr(str(e)))\n    plt.close('all')\nt('u8dens', lambda: plt.hist([.25,1.25], bins=[0,1,2], weights=np.array([128,128], dtype=np.uint8), density=True))\nt('i8dens', lambda: plt.hist([.25,1.25], bins=[0,1,2], weights=np.array([100,100], dtype=np.int8), density=True))\nt('u8dens-n', lambda: plt.hist([.25,1.25], bins=2, range=(0,2), weights=np.array([128,128], dtype=np.uint8), density=True))\nt('i8dens-n', lambda: plt.hist([.25,1.25], bins=2, range=(0,2), weights=np.array([100,100], dtype=np.int8), density=True))\nt('i64blocks', lambda: plt.hist([.5]*131075, bins=1, range=(0,1), weights=np.array([2**53]+[0]*65535+[1]+[0]*65535+[-2**53,-3,2], dtype=np.int64)))\nt('py2p63', lambda: plt.hist([.25], bins=[0,1], weights=[2**63]))\nt('py2p64', lambda: plt.hist([.25, .5], bins=[0,1], weights=[2**64, 1]))\nt('pymixed', lambda: plt.hist([.25, .5], bins=[0,1], weights=[-1, 2**63]))\nt('mixedges', lambda: plt.hist([2**53], bins=[2**53+1, float(2**53)]))\nt('intedges-desc', lambda: plt.hist([2**53], bins=[2**53+1, 2**53]))\nt('int8', lambda: plt.hist([.25,.5,1.5], bins=[0,1,2], weights=np.array([100,100,1], dtype=np.int8)))\nt('intdens', lambda: plt.hist([.25,1.25], bins=[0,1,2], weights=[2**60+1,-2**60], density=True))\nt('pyu64mix-dens', lambda: plt.hist([.25,.5,1.5], bins=[0,1,2], weights=[2**63,2**63,2], density=True))\nt('pyu64mix-n', lambda: plt.hist([.25,.5,1.5], bins=2, weights=[2**63,2**63,2]))\nt('pyu64zero', lambda: plt.hist([.25,.5], bins=[0,1], weights=[2**63,0]))\nt('pyu64all-dens', lambda: plt.hist([.25,.5,1.5], bins=[0,1,2], weights=[2**63,2**63+4096,2**64-2048], density=True))\nt('pyu64all', lambda: plt.hist([.25,.5,1.5], bins=[0,1,2], weights=[2**63,2**63+4096,2**64-2048]))\nt('pyu64max', lambda: plt.hist([.25], bins=[0,1], weights=[2**64-1]))");
  assert.equal(out,
    "u8dens [0.5, 0.5]\n" +
    "i8dens [0.5, 0.5]\n" +
    "u8dens-n [0.5, 0.5]\n" +
    "i8dens-n [0.5, 0.5]\n" +
    "i64blocks [-1.0]\n" +
    "py2p63 [9.223372036854776e+18]\n" +
    "py2p64 [1.8446744073709552e+19]\n" +
    "pymixed [9.223372036854776e+18]\n" +
    "mixedges [1.0]\n" +
    "intedges-desc ValueError '`bins` must increase monotonically, when an array'\n" +
    "int8 [-56.0, 1.0]\n" +
    "intdens [1.152921504606847e+18, -1.152921504606847e+18]\n" +
    "pyu64mix-dens [1.0, 0.0]\n" +
    "pyu64mix-n [1.8446744073709552e+19, 2.0]\n" +
    "pyu64zero [9.223372036854776e+18]\n" +
    "pyu64all-dens [2.0, 9007199254740991.0]\n" +
    "pyu64all [4096.0, 1.844674407370955e+19]\n" +
    "pyu64max [1.8446744073709552e+19]\n");
});

test("hist with weights over a bin count of float32 data (float32 edges and index, weights summed in NumPy's blocks), over an overflowing range, and a density's total as NumPy's pairwise sum (eight lanes up to 128 bins, halves beyond, float32 for float32 weights), as matplotlib's", () => {
  const out = run("import warnings, random\nimport matplotlib.pyplot as plt, numpy as np\nwarnings.simplefilter('ignore')\ndef t(n, f):\n    try: r = f(); print(n, [float(v) for v in r[0]], [float(v) for v in r[1]])\n    except Exception as e: print(n, type(e).__name__, str(e))\n    plt.close('all')\na = np.array([0, 14.5, 29], dtype='float32')\nt('f32w', lambda: plt.hist(a, bins=14, weights=[1, 2, 3]))\nt('f32w-f4', lambda: plt.hist(a, bins=14, weights=np.array([1, 2**24, 1], dtype='float32')))\nt('f32w-i8', lambda: plt.hist(a, bins=14, weights=np.array([100, 100, 1], dtype='int8'), density=True))\nt('widew', lambda: plt.hist([0], bins=1, range=(-1e308, 1e308), weights=[2.5]))\nt('widew-ix', lambda: plt.hist([-1e308, 0, 1e308], bins=1, range=(-1e308, 1e308), weights=[1, 2, 3]))\nt('f32range-w', lambda: plt.hist(np.array([0.1, 0.5], dtype='float32'), bins=2, range=(0.1, 1), weights=[2, 3], density=True))\nrandom.seed(11)\nfor k in range(12):\n    n = [9, 16, 17, 127, 129, 200][k % 6]\n    x = np.array([random.uniform(-9, 9) for _ in range(150)], dtype=['float32', 'float64'][k % 2])\n    w = [[random.uniform(-3, 5) * 10**random.randint(-3, 8) for _ in range(150)],\n         np.array([random.uniform(0, 9) * 10**random.randint(-3, 6) for _ in range(150)], dtype='float32')][k // 6]\n    c, e, _ = plt.hist(x, bins=n, weights=w, density=True)\n    print(k, [float(v) for v in c][:4], float(sum(float(v) for v in c)))\n    plt.close('all')");
  assert.equal(out,
    "f32w [1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 2.0, 0.0, 0.0, 0.0, 0.0, 0.0, 3.0] [0.0, 2.0714285373687744, 4.142857074737549, 6.214285850524902, 8.285714149475098, 10.357142448425293, 12.428571701049805, 14.5, 16.571428298950195, 18.64285659790039, 20.714284896850586, 22.78571319580078, 24.85714340209961, 26.928571701049805, 29.0]\n" +
    "f32w-f4 [1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 16777216.0, 0.0, 0.0, 0.0, 0.0, 0.0, 1.0] [0.0, 2.0714285373687744, 4.142857074737549, 6.214285850524902, 8.285714149475098, 10.357142448425293, 12.428571701049805, 14.5, 16.571428298950195, 18.64285659790039, 20.714284896850586, 22.78571319580078, 24.85714340209961, 26.928571701049805, 29.0]\n" +
    "f32w-i8 [0.24017842220273206, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.24017844984694173, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0024017844984694173] [0.0, 2.0714285373687744, 4.142857074737549, 6.214285850524902, 8.285714149475098, 10.357142448425293, 12.428571701049805, 14.5, 16.571428298950195, 18.64285659790039, 20.714284896850586, 22.78571319580078, 24.85714340209961, 26.928571701049805, 29.0]\n" +
    "widew [2.5] [nan, 1e+308]\n" +
    "widew-ix IndexError index -9223372036854775808 is out of bounds for axis 0 with size 2\n" +
    "f32range-w [2.222222133919048, 0.0] [0.10000000149011612, 0.550000011920929, 1.0]\n" +
    "0 [0.028182372072172966, 0.28706988765645497, 0.13179336918444604, 0.007947502342111805] 0.5014485584175897\n" +
    "1 [0.005829135512118669, -0.007370482440806351, 0.08231267806968486, -0.0001451581524135302] 0.896280022635413\n" +
    "2 [0.0012202831110630459, 0.0713112827553932, 0.01241648855296483, -0.008109743091833774] 0.9502918752453623\n" +
    "3 [1.4526120949394705, 0.008850091448190633, 0.0, 0.22355108998934856] 7.102613317943787\n" +
    "4 [-4.9512485459756974e-09, 2.5181235112731553e-06, -0.20385048662199448, 0.0] 7.209150175039667\n" +
    "5 [-0.7471285757894569, 2.5472350241227046e-12, 2.2264315229639398e-08, 1.4439264460364638e-12] 11.283357909624659\n" +
    "6 [0.0429303799373347, 0.024423629549643507, 0.09257764292108407, 0.040225724401115166] 0.5052081991292285\n" +
    "7 [0.0008488196520786977, 0.005300518925720735, 0.10206868056613194, 0.0862684329626809] 0.8930787497855509\n" +
    "8 [0.001247413441471327, 0.021593382177308322, 0.15561653579081663, 0.22516215291510014] 0.9846518291485811\n" +
    "9 [1.9019205367948728e-06, 0.10123473276669284, 7.299856970204693e-05, 9.444997584112044e-05] 7.104947722688737\n" +
    "10 [0.00031834968922384656, 0.0, 0.9662285630496958, 0.0] 7.255360289709246\n" +
    "11 [0.5067348392817874, 0.0, 5.457162212381501e-09, 8.576194223961664e-07] 11.22909990463658\n");
});

test("hist's density divisions report a zero total or width under np.errstate as NumPy's (raise: FloatingPointError; warn: one RuntimeWarning per division, divide by zero before invalid value), stacked too (#4024)", () => {
  // (the unstacked rows are NumPy 2.5.1's np.histogram(..., density=True) under the same state, which matplotlib's
  // hist calls; the stacked row is matplotlib's (tops / widths) / total over the whole array)
  const out = run("import warnings\nimport matplotlib.pyplot as plt, numpy as np\ndef t(n, f):\n    for mode in ('raise', 'warn'):\n        with np.errstate(divide=mode, invalid=mode), warnings.catch_warnings(record=True) as w:\n            warnings.simplefilter('always')\n            try: r = f(); print(n, mode, [float(v) for v in np.asarray(r[0]).ravel()], [str(x.message) for x in w])\n            except Exception as e: print(n, mode, type(e).__name__, repr(str(e)))\n        plt.close('all')\nt('empty', lambda: plt.hist([], bins=[0,1,2], density=True))\nt('zw', lambda: plt.hist([1.0, 1.0], bins=[1,1,1], density=True))\nt('zw0', lambda: plt.hist([1.0], bins=[0,0,2], density=True))\nt('two', lambda: plt.hist([[], []], bins=[0,1,2], density=True))\nt('stacked', lambda: plt.hist([[], []], bins=[0,1,2], density=True, stacked=True))\nwith np.errstate(invalid='raise'):\n    print('ok', [float(v) for v in plt.hist([0.5], bins=[0,1,2], density=True)[0]])");
  // (known deviation, test/pyplot-hist-numpy-rules.deviations.md: the zw row draws an infinite bar, and Matplotlib 3.11.1's
  // drawing adds its own warning, which Sagebrush doesn't give; that row is Sagebrush's output. Matplotlib prints
  //   zw warn [nan, inf] ['divide by zero encountered in divide', 'invalid value encountered in divide', 'invalid value encountered in dot'])
  assert.equal(out,
    "empty raise FloatingPointError 'invalid value encountered in divide'\n" +
    "empty warn [nan, nan] ['invalid value encountered in divide']\n" +
    "zw raise FloatingPointError 'divide by zero encountered in divide'\n" +
    "zw warn [nan, inf] ['divide by zero encountered in divide', 'invalid value encountered in divide']\n" +
    "zw0 raise FloatingPointError 'invalid value encountered in divide'\n" +
    "zw0 warn [nan, 0.5] ['invalid value encountered in divide']\n" +
    "two raise FloatingPointError 'invalid value encountered in divide'\n" +
    "two warn [nan, nan, nan, nan] ['invalid value encountered in divide', 'invalid value encountered in divide']\n" +
    "stacked raise FloatingPointError 'invalid value encountered in divide'\n" +
    "stacked warn [nan, nan, nan, nan] ['invalid value encountered in divide']\n" +
    "ok [1.0, 0.0]\n");
});

test("hist's density under np.errstate, review round 1 (#4024): integer edges' widths are integer differences (2**53 and 2**53 + 1 make a bin 1 wide), the warning comes from matplotlib, not its caller, inf / inf is an invalid value, and divide='print' prints NumPy's line", () => {
  // (rows 1, 3 and 4 are NumPy 2.5.1's np.histogram(..., density=True) and divide under the same state, which
  // matplotlib's hist calls; row 2 is matplotlib 3.11.1's warning, raised inside NumPy, so a filter on __main__ misses it;
  // row 4's "Warning: divide by zero encountered in divide" goes to the process' stderr, as NumPy writes it, not sys.stderr)
  const out = run("import sys, warnings\nimport numpy as np, matplotlib.pyplot as plt\nwith np.errstate(all='raise'):\n    print(1, [float(v) for v in plt.hist([2**53], bins=[2**53, 2**53+1], density=True, histtype='step')[0]])\n    print(1, [float(v) for v in np.ravel(plt.hist([[2**53], [2**53]], bins=[2**53, 2**53+1], density=True)[0])])\nplt.close('all')\nfig, ax = plt.subplots()\nwith np.errstate(invalid='warn'), warnings.catch_warnings(record=True) as w:\n    warnings.simplefilter('always')\n    warnings.filterwarnings('error', category=RuntimeWarning, module=r'^__main__$')\n    print(2, [float(v) for v in ax.hist([], bins=[0, 1, 2], density=True)[0]], [str(x.message) for x in w])\nplt.close('all')\nfor m in ('raise', 'warn'):\n    with np.errstate(divide='ignore', over='ignore', invalid=m), warnings.catch_warnings(record=True) as w:\n        warnings.simplefilter('always')\n        for kw in (dict(stacked=True), dict()):\n            try: print(3, m, [float(v) for v in np.ravel(plt.hist([[1.], [1.]], bins=[1, 1], weights=[[1e308], [1e308]], density=True, histtype='step', **kw)[0])])\n            except Exception as e: print(3, m, type(e).__name__, e)\n            plt.close('all')\n    print(3, m, [str(x.message) for x in w])\nsys.stderr = sys.stdout\nwith np.errstate(divide='print', invalid='ignore'):\n    print(4, [float(v) for v in plt.hist([.5, 1.0], bins=[0, 1, 1], density=True)[0]])");
  assert.equal(out,
    "1 [1.0]\n" +
    "1 [1.0, 1.0]\n" +
    "2 [nan, nan] ['invalid value encountered in divide']\n" +
    "3 raise FloatingPointError invalid value encountered in divide\n" +
    "3 raise [inf, inf]\n" +
    "3 raise []\n" +
    "3 warn [nan, nan]\n" +
    "3 warn [inf, inf]\n" +
    "3 warn ['invalid value encountered in divide']\n" +
    "4 [0.5, inf]\n");
});

test("hist's density under np.errstate, review round 2 (#4024): integer edges past int64 are NumPy's float64 array (float widths), int64 widths wrap, and an unstacked density's warning comes from NumPy's module, so a filter on matplotlib's misses it and one on numpy's catches it", () => {
  // (the widths are NumPy 2.5.1's np.histogram(..., density=True) for the same edges; the warning's module is NumPy's,
  // as matplotlib 3.11.1 calls np.histogram for an unstacked density)
  const out = run("import warnings\nimport numpy as np, matplotlib.pyplot as plt\na = 2**63\nwith np.errstate(all='raise'):\n    print(1, plt.hist([a], bins=[-1, a, a+4097], density=True, histtype='step')[0].tolist())\n    print(1, plt.hist([[a], [a]], bins=[-1, a, a+4097], density=True, histtype='step')[0].tolist())\nwith np.errstate(all='ignore'):\n    print(1, plt.hist([0], bins=[-2**63, 2**63-1], density=True, histtype='step')[0].tolist())\nplt.close('all')\nfig, ax = plt.subplots()\nwith np.errstate(invalid='warn'), warnings.catch_warnings(record=True) as w:\n    warnings.simplefilter('always')\n    warnings.filterwarnings('error', category=RuntimeWarning, module=r'^matplotlib(?:\\.|$)')\n    print(2, ax.hist([], bins=[0, 1, 2], density=True, histtype='step')[0].tolist(), [str(x.message) for x in w])\nwith np.errstate(invalid='warn'), warnings.catch_warnings():\n    warnings.filterwarnings('error', category=RuntimeWarning, module=r'^numpy')\n    try: ax.hist([], bins=[0, 1, 2], density=True); print(2, 'no error')\n    except RuntimeWarning as e: print(2, 'numpy:', e)");
  assert.equal(out,
    "1 [0.0, 0.000244140625]\n" +
    "1 [[0.0, 0.000244140625], [0.0, 0.000244140625]]\n" +
    "1 [-1.0]\n" +
    "2 [nan, nan] ['invalid value encountered in divide']\n" +
    "2 numpy: invalid value encountered in divide\n");
});

test("hist's density warns as NumPy's histogram does: overflow, divide by zero and invalid value encountered in divide, once per division, and np.errstate silences or raises them (#4025)", () => {
  const out = run("import warnings\nimport matplotlib.pyplot as plt, numpy as np\ndef t(n, x, **kw):\n    with warnings.catch_warnings(record=True) as w:\n        warnings.simplefilter('always')\n        r = plt.hist(x, **kw)[0]\n    print(n, [float(v) for v in r], [(c.category.__name__, str(c.message)) for c in w])\n    plt.close('all')\nt('issue', [0., 1.], bins=[0, 4e-309, 1], density=True, cumulative=True)\nt('over', [0., 1.], bins=[0, 4e-309, 1], density=True)\nt('div-over', [0., 1.], bins=[0, 4e-309, 1, 1], density=True)\nt('over-inv', [0., .5], bins=[0, 4e-309, 1, 1], density=True)\nt('div-inv', [1.], bins=[0, 0, 1, 1], density=True)\nt('zero-total', [5.], bins=[0, 1, 2], density=True)\nt('fine', [0., 1.], bins=[0, 1e-308, 1], density=True)\nt('counts', [1.], bins=[0, 0, 1, 1])\nwith np.errstate(all='ignore'):\n    t('ignored', [0., 1.], bins=[0, 4e-309, 1], density=True)\nwith np.errstate(over='raise'):\n    try: plt.hist([0., 1.], bins=[0, 4e-309, 1], density=True)\n    except FloatingPointError as e: print('raised', e)\n    plt.close('all')");
  // (values and warnings as NumPy 2.5.1's np.histogram(x, bins, density=True), which matplotlib's hist returns)
  // (known deviation, test/pyplot-hist-numpy-rules.deviations.md: these are bars, and Matplotlib 3.11.1's drawing of an
  // infinite bar adds its own RuntimeWarning, 'invalid value encountered in dot', which Sagebrush doesn't give; so
  // these rows are Sagebrush's output. Matplotlib appends ('RuntimeWarning', 'invalid value encountered in dot') twice
  // to the issue and div-over rows, and once to the over, over-inv and div-inv rows. The step variants below have no
  // such warning and are Matplotlib's output exactly)
  assert.equal(out,
    "issue [inf, inf] [('RuntimeWarning', 'overflow encountered in divide')]\n" +
    "over [inf, 0.5] [('RuntimeWarning', 'overflow encountered in divide')]\n" +
    "div-over [inf, 0.0, inf] [('RuntimeWarning', 'divide by zero encountered in divide'), ('RuntimeWarning', 'overflow encountered in divide')]\n" +
    "over-inv [inf, 0.5, nan] [('RuntimeWarning', 'overflow encountered in divide'), ('RuntimeWarning', 'invalid value encountered in divide')]\n" +
    "div-inv [nan, 0.0, inf] [('RuntimeWarning', 'divide by zero encountered in divide'), ('RuntimeWarning', 'invalid value encountered in divide')]\n" +
    "zero-total [nan, nan] [('RuntimeWarning', 'invalid value encountered in divide')]\n" +
    "fine [5e+307, 0.5] []\n" +
    "counts [0.0, 0.0, 1.0] []\n" +
    "ignored [inf, 0.5] []\n" +
    "raised overflow encountered in divide\n");
});

test("hist's density warnings as NumPy's error handling gives them (review of #4025): an infinite count over a zero total raises no divide flag, integer edges' widths are their exact (wrapped) integer differences, the warning comes from NumPy's module, print goes to the process' stderr, call and log with no handler raise NameError", () => {
  const out = run("import warnings, io, contextlib\nimport matplotlib.pyplot as plt, numpy as np\ndef t(n, f):\n    with warnings.catch_warnings(record=True) as w:\n        warnings.simplefilter('always')\n        try: r = np.asarray(f()[0]).tolist()\n        except Exception as e: r = (type(e).__name__, str(e))\n    print(n, r, [str(c.message) for c in w])\n    plt.close('all')\nwith np.errstate(divide='raise'):\n    t('inf-over-zero', lambda: plt.hist([0., 4e-309], bins=[0, 4e-309, 8e-309], weights=[1., -1.], density=True))\n    t('int-edges', lambda: plt.hist([2**53], bins=[2**53, 2**53+1], density=True))\n    t('int-edges-cum', lambda: plt.hist([2**53], bins=[2**53, 2**53+1], density=True, cumulative=True))\n    t('int64-wrap', lambda: plt.hist([5], bins=[-2**63, 2**63-1], density=True))\n    t('mixed-big', lambda: plt.hist([5], bins=[-2**63, 2**64-1], density=True))\n    t('int8-wrap', lambda: plt.hist([5], bins=np.array([-100, 100], dtype=np.int8), density=True))\n    t('mixed-i-u', lambda: plt.hist([2**63], bins=[1, 2**63, 2**63+1], density=True))\n    t('object', lambda: plt.hist([2**53], bins=np.array([2**53, 2**53+1], dtype=object), density=True))\n    t('bool-int', lambda: plt.hist([2**53], bins=[False, 2**53, 2**53+1], density=True))\n    t('datasets', lambda: plt.hist([[2**53], [2**53]], bins=[2**53, 2**53+1], density=True))\n    t('u64', lambda: plt.hist([2**63], bins=[2**63, 2**63+1], density=True))\n    t('float-edges', lambda: plt.hist([2**53], bins=[2**53, 2**53+1.0], density=True))\nwith warnings.catch_warnings(record=True) as w:\n    warnings.simplefilter('always')\n    warnings.filterwarnings('error', category=RuntimeWarning, module=r'matplotlib(\\.|$)')\n    print('module', [float(v) for v in plt.hist([0., 1.], bins=[0, 4e-309, 1], density=True)[0]], [(str(c.message), c.filename.endswith('_histograms_impl.py')) for c in w])\n    plt.close('all')\nb = io.StringIO()\nwith np.errstate(over='print'), contextlib.redirect_stderr(b):\n    plt.hist([0., 1.], bins=[0, 4e-309, 1], density=True)\n    plt.close('all')\nprint('print', repr(b.getvalue()))\nfor m in ('call', 'log'):\n    with np.errstate(over=m):\n        t(m, lambda: plt.hist([0., 1.], bins=[0, 4e-309, 1], density=True))");
  // (as NumPy 2.5.1's np.histogram(x, bins, density=True) and its error handling under matplotlib's hist)
  // (known deviation, test/pyplot-hist-numpy-rules.deviations.md: the inf-over-zero, module and print rows draw infinite
  // bars, and Matplotlib 3.11.1's drawing adds RuntimeWarning 'invalid value encountered in dot', which Sagebrush
  // doesn't give; those three rows are Sagebrush's output. Matplotlib instead prints
  //   inf-over-zero [inf, -inf] ['overflow encountered in divide', 'invalid value encountered in dot', 'invalid value encountered in dot']
  // the module row raises (the filter on matplotlib's module makes the drawing's warning an error):
  //   RuntimeWarning: invalid value encountered in dot
  // and, with that row caught, the print row's captured stderr is
  //   '<site-packages>/matplotlib/transforms.py:2496: RuntimeWarning: invalid value encountered in dot\n  return Affine2D(np.dot(self._b.get_affine().get_matrix(),\n'
  // (the call and log rows after it are then Matplotlib's). The step variants below are Matplotlib's output exactly)
  assert.equal(out,
    "inf-over-zero [inf, -inf] ['overflow encountered in divide']\n" +
    "int-edges [1.0] []\n" +
    "int-edges-cum [0.0] []\n" +
    "int64-wrap [-1.0] []\n" +
    "mixed-big [3.614007241618348e-20] []\n" +
    "int8-wrap [-0.017857142857142856] []\n" +
    "mixed-i-u ('FloatingPointError', 'divide by zero encountered in divide') []\n" +
    "object [1.0] []\n" +
    "bool-int [0.0, 1.0] []\n" +
    "datasets [[1.0], [1.0]] []\n" +
    "u64 [1.0] []\n" +
    "float-edges ('FloatingPointError', 'divide by zero encountered in divide') []\n" +
    "module [inf, 0.5] [('overflow encountered in divide', True)]\n" +
    "print ''\n" +
    "call ('NameError', 'python callback specified for overflow (in  divide) but no function found.') []\n" +
    "log ('NameError', 'log specified for overflow (in divide) but no object with write method found.') []\n");
});

test("hist's density warnings, drawn as steps (#4025): the same divisions' warnings with no bar drawn, as Matplotlib's exactly", () => {
  const out = run("import warnings, io, contextlib\nimport matplotlib.pyplot as plt, numpy as np\ndef t(n, x, **kw):\n    with warnings.catch_warnings(record=True) as w:\n        warnings.simplefilter('always')\n        r = plt.hist(x, histtype='step', **kw)[0]\n    print(n, np.asarray(r).tolist(), [str(c.message) for c in w])\n    plt.close('all')\nt('issue', [0., 1.], bins=[0, 4e-309, 1], density=True, cumulative=True)\nt('over', [0., 1.], bins=[0, 4e-309, 1], density=True)\nt('div-over', [0., 1.], bins=[0, 4e-309, 1, 1], density=True)\nt('over-inv', [0., .5], bins=[0, 4e-309, 1, 1], density=True)\nt('div-inv', [1.], bins=[0, 0, 1, 1], density=True)\nt('inf-over-zero', [0., 4e-309], bins=[0, 4e-309, 8e-309], weights=[1., -1.], density=True)\nwith warnings.catch_warnings(record=True) as w:\n    warnings.simplefilter('always')\n    warnings.filterwarnings('error', category=RuntimeWarning, module=r'matplotlib(\\.|$)')\n    print('module', [float(v) for v in plt.hist([0., 1.], bins=[0, 4e-309, 1], density=True, histtype='step')[0]], [(str(c.message), c.filename.endswith('_histograms_impl.py')) for c in w])\n    plt.close('all')\nb = io.StringIO()\nwith np.errstate(over='print'), contextlib.redirect_stderr(b):\n    plt.hist([0., 1.], bins=[0, 4e-309, 1], density=True, histtype='step')\n    plt.close('all')\nprint('print', repr(b.getvalue()))");
  // (Matplotlib 3.11.1 with NumPy 2.5.1: the warnings are np.histogram's divisions' alone)
  assert.equal(out,
    "issue [inf, inf] ['overflow encountered in divide']\n" +
    "over [inf, 0.5] ['overflow encountered in divide']\n" +
    "div-over [inf, 0.0, inf] ['divide by zero encountered in divide', 'overflow encountered in divide']\n" +
    "over-inv [inf, 0.5, nan] ['overflow encountered in divide', 'invalid value encountered in divide']\n" +
    "div-inv [nan, 0.0, inf] ['divide by zero encountered in divide', 'invalid value encountered in divide']\n" +
    "inf-over-zero [inf, -inf] ['overflow encountered in divide']\n" +
    "module [inf, 0.5] [('overflow encountered in divide', True)]\n" +
    "print ''\n");
});
