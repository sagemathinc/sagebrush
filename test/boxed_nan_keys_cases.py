import struct

class F(float):
    pass

for make in [lambda: float("-nan"), lambda: struct.unpack("d", bytes.fromhex("010000000000f87f"))[0], lambda: F("nan"), lambda: F("-nan")]:
    a, b = make(), make()
    d = {a: "a", b: "b"}
    print(a is b, a == b, hash(a) == object.__hash__(a), hash(b) == object.__hash__(b), len(d), d[a], d[b], {a: 7}.get(b), len({a, b}))
    print(d.pop(a), len(d), d.get(b), b in d, a in d)
    print(float.__hash__(b) == object.__hash__(b), len({(a,): 1, (b,): 2}))
for n in [0, 1, -1, 0.5, float("inf"), float("-inf")]:
    x = F(n)
    print(hash(x) == hash(n), {x: 7}.get(n), {n: 8}.get(x))

x = float("nan")
print(hash(x) == float.__hash__(x))
