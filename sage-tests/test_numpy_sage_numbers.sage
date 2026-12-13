# Sage's numbers in numpy arrays and operators: Sage's numpy reads a Rational
# (1/2 in Sage mode), an Integer and an RR element as a number, float64 or
# int64, and an ndarray operator with a Rational defers to the Rational's own
# reflected operator and the coercion model; a plain fractions.Fraction or
# decimal.Decimal stays an object, as in NumPy.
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
