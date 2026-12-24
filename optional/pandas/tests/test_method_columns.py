# Method attributes win over same-named columns. Values recorded from pandas 3.1.0.
import pandas as pd
from _cases import case


def frame():
    return pd.DataFrame({"merge": [7], "to_csv": [8], "assign": [9], "where": [10], "ordinary": [11]})


def assigned():
    d = pd.DataFrame({"k": [0]})
    out = d.assign(merge=7, to_csv=8, assign=9, where=10,
                   flag=lambda f: callable(f.merge) and callable(f.to_csv) and callable(f.assign))
    return [out["flag"].tolist(), out["merge"].tolist(), out["to_csv"].tolist(),
            out["assign"].tolist(), out["where"].tolist(), list(d.columns)]


case("assign-callable-merge", lambda: pd.DataFrame({"k": [0]}).assign(merge=7, flag=lambda f: callable(f.merge))["flag"].tolist())
case("method-collisions", lambda: [callable(getattr(frame(), n)) for n in ["merge", "to_csv", "assign"]])
case("column-values", lambda: [frame()[n].tolist() for n in ["merge", "to_csv", "assign", "where"]])
case("ordinary-column", lambda: frame().ordinary.tolist())
case("assigned-collisions", assigned)
for name in ["merge", "to_csv", "assign"]:
    case("empty-" + name, lambda name=name: callable(getattr(pd.DataFrame({name: []}), name)))
    case("duplicate-" + name, lambda name=name: [callable(getattr(pd.DataFrame([[1, 2]], columns=[name, name]), name)), pd.DataFrame([[1, 2]], columns=[name, name])[name].shape])
