# CPython 3.14.10 / NumPy 2.5.1. Run directly to recheck the reference
# column, or with --sagebrush to require the named refusals instead.
import sys
import numpy as np

sys.tracebacklimit = 0
count = 0
failed = 0


def check(expr, reference, refusal=None):
    global count, failed
    count += 1
    expected = "NotImplementedError: " + refusal if refusal and "--sagebrush" in sys.argv else reference
    try:
        result = eval(expr)
        got = (result if isinstance(result, np.dtype) else result.dtype).str
    except Exception as e:
        got = type(e).__name__ + ": " + str(e)
    if got != expected:
        failed += 1
        print(expr, "expected", expected, "got", got)


def flexible(code, kind="bytes"):
    return f"dtype '{code}': {kind} arrays are not supported by sagebrush's numpy yet"


check("np.dtype('S7')", "|S7", flexible("S7"))
check("np.array([b'hello'], dtype='S7')", "|S7", flexible("S7"))
check("np.asarray([b'hello'], dtype='|S5')", "|S5", flexible("|S5"))
check("np.dtype('bytes')", "|S0", flexible("bytes"))
check("np.dtype('S 7')", "|S7", flexible("S 7"))
check("np.dtype('c')", "|S1", flexible("c"))
check("np.dtype('V7')", "|V7", flexible("V7", "void"))
check("np.dtype('void')", "|V0", flexible("void", "void"))
check("np.zeros(2, dtype='|V7')", "|V7", flexible("|V7", "void"))
check("np.array([b'hello'])", "|S5", flexible("S5"))
check("np.asarray([[b'', b'hi']])", "|S2", flexible("S2"))
check("np.array(b'')", "|S1", flexible("S1"))
check("np.array([b'a', 3])", "|S21", flexible("S21"))
check("np.full(2, b'abc')", "|S3", flexible("S3"))
check("np.array([b'hello'], dtype=object)", "|O")
check("np.array([b'a', None])", "|O")
check("np.array([b'ab', 'x'])", "<U2")
check("np.array(['x', b'ab'])", "<U2")
check("np.array([b'ab'], dtype='U3')", "<U3")
check("np.array([b'a', [b'b']])", "ValueError: setting an array element with a sequence. The requested array has an inhomogeneous shape after 1 dimensions. The detected shape was (2,) + inhomogeneous part.")

record = "structured dtype is not supported yet"
check("np.dtype('u8,u8,u8')", "|V24", record)
check("np.dtype('S7, >i2, (2,3)f8')", "|V57", record)
check("np.dtype('i4,')", "|V4", record)
check("np.dtype([('f1','f8'), ('f2','i4')])", "|V12", record)
check("np.array([('hi',1)], dtype=[('name','S3'),('age','i4')])", "|V7", record)
check("np.empty(2, [('a', [('x', int)]), ('b', 'f4', (2,))])", "|V16", record)
check("np.dtype({'names':['x','y'], 'formats':['i2','i4'], 'offsets':[0,4]})", "|V8", record)
check("np.dtype({'x':('i4',0)})", "|V4", record)
check("np.dtype(('i4', (2,3)))", "|V24", "subarray dtype is not supported yet")
check("np.dtype([('a','i4',2),('b','S7')], align=True)", "|V16", "structured dtype with align=True is not supported yet")
check("np.dtype('f8', align=True)", "<f8", "dtype with align=True is not supported yet")
check("np.dtype('f8', align=False)", "<f8")
check("np.dtype('f8', copy=True)", "<f8", "dtype with copy=True or metadata is not supported yet")
check("np.dtype('>i2')", ">i2", "non-native byte order dtype '>i2' is not supported yet")
check("np.zeros(1, '>h')", ">i2", "dtype '>h' is not supported yet")
check("np.dtype('<u4')", "<u4")
check("np.dtype('>u1')", "|u1")
check("np.ndarray((2,), 'i2')", "<i2")
check("np.ndarray(shape=(2,), dtype='i2')", "<i2", "ndarray construction with keyword arguments is not supported yet")
buffer = "ndarray construction with buffer and offset is not supported yet"
check("np.ndarray(shape=(2,), dtype='i2', buffer=b'12345', offset=1)", "<i2", buffer)
check("np.ndarray((2,), '>i2', bytearray(5), 1)", ">i2", buffer)
check("np.ndarray((2,), 'u1', buffer=b'abc', offset=2, strides=(-1,))", "|u1", buffer)
check("np.ndarray((2,), 'u1', strides=(1,))", "|u1", "ndarray construction with strides is not supported yet")
check("np.ndarray((2,2), order='F')", "<f8", "ndarray construction with order is not supported yet")

check("np.array([b'hello'], dtype='S')", "|S5", flexible("S"))
check("np.dtype('>S7')", "|S7", flexible(">S7"))
check("np.dtype('V')", "|V0", flexible("V", "void"))
check("np.dtype('2i4')", "|V8", "subarray dtype is not supported yet")
check("np.array([([1,2],1)], dtype=[('x','i4',2),('y','i4')])", "|V12", record)
check("np.dtype('>i02')", ">i2", "dtype '>i02' is not supported yet")
check("np.dtype('T')", "StringDType()", "dtype 'T' is not supported yet")
check("np.dtype('O4')", "|O", "dtype 'O4' is not supported yet")
check("np.dtype('f8', metadata={})", "<f8", "dtype with copy=True or metadata is not supported yet")

for code in ("Q9z", "S-1", "S7x", "S2147483648", "Vx", "V-7", "a7", ">i3", ">int16", ">>i2", "<u3", ">U-2"):
    check(f"np.dtype({code!r})", f"TypeError: data type '{code}' not understood")
bad = "TypeError: data type 'Q9z' not understood"
check("np.array([b'x'], dtype='Q9z')", bad)
check("np.dtype('S7, Q9z')", bad)
check("np.dtype('u8,Q9z,u8')", bad)
check("np.dtype([('x','>i2'), ('y','Q9z')], align=True)", bad)
check("np.dtype('Q9z', align=True)", bad)
check("np.dtype({'names':['x'], 'formats':['Q9z']})", bad)
check("np.dtype('i4,,f8')", "SyntaxError: invalid syntax (<unknown>, line 1)")
check("np.dtype('i4,S-1')", 'ValueError: format number 2 of "i4,S-1" is not recognized')
check("np.dtype([('x',)])", "TypeError: Field elements must be 2- or 3-tuples, got '('x',)'")
check("np.dtype([(1,'f8')])", "TypeError: First element of field tuple is neither a tuple nor str")
check("np.dtype([('x','i4'),('x','f8')])", "ValueError: field 'x' occurs more than once")
check("np.dtype([('x','i4',-1)])", "ValueError: invalid shape in fixed-type tuple: dimension smaller then zero.")
check("np.dtype({'names':['x','y'], 'formats':['i4']})", "ValueError: 'names', 'formats', 'offsets', and 'titles' dict entries must have the same length")
check("np.dtype({'names':['x'], 'formats':['i4'], 'offsets':[1]}, align=True)", "ValueError: offset 1 for NumPy dtype with fields is not divisible by the field alignment 4 with align=True")
check("np.ndarray(shape=1, dtype='Q9z', buffer=b'')", bad)
check("np.ndarray(shape=1, dtype='S7', buffer=b'x')", "TypeError: buffer is too small for requested array")
check("np.ndarray(shape=2, dtype='>i2', buffer=b'1234', offset=1)", "TypeError: buffer is too small for requested array")
check("np.ndarray(shape=2, dtype='i2', buffer=1)", "TypeError: a bytes-like object is required, not 'int'")
check("np.ndarray(shape=2, strides=(10,))", "ValueError: strides is incompatible with shape of requested array and size of buffer")
check("np.ndarray(shape=-1)", "ValueError: negative dimensions are not allowed")
check("np.ndarray(shape=2, bad=True)", "TypeError: ndarray() got an unexpected keyword argument 'bad'")
check("np.ndarray(dtype='i2')", "TypeError: ndarray() missing required argument 'shape' (pos 1)")
check("np.dtype({'a':('i4',0),'b':('O',0)})", "TypeError: Cannot create a NumPy dtype with overlapping object fields")
check("np.dtype(('i4', (1,)*65))", "ValueError: invalid shape in fixed-type tuple.")
check("np.dtype('i4,2,,u8')", "SyntaxError: invalid syntax (<unknown>, line 1)")
check("np.dtype('i4, (2i4')", "SyntaxError: '(' was never closed (<unknown>, line 1)")
check("np.dtype('S7,>i3')", "TypeError: data type '>i3' not understood")
check("np.dtype('bytes0')", "TypeError: Alias 'bytes0' was removed in NumPy 2.0. Use a name without a digit at the end.")
check("np.dtype('float_')", "TypeError: data type 'float_' not understood")
check("np.dtype('complex_')", "TypeError: data type 'complex_' not understood")
check("np.ndarray(shape=1,dtype='Q9z',xyz=1)", bad)
check("np.ndarray((1,),None,None,0,None,None,False)", "TypeError: ndarray() takes at most 6 arguments (7 given)")
check("np.dtype('i4', metadata=None)", "TypeError: dtype() argument 4 must be dict, not None")
check("np.ndarray(shape=(2,), order='Z')", "ValueError: order must be one of 'C', 'F', 'A', or 'K' (got 'Z')")
check("np.dtype({'names':['a'], 'formats':['i4'], 'itemsize':3})", "ValueError: NumPy dtype descriptor requires 4 bytes, cannot override to smaller itemsize of 3")
print(count, "rows,", failed, "failed")
if failed:
    sys.exit(1)
