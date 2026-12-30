use al_c_alpha_shape::*;
use std::cell::Cell;
use std::collections::{HashMap, HashSet};

const O: ShapeOptions = ShapeOptions { hole_threshold: 0.0, region_threshold: 0.0 };
fn build<S: Scalar, const D: usize>(p: &[[S; D]]) -> Filtration<S, D> {
    Filtration::new(p, &Limits::default(), &never).unwrap()
}
/// Marsaglia, Xorshift RNGs (2003), section 3: the 64-bit triple 13, 7, 17.
struct Rng(u64);
impl Rng {
    fn n(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }
    fn u(&mut self) -> f64 {
        (self.n() >> 11) as f64 / (1u64 << 53) as f64
    }
}
fn grid3(m: i64) -> Vec<[i64; 3]> {
    (0..m * m * m).map(|i| [i % m, i / m % m, i / m / m]).collect()
}

/// Every ridge of an oriented boundary is used equally often in both directions.
fn closed(s: &Shape) {
    let mut e: HashMap<(u32, u32), i64> = HashMap::new();
    if s.dim == 2 {
        for f in s.facets.chunks(2) {
            *e.entry((f[0], 0)).or_default() += 1;
            *e.entry((f[1], 0)).or_default() -= 1;
        }
    } else {
        for f in s.facets.chunks(3) {
            for (a, b) in [(f[0], f[1]), (f[1], f[2]), (f[2], f[0])] {
                *e.entry((a.min(b), a.max(b))).or_default() += if a < b { 1 } else { -1 };
            }
        }
    }
    assert!(e.values().all(|&x| x == 0));
}

#[test]
fn integer_cube_grid() {
    let f = build(&grid3(6));
    assert_eq!(f.num_critical(), 1); // every cell is a unit cube
    assert_eq!(f.critical_alpha(0), Ok(0.75f64.sqrt().next_up())); // the square root rounds down
    let s = f.shape(0.8661, &O, &never).unwrap();
    assert_eq!((s.measure, s.boundary_measure, s.num_regions(), s.num_facets()), (125.0, 150.0, 1, 300));
    closed(&s);
    assert_eq!(f.shape(0.866, &O, &never).unwrap().num_simplices(), 0);
    assert_eq!((f.critical_all_points(), f.critical_one_region()), (Some(0), Some(0)));
}

#[test]
fn three_four_five() {
    // circumradius 2.5 exactly; closed comparison
    let f = build(&[[0i64, 0], [3, 0], [0, 4]]);
    assert_eq!(f.critical_alpha(0), Ok(2.5));
    assert_eq!(f.shape(2.5, &O, &never).unwrap().measure, 6.0);
    assert_eq!(f.shape(2.5f64.next_down(), &O, &never).unwrap().measure, 0.0);
    assert_eq!(f.shape(2.5, &O, &never).unwrap().boundary_measure, 12.0);
    let c = f.alpha_complex(&never).unwrap();
    // the hypotenuse is unattached (the right angle is on its circle), the point complex starts at 0
    assert_eq!(c.thresholds, vec![0.0, 1.5, 2.0, 2.5]);
    assert_eq!(c.threshold_index(1.9), Ok(1));
    assert_eq!(c.threshold_index(f64::INFINITY), Ok(3));
    assert_eq!(c.threshold_index(-1.0), Err(Error::BadAlpha));
    assert!(c.faces[1].attached.iter().all(|a| !a));
    let short = (0..3).find(|&i| c.faces[1].vertices[2 * i..2 * i + 2] == [0, 1] || c.faces[1].vertices[2 * i..2 * i + 2] == [1, 0]);
    let s = |t| c.faces[1].status(short.unwrap(), t).unwrap();
    assert_eq!([s(0), s(1), s(2), s(3)], [Status::Absent, Status::Singular, Status::Singular, Status::Regular]);
    assert_eq!(c.faces[2].status(0, 3), Some(Status::Interior));
    // no simplex with this number: None, not a panic
    for (k, g) in c.faces.iter().enumerate() {
        assert_eq!((g.status(g.len(), 0), g.status(usize::MAX, 3)), (None, None), "{k}");
    }
    assert_eq!(Faces::default().status(0, 0), None);
}

/// Perimeter and surface area of ordinary shapes with one point far away: the scaled coordinates get tiny.
#[test]
fn boundary_measure_with_a_distant_point() {
    fn near(got: f64, want: f64, what: &str) {
        assert!((got / want - 1.0).abs() < 2f64.powi(-38), "{what}: {got:e} instead of {want:e}");
    }
    let area = |p: &[[f64; 3]], alpha: f64| {
        let s = build(p).shape(alpha, &O, &never).unwrap();
        closed(&s);
        s.boundary_measure
    };
    for far in [1.0, 1e100, 1e150, 1e156, 1e160, 1e162, 1e170, 2f64.powi(535), 1e180, 1e200, 1e300, f64::MAX] {
        let mut p: Vec<[f64; 3]> = (0..8).map(|i| [i & 1, i >> 1 & 1, i >> 2].map(|x| x as f64)).collect();
        if far > 1.0 {
            p.push([far, far / 3.0, far / 7.0]);
        }
        near(area(&p, 1.0), 6.0, "cube");
        // the corner of the cube, in three sizes
        for u in [1.0, 1e-20, 1e-140] {
            let mut p = vec![[0.0; 3], [u, 0.0, 0.0], [0.0, u, 0.0], [0.0, 0.0, u]];
            if far > 1.0 {
                p.push([-far; 3]);
            }
            near(area(&p, u), (3.0 + 3f64.sqrt()) / 2.0 * u * u, "corner");
        }
    }
    for e in [0, -40, -50, -74, -300, -900] {
        for far in [2f64.powi(990), -2f64.powi(1023)] {
            let u = 2f64.powi(e);
            let s = build(&[[0.0, 0.0], [u, 0.0], [0.0, u], [far, far]]).shape(u, &O, &never).unwrap();
            assert_eq!(s.num_simplices(), 1);
            near(s.boundary_measure, (2.0 + 2f64.sqrt()) * u, "triangle");
        }
    }
    // too large and too small results
    assert_eq!(area(&[[0.0; 3], [1e200, 0.0, 0.0], [0.0, 1e200, 0.0], [0.0, 0.0, 1e200]], f64::INFINITY), f64::INFINITY);
    assert!(area(&[[0.0; 3], [1e-200, 0.0, 0.0], [0.0, 1e-200, 0.0], [0.0, 0.0, 1e-200]], f64::INFINITY) <= 4.0 * 5e-324);
}

#[test]
fn refused_input() {
    let bad = |r: Result<Filtration<f64, 2>, Error>| r.err();
    let l = Limits::default();
    assert_eq!(bad(Filtration::new(&[[0.0, 1.0], [f64::NAN, 0.0]], &l, &never)), Some(Error::NotFinite { index: 1 }));
    assert_eq!(bad(Filtration::new(&[[0.0, f64::INFINITY]], &l, &never)), Some(Error::NotFinite { index: 0 }));
    assert_eq!(Filtration::new(&[[0.0; 4]], &l, &never).err(), Some(Error::BadDimension));
    assert_eq!(Filtration::new(&[[0.0; 1]], &l, &never).err(), Some(Error::BadDimension));
    let few = Limits { max_simplices: 100, ..l };
    let mut r = Rng(5);
    let p: Vec<[f64; 2]> = (0..200).map(|_| [r.u(), r.u()]).collect();
    assert_eq!(bad(Filtration::new(&p, &few, &never)), Some(Error::TooManySimplices));
    assert_eq!(bad(Filtration::new(&p, &Limits { max_simplices: 0, ..l }, &never)), Some(Error::TooManySimplices));
    let f = build(&p);
    for a in [f64::NAN, -1.0, -5e-324, f64::NEG_INFINITY] {
        assert_eq!(f.shape(a, &O, &never).err(), Some(Error::BadAlpha));
        for o in [ShapeOptions { hole_threshold: a, ..O }, ShapeOptions { region_threshold: a, ..O }] {
            assert_eq!(f.shape(1.0, &o, &never).err(), Some(Error::BadThreshold));
        }
    }
    assert_eq!(f.shape(-0.0, &O, &never).unwrap().num_simplices(), 0);
    assert_eq!(f.shape_at(f.num_critical(), &O, &never).err(), Some(Error::BadIndex));
    assert_eq!(f.critical_alpha(usize::MAX), Err(Error::BadIndex));
    assert_eq!((f.representative(200), f.simplex(1 << 20)), (None, None));
}

#[test]
fn flat_input() {
    fn flat<S: Scalar, const D: usize>(p: &[[S; D]]) {
        let f = build(p);
        assert!(f.is_degenerate());
        let s = f.shape(f64::INFINITY, &O, &never).unwrap();
        assert!(s.degenerate && s.num_simplices() == 0 && s.measure == 0.0 && s.num_regions() == 0);
        assert_eq!((f.num_critical(), f.critical_all_points(), f.critical_one_region()), (0, None, None));
        assert_eq!(f.alpha_complex(&never).err(), Some(Error::Degenerate));
    }
    flat::<f64, 2>(&[]);
    flat(&[[1.0, 2.0]; 7]);
    flat(&[[f64::MAX, f64::MAX], [-f64::MAX, -f64::MAX], [0.0, 0.0]]);
    flat(&(0..500).map(|i| [i, 3 * i - 7]).collect::<Vec<[i64; 2]>>());
    flat(&(0..500).map(|i| [i % 20, i / 20, i % 20 + 5 * (i / 20)]).collect::<Vec<[i64; 3]>>());
    flat(&(0..500).map(|i| [i, i, -i]).collect::<Vec<[i64; 3]>>());
}

#[test]
fn cancelling_anywhere() {
    let mut r = Rng(3);
    let p: Vec<[f64; 3]> = (0..1500).map(|_| [r.u(), r.u(), r.u()]).collect();
    let (l, calls) = (Limits::default(), Cell::new(0u32));
    let count = || {
        calls.set(calls.get() + 1);
        false
    };
    let f = Filtration::new(&p, &l, &count).unwrap();
    let total = calls.get();
    assert!(total > 30, "{total}");
    for stop in 1..=total {
        calls.set(0);
        let c = || {
            calls.set(calls.get() + 1);
            calls.get() >= stop
        };
        assert_eq!(Filtration::new(&p, &l, &c).err(), Some(Error::Cancelled));
    }
    let yes = || true;
    assert_eq!(f.shape(1.0, &O, &yes).err(), Some(Error::Cancelled));
    assert_eq!(f.critical_alphas(&yes).err(), Some(Error::Cancelled));
    assert_eq!(f.alpha_complex(&yes).err(), Some(Error::Cancelled));
}

/// Set of simplices as sorted input indices.
fn sets<S: Scalar, const D: usize>(f: &Filtration<S, D>, back: &[u32]) -> HashSet<Vec<u32>> {
    (0..f.num_simplices())
        .map(|t| {
            let mut v: Vec<u32> = f.simplex(t).unwrap()[..=D].iter().map(|&x| back[x as usize]).collect();
            v.sort();
            v
        })
        .collect()
}

#[test]
fn order_type_and_scale_do_not_matter() {
    let g = grid3(5);
    let id: Vec<u32> = (0..g.len() as u32).collect();
    let want = sets(&build(&g), &id);
    let mut r = Rng(11);
    for scale in [1.0, 2f64.powi(-1070), 2f64.powi(1000), 2f64.powi(-200)] {
        let mut perm = id.clone();
        for i in (1..perm.len()).rev() {
            perm.swap(i, r.n() as usize % (i + 1));
        }
        let q: Vec<[f64; 3]> = perm.iter().map(|&i| g[i as usize].map(|x| x as f64 * scale)).collect();
        assert_eq!(sets(&build(&q), &perm), want);
    }
    // each point three times
    let q: Vec<[i64; 3]> = g.iter().chain(&g).chain(&g).copied().collect();
    let f = build(&q);
    assert_eq!((f.num_distinct_points(), f.representative(130)), (125, Some(5)));
    assert_eq!(sets(&f, &(0..375).collect::<Vec<_>>()), want);
}

fn consistent<S: Scalar, const D: usize>(p: &[[S; D]]) {
    let f = build(p);
    let c = f.critical_alphas(&never).unwrap();
    assert!(c.windows(2).all(|w| w[0] <= w[1]));
    let hull = f.shape(f64::INFINITY, &O, &never).unwrap();
    closed(&hull);
    assert_eq!(hull.num_simplices(), f.num_simplices());
    assert_eq!(hull.num_regions(), 1);
    let m = f.num_critical();
    let mut last = 0.0;
    for k in (0..m).step_by(m / 7 + 1) {
        let s = f.shape_at(k, &O, &never).unwrap();
        closed(&s);
        assert!(s.measure >= last && s.measure <= hull.measure);
        last = s.measure;
        // the rounded critical value gives the same shape unless a later one rounds to it too
        let t = f.shape(c[k], &O, &never).unwrap();
        assert!(t.num_simplices() >= s.num_simplices());
        if c.get(k + 1).is_none_or(|&x| x > c[k]) {
            assert_eq!(t.simplex_ids, s.simplex_ids);
        }
        if c[k] > 0.0 && (k == 0 || c[k - 1] < c[k]) {
            assert_eq!(f.count_critical(c[k].next_down()), Ok(k));
        }
        // filling every hole leaves none
        let all = ShapeOptions { hole_threshold: f64::INFINITY, ..O };
        assert!(f.shape_at(k, &all, &never).unwrap().measure >= s.measure);
        let none = ShapeOptions { region_threshold: f64::INFINITY, ..O };
        assert_eq!(f.shape_at(k, &none, &never).unwrap().num_simplices(), 0);
    }
    // the complex: a filtration, with the shape's simplices on top
    let a = f.alpha_complex(&never).unwrap();
    let mut chi = 0i64;
    let mut below: HashMap<Vec<u32>, u32> = HashMap::new();
    for (k, g) in a.faces.iter().enumerate() {
        chi += if k % 2 == 0 { g.len() as i64 } else { -(g.len() as i64) };
        let mut here = HashMap::new();
        for (i, v) in g.vertices.chunks(k + 1).enumerate() {
            assert!(g.value[i] <= g.mu_lo[i] && g.mu_lo[i] <= g.mu_hi[i]);
            let mut v = v.to_vec();
            v.sort();
            if k > 0 {
                for j in 0..=k {
                    let mut w = v.clone();
                    w.remove(j);
                    assert!(below[&w] <= g.value[i]);
                }
            }
            here.insert(v, g.value[i]);
        }
        below = here;
    }
    assert_eq!(chi, 1);
    assert_eq!(a.faces[D].len(), f.num_simplices());
}

#[test]
fn consistency_plane() {
    let mut r = Rng(1);
    consistent(&(0..3000).map(|_| [r.u(), r.u()]).collect::<Vec<_>>());
    consistent(&(0..1600).map(|i| [(i % 40) as f64 * 0.1, (i / 40) as f64 * 0.1]).collect::<Vec<_>>());
    consistent(&(0..1500).map(|_| { let s = (-700.0 * r.u()).exp(); [(r.u() - 0.5) * s, r.u() * s] }).collect::<Vec<_>>());
    consistent(&(0..800).map(|_| (r.u() * 6.3).sin_cos().into()).collect::<Vec<[f64; 2]>>());
    consistent(&(0..300).map(|_| [r.n() as i64, r.n() as i64]).collect::<Vec<_>>());
    consistent(&(0..500).map(|i| if i == 0 { [250, 1] } else { [i, 0] }).collect::<Vec<[i64; 2]>>());
}

#[test]
fn consistency_space() {
    let mut r = Rng(2);
    consistent(&(0..1000).map(|_| [r.u(), r.u(), r.u()]).collect::<Vec<_>>());
    consistent(&(0..729).map(|i| [(i % 9) as f64 * 0.1, (i / 9 % 9) as f64 * 0.1, (i / 81) as f64 * 0.1]).collect::<Vec<_>>());
    consistent(&(0..500).map(|_| { let s = (-700.0 * r.u()).exp(); [(r.u() - 0.5) * s, r.u() * s, r.u() * s] }).collect::<Vec<_>>());
    consistent(&(0..200).map(|_| [r.n() as i64, r.n() as i64, r.n() as i64]).collect::<Vec<_>>());
    consistent(&(0..150).map(|i| [i, i * i, i * i * i]).collect::<Vec<[i64; 3]>>());
    consistent(&grid3(7));
    // two skew lines: quadratically many tetrahedra
    consistent(&(0..80).map(|i| if i < 40 { [i, 0, 0] } else { [0, i, 100] }).collect::<Vec<[i64; 3]>>());
}
