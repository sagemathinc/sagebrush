//! Every output field against fixed numbers.  tests/fixed.txt was written by tests/fixed.py, an independent calculation
//! from the definitions in exact arithmetic; numbers by hand are marked.
use hull_exact::*;

fn join<T>(v: impl IntoIterator<Item = T>, f: impl Fn(T) -> String) -> String {
    format!("[{}]", v.into_iter().map(f).collect::<Vec<_>>().join(","))
}
fn list<T: ToString>(v: &[T]) -> String {
    join(v, |x| x.to_string())
}
fn lists<T: ToString, V: AsRef<[T]>>(v: &[V]) -> String {
    join(v, |x| list(x.as_ref()))
}
fn doubles(v: &[f64]) -> String {
    join(v, |x| format!("{x:e}"))
}
/// n/d as it is stored, which must be in lowest terms.
fn q(x: &BigRational) -> String {
    let one = BigInt::from(1);
    if *x.denom() == one { x.numer().to_string() } else { format!("{}/{}", x.numer(), x.denom()) }
}
fn qs(v: &[BigRational]) -> String {
    join(v, q)
}

/// The output as in fixed.txt; without the parts that the options leave out.
fn show(h: &Hull) -> Vec<String> {
    let mut s = vec![
        format!("dim {}", h.dim),
        format!("rank {}", h.rank),
        format!("vertices {}", list(&h.vertices)),
        format!("cycle {}", list(&h.cycle)),
        format!("normal {}", h.normal.as_ref().map_or("none".into(), |n| list(n))),
    ];
    for f in &h.facets {
        s.push(format!("facet {} {} {} {} {:e}", list(&f.cycle), list(&f.normal), q(&f.offset), q(&f.area_squared), f.area));
    }
    for e in &h.edges {
        s.push(format!("edge {} {}", list(&e.vertices), e.facets.map_or("none".into(), |f| list(&f))));
    }
    s.push(format!("f_vector {}", list(&h.f_vector)));
    if let Some(l) = &h.lattice {
        s.push(format!("levels {}", join(&l.levels, |x| lists(x))));
        s.push(format!("covers {}", join(&l.covers, |x| lists(x))));
    }
    s.push(format!("equations {}", join(&h.equations, |r| qs(r))));
    if let Some(m) = &h.measures {
        s.push(format!("volume {}", q(&m.volume)));
        s.push(format!("volume_f64 {:e}", m.volume_f64));
        s.push(format!("measure_squared {}", q(&m.measure_squared)));
        s.push(format!("measure_f64 {:e}", m.measure_f64));
        s.push(format!("centroid {}", qs(&m.centroid)));
        s.push(format!("centroid_f64 {}", doubles(&m.centroid_f64)));
    }
    if let Some(b) = &h.boundary {
        s.push(format!("boundary {}", join(b, |b| format!("[{},{},{}]", b.index, b.dim, b.face))));
    }
    s
}

fn rational(s: &str) -> BigRational {
    let (n, d) = s.split_once('/').unwrap_or((s, "1"));
    BigRational::new(n.parse().unwrap(), d.parse().unwrap())
}

#[test]
fn every_field_has_the_right_value() {
    let mut cases = 0;
    for case in include_str!("fixed.txt").split("case ").skip(1) {
        let mut lines = case.lines();
        let name = lines.next().unwrap();
        let mut input = lines.next().unwrap().split(' ').skip(1);
        let (kind, dim) = (input.next().unwrap(), input.next().unwrap().parse().unwrap());
        let want: Vec<&str> = lines.collect();
        let (mut vi, mut vf, mut vq): (Vec<i64>, Vec<f64>, Vec<BigRational>) = Default::default();
        match kind {
            "i64" => vi = input.map(|x| x.parse().unwrap()).collect(),
            "f64" => vf = input.map(|x| x.parse().unwrap()).collect(),
            _ => vq = input.map(rational).collect(),
        }
        let p = match kind {
            "i64" => Coords::I64(&vi),
            "f64" => Coords::F64(&vf),
            _ => Coords::Rat(&vq),
        };
        assert_eq!((p.len(), p.is_empty()), (vi.len() + vf.len() + vq.len(), name.starts_with("empty")));
        for seed in [1, 2, 0x5555_5555_5555_5555, u64::MAX] {
            let h = hull(p, dim, &Options { seed, ..Options::default() }, &mut || false).unwrap();
            assert_eq!(show(&h), want, "{name}, seed {seed}");
        }
        // every option by itself: its part is there or not, the rest stays
        for code in 0..8 {
            let o = Options { seed: 1, measures: code & 1 > 0, lattice: code & 2 > 0, boundary: code & 4 > 0 };
            let h = hull(p, dim, &o, &mut || false).unwrap();
            assert_eq!((h.measures.is_some(), h.lattice.is_some(), h.boundary.is_some()), (o.measures, o.lattice, o.boundary));
            let left_out = |l: &str| {
                let k = l.split(' ').next().unwrap();
                !o.measures && (k.starts_with("volume") || k.starts_with("measure") || k.starts_with("centroid"))
                    || !o.lattice && (k == "levels" || k == "covers")
                    || !o.boundary && k == "boundary"
            };
            let want: Vec<&str> = want.iter().copied().filter(|l| !left_out(l)).collect();
            assert_eq!(show(&h), want, "{name}, options {code}");
        }
        cases += 1;
    }
    assert_eq!(cases, 51);
}

/// By hand: the first four points are found without an insertion; a point beyond one facet of a tetrahedron makes three
/// triangles, and is itself the one waiting point that is looked at.
#[test]
fn work_by_hand() {
    let none = &mut || false;
    let p = [0, 0, 0, 9, 0, 0, 0, 9, 0, 0, 0, 9, 4, 4, 4];
    let o = Options::default();
    let work = |inserted, triangles, relocations| Work { inserted, triangles, relocations };
    assert_eq!(hull_counted(Coords::I64(&p[..12]), 3, &o, none).unwrap().1, work(4, 4, 0));
    let (h, w) = hull_counted(Coords::I64(&p), 3, &o, none).unwrap();
    assert_eq!((w, &h.f_vector[..]), (work(5, 7, 1), &[1, 5, 9, 6, 1][..]));
    assert_eq!(h, hull(Coords::I64(&p), 3, &o, none).unwrap());
    // flat, and in the plane: nothing is counted
    assert_eq!(hull_counted(Coords::I64(&p[..9]), 3, &o, none).unwrap().1, Work::default());
    assert_eq!(hull_counted(Coords::I64(&p[..12]), 2, &o, none).unwrap().1, Work::default());
}

/// The texts of the errors, and which comes first.  (The largest number of points: a unit test in src/lib.rs.)
#[test]
fn limits_and_messages() {
    let o = Options::default();
    assert_eq!((o.seed, o.measures, o.lattice, o.boundary), (1, true, true, true));
    for (e, s) in [
        (HullError::Dimension(4), "the dimension must be 2 or 3, not 4"),
        (HullError::Length, "the number of coordinates is not a multiple of the dimension"),
        (HullError::NotFinite(5), "coordinate 5 is not finite"),
        (HullError::Denominator(6), "coordinate 6 has a denominator that is not positive"),
        (HullError::TooManyPoints(7), "7 points are too many"),
        (HullError::Cancelled, "cancelled"),
        (HullError::Internal("x"), "internal error: x"),
    ] {
        assert_eq!(e.to_string(), s);
    }
    let at = |p: Coords, dim| hull(p, dim, &Options::default(), &mut || false).unwrap_err();
    assert_eq!(at(Coords::I64(&[1, 2, 3, 4]), 4), HullError::Dimension(4));
    assert_eq!(at(Coords::I64(&[1, 2]), 1), HullError::Dimension(1));
    // the first of two, beyond the first block of 1024
    let mut v = vec![0.5; 3000];
    (v[2500], v[2700]) = (f64::INFINITY, f64::NAN);
    assert_eq!(at(Coords::F64(&v), 2), HullError::NotFinite(2500));
    let raw = |d: i64| BigRational::new_raw(BigInt::from(1), BigInt::from(d));
    assert_eq!(at(Coords::Rat(&[raw(1), raw(2), raw(-3), raw(0)]), 2), HullError::Denominator(2));
}

/// The counts for two seeds, which hold the order of insertion (SPEC.md, "Cost") fixed.  They are this program's own
/// numbers of 2026-12-26, not an independent value: nothing else in the output shows the order.
#[test]
fn the_order_of_insertion_stays() {
    // 500 points near a sphere by a multiplicative generator (Lehmer: 48271 modulo 2^31 - 1)
    let mut x = 1i64;
    let mut next = || {
        x = x * 48271 % 0x7fff_ffff;
        x % 2001 - 1000
    };
    let mut p: Vec<i64> = Vec::new();
    while p.len() < 1500 {
        let c = [next(), next(), next()];
        let r = c[0] * c[0] + c[1] * c[1] + c[2] * c[2];
        if (810_000..1_000_000).contains(&r) {
            p.extend(c);
        }
    }
    for (seed, inserted, triangles, relocations) in [(1, 294, 1709, 4494), (2, 273, 1553, 3852)] {
        let o = Options { seed, ..Options::default() };
        let (_, w) = hull_counted(Coords::I64(&p), 3, &o, &mut || false).unwrap();
        assert_eq!(w, Work { inserted, triangles, relocations }, "seed {seed}");
    }
}
