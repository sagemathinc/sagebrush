use sagebrush_delaunay2::{delaunay, Coord, Delaunay, Error, Shape, Triangulation};

fn run<C: Coord>(p: &[[C; 2]]) -> Delaunay<C> {
    delaunay(p, &mut || false).unwrap()
}
fn tri<C: Coord>(p: &[[C; 2]]) -> Triangulation<C> {
    match run(p).shape {
        Shape::Triangulation(t) => t,
        Shape::Path(_) => panic!("path"),
    }
}
struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        self.0 >> 33
    }
    fn below(&mut self, n: u64) -> i64 {
        (self.next() % n) as i64
    }
}

#[test]
fn square() {
    // fan from (0, 0), whatever the order
    let t = tri(&[[0, 0], [1, 0], [1, 1], [0, 1i64]]);
    assert_eq!(t.triangles(), [[0, 1, 2], [0, 2, 3]]);
    assert_eq!(t.neighbours(), [[-1, 1, -1], [-1, -1, 0]]);
    assert_eq!(t.hull(), [0, 1, 2, 3]);
    assert_eq!(t.cells(), [0, 0]);
    let t = tri(&[[1.0, 0.0], [0.0, 1.0], [1.0, 1.0], [-0.0, 0.0]]);
    assert_eq!(t.triangles(), [[0, 2, 3], [1, 3, 2]]);
    assert_eq!(t.hull(), [3, 0, 2, 1]);
    assert_eq!(t.locate([0.5, 0.5]), Ok(0));
    assert_eq!(t.locate([0.0, 0.0]), Ok(0));
    assert_eq!(t.locate([0.0, 1.0]), Ok(1));
    assert_eq!(t.locate([1.0, 1.0 + f64::EPSILON]), Ok(-1));
    assert_eq!(t.nearest([0.5, 0.5]), Ok(0));
    assert_eq!(t.nearest([0.5, 0.75]), Ok(1));
    let v = t.voronoi_vertices(&mut || false).unwrap();
    assert_eq!((v.len(), v[0].x, v[0].y), (1, 0.5, 0.5));
}

#[test]
fn small_and_flat() {
    for (p, want) in [
        (vec![], vec![]),
        (vec![[1.0, 2.0]], vec![0]),
        (vec![[1.0, 2.0]; 5], vec![0]),
        (vec![[1.0, 2.0], [0.0, 0.0], [1.0, 2.0]], vec![1, 0]),
        (vec![[2.0, 2.0], [0.0, 0.0], [1.0, 1.0], [-3.0, -3.0]], vec![3, 1, 2, 0]),
        (vec![[0.0, f64::MAX], [0.0, -f64::MAX], [0.0, 5e-324]], vec![1, 2, 0]),
    ] {
        match run(&p).shape {
            Shape::Path(s) => {
                assert_eq!(s.sites(), want);
                assert_eq!(s.nearest([0.0, 0.0]).unwrap().is_none(), p.is_empty());
                assert_eq!(s.nearest([f64::NAN, 0.0]), Err(Error::NotFinite(0)));
            }
            _ => panic!("not flat"),
        }
    }
    assert_eq!(run(&[[1.0, 2.0], [0.0, 0.0], [1.0, 2.0], [-0.0, 0.0]]).kept, [0, 1, 0, 1]);
    let Shape::Path(s) = run(&[[4, 4], [0, 0], [2, 2i64]]).shape else { panic!() };
    assert_eq!(s.nearest([1, 1]), Ok(Some(1)));
    assert_eq!(s.nearest([4, 2]), Ok(Some(0)));
    assert_eq!(s.nearest([i64::MAX, i64::MAX]), Ok(Some(0)));
}

#[test]
fn refusals() {
    let no = &mut || false;
    assert_eq!(delaunay(&[[0.0, 0.0], [f64::NAN, 1.0]], no).unwrap_err(), Error::NotFinite(1));
    assert_eq!(delaunay(&[[0.0, f64::INFINITY]], no).unwrap_err(), Error::NotFinite(0));
    let t = tri(&[[0.0, 0.0], [1.0, 0.0], [0.0, 1.0]]);
    assert_eq!(t.locate([f64::NEG_INFINITY, 0.0]), Err(Error::NotFinite(0)));
    assert_eq!(t.nearest([0.0, f64::NAN]), Err(Error::NotFinite(0)));
    assert_eq!(t.locate_many(&[[0.0, 0.0], [f64::NAN, 0.0]], no), Err(Error::NotFinite(1)));
    assert_eq!(t.nearest_many(&[[0.0, 0.0], [f64::NAN, 0.0]], no), Err(Error::NotFinite(1)));
    // the index can be that of a query
    assert_eq!(Error::NotFinite(1).to_string(), "point or query 1 has a coordinate that is not finite");
}

#[test]
fn extremes() {
    let m = f64::MAX;
    let t = tri(&[[-m, -m], [m, -m], [m, m], [-m, m], [0.0, 0.0], [5e-324, 0.0]]);
    assert_eq!(t.triangles().len(), 6);
    assert_eq!(t.nearest([1e-300, 0.0]), Ok(5));
    assert!(t.locate([m, 0.0]).unwrap() >= 0);
    // centre far outside the range of f64
    let t = tri(&[[-m, 0.0], [m, 0.0], [0.0, 1.0]]);
    let c = t.circumcentres(&mut || false).unwrap()[0];
    assert_eq!((c.x, c.y, c.err), (0.0, f64::NEG_INFINITY, f64::INFINITY));
    let (a, b) = (i64::MIN, i64::MAX);
    let t = tri(&[[a, a], [b, a], [b, b], [a, b], [0, 0]]);
    // the diagonal misses the origin by half a unit
    assert_eq!(t.triangles().len(), 4);
    assert_eq!(t.nearest([-1, -1]), Ok(4));
    assert_eq!(t.triangles()[2], [1, 2, 4]);
    assert_eq!(t.locate([b, b]), Ok(2));
}

/// Cancelling at every single check gives `Cancelled`, and the number of checks grows with the work.
#[test]
fn cancel() {
    let mut r = Rng(3);
    let p: Vec<[i64; 2]> = (0..5_000).map(|_| [r.below(300), r.below(300)]).collect();
    let mut total = 0;
    delaunay(&p, &mut || {
        total += 1;
        false
    })
    .unwrap();
    assert!(total > 100, "{total}");
    for stop in 0..total {
        let mut k = 0;
        let e = delaunay(&p, &mut || {
            k += 1;
            k > stop
        });
        assert_eq!(e.unwrap_err(), Error::Cancelled);
        assert_eq!(k, stop + 1);
    }
    let t = tri(&p);
    assert_eq!(t.locate_many(&p, &mut || true), Err(Error::Cancelled));
    assert_eq!(t.nearest_many(&p, &mut || true), Err(Error::Cancelled));
    assert_eq!(t.circumcentres(&mut || true), Err(Error::Cancelled));
}

/// Same triangles as points for shuffled and repeated input; the kept site is the first copy.
#[test]
fn order_does_not_matter() {
    let mut r = Rng(5);
    for round in 0..300 {
        let k = 2 + round % 12;
        let n = 3 + r.below(120);
        let p: Vec<[i64; 2]> = (0..n).map(|_| [r.below(k), r.below(k)]).collect();
        let mut q = p.clone();
        for i in (1..q.len()).rev() {
            q.swap(i, r.below(i as u64 + 1) as usize);
        }
        q.extend_from_within(..q.len() / 2);
        let set = |p: &[[i64; 2]]| {
            let d = run(p);
            for (i, &j) in d.kept.iter().enumerate() {
                assert_eq!(p.iter().position(|x| *x == p[i]), Some(j as usize));
            }
            let Shape::Triangulation(t) = d.shape else { return vec![] };
            let mut v: Vec<_> = t
                .triangles()
                .iter()
                .map(|t| {
                    let mut t = t.map(|i| p[i as usize]);
                    t.sort();
                    t
                })
                .collect();
            v.sort();
            v
        };
        assert_eq!(set(&p), set(&q));
    }
}

/// `f64` and `i64` see the same numbers.
#[test]
fn types_agree() {
    let mut r = Rng(9);
    for bits in [3u32, 20, 31, 50] {
        let p: Vec<[i64; 2]> = (0..2000).map(|_| [r.next(), r.next()].map(|x| (x % (1 << bits.min(31))) as i64 * (1 << (bits - bits.min(31))) - 5)).collect();
        let f: Vec<[f64; 2]> = p.iter().map(|p| p.map(|x| x as f64)).collect();
        // small numbers times 2^-1074: the same shape, by the path without the fast filter
        let s: Vec<[f64; 2]> = f.iter().map(|p| p.map(|x| x * 5e-324)).collect();
        let (a, b, c) = (tri(&p), tri(&f), tri(&s));
        for t in [&b, &c] {
            assert_eq!(a.triangles(), t.triangles());
            assert_eq!(a.neighbours(), t.neighbours());
            assert_eq!((a.hull(), a.cells()), (t.hull(), t.cells()));
        }
        let no = &mut || false;
        assert_eq!(a.circumcentres(no), b.circumcentres(no));
        assert_eq!(a.locate_many(&p, no), b.locate_many(&f, no));
        assert_eq!(a.nearest_many(&p, no).unwrap(), run(&p).kept);
    }
}
