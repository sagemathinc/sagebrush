import pandas as pd
import numpy as np
import math

for values in (['-0'], ['-0', None], [' -00 ', '1.5'], [b'-0', None], ['0', None], ['-0', 'bad']):
    a = pd.to_numeric(values, errors='coerce')
    print(str(a.dtype), a.tolist(), [math.copysign(1., float(v)) for v in a.tolist()])
for text in ('2020-01-01 00:00:00', '2020-01-01 00:00:00.1', '2020-01-01 00:00:00.123456'):
    t = pd.Timestamp(text)
    for fmt in ('%N', 'x%Ny', '%%N', '%%%N', '%f:%N', '%Y-%m-%d %H:%M:%S.%N'):
        print(text, fmt, t.strftime(fmt))
