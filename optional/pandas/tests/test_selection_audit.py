import pandas as pd

for values in ([], [1], [1, 2]):
    s = pd.Series(values, dtype='int64')
    s[...] = 7
    print('ellipsis scalar', s.index.tolist(), s.tolist())
    if len(s):
        s[...] = list(range(len(s)))
        print('ellipsis list', s.index.tolist(), s.tolist(), s[...].tolist())

f = pd.DataFrame({'k': [0, 1, 0], 'x': [1, 2, 3], 'y': [4, 5, 6]})
for cols in (['x'], ['y', 'x'], ['k', 'x'], []):
    g = f.groupby('k')[cols]
    print('selection', cols, g.get_group(0).columns.tolist())
    print('iteration', [(key, group.columns.tolist()) for key, group in g])
    print('sum', g.sum().columns.tolist())
print('unselected', f.groupby('k').get_group(0).columns.tolist())
print('series group', f.groupby('k')['x'].get_group(0).tolist())
