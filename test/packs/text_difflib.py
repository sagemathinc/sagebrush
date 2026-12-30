# difflib.SequenceMatcher on sequences long enough for the kernel (engine/algo-text-difflib) and just too short for it,
# against CPython 3.14.10, whose output is text_difflib.expected.
import difflib, hashlib, random
from difflib import SequenceMatcher, get_close_matches, unified_diff
import numpy  # (where it is loaded already, the kernel is asked sooner)


def show(tag, s):
    blocks = s.get_matching_blocks()
    print(tag, len(blocks), hashlib.sha256(repr([tuple(b) for b in blocks]).encode()).hexdigest()[:16], s.ratio().hex(),
          hashlib.sha256(repr(s.get_opcodes()).encode()).hexdigest()[:16], [tuple(b) for b in blocks[:3]])


r = random.Random(1)
def edited(a, k, new):
    a = list(a)
    for _ in range(k):
        i = r.randrange(len(a) + 1)
        a[i:i + r.randrange(4)] = [new() for _ in range(r.randrange(4))]
    return a


for k in range(60):
    n = r.choice([900, 999, 1000, 1001, 2000, 5000])
    letters = r.choice(["ab", "abcd ", "abcdefghijklmnopqrstuvwxyz \n", "a\u00e9\u4e2d\U0001f600\ud800 \n"])
    new = lambda: r.choice(letters)
    a = [new() for _ in range(n)]
    b = edited(a, r.choice([0, 1, 10, 100]), new)
    if k % 3 == 0:  # lines
        new = lambda: "".join(r.choice(letters) for _ in range(r.randrange(3))) + "\n"
        a = [new() for _ in range(n)]
        b = edited(a, r.choice([1, 10, 100]), new)
        if k % 2:
            b = tuple(b)
    else:
        a, b = "".join(a), "".join(b)
    junk = r.choice([None, None, lambda x: x == " ", lambda x: x in "a\n", lambda x: True])
    show(f"{k} {n} {len(a)} {len(b)}", SequenceMatcher(junk, a, b, autojunk=r.random() < 0.5))

# one matcher, its first sequence replaced; an empty one; nothing in common
s = SequenceMatcher(None, "", "xyz" * 1000)
for a in ("", "abc" * 1000, "zyx" * 900, "xyz" * 1001, "xyz" * 1000):
    s.set_seq1(a)
    show("set_seq1", s)
# elements that aren't strings, and a class of its own: CPython's code
nan = float("nan")
show("numbers", SequenceMatcher(None, [1, 2.0, nan, True] * 500, [nan, 1, 2] * 500))
class Mine(SequenceMatcher):
    def find_longest_match(self, *a):
        return difflib.Match(a[0], a[2], 0)
show("own", Mine(None, "ab" * 1000, "ab" * 1000))
show("bytes", SequenceMatcher(None, b"abc" * 1000, b"bca" * 1000))
class NoIter(list):
    __iter__ = None
show("no iter", SequenceMatcher(None, NoIter(range(1000)), range(1000)))
# a matcher changed after it was made: what it left out as popular stays so, and its own find_longest_match counts
for first in False, True:
    s = SequenceMatcher(None, "b" + "a" * 1000, "a" * 1000, autojunk=first)
    s.autojunk = not first
    show("autojunk", s)
s = SequenceMatcher(None, "a" * 1000, "a" * 1000, autojunk=False)
s.find_longest_match = lambda *r: difflib.Match(r[0], r[2], 0)
show("its own", s)
a = ["line %d\n" % (i % 700) for i in range(3000)]
b = edited(a, 50, lambda: "new\n")
print(hashlib.sha256("".join(unified_diff(a, b)).encode()).hexdigest()[:16], [len(g) for g in SequenceMatcher(None, a, b).get_grouped_opcodes(2)][:9])
print([(len(x), x[-1]) for x in get_close_matches("x" * 1500 + "y" * 600, ["x" * 1500 + "z" * 600, "y" * 2000, "x" * 1400 + "y" * 700])])
