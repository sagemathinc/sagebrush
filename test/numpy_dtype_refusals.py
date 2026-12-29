# CPython 3.14.10 / NumPy 2.5.1. Run directly to recheck the reference
# column, or with --sagebrush to require the named refusals instead, or, for
# bytes data with no dtype given, an object array of the same bytes.
import sys
import warnings
from decimal import Decimal
from fractions import Fraction
import numpy as np

sys.tracebacklimit = 0
warnings.simplefilter("error")
count = 0
failed = 0


def check(expr, reference, refusal=None, ours=None):
    global count, failed
    count += 1
    expected = reference
    if "--sagebrush" in sys.argv and (refusal or ours):
        expected = "NotImplementedError: " + refusal if refusal else ours
    try:
        result = eval(expr)
        if isinstance(result, np.dtype):
            got = result.str
        elif isinstance(result, np.ndarray):
            got = (result.dtype.str, result.tolist()) if isinstance(reference, tuple) else result.dtype.str
        else:
            got = result
    except Exception as e:
        got = type(e).__name__ + ": " + str(e)
    if type(got) is not type(expected) or got != expected:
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
check("np.array([b'hello'])", "|S5", ours="|O")
check("np.asarray([[b'', b'hi']])", "|S2", ours="|O")
check("np.array(b'')", "|S1", ours="|O")
check("np.array([b'a', 3])", "|S21", ours="|O")
check("np.full(2, b'abc')", "|S3", ours="|O")
check("np.array([b'hello'], dtype=object)", "|O")
# What takes a list of bytes takes it without a bytes dtype.
for expr, code, want in (
    ("np.sort([b'b', b'a'])", "|S1", [b'a', b'b']),
):
    check(expr, (code, want), ours=("|O", want))
check("np.argsort([b'b', b'a', b'c'])", ("<i8", [1, 0, 2]))
check("int(np.count_nonzero([b'b', b'', b'c']))", 2)
check("int(np.searchsorted([b'a', b'b'], b'b'))", 1)
check("np.lexsort(([b'b', b'a'],))", ("<i8", [1, 0]))
check("np.apply_along_axis(len, 0, [b'b', b'a']).tolist()", 2)
check("np.array([b'a', None])", "|O")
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
check("np.dtype('f8', align=True)", "<f8")
check("np.dtype('f8', align=False)", "<f8")
check("np.dtype('f8', copy=True)", "<f8", None)
check("np.dtype('>i2')", ">i2")
check("np.zeros(1, '>h')", ">i2")
check("np.dtype('<u4')", "<u4")
check("np.dtype('>u1')", "|u1")
check("np.ndarray((2,), 'i2')", "<i2")

check("np.array([b'hello'], dtype='S')", "|S5", flexible("S"))
check("np.dtype('>S7')", "|S7", flexible(">S7"))
check("np.dtype('V')", "|V0", flexible("V", "void"))
check("np.dtype('2i4')", "|V8", "subarray dtype is not supported yet")
check("np.array([([1,2],1)], dtype=[('x','i4',2),('y','i4')])", "|V12", record)
check("np.dtype('>i02')", ">i2")
check("np.dtype('T')", "StringDType()", "dtype 'T' is not supported yet")
check("np.dtype('O4')", "|O", "dtype 'O4' is not supported yet")
check("np.dtype('f8', metadata={})", "<f8", "dtype with metadata is not supported yet")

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
check("np.dtype({'names':['a'], 'formats':['f8','zz']})", "|V8", record)  # extra entries are ignored
check("np.dtype({'names':['a'], 'formats':['f8','i4'], 'offsets':[0]})", "|V8", record)
check("np.dtype({'names':['a'], 'formats':['f8'], 'offsets':[0,8], 'titles':['x','y']})", "|V8", record)
check("np.dtype({'names':['a','b'], 'formats':['f8','i4'], 'offsets':[0]})", "ValueError: 'names', 'formats', 'offsets', and 'titles' dict entries must have the same length")
check("np.dtype({'names':['x'], 'formats':['i4'], 'offsets':[1]}, align=True)", "ValueError: offset 1 for NumPy dtype with fields is not divisible by the field alignment 4 with align=True")
check("np.dtype({'a':('i4',0),'b':('O',0)})", "TypeError: Cannot create a NumPy dtype with overlapping object fields")
check("np.dtype(('i4', (1,)*65))", "ValueError: invalid shape in fixed-type tuple.")
check("np.dtype('i4,2,,u8')", "SyntaxError: invalid syntax (<unknown>, line 1)")
check("np.dtype('i4, (2i4')", "SyntaxError: '(' was never closed (<unknown>, line 1)")
check("np.dtype('S7,>i3')", "TypeError: data type '>i3' not understood")
check("np.dtype('bytes0')", "TypeError: Alias 'bytes0' was removed in NumPy 2.0. Use a name without a digit at the end.")
check("np.dtype('float_')", "TypeError: data type 'float_' not understood")
check("np.dtype('complex_')", "TypeError: data type 'complex_' not understood")
check("np.dtype('i4', metadata=None)", "TypeError: dtype() argument 4 must be dict, not None")
check("np.dtype({'names':['a'], 'formats':['i4'], 'itemsize':3})", "ValueError: NumPy dtype descriptor requires 4 bytes, cannot override to smaller itemsize of 3")


# Check contents as well as discovery. A too-short U dtype only loses
# data on a later assignment, even if all initial strings fit.
def assigned():
    a = np.array([np.uint8(1), np.int8(-1), b'x', 'a'])
    a[0] = 'abcdef'
    return a


class B(bytes):
    pass


check(r"np.array([b'\xff','b',None])", ("|O", [b'\xff', 'b', None]))
check("np.array([b'x',Decimal('1.25')])", ("|O", [b'x', Decimal('1.25')]))
check("np.array([b'x',Fraction(1,2)])", ("|O", [b'x', Fraction(1, 2)]))
check("np.array([Fraction(1,2),b'x'])", ("|O", [Fraction(1, 2), b'x']))
check("np.full(2,[b'1',b'2'],object)", ("|O", [b'1', b'2']))
check("np.full(2,[b'1',b'2'],str)", ("<U1", ['1', '2']))
# Object fills keep bytes.
check("np.full(2,[b'AB',Fraction(1,2)],object)", ("|O", [b'AB', Fraction(1, 2)]))
check("np.full_like(np.array([None,None]),[b'a',b'b'])", ("|O", [b'a', b'b']))
check("np.stack([[b'a'],[None]])", ("|O", [[b'a'], [None]]))
check("np.stack([[b'a'],[b'b']])", "|S1", ours="|O")
check("np.stack([[b'a'],[b'b',b'c']])", "ValueError: all input arrays must have the same shape")
check(r"np.stack([[b'\xff'],['a'],[None]])", ("|O", [[b'\xff'], ['a'], [None]]))
check("np.shape([b'abc'])", (1,))
check("np.ndim(b'abc')", 0)
check("np.size([b'a'])", 1)
check("np.array_equal([b'a'],[b'a'])", True)
check("np.array_equiv(b'abc',b'def')", False)
check("np.isin(np.array([b'x'],object),[b'x'])", ("|b1", [True]))
check("np.array([b'',np.int8(-1),np.uint8(2)])", "|S4", ours="|O")
check("np.array([np.int8(-1),np.uint8(2),b''])", "|S6", ours="|O")

# Non-native data keeps its byte order, in a buffer reader and in the
# array constructors and casts, whatever kind of text names the dtype.
for spec in ("b'>i2'", "np.str_('>i2')", "np.array(['>i2'])[0]"):
    check(r"np.frombuffer(b'\x00\x01\x00\x02',dtype=" + spec + ").tolist()", [1, 2])
    for expr in ("np.array([1],dtype={})", "np.asarray([1],dtype={})", "np.zeros(1,dtype={})",
                 "np.ones(1,dtype={})", "np.full(1,2,dtype={})", "np.array([1]).astype({})"):
        check(expr.format(spec), ">i2")
    check("np.dtype('>i2') == " + spec, True)
    check("np.dtype('<i2') == " + spec, False)
    check("np.ndarray((1,), " + spec + ", b'\\x01\\x00').tolist()", [256])
check(r"np.frombuffer(b'\x01\x00',dtype=b'<i2').tolist()", [1])
check(r"np.frombuffer(b'x\x3f\xc0\x00\x00',dtype=b'>f4',offset=1).tolist()", [1.5])

check("np.isin([1,2,b'NA'],np.arange(20))", ("|b1", [True, True, False]))
check("np.isin(np.arange(3),[1,2,b'NA']*10)", ("|b1", [False, True, True]))
check("np.isin([1,2,b'NA',None],np.arange(3))", ("|b1", [True, True, False, False]))
# NumPy 2.5.1 removed in1d. Compare the compatibility alias with flattened isin.
with warnings.catch_warnings():
    warnings.simplefilter("ignore", DeprecationWarning)
    flat = "np.in1d([[1,2,b'NA']],np.arange(20))" if "--sagebrush" in sys.argv else "np.isin([[1,2,b'NA']],np.arange(20)).ravel()"
    check(flat, ("|b1", [True, True, False]))

# Decimal equality alone would miss a change in scale or even type.
amount = Decimal("1.20")
parts = [[b'USD'], [amount], ['paid']]
check("np.stack(parts,axis=1)", ("|O", [[b'USD', amount, 'paid']]))
check("np.stack(parts,axis=1)[0,1] is amount", True)
check("repr(np.concatenate(parts).tolist())", "[b'USD', Decimal('1.20'), 'paid']")
check("np.concatenate(parts)[1] is amount", True)
check("np.concatenate([[amount], [b'USD'], ['paid']],axis=None)", ("|O", [amount, b'USD', 'paid']))
check("np.full(2,[amount,b'USD'],object)[0] is amount", True)
check("np.full_like(np.array([None,None]),[b'USD',amount])[1] is amount", True)
check("np.shape([[amount,b'USD']])", (1, 2))
check("np.ndim([[b'USD',amount]])", 2)
check("np.size([[b'USD',amount]],axis=1)", 2)

string_field = "TypeError: StringDType is not currently supported for structured dtype fields."
check("np.dtype([('x','T')])", string_field)
check("np.dtype([('x',b'T')])", string_field)
check("np.dtype([('x','T',())])", string_field)
check("np.dtype([('x','T',2)])", "|V32", record)
check("np.dtype(dict(names=['x'],formats=['T']))", "|V16", record)
check("np.dtype({'a':('O',0),'b':('V0',1)})", "TypeError: Cannot create a NumPy dtype with overlapping object fields")
check("np.dtype({'a':('O',0),'b':('V0',0)})", "|V8", record)
for n, error in (("2**31", "ValueError: integer won't fit into a C int"),
                 ("2**63", "OverflowError: Python int too large to convert to C long")):
    check("np.dtype({'x':('i4'," + n + ")})", error)
    check(f"np.dtype(dict(names=['x'],formats=['i4'],offsets=[{n}]))", error)
    check(f"np.dtype(dict(names=['x'],formats=['i4'],itemsize={n}))", error)
check("np.dtype(dict(names=['x'],formats=['i4'],offsets=[True]))", "TypeError: an integer is required")
check("np.dtype(dict(names=['x'],formats=['i4'],itemsize=True))", "TypeError: an integer is required")
check("np.dtype({'x':('i4',True)})", "|V5", record)
check("np.dtype(('S',True))", "ValueError: invalid itemsize in generic type tuple")
check("np.dtype({0:('i4',0)})", "ValueError: field names must be strings")
for key in ("offsets", "titles"):
    check(f"np.dtype(dict(names=['x'],formats=['i4'],{key}=None))", "ValueError: 'names', 'formats', 'offsets', and 'titles' dict entries must have the same length")
check("np.dtype([(('','x'),'i4')])", "|V4", record)
check("np.dtype([(('t',''),'i4')])", "ValueError: title already used as a name or title.")
check("np.dtype({'x':('i4',0,'t'),'t':('i4',0,'t')})", "|V4", record)
check("np.dtype(('i8','O'))", "ValueError: dtypes of the form (old_dtype, new_dtype) containing the object dtype are not supported")
check("np.dtype(('i4',[]))", "ValueError: mismatch in size of old and new data-descriptor")
subarray = "subarray dtype is not supported yet"
check("np.dtype(('V',('i4',1)))", "|V4", subarray)
check("np.dtype(('i4',(2**30,0)))", "|V0", subarray)
check("np.dtype(('i4',range(2,4)))", "|V24", subarray)
check("np.dtype(('S',np.array(3)))", "|S3", subarray)
check("np.dtype(('i4',(np.int64(2),np.int64(3))))", "|V24", subarray)
check("np.dtype(('i4',(0,2**31)))", "ValueError: invalid shape in fixed-type tuple: dimension does not fit into a C int.")
check("np.dtype(('i4',(2**30,)))", "ValueError: invalid shape in fixed-type tuple: dtype size in bytes must fit into a C int.")
check("np.dtype('i4,wrong,!')", 'ValueError: format number 3 of "i4,wrong,!" is not recognized')
check("np.dtype('i4,m8[foo]')", 'TypeError: Invalid datetime unit in metadata string "[foo]"')
check("np.dtype(np.str_('S7'))", "|S7", flexible("S7"))
check("np.dtype(np.str_('i4,i4'))", "|V8", record)
check("np.dtype(b'i4,i4')", "|V8", record)
check("np.dtype([('a',b'S2'),('b','bad')])", "TypeError: data type 'bad' not understood")
check("np.dtype([('a','O+8'),('b','Q9z')])", bad)

# Pin sizes even for refused formats. Use each one as a field and
# request one byte too little, so validation must report the exact size.
for fmt, size in (("('S',np.array(3))", 3), ("('V',('i4',1))", 4), ("('i4',range(2,4))", 24),
                  ("np.str_('S7')", 7), ("b'i4,i4'", 8)):
    check(f"np.dtype(dict(names=['x'],formats=[{fmt}],itemsize={size-1}))",
          f"ValueError: NumPy dtype descriptor requires {size} bytes, cannot override to smaller itemsize of {size-1}")
check("np.dtype(dict(names=['x'],formats=[('i4',(2**30,0))],itemsize=0))", "|V0", record)

# Joins, blocks, choices and set operations keep the bytes items beside an object operand.
obj = np.array([b'a', None], dtype=object)
for expr, want in (
    ("np.append(obj, b'z')", [b'a', None, b'z']),
    ("np.append(b'z', obj)", [b'z', b'a', None]),
    ("np.append(obj, [b'z'], axis=0)", [b'a', None, b'z']),
    ("np.hstack([obj, [b'z']])", [b'a', None, b'z']),
    ("np.hstack([b'z', obj])", [b'z', b'a', None]),
    ("np.vstack([[None, 1], [b'x', b'y']])", [[None, 1], [b'x', b'y']]),
    ("np.vstack([[b'x', b'y'], obj])", [[b'x', b'y'], [b'a', None]]),
    ("np.dstack([obj, [b'x', b'y']])", [[[b'a', b'x'], [None, b'y']]]),
    ("np.column_stack([obj, [b'x', b'y']])", [[b'a', b'x'], [None, b'y']]),
    ("np.block([obj, b'z'])", [b'a', None, b'z']),
    ("np.block([[b'x', b'y'], [obj]])", [[b'x', b'y'], [b'a', None]]),
    ("np.r_[obj, [b'z']]", [b'a', None, b'z']),
    ("np.c_[obj, [b'x', b'y']]", [[b'a', b'x'], [None, b'y']]),
    ("np.where([True, False], obj, [b'x', b'y'])", [b'a', b'y']),
    ("np.where([True, False], b'z', obj)", [b'z', None]),
    ("np.select([[True, False]], [obj], b'z')", [b'a', b'z']),
    ("np.select([[True, False]], [[b'x', b'y']], obj)", [b'x', None]),
):
    check(expr, ("|O", want))
check("np.setdiff1d(np.array([b'a', b'c'], dtype=object), [b'a'])", ("|O", [b'c']))
check("np.setdiff1d(['a', 'bb'], [b'a'])", ("<U2", ['a', 'bb']))
check("np.setdiff1d([1, 2], [b'1'])", ("<i8", [1, 2]))
check("np.setdiff1d([b'a'], ['b'])", ("|S1", [b'a']), ours=("|O", [b'a']))
check("np.hstack([[b'x'], [b'yy']])", ("|S2", [b'x', b'yy']), ours=("|O", [b'x', b'yy']))
check("np.block([[b'x'], [b'yy']])", ("|S2", [[b'x'], [b'yy']]), ours=("|O", [[b'x'], [b'yy']]))
# Shapes that don't fit are NumPy's error.
for expr in ("np.vstack([[1, 2], [b'z']])", "np.block([[1, 2], [b'z']])", "np.vstack([[1, 2], [3]], dtype='u1')"):
    check(expr, "ValueError: all the input array dimensions except for the concatenation axis must match exactly, but along dimension 1, the array at index 0 has size 2 and the array at index 1 has size 1")

# vectorize's function gets bytes as they are.
kind = np.vectorize(lambda v: type(v).__name__)
check("kind([b'a', 'b'])", ("<U5", ['bytes', 'str']))
check("kind([b'a', 1, None])", ("<U8", ['bytes', 'int', 'NoneType']))
check("np.vectorize(len)([b'x', b'yy'])", ("<i8", [1, 2]))
# A NumPy scalar's own width does not carry into the result.
check("np.vectorize(lambda v, top: top - v)([10, 20], np.uint8(200)) * 2", ("<i8", [380, 360]))
check("np.vectorize(lambda v, top: top - v)([1.5, 2], np.float32(1)).dtype", "<f8")
check("np.vectorize(lambda v, w: v + w)([10, 20], [np.uint8(200), np.uint8(3)])", ("<i8", [210, 23]))
check("np.vectorize(lambda v: v == 97)(bytearray(b'ab'))", ("|b1", [True, False]))
check("np.vectorize(lambda v: v)([1, 'a'])", ("<U1", ['1', 'a']))
check("np.vectorize(len)([b'b', 3, 'a'])", "TypeError: object of type 'int' has no len()")
check("type(np.vectorize(len)([b'a', 'b'], ).tolist()[0]) is int", True)

# A dtype with an empty shape is that dtype.
for spec, want in (("('f8',())", "<f8"), ("(np.int32,())", "<i4"), ("(('f4',()),())", "<f4"), ("('U3',())", "<U3"), ("(object,())", "|O")):
    check(f"np.dtype({spec}).str", want)
check("np.zeros(2,dtype=('f4',())).dtype.str", "<f4")
check("np.array([1,2],dtype=('i4',())).dtype.str", "<i4")
check("np.dtype(('zz',()))", "TypeError: data type 'zz' not understood")

# An np.str_ names a dtype for np.dtype, but is a string for can_cast's first argument and for result_type.
for args, want in (("np.str_('f8'),'f8'", False), ("np.str_('f8'),'U5'", True), ("np.str_('f8'),'U1'", False), ("np.str_(''),'U1'", True),
                   ("np.str_('i4'),'f8','same_kind'", False), ("np.str_('i4'),'f8','unsafe'", True), ("'f8',np.str_('f4')", False),
                   ("np.str_('d'),object", True), ("'U5','f8','same_kind'", False), ("np.array(['a']).dtype,'?'", False)):
    check(f"np.can_cast({args})", want)
check("np.promote_types(np.str_('i4'),'f8').str", "<f8")

# (the functions of a number's parts refuse a loop in float16 and an array of where= by their own names)
for name, rest in (("modf", ""), ("frexp", ""), ("ldexp", ", 1")):
    pick, out = ("", "np.zeros(2)") if name == "ldexp" else ("[0]", "(None, np.zeros(2))")
    check(f"np.{name}(np.array([True]){rest}){pick}.dtype.str", "<f2",
          f"np.{name} of bool (NumPy computes it in float16): float16 (half precision) is not supported yet")
    check(f"np.{name}(np.ones(2){rest}, out={out}, where=np.array([True, True])){pick}.dtype.str", "<f8", f"np.{name}: where= is not supported yet")

print(count, "rows,", failed, "failed")
if failed:
    sys.exit(1)
