# Sage 10.10. Exercise both direct constructors and elements from families.
import sys
sys.tracebacklimit = int(0)


def row(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__)


def family(F):
    return F.list(), F.cardinality()


row(lambda: Partitions(11, parts_in=[1, 3, 5]).cardinality())
row(lambda: family(Partitions(7, parts_in=[5, 1, 3, 3])))
row(lambda: family(Partitions(0, parts_in=[])))
row(lambda: family(Partitions(6, parts_in=[])))
row(lambda: family(Partitions(8, parts_in=[2, 3])))
row(lambda: ([4, 2] in Partitions(6, parts_in=[2, 3]), [3, 3] in Partitions(6, parts_in=[2, 3])))
row(lambda: Partitions(7, parts_in=[1, 3], length=3))
row(lambda: Partitions(10, max_slope=-1).cardinality())
row(lambda: family(Partitions(8, max_slope=-2)))
row(lambda: Partitions(8).last())
row(lambda: (Partitions(0).last(), Partitions(7, length=3).last(), Partitions(8, max_slope=-1).last()))
row(lambda: (Partitions(6, parts_in=[2, 3]).last(), Partitions(7, parts_in=[2]).last()))
row(lambda: Partitions(7, length=9).last())
row(lambda: Partitions(5, min_part=6).last())


def diagram(p):
    return (p.size(), p.length(), p.sign(), p.conjugate(), p.frobenius_coordinates(),
            p.cells(), p.corners(), p.arm_lengths(), p.leg_lengths(), p.hooks(),
            p.to_exp(), p.centralizer_size())


p = Partition([5, 3, 2, 2])
row(lambda: p.hook_length(1, 1))
row(lambda: p.hooks())
row(lambda: p.corners())
row(lambda: p.to_exp())
row(lambda: p.dominates([4, 4, 2, 2]))
row(lambda: p.centralizer_size())
row(lambda: p.arm_length(0, 2))
row(lambda: diagram(Partition([])))
row(lambda: diagram(Partition([4, 2, 2])))
row(lambda: diagram(Partitions(4).last()))
row(lambda: (p.arm_lengths(True), p.leg_lengths(True), p.hook_lengths(), p.frobenius_coordinates()))
row(lambda: [(p.arm_length(i, j), p.leg_length(i, j), p.hook_length(i, j),
              p.content(i, j), p.upper_hook(i, j, 2), p.lower_hook(i, j, 2)) for i, j in p.cells()])
row(lambda: (p.content(1, 2, [3]), p.content(5, 0), p.upper_hook(1, 1, 3/2)))
row(lambda: p.arm_length(1, 3))
row(lambda: p.leg_length(4, 1))
row(lambda: p.hook_length(2, 2))
row(lambda: (p.to_exp(3), p.to_exp(k=7), Partition([]).to_exp(2)))
row(lambda: [p.dominates(q) for q in ([], [6], [4, 4, 3], [4, 4, 2, 1, 1], [5, 3, 2, 2, 1], p)])
row(lambda: (p.centralizer_size(t=2), p.centralizer_size(2, 3), Partition([3, 3, 3, 1]).centralizer_size()))
row(lambda: [(q, q.is_core(2), q.core(2), q.quotient(2)) for q in Partitions(5)])
row(lambda: [(p.is_core(k), p.core(k), p.quotient(k)) for k in range(1, 7)])
row(lambda: (Partition([]).quotient(3), Partition([3, 2, 1]).is_core(2), Partition([3, 2, 1]).quotient(3)))
row(lambda: p.quotient(0))

row(lambda: family(Compositions(5, length=2)))
row(lambda: family(Compositions(7, min_part=2)))
row(lambda: Compositions(10, max_part=3).cardinality())
row(lambda: family(Compositions(5, max_part=2)))
row(lambda: family(Compositions(8, length=3, min_part=2, max_part=4)))
row(lambda: family(Compositions(0, length=0)))
row(lambda: family(Compositions(4, length=5)))
row(lambda: Composition([2, 3, 1]).to_subset())
row(lambda: Composition([1, 3, 2]).reversed())
row(lambda: Composition([2, 1, 4]).conjugate())
row(lambda: Composition([-1, 2]))
row(lambda: Composition([0, 2, 0]).to_subset())
row(lambda: [(c, c.descents(), c.peaks(), c.conjugate()) for c in Compositions(4)])
row(lambda: [c.peaks() for c in Compositions(5, length=2)])
row(lambda: Compositions(5).unrank(5).reversed().to_subset())


def refinements(c):
    return c.finer().list(), c.finer().cardinality(), list(c.fatter()), c.fatter().cardinality()


c = Composition([2, 3, 1])
row(lambda: (c.size(), c.partial_sums(), c.partial_sums(False), c.to_subset(True), c.descents(True), c.peaks()))
row(lambda: (c.complement(), c.reversed(), c.conjugate(), c.conjugate().conjugate()))
row(lambda: [c.is_finer(x) for x in ([6], [5, 1], [3, 3], [2, 3, 1], [2, 1, 2, 1])])
row(lambda: c.is_finer([4]))
row(lambda: (c.refinement_splitting([5, 1]), c.refinement_splitting_lengths([2, 4])))
row(lambda: c.refinement_splitting([3, 3]))
row(lambda: c.refinement_splitting_lengths([2]))
row(lambda: (c.fatten([2, 1]), c.fatten([1, 2]), c.fatten([1]), c.fatten([0, 3])))
row(lambda: refinements(c))
row(lambda: refinements(Composition([1, 2])))
row(lambda: refinements(Composition([])))
row(lambda: Composition([]).to_subset())
row(lambda: Composition([]).descents())
row(lambda: (Composition([]).conjugate(), Composition([]).peaks(), Composition([]).to_subset(True)))
row(lambda: Permutations(4).unrank(11))
row(lambda: (Partitions(3, min_part=2, length=0).last(), Partitions(3, max_part=2, length=4).last()))
row(lambda: Partition([]).hook_length(0, -1))
row(lambda: Partition([]).hook_length(-1, 0))
row(lambda: (p.leg_length(-1, 0), p.arm_length(0, -1), p.hook_length(0, -1)))
row(lambda: [Composition(x).conjugate() for x in ([0, 2, 0], [2, 0, 1], [0, 1, 3])])
row(lambda: Composition([2, 1]).refinement_splitting([2, 0, 1]))
row(lambda: (Partitions(5, parts_in=[1, 2]).first(), Partitions(5, parts_in=[2]).first()))


def listed_ranks(P):
    xs = P.list()
    return xs, P.unrank(-1), P.unrank(-len(xs))


def image_ends(c):
    return [(P.is_finite(), P.first(), P.last()) for P in (c.finer(), c.fatter())]


row(lambda: Partitions(5, parts_in=[2, 3], max_slope=0).list())
row(lambda: Partitions(5, parts_in=[2, 3], min_part=1).list())
row(lambda: Partitions(5, parts_in=[2, 3], min_part=1, max_slope=0))
row(lambda: Partitions(5, parts_in=[2, 3], min_part=0))
row(lambda: Partitions(5, parts_in=[2, 3], max_slope=-1))
row(lambda: Partitions(9, parts_in=[2, 3]).unrank(-1))
row(lambda: listed_ranks(Partitions(5, parts_in=[2, 3])))
row(lambda: listed_ranks(Partitions(6, parts_in=[2, 3])))
row(lambda: listed_ranks(Compositions(4, length=2)))
row(lambda: Partitions(5, max_slope=-1, min_part=6).last())
row(lambda: Partitions(5, max_slope=-1, min_part=6).first())
row(lambda: Partitions(5, max_slope=0, min_part=6).last())
row(lambda: image_ends(Composition([1, 2])))
row(lambda: image_ends(Composition([])))
row(lambda: image_ends(Composition([1, 0, 2])))
row(lambda: Composition([1, 2]).reversed().parent())
row(lambda: (Composition([]).parent() is Compositions(), Compositions(4).unrank(2).reversed().parent(),
             Compositions(4, length=2).first().complement().parent()))
row(lambda: (len(Composition([17]).finer().list()), len(Composition([1]*17).fatter().list())))


def composition_parent(P):
    x = P.first()
    return (x.parent() == P, Composition(x) is x, Composition(x).parent(),
            Compositions()(x).parent(), x.parent() == Compositions(3))


def shared_listing(P, Q):
    xs = P.list()
    return P is Q, xs[-1], Q.unrank(-1)


def specialize():
    z = var("z")
    a = Partition([2, 1]).centralizer_size(t=z, q=z)
    return a, a.parent(), a.subs(z=1), a.subs(z=-1)


row(lambda: Compositions(10**12, length=1).list())
row(lambda: Compositions(10**12, min_part=10**12).list())
row(lambda: shared_listing(Compositions(4), Compositions(4)))
row(lambda: shared_listing(Partitions(4, parts_in=[1, 2]), Partitions(4, parts_in=[2, 1, 2])))
row(lambda: shared_listing(Compositions(4, length=2), Compositions(4, length=2)))
row(lambda: composition_parent(Compositions(3)))
row(lambda: composition_parent(Compositions(3, length=2)))
row(lambda: Composition([QQ(1), Integer(2)]))
row(lambda: Composition([1.0, 2]))
row(lambda: Composition([True, int(2)]))
row(lambda: (len(Composition([1, 2]).finer()), len(Composition([1, 2]).fatter())))
row(lambda: c in c.finer())
row(lambda: c in c.fatter())
row(specialize)
row(lambda: Partition([2, 1]).centralizer_size(t=1, q=1))
row(lambda: Partitions(5, parts_in=[0, 1]))
row(lambda: Partitions(5, parts_in=[0, 1]).first())
row(lambda: Partitions(5, parts_in=[0, 1]).list())
row(lambda: Partitions(5, parts_in=[0, 1]).cardinality())
row(lambda: Partitions(5, parts_in=None))
row(lambda: (Compositions(3).last(), Compositions(3, length=2).last(), Compositions().an_element()))
row(lambda: [P.is_finite() for P in (Compositions(3), Partitions(3), Permutations(3))])
row(lambda: Partitions(0, length=1, max_part=1).an_element())
row(lambda: (Partitions(-1).list(), Partitions(-1).first(), Partitions(-1).last()))
row(lambda: Partitions(4, parts_in=[2, 3]) == Partitions(4, parts_in=[3, 2]))
row(lambda: (Partitions(5, length=2), Partitions(5, length=2, max_part=3)))
row(lambda: [Composition([3, 1]).is_finer(x) for x in ([4, -1, 1], [3, 0, 1])])
def absent(name):
    try:
        return getattr(Compositions(), name)
    except AttributeError as e:
        return str(e)
for name in ("first", "last", "unrank", "rank", "next", "list", "random_element"):
    row(lambda: absent(name))
row(lambda: Compositions().rank(Composition([1, 0, 2])))
row(lambda: Compositions()[3])
row(lambda: Compositions()[1:4])
row(lambda: (Compositions().an_element(), Composition([1, 0, 2]) in Compositions(), Compositions().cardinality(), Compositions().is_finite()))
row(lambda: (Partitions().rank(Partition([4, 2])), Partitions().unrank(3), Partitions()[1:4], Partitions().first()))
