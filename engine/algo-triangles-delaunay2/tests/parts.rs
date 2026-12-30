//! The regions, the triangulation taken apart and put together again, and `locate_within`, against the definitions.
use sagebrush_delaunay2::{delaunay, Error, Shape, Triangulation};

fn no() -> bool {
    false
}

fn tri(p: &[[f64; 2]]) -> Triangulation<f64> {
    match delaunay(p, &mut no).unwrap().shape {
        Shape::Triangulation(t) => t,
        Shape::Path(_) => panic!("path"),
    }
}

fn again(p: &[[f64; 2]], t: &Triangulation<f64>) -> Triangulation<f64> {
    let (order, splits) = t.tree();
    let order: Vec<u32> = order.collect();
    Triangulation::from_parts(p.to_vec(), t.triangles().to_vec(), t.neighbours().to_vec(), &order, splits.to_vec(), &mut no).unwrap()
}

struct Rng(u64);
impl Rng {
    fn unit(&mut self) -> f64 {
        self.0 = self.0.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        (self.0 >> 11) as f64 / (1u64 << 53) as f64
    }
    fn below(&mut self, n: usize) -> usize {
        (self.unit() * n as f64) as usize
    }
}

/// Random points, or points of a small grid (many cocircular, some twice).
fn sets() -> impl Iterator<Item = Vec<[f64; 2]>> {
    let mut r = Rng(11);
    (0..200).map(move |k| {
        let n = 4 + r.below(60);
        (0..n).map(|_| if k % 2 == 0 { [r.unit(), r.unit()] } else { [r.below(6) as f64, r.below(6) as f64] }).chain([[0.0, 0.0], [1.0, 0.0], [0.0, 1.0]]).collect()
    })
}

#[test]
fn regions() {
    let t = tri(&[[0.0, 0.0], [2.0, 0.0], [0.0, 2.0], [2.0, 2.0], [1.0, 1.0], [1.0, 1.0]]);
    let (starts, cells) = t.regions(&mut no).unwrap();
    assert_eq!(starts, [0, 3, 6, 9, 12, 16, 16]);
    assert_eq!(cells.iter().filter(|&&c| c == u32::MAX).count(), 4);
    for p in sets() {
        let t = tri(&p);
        let (starts, cells) = t.regions(&mut no).unwrap();
        let centres = t.voronoi_vertices(&mut no).unwrap();
        for i in 0..p.len() {
            let region = &cells[starts[i] as usize..starts[i + 1] as usize];
            // the cells of the triangles at the point, each once
            let mut want: Vec<u32> = (0..t.triangles().len()).filter(|&k| t.triangles()[k].contains(&(i as u32))).map(|k| t.cells()[k]).collect();
            want.sort_unstable();
            want.dedup();
            if t.hull().contains(&(i as u32)) {
                want.push(u32::MAX);
                assert_eq!(region.last(), Some(&u32::MAX));
            }
            let mut got = region.to_vec();
            got.sort_unstable();
            assert_eq!(got, want);
            // counterclockwise around the point (its region is convex)
            let bounded: Vec<_> = region.iter().filter(|&&c| c != u32::MAX).map(|&c| &centres[c as usize]).collect();
            let mut area = 0.0;
            for k in 1..bounded.len() {
                let (a, b) = (bounded[k - 1], bounded[k]);
                area += (a.x - p[i][0]) * (b.y - p[i][1]) - (a.y - p[i][1]) * (b.x - p[i][0]);
            }
            assert!(bounded.len() < 2 || area > -1e-9, "{area}");
        }
    }
}

#[test]
fn apart_and_together() {
    let mut r = Rng(5);
    for p in sets() {
        let t = tri(&p);
        let u = again(&p, &t);
        for _ in 0..50 {
            let q = if r.below(2) == 0 { [r.unit() * 1.2 - 0.1, r.unit() * 1.2 - 0.1] } else { [r.below(7) as f64, r.below(12) as f64 / 2.0] };
            assert_eq!(u.locate(q), t.locate(q));
            // in the hull the tolerance changes nothing
            let i = u.locate(q).unwrap();
            assert_eq!(u.locate_within(&[q], 0.0, &mut no), Ok(vec![i]));
            if i >= 0 {
                assert_eq!(u.locate_within(&[q], 0.3, &mut no), Ok(vec![i]));
            }
        }
    }
}

/// Barycentric coordinates by the formula, all triangles, for tolerances so large that rounding decides nothing.
#[test]
fn within_by_scan() {
    let mut r = Rng(8);
    let mut found = 0;
    for p in sets() {
        let t = again(&p, &tri(&p));
        for k in 0..60 {
            let (q, tol) = ([r.unit() * 9.0 - 2.0, r.unit() * 9.0 - 2.0], [0.01, 0.2, 1.0, -0.05][k % 4]);
            let inside = |v: &[u32; 3]| {
                let [a, b, c] = v.map(|v| p[v as usize]);
                let area = |a: [f64; 2], b: [f64; 2], c: [f64; 2]| (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
                let all = area(a, b, c);
                [area(q, b, c), area(a, q, c), area(a, b, q)].iter().all(|x| x / all >= -tol && x / all <= 1.0 + tol)
            };
            let boxed = (0..2).all(|k| {
                let of = |f: fn(f64, f64) -> f64| p.iter().map(|p| p[k]).reduce(f).unwrap();
                q[k] >= of(f64::min) - tol && q[k] <= of(f64::max) + tol
            });
            let got = t.locate_within(&[q], tol, &mut no).unwrap()[0];
            assert_eq!(got >= 0, boxed && t.triangles().iter().any(inside), "{q:?} {tol}");
            if got >= 0 {
                assert!(inside(&t.triangles()[got as usize]));
                found += (t.locate(q) == Ok(-1)) as u32;
            }
        }
    }
    assert!(found > 500, "{found}");
}

/// Middles of the hull's edges, rounded: often an ulp outside, and in SciPy's tolerance; also where the hull is nearly straight.
#[test]
fn rounded_hull() {
    let (mut outside, mut missed) = (0, 0);
    for k in 0..40 {
        let (s, c) = (k as f64 * 0.1 + 0.03).sin_cos();
        let mut r = Rng(k + 1);
        let p: Vec<[f64; 2]> = (0..400).map(|i| match i % 4 {
            0 => [r.unit(), 0.0],
            1 => [1.0, r.unit()],
            _ => [r.unit(), r.unit()],
        }).chain([[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]]).map(|[x, y]| [c * x - s * y, s * x + c * y]).collect();
        let t = again(&p, &tri(&p));
        let q: Vec<[f64; 2]> = (0..400).map(|i| {
            let (a, b) = (p[i % 2 * 2 + 400], p[(i % 2 * 2 + 1) + 400]);
            let u = r.unit();
            [a[0] + u * (b[0] - a[0]), a[1] + u * (b[1] - a[1])]
        }).collect();
        outside += q.iter().filter(|&&q| t.locate(q) == Ok(-1)).count();
        let got = t.locate_within(&q, 100.0 * f64::EPSILON, &mut no).unwrap();
        // (a flat triangle can put a coordinate below -tol: SciPy misses as many of such points)
        missed += got.iter().filter(|&&t| t < 0).count();
        assert!(t.locate_within(&q, 1e-10, &mut no).unwrap().iter().all(|&t| t >= 0));
        let far: Vec<[f64; 2]> = q.iter().map(|q| [q[0] + s * 1e-7, q[1] - c * 1e-7]).step_by(2).collect();
        assert!(t.locate_within(&far, 100.0 * f64::EPSILON, &mut no).unwrap().iter().all(|&t| t == -1));
    }
    assert!(outside > 1000 && missed < outside / 4, "{outside} {missed}");
}

#[test]
fn refusals() {
    let p = [[0.0, 0.0], [1.0, 0.0], [0.0, 1.0], [1.0, 1.0]];
    let t = tri(&p);
    let (order, splits) = t.tree();
    let order: Vec<u32> = order.collect();
    let (a, b, s) = (t.triangles().to_vec(), t.neighbours().to_vec(), splits.to_vec());
    let make = |p: &[[f64; 2]], a: &[[u32; 3]], b: &[[i32; 3]], o: &[u32], s: &[f64]| {
        Triangulation::from_parts(p.to_vec(), a.to_vec(), b.to_vec(), o, s.to_vec(), &mut no).map(|_| ())
    };
    assert_eq!(make(&p, &a, &b, &order, &s), Ok(()));
    let bad = Err(Error::Internal);
    assert_eq!(make(&p[..3], &a, &b, &order, &s), bad);
    assert_eq!(make(&p, &a[..1], &b, &order, &s), bad);
    assert_eq!(make(&p, &a, &[[-2, 0, 0]; 2], &order, &s), bad);
    assert_eq!(make(&p, &a, &[[2, 0, 0]; 2], &order, &s), bad);
    assert_eq!(make(&p, &a, &b, &[], &[]), bad);
    assert_eq!(make(&p, &a, &b, &[0, 1, 2, 4], &s), bad);
    assert_eq!(make(&p, &a, &b, &order, &s[..3]), bad);
    assert_eq!(make(&[p[0], p[1], p[2], [f64::NAN, 0.0]], &a, &b, &order, &s), bad);
    // in range, but nonsense: an answer or an error
    let u = Triangulation::from_parts(p.to_vec(), vec![[0, 0, 1], [2, 3, 3]], vec![[1, 1, 1], [0, 0, 0]], &order, s.clone(), &mut no).unwrap();
    let _ = u.locate_within(&[[0.5, 0.5], [3.0, 0.1]], 5.0, &mut no);
    let u = again(&p, &t);
    let odd = [[f64::NAN, 0.0], [0.5, f64::INFINITY], [0.5, 0.25]];
    assert_eq!(u.locate_within(&odd, 0.0, &mut no), Ok(vec![-1, -1, 0]));
    assert_eq!(u.locate_within(&odd, f64::NAN, &mut no), Ok(vec![-1; 3]));
    assert_eq!(u.locate_within(&odd, 0.0, &mut || true), Err(Error::Cancelled));
    assert_eq!(u.regions(&mut || true), Err(Error::Cancelled));
}
