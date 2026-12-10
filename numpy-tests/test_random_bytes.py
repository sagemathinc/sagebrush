import numpy as np

# RandomState.bytes and Generator.bytes (#6640): (length - 1) / 4 + 1 (C's division) raw 32-bit words of the stream,
# packed little-endian and cut as [:length]; the stream carries on after them (a Generator's buffered half word
# too), and bytes(0) still draws a word


def show(make, after):
    for n in (0, 1, 3, 4, 5, 8, 9, 17, 64, -1, -2, -3, -4, np.int64(6), np.uint8(3), True, 2.0, 2.5):
        r = make()
        b = r.bytes(n)
        print(repr(n), type(b).__name__, list(b), after(r))
    for n in (-8, "3", None, [2], 2**70):
        try:
            make().bytes(n)
        except (TypeError, ValueError, OverflowError) as e:
            print(repr(n), type(e).__name__)


for seed in (0, 7, 2024):
    show(lambda: np.random.RandomState(seed), lambda r: r.randint(0, 2**32, 3).tolist())
    show(lambda: np.random.default_rng(seed), lambda r: r.integers(0, 2**32, 3).tolist())
r = np.random.RandomState(1)
print(list(r.bytes(5)), list(r.bytes(3)), r.random_sample())
g = np.random.default_rng(1)
print(list(g.bytes(5)), list(g.bytes(3)), list(g.bytes(4)), g.random(), g.bit_generator.state["has_uint32"])
