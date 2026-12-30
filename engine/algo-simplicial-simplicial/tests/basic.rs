//! Conventions, small cases by hand, errors, limits, cancellation.
use simplicial::{is_prime, Coeff, Complex, Ctx, Error, Group, Limits, Nat};

fn with<T>(f: impl FnOnce(&mut Ctx) -> T) -> T {
    let mut never = || false;
    f(&mut Ctx::new(Limits::default(), &mut never))
}

fn complex(f: &[&[u32]]) -> Complex {
    let f: Vec<Vec<u32>> = f.iter().map(|s| s.to_vec()).collect();
    with(|c| Complex::from_facets(&f, c)).unwrap()
}

fn z(n: u64, t: &[u64]) -> Group {
    Group { rank: n, torsion: t.iter().map(|&t| Nat::from(t)).collect() }
}

fn groups(k: &Complex, c: Coeff, reduced: bool) -> Vec<Group> {
    let h = with(|x| k.homology(c, reduced, x)).unwrap();
    assert_eq!(h.lowest, if reduced { -1 } else { 0 });
    assert_eq!(h.group(-7), Group::default());
    assert_eq!(h.group(i32::MAX), Group::default());
    h.groups
}

fn rp2() -> Complex {
    complex(&[&[0, 1, 2], &[0, 2, 3], &[0, 3, 4], &[0, 4, 5], &[0, 1, 5], &[1, 2, 4], &[2, 3, 5], &[1, 3, 4], &[2, 4, 5], &[1, 3, 5]])
}

#[test]
fn void_and_empty_face() {
    let (void, irr, point) = (complex(&[]), complex(&[&[]]), complex(&[&[4]]));
    assert_ne!(void, irr);
    assert_eq!((void.dim(), irr.dim(), point.dim()), (None, Some(-1), Some(0)));
    assert_eq!(complex(&[&[], &[4]]), point);
    for (k, f, chi, red) in [(&void, vec![], 0, 0), (&irr, vec![1], 0, -1), (&point, vec![1, 1], 1, 0)] {
        assert_eq!(with(|c| k.f_vector(c)).unwrap(), f);
        assert_eq!(with(|c| k.euler(false, c)).unwrap(), chi);
        assert_eq!(with(|c| k.euler(true, c)).unwrap(), red);
        assert_eq!(with(|c| k.contains(&[], c)).unwrap(), !k.is_void());
        assert_eq!(with(|c| k.collapse(c)).unwrap().complex, *k);
        assert_eq!(with(|c| k.link(&[], c)).unwrap(), *k);
        assert_eq!(with(|c| k.star(&[], c)).unwrap(), *k);
        assert!(with(|c| k.link(&[9], c)).unwrap().is_void());
        // units and zeros of join and product
        assert_eq!(with(|c| k.join(&irr, c)).unwrap(), *k);
        assert!(with(|c| k.join(&void, c)).unwrap().is_void());
        assert!(with(|c| k.product(&void, c)).unwrap().0.is_void());
        assert_eq!(with(|c| irr.product(k, c)).unwrap().0, if k.is_void() { void.clone() } else { irr.clone() });
    }
    assert_eq!(groups(&void, Coeff::Z, true), []);
    assert_eq!(groups(&void, Coeff::Z, false), []);
    assert_eq!(groups(&irr, Coeff::Z, true), [z(1, &[])]);
    assert_eq!(groups(&irr, Coeff::Fp(7), true), [z(1, &[])]);
    assert_eq!(groups(&irr, Coeff::Z, false), []);
    assert_eq!(groups(&point, Coeff::Z, true), [z(0, &[]), z(0, &[])]);
    assert_eq!(groups(&point, Coeff::Z, false), [z(1, &[])]);
    assert!(with(|c| void.cone(1, c)).unwrap().is_void());
    assert_eq!(with(|c| irr.cone(4, c)).unwrap(), point);
    assert_eq!(with(|c| irr.suspension(9, 4, c)).unwrap(), complex(&[&[4], &[9]]));
}

#[test]
fn facets_are_normal_and_boundaries_signed() {
    let k = complex(&[&[3, 1, 2], &[2], &[1, 2], &[2, 1, 3], &[], &[u32::MAX, 0]]);
    assert_eq!(k.facets(), [vec![0, u32::MAX], vec![1, 2, 3]]);
    let k = complex(&[&[1, 2, 3]]);
    assert_eq!(with(|c| k.faces(1, c)).unwrap(), [[1, 2], [1, 3], [2, 3]]);
    // d[1,2,3] = [2,3] - [1,3] + [1,2]
    let m = with(|c| k.boundary(2, true, c)).unwrap();
    assert_eq!((m.rows, m.cols), (3, 1));
    assert_eq!(m.columns, [[(0, 1), (1, -1), (2, 1)]]);
    let shape = |i, r| with(|c| k.boundary(i, r, c)).map(|m| (m.rows, m.cols)).unwrap();
    assert_eq!([shape(3, true), shape(0, true), shape(0, false), shape(-1, true), shape(-1, false)], [(1, 0), (1, 3), (0, 3), (0, 1), (0, 0)]);
    assert_eq!([shape(4, true), shape(i32::MAX, true), shape(i32::MIN, true)], [(0, 0); 3]);
}

#[test]
fn torsion_and_coefficients() {
    let k = rp2();
    assert_eq!(groups(&k, Coeff::Z, false), [z(1, &[]), z(0, &[2]), z(0, &[])]);
    assert_eq!(groups(&k, Coeff::Fp(2), false), [z(1, &[]), z(1, &[]), z(1, &[])]);
    for p in [3, (1 << 61) - 1, u64::MAX - 58] {
        assert_eq!(groups(&k, Coeff::Fp(p), false), [z(1, &[]), z(0, &[]), z(0, &[])]);
    }
    // Kuenneth: H(RP2 x RP2) = Z, Z/2 + Z/2, Z/2, Z/2, 0
    let (p, names) = with(|c| k.product(&k, c)).unwrap();
    assert_eq!((names.len(), names[7]), (36, (1, 1)));
    assert_eq!(p.facets().len(), 600);
    assert_eq!(groups(&p, Coeff::Z, false), [z(1, &[]), z(0, &[2, 2]), z(0, &[2]), z(0, &[2]), z(0, &[])]);
    // the suspension shifts reduced homology by one
    let s = with(|c| k.suspension(6, 7, c)).unwrap();
    assert_eq!(groups(&s, Coeff::Z, true)[1..], groups(&k, Coeff::Z, true)[..]);
    // a cone is acyclic, and collapses to a point
    let c = with(|c| p.cone(99, c)).unwrap();
    assert!(groups(&c, Coeff::Z, true).iter().all(|g| *g == z(0, &[])));
    assert_eq!(with(|x| c.collapse(x)).unwrap().complex.dim(), Some(0));
    // a surface has no free face
    assert!(with(|c| k.collapse(c)).unwrap().pairs.is_empty());
}

#[test]
fn errors() {
    let k = rp2();
    for p in [0, 1, 4, 9, 561, u64::MAX, 3_215_031_751] {
        assert_eq!(with(|c| k.homology(Coeff::Fp(p), true, c)), Err(Error::NotPrime(p)));
        assert!(!is_prime(p));
    }
    assert_eq!(with(|c| Complex::from_facets(&[vec![1], vec![0, 5, 0]], c)), Err(Error::RepeatedVertex(0)));
    assert_eq!(with(|c| k.contains(&[7, 7], c)), Err(Error::RepeatedVertex(7)));
    assert_eq!(with(|c| k.link(&[1, 1], c)), Err(Error::RepeatedVertex(1)));
    assert_eq!(with(|c| k.cone(5, c)), Err(Error::VertexClash(5)));
    assert_eq!(with(|c| k.suspension(8, 8, c)), Err(Error::VertexClash(8)));
    assert_eq!(with(|c| k.suspension(8, 0, c)), Err(Error::VertexClash(0)));
    assert_eq!(with(|c| k.join(&complex(&[&[9, 3]]), c)), Err(Error::VertexClash(3)));
    let e = complex(&[&[1, 2]]);
    assert_eq!(with(|c| e.relabel(&[(1, 5)], c)), Err(Error::MissingLabel(2)));
    assert_eq!(with(|c| e.relabel(&[(1, 5), (2, 6), (1, 5)], c)), Err(Error::MissingLabel(1)));
    assert_eq!(with(|c| e.relabel(&[(1, 5), (2, 5)], c)), Err(Error::NotInjective(5)));
    assert_eq!(with(|c| e.relabel(&[(1, 2), (2, 1), (9, 1)], c)).unwrap(), e);
}

/// Every operation on one complex.
#[allow(clippy::type_complexity)]
fn operations() -> Vec<(&'static str, Box<dyn Fn(&Complex, &mut Ctx) -> Result<(), Error>>)> {
    vec![
        ("from_facets", Box::new(|k, c| Complex::from_facets(k.facets(), c).map(drop))),
        ("faces", Box::new(|k, c| k.faces(1, c).map(drop))),
        ("f_vector", Box::new(|k, c| k.f_vector(c).map(drop))),
        ("euler", Box::new(|k, c| k.euler(true, c).map(drop))),
        ("vertices", Box::new(|k, c| k.vertices(c).map(drop))),
        ("contains", Box::new(|k, c| k.contains(&[2, 1], c).map(drop))),
        ("boundary", Box::new(|k, c| k.boundary(2, true, c).map(drop))),
        ("homology Z", Box::new(|k, c| k.homology(Coeff::Z, true, c).map(drop))),
        ("homology F2", Box::new(|k, c| k.homology(Coeff::Fp(2), true, c).map(drop))),
        ("join", Box::new(|k, c| k.join(&complex(&[&[1000, 1001], &[1002]]), c).map(drop))),
        ("cone", Box::new(|k, c| k.cone(1000, c).map(drop))),
        ("suspension", Box::new(|k, c| k.suspension(1000, 1001, c).map(drop))),
        ("product", Box::new(|k, c| k.product(&complex(&[&[0, 1, 2]]), c).map(drop))),
        ("link", Box::new(|k, c| k.link(&[1], c).map(drop))),
        ("star", Box::new(|k, c| k.star(&[1], c).map(drop))),
        ("collapse", Box::new(|k, c| k.collapse(c).map(drop))),
    ]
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
    with(|c| Complex::from_facets(&f, c)).unwrap()
}

#[test]
fn cancellation_at_every_poll() {
    let k = sums(23);
    for (name, op) in operations() {
        let mut polls = 0u64;
        let mut count = || {
            polls += 1;
            false
        };
        op(&k, &mut Ctx::new(Limits::default(), &mut count)).unwrap();
        assert!(polls >= 1, "{name}");
        for stop in (0..polls).step_by(1 + polls as usize / 40) {
            let mut i = 0;
            let mut cancel = || {
                i += 1;
                i > stop
            };
            assert_eq!(op(&k, &mut Ctx::new(Limits::default(), &mut cancel)), Err(Error::Cancelled), "{name} at {stop}");
            assert_eq!(i, stop + 1, "{name}: polled again after a stop");
        }
    }
}

#[test]
fn long_loops_poll() {
    // 2^15 faces, 2^18 vertices in them: over 2^20 steps in every one of these
    let k = complex(&[&(0..15).collect::<Vec<_>>()]);
    for (name, op) in operations().into_iter().filter(|o| ["f_vector", "homology Z", "homology F2", "collapse"].contains(&o.0)) {
        let mut polls = 0u64;
        let mut count = || {
            polls += 1;
            false
        };
        op(&k, &mut Ctx::new(Limits::default(), &mut count)).unwrap();
        assert!(polls > 16, "{name}: {polls}");
    }
}

/// Every operation on huge facets: the steps between two polls stay near
/// 2^16, and there are enough polls for all the vertices to be counted.
#[test]
fn polls_by_vertices_touched() {
    let n = 1u32 << 18;
    let long: Vec<u32> = (0..n).collect();
    let one = complex(&[&long]);
    // 20 facets that differ at the end only, and one that is shorter
    let mut many: Vec<Vec<u32>> = (0..20).map(|i| (0..30_000).chain([30_000 + i * 7 % 20]).collect()).collect();
    many.push((0..29_999).chain([40_000]).collect());
    let k = with(|c| Complex::from_facets(&many, c)).unwrap();
    let (point, irr) = (complex(&[&[0]]), complex(&[&[]]));
    let far = complex(&[&[n + 5]]);
    let names: Vec<(u32, u32)> = (0..n).map(|v| (v, n - v)).collect();
    let equal: Vec<Vec<u32>> = vec![long[..200_000].to_vec(); 10];
    type Op<'a> = (&'a str, u64, Box<dyn Fn(&mut Ctx) -> Result<(), Error> + 'a>);
    let whole = n as u64;
    let list = 21 * 30_000;
    let ops: Vec<Op> = vec![
        ("one facet", whole, Box::new(|c| Complex::from_facets(one.facets(), c).map(drop))),
        ("common prefix", 4 * list, Box::new(|c| Complex::from_facets(&many, c).map(drop))),
        ("equal facets", 2_000_000, Box::new(|c| Complex::from_facets(&equal, c).map(drop))),
        ("vertices", whole, Box::new(|c| one.vertices(c).map(drop))),
        ("vertices of many", list, Box::new(|c| k.vertices(c).map(drop))),
        ("contains", whole, Box::new(|c| one.contains(&long, c).map(drop))),
        ("contains, many", 20 * 29_999, Box::new(|c| k.contains(&[29_999, 40_000], c).map(drop))),
        ("join", whole, Box::new(|c| one.join(&far, c).map(drop))),
        ("join, other side", whole, Box::new(|c| far.join(&one, c).map(drop))),
        ("join with {empty}", whole, Box::new(|c| irr.join(&one, c).map(drop))),
        ("cone", whole, Box::new(|c| one.cone(n, c).map(drop))),
        ("suspension", 2 * whole, Box::new(|c| one.suspension(n, n + 1, c).map(drop))),
        ("product", whole, Box::new(|c| one.product(&point, c).map(drop))),
        ("product, other side", whole, Box::new(|c| point.product(&one, c).map(drop))),
        ("relabel", whole, Box::new(|c| one.relabel(&names, c).map(drop))),
        ("link", whole, Box::new(|c| one.link(&long, c).map(drop))),
        ("link of a vertex", whole, Box::new(|c| one.link(&[3], c).map(drop))),
        ("star", whole, Box::new(|c| one.star(&[n - 1], c).map(drop))),
        ("star, many", 4 * list, Box::new(|c| k.star(&[7], c).map(drop))),
    ];
    for (name, touched, op) in &ops {
        let mut polls = 0u64;
        let mut count = || {
            polls += 1;
            false
        };
        let mut c = Ctx::new(Limits::default(), &mut count);
        op(&mut c).unwrap();
        let gap = c.longest_gap();
        assert!(gap <= 1 << 17, "{name}: {gap} steps without a poll");
        assert!(polls * (1 << 17) >= *touched, "{name}: {polls} polls for {touched} vertices");
    }
    // and where faces are listed
    let k = complex(&[&(0..13).collect::<Vec<_>>(), &(9..21).collect::<Vec<_>>()]);
    for (name, op) in operations() {
        let mut never = || false;
        let mut c = Ctx::new(Limits::default(), &mut never);
        op(&k, &mut c).unwrap();
        assert!(c.longest_gap() <= 1 << 17, "{name}: {}", c.longest_gap());
    }
}

/// Comparing facets with a long common beginning is counted: sorting 64 of
/// them takes at least 64 comparisons (in fact about 300) of all the vertices,
/// which facets that differ at once do not need.
#[test]
fn comparisons_are_counted() {
    let polls = |first: &dyn Fn(u32) -> u32| {
        let f: Vec<Vec<u32>> = (0..64).map(|i| [first(i)].into_iter().chain(100..30_000).chain([40_000 + i * 7 % 64]).collect()).collect();
        let mut n = 0u64;
        let mut count = || {
            n += 1;
            false
        };
        Complex::from_facets(&f, &mut Ctx::new(Limits::default(), &mut count)).unwrap();
        n
    };
    let (common, control) = (polls(&|_| 0), polls(&|i| i));
    assert!(common >= control + 64 * 29_900 / (1 << 17), "{common} polls, {control} without a common beginning");
}

/// What max_faces counts: the faces of the dimensions an operation lists.
#[test]
fn faces_that_are_counted() {
    // 10 nonempty faces: 5 vertices, 4 edges, 1 triangle
    let k = complex(&[&[0, 1, 2], &[3, 4]]);
    let ok = |max_faces, op: &dyn Fn(&mut Ctx) -> Result<(), Error>| {
        let mut never = || false;
        match op(&mut Ctx::new(Limits { max_faces, ..Limits::default() }, &mut never)) {
            Ok(()) => true,
            Err(e) => {
                assert_eq!(e, Error::TooManyFaces { limit: max_faces });
                false
            }
        }
    };
    let least = |op: &dyn Fn(&mut Ctx) -> Result<(), Error>| (0..100).find(|&m| ok(m, op)).unwrap();
    // (the triangle alone has 7)
    for (d, want) in [(0, 10), (1, 7), (2, 7), (3, 0), (-1, 0), (-2, 0)] {
        assert_eq!(least(&|c| k.faces(d, c).map(drop)), want, "faces {d}");
    }
    for (d, want) in [(0, 10), (1, 10), (2, 7), (3, 7), (4, 0), (-1, 0)] {
        assert_eq!(least(&|c| k.boundary(d, true, c).map(drop)), want, "boundary {d}");
    }
    // four edges and five points: the dimensions add up
    let g = complex(&[&[0, 1], &[1, 2], &[2, 3], &[3, 0], &[9]]);
    assert_eq!([least(&|c| g.faces(1, c).map(drop)), least(&|c| g.faces(0, c).map(drop))], [4, 9]);
    assert_eq!([least(&|c| g.boundary(2, true, c).map(drop)), least(&|c| g.boundary(1, true, c).map(drop))], [4, 9]);
    for (name, op) in operations() {
        let want = match name {
            "f_vector" | "euler" | "homology Z" | "homology F2" | "collapse" => 10,
            "faces" | "boundary" => 7,
            // facets of the result
            "join" | "suspension" => 4,
            "cone" => 2,
            "product" => 9,
            _ => 0,
        };
        assert_eq!(least(&|c| op(&k, c)), want, "{name}");
    }
}

#[test]
fn many_pieces() {
    // 1500 disjoint copies of RP^2
    let mut f = vec![];
    for i in 0..1500u32 {
        f.extend(rp2().facets().iter().map(|s| s.iter().map(|v| v + 6 * i).collect::<Vec<_>>()));
    }
    let k = with(|c| Complex::from_facets(&f, c)).unwrap();
    assert_eq!(groups(&k, Coeff::Z, false), [z(1500, &[]), z(0, &[2; 1500]), z(0, &[])]);
    assert_eq!(groups(&k, Coeff::Fp(2), false), [z(1500, &[]), z(1500, &[]), z(1500, &[])]);
}

#[test]
fn memory_limit_is_exact() {
    let k = sums(17);
    for (name, op) in operations() {
        let mut never = || false;
        let mut c = Ctx::new(Limits::default(), &mut never);
        op(&k, &mut c).unwrap();
        let peak = c.peak_words();
        assert!(peak > 0, "{name}");
        let run = |max_words| {
            let mut never = || false;
            op(&k, &mut Ctx::new(Limits { max_words, ..Limits::default() }, &mut never))
        };
        assert_eq!(run(peak), Ok(()), "{name}");
        for limit in [peak - 1, peak / 2, 1, 0] {
            assert_eq!(run(limit), Err(Error::MemoryLimit { limit }), "{name}");
        }
    }
}

#[test]
fn face_limit_is_exact_and_early() {
    let at = |max_faces| Limits { max_faces, max_words: 1 << 20 };
    // 14 vertices: 2^14 - 1 nonempty faces
    let k = complex(&[&(0..14).collect::<Vec<_>>()]);
    for (limit, ok) in [((1 << 14) - 1, true), ((1 << 14) - 2, false)] {
        let mut never = || false;
        let r = k.f_vector(&mut Ctx::new(at(limit), &mut never));
        assert_eq!(r.is_ok(), ok);
        assert!(ok || r == Err(Error::TooManyFaces { limit }));
    }
    // RP^2: 6 + 15 + 10 = 31 faces, no facet of more than 7
    for (limit, ok) in [(31, true), (30, false), (0, false)] {
        let mut never = || false;
        assert_eq!(rp2().homology(Coeff::Z, true, &mut Ctx::new(at(limit), &mut never)).is_ok(), ok);
    }
    // 40, 60, 64, 65 and 100000 vertices: refused with next to no memory
    for n in [40, 60, 63, 64, 65, 100_000u32] {
        let k = complex(&[&(0..n).collect::<Vec<_>>()]);
        let mut never = || false;
        let mut c = Ctx::new(Limits::default(), &mut never);
        let e = Err(Error::TooManyFaces { limit: 5_000_000 });
        assert_eq!(k.f_vector(&mut c), e);
        assert_eq!(k.homology(Coeff::Z, true, &mut c).map(drop), e.clone().map(drop));
        assert_eq!(k.collapse(&mut c).map(drop), e.map(drop));
        assert_eq!(c.peak_words(), 0);
        // what needs no face list still works
        assert_eq!(k.cone(n, &mut c).unwrap().dim(), Some(n as i64));
        assert_eq!(k.link(&[3], &mut c).unwrap().dim(), Some(n as i64 - 2));
    }
    // facets of results: 10 x 3 for the join, 10 x C(4, 2) for the product
    let (k, l) = (rp2(), complex(&[&[10, 11], &[11, 12], &[10, 12]]));
    let t = complex(&[&[0, 1, 2]]);
    for (limit, join, product) in [(60, true, true), (59, true, false), (30, true, false), (29, false, false)] {
        let mut never = || false;
        let mut c = Ctx::new(at(limit), &mut never);
        assert_eq!(k.join(&l, &mut c).is_ok(), join);
        assert_eq!(k.product(&t, &mut c).is_ok(), product);
    }
    let big = complex(&[&(0..100).collect::<Vec<_>>()]);
    assert_eq!(with(|c| big.product(&big, c)).map(drop), Err(Error::TooManyFaces { limit: 5_000_000 }));
}

#[test]
fn large_torsion() {
    // orders beyond one word; the values are checked by check/
    let h = groups(&sums(43), Coeff::Z, true);
    let orders: Vec<_> = h[2].torsion.iter().map(|t| t.to_string()).collect();
    assert_eq!(orders, ["173", "9854717809390536987021579091347477783732547956697"]);
    assert_eq!((h[2].rank, h[3].rank), (0, 0));
}

#[test]
fn context_is_reusable() {
    let mut never = || false;
    let mut c = Ctx::new(Limits { max_faces: 31, max_words: 3000 }, &mut never);
    for _ in 0..50 {
        assert!(rp2().homology(Coeff::Z, true, &mut c).is_ok());
    }
}
