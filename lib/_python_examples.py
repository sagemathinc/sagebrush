"""How Python mode's catalog examples run (catalog/SCHEMA.md, Examples:
the entries are catalog/python/*.json), and a summary for each other public
function of the libraries Sagebrush provides, which has no entry yet
(lib/_python_docsearch.py lists them in the index).

Examples run one after another, each in a fresh namespace that has
PRELUDE's imports, and show what a Python prompt would: the value of a last
line that is an expression (its repr), after what the code prints.
scripts/catalog-run.py runs them on every runtime and compares the outputs.
"""

import io as _io
import sys as _sys

# what every example may use without importing it
PRELUDE = "import numpy as np\nimport math, cmath, itertools, functools, collections, random, bisect, heapq\nfrom fractions import Fraction"


# the most an example may print (catalog/SCHEMA.md: examples are short); past
# it the example fails, rather than holding all it prints
LIMIT = 1 << 20


class _Capped(_io.StringIO):
    def write(self, s):
        if self.tell() + len(s) > LIMIT:
            raise RuntimeError("the example printed more than %d characters" % LIMIT)
        return super().write(s)


def run(code, ns=None):
    """What the example prints at a Python prompt: its output, then the repr
    of its last line when that is an expression (and not None)."""
    if ns is None:
        ns = {}
        exec(PRELUDE, ns)
    lines = code.split("\n")
    last = lines[-1]
    try:
        compile(last, "<example>", "eval")
        is_expr = not last.startswith((" ", "\t"))
    except SyntaxError:
        is_expr = False
    body = "\n".join(lines[:-1] if is_expr else lines)
    buf = _Capped()
    old = _sys.stdout
    _sys.stdout = buf
    import builtins
    # (a figure shown is a line [figure N: ...]: lib/_graphics.py show; the
    # figures an earlier example left open are not this one's)
    plt = _sys.modules.get("matplotlib.pyplot")
    if plt is not None and hasattr(plt, "_flush_figures"):
        plt.close("all")
    builtins.__sagebrush_catalog__ = [0]
    try:
        if body.strip():
            exec(compile(body, "<example>", "exec"), ns)
        if is_expr:
            v = eval(compile(last, "<example>", "eval"), ns)
            if v is not None:
                print(repr(v))
        # (and the figures it left open, as the notebook shows them after a cell)
        plt = _sys.modules.get("matplotlib.pyplot")
        if plt is not None and hasattr(plt, "_flush_figures"):
            plt._flush_figures()
    except Exception as err:
        # (what it printed, then the traceback's last line: catalog/SCHEMA.md)
        print("%s: %s" % (type(err).__name__, err))
    finally:
        del builtins.__sagebrush_catalog__
        _sys.stdout = old
    return buf.getvalue()


# The other public functions and classes: a summary each (no example)
SUMMARIES = {
    # matplotlib: pyplot (on the current figure and axes), Axes and Figure
    "matplotlib.axes.Axes.annotate": "A text annotation at a point, with an optional arrow to it from the text's position.",
    "matplotlib.axes.Axes.axhline": "A horizontal line across the axes at height y.",
    "matplotlib.axes.Axes.axis": "Sets the limits from [xmin, xmax, ymin, ymax]; 'off' hides the axes, and 'equal', 'scaled' or 'square' give equal units. Returns None, where matplotlib returns the limits.",
    "matplotlib.axes.Axes.axvline": "A vertical line across the axes at x.",
    "matplotlib.axes.Axes.bar": "A bar chart: bars at x with the given heights (width, bottom, color, label).",
    "matplotlib.axes.Axes.barh": "A horizontal bar chart: bars at y with the given widths.",
    "matplotlib.axes.Axes.cla": "Clear the axes: their plots, limits and labels.",
    "matplotlib.axes.Axes.clear": "Clear the axes: their plots, limits and labels.",
    "matplotlib.axes.Axes.contourf": "Filled contours of a 2D array Z over a grid (levels, cmap).",
    "matplotlib.axes.Axes.errorbar": "Points with error bars (yerr, xerr), optionally joined by lines.",
    "matplotlib.axes.Axes.fill_between": "Fill the region between two curves y1 and y2 (y2 = 0 by default) over x.",
    "matplotlib.axes.Axes.get_position": "The axes' position in the figure, as fractions (left, bottom, width, height).",
    "matplotlib.axes.Axes.get_xlim": "The x axis's limits (left, right).",
    "matplotlib.axes.Axes.get_ylim": "The y axis's limits (bottom, top).",
    "matplotlib.axes.Axes.get_yticks": "The positions of the y axis's ticks.",
    "matplotlib.axes.Axes.grid": "Show or hide the grid lines.",
    "matplotlib.axes.Axes.hist": "A histogram of the data: counts in bins (bins, range, density, cumulative, histtype); returns (n, bins, patches).",
    "matplotlib.axes.Axes.imshow": "An image of a 2D array (through a colormap) or an RGB(A) array.",
    "matplotlib.axes.Axes.legend": "A legend of the labelled lines, markers and patches (loc).",
    "matplotlib.axes.Axes.pie": "A pie chart of the values (labels, colors, autopct, startangle).",
    "matplotlib.axes.Axes.plot": "Lines and/or markers through the points: plot(y), plot(x, y), with a format string such as 'r--o'.",
    "matplotlib.axes.Axes.scatter": "Markers at the points (x, y), with sizes s and colors c (through a colormap when numbers).",
    "matplotlib.axes.Axes.set": "Set several properties at once: set(xlabel=..., ylim=..., title=...) calls set_xlabel, set_ylim, set_title.",
    "matplotlib.axes.Axes.set_aspect": "The ratio of a unit of y to a unit of x on screen ('equal' for 1, or 'auto').",
    "matplotlib.axes.Axes.set_rasterization_zorder": "Accepted and does nothing in Sagebrush (its filled contours are drawn as pictures already).",
    "matplotlib.axes.Axes.set_title": "The axes' title.",
    "matplotlib.axes.Axes.set_xlabel": "The x axis's label.",
    "matplotlib.axes.Axes.set_xlim": "The x axis's limits: set_xlim(left, right), or one of them; left > right inverts the axis.",
    "matplotlib.axes.Axes.set_xscale": "The x axis's scale: 'linear' or 'log'.",
    "matplotlib.axes.Axes.set_xticklabels": "The labels of the x axis's ticks.",
    "matplotlib.axes.Axes.set_xticks": "The positions of the x axis's ticks (and their labels).",
    "matplotlib.axes.Axes.set_ylabel": "The y axis's label.",
    "matplotlib.axes.Axes.set_ylim": "The y axis's limits: set_ylim(bottom, top), or one of them; bottom > top inverts the axis.",
    "matplotlib.axes.Axes.set_yscale": "The y axis's scale: 'linear' or 'log'.",
    "matplotlib.axes.Axes.set_yticklabels": "The labels of the y axis's ticks.",
    "matplotlib.axes.Axes.set_yticks": "The positions of the y axis's ticks (and their labels).",
    "matplotlib.axes.Axes.stem": "A stem plot: a vertical line from the baseline to each point, with a marker on top.",
    "matplotlib.axes.Axes.step": "A step plot: a staircase through the points (where='pre', 'post' or 'mid').",
    "matplotlib.axes.Axes.text": "Text at the point (x, y) in data coordinates.",
    "matplotlib.axes.Axes.tick_params": "The tick labels' size (labelsize); Sagebrush applies no other option.",
    "matplotlib.figure.Figure.add_gridspec": "A GridSpec of rows and columns in this figure, for placing subplots.",
    "matplotlib.figure.Figure.add_subplot": "Axes at one place of a grid: add_subplot(nrows, ncols, index) or add_subplot(111).",
    "matplotlib.figure.Figure.clear": "Remove the figure's axes.",
    "matplotlib.figure.Figure.clf": "Remove the figure's axes.",
    "matplotlib.figure.Figure.colorbar": "A colorbar for an image, contour set or scatter (mappable) beside its axes.",
    "matplotlib.figure.Figure.description": "A text description of the figure as drawn (Sagebrush's: its axes, plots and labels).",
    "matplotlib.figure.Figure.gca": "The figure's current axes (made if there are none).",
    "matplotlib.figure.Figure.set_size_inches": "The figure's size in inches: set_size_inches(w, h).",
    "matplotlib.figure.Figure.show": "Show the figure in the notebook or board now.",
    "matplotlib.figure.Figure.suptitle": "A title above all the figure's axes.",
    "matplotlib.figure.Figure.tight_layout": "Accepted: Sagebrush lays out the axes' labels without overlap already.",
    "matplotlib.pyplot.Axes": "A set of axes in a figure: what subplots and gca return, with the plotting methods.",
    "matplotlib.pyplot.Figure": "A figure: the axes in it, its size, and savefig.",
    "matplotlib.pyplot.GridSpec": "A grid of rows and columns for placing subplots (spans by slicing).",
    "matplotlib.pyplot.Line2D": "A line drawn by plot: its data, color, style and label.",
    "matplotlib.pyplot.annotate": "A text annotation at a point, with an optional arrow to it from the text's position.",
    "matplotlib.pyplot.axhline": "A horizontal line across the axes at height y.",
    "matplotlib.pyplot.axis": "Sets the limits from [xmin, xmax, ymin, ymax]; 'off' hides the axes, and 'equal', 'scaled' or 'square' give equal units. Returns None, where matplotlib returns the limits.",
    "matplotlib.pyplot.axvline": "A vertical line across the axes at x.",
    "matplotlib.pyplot.barh": "A horizontal bar chart: bars at y with the given widths.",
    "matplotlib.pyplot.cla": "Clear the current axes.",
    "matplotlib.pyplot.clf": "Clear the current figure: remove its axes.",
    "matplotlib.pyplot.close": "Close a figure (or the current one, or 'all').",
    "matplotlib.pyplot.colorbar": "A colorbar for an image, contour set or scatter (mappable) beside its axes.",
    "matplotlib.pyplot.contourf": "Filled contours of a 2D array Z over a grid (levels, cmap).",
    "matplotlib.pyplot.errorbar": "Points with error bars (yerr, xerr), optionally joined by lines.",
    "matplotlib.pyplot.figure": "A new figure (figsize, dpi), made the current one.",
    "matplotlib.pyplot.fill_between": "Fill the region between two curves y1 and y2 (y2 = 0 by default) over x.",
    "matplotlib.pyplot.gca": "The current axes (made if there are none).",
    "matplotlib.pyplot.gcf": "The current figure (made if there is none).",
    "matplotlib.pyplot.grid": "Show or hide the grid lines.",
    "matplotlib.pyplot.imshow": "An image of a 2D array (through a colormap) or an RGB(A) array.",
    "matplotlib.pyplot.ioff": "Accepted for compatibility: Sagebrush shows figures when the cell ends.",
    "matplotlib.pyplot.ion": "Accepted for compatibility: Sagebrush shows figures when the cell ends.",
    "matplotlib.pyplot.legend": "A legend of the labelled lines, markers and patches (loc).",
    "matplotlib.pyplot.pie": "A pie chart of the values (labels, colors, autopct, startangle).",
    "matplotlib.pyplot.rc_context": "A with-block in which the given rcParams apply, restored after it.",
    "matplotlib.pyplot.rcdefaults": "Restore the default rcParams.",
    "matplotlib.pyplot.savefig": "Save the current figure to a file: SVG, or PNG (dpi, transparent, facecolor).",
    "matplotlib.pyplot.stem": "A stem plot: a vertical line from the baseline to each point, with a marker on top.",
    "matplotlib.pyplot.step": "A step plot: a staircase through the points (where='pre', 'post' or 'mid').",
    "matplotlib.pyplot.subplot": "Axes at one place of a grid of rows and columns: subplot(nrows, ncols, index) or subplot(221).",
    "matplotlib.pyplot.suptitle": "A title above all the figure's axes.",
    "matplotlib.pyplot.text": "Text at the point (x, y) in data coordinates.",
    "matplotlib.pyplot.tight_layout": "Accepted: Sagebrush lays out the axes' labels without overlap already.",
    "matplotlib.pyplot.title": "The current axes' title.",
    "matplotlib.pyplot.xlabel": "The current axes' x label.",
    "matplotlib.pyplot.xlim": "Get, or set, the current axes' x limits: xlim(), xlim(left, right).",
    "matplotlib.pyplot.xscale": "The current axes' x scale: 'linear' or 'log'.",
    "matplotlib.pyplot.xticks": "Get, or set, the current axes' x tick positions (and labels).",
    "matplotlib.pyplot.ylabel": "The current axes' y label.",
    "matplotlib.pyplot.ylim": "Get, or set, the current axes' y limits: ylim(), ylim(bottom, top).",
    "matplotlib.pyplot.yscale": "The current axes' y scale: 'linear' or 'log'.",
    "matplotlib.pyplot.yticks": "Get, or set, the current axes' y tick positions (and labels).",
    # numpy: math, comparison and bits
    "numpy.absolute": "Elementwise absolute value (abs).",
    "numpy.arccosh": "Elementwise inverse hyperbolic cosine.",
    "numpy.arcsinh": "Elementwise inverse hyperbolic sine.",
    "numpy.arctanh": "Elementwise inverse hyperbolic tangent.",
    "numpy.copysign": "Elementwise magnitude of x1 with the sign of x2.",
    "numpy.deg2rad": "Degrees converted to radians.",
    "numpy.rad2deg": "Radians converted to degrees.",
    "numpy.exp2": "Elementwise 2**x.",
    "numpy.fabs": "Elementwise absolute value, as floats.",
    "numpy.float_power": "Elementwise power, computed in floating point.",
    "numpy.fmin": "Elementwise minimum, ignoring nan.",
    "numpy.logaddexp": "Elementwise log(exp(x1) + exp(x2)), without overflow.",
    "numpy.negative": "Elementwise negation.",
    "numpy.positive": "Elementwise +x (a copy).",
    "numpy.reciprocal": "Elementwise 1/x.",
    "numpy.remainder": "Elementwise remainder with the divisor's sign (mod, %).",
    "numpy.true_divide": "Elementwise true division (/).",
    "numpy.signbit": "Whether each element's sign bit is set (negative, -0.0 included).",
    "numpy.conjugate": "Elementwise complex conjugate (conj).",
    "numpy.equal": "Elementwise ==.",
    "numpy.not_equal": "Elementwise !=.",
    "numpy.greater": "Elementwise >.",
    "numpy.greater_equal": "Elementwise >=.",
    "numpy.less": "Elementwise <.",
    "numpy.less_equal": "Elementwise <=.",
    "numpy.logical_or": "Elementwise logical or.",
    "numpy.logical_xor": "Elementwise logical exclusive or.",
    "numpy.bitwise_and": "Elementwise bitwise and (&) of integers or booleans.",
    "numpy.bitwise_or": "Elementwise bitwise or (|).",
    "numpy.bitwise_xor": "Elementwise bitwise exclusive or (^).",
    "numpy.bitwise_not": "Elementwise bitwise not (~), invert.",
    "numpy.bitwise_invert": "Elementwise bitwise not (~).",
    "numpy.invert": "Elementwise bitwise not (~); logical not of booleans.",
    "numpy.left_shift": "Elementwise <<.",
    "numpy.right_shift": "Elementwise >>.",
    "numpy.isneginf": "Whether each element is negative infinity.",
    "numpy.isposinf": "Whether each element is positive infinity.",
    "numpy.iscomplexobj": "Whether the input has a complex dtype.",
    "numpy.isrealobj": "Whether the input does not have a complex dtype.",
    "numpy.array_equiv": "Whether two arrays are equal after broadcasting.",
    # numpy: making and reshaping arrays
    "numpy.asanyarray": "The input as an array.",
    "numpy.asfarray": "The input as a float array.",
    "numpy.empty_like": "An array with the shape and dtype of a, its values not set.",
    "numpy.atleast_1d": "Inputs as arrays of at least one dimension.",
    "numpy.atleast_3d": "Inputs as arrays of at least three dimensions.",
    "numpy.dstack": "Arrays stacked along a third axis.",
    "numpy.row_stack": "Arrays stacked as rows (vstack).",
    "numpy.concat": "Arrays joined along an axis (concatenate).",
    "numpy.hsplit": "An array split into columns.",
    "numpy.vsplit": "An array split into rows.",
    "numpy.fliplr": "The columns in reverse order.",
    "numpy.flipud": "The rows in reverse order.",
    "numpy.diagonal": "A diagonal of an array.",
    "numpy.resize": "An array with a new shape, its data repeated to fill it.",
    "numpy.take": "Elements at the given indices (along an axis).",
    "numpy.broadcast_arrays": "Arrays broadcast against each other.",
    "numpy.broadcast_shapes": "The shape that shapes broadcast to.",
    "numpy.apply_along_axis": "A function applied to the 1-D slices of an array along an axis.",
    "numpy.flatnonzero": "The indices of the non-zero elements of the flattened array.",
    "numpy.genfromtxt": "An array from a text file, with missing values allowed.",
    # numpy: reductions
    "numpy.cumulative_sum": "Cumulative sums (the array API's cumsum).",
    "numpy.cumulative_prod": "Cumulative products (the array API's cumprod).",
    "numpy.ediff1d": "The differences between consecutive elements of the flattened array.",
    "numpy.nanargmax": "The index of the largest element, ignoring nan.",
    "numpy.nanargmin": "The index of the smallest element, ignoring nan.",
    "numpy.nanmedian": "The median, ignoring nan.",
    "numpy.nanmin": "The smallest element, ignoring nan.",
    "numpy.nanprod": "The product, treating nan as one.",
    "numpy.nanstd": "The standard deviation, ignoring nan.",
    "numpy.nanvar": "The variance, ignoring nan.",
    "numpy.histogram_bin_edges": "The edges of the bins histogram would use.",
    "numpy.in1d": "Whether each element of a 1-D array is in another (isin).",
    "numpy.sort_complex": "Sorted, as complex numbers (by real part, then imaginary).",
    "numpy.polysub": "The difference of two polynomials.",
    # numpy: types and settings
    "numpy.ndarray": "NumPy's n-dimensional array type.",
    "numpy.ufunc": "The type of NumPy's elementwise functions (np.add, np.sin, ...).",
    "numpy.can_cast": "Whether a cast between data types is safe.",
    "numpy.promote_types": "The smallest type both data types cast to safely.",
    "numpy.result_type": "The type NumPy's promotion rules give the operands.",
    "numpy.common_type": "The inexact scalar type common to the arrays (integers count as float64).",
    "numpy.mintypecode": "The character of the smallest type of a set that the given types can be cast to.",
    "numpy.iterable": "Whether the object can be iterated over.",
    "numpy.issubdtype": "Whether a data type is a kind of another (np.floating, np.integer, ...).",
    "numpy.array_repr": "An array's repr as a string, with print options.",
    "numpy.array_str": "An array's str as a string, with print options.",
    "numpy.get_printoptions": "The current print options.",
    "numpy.seterr": "How floating-point errors are handled.",
    "numpy.geterr": "How floating-point errors are handled now.",
    "numpy.float64": "NumPy's 64-bit float scalar type (a Python float).",
    "numpy.float32": "NumPy's 32-bit float scalar type.",
    "numpy.float16": "NumPy's half-precision type (stored as float32 in Sagebrush).",
    "numpy.complex128": "NumPy's complex scalar type of two 64-bit floats.",
    "numpy.complex64": "NumPy's complex scalar type of two 32-bit floats.",
    "numpy.int64": "NumPy's 64-bit integer scalar type.",
    "numpy.int32": "NumPy's 32-bit integer scalar type.",
    "numpy.int16": "NumPy's 16-bit integer scalar type.",
    "numpy.int8": "NumPy's 8-bit integer scalar type.",
    "numpy.uint64": "NumPy's 64-bit unsigned integer scalar type.",
    "numpy.longlong": "NumPy's C long long scalar type, a signed integer of 64 bits.",
    "numpy.ulonglong": "NumPy's C unsigned long long scalar type, an unsigned integer of 64 bits.",
    "numpy.uint32": "NumPy's 32-bit unsigned integer scalar type.",
    "numpy.uint16": "NumPy's 16-bit unsigned integer scalar type.",
    "numpy.uint8": "NumPy's 8-bit unsigned integer scalar type.",
    "numpy.floating": "The abstract type of NumPy's float scalars.",
    "numpy.complexfloating": "The abstract type of NumPy's complex scalars.",
    "numpy.integer": "The abstract type of NumPy's integer scalars.",
    "numpy.signedinteger": "The abstract type of NumPy's signed integer scalars.",
    "numpy.unsignedinteger": "The abstract type of NumPy's unsigned integer scalars.",
    "numpy.inexact": "The abstract type of NumPy's float and complex scalars.",
    "numpy.number": "The abstract type of NumPy's numeric scalars.",
    # numpy.linalg, numpy.fft
    "numpy.linalg.EigResult": "eig's result: eigenvalues and eigenvectors.",
    "numpy.linalg.EighResult": "eigh's result: eigenvalues and eigenvectors.",
    "numpy.linalg.QRResult": "qr's result: Q and R.",
    "numpy.linalg.SVDResult": "svd's result: U, S and Vh.",
    "numpy.linalg.LinAlgError": "The error of a linear algebra function (a singular matrix, say).",
    "numpy.linalg.eigvalsh": "The eigenvalues of a symmetric or Hermitian matrix, ascending.",
    "numpy.linalg.svdvals": "The singular values of a matrix.",
    "numpy.linalg.matrix_norm": "A matrix norm (Frobenius by default).",
    "numpy.linalg.vector_norm": "A vector norm (2-norm by default).",
    "numpy.linalg.cross": "The cross product of 3-vectors.",
    "numpy.linalg.outer": "The outer product of two vectors.",
    "numpy.linalg.matmul": "The matrix product.",
    "numpy.linalg.trace": "The sum along a diagonal.",
    "numpy.linalg.diagonal": "A diagonal of a matrix (or of a stack of them).",
    "numpy.linalg.tensorinv": "The inverse of an N-dimensional array, seen as a linear map.",
    "numpy.linalg.tensorsolve": "The solution x of tensordot(a, x) = b.",
    "numpy.fft.ifft2": "The inverse 2-D discrete Fourier transform.",
    "numpy.fft.fftn": "The N-dimensional discrete Fourier transform.",
    "numpy.fft.ifftn": "The inverse N-dimensional discrete Fourier transform.",
    "numpy.fft.rfft2": "The 2-D Fourier transform of real input.",
    "numpy.fft.irfft2": "The inverse of rfft2.",
    "numpy.fft.rfftn": "The N-dimensional Fourier transform of real input.",
    "numpy.fft.irfftn": "The inverse of rfftn.",
    "numpy.fft.hfft": "The Fourier transform of a signal with Hermitian symmetry (a real spectrum).",
    "numpy.fft.ihfft": "The inverse of hfft.",
    "numpy.fft.ifftshift": "The inverse of fftshift.",
    "numpy.polynomial.Chebyshev": "A Chebyshev series, its coefficients lowest degree first, with a domain and a window.",
    "numpy.polynomial.Legendre": "A Legendre series, its coefficients lowest degree first, with a domain and a window.",
    "numpy.polynomial.Laguerre": "A Laguerre series, its coefficients lowest degree first, with a domain and a window.",
    "numpy.polynomial.Hermite": "A (physicists') Hermite series, its coefficients lowest degree first, with a domain and a window.",
    "numpy.polynomial.HermiteE": "A (probabilists') Hermite series, its coefficients lowest degree first, with a domain and a window.",
    "numpy.polynomial.set_default_printstyle": "How the series print: 'unicode' (the default) or 'ascii'.",
    # numpy.random
    "numpy.random.Generator": "NumPy's random number generator (use default_rng).",
    "numpy.random.RandomState": "The legacy random generator (Mersenne Twister) behind np.random.rand and friends.",
    "numpy.random.MT19937": "The Mersenne Twister bit generator.",
    "numpy.random.PCG64": "The PCG64 bit generator, default_rng's.",
    "numpy.random.SeedSequence": "Mixes seeds into the state of bit generators, as NumPy does.",
    "numpy.random.random": "Uniform floats in [0, 1) (legacy).",
    "numpy.random.random_sample": "Uniform floats in [0, 1) (legacy).",
    "numpy.random.sample": "Uniform floats in [0, 1) (legacy).",
    "numpy.random.ranf": "Uniform floats in [0, 1) (legacy).",
    "numpy.random.uniform": "Samples of a uniform distribution (legacy).",
    "numpy.random.normal": "Samples of a normal distribution (legacy).",
    "numpy.random.standard_normal": "Standard normal samples (legacy).",
    "numpy.random.exponential": "Samples of an exponential distribution (legacy).",
    "numpy.random.standard_exponential": "Samples of the standard exponential distribution (legacy).",
    "numpy.random.poisson": "Samples of a Poisson distribution (legacy).",
    "numpy.random.gamma": "Samples of a gamma distribution, shape and scale (legacy).",
    "numpy.random.standard_gamma": "Samples of the standard gamma distribution, scale 1 (legacy).",
    "numpy.random.choice": "A random sample of the elements of an array (legacy).",
    "numpy.random.permutation": "A random permutation (legacy).",
    "numpy.random.shuffle": "Shuffles an array in place (legacy).",
    "numpy.random.random_integers": "Random integers in [low, high], inclusive (legacy, deprecated).",
    "numpy.random.get_state": "The legacy generator's state.",
    "numpy.random.set_state": "Sets the legacy generator's state.",
    # scipy.io
    "scipy.io.MatReadError": "The error of reading a .mat file Sagebrush cannot read.",
    "scipy.io.whosmat": "The variables of a .mat file: names, shapes and classes.",
    # math, cmath
    "math.acos": "The arc cosine of x, in radians.",
    "math.asin": "The arc sine of x, in radians.",
    "math.atan": "The arc tangent of x, in radians.",
    "math.acosh": "The inverse hyperbolic cosine.",
    "math.asinh": "The inverse hyperbolic sine.",
    "math.atanh": "The inverse hyperbolic tangent.",
    "math.cosh": "The hyperbolic cosine.",
    "math.sinh": "The hyperbolic sine.",
    "math.tanh": "The hyperbolic tangent.",
    "math.cbrt": "The cube root.",
    "math.exp2": "2 raised to the power x.",
    "math.expm1": "exp(x) - 1, accurate for small x.",
    "math.log1p": "log(1 + x), accurate for small x.",
    "math.erfc": "The complementary error function 1 - erf(x).",
    "math.isfinite": "Whether x is neither infinite nor nan.",
    "cmath.cos": "The complex cosine.",
    "cmath.sin": "The complex sine.",
    "cmath.tan": "The complex tangent.",
    "cmath.acos": "The complex arc cosine.",
    "cmath.asin": "The complex arc sine.",
    "cmath.atan": "The complex arc tangent.",
    "cmath.cosh": "The complex hyperbolic cosine.",
    "cmath.sinh": "The complex hyperbolic sine.",
    "cmath.tanh": "The complex hyperbolic tangent.",
    "cmath.acosh": "The complex inverse hyperbolic cosine.",
    "cmath.asinh": "The complex inverse hyperbolic sine.",
    "cmath.atanh": "The complex inverse hyperbolic tangent.",
    "cmath.log10": "The complex base-10 logarithm.",
    "cmath.isfinite": "Whether both parts are finite.",
    "cmath.isinf": "Whether either part is infinite.",
    "cmath.isnan": "Whether either part is nan.",
    # itertools, functools, collections, random, bisect
    "itertools.batched": "Tuples of n consecutive elements.",
    "itertools.compress": "The elements whose selector is true.",
    "itertools.dropwhile": "The elements after a condition first fails.",
    "itertools.filterfalse": "The elements for which a condition is false.",
    "itertools.tee": "n independent iterators over one iterable.",
    "functools.cached_property": "A property computed once and then stored on the instance.",
    "collections.ChainMap": "Several mappings searched as one.",
    "collections.UserDict": "A dict wrapper to subclass.",
    "collections.UserList": "A list wrapper to subclass.",
    "collections.UserString": "A str wrapper to subclass.",
    "random.Random": "A random generator of its own (Mersenne Twister).",
    "random.random": "A random float in [0, 1).",
    "random.randrange": "A random element of range(start, stop, step).",
    "random.choices": "k random elements, with replacement, optionally weighted.",
    "random.sample": "k distinct random elements.",
    "random.gauss": "A sample of a normal distribution.",
    "random.getrandbits": "A random integer of k bits.",
    "bisect.bisect": "Where x would be inserted to keep a sorted list sorted (after equal elements).",
    "bisect.bisect_right": "Where x would be inserted to keep a sorted list sorted (after equal elements).",
    "bisect.insort_left": "x inserted into a sorted list, before equal elements.",
    "bisect.insort_right": "x inserted into a sorted list, after equal elements.",
}
