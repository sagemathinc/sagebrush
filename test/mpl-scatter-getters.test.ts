import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// What scatter returns, read back through PathCollection's getters (test/mpl_scatter_getters_cases.py), against what
// Matplotlib 3.11.1 printed for the same program (CPython 3.14.10, NumPy 2.5.1): get_offsets, get_sizes, get_array,
// get_facecolors and get_edgecolors for default, given, listed, single, 'none' and mapped colors (masked values, a
// changed norm), alpha (one, or per point), edges, buffer sizes, a named color cycle and set_offsets; and the sizes'
// type, dtype and shape and the colors', edges given apart from the faces too, which .tolist() hides (float32 buffer
// sizes, (0, 4) for 'none').
const TEST = __dirname + "/../../test/";
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });
const expected = "default ('float64', [[1.0, 3.0], [2.0, 4.0]], [36.0], None, [[0.121569, 0.466667, 0.705882, 1.0]], [[0.121569, 0.466667, 0.705882, 1.0]])\ns scalar ('float64', [[1.0, 3.0], [2.0, 4.0]], [20], None, [[1.0, 0.498039, 0.054902, 1.0]], [[1.0, 0.498039, 0.054902, 1.0]])\ns list ('float64', [[1.0, 3.0], [2.0, 4.0]], [10, 20], None, [[0.172549, 0.627451, 0.172549, 1.0]], [[0.172549, 0.627451, 0.172549, 1.0]])\ns floats ('float64', [[1.0, 3.0], [2.0, 4.0]], [4.5, 9.0], None, [[0.839216, 0.152941, 0.156863, 1.0]], [[0.839216, 0.152941, 0.156863, 1.0]])\ncolor name ('float64', [[1.0, 3.0], [2.0, 4.0]], [36.0], None, [[1.0, 0.0, 0.0, 1.0]], [[1.0, 0.0, 0.0, 1.0]])\ncolor hex ('float64', [[1.0, 3.0]], [36.0], None, [[0.0, 1.0, 0.0, 0.501961]], [[0.0, 1.0, 0.0, 0.501961]])\nc colors ('float64', [[1.0, 3.0], [2.0, 4.0]], [36.0], None, [[1.0, 0.0, 0.0, 1.0], [0.0, 0.0, 1.0, 1.0]], [[1.0, 0.0, 0.0, 1.0], [0.0, 0.0, 1.0, 1.0]])\nc rgb rows ('float64', [[1.0, 3.0], [2.0, 4.0]], [36.0], None, [[1.0, 0.0, 0.0, 1.0], [0.0, 0.0, 1.0, 1.0]], [[1.0, 0.0, 0.0, 1.0], [0.0, 0.0, 1.0, 1.0]])\nalpha ('float64', [[1.0, 1.0]], [36.0], None, [[1.0, 0.0, 0.0, 0.5]], [[1.0, 0.0, 0.0, 0.5]])\nedge ('float64', [[1.0, 1.0]], [36.0], None, [[1.0, 0.0, 0.0, 1.0]], [[0.0, 0.0, 0.0, 1.0]])\nedge alpha ('float64', [[1.0, 1.0]], [36.0], None, [[1.0, 0.0, 0.0, 0.25]], [[0.0, 0.0, 0.0, 0.25]])\nint arrays ('float64', [[1.0, 3.0], [2.0, 4.0]], [36.0], None, [[0.580392, 0.403922, 0.741176, 1.0]], [[0.580392, 0.403922, 0.741176, 1.0]])\nempty ('float64', [], [36.0], None, [[0.54902, 0.337255, 0.294118, 1.0]], [[0.54902, 0.337255, 0.294118, 1.0]])\nmapped, drawn ('float64', [[1.0, 1.0], [2.0, 2.0], [3.0, 3.0]], [36.0], [1.0, 2.0, 3.0], [[0.267004, 0.004874, 0.329415, 1.0], [0.127568, 0.566949, 0.550556, 1.0], [0.993248, 0.906157, 0.143936, 1.0]], [[0.267004, 0.004874, 0.329415, 1.0], [0.127568, 0.566949, 0.550556, 1.0], [0.993248, 0.906157, 0.143936, 1.0]])\nmapped gray alpha, drawn ('float64', [[1.0, 1.0], [2.0, 2.0]], [36.0], [0.0, 10.0], [[0.0, 0.0, 0.0, 0.5], [1.0, 1.0, 1.0, 0.5]], [[0.0, 0.0, 0.0, 0.5], [1.0, 1.0, 1.0, 0.5]])\nset_offsets ('float64', [[5.0, 6.0], [7.0, 8.0]], [36.0], None, [[0.121569, 0.466667, 0.705882, 1.0]], [[0.121569, 0.466667, 0.705882, 1.0]])\npyplot ('float64', [[0.5, 1.5]], [50], None, [[0.0, 0.5, 0.0, 1.0]], [[0.0, 0.5, 0.0, 1.0]])\nset_offsets 3 columns ('float64', [[5.0, 6.0], [7.0, 8.0]], [36.0], None, [[0.121569, 0.466667, 0.705882, 1.0]], [[0.121569, 0.466667, 0.705882, 1.0]])\nc single name ('float64', [[1.0, 3.0], [2.0, 4.0]], [36.0], None, [[0.0, 0.5, 0.0, 1.0]], [[0.0, 0.5, 0.0, 1.0]])\nc one-item list ('float64', [[1.0, 3.0], [2.0, 4.0]], [36.0], None, [[0.0, 0.5, 0.0, 1.0]], [[0.0, 0.5, 0.0, 1.0]])\nc one rgb row ('float64', [[1.0, 3.0], [2.0, 4.0]], [36.0], None, [[0.2, 0.3, 0.4, 1.0]], [[0.2, 0.3, 0.4, 1.0]])\nc red no points ('float64', [], [36.0], None, [[1.0, 0.0, 0.0, 1.0]], [[1.0, 0.0, 0.0, 1.0]])\ncolor none alpha ('float64', [[1.0, 3.0], [2.0, 4.0]], [36.0], None, [], [])\nc none ('float64', [[1.0, 3.0], [2.0, 4.0]], [36.0], None, [], [])\nalpha per point colors ('float64', [[1.0, 3.0], [2.0, 4.0]], [36.0], None, [[1.0, 0.0, 0.0, 0.2], [0.0, 0.0, 1.0, 0.7]], [[1.0, 0.0, 0.0, 0.2], [0.0, 0.0, 1.0, 0.7]])\ns array.array ('float64', [[1.0, 3.0], [2.0, 4.0]], [5.25, 7.5], None, [[0.121569, 0.466667, 0.705882, 1.0]], [[0.121569, 0.466667, 0.705882, 1.0]])\ns memoryview ('float64', [[1.0, 3.0], [2.0, 4.0]], [5.25, 7.5], None, [[1.0, 0.498039, 0.054902, 1.0]], [[1.0, 0.498039, 0.054902, 1.0]])\nmasked rows [[0.267004, 0.004874, 0.329415, 1.0], [0.0, 0.0, 0.0, 0.0]] [[0.267004, 0.004874, 0.329415, 1.0], [0.0, 0.0, 0.0, 0.0]]\nlog masked alpha [[0.0, 0.0, 0.0, 0.0], [0.993248, 0.906157, 0.143936, 0.4]] [[0.0, 0.0, 0.0, 0.0], [0.993248, 0.906157, 0.143936, 0.4]]\nmapped edge alpha [[1.0, 0.0, 0.0, 0.2], [1.0, 0.0, 0.0, 0.7]]\nnorm changed [[0.0, 0.0, 0.0, 1.0], [0.501961, 0.501961, 0.501961, 1.0]] (0.0, 2.0)\ncycle by name ('float64', [[1.0, 2.0]], [36.0], None, [[0.0, 0.5, 0.0, 1.0]], [[0.0, 0.5, 0.0, 1.0]])\ns array.array q ('float64', [[1.0, 3.0], [2.0, 4.0]], [5, 7], None, [[0.121569, 0.466667, 0.705882, 1.0]], [[0.121569, 0.466667, 0.705882, 1.0]])\ns array.array Q ('float64', [[1.0, 3.0], [2.0, 4.0]], [5, 7], None, [[1.0, 0.498039, 0.054902, 1.0]], [[1.0, 0.498039, 0.054902, 1.0]])\nc list changed after ('float64', [[1.0, 3.0], [2.0, 4.0]], [36.0], None, [[1.0, 0.0, 0.0, 1.0], [0.0, 0.0, 1.0, 1.0]], [[1.0, 0.0, 0.0, 1.0], [0.0, 0.0, 1.0, 1.0]])\nC0 after context ('float64', [[1.0, 2.0]], [36.0], None, [[0.0, 0.5, 0.0, 1.0]], [[1.0, 0.0, 0.0, 1.0]])\ntransparent black alpha ('float64', [[1.0, 3.0], [2.0, 4.0]], [36.0], None, [[0.0, 0.0, 0.0, 0.5], [1.0, 0.0, 0.0, 0.5]], [[0.0, 0.0, 0.0, 0.5], [1.0, 0.0, 0.0, 0.5]])\ntransparent name alpha ('float64', [[1.0, 2.0]], [36.0], None, [[0.0, 0.0, 0.0, 0.3]], [[0.0, 0.0, 0.0, 0.3]])\nmapped nan x [[0.0, 0.0, 0.0, 0.5], [0.0, 0.0, 0.0, 0.0], [1.0, 1.0, 1.0, 0.5]]\nmapped nan size [[0.0, 0.0, 0.0, 1.0], [0.0, 0.0, 0.0, 0.0], [1.0, 1.0, 1.0, 1.0]]\nlisted transparent alpha [[0.0, 0.0, 0.0, 0.4], [1.0, 0.0, 0.0, 0.7]]\nmarker x edgecolors ('float64', [[1.0, 2.0]], [36.0], None, [[1.0, 0.0, 0.0, 1.0]], [[1.0, 0.0, 0.0, 1.0]])\nmarker + edgecolors none ('float64', [[1.0, 2.0]], [36.0], None, [[1.0, 0.0, 0.0, 1.0]], [[1.0, 0.0, 0.0, 1.0]])\nmarker o edgecolors ('float64', [[1.0, 2.0]], [36.0], None, [[1.0, 0.0, 0.0, 1.0]], [[0.0, 0.0, 1.0, 1.0]])\nalpha-aware colormap [[1.0, 0.0, 0.0, 0.4], [1.0, 0.0, 0.0, 0.4]] [[1.0, 0.0, 0.0, 0.4], [1.0, 0.0, 0.0, 0.4]]\nsizes kept [5, 7] [5.0, 7.0] uint64 [5, 7]\nc none in list alpha ('float64', [[1.0, 3.0], [2.0, 4.0]], [36.0], None, [[0.0, 0.0, 0.0, 0.5], [0.0, 0.0, 0.0, 0.5]], [[0.0, 0.0, 0.0, 0.5], [0.0, 0.0, 0.0, 0.5]])\nmarker asterisk tuple ('float64', [[1.0, 2.0]], [36.0], None, [[1.0, 0.0, 0.0, 1.0]], [[1.0, 0.0, 0.0, 1.0]])\nrc scatter.marker x ('float64', [[1.0, 2.0]], [36.0], None, [[1.0, 0.0, 0.0, 1.0]], [[1.0, 0.0, 0.0, 1.0]])\nmarker x edgecolors list ('float64', [[1.0, 2.0]], [36.0], None, [[1.0, 0.0, 0.0, 1.0]], [[1.0, 0.0, 0.0, 1.0]])\nmarker star tuple ('float64', [[1.0, 2.0]], [36.0], None, [[1.0, 0.0, 0.0, 1.0]], [[0.0, 0.0, 1.0, 1.0]])\nunfilled warning [\"You passed an edgecolor/edgecolors ('blue') for an unfilled marker ('+').  Matplotlib is ignoring the edgecolor in favor of the facecolor.  This behavior may change in the future.\"]\nplotnonfinite [[0.0, 0.0, 0.0, 1.0], [0.501961, 0.501961, 0.501961, 1.0], [1.0, 1.0, 1.0, 1.0]]\ncolormap own call on left out [[0.0, 1.0, 0.0, 1.0], [0.0, 1.0, 0.0, 1.0], [0.0, 1.0, 0.0, 1.0]]\nalpha list subclass ('float64', [[1.0, 3.0], [2.0, 4.0]], [36.0], None, [[1.0, 0.0, 0.0, 0.25], [1.0, 0.0, 0.0, 0.75]], [[1.0, 0.0, 0.0, 0.25], [1.0, 0.0, 0.0, 0.75]])\nalpha memoryview ('float64', [[1.0, 3.0], [2.0, 4.0]], [36.0], None, [[1.0, 0.0, 0.0, 0.25], [1.0, 0.0, 0.0, 0.75]], [[1.0, 0.0, 0.0, 0.25], [1.0, 0.0, 0.0, 0.75]])\nplotnonfinite scaling [[0.0, 0.0, 0.0, 1.0], [1.0, 1.0, 1.0, 1.0], [0.501961, 0.501961, 0.501961, 1.0]] [[0.0, 0.0, 0.0, 1.0], [1.0, 1.0, 1.0, 1.0], [0.501961, 0.501961, 0.501961, 1.0]]\ncolormap own call data [[0.0, 0.0, 1.0, 1.0], [0.0, 0.0, 1.0, 1.0], [0.0, 0.0, 1.0, 1.0]] [[0.0, 0.0, 1.0, 1.0], [0.0, 0.0, 1.0, 1.0], [0.0, 0.0, 1.0, 1.0]]\nmapped alpha memoryview [[0.0, 0.0, 0.0, 0.25], [1.0, 1.0, 1.0, 0.75]] [[0.0, 0.0, 0.0, 0.25], [1.0, 1.0, 1.0, 0.75]]\nalpha array changed [[0.0, 0.0, 0.0, 0.5], [1.0, 1.0, 1.0, 0.75]] [[0.0, 0.0, 0.0, 0.5], [1.0, 1.0, 1.0, 0.75]] [[1.0, 0.0, 0.0, 0.5], [1.0, 0.0, 0.0, 0.75]] [[1.0, 0.0, 0.0, 0.5], [1.0, 0.0, 0.0, 0.75]]\nalpha buffer changed [[1.0, 0.0, 0.0, 0.5], [1.0, 0.0, 0.0, 0.75]] [[1.0, 0.0, 0.0, 0.5], [1.0, 0.0, 0.0, 0.75]] [[0.0, 0.0, 0.0, 0.5], [1.0, 1.0, 1.0, 0.75]] [[0.0, 0.0, 0.0, 0.5], [1.0, 1.0, 1.0, 0.75]]\nalpha column array [[0.0, 0.0, 0.0, 0.25], [1.0, 1.0, 1.0, 0.75]] [[0.0, 0.0, 0.0, 0.25], [1.0, 1.0, 1.0, 0.75]]\nalpha nested list [[0.0, 0.0, 0.0, 0.25], [1.0, 1.0, 1.0, 0.75]] [[0.0, 0.0, 0.0, 0.25], [1.0, 1.0, 1.0, 0.75]]\nalpha float32 to the colormap [[0.0, 1.0, 0.0, 0.25], [1.0, 1.0, 1.0, 0.75]] [[0.0, 1.0, 0.0, 0.25], [1.0, 1.0, 1.0, 0.75]]\nplotnonfinite all positions [[0.0, 0.0, 0.0, 1.0], [1.0, 1.0, 1.0, 1.0]] [[0.0, 0.0, 0.0, 1.0], [1.0, 1.0, 1.0, 1.0]]\ngetters write through 9.0 9\nkinds default ('ndarray', 'float64', (1,), 'ndarray', 'float64', (1, 4), 'ndarray', 'float64', (1, 4))\nkinds s scalar ('ndarray', 'int64', (1,), 'ndarray', 'float64', (1, 4), 'ndarray', 'float64', (1, 4))\nkinds s list ('ndarray', 'int64', (2,), 'ndarray', 'float64', (1, 4), 'ndarray', 'float64', (1, 4))\nkinds s float32 array ('ndarray', 'float32', (2,), 'ndarray', 'float64', (1, 4), 'ndarray', 'float64', (1, 4))\nkinds s array.array f ('ndarray', 'float32', (2,), 'ndarray', 'float64', (1, 4), 'ndarray', 'float64', (1, 4))\nkinds s memoryview f ('ndarray', 'float32', (2,), 'ndarray', 'float64', (1, 4), 'ndarray', 'float64', (1, 4))\nkinds s array.array d ('ndarray', 'float64', (2,), 'ndarray', 'float64', (1, 4), 'ndarray', 'float64', (1, 4))\nkinds s array.array q ('ndarray', 'int64', (2,), 'ndarray', 'float64', (1, 4), 'ndarray', 'float64', (1, 4))\nkinds s memoryview Q ('ndarray', 'uint64', (2,), 'ndarray', 'float64', (1, 4), 'ndarray', 'float64', (1, 4))\nkinds color none alpha ('ndarray', 'float64', (1,), 'ndarray', 'float64', (0, 4), 'ndarray', 'float64', (0, 4))\nkinds c none ('ndarray', 'float64', (1,), 'ndarray', 'float64', (0, 4), 'ndarray', 'float64', (0, 4))\nkinds c none no points ('ndarray', 'float64', (1,), 'ndarray', 'float64', (0, 4), 'ndarray', 'float64', (0, 4))\nkinds c none in list ('ndarray', 'float64', (1,), 'ndarray', 'float64', (2, 4), 'ndarray', 'float64', (2, 4))\nkinds c red no points ('ndarray', 'float64', (1,), 'ndarray', 'float64', (1, 4), 'ndarray', 'float64', (1, 4))\nkinds empty ('ndarray', 'float64', (1,), 'ndarray', 'float64', (1, 4), 'ndarray', 'float64', (1, 4))\nkinds edge none ('ndarray', 'float64', (1,), 'ndarray', 'float64', (1, 4), 'ndarray', 'float64', (0, 4))\nkinds edge black ('ndarray', 'float64', (1,), 'ndarray', 'float64', (1, 4), 'ndarray', 'float64', (1, 4))\nkinds face none edge red ('ndarray', 'float64', (1,), 'ndarray', 'float64', (0, 4), 'ndarray', 'float64', (1, 4))\nkinds edge none no points ('ndarray', 'float64', (1,), 'ndarray', 'float64', (1, 4), 'ndarray', 'float64', (0, 4))\nkinds drawn default ('ndarray', 'float64', (1,), 'ndarray', 'float64', (1, 4), 'ndarray', 'float64', (1, 4))\nkinds drawn s scalar ('ndarray', 'int64', (1,), 'ndarray', 'float64', (1, 4), 'ndarray', 'float64', (1, 4))\nkinds drawn s list ('ndarray', 'int64', (2,), 'ndarray', 'float64', (1, 4), 'ndarray', 'float64', (1, 4))\nkinds drawn s float32 array ('ndarray', 'float32', (2,), 'ndarray', 'float64', (1, 4), 'ndarray', 'float64', (1, 4))\nkinds drawn s array.array f ('ndarray', 'float32', (2,), 'ndarray', 'float64', (1, 4), 'ndarray', 'float64', (1, 4))\nkinds drawn s memoryview f ('ndarray', 'float32', (2,), 'ndarray', 'float64', (1, 4), 'ndarray', 'float64', (1, 4))\nkinds drawn s array.array d ('ndarray', 'float64', (2,), 'ndarray', 'float64', (1, 4), 'ndarray', 'float64', (1, 4))\nkinds drawn s array.array q ('ndarray', 'int64', (2,), 'ndarray', 'float64', (1, 4), 'ndarray', 'float64', (1, 4))\nkinds drawn s memoryview Q ('ndarray', 'uint64', (2,), 'ndarray', 'float64', (1, 4), 'ndarray', 'float64', (1, 4))\nkinds drawn color none alpha ('ndarray', 'float64', (1,), 'ndarray', 'float64', (0, 4), 'ndarray', 'float64', (0, 4))\nkinds drawn c none ('ndarray', 'float64', (1,), 'ndarray', 'float64', (0, 4), 'ndarray', 'float64', (0, 4))\nkinds drawn c none no points ('ndarray', 'float64', (1,), 'ndarray', 'float64', (0, 4), 'ndarray', 'float64', (0, 4))\nkinds drawn c none in list ('ndarray', 'float64', (1,), 'ndarray', 'float64', (2, 4), 'ndarray', 'float64', (2, 4))\nkinds drawn c red no points ('ndarray', 'float64', (1,), 'ndarray', 'float64', (1, 4), 'ndarray', 'float64', (1, 4))\nkinds drawn empty ('ndarray', 'float64', (1,), 'ndarray', 'float64', (1, 4), 'ndarray', 'float64', (1, 4))\nkinds drawn edge none ('ndarray', 'float64', (1,), 'ndarray', 'float64', (1, 4), 'ndarray', 'float64', (0, 4))\nkinds drawn edge black ('ndarray', 'float64', (1,), 'ndarray', 'float64', (1, 4), 'ndarray', 'float64', (1, 4))\nkinds drawn face none edge red ('ndarray', 'float64', (1,), 'ndarray', 'float64', (0, 4), 'ndarray', 'float64', (1, 4))\nkinds drawn edge none no points ('ndarray', 'float64', (1,), 'ndarray', 'float64', (1, 4), 'ndarray', 'float64', (0, 4))\nkinds drawn mapped ('ndarray', 'float64', (1,), 'ndarray', 'float64', (3, 4), 'ndarray', 'float64', (3, 4))\ngray strings array [[0.2, 0.2, 0.2, 1.0], [0.8, 0.8, 0.8, 1.0]] [[0.2, 0.2, 0.2, 1.0], [0.8, 0.8, 0.8, 1.0]]\nrgb tuple with dtype ('float64', [[0.0, 0.0], [1.0, 1.0]], [36.0], None, [[0.2, 0.4, 0.6, 1.0]], [[0.2, 0.4, 0.6, 1.0]])\nrgb tuple with dtype edge ('float64', [[0.0, 0.0], [1.0, 1.0]], [36.0], None, [[1.0, 0.0, 0.0, 1.0]], [[0.2, 0.4, 0.6, 1.0]])\n0-d gray string, drawn ('float64', [[0.0, 0.0]], [36.0], [0.3], [[0.0, 0.0, 0.0, 1.0]], [[0.0, 0.0, 0.0, 1.0]])\n0-d none: ValueError\ngray strings array-like, drawn ('float64', [[0.0, 0.0], [1.0, 1.0]], [36.0], None, [[0.2, 0.2, 0.2, 1.0], [0.8, 0.8, 0.8, 1.0]], [[0.2, 0.2, 0.2, 1.0], [0.8, 0.8, 0.8, 1.0]])\n";

test("scatter's PathCollection getters as Matplotlib's: offsets, sizes, mapped values, face and edge colors", () => {
  assert.equal(run([TEST + "mpl_scatter_getters_cases.py"]), expected);
});

test("scatter's defaults from rcParams: s is lines.markersize squared, edgecolors scatter.edgecolors (#4051)", () => {
  const code = [
    "import warnings",
    "import matplotlib.pyplot as plt",
    "plt.rcParams['lines.markersize'] = 10",
    "plt.rcParams['scatter.edgecolors'] = 'black'",
    "fig, ax = plt.subplots()",
    "pc = ax.scatter([1, 2], [3, 4])",
    "print(pc.get_sizes().tolist(), pc.get_edgecolors().tolist())",
    "pc = ax.scatter([1, 2], [3, 4], s=5, edgecolors='red')",
    "print(pc.get_sizes().tolist(), pc.get_edgecolors().tolist())",
    "with warnings.catch_warnings(record=True) as w:",
    "    warnings.simplefilter('always')",
    "    pc = ax.scatter([1], [2], marker='x', color='blue')",
    "print(pc.get_edgecolors().tolist(), len(w))",
  ].join("\n");
  assert.equal(run(["-c", code]),
    "[100.0] [[0.0, 0.0, 0.0, 1.0]]\n[5] [[1.0, 0.0, 0.0, 1.0]]\n[[0.0, 0.0, 1.0, 1.0]] 0\n");
});

test("scatter's rc defaults, review rows: color= and edge aliases win, 'FACE', Decimal, hollow, classic, drawing (#4051)", () => {
  const code = [
    "import io, re, warnings",
    "from decimal import Decimal",
    "import matplotlib.pyplot as plt",
    "warnings.simplefilter('ignore')",
    "def ec(**k):",
    "    return plt.scatter([1], [2], **k).get_edgecolors().tolist()",
    "def svg(fig):",
    "    b = io.StringIO(); fig.savefig(b, format='svg'); return b.getvalue()",
    "with plt.rc_context({'scatter.edgecolors': 'none'}):",
    "    print(ec(color='red'))",
    "with plt.rc_context({'scatter.edgecolors': 'black'}):",
    "    print(ec(color='red'), ec(c='blue', edgecolor='blue'), ec(c='blue', ec='blue'))",
    "with plt.rc_context({'scatter.edgecolors': 'FACE'}):",
    "    print(ec(c='red'))",
    "with plt.rc_context({'lines.markersize': Decimal('2.5')}):",
    "    print(plt.scatter([1], [2]).get_sizes().tolist())",
    "with plt.rc_context({'markers.fillstyle': 'none', 'scatter.edgecolors': 'black'}):",
    "    print(ec(c='red'))",
    "with plt.style.context('classic'):",
    "    plt.rcParams['lines.markersize'] = 10",
    "    plt.rcParams['scatter.edgecolors'] = 'red'",
    "    pc = plt.scatter([1], [2], c='black')",
    "    print(pc.get_sizes().tolist(), pc.get_edgecolors().tolist())",
    "with plt.rc_context({'scatter.edgecolors': '#ff000080'}):",
    "    fig, ax = plt.subplots(); ax.scatter([1, 2], [1, 2], c='blue', alpha=0.25, linewidths=4)",
    "    print(re.findall(r'<g ([^>]*)><circle [^>]*stroke=\"#ff0000\"', svg(fig)))",
    "with plt.rc_context({'scatter.edgecolors': 'red'}):",
    "    fig, ax = plt.subplots(); ax.scatter([1, 2], [1, 2], c=[0, 1], alpha=[0.25, 0.75])",
    "    print(re.findall(r'stroke=\"(rgba[^\"]*)\"', svg(fig)))",
    "with plt.rc_context({'lines.markersize': 0, 'scatter.edgecolors': 'none'}):",
    "    fig, ax = plt.subplots(); ax.scatter([1, 2], [1, 2], c='blue', marker='.')",
    "    print(re.findall(r' r=\"([^\"]*)\" fill=\"#0000ff\"', svg(fig)))",
    "with plt.rc_context({'lines.markersize': float('nan')}):",
    "    fig, ax = plt.subplots(); ax.scatter([1, 2], [1, 2], c='blue')",
    "    try:",
    "        svg(fig)",
    "    except ValueError:",
    "        print('ValueError')",
    "with warnings.catch_warnings(record=True) as w:",
    "    warnings.simplefilter('always')",
    "    plt.style.use({'lines.markersize': 10, 'scatter.edgecolors': 'black'})",
    "    print(len(w))",
  ].join("\n");
  assert.equal(run(["-c", code]), [
    "[[1.0, 0.0, 0.0, 1.0]]",
    "[[1.0, 0.0, 0.0, 1.0]] [[0.0, 0.0, 1.0, 1.0]] [[0.0, 0.0, 1.0, 1.0]]",
    "[[1.0, 0.0, 0.0, 1.0]]",
    "[6.25]",
    "[[1.0, 0.0, 0.0, 1.0]]",
    "[20] [[0.0, 0.0, 0.0, 1.0]]",
    "['fill-opacity=\"0.25098\" stroke-opacity=\"0.25098\"']",
    "['rgba(255, 0, 0, 0.25)', 'rgba(255, 0, 0, 0.75)']",
    "['0', '0']",
    "ValueError",
    "0",
    "",
  ].join("\n"));
});

test("scatter review round 2: edge color sequences through the aliases, line markers of NaN size, hollow markers (#4051)", () => {
  const code = [
    "import io, re, warnings",
    "import numpy as np",
    "import matplotlib.pyplot as plt",
    "def svg(fig):",
    "    b = io.StringIO(); fig.savefig(b, format='svg'); return b.getvalue()",
    "for k in [dict(edgecolor=['red', 'lime']), dict(ec=np.array([[1, 0, 0, 1], [0, 1, 0, 1.]])), dict(edgecolor=[])]:",
    "    fig, ax = plt.subplots()",
    "    pc = ax.scatter([1, 2], [1, 2], c='blue', **k)",
    "    print(pc.get_edgecolors().tolist(), re.findall(r'<circle [^>]*stroke=\"([^\"]*)\"', svg(fig)))",
    "for fmt in ('svg', 'png'):",
    "    fig, ax = plt.subplots(); ax.plot([1, 2], [1, 2], 'o-', color='blue', markersize=float('nan'))",
    "    b = io.BytesIO(); fig.savefig(b, format=fmt); print(fmt, len(b.getvalue()) > 0)",
    "with plt.rc_context({'markers.fillstyle': 'none'}):",
    "    with warnings.catch_warnings(record=True) as w:",
    "        warnings.simplefilter('always')",
    "        pc = plt.scatter([1], [2], c='blue', edgecolor='red')",
    "    print(pc.get_edgecolors().tolist(), [x.category.__name__ for x in w])",
    "fig, ax = plt.subplots()",
    "ax.scatter([1, 2], [1, 2], s=400, c=[0, 1], alpha=[0.25, 0.75], edgecolor=(1, 0, 0, 0.5), linewidths=4)",
    "print(re.findall(r'<circle [^>]*stroke=\"([^\"]*)\"', svg(fig)))",
  ].join("\n");
  assert.equal(run(["-c", code]), [
    "[[1.0, 0.0, 0.0, 1.0], [0.0, 1.0, 0.0, 1.0]] ['#ff0000', '#00ff00']",
    "[[1.0, 0.0, 0.0, 1.0], [0.0, 1.0, 0.0, 1.0]] ['#ff0000', '#00ff00']",
    "[] []",
    "svg True",
    "png True",
    "[[0.0, 0.0, 1.0, 1.0]] ['UserWarning']",
    "['rgba(255, 0, 0, 0.25)', 'rgba(255, 0, 0, 0.75)']",
    "",
  ].join("\n"));
});

test("scatter with points left out: each drawn point's face, edge, width, alpha and size at its own index (#4051)", () => {
  // (test/mpl_scatter_nan_alignment_cases.py; Matplotlib 3.11.1's output, CPython 3.14.10, NumPy 2.5.1: a NaN x or y
  // first, in the middle, last or twice, a NaN mapped value or size, with per-point sequences as many as the points
  // or fewer, cycled)
  assert.equal(run([TEST + "mpl_scatter_nan_alignment_cases.py"]), [
    "witness [(0, '#440154@1.00', 'none', 0, 150), (2, '#35b779@1.00', '#ff0000@1.00', 3.0, 150), (3, '#fde725@1.00', 'none', 0, 150)]",
    "witness colors [(0, '#0000ff@1.00', 'none', 0, 150), (2, '#0000ff@1.00', '#ff0000@1.00', 3.0, 150), (3, '#0000ff@1.00', 'none', 0, 150)]",
    "none x mapped [(0, '#440154@0.10', '#ff0000@0.10', 1.0, 100), (1, '#3b528b@0.30', '#00ff00@0.30', 2.0, 200), (2, '#21918c@0.50', '#0000ff@0.50', 3.0, 300), (3, '#5ec962@0.70', '#000000@0.70', 4.0, 400), (4, '#fde725@0.90', '#008000@0.90', 5.0, 500)]",
    "none x colors cycled [(0, '#0000ff@1.00', '#ff0000@1.00', 1.0, 36), (1, '#0000ff@1.00', '#00ff00@1.00', 2.0, 36), (2, '#0000ff@1.00', '#000000@1.00', 1.0, 36), (3, '#0000ff@1.00', '#ff0000@1.00', 2.0, 36), (4, '#0000ff@1.00', '#00ff00@1.00', 1.0, 36)]",
    "first x mapped [(1, '#440154@0.30', '#00ff00@0.30', 2.0, 200), (2, '#31688e@0.50', '#0000ff@0.50', 3.0, 300), (3, '#35b779@0.70', '#000000@0.70', 4.0, 400), (4, '#fde725@0.90', '#008000@0.90', 5.0, 500)]",
    "first x colors cycled [(1, '#0000ff@1.00', '#00ff00@1.00', 2.0, 36), (2, '#0000ff@1.00', '#000000@1.00', 1.0, 36), (3, '#0000ff@1.00', '#ff0000@1.00', 2.0, 36), (4, '#0000ff@1.00', '#00ff00@1.00', 1.0, 36)]",
    "first y mapped [(1, '#440154@0.30', '#00ff00@0.30', 2.0, 200), (2, '#31688e@0.50', '#0000ff@0.50', 3.0, 300), (3, '#35b779@0.70', '#000000@0.70', 4.0, 400), (4, '#fde725@0.90', '#008000@0.90', 5.0, 500)]",
    "first y colors cycled [(1, '#0000ff@1.00', '#00ff00@1.00', 2.0, 36), (2, '#0000ff@1.00', '#000000@1.00', 1.0, 36), (3, '#0000ff@1.00', '#ff0000@1.00', 2.0, 36), (4, '#0000ff@1.00', '#00ff00@1.00', 1.0, 36)]",
    "middle x mapped [(0, '#440154@0.10', '#ff0000@0.10', 1.0, 100), (1, '#3b528b@0.30', '#00ff00@0.30', 2.0, 200), (3, '#5ec962@0.70', '#000000@0.70', 4.0, 400), (4, '#fde725@0.90', '#008000@0.90', 5.0, 500)]",
    "middle x colors cycled [(0, '#0000ff@1.00', '#ff0000@1.00', 1.0, 36), (1, '#0000ff@1.00', '#00ff00@1.00', 2.0, 36), (3, '#0000ff@1.00', '#ff0000@1.00', 2.0, 36), (4, '#0000ff@1.00', '#00ff00@1.00', 1.0, 36)]",
    "middle x mapped cycled [(0, '#440154@1.00', '#ff0000@1.00', 1.0, 36), (1, '#3b528b@1.00', '#00ff00@1.00', 2.0, 36), (3, '#5ec962@1.00', '#00ff00@1.00', 1.0, 36), (4, '#fde725@1.00', '#ff0000@1.00', 2.0, 36)]",
    "middle x colors [(0, '#ff0000@0.10', '#0000ff@0.10', 1.0, 100), (1, '#00ff00@0.30', '#ff0000@0.30', 2.0, 200), (3, '#000000@0.70', '#008000@0.70', 4.0, 400), (4, '#008000@0.90', '#000000@0.90', 5.0, 500)]",
    "middle y mapped [(0, '#440154@0.10', '#ff0000@0.10', 1.0, 100), (1, '#3b528b@0.30', '#00ff00@0.30', 2.0, 200), (3, '#5ec962@0.70', '#000000@0.70', 4.0, 400), (4, '#fde725@0.90', '#008000@0.90', 5.0, 500)]",
    "middle y colors cycled [(0, '#0000ff@1.00', '#ff0000@1.00', 1.0, 36), (1, '#0000ff@1.00', '#00ff00@1.00', 2.0, 36), (3, '#0000ff@1.00', '#ff0000@1.00', 2.0, 36), (4, '#0000ff@1.00', '#00ff00@1.00', 1.0, 36)]",
    "middle y mapped cycled [(0, '#440154@1.00', '#ff0000@1.00', 1.0, 36), (1, '#3b528b@1.00', '#00ff00@1.00', 2.0, 36), (3, '#5ec962@1.00', '#00ff00@1.00', 1.0, 36), (4, '#fde725@1.00', '#ff0000@1.00', 2.0, 36)]",
    "middle y colors [(0, '#ff0000@0.10', '#0000ff@0.10', 1.0, 100), (1, '#00ff00@0.30', '#ff0000@0.30', 2.0, 200), (3, '#000000@0.70', '#008000@0.70', 4.0, 400), (4, '#008000@0.90', '#000000@0.90', 5.0, 500)]",
    "last x mapped [(0, '#440154@0.10', '#ff0000@0.10', 1.0, 100), (1, '#31688e@0.30', '#00ff00@0.30', 2.0, 200), (2, '#35b779@0.50', '#0000ff@0.50', 3.0, 300), (3, '#fde725@0.70', '#000000@0.70', 4.0, 400)]",
    "last x colors cycled [(0, '#0000ff@1.00', '#ff0000@1.00', 1.0, 36), (1, '#0000ff@1.00', '#00ff00@1.00', 2.0, 36), (2, '#0000ff@1.00', '#000000@1.00', 1.0, 36), (3, '#0000ff@1.00', '#ff0000@1.00', 2.0, 36)]",
    "last y mapped [(0, '#440154@0.10', '#ff0000@0.10', 1.0, 100), (1, '#31688e@0.30', '#00ff00@0.30', 2.0, 200), (2, '#35b779@0.50', '#0000ff@0.50', 3.0, 300), (3, '#fde725@0.70', '#000000@0.70', 4.0, 400)]",
    "last y colors cycled [(0, '#0000ff@1.00', '#ff0000@1.00', 1.0, 36), (1, '#0000ff@1.00', '#00ff00@1.00', 2.0, 36), (2, '#0000ff@1.00', '#000000@1.00', 1.0, 36), (3, '#0000ff@1.00', '#ff0000@1.00', 2.0, 36)]",
    "two x mapped [(0, '#440154@0.10', '#ff0000@0.10', 1.0, 100), (2, '#21918c@0.50', '#0000ff@0.50', 3.0, 300), (4, '#fde725@0.90', '#008000@0.90', 5.0, 500)]",
    "two x colors cycled [(0, '#0000ff@1.00', '#ff0000@1.00', 1.0, 36), (2, '#0000ff@1.00', '#000000@1.00', 1.0, 36), (4, '#0000ff@1.00', '#00ff00@1.00', 1.0, 36)]",
    "two x mapped cycled [(0, '#440154@1.00', '#ff0000@1.00', 1.0, 36), (2, '#21918c@1.00', '#ff0000@1.00', 3.0, 36), (4, '#fde725@1.00', '#ff0000@1.00', 2.0, 36)]",
    "two x colors [(0, '#ff0000@0.10', '#0000ff@0.10', 1.0, 100), (2, '#0000ff@0.50', '#00ff00@0.50', 3.0, 300), (4, '#008000@0.90', '#000000@0.90', 5.0, 500)]",
    "two y mapped [(0, '#440154@0.10', '#ff0000@0.10', 1.0, 100), (2, '#21918c@0.50', '#0000ff@0.50', 3.0, 300), (4, '#fde725@0.90', '#008000@0.90', 5.0, 500)]",
    "two y colors cycled [(0, '#0000ff@1.00', '#ff0000@1.00', 1.0, 36), (2, '#0000ff@1.00', '#000000@1.00', 1.0, 36), (4, '#0000ff@1.00', '#00ff00@1.00', 1.0, 36)]",
    "two y mapped cycled [(0, '#440154@1.00', '#ff0000@1.00', 1.0, 36), (2, '#21918c@1.00', '#ff0000@1.00', 3.0, 36), (4, '#fde725@1.00', '#ff0000@1.00', 2.0, 36)]",
    "two y colors [(0, '#ff0000@0.10', '#0000ff@0.10', 1.0, 100), (2, '#0000ff@0.50', '#00ff00@0.50', 3.0, 300), (4, '#008000@0.90', '#000000@0.90', 5.0, 500)]",
    "nan c [(0, '#440154@1.00', '#ff0000@1.00', 2.0, 36), (2, '#21918c@1.00', '#0000ff@1.00', 2.0, 36), (3, '#5ec962@1.00', '#000000@1.00', 2.0, 36), (4, '#fde725@1.00', '#008000@1.00', 2.0, 36)]",
    "nan s [(0, '#440154@1.00', '#ff0000@1.00', 2.0, 100), (2, '#21918c@1.00', '#0000ff@1.00', 2.0, 300), (3, '#5ec962@1.00', '#000000@1.00', 2.0, 400), (4, '#fde725@1.00', '#008000@1.00', 2.0, 500)]",
    "",
  ].join("\n"));
});
