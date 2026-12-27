import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const sage = (code: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", code], { encoding: "utf8" });

test("finite permutation group algebras over QQ, ZZ, GF(p), CC and RR (Sage 10.10)", () => {
  const out = sage(`
G=SymmetricGroup(3); A=GroupAlgebra(G,QQ)
print((A, GroupAlgebra(G), A is G.algebra(QQ), A.group() is SymmetricGroup(3), A.base_ring(), A.dimension(), A.is_commutative()))
print((A.basis(), A.basis().keys() is G, A.basis().list(), A.basis().cardinality()))
print((A.gens(), A.algebra_generators(), A.an_element(), A.an_element().monomial_coefficients()))
C=CyclicPermutationGroup(3); D=C.algebra(ZZ)
print((D, D.an_element(), list(D.basis()), D.rank(), D.is_commutative(), D.one(), D.zero()))
H=DihedralGroup(4); E=H.algebra(QQ)
print((E.gens(), E.basis().list(), E.an_element()))
T=AlternatingGroup(4).algebra(GF(2))
print((T, T.gens(), T.an_element(), T.cardinality(), list(T.basis())))
S=SymmetricGroup(4).algebra(QQ)
print((S.an_element(), list(S.basis())))
F=SymmetricGroup(5).algebra(QQ)
print((F.an_element(), len(set(g for x in F.basis() for g in x.support()))))
P=PermutationGroup(['(1,2)','(3,4,5)']).algebra(QQ)
print((P.gens(), P.an_element(), list(P.basis())))
x=G('(1,2)'); y=G('(2,3)'); u=A(x); v=A(y)
print((u*v, v*u, u==x, x*v, A.product_on_basis(x,y), A.basis()[x]+2, A([2,1,3]), A('(1,3)')))
print((A._from_dict({x:2,y:-1}), A.sum_of_terms([(x,2),(y,3),(x,-2)]), A.sum_of_monomials(G)))
a=2*u-v+3
print((a, a.support(), a.coefficients(), a.monomial_coefficients(), a.coefficient(x), a[x*y], a.terms(), a.leading_term(), a.trailing_term()))
print((a.map_coefficients(lambda c:c**2), list(a), a.counit(), (u*v).antipode(), a.parent() is A, (1-u)*(1+u), (a-a).is_zero(), a==0, A.one()==1))
print(((u-v)**2, (u+v)**3, (u+v)/2, (2+u).inverse(), (u*v)**-1, ~A(2), u**0))
r,t=E.gens()
print((r*t, t*r, (r+t)**2, t*r*t==r**3, sum(E.basis())**2==8*sum(E.basis())))
d=D.gen()
print(((1-d)*(1+d+d**2), (d-1)**3, d**-1, (2*d)/2))
M=C.algebra(GF(3)); m=M.gen()
print(((m-1)**3, (m-1)**2, 2*m-1, m/2, (m-1).counit(), GF(3)(2)*m))
N=G.algebra(GF(5))
print(((2+N(x)).inverse(), N(2)-N(y)))
w=C.algebra(CC).gen()
print((CC(0,1)*w+1, (CC(0,1)*w)**2, CC(-1,2)*w, (CC(2,-3)*w).coefficients(), (2+w).inverse()))
b=C.algebra(RR).gen()
print((b-1, b**-1, (b+1)**3))
Z=A.center()
print((Z, Z.dimension(), Z.basis().list(), Z.basis()[1]**2, Z.basis()[1].lift(), Z.retract(A.center_basis()[2])))
print((A.center_basis(), A.center_basis()[1]**2, [q.is_central() for q in A.center_basis()], u.is_central(), sum(A.center_basis())==sum(A.basis())))
print((E.center_basis(), E.center().dimension(), E.center_basis()[1]*E.center_basis()[2], (r**2).is_central()))
print((T.center_basis(), T.center().dimension(), D.center_basis(), D.center().dimension()))
try:
    A({x:2})
except Exception as exc:
    print(type(exc).__name__)
try:
    A([(x,2)])
except Exception as exc:
    print(type(exc).__name__)
try:
    A([x,y])
except Exception as exc:
    print(type(exc).__name__)
try:
    A(GF(5)(2))
except Exception as exc:
    print(type(exc).__name__)
try:
    D(1/2)
except Exception as exc:
    print(type(exc).__name__)
try:
    d/2
except Exception as exc:
    print(type(exc).__name__)
try:
    u/v
except Exception as exc:
    print(type(exc).__name__)
try:
    u/0
except Exception as exc:
    print(type(exc).__name__)
try:
    ~(1+u)
except Exception as exc:
    print(type(exc).__name__)
print(~(u+v))
try:
    ~D(2)
except Exception as exc:
    print(type(exc).__name__)
try:
    Z.retract(u)
except Exception as exc:
    print(type(exc).__name__)
print(((1+u).support(), (x-v).support(), A.one()==None, A.one()==GF(3)(0), A(GF(3)(0)), A(2).coefficient(1)))
try:
    u*GF(3)(0)
except Exception as exc:
    print(type(exc).__name__)
print(((Z.basis()[1]+Z.basis()[2]).lift(), (Z.basis()[1]**2).lift(), (Z.basis()[2].inverse()).lift()))
print((SymmetricGroup(5).algebra(QQ).center().dimension(), DihedralGroup(5).algebra(QQ).center().dimension()))
print((AlternatingGroup(5).algebra(QQ).an_element(), DihedralGroup(6).algebra(QQ).an_element(), SymmetricGroup(2).algebra(QQ).algebra_generators()))
print((Z.one_basis, Z.one(), Z.one().lift(), Z.one().is_one(), 2*Z.one()))
try:
    Z.one_basis()
except Exception as exc:
    print(type(exc).__name__)
`);
  assert.deepEqual(out.trim().split("\n"), [
    "(Symmetric group algebra of order 3 over Rational Field, Symmetric group algebra of order 3 over Integer Ring, True, True, Rational Field, 6, False)",
    "(Lazy family (Term map from Symmetric group of order 3! as a permutation group to Symmetric group algebra of order 3 over Rational Field(i))_{i in Symmetric group of order 3! as a permutation group}, True, [(), (1,3,2), (1,2,3), (2,3), (1,3), (1,2)], 6)",
    "(((1,2,3), (1,2)), Family ((1,2), (1,2,3)), () + (2,3) + 3*(1,2,3) + 2*(1,3,2), {(2,3): 1, (): 1, (1,3,2): 2, (1,2,3): 3})",
    "(Algebra of Cyclic group of order 3 as a permutation group over Integer Ring, () + 3*(1,2,3) + 3*(1,3,2), [(), (1,2,3), (1,3,2)], 3, True, (), 0)",
    "(((1,2,3,4), (1,4)(2,3)), [(), (1,3)(2,4), (1,4,3,2), (1,2,3,4), (2,4), (1,3), (1,4)(2,3), (1,2)(3,4)], () + (1,3) + 2*(1,3)(2,4) + 3*(1,4,3,2))",
    "(Algebra of Alternating group of order 4!/2 as a permutation group over Finite Field of size 2, ((1,2,3), (2,3,4)), (), 4096, [(), (1,2)(3,4), (1,3)(2,4), (1,4)(2,3), (2,3,4), (1,2,4), (1,3,2), (1,4,3), (2,4,3), (1,2,3), (1,3,4), (1,4,2)])",
    "(() + (2,3,4) + 2*(1,3)(2,4) + 3*(1,4)(2,3), [(), (1,3)(2,4), (1,4)(2,3), (1,2)(3,4), (2,3,4), (1,3,2), (1,4,3), (1,2,4), (2,4,3), (1,3,4), (1,4,2), (1,2,3), (3,4), (1,3,2,4), (1,4,2,3), (1,2), (2,3), (1,3,4,2), (1,4), (1,2,4,3), (2,4), (1,3), (1,4,3,2), (1,2,3,4)])",
    "(() + (2,3,4,5) + 3*(1,2) + 2*(1,5,4,3,2), 120)",
    "(((3,4,5), (1,2)), () + 3*(3,4,5) + 2*(3,5,4) + (1,2)(3,4,5), [(), (3,5,4), (3,4,5), (1,2), (1,2)(3,5,4), (1,2)(3,4,5)])",
    "((1,3,2), (1,2,3), True, (1,3,2), (1,3,2), 2*() + (1,2), (1,2), (1,3))",
    "(-(2,3) + 2*(1,2), 3*(2,3), () + (2,3) + (1,2) + (1,2,3) + (1,3,2) + (1,3))",
    "(3*() - (2,3) + 2*(1,2), SupportView({(1,2): 2, (2,3): -1, (): 3}), [3, -1, 2], {(1,2): 2, (2,3): -1, (): 3}, 2, 0, [2*(1,2), -(2,3), 3*()], 2*(1,2), 3*())",
    "(9*() + (2,3) + 4*(1,2), [((1,2), 2), ((2,3), -1), ((), 3)], 4, (1,2,3), True, 0, True, False, True)",
    "(2*() - (1,2,3) - (1,3,2), 3*(2,3) + 3*(1,2) + 2*(1,3), 1/2*(2,3) + 1/2*(1,2), 2/3*() - 1/3*(1,2), (1,2,3), 1/2*(), ())",
    "((1,3), (2,4), () + (2,4) + (1,3) + (1,3)(2,4), True, True)",
    "(0, 3*(1,2,3) - 3*(1,3,2), (1,3,2), (1,2,3))",
    "(0, () + (1,2,3) + (1,3,2), 2*() + 2*(1,2,3), 2*(1,2,3), 0, 2*(1,2,3))",
    "(4*() + 3*(1,2), 2*() + 4*(2,3))",
    "(1.00000000000000*() + 1.00000000000000*I*(1,2,3), -1.00000000000000*(1,3,2), -(1.00000000000000-2.00000000000000*I)*(1,2,3), [2.00000000000000 - 3.00000000000000*I], 0.444444444444444*() - 0.222222222222222*(1,2,3) + 0.111111111111111*(1,3,2))",
    "(-1.00000000000000*() + 1.00000000000000*(1,2,3), 1.00000000000000*(1,3,2), 2.00000000000000*() + 3.00000000000000*(1,2,3) + 3.00000000000000*(1,3,2))",
    "(Center of Symmetric group algebra of order 3 over Rational Field, 3, [B[0], B[1], B[2]], 3*B[0] + 3*B[2], (2,3) + (1,2) + (1,3), B[2])",
    "(((), (2,3) + (1,2) + (1,3), (1,2,3) + (1,3,2)), 3*() + 3*(1,2,3) + 3*(1,3,2), [True, True, True], False, True)",
    "(((), (2,4) + (1,3), (1,2)(3,4) + (1,4)(2,3), (1,2,3,4) + (1,4,3,2), (1,3)(2,4)), 5, 2*(1,2,3,4) + 2*(1,4,3,2), True)",
    "(((), (1,2)(3,4) + (1,3)(2,4) + (1,4)(2,3), (2,4,3) + (1,2,3) + (1,3,4) + (1,4,2), (2,3,4) + (1,2,4) + (1,3,2) + (1,4,3)), 4, ((), (1,2,3), (1,3,2)), 3)",
    "TypeError",
    "TypeError",
    "TypeError",
    "TypeError",
    "TypeError",
    "ValueError",
    "TypeError",
    "ZeroDivisionError",
    "ValueError",
    "1/2*(2,3) + 1/2*(1,2) - 1/2*(1,3)",
    "ValueError",
    "ValueError",
    "(SupportView({(): 1, (1,2): 1}), SupportView({(1,2): 1, (2,3): -1}), False, False, (), 2)",
    "TypeError",
    "((2,3) + (1,2) + (1,2,3) + (1,3,2) + (1,3), 3*() + 3*(1,2,3) + 3*(1,3,2), -1/2*() + 1/2*(1,2,3) + 1/2*(1,3,2))",
    "(7, 4)",
    "(() + (1,2,4,3,5) + 3*(1,4,2,5,3) + 2*(1,5,4,3,2), () + 3*(1,3,5)(2,4,6) + (1,5)(2,4) + 2*(1,5,3)(2,6,4), Family ((1,2), (1,2)))",
    "(NotImplemented, B[0], (), True, 2*B[0])",
    "TypeError",
  ]);
});

test("explicit generator order and singular inexact inputs", () => {
  const out = sage(`
G = PermutationGroup(['(1,2,3)', '(1,2)'])
print(G.algebra(QQ).group())
for R in [CC, RR]:
    A = SymmetricGroup(3).algebra(R)
    u = A.gen(1)
    try:
        print((1+u).inverse())
    except ValueError:
        print("singular")
`);
  const [group, ...inverses] = out.trim().split("\n");
  // The parent retains G. Both generator orders give the same subgroup.
  // Allow the group constructor's canonicalization to land independently.
  assert.ok([
    "Permutation Group with generators [(1,2), (1,2,3)]", // Sage 10.10
    "Permutation Group with generators [(1,2,3), (1,2)]", // current constructor
  ].includes(group));
  // Sage 10.10 prints 1.00000000000000*() in each case. But (1+u)(1-u)
  // is zero with 1-u nonzero, so there can be no inverse.
  assert.deepEqual(inverses, ["singular", "singular"]);
});

test("basis keys are the original group, including its independent iteration order", () => {
  const out = sage(`
G = SymmetricGroup(3)
A = G.algebra(QQ)
print(A.basis().keys() is G)
print(list(A.basis().keys()))
`);
  const [same, keys] = out.trim().split("\n");
  assert.equal(same, "True");
  // The group iterator is shared with non-algebra callers. Both lists
  // enumerate all six distinct keys. The family order is pinned above.
  assert.ok([
    "[(), (1,3,2), (1,2,3), (2,3), (1,3), (1,2)]", // Sage 10.10
    "[(), (1,2), (1,3,2), (2,3), (1,2,3), (1,3)]", // current group iterator
  ].includes(keys));
});

test("a basis prefix is lazy and full families obey the heap budget (Sage 10.10)", () => {
  const out = sage(`
import itertools, _capacity
A = SymmetricGroup(12).algebra(QQ)
# Prevent an eager product regression from allocating 12! words in the test.
def eager(*args):
    raise AssertionError("unexpected eager product")
itertools.product = eager
print(list(itertools.islice(A.basis(), 4)))
Z = SymmetricGroup(3).algebra(QQ).center()
print((Z.basis().keys(), Z.basis(), Z.gens()))
D = DihedralGroup(5).algebra(QQ)
B = SymmetricGroup(4).algebra(QQ).basis()
_capacity.heap_figure = lambda: 1024
print((len(B), next(iter(B))))
for f in [B.list, lambda: list(B), lambda: tuple(B), A.basis().list, Z.basis().keys, lambda: repr(Z.basis()), Z.gens, lambda: next(iter(D.basis()))]:
    try:
        f()
    except MemoryError as exc:
        print(type(exc).__name__)
`);
  assert.deepEqual(out.trim().split("\n"), [
    "[(), (1,12,11,10,9,8,7,6,5,4,3,2), (1,2), (1,11,9,7,5,3)(2,12,10,8,6,4)]",
    "({0, 1, 2}, Finite family {0: B[0], 1: B[1], 2: B[2]}, (B[0], B[1], B[2]))",
    "(24, ())",
    ...Array(8).fill("SagebrushMemoryError"),
  ]);
});

test("distinct symmetric actions, center generators and permutation coercion (Sage 10.10)", () => {
  const out = sage(`
G = SymmetricGroup(0)
H = SymmetricGroup(1)
A = G.algebra(QQ)
B = H.algebra(QQ)
print((A is B, A, B, A.group() is G, B.group() is H))
G = PermutationGroup(['(1,2)'])
H = PermutationGroup(['(1,2)'],domain=[1,2,3])
A = G.algebra(QQ)
B = H.algebra(QQ)
print((A is B, A.group().degree(), B.group().degree(), B(H('(1,2)'))))
print(SymmetricGroup(2).algebra(QQ)(H('(1,2)')))
G = CyclicPermutationGroup(3)
H = SymmetricGroup(3)
A = G.algebra(QQ)
x = A.gen()
h = H('(1,2,3)')
print((A(h), A(h)==x, x==h, h==x))
for f in [lambda: x*h, lambda: h*x, lambda: h+x, lambda: x-h]:
    try:
        print(f())
    except TypeError as exc:
        print(type(exc).__name__)
A = H.algebra(QQ)
x = A.gen()
h = G('(1,2,3)')
print((x==h, x*h))
Z = A.center()
print((Z.algebra_generators(), Z.algebra_generators() is Z.basis()))
print((A([2,1,3]), A([(1,2)]), A.gen(1).coefficient([2,1])))
for f in [lambda: A.monomial([2,1,3]), lambda: A.sum_of_terms([([2,1,3],2)]),
          lambda: A([[1,2]]), lambda: A([2,1,3,4]), lambda: A(SymmetricGroup(4)('(1,2)')),
          lambda: A.one().coefficient([[1,2]])]:
    try:
        print(f())
    except (TypeError, AssertionError) as exc:
        print(type(exc).__name__)
`);
  assert.deepEqual(out.trim().split("\n"), [
    "(False, Symmetric group algebra of order 0 over Rational Field, Symmetric group algebra of order 1 over Rational Field, True, True)",
    "(True, 2, 2, (1,2))", "(1,2)",
    "((1,2,3), True, False, False)",
    "TypeError", "TypeError", "TypeError", "TypeError",
    "(True, (1,3,2))",
    "(Finite family {0: B[0], 1: B[1], 2: B[2]}, True)",
    "((1,2), (1,2), 1)",
    "TypeError", "TypeError", "TypeError", "TypeError", "AssertionError", "AssertionError",
  ]);
});

test("support order of powers and rational divisors in prime fields (Sage 10.10)", () => {
  const out = sage(`
A = SymmetricGroup(3).algebra(GF(3))
x = A.gen(1) + A.gen(0)
print(((x**5).support(), (x**6).support()))
A = SymmetricGroup(3).algebra(GF(5))
u = A.gen(1)
print((u/QQ(2), u/QQ(1/2), u/QQ(-2)))
for f in [lambda: u/QQ(1/5), lambda: u/QQ(5), lambda: u*QQ(2)]:
    try:
        print(f())
    except (ZeroDivisionError, TypeError) as exc:
        print(type(exc).__name__)
`);
  assert.deepEqual(out.trim().split("\n"), [
    "(SupportView({(2,3): 2, (1,3,2): 2, (): 2, (1,3): 2}), SupportView({(1,2,3): 1, (1,2): 1, (1,3): 2, (): 2, (1,3,2): 2, (2,3): 2}))",
    "(3*(1,2), 2*(1,2), 2*(1,2))",
    "ZeroDivisionError", "ZeroDivisionError", "TypeError",
  ]);
});

test("live parent identity and collection across commands (Sage 10.10)", () => {
  // JS keeps weak targets alive for the current job. Collect in the next
  // command. Sage retains some named groups and caches its algebras more
  // strongly. Sage 10.10 prints (True, True, True) then False. Here
  // both caches should release otherwise unreachable values.
  const code = `
import gc, weakref
G=SymmetricGroup(3)
A=G.algebra(QQ)
refs=[weakref.ref(SymmetricGroup(i)) for i in range(3,43)]
parents=[weakref.ref(CyclicPermutationGroup(i).algebra(QQ)) for i in range(3,43)]
`;
  const input = "_ = gc.collect(); print((G is SymmetricGroup(3), A is G.algebra(QQ), any(r() is None for r in refs))); print(any(r() is None for r in parents))\n";
  const out = execFileSync(process.execPath, ["--expose-gc", __dirname + "/../src/cli.js", "--sage", "-q", "-i", "-c", code], { input, encoding: "utf8" });
  assert.match(out, /\(True, True, True\)\nTrue/);
});

test("coefficient construction, maps, division and exponent range (Sage 10.10)", () => {
  const out = sage(`
G=SymmetricGroup(3); g=G('(1,2)')
D=G.algebra(ZZ); F=G.algebra(GF(3)); B=G.algebra(RR)
print((D(GF(3)(0)), F(QQ(0)), F(RR(0)), F(GF(3)(0)), D(QQ(0))))
print((F.term(g,3), F.sum_of_terms([(g,3)]), F._from_dict({g:3})))
print((F.term(g,3).coefficient(g).parent(), F.sum_of_terms([(g,2),(g,1)]), B.term(g,2), B.term(g)))
print((F(g).map_coefficients(lambda c:QQ(1/2)), F(g).map_coefficients(lambda c:3)))
print(((2*D(g))/QQ(2), D(g)/QQ(1/2), D(g)/QQ(2), (D(g)/QQ(2)).parent() is D))
for f in [lambda:F(g).map_coefficients(lambda c:QQ(1/3)), lambda:F(g)*QQ(1/2), lambda:D(g)/2]:
    try:
        print(f())
    except Exception as exc:
        print(type(exc).__name__)
for v in ['1e-400','1e400']:
    print((2+RR(v)*B(g)).inverse())
print((CC('-1e-6')*G.algebra(CC)(g), CC('1e-6')*G.algebra(CC)(g), RR('-1e-6')*B(g)))
`);
  assert.deepEqual(out.trim().split("\n"), [
    "(0, (), (), 0, 0)",
    "(3*(1,2), 3*(1,2), 3*(1,2))",
    "(Integer Ring, 3*(1,2), 2*(1,2), 1.00000000000000*(1,2))",
    "(2*(1,2), 0)",
    "((1,2), 2*(1,2), 1/2*(1,2), True)",
    "ZeroDivisionError",
    "TypeError",
    "ValueError",
    "0.500000000000000*() - 2.50000000000000e-401*(1,2)",
    "-2.00000000000000e-800*() + 1.00000000000000e-400*(1,2)",
    "(-(1.00000000000000e-6)*(1,2), (1.00000000000000e-6)*(1,2), -1.00000000000000e-6*(1,2))",
  ]);
});

test("prime field products of explicit terms (Sage 10.10)", () => {
  const out = sage(`
G=SymmetricGroup(3); g=G('(1,2)'); F=G.algebra(GF(3))
a=F.sum_of_terms([(G.one(),1),(g,1)])
b=F.sum_of_terms([(G.one(),1),(g,2)])
print((a*b,(a*b).is_zero()))
t=F.term(g,2)*F._from_dict({g:2})
print((t,t.coefficient(G.one()).parent(),F.term(g,3)**2))
u=F.term(g,GF(5)(2))*F.term(g,2)
print((u,u.coefficient(G.one()).parent()))
for n in [2,3]:
    try:
        print(F.term(g,QQ(1/2))*F.term(g,n))
    except TypeError as exc:
        print(type(exc).__name__)
`);
  assert.deepEqual(out.trim().split("\n"), [
    "(0, True)",
    "((), Finite Field of size 3, 0)",
    "(2*(), Finite Field of size 3)",
    "()",
    "TypeError",
  ]);
});

test("integer algebra inverses after rational division (Sage 10.10)", () => {
  const out = sage(`
G=SymmetricGroup(3); g=G('(1,2)'); D=G.algebra(ZZ)
x=D(g)/QQ(1/2)
print((x,x==2*D(g)))
for a in [x,D(g)/QQ(2),D(g)/QQ(2)+D.one(),D(g)/QQ(-1),D.one()/QQ(2),D.one()/QQ(2/3)]:
    try:
        u=a.inverse()
        print((u,u.coefficients()[0].parent()))
    except Exception as exc:
        print(type(exc).__name__)
`);
  assert.deepEqual(out.trim().split("\n"), [
    "(2*(1,2), True)",
    "ValueError",
    "TypeError",
    "TypeError",
    "(-(1,2), Integer Ring)",
    "(2*(), Integer Ring)",
    "ValueError",
  ]);
});

test("center parents and permutation domains (Sage 10.10)", () => {
  const out = sage(`
G=SymmetricGroup(3); g=G('(1,2)'); A=G.algebra(QQ)
Z=A.center(); C=CyclicPermutationGroup(3).algebra(QQ).center()
print((A(), Z(), Z(G.one()), Z.retract(G.one()), A('(1,2)(3)')))
print((Z.one()==C.one(), C.one()==Z.one(), C.basis()[1]==Z.basis()[1], Z.basis()[1]==C.basis()[1]))
for f in [lambda:Z.one()+C.one(), lambda:C.one()*Z.one(), lambda:Z(g),
          lambda:A('(1,2)(4)'), lambda:A('(4)'), lambda:A(g).coefficient('(1,2)(4)')]:
    try:
        print(f())
    except Exception as exc:
        print(type(exc).__name__)
`);
  assert.deepEqual(out.trim().split("\n"), [
    "(0, 0, B[0], B[0], (1,2))",
    "(False, False, False, False)",
    "TypeError",
    "TypeError",
    "TypeError",
    "TypeError",
    "TypeError",
    "AssertionError",
  ]);
});

test("streamed bases of alternating and explicitly generated groups (Sage 10.10)", () => {
  const out = sage(`
from itertools import islice
for G in [AlternatingGroup(12), PermutationGroup(['(1,2)','(1,2,3,4,5,6,7,8,9,10,11,12)'])]:
    B=G.algebra(QQ).basis()
    print((next(iter(B)),len(set(g for b in islice(B,30) for g in b.support()))))
for G in [PermutationGroup(['(1,2)(3,4)','(1,3)(2,4)','(1,4)(2,3)']), PermutationGroup(['(1,2,3,4,5)','(1,2,3)']), PermutationGroup([])]:
    A=G.algebra(QQ)
    print((len(A.basis()), set(g for b in A.basis() for g in b.support())==set(G)))
H=PermutationGroup(['(1,2,3,4)','(1,2)']).algebra(QQ)
print((H.basis().list()[1],H.an_element()))
B=SymmetricGroup(4).algebra(QQ).basis()
print((len(B),len(list(B)),len(tuple(B)),next(iter(B))))
`);
  assert.deepEqual(out.trim().split("\n"), [
    "((), 30)",
    "((), 30)",
    "(4, True)",
    "(60, True)",
    "(1, True)",
    "((1,4)(2,3), () + 3*(1,2)(3,4) + (1,3,4) + 2*(1,4)(2,3))",
    "(24, 24, 24, ())",
  ]);
});

test("inverse and conjugacy class support order (Sage 10.10)", () => {
  const out = sage(`
A=SymmetricGroup(3).algebra(QQ)
print(list((2+A.gen()).inverse().support()))
print(list((3+A.gen()+A.gen(1)).inverse().support()))
print(list(SymmetricGroup(4).algebra(QQ).center_basis()[1].support()))
print(list(SymmetricGroup(5).algebra(QQ).center_basis()[1].support()))
print([list(x.support()) for x in AlternatingGroup(4).algebra(QQ).center_basis()])
print(list((2+SymmetricGroup(4).algebra(QQ).gen()).inverse().support()))
`);
  assert.deepEqual(out.trim().split("\n"), [
    "[(), (1,3,2), (1,2,3)]",
    "[(), (1,3,2), (1,2,3), (2,3), (1,3), (1,2)]",
    "[(2,4), (3,4), (1,4), (1,3), (1,2), (2,3)]",
    "[(2,4), (3,4), (4,5), (3,5), (2,5), (1,5), (1,4), (1,3), (1,2), (2,3)]",
    "[[()], [(1,2)(3,4), (1,3)(2,4), (1,4)(2,3)], [(1,2,3), (1,4,2), (1,3,4), (2,4,3)], [(1,2,4), (1,4,3), (2,3,4), (1,3,2)]]",
    "[(), (1,3)(2,4), (1,4,3,2), (1,2,3,4)]",
  ]);
});

test("zero conversion across coefficient rings (Sage 10.10)", () => {
  const out = sage(`
G=SymmetricGroup(3)
for R in [ZZ,QQ,GF(3),RR,CC]:
    print([G.algebra(R)(r(0)) for r in [ZZ,QQ,RR,CC,GF(2),GF(3),GF(5)]])
`);
  assert.deepEqual(out.trim().split("\n"), [
    "[0, 0, 0, (), 0, 0, 0]",
    "[0, 0, 0, (), (), (), ()]",
    "[0, (), (), (), (), 0, ()]",
    "[0, 0, 0, 0, 1.00000000000000*(), 1.00000000000000*(), 1.00000000000000*()]",
    "[0, 0, 0, 0, 1.00000000000000*(), 1.00000000000000*(), 1.00000000000000*()]",
  ]);
});

test("algebras of subgroups keep the generators as given (Sage 10.10)", () => {
  const out = sage(`
S=SymmetricGroup(3); T=SymmetricGroup(4)
for H in [T.subgroup([T((3,4)),T((1,2))]), T.center(), T.centralizer(T((1,2))), T.subgroup([T((1,2,3,4))])]:
    A=H.algebra(QQ); print(A.gens()); print(list(A.basis())); print(A.an_element())
print(S.subgroup([S((1,2,3)),S((1,2))]).algebra(QQ).gens())
print(T.normalizer(T.subgroup([T((1,2,3))])).algebra(QQ).gens())
H = T.subgroup([T((3,4)),T((1,2))])
print(H.cayley_graph(generators=list(H.gens())).num_edges())
`);
  assert.deepEqual(out.trim().split("\n"), [
    "((3,4), (1,2))",
    "[(), (3,4), (1,2), (1,2)(3,4)]",
    "() + 2*(3,4) + 3*(1,2) + (1,2)(3,4)",
    "((),)",
    "[()]",
    "2*()",
    "((3,4), (1,2))",
    "[(), (3,4), (1,2), (1,2)(3,4)]",
    "() + 2*(3,4) + 3*(1,2) + (1,2)(3,4)",
    "((1,2,3,4),)",
    "[(), (1,2,3,4), (1,3)(2,4), (1,4,3,2)]",
    "() + 3*(1,2,3,4) + 3*(1,3)(2,4)",
    "((1,2,3), (1,2))",
    "((1,2,3), (2,3))",
    "8",
  ]);
});

test("the default Cayley graph of a subgroup is on its own generators", () => {
  // Sage 10.10 stops here with an internal AttributeError (no cartan_type);
  // the same group built with PermutationGroup gives this graph there.
  const out = sage(`
T=SymmetricGroup(4)
print(T.subgroup([T((3,4)),T((1,2))]).cayley_graph().edges(sort=True))
print(PermutationGroup([(3,4),(1,2)]).cayley_graph().edges(sort=True))
`);
  const edges = "[((), (3,4), 0), ((), (1,2), 1), ((3,4), (), 0), ((3,4), (1,2)(3,4), 1), ((1,2), (), 1), ((1,2), (1,2)(3,4), 0), ((1,2)(3,4), (3,4), 1), ((1,2)(3,4), (1,2), 0)]";
  assert.deepEqual(out.trim().split("\n"), [edges, edges]);
});
