import pandas as pd
import math
for dt, low, high in (('int8',-128,127),('int16',-32768,32767),('int32',-2147483648,2147483647)):
    for data in ([low,high], [low,0,high], [1,2,3]):
        x = pd.DataFrame({'x': data}).astype(dt).describe(percentiles=[0,.25,.5,.75,1])['x']
        print(dt, data, x.tolist())
for values in ([float('inf')], [float('-inf')], [1.,float('inf')], [float('-inf'),float('inf')], [1.], [1.,2.]):
    print(values, pd.DataFrame({'x':values}).describe(percentiles=[0,.25,.5,.75,1])['x'].tolist())
