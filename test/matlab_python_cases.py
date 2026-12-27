"""test/matlab-fn-python.test.ts: MATLAB's Python interface (lib/_matlab_fn/language_python.py). The expected values come from
the documentation's conversion rules and from arithmetic done by hand; what Python prints is Python's own text."""
import sys

import _matlab_examples

HINT = "\n    Use string, double or cell function to convert to a MATLAB array.\n\n"
V = "%d.%d" % tuple(sys.version_info[:2])

CASES = [
    # (first: whether Python is loaded is one state for the session)
    ("pyenv: loaded by the first use", "pe = pyenv; disp(pe.Status == \"NotLoaded\"); py.len('a'); disp(pe.Status == \"NotLoaded\"); disp(pe.Status ~= 'Loaded'); disp(string(pe.Status))",
     "   1\n   0\n   0\nLoaded\n"),
    ("pyenv's properties", "pe = pyenv(ExecutionMode='InProcess'); disp(pe.Version); disp(class(pe.Version)); disp(strlength(pe.Executable)); switch pe.ExecutionMode, case 'InProcess', disp(1), otherwise, disp(2), end",
     V + "\nstring\n     0\n     1\n"),
    ("pyenv: its own version and mode only", "pyenv(Version=\"%s\"); try, pyenv(Version='1.5'), catch e, disp(e.message), end, try, pyenv(ExecutionMode=\"OutOfProcess\"), catch e, disp(e.message), end, try, terminate(pyenv), catch e, disp(e.message), end" % V,
     "Python '1.5' is not available in Sagebrush: it runs its own Python, version " + V + ".\n"
     "ExecutionMode \"OutOfProcess\" is not supported in Sagebrush: its Python runs in the same process.\n"
     "Unable to terminate Python: its ExecutionMode is InProcess, and only a separate process can be ended.\n"),
    ("calls, values and modules", "disp(py.math.sqrt(49)); disp(py.math.tau > 6.28); disp(double(py.len({1, 2, 3, 4}))); disp(char(py.os.path.join('a', 'b'))); disp(class(py.str.lower('Q')))",
     "     7\n   1\n     4\na/b\npy.str\n"),
    ("a call without parentheses", "x = py.list({3, 1, 2}); x.sort; x\nx.reverse; disp(x{1}); w = py.str('ab'); disp(char(w.upper)); try, s = x.reverse; catch e, disp(e.message), end",
     "\nx = \n\n  Python list with values:\n\n    [1.0, 2.0, 3.0]\n" + HINT + "     3\nAB\nToo many output arguments.\n"),
    ("keyword arguments", "disp(double(py.int('ff', base=int32(16)))); py.print('a', 'b', sep='-'); py.print('a', 'b', pyargs('sep', '+')); py.print('sep', '-'); k.x = pyargs('end', \"!\\n\"); py.print('z', k.x)",
     "   255\na-b\na+b\nsep -\nz!\\n"),
    ("pyargs", "pyargs(A=4, B=0.5)\ntry, pyargs('a'), catch e, disp(e.message), end, try, py.dict(pyargs('a', 1), 3), catch e, disp(e.message), end",
     "\nans = \n\n  'pyargs' with pairs:\n\n    A: 4\n    B: 0.5000\n\npyargs: each name needs a value.\npyargs must be the last argument, and can't be used with name=value arguments.\n"),
    ("what a class makes stays an object", "c = py.complex(real=3, imag=-4)\ndisp(class(py.float(2))); disp(class(py.abs(c))); disp(class(py.int(2) + 1)); disp(class(py.int(2) + py.int(1)))",
     "\nc = \n\n  Python complex with properties:\n\n    imag: -4\n    real: 3\n\n    (3-4j)\n\npy.float\ndouble\ndouble\npy.int\n"),
    ("an int's display", "n = py.int(12)", "\nn = \n\n  Python int with properties:\n\n    denominator: [1×1 py.int]\n           imag: [1×1 py.int]\n      numerator: [1×1 py.int]\n           real: [1×1 py.int]\n\n    12\n\n"),
    ("a number array's display", "a = py.array.array('d', 2:4)",
     "\na = \n\n  Python array:\n\n     2     3     4\n\n    Use details function to view the properties of the Python object.\n\n    Use double function to convert to a MATLAB array.\n\n"),
    ("MATLAB values in Python", "r = @(x) disp(char(py.repr(x))); r(1.5); r(int8(-3)); r(single(0.5)); r(true); r(2 - 1i); r('q'); r(\"q\"); r(string(missing)); r(NaN); r(-Inf); r({1, 'a'}); r({}); r([\"a\" \"b\"]); r(struct('p', 1, 'q', 'z'))",
     "1.5\n-3\n0.5\nTrue\n(2-1j)\n'q'\n'q'\nNone\nnan\n-inf\n(1.0, 'a')\n()\n['a', 'b']\n{'p': 1.0, 'q': 'z'}\n"),
    ("arrays in Python", "r = @(x) disp(char(py.str(py.numpy.shape(x)))); r([1 2 3]); r([1; 2]); r([1 2 3; 4 5 6]); r([]); r(zeros(2, 3, 4)); a = py.numpy.array([1 2; 3 4]); t = a.tolist(); disp(t{1}{2}); disp(char(py.str(py.getattr(py.numpy.array(int16([1 2])), 'dtype'))))",
     "(3,)\n(2,)\n(2, 3)\n(0, 0)\n(2, 3, 4)\n     2\nint16\n"),
    ("dates", "disp(char(py.str(datetime(2024, 1, 2, 3, 4, 5.25)))); disp(char(py.str(minutes(90)))); t = py.datetime.datetime.fromisoformat('2023-05-06T07:08:09'); disp(class(t)); disp(t == datetime(2023, 5, 6, 7, 8, 9))",
     "2024-01-02 03:04:05.250000\n1:30:00\ndatetime\n   1\n"),
    ("values Python doesn't get", "c = {['ab'; 'cd'], {1 2; 3 4}, sparse([1 0]), struct('a', {1, 2}), @(x) x, NaT}; for k = 1:6, try, py.repr(c{k}), disp('none'), catch e, disp(~isempty(strfind(e.message, 'is not supported in Sagebrush'))), end, end",
     "   1\n" * 6),
    ("numbers back", "disp(double(py.list({1, 2.5}))); disp(class(int32(py.tuple({1, 2})))); disp(int8(py.int(300))); disp(logical(py.list({true, false}))); disp(uint8(py.bytes('AZ', 'utf-8'))); disp(double(py.float('nan'))); disp(double(py.array.array('d', [1; 2])))",
     "    1.0000    2.5000\n\nint32\n   127\n\n   1   0\n\n   65   90\n\n   NaN\n     1     2\n\n".replace("\n\n", "\n")),
    ("a NumPy array back", "a = py.numpy.arange(int32(24)).reshape(int32(2), int32(3), int32(4)); b = double(a); disp(size(b)); disp(b(2, 1, 3)); disp(double(py.numpy.array([1 2; 3 4; 5 6])))",
     "     2     3     4\n    14\n     1     2\n     3     4\n     5     6\n"),
    ("text, cells and structures back", "s = string(py.list({'a', 'bc'})); disp(size(s)); disp(s(2)); c = cell(py.tuple({'a', 5})); disp(class(c{1})); disp(c{2}); d = struct(py.dict(pyargs('u', 1, 'v', 'w'))); disp(class(d.v)); disp(d.u)",
     "     1     2\nbc\npy.str\n     5\nstring\n     1\n"),
    ("conversions refused", "f = {@() double(py.list({'a'})), @() logical(py.list({1})), @() string(py.list({1})), @() cell(py.dict), @() struct(py.dict({{'1a', 2}}))}; for k = 1:5, try, f{k}(); disp('none'), catch e, disp(e.message), end, end",
     "Conversion to double from py.list is not possible.\nConversion to logical from py.list is not possible.\nConversion to string from py.list is not possible.\n"
     "Conversion to cell from py.dict is not possible.\nConversion to struct from py.dict is not possible: the key '1a' is not a valid MATLAB name.\n"),
    ("indexing", "x = py.list({10, 'b', 30, 40}); disp(x{end}); disp(class(x{2})); y = x(1:2:end); disp(class(y)); disp(double(y)); [a, b] = x{3:4}; disp(a + b); disp(numel(x)); t = py.tuple({1, 2, 3}); disp(char(py.str(t(2:3)))); w = py.str('hello'); disp(char(w(2:end))); d = py.dict(pyargs('k', 8)); disp(d{'k'})",
     "    40\npy.str\npy.list\n    10    30\n    70\n     4\n(2.0, 3.0)\nello\n     8\n"),
    ("indexing refused", "x = py.list({1, 2}); f = {@() x{3}, @() [x, x], @() size(py.dict), @() isequal(x, 1)}; for k = 1:4, try, f{k}(); disp('none'), catch e, disp(e.message), end, end, try, x{1} = 5; catch e, disp(e.message), end",
     "Index exceeds the number of array elements. Index must not exceed 2.\nConcatenating Python objects is not supported in Sagebrush.\n"
     "size of py.dict is not supported in Sagebrush: py.len gives the number of its elements.\nisequal of Python objects (== asks Python) is not supported in Sagebrush.\n"
     "Assigning to or deleting elements of py.list by index is not supported in Sagebrush: use the object's methods, or py.operator.setitem.\n"),
    ("a loop, sharing, cells and structures", "x = py.list({4, 5}); for k = x, disp(class(k)); disp(k{1}), end, y = x; y.append(6); disp(numel(x)); c = {x}; s.p = x; c, s",
     "py.list\n     4\npy.list\n     5\n     3\n\nc =\n\n  1×1 cell array\n\n    {1×3 py.list}\n\n\ns = \n\n  struct with fields:\n\n    p: [1×3 py.list]\n\n"),
    ("operators", "a = py.int(int32(7)); disp(a * 2); disp(a / 2); disp(1 - a); disp(double(-a)); disp(a >= 7); disp(a ~= 7); disp(py.str('a') == 'a'); z = py.list({1}) + py.list({2}); disp(numel(z)); try, a .* 2, catch e, disp(e.message), end, try, a + 'x', catch e, disp(e.message(1:23)), end",
     "    14\n    3.5000\n    -6\n    -7\n   1\n   0\n   1\n     2\nOperator '.*' is not supported for operands of type 'py.int'.\nPython Error: TypeError\n"),
    ("handles and imports", "f = @py.math.sqrt; disp(f(81)); disp(cellfun(f, {4, 9})); m = py.list(py.map(f, {16, 25})); disp(double(m)); disp(feval('py.math.floor', 2.5) == 2); f = @py.print; try, f('a', sep='-'), catch e, disp(e.message(1:18)), end",
     "     9\n     2     3\n     4     5\n   1\nWhether \"sep\" is t\n"),
    ("import", "import py.math.gcd\ndisp(double(gcd(int32(12), int32(18))))", "     6\n"),
    ("errors", "f = {@() py.math.sqrt(-1), @() py.nomodule_x.f(1), @() py.math.nofn(1), @() py.int('zz'), @() py.math}; for k = 1:5, try, f{k}(); disp('none'), catch e, disp(strtok(e.message, ',')), end, end, try, [a, b] = py.divmod(7, 2); catch e, disp(e.identifier), end",
     "Python Error: ValueError: expected a nonnegative input\nUnable to resolve the name 'py.nomodule_x'.\nUnable to resolve the name 'py.math.nofn'.\n"
     "Python Error: ValueError: invalid literal for int() with base 10: 'zz'\nUnable to resolve the name 'py.math': it is a Python module\nMATLAB:TooManyOutputs\n"),
    ("a variable called py", "py = 3; disp(py + 1)", "     4\n"),
    ("pyrun", "pyrun(\"n = u * v\", u=6, v=7); r = pyrun(\"m = n + u\", \"m\")\n[p, q] = pyrun([\"def f(t):\" \"    return t / 2\" \"h = f(n)\"], [\"h\" \"n\"]); disp([p q]); pyrun({'for i in range(2):', '    print(i)'}); pyrun(['k = 1   '; 'print(k)']); c = py.compile('g = 2.5', 'x', 'exec'); disp(pyrun(c, \"g\"))",
     "\nr =\n\n    48\n\n    21    42\n0\n1\n1\n    2.5000\n"),
    ("a sparse matrix is refused everywhere", "s = sparse([0 1]); f = {@() pyrun(\"a = b\", b=s), @() py.repr(s), @() py.dict(pyargs('a', s))}; for k = 1:3, try, f{k}(); disp('none'), catch e, disp(e.message), end, end",
     "A sparse matrix as a Python value is not supported in Sagebrush.\n" * 3),
    ("pyrun's errors", "f = {@() pyrun(\"1/0\"), @() pyrun(\"b =\"), @() pyrun(\"b = 1\", \"nothere\"), @() pyrun(3), @() pyrun(\"b = 1\", \"b\", '1x', 2)}; for k = 1:5, try, f{k}(); disp('none'), catch e, disp(e.message), end, end, try, v = pyrun(\"b = 1\"); catch e, disp(e.identifier), end",
     "Python Error: ZeroDivisionError: division by zero\nPython Error: SyntaxError: invalid syntax (<string>, line 1)\npyrun: the Python code has no variable 'nothere'.\n"
     "pyrun: the code must be text, one line an element, or a Python code object.\npyrun: the names must be valid names of Python variables.\nMATLAB:TooManyOutputs\n"),
    ("pyrunfile", "f = [tempname '.py']; h = fopen(f, 'w'); fprintf(h, 'import sys\\nprint(sys.argv[1:])\\nz = x + 1 if \"x\" in globals() else \"no x\"\\n'); fclose(h); r = pyrunfile([f ' one \"two  3\"'], \"z\", x=4)\nr = pyrunfile(f, \"z\"); disp(char(r)); delete(f); try, pyrunfile(f), catch e, disp(e.message(1:36)), end",
     "['one', 'two  3']\n\nr =\n\n     5\n\n[]\nno x\npyrunfile: unable to find the file '\n"),
    ("an object of a class", "pyrun([\"class K:\" \"    def __init__(self): self.w = 2.5; self.s = 'x'\" \"    def twice(self, by=2): return self.w * by\" \"    def __str__(self): return 'a K'\"]); k = pyrun(\"o = K()\", \"o\"); disp(k.w); disp(k.twice(by=3)); disp(k.twice); k.w = 4; disp(k.twice()); k",
     "    2.5000\n    7.5000\n     5\n     8\n\nk = \n\n  Python K with properties:\n\n    s: [1×1 py.str]\n    w: 4\n\n    a K\n\n"),
    ("command syntax keeps double quotes", "disp \"ab\"\nif 1 == 2, disp \"a b c\", end", "\"ab\"\n"),
]
bad = 0
for name, code, want in CASES:
    got = _matlab_examples.run(code)
    if got != want:
        bad += 1
        print("DIFFERENT %s\n%s\n--- wanted\n%s" % (name, got, want))
    else:
        print("ok", name)
print("%d of %d" % (len(CASES) - bad, len(CASES)))
sys.exit(1 if bad else 0)
