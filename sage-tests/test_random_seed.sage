# set_random_seed makes a session's random streams reproducible: the same seed, the same numbers, in Sage 10.10 and in
# Sagebrush alike.  The numbers themselves differ (Sagebrush's streams are its own: test_random_seed.deviations.md),
# so only their reproducibility and ranges are compared.
def again(seed, draw):
    set_random_seed(seed); a = draw()
    set_random_seed(seed); b = draw()
    return a == b

for seed in [0, 1, 107, 2^70]:
    print(seed, again(seed, lambda: [random() for _ in range(5)]), again(seed, lambda: [randint(1, 10^9) for _ in range(5)]),
          again(seed, lambda: [ZZ.random_element(10^6) for _ in range(5)]), again(seed, lambda: [QQ.random_element() for _ in range(3)]))
set_random_seed(3)
v = [random() for _ in range(1000)]
print(all(0 <= t < 1 for t in v), len(set(v)) == 1000)
w = [randint(5, 9) for _ in range(1000)]
print(min(w), max(w))
