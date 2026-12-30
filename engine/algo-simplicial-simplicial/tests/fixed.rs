//! Fixed numbers for every public function and output field.  Where a value
//! comes from is said beside it: a source in PROVENANCE.md, a count by hand,
//! or `check/fixed.py`, which has exact integers and shares nothing with src/.
use simplicial::{is_prime, Coeff, Collapse, Complex, Ctx, Error, Group, Homology, Limits, Nat, SparseMatrix};

fn with<T>(f: impl FnOnce(&mut Ctx) -> T) -> T {
    let mut never = || false;
    f(&mut Ctx::new(Limits::default(), &mut never))
}

fn complex(f: &[Vec<u32>]) -> Complex {
    with(|c| Complex::from_facets(f, c)).unwrap()
}

/// Rank and torsion in each degree, torsion in decimal.
fn groups(k: &Complex, coeff: Coeff, reduced: bool) -> (i32, Vec<(u64, Vec<String>)>) {
    let h = with(|c| k.homology(coeff, reduced, c)).unwrap();
    (h.lowest, h.groups.iter().map(|g| (g.rank, g.torsion.iter().map(Nat::to_string).collect())).collect())
}

/// f-vector, both Euler characteristics, and all groups over Z, reduced and
/// ordinary; `want` is the reduced homology from degree -1 on.
fn check(k: &Complex, f: &[u64], want: &[(u64, &[&str])]) {
    assert_eq!(with(|c| k.f_vector(c)).unwrap(), f);
    let mut want: Vec<(u64, Vec<String>)> = want.iter().map(|g| (g.0, g.1.iter().map(|t| t.to_string()).collect())).collect();
    let chi = want.iter().enumerate().map(|(i, g)| if i % 2 == 1 { g.0 as i64 } else { -(g.0 as i64) }).sum::<i64>();
    assert_eq!(with(|c| k.euler(true, c)), Ok(chi));
    assert_eq!(with(|c| k.euler(false, c)), Ok(chi + 1));
    assert_eq!(groups(k, Coeff::Z, true), (-1, want.clone()));
    want.remove(0);
    want[0].0 += 1;
    assert_eq!(groups(k, Coeff::Z, false), (0, want));
}

fn torus() -> Complex {
    complex(&(0..7).flat_map(|i| [vec![i, (i + 1) % 7, (i + 3) % 7], vec![i, (i + 2) % 7, (i + 3) % 7]]).collect::<Vec<_>>())
}

/// The triangles of Z/n whose sum is 3, 6 or 8 (residues drawn at random), and all edges.
fn sums(n: u32) -> Complex {
    let mut f = vec![];
    for a in 0..n {
        for b in a + 1..n {
            f.push(vec![a, b]);
            f.extend((b + 1..n).filter(|c| [3, 6, 8].contains(&((a + b + c) % n))).map(|c| vec![a, b, c]));
        }
    }
    complex(&f)
}

/// H_1 = Z/2^k: k annuli in a row, each wound twice round the circle before
/// and once round the one after; the last circle is filled.
fn power(k: u32) -> Complex {
    let mut f = vec![vec![3 * k, 3 * k + 1, 3 * k + 2]];
    for i in 0..k {
        let inner = |j: u32| 3 * i + j % 3;
        let outer = |j: u32| 3 * (i + 1) + j % 6 / 2;
        let mid = |j: u32| 3 * (k + 1) + 6 * i + j % 6;
        for j in 0..6 {
            for (a, b) in [(inner(j), inner(j + 1)), (outer(j), outer(j + 1))] {
                f.push(vec![b, mid(j), mid(j + 1)]);
                if a != b {
                    f.push(vec![a, b, mid(j)]);
                }
            }
        }
    }
    complex(&f)
}

/// Edges of the complete graph on n points, numbered in lexicographic order.
fn edges(n: u32) -> Vec<(u32, u32)> {
    (0..n).flat_map(|a| (a + 1..n).map(move |b| (a, b))).collect()
}

#[test]
fn published_groups() {
    // the torus: Hatcher, Example 2.3 (the triangulation: 7 vertices)
    check(&torus(), &[1, 7, 21, 14], &[(0, &[]), (0, &[]), (2, &[]), (1, &[])]);
    for p in [2, 3, u64::MAX - 58] {
        assert_eq!(groups(&torus(), Coeff::Fp(p), false), (0, vec![(1, vec![]), (2, vec![]), (1, vec![])]));
    }
    // graphs on 5 vertices that are not 2-connected: Dumas et al., section 6.1,
    // Theorem 11: only Z^((n-2)!) = Z^6, in degree 2n - 5 = 5.  The maximal
    // ones: two complete graphs with one vertex in common.
    let e = edges(5);
    let mut f = vec![];
    for v in 0..5 {
        for side in (0u32..1 << 5).filter(|s| s >> v & 1 == 0 && *s != 0 && s.count_ones() < 4) {
            let same = |a: u32, b: u32| a == v || b == v || side >> a & 1 == side >> b & 1;
            f.push((0..10).filter(|&i| same(e[i as usize].0, e[i as usize].1)).collect::<Vec<u32>>());
        }
    }
    let zero: (u64, &[&str]) = (0, &[]);
    check(&complex(&f), &[1, 10, 45, 120, 210, 240, 140, 20], &[zero, zero, zero, zero, zero, zero, (6, &[]), zero]);
}

/// Values from the elimination of check/fixed.py.
#[test]
fn torsion_from_exact_elimination() {
    check(&sums(19), &[1, 19, 171, 153], &[(0, &[]), (0, &[]), (0, &["7", "7", "77", "77", "77"]), (0, &[])]);
    check(&sums(23), &[1, 23, 253, 231], &[(0, &[]), (0, &[]), (0, &["366936090749"]), (0, &[])]);
    let t = ["2", "2", "2", "2", "2", "2", "2", "2", "10", "1082968552865590382150"];
    check(&sums(31), &[1, 31, 465, 435], &[(0, &[]), (0, &[]), (0, &t), (0, &[])]);
    // each factor that p divides counts in degrees 1 and 2
    assert_eq!(groups(&sums(19), Coeff::Fp(7), true).1, [(0, vec![]), (0, vec![]), (5, vec![]), (5, vec![])]);
    assert_eq!(groups(&sums(31), Coeff::Fp(2), true).1, [(0, vec![]), (0, vec![]), (10, vec![]), (10, vec![])]);
    // the matching complex on 7 points
    let e = edges(7);
    let apart = |i: usize, j: usize| [e[i].0, e[i].1].iter().all(|x| *x != e[j].0 && *x != e[j].1);
    let mut f = vec![];
    for i in 0..21 {
        for j in (i + 1..21).filter(|&j| apart(i, j)) {
            f.extend((j + 1..21).filter(|&k| apart(i, k) && apart(j, k)).map(|k| vec![i as u32, j as u32, k as u32]));
        }
    }
    check(&complex(&f), &[1, 21, 105, 105], &[(0, &[]), (0, &[]), (0, &["3"]), (20, &[])]);
    // one factor just below, at and far above the end of a word
    for (k, f, t) in [
        (63, [1, 570, 1893, 1324], "9223372036854775808"),
        (64, [1, 579, 1923, 1345], "18446744073709551616"),
        (130, [1, 1173, 3903, 2731], "1361129467683753853853498429727072845824"),
    ] {
        check(&power(k), &f, &[(0, &[]), (0, &[]), (0, &[t]), (0, &[])]);
    }
}

/// A triangle with a tail: everything by hand.
#[test]
fn a_triangle_with_a_tail() {
    let k = complex(&[vec![3, 2], vec![2, 0, 1]]);
    assert_eq!(k.facets(), [vec![0, 1, 2], vec![2, 3]]);
    assert_eq!((k.dim(), k.is_void()), (Some(2), false));
    assert_eq!(with(|c| k.vertices(c)).unwrap(), [0, 1, 2, 3]);
    assert_eq!(with(|c| k.f_vector(c)).unwrap(), [1, 4, 4, 1]);
    assert_eq!((with(|c| k.euler(false, c)), with(|c| k.euler(true, c))), (Ok(1), Ok(0)));
    let faces = |d| with(|c| k.faces(d, c)).unwrap();
    let none: Vec<Vec<u32>> = vec![];
    assert_eq!([faces(-2), faces(3)], [none.clone(), none]);
    assert_eq!(faces(-1), [vec![]; 1]);
    assert_eq!(faces(0), [[0], [1], [2], [3]]);
    assert_eq!(faces(1), [[0, 1], [0, 2], [1, 2], [2, 3]]);
    assert_eq!(faces(2), [[0, 1, 2]]);
    for (s, is) in [(&[2, 0][..], true), (&[3, 2], true), (&[], true), (&[1, 3], false), (&[4], false), (&[0, 1, 2, 3], false)] {
        assert_eq!(with(|c| k.contains(s, c)), Ok(is), "{s:?}");
    }
    let map = |d, reduced| with(|c| k.boundary(d, reduced, c)).unwrap();
    for reduced in [true, false] {
        assert_eq!(map(2, reduced), SparseMatrix { rows: 4, cols: 1, columns: vec![vec![(0, 1), (1, -1), (2, 1)]] });
        // d[a, b] = [b] - [a]
        let columns = [(0, 1), (0, 2), (1, 2), (2, 3)].map(|(a, b)| vec![(a, -1), (b, 1)]).to_vec();
        assert_eq!(map(1, reduced), SparseMatrix { rows: 4, cols: 4, columns });
    }
    assert_eq!(map(0, true), SparseMatrix { rows: 1, cols: 4, columns: vec![vec![(0, 1)]; 4] });
    assert_eq!(map(0, false), SparseMatrix { rows: 0, cols: 4, columns: vec![vec![]; 4] });
}

#[test]
fn new_complexes() {
    let k = complex(&[vec![0, 1, 2], vec![2, 3]]);
    let facets = |k: Result<Complex, Error>| k.unwrap().facets().to_vec();
    assert_eq!(facets(with(|c| k.link(&[2], c))), [vec![0, 1], vec![3]]);
    assert_eq!(facets(with(|c| k.link(&[1, 0], c))), [[2]]);
    assert_eq!(facets(with(|c| k.link(&[3, 2], c))), [vec![]; 1]);
    assert_eq!(facets(with(|c| k.star(&[2], c))), [vec![0, 1, 2], vec![2, 3]]);
    assert_eq!(facets(with(|c| k.star(&[1], c))), [[0, 1, 2]]);
    assert_eq!(facets(with(|c| k.cone(9, c))), [vec![0, 1, 2, 9], vec![2, 3, 9]]);
    assert_eq!(facets(with(|c| k.suspension(9, 8, c))), [vec![0, 1, 2, 8], vec![0, 1, 2, 9], vec![2, 3, 8], vec![2, 3, 9]]);
    let l = complex(&[vec![5, 7], vec![4]]);
    assert_eq!(facets(with(|c| k.join(&l, c))), [vec![0, 1, 2, 4], vec![0, 1, 2, 5, 7], vec![2, 3, 4], vec![2, 3, 5, 7]]);
    assert_eq!(facets(with(|c| k.relabel(&[(0, 10), (1, 3), (2, 5), (3, 0), (8, 8)], c))), [vec![0, 5], vec![3, 5, 10]]);
    // an edge times an edge: the square cut along the diagonal from (2, 5) to (9, 7)
    let (p, pairs) = with(|c| complex(&[vec![2, 9]]).product(&complex(&[vec![5, 7]]), c)).unwrap();
    assert_eq!((p.facets(), pairs), (&[vec![0, 1, 3], vec![0, 2, 3]][..], vec![(2, 5), (2, 7), (9, 5), (9, 7)]));
    // a triangle times an edge: the prism, three tetrahedra
    let (p, pairs) = with(|c| complex(&[vec![0, 1, 2]]).product(&complex(&[vec![0, 1]]), c)).unwrap();
    assert_eq!(p.facets(), [[0, 1, 3, 5], [0, 2, 3, 5], [0, 2, 4, 5]]);
    assert_eq!(pairs, [(0, 0), (0, 1), (1, 0), (1, 1), (2, 0), (2, 1)]);
}

/// The pairs in the order of SPEC.md 3.7, from check/fixed.py.
#[test]
fn collapse_order() {
    let collapse = |f: &[Vec<u32>]| {
        let Collapse { complex: k, pairs } = with(|c| complex(f).collapse(c)).unwrap();
        (k.facets().to_vec(), pairs.iter().map(|(s, t)| (s.iter().map(|v| v.to_string()).collect::<String>(), t.iter().map(|v| v.to_string()).collect::<String>())).collect::<Vec<_>>())
    };
    let want = |rest: u32, p: &[(&str, &str)]| (vec![vec![rest]], p.iter().map(|x| (x.0.to_string(), x.1.to_string())).collect::<Vec<_>>());
    assert_eq!(collapse(&[vec![0, 1, 2], vec![2, 3]]), want(2, &[("01", "012"), ("3", "23"), ("1", "12"), ("0", "02")]));
    assert_eq!(collapse(&[vec![0, 1, 2], vec![1, 2, 3]]), want(2, &[("01", "012"), ("13", "123"), ("0", "02"), ("3", "23"), ("1", "12")]));
    let tetrahedron = [("012", "0123"), ("4", "34"), ("12", "123"), ("02", "023"), ("01", "013"), ("2", "23"), ("1", "13"), ("0", "03")];
    assert_eq!(collapse(&[vec![0, 1, 2, 3], vec![3, 4]]), want(3, &tetrahedron));
}

#[test]
fn numbers() {
    let zero = Nat::default();
    assert_eq!((zero.to_u64(), zero.is_zero(), zero.is_one(), zero.words(), zero.to_string()), (Some(0), true, false, &[][..], "0".into()));
    let one = Nat::from(1);
    assert_eq!((one.to_u64(), one.is_zero(), one.is_one(), one.words(), one.to_string()), (Some(1), false, true, &[1][..], "1".into()));
    // 10^19 is where the decimal digits are cut
    let ten = Nat::from(10_000_000_000_000_000_000);
    assert_eq!((ten.to_string(), format!("{ten:>22}")), ("10000000000000000000".into(), "  10000000000000000000".into()));
    // 2^64 and 2^130, as the torsion of a complex
    let h: Homology = with(|c| power(64).homology(Coeff::Z, false, c)).unwrap();
    let g: Group = h.group(1);
    let t = &g.torsion[0];
    assert_eq!((g.rank, g.torsion.len(), t.to_u64(), t.is_zero(), t.is_one(), t.words()), (0, 1, None, false, false, &[0, 1][..]));
    assert!(zero < one && one < ten && ten < *t);
    assert_eq!((h.lowest, h.group(0).rank, h.group(-1), h.group(3)), (0, 1, Group::default(), Group::default()));
    let h = with(|c| power(130).homology(Coeff::Z, true, c)).unwrap();
    assert_eq!((h.lowest, h.group(0).rank, h.group(1).torsion[0].words()), (-1, 0, &[0, 0, 4][..]));
    // 151 * 751 * 28351 and 149491 * 747451 * 34233211, strong pseudoprimes to
    // the first 4 and to the first 11 of the 12 bases, and 2^62 - 1 = (2^31 - 1) (2^31 + 1)
    assert_eq!([3_215_031_751, 3_825_123_056_546_413_051, (1 << 62) - 1].map(is_prime), [false; 3]);
    // Mersenne's 2^61 - 1; the largest prime below 2^62 (check/fixed.py)
    assert_eq!([2, 37, (1 << 61) - 1, (1 << 62) - 57].map(is_prime), [true; 4]);
}

#[test]
fn limits_account_and_messages() {
    assert_eq!(Limits::default(), Limits { max_faces: 5_000_000, max_words: 134_217_728 });
    let k = complex(&[vec![5]]);
    let mut polls = 0;
    let mut count = || {
        polls += 1;
        false
    };
    // one list of one u32: a word, and 4 for the vector
    let mut c = Ctx::new(Limits::default(), &mut count);
    assert_eq!((c.peak_words(), c.longest_gap()), (0, 0));
    assert_eq!(k.vertices(&mut c), Ok(vec![5]));
    assert_eq!(c.peak_words(), 5);
    // copy 1, sort 16, one facet 1, one vertex 1
    let mut c = Ctx::new(Limits::default(), &mut count);
    assert_eq!(k.contains(&[5], &mut c), Ok(true));
    assert_eq!(c.longest_gap(), 19);
    assert_eq!(polls, 2);
    for (e, text) in [
        (Error::RepeatedVertex(3), "vertex 3 occurs twice in one simplex"),
        (Error::NotPrime(4), "4 is not prime"),
        (Error::VertexClash(5), "vertex 5 is already used"),
        (Error::MissingLabel(6), "vertex 6 needs exactly one new label"),
        (Error::NotInjective(7), "the label 7 is given to two vertices"),
        (Error::TooManyFaces { limit: 8 }, "more than 8 faces"),
        (Error::MemoryLimit { limit: 9 }, "more than 9 words of memory needed"),
        (Error::TooLarge, "a count exceeds 2^32 - 1"),
        (Error::OutOfMemory, "out of memory"),
        (Error::Cancelled, "cancelled"),
    ] {
        assert_eq!(e.to_string(), text);
    }
}

/// `product` with a factor that is void or {empty} answers before it looks at
/// `max_faces`; with any other factors the facets of the result count.
#[test]
fn product_and_the_face_limit() {
    let mut never = || false;
    let mut c = Ctx::new(Limits { max_faces: 0, ..Limits::default() }, &mut never);
    let (void, irr) = (complex(&[]), complex(&[vec![]]));
    let l = complex(&[vec![7, 9], vec![8, 9, 11], vec![12]]);
    for (a, b, want) in [(&irr, &l, &irr), (&l, &irr, &irr), (&void, &l, &void), (&l, &void, &void)] {
        assert_eq!(a.product(b, &mut c), Ok((want.clone(), vec![])));
    }
    assert_eq!(irr.join(&l, &mut c), Err(Error::TooManyFaces { limit: 0 }));
    let point = complex(&[vec![0]]);
    assert_eq!(point.product(&point, &mut c), Err(Error::TooManyFaces { limit: 0 }));
}
