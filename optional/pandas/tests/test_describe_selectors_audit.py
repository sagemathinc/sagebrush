import pandas as pd
import numpy as np
f = pd.DataFrame({'i8':pd.Series([1]).astype('int8'), 'i32':pd.Series([1]).astype('int32'), 'i64':[1],
                  'f32':pd.Series([1],dtype='float32'), 'f64':[1.0], 's':['a'], 'o':pd.Series(['b'],dtype=object)})
for number, selector in enumerate(('int', int, 'float', float, np.int64, np.float64, np.dtype('int64'), np.dtype('O'), 'object', pd.StringDtype(), pd.StringDtype(na_value=np.nan))):
    for operation in ('include', 'exclude'):
        try:
            print(number, operation, f.describe(**{operation: selector}).columns.tolist())
        except Exception as e:
            print(number, operation, type(e).__name__, str(e))
