"""Execute the independent small numerical-table fixtures; never read reference source."""
import json
import math
import platform
import sys
import pandas as pd
import numpy as np


def scalar_metadata(value):
    # Observe public type/dtype before conversion to a JSON-compatible value.
    return {'scalar_type': type(value).__module__ + '.' + type(value).__name__,
            'scalar_dtype': str(value.dtype) if hasattr(value, 'dtype') else None}


def encode(value):
    if isinstance(value, pd.DataFrame):
        return {'frame': {'index': encode(value.index.tolist()), 'columns': encode(value.columns.tolist()),
                          'index_dtype': str(value.index.dtype), 'columns_dtype': str(value.columns.dtype),
                          'dtypes': [str(t) for t in value.dtypes.tolist()],
                          'data': [[encode(value.iloc[i, j]) for j in range(value.shape[1])] for i in range(value.shape[0])]}}
    if isinstance(value, pd.Series):
        return {'series': {'index': encode(value.index.tolist()), 'index_dtype': str(value.index.dtype), 'dtype': str(value.dtype),
                           'name': encode(value.name), 'data': encode(value.tolist())}}
    if value is None or isinstance(value, str):
        return value
    if isinstance(value, (bool, np.bool_)):
        return dict({'bool': bool(value)}, **scalar_metadata(value))
    if isinstance(value, (int, np.integer)):
        return dict({'integer': str(int(value))}, **scalar_metadata(value))
    if isinstance(value, (float, np.floating)):
        number = float(value)
        return dict({'float64': 'nan' if math.isnan(number) else number.hex()}, **scalar_metadata(value))
    if isinstance(value, (list, tuple)):
        return [encode(x) for x in value]
    if isinstance(value, dict):
        return {str(k): encode(v) for k, v in value.items()}
    raise TypeError('unhandled fixture result ' + type(value).__name__)


def observe(cases):
    results = []
    for case in cases:
        try:
            value = encode(eval(case['expression'], {'pd': pd, 'np': np}))
            row = {'id': case['id'], 'value': value}
        except Exception as error:
            row = {'id': case['id'], 'exception': {'type': type(error).__name__, 'message': str(error)}}
        results.append(row)
    return results


inputs = json.load(open(sys.argv[1]))
result = {'format': 1, 'cases': observe(inputs['cases'])}
if '--oracle' in sys.argv:
    assert platform.python_implementation() == 'CPython'
    assert platform.python_version() == '3.14.10'
    assert pd.__version__ == '3.1.0'
    assert np.__version__ == '2.5.1'
    result['oracle'] = {'system': 'pandas', 'version': pd.__version__, 'numpy': np.__version__,
                        'python': platform.python_version(), 'implementation': platform.python_implementation(),
                        'python_build': sys.version, 'machine': platform.machine(), 'system_platform': platform.system()}
print(json.dumps(result, sort_keys=True, allow_nan=False))
