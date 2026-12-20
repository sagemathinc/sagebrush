# Cartesian products, pinned against Sage 10.10.
import itertools
import sys
sys.tracebacklimit = int(0)


def show(label, f):
    try:
        print(label, f())
    except Exception as e:
        print(label, type(e).__name__)


def missing_attribute():
    try:
        return cartesian_product([Set([1]), Set([2])]).series()
    except AttributeError as e:
        return "has no attribute 'series'" in str(e)


def geometry():
    point = Polyhedron(vertices=[[1]])
    line = Polyhedron(lines=[[1]])
    ray = Polyhedron(rays=[[1]])
    empty = Polyhedron()
    interval = Polyhedron(vertices=[[0], [1]], base_ring=RDF)
    big = Polyhedron(vertices=[[10^10]])
    third = Polyhedron(vertices=[[1/3]])
    show("line", lambda: line.cartesian_product(point).f_vector())
    show("reverse", lambda: (point * line).f_vector())
    show("translated", lambda: Polyhedron(vertices=[[0, 1]], lines=[[1, 0]]).inequalities_list())
    show("empty", lambda: [P.cartesian_product(Q).is_empty()
                           for P, Q in [(empty, ray), (line, empty), (empty * line, ray)]])
    show("ambient", lambda: (Polyhedron(ambient_dim=2) * interval).parent())
    show("class", lambda: isinstance(point.cartesian_product(point), type(point)))
    show("coercion", lambda: [(P * Q).base_ring() for P, Q in
                              [(point, third), (third, point), (third, interval), (interval, third)]])
    show("backend", lambda: [isinstance(P * Q, type(R)) for P, Q, R in
                             [(point, third, third), (third, interval, interval),
                              (empty, interval, interval), (line, ray, ray)]])
    cdd = Polyhedron(vertices=[[0], [1]], base_ring=QQ, backend="cdd")
    show("left backend", lambda: isinstance(cdd * point, type(cdd)))
    show("large", lambda: [(P.dim(), P.n_vertices(), P.contains(x), P.contains(y))
                           for P, x, y in [(big.cartesian_product(interval), [10^10, 1], [10^10+1, 1]),
                                           (interval.product(big), [0, 10^10], [0, 0])]])
    show("near", lambda: [(third * interval).contains([1/3 + d, 0])
                          for d in [0, 1/10^7, 1/10^6]])
    show("boundary", lambda: [(interval * point).contains([d, 1])
                              for d in [-1/10^7, -1/10^5, 1, 2]])
    show("relative", lambda: [(interval * point).relative_interior_contains([d, 1])
                              for d in [0, -1/10^7, -1/10^5]])
    show("rays", lambda: ray.cartesian_product(ray).inequalities_list())
    show("strip", lambda: (line * Polyhedron(vertices=[[0], [1]])).f_vector())


try:
    geometry()
except Exception as e:
    print(type(e).__name__, str(e))

show("finite", lambda: cartesian_product([GF(2), GF(3)]).cardinality())
show("nullary", lambda: list(cartesian_product([])))
show("square", lambda: graphs.PathGraph(2).cartesian_product(graphs.PathGraph(2)).size())
show("order", lambda: DiGraph(1).cartesian_product(DiGraph(2)).order())
show("isolated", lambda: DiGraph(1).cartesian_product(DiGraph(2)).vertices(sort=True))
show("arcs", lambda: DiGraph([(0, 1, 'a')]).cartesian_product(DiGraph([(3, 2, 'b')])).edges(sort=True))
show("mixed", lambda: Graph().cartesian_product(DiGraph()))
show("one", lambda: ZZ.cartesian_product(QQ).one())
show("parent", lambda: ZZ.cartesian_product(QQ).one().parent() is cartesian_product([ZZ, QQ]))
show("fields", lambda: (GF(2).cartesian_product(GF(3)).cardinality(),
                       GF(2).cartesian_product(GF(3)).zero(), GF(2).cartesian_product(GF(3)).one()))
show("nested", lambda: ZZ.cartesian_product(QQ).cartesian_product(ZZ).one())
show("sets", lambda: Set([1, 2]).cartesian_product(Set([3])).list())
show("missing attribute", missing_attribute)
show("no identity", lambda: Set([1]).cartesian_product(Set([2])).one())
show("family", lambda: IntegerRange(3).cartesian_product(IntegerRange(2)).list())
show("nonparent", lambda: ZZ.cartesian_product([1, 2]))
show("iterator", lambda: list(cartesian_product_iterator([[0], [1]])))
show("empty tuple", lambda: list(cartesian_product_iterator([])))
show("empty factor", lambda: list(cartesian_product_iterator([[1], [], [2]])))
show("one pass", lambda: list(cartesian_product_iterator([[1, 2], iter([3, 4])])))
show("repeat", lambda: (lambda X: (list(X), list(X)))(cartesian_product_iterator([[1, 2], [3]])))
show("prefix", lambda: list(itertools.islice(cartesian_product_iterator([ZZ, range(2)]), 6)))
show("size", lambda: (len(cartesian_product_iterator([range(3), range(2)])),
                     cartesian_product_iterator([IntegerRange(10^20), [1, 2]]).cardinality(),
                     cartesian_product_iterator([ZZ, []]).cardinality()))


def product_geometry():
    unit = Polyhedron(vertices=[[0], [1]])
    wide = Polyhedron(vertices=[[0], [2000000]], base_ring=RDF)
    show("wide", lambda: ((wide * unit).contains([2000001, 0]),
                          wide.contains([2000001]), wide.interior_contains([2000001])))
    show("wide edge", lambda: [wide.contains([2000000 + d]) for d in [0, 1/10^7, 1/10^5]])
    explicit = Polyhedron(ieqs=[[2000000, -1], [0, 1]], base_ring=RDF)
    show("wide constraints", lambda: (explicit.contains([2000001]), (explicit * unit).contains([2000001, 0])))
    real = Polyhedron(vertices=[[0], [1]], base_ring=RDF)
    show("polar", lambda: ((real * unit).polar().n_vertices(),
                           sorted((real * unit).polar().vertices_list())))
    show("exact polar", lambda: (unit * unit).polar().n_vertices())
    triangle = Polyhedron(vertices=[[0, 0], [3, 0], [0, 3]], base_ring=RDF)
    show("polar orientation", lambda: [triangle.polar().contains(p)
                                       for p in [[-1, 0], [1, 1], [-1, -1]]])
    affine = Polyhedron(vertices=[[0, 1]], rays=[[1, 0], [-1, 0]])
    show("opposite", lambda: (affine * Polyhedron(vertices=[[0]], base_ring=RDF)).f_vector())
    cdd = Polyhedron(vertices=[[1]], base_ring=QQ, backend="cdd")
    show("translate", lambda: isinstance(cdd.translation([1]) * cdd, type(cdd)))
    show("unconstrained", lambda: [(unit * p).base_ring() for p in
                                  [Polyhedron(ieqs=[], ambient_dim=1),
                                   Polyhedron(eqns=[], ambient_dim=1),
                                   Polyhedron(ieqs=[], ambient_dim=1, base_ring=QQ)]])
    point = Polyhedron(vertices=[[1]])
    show("equations", lambda: (point * point).equations_list())
    show("point order", lambda: ((point * point * point).equations_list(), (unit * point).inequalities_list()))


try:
    product_geometry()
except Exception as e:
    print(type(e).__name__, str(e))

show("real iteration", lambda: next(iter(cartesian_product_iterator([RDF]))))
show("other fields", lambda: next(iter(cartesian_product_iterator([RR]))))
show("real diagonal", lambda: next(iter(RDF.cartesian_product(ZZ))))
show("real sample", lambda: RDF.cartesian_product(ZZ).an_element())
show("add", lambda: (lambda p: p.one() + p.one())(ZZ.cartesian_product(QQ)))
show("multiply", lambda: (lambda p: p.one() * p.one())(ZZ.cartesian_product(QQ)))
show("scalar", lambda: ZZ.cartesian_product(QQ)(2))
show("components", lambda: (lambda p: (p((2, 1/3)) * p((3, 2)), p(-2) + p.one(),
                                       (p.one() + p.one()).parent() is p))(ZZ.cartesian_product(QQ)))
show("integer action", lambda: (lambda p: (-p.one(), p(2) - p.one(), 3 * p.one()))(ZZ.cartesian_product(QQ)))
show("residue", lambda: ZZ.cartesian_product(GF(3))(4))
show("permutation", lambda: Permutations(3).cartesian_product(ZZ).one())
show("empty permutation", lambda: Permutations(0).cartesian_product(ZZ).one())
show("arrangement", lambda: Permutations(3, 2).cartesian_product(ZZ).one())
show("group", lambda: ZZ.cartesian_product(SymmetricGroup(3)).one())
show("vectors", lambda: VectorSpace(GF(2), 2).cartesian_product(GF(2)).cardinality())
show("matrices", lambda: MatrixSpace(GF(2), 2).cartesian_product(GF(2)).cardinality())
show("rectangular", lambda: MatrixSpace(GF(3), 2, 3).cartesian_product(GF(3)).cardinality())
show("drain", lambda: (lambda it: (list(cartesian_product_iterator([it, []])), list(it)))(iter([1, 2, 3])))
show("middle", lambda: (lambda it: (list(cartesian_product_iterator([it, [], [1]])), list(it)))(iter([1, 2, 3])))
show("range overflow", lambda: next(iter(cartesian_product_iterator([range(10^20)]))))
show("large integer range", lambda: next(iter(cartesian_product_iterator([IntegerRange(10^20)]))))
