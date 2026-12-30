use std::cell::Cell;
use tri_interp::*;

fn never() -> bool {
    false
}

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9e3779b97f4a7c15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d049bb133111eb);
        z ^ (z >> 31)
    }
    fn below(&mut self, n: usize) -> usize {
        (self.next() % n as u64) as usize
    }
    fn unit(&mut self) -> f64 {
        (self.next() >> 11) as f64 / (1u64 << 53) as f64
    }
}

/// An index below n, sometimes n.
fn index(r: &mut Rng, n: usize) -> u32 {
    let more = usize::from(r.below(50) == 0);
    r.below(n + more) as u32
}

/// (n+1)^2 points, moved by `jitter` inside.
fn grid(n: u32, jitter: f64, r: &mut Rng) -> (Vec<[f64; 2]>, Vec<[u32; 3]>) {
    let m = n + 1;
    let mut p = Vec::new();
    for y in 0..m {
        for x in 0..m {
            let inner = x > 0 && x < n && y > 0 && y < n;
            let mut d = || if inner { jitter * (r.unit() - 0.5) } else { 0.0 };
            p.push([(f64::from(x) + d()) / f64::from(n), (f64::from(y) + d()) / f64::from(n)]);
        }
    }
    let mut t = Vec::new();
    for y in 0..n {
        for x in 0..n {
            let a = y * m + x;
            t.push([a, a + 1, a + m + 1]);
            t.push([a, a + m + 1, a + m]);
        }
    }
    (p, t)
}

#[test]
fn square_by_hand() {
    let p = [[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]];
    let t = Triangulation::new(&p, &[[0, 1, 2], [0, 2, 3]], Some(&[[-1, 1, -1], [-1, -1, 0]]), &never).unwrap();
    assert!(t.is_convex());
    assert_eq!(t.neighbour(0, 1), Some(1));
    assert_eq!(t.neighbour(0, 0), None);
    let q = [[0.5, 0.25], [0.25, 0.5], [0.5, 0.5], [0.0, 1.0], [2.0, 0.5], [1.0, 0.5]];
    assert_eq!(t.locate(&q, &never).unwrap(), [0, 1, 0, 1, -1, 0]);
    let s = LinearInterp::new(&t, &[0.0, 1.0, 5.0, 7.0], 1).unwrap();
    let v = s.eval(&q, Outside::Fill(-1.0), &never).unwrap();
    assert_eq!(v, [1.5, 3.0, 2.5, 7.0, -1.0, 3.0]);
    let v = s.eval(&[[2.0, 0.5]], Outside::Linear, &never).unwrap();
    assert_eq!(v, [2.0 + 0.5 * 4.0]);
    let v = s.eval(&[[2.0, 0.6]], Outside::Nearest, &never).unwrap();
    assert_eq!(v, [5.0]);
}

/// f = x^2 with exact gradients is reproduced, inside and at the hull.
#[test]
fn quadratic() {
    let mut r = Rng(3);
    let (p, tri) = grid(7, 0.5, &mut r);
    let t = Triangulation::new(&p, &tri, None, &never).unwrap();
    let f: Vec<f64> = p.iter().map(|p| p[0] * p[0] - 3.0 * p[0] * p[1]).collect();
    let g: Vec<f64> = p.iter().flat_map(|p| [2.0 * p[0] - 3.0 * p[1], -3.0 * p[0]]).collect();
    let s = CubicInterp::new(&t, &f, 1, Gradients::Given(&g), &never).unwrap();
    let q: Vec<[f64; 2]> = (0..5000).map(|_| [r.unit(), r.unit()]).chain(p.iter().copied()).collect();
    let v = s.eval(&q, Outside::Fill(f64::NAN), &never).unwrap();
    for (q, v) in q.iter().zip(&v) {
        assert!((v - (q[0] * q[0] - 3.0 * q[0] * q[1])).abs() < 1e-14);
    }
    assert_eq!(&v[5000..], &f[..]);
}

/// Affine data: gradients exact, energy zero, everything reproduced, also outside.
#[test]
fn affine_data() {
    let mut r = Rng(4);
    let (p, tri) = grid(9, 0.6, &mut r);
    let t = Triangulation::new(&p, &tri, None, &never).unwrap();
    let h = |p: &[f64; 2]| 2.0 - 3.0 * p[0] + 0.5 * p[1];
    let f: Vec<f64> = p.iter().map(h).collect();
    let (g, rep) = estimate_gradients(&t, &f, 1, DEFAULT_TOL, &never).unwrap();
    assert!(rep[0].residual <= DEFAULT_TOL && rep[0].steps < 40);
    assert!(g.chunks(2).all(|g| (g[0] + 3.0).abs() < 1e-12 && (g[1] - 0.5).abs() < 1e-12));
    let q: Vec<[f64; 2]> = (0..2000).map(|_| [4.0 * r.unit() - 1.5, 4.0 * r.unit() - 1.5]).collect();
    let a = LinearInterp::new(&t, &f, 1).unwrap().eval(&q, Outside::Linear, &never).unwrap();
    let b = CubicInterp::new(&t, &f, 1, Gradients::Given(&g), &never).unwrap().eval(&q, Outside::Linear, &never).unwrap();
    for ((q, a), b) in q.iter().zip(&a).zip(&b) {
        assert!((a - h(q)).abs() < 1e-11 && (b - h(q)).abs() < 1e-11, "{q:?} {a} {b}");
    }
}

/// Column by column is the same as all at once; k = 0 and no queries work.
#[test]
fn columns() {
    let mut r = Rng(5);
    let (p, tri) = grid(6, 0.5, &mut r);
    let t = Triangulation::new(&p, &tri, None, &never).unwrap();
    let k = 3;
    let mut f: Vec<f64> = (0..p.len() * k).map(|_| r.unit()).collect();
    f[20 * k + 1] = f64::NAN;
    let q: Vec<[f64; 2]> = (0..300).map(|_| [1.2 * r.unit(), 1.2 * r.unit()]).collect();
    for out in [Outside::Fill(9.0), Outside::Nearest, Outside::Linear] {
        let est = || Gradients::Estimate { tol: 1e-12 };
        let a = CubicInterp::new(&t, &f, k, est(), &never).unwrap().eval(&q, out, &never).unwrap();
        let l = LinearInterp::new(&t, &f, k).unwrap().eval(&q, out, &never).unwrap();
        for c in 0..k {
            let one: Vec<f64> = f.iter().skip(c).step_by(k).copied().collect();
            let b = CubicInterp::new(&t, &one, 1, est(), &never).unwrap().eval(&q, out, &never).unwrap();
            let m = LinearInterp::new(&t, &one, 1).unwrap().eval(&q, out, &never).unwrap();
            for i in 0..q.len() {
                assert_eq!(a[i * k + c].to_bits(), b[i].to_bits());
                assert_eq!(l[i * k + c].to_bits(), m[i].to_bits());
            }
        }
    }
    assert!(LinearInterp::new(&t, &[], 0).unwrap().eval(&q, Outside::Nearest, &never).unwrap().is_empty());
    assert!(CubicInterp::new(&t, &[], 0, Gradients::Estimate { tol: 1e-9 }, &never).unwrap().eval(&q, Outside::Linear, &never).unwrap().is_empty());
    assert!(t.locate(&[], &never).unwrap().is_empty());
}

#[test]
fn errors() {
    let p = [[0.0, 0.0], [1.0, 0.0], [0.0, 1.0], [1.0, 1.0]];
    let e = |t: &[[u32; 3]]| Triangulation::new(&p, t, None, &never).err();
    assert_eq!(e(&[]), Some(Error::Empty));
    assert_eq!(e(&[[0, 1, 2], [0, 1, 4]]), Some(Error::Index { cell: 1, corner: 2 }));
    assert_eq!(e(&[[0, 2, 1]]), Some(Error::Clockwise { cell: 0 }));
    assert_eq!(e(&[[0, 1, 0]]), Some(Error::Degenerate { cell: 0 }));
    assert_eq!(e(&[[0, 1, 2], [0, 1, 3]]), Some(Error::EdgeOverlap { first: 0, second: 1 }));
    let n: &[[i32; 3]] = &[[0, -1, -1]];
    assert_eq!(Triangulation::new(&p, &[[0, 1, 2]], Some(n), &never).err(), Some(Error::NeighbourMismatch { cell: 0, corner: 0 }));
    assert!(matches!(Triangulation::new(&p, &[[0, 1, 2]], Some(&[]), &never).err(), Some(Error::Shape { .. })));
    let t = Triangulation::new(&p, &[[0, 1, 2]], None, &never).unwrap();
    assert!(matches!(LinearInterp::new(&t, &[0.0; 3], 1).err(), Some(Error::Shape { .. })));
    assert!(matches!(LinearInterp::new(&t, &[0.0; 3], usize::MAX).err(), Some(Error::TooLarge(_))));
    assert!(matches!(CubicInterp::new(&t, &[0.0; 4], 1, Gradients::Given(&[0.0; 4]), &never).err(), Some(Error::Shape { .. })));
    for tol in [0.0, f64::NAN, 1.0, -1.0] {
        assert_eq!(estimate_gradients(&t, &[0.0; 4], 1, tol, &never).err(), Some(Error::Tolerance));
    }
    let q = [[0.0, 0.0], [1e-250, 0.0], [0.0, 1.0]];
    let t = Triangulation::new(&q, &[[0, 1, 2]], None, &never).unwrap();
    assert!(matches!(estimate_gradients(&t, &[0.0, 1.0, 2.0], 1, 1e-9, &never).err(), Some(Error::EdgeTooShort { .. })));
}

/// Stop at the c-th question, for every c: always `Cancelled`, and a run that
/// is not stopped gives the result.
#[test]
fn cancel_everywhere() {
    let mut r = Rng(6);
    let (p, mut tri) = grid(20, 0.5, &mut r);
    let f: Vec<f64> = p.iter().map(|p| p[0].sin() * p[1]).collect();
    let q: Vec<[f64; 2]> = (0..1500).map(|_| [1.5 * r.unit(), 1.5 * r.unit()]).collect();
    for ring in [false, true] {
        if ring {
            tri.remove(400);
        }
        let job = |cancel: Cancel| -> Result<Vec<f64>, Error> {
            let t = Triangulation::new(&p, &tri, None, cancel)?;
            let s = CubicInterp::new(&t, &f, 1, Gradients::Estimate { tol: 1e-10 }, cancel)?;
            s.eval(&q, Outside::Linear, cancel)?;
            LinearInterp::new(&t, &f, 1)?.eval(&q, Outside::Nearest, cancel)
        };
        let asked = Cell::new(0usize);
        let want = job(&|| {
            asked.set(asked.get() + 1);
            false
        })
        .unwrap();
        let total = asked.get();
        assert!(total > 100);
        for stop in 0..total {
            let c = Cell::new(0usize);
            let got = job(&|| {
                c.set(c.get() + 1);
                c.get() > stop
            });
            assert_eq!(got.err(), Some(Error::Cancelled));
            assert_eq!(c.get(), stop + 1);
        }
        assert_eq!(job(&never).unwrap(), want);
    }
}

/// Numbers with random bits and random indices: a result or an error, no panic,
/// and what comes out is well formed.
#[test]
fn garbage() {
    let mut r = Rng(7);
    let special = [0.0, -0.0, f64::MIN_POSITIVE, 5e-324, 1e308, -1e308, f64::MAX, f64::INFINITY, f64::NAN, 1.0, 1e-160, 1e160, MAX_COORDINATE];
    let (mut fine, mut refused, mut cubic, mut unsolved) = (0, 0, 0, 0);
    for round in 0..20_000 {
        let n = 3 + r.below(6);
        let kind = round % 4;
        let num = |r: &mut Rng| match kind {
            0 => f64::from_bits(r.next()),
            1 => special[r.below(special.len())],
            2 => r.below(4) as f64,
            _ => (r.unit() - 0.5) * 2f64.powi(r.below(1200) as i32 - 600),
        };
        let p: Vec<[f64; 2]> = (0..n).map(|_| [num(&mut r), num(&mut r)]).collect();
        let mut tri: Vec<[u32; 3]> = Vec::new();
        for _ in 0..1 + r.below(3) {
            let mut t = [0; 3].map(|_| index(&mut r, n));
            if t.iter().all(|&v| (v as usize) < n) && orient2d_sign(p[t[0] as usize], p[t[1] as usize], p[t[2] as usize]) == Some(-1) {
                t.swap(0, 1);
            }
            tri.push(t);
        }
        let f: Vec<f64> = (0..n).map(|_| num(&mut r)).collect();
        let q: Vec<[f64; 2]> = (0..6).map(|_| [num(&mut r), num(&mut r)]).chain(p.iter().copied()).collect();
        let t = match Triangulation::new(&p, &tri, None, &never) {
            Ok(t) => t,
            Err(_) => {
                refused += 1;
                continue;
            }
        };
        fine += 1;
        let at = t.locate(&q, &never).unwrap();
        for (q, &c) in q.iter().zip(&at) {
            // the definition, with the public exact sign
            let want = tri.iter().position(|t| {
                (0..3).all(|i| orient2d_sign(p[t[i] as usize], p[t[(i + 1) % 3] as usize], *q).is_some_and(|s| s >= 0))
            });
            assert_eq!(c, want.map_or(-1, |c| c as i32), "{q:?}");
        }
        for out in [Outside::Fill(0.0), Outside::Nearest, Outside::Linear] {
            let v = LinearInterp::new(&t, &f, 1).unwrap().eval(&q, out, &never).unwrap();
            for (v, &c) in v.iter().zip(&at) {
                if c >= 0 {
                    let g = tri[c as usize].map(|v| f[v as usize]);
                    let (lo, hi) = (g[0].min(g[1]).min(g[2]), g[0].max(g[1]).max(g[2]));
                    assert!(if g.iter().all(|x| x.is_finite()) { (lo..=hi).contains(v) } else { v.is_nan() });
                }
            }
            match CubicInterp::new(&t, &f, 1, Gradients::Estimate { tol: 1e-12 }, &never) {
                Ok(s) => {
                    cubic += 1;
                    s.eval(&q, out, &never).unwrap();
                }
                Err(Error::NotConverged { .. }) => unsolved += 1,
                Err(e) => assert!(matches!(e, Error::EdgeTooShort { .. } | Error::GradientTooLarge { .. }), "{e}"),
            }
        }
    }
    println!("accepted {fine}, refused {refused}, cubic runs {cubic}, digits lost {unsolved}");
    assert!(fine > 2_500 && refused > 10_000 && cubic > 4_000);
}

#[test]
fn garbage_tetrahedra() {
    let mut r = Rng(8);
    let (mut fine, mut refused) = (0, 0);
    for round in 0..15_000 {
        let n = 4 + r.below(4);
        let num = |r: &mut Rng| match round % 3 {
            0 => f64::from_bits(r.next()),
            1 => r.below(3) as f64,
            _ => (r.unit() - 0.5) * 2f64.powi(r.below(1200) as i32 - 600),
        };
        let p: Vec<[f64; 3]> = (0..n).map(|_| [num(&mut r), num(&mut r), num(&mut r)]).collect();
        let tet: Vec<[u32; 4]> = (0..1 + r.below(2)).map(|_| [0; 4].map(|_| index(&mut r, n))).collect();
        let f: Vec<f64> = (0..n).map(|_| num(&mut r)).collect();
        let q: Vec<[f64; 3]> = (0..5).map(|_| [num(&mut r), num(&mut r), num(&mut r)]).chain(p.iter().copied()).collect();
        let Ok(m) = TetMesh::new(&p, &tet, &never) else {
            refused += 1;
            continue;
        };
        fine += 1;
        let at = m.locate(&q, &never).unwrap();
        for out in [TetOutside::Fill(0.0), TetOutside::Nearest] {
            let v = TetLinear::new(&m, &f, 1).unwrap().eval(&q, out, &never).unwrap();
            for (v, &c) in v.iter().zip(&at).filter(|x| *x.1 >= 0) {
                let g = tet[c as usize].map(|v| f[v as usize]);
                let (lo, hi) = g.iter().fold((f64::INFINITY, f64::NEG_INFINITY), |a, &x| (a.0.min(x), a.1.max(x)));
                assert!(if g.iter().all(|x| x.is_finite()) { (lo..=hi).contains(v) } else { v.is_nan() });
            }
        }
    }
    println!("accepted {fine}, refused {refused}");
    assert!(fine > 1_500 && refused > 1_000);
}

/// A hub of degree 30000 with thin triangles: linear time, few steps.
#[test]
fn hub() {
    let n = 30_000u32;
    let mut p = vec![[0.0, 0.0]];
    let mut tri = Vec::new();
    for i in 0..n {
        let a = f64::from(i) / f64::from(n) * std::f64::consts::TAU;
        p.push([a.cos(), a.sin()]);
        tri.push([0, i + 1, (i + 1) % n + 1]);
    }
    let t = Triangulation::new(&p, &tri, None, &never).unwrap();
    let f: Vec<f64> = p.iter().map(|p| p[0] * p[1]).collect();
    let (_, rep) = estimate_gradients(&t, &f, 1, 1e-14, &never).unwrap();
    assert!(rep[0].steps <= 40, "{rep:?}");
    let mut r = Rng(9);
    let q: Vec<[f64; 2]> = (0..200).map(|_| [2.0 * r.unit() - 1.0, 2.0 * r.unit() - 1.0]).collect();
    for (q, c) in q.iter().zip(t.locate(&q, &never).unwrap()) {
        if c >= 0 {
            let c = tri[c as usize].map(|v| p[v as usize]);
            assert!((0..3).all(|i| orient2d_sign(c[i], c[(i + 1) % 3], *q).is_some_and(|s| s >= 0)));
        } else {
            assert!(q[0].hypot(q[1]) > 0.999_999);
        }
    }
}

fn estimated<'a>(t: &'a Triangulation, f: &[f64]) -> Result<CubicInterp<'a>, Error> {
    CubicInterp::new(t, f, 1, Gradients::Estimate { tol: DEFAULT_TOL }, &never)
}

/// Triangles whose height is far below the f64 range after scaling.
#[test]
fn very_thin_triangles() {
    let nan = Outside::Fill(f64::NAN);
    let two = |e: i32| 2f64.powi(e / 2) * 2f64.powi(e - e / 2);
    for (width, height) in [(0, -200), (0, -1022), (0, -1050), (0, -1060), (0, -1070), (0, -1074), (900, -100), (900, -150), (900, -200), (900, -1074)] {
        let (w, h) = (two(width), two(height));
        let t = Triangulation::new(&[[0.0, 0.0], [w, 0.0], [w / 2.0, h]], &[[0, 1, 2]], None, &never).unwrap();
        let s = estimated(&t, &[0.0, 1.0, 0.5]).unwrap();
        let v = s.eval(&[[w / 4.0, 0.0], [w / 2.0, 0.0]], nan, &never).unwrap();
        assert!((v[0] - 0.25).abs() < 1e-15 && (v[1] - 0.5).abs() < 1e-15, "{width} {height} {v:?}");
        assert!(s.gradients().chunks(2).all(|g| (g[0] * w - 1.0).abs() < 1e-14));
    }
    let far = two(600);
    let t = Triangulation::new(&[[0.0, 0.0], [far, 0.0], [far / 2.0, two(-480)]], &[[0, 1, 2]], None, &never).unwrap();
    assert_eq!(estimated(&t, &[5.0; 3]).unwrap().eval(&[[far / 2.0, 0.0]], nan, &never).unwrap(), [5.0]);
    for m in [1.3, 1.6, 2.4] {
        let h = m * two(-472);
        let t = Triangulation::new(&[[0.0, 0.0], [far, 0.0], [far / 2.0, h]], &[[0, 1, 2]], None, &never).unwrap();
        let s = estimated(&t, &[0.0, 0.0, 1.0]).unwrap();
        let v = s.eval(&[[far / 2.0, h / 2.0]], nan, &never).unwrap();
        assert!((v[0] - 0.5).abs() < 1e-15, "{v:?}");
        assert!((s.gradients()[5] * h - 1.0).abs() < 1e-14);
    }
    // here the gradient itself is beyond the range
    let t = Triangulation::new(&[[0.0, 0.0], [1.0, 0.0], [0.5, two(-1074)]], &[[0, 1, 2]], None, &never).unwrap();
    assert!(matches!(estimated(&t, &[0.0, 0.0, 1.0]).err(), Some(Error::GradientTooLarge { .. })));
}

/// A second piece, however small or steep, does not change the first one.
#[test]
fn pieces_are_independent() {
    let mut r = Rng(11);
    let (p, tri) = grid(12, 0.5, &mut r);
    let f: Vec<f64> = p.iter().map(|p| (3.0 * p[0]).sin() + p[1] * p[1]).collect();
    let n = p.len();
    let alone = Triangulation::new(&p, &tri, None, &never).unwrap();
    let (want, _) = estimate_gradients(&alone, &f, 1, 1e-15, &never).unwrap();
    for (s, jump) in [(1e-9, 1.0), (1e-10, 1.0), (1e-100, 1.0), (1.0, 1e15), (1.0, 1e300), (1.0, 1e-300)] {
        for tol in [1e-14, 1e-3] {
            let (mut p, mut tri, mut f) = (p.clone(), tri.clone(), f.clone());
            // beside the grid, touching the line y = 0 where numbers are dense
            p.extend([[0.0, -s], [s, -2.0 * s], [0.0, -1.5 * s]]);
            tri.push([n as u32, n as u32 + 2, n as u32 + 1]);
            f.extend([0.0, jump, 0.0]);
            let t = Triangulation::new(&p, &tri, None, &never).unwrap();
            let (g, rep) = estimate_gradients(&t, &f, 1, tol, &never).unwrap();
            for (g, w) in g.iter().zip(&want) {
                assert!((g - w).abs() < 30.0 * tol, "{s} {jump} {tol} {rep:?}: {g} {w}");
            }
            let g = &g[2 * n..];
            assert!((g[0] * s / jump - 1.0).abs() < 1e-6 + 9.0 * tol, "{s} {jump}: {g:?}");
        }
    }
}

/// Rings of radius h, 6h, 36h, ..., 1: the normal equations hold at every
/// vertex, relative to their own terms, not only where the triangles are small.
#[test]
fn graded_triangulation() {
    let mut r = Rng(12);
    for h in [1e-6, 1e-8, 1e-10, 1e-12, 1e-20] {
        let mut p = vec![[0.0, 0.0]];
        let mut tri: Vec<[u32; 3]> = (0..6).map(|i| [0, 1 + i, 1 + (i + 1) % 6]).collect();
        let (mut radius, mut ring) = (h, 0u32);
        while radius < 2.0 {
            for i in 0..6 {
                let a = (f64::from(i) + 0.13 * f64::from(ring)) * std::f64::consts::TAU / 6.0;
                p.push([radius * a.cos(), radius * a.sin()]);
                if ring > 0 {
                    let (a, b) = (6 * ring - 5 + i, 6 * ring - 5 + (i + 1) % 6);
                    tri.extend([[a, a + 6, b + 6], [a, b + 6, b]]);
                }
            }
            radius *= 6.0;
            ring += 1;
        }
        let f: Vec<f64> = p.iter().map(|_| 2.0 * r.unit() - 1.0).collect();
        let t = Triangulation::new(&p, &tri, None, &never).unwrap();
        let (g, rep) = estimate_gradients(&t, &f, 1, 1e-14, &never).unwrap();
        for i in 0..p.len() {
            let (mut sum, mut size) = ([0.0; 2], 0.0);
            let mut near: Vec<usize> = tri.iter().filter(|t| t.contains(&(i as u32))).flatten().map(|&v| v as usize).filter(|&v| v != i).collect();
            near.sort_unstable();
            near.dedup();
            for j in near {
                let e = [p[j][0] - p[i][0], p[j][1] - p[i][1]];
                let w = e[0].hypot(e[1]).powi(-3);
                let a = |v: usize| g[2 * v] * e[0] + g[2 * v + 1] * e[1];
                let c = w * (3.0 * (f[j] - f[i]) - 2.0 * a(i) - a(j));
                sum = [sum[0] + c * e[0], sum[1] + c * e[1]];
                size += w * e[0].hypot(e[1]) * (3.0 * (f[j] - f[i]).abs() + 2.0 * a(i).abs() + a(j).abs());
            }
            assert!(sum[0].hypot(sum[1]) < 1e-12 * size, "{h} vertex {i}: {sum:?} {size:e} {rep:?}");
        }
    }
}

/// The digits that cancel when a short edge with a jump is almost parallel to a
/// long one: accepted while harmless, an error after that.
#[test]
fn cancelled_digits_are_refused() {
    let run = |long: f64| {
        let t = Triangulation::new(&[[long, 0.0], [0.5, 1e-20], [0.0, 0.0]], &[[0, 1, 2]], None, &never).unwrap();
        estimate_gradients(&t, &[-0.1, 0.3, 1.0], 1, 1e-14, &never).map(|(g, _)| g[2] * long)
    };
    assert!((run(1e6).unwrap() + 1.1).abs() < 1e-3);
    assert!(matches!(run(1e14), Err(Error::NotConverged { .. })));
}

/// The same when the products cancel only in x and y: a short edge and a long
/// one perpendicular to it, both oblique.  Exact slope along the long edge: 0.
#[test]
fn digits_cancelled_in_x_and_y_are_refused() {
    let two = |e: i32| 2f64.powi(e / 2) * 2f64.powi(e - e / 2);
    // all three scaled alike as well: the products can be beyond the f64 range
    for (scale, size) in [(1.0, 1.0), (two(-900), 1.0), (two(990), 1.0), (1.0, two(-1000)), (two(-600), two(300))] {
        for (h, fine) in [(1e-3, true), (1e-6, true), (1e-9, true), (1e-12, false), (1e-14, false), (1e-15, false), (two(-60), false), (two(-80), false)] {
            let p = [[0.0, 0.0], [3.0 * h * scale, 4.0 * h * scale], [-4.0 * scale, 3.0 * scale]];
            let t = Triangulation::new(&p, &[[0, 1, 2]], None, &never).unwrap();
            for tol in [1e-15, 1e-14, 1e-10] {
                let s = CubicInterp::new(&t, &[0.0, size, 0.0], 1, Gradients::Estimate { tol }, &never);
                match s {
                    Ok(s) => {
                        let v = s.eval(&[[-2.0 * scale, 1.5 * scale]], Outside::Fill(9.0), &never).unwrap();
                        assert!(fine && v[0].abs() < 1e-6 * size, "{scale:e} {size:e} {h:e}: {v:?}");
                    }
                    Err(e) => assert!(!fine && matches!(e, Error::NotConverged { .. }), "{scale:e} {size:e} {h:e}: {e}"),
                }
            }
        }
    }
    // a 4 x 4 grid spanned by h (3, 4) and (-4, 3), exact coordinates
    let mut r = Rng(21);
    let f: Vec<f64> = (0..16).map(|_| r.unit()).collect();
    let tri: Vec<[u32; 3]> = (0..9).flat_map(|c| {
        let a = 4 * (c / 3) + c % 3;
        [[a, a + 4, a + 5], [a, a + 5, a + 1]]
    }).collect();
    for (e, fine) in [(-20, true), (-40, false), (-47, false)] {
        let h = two(e);
        let p: Vec<[f64; 2]> = (0..16).map(|v| (f64::from(v / 4), f64::from(v % 4))).map(|(i, j)| [3.0 * h * i - 4.0 * j, 4.0 * h * i + 3.0 * j]).collect();
        let t = Triangulation::new(&p, &tri, None, &never).unwrap();
        let g = estimate_gradients(&t, &f, 1, 1e-14, &never);
        assert!(if fine { g.is_ok() } else { matches!(g, Err(Error::NotConverged { .. })) }, "2^{e}");
    }
}

/// Random valid flips of inner edges: vertices of very different degree.
fn flip(p: &[[f64; 2]], tri: &mut [[u32; 3]], count: usize, r: &mut Rng) {
    for _ in 0..count {
        let (s, t) = (r.below(tri.len()), r.below(3));
        let [a, i, j] = [0, 1, 2].map(|k| tri[s][(t + k) % 3]);
        let Some(o) = (0..tri.len()).find(|&o| o != s && tri[o].contains(&i) && tri[o].contains(&j)) else { continue };
        let Some(&b) = tri[o].iter().find(|&&v| v != i && v != j) else { continue };
        let left = |x: u32, y: u32, z: u32| orient2d_sign(p[x as usize], p[y as usize], p[z as usize]) == Some(1);
        if left(a, i, b) && left(a, b, j) {
            (tri[s], tri[o]) = ([a, i, b], [a, b, j]);
        }
    }
}

/// Values that fall off steeply: the last bits of the large ones must not keep
/// the residual at the small ones from falling.
#[test]
fn steep_values_converge() {
    let mut r = Rng(22);
    for n in [20, 30] {
        for k in [200.0, 400.0, 1000.0] {
            for _ in 0..2 {
                let (p, mut tri) = grid(n, 0.45, &mut r);
                flip(&p, &mut tri, 3 * (n * n) as usize, &mut r);
                let t = Triangulation::new(&p, &tri, None, &never).unwrap();
                let f: Vec<f64> = p.iter().map(|p| (-k * ((p[0] - 0.5).powi(2) + (p[1] - 0.5).powi(2))).exp()).collect();
                for tol in [1e-14, 1e-15] {
                    let (_, rep) = estimate_gradients(&t, &f, 1, tol, &never).unwrap_or_else(|e| panic!("{n} {k} {tol}: {e}"));
                    assert!(rep[0].steps <= 120 && rep[0].residual < tol + 3e-15, "{n} {k} {tol}: {rep:?}");
                }
            }
        }
    }
}

/// SPEC.md, section 4: safe while (1 + |r|) times the data stay below 2^1000.
/// Powers of two scale every operation exactly.
#[test]
fn large_data_with_a_large_r() {
    let two = |e: i32| 2f64.powi(e / 2) * 2f64.powi(e - e / 2);
    let far = two(30);
    let cases = [
        (vec![[0.0, 0.0], [1.0, 0.0], [far, 1.0], [far, -1.0]], [1.0, -1.0, 1.0, -1.0], 29, vec![[far / 4.0, 0.25], [0.5, 0.0], [far / 2.0, -0.5]]),
        (vec![[0.0, 0.0], [1.0, 0.0], [0.5, 1e-9], [1e9, -1e-9]], [0.0, 1.0, 0.0, 0.0], 28, vec![[0.5, 1e-12], [0.5, 0.0], [0.7, 1e-10]]),
    ];
    for (p, f, r, q) in cases {
        let t = Triangulation::new(&p, &[[0, 1, 2], [1, 0, 3]], None, &never).unwrap();
        let run = |s: f64| CubicInterp::new(&t, &f.map(|x| x * s), 1, Gradients::Given(&[0.0; 8]), &never).unwrap().eval(&q, Outside::Fill(0.0), &never).unwrap();
        let (a, b) = (run(1.0), run(two(1000 - r - 1)));
        assert!(b.iter().all(|x| x.is_finite()));
        assert_eq!(a.iter().map(|x| x * two(1000 - r - 1)).collect::<Vec<_>>(), b);
    }
}

/// `cancel` is asked inside one query with many columns, and inside one tree search.
#[test]
fn cancel_inside_one_query() {
    let k = 100_000;
    let asked = Cell::new(0usize);
    let count = || {
        asked.set(asked.get() + 1);
        false
    };
    let p = [[0.0, 0.0], [1.0, 0.0], [0.0, 1.0]];
    let t = Triangulation::new(&p, &[[0, 1, 2]], None, &never).unwrap();
    let f = vec![1.0; 3 * k];
    let g = vec![0.0; 6 * k];
    let l = LinearInterp::new(&t, &f, k).unwrap();
    let c = CubicInterp::new(&t, &f, k, Gradients::Given(&g), &never).unwrap();
    for q in [[0.2, 0.2], [2.0, 0.2]] {
        asked.set(0);
        l.eval(&[q], Outside::Linear, &count).unwrap();
        assert!(asked.get() > 90);
        asked.set(0);
        c.eval(&[q], Outside::Linear, &count).unwrap();
        assert!(asked.get() > 90);
    }
    let m = TetMesh::new(&[[0.0; 3], [1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]], &[[0, 1, 2, 3]], &never).unwrap();
    asked.set(0);
    TetLinear::new(&m, &vec![1.0; 4 * k], k).unwrap().eval(&[[0.1; 3]], TetOutside::Nearest, &count).unwrap();
    assert!(asked.get() > 90);
    // thin slanted triangles whose boxes all contain the query
    let n = 150_000u32;
    let (mut p, mut tri) = (Vec::new(), Vec::new());
    for i in 0..n {
        let x = f64::from(i) * 1e-7;
        p.extend([[x, 0.0], [x + 1.0, 1.0], [x + 0.5, 0.5 + 1e-8]]);
        tri.push([3 * i, 3 * i + 1, 3 * i + 2]);
    }
    let t = Triangulation::new(&p, &tri, None, &never).unwrap();
    asked.set(0);
    assert_eq!(t.locate(&[[0.9, 0.1]], &count).unwrap(), [-1]);
    assert!(asked.get() >= 2, "{}", asked.get());
}

/// Edges down to 2^-600 of the whole: the gradients are ordinary numbers.
#[test]
fn gradients_at_very_short_edges() {
    let two = |e: i32| 2f64.powi(e / 2) * 2f64.powi(e - e / 2);
    let near = |g: f64, w: f64| (g / w - 1.0).abs() < 1e-13;
    for e in [100, 511, 512, 513, 514, 590, 599, 600] {
        for size in [1.0, 1e-200] {
            // affine data: the gradient is known
            let h = two(-e);
            let t = Triangulation::new(&[[0.0, 0.0], [1.0, 0.0], [0.0, h]], &[[0, 1, 2]], None, &never).unwrap();
            let (g, _) = estimate_gradients(&t, &[0.0, size, 2.0 * size], 1, 1e-14, &never).unwrap();
            assert!(g.chunks(2).all(|g| near(g[0], size) && near(g[1], 2.0 * size / h)), "2^-{e} {size}: {g:?}");
        }
        // the short edges in a piece of their own, all directions
        let s = two(-e);
        let p = [[0.0, 0.0], [1.0, 0.0], [0.0, 1.0], [-s, 0.0], [-2.0 * s, -s], [-2.0 * s, 0.0]];
        let f = [0.0, 1.0, 2.0, 0.3, -0.4, 0.9];
        if e < 600 {
            let t = Triangulation::new(&p, &[[0, 1, 2], [3, 5, 4]], None, &never).unwrap();
            let (g, _) = estimate_gradients(&t, &f, 1, 1e-14, &never).unwrap();
            assert!(g[6..].chunks(2).all(|g| near(g[0], -0.6 / s) && near(g[1], 1.3 / s)), "2^-{e}: {g:?}");
        }
    }
}

/// The limit for short edges is 2^-600 times the extent, not times a power of two below it.
#[test]
fn limit_for_short_edges() {
    let two = |e: i32| 2f64.powi(e / 2) * 2f64.powi(e - e / 2);
    for (extent, factor, fine) in [(1.0, 0.99, false), (1.0, 1.0, true), (1.9, 0.79, false), (1.9, 0.99, false), (1.9, 1.01, true)] {
        let h = extent * factor * two(-600);
        let t = Triangulation::new(&[[0.0, 0.0], [extent, 0.0], [0.0, h]], &[[0, 1, 2]], None, &never).unwrap();
        let r = estimate_gradients(&t, &[0.0, 1.0, 2.0], 1, 1e-14, &never);
        assert!(if fine { r.is_ok() } else { matches!(r, Err(Error::EdgeTooShort { .. })) }, "{extent} {factor}");
    }
}

/// Both components are f64 numbers, but a product on the way to them is not.
#[test]
fn gradient_near_the_largest_number() {
    let m = 1.7e308;
    let (s, c) = (0.125f64 * std::f64::consts::PI).sin_cos();
    let p = [[0.0, 0.0], [c / 4.0, s / 4.0], [-s / 2.0, c / 2.0]];
    let t = Triangulation::new(&p, &[[0, 1, 2]], None, &never).unwrap();
    let f = p.map(|p| m * p[0] + m * p[1]);
    let (g, _) = estimate_gradients(&t, &f, 1, 1e-14, &never).unwrap();
    assert!(g.iter().all(|g| (g / m - 1.0).abs() < 1e-13), "{g:?}");
}
