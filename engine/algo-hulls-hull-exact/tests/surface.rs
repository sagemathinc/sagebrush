//! `surface` and `candidates` against the hull they are made from.
use hull_exact::*;
use std::collections::HashMap;

struct Random(u64);
impl Random {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }
    fn unit(&mut self) -> f64 {
        (self.next() >> 11) as f64 / (1u64 << 53) as f64
    }
}

fn dot(u: &[f64], x: &[f64]) -> f64 {
    u.iter().zip(x).map(|(a, b)| a * b).sum()
}

fn exact(x: f64) -> BigRational {
    // (the one point's coordinate, as the hull's equations give it)
    hull(Coords::F64(&[x, 0.0]), 2, &Options::default(), &mut || false).unwrap().equations[0][2].clone()
}

fn check(p: &[f64], d: usize) {
    let o = Options { lattice: false, ..Options::default() };
    let h = hull(Coords::F64(p), d, &o, &mut || false).unwrap();
    // the hull of the candidates is the hull of all
    let keep = candidates(Coords::F64(p), d, &mut || false).unwrap();
    assert!(keep.windows(2).all(|w| w[0] < w[1]));
    let few: Vec<f64> = keep.iter().flat_map(|&i| p[i as usize * d..(i as usize + 1) * d].iter().copied()).collect();
    let mut g = hull(Coords::F64(&few), d, &o, &mut || false).unwrap();
    g.vertices.iter_mut().for_each(|v| *v = keep[*v] as usize);
    g.boundary.iter_mut().flatten().for_each(|b| b.index = keep[b.index] as usize);
    assert_eq!(g, h);
    if h.rank < d as i32 {
        assert_eq!(surface(p, h, &mut || false), Err(HullError::Internal("surface")));
        return;
    }
    let s = surface(p, h.clone(), &mut || false).unwrap();
    let m = s.simplices.len() / d;
    let mut v: Vec<usize> = s.vertices.iter().map(|&v| v as usize).collect();
    let mut w = h.vertices.clone();
    if d == 2 {
        assert_eq!(v, h.cycle.iter().map(|&c| h.vertices[c as usize]).collect::<Vec<_>>());
        assert_eq!(m, v.len());
    } else {
        assert!(v.windows(2).all(|w| w[0] < w[1]));
        assert_eq!(m, 2 * v.len() - 4);
    }
    v.sort();
    w.sort();
    assert_eq!(v, w);
    assert_eq!((s.neighbors.len(), s.equations.len()), (m * d, m * (d + 1)));
    // the facets of the simplices, in order
    let facet: Vec<usize> = h.facets.iter().enumerate().flat_map(|(i, f)| vec![i; f.cycle.len() + 1 - d]).collect();
    // every ridge with the simplex on its left: neighbours have it the other way round
    let mut left = HashMap::new();
    for (t, c) in s.simplices.chunks(d).enumerate() {
        for k in 0..d {
            let ridge = if d == 2 { vec![c[1 - k], k as u32] } else { vec![c[(k + 1) % 3], c[(k + 2) % 3]] };
            assert!(left.insert(ridge, t as u32).is_none());
        }
    }
    let mut volume = 0.0;
    let at = |i: u32| &p[i as usize * d..(i as usize + 1) * d];
    let size = p.iter().fold(0.0f64, |a, x| a.max(x.abs()));
    for (t, c) in s.simplices.chunks(d).enumerate() {
        for k in 0..d {
            let ridge = if d == 2 { vec![c[1 - k], 1 - k as u32] } else { vec![c[(k + 2) % 3], c[(k + 1) % 3]] };
            assert_eq!(left[&ridge], s.neighbors[t * d + k]);
        }
        let f = &h.facets[facet[t]];
        assert!(c.iter().all(|&i| f.cycle.iter().any(|&v| h.vertices[v as usize] == i as usize)));
        // the plane, from the exact one: a component squared times |a|^2 is that component of a squared
        let e = &s.equations[t * (d + 1)..(t + 1) * (d + 1)];
        assert!((dot(&e[..d], &e[..d]) - 1.0).abs() < 1e-15);
        let sq = f.normal.iter().fold(BigInt::from(0), |s, a| s + a * a);
        let near = |x: f64, a: &BigRational| {
            let (q, want) = (exact(x), a * a / BigRational::from_integer(sq.clone()));
            let gap = &q * &q - &want;
            let gap = if gap < exact(0.0) { -gap } else { gap };
            assert!((x == 0.0) == (want == exact(0.0)) && gap <= want * exact(4e-15), "{x}");
        };
        for (x, a) in e.iter().zip(&f.normal) {
            assert_eq!(*x < 0.0, *a < BigInt::from(0));
            near(*x, &BigRational::from_integer(a.clone()));
        }
        assert_eq!(e[d] > 0.0, f.offset < exact(0.0));
        assert!(!e.iter().any(|x| *x == 0.0 && x.is_sign_negative()));
        near(e[d], &f.offset);
        for q in p.chunks(d) {
            assert!(dot(&e[..d], q) + e[d] <= 1e-14 * size);
        }
        let x: Vec<&[f64]> = c.iter().map(|&i| at(i)).collect();
        volume += if d == 2 {
            (x[0][0] * x[1][1] - x[0][1] * x[1][0]) / 2.0
        } else {
            let cross = [x[1][1] * x[2][2] - x[1][2] * x[2][1], x[1][2] * x[2][0] - x[1][0] * x[2][2], x[1][0] * x[2][1] - x[1][1] * x[2][0]];
            dot(x[0], &cross) / 6.0
        };
    }
    let scale = size.powi(d as i32);
    assert!((volume - h.measures.as_ref().unwrap().volume_f64).abs() <= 1e-12 * scale);
    let area: f64 = h.facets.iter().map(|f| f.area).sum();
    assert!((area - s.area).abs() <= 1e-12 * area);
    // the points on the boundary
    let b = h.boundary.as_ref().unwrap();
    assert_eq!(s.coplanar.len(), 3 * b.len());
    for (c, b) in s.coplanar.chunks(3).zip(b) {
        assert_eq!(c[0] as usize, b.index);
        let f = facet[c[1] as usize];
        let on = |v: u32| h.facets[f].cycle.contains(&v);
        assert!(match b.dim {
            0 => on(b.face),
            1 => h.edges[b.face as usize].vertices.iter().all(|&v| on(v)),
            _ => f as u32 == b.face,
        });
        let q = at(c[0]);
        let gap = |i: usize| -> f64 { at(i as u32).iter().zip(q).map(|(a, b)| (a - b) * (a - b)).sum() };
        let least = h.facets[f].cycle.iter().map(|&v| gap(h.vertices[v as usize])).fold(f64::INFINITY, f64::min);
        assert!(h.facets[f].cycle.iter().any(|&v| h.vertices[v as usize] == c[2] as usize));
        assert!(gap(c[2] as usize) <= least + 1e-15 * scale);
        if d == 3 {
            // in the triangle: no corner sees it beyond the edge opposite
            let e = &s.equations[c[1] as usize * 4..][..3];
            let t: Vec<&[f64]> = s.simplices[c[1] as usize * 3..][..3].iter().map(|&i| at(i)).collect();
            for k in 0..3 {
                let (u, v) = (t[k], t[(k + 1) % 3]);
                let (a, b): (Vec<f64>, Vec<f64>) = (0..3).map(|j| (v[j] - u[j], q[j] - u[j])).unzip();
                let cross = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
                assert!(dot(e, &cross) >= -1e-14 * size * size);
            }
        }
    }
}

#[test]
fn surfaces_of_many_shapes() {
    let mut r = Random(7);
    for d in [2, 3] {
        for round in 0..260 {
            let n = [1, 3, 5, 9, 30, 250][round % 6];
            let kind = round % 7;
            let mut p = Vec::new();
            for _ in 0..n {
                let mut x: Vec<f64> = (0..d).map(|_| 2.0 * r.unit() - 1.0).collect();
                match kind {
                    0 => {}
                    1 => x.iter_mut().for_each(|x| *x = (*x * 2.5).round()),
                    2 => x.iter_mut().for_each(|x| *x = (*x * 1.5).round() / 10.0),
                    3 => {
                        let s = dot(&x, &x).sqrt();
                        x.iter_mut().for_each(|x| *x /= s);
                    }
                    4 => x.iter_mut().for_each(|x| *x = 1000.0 + *x * 1e-3),
                    5 => x[0] = 0.5,
                    _ => x.iter_mut().for_each(|x| *x = *x * *x * *x * 1e-9),
                }
                p.extend(x);
            }
            check(&p, d);
        }
    }
}

/// Far beyond the range where products of doubles are finite or not 0.
#[test]
fn surfaces_at_the_ends_of_the_doubles() {
    let unit = [0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.5, 0.5, 1.0, 0.75, 0.5, 0.0, 1.0, 1.0, 0.0];
    let want = |s: f64| {
        let p = unit.map(|x| x * s);
        let h = hull(Coords::F64(&p), 3, &Options::default(), &mut || false).unwrap();
        surface(&p, h, &mut || false).unwrap()
    };
    let one = want(1.0);
    assert_eq!(one.coplanar.len(), 6);
    for e in [-1000, -500, 500, 1020] {
        let s = 2f64.powi(e);
        let far = want(s);
        assert_eq!((&far.vertices, &far.simplices, &far.neighbors, &far.coplanar), (&one.vertices, &one.simplices, &one.neighbors, &one.coplanar));
        for (i, (x, y)) in far.equations.iter().zip(&one.equations).enumerate() {
            assert_eq!(*x, if i % 4 == 3 { y * s } else { *y });
        }
    }
}

#[test]
fn stopped_at_every_ask() {
    let mut r = Random(3);
    let p: Vec<f64> = (0..3000).map(|_| (r.unit() * 40.0).floor()).collect();
    let h = hull(Coords::F64(&p), 3, &Options::default(), &mut || false).unwrap();
    let mut asks = 0;
    surface(&p, h.clone(), &mut || { asks += 1; false }).unwrap();
    assert!(asks > 3);
    for k in 0..asks {
        let mut left = k;
        assert_eq!(surface(&p, h.clone(), &mut || { left -= 1; left < 0 }), Err(HullError::Cancelled));
    }
    let mut asks = 0;
    candidates(Coords::F64(&p), 3, &mut || { asks += 1; false }).unwrap();
    for k in 0..asks {
        let mut left = k;
        assert_eq!(candidates(Coords::F64(&p), 3, &mut || { left -= 1; left < 0 }), Err(HullError::Cancelled));
    }
}
