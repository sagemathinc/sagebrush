# Sage's numbers in numpy arrays and operators: Sage's numpy reads a Rational
# (1/2 in Sage mode) as the 0-d array its __array_interface__ makes, int64 for
# an integer an int64 holds, else float64 (an object past int64), in array
# creation and in an ndarray's operators; an Integer and an RR element as
# numbers too; a plain fractions.Fraction or decimal.Decimal stays an object,
# as in NumPy.
import numpy as np
from fractions import Fraction
from decimal import Decimal

def t(label, f):
    try:
        r = f()
        print(label, '::', repr(r), getattr(r, 'dtype', ''))
    except Exception as e:
        print(label, '::', type(e).__name__)

t('array of rationals', lambda: np.array([1/2, 1/3]))
t('asarray of rationals', lambda: np.asarray([1/2, 1/3]))
t('nested rationals', lambda: np.array([[1/2], [2/3]]))
t('rational and integer', lambda: np.array([1/2, 3]))
t('rationals as objects', lambda: np.array([1/2, 1/3], dtype=object))
t('arange + 1/2', lambda: np.arange(3) + 1/2)
t('1/2 + arange', lambda: 1/2 + np.arange(3))
t('arange - 1/2', lambda: np.arange(3) - 1/2)
t('arange * 2/3', lambda: np.arange(3) * (2/3))
t('arange / (1/2)', lambda: np.arange(3) / (1/2))
t('arange ** (1/2)', lambda: np.arange(3) ** (1/2))
t('float arange + 1/3', lambda: np.arange(3.0) + 1/3)
t('arange < 1/2', lambda: np.arange(3) < 1/2)
t('arange >= 1/2', lambda: np.arange(3) >= 1/2)
t('arange == 1/2', lambda: np.arange(3) == 1/2)
t('array of integers', lambda: np.array([1, 2]))
t('arange + Integer', lambda: np.arange(3) + Integer(5))
t('arange < Integer', lambda: np.arange(3) < Integer(1))
t('integer past uint64', lambda: np.array([Integer(2)^70]))
t('array of RR', lambda: np.array([RR(1.5), RR(2)]))
t('arange + RR', lambda: np.arange(3) + RR(0.5))
t('array of Fraction', lambda: np.array([Fraction(int(1), int(2))]))
t('arange + Fraction', lambda: np.arange(3) + Fraction(int(1), int(2)))
t('arange < Fraction', lambda: np.arange(3) < Fraction(int(1), int(2)))
t('array of Decimal', lambda: np.array([Decimal('1.5')]))
t('arange + Decimal', lambda: np.arange(3) + Decimal('1.5'))
t('float32 arange + 1/2', lambda: np.arange(3, dtype=np.float32) + 1/2)
t('int8 arange + 3/1', lambda: np.arange(3, dtype=np.int8) + 3/1)
t('int8 arange < 1/2', lambda: np.arange(3, dtype=np.int8) < 1/2)
t('arange // (1/2)', lambda: np.arange(3) // (1/2))
t('arange + (-1/2)', lambda: np.arange(3) + (-1/2))
t('arange & (3/1)', lambda: np.arange(3) & (3/1))
t('rational arrays added', lambda: np.array([1/2]) + np.array([1/3]))
t('rational and None', lambda: np.array([1/2, None]))
t('rational past int64', lambda: np.array([1/2, QQ(2^70)]))
t('arange + rational past int64', lambda: np.arange(3) + QQ(2^70))
t('integral rationals', lambda: np.array([1, 2, 3/1]))
t('integral rational and half', lambda: np.array([1/2, 3/1]))
t('0-d rational', lambda: np.array(1/2))
t('0-d integral rational', lambda: np.array(3/1))
t('int8 scalar and integral rational', lambda: np.array([np.int8(1), 3/1]))
t('float32 arange + 3/1', lambda: np.arange(3, dtype=np.float32) + 3/1)
t('ufunc add', lambda: np.add(np.arange(3), 1/2))
t('sin of a rational', lambda: np.sin(1/2))
t('float32 arange < 1/2', lambda: np.arange(3, dtype=np.float32) < 1/2)

# Ragged data with a rational where a float would sit: NumPy's ValueError, the
# message a Python float in the same place gives (the rational a scalar at its
# depth, never an array spread into the data).
def ragged(label, f, g):
    def err(h):
        try:
            return 'no error: ' + repr(h())
        except Exception as e:
            return '%s: %s' % (type(e).__name__, e)
    a, b = err(f), err(g)
    print(label, '::', a)
    print(label, 'as a float ::', 'same' if a == b else b)

half = float(0.5)
ragged('rational then list', lambda: np.array([1/2, [3, 4]]), lambda: np.array([half, [3, 4]]))
ragged('rational then empty list', lambda: np.array([1/2, []]), lambda: np.array([half, []]))
ragged('list then rational', lambda: np.array([[3, 4], 1/2]), lambda: np.array([[3, 4], half]))
ragged('nested rational then rational', lambda: np.array([[1/2], 1/2]), lambda: np.array([[half], half]))
ragged('rational beside a deeper list', lambda: np.array([[1/2, [3]]]), lambda: np.array([[half, [3]]]))
ragged('integral rational then list', lambda: np.array([3/1, [3, 4]]), lambda: np.array([float(3), [3, 4]]))
ragged('rational with a dtype', lambda: np.array([1/2, [3, 4]], dtype=float), lambda: np.array([half, [3, 4]], dtype=float))
t('rational then list as objects', lambda: np.array([1/2, [3, 4]], dtype=object))
