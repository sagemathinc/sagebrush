# CPython 3.14.10 / NumPy 2.5.1. Run directly to recheck the reference
# column, or with --sagebrush to require the named refusals instead.
import sys
import warnings
from decimal import Decimal
from fractions import Fraction
import numpy as np

sys.tracebacklimit = 0
warnings.simplefilter("error")
count = 0
failed = 0


def check(expr, reference, refusal=None):
    global count, failed
    count += 1
    expected = "NotImplementedError: " + refusal if refusal and "--sagebrush" in sys.argv else reference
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


check("assigned()", ("<U6", ['abcdef', '-1', 'x', 'a']))
check("np.array([b'x',np.uint8(1),np.int8(-1),'a'])", ("<U4", ['x', '1', '-1', 'a']))
check(r"np.array([b'\xff','b',None])", ("|O", [b'\xff', 'b', None]))
check(r"np.array([b'\xff','b'])", "UnicodeDecodeError: 'ascii' codec can't decode byte 0xff in position 0: ordinal not in range(128)")
check("np.array([b'x',Decimal('1.25')])", ("|O", [b'x', Decimal('1.25')]))
check("np.array([b'x',Fraction(1,2)])", ("|O", [b'x', Fraction(1, 2)]))
check("np.array([Fraction(1,2),b'x'])", ("|O", [Fraction(1, 2), b'x']))
check("np.full(2,[b'1',b'2'],object)", ("|O", [b'1', b'2']))
check("np.full(2,[b'1',b'2'],str)", ("<U1", ['1', '2']))
# Mixed object fills keep bytes for object and decode them before the Unicode cast.
check("np.full(range(2,3),[b'AB',Fraction(1,2)],'U4')", ("<U4", ['AB', '1/2']))
check("np.full(2,[b'AB',Fraction(1,2)],object)", ("|O", [b'AB', Fraction(1, 2)]))
check("np.full(2,(None,b'3'),str)", ("<U1", ['N', '3']))
check(r"np.full(2,[b'\xff',None],str)", "UnicodeDecodeError: 'ascii' codec can't decode byte 0xff in position 0: ordinal not in range(128)")
check("np.full_like(np.array([None,None]),[b'a',b'b'])", ("|O", [b'a', b'b']))
check("np.full(2,[b'1',2],object)", ("|O", [b'1', b'2']))
check("np.stack([[b'a'],[None]])", ("|O", [[b'a'], [None]]))
check("np.stack([[b'a'],['b']])", ("<U1", [['a'], ['b']]))
check("np.stack([[b'a'],[b'b']])", "|S1", flexible("S1"))
check("np.stack([[b'a'],[b'b',b'c']])", "ValueError: all input arrays must have the same shape")
check(r"np.stack([[b'\xff'],['a'],[None]])", ("|O", [[b'\xff'], ['a'], [None]]))
check("np.shape([b'abc'])", (1,))
check("np.ndim(b'abc')", 0)
check("np.size([b'a'])", 1)
check("np.array_equal([b'a'],[b'a'])", True)
check("np.array_equiv(b'abc',b'def')", False)
check("np.isin(np.array([b'x'],object),[b'x'])", ("|b1", [True]))
check("np.array_equal([b'a',1],[b'a',b'1'])", True)
check("np.array([b'',np.int8(-1),np.uint8(2)])", "|S4", flexible("S4"))
check("np.array([np.int8(-1),np.uint8(2),b''])", "|S6", flexible("S6"))
check("np.array([B(b'12')])", ("|i1", [12]))
check("np.array([B(b'x'),'a'])", ("<U4", ['x', 'a']))
check("np.array([B(b'x')])", "ValueError: invalid literal for int() with base 10: b'x'")
check("np.array([B(b'128')])", "OverflowError: Python integer 128 out of bounds for int8")

# A buffer reader accepts non-native data and returns native values.
# Array constructors and casts must refuse to claim that byte order.
for spec in ("b'>i2'", "np.str_('>i2')", "np.array(['>i2'])[0]"):
    check(r"np.frombuffer(b'\x00\x01\x00\x02',dtype=" + spec + ").tolist()", [1, 2])
    for expr in ("np.array([1],dtype={})", "np.asarray([1],dtype={})", "np.zeros(1,dtype={})",
                 "np.ones(1,dtype={})", "np.full(1,2,dtype={})", "np.array([1]).astype({})"):
        check(expr.format(spec), ">i2", "non-native byte order dtype '>i2' is not supported yet")
check(r"np.frombuffer(b'\x01\x00',dtype=b'<i2').tolist()", [1])
check(r"np.frombuffer(b'x\x3f\xc0\x00\x00',dtype=b'>f4',offset=1).tolist()", [1.5])

# The sort path compares in a common dtype. Short lists and actual
# object operands use pairwise equality without that promotion.
check("np.isin([1,2,b'NA'],np.arange(20))", ("|b1", [True, True, False]))
check("np.isin([1,2,b'NA'],np.arange(3))", ("|b1", [False, False, False]))
check("np.isin([b'1',2,b'NA'],np.arange(20),invert=True)", ("|b1", [False, False, True]))
check("np.isin(np.arange(3),[1,2,b'NA']*10)", ("|b1", [False, True, True]))
check("np.isin([1,2,b'NA'],[b'1',b'2'])", ("|b1", [True, True, False]))
check("np.isin([1,2,b'NA'],np.array([1,b'2'],object))", ("|b1", [False, True, False]))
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
check("np.array_equal([b'1',2],[b'1',b'2'])", True)
check("np.array_equiv([[b'1',2]],[b'1',b'2'])", True)

# An object destination must win before promotion across operands.
mixed = [[b'USD'], [1], ['paid']]
objects = [('bytes', b'USD'), ('int', 1), ('str', 'paid')]
strings = [('str_', 'USD'), ('str_', '1'), ('str_', 'paid')]
both = "TypeError: concatenate() only takes `out` or `dtype` as an argument, but both were provided."


def joined(a, out=None):
    return (a.shape, out is None or a is out, [(type(x).__name__, x) for x in a.flat])


check("joined(np.concatenate(mixed,dtype=object))", ((3,), True, objects))
dest = np.empty(3, object)
check("joined(np.concatenate(mixed,out=dest),dest)", ((3,), True, objects))
check("joined(np.concatenate(mixed,out=dest,dtype=object),dest)", both)
text_dest = np.empty(3, 'U4')
check("joined(np.concatenate(mixed,out=text_dest),text_dest)", ((3,), True, strings))
check("joined(np.stack(mixed,dtype=object))", ((3, 1), True, objects))
stack_dest = np.empty((1, 3), object)
check("joined(np.stack(mixed,axis=1,out=stack_dest),stack_dest)", ((1, 3), True, objects))
check("joined(np.stack(mixed,axis=1,out=stack_dest,dtype=object),stack_dest)", both)
check("joined(np.hstack(mixed,dtype='O'))", ((3,), True, objects))
check("joined(np.vstack(mixed,dtype=np.dtype('O')))", ((3, 1), True, objects))
check(r"joined(np.concatenate([[b'\xff'],[1],['paid']],axis=None,dtype=np.object_))",
      ((3,), True, [('bytes', b'\xff'), ('int', 1), ('str', 'paid')]))
check("joined(np.concatenate([[b'x',1],[b'y']],dtype=object))",
      ((3,), True, [('bytes', b'x'), ('bytes', b'1'), ('bytes', b'y')]))
check("joined(np.stack(mixed,out=dest),dest)", "ValueError: Output array has wrong dimensionality")
check("joined(np.concatenate(mixed,out=np.empty(2,object)))", "ValueError: Output array is the wrong shape")
check("joined(np.concatenate(mixed,axis=None,out=np.empty(2,object)))", "ValueError: Output array is the wrong size")
check("joined(np.stack([[1],[1,2]],out=dest,dtype=object))", "ValueError: all input arrays must have the same shape")
check("joined(np.concatenate(mixed,out=np.empty(3,int)))",
      "TypeError: Cannot cast array data from dtype('S3') to dtype('int64') according to the rule 'same_kind'")
check("joined(np.stack([1.25,2],dtype=int))",
      "TypeError: Cannot cast array data from dtype('float64') to dtype('int64') according to the rule 'same_kind'")
check("joined(np.stack([1,2],dtype=float))", ((2,), True, [('float64', 1.0), ('float64', 2.0)]))
check("joined(np.concatenate([[1],[False]],dtype='U4'))", ((2,), True, [('str_', '1'), ('str_', 'Fals')]))
check("joined(np.concatenate([[None],[1]],dtype=str))", "TypeError: cannot cast dtype object to <class 'numpy.dtypes.StrDType'>.")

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

# Joins, blocks, choices and set operations read every operand before any is
# converted alone: an object operand keeps the others' bytes items.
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
check("np.setdiff1d([b'a'], ['b'])", ("|S1", [b'a']), flexible("S1"))
check("np.hstack([['s'], [b'z']])", ("<U1", ['s', 'z']))
check("np.block([['s'], [b'z']])", ("<U1", [['s'], ['z']]))
check("np.hstack([[b'x'], [b'yy']])", ("|S2", [b'x', b'yy']), flexible("S2"))
check("np.block([[b'x'], [b'yy']])", ("|S2", [[b'x'], [b'yy']]), flexible("S2"))
# Shapes that don't fit are reported before a refusal or a cast error.
for expr in ("np.vstack([[1, 2], [b'z']])", "np.block([[1, 2], [b'z']])", "np.vstack([[1, 2], [3]], dtype='u1')"):
    check(expr, "ValueError: all the input array dimensions except for the concatenation axis must match exactly, but along dimension 1, the array at index 0 has size 2 and the array at index 1 has size 1")

# A bare Python int takes the destination's dtype, wrapping. An int64 doesn't.
u1 = np.array([1, 2], 'u1')
check("np.concatenate([u1, 3], axis=None, dtype='u1')", ("|u1", [1, 2, 3]))
check("np.concatenate([u1, 300], axis=None, dtype='u1')", ("|u1", [1, 2, 44]))
check("np.concatenate([u1, -1], axis=None, out=np.empty(3, 'u1'))", ("|u1", [1, 2, 255]))
for bad_scalar, dt in (("3.5", "float64"), ("np.int64(3)", "int64")):
    try:
        eval(f"np.concatenate([u1, {bad_scalar}], axis=None, dtype='u1')")
        got = None
    except TypeError as e:
        got = f"from dtype('{dt}') to dtype('uint8') according to the rule 'same_kind'" in str(e)
    check("got", True)

# vectorize's function gets the items as they are.
kind = np.vectorize(lambda v: type(v).__name__)
check("kind([b'a', 'b'])", ("<U5", ['bytes', 'str']))
check("kind([b'a', 1, None])", ("<U8", ['bytes', 'int', 'NoneType']))
check("kind([1, 2.5])", ("<U5", ['int', 'float']))
check("np.vectorize(len)([b'x', b'yy'])", ("<i8", [1, 2]))
check("np.vectorize(len)([b'b', 3, 'a'])", "TypeError: object of type 'int' has no len()")
check("type(np.vectorize(len)([b'a', 'b'], ).tolist()[0]) is int", True)

# What can't be read as an array equals nothing.
check(r"np.array_equal([b'\xff', 'a'], [1])", False)
check(r"np.array_equiv([1], [b'\xff', 'a'])", False)
check("np.array_equal([[1], [1, 2]], [1])", False)

print(count, "rows,", failed, "failed")
if failed:
    sys.exit(1)
