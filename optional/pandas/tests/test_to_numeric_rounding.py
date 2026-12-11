# Deliberate difference: pandas 3.1.0's legacy parser gives 0x1.6d601ad376abap-150
# for '+.1e-44'. Sagebrush keeps correctly rounded parsing, like float() and NumPy.
import pandas as pd
import numpy as np

print('== to-numeric.correct-rounding')
text = '+.1e-44'
correct = '0x1.6d601ad376ab9p-150'
for value in (pd.to_numeric(text), pd.to_numeric([text])[0], float(text), np.array([text], dtype=float)[0]):
    actual = float(value).hex()
    assert actual == correct
    print(actual)
print('pandas 3.1.0 legacy parser:', '0x1.6d601ad376abap-150')
