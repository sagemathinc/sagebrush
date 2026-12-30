mod common;
use common::*;
use polytope_dd::*;

#[test]
fn cubes_and_cross_polytopes() {
    for d in 1..=9usize {
        let c = h(&cube(d));
        assert_eq!((c.points().len(), c.inequalities().len()), (1 << d, 2 * d));
        let mut f = vec![1];
        f.extend((0..=d as u64).map(|k| binom(d as u64, k) << (d as u64 - k)));
        assert_eq!(fv(&c), f);
        let w = vol(&c);
        assert_eq!(w.volume, q(1 << d, 1));
        assert_eq!(w.centroid.unwrap(), vec![q(0, 1); d]);
        // the polar: facets 1 + v.x >= 0 for the vertices v
        let rows = c.points().iter().map(|p| [vec![q(1, 1)], p.clone()].concat()).collect();
        let x = h(&HInput { dim: d, inequalities: rows, equations: vec![] });
        assert_eq!((x.points().len(), x.inequalities().len()), (2 * d, 1 << d));
        let mut g = fv(&x);
        g.reverse();
        assert_eq!(g, f);
        assert_eq!(vol(&x).volume, q(1 << d, fact(d as u64) as i64));
        // neighbours: d in the cube, 2d - 2 in the cross-polytope (d > 1)
        assert!(c.vertex_adjacency(&go).unwrap().iter().all(|a| a.len() == d));
        assert!(x.vertex_adjacency(&go).unwrap().iter().all(|a| a.len() == if d == 1 { 1 } else { 2 * d - 2 }));
    }
}

/// Fukuda's notes, section 7: the h-vector binom(n - d - 1 + i, i), i <= d/2, and Gale's evenness condition.
#[test]
fn cyclic_polytopes() {
    for d in 2..=8usize {
        for n in [d + 1, d + 2, d + 4, 14] {
            let pts: Vec<Vec<i64>> = (0..n as i64).map(|t| (1..=d as u32).map(|k| (t - 5).pow(k)).collect()).collect();
            let p = v(&vin(d, &pts, &[], &[]));
            assert_eq!(p.points().len(), n);
            let hh: Vec<u64> = (0..=d).map(|i| binom((n - d - 1 + i.min(d - i)) as u64, i.min(d - i) as u64)).collect();
            // f_(k-1) = sum over i of binom(d - i, k - i) h_i
            let mut f: Vec<u64> = (0..=d).map(|k| (0..=k).map(|i| binom((d - i) as u64, (k - i) as u64) * hh[i]).sum()).collect();
            f.push(1);
            assert_eq!(fv(&p), f, "d {d} n {n}");
            // (points are sorted by their first coordinate, that is by t)
            let inc = p.incidence_points();
            for j in 0..p.inequalities().len() {
                let on: Vec<bool> = (0..n).map(|i| inc[i][j]).collect();
                assert_eq!(on.iter().filter(|x| **x).count(), d);
                let off: Vec<usize> = (0..n).filter(|&i| !on[i]).collect();
                assert!(off.windows(2).all(|w| (w[1] - w[0] - 1) % 2 == 0), "Gale's evenness");
            }
        }
    }
}

fn permutations(n: usize) -> Vec<Vec<usize>> {
    if n == 0 {
        return vec![vec![]];
    }
    let mut out = vec![];
    for p in permutations(n - 1) {
        for i in 0..n {
            let mut r = p.clone();
            r.insert(i, n - 1);
            out.push(r);
        }
    }
    out
}

fn stirling2(n: u64, k: u64) -> u64 {
    if n == k {
        1
    } else if k == 0 || k > n {
        0
    } else {
        k * stirling2(n - 1, k) + stirling2(n - 1, k - 1)
    }
}

#[test]
fn permutohedra() {
    for n in 2..=6usize {
        let all: Vec<Vec<i64>> = permutations(n).iter().map(|p| p.iter().map(|&x| x as i64 + 1).collect()).collect();
        let cut: Vec<Vec<i64>> = all.iter().map(|p| p[..n - 1].to_vec()).collect();
        let p = v(&vin(n - 1, &cut, &[], &[]));
        assert_eq!(p.inequalities().len(), (1 << n) - 2);
        // k-dimensional faces: ordered partitions into n - k blocks
        let mut f = vec![1];
        f.extend((0..n as u64).map(|k| fact(n as u64 - k) * stirling2(n as u64, n as u64 - k)));
        assert_eq!(fv(&p), f);
        // n^(n-2)
        assert_eq!(vol(&p).volume, q((n as i64).pow(n as u32 - 2), 1));
        if n <= 5 {
            // the whole one lies in the plane sum x = n(n+1)/2
            let w = v(&vin(n, &all, &[], &[]));
            assert_eq!((w.dim(), w.equations().len()), (n as isize - 1, 1));
            assert_eq!(fv(&w), f);
            assert_eq!(vol(&w), Volume { volume: q(0, 1), centroid: None });
        }
    }
}

#[test]
fn birkhoff() {
    for (n, facets, volume) in [(3, 9, q(3, 24)), (4, 16, q(352, 362880))] {
        let pts: Vec<Vec<i64>> = permutations(n)
            .iter()
            .map(|p| (0..n - 1).flat_map(|i| (0..n - 1).map(move |j| (i, j))).map(|(i, j)| (p[i] == j) as i64).collect())
            .collect();
        let d = (n - 1) * (n - 1);
        let p = v(&vin(d, &pts, &[], &[]));
        assert_eq!((p.points().len(), p.inequalities().len()), (pts.len(), facets));
        let w = vol(&p);
        assert_eq!(w.volume, volume);
        assert_eq!(w.centroid.unwrap(), vec![q(1, n as i64); d]);
        assert_eq!(h(&back(&p).0), p);
    }
}

#[test]
fn products() {
    // triangle x triangle x segment: f-polynomials multiply
    let mut pts = vec![];
    for a in [[0, 0], [1, 0], [0, 1]] {
        for b in [[0, 0], [2, 0], [0, 3]] {
            for c in [0, 5] {
                pts.push(vec![a[0], a[1], b[0], b[1], c]);
            }
        }
    }
    let p = v(&vin(5, &pts, &[], &[]));
    let (tri, seg) = ([3u64, 3, 1], [2u64, 1]);
    let mut f = vec![0u64; 6];
    for (i, a) in tri.iter().enumerate() {
        for (j, b) in tri.iter().enumerate() {
            for (k, c) in seg.iter().enumerate() {
                f[i + j + k] += a * b * c;
            }
        }
    }
    assert_eq!(fv(&p)[1..], f);
    assert_eq!(vol(&p).volume, q(1, 2) * q(3, 1) * q(5, 1));
    assert_eq!(p.triangulation(&Limits::default(), &go).unwrap().len(), 30); // 5!/(2! 2! 1!)
}
