# DataFrame.apply of a frame with no rows or no columns, as pandas': func of an empty float64 Series, whatever the
# columns' dtypes; a value is broadcast over the other axis's labels (an empty float64 Series where there are none),
# a Series result gives a copy of the frame.
import pandas as pd
from _cases import case

f = pd.DataFrame({"a": pd.Series([], dtype="float32"), "b": pd.Series([], dtype="float32")})
e = pd.DataFrame({"a": pd.Series([], dtype="int64")})
z = pd.DataFrame(index=[0, 1])

case("float32-sum", lambda: f.apply(lambda c: c.sum()))
case("float32-sum-axis1", lambda: f.apply(lambda c: c.sum(), axis=1))
case("float32-dtype", lambda: f.apply(lambda c: c.dtype))
case("float32-len", lambda: f.apply(lambda c: len(c)))
case("float32-max", lambda: f.apply(lambda c: c.max()))
case("float32-identity.dtypes", lambda: f.apply(lambda c: c).dtypes)
case("int64-sum", lambda: e.apply(lambda c: c.sum()))
case("no-columns-sum", lambda: z.apply(lambda c: c.sum()))
case("no-columns-sum-axis1", lambda: z.apply(lambda c: c.sum(), axis=1))
case("nonempty-float32-sum", lambda: pd.DataFrame({"a": pd.Series([1.0, 2.0], dtype="float32")}).apply(lambda c: c.sum()))
