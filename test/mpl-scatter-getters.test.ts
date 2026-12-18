import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// What scatter returns, read back through PathCollection's getters (test/mpl_scatter_getters_cases.py), against what
// Matplotlib 3.11.1 printed for the same program (CPython 3.14.10, NumPy 2.5.1): get_offsets, get_sizes, get_array,
// get_facecolors and get_edgecolors for default, given, listed, single, 'none' and mapped colors (masked values, a
// changed norm), alpha (one, or per point, its count checked against listed colors, buffers), a 0-d string array of
// a number, edges, buffer sizes, negative sizes, a named color cycle and set_offsets; and the sizes' type, dtype and
// shape and the colors', edges given apart from the faces too, which .tolist() hides (float32 buffer sizes, (0, 4)
// for 'none').
const TEST = __dirname + "/../../test/";
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });
const expected = "default ('float64', [[1.0, 3.0], [2.0, 4.0]], [36.0], None, [[0.121569, 0.466667, 0.705882, 1.0]], [[0.121569, 0.466667, 0.705882, 1.0]])\ns scalar ('float64', [[1.0, 3.0], [2.0, 4.0]], [20], None, [[1.0, 0.498039, 0.054902, 1.0]], [[1.0, 0.498039, 0.054902, 1.0]])\ns list ('float64', [[1.0, 3.0], [2.0, 4.0]], [10, 20], None, [[0.172549, 0.627451, 0.172549, 1.0]], [[0.172549, 0.627451, 0.172549, 1.0]])\ns floats ('float64', [[1.0, 3.0], [2.0, 4.0]], [4.5, 9.0], None, [[0.839216, 0.152941, 0.156863, 1.0]], [[0.839216, 0.152941, 0.156863, 1.0]])\ncolor name ('float64', [[1.0, 3.0], [2.0, 4.0]], [36.0], None, [[1.0, 0.0, 0.0, 1.0]], [[1.0, 0.0, 0.0, 1.0]])\ncolor hex ('float64', [[1.0, 3.0]], [36.0], None, [[0.0, 1.0, 0.0, 0.501961]], [[0.0, 1.0, 0.0, 0.501961]])\nc colors ('float64', [[1.0, 3.0], [2.0, 4.0]], [36.0], None, [[1.0, 0.0, 0.0, 1.0], [0.0, 0.0, 1.0, 1.0]], [[1.0, 0.0, 0.0, 1.0], [0.0, 0.0, 1.0, 1.0]])\nc rgb rows ('float64', [[1.0, 3.0], [2.0, 4.0]], [36.0], None, [[1.0, 0.0, 0.0, 1.0], [0.0, 0.0, 1.0, 1.0]], [[1.0, 0.0, 0.0, 1.0], [0.0, 0.0, 1.0, 1.0]])\nalpha ('float64', [[1.0, 1.0]], [36.0], None, [[1.0, 0.0, 0.0, 0.5]], [[1.0, 0.0, 0.0, 0.5]])\nedge ('float64', [[1.0, 1.0]], [36.0], None, [[1.0, 0.0, 0.0, 1.0]], [[0.0, 0.0, 0.0, 1.0]])\nedge alpha ('float64', [[1.0, 1.0]], [36.0], None, [[1.0, 0.0, 0.0, 0.25]], [[0.0, 0.0, 0.0, 0.25]])\nint arrays ('float64', [[1.0, 3.0], [2.0, 4.0]], [36.0], None, [[0.580392, 0.403922, 0.741176, 1.0]], [[0.580392, 0.403922, 0.741176, 1.0]])\nempty ('float64', [], [36.0], None, [[0.54902, 0.337255, 0.294118, 1.0]], [[0.54902, 0.337255, 0.294118, 1.0]])\nmapped, drawn ('float64', [[1.0, 1.0], [2.0, 2.0], [3.0, 3.0]], [36.0], [1.0, 2.0, 3.0], [[0.267004, 0.004874, 0.329415, 1.0], [0.127568, 0.566949, 0.550556, 1.0], [0.993248, 0.906157, 0.143936, 1.0]], [[0.267004, 0.004874, 0.329415, 1.0], [0.127568, 0.566949, 0.550556, 1.0], [0.993248, 0.906157, 0.143936, 1.0]])\nmapped gray alpha, drawn ('float64', [[1.0, 1.0], [2.0, 2.0]], [36.0], [0.0, 10.0], [[0.0, 0.0, 0.0, 0.5], [1.0, 1.0, 1.0, 0.5]], [[0.0, 0.0, 0.0, 0.5], [1.0, 1.0, 1.0, 0.5]])\nset_offsets ('float64', [[5.0, 6.0], [7.0, 8.0]], [36.0], None, [[0.121569, 0.466667, 0.705882, 1.0]], [[0.121569, 0.466667, 0.705882, 1.0]])\npyplot ('float64', [[0.5, 1.5]], [50], None, [[0.0, 0.5, 0.0, 1.0]], [[0.0, 0.5, 0.0, 1.0]])\nset_offsets 3 columns ('float64', [[5.0, 6.0], [7.0, 8.0]], [36.0], None, [[0.121569, 0.466667, 0.705882, 1.0]], [[0.121569, 0.466667, 0.705882, 1.0]])\nc single name ('float64', [[1.0, 3.0], [2.0, 4.0]], [36.0], None, [[0.0, 0.5, 0.0, 1.0]], [[0.0, 0.5, 0.0, 1.0]])\nc one-item list ('float64', [[1.0, 3.0], [2.0, 4.0]], [36.0], None, [[0.0, 0.5, 0.0, 1.0]], [[0.0, 0.5, 0.0, 1.0]])\nc one rgb row ('float64', [[1.0, 3.0], [2.0, 4.0]], [36.0], None, [[0.2, 0.3, 0.4, 1.0]], [[0.2, 0.3, 0.4, 1.0]])\nc red no points ('float64', [], [36.0], None, [[1.0, 0.0, 0.0, 1.0]], [[1.0, 0.0, 0.0, 1.0]])\ncolor none alpha ('float64', [[1.0, 3.0], [2.0, 4.0]], [36.0], None, [], [])\nc none ('float64', [[1.0, 3.0], [2.0, 4.0]], [36.0], None, [], [])\nalpha per point colors ('float64', [[1.0, 3.0], [2.0, 4.0]], [36.0], None, [[1.0, 0.0, 0.0, 0.2], [0.0, 0.0, 1.0, 0.7]], [[1.0, 0.0, 0.0, 0.2], [0.0, 0.0, 1.0, 0.7]])\ns array.array ('float64', [[1.0, 3.0], [2.0, 4.0]], [5.25, 7.5], None, [[0.121569, 0.466667, 0.705882, 1.0]], [[0.121569, 0.466667, 0.705882, 1.0]])\ns memoryview ('float64', [[1.0, 3.0], [2.0, 4.0]], [5.25, 7.5], None, [[1.0, 0.498039, 0.054902, 1.0]], [[1.0, 0.498039, 0.054902, 1.0]])\nmasked rows [[0.267004, 0.004874, 0.329415, 1.0], [0.0, 0.0, 0.0, 0.0]] [[0.267004, 0.004874, 0.329415, 1.0], [0.0, 0.0, 0.0, 0.0]]\nlog masked alpha [[0.0, 0.0, 0.0, 0.0], [0.993248, 0.906157, 0.143936, 0.4]] [[0.0, 0.0, 0.0, 0.0], [0.993248, 0.906157, 0.143936, 0.4]]\nmapped edge alpha [[1.0, 0.0, 0.0, 0.2], [1.0, 0.0, 0.0, 0.7]]\nnorm changed [[0.0, 0.0, 0.0, 1.0], [0.501961, 0.501961, 0.501961, 1.0]] (0.0, 2.0)\ncycle by name ('float64', [[1.0, 2.0]], [36.0], None, [[0.0, 0.5, 0.0, 1.0]], [[0.0, 0.5, 0.0, 1.0]])\ns array.array q ('float64', [[1.0, 3.0], [2.0, 4.0]], [5, 7], None, [[0.121569, 0.466667, 0.705882, 1.0]], [[0.121569, 0.466667, 0.705882, 1.0]])\ns array.array Q ('float64', [[1.0, 3.0], [2.0, 4.0]], [5, 7], None, [[1.0, 0.498039, 0.054902, 1.0]], [[1.0, 0.498039, 0.054902, 1.0]])\nc list changed after ('float64', [[1.0, 3.0], [2.0, 4.0]], [36.0], None, [[1.0, 0.0, 0.0, 1.0], [0.0, 0.0, 1.0, 1.0]], [[1.0, 0.0, 0.0, 1.0], [0.0, 0.0, 1.0, 1.0]])\nC0 after context ('float64', [[1.0, 2.0]], [36.0], None, [[0.0, 0.5, 0.0, 1.0]], [[1.0, 0.0, 0.0, 1.0]])\ntransparent black alpha ('float64', [[1.0, 3.0], [2.0, 4.0]], [36.0], None, [[0.0, 0.0, 0.0, 0.5], [1.0, 0.0, 0.0, 0.5]], [[0.0, 0.0, 0.0, 0.5], [1.0, 0.0, 0.0, 0.5]])\ntransparent name alpha ('float64', [[1.0, 2.0]], [36.0], None, [[0.0, 0.0, 0.0, 0.3]], [[0.0, 0.0, 0.0, 0.3]])\nmapped nan x [[0.0, 0.0, 0.0, 0.5], [0.0, 0.0, 0.0, 0.0], [1.0, 1.0, 1.0, 0.5]]\nmapped nan size [[0.0, 0.0, 0.0, 1.0], [0.0, 0.0, 0.0, 0.0], [1.0, 1.0, 1.0, 1.0]]\nlisted transparent alpha [[0.0, 0.0, 0.0, 0.4], [1.0, 0.0, 0.0, 0.7]]\nmarker x edgecolors ('float64', [[1.0, 2.0]], [36.0], None, [[1.0, 0.0, 0.0, 1.0]], [[1.0, 0.0, 0.0, 1.0]])\nmarker + edgecolors none ('float64', [[1.0, 2.0]], [36.0], None, [[1.0, 0.0, 0.0, 1.0]], [[1.0, 0.0, 0.0, 1.0]])\nmarker o edgecolors ('float64', [[1.0, 2.0]], [36.0], None, [[1.0, 0.0, 0.0, 1.0]], [[0.0, 0.0, 1.0, 1.0]])\nalpha-aware colormap [[1.0, 0.0, 0.0, 0.4], [1.0, 0.0, 0.0, 0.4]] [[1.0, 0.0, 0.0, 0.4], [1.0, 0.0, 0.0, 0.4]]\nsizes kept [5, 7] [5.0, 7.0] uint64 [5, 7]\nc none in list alpha ('float64', [[1.0, 3.0], [2.0, 4.0]], [36.0], None, [[0.0, 0.0, 0.0, 0.5], [0.0, 0.0, 0.0, 0.5]], [[0.0, 0.0, 0.0, 0.5], [0.0, 0.0, 0.0, 0.5]])\nmarker asterisk tuple ('float64', [[1.0, 2.0]], [36.0], None, [[1.0, 0.0, 0.0, 1.0]], [[1.0, 0.0, 0.0, 1.0]])\nrc scatter.marker x ('float64', [[1.0, 2.0]], [36.0], None, [[1.0, 0.0, 0.0, 1.0]], [[1.0, 0.0, 0.0, 1.0]])\nmarker x edgecolors list ('float64', [[1.0, 2.0]], [36.0], None, [[1.0, 0.0, 0.0, 1.0]], [[1.0, 0.0, 0.0, 1.0]])\nmarker star tuple ('float64', [[1.0, 2.0]], [36.0], None, [[1.0, 0.0, 0.0, 1.0]], [[0.0, 0.0, 1.0, 1.0]])\nunfilled warning [\"You passed an edgecolor/edgecolors ('blue') for an unfilled marker ('+').  Matplotlib is ignoring the edgecolor in favor of the facecolor.  This behavior may change in the future.\"]\nplotnonfinite [[0.0, 0.0, 0.0, 1.0], [0.501961, 0.501961, 0.501961, 1.0], [1.0, 1.0, 1.0, 1.0]]\ncolormap own call on left out [[0.0, 1.0, 0.0, 1.0], [0.0, 1.0, 0.0, 1.0], [0.0, 1.0, 0.0, 1.0]]\nalpha list subclass ('float64', [[1.0, 3.0], [2.0, 4.0]], [36.0], None, [[1.0, 0.0, 0.0, 0.25], [1.0, 0.0, 0.0, 0.75]], [[1.0, 0.0, 0.0, 0.25], [1.0, 0.0, 0.0, 0.75]])\nalpha memoryview ('float64', [[1.0, 3.0], [2.0, 4.0]], [36.0], None, [[1.0, 0.0, 0.0, 0.25], [1.0, 0.0, 0.0, 0.75]], [[1.0, 0.0, 0.0, 0.25], [1.0, 0.0, 0.0, 0.75]])\nplotnonfinite scaling [[0.0, 0.0, 0.0, 1.0], [1.0, 1.0, 1.0, 1.0], [0.501961, 0.501961, 0.501961, 1.0]] [[0.0, 0.0, 0.0, 1.0], [1.0, 1.0, 1.0, 1.0], [0.501961, 0.501961, 0.501961, 1.0]]\ncolormap own call data [[0.0, 0.0, 1.0, 1.0], [0.0, 0.0, 1.0, 1.0], [0.0, 0.0, 1.0, 1.0]] [[0.0, 0.0, 1.0, 1.0], [0.0, 0.0, 1.0, 1.0], [0.0, 0.0, 1.0, 1.0]]\nmapped alpha memoryview [[0.0, 0.0, 0.0, 0.25], [1.0, 1.0, 1.0, 0.75]] [[0.0, 0.0, 0.0, 0.25], [1.0, 1.0, 1.0, 0.75]]\nalpha array changed [[0.0, 0.0, 0.0, 0.5], [1.0, 1.0, 1.0, 0.75]] [[0.0, 0.0, 0.0, 0.5], [1.0, 1.0, 1.0, 0.75]] [[1.0, 0.0, 0.0, 0.5], [1.0, 0.0, 0.0, 0.75]] [[1.0, 0.0, 0.0, 0.5], [1.0, 0.0, 0.0, 0.75]]\nalpha buffer changed [[1.0, 0.0, 0.0, 0.5], [1.0, 0.0, 0.0, 0.75]] [[1.0, 0.0, 0.0, 0.5], [1.0, 0.0, 0.0, 0.75]] [[0.0, 0.0, 0.0, 0.5], [1.0, 1.0, 1.0, 0.75]] [[0.0, 0.0, 0.0, 0.5], [1.0, 1.0, 1.0, 0.75]]\nalpha column array [[0.0, 0.0, 0.0, 0.25], [1.0, 1.0, 1.0, 0.75]] [[0.0, 0.0, 0.0, 0.25], [1.0, 1.0, 1.0, 0.75]]\nalpha nested list [[0.0, 0.0, 0.0, 0.25], [1.0, 1.0, 1.0, 0.75]] [[0.0, 0.0, 0.0, 0.25], [1.0, 1.0, 1.0, 0.75]]\nalpha float32 to the colormap [[0.0, 1.0, 0.0, 0.25], [1.0, 1.0, 1.0, 0.75]] [[0.0, 1.0, 0.0, 0.25], [1.0, 1.0, 1.0, 0.75]]\nplotnonfinite all positions [[0.0, 0.0, 0.0, 1.0], [1.0, 1.0, 1.0, 1.0]] [[0.0, 0.0, 0.0, 1.0], [1.0, 1.0, 1.0, 1.0]]\n2-D x y [[1.0, 3.0], [2.0, 4.0]] [[1.0, 3.0], [2.0, 4.0]] [10, 20]\nshaped sizes [10, 20] [10] [0.0, 0.0, 0.0, 0.0] [[1.0, 5.0], [2.0, 6.0], [3.0, 7.0], [4.0, 8.0]] [5, 6, 7, 8]\nragged x ValueError\nragged s ValueError\nunequal x y ValueError\ns too long ValueError\ns empty ValueError\ns strings ValueError\ns iterator ValueError\none size exported []\ncolormap own call log masked [[0.0, 0.0, 1.0, 1.0], [0.0, 0.0, 1.0, 1.0], [0.0, 0.0, 1.0, 1.0]] [[0.0, 0.0, 0.0, 1.0], [1.0, 1.0, 1.0, 1.0], [0.5, 0.5, 0.5, 1.0], [1.0, 1.0, 1.0, 1.0]]\ncolormap own call masked kept [[0.0, 0.0, 0.0, 0.0], [0.0, 0.0, 0.0, 0.0]] [[0.0, 0.0, 0.0, 0.0], [0.0, 0.0, 0.0, 0.0]] [[1.0, 0.0, 0.0, 1.0]] [[1.0, 0.0, 0.0, 1.0]] [[1.0, 0.0, 0.0, 1.0]] [[1.0, 0.0, 0.0, 1.0]]\ncolormap own call masked forwarded [[0.0, 0.0, 0.0, 0.0], [0.0, 0.0, 0.0, 0.0]] [[0.0, 0.0, 0.0, 0.0], [0.0, 0.0, 0.0, 0.0]] [[0.0, 0.0, 0.0, 0.0], [0.0, 0.0, 0.0, 0.0]] [[0.0, 0.0, 0.0, 0.0], [0.0, 0.0, 0.0, 0.0]] [[1.0, 0.0, 0.0, 1.0]] [[1.0, 0.0, 0.0, 1.0]]\ngetters write through 9.0 9\nkinds default ('ndarray', 'float64', (1,), 'ndarray', 'float64', (1, 4), 'ndarray', 'float64', (1, 4))\nkinds s scalar ('ndarray', 'int64', (1,), 'ndarray', 'float64', (1, 4), 'ndarray', 'float64', (1, 4))\nkinds s list ('ndarray', 'int64', (2,), 'ndarray', 'float64', (1, 4), 'ndarray', 'float64', (1, 4))\nkinds s float32 array ('ndarray', 'float32', (2,), 'ndarray', 'float64', (1, 4), 'ndarray', 'float64', (1, 4))\nkinds s array.array f ('ndarray', 'float32', (2,), 'ndarray', 'float64', (1, 4), 'ndarray', 'float64', (1, 4))\nkinds s memoryview f ('ndarray', 'float32', (2,), 'ndarray', 'float64', (1, 4), 'ndarray', 'float64', (1, 4))\nkinds s array.array d ('ndarray', 'float64', (2,), 'ndarray', 'float64', (1, 4), 'ndarray', 'float64', (1, 4))\nkinds s array.array q ('ndarray', 'int64', (2,), 'ndarray', 'float64', (1, 4), 'ndarray', 'float64', (1, 4))\nkinds s memoryview Q ('ndarray', 'uint64', (2,), 'ndarray', 'float64', (1, 4), 'ndarray', 'float64', (1, 4))\nkinds color none alpha ('ndarray', 'float64', (1,), 'ndarray', 'float64', (0, 4), 'ndarray', 'float64', (0, 4))\nkinds c none ('ndarray', 'float64', (1,), 'ndarray', 'float64', (0, 4), 'ndarray', 'float64', (0, 4))\nkinds c none no points ('ndarray', 'float64', (1,), 'ndarray', 'float64', (0, 4), 'ndarray', 'float64', (0, 4))\nkinds c none in list ('ndarray', 'float64', (1,), 'ndarray', 'float64', (2, 4), 'ndarray', 'float64', (2, 4))\nkinds c red no points ('ndarray', 'float64', (1,), 'ndarray', 'float64', (1, 4), 'ndarray', 'float64', (1, 4))\nkinds empty ('ndarray', 'float64', (1,), 'ndarray', 'float64', (1, 4), 'ndarray', 'float64', (1, 4))\nkinds edge none ('ndarray', 'float64', (1,), 'ndarray', 'float64', (1, 4), 'ndarray', 'float64', (0, 4))\nkinds edge black ('ndarray', 'float64', (1,), 'ndarray', 'float64', (1, 4), 'ndarray', 'float64', (1, 4))\nkinds face none edge red ('ndarray', 'float64', (1,), 'ndarray', 'float64', (0, 4), 'ndarray', 'float64', (1, 4))\nkinds edge none no points ('ndarray', 'float64', (1,), 'ndarray', 'float64', (1, 4), 'ndarray', 'float64', (0, 4))\nkinds drawn default ('ndarray', 'float64', (1,), 'ndarray', 'float64', (1, 4), 'ndarray', 'float64', (1, 4))\nkinds drawn s scalar ('ndarray', 'int64', (1,), 'ndarray', 'float64', (1, 4), 'ndarray', 'float64', (1, 4))\nkinds drawn s list ('ndarray', 'int64', (2,), 'ndarray', 'float64', (1, 4), 'ndarray', 'float64', (1, 4))\nkinds drawn s float32 array ('ndarray', 'float32', (2,), 'ndarray', 'float64', (1, 4), 'ndarray', 'float64', (1, 4))\nkinds drawn s array.array f ('ndarray', 'float32', (2,), 'ndarray', 'float64', (1, 4), 'ndarray', 'float64', (1, 4))\nkinds drawn s memoryview f ('ndarray', 'float32', (2,), 'ndarray', 'float64', (1, 4), 'ndarray', 'float64', (1, 4))\nkinds drawn s array.array d ('ndarray', 'float64', (2,), 'ndarray', 'float64', (1, 4), 'ndarray', 'float64', (1, 4))\nkinds drawn s array.array q ('ndarray', 'int64', (2,), 'ndarray', 'float64', (1, 4), 'ndarray', 'float64', (1, 4))\nkinds drawn s memoryview Q ('ndarray', 'uint64', (2,), 'ndarray', 'float64', (1, 4), 'ndarray', 'float64', (1, 4))\nkinds drawn color none alpha ('ndarray', 'float64', (1,), 'ndarray', 'float64', (0, 4), 'ndarray', 'float64', (0, 4))\nkinds drawn c none ('ndarray', 'float64', (1,), 'ndarray', 'float64', (0, 4), 'ndarray', 'float64', (0, 4))\nkinds drawn c none no points ('ndarray', 'float64', (1,), 'ndarray', 'float64', (0, 4), 'ndarray', 'float64', (0, 4))\nkinds drawn c none in list ('ndarray', 'float64', (1,), 'ndarray', 'float64', (2, 4), 'ndarray', 'float64', (2, 4))\nkinds drawn c red no points ('ndarray', 'float64', (1,), 'ndarray', 'float64', (1, 4), 'ndarray', 'float64', (1, 4))\nkinds drawn empty ('ndarray', 'float64', (1,), 'ndarray', 'float64', (1, 4), 'ndarray', 'float64', (1, 4))\nkinds drawn edge none ('ndarray', 'float64', (1,), 'ndarray', 'float64', (1, 4), 'ndarray', 'float64', (0, 4))\nkinds drawn edge black ('ndarray', 'float64', (1,), 'ndarray', 'float64', (1, 4), 'ndarray', 'float64', (1, 4))\nkinds drawn face none edge red ('ndarray', 'float64', (1,), 'ndarray', 'float64', (0, 4), 'ndarray', 'float64', (1, 4))\nkinds drawn edge none no points ('ndarray', 'float64', (1,), 'ndarray', 'float64', (1, 4), 'ndarray', 'float64', (0, 4))\nkinds drawn mapped ('ndarray', 'float64', (1,), 'ndarray', 'float64', (3, 4), 'ndarray', 'float64', (3, 4))\nalpha count ValueError The number of colors must match the number of alpha values if there are more than one of each.\nalpha count ValueError The number of colors must match the number of alpha values if there are more than one of each.\nalpha count ValueError The number of colors must match the number of alpha values if there are more than one of each.\nalpha count ValueError The number of colors must match the number of alpha values if there are more than one of each.\nalpha count [[1.0, 0.0, 0.0, 0.25], [0.0, 0.0, 1.0, 0.75]]\nalpha count [[1.0, 0.0, 0.0, 0.25], [1.0, 0.0, 0.0, 0.75]]\nalpha count [[1.0, 0.0, 0.0, 0.25], [1.0, 0.0, 0.0, 0.5], [1.0, 0.0, 0.0, 0.75]]\nalpha checked [[1.0, 0.0, 0.0, 0.5]]\nalpha checked [[0.25, 0.25, 0.25, 0.2], [0.75, 0.75, 0.75, 0.8]]\nalpha checked ValueError The number of colors mus\nalpha checked TypeError \nalpha checked ValueError The number of colors mus\nalpha checked ValueError zero-size array to reduc\nalpha checked ValueError alpha must be between 0 \nalpha checked TypeError alpha must be numeric or\nalpha checked TypeError alpha must be numeric or\nalpha buffer [[1.0, 0.0, 0.0, 0.25], [0.0, 0.0, 1.0, 0.75]]\nalpha buffer [[1.0, 0.0, 0.0, 0.0], [0.0, 0.0, 1.0, 1.0]]\nc 0-d number string [0.25] [[0.267004, 0.004874, 0.329415, 0.25]]\nc 0-d number string [0.25] [[0.267004, 0.004874, 0.329415, 1.0]]\nc np.str_ gray None [[0.25, 0.25, 0.25, 1.0]]\nc np.str_ gray None [[0.75, 0.75, 0.75, 1.0]]\nc np.str_ name, 2 points [[1.0, 0.0, 0.0, 1.0]]\ns negative ('float64', [[1.0, 3.0], [2.0, 4.0]], [1, -1], None, [[1.0, 0.0, 0.0, 1.0]], [[1.0, 0.0, 0.0, 1.0]])\ns negative scalar ('float64', [[1.0, 3.0], [2.0, 4.0]], [-1], None, [[0.0, 0.0, 1.0, 1.0]], [[0.0, 0.0, 1.0, 1.0]])\ngray strings array [[0.2, 0.2, 0.2, 1.0], [0.8, 0.8, 0.8, 1.0]] [[0.2, 0.2, 0.2, 1.0], [0.8, 0.8, 0.8, 1.0]]\nrgb tuple with dtype ('float64', [[0.0, 0.0], [1.0, 1.0]], [36.0], None, [[0.2, 0.4, 0.6, 1.0]], [[0.2, 0.4, 0.6, 1.0]])\nrgb tuple with dtype edge ('float64', [[0.0, 0.0], [1.0, 1.0]], [36.0], None, [[1.0, 0.0, 0.0, 1.0]], [[0.2, 0.4, 0.6, 1.0]])\n0-d gray string, drawn ('float64', [[0.0, 0.0]], [36.0], [0.3], [[0.0, 0.0, 0.0, 1.0]], [[0.0, 0.0, 0.0, 1.0]])\n0-d none: ValueError\ngray strings array-like, drawn ('float64', [[0.0, 0.0], [1.0, 1.0]], [36.0], None, [[0.2, 0.2, 0.2, 1.0], [0.8, 0.8, 0.8, 1.0]], [[0.2, 0.2, 0.2, 1.0], [0.8, 0.8, 0.8, 1.0]])\n";

test("scatter's PathCollection getters as Matplotlib's: offsets, sizes, mapped values, face and edge colors", () => {
  assert.equal(run([TEST + "mpl_scatter_getters_cases.py"]), expected);
});

test("scatter with a negative size: made, the negative point not drawn, as matplotlib's", () => {
  const svg = run(["-c", "import matplotlib.pyplot as plt, io\nplt.scatter([1, 2], [3, 4], s=[1, -1], color='r')\n"
    + "plt.scatter([1, 2], [3, 4], s=-1, color='b')\nb = io.StringIO()\nplt.savefig(b, format='svg')\nprint(b.getvalue())"]);
  assert.equal((svg.match(/<circle [^>]*fill="#ff0000"/g) ?? []).length, 1);
  assert.equal((svg.match(/<circle [^>]*fill="#0000ff"/g) ?? []).length, 0);
  assert.doesNotMatch(svg, /="nan"/);
});

test("scatter's sizes checked as matplotlib's: one size for all, a count or strings refused, a 0-d size with mapped colors", () => {
  // (Matplotlib 3.11.1, black-box: s=[-1] or a 0-d negative array is every point's, nothing drawn, both exports work;
  // two sizes for three points, three for two, or numeric strings: ValueError at the call, the axes left unchanged)
  const out = run(["-c", `import matplotlib.pyplot as plt, numpy as np, io
def circles(fig):
    b = io.StringIO(); fig.savefig(b, format="svg"); fig.savefig(io.BytesIO(), format="png")
    return b.getvalue().count("<circle")
for name, s, c in (("one negative", [-1], ["r", "b"]), ("one negative array", np.array([-1]), ["r", "b"]),
                   ("one positive", [64], ["r", "b"]), ("0-d negative mapped", np.array(-1), [1, 2]),
                   ("0-d mapped", np.array(9), [1, 2])):
    fig, ax = plt.subplots()
    p = ax.scatter([1, 10], [4, 8], s=s, c=c)
    print(name, p.get_sizes().tolist(), circles(fig))
for name, x, s in (("two for three", [1, 2, 3], [64, -1]), ("three for two", [1, 2], [64, -1, -2]),
                   ("two for three positive", [1, 2, 3], [64, 9]), ("strings", [1, 2], ["64", "-1"])):
    fig, ax = plt.subplots()
    try:
        ax.scatter(x, [4, 5, 6][:len(x)], s=s)
        print(name, "made")
    except ValueError as e:
        print(name, e, ax.get_xlim() == (0.0, 1.0), circles(fig))
`]);
  assert.equal(out, "one negative [-1] 0\none negative array [-1] 0\none positive [64] 2\n0-d negative mapped [-1] 0\n"
    + "0-d mapped [9] 2\n"
    + "two for three s (size 2) cannot be broadcast to match x and y (size 3) True 0\n"
    + "three for two s (size 3) cannot be broadcast to match x and y (size 2) True 0\n"
    + "two for three positive s (size 2) cannot be broadcast to match x and y (size 3) True 0\n"
    + "strings s must be float, but has type <U2 True 0\n");
});

test("scatter's sizes from any sequence, and a one-item size not finite leaving its points out, as matplotlib's", () => {
  // (Matplotlib 3.11.1, black-box: a deque or UserList of sizes is taken as numbers, get_sizes [64, 9], both drawn; a
  // single point whose one size is inf or NaN, colors mapped, is masked: x limits (-0.055, 0.055), clim (0, 0), no marker)
  const out = run(["-c", `import matplotlib.pyplot as plt, numpy as np, io
from collections import deque, UserList
def svg(fig):
    b = io.StringIO(); fig.savefig(b, format="svg"); fig.savefig(io.BytesIO(), format="png"); return b.getvalue()
for s in (deque([64, 9]), UserList([64, 9])):
    fig, ax = plt.subplots(); p = ax.scatter([1, 10], [4, 5], s=s, c=["r", "b"])
    print(type(s).__name__, p.get_sizes().tolist(), svg(fig).count("<circle"))
for s in ([float("inf")], np.array([np.nan])):
    fig, ax = plt.subplots(); p = ax.scatter([10], [4], s=s, c=[7])
    v = svg(fig)
    print([round(float(t), 3) for t in ax.get_xlim()], [float(t) for t in p.get_clim()], v.count("<circle"), "inf" in v)
`]);
  assert.equal(out, "deque [64, 9] 2\nUserList [64, 9] 2\n[-0.055, 0.055] [0.0, 0.0] 0 False\n"
    + "[-0.055, 0.055] [0.0, 0.0] 0 False\n");
});

// s checked as Matplotlib 3.11.1 checks it (#4053): numbers that aren't bool, one or one per point, flattened; the
// expected lines are what Matplotlib printed for the same program
test("scatter's s refused as Matplotlib's: bool, a generator, strings, complex, a size not 1 or the points'", () => {
  const prog = `import matplotlib.pyplot as plt, array
fig, ax = plt.subplots()
for s in [True, (v for v in (3, 4)), [1, 2, 3], [], [True, False], [1+0j, 2], ["3", "4"], [5], [[1], [2]], array.array("f", [1, 2]), 7]:
    try:
        print("ok", ax.scatter([1, 2], [3, 4], s=s).get_sizes().tolist())
    except ValueError as e:
        print("ValueError", e)
`;
  assert.equal(run(["-c", prog]), [
    "ValueError s must be float, but has type bool",
    "ValueError s must be float, but has type object",
    "ValueError s (size 3) cannot be broadcast to match x and y (size 2)",
    "ValueError s (size 0) cannot be broadcast to match x and y (size 2)",
    "ValueError s must be float, but has type bool",
    "ValueError s must be float, but has type complex128",
    "ValueError s must be float, but has type <U1",
    "ok [5]",
    "ok [1, 2]",
    "ok [1.0, 2.0]",
    "ok [7]",
    "",
  ].join("\n"));
});

// s read as numpy reads it (#6850 review): any sequence, nested buffers, 64-bit integers beyond 2**53, an __array__ read
// once, object scalars and byte strings refused by their dtype, a single size every point's, x and y flattened; the
// expected lines are what Matplotlib 3.11.1 (NumPy 2.5.1) printed for the same program
test("scatter's s read as Matplotlib's: deques, buffers, big integers, __array__ once, objects and bytes refused", () => {
  const prog = `import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt, array, io, numpy as np
from collections import deque, UserList
from decimal import Decimal
from fractions import Fraction
class Once(list):
    def __array__(self, dtype=None, copy=None):
        print("read")
        return np.array(list(self))
cases = [("bytearray", bytearray([1, 2]), {}), ("deque", deque([1, 2]), {}), ("UserList", UserList([1, 2]), {}),
         ("2**53+1", 2**53 + 1, {}), ("array Q", array.array("Q", [2**53 + 1, 2]), {}), ("__array__", Once([1, 2]), {}),
         ("Decimal", Decimal("5"), {}), ("Fraction", Fraction(1, 2), {}), ("[[5]]", [[5]], {}), ("[5]", [5], {}),
         ("nested buffers", [array.array("i", [1]), array.array("i", [2])], {}), ("bytes", bytes([1, 2]), {}),
         ("memoryview c", memoryview(b"12").cast("c"), {}), ("nested, mapped", [[1], [2]], {"c": [0, 1]}),
         ("x and y rows", [1, 2], {"x": [[1, 2]], "y": [[3, 4]]})]
for name, s, kw in cases:
    fig, ax = plt.subplots()
    x, y = kw.pop("x", [1, 2]), kw.pop("y", [3, 4])
    try:
        pc = ax.scatter(x, y, s=s, **kw)
        fig.savefig(io.StringIO(), format="svg")
        sizes = pc.get_sizes() if name not in ("2**53+1", "array Q") else "saved"
        print(name, "ok", sizes if isinstance(sizes, str) else sizes.tolist(), pc.get_offsets().tolist(),
              pc.get_clim() if "c" in kw else "")
    except ValueError as e:
        print(name, "ValueError", e)
    plt.close(fig)
`;
  assert.equal(run(["-c", prog]), [
    "bytearray ok [1, 2] [[1.0, 3.0], [2.0, 4.0]] ",
    "deque ok [1, 2] [[1.0, 3.0], [2.0, 4.0]] ",
    "UserList ok [1, 2] [[1.0, 3.0], [2.0, 4.0]] ",
    "2**53+1 ok saved [[1.0, 3.0], [2.0, 4.0]] ",
    "array Q ok saved [[1.0, 3.0], [2.0, 4.0]] ",
    "read",
    "__array__ ok [1, 2] [[1.0, 3.0], [2.0, 4.0]] ",
    "Decimal ValueError s must be float, but has type object",
    "Fraction ValueError s must be float, but has type object",
    "[[5]] ok [5] [[1.0, 3.0], [2.0, 4.0]] ",
    "[5] ok [5] [[1.0, 3.0], [2.0, 4.0]] ",
    "nested buffers ok [1, 2] [[1.0, 3.0], [2.0, 4.0]] ",
    "bytes ValueError s must be float, but has type |S2",
    "memoryview c ValueError s must be float, but has type |S1",
    "nested, mapped ok [1, 2] [[1.0, 3.0], [2.0, 4.0]] (0.0, 1.0)",
    "x and y rows ok [1, 2] [[1.0, 3.0], [2.0, 4.0]] ",
    "",
  ].join("\n"));
});

// s's dtype as numpy's asarray reads it, and a NaN size (#6850 review round 2): numpy scalars keep their dtype (uint8
// wraps when added to), an int subclass with a dtype attribute is an int, and a NaN size draws no marker; the dtypes
// and values are what Matplotlib 3.11.1 (NumPy 2.5.1) returned in the review's run, and np.asarray's dtypes NumPy
// 2.5.1's (black-box)
test("scatter's s keeps numpy scalars' dtypes, reads int subclasses, and draws no NaN-sized marker", () => {
  const prog = `import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt, io, numpy as np
a = plt.scatter([1, 2], [3, 4], s=[np.uint8(255), np.uint8(0)]).get_sizes()
print(a.dtype, (a + 1).tolist())
print(plt.scatter([1, 2], [3, 4], s=[np.float32(1.5), np.float32(2)]).get_sizes().dtype)
print(plt.scatter([1, 2], [3, 4], s=[np.uint8(1), 2]).get_sizes().dtype)
print(plt.scatter([1, 2], [3, 4], s=[np.float32(1), 2]).get_sizes().dtype)
Area = type("Area", (int,), {"dtype": "units"})
b = plt.scatter([1, 2], [3, 4], s=Area(5)).get_sizes()
print(b.dtype, b.tolist())
for kw in [dict(s=[float("nan")], c=[0, 1]), dict(s=float("nan")), dict(s=[float("nan"), 5])]:
    fig, ax = plt.subplots()
    ax.scatter([1, 2], [3, 4], **kw)
    f = io.StringIO()
    fig.savefig(f, format="svg")
    print('r="nan"' in f.getvalue(), f.getvalue().count("<circle"))
    plt.close(fig)
`;
  assert.equal(run(["-c", prog]), [
    "uint8 [0, 1]",
    "float32",
    "int64",
    "float64",
    "int64 [5]",
    "False 0",
    "False 0",
    "False 1",
    "",
  ].join("\n"));
});
