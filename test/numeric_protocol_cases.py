# Values, types, and exception classes recorded with CPython 3.14.10 (python3 -I).
import warnings


class Index:
    def __index__(self):
        return -23


class IntSubclass(int):
    pass


def cases(item, *expressions):
    for expression in expressions:
        try:
            value = eval(expression)
        except Exception as exc:
            result = 'raises ' + type(exc).__name__
        else:
            if type(value) is complex:
                digits = value.real.hex() + ' ' + value.imag.hex()
            elif type(value) is float:
                digits = value.hex()
            else:
                digits = repr(value)
            result = type(value).__name__ + ' ' + digits
        print(item, expression, result, sep=' | ')


cases(1,
      'round(5e22, -23)',
      'round(5.0000000000000004e22, -23)',
      'round(-5.0000000000000004e22, Index())',
      'float.__round__(1e23, -23)',
      'round(150.0, -2)', 'round(250.0, -2)', 'round(-250.0, -2)',
      'round(-50.0, -2)', 'round(-1.0, -309)', 'round(-1.0, -10**400)',
      'round(1.4e308, -308)', 'round(1.7976931348623157e308, -308)',
      'round(-1.7976931348623157e308, -308)', 'round(150, -2)')

cases(2,
      "float('inf') / complex(8e307, 8e307)",
      "float('inf') / complex(9e307, 9e307)",
      "float('-inf') / complex(-8.9e307, 9.1e307)",
      "complex(float('inf'), 0.0) / complex(9e307, 9e307)",
      "1.0 / complex(float('-inf'), float('inf'))",
      '1.0 / complex(-2.0, 0.0)', '1.0 / 0j')

cases(3,
      '(0.3+0.5j) ** 1.5', '(0.3-0.5j) ** (1+0.5j)',
      '(-0.881431095269555-2.298491782277441j) ** -4.879604291860375',
      'complex(3e-310, 5e-310) ** 0.5', 'complex(9e307, 9e307) ** 0.5',
      'complex(-2.0, -0.0) ** 0.5', '(1+2j) ** -3')

cases(4,
      "float('-inf') ** -0.5", "float('-inf') ** 0.5", "float('-inf') ** -3",
      "float('-inf') ** 3", "(-1.0) ** float('inf')", "float('nan') ** float('-inf')",
      "0.0 ** float('-inf')", "(-0.0) ** float('inf')", '(-0.0) ** 3.0',
      '0.0 ** -0.5', '(-2.0) ** 0.5')

for name in ('and', 'or', 'xor', 'rand', 'ror', 'rxor'):
    cases(5, f'int.__{name}__(True, True)', f'int.__{name}__(True, False)')
cases(5, 'True & True', 'True | False', 'False ^ False', 'True & 1', 'True | IntSubclass(2)')

for name in ('and', 'or', 'xor', 'rand', 'ror', 'rxor'):
    cases(6, f'bool.__{name}__(1, True)', f'bool.__{name}__(True, False)',
          f'bool.__{name}__(True, 3)', f'bool.__{name}__(True, None)')
with warnings.catch_warnings():
    warnings.simplefilter('error', DeprecationWarning)
    cases(6, '~False', 'bool.__invert__(True)', 'bool.__invert__(1)', 'int.__invert__(True)', '~1')
    warnings.simplefilter('ignore', DeprecationWarning)
    cases(6, '~True')

cases(7, 'pow(1j, 2**1024, 3)', 'pow(1j, 2**1023, 3)', 'pow(2**1024, 1j, 3)',
      'pow(2**1024, 2, 1j)', 'pow(None, 2**1024, 1j)',
      'complex.__pow__(1j, None, 3)', 'complex.__pow__(1j, 2**1024, 3)',
      'complex.__pow__(1j, 2, 0)', 'complex.__pow__(1j, 2, None)')

cases(8, 'complex.__rpow__(2j, 1)', 'complex.__rpow__(2j, 1, None)',
      'complex.__rpow__(2j, 1, 3)', 'complex.__rpow__(2j, 2**1024, 3)',
      'complex.__rpow__(2j, None, 3)')

cases(9, 'float.__pow__(1.0, None, 3)', 'float.__rpow__(1.0, None, 3)',
      'float.__pow__(1.0, 2**1024, 3)', 'float.__rpow__(1.0, 2**1024, 3)',
      'float.__pow__(1.0, None, None)', 'float.__rpow__(2.0, 3, None)',
      'int.__pow__(1, None, 3)', 'int.__rpow__(2, 3, 5)')
