import pandas as pd
import numpy as np
for f in (pd.DataFrame({'a':[1],'b':[2.5]}), pd.DataFrame({'x':[np.nan]}), pd.DataFrame({'x':[1.,np.nan]})):
    for missing in (None, 0, .5):
        a = f.to_numpy(dtype=str) if missing is None else f.to_numpy(dtype=str, na_value=missing)
        print('string', a.tolist())
for v in (0, .5, 1.5):
    f = pd.DataFrame({'a':[1], 'b':pd.Series([np.nan],dtype=pd.CategoricalDtype([1]))})
    a = f.to_numpy(na_value=v)
    print('category fill', v, str(a.dtype), a.tolist())
for values in ([pd.NaT], [pd.Timestamp('2000-01-01'),pd.NaT]):
    c = pd.Categorical(values,categories=pd.DatetimeIndex(['2000-01-01']))
    print('datetime category', np.asarray(pd.Series(c),dtype=float).tolist())
